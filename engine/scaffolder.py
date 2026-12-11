# Crewlyze v2
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from __future__ import annotations

import re

import pandas as pd

from context_studio.models import SemanticModel
from engine.dag import Cell, NotebookDAG


def _safe_ident(name: str) -> str:
    return re.sub(r"[^a-zA-Z0-9_]", "_", name).strip("_") or "col"


def scaffold_notebook(df: pd.DataFrame, model: SemanticModel, project_goal: str = "") -> NotebookDAG:
    """
    Deterministically scaffold a starter Hex-style Reactive Notebook DAG
    from a cleaned DataFrame and Context Studio SemanticModel.
    """
    cells: list[Cell] = []
    excluded = set(model.excluded_identifiers)
    dims = [c for c, r in model.column_roles.items() if r == "dimension" and c not in excluded and c in df.columns]
    metrics = [c for c, r in model.column_roles.items() if r == "metric" and c not in excluded and c in df.columns]

    # 1. Input slicer cells for top 2 low-cardinality dimensions
    where_clauses: list[str] = []
    for dim in dims[:2]:
        vals = sorted([str(v) for v in df[dim].dropna().astype(str).unique().tolist()[:25]])
        if 1 < len(vals) <= 25:
            pname = f"filter_{_safe_ident(dim)}"
            cells.append(Cell(
                id=f"cell_{pname}",
                name=pname,
                cell_type="input",
                config={"label": dim, "options": ["ALL", *vals], "value": "ALL"},
            ))
            quoted_col = f'"{dim}"'
            where_clauses.append(f"({{{{{pname}}}}} IS NULL OR CAST({quoted_col} AS VARCHAR) = {{{{{pname}}}}})")

    # 1b. Date-range input slicer cells if time_column exists
    if model.time_column and model.time_column in df.columns:
        tcol_q = f'"{model.time_column}"'
        cells.append(Cell(
            id="cell_date_from",
            name="date_from",
            cell_type="input",
            config={"label": f"{model.time_column} From", "input_type": "date", "value": ""},
        ))
        cells.append(Cell(
            id="cell_date_to",
            name="date_to",
            cell_type="input",
            config={"label": f"{model.time_column} To", "input_type": "date", "value": ""},
        ))
        where_clauses.append(f"({{{{date_from}}}} IS NULL OR CAST({tcol_q} AS VARCHAR) >= {{{{date_from}}}})")
        where_clauses.append(f"({{{{date_to}}}} IS NULL OR CAST({tcol_q} AS VARCHAR) <= {{{{date_to}}}})")

    # 2. Core SQL filtering cell
    where_sql = f"\nWHERE {' AND '.join(where_clauses)}" if where_clauses else ""
    cells.append(Cell(
        id="cell_filtered_data",
        name="filtered_data",
        cell_type="sql",
        source=f"SELECT * FROM dataset{where_sql}",
    ))

    # 3. KPI Scorecard cells (up to 4 metrics)
    for m in metrics[:4]:
        agg = model.aggregations.get(m, "SUM")
        cells.append(Cell(
            id=f"cell_kpi_{_safe_ident(m)}",
            name=f"kpi_{_safe_ident(m)}",
            cell_type="kpi",
            config={
                "source_cell": "filtered_data",
                "metric": m,
                "aggregation": agg,
                "label": f"{agg} of {m}",
            },
        ))

    # 4. Interactive Chart cells
    kpi = model.primary_kpi or (metrics[0] if metrics else None)
    tcol = model.time_column
    if tcol and kpi:
        cells.append(Cell(
            id="cell_chart_trend",
            name="chart_trend",
            cell_type="chart",
            config={
                "source_cell": "filtered_data",
                "chart_type": "line",
                "x": tcol,
                "y": kpi,
                "aggregation": model.aggregations.get(kpi, "SUM").lower(),
                "title": f"{kpi} Over {tcol}",
                "question": f"How does {kpi} trend over {tcol}?",
            },
        ))

    for idx, dim in enumerate(dims[:2], start=1):
        if kpi:
            cells.append(Cell(
                id=f"cell_chart_dim_{idx}",
                name=f"chart_dim_{idx}",
                cell_type="chart",
                config={
                    "source_cell": "filtered_data",
                    "chart_type": "bar",
                    "x": dim,
                    "y": kpi,
                    "aggregation": model.aggregations.get(kpi, "SUM").lower(),
                    "title": f"{kpi} by {dim}",
                    "question": f"Which {dim} segments drive {kpi}?",
                },
            ))

    if len(metrics) >= 2 and kpi:
        other = next((m for m in metrics if m != kpi), None)
        if other:
            cells.append(Cell(
                id="cell_chart_corr",
                name="chart_corr",
                cell_type="chart",
                config={
                    "source_cell": "filtered_data",
                    "chart_type": "scatter",
                    "x": other,
                    "y": kpi,
                    "title": f"{kpi} vs {other}",
                    "question": f"Relationship between {other} and {kpi}",
                },
            ))

    if kpi:
        cells.append(Cell(
            id="cell_chart_dist",
            name="chart_dist",
            cell_type="chart",
            config={
                "source_cell": "filtered_data",
                "chart_type": "histogram",
                "x": kpi,
                "title": f"Distribution of {kpi}",
                "question": f"Distribution spread of {kpi}",
            },
        ))

    dag = NotebookDAG(cells)
    dag.infer_dependencies()
    return dag
