<div align="center">
  <img src="https://raw.githubusercontent.com/sowmiyan-s/crewlyze/main/assets/branding_image.png" alt="Crewlyze - Assumption-Driven Agentic BI Platform" width="100%" style="border-radius: 14px; box-shadow: 0 12px 32px rgba(0,0,0,0.3);" />
</div>

<br />

<h1 align="center" style="font-size: 3rem; font-weight: 800; letter-spacing: -1px; margin-bottom: 0;">
  🚀 Crewlyze 🚀
</h1>

<p align="center">
  <strong style="font-size: 1.25rem; color: #a78bfa;">Assumption-Driven Agentic BI &amp; Automation Platform</strong><br />
  <em>Turn raw CSV, Excel, and SQLite data into semantic models, live-sliced dashboards, threshold alerts, and C-suite PDF/PPTX reports—locally or with any LLM.</em>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/crewlyze">
    <img src="https://img.shields.io/npm/v/crewlyze?style=for-the-badge&color=cb3837&logo=npm" alt="NPM Version" />
  </a>
  <a href="https://github.com/sowmiyan-s/crewlyze/releases">
    <img src="https://img.shields.io/badge/Release-v1.2.3-7c3aed?style=for-the-badge&logo=github" alt="Release" />
  </a>
  <a href="https://python.org">
    <img src="https://img.shields.io/badge/Python-3.10%20to%203.13-blue?style=for-the-badge&logo=python&logoColor=white" alt="Python Version" />
  </a>
  <a href="https://github.com/sowmiyan-s/crewlyze/stargazers">
    <img src="https://img.shields.io/badge/Stars-%E2%98%85%20Trending-f59e0b?style=for-the-badge&logo=github" alt="Stars" />
  </a>
  <a href="https://opensource.org/licenses/MIT">
    <img src="https://img.shields.io/badge/License-MIT-green.svg?style=for-the-badge" alt="License: MIT" />
  </a>
</p>

**Crewlyze** replaces manual spreadsheet prep, rigid BI dashboards, and ad-hoc alerting scripts with an **assumption-driven 3-agent + deterministic quant/BI orchestrator**—**no programming or data science experience required!**

---

## ⚡ Quickstart (1-Line Setup)

Install and run Crewlyze globally on **Windows**, **macOS**, or **Linux** with one command:

```bash
# 1. Install globally via NPM
npm install -g crewlyze

# 2. Launch the application
crewlyze
```

🎉 **That's it!** Crewlyze automatically sets up the Python runtime, launches the web interface at `http://localhost:8000`, and opens your default browser.

---

## 🌟 Why Choose Crewlyze? (Power BI + Tableau + Automation Alternative)

* 🧭 **Explicit Cleaned-Data Assumptions:** Automatically classifies metrics, dimensions, time axes, and IDs (excluding IDs from aggregation) and lets you override `primary_kpi` & re-orchestrate in one click.
* 📊 **Interactive BI Slicers & KPI Scorecards:** Filter dashboards live by dimension slicers without re-running the LLM.
* 🚨 **Automated Threshold Alerts:** Evaluates anomaly-rate, KPI-drop, and custom threshold rules and dispatches alerts to Slack, Discord, Email, or Webhooks.
* 🔒 **100% Offline Air-Gapped Privacy:** Run completely local analyses using **Ollama** (`llama3`, `mistral`, `phi3`) with hardened DuckDB/SQLite read-only SQL guardrails.
* 📄 **C-Suite PDF & PPTX Reports:** Export polished, McKinsey/BCG-style PDF briefings and PowerPoint decks with 1 click.
* 🔑 **Universal AI Support:** Compatible with OpenAI, Anthropic, Google Gemini, NVIDIA NIM, DeepSeek, Groq, and local Ollama models.
* 💬 **Interactive AI Data Copilot:** Ask questions about your dataset in plain English with slash `/` column autocomplete and sub-second chart generation.

---

## 🤖 The 5-Stage Agentic BI Orchestrator

Crewlyze pairs **3 focused AI agents** with **fast, deterministic Python engines**:

| Stage / Role | What It Does |
| :--- | :--- |
| 🧹 **1. Clean & Profile (Python)** | Standardizes dates, currency, percentages, and booleans; removes duplicates; and classifies columns (`metric`, `dimension`, `datetime`, `identifier`). |
| 🧭 **2. Semantic Modeler (`agents/modeler.py`)** | Defines explicit analytical assumptions on the cleaned data (`primary_kpi`, `time_column`, `SUM`/`AVG` rules, excluded IDs, and business hypotheses). |
| ⚡ **3. Deterministic Quant Engine (Python)** | Computes KPI stats, non-ID correlations, segment breakdowns, 1.5× IQR outlier audits, and temporal trends in `<1s`. |
| 📊 **4. BI Visualization Architect (`agents/visualizer.py`)** | Designs KPI Scorecards and structured Plotly dashboard specs compiled safely without `exec()`, supporting live dimension slicing. |
| 💼 **5. Executive Decisions & Alerts (`agents/insights.py`)** | Synthesizes findings into concrete business actions and evaluates threshold rules (`triggered_alerts`) for automated team notifications. |

---

## 💡 How to Use Crewlyze in 3 Easy Steps

1. **Upload Dataset:** Drag & drop any CSV, Excel, or SQLite file on the home dashboard.
2. **Review Assumptions & Run:** Inspect the semantic model (`primary_kpi`, excluded IDs, working assumptions) or override and click **Re-Orchestrate**.
3. **Slice, Share & Automate:** Filter interactive BI charts with Slicers, chat with your AI Copilot, export PDF/PPTX, or trigger Slack/Discord/Email alerts.

---

## 💻 Developer & Source Installation

To run directly from Python source:

```bash
git clone https://github.com/sowmiyan-s/crewlyze.git
cd crewlyze
python -m venv venv
# Windows: venv\Scripts\activate | macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
python main.py
```

---

## 📜 License

Distributed under the **MIT License**. Created with ❤️ by [Sowmiyan S](https://github.com/sowmiyan-s).
