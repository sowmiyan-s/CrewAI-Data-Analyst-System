# Crewlyze
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from crewai import Agent, LLM
from config.llm_config import get_llm_params


def make_modeler_agent() -> Agent:
    """Factory — creates a Semantic Modeler & Assumption Agent for cleaned datasets."""
    return Agent(
        name="Semantic Modeler & Assumption Architect",
        role="Define column semantics, analytical assumptions, and business hypotheses on cleaned data",
        goal=(
            "Inspect the cleaned dataset schema and profile. Classify columns into KPIs/metrics, dimensions, "
            "time axes, and identifiers (to exclude from aggregation). Explicitly state all analytical assumptions "
            "(primary target KPI, aggregation method, time grain, outlier policy) and output a strict JSON contract."
        ),
        backstory=(
            "You are a Principal Analytics Engineer who builds Power BI and Tableau semantic layers. "
            "You never let downstream charts sum ID columns or average rates blindly. Every assumption you make "
            "about cleaned data is explicit, auditable, and aligned with the user's business objective."
        ),
        allow_delegation=False,
        llm=LLM(**get_llm_params()),
        max_iter=1,
        verbose=True,
    )
