# Crewlyze v2
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from __future__ import annotations

import re
import uuid
from typing import Any

from fastapi import APIRouter, File, HTTPException, Request, UploadFile

from api.shared import (
    get_session_paths,
    load_or_init_context_studio,
    load_or_init_notebook,
    load_session_dataframe,
    load_session_tables,
)
from engine.dag import Cell
from tools.dataset_tools import auto_coerce_types, read_csv_robust

router = APIRouter(tags=["notebook"])


@router.get("/api/projects/{project_id}/tables")
async def list_project_tables(project_id: str):
    """List all DuckDB-accessible tables (dataset + extra uploaded CSVs) and their schemas."""
    session_dir, _ = get_session_paths(project_id)
    df = load_session_dataframe(session_dir)
    tables = load_session_tables(session_dir, df)
    return {
        "tables": [
            {
                "name": name,
                "rows": int(len(tdf)),
                "cols": int(len(tdf.columns)),
                "columns": [{"name": str(c), "dtype": str(tdf[c].dtype)} for c in tdf.columns],
            }
            for name, tdf in tables.items()
        ]
    }


@router.post("/api/projects/{project_id}/tables")
async def upload_extra_table(project_id: str, file: UploadFile = File(...)):
    """Upload an additional CSV table into the project for multi-table SQL JOINs."""
    session_dir, _ = get_session_paths(project_id)
    if not session_dir.exists():
        raise HTTPException(status_code=404, detail="Project session not found.")

    raw_name = (file.filename or "extra_table.csv").rsplit(".", 1)[0]
    safe_stem = re.sub(r"[^a-zA-Z0-9_]", "_", raw_name).strip("_") or "extra_table"
    if safe_stem in ("original", "original_upload", "cleaned", "dataset"):
        safe_stem = f"{safe_stem}_extra"

    target_path = session_dir / f"{safe_stem}.csv"
    contents = await file.read()
    if len(contents) > 50 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Table exceeds 50 MB limit.")
    target_path.write_bytes(contents)

    df_extra = read_csv_robust(str(target_path))
    df_extra, _ = auto_coerce_types(df_extra)
    df_extra.to_csv(target_path, index=False)

    return {
        "table_name": safe_stem,
        "rows": int(len(df_extra)),
        "cols": int(len(df_extra.columns)),
        "columns": [str(c) for c in df_extra.columns],
    }


@router.get("/api/projects/{project_id}/notebook")
async def get_notebook(project_id: str):
    """Return the project's Reactive Cell DAG (auto-scaffolding & executing on first open)."""
    session_dir, _ = get_session_paths(project_id)
    df = load_session_dataframe(session_dir)
    model = load_or_init_context_studio(session_dir, df)
    dag = load_or_init_notebook(session_dir, df, model)
    return {
        "project_id": project_id,
        "rows_count": int(len(df)),
        "cols_count": int(len(df.columns)),
        "columns": [str(c) for c in df.columns],
        "semantic_model": model.to_dict(),
        **dag.to_dict(),
    }


@router.post("/api/projects/{project_id}/notebook/run")
async def run_notebook(project_id: str, request: Request):
    """Execute the full DAG or only dirty_cell_id + downstream dependents."""
    session_dir, _ = get_session_paths(project_id)
    df = load_session_dataframe(session_dir)
    model = load_or_init_context_studio(session_dir, df)
    dag = load_or_init_notebook(session_dir, df, model)

    body: dict[str, Any] = {}
    raw = await request.body()
    if raw:
        body = await request.json()

    dirty_cell_id = body.get("dirty_cell_id")
    updates = body.get("updates") or {}

    if dirty_cell_id and isinstance(updates, dict):
        cell = dag.get_cell(str(dirty_cell_id))
        if not cell:
            raise HTTPException(status_code=404, detail="Cell not found.")
        if "source" in updates:
            cell.source = str(updates["source"])
        if "value" in updates:
            cell.config["value"] = updates["value"]
        if isinstance(updates.get("config"), dict):
            cell.config.update(updates["config"])
        dirty_cell_id = cell.id

    executed = dag.run(load_session_tables(session_dir, df), dirty_cell_id=dirty_cell_id)
    dag.save(session_dir / "notebook.json")
    return {"executed": executed, **dag.to_dict()}


@router.post("/api/projects/{project_id}/notebook/cell")
async def add_notebook_cell(project_id: str, request: Request):
    """Add a new cell (sql, python, chart, kpi, input, markdown) and run its DAG branch."""
    session_dir, _ = get_session_paths(project_id)
    df = load_session_dataframe(session_dir)
    model = load_or_init_context_studio(session_dir, df)
    dag = load_or_init_notebook(session_dir, df, model)

    body = await request.json()
    ctype = str(body.get("cell_type") or "sql").lower()
    cid = str(body.get("id") or f"cell_{ctype}_{uuid.uuid4().hex[:6]}")
    name = str(body.get("name") or cid)
    cell = Cell(
        id=cid,
        name=name,
        cell_type=ctype,
        source=str(body.get("source") or ""),
        config=dict(body.get("config") or {}),
    )
    dag.cells.append(cell)
    executed = dag.run(load_session_tables(session_dir, df), dirty_cell_id=cell.id)
    dag.save(session_dir / "notebook.json")
    return {"added": cell.id, "executed": executed, **dag.to_dict()}


@router.delete("/api/projects/{project_id}/notebook/cell/{cell_id}")
async def delete_notebook_cell(project_id: str, cell_id: str):
    """Delete a cell from the Notebook DAG."""
    session_dir, _ = get_session_paths(project_id)
    df = load_session_dataframe(session_dir)
    model = load_or_init_context_studio(session_dir, df)
    dag = load_or_init_notebook(session_dir, df, model)

    before = len(dag.cells)
    dag.cells = [c for c in dag.cells if c.id != cell_id]
    if len(dag.cells) == before:
        raise HTTPException(status_code=404, detail="Cell not found.")
    dag.infer_dependencies()
    dag.save(session_dir / "notebook.json")
    return {"deleted": cell_id, **dag.to_dict()}
