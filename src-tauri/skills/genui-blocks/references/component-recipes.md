# GenUI component recipes

All snippets are fragments of `{ "components": [...] }`; validate the complete
block with `validate_ui` before emitting.

## 1. KPI dashboard

```json
{
  "components": [
    {
      "type": "card",
      "props": { "title": "Q3 results", "subtitle": "Revenue and churn" },
      "children": [
        {
          "type": "grid",
          "props": { "columns": 2 },
          "children": [
            { "type": "stat", "props": { "label": "Revenue", "value": "R$ 4.82M", "trend": "up", "hint": "+18% vs Q2" } },
            { "type": "stat", "props": { "label": "Churn", "value": "1.4%", "trend": "down", "hint": "Lowest in 12 months" } }
          ]
        },
        {
          "type": "chart",
          "props": {
            "type": "bar",
            "title": "Revenue by month (R$ millions)",
            "data": [
              { "label": "Jul", "value": 3.8 },
              { "label": "Aug", "value": 4.1 },
              { "label": "Sep", "value": 4.5 }
            ]
          }
        }
      ]
    }
  ]
}
```

## 2. Comparison

```json
{
  "components": [
    {
      "type": "comparison",
      "props": {
        "title": "Choose a database",
        "items": [
          { "name": "SQLite", "summary": "Local file, zero setup", "highlights": ["Embedded", "Single file"], "recommended": true, "badge": "Recommended" },
          { "name": "Postgres", "summary": "Server, richer SQL", "highlights": ["Concurrent writes", "Extensions"] }
        ]
      }
    }
  ]
}
```

## 3. Tutorial (lesson + checklist + steps)

```json
{
  "components": [
    {
      "type": "stack",
      "props": { "gap": "md" },
      "children": [
        {
          "type": "lesson",
          "props": {
            "title": "Intro to embeddings",
            "objective": "Explain what an embedding is and compute one with the API",
            "prerequisites": ["Python basics"],
            "sections": [
              { "title": "What is an embedding", "summary": "Vectors that capture meaning", "duration": "5 min" },
              { "title": "Computing a vector", "summary": "Call the endpoint and inspect dimensions", "duration": "10 min" }
            ],
            "outcomes": ["Describe embeddings", "Compute and compare vectors"]
          }
        },
        {
          "type": "checklist",
          "props": {
            "items": [
              { "label": "Read the concept", "status": "done" },
              { "label": "Run the example", "status": "active" },
              { "label": "Practice exercise", "status": "pending" }
            ]
          }
        }
      ]
    }
  ]
}
```

## 4. Quiz for practice

```json
{
  "components": [
    {
      "type": "section",
      "props": { "title": "Check your understanding", "eyebrow": "Practice" },
      "children": [
        {
          "type": "quiz",
          "props": {
            "questions": [
              {
                "prompt": "Which chart shows part-to-whole for five categories?",
                "options": ["Pie", "Line", "Scatter"],
                "answer": "Pie",
                "explanation": "A pie with ≤ 7 slices works for part-to-whole; line is for trends and scatter for correlation."
              }
            ],
            "submitLabel": "Request more questions",
            "submitPrefix": "Create another quiz on: "
          }
        }
      ]
    }
  ]
}
```

## 5. Incident timeline

```json
{
  "components": [
    {
      "type": "timeline",
      "props": {
        "items": [
          { "title": "Deploy v2.4", "time": "14:02", "status": "done" },
          { "title": "Error rate > 5%", "time": "14:09", "status": "error", "description": "Checkout 500s" },
          { "title": "Rollback", "time": "14:21", "status": "active" }
        ]
      }
    }
  ]
}
```

## 6. Diagram

```json
{
  "components": [
    {
      "type": "diagram",
      "props": {
        "title": "Request flow",
        "kind": "flowchart",
        "source": "flowchart LR; Browser-->API; API-->DB;"
      }
    }
  ]
}
```

## 7. Next actions

```json
{
  "components": [
    {
      "type": "actions",
      "props": {
        "items": [
          { "label": "Compare scenarios", "prompt": "Compare the three scenarios by monthly cost.", "tone": "primary", "icon": "arrow-right" },
          { "label": "Explain assumptions", "prompt": "List the assumptions used in the estimate.", "icon": "info" }
        ]
      }
    }
  ]
}
```

## Common validation errors

| Error | Fix |
| --- | --- |
| chart with a single point | use `stat` or add the full series |
| grid with 3 children in 2 columns | fill columns or remove the grid |
| card missing `title` at the top level | add a title |
| callout component | replace with prose (caveats) or a `badge` |
| `choices` without `submitLabel` | add a submit label |
| table row length ≠ columns | pad/remove cells |
| prose/table duplicating the block | keep only the block |
| more than one primary action | keep one, make the rest secondary |
