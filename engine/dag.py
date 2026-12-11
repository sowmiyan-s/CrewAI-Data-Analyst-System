# Crewlyze v2
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from __future__ import annotations

import json
import re
import time
from collections import deque
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Optional

import pandas as pd

from engine.python_runner import execute_python_cell
from engine.sql_runner import execute_sql_cell
from engine.viz_compiler import compile_chart_spec, compile_kpi_spec


@dataclass
class Cell:
    """Single reactive node inside a Crewlyze Notebook DAG."""
    id: str
    name: str
    cell_type: str  # "input" | "sql" | "python" | "chart" | "kpi" | "markdown"
    source: str = ""
    config: dict[str, Any] = field(default_factory=dict)
    depends_on: list[str] = field(default_factory=list)
    last_error: Optional[str] = None
    duration_ms: float = 0.0
    output_summary: Optional[dict[str, Any]] = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "Cell":
        return cls(
            id=str(data["id"]),
            name=str(data.get("name") or data["id"]),
            cell_type=str(data.get("cell_type") or "sql"),
            source=str(data.get("source") or ""),
            config=dict(data.get("config") or {}),
            depends_on=list(data.get("depends_on") or []),
            last_error=data.get("last_error"),
            duration_ms=float(data.get("duration_ms") or 0.0),
            output_summary=data.get("output_summary"),
        )


