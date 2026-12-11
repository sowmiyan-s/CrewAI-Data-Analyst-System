# Crewlyze v2
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request

from agents.threads import run_thread_query
from api.shared import (
    get_session_paths,
    load_or_init_context_studio,
    load_or_init_notebook,
    load_session_dataframe,
)
from config.context import (
    current_llm_api_key,
    current_llm_env_key_name,
    current_llm_model,
    current_llm_provider,
    current_session_id,
)
from engine.dag import Cell

router = APIRouter(tags=["threads"])


def _bind_and_run_thread(
    project_id: str,
    question: str,
    df: Any,
    model: Any,
    use_llm: bool,
    provider: str,
    model_name: str,
    api_key: str,
    env_key_name: str,
) -> dict[str, Any]:
    t_sid = current_session_id.set(project_id)
    t_prov = current_llm_provider.set(provider)
    t_mod = current_llm_model.set(model_name)
    t_key = current_llm_api_key.set(api_key)
    t_ek = current_llm_env_key_name.set(env_key_name)
    try:
        return run_thread_query(question=question, df=df, model=model, use_llm=use_llm)
    finally:
        current_session_id.reset(t_sid)
        current_llm_provider.reset(t_prov)
        current_llm_model.reset(t_mod)
        current_llm_api_key.reset(t_key)
        current_llm_env_key_name.reset(t_ek)


@router.post("/api/projects/{project_id}/threads")
async def query_threads(project_id: str, request: Request):
    """Run a governed Threads question against Context Studio + DuckDB."""
    session_dir, _ = get_session_paths(project_id)
    df = load_session_dataframe(session_dir)
    model = load_or_init_context_studio(session_dir, df)

    body = await request.json()
    question = str(body.get("question") or "").strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    use_llm = bool(body.get("use_llm", True))
    provider = str(body.get("provider") or os.getenv("LLM_PROVIDER", "openai"))
    model_name = str(body.get("model") or os.getenv("LLM_MODEL", "gpt-4o-mini"))
    env_key_name = "OLLAMA_BASE_URL" if provider == "ollama" else ("NVIDIA_API_KEY" if provider in ("nvidia", "minimax") else f"{provider.upper()}_API_KEY")
    api_key = str(body.get("api_key") or os.getenv(env_key_name, ""))

    result = await asyncio.to_thread(
        _bind_and_run_thread,
        project_id,
        question,
        df,
        model,
        use_llm,
        provider,
        model_name,
        api_key,
        env_key_name,
    )

    # Persist thread history
    history_path = session_dir / "threads_history.json"
    history = []
    if history_path.exists():
        try:
            history = json.loads(history_path.read_text(encoding="utf-8"))
        except Exception:
            history = []
    history.append(result)
    history_path.write_text(json.dumps(history[-30:], indent=2), encoding="utf-8")
    return result


@router.get("/api/projects/{project_id}/threads")
async def get_threads_history(project_id: str):
    """Return saved Threads Q&A history for this project."""
    session_dir, _ = get_session_paths(project_id)
    history_path = session_dir / "threads_history.json"
    if not history_path.exists():
        return {"threads": []}
    return {"threads": json.loads(history_path.read_text(encoding="utf-8"))}


@router.post("/api/projects/{project_id}/threads/pin")
async def pin_thread_to_app(project_id: str, request: Request):
    """Pin a Thread's SQL + Chart cells directly into the project's Notebook DAG & Published App."""
    session_dir, _ = get_session_paths(project_id)
    df = load_session_dataframe(session_dir)
    model = load_or_init_context_studio(session_dir, df)
    dag = load_or_init_notebook(session_dir, df, model)

    body = await request.json()
    pin_cells = body.get("pin_cells") or []
    if not isinstance(pin_cells, list) or not pin_cells:
        raise HTTPException(status_code=400, detail="pin_cells must be a non-empty list.")

    added_ids = []
    for raw_cell in pin_cells:
        c = Cell.from_dict(raw_cell)
        dag.cells.append(c)
        added_ids.append(c.id)

    dag.run({"dataset": df}, dirty_cell_id=added_ids[0])
    dag.save(session_dir / "notebook.json")
    return {"pinned": added_ids, **dag.to_dict()}
