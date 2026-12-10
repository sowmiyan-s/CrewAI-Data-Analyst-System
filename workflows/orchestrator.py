# Crewlyze
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

"""
Agentic AI Orchestration Engine.

Provides an isolated, assumption-driven 3-agent + deterministic quant/viz
orchestration pipeline designed to replace static BI dashboards and one-off
scripts without mutating process-wide environment variables.
"""

from __future__ import annotations

import json
import re
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Callable, Optional

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from tools.dataset_tools import auto_coerce_types, read_csv_robust


# ---------------------------------------------------------------------------
# Data Contracts
# ---------------------------------------------------------------------------

@dataclass
class SemanticAssumptions:
    """Explicit, auditable analytical assumptions derived from cleaned data."""
    primary_kpi: Optional[str] = None
    time_column: Optional[str] = None
    time_grain: str = "period"
    column_roles: dict[str, str] = field(default_factory=dict)
    excluded_identifiers: list[str] = field(default_factory=list)
    aggregations: dict[str, str] = field(default_factory=dict)
    assumptions: list[str] = field(default_factory=list)
    hypotheses: list[str] = field(default_factory=list)


@dataclass
class OrchestrationContext:
    """Per-run isolated state container (eliminates global os.environ races)."""
    session_id: str
    csv_path: str
    output_dir: str
    project_goal: str = ""
    use_llm: bool = True
    assumptions_override: Optional[dict[str, Any]] = None
    custom_rules: Optional[list[dict[str, Any]]] = None

    cleaning_actions: list[str] = field(default_factory=list)
    schema_profile: dict[str, Any] = field(default_factory=dict)
    assumptions: SemanticAssumptions = field(default_factory=SemanticAssumptions)
    quant_summary: dict[str, Any] = field(default_factory=dict)
    dashboard_spec: dict[str, Any] = field(default_factory=dict)
    slicers: dict[str, list[str]] = field(default_factory=dict)
    plotly_charts: list[dict[str, Any]] = field(default_factory=list)
    rendered_pngs: list[str] = field(default_factory=list)
    insights: str = ""
    automation_rules: list[dict[str, Any]] = field(default_factory=list)
    triggered_alerts: list[dict[str, Any]] = field(default_factory=list)
    stage_timings: dict[str, float] = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        return data


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

_ID_PATTERN = re.compile(r"(^id$|_id$|^id_|uuid|guid|index$|^row_?num)", re.IGNORECASE)
_KPI_PRIORITY = ("revenue", "sales", "profit", "margin", "amount", "price", "cost", "total", "score", "rate")


def _extract_json_block(text: str) -> Optional[dict[str, Any]]:
    """Extract the first valid JSON object from an LLM response."""
    if not text:
        return None
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL | re.IGNORECASE)
    candidate = fenced.group(1) if fenced else text.strip()
    if not candidate.startswith("{"):
        brace_match = re.search(r"(\{.*\})", candidate, re.DOTALL)
        if not brace_match:
            return None
        candidate = brace_match.group(1)
    try:
        parsed = json.loads(candidate)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


def _is_identifier_column(series: pd.Series, col_name: str, n_rows: int) -> bool:
    """Detect ID/key columns that should never be summed or correlated."""
    if _ID_PATTERN.search(col_name.strip()):
        return True
    if n_rows >= 10 and series.nunique(dropna=True) == n_rows:
        if pd.api.types.is_integer_dtype(series) or pd.api.types.is_object_dtype(series):
            # Monotonic integer sequence or unique string keys
            if pd.api.types.is_integer_dtype(series) and series.is_monotonic_increasing:
                return True
            if pd.api.types.is_object_dtype(series) and not any(k in col_name.lower() for k in _KPI_PRIORITY):
                return True
    return False


def _choose_primary_kpi(numeric_cols: list[str], project_goal: str) -> Optional[str]:
    """Select the most business-relevant numeric target metric."""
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


def _run_single_agent(agent: Any, description: str, expected_output: str) -> str:
    """Execute a single CrewAI agent/task cleanly without mutating global env."""
    from crewai import Crew, Task
    task = Task(agent=agent, description=description, expected_output=expected_output)
    crew = Crew(agents=[agent], tasks=[task], cache=False, verbose=False)
    crew.kickoff()
    if getattr(task, "output", None) and getattr(task.output, "raw", None):
        return str(task.output.raw).strip()
    return str(getattr(task, "output", "") or "").strip()


# ---------------------------------------------------------------------------
# Orchestrator
# ---------------------------------------------------------------------------

