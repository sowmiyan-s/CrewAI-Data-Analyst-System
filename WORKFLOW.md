# Crewlyze Workflow & Pipeline Execution

Comprehensive breakdown of data flows, agent orchestration, and delivery pipelines within **Crewlyze**.

<p align="center">
  <img src="assets/complete_workflow.svg" alt="Crewlyze Complete Architecture & Execution Workflow" width="100%" style="border-radius: 12px; border: 1px solid rgba(255,255,255,0.12);" />
</p>

---

## 🏗️ 1. Dual-Track Execution Architecture

Once a project dataset is ingested, Crewlyze offers two complementary, non-blocking operational tracks:

```text
                                  [Raw Dataset: CSV / Excel / SQLite]
                                                   │
                                                   ▼
                               ┌───────────────────────────────────────┐
                               │     Ingestion & Security Sandbox      │
                               │  - Encoding Auto-Detection (UTF-8/CP) │
                               │  - Path Traversal Validation          │
                               │  - Metadata Profiling & Session Init  │
                               └───────────────────┬───────────────────┘
                                                   │
                         ┌─────────────────────────┴─────────────────────────┐
                         ▼                                                   ▼
            ┌───────────────────────────┐                       ┌───────────────────────────┐
            │   TRACK A: AI COPILOT     │                       │   TRACK B: AGENT SWARM    │
            │   (Interactive Dialogue)  │                       │   (7-Agent CrewAI Swarm)  │
            ├───────────────────────────┤                       ├───────────────────────────┤
            │ • Non-blocking SSE stream │                       │ • Sequential 7-Agent Flow │
            │ • Slash '/' Column Picker │                       │ • Direct Relation Viz Fix │
            │ • Sub-second Custom Viz   │                       │ • Predictive & Anomaly ML │
            │ • Read-Only SQL Workbench │                       │ • Strategic SWOT Insights │
            └─────────────┬─────────────┘                       └─────────────┬─────────────┘
                          │                                                   │
                          └─────────────────────────┬─────────────────────────┘
                                                    │
                                                    ▼
                                   ┌─────────────────────────────────┐
                                   │   Output & Export Dispatcher    │
                                   │  - Interactive Plotly Dashboard │
                                   │  - Executive ReportLab PDF      │
                                   │  - PPTX, Notebook, ZIP Archives │
                                   │  - SMTP, Discord, Slack Alerts  │
                                   └─────────────────────────────────┘
```

---

## 🤖 2. Track B: The 7-Agent Autonomous Swarm

The core analysis pipeline coordinates 7 specialized AI agents in sequence:

```
[Raw Ingestion] ➔ [1. Clean & Profile (Python)] ➔ [2. Semantic Modeler (modeler.py)] ➔ [3. Quant Engine (Python)] ➔ [4. BI Visualizer (visualizer.py)] ➔ [5. Decisions & Alerts (insights.py)]
```

1. **🧹 Clean & Semantic Profiling (Deterministic Python)**:
   - Runs `auto_coerce_types()` to standardize dates, currency, percentages, and booleans, and classifies columns into `metric`, `dimension`, `datetime`, or `identifier`.

2. **🧭 Semantic Modeler & Assumption Architect (`agents/modeler.py`)**:
   - Works on the **cleaned dataset** to produce an auditable `SemanticAssumptions` JSON contract: `primary_kpi`, `time_column`, `excluded_identifiers` (preventing ID summation), `SUM`/`AVG` rules, and working hypotheses.
   - Supports live user overrides via `POST /api/projects/{project_id}/orchestrate`.

3. **⚡ Deterministic Quant Engine (Pure Python)**:
   - Driven by the validated assumptions: computes KPI stats, non-ID correlations, segment breakdowns, 1.5× IQR anomaly audits, and temporal trends in `<1s`.

4. **📊 BI Visualization Architect (`agents/visualizer.py`)**:
   - Designs a structured JSON Dashboard Specification (KPI Scorecards + interactive charts) compiled safely into Plotly figures and PNGs without `exec()`, with live cross-filtering via `POST /api/projects/{project_id}/slice`.

5. **💼 Executive Decisions & Automation Advisor (`agents/insights.py`)**:
   - Synthesizes assumptions, quant findings, and dashboard visuals into concrete business actions and evaluates threshold rules (`triggered_alerts`) for Slack, Discord, Email, and Webhook dispatch.

---

## 💬 3. Track A: Real-Time AI Copilot Architecture

1. **Conversational Querying**: Ask questions about dataset metrics, distributions, or column anomalies in natural language.
2. **Slash `/` Autocomplete Dropdown**: Type `/` to dynamically inspect and autocomplete column names and data types.
3. **Sub-Second Visualization Engine (<0.2s)**: On-demand Matplotlib/Seaborn plot generation executed in an isolated child process via `subprocess.run()`.
4. **Chat Persistence**: Chat sessions and generated PNG chart cards are automatically preserved in `chat_history.json`.

---

## 📄 4. Export & Notification Delivery

1. **Executive ReportLab PDF (`ui/export.py`)**:
   - Multi-page PDF report with two-pass `NumberedCanvas` (page X of Y, headers, footers).
   - Embeds high-resolution chart images alongside executive KPI scorecards and SWOT matrices.
2. **Interactive Formats**:
   - Interactive Plotly dashboards with pan, zoom, and tooltip capabilities.
   - Downloadable Jupyter Notebook (`.ipynb`) and PowerPoint presentation (`.pptx`).
3. **Outbound Notification Dispatch (`config/llm_config.py` & `main.py`)**:
   - Transmits executive summaries and attached PDF reports via SMTP Email, Discord Webhooks, and Slack Webhooks.
