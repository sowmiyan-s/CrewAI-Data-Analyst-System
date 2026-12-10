# Changelog

All notable changes to the Crewlyze project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.3] - 2026-10-30

### Added & Enhanced
- **High-Performance Direct Relationship Visualization**: Direct generation and sandboxed execution of relationship visualization code in `crew.py`, completely eliminating 5-minute LLM freezes.
- **Assumption-Driven 3-Agent BI & Automation Orchestrator**: Replaced redundant legacy agents with 3 focused roles (`agents/modeler.py`, `agents/visualizer.py`, `agents/insights.py`) coordinated by `workflows/orchestrator.py`:
  1. Semantic Modeler & Cleaned-Data Assumption Architect (`agents/modeler.py`)
  2. BI Visualization Architect (`agents/visualizer.py`) with safe Plotly/PNG compilation & live dimension slicing (`/api/projects/{id}/slice`)
  3. Executive Business Insights & Automation Advisor (`agents/insights.py`) with custom threshold alert rules
- **FDE Security & Hardening**: Hardened DuckDB (`enable_external_access=false`, blocked `COPY`/`read_csv`), removed runtime `pip install`, masked secrets in `/api/config`, removed duplicate routes, and enforced upload/ZIP size limits.
- **Interactive Web UI & Real-Time Telemetry**: Fluid 8-stage tracking, live log streaming, dataset diff preview, and responsive Plotly visual dashboard.
- **AI Data Copilot with Slash `/` Column Autocomplete**: High-speed conversational dataset querying with instant custom Matplotlib/Seaborn chart generation (<0.2s).
- **Executive PDF Reporting Engine**: Polished C-suite PDF report generator in `ui/export.py` with dynamic page counts (`NumberedCanvas`), HTML entity escaping, and embedded high-resolution figures.
- **Windows Standalone Installer & Offline Architecture**: Native Inno Setup wizard (`Crewlyze_Setup_v1.2.3.exe`) with automated PATH registration, desktop shortcuts, and decoupled background release auto-bumper checks.
- **Robust Webhook Integration & URL Validation**: Improved Discord and Slack automation dispatch logic with strict protocol validation and responsive UI button binding.
- **Automated Python Environment Installation**: Overhauled `install-python.js` with expanded architecture detection, resilient binary downloads, fallback verification, and graceful cross-platform dependency handling.
- **Config & Dependency Hardening**: Pinned reliable version bounds for core data packages (`numpy`, `pandas`, `requests`), hardened LLM configuration handlers, and improved environment variable loading.


## [1.2.2] - 2026-09-02

### Fixed
- **Font Mapping & Pipeline Fallbacks**: Fixed PDF export font mapping and resolved optional pipeline fallback imports.

## [1.2.1] - 2026-08-29

### Added & Enhanced
- **SEO & Meta Optimization**: Configured comprehensive Open Graph metadata, semantic HTML structures, structured page titles, and social sharing meta tags for improved discoverability.
- **Dynamic & Cross-Platform Favicon Support**: Enhanced favicon assets, web app manifest, and cross-browser icon scaling.
- **Autonomous Script Healing & Subprocess Isolation**: Polished subprocess sandboxing, execution retry logic, and fallback dataset transformers.
- **UI & Performance Tuning**: Cleaned asset query caches, optimized bundle distribution, and refined interactive copilot responsiveness.

## [1.2.0] - 2026-08-18

### Added & Enhanced
- **Unified Executive PDF Report & Specialized Analyses**: Integrated Predictive Auto-ML benchmarks, Outlier Risk Audits (IQR/Z-score distribution scans), and Time-Series Trajectory Projections directly into the unified PDF report generation engine in `ui/export.py`.
- **Ex-McKinsey Structured Business Insights View**: Redesigned `renderInsights` in `web/app.js` and `agents/insights.py` to deliver high-signal consulting takeaways formatted with structured badges (Observation 🔍, Business Implication 💼, Actionable Strategy 🚀) and dedicated Objective & Risk banners.
- **Mandatory Visual Legends**: Added explicit legend generation and custom overlay styling across all Matplotlib, Seaborn, and Plotly interactive chart renderers.
- **Real-Time LLM Timeout & Rate-Limit Shield**: Introduced fast-fail timeout auto-healing fallbacks and an interactive 60-second cooldown timer banner with live progress indicators when API quotas (429) are encountered.
- **Clean, Modern Navigation Bar**: Removed distracting neon glows from tabs and floating badges in `web/style.css` in favor of a crisp, professional UI.

## [1.1.1] - 2026-07-28

### Added & Enhanced
- **Wide Horizontal Agent Selection Layout**: Re-engineered task selection modal with a 7-column horizontal rectangle strip display (`repeat(7, minmax(0, 1fr))`) and compact task cards.
- **Single-Line Agent Output Tabs**: Enforced single-line horizontal alignment with smooth scrolling for `#agenticTabsBar`.
- **8-Stage Pipeline & 7-Agent Animations**: Complete tracking across all 8 stages (`cleaning`, `relations`, `insights`, `predictive`, `anomaly`, `trend`, `visualization`, `plotly`) with distinct, borderless CSS/SVG animations.
- **Non-Technical Documentation Overhaul**: Re-wrote `README-NPM.md` with 1-line installation, advantages, 100% local air-gapped privacy setup, and plain-language breakdowns of all 7 AI agents.

