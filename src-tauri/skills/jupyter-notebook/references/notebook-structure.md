# Notebook structure reference (.ipynb)

## Minimal valid notebook (nbformat 4.5)

```json
{
  "cells": [
    {
      "cell_type": "markdown",
      "id": "intro",
      "metadata": {},
      "source": ["# Title\n", "\n", "Objective."]
    },
    {
      "cell_type": "code",
      "id": "setup",
      "execution_count": null,
      "metadata": {},
      "outputs": [],
      "source": ["print('Setup ok')"]
    }
  ],
  "metadata": {
    "kernelspec": { "display_name": "Python 3", "language": "python", "name": "python3" },
    "language_info": { "name": "python" }
  },
  "nbformat": 4,
  "nbformat_minor": 5
}
```

Notes:

- `source` may be a list of lines (keep trailing `\n` on all but the last) or a
  single string.
- Markdown cells: `cell_type`, `id`, `metadata`, `source` (no `outputs` or
  `execution_count`).
- Code cells: `execution_count` (`null` before running) and `outputs` (`[]`).
- Every cell has a unique `id` (8–16 chars, `[A-Za-z0-9-_]+`).
- `nbformat` must stay `4`; `nbformat_minor` `5` supports cell ids.

## Editing an existing notebook

1. Read the JSON with `read_file` (it can be long; use offset/limit or read the
   file through a small script).
2. Locate the cell by `id` or by a distinctive substring of `source`.
3. Change only `source` (or `metadata`); keep `id`, `cell_type` and outputs of
   untouched cells.
4. For a new cell, generate a fresh id and the fields for its type.
5. Re-serialize with `json.dumps(..., ensure_ascii=False, indent=1)` and
   validate that `nbformat` is 4 and every cell has `cell_type` and `source`.

## Running notebooks

- With Jupyter installed: `jupyter nbconvert --to notebook --execute --inplace
  <file.ipynb>` or `python -c "import nbclient"` + `nbclient.NotebookClient`.
- Without Jupyter: extract each `code` cell's source in order and run it with
  `python` (or the kernel language) in the notebook's folder; stop at the first
  error. Notebooks should not depend on Jupyter-only features (magics such as
  `%matplotlib inline` should be removed or handled).
- Report whether execution happened and the exit status/errors.

## Quality checklist

- [ ] Title + objective at the top.
- [ ] Setup cell with imports and paths; no hidden state between cells.
- [ ] One idea per code cell; short Markdown lead-ins.
- [ ] Outputs small; no secrets or personal data in outputs.
- [ ] Running top to bottom succeeds (or the user is told why it could not run).
- [ ] No huge embedded outputs; clear final conclusion / next steps.
