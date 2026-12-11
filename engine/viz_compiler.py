# Crewlyze v2
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from __future__ import annotations

from typing import Any

import pandas as pd


def compile_chart_spec(df: pd.DataFrame, spec: dict[str, Any]) -> dict[str, Any]:
    """Compile a declarative chart spec into a Plotly figure dict without exec()."""
    ctype = str(spec.get("chart_type") or "bar").lower()
    x_col = spec.get("x")
    y_col = spec.get("y")
    title = str(spec.get("title") or "Chart")
    agg = str(spec.get("aggregation") or "sum").lower()

    if df is None or df.empty or not x_col or x_col not in df.columns:
        return {
            "title": title,
            "question": spec.get("question", ""),
            "fig_json": {"data": [], "layout": {"title": title}},
        }

    trace: dict[str, Any] = {"name": title}
    if ctype == "bar" and y_col and y_col in df.columns:
        grp = df.groupby(x_col, dropna=True)[y_col]
        grouped = (grp.mean() if agg in ("avg", "mean") else grp.sum()).sort_values(ascending=False).head(15)
        trace.update({"type": "bar", "x": [str(v) for v in grouped.index.tolist()], "y": [float(v) for v in grouped.values.tolist()]})
    elif ctype == "line" and y_col and y_col in df.columns:
        tdf = df[[x_col, y_col]].dropna().sort_values(x_col)
        trace.update({
            "type": "scatter",
            "mode": "lines+markers",
            "x": [str(v) for v in tdf[x_col].tolist()],
            "y": [float(v) for v in pd.to_numeric(tdf[y_col], errors="coerce").fillna(0).tolist()],
        })
    elif ctype == "scatter" and y_col and y_col in df.columns:
        sdf = df[[x_col, y_col]].dropna().head(500)
        x_vals = pd.to_numeric(sdf[x_col], errors="coerce").dropna().tolist()
        y_vals = pd.to_numeric(sdf[y_col], errors="coerce").dropna().tolist()
        n = min(len(x_vals), len(y_vals))
        trace.update({"type": "scatter", "mode": "markers", "x": x_vals[:n], "y": y_vals[:n]})
    elif ctype == "box" and y_col and y_col in df.columns:
        trace.update({
            "type": "box",
            "x": df[x_col].astype(str).tolist(),
            "y": pd.to_numeric(df[y_col], errors="coerce").fillna(0).tolist(),
        })
    else:
        vals = pd.to_numeric(df[x_col], errors="coerce").dropna().tolist()
        trace.update({"type": "histogram", "x": vals})

    return {
        "title": title,
        "question": spec.get("question", ""),
        "fig_json": {
            "data": [trace],
            "layout": {"title": title, "xaxis": {"title": x_col}, "yaxis": {"title": y_col or "Count"}},
        },
    }


def compile_kpi_spec(df: pd.DataFrame, spec: dict[str, Any]) -> dict[str, Any]:
    """Compute a declarative KPI Scorecard value deterministically."""
    metric = spec.get("metric")
    agg = str(spec.get("aggregation") or "SUM").upper()
    label = spec.get("label") or (f"{agg} of {metric}" if metric else "KPI")
    val: float = 0.0
    if df is not None and not df.empty and metric and metric in df.columns:
        s = pd.to_numeric(df[metric], errors="coerce").dropna()
        if not s.empty:
            if agg in ("AVG", "MEAN"):
                val = round(float(s.mean()), 4)
            elif agg == "COUNT":
                val = float(len(s))
            else:
                val = round(float(s.sum()), 4)
    return {"metric": metric, "aggregation": agg, "label": label, "value": val}
