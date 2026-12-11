# Crewlyze v2
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from __future__ import annotations

import re
from typing import Any, Optional

import pandas as pd

from context_studio.models import MetricDef, SemanticModel

_ID_PATTERN = re.compile(r"(^id$|_id$|^id_|uuid|guid|index$|^row_?num)", re.IGNORECASE)
_KPI_PRIORITY = ("revenue", "sales", "profit", "margin", "amount", "price", "cost", "total", "score", "rate")


def is_identifier_column(series: pd.Series, col_name: str, n_rows: int) -> bool:
    """Detect ID/key columns that must never be summed or correlated."""
    if _ID_PATTERN.search(col_name.strip()):
        return True
    if n_rows >= 10 and series.nunique(dropna=True) == n_rows:
        if pd.api.types.is_integer_dtype(series) and series.is_monotonic_increasing:
            return True
        if pd.api.types.is_object_dtype(series) and not any(k in col_name.lower() for k in _KPI_PRIORITY):
            return True
    return False


def choose_primary_kpi(numeric_cols: list[str], project_goal: str = "") -> Optional[str]:
    """Select the highest-priority business KPI column."""
    if not numeric_cols:
        return None
    goal_lower = (project_goal or "").lower()
    for col in numeric_cols:
        if col.lower() in goal_lower:
            return col
    for kw in _KPI_PRIORITY:
        for col in numeric_cols:
            if kw in col.lower():
                return col
    return numeric_cols[0]


def profile_dataframe(df: pd.DataFrame) -> dict[str, Any]:
    """Build deterministic schema & statistical profile for cleaned data."""
    n_rows = len(df)
    columns_meta: dict[str, dict[str, Any]] = {}
    for col in df.columns:
        s = df[col]
        if is_identifier_column(s, str(col), n_rows):
            role = "identifier"
        elif pd.api.types.is_datetime64_any_dtype(s):
            role = "datetime"
        elif pd.api.types.is_numeric_dtype(s) and not pd.api.types.is_bool_dtype(s):
            role = "metric"
        else:
            # Detect ISO/standard date strings when loading pre-saved CSVs
            sample = s.dropna().astype(str).head(20)
            is_date_str = False
            if not sample.empty and re.search(r"date|time|month|year|day|period", str(col), re.IGNORECASE):
                parsed = pd.to_datetime(sample, errors="coerce")
                if parsed.notna().mean() >= 0.8:
                    is_date_str = True
            role = "datetime" if is_date_str else "dimension"
        columns_meta[str(col)] = {
            "dtype": str(s.dtype),
            "role_hint": role,
            "null_pct": round(float(s.isna().mean() * 100), 2) if n_rows else 0.0,
            "nunique": int(s.nunique(dropna=True)),
        }
    return {"rows": n_rows, "cols": len(df.columns), "columns": columns_meta}


def build_semantic_model(
    df: pd.DataFrame,
    project_goal: str = "",
    existing: Optional[SemanticModel] = None,
) -> SemanticModel:
    """Construct or refresh a Context Studio SemanticModel from a cleaned DataFrame."""
    schema = profile_dataframe(df)
    cols_meta = schema["columns"]
    column_roles = {c: info["role_hint"] for c, info in cols_meta.items()}
    excluded_ids = [c for c, r in column_roles.items() if r == "identifier"]
    metrics_cols = [c for c, r in column_roles.items() if r == "metric"]
    datetimes = [c for c, r in column_roles.items() if r == "datetime"]
    dimensions = [c for c, r in column_roles.items() if r == "dimension"]

    primary_kpi = choose_primary_kpi(metrics_cols, project_goal)
    time_col = datetimes[0] if datetimes else None
    aggregations = {
        m: ("AVG" if any(k in m.lower() for k in ("rate", "pct", "ratio", "margin", "score", "avg")) else "SUM")
        for m in metrics_cols
    }
    metric_defs = [
        MetricDef(
            name=m,
            expression=f"{aggregations[m]}({m})",
            aggregation=aggregations[m],
            description=f"{aggregations[m]} of {m}",
        )
        for m in metrics_cols[:8]
    ]
    assumptions = [
        f"Operating on cleaned dataset ({len(df):,} rows, {len(df.columns)} columns).",
        f"Excluded identifier columns from numeric aggregation: {excluded_ids or ['None']}.",
        f"Primary target KPI selected: '{primary_kpi}'." if primary_kpi else "No numeric KPI column detected.",
        f"Time axis: '{time_col}'." if time_col else "Cross-sectional dataset (no datetime column).",
        "Outliers audited using 1.5x IQR bounds.",
    ]
    hypotheses = []
    if primary_kpi and dimensions:
        hypotheses.append(f"'{primary_kpi}' varies meaningfully across '{dimensions[0]}'.")
    if primary_kpi and len(metrics_cols) > 1:
        other = next((m for m in metrics_cols if m != primary_kpi), None)
        if other:
            hypotheses.append(f"'{other}' is a measurable driver of '{primary_kpi}'.")

    model = SemanticModel(
        primary_kpi=primary_kpi,
        time_column=time_col,
        time_grain="period" if time_col else "none",
        column_roles=column_roles,
        excluded_identifiers=excluded_ids,
        aggregations=aggregations,
        metrics=metric_defs,
        workspace_rules=list(existing.workspace_rules) if existing else [],
        assumptions=assumptions,
        hypotheses=hypotheses,
        glossary=dict(existing.glossary) if existing else {},
    )
    if existing:
        if existing.primary_kpi in df.columns:
            model.primary_kpi = existing.primary_kpi
        if existing.time_column in df.columns:
            model.time_column = existing.time_column
        if existing.excluded_identifiers:
            model.excluded_identifiers = [c for c in existing.excluded_identifiers if c in df.columns]
        if existing.aggregations:
            model.aggregations.update({k: v for k, v in existing.aggregations.items() if k in df.columns})
    return model
