# Crewlyze v2
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from __future__ import annotations

import json
import re
import uuid
from typing import Any, Callable, Optional

import pandas as pd

from context_studio.models import SemanticModel
from engine.dag import Cell
from engine.sql_runner import execute_sql_cell
from engine.viz_compiler import compile_chart_spec


def _extract_json(text: str) -> Optional[dict[str, Any]]:
    if not text:
        return None
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL | re.IGNORECASE)
    candidate = fenced.group(1) if fenced else text.strip()
    if not candidate.startswith("{"):
        m = re.search(r"(\{.*\})", candidate, re.DOTALL)
        if not m:
            return None
        candidate = m.group(1)
    try:
        obj = json.loads(candidate)
        return obj if isinstance(obj, dict) else None
    except Exception:
        return None


def _summarize_real_dataframe(
    question: str,
    res_df: pd.DataFrame,
    target_dim: Optional[str] = None,
    target_metric: Optional[str] = None,
) -> str:
    """Build a concise, factual summary strictly from real query results (no filler)."""
    if res_df is None or res_df.empty:
        return "Query executed against the live dataset and returned 0 matching rows."

    n_rows = len(res_df)
    cols = list(res_df.columns)

    if target_dim and target_dim in cols and len(cols) >= 2:
        val_col = target_metric if target_metric in cols else cols[1]
        top_row = res_df.iloc[0]
        bot_row = res_df.iloc[-1]
        top_val = top_row[val_col]
        bot_val = bot_row[val_col]
        top_fmt = f"{float(top_val):,.2f}" if isinstance(top_val, (int, float)) else str(top_val)
        bot_fmt = f"{float(bot_val):,.2f}" if isinstance(bot_val, (int, float)) else str(bot_val)
        return (
            f"Across **{n_rows}** `{target_dim}` groups, **{top_row[target_dim]}** leads `{val_col}` "
            f"at **{top_fmt}**, while **{bot_row[target_dim]}** is lowest at **{bot_fmt}**."
        )

    num_cols = [c for c in cols if pd.api.types.is_numeric_dtype(res_df[c])]
    if num_cols:
        mc = num_cols[0]
        s = pd.to_numeric(res_df[mc], errors="coerce").dropna()
        if not s.empty:
            return (
                f"Returned **{n_rows}** rows. `{mc}` totals **{s.sum():,.2f}** "
                f"(mean **{s.mean():,.2f}**, min **{s.min():,.2f}**, max **{s.max():,.2f}**)."
            )

    return f"Returned **{n_rows}** rows across columns: {', '.join(str(c) for c in cols[:6])}."


def _deterministic_thread_plan(
    question: str,
    df: pd.DataFrame,
    model: SemanticModel,
) -> dict[str, Any]:
    """Build a safe, governed SQL + Chart plan from real schema columns."""
    q_lower = (question or "").lower()
    excluded = set(model.excluded_identifiers)
    metrics = [c for c, r in model.column_roles.items() if r == "metric" and c not in excluded and c in df.columns]
    dims = [c for c, r in model.column_roles.items() if r == "dimension" and c not in excluded and c in df.columns]

    target_metric = next((m for m in metrics if m.lower() in q_lower), model.primary_kpi or (metrics[0] if metrics else None))
    target_dim = next((d for d in dims if d.lower() in q_lower), dims[0] if dims else None)

    if target_dim and target_metric:
        agg = model.aggregations.get(target_metric, "SUM")
        fn = "AVG" if agg == "AVG" else "SUM"
        sql = (
            f'SELECT "{target_dim}" AS "{target_dim}", {fn}("{target_metric}") AS "{target_metric}" '
            f'FROM dataset GROUP BY 1 ORDER BY 2 DESC LIMIT 15'
        )
        chart = {
            "title": f"{fn}({target_metric}) by {target_dim}",
            "chart_type": "bar",
            "x": target_dim,
            "y": target_metric,
            "aggregation": fn.lower(),
            "question": question,
        }
    elif target_metric:
        sql = (
            f'SELECT COUNT(*) AS row_count, SUM("{target_metric}") AS total_{target_metric}, '
            f'AVG("{target_metric}") AS avg_{target_metric} FROM dataset'
        )
        chart = {
            "title": f"Distribution of {target_metric}",
            "chart_type": "histogram",
            "x": target_metric,
            "question": question,
        }
    else:
        sql = "SELECT * FROM dataset LIMIT 25"
        chart = {"title": "Dataset Sample", "chart_type": "histogram", "x": str(df.columns[0]) if len(df.columns) else ""}

    return {"sql": sql, "chart": chart, "target_dim": target_dim, "target_metric": target_metric, "answer": ""}


def _build_followups(df: pd.DataFrame, model: SemanticModel) -> list[str]:
    excluded = set(model.excluded_identifiers)
    metrics = [c for c, r in model.column_roles.items() if r == "metric" and c not in excluded and c in df.columns]
    dims = [c for c, r in model.column_roles.items() if r == "dimension" and c not in excluded and c in df.columns]
    suggestions: list[str] = []
    kpi = model.primary_kpi or (metrics[0] if metrics else None)
    if kpi and dims:
        for d in dims[:2]:
            suggestions.append(f"Break down {kpi} by {d}")
    if model.time_column and kpi:
        suggestions.append(f"Show {kpi} trend over {model.time_column}")
    if len(metrics) >= 2 and kpi:
        other = next((m for m in metrics if m != kpi), None)
        if other:
            suggestions.append(f"Compare {kpi} and {other}")
    return suggestions[:3]


