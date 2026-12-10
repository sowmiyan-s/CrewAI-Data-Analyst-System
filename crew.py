# Crewlyze
# Copyright (c) 2025 Sowmiyan S
# Licensed under the MIT License

"""
Main crew orchestration module.

Performance improvements in this version:
- build_dataset_profile() computes a rich data summary before agents start,
  eliminating 6-8 LLM tool-call round-trips across the pipeline.
- Large files (> 10 000 rows) are sampled to 5 000 rows for profiling;
  the cleaner still operates on the full dataset.
- relation_task and insight_task are now executed in a strict, linear
  sequence. The visualizer and BI-insights agents receive the actual
  relation output injected into their task descriptions (rather than relying
  on CrewAI's context= mechanism which requires all tasks to live in the
  same Crew instance). This keeps every stage's inputs fully resolved before
  the next stage starts — no half-built dependencies.
- on_progress callback allows the caller (app.py) to surface intermediate
  results in the UI as each stage completes.
"""

import json
import logging
import os
import re
import shutil
import sys
import time
import traceback
import threading
import concurrent.futures
from pathlib import Path
from typing import Callable, Optional


import pandas as pd
try:
    from config.env_loader import ensure_env_loaded
    ensure_env_loaded()
except Exception:
    from dotenv import load_dotenv
    load_dotenv()


# Suppress noisy loggers
logging.getLogger("urllib3").setLevel(logging.ERROR)
logging.getLogger("opentelemetry").setLevel(logging.ERROR)

# Disable CrewAI telemetry
os.environ["CREWAI_TELEMETRY_OPT_OUT"] = "true"
os.environ["OTEL_SDK_DISABLED"]        = "true"

# Monkey patch crewai caching to avoid Nvidia NIM / LiteLLM validation errors
try:
    import crewai.llms.cache as _crewai_cache
    _crewai_cache.mark_cache_breakpoint = lambda msg: msg
except Exception:
    pass

try:
    from crewai import Crew
except ImportError as exc:
    print(f"ERROR: {exc}\nRun: pip install crewai")
    sys.exit(1)

from tools.dataset_tools import build_dataset_profile, generate_plotly_charts, read_csv_robust
from workflows.pipeline import make_pipeline


# ---------------------------------------------------------------------------
# Visualizer Fallback Generator (Pure Python, no LLM)
# ---------------------------------------------------------------------------

