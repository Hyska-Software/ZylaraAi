---
name: internal-comms
description: Use when writing internal communications: status or leadership updates, incident reports, FAQs, change announcements or newsletters — clear audience, answer-first, honest unknowns.
---

# Internal communications

Write a message someone can read in 60 seconds and act on. Read
`references/comms-templates.md` for ready templates.

## Start with four answers

1. **Audience**: who reads it (team, leadership, all-hands, customers) and how
   much context they already have?
2. **Purpose**: what should they know, decide or do after reading?
3. **Facts vs unknowns**: what is confirmed (with numbers/dates) and what is
   still unknown? Never blur the two.
4. **Format**: chat message, email, doc section, incident report, FAQ, release
   note — the user's channel decides the length.

If a critical detail (audience, decision, date) is missing and changes the
message, ask with `ask_user`; otherwise proceed and state assumptions.

## Structure (answer first)

- **Headline / bottom line** in one sentence: the status or ask.
- **Key points**: 2–5 bullets, each a fact (what, when, impact, number).
- **What happens next**: owner and date, or the decision needed from the reader.
- **Context / details**: only what the reader needs; link the source instead of
  copying it.
- **Open questions / risks**: what is unverified and how it is being resolved.

## Style

- Short sentences, plain words, active voice; no filler ("we are excited to
  announce" → say what happened).
- Numbers with units and dates; avoid vague "soon", "significant".
- Use the audience's vocabulary; explain abbreviations once.
- Concise bullets or a small table for status and metrics; a 3-line message
  beats a 3-paragraph one.
- Match tone to the situation: neutral for incidents, direct for decisions,
  friendly without fluff for announcements.
- Keep names/roles consistent; use placeholders (`<owner>`) only when the user
  must fill them in.

## Types

- **Status update**: overall status (on track / at risk / blocked), what moved
  since last time, next milestones with dates, blockers + ask.
- **Leadership update**: bottom line, metrics/trend, decisions needed,
  risks — one page max.
- **Incident report**: impact (who/what/how long), timeline (UTC/local with
  dates), root cause, fix, follow-ups with owners; no blame.
- **Change announcement**: what changes, why, when, who is affected, what the
  reader must do, where to get help.
- **FAQ**: real questions users ask, answered directly; group by topic.
- **Release notes**: user-visible changes grouped (new, improved, fixed),
  dates, links.

## Deliver and verify

- Deliver in the conversation, or as a file with `create_file`
  (`comms-<topic>.md`) when the user asked for a document.
- Re-read once: does the first sentence answer "what do I need to know?"; every
  number has a source; every ask has an owner; nothing claims something
  unverified.