class AgenticOrchestrator:
    """
    Assumption-driven multi-stage BI & Automation orchestrator.

    Stages:
      0. Clean & Profile (Deterministic Python)
      1. Semantic Modeler & Assumptions (Agent 1 + Deterministic baseline)
      2. Quant Engine (Deterministic Python driven by Assumptions)
      3. Visualization Architect (Agent 2 + Safe Plotly/Matplotlib Compiler)
      4. Executive Decisions & Automation Rules (Agent 3 + Rule Evaluator)
    """

    def run(
        self,
        ctx: OrchestrationContext,
        on_event: Optional[Callable[[str, dict[str, Any]], None]] = None,
    ) -> OrchestrationContext:
        def _emit(stage: str, status: str, payload: Optional[dict[str, Any]] = None) -> None:
            if on_event:
                on_event(stage, {"status": status, "session_id": ctx.session_id, **(payload or {})})

        raw_df = read_csv_robust(ctx.csv_path)

        # Stage 0: Clean & Profile
        _emit("cleaning_profiling", "started")
        t0 = time.time()
        cleaned_df = self._stage_clean_and_profile(raw_df, ctx)
        ctx.stage_timings["cleaning_profiling"] = round(time.time() - t0, 3)
        _emit("cleaning_profiling", "completed", {"rows": len(cleaned_df), "cols": len(cleaned_df.columns)})

        # Stage 1: Semantic Modeler & Assumptions
        _emit("assumptions", "started")
        t1 = time.time()
        self._stage_semantic_assumptions(cleaned_df, ctx)
        ctx.stage_timings["assumptions"] = round(time.time() - t1, 3)
        _emit("assumptions", "completed", {"primary_kpi": ctx.assumptions.primary_kpi})

        # Stage 2: Deterministic Quant Engine
        _emit("quant_engine", "started")
        t2 = time.time()
        self._stage_quant_engine(cleaned_df, ctx)
        ctx.stage_timings["quant_engine"] = round(time.time() - t2, 3)
        _emit("quant_engine", "completed", {"anomalies": len(ctx.quant_summary.get("anomalies", []))})

        # Stage 3: Visualization Architect & Safe Compiler
        _emit("visualization", "started")
        t3 = time.time()
        self._stage_visualization_architect(cleaned_df, ctx)
        ctx.stage_timings["visualization"] = round(time.time() - t3, 3)
        _emit("visualization", "completed", {"charts": len(ctx.plotly_charts), "pngs": len(ctx.rendered_pngs)})

        # Stage 4: Executive Insights & Automation Rules
        _emit("insights_automation", "started")
        t4 = time.time()
        self._stage_insights_and_automation(ctx)
        ctx.stage_timings["insights_automation"] = round(time.time() - t4, 3)
        _emit("insights_automation", "completed", {"alerts": len(ctx.triggered_alerts)})

        return ctx

    # ------------------------------------------------------------------
    # Stage 0
    # ------------------------------------------------------------------

    def _stage_clean_and_profile(self, df: pd.DataFrame, ctx: OrchestrationContext) -> pd.DataFrame:
        cleaned_df, actions = auto_coerce_types(df)
        ctx.cleaning_actions = actions

        # Persist cleaned CSV back to session directory if inside a session
        cleaned_target = Path(ctx.csv_path)
        if cleaned_target.parent.exists():
            cleaned_df.to_csv(cleaned_target, index=False)

        n_rows = len(cleaned_df)
        columns_meta: dict[str, dict[str, Any]] = {}
        for col in cleaned_df.columns:
            s = cleaned_df[col]
            null_pct = round(float(s.isna().mean() * 100), 2) if n_rows else 0.0
            dtype_str = str(s.dtype)
            is_id = _is_identifier_column(s, str(col), n_rows)
            if is_id:
                role = "identifier"
            elif pd.api.types.is_datetime64_any_dtype(s):
                role = "datetime"
            elif pd.api.types.is_numeric_dtype(s) and not pd.api.types.is_bool_dtype(s):
                role = "metric"
            else:
                role = "dimension"

            columns_meta[str(col)] = {
                "dtype": dtype_str,
                "role_hint": role,
                "null_pct": null_pct,
                "nunique": int(s.nunique(dropna=True)),
            }

        ctx.schema_profile = {
            "rows": n_rows,
            "cols": len(cleaned_df.columns),
            "columns": columns_meta,
        }
        return cleaned_df

    # ------------------------------------------------------------------
    # Stage 1
    # ------------------------------------------------------------------

    def _stage_semantic_assumptions(self, df: pd.DataFrame, ctx: OrchestrationContext) -> None:
        cols_meta = ctx.schema_profile.get("columns", {})
        column_roles = {c: info["role_hint"] for c, info in cols_meta.items()}
        excluded_ids = [c for c, r in column_roles.items() if r == "identifier"]
        metrics = [c for c, r in column_roles.items() if r == "metric"]
        datetimes = [c for c, r in column_roles.items() if r == "datetime"]
        dimensions = [c for c, r in column_roles.items() if r == "dimension"]

        primary_kpi = _choose_primary_kpi(metrics, ctx.project_goal)
        time_col = datetimes[0] if datetimes else None
        aggregations = {
            m: ("AVG" if any(k in m.lower() for k in ("rate", "pct", "ratio", "margin", "score", "avg")) else "SUM")
            for m in metrics
        }

        assumptions_list = [
            f"Operating on cleaned dataset ({len(df):,} rows, {len(df.columns)} columns).",
            f"Excluded identifier columns from numeric aggregation: {excluded_ids or ['None']}.",
            f"Primary target KPI selected: '{primary_kpi}'." if primary_kpi else "No numeric KPI column detected.",
            f"Time axis: '{time_col}'." if time_col else "No datetime column detected; cross-sectional analysis assumed.",
            "Outliers evaluated using 1.5x IQR bounds per metric.",
        ]
        hypotheses = []
        if primary_kpi and dimensions:
            hypotheses.append(f"'{primary_kpi}' varies significantly across '{dimensions[0]}'.")
        if primary_kpi and len(metrics) > 1:
            other = next((m for m in metrics if m != primary_kpi), None)
            if other:
                hypotheses.append(f"'{other}' is a measurable driver of '{primary_kpi}'.")

        base = SemanticAssumptions(
            primary_kpi=primary_kpi,
            time_column=time_col,
            time_grain="period" if time_col else "none",
            column_roles=column_roles,
            excluded_identifiers=excluded_ids,
            aggregations=aggregations,
            assumptions=assumptions_list,
            hypotheses=hypotheses,
        )

        # Optional LLM refinement via Semantic Modeler Agent
        if ctx.use_llm:
            try:
                from agents.modeler import make_modeler_agent
                agent = make_modeler_agent()
                prompt = (
                    f"Business Goal: {ctx.project_goal or 'Executive BI overview'}\n"
                    f"Cleaned Schema Profile: {json.dumps(ctx.schema_profile, indent=2)}\n"
                    f"Baseline Assumptions JSON: {json.dumps(asdict(base), indent=2)}\n\n"
                    "Refine primary_kpi, column_roles, aggregations, assumptions, and hypotheses. "
                    "Return ONLY valid JSON matching the Baseline Assumptions keys."
                )
                raw = _run_single_agent(agent, prompt, "Valid JSON object of SemanticAssumptions.")
                parsed = _extract_json_block(raw)
                if parsed:
                    if parsed.get("primary_kpi") in df.columns:
                        base.primary_kpi = parsed["primary_kpi"]
                    if parsed.get("time_column") in df.columns:
                        base.time_column = parsed["time_column"]
                    if isinstance(parsed.get("assumptions"), list) and parsed["assumptions"]:
                        base.assumptions = [str(x) for x in parsed["assumptions"][:8]]
                    if isinstance(parsed.get("hypotheses"), list) and parsed["hypotheses"]:
                        base.hypotheses = [str(x) for x in parsed["hypotheses"][:6]]
                    if isinstance(parsed.get("excluded_identifiers"), list):
                        base.excluded_identifiers = [c for c in parsed["excluded_identifiers"] if c in df.columns]
            except Exception as exc:
                ctx.errors.append(f"Modeler agent fallback used: {exc}")

        # Apply explicit user overrides last so user intent always wins
        if ctx.assumptions_override:
            ov = ctx.assumptions_override
            if ov.get("primary_kpi") in df.columns:
                base.primary_kpi = ov["primary_kpi"]
            if ov.get("time_column") in df.columns:
                base.time_column = ov["time_column"]
            if isinstance(ov.get("excluded_identifiers"), list):
                base.excluded_identifiers = [c for c in ov["excluded_identifiers"] if c in df.columns]
            if isinstance(ov.get("assumptions"), list):
                base.assumptions = [str(x) for x in ov["assumptions"]]
            if isinstance(ov.get("aggregations"), dict):
                base.aggregations.update(ov["aggregations"])

        ctx.assumptions = base

    # ------------------------------------------------------------------
    # Stage 2
    # ------------------------------------------------------------------

    def _stage_quant_engine(self, df: pd.DataFrame, ctx: OrchestrationContext) -> None:
        excluded = set(ctx.assumptions.excluded_identifiers)
        roles = ctx.assumptions.column_roles
        metrics = [c for c, r in roles.items() if r == "metric" and c not in excluded and c in df.columns]
        dimensions = [c for c, r in roles.items() if r == "dimension" and c not in excluded and c in df.columns]
        kpi = ctx.assumptions.primary_kpi if ctx.assumptions.primary_kpi in df.columns else (metrics[0] if metrics else None)

        # 1. KPI summary stats
        kpi_stats: dict[str, Any] = {}
        for m in metrics[:6]:
            s = pd.to_numeric(df[m], errors="coerce").dropna()
            if s.empty:
                continue
            agg = ctx.assumptions.aggregations.get(m, "SUM")
            kpi_stats[m] = {
                "aggregation": agg,
                "total": round(float(s.sum()), 4),
                "mean": round(float(s.mean()), 4),
                "median": round(float(s.median()), 4),
                "min": round(float(s.min()), 4),
                "max": round(float(s.max()), 4),
            }

        # 2. Correlations (excluding identifiers)
        correlations: list[dict[str, Any]] = []
        if len(metrics) >= 2:
            corr_df = df[metrics].apply(pd.to_numeric, errors="coerce").corr()
            seen = set()
            for c1 in metrics:
                for c2 in metrics:
                    if c1 == c2 or (c2, c1) in seen:
                        continue
                    seen.add((c1, c2))
                    val = corr_df.loc[c1, c2]
                    if pd.notna(val):
                        correlations.append({"x": c1, "y": c2, "r": round(float(val), 4)})
            correlations.sort(key=lambda d: abs(d["r"]), reverse=True)

        # 3. Dimension breakdown for primary KPI
        breakdowns: list[dict[str, Any]] = []
        if kpi and dimensions:
            for dim in dimensions[:3]:
                grouped = (
                    df.groupby(dim, dropna=True)[kpi]
                    .agg(["count", "sum", "mean"])
                    .sort_values("sum", ascending=False)
                )
                if not grouped.empty:
                    top_idx = str(grouped.index[0])
                    bot_idx = str(grouped.index[-1])
                    breakdowns.append({
                        "dimension": dim,
                        "kpi": kpi,
                        "top_segment": top_idx,
                        "top_sum": round(float(grouped.iloc[0]["sum"]), 4),
                        "bottom_segment": bot_idx,
                        "bottom_sum": round(float(grouped.iloc[-1]["sum"]), 4),
                        "segment_count": int(len(grouped)),
                    })

        # 4. IQR Anomaly audit
        anomalies: list[dict[str, Any]] = []
        for m in metrics[:6]:
            s = pd.to_numeric(df[m], errors="coerce").dropna()
            if len(s) < 4:
                continue
            q1, q3 = float(s.quantile(0.25)), float(s.quantile(0.75))
            iqr = q3 - q1
            if iqr <= 0:
                continue
            lower, upper = q1 - 1.5 * iqr, q3 + 1.5 * iqr
            outliers = s[(s < lower) | (s > upper)]
            if len(outliers) > 0:
                anomalies.append({
                    "metric": m,
                    "outlier_count": int(len(outliers)),
                    "outlier_pct": round(float(len(outliers) / len(s) * 100), 2),
                    "lower_bound": round(lower, 4),
                    "upper_bound": round(upper, 4),
                })

        # 5. Temporal trend if time_column present
        trend_summary: Optional[dict[str, Any]] = None
        tcol = ctx.assumptions.time_column
        if tcol and kpi and tcol in df.columns:
            tdf = df[[tcol, kpi]].dropna().sort_values(tcol)
            if len(tdf) >= 2:
                first_v = float(tdf[kpi].iloc[0])
                last_v = float(tdf[kpi].iloc[-1])
                pct_change = ((last_v - first_v) / abs(first_v) * 100.0) if first_v != 0 else 0.0
                trend_summary = {
                    "time_column": tcol,
                    "kpi": kpi,
                    "first_value": round(first_v, 4),
                    "last_value": round(last_v, 4),
                    "overall_change_pct": round(pct_change, 2),
                }

        ctx.quant_summary = {
            "primary_kpi": kpi,
            "kpi_stats": kpi_stats,
            "top_correlations": correlations[:6],
            "dimension_breakdowns": breakdowns,
            "anomalies": anomalies,
            "trend": trend_summary,
        }

    # ------------------------------------------------------------------
    # Stage 3
    # ------------------------------------------------------------------

    def _stage_visualization_architect(self, df: pd.DataFrame, ctx: OrchestrationContext) -> None:
        spec = self._build_default_dashboard_spec(df, ctx)

        if ctx.use_llm:
            try:
                from agents.visualizer import make_visualizer_agent
                agent = make_visualizer_agent()
                prompt = (
                    f"Goal: {ctx.project_goal or 'Executive BI Dashboard'}\n"
                    f"Assumptions: {json.dumps(asdict(ctx.assumptions), indent=2)}\n"
                    f"Quant Summary: {json.dumps(ctx.quant_summary, indent=2)}\n\n"
                    "Refine the dashboard specification JSON with 2-4 kpi_cards and 4-6 charts using ONLY exact "
                    f"column names from {list(df.columns)}. Return ONLY valid JSON."
                )
                raw = _run_single_agent(agent, prompt, "Valid JSON Dashboard Specification.")
                parsed = _extract_json_block(raw)
                if parsed and isinstance(parsed.get("charts"), list) and parsed["charts"]:
                    valid_charts = [
                        c for c in parsed["charts"]
                        if isinstance(c, dict) and c.get("x") in df.columns
                        and (not c.get("y") or c.get("y") in df.columns)
                    ]
                    if valid_charts:
                        spec["charts"] = valid_charts[:6]
                    if isinstance(parsed.get("kpi_cards"), list) and parsed["kpi_cards"]:
                        spec["kpi_cards"] = parsed["kpi_cards"][:4]
            except Exception as exc:
                ctx.errors.append(f"Visualizer agent fallback used: {exc}")

        ctx.dashboard_spec = spec
        ctx.slicers = self._build_slicers_meta(df, ctx)
        ctx.plotly_charts, ctx.rendered_pngs = self._compile_dashboard_spec(df, spec, Path(ctx.output_dir))

    def _build_slicers_meta(self, df: pd.DataFrame, ctx: OrchestrationContext) -> dict[str, list[str]]:
        excluded = set(ctx.assumptions.excluded_identifiers)
        dims = [c for c, r in ctx.assumptions.column_roles.items() if r == "dimension" and c not in excluded and c in df.columns]
        slicers: dict[str, list[str]] = {}
        for dim in dims[:4]:
            vals = [str(v) for v in df[dim].dropna().astype(str).unique().tolist()[:25]]
            if 1 < len(vals) <= 25:
                slicers[dim] = sorted(vals)
        return slicers

    def _build_default_dashboard_spec(self, df: pd.DataFrame, ctx: OrchestrationContext) -> dict[str, Any]:
        kpi = ctx.assumptions.primary_kpi
        tcol = ctx.assumptions.time_column
        excluded = set(ctx.assumptions.excluded_identifiers)
        roles = ctx.assumptions.column_roles
        metrics = [c for c, r in roles.items() if r == "metric" and c not in excluded and c in df.columns]
        dimensions = [c for c, r in roles.items() if r == "dimension" and c not in excluded and c in df.columns]

        kpi_cards = []
        for m, stats in list(ctx.quant_summary.get("kpi_stats", {}).items())[:4]:
            agg = stats["aggregation"]
            val = stats["mean"] if agg == "AVG" else stats["total"]
            kpi_cards.append({"metric": m, "aggregation": agg, "value": val, "label": f"{agg} of {m}"})

        charts: list[dict[str, Any]] = []
        if tcol and kpi:
            charts.append({
                "title": f"{kpi} Trajectory Over {tcol}",
                "chart_type": "line",
                "x": tcol,
                "y": kpi,
                "aggregation": "sum",
                "question": f"How is {kpi} trending over time?",
            })
        for dim in dimensions[:2]:
            if kpi:
                charts.append({
                    "title": f"{kpi} by {dim}",
                    "chart_type": "bar",
                    "x": dim,
                    "y": kpi,
                    "aggregation": ctx.assumptions.aggregations.get(kpi, "sum").lower(),
                    "question": f"Which {dim} segments drive {kpi}?",
                })
        for corr in ctx.quant_summary.get("top_correlations", [])[:2]:
            charts.append({
                "title": f"{corr['y']} vs {corr['x']} (r={corr['r']})",
                "chart_type": "scatter",
                "x": corr["x"],
                "y": corr["y"],
                "aggregation": "none",
                "question": f"How strongly does {corr['x']} move with {corr['y']}?",
            })
        if kpi and len(charts) < 4:
            charts.append({
                "title": f"Distribution of {kpi}",
                "chart_type": "histogram",
                "x": kpi,
                "y": None,
                "aggregation": "count",
                "question": f"What is the spread and skew of {kpi}?",
            })

        return {"kpi_cards": kpi_cards, "charts": charts[:6]}

    def _compile_dashboard_spec(
        self,
        df: pd.DataFrame,
        spec: dict[str, Any],
        output_dir: Optional[Path],
        save_png: bool = True,
    ) -> tuple[list[dict[str, Any]], list[str]]:
        """Safely compile Dashboard Spec into Plotly JSON + PNGs without exec()."""
        if save_png and output_dir is not None:
            output_dir.mkdir(parents=True, exist_ok=True)
        plotly_charts: list[dict[str, Any]] = []
        rendered_pngs: list[str] = []

        for idx, chart in enumerate(spec.get("charts", []), start=1):
            ctype = str(chart.get("chart_type", "bar")).lower()
            x_col = chart.get("x")
            y_col = chart.get("y")
            title = str(chart.get("title") or f"Chart {idx}")
            if not x_col or x_col not in df.columns:
                continue

            fig = None
            ax = None
            if save_png:
                fig, ax = plt.subplots(figsize=(8, 4.5), dpi=130)
            trace: dict[str, Any] = {"name": title}

            try:
                if ctype == "bar" and y_col and y_col in df.columns:
                    agg_mode = str(chart.get("aggregation") or "sum").lower()
                    grp = df.groupby(x_col, dropna=True)[y_col]
                    grouped = (grp.mean() if agg_mode in ("avg", "mean") else grp.sum()).sort_values(ascending=False).head(12)
                    x_vals = [str(v) for v in grouped.index.tolist()]
                    y_vals = [float(v) for v in grouped.values.tolist()]
                    if ax is not None:
                        ax.bar(x_vals, y_vals, color="#4f46e5")
                        ax.tick_params(axis="x", rotation=30)
                    trace.update({"type": "bar", "x": x_vals, "y": y_vals})
                elif ctype == "box" and y_col and y_col in df.columns:
                    cats = df[x_col].dropna().astype(str).unique().tolist()[:10]
                    box_groups = [pd.to_numeric(df[df[x_col].astype(str) == c][y_col], errors="coerce").dropna().tolist() for c in cats]
                    if ax is not None and any(box_groups):
                        ax.boxplot(box_groups, labels=cats)
                        ax.tick_params(axis="x", rotation=30)
                    trace.update({"type": "box", "x": df[x_col].astype(str).tolist(), "y": pd.to_numeric(df[y_col], errors="coerce").fillna(0).tolist()})
                elif ctype == "line" and y_col and y_col in df.columns:
                    tdf = df[[x_col, y_col]].dropna().sort_values(x_col)
                    x_vals = [str(v) for v in tdf[x_col].tolist()]
                    y_vals = [float(v) for v in pd.to_numeric(tdf[y_col], errors="coerce").fillna(0).tolist()]
                    if ax is not None:
                        ax.plot(x_vals, y_vals, marker="o", color="#06b6d4", linewidth=2)
                        ax.tick_params(axis="x", rotation=30)
                    trace.update({"type": "scatter", "mode": "lines+markers", "x": x_vals, "y": y_vals})
                elif ctype == "scatter" and y_col and y_col in df.columns:
                    sdf = df[[x_col, y_col]].dropna().head(500)
                    x_vals = pd.to_numeric(sdf[x_col], errors="coerce").dropna().tolist()
                    y_vals = pd.to_numeric(sdf[y_col], errors="coerce").dropna().tolist()
                    n = min(len(x_vals), len(y_vals))
                    if ax is not None:
                        ax.scatter(x_vals[:n], y_vals[:n], alpha=0.7, color="#8b5cf6")
                    trace.update({"type": "scatter", "mode": "markers", "x": x_vals[:n], "y": y_vals[:n]})
                else:
                    vals = pd.to_numeric(df[x_col], errors="coerce").dropna().tolist()
                    if ax is not None and vals:
                        ax.hist(vals, bins=min(20, max(5, len(set(vals)))), color="#10b981", edgecolor="white")
                    trace.update({"type": "histogram", "x": vals})

                if save_png and fig is not None and ax is not None and output_dir is not None:
                    ax.set_title(title, fontsize=11, fontweight="bold")
                    ax.set_xlabel(str(x_col))
                    if y_col:
                        ax.set_ylabel(str(y_col))
                    ax.grid(alpha=0.25, linestyle="--")
                    fig.tight_layout()
                    png_path = output_dir / f"orchestrated_chart_{idx}.png"
                    fig.savefig(png_path)
                    rendered_pngs.append(str(png_path))

                plotly_charts.append({
                    "title": title,
                    "question": chart.get("question", ""),
                    "data": [trace],
                    "layout": {"title": title, "xaxis": {"title": x_col}, "yaxis": {"title": y_col or "Count"}},
                })
            finally:
                if fig is not None:
                    plt.close(fig)

        return plotly_charts, rendered_pngs

    # ------------------------------------------------------------------
    # Stage 4
    # ------------------------------------------------------------------

    def _stage_insights_and_automation(self, ctx: OrchestrationContext) -> None:
        kpi = ctx.assumptions.primary_kpi
        anomalies = ctx.quant_summary.get("anomalies", [])
        breakdowns = ctx.quant_summary.get("dimension_breakdowns", [])
        trend = ctx.quant_summary.get("trend")

        # Deterministic automation rules derived from quant baseline
        rules: list[dict[str, Any]] = []
        if anomalies:
            top_anom = anomalies[0]
            rules.append({
                "id": "anomaly_rate_guard",
                "metric": f"{top_anom['metric']}_outlier_pct",
                "actual_value": top_anom["outlier_pct"],
                "operator": ">",
                "threshold": 5.0,
                "severity": "warning",
                "action": f"Audit {top_anom['outlier_count']} outlier records in '{top_anom['metric']}'.",
            })
        if trend and kpi:
            rules.append({
                "id": "kpi_drop_guard",
                "metric": f"{kpi}_overall_change_pct",
                "actual_value": trend["overall_change_pct"],
                "operator": "<",
                "threshold": -5.0,
                "severity": "critical",
                "action": f"Investigate '{kpi}' decline ({trend['overall_change_pct']}%).",
            })

        # Evaluate user-defined custom threshold rules against quant_summary
        kpi_stats = ctx.quant_summary.get("kpi_stats", {})
        for idx, cr in enumerate(ctx.custom_rules or [], start=1):
            metric = str(cr.get("metric") or "").strip()
            agg = str(cr.get("agg") or "mean").lower()
            op = str(cr.get("operator") or "<").strip()
            if metric not in kpi_stats or op not in (">", "<", ">=", "<="):
                continue
            stat_key = "total" if agg == "sum" else ("mean" if agg in ("mean", "avg") else agg)
            if stat_key not in kpi_stats[metric]:
                continue
            actual = float(kpi_stats[metric][stat_key])
            thresh = float(cr.get("threshold", 0))
            rules.append({
                "id": str(cr.get("id") or f"custom_rule_{idx}"),
                "metric": f"{metric} ({stat_key})",
                "actual_value": actual,
                "operator": op,
                "threshold": thresh,
                "severity": str(cr.get("severity") or "warning"),
                "action": str(cr.get("action") or f"Custom rule triggered on '{metric}' ({actual} {op} {thresh})."),
            })

        triggered = []
        for rule in rules:
            val = float(rule["actual_value"])
            thresh = float(rule["threshold"])
            op = rule["operator"]
            matched = (
                (op == ">" and val > thresh)
                or (op == "<" and val < thresh)
                or (op == ">=" and val >= thresh)
                or (op == "<=" and val <= thresh)
            )
            if matched:
                triggered.append(rule)

        ctx.automation_rules = rules
        ctx.triggered_alerts = triggered

        # Executive brief (LLM-refined or deterministic)
        lines = [f"### Executive Brief (Goal: {ctx.project_goal or 'BI Overview'})"]
        if kpi and kpi in ctx.quant_summary.get("kpi_stats", {}):
            st = ctx.quant_summary["kpi_stats"][kpi]
            lines.append(f"- **Primary KPI (`{kpi}`)**: Total `{st['total']}`, Mean `{st['mean']}`, Median `{st['median']}`.")
        if breakdowns:
            b = breakdowns[0]
            lines.append(
                f"- **Top vs Bottom Segment (`{b['dimension']}`)**: `{b['top_segment']}` leads (`{b['top_sum']}`) "
                f"vs `{b['bottom_segment']}` (`{b['bottom_sum']}`)."
            )
        if anomalies:
            lines.append(f"- **Risk & Outliers**: Detected {sum(a['outlier_count'] for a in anomalies)} statistical outlier(s) across {len(anomalies)} metric(s).")
        if trend:
            lines.append(f"- **Trend (`{trend['time_column']}`)**: `{kpi}` moved `{trend['overall_change_pct']}%` across the observed span.")

        deterministic_brief = "\n".join(lines)
        ctx.insights = deterministic_brief

        if ctx.use_llm:
            try:
                from agents.insights import make_insights_agent
                agent = make_insights_agent()
                prompt = (
                    f"Assumptions: {json.dumps(ctx.assumptions.assumptions)}\n"
                    f"Quant Findings: {json.dumps(ctx.quant_summary, indent=2)}\n"
                    f"Dashboard Charts: {[c.get('title') for c in ctx.dashboard_spec.get('charts', [])]}\n\n"
                    "Produce 3-5 concise, action-oriented executive insights quoting exact numbers."
                )
                llm_out = _run_single_agent(agent, prompt, "Executive markdown brief.")
                if llm_out and len(llm_out) > 60:
                    ctx.insights = llm_out
            except Exception as exc:
                ctx.errors.append(f"Insights agent fallback used: {exc}")