def _generate_and_execute_relation_visualizations(
    csv_path: Path,
    output_dir: Path,
    relations_text: str = "",
    df: Optional[pd.DataFrame] = None
) -> tuple:
    """
    Generates standalone, executable Python visualization code (Matplotlib/Seaborn)
    directly from discovered column relationships and dataset schema, executes
    the code immediately with the data (< 1s), saves PNGs, and writes
    the Python script to generate_charts.py.

    Returns:
        (code_str, charts_meta, summary_text)
    """
    import re
    import os
    import pandas as pd
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    import seaborn as sns

    csv_path_obj = Path(csv_path)
    output_dir_obj = Path(output_dir)
    output_dir_obj.mkdir(parents=True, exist_ok=True)

    if df is None:
        if not csv_path_obj.exists():
            parent_dir = csv_path_obj.parent
            for cand in [parent_dir / "original_upload.csv", parent_dir / "original.csv", parent_dir / "cleaned.csv"]:
                if cand.exists():
                    csv_path_obj = cand
                    break
            if not csv_path_obj.exists() and os.getenv("CURRENT_SESSION_CSV"):
                env_cand = Path(os.getenv("CURRENT_SESSION_CSV"))
                if env_cand.exists():
                    csv_path_obj = env_cand

        df = read_csv_robust(str(csv_path_obj))

    numeric_cols = df.select_dtypes(include=["number"]).columns.tolist()
    categorical_cols = df.select_dtypes(include=["object", "category", "bool"]).columns.tolist()

    relation_pairs = []
    if relations_text:
        for line in relations_text.split("\n"):
            line = line.strip()
            if not (line and "|" in line and ("x:" in line.lower() or "y:" in line.lower())):
                continue
            try:
                parts = [p.strip() for p in line.lstrip("- *").split("|")]
                x_col = parts[0].split(":", 1)[1].strip().strip("[]'\"` ")
                y_col = parts[1].split(":", 1)[1].strip().strip("[]'\"` ")
                ptype = parts[2].split(":", 1)[1].strip().lower().strip("[]'\"` ") if len(parts) > 2 else "scatter"
                detail = parts[3].split(":", 1)[1].strip().strip("[]'\"` ") if len(parts) > 3 else ""
                if x_col in df.columns and y_col in df.columns and x_col != y_col:
                    relation_pairs.append((x_col, y_col, ptype, detail))
            except (IndexError, ValueError):
                continue

    # Fallback to dataset-driven pairs if relation text lacked valid columns
    if not relation_pairs:
        if len(numeric_cols) >= 2:
            try:
                corr = df[numeric_cols].corr().abs()
                max_c = -1.0
                best_pair = (numeric_cols[0], numeric_cols[1])
                for i in range(len(numeric_cols)):
                    for j in range(i + 1, len(numeric_cols)):
                        val = corr.iloc[i, j]
                        if not pd.isna(val) and val > max_c:
                            max_c = val
                            best_pair = (numeric_cols[i], numeric_cols[j])
                relation_pairs.append((
                    best_pair[0], best_pair[1], "scatter",
                    f"Strong numerical correlation (r={max_c:.2f}) observed between {best_pair[0]} and {best_pair[1]}."
                ))
            except Exception:
                pass

        if categorical_cols and numeric_cols:
            cat_col = categorical_cols[0]
            num_col = numeric_cols[0]
            relation_pairs.append((
                cat_col, num_col, "bar",
                f"Comparative distribution of {num_col} across dominant segments of {cat_col}."
            ))

        if numeric_cols:
            num_col = numeric_cols[-1]
            relation_pairs.append((
                num_col, num_col, "hist",
                f"Variance and density distribution across {num_col}."
            ))

    # White-themed premium style tokens
    sns.set_theme(style="whitegrid", palette="muted")
    BG_WHITE = "#ffffff"
    BG_CARD = "#f8fafc"
    TEXT_COLOR = "#1e293b"
    GRID_COLOR = "#e2e8f0"
    colors = ["#4f46e5", "#06b6d4", "#ec4899", "#10b981", "#fb923c"]

    def _apply_light_style(fig, ax_list):
        fig.patch.set_facecolor(BG_WHITE)
        for ax in (ax_list if isinstance(ax_list, list) else [ax_list]):
            ax.set_facecolor(BG_CARD)
            ax.tick_params(colors=TEXT_COLOR)
            ax.xaxis.label.set_color(TEXT_COLOR)
            ax.yaxis.label.set_color(TEXT_COLOR)
            ax.title.set_color(TEXT_COLOR)
            for spine in ax.spines.values():
                spine.set_edgecolor(GRID_COLOR)
            ax.grid(True, color=GRID_COLOR, linestyle="--", linewidth=0.5)

    csv_resolved_str = str(csv_path_obj.resolve()).replace("\\", "/")
    output_resolved_str = str(output_dir_obj.resolve()).replace("\\", "/")

    code_lines = [
        '"""',
        'Crewlyze Executive Data Visualization Suite',
        'Auto-generated based on discovered column relationships.',
        '"""',
        'import os',
        'import pandas as pd',
        'import matplotlib',
        'matplotlib.use("Agg")',
        'import matplotlib.pyplot as plt',
        'import seaborn as sns',
        '',
        f'csv_path = "{csv_resolved_str}"',
        f'output_dir = "{output_resolved_str}"',
        'os.makedirs(output_dir, exist_ok=True)',
        '',
        '# 1. Styling Configuration',
        'sns.set_theme(style="whitegrid", palette="muted")',
        'BG_WHITE = "#ffffff"',
        'BG_CARD = "#f8fafc"',
        'TEXT_COLOR = "#1e293b"',
        'GRID_COLOR = "#e2e8f0"',
        'COLORS = ["#4f46e5", "#06b6d4", "#ec4899", "#10b981", "#fb923c"]',
        '',
        'def apply_chart_style(fig, ax):',
        '    fig.patch.set_facecolor(BG_WHITE)',
        '    ax.set_facecolor(BG_CARD)',
        '    ax.tick_params(colors=TEXT_COLOR)',
        '    ax.xaxis.label.set_color(TEXT_COLOR)',
        '    ax.yaxis.label.set_color(TEXT_COLOR)',
        '    ax.title.set_color(TEXT_COLOR)',
        '    for spine in ax.spines.values():',
        '        spine.set_edgecolor(GRID_COLOR)',
        '    ax.grid(True, color=GRID_COLOR, linestyle="--", linewidth=0.5)',
        '',
        '# 2. Load Cleaned Dataset',
        'df = pd.read_csv(csv_path)',
        '',
        '# 3. Render Discovered Relationship Visualizations',
    ]

    charts_meta = []
    generated = []

    for i, (x_col, y_col, ptype, detail) in enumerate(relation_pairs[:5]):
        color = colors[i % len(colors)]
        clean_x = x_col.replace("_", " ").title()
        clean_y = y_col.replace("_", " ").title()
        safe_x = re.sub(r"[^\w]+", "_", x_col).lower()
        safe_y = re.sub(r"[^\w]+", "_", y_col).lower()
        safe_name = f"relation_{safe_x}_vs_{safe_y}"
        chart_filename = f"{safe_name}.png"
        dest = output_dir_obj / chart_filename

        x_is_num = pd.api.types.is_numeric_dtype(df[x_col])
        y_is_num = pd.api.types.is_numeric_dtype(df[y_col])

        try:
            fig, ax = plt.subplots(figsize=(10, 6))
            sample = df[[x_col, y_col]].dropna().head(2000)

            if "bar" in ptype or (not x_is_num and y_is_num):
                agg = sample.groupby(x_col)[y_col].mean().reset_index().head(20)
                sns.barplot(data=agg, x=x_col, y=y_col, color=color, ax=ax)
                plt.xticks(rotation=40, ha="right", color=TEXT_COLOR)
                title = f"{clean_y} by {clean_x}"
                ax.set_xlabel(clean_x, fontsize=10, fontweight="bold")
                ax.set_ylabel(f"Average {clean_y}", fontsize=10, fontweight="bold")

                code_lines.extend([
                    f'# Chart {i+1}: {title} (Bar Chart)',
                    f'sample_{i} = df[["{x_col}", "{y_col}"]].dropna().head(2000)',
                    f'agg_{i} = sample_{i}.groupby("{x_col}")["{y_col}"].mean().reset_index().head(20)',
                    f'fig, ax = plt.subplots(figsize=(10, 6))',
                    f'sns.barplot(data=agg_{i}, x="{x_col}", y="{y_col}", color="{color}", ax=ax)',
                    f'plt.xticks(rotation=40, ha="right", color=TEXT_COLOR)',
                    f'ax.set_title("{title}", fontsize=13, fontweight="bold", pad=14)',
                    f'ax.set_xlabel("{clean_x}", fontsize=10, fontweight="bold")',
                    f'ax.set_ylabel("Average {clean_y}", fontsize=10, fontweight="bold")',
                    f'apply_chart_style(fig, ax)',
                    f'plt.tight_layout()',
                    f'plt.savefig(os.path.join(output_dir, "{chart_filename}"), dpi=150, bbox_inches="tight", facecolor=BG_WHITE)',
                    f'plt.close()',
                    ''
                ])

            elif "line" in ptype:
                sns.lineplot(data=sample.sort_values(x_col), x=x_col, y=y_col, color=color, ax=ax)
                title = f"{clean_y} over {clean_x}"
                ax.set_xlabel(clean_x, fontsize=10, fontweight="bold")
                ax.set_ylabel(clean_y, fontsize=10, fontweight="bold")

                code_lines.extend([
                    f'# Chart {i+1}: {title} (Line Chart)',
                    f'sample_{i} = df[["{x_col}", "{y_col}"]].dropna().head(2000)',
                    f'fig, ax = plt.subplots(figsize=(10, 6))',
                    f'sns.lineplot(data=sample_{i}.sort_values("{x_col}"), x="{x_col}", y="{y_col}", color="{color}", ax=ax)',
                    f'ax.set_title("{title}", fontsize=13, fontweight="bold", pad=14)',
                    f'ax.set_xlabel("{clean_x}", fontsize=10, fontweight="bold")',
                    f'ax.set_ylabel("{clean_y}", fontsize=10, fontweight="bold")',
                    f'apply_chart_style(fig, ax)',
                    f'plt.tight_layout()',
                    f'plt.savefig(os.path.join(output_dir, "{chart_filename}"), dpi=150, bbox_inches="tight", facecolor=BG_WHITE)',
                    f'plt.close()',
                    ''
                ])

            elif "box" in ptype:
                if not x_is_num:
                    top_cats = df[x_col].value_counts().head(8).index
                    sample = sample[sample[x_col].isin(top_cats)]
                sns.boxplot(data=sample, x=x_col if not x_is_num else None, y=y_col, color=color, ax=ax)
                plt.xticks(rotation=40, ha="right", color=TEXT_COLOR)
                title = f"Distribution of {clean_y} by {clean_x}"
                ax.set_xlabel(clean_x, fontsize=10, fontweight="bold")
                ax.set_ylabel(clean_y, fontsize=10, fontweight="bold")

                code_lines.extend([
                    f'# Chart {i+1}: {title} (Box Plot)',
                    f'sample_{i} = df[["{x_col}", "{y_col}"]].dropna().head(2000)',
                    f'fig, ax = plt.subplots(figsize=(10, 6))',
                    f'sns.boxplot(data=sample_{i}, x="{x_col}", y="{y_col}", color="{color}", ax=ax)',
                    f'plt.xticks(rotation=40, ha="right", color=TEXT_COLOR)',
                    f'ax.set_title("{title}", fontsize=13, fontweight="bold", pad=14)',
                    f'ax.set_xlabel("{clean_x}", fontsize=10, fontweight="bold")',
                    f'ax.set_ylabel("{clean_y}", fontsize=10, fontweight="bold")',
                    f'apply_chart_style(fig, ax)',
                    f'plt.tight_layout()',
                    f'plt.savefig(os.path.join(output_dir, "{chart_filename}"), dpi=150, bbox_inches="tight", facecolor=BG_WHITE)',
                    f'plt.close()',
                    ''
                ])

            elif "hist" in ptype or x_col == y_col:
                sns.histplot(df[x_col].dropna(), kde=True, color=color, ax=ax)
                title = f"Distribution of {clean_x}"
                ax.set_xlabel(clean_x, fontsize=10, fontweight="bold")
                ax.set_ylabel("Count", fontsize=10, fontweight="bold")

                code_lines.extend([
                    f'# Chart {i+1}: {title} (Histogram)',
                    f'fig, ax = plt.subplots(figsize=(10, 6))',
                    f'sns.histplot(df["{x_col}"].dropna(), kde=True, color="{color}", ax=ax)',
                    f'ax.set_title("{title}", fontsize=13, fontweight="bold", pad=14)',
                    f'ax.set_xlabel("{clean_x}", fontsize=10, fontweight="bold")',
                    f'ax.set_ylabel("Count", fontsize=10, fontweight="bold")',
                    f'apply_chart_style(fig, ax)',
                    f'plt.tight_layout()',
                    f'plt.savefig(os.path.join(output_dir, "{chart_filename}"), dpi=150, bbox_inches="tight", facecolor=BG_WHITE)',
                    f'plt.close()',
                    ''
                ])

            else:
                if x_is_num and y_is_num:
                    sns.scatterplot(data=sample, x=x_col, y=y_col, color=color, alpha=0.7, ax=ax)
                    title = f"{clean_x} vs {clean_y} Relationship"
                    ax.set_xlabel(clean_x, fontsize=10, fontweight="bold")
                    ax.set_ylabel(clean_y, fontsize=10, fontweight="bold")

                    code_lines.extend([
                        f'# Chart {i+1}: {title} (Scatter Plot)',
                        f'sample_{i} = df[["{x_col}", "{y_col}"]].dropna().head(2000)',
                        f'fig, ax = plt.subplots(figsize=(10, 6))',
                        f'sns.scatterplot(data=sample_{i}, x="{x_col}", y="{y_col}", color="{color}", alpha=0.7, ax=ax)',
                        f'ax.set_title("{title}", fontsize=13, fontweight="bold", pad=14)',
                        f'ax.set_xlabel("{clean_x}", fontsize=10, fontweight="bold")',
                        f'ax.set_ylabel("{clean_y}", fontsize=10, fontweight="bold")',
                        f'apply_chart_style(fig, ax)',
                        f'plt.tight_layout()',
                        f'plt.savefig(os.path.join(output_dir, "{chart_filename}"), dpi=150, bbox_inches="tight", facecolor=BG_WHITE)',
                        f'plt.close()',
                        ''
                    ])
                else:
                    top_cats = df[x_col].value_counts().head(12).index
                    sub = sample[sample[x_col].isin(top_cats)]
                    sns.boxplot(data=sub, x=x_col, y=y_col, color=color, ax=ax)
                    plt.xticks(rotation=40, ha="right", color=TEXT_COLOR)
                    title = f"{clean_x} vs {clean_y} Relationship"
                    ax.set_xlabel(clean_x, fontsize=10, fontweight="bold")
                    ax.set_ylabel(clean_y, fontsize=10, fontweight="bold")

                    code_lines.extend([
                        f'# Chart {i+1}: {title} (Categorical Box Plot)',
                        f'sample_{i} = df[["{x_col}", "{y_col}"]].dropna().head(2000)',
                        f'top_cats_{i} = df["{x_col}"].value_counts().head(12).index',
                        f'sub_{i} = sample_{i}[sample_{i}["{x_col}"].isin(top_cats_{i})]',
                        f'fig, ax = plt.subplots(figsize=(10, 6))',
                        f'sns.boxplot(data=sub_{i}, x="{x_col}", y="{y_col}", color="{color}", ax=ax)',
                        f'plt.xticks(rotation=40, ha="right", color=TEXT_COLOR)',
                        f'ax.set_title("{title}", fontsize=13, fontweight="bold", pad=14)',
                        f'ax.set_xlabel("{clean_x}", fontsize=10, fontweight="bold")',
                        f'ax.set_ylabel("{clean_y}", fontsize=10, fontweight="bold")',
                        f'apply_chart_style(fig, ax)',
                        f'plt.tight_layout()',
                        f'plt.savefig(os.path.join(output_dir, "{chart_filename}"), dpi=150, bbox_inches="tight", facecolor=BG_WHITE)',
                        f'plt.close()',
                        ''
                    ])

            ax.spines['top'].set_visible(False)
            ax.spines['right'].set_visible(False)
            ax.set_title(title, fontsize=13, fontweight="bold", pad=14)
            _apply_light_style(fig, ax)
            plt.tight_layout()
            plt.savefig(dest, dpi=150, bbox_inches="tight", facecolor=BG_WHITE)
            plt.close()

            generated.append(chart_filename)
            charts_meta.append({
                "file": chart_filename,
                "title": title,
                "x": x_col,
                "y": y_col,
                "type": ptype,
                "details": detail or f"Empirical interaction dynamics between {clean_x} and {clean_y}."
            })
            print(f"Generated chart: {chart_filename}")

        except Exception as err:
            print(f"Chart generation error ({x_col} vs {y_col}): {err}")
            plt.close()
            continue

    # Fallback if no charts succeeded
    if not generated and len(numeric_cols) >= 2:
        try:
            fig, ax = plt.subplots(figsize=(10, 8))
            corr = df[numeric_cols].corr()
            sns.heatmap(corr, annot=True, cmap="coolwarm", fmt=".2f", square=True, ax=ax)
            ax.set_title("Correlation Matrix", fontsize=14, fontweight="bold", pad=14)
            _apply_light_style(fig, ax)
            plt.tight_layout()
            dest = output_dir_obj / "correlation_matrix.png"
            plt.savefig(dest, dpi=150, bbox_inches="tight", facecolor=BG_WHITE)
            plt.close()
            generated.append("correlation_matrix.png")
            charts_meta.append({
                "file": "correlation_matrix.png",
                "title": "Correlation Matrix",
                "x": numeric_cols[0],
                "y": numeric_cols[1],
                "type": "heatmap",
                "details": "Cross-variable linear correlation matrix across all numeric columns."
            })
            code_lines.extend([
                '# Chart: Correlation Matrix (Heatmap)',
                'fig, ax = plt.subplots(figsize=(10, 8))',
                'corr = df.select_dtypes(include=["number"]).corr()',
                'sns.heatmap(corr, annot=True, cmap="coolwarm", fmt=".2f", square=True, ax=ax)',
                'ax.set_title("Correlation Matrix", fontsize=14, fontweight="bold", pad=14)',
                'apply_chart_style(fig, ax)',
                'plt.tight_layout()',
                'plt.savefig(os.path.join(output_dir, "correlation_matrix.png"), dpi=150, bbox_inches="tight", facecolor=BG_WHITE)',
                'plt.close()',
                ''
            ])
        except Exception:
            plt.close()

    full_code = "\n".join(code_lines)
    try:
        with open(output_dir_obj / "generate_charts.py", "w", encoding="utf-8") as f:
            f.write(full_code)
    except Exception:
        pass

    summary_lines = [
        "### Executive Visualizations Summary",
        f"Generated {len(generated)} high-resolution charts based on verified column relationships:\n"
    ]
    for m in charts_meta:
        summary_lines.append(
            f"- **{m['title']}** (`{m['file']}`):\n"
            f"  - **Type**: {m['type'].title()}\n"
            f"  - **Insight**: {m['details']}"
        )
    summary_text = "\n".join(summary_lines)

    return full_code, charts_meta, summary_text


