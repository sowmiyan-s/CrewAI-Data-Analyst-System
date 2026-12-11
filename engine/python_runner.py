# Crewlyze v2
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from __future__ import annotations

import ast
from typing import Any

import numpy as np
import pandas as pd

_BLOCKED_NAMES = {
    "open", "exec", "eval", "compile", "__import__", "input", "breakpoint",
    "getattr", "setattr", "delattr", "globals", "locals", "vars", "dir",
}
_BLOCKED_ATTRS = {
    "__class__", "__bases__", "__subclasses__", "__globals__", "__code__",
    "__builtins__", "__dict__", "system", "popen",
}
_ALLOWED_IMPORTS = {"pandas", "numpy", "math", "statistics", "datetime", "json", "re"}

_SAFE_BUILTINS = {
    "abs": abs, "all": all, "any": any, "bool": bool, "dict": dict,
    "enumerate": enumerate, "filter": filter, "float": float, "int": int,
    "len": len, "list": list, "map": map, "max": max, "min": min,
    "pow": pow, "range": range, "round": round, "set": set, "sorted": sorted,
    "str": str, "sum": sum, "tuple": tuple, "zip": zip, "True": True,
    "False": False, "None": None,
}


def validate_python_ast(code: str) -> None:
    """Validate that Python cell code contains no unsafe imports, builtins, or dunder access."""
    tree = ast.parse(code or "", mode="exec")
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root_pkg = alias.name.split(".")[0]
                if root_pkg not in _ALLOWED_IMPORTS:
                    raise PermissionError(f"Blocked import '{alias.name}' in Python cell.")
        elif isinstance(node, ast.ImportFrom):
            root_pkg = (node.module or "").split(".")[0]
            if root_pkg not in _ALLOWED_IMPORTS:
                raise PermissionError(f"Blocked import from '{node.module}' in Python cell.")
        elif isinstance(node, ast.Name) and node.id in _BLOCKED_NAMES:
            raise PermissionError(f"Blocked identifier '{node.id}' in Python cell.")
        elif isinstance(node, ast.Attribute) and node.attr in _BLOCKED_ATTRS:
            raise PermissionError(f"Blocked attribute '{node.attr}' in Python cell.")


def execute_python_cell(
    code: str,
    tables: dict[str, pd.DataFrame],
    params: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Execute an AST-validated Python transformation cell in an isolated namespace.
    Cells can read upstream DataFrames by name and assign `result` (DataFrame, dict, or scalar).
    """
    validate_python_ast(code)

    safe_globals: dict[str, Any] = {
        "__builtins__": _SAFE_BUILTINS,
        "pd": pd,
        "np": np,
        "params": dict(params or {}),
    }
    for name, df in tables.items():
        safe_globals[name] = df.copy()

    local_ns: dict[str, Any] = {}
    exec(compile(code, "<crewlyze_python_cell>", "exec"), safe_globals, local_ns)

    output = local_ns.get("result")
    if output is None:
        # Fallback: check if user assigned `df` in local namespace
        output = local_ns.get("df")
    return {"result": output}
