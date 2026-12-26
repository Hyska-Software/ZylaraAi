# Computer use v2 — janelas confiáveis, observação incremental, espera declarativa e fallback visual

> **Status**: plano aprovado em 2026-12-26 (modo Plan → execução autônoma).
> **Origem**: análise de `docs/research/computer-use-vs-muse-grok.md` contra o código.
> **Evidência**: `docs/goals/computer-loop/EVIDENCE.md`.

**Intent:** fechar as lacunas reais do loop de computer use (foco/minimizar janela,
observação escopada/paginada/com diff, `wait_for`, `extract`/OCR) e corrigir 4
defeitos de política/contabilidade encontrados no código, sem afrouxar aprovação,
auditoria ou limites.

## 1. Diagnóstico do documento de comparação

### Procede (confirmado no código)
- **Ativação de janela frágil (§2.1)** — `win.rs:197-211` (`activate`) só tenta
  `SetForegroundWindow` 2× sem verificar `GetForegroundWindow()`. O op `focus` do
  schema (`tools/code/computer.rs:111`) exige `windowId`, mas `computer_observe`
  só imprime título/app ativos (`:1130-1163`) e `computer_windows` é legado não
  anunciado (`definitions()` só anuncia `computer_observe`/`computer_act`,
  `:66-140`). Não existe op de minimizar/maximizar/restaurar.
- **Teto fixo + mistura/duplicatas (§2.2)** — `MAX_OBSERVED_DESKTOP_ELEMENTS=60` e
  `MAX_ANNOTATED_DESKTOP_ELEMENTS=40` (`tools/code/computer.rs:852-853`) sobre
  coleta que parte do **desktop inteiro** com `MAX_UIA_ELEMENTS=200` (`win.rs:54`,
  `collect_uia` `:733-753`) e só mapeia papéis interativos (`control_type_role`
  `:698-731`). Taskbar/outras janelas entram no orçamento antes da janela ativa;
  texto de página nunca entra.
- **Sem espera declarativa nem diff (§2.3)** — só `wait` por ms; mutação apaga a
  observação inteira (`:2874-2882`); sem confirmação de efeito.
- **Sem OCR/fallback visual (§2.5)** — não há busca por texto na tela.
- **Perfil do browser (§2.6/§3)** — `browser.rs:3-4,29-38,528-537` lança
  `--headless=new` com `--user-data-dir` isolado por conversa em
  `<app-data>/browser`; nunca herdará o perfil pessoal. É fronteira de segurança
  deliberada, não lacuna a corrigir.

### Não procede / má prescrição
- **§2.4 `COMPUTER_MODE_CHANGED`** — comportamento intencional:
  `set_computer_mode_inner` (`commands/computer.rs:485-505`) grava o modo e chama
  `gate.request_takeover()`; `approve` (`tools/code/computer.rs:760-775`) cancela
  a aprovação pendente e devolve MODE_CHANGED. Aprovação não pode sobreviver a
  troca de política. O atrito real é ask + reobservação por passo.
- **§4.3 "act em lote"** — rejeitar: uma ação = uma aprovação = uma linha de
  auditoria = uma geração. Substituído por `wait_for` que devolve geração fresca.
- **§2.6 paralelismo desktop+browser** — rejeitar: gates/posse por conversa e
  desktop físico exclusivo (`docs/COMPUTER.md`).
- **§4.5 extract automático no observe** — adotar só sob demanda (`op=extract`);
  opcional `ocr:true`.

### Lacunas fora do documento (achadas no código)
1. **Modo observe rejeita ops read-only**: `action_allowed_in_mode` (`:506-508`),
   `ensure_mode_allows_mutation` (`:524-535`) e `check_unified_capability`
   (`:1311`) só liberam `wait`; `extract`/`tabs` do browser caem em
   `COMPUTER_OBSERVE_ONLY`, contra `docs/COMPUTER.md:58`.
2. **Guarda sensível valida a janela errada** em `focus`/janelas: `run_inner`
   `computer_focus` (`:1976-2014`) chama `guard_sensitive` na janela ativa atual;
   o grant `app:` (`computer_grant_target` `:662-670`) usa o app ativo, não o da
   janela-alvo.
3. **Rate limit conta `computer_act` read-only como mutação**:
   `count_computer_mutations_for_turn/_for_agent_since` (`db.rs:5090-5119`).
4. **`active_window_title`/`_app` repetidos 3+× por ação** (`:571-619`,
   `:662-670`, `:790-793`); no Docker cada um é um `docker exec`
   (`mod.rs:368-411`).
5. **Sem geometria da tela no texto do observe** (screenshot a 1280px +
   coordenadas absolutas sem `Screen: W×H origin`).

## 2. Contrato resultante

`computer_observe` (desktop) — novos params: `scope?: "active"|"all"` (default
`active`), `offset?: 0..400`, `limit?: 1..120` (default 60), `ocr?: bool`. Saída
ganha `Screen: WxH (origin x,y)`, `Active: "<título>" (<app>) id=<hwnd>`,
`Windows (N)` com id/estado, `Elements: mostrando A–B de T`, linhas de diff
`Changes since last observation: +a -r ~m`.

`computer_act` — ops novos: `minimize`, `maximize`, `restore`, `list_windows`,
`wait_for`, `extract` (desktop = TextPattern UIA), `find_text` (OCR local
Windows). Params novos: `element`, `role`, `title`, `app`, `url`, `absent`,
`timeoutMs` (50–15000), `limit`, `offset`, `scope`, `ocr`, `text`.

Read-only (permitidos em `observe`, sem aprovação, sem orçamento de mutação, sem
exigir geração): `wait`, `wait_for`, `list_windows`, `extract`, `tabs`,
`find_text`.

`minimize/maximize/restore/focus`: validam a **janela-alvo** (título sensível +
app allow/deny) antes e depois da aprovação; grant escopado a
`app:<app da janela-alvo>`.

## 3. Ordem de execução

- **T0** — este documento, `EVIDENCE.md`, correção do doc de comparação.
- **T1** — `win.rs` (janela ativa, lista com estado, `window_command`, ativação
  verificada, `ui_tree_scoped`, `extract_text`), `mod.rs` (wrappers), `agent.py`.
- **T2** — observação v2 + correções de modo/guard/rate em
  `tools/code/computer.rs`, `definitions()`, locales.
- **T3** — `wait_for` (desktop + browser), `list_windows`, `extract` desktop.
- **T4** — OCR (`ocr.rs`, features WinRT, `find_text`, `observe ocr:true`).
- **T5** — `db.rs` counters, `docs/COMPUTER.md`, `site/docs/computer-use.md`,
  guidance do harness, `EVIDENCE.md`, verificação final.

## 4. Verificação

- `cd src-tauri && cargo check`
- `cd src-tauri && cargo test --lib`
- `pnpm i18n:check`
- Ignorados manuais (Windows): smoke nativo de captura/janelas, smoke de ops de
  janela + extract, smoke de OCR.

Detalhes de testes, riscos e checklist ficam registrados no plano aprovado da
sessão e em `EVIDENCE.md`.
