# Crewlyze v2
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request

from api.shared import (
    get_session_paths,
    load_or_init_context_studio,
    load_or_init_notebook,
    load_session_dataframe,
    load_session_tables,
)

router = APIRouter(tags=["published-app"])


def _evaluate_app_alerts(kpis: list[dict[str, Any]], df_rows: int) -> list[dict[str, Any]]:
    alerts = []
    if df_rows == 0:
        alerts.append({
            "severity": "warning",
            "action": "Current slicer filter returned 0 matching rows.",
        })
    for k in kpis:
        val = k.get("value")
        metric = str(k.get("metric") or "")
        if isinstance(val, (int, float)) and val < 0:
            alerts.append({
                "severity": "critical",
                "action": f"Negative {k.get('aggregation', 'SUM')} detected for '{metric}': {val}",
            })
    return alerts


def _extract_app_payload(project_id: str, dag: Any, model: Any, df_rows: int, df_cols: int) -> dict[str, Any]:
    inputs = []
    kpis = []
    charts = []

    for cell in dag.cells:
        out = cell.output_summary or {}
        if cell.cell_type == "input":
            inputs.append({
                "cell_id": cell.id,
                "name": cell.name,
                "label": cell.config.get("label", cell.name),
                "input_type": cell.config.get("input_type", "select"),
                "options": cell.config.get("options", ["ALL"]),
                "value": cell.config.get("value", "ALL"),
            })
        elif cell.cell_type == "kpi":
            kpis.append({
                "cell_id": cell.id,
                "metric": out.get("metric") or cell.config.get("metric"),
                "aggregation": out.get("aggregation") or cell.config.get("aggregation", "SUM"),
                "label": out.get("label") or cell.config.get("label", cell.name),
                "value": out.get("value", 0.0),
            })
        elif cell.cell_type == "chart":
            charts.append({
                "cell_id": cell.id,
                "title": out.get("title") or cell.config.get("title", cell.name),
                "question": out.get("question") or cell.config.get("question", ""),
                "fig_json": out.get("fig_json") or {"data": [], "layout": {}},
            })

    filtered_cell = dag.get_cell("filtered_data")
    active_rows = (filtered_cell.output_summary or {}).get("rows", df_rows) if filtered_cell else df_rows

    return {
        "project_id": project_id,
        "rows_count": active_rows,
        "total_rows": df_rows,
        "cols_count": df_cols,
        "inputs": inputs,
        "kpi_cards": kpis,
        "charts": charts,
        "alerts": _evaluate_app_alerts(kpis, active_rows),
        "semantic_model": model.to_dict(),
    }


@router.get("/api/projects/{project_id}/app")
async def get_published_app(project_id: str):
    """Return the Published BI App view (inputs, KPI cards, and charts) without exposing code."""
    session_dir, _ = get_session_paths(project_id)
    df = load_session_dataframe(session_dir)
    model = load_or_init_context_studio(session_dir, df)
    dag = load_or_init_notebook(session_dir, df, model)
    return _extract_app_payload(project_id, dag, model, len(df), len(df.columns))


@router.post("/api/projects/{project_id}/app/slice")
async def slice_published_app(project_id: str, request: Request):
    """Update input slicer cells and reactively re-run only downstream DAG branches."""
    session_dir, _ = get_session_paths(project_id)
    df = load_session_dataframe(session_dir)
    model = load_or_init_context_studio(session_dir, df)
    dag = load_or_init_notebook(session_dir, df, model)

    body = await request.json()
    values = body.get("values") or {}

    dirty_ids: list[str] = []
    for cell in dag.cells:
        if cell.cell_type == "input" and cell.name in values:
            cell.config["value"] = values[cell.name]
            dirty_ids.append(cell.id)

    tables = load_session_tables(session_dir, df)
    executed: list[str] = []
    if dirty_ids:
        for did in dirty_ids:
            executed.extend(dag.run(tables, dirty_cell_id=did))
    else:
        executed = dag.run(tables)

    dag.save(session_dir / "notebook.json")
    payload = _extract_app_payload(project_id, dag, model, len(df), len(df.columns))
    payload["executed"] = executed
    return payload