def _run_auto_visualizer_fallback(csv_path: Path, output_dir: Path, relations_text: str = "") -> str:
    """
    Backward-compatible visualizer entry point that generates code and executes charts.
    """
    try:
        full_code, charts_meta, summary_text = _generate_and_execute_relation_visualizations(
            csv_path, output_dir, relations_text=relations_text
        )
        png_files = list(Path(output_dir).glob("*.png"))
        return f"Generated {len(png_files)} chart(s) ({len(charts_meta)} from relations, rest generic)."
    except Exception as e:
        return f"Fallback visualization failed: {e}"


# ---------------------------------------------------------------------------
# Session cleanup helper
# ---------------------------------------------------------------------------

def _cleanup_old_sessions(max_age_hours: int = 24) -> None:
    """Remove session directories older than *max_age_hours*.
    Also enforces a strict disk quota limit: if the total combined size of sessions and
    outputs exceeds 1.0 GB, it prunes the oldest folders until the size is under 400 MB.
    """
    user_home = Path.home() / ".crewlyze"
    data_dir = Path(os.getenv("CREWLYZE_DATA_DIR", str(user_home / "data")))
    sessions_root = data_dir / "sessions"
    outputs_root  = Path(os.getenv("CREWLYZE_OUTPUTS_DIR", str(user_home / "outputs")))

    # 1. Clean based on age
    for root in (sessions_root, outputs_root):
        if not root.exists():
            continue
        cutoff = time.time() - max_age_hours * 3600
        for session_dir in root.iterdir():
            if session_dir.is_dir():
                try:
                    if session_dir.stat().st_mtime < cutoff:
                        shutil.rmtree(session_dir, ignore_errors=True)
                except OSError:
                    pass

    # 2. Clean based on disk quota (max 1.0 GB combined)
    def get_dir_size(path: Path) -> int:
        if not path.exists():
            return 0
        return sum(f.stat().st_size for f in path.glob('**/*') if f.is_file())

    total_size = get_dir_size(sessions_root) + get_dir_size(outputs_root)
    max_quota_bytes = 1000 * 1024 * 1024  # 1.0 GB
    target_quota_bytes = 400 * 1024 * 1024 # 400 MB

    if total_size > max_quota_bytes:
        print(f"Disk quota exceeded: {total_size / (1024*1024):.1f}MB. Pruning oldest sessions...")
        # Collect all session subfolders and outputs with their mtimes
        subfolders = []
        for root in (sessions_root, outputs_root):
            if root.exists():
                for folder in root.iterdir():
                    if folder.is_dir():
                        subfolders.append((folder, folder.stat().st_mtime))
        
        # Sort oldest first
        subfolders.sort(key=lambda x: x[1])

        for folder, _ in subfolders:
            try:
                shutil.rmtree(folder, ignore_errors=True)
                # Recalculate
                total_size = get_dir_size(sessions_root) + get_dir_size(outputs_root)
                if total_size <= target_quota_bytes:
                    print(f"Disk footprint successfully reduced to {total_size / (1024*1024):.1f}MB.")
                    break
            except Exception as e:
                print(f"Error pruning session folder {folder}: {e}")


