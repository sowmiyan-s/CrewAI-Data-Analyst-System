# Crewlyze v2
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from __future__ import annotations

import json
import re
import uuid
from typing import Any, Optional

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


def _deterministic_thread_plan(
    question: str,
    df: pd.DataFrame,
    model: SemanticModel,
) -> dict[str, Any]:
    """Build a safe, governed SQL + Chart plan when LLM is disabled or unavailable."""
    q_lower = (question or "").lower()
    excluded = set(model.excluded_identifiers)
    metrics = [c for c, r in model.column_roles.items() if r == "metric" and c not in excluded and c in df.columns]
    dims = [c for c, r in model.column_roles.items() if r == "dimension" and c not in excluded and c in df.columns]

    target_metric = next((m for m in metrics if m.lower() in q_lower), model.primary_kpi or (metrics[0] if metrics else None))
    target_dim = next((d for d in dims if d.lower() in q_lower), dims[0] if dims else None)

    if target_dim and target_metric:
        agg = model.aggregations.get(target_metric, "SUM")
        fn = "AVG" if agg == "AVG" else "SUM"
        sql = f'SELECT "{target_dim}" AS "{target_dim}", {fn}("{target_metric}") AS "{target_metric}" FROM dataset GROUP BY 1 ORDER BY 2 DESC LIMIT 15'
        chart = {
            "title": f"{fn}({target_metric}) by {target_dim}",
            "chart_type": "bar",
            "x": target_dim,
            "y": target_metric,
            "aggregation": fn.lower(),
            "question": question,
        }
    elif target_metric:
        sql = f'SELECT COUNT(*) AS row_count, SUM("{target_metric}") AS total_{target_metric}, AVG("{target_metric}") AS avg_{target_metric} FROM dataset'
        chart = {
            "title": f"Distribution of {target_metric}",
            "chart_type": "histogram",
            "x": target_metric,
            "question": question,
        }
    else:
        sql = "SELECT * FROM dataset LIMIT 20"
        chart = {"title": "Dataset Sample", "chart_type": "histogram", "x": str(df.columns[0]) if len(df.columns) else ""}

    return {
        "answer": f"Executed governed query against `{target_metric or 'dataset'}`" + (f" grouped by `{target_dim}`." if target_dim else "."),
        "sql": sql,
        "chart": chart,
    }


def run_thread_query(
    question: str,
    df: pd.DataFrame,
    model: SemanticModel,
    use_llm: bool = True,
) -> dict[str, Any]:
    """
    Answer a natural-language business question grounded strictly in Context Studio
    and execute the generated DuckDB SQL + chart deterministically.
    """
    plan = _deterministic_thread_plan(question, df, model)

    if use_llm:
        try:
            from crewai import Agent, Crew, LLM, Task
            from config.llm_config import get_llm_params

            agent = Agent(
                name="Threads Governed Analyst",
                role="Translate natural-language questions into governed DuckDB SQL and chart specs",
                goal="Use ONLY Context Studio columns/rules to produce valid DuckDB SELECT SQL and a chart spec JSON.",
                backstory="You are Hex Threads: every answer is backed by auditable DuckDB SQL and never sums ID columns.",
                allow_delegation=False,
                llm=LLM(**get_llm_params()),
                max_iter=1,
                verbose=False,
            )
            prompt = (
                f"Question: {question}\n"
                f"Available table: `dataset` with columns {list(df.columns)}\n"
                f"Context Studio Semantic Model: {json.dumps(model.to_dict(), indent=2)}\n\n"
                "Return ONLY JSON with keys: `answer` (string), `sql` (read-only DuckDB SELECT query against `dataset`), "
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

    # Execute SQL deterministically; fall back to deterministic plan if LLM SQL fails
    try:
        res_df = execute_sql_cell(plan["sql"], {"dataset": df})
    except Exception:
        plan = _deterministic_thread_plan(question, df, model)
        res_df = execute_sql_cell(plan["sql"], {"dataset": df})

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
        "pin_cells": [sql_cell.to_dict(), chart_cell.to_dict()],
    }
