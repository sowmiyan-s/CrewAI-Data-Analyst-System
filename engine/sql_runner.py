# Crewlyze v2
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

from __future__ import annotations

import re
from typing import Any

import duckdb
import pandas as pd

_FORBIDDEN_SQL_RE = re.compile(
    r"\b(ATTACH|DETACH|PRAGMA|CREATE|DROP|ALTER|INSERT|UPDATE|DELETE|VACUUM|COPY|EXPORT|IMPORT|INSTALL|LOAD|SET|CALL)\b"
    r"|read_csv|read_parquet|read_json|read_text|glob\s*\(",
    re.IGNORECASE,
)


def execute_sql_cell(
    query: str,
    tables: dict[str, pd.DataFrame],
    params: dict[str, Any] | None = None,
) -> pd.DataFrame:
    """
    Execute a read-only DuckDB SQL query against session tables and upstream DataFrame cells.
    Supports {{param}} string-safe literal substitution for input slicers.
    """
    clean_query = (query or "").strip()
    if not clean_query:
        raise ValueError("SQL cell query cannot be empty.")

    # Substitute {{param}} placeholders safely as SQL literals
    if params:
        for key, val in params.items():
            token = f"{{{{{key}}}}}"
            if token in clean_query:
                if val is None or val == "" or val == "ALL":
                    literal = "NULL"
                elif isinstance(val, (int, float)):
                    literal = str(val)
                else:
                    escaped = str(val).replace("'", "''")
                    literal = f"'{escaped}'"
                clean_query = clean_query.replace(token, literal)

    first_word = clean_query.split()[0].upper() if clean_query.split() else ""
    if first_word not in ("SELECT", "EXPLAIN", "WITH"):
        raise PermissionError("Security Error: Only read-only SQL queries (SELECT / WITH / EXPLAIN) are permitted.")

    if _FORBIDDEN_SQL_RE.search(clean_query):
        raise PermissionError("Security Error: Mutating or external-access SQL statements are blocked.")

    conn = duckdb.connect(database=":memory:")
    try:
        for name, df in tables.items():
            safe_name = re.sub(r"[^a-zA-Z0-9_]", "_", name)
            conn.register(safe_name, df)
        conn.execute("SET enable_external_access=false")
        return conn.execute(clean_query).df()
    finally:
        conn.close()