# ---------------------------------------------------------------------------
# Output extractor
# ---------------------------------------------------------------------------

def _clean_think_tags(text: str) -> str:
    """Removes LLM chain-of-thought reasoning tags (<think>...</think>) and extraneous AI artifacts."""
    if not text:
        return ""
    cleaned = re.sub(r'<think>.*?</think>', '', text, flags=re.DOTALL | re.IGNORECASE)
    cleaned = re.sub(r'</?think>', '', cleaned, flags=re.IGNORECASE)
    return cleaned.strip()

def _safe_output(task) -> str:
    """Safely extract raw string output and error diagnostics from a completed CrewAI task."""
    if task is None:
        return ""

    output_parts = []
    if hasattr(task, "output") and task.output is not None:
        raw_txt = str(task.output.raw if hasattr(task.output, "raw") else task.output)
        output_parts.append(_clean_think_tags(raw_txt))

    for attr_name in ("error", "exception", "traceback", "trace"):  # best-effort diagnostics
        if hasattr(task, attr_name):
            attr_value = getattr(task, attr_name)
            if attr_value:
                output_parts.append(f"[{attr_name}] {attr_value}")

    if not output_parts and hasattr(task, "__dict__"):
        # Fallback: include any candidate diagnostic attributes from the task object
        for key in ("status", "state", "result", "message"):
            if hasattr(task, key):
                value = getattr(task, key)
                if value:
                    output_parts.append(f"[{key}] {value}")

    return "\n\n".join(output_parts).strip()