def run_agentic_orchestration(
    session_dir: Path,
    output_dir: Path,
    session_id: str,
    project_goal: str = "",
    use_llm: bool = True,
    assumptions_override: Optional[dict[str, Any]] = None,
    custom_rules: Optional[list[dict[str, Any]]] = None,
) -> dict[str, Any]:
    """Run AgenticOrchestrator for a session and persist artifacts to disk."""
    csv_path = session_dir / "cleaned.csv"
    if not csv_path.exists():
        csv_path = session_dir / "original_upload.csv"
    if not csv_path.exists():
        raise FileNotFoundError(f"No dataset found in {session_dir}")

    ctx = OrchestrationContext(
        session_id=session_id,
        csv_path=str(csv_path),
        output_dir=str(output_dir),
        project_goal=project_goal,
        use_llm=use_llm,
        assumptions_override=assumptions_override,
        custom_rules=custom_rules,
    )
    orchestrator = AgenticOrchestrator()
    orchestrator.run(ctx)

    result = ctx.to_dict()
    (session_dir / "assumptions.json").write_text(
        json.dumps(asdict(ctx.assumptions), indent=2), encoding="utf-8"
    )
    (session_dir / "orchestration_result.json").write_text(
        json.dumps(result, indent=2), encoding="utf-8"
    )
    return result