def run_thread_query(
    question: str,
    df: pd.DataFrame,
    model: SemanticModel,
    use_llm: bool = True,
    tables: Optional[dict[str, pd.DataFrame]] = None,
    on_step: Optional[Callable[[str, dict[str, Any]], None]] = None,
) -> dict[str, Any]:
    """
    Answer a natural-language business question grounded strictly in Context Studio
    and execute the generated DuckDB SQL + chart deterministically against real tables.
    """
    def _emit(step: str, detail: str, extra: Optional[dict[str, Any]] = None) -> None:
        if on_step:
            on_step("step", {"step": step, "detail": detail, **(extra or {})})

    all_tables = dict(tables or {"dataset": df})
    table_schemas = {tname: list(tdf.columns) for tname, tdf in all_tables.items()}

    _emit("inspecting_schema", f"Inspecting {len(all_tables)} table(s) and Context Studio rules ({len(df):,} rows).")
    plan = _deterministic_thread_plan(question, df, model)

    if use_llm:
        _emit("generating_sql", "Drafting governed DuckDB SQL and chart spec from Context Studio...")
        try:
            from crewai import Agent, Crew, LLM, Task
            from config.llm_config import get_llm_params

            agent = Agent(
                name="Threads Governed Analyst",
                role="Translate natural-language questions into governed DuckDB SQL and chart specs",
                goal="Use ONLY Context Studio columns/rules to produce valid DuckDB SELECT SQL and a chart spec JSON.",
                backstory="You are Hex Threads: every answer is backed by auditable DuckDB SQL and real computed values.",
                allow_delegation=False,
                llm=LLM(**get_llm_params()),
                max_iter=1,
                verbose=False,
            )
            prompt = (
                f"Question: {question}\n"
                f"Available DuckDB tables and columns: {json.dumps(table_schemas)}\n"
                f"Context Studio Semantic Model: {json.dumps(model.to_dict(), indent=2)}\n\n"
                "Return ONLY JSON with keys: `answer` (factual 1-2 sentence summary), `sql` (read-only DuckDB SELECT query), "
                "and `chart` ({title, chart_type: bar|line|scatter|box|histogram, x, y, aggregation: sum|avg})."
            )
            task = Task(agent=agent, description=prompt, expected_output="Valid JSON with answer, sql, and chart.")
            Crew(agents=[agent], tasks=[task], cache=False, verbose=False).kickoff()
            raw = str(getattr(getattr(task, "output", None), "raw", "") or getattr(task, "output", "") or "")
            parsed = _extract_json(raw)
            if parsed and parsed.get("sql"):
                plan["sql"] = str(parsed["sql"])
                if parsed.get("answer"):
                    plan["answer"] = str(parsed["answer"])
                if isinstance(parsed.get("chart"), dict):
                    plan["chart"] = parsed["chart"]
        except Exception:
            pass
    else:
        _emit("generating_sql", "Compiled governed DuckDB SQL from Context Studio.")

    _emit("executing_sql", f"Executing DuckDB SQL against live data...", {"sql": plan["sql"]})
    try:
        res_df = execute_sql_cell(plan["sql"], all_tables)
    except Exception:
        plan = _deterministic_thread_plan(question, df, model)
        res_df = execute_sql_cell(plan["sql"], all_tables)

    if not plan.get("answer"):
        plan["answer"] = _summarize_real_dataframe(
            question,
            res_df,
            target_dim=plan.get("target_dim"),
            target_metric=plan.get("target_metric"),
        )

    _emit("rendering_chart", f"Compiled interactive chart from {len(res_df):,} result row(s).")
    chart_df = res_df if not res_df.empty and plan["chart"].get("x") in res_df.columns else df
    compiled_chart = compile_chart_spec(chart_df, plan["chart"])
    preview = res_df.head(50).replace([float("inf"), float("-inf")], float("nan")).fillna("").to_dict(orient="records")

    pin_suffix = uuid.uuid4().hex[:6]
    sql_cell = Cell(
        id=f"cell_thread_sql_{pin_suffix}",
        name=f"thread_{pin_suffix}",
        cell_type="sql",
        source=plan["sql"],
    )
    chart_cell = Cell(
        id=f"cell_thread_chart_{pin_suffix}",
        name=f"chart_thread_{pin_suffix}",
        cell_type="chart",
        config={**plan["chart"], "source_cell": sql_cell.name if chart_df is res_df else "filtered_data"},
    )

    return {
        "question": question,
        "answer": plan["answer"],
        "sql": plan["sql"],
        "assumptions_applied": model.assumptions[:4],
        "rows": int(len(res_df)),
        "columns": [str(c) for c in res_df.columns],
        "preview": preview,
        "chart": compiled_chart,
        "followups": _build_followups(df, model),
        "pin_cells": [sql_cell.to_dict(), chart_cell.to_dict()],
    }