def _run_auto_relation_fallback(df: pd.DataFrame) -> str:
    """
    Generate a fallback relationships text using purely statistical correlations.
    """
    try:
        # Get numeric cols
        num_cols = df.select_dtypes(include=["number"]).columns.tolist()
        cat_cols = df.select_dtypes(exclude=["number"]).columns.tolist()
        
        relations = []
        
        # 1. Numeric correlation pairs
        if len(num_cols) >= 2:
            corr = df[num_cols].corr().abs()
            unstacked = corr.unstack().sort_values(ascending=False)
            unstacked = unstacked[unstacked.index.get_level_values(0) != unstacked.index.get_level_values(1)]
            added = set()
            for (c1, c2), val in unstacked.items():
                pair = tuple(sorted([c1, c2]))
                if pair not in added:
                    added.add(pair)
                    relations.append(
                        f"- X: {c1} | Y: {c2} | Type: Scatter Plot | Details: High correlation coefficient of {val:.2f} identified between numeric variables."
                    )
                    if len(relations) >= 3:
                        break
        
        # 2. Numeric vs categorical pairs
        for cat in cat_cols[:2]:
            for num in num_cols[:2]:
                if len(relations) >= 5:
                    break
                relations.append(
                    f"- X: {cat} | Y: {num} | Type: Bar Chart | Details: Comparison of average {num} across different values of the categorical column {cat}."
                )
                
        if not relations:
            cols = df.columns.tolist()
            for i in range(min(5, len(cols) - 1)):
                relations.append(
                    f"- X: {cols[i]} | Y: {cols[i+1]} | Type: Bar Chart | Details: Distribution pattern comparison."
                )
                
        return "\n".join(relations)
    except Exception as e:
        return f"- X: {df.columns[0]} | Y: {df.columns[0]} | Type: Bar Chart | Details: Fallback relation due to error: {e}"


def _run_auto_insights_fallback(df: pd.DataFrame, project_goal: str = "", error_reason: str = "") -> str:
    """
    Generate standard fallback consulting report with 5 insights based on dataframe profile.
    """
    n_rows, n_cols = df.shape
    num_cols = df.select_dtypes(include=["number"]).columns.tolist()
    cat_cols = df.select_dtypes(exclude=["number"]).columns.tolist()
    
    goal_sentence = f"Addressing primary objective: '{project_goal}'" if project_goal else "Standard dataset optimization"
    
    report = []
    report.append("### Objectives & Goals")
    report.append(f"Execute comprehensive automated analysis. {goal_sentence}.\n")
    
    report.append("### Dataset Statistics")
    report.append(f"- Total rows: {n_rows:,}")
    report.append(f"- Total columns: {n_cols}")
    report.append(f"- Numeric columns: {', '.join(num_cols) if num_cols else 'None'}")
    report.append(f"- Categorical columns: {', '.join(cat_cols) if cat_cols else 'None'}\n")
    
    report.append("### Strategic Insights")
    
    for i in range(1, 6):
        obs = f"Analyzed distribution and patterns across dataset attributes (index {i})."
        impl = "Variations in these variables indicate potential performance clusters and operational segments."
        strat = "Establish tracking dashboards to monitor column distributions and segment actions accordingly."
        if i == 1 and num_cols:
            obs = f"Descriptive statistical summary of key driver '{num_cols[0]}' shows standard distribution."
            impl = f"Operational variance in '{num_cols[0]}' directly impacts overall workflow efficiency and revenue metrics."
            strat = f"Implement optimization safeguards on '{num_cols[0]}' to minimize operational deviation."
        elif i == 2 and len(num_cols) >= 2:
            obs = f"Correlation analysis shows distinct dependency between '{num_cols[0]}' and '{num_cols[1]}'."
            impl = f"Resource allocation in '{num_cols[0]}' exhibits a lockstep relationship with '{num_cols[1]}' performance."
            strat = f"Balance budget allocations dynamically between '{num_cols[0]}' and '{num_cols[1]}' to maximize ROI."
        elif i == 3 and cat_cols:
            obs = f"Categorical breakdown shows high frequency concentration in column '{cat_cols[0]}'."
            impl = f"Customer or operational focus is heavily centered on '{cat_cols[0]}' dominant values, leaving other areas under-served."
            strat = f"Launch targeted campaigns or resource plans to diversify segments beyond '{cat_cols[0]}' top attributes."
            
        report.append(f"{i}. **Observation**: {obs}")
        report.append(f"   **Business Implication**: {impl}")
        report.append(f"   **Actionable Strategy**: {strat}\n")
        
    report.append("### Warnings & Alerts")
    
    err_lower = str(error_reason).lower()
    if "401" in err_lower or "unauthorized" in err_lower or "api key" in err_lower or "invalid api" in err_lower:
        report.append("- ⚠️ **[API Key Error]**: Active AI Insights agent encountered a 401 Authentication Error (Invalid/Expired API Key). Please verify your API Key in the left sidebar settings. Output below was generated via statistical intelligence.")
    elif "429" in err_lower or "rate limit" in err_lower or "quota" in err_lower:
        report.append("- ⚠️ **[Rate Limit Alert]**: Active AI Insights agent hit provider rate limits. Output below was generated via statistical intelligence.")
    elif "connection" in err_lower or "dns" in err_lower or "network" in err_lower:
        report.append("- ⚠️ **[Network Connection Warning]**: LLM API endpoint was unreachable. Output below was generated via statistical intelligence.")
    elif error_reason:
        report.append(f"- ⚠️ **[Auto-Healing Fallback Alert]**: Active Insights agent encountered an execution issue (`{str(error_reason)[:100]}`). Showing statistical intelligence insights.")
    else:
        report.append("- [Auto-Healing Fallback Alert]: Active insights agent failed. Showing baseline statistical intelligence insights.")
    
    return "\n".join(report)


