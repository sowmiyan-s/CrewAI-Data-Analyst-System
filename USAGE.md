# Crewlyze User Guide

Complete operational guide for **Crewlyze** — Autonomous 7-Agent Business Intelligence & Data Science Platform.

---

## ⚡ 1. Getting Started & Launching Crewlyze

Crewlyze can be launched across any platform with zero compilation needed.

### 🪟 Windows (Standalone Setup Wizard)
1. Download **`Crewlyze_Setup_v1.2.3.exe`** from [GitHub Releases](https://github.com/sowmiyan-s/crewlyze/releases).
2. Follow the setup wizard (automatically registers `crewlyze` in system PATH and provisions the Python runtime).
3. Open any Command Prompt or PowerShell and run:
   ```cmd
   crewlyze
   ```
4. Crewlyze launches at `http://127.0.0.1:8000` and automatically opens your default web browser.

### ⚡ macOS / Linux / Windows (Global NPM Launcher)
```bash
# 1. Install globally via NPM
npm install -g crewlyze

# 2. Launch
crewlyze
```

### 💻 Developer Mode (Python Source)
```bash
# 1. Clone repository
git clone https://github.com/sowmiyan-s/crewlyze.git
cd crewlyze

# 2. Setup virtual environment
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS/Linux:
source venv/bin/activate

# 3. Install dependencies
pip install -r requirements.txt

# 4. Start backend server
python main.py
```

---

## 📂 2. Working with Datasets

### Supported File Types
Crewlyze ingests data with zero manual configuration:
- **CSV files** (`.csv`) with automatic delimiter and multi-encoding detection (UTF-8, Latin-1, CP1252, ISO-8859-1).
- **Excel spreadsheets** (`.xlsx`, `.xls`) with automatic sheet parsing.
- **SQLite databases** (`.db`, `.sqlite`, `.sqlite3`).

### Creating a Project Workspace
1. Drag and drop your file into the **Upload Zone** on the home screen (or click to browse).
2. Crewlyze validates the schema, computes baseline statistics (rows, columns, data types, missing value densities), and creates an isolated project workspace in `data/sessions/<project_id>/`.
3. The dashboard opens with:
   - **Dataset Telemetry Banner**: Row and column counts, memory footprint, and numeric/categorical breakdowns.
   - **Live Data Preview Grid**: Sortable, interactive paginated table of your dataset.
   - **Quick Action Hub**: Choose between **Crew Chat** or **Agentic Analysis**.

---

## 🤖 3. The 5-Stage Agentic BI Orchestrator

Crewlyze pairs **3 specialized CrewAI agents** with **deterministic Python quant and visualization engines** inside [`workflows/orchestrator.py`](workflows/orchestrator.py):

1. 🧹 **Clean & Profile (Deterministic Python)**:
   - Standardizes dates, currency, percentages, and booleans via `auto_coerce_types()`, removes duplicates, and detects ID columns.
   - Generates a side-by-side **Data Cleaning Diff Summary**.

2. 🧭 **Semantic Modeler & Assumptions (`agents/modeler.py`)**:
   - Classifies columns (`metric`, `dimension`, `datetime`, `identifier`), excludes IDs from aggregation, and establishes explicit working assumptions on the cleaned dataset.
   - Allows overriding `primary_kpi` and re-orchestrating directly in the **Assumptions & Model** tab.

3. ⚡ **Deterministic Quant Engine (Pure Python)**:
   - Computes KPI summary stats, non-ID correlations, segment breakdowns, 1.5× IQR outlier audits, and temporal trends in `<1s`.

4. 📊 **BI Visualization Architect (`agents/visualizer.py`)**:
   - Designs KPI Scorecards and structured Plotly dashboard specifications compiled safely without `exec()`, supporting live dimension slicing via **Slicers**.

5. 💼 **Executive Decisions & Alerts (`agents/insights.py`)**:
   - Synthesizes findings into concrete business actions and evaluates threshold alert rules for Slack, Discord, Email, and Webhook dispatch.

---

## 💬 4. AI Copilot & Real-Time Chat

Click **Crew Chat** in your project workspace to interact conversationally with your data:
- **Slash `/` Column Autocomplete**: Type `/` in the chat input bar to trigger an interactive dropdown of all columns in your dataset alongside their data types.
- **Sub-Second Custom Charts (<0.2s)**: Ask for any custom chart (e.g. *"Plot a correlation heatmap between Revenue and Marketing Spend"* or *"Show a distribution histogram of Customer Age"*). The copilot generates and runs the Python code in a sandboxed child process, displaying the chart inline with a **📥 Download PNG** button.
- **Chat History Persistence**: Conversations and generated chart image cards auto-save to `data/sessions/<project_id>/chat_history.json` and restore seamlessly on refresh (`F5`).

---

## 🔍 5. Read-Only SQL Workbench

Execute ad-hoc SQL queries directly against your dataset:
- Enter standard SQL queries (`SELECT Region, SUM(Sales) AS Total_Sales FROM dataset GROUP BY Region ORDER BY Total_Sales DESC`).
- **Security Guardrails**: Permitted statements are strictly read-only (`SELECT`, `WITH`, `EXPLAIN`). Mutating statements (`DROP`, `DELETE`, `UPDATE`, `ALTER`) are rejected.
- **3-Second Timeout**: Protected by an internal SQLite progress handler to prevent resource locks.

---

## 📄 6. Document Export Suite

- **C-Suite Executive PDF Report**: Download a multi-page, publication-quality PDF report complete with KPI scorecards, data quality grades, executive SWOT analysis, and embedded high-resolution figures.
- **PowerPoint Slide Deck (`.pptx`)**: Export key findings directly into presentation slides.
- **Jupyter Notebook (`.ipynb`)**: Download an executable notebook containing all cleaning, modeling, and plotting code.
- **Project ZIP Archive**: Download a complete backup archive containing raw data, cleaned CSV, charts, and metadata.

---

## ⚙️ 7. Universal Settings & Integrations

Access **Settings** from the sidebar to configure:
- **LLM Providers**: Choose from 13+ providers (NVIDIA NIM, Ollama, OpenAI, Anthropic, Gemini, Groq, DeepSeek, Mistral, etc.).
- **100% Offline Air-Gapped Mode**: Point to local **Ollama** (`http://localhost:11434`) for zero-cloud data privacy.
- **Outbound Notifications**: Set up SMTP Email, Discord Webhook, or Slack Webhook credentials for automated report dispatch upon analysis completion.