### Fixed
- **Partial Run PDF Export Crash**: Resolved `ZeroDivisionError` in `/api/export-pdf` when optional agents are skipped, ensuring executive PDF export succeeds for any subset of selected agents.
- **Page Reload Navigation Bug**: Refactored `init()` so refreshing (`F5`) on the landing page retains landing view instead of jumping into an old project.
- **Notification Toast Positioning**: Shifted `.analysis-notification-toast` offset to the left of the bell icon (`right: 140px`).

## [3.0.0] - 2026-06-27

### Architecture Refactor
- **Modular UI Package**: Extracted all Streamlit UI logic from `app.py` into a dedicated `ui/` package:
    - `ui/styles.py` — CSS injection (glassmorphism "Obsidian & Electric Violet" theme)
    - `ui/components.py` — `display_text_as_bullets`, `display_relations`, `StreamlitLogger` (module-level, not inline)
    - `ui/export.py` — ReportLab PDF builder, wrapped with `@st.cache_data`
- **Security — Subprocess Sandboxing**: All LLM-generated Python code (cleaning and visualization) now runs in an isolated child process via `subprocess.run()`. `exec()` is never called in the parent process, eliminating RCE risk.
- **Per-session File Isolation**: Each browser session gets its own `data/sessions/<id>/` and `outputs/<id>/` directories. No cross-session data leakage.
- **Content-hashed Caching**: Analysis results and PDF exports are cached by MD5 of the uploaded file content, not the filename. Re-uploading the same file never triggers a redundant re-run.
- **XSS-safe Output**: All LLM-generated text is `html.escape()`'d before injection into `unsafe_allow_html` markdown blocks.

### Improvements
- **Explicit Run Button**: Analysis no longer fires automatically on upload. Users configure the LLM provider in the sidebar and then click **▶️ Run Analysis**.
- **Numbered List Regex**: Bullet stripping now uses `re.sub(r"^[\d]+\.\s+", "", line)` — handles all numbered items (N.), not just 1–3.
- **LLM Config Isolation**: Provider/model/API key are stored in `st.session_state` and only written to `os.environ` immediately before `run_crew()` is invoked.
- **Agent Factory Pattern**: All agent factories (`make_cleaner_agent`, etc.) are called fresh on every `run_crew()` invocation, picking up the latest sidebar config without requiring `importlib.reload()`.
- **Session Cleanup**: `_cleanup_old_sessions()` automatically removes session directories older than 24 hours on every run.

### Fixed
- **Session Isolation Bug**: `execute_visualization_code` tool no longer creates a root-level `outputs/` directory, which previously bypassed per-session isolation.
- **Stale Cached PDF**: PDF export is now `@st.cache_data` wrapped with a content-hash key — it is never rebuilt on every Streamlit rerender.
- **Unicode Crash**: `StreamlitLogger.write()` re-encodes through the terminal's actual encoding with `errors='replace'`, preventing `UnicodeEncodeError` on Windows cp1252 terminals.

### Removed
- `validator.py` (merged into cleaner agent's responsibility)
- `code_gen.py` (replaced by inline visualization task in `visualizer.py`)
- `index.html` report output (replaced by the interactive Streamlit dashboard)
- `outputs/op.py` collected code output (agent code is shown in "Visualization Architecture" section)

## [2.1.0] - 2025-11-27

### UI Overhaul
- **Premium Design**: Introduced a new "Obsidian & Electric Violet" theme with glassmorphism effects.
- **Single-Page Layout**: Removed sidebar navigation for a seamless, scrolling experience.
- **Enhanced Components**:
    - Redesigned "Column Relations" display with visual cards.
    - Styled bullet points for cleaner readability.
    - Modern typography using 'Outfit' and 'JetBrains Mono'.
- **Interactive Sidebar**: Redesigned configuration panel and "About" section with GitHub integration.

### Improvements
- **Robustness**: Improved error handling for LLM API calls and visualization generation.
- **Consistency**: Unified styling for both live analysis results and cached sessions.


## [2.0.0] - 2025-11-26

### Major Features
- **Data Analysis as a Service**: Rebranded and restructured for premium service delivery.
- **Enhanced Validator Agent**: Now acts as a "Data Quality Assurance Specialist" providing detailed quality scores (0-100), decision logic, and specific warnings.
- **Business Intelligence Agent**: Upgraded Insights Agent to a "Business Intelligence Analyst" role, focusing on synthesizing findings from cleaning, validation, and relation tasks.
- **Token Optimization**: Significantly reduced token usage by removing dynamic data context injection and optimizing agent prompts.
- **Professional Reporting**: Updated `index.html` with a modern, dark-themed UI, visual scorecards for data quality, and structured insight presentation.

### Changed
- **Project Branding**: Renamed to "Crewlyze".
- **Agent Roles**: 
    - Validator: Dataset Validator -> Data Quality Assurance Specialist
    - Insights: Insights Agent -> Business Intelligence Analyst
- **Workflow**: Streamlined pipeline to use static task definitions for better efficiency.
- **Licensing**: Added MIT License and copyright headers to all source files.

### Fixed
- **Rate Limit Issues**: Optimized prompts and removed heavy context to prevent LLM rate limit errors.
- **Task Conflicts**: Resolved overlapping task descriptions between Validator and Insights agents.

## [1.0.0] - 2023-10-XX

### Added
- Initial release of CrewAI Data Analyst Agent
- Modular agent system with cleaner, validator, relation, code_gen, and insights agents
- Automated CSV processing and analysis pipeline
- HTML report generation with interactive elements
- LLM integration via Ollama backend

---

**Status**: ✅ Working | 🚀 Production Ready | 📊 Data Analysis as a Service
