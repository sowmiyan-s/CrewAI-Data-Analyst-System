import json
import os
import tempfile
from pathlib import Path

import pandas as pd
from fastapi.testclient import TestClient

from main import app, get_safe_session_dir
from workflows.orchestrator import AgenticOrchestrator, OrchestrationContext


def _make_sample_csv(path: Path) -> None:
    df = pd.DataFrame({
        "order_id": list(range(101, 113)),
        "order_date": [f"2026-{m:02d}-01" for m in range(1, 13)],
        "region": ["North", "South", "East", "West"] * 3,
        "revenue": [1000, 1200, 1100, 1300, 1400, 1500, 1600, 1700, 1800, 1900, 2000, 9500],
        "margin_pct": [20.0, 22.0, 21.5, 23.0, 24.0, 25.0, 24.5, 26.0, 27.0, 28.0, 29.0, 12.0],
    })
    df.to_csv(path, index=False)


def test_orchestrator_end_to_end_offline():
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        csv_path = tmp_path / "cleaned.csv"
        out_dir = tmp_path / "outputs"
        _make_sample_csv(csv_path)

        events = []
        ctx = OrchestrationContext(
            session_id="orch_test_1",
            csv_path=str(csv_path),
            output_dir=str(out_dir),
            project_goal="Maximize revenue and protect margin",
            use_llm=False,
        )
        res = AgenticOrchestrator().run(ctx, on_event=lambda stage, data: events.append((stage, data["status"])))

        assert "order_id" in res.assumptions.excluded_identifiers
        assert res.assumptions.primary_kpi == "revenue"
        assert res.assumptions.aggregations.get("margin_pct") == "AVG"
        assert res.assumptions.aggregations.get("revenue") == "SUM"
        assert len(res.assumptions.assumptions) >= 3

        # Ensure identifier column was not included in correlations
        for corr in res.quant_summary["top_correlations"]:
            assert corr["x"] != "order_id" and corr["y"] != "order_id"

        # Outlier 9500 in revenue should be flagged
        assert any(a["metric"] == "revenue" and a["outlier_count"] >= 1 for a in res.quant_summary["anomalies"])

        # Visualization spec compiled into real PNGs & Plotly specs
        assert len(res.dashboard_spec["kpi_cards"]) >= 1
        assert len(res.dashboard_spec["charts"]) >= 3
        assert len(res.plotly_charts) >= 3
        assert len(res.rendered_pngs) >= 3
        assert all(Path(p).exists() for p in res.rendered_pngs)

        # Automation rules & alerts evaluated
        assert len(res.automation_rules) >= 1
        assert any(a["id"] == "anomaly_rate_guard" for a in res.triggered_alerts)

        # Event lifecycle emitted
        assert ("cleaning_profiling", "completed") in events
        assert ("assumptions", "completed") in events
        assert ("quant_engine", "completed") in events
        assert ("visualization", "completed") in events
        assert ("insights_automation", "completed") in events


def test_orchestrator_respects_assumptions_override():
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        csv_path = tmp_path / "cleaned.csv"
        out_dir = tmp_path / "outputs"
        _make_sample_csv(csv_path)

        ctx = OrchestrationContext(
            session_id="orch_override",
            csv_path=str(csv_path),
            output_dir=str(out_dir),
            use_llm=False,
            assumptions_override={
                "primary_kpi": "margin_pct",
                "assumptions": ["Custom assumption: focus on margin_pct stability."],
            },
        )
        res = AgenticOrchestrator().run(ctx)
        assert res.assumptions.primary_kpi == "margin_pct"
        assert res.assumptions.assumptions == ["Custom assumption: focus on margin_pct stability."]


def test_orchestrate_api_endpoints():
    client = TestClient(app)
    session_id = "test_orch_api_99"
    session_dir = get_safe_session_dir(session_id)
    session_dir.mkdir(parents=True, exist_ok=True)
    _make_sample_csv(session_dir / "cleaned.csv")

    resp = client.post(
        f"/api/projects/{session_id}/orchestrate",
        json={"project_goal": "Grow revenue", "use_llm": False},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["assumptions"]["primary_kpi"] == "revenue"
    assert len(data["plotly_charts"]) >= 3

    assump_resp = client.get(f"/api/projects/{session_id}/assumptions")
    assert assump_resp.status_code == 200
    assert assump_resp.json()["primary_kpi"] == "revenue"


def test_orchestrator_custom_rules_and_slice_endpoint():
    client = TestClient(app)
    session_id = "test_orch_slice_1"
    session_dir = get_safe_session_dir(session_id)
    session_dir.mkdir(parents=True, exist_ok=True)
    _make_sample_csv(session_dir / "cleaned.csv")

    resp = client.post(
        f"/api/projects/{session_id}/orchestrate",
        json={
            "project_goal": "Protect margin",
            "use_llm": False,
            "custom_rules": [
                {
                    "id": "margin_floor",
                    "metric": "margin_pct",
                    "agg": "mean",
                    "operator": "<",
                    "threshold": 50.0,
                    "severity": "warning",
                    "action": "Margin below 50% target.",
                }
            ],
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert any(a["id"] == "margin_floor" for a in data["triggered_alerts"])
    assert "region" in data["slicers"]

    slice_resp = client.post(
        f"/api/projects/{session_id}/slice",
        json={"filters": {"region": "North"}},
    )
    assert slice_resp.status_code == 200
    sliced = slice_resp.json()
    assert sliced["rows_count"] == 3
    assert len(sliced["kpi_cards"]) >= 1
    assert len(sliced["plotly_charts"]) >= 1