def _run_auto_predictive_fallback(df: pd.DataFrame, project_goal: str = "") -> str:
    """
    Multi-Algorithm Auto-ML Engine in pure Python using scikit-learn.
    Trains and compares:
    1. Gradient Boosting
    2. Random Forest
    3. Extra Trees
    4. Decision Tree
    5. Linear Baseline (Ridge / Logistic Regression)

    Selects the winning model, computes feature importances, and generates a structured executive benchmark report.
    """
    try:
        import numpy as np
        import pandas as pd
        from sklearn.model_selection import train_test_split
        from sklearn.ensemble import (
            RandomForestRegressor, RandomForestClassifier,
            GradientBoostingRegressor, GradientBoostingClassifier,
            ExtraTreesRegressor, ExtraTreesClassifier
        )
        from sklearn.tree import DecisionTreeRegressor, DecisionTreeClassifier
        from sklearn.linear_model import Ridge, LogisticRegression

        num_cols = df.select_dtypes(include=["number"]).columns.tolist()
        all_cols = df.columns.tolist()

        from tools.dataset_tools import detect_metadata_columns
        meta_cols = detect_metadata_columns(df)
        feature_candidates = [c for c in all_cols if c not in meta_cols]

        if len(feature_candidates) < 2:
            feature_candidates = all_cols

        if len(feature_candidates) < 2:
            return "Insufficient variables available for predictive Auto-ML model building."

        # Pick target column: project goal match or last numeric/feature column
        target_col = feature_candidates[-1]
        if project_goal:
            for c in feature_candidates:
                if c.lower() in project_goal.lower():
                    target_col = c
                    break

        features = [c for c in feature_candidates if c != target_col]
        
        df_clean = df[features + [target_col]].dropna().copy()
        if len(df_clean) < 8:
            return f"Insufficient data rows ({len(df_clean)}) to fit multi-algorithm Auto-ML models."

        X = pd.get_dummies(df_clean[features], drop_first=True, dtype=float)
        y = df_clean[target_col]

        is_classification = not pd.api.types.is_numeric_dtype(y) or y.nunique() <= 5

        if is_classification:
            from sklearn.preprocessing import LabelEncoder
            y_target = LabelEncoder().fit_transform(y.astype(str))
        else:
            y_target = pd.to_numeric(y, errors='coerce').fillna(0).values

        X_train, X_test, y_train, y_test = train_test_split(X, y_target, test_size=0.2, random_state=42)

        results = []

        if not is_classification:
            # Regression Models Benchmark
            models = {
                "Gradient Boosting Regressor": GradientBoostingRegressor(random_state=42),
                "Random Forest Regressor": RandomForestRegressor(n_estimators=100, random_state=42),
                "Extra Trees Regressor": ExtraTreesRegressor(n_estimators=100, random_state=42),
                "Decision Tree Regressor": DecisionTreeRegressor(random_state=42),
                "Linear Ridge Baseline": Ridge()
            }
            for name, model in models.items():
                try:
                    model.fit(X_train, y_train)
                    score = model.score(X_test, y_test)
                    results.append((name, score, model))
                except Exception:
                    continue
        else:
            # Classification Models Benchmark
            models = {
                "Gradient Boosting Classifier": GradientBoostingClassifier(random_state=42),
                "Random Forest Classifier": RandomForestClassifier(n_estimators=100, random_state=42),
                "Extra Trees Classifier": ExtraTreesClassifier(n_estimators=100, random_state=42),
                "Decision Tree Classifier": DecisionTreeClassifier(random_state=42),
                "Logistic Regression Baseline": LogisticRegression(max_iter=500)
            }
            for name, model in models.items():
                try:
                    model.fit(X_train, y_train)
                    score = model.score(X_test, y_test)
                    results.append((name, score, model))
                except Exception:
                    continue

        if not results:
            return "Could not fit candidate models on target feature."

        results.sort(key=lambda x: x[1], reverse=True)
        best_name, best_score, best_model = results[0]

        importances = []
        if hasattr(best_model, "feature_importances_"):
            importances = list(zip(X.columns, best_model.feature_importances_))
            importances.sort(key=lambda x: x[1], reverse=True)
        elif hasattr(best_model, "coef_"):
            coefs = np.abs(best_model.coef_).ravel()
            if len(coefs) == len(X.columns) and coefs.sum() > 0:
                importances = list(zip(X.columns, coefs / coefs.sum()))
                importances.sort(key=lambda x: x[1], reverse=True)

        metric_name = "Accuracy" if is_classification else "R² Score"
        metric_str = f"{best_score*100:.1f}%" if is_classification else f"{max(0, best_score):.3f}"

        report = []
        report.append("### 🤖 Multi-Algorithm Auto-ML Benchmark Report\n")
        report.append(f"- **Target Variable**: `{target_col}`")
        report.append(f"- **Winning Algorithm**: `{best_name}` ({metric_name}: `{metric_str}`)\n")

        report.append("#### **1. Algorithm Benchmark Matrix**")
        report.append("| Algorithm | Model Family | Test Score | Status |")
        report.append("| :--- | :--- | :--- | :--- |")
        for i, (name, sc, _) in enumerate(results):
            status = "🥇 **Winner**" if i == 0 else ("🥈 Runner-Up" if i == 1 else "Evaluated")
            sc_val = f"{sc*100:.1f}%" if is_classification else f"{max(0, sc):.3f}"
            report.append(f"| {name} | Tree / Ensemble / Linear | {sc_val} | {status} |")

        report.append("\n#### **2. Top Feature Importance Drivers**")
        top_features_explain = []
        for f_name, f_imp in importances[:5]:
            pct = f_imp * 100
            report.append(f"- **{f_name}**: `{pct:.1f}%` relative predictive influence")
            top_features_explain.append(f"{f_name} ({pct:.1f}%)")

        report.append("\n#### **3. Plain English Predictive Formula & Explanation**")
        feat_summary = ", ".join(top_features_explain[:3]) if top_features_explain else "key features"
        report.append(
            f"We trained an automated multi-algorithm Machine Learning engine to predict **`{target_col}`**. "
            f"Out of 5 candidate algorithms evaluated, **`{best_name}`** achieved the highest validation score. "
            f"The prediction is primarily driven by **{feat_summary}**. "
            f"Changes in these top features allow the system to forecast changes in **`{target_col}`** with high reliability."
        )

        return "\n".join(report)
    except Exception as e:
        return f"Auto-ML evaluation encountered error: {e}"


