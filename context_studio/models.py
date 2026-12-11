# Crewlyze v2
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Optional


@dataclass
class MetricDef:
    """Governed metric definition inside Context Studio."""
    name: str
    expression: str
    aggregation: str = "SUM"
    description: str = ""
    format_hint: str = "number"


@dataclass
class SemanticModel:
    """Workspace-level Context Studio semantic layer & assumptions contract."""
    primary_kpi: Optional[str] = None
    time_column: Optional[str] = None
    time_grain: str = "period"
    column_roles: dict[str, str] = field(default_factory=dict)
    excluded_identifiers: list[str] = field(default_factory=list)
    aggregations: dict[str, str] = field(default_factory=dict)
    metrics: list[MetricDef] = field(default_factory=list)
    workspace_rules: list[str] = field(default_factory=list)
    assumptions: list[str] = field(default_factory=list)
    hypotheses: list[str] = field(default_factory=list)
    glossary: dict[str, str] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "SemanticModel":
        raw_metrics = data.get("metrics") or []
        metrics = [
            m if isinstance(m, MetricDef) else MetricDef(**m)
            for m in raw_metrics
            if isinstance(m, (dict, MetricDef))
        ]
        return cls(
            primary_kpi=data.get("primary_kpi"),
            time_column=data.get("time_column"),
            time_grain=data.get("time_grain", "period"),
            column_roles=dict(data.get("column_roles") or {}),
            excluded_identifiers=list(data.get("excluded_identifiers") or []),
            aggregations=dict(data.get("aggregations") or {}),
            metrics=metrics,
            workspace_rules=list(data.get("workspace_rules") or []),
            assumptions=list(data.get("assumptions") or []),
            hypotheses=list(data.get("hypotheses") or []),
            glossary=dict(data.get("glossary") or {}),
        )

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(self.to_dict(), indent=2), encoding="utf-8")

    @classmethod
    def load(cls, path: Path) -> "SemanticModel":
        data = json.loads(path.read_text(encoding="utf-8"))
        return cls.from_dict(data)
