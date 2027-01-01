#!/usr/bin/env python3
"""Create a clean, valid Jupyter notebook (.ipynb, nbformat 4.5).

Stdlib-only helper for the `jupyter-notebook` skill.

Usage:
  python new_notebook.py --kind experiment --title "Compare prompts" --out output/compare.ipynb
  python new_notebook.py --kind tutorial --title "Intro to embeddings" --out intro.ipynb

Options:
  --kind experiment|tutorial   Notebook structure (default: experiment)
  --title <text>               Title cell (required)
  --out <path>                 Output .ipynb path (required)
  --language python|julia|r    Kernel language (default: python)
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from uuid import uuid4

KERNELS = {
    "python": {"name": "python3", "display_name": "Python 3", "language": "python"},
    "julia": {"name": "julia-1.10", "display_name": "Julia 1.10", "language": "julia"},
    "r": {"name": "ir", "display_name": "R", "language": "R"},
}


def source_lines(text: str) -> list:
    lines = text.strip("\n").splitlines()
    return [line + "\n" for line in lines[:-1]] + [lines[-1]] if lines else []


def markdown_cell(cell_id: str, text: str) -> dict:
    return {
        "cell_type": "markdown",
        "id": cell_id,
        "metadata": {},
        "source": source_lines(text),
    }


def code_cell(cell_id: str, text: str) -> dict:
    return {
        "cell_type": "code",
        "id": cell_id,
        "execution_count": None,
        "metadata": {},
        "outputs": [],
        "source": source_lines(text),
    }


def build_notebook(kind: str, title: str, language: str) -> dict:
    kernel = KERNELS[language]
    cells = [markdown_cell(uuid4().hex[:8], f"# {title}\n\n_Write the one-sentence objective here._")]
    if kind == "tutorial":
        cells.append(
            markdown_cell(
                uuid4().hex[:8],
                "## Prerequisites\n\n- <what the reader needs before starting>\n\n"
                "## What you will learn\n\n- <outcome 1>\n- <outcome 2>",
            )
        )
    cells.append(
        markdown_cell(
            uuid4().hex[:8],
            "## Setup\n\nImports and configuration for the whole notebook.",
        )
    )
    base_code = "import sys\nprint(sys.version)"
    if language == "python":
        base_code = "import json\nimport math\n\nprint('Setup ok')"
    cells.append(code_cell(uuid4().hex[:8], base_code))
    if kind == "tutorial":
        cells.extend(
            [
                markdown_cell(
                    uuid4().hex[:8],
                    "## Step 1 — <topic>\n\nExplain the concept in 2–3 sentences, then run the example.",
                ),
                code_cell(
                    uuid4().hex[:8],
                    "# Example for step 1\nvalues = [1, 2, 3, 4]\nsum(values) / len(values)",
                ),
                markdown_cell(
                    uuid4().hex[:8],
                    "## Exercise\n\n<Ask the reader to change the example and predict the result.>",
                ),
                code_cell(uuid4().hex[:8], "# Your answer here\n"),
            ]
        )
    else:
        cells.extend(
            [
                markdown_cell(
                    uuid4().hex[:8],
                    "## Data\n\nDescribe the input source, columns and period. Load it below with a relative path.",
                ),
                code_cell(
                    uuid4().hex[:8],
                    "# Load the data here (relative path next to the notebook)\n# data = ...",
                ),
                markdown_cell(
                    uuid4().hex[:8],
                    "## Method\n\nEach code cell below should test one thing and state the expected result.",
                ),
                code_cell(
                    uuid4().hex[:8],
                    "# Hypothesis / experiment step\nresult = None\nprint('Result:', result)",
                ),
                markdown_cell(
                    uuid4().hex[:8],
                    "## Results\n\nSummarize the numbers you observed and compare with the expectation.",
                ),
            ]
        )
    cells.append(
        markdown_cell(
            uuid4().hex[:8],
            "## Conclusion / next steps\n\n- <finding>\n- <what to try next>",
        )
    )
    return {
        "cells": cells,
        "metadata": {
            "kernelspec": {
                "display_name": kernel["display_name"],
                "language": kernel["language"],
                "name": kernel["name"],
            },
            "language_info": {"name": kernel["language"], "pygments_lexer": kernel["language"]},
            "zylara": {"created_at": datetime.now(timezone.utc).isoformat()},
        },
        "nbformat": 4,
        "nbformat_minor": 5,
    }


def main(argv: list) -> int:
    parser = argparse.ArgumentParser(
        prog="new_notebook.py",
        description="Create a clean Jupyter notebook (.ipynb) from a template.",
    )
    parser.add_argument("--kind", choices=["experiment", "tutorial"], default="experiment")
    parser.add_argument("--title", required=True, help="Notebook title")
    parser.add_argument("--out", required=True, help="Output .ipynb path")
    parser.add_argument("--language", choices=sorted(KERNELS), default="python")
    args = parser.parse_args(argv)
    if not args.out.lower().endswith(".ipynb"):
        print("ERROR: --out must end with .ipynb", file=sys.stderr)
        return 2
    if not args.title.strip():
        print("ERROR: --title is required", file=sys.stderr)
        return 2
    notebook = build_notebook(args.kind, args.title.strip(), args.language)
    parent = os.path.dirname(os.path.abspath(args.out))
    os.makedirs(parent, exist_ok=True)
    with open(args.out, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(notebook, handle, ensure_ascii=False, indent=1)
        handle.write("\n")
    print(f"OK {args.out} {args.kind} {len(notebook['cells'])} cells")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