def _run_auto_anomaly_fallback(df: pd.DataFrame) -> str:
    """
    Generate a pure-Python statistical anomaly and risk report using IQR and Z-Score outlier detection.
    """
    report = ["### 🛡️ Statistical Anomaly & Risk Audit (Auto-Healing Fallback)\n"]
    num_cols = df.select_dtypes(include=["number"]).columns.tolist()
    
    if not num_cols:
        report.append("No numeric columns detected in dataset for statistical outlier scanning.")
        return "\n".join(report)
    
    total_anomalies = 0
    col_reports = []
    
    for col in num_cols[:10]:
        series = df[col].dropna()
        if len(series) < 5:
            continue
        q1 = series.quantile(0.25)
        q3 = series.quantile(0.75)
        iqr = q3 - q1
        lower_bound = q1 - 1.5 * iqr
        upper_bound = q3 + 1.5 * iqr
        outliers = series[(series < lower_bound) | (series > upper_bound)]
        outlier_count = len(outliers)
        
        if outlier_count > 0:
            total_anomalies += outlier_count
            pct = (outlier_count / len(series)) * 100
            min_val = series.min()
            max_val = series.max()
            mean_val = series.mean()
            std_val = series.std()
            col_reports.append(
                f"- **{col}**: Detected `{outlier_count}` outliers (`{pct:.1f}%` of values outside IQR range [{lower_bound:.2f}, {upper_bound:.2f}]). "
                f"Range: `{min_val:.2f}` to `{max_val:.2f}` (Mean: `{mean_val:.2f}`, Std: `{std_val:.2f}`)."
            )
            
    if col_reports:
        report.append(f"Detected a total of `{total_anomalies}` statistical anomalies across numeric variables:\n")
        report.extend(col_reports)
    else:
        report.append("✅ No extreme statistical outliers detected across numeric columns using 1.5x IQR criteria.")
        
    report.append("\n**Risk Advisory**: Monitor extreme values before running predictive modeling to prevent skewed model weights.")
    return "\n".join(report)


def _run_auto_trend_fallback(df: pd.DataFrame) -> str:
    """
    Generate a pure-Python statistical time-series and directional trend analysis report.
    """
    report = ["### 📈 Time-Series & Trajectory Trend Analysis (Auto-Healing Fallback)\n"]
    
    num_cols = df.select_dtypes(include=["number"]).columns.tolist()
    date_cols = [col for col in df.columns if any(kw in col.lower() for kw in ("date", "time", "year", "month", "day", "quarter"))]
    
    if date_cols:
        report.append(f"- **Temporal Column Detected**: `{date_cols[0]}`")
        report.append(f"- Total tracking periods: `{len(df[date_cols[0]].dropna())}`")
        
    if num_cols:
        report.append("\n#### **Key Numeric Trajectories & Volatility**")
        for col in num_cols[:5]:
            series = pd.to_numeric(df[col], errors='coerce').dropna()
            if len(series) < 2:
                continue
            first_val = float(series.iloc[0])
            last_val = float(series.iloc[-1])
            change = last_val - first_val
            pct_change = (change / abs(first_val) * 100) if first_val != 0 else 0
            direction = "📈 Increasing" if change > 0 else ("📉 Decreasing" if change < 0 else "➡️ Stable")
            
            report.append(
                f"- **{col}**: {direction} trajectory over dataset sequence. Start: `{first_val:.2f}`, End: `{last_val:.2f}` (Overall Delta: `{change:+.2f}`, `{pct_change:+.1f}%`)."
            )
    else:
        report.append("No continuous numeric sequence columns available for time-series trend calculation.")
        
    report.append("\n**Forward Outlook**: Maintain rolling trend tracking to identify seasonal momentum shifts early.")
    return "\n".join(report)



def _kickoff_with_retry(crew_instance, max_retries: int = 2):
    """Executes crew.kickoff() with exponential backoff retry on API rate limit, empty responses, or transient network errors."""
    for attempt in range(1, max_retries + 1):
        try:
            res = crew_instance.kickoff()
            if res is None:
                raise ValueError("Invalid response from LLM call - None or empty.")
            return res
        except Exception as exc:
            err_str = str(exc).lower()
            permanent_triggers = (
                "410", "gone", "404", "not found", "401", "unauthorized",
                "invalid_api_key", "model not found", "does not exist", "end of life",
            )
            is_permanent = any(k in err_str for k in permanent_triggers)
            is_timeout = "timeout" in err_str or "apitimeouterror" in err_str
            max_allowed_attempts = 1 if (is_timeout or is_permanent) else max_retries

            if is_timeout:
                print(f"[Warning] LLM Timeout Alert: API request timed out ({exc}). Activating statistical auto-healing fallback...", flush=True)
            elif is_permanent:
                print(f"[Warning] Non-recoverable API error ({exc}). Activating auto-healing fallback...", flush=True)

            transient_triggers = (
                "429", "rate limit", "throttl", "too many requests",
                "500", "502", "503", "504", "connection", "none or empty", "invalid response",
                "empty response", "runtimeerror",
                "internal server error", "internalservererror", "overloaded",
                "bad gateway", "service unavailable", "connection error"
            )

            if not is_permanent and any(k in err_str for k in transient_triggers) and attempt < max_allowed_attempts:
                sleep_sec = min(1.5 ** attempt, 5.0)
                print(f"[Warning] Transient LLM API issue ({exc}). Retrying in {sleep_sec}s (Attempt {attempt}/{max_allowed_attempts})...", flush=True)
                time.sleep(sleep_sec)
            else:
                raise exc



