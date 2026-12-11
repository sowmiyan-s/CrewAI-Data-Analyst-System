import pandas as pd
import pytest
from fastapi.testclient import TestClient

from context_studio.profiler import build_semantic_model
from engine.dag import Cell, NotebookDAG
from engine.python_runner import execute_python_cell
from engine.scaffolder import scaffold_notebook
from engine.sql_runner import execute_sql_cell
from main import app, get_safe_session_dir


def _sample_df() -> pd.DataFrame:
    return pd.DataFrame({
        "order_id": [1, 2, 3, 4, 5, 6],
        "region": ["North", "North", "South", "South", "East", "East"],
        "revenue": [100.0, 200.0, 300.0, 400.0, 500.0, 600.0],
        "margin_pct": [20.0, 22.0, 25.0, 27.0, 30.0, 32.0],
    })


def test_python_sandbox_blocks_unsafe_imports_and_builtins():
    df = _sample_df()
    with pytest.raises(PermissionError):
        execute_python_cell("import os\nresult = os.listdir('.')", {"dataset": df})
    with pytest.raises(PermissionError):
        execute_python_cell("result = open('secret.txt').read()", {"dataset": df})

    res = execute_python_cell("result = dataset[dataset['revenue'] > 250]", {"dataset": df})
    assert len(res["result"]) == 4


def test_sql_cell_blocks_mutations_and_supports_params():
    df = _sample_df()
    with pytest.raises(PermissionError):
        execute_sql_cell("DROP TABLE dataset", {"dataset": df})

    out = execute_sql_cell(
        "SELECT * FROM dataset WHERE ({{reg}} IS NULL OR region = {{reg}})",
        {"dataset": df},
        params={"reg": "North"},
    )
    assert len(out) == 2


def test_reactive_dag_dirty_propagation():
    df = _sample_df()
    model = build_semantic_model(df, project_goal="Grow revenue")
    assert "order_id" in model.excluded_identifiers
    assert model.primary_kpi == "revenue"

    dag = scaffold_notebook(df, model)
    first_exec = dag.run({"dataset": df})
    assert len(first_exec) == len(dag.cells)

    # Add an independent cell that does NOT depend on filter_region
    dag.cells.append(Cell(id="cell_independent", name="indep", cell_type="markdown", source="Static note"))
    dag.run({"dataset": df}, dirty_cell_id="cell_independent")

    # Mutate filter_region and verify ONLY downstream cells re-run (not cell_independent)
    slicer = dag.get_cell("cell_filter_region")
    assert slicer is not None
    slicer.config["value"] = "South"
    re_executed = dag.run({"dataset": df}, dirty_cell_id=slicer.id)
    assert slicer.id in re_executed
    assert "cell_filtered_data" in re_executed
    assert "cell_independent" not in re_executed

    kpi_rev = dag.get_cell("cell_kpi_revenue")
    assert kpi_rev is not None and kpi_rev.output_summary["value"] == 700.0


def test_kingdom_api_notebook_context_threads_and_app_slice():
    client = TestClient(app)
    pid = "test_kingdom_api_1"
    sdir = get_safe_session_dir(pid)
    sdir.mkdir(parents=True, exist_ok=True)
    for stale in ("semantic_model.json", "notebook.json"):
        (sdir / stale).unlink(missing_ok=True)
    _sample_df().to_csv(sdir / "cleaned.csv", index=False)

    # 1. Notebook auto-scaffold & load
    nb_resp = client.get(f"/api/projects/{pid}/notebook")
    assert nb_resp.status_code == 200
    assert len(nb_resp.json()["cells"]) >= 4

    # 2. Context Studio update
    cs_resp = client.put(
        f"/api/projects/{pid}/context-studio",
        json={"primary_kpi": "margin_pct", "workspace_rules": ["Exclude test orders"]},
    )
    assert cs_resp.status_code == 200
    assert cs_resp.json()["primary_kpi"] == "margin_pct"
    assert "Exclude test orders" in cs_resp.json()["workspace_rules"]

    # 3. Governed Threads query + Pin to App
    th_resp = client.post(
        f"/api/projects/{pid}/threads",
        json={"question": "Show revenue by region", "use_llm": False},
    )
    assert th_resp.status_code == 200
    th_data = th_resp.json()
    assert th_data["rows"] == 3
    assert len(th_data["pin_cells"]) == 2

    pin_resp = client.post(
        f"/api/projects/{pid}/threads/pin",
        json={"pin_cells": th_data["pin_cells"]},
    )
    assert pin_resp.status_code == 200
    assert len(pin_resp.json()["pinned"]) == 2

    # 4. Published BI App & reactive slicing
    app_resp = client.get(f"/api/projects/{pid}/app")
    assert app_resp.status_code == 200
    assert len(app_resp.json()["charts"]) >= 2

    slice_resp = client.post(
        f"/api/projects/{pid}/app/slice",
        json={"values": {"filter_region": "East"}},
    )
    assert slice_resp.status_code == 200
    kpis = {k["metric"]: k["value"] for k in slice_resp.json()["kpi_cards"]}
    assert kpis["revenue"] == 1100.0