class NotebookDAG:
    """
    Topological Reactive Cell Engine.

    Re-runs only the modified cell and its downstream dependents when
    an input slicer, SQL query, or Python transformation changes.
    """

    def __init__(self, cells: Optional[list[Cell]] = None) -> None:
        self.cells: list[Cell] = list(cells or [])
        self._df_cache: dict[str, pd.DataFrame] = {}
        self._value_cache: dict[str, Any] = {}

    def get_cell(self, cell_id: str) -> Optional[Cell]:
        return next((c for c in self.cells if c.id == cell_id or c.name == cell_id), None)

    def infer_dependencies(self) -> None:
        """Infer upstream cell dependencies from SQL, Python, {{params}}, and chart bindings."""
        by_name = {c.name: c.id for c in self.cells}
        for cell in self.cells:
            deps: list[str] = []
            src = cell.source or ""

            # 1. {{param}} references (input cells)
            for match in re.findall(r"\{\{([a-zA-Z0-9_]+)\}\}", src):
                if match in by_name and by_name[match] != cell.id:
                    deps.append(by_name[match])

            # 2. Explicit source_cell config (chart / kpi)
            src_cell = cell.config.get("source_cell")
            if src_cell and src_cell in by_name and by_name[src_cell] != cell.id:
                deps.append(by_name[src_cell])

            # 3. Upstream DataFrame name references in SQL / Python
            if cell.cell_type in ("sql", "python"):
                for name, cid in by_name.items():
                    if cid == cell.id:
                        continue
                    if re.search(rf"\b{re.escape(name)}\b", src):
                        deps.append(cid)

            # Deduplicate preserving order
            seen = set()
            cell.depends_on = [d for d in deps if not (d in seen or seen.add(d))]

    def execution_order(self) -> list[Cell]:
        """Return cells in topological order; raises ValueError on cycles."""
        self.infer_dependencies()
        id_map = {c.id: c for c in self.cells}
        indegree = {c.id: 0 for c in self.cells}
        children: dict[str, list[str]] = {c.id: [] for c in self.cells}

        for c in self.cells:
            for dep in c.depends_on:
                if dep in id_map:
                    indegree[c.id] += 1
                    children[dep].append(c.id)

        queue = deque([cid for cid, deg in indegree.items() if deg == 0])
        ordered: list[Cell] = []
        while queue:
            cid = queue.popleft()
            ordered.append(id_map[cid])
            for ch in children[cid]:
                indegree[ch] -= 1
                if indegree[ch] == 0:
                    queue.append(ch)

        if len(ordered) != len(self.cells):
            raise ValueError("Cycle detected in Notebook DAG.")
        return ordered

    def downstream_ids(self, root_id: str) -> set[str]:
        """Return root_id and all transitively dependent cell IDs."""
        self.infer_dependencies()
        children: dict[str, list[str]] = {c.id: [] for c in self.cells}
        for c in self.cells:
            for dep in c.depends_on:
                if dep in children:
                    children[dep].append(c.id)

        visited = {root_id}
        queue = deque([root_id])
        while queue:
            cur = queue.popleft()
            for ch in children.get(cur, []):
                if ch not in visited:
                    visited.add(ch)
                    queue.append(ch)
        return visited

    def run(
        self,
        base_tables: dict[str, pd.DataFrame],
        dirty_cell_id: Optional[str] = None,
    ) -> list[str]:
        """
        Execute the DAG (all cells, or only dirty_cell_id + downstream dependents).
        Returns the list of cell IDs that were executed.
        """
        ordered = self.execution_order()
        target_ids = (
            self.downstream_ids(dirty_cell_id)
            if dirty_cell_id and any(c.id == dirty_cell_id for c in ordered)
            else {c.id for c in ordered}
        )

        # Ensure any cell lacking cached output also runs
        for c in ordered:
            if c.id not in self._value_cache and c.output_summary is None:
                target_ids.add(c.id)

        executed: list[str] = []
        for cell in ordered:
            if cell.id not in target_ids:
                continue

            t0 = time.perf_counter()
            cell.last_error = None
            try:
                tables = dict(base_tables)
                tables.update(self._df_cache)
                params = {
                    c.name: self._value_cache.get(c.id, c.config.get("value"))
                    for c in self.cells
                    if c.cell_type == "input"
                }

                if cell.cell_type == "input":
                    val = cell.config.get("value", "ALL")
                    self._value_cache[cell.id] = val
                    cell.output_summary = {"type": "input", "value": val}

                elif cell.cell_type == "sql":
                    df_out = execute_sql_cell(cell.source, tables, params=params)
                    self._df_cache[cell.name] = df_out
                    self._value_cache[cell.id] = df_out
                    preview = df_out.head(50).replace([float("inf"), float("-inf")], float("nan")).fillna("").to_dict(orient="records")
                    cell.output_summary = {
                        "type": "dataframe",
                        "rows": int(len(df_out)),
                        "cols": int(len(df_out.columns)),
                        "columns": [str(c) for c in df_out.columns],
                        "preview": preview,
                    }

                elif cell.cell_type == "python":
                    py_res = execute_python_cell(cell.source, tables, params=params)
                    out_obj = py_res.get("result")
                    if isinstance(out_obj, pd.DataFrame):
                        self._df_cache[cell.name] = out_obj
                        self._value_cache[cell.id] = out_obj
                        preview = out_obj.head(50).replace([float("inf"), float("-inf")], float("nan")).fillna("").to_dict(orient="records")
                        cell.output_summary = {
                            "type": "dataframe",
                            "rows": int(len(out_obj)),
                            "cols": int(len(out_obj.columns)),
                            "columns": [str(c) for c in out_obj.columns],
                            "preview": preview,
                        }
                    else:
                        self._value_cache[cell.id] = out_obj
                        cell.output_summary = {"type": "scalar", "value": str(out_obj)}

                elif cell.cell_type == "chart":
                    src_name = cell.config.get("source_cell") or next(iter(tables.keys()), "")
                    df_src = tables.get(src_name, pd.DataFrame())
                    chart_out = compile_chart_spec(df_src, cell.config)
                    self._value_cache[cell.id] = chart_out
                    cell.output_summary = {"type": "chart", **chart_out}

                elif cell.cell_type == "kpi":
                    src_name = cell.config.get("source_cell") or next(iter(tables.keys()), "")
                    df_src = tables.get(src_name, pd.DataFrame())
                    kpi_out = compile_kpi_spec(df_src, cell.config)
                    self._value_cache[cell.id] = kpi_out
                    cell.output_summary = {"type": "kpi", **kpi_out}

                else:
                    self._value_cache[cell.id] = cell.source
                    cell.output_summary = {"type": "markdown", "text": cell.source}

                executed.append(cell.id)
            except Exception as exc:
                cell.last_error = str(exc)
                cell.output_summary = {"type": "error", "error": str(exc)}
            finally:
                cell.duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        return executed

    def to_dict(self) -> dict[str, Any]:
        return {"cells": [c.to_dict() for c in self.cells]}

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(self.to_dict(), indent=2), encoding="utf-8")

    @classmethod
    def load(cls, path: Path) -> "NotebookDAG":
        data = json.loads(path.read_text(encoding="utf-8"))
        return cls([Cell.from_dict(c) for c in data.get("cells") or []])
