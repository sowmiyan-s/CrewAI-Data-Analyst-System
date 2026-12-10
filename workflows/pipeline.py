# Crewlyze
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

"""
3-Agent BI & Automation Pipeline Factory.

Active Agents:
  1. Semantic Modeler & Assumption Architect (agents/modeler.py)
  2. BI Visualization Architect (agents/visualizer.py)
  3. Executive Business Insights & Automation Advisor (agents/insights.py)

Deterministic Python engines handle data cleaning/coercion, statistical
correlations, Auto-ML feature importance, IQR/Z-score anomaly detection,
time-series trends, and Plotly/Matplotlib rendering.
"""

import os
import time
from pathlib import Path
from typing import Optional

from crewai import Task

from agents.modeler import make_modeler_agent
from agents.visualizer import make_visualizer_agent
from agents.insights import make_insights_agent


# ---------------------------------------------------------------------------
# Adaptive cooldown callback
# ---------------------------------------------------------------------------

def cooldown_task_callback(task_output) -> None:
    """Apply a minimal configurable rest interval between LLM tasks."""
    from config.context import current_cooldown
    ctx_cooldown = current_cooldown.get()
    min_sleep = int(ctx_cooldown) if ctx_cooldown is not None else int(os.getenv("API_COOLDOWN", "1"))
    if min_sleep > 0:
        time.sleep(min_sleep)


def make_cooldown_callback(min_sleep: int = 1):
    """Return the module-level task callback."""
    return cooldown_task_callback


# ---------------------------------------------------------------------------
# 3-Agent Pipeline Factory
# ---------------------------------------------------------------------------

def make_pipeline(
    session_id: str,
    profile: str = "",
    selected_tasks: Optional[list[str]] = None,
    deep_analysis: bool = False,
    project_goal: str = "",
    report_title: str = "",
    existing_relations: str = "",
    coercion_summary: str = "",
) -> tuple[list, list]:
    """Build and return the 3-agent (agents, tasks) tuple for a BI run."""
    user_home = Path.home() / ".crewlyze"
    sessions_dir = Path(os.getenv("CREWLYZE_DATA_DIR", str(user_home / "data"))) / "sessions"
    outputs_dir_base = Path(os.getenv("CREWLYZE_OUTPUTS_DIR", str(user_home / "outputs")))

    csv_path = str((sessions_dir / session_id / "cleaned.csv").resolve())
    output_dir = str((outputs_dir_base / session_id).resolve())

    from config.context import current_cooldown
    ctx_cooldown = current_cooldown.get()
    cooldown = int(ctx_cooldown) if ctx_cooldown is not None else int(os.getenv("API_COOLDOWN", "1"))
    cb = make_cooldown_callback(min_sleep=cooldown)

    profile_block = f"\n\n--- CLEANED DATASET PROFILE ---\n{profile}\n---" if profile else ""
    goal_context = f"\nBusiness Goal: '{project_goal}'." if project_goal else ""
    coercion_block = f"\n\nCleaning & Type Coercion Applied:\n{coercion_summary}" if coercion_summary else ""
    mode_note = (
        "\n\nDEEP ANALYSIS MODE IS ACTIVE. Provide thorough causal hypotheses, multi-slice visuals, and granular actions."
        if deep_analysis
        else "\n\nSTANDARD ANALYSIS MODE IS ACTIVE. Keep assumptions, visuals, and insights crisp and executive-ready."
    )

    modeler_agent = make_modeler_agent()
    visualizer_agent = make_visualizer_agent()
    insights_agent = make_insights_agent()

    model_task = Task(
        agent=modeler_agent,
        description=(
            f"Cleaned dataset path: '{csv_path}'.{goal_context}{coercion_block}{profile_block}{mode_note}\n"
            "Classify columns (metric, dimension, datetime, identifier), exclude IDs from aggregation, "
            "and output the explicit SemanticAssumptions JSON contract."
        ),
        expected_output="Valid JSON object defining primary_kpi, time_column, column_roles, excluded_identifiers, aggregations, assumptions, and hypotheses.",
        callback=cb,
    )

    visualize_task = Task(
        agent=visualizer_agent,
        description=(
            f"Design a Power BI / Tableau-grade Dashboard Specification JSON saved for '{output_dir}'.{goal_context}{mode_note}\n"
            "Include 2-4 KPI scorecards and 4-6 charts using exact cleaned column names."
        ),
        expected_output="Valid JSON Dashboard Specification with kpi_cards and charts.",
        callback=cb,
    )

    insight_task = Task(
        agent=insights_agent,
        description=(
            f"Synthesize semantic assumptions, deterministic quant findings, and dashboard visuals.{goal_context}{mode_note}\n"
            f"Additional context:\n{existing_relations}"
        ),
        expected_output="Structured executive markdown brief with concrete business actions and alert recommendations.",
        callback=cb,
    )

    agents = [modeler_agent, visualizer_agent, insights_agent]
    tasks = [model_task, visualize_task, insight_task]
    return agents, tasks
