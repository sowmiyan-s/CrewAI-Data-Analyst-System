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
