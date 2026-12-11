# Crewlyze v2
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from __future__ import annotations

from fastapi import APIRouter, Request

from api.shared import (
    get_session_paths,
    load_or_init_context_studio,
    load_session_dataframe,
)
from context_studio.models import SemanticModel
from context_studio.profiler import build_semantic_model

router = APIRouter(tags=["context-studio"])


@router.get("/api/projects/{project_id}/context-studio")
async def get_context_studio(project_id: str):
    """Return the project's governed Context Studio SemanticModel."""
    session_dir, _ = get_session_paths(project_id)
    df = load_session_dataframe(session_dir)
    model = load_or_init_context_studio(session_dir, df)
    return model.to_dict()


@router.put("/api/projects/{project_id}/context-studio")
async def update_context_studio(project_id: str, request: Request):
    """Update Context Studio rules, primary KPI, excluded IDs, or glossary."""
    session_dir, _ = get_session_paths(project_id)
    df = load_session_dataframe(session_dir)
    current = load_or_init_context_studio(session_dir, df)
    body = await request.json()

    merged = SemanticModel.from_dict({**current.to_dict(), **body})
    refreshed = build_semantic_model(df, existing=merged)
    if "workspace_rules" in body:
        refreshed.workspace_rules = [str(r) for r in body["workspace_rules"]]
    if "assumptions" in body:
        refreshed.assumptions = [str(a) for a in body["assumptions"]]
    if "glossary" in body and isinstance(body["glossary"], dict):
        refreshed.glossary = {str(k): str(v) for k, v in body["glossary"].items()}

    refreshed.save(session_dir / "semantic_model.json")
    return refreshed.to_dict()
