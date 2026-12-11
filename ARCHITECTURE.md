# Crewlyze Architecture

## System Architecture
Crewlyze uses a lightweight FastAPI backend and a vanilla JavaScript frontend to deliver a premium user experience with real-time SSE (Server-Sent Events) communication.

## ⚙️ Provider Gateway Support
The system integrates a custom gateway supporting **13+ LLM providers** through local configuration or environment variables:
- **Cloud Gateways**: OpenAI, Anthropic, Google Gemini, NVIDIA NIM, Groq, Mistral, TogetherAI, Cohere, OpenRouter, DeepSeek, Perplexity, HuggingFace.
- **Local Sandbox**: Ollama (auto-detects local models via the Ollama catalog).

## 📂 Project Structure

```
.
├── api/                  # Modular FastAPI APIRouters (v2 Kingdom)
│   ├── notebook.py       # Reactive Cell DAG endpoints
│   ├── context_studio.py # Context Studio semantic layer API
│   ├── threads.py        # Governed Threads Q&A & Pin-to-App API
│   └── apps.py           # Published BI App & reactive slicing API
├── engine/               # Hex-style Reactive Compute Core
│   ├── dag.py            # Topological DAG scheduler & dirty-node propagation
│   ├── sql_runner.py     # Hardened DuckDB cell executor
│   ├── python_runner.py  # AST-validated DataFrame cell executor
│   ├── viz_compiler.py   # Safe Plotly & KPI spec compiler
│   └── scaffolder.py     # Auto-scaffold starter Notebook DAGs
├── context_studio/       # Governed Semantic Layer
│   ├── models.py         # SemanticModel & MetricDef contracts
│   └── profiler.py       # Deterministic schema & ID-exclusion inference
├── agents/               # Focused Cell-Aware AI Agents
│   ├── modeler.py        # 🧭 Semantic Modeler & Assumption Architect
│   ├── visualizer.py     # 📊 BI Visualization Architect
│   ├── insights.py       # 💡 Executive Decisions & Automation Advisor
│   └── threads.py        # 💬 Governed Threads Analyst
├── config/               # Platform configuration
│   ├── llm_config.py     # Multi-Provider settings and model catalog
│   └── __init__.py
├── tools/                # Orchestration & SQL tools
│   ├── dataset_tools.py  # read_csv_robust, auto_coerce_types, subprocess runner
│   └── db_tools.py       # Hardened DuckDB/SQLite relational SQL engine
├── ui/                   # Document export services
│   └── export.py         # Formatted PDF Cover & Content builder
├── workflows/            # Agentic orchestration & pipeline
│   ├── orchestrator.py   # 5-stage AgenticOrchestrator, BI slicers & rule evaluator
│   └── pipeline.py       # 3-agent pipeline factory (adaptive cooldown)
├── web/                  # Web Frontend Assets
│   ├── index.html        # Glassmorphic Workspace structure
│   ├── app.js            # Frontend core logic (SSE logs, Chat, API hooks)
│   └── style.css         # Dark Electric-Violet Theme styles
├── data/                 # Dynamic project sessions
│   └── sessions/         # Concurrency-isolated session directories
│       └── <session_id>/
│           ├── original_upload.csv
│           ├── cleaned.csv
│           └── metadata.json
├── outputs/              # Sandbox generated PNG charts
│   └── <session_id>/
├── assets/               # Static icons and complete_workflow.svg
├── bin/                  # CLI and NPM binaries
├── package.json          # Node package configuration
├── requirements.txt      # Python package catalog
└── main.py               # FastAPI backend routing endpoints
```