def slice_dashboard(session_dir: Path, filters: dict[str, Any]) -> dict[str, Any]:
    """Filter cleaned.csv by dimension slicers and recompile KPI cards & Plotly charts without LLM calls."""
    csv_path = session_dir / "cleaned.csv"
    orch_path = session_dir / "orchestration_result.json"
    if not csv_path.exists() or not orch_path.exists():
        raise FileNotFoundError("Session data or orchestration result not found.")

    df = read_csv_robust(str(csv_path))
    orch_data = json.loads(orch_path.read_text(encoding="utf-8"))
    spec = orch_data.get("dashboard_spec", {})
    aggregations = orch_data.get("assumptions", {}).get("aggregations", {})

    filtered_df = df.copy()
    for col, val in (filters or {}).items():
        if col not in filtered_df.columns or val in (None, "", "ALL"):
            continue
        if isinstance(val, list):
            filtered_df = filtered_df[filtered_df[col].astype(str).isin([str(v) for v in val])]
        else:
            filtered_df = filtered_df[filtered_df[col].astype(str) == str(val)]

    kpi_cards = []
    for card in spec.get("kpi_cards", []):
        m = card.get("metric")
        agg = str(card.get("aggregation") or aggregations.get(m, "SUM")).upper()
        if m and m in filtered_df.columns:
            s = pd.to_numeric(filtered_df[m], errors="coerce").dropna()
            val = 0.0 if s.empty else (round(float(s.mean()), 4) if agg == "AVG" else round(float(s.sum()), 4))
            kpi_cards.append({**card, "value": val})

    plotly_charts, _ = AgenticOrchestrator()._compile_dashboard_spec(filtered_df, spec, None, save_png=False)
    return {
        "rows_count": int(len(filtered_df)),
        "kpi_cards": kpi_cards,
        "plotly_charts": [
            {
                "title": c.get("title", "Chart"),
                "question": c.get("question", ""),
                "fig_json": {"data": c["data"], "layout": c["layout"]},
            }
            for c in plotly_charts
        ],
    }