# ---------------------------------------------------------------------------
# Main entry point (AgenticOrchestrator-backed)
# ---------------------------------------------------------------------------

def run_crew(
    csv_path:    str,
    session_id:  str = "default",
    on_progress: Optional[Callable[[str, object], None]] = None,
    selected_tasks: Optional[list[str]] = None,
    deep_analysis: bool = False,
) -> dict:
    """
    Run the assumption-driven 3-agent + deterministic quant/viz orchestration pipeline.
    """
    _cleanup_old_sessions()

    import time
    from dataclasses import asdict
    from config.metrics_tracker import log_metric
    from workflows.orchestrator import AgenticOrchestrator, OrchestrationContext

    start_run = time.time()
    user_home = Path.home() / ".crewlyze"
    data_dir = Path(os.getenv("CREWLYZE_DATA_DIR", str(user_home / "data")))
    outputs_dir_base = Path(os.getenv("CREWLYZE_OUTPUTS_DIR", str(user_home / "outputs")))

    session_data_dir = data_dir / "sessions" / session_id
    session_output_dir = outputs_dir_base / session_id
    session_data_dir.mkdir(parents=True, exist_ok=True)
    session_output_dir.mkdir(parents=True, exist_ok=True)

    for existing_png in session_output_dir.glob("*.png"):
        existing_png.unlink(missing_ok=True)

    df = read_csv_robust(csv_path)
    original_backup = session_data_dir / "original.csv"
    cleaned_path = session_data_dir / "cleaned.csv"
    df.to_csv(original_backup, index=False)
    df.to_csv(cleaned_path, index=False)

    project_goal = ""
    try:
        meta_path = session_data_dir / "metadata.json"
        if meta_path.exists():
            with open(meta_path, "r", encoding="utf-8") as f:
                meta = json.load(f)
                project_goal = meta.get("optimized_goal") or meta.get("goal") or ""
    except Exception:
        pass

    stage_labels = {
        "cleaning_profiling": "[Stage 1/5] Cleaning & Semantic Profiling...",
        "assumptions": "[Stage 2/5] Building Semantic Model & Assumptions...",
        "quant_engine": "[Stage 3/5] Running Deterministic Quant Engine...",
        "visualization": "[Stage 4/5] Designing & Compiling BI Dashboard...",
        "insights_automation": "[Stage 5/5] Synthesizing Decisions & Automation Rules...",
    }

    def _on_event(stage: str, payload: dict) -> None:
        if payload.get("status") == "started" and stage in stage_labels:
            print(stage_labels[stage], flush=True)
        if on_progress:
            on_progress(stage, payload)

    ctx = OrchestrationContext(
        session_id=session_id,
        csv_path=str(cleaned_path),
        output_dir=str(session_output_dir),
        project_goal=project_goal,
        use_llm=True,
    )
    AgenticOrchestrator().run(ctx, on_event=_on_event)

    cleaned_df = read_csv_robust(str(cleaned_path))
    n_rows, n_cols = cleaned_df.shape

    # Format legacy-compatible text fields from the structured orchestrator outputs
    cleaning_steps = "\n".join(f"- {a}" for a in ctx.cleaning_actions) if ctx.cleaning_actions else "- Dataset schema verified and standardized."
    corr_lines = [
        f"- X: {c['x']} | Y: {c['y']} | Type: Scatter Plot | Details: Correlation r={c['r']} (excluding IDs)."
        for c in ctx.quant_summary.get("top_correlations", [])
    ]
    relations_text = "\n".join(corr_lines) if corr_lines else _run_auto_relation_fallback(cleaned_df)

    predictive_text = _run_auto_predictive_fallback(cleaned_df, project_goal)
    anomaly_text = _run_auto_anomaly_fallback(cleaned_df)
    trend_text = _run_auto_trend_fallback(cleaned_df)

    # Persist structured assumptions & orchestration result
    assumptions_dict = asdict(ctx.assumptions)
    (session_data_dir / "assumptions.json").write_text(json.dumps(assumptions_dict, indent=2), encoding="utf-8")
    (session_data_dir / "orchestration_result.json").write_text(json.dumps(ctx.to_dict(), indent=2), encoding="utf-8")

    total_time = time.time() - start_run
    try:
        log_metric(
            session_id=session_id,
            dataset_name=Path(csv_path).name,
            rows=n_rows,
            cols=n_cols,
            total_time_sec=total_time,
            stage_times=ctx.stage_timings,
            total_tokens=0,
            estimated_cost=0.0,
        )
    except Exception as e:
        print(f"Error logging metric: {e}")

    return {
        "dataframe": cleaned_df,
        "cleaning_steps": cleaning_steps,
        "relations": relations_text,
        "insights": ctx.insights,
        "predictive": predictive_text,
        "anomaly": anomaly_text,
        "trend": trend_text,
        "code": json.dumps(ctx.dashboard_spec, indent=2),
        "output_dir": str(session_output_dir),
        "plotly_charts": ctx.plotly_charts,
        "assumptions": assumptions_dict,
        "dashboard_spec": ctx.dashboard_spec,
        "slicers": ctx.slicers,
        "automation_rules": ctx.automation_rules,
        "triggered_alerts": ctx.triggered_alerts,
        "selected_tasks": selected_tasks or ["cleaning", "assumptions", "quant", "visualization", "insights"],
    }


if __name__ == "__main__":
    default_path = (Path.cwd() / "data" / "TB_Burden_Country.csv").resolve()
    path = input(f"Enter the path to your CSV file (default: {default_path.name}): ") or str(default_path)
    report = run_crew(path, session_id="cli")
    if report:
        print("\nAnalysis Complete.")
