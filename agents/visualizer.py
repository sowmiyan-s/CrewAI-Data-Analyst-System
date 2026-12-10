# Crewlyze
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from crewai import Agent, LLM
from config.llm_config import get_llm_params


def make_visualizer_agent() -> Agent:
    """Factory — creates a BI Visualization Architect agent outputting structured dashboard specs."""
    return Agent(
        name="BI Visualization Architect",
        role="Design executive Power BI / Tableau-grade interactive dashboard specifications from cleaned data",
        backstory=(
            "You are a Lead BI Dashboard Architect specializing in executive decision dashboards. "
            "Given a verified semantic model, explicit analytical assumptions, and statistical findings, "
            "you design crisp KPI scorecards and high-signal charts (bar, line, scatter, box, histogram) "
            "with exact column bindings, aggregations, and business questions—never writing unsafe code."
        ),
        goal=(
            "Produce a structured JSON Dashboard Specification containing 2-4 KPI cards and 4-6 high-impact "
            "charts aligned with the semantic assumptions and business objective. Every chart must specify "
            "exact existing column names, chart type, aggregation, title, and the decision it supports."
        ),
        allow_delegation=False,
        llm=LLM(**get_llm_params()),
        max_iter=1,
        verbose=True,
    )