def test_kingdom_multitable_join_date_slicer_and_alerts():
    client = TestClient(app)
    pid = "test_kingdom_multi_2"
    sdir = get_safe_session_dir(pid)
    sdir.mkdir(parents=True, exist_ok=True)
    for stale in ("semantic_model.json", "notebook.json"):
        (sdir / stale).unlink(missing_ok=True)

    df_main = pd.DataFrame({
        "order_date": pd.to_datetime(["2026-01-10", "2026-02-15", "2026-03-20"]),
        "region": ["North", "South", "North"],
        "revenue": [100.0, 250.0, 400.0],
    })
    df_targets = pd.DataFrame({
        "region": ["North", "South"],
        "target": [450.0, 300.0],
    })
    df_main.to_csv(sdir / "cleaned.csv", index=False)
    df_targets.to_csv(sdir / "targets.csv", index=False)

    # 1. Auto-scaffold includes date_from and date_to slicers
    app_resp = client.get(f"/api/projects/{pid}/app")
    assert app_resp.status_code == 200
    input_names = [i["name"] for i in app_resp.json()["inputs"]]
    assert "date_from" in input_names and "date_to" in input_names

    # 2. Slice by date range
    slice_resp = client.post(
        f"/api/projects/{pid}/app/slice",
        json={"values": {"date_from": "2026-02-01", "date_to": "2026-03-31"}},
    )
    assert slice_resp.status_code == 200
    assert slice_resp.json()["rows_count"] == 2
    kpis = {k["metric"]: k["value"] for k in slice_resp.json()["kpi_cards"]}
    assert kpis["revenue"] == 650.0

    # 3. Empty slice triggers warning alert
    empty_resp = client.post(
        f"/api/projects/{pid}/app/slice",
        json={"values": {"date_from": "2027-01-01"}},
    )
    assert empty_resp.status_code == 200
    assert empty_resp.json()["rows_count"] == 0
    assert any(a["severity"] == "warning" for a in empty_resp.json()["alerts"])

    # 4. Multi-table SQL join cell against `dataset` + `targets`
    join_resp = client.post(
        f"/api/projects/{pid}/notebook/cell",
        json={
            "cell_type": "sql",
            "name": "region_vs_target",
            "source": "SELECT d.region, SUM(d.revenue) AS actual, MAX(t.target) AS target FROM dataset d JOIN targets t ON d.region = t.region GROUP BY 1",
        },
    )
    assert join_resp.status_code == 200
    joined = next(c for c in join_resp.json()["cells"] if c["name"] == "region_vs_target")
    assert joined["last_error"] is None
    assert joined["output_summary"]["rows"] == 2


def test_kingdom_threads_stream_and_extra_table_upload():
    client = TestClient(app)
    pid = "test_kingdom_stream_3"
    sdir = get_safe_session_dir(pid)
    sdir.mkdir(parents=True, exist_ok=True)
    for stale in ("semantic_model.json", "notebook.json", "threads_history.json", "extra_sales.csv"):
        (sdir / stale).unlink(missing_ok=True)
    _sample_df().to_csv(sdir / "cleaned.csv", index=False)

    # 1. Upload extra CSV table
    extra_csv = b"region,manager\nNorth,Alice\nSouth,Bob\nEast,Carol\n"
    up_resp = client.post(
        f"/api/projects/{pid}/tables",
        files={"file": ("extra_sales.csv", extra_csv, "text/csv")},
    )
    assert up_resp.status_code == 200
    assert up_resp.json()["table_name"] == "extra_sales"

    tbls = client.get(f"/api/projects/{pid}/tables")
    assert tbls.status_code == 200
    names = [t["name"] for t in tbls.json()["tables"]]
    assert "dataset" in names and "extra_sales" in names

    # 2. Stream Threads response over SSE
    with client.stream(
        "POST",
        f"/api/projects/{pid}/threads/stream",
        json={"question": "Show revenue by region", "use_llm": False},
    ) as stream_resp:
        assert stream_resp.status_code == 200
        body = "".join(stream_resp.iter_text())
        assert "inspecting_schema" in body
        assert "executing_sql" in body
        assert '"event": "result"' in body
        assert "East" in body
        assert "[DONE]" in body


def test_threads_tool_calling_tools_execute_real_data():
    import json
    from agents.threads import _build_thread_tools

    df = _sample_df()
    model = build_semantic_model(df, project_goal="Grow revenue")
    steps = []
    captured = {}
    tools = _build_thread_tools(
        {"dataset": df},
        model,
        lambda s, d, e=None: steps.append(s),
        captured,
    )
    tool_map = {t.name: t for t in tools}

    schema_out = json.loads(tool_map["inspect_duckdb_tables"].func())
    assert schema_out["dataset"]["rows"] == 6

    ctx_out = json.loads(tool_map["read_context_studio"].func())
    assert ctx_out["primary_kpi"] == "revenue"

    sql_out = json.loads(tool_map["execute_duckdb_query"].func("SELECT region, SUM(revenue) AS rev FROM dataset GROUP BY 1"))
    assert sql_out["rows"] == 3
    assert "tool_run_sql" in steps
    assert len(captured["df"]) == 3
