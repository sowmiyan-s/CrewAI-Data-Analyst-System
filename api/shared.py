# Crewlyze v2
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Tuple

import pandas as pd
from fastapi import HTTPException

from context_studio.models import SemanticModel
from context_studio.profiler import build_semantic_model
from engine.dag import NotebookDAG
from engine.scaffolder import scaffold_notebook
from tools.dataset_tools import auto_coerce_types, read_csv_robust

_SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")


def get_session_paths(project_id: str) -> Tuple[Path, Path]:
    """Validate project_id and return (session_dir, output_dir)."""
    if not _SAFE_ID_RE.match(project_id or ""):
        raise HTTPException(status_code=400, detail="Invalid project ID.")
    user_home = Path.home() / ".crewlyze"
    data_dir = Path(os.getenv("CREWLYZE_DATA_DIR", str(user_home / "data")))
    outputs_dir = Path(os.getenv("CREWLYZE_OUTPUTS_DIR", str(user_home / "outputs")))
    session_dir = (data_dir / "sessions" / project_id).resolve()
    output_dir = (outputs_dir / project_id).resolve()
    return session_dir, output_dir


def load_session_dataframe(session_dir: Path) -> pd.DataFrame:
    """Load cleaned.csv (or coerce original_upload.csv on first access)."""
    cleaned_path = session_dir / "cleaned.csv"
    orig_path = session_dir / "original_upload.csv"
    if cleaned_path.exists():
        return read_csv_robust(str(cleaned_path))
    if orig_path.exists():
        raw_df = read_csv_robust(str(orig_path))
        cleaned_df, _ = auto_coerce_types(raw_df)
        cleaned_df.to_csv(cleaned_path, index=False)
        return cleaned_df
    raise HTTPException(status_code=404, detail="Dataset not found for this project.")


def load_or_init_context_studio(session_dir: Path, df: pd.DataFrame) -> SemanticModel:
    """Load semantic_model.json or initialize it from cleaned data."""
    model_path = session_dir / "semantic_model.json"
    if model_path.exists():
        return SemanticModel.load(model_path)

    goal = ""
    meta_path = session_dir / "metadata.json"
    if meta_path.exists():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            goal = meta.get("optimized_goal") or meta.get("goal") or ""
        except Exception:
            pass

    model = build_semantic_model(df, project_goal=goal)
    model.save(model_path)
    return model


def load_session_tables(session_dir: Path, primary_df: pd.DataFrame) -> dict[str, pd.DataFrame]:
    """Load `dataset` plus all CSV tables in session_dir for multi-table DuckDB SQL joins."""
    tables: dict[str, pd.DataFrame] = {"dataset": primary_df}
    for csv_file in sorted(session_dir.glob("*.csv")):
        stem = csv_file.stem
        if stem in ("original", "original_upload", "cleaned"):
            continue
        safe_name = re.sub(r"[^a-zA-Z0-9_]", "_", stem)
        if safe_name and safe_name not in tables:
            try:
                tables[safe_name] = read_csv_robust(str(csv_file))
            except Exception:
                pass
    return tables


def load_or_init_notebook(session_dir: Path, df: pd.DataFrame, model: SemanticModel) -> NotebookDAG:
    """Load notebook.json or scaffold + execute a starter Hex-style DAG."""
    nb_path = session_dir / "notebook.json"
    if nb_path.exists():
        return NotebookDAG.load(nb_path)

    dag = scaffold_notebook(df, model)
    dag.run(load_session_tables(session_dir, df))
    dag.save(nb_path)
    return dag
