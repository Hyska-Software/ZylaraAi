---
name: jupyter-notebook
description: Use when creating, editing or validating Jupyter notebooks (.ipynb): scaffold an experiment or tutorial notebook, write clean cells, run it when possible and check the result.
---

# Jupyter notebooks

Create clean, reproducible `.ipynb` notebooks for experiments and tutorials.
Read `references/notebook-structure.md` before editing raw JSON.

## 1. Decide the kind

- **Experiment / analysis**: hypothesis → setup → data → steps with
  observations → conclusion. Reproducible top to bottom.
- **Tutorial / teaching**: objective → prerequisites → short explanations per
  step → runnable examples → exercises or next steps.

If the user asks to edit an existing notebook, preserve its structure and
intent; make targeted edits instead of rewriting everything.

## 2. Scaffold with the helper

```powershell
python "<baseDir>/scripts/new_notebook.py" --kind experiment --title "Compare prompt variants" --out output/comparison.ipynb
```

The helper (standard library only) writes valid nbformat 4.5 JSON with a title
cell, objective placeholder, setup cell and next-steps cell; `--help` lists
options (`--kind experiment|tutorial`, `--language python`).

## 3. Fill the cells

- One idea per code cell; short Markdown cells before sections explaining the
  purpose and expected result.
- Top imports/setup cell (data paths, constants); no hidden state between cells;
  cells run in order.
- Keep outputs small: print summaries and tables instead of large dumps; avoid
  checking in huge outputs.
- Use relative paths inside the notebook directory; load sample data from a
  file next to the notebook when possible.
- Tutorials: show expected output in Markdown, add a short exercise + solution.

## 4. Edit existing notebooks safely

- Read the `.ipynb` JSON (`read_file`), find the cell by content, change only
  `source` (array of lines or string) and keep `id`, `metadata`, `cell_type`.
- New code cells need `execution_count: null` and `outputs: []`.
- Do not reorder cells unless the storyline improves; say what changed.

## 5. Validate and run

- Check the JSON parses and keeps `"nbformat": 4` and `cells`.
- If Jupyter is available (`jupyter --version`, or `python -c "import nbclient,
  nbformat"`), execute it top to bottom and report errors.
- Otherwise extract the code cells and run them with `run_code`/`run_command` in
  order (`python`), or state clearly that execution was not possible and how to
  run it locally.
- Deliver the `.ipynb` with `create_file` (Chat) or as a workspace file (Code);
  remove temporary files.

## Rules

- Standard library in notebook code unless the user's environment is known to
  have the package; check imports in the first cell and say what is required.
- No secrets or credentials in cells or outputs.
- Mention the final file path, how it was validated and what the user still
  needs to run.
