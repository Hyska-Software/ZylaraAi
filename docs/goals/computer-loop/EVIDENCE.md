# Evidência — computer-loop

Execução de 2026-12-26 (plano em `docs/goals/computer-loop/PLAN.md`).

## Verificação automatizada

| Comando | Resultado |
| --- | --- |
| `cd src-tauri && cargo check --lib` (com `LIBCLANG_PATH` e `cmake` do helper `scripts/native-build-env.mjs`) | exit 0 |
| `cd src-tauri && cargo test --lib` | exit 0 — 2162 passed, 0 failed, 34 ignored |
| `pnpm i18n:check` | exit 0 — catálogos em paridade; sem copy fixa/deslocalizada |
| `python -m py_compile docker/computer/agent.py` | exit 0 |

Nota: numa execução intermediária da suíte completa o teste não relacionado
`tools::reactions::tests::reacts_to_the_latest_user_message_and_replaces_own_reaction`
falhou de forma intermitente (empate de ordenação de mensagens); passou
isoladamente e na reexecução completa (2162 passed). Nenhum teste desta entrega
falhou em nenhuma execução.

O ambiente Windows desta máquina não tinha `libclang`/`cmake` no `PATH`
(necessários ao build script do `whisper-rs-sys`); os comandos acima usaram o
mesmo ambiente que `scripts/native-build-env.mjs` prepara
(`LIBCLANG_PATH=C:\Users\estev\AppData\Roaming\Python\Python313\site-packages\clang\native`
e o diretório do CMake do Visual Studio Build Tools).

## Testes novos/atualizados (Rust)

- `tools::code::computer::tests`: `desktop_elements_dedupe_and_keep_stable_numbering`,
  `observation_diff_reports_added_removed_moved_and_unchanged`,
  `wait_args_require_a_condition_and_clamp_the_timeout`,
  `wait_conditions_match_names_and_roles_case_insensitively`,
  `definitions_expose_the_new_ops_and_parameters`,
  `window_guard_tools_are_outside_the_generic_foreground_check`,
  `wait_for_element_conditions_require_the_local_windows_desktop`,
  `audit_target_redacts_the_find_text_query_and_keeps_wait_conditions`,
  e `observe_mode_blocks_mutations_but_allows_read_only_ops` (substitui a matriz
  antiga). `desktop_observation_elements_drop_unbounded_items_and_annotate_png`
  atualizado para a nova assinatura do `annotate_desktop_png`.
- `db::tests::computer_mutation_counters_ignore_read_only_observations` ampliado
  com linhas `computer_act` (wait/wait_for/list_windows/extract/tabs/find_text
  não contam; click/minimize contam).
- `computer::ocr::tests`: `phrase_match_returns_union_box_and_original_case`,
  `phrase_match_is_case_insensitive_and_handles_missing_query`,
  `multiple_matches_inside_one_line_are_reported`.
- `computer::live::tests::target_and_op_helpers_are_sanitized` cobre
  `wait_for`/`minimize`.
- Ignorados (executar manualmente em desktop Windows real):
  `native_windows_capture_tree_and_windows_smoke`,
  `native_windows_window_action_smoke`, `native_windows_ocr_smoke`.

## Cobertura por critério de aceite

- **Janelas**: `win::window_action` (focus/minimize/maximize/restore) valida
  estado (`GetForegroundWindow`, `IsIconic`, `IsZoomed`), `activate` com Alt
  tap + `BringWindowToTop` e verificação; `ComputerWindow` ganhou `minimized` e
  `active`; `observe` lista `[win <id>] ... active|minimized`; `agent.py` tem
  `active_window`, `minimize`, `maximize`, `restore` e `active` na lista.
- **Observação v2**: `ui_tree_scoped` (raiz = janela ativa + `GetLastActivePopup`,
  fallback desktop), `parse_desktop_elements` dedupe + refs e1..eN, paginação
  `offset/limit` (default 60, máx 120, teto 400), diff linha `+a -r ~m`,
  `Screen:`/`Active:` no texto, label da anotação com o número real do ref.
- **Read-only**: `op_is_read_only`/`desktop_read_only_op`/`browser_read_only_op`
  liberam `wait`, `wait_for`, `list_windows`, `extract`, `tabs`, `find_text` em
  `observe`, sem geração e sem contar mutação (contadores do `db.rs` leem
  `json_extract(target_json,'$.op')`).
- **Guarda na janela-alvo**: `run_window_command` resolve a janela no catálogo,
  aplica `guard_window_state` antes e depois da aprovação, escopa o grant em
  `app:<app da janela-alvo>` (`approve_with_grant`/`computer_grant_target`), e
  `needs_window_guard` exclui ops de janela do re-check da janela ativa.
- **`wait_for`**: polling 200 ms (desktop: `active_window` + `ui_tree_scoped` +
  `windows`) / 250 ms (browser: `waitMeta`/`axElements` via `browser.rs`);
  sucesso devolve geração fresca + refs (desktop sem screenshot; browser com
  `snapshot`); timeout `COMPUTER_WAIT_TIMEOUT`; Docker só `title`/`app`
  (`element` responde `COMPUTER_WAIT_UNSUPPORTED`, coberto por
  `wait_for_element_conditions_require_the_local_windows_desktop`).
- **`extract`/`find_text`/OCR**: `win::extract_text` via `IUIAutomationTextPattern`
  (fallback Text/Document), wrapper `computer::extract_text` (Docker →
  `COMPUTER_UNSUPPORTED`); `computer/ocr.rs` via `Windows.Media.Ocr` com
  downscale por `MaxImageDimension`, origem virtual somada em
  `computer::find_text`, `observe { ocr: true }` usa `computer::ocr_lines`;
  features `Foundation`, `Foundation_Collections`, `Globalization`,
  `Graphics_Imaging`, `Media_Ocr`, `Storage`, `Storage_Streams` em `Cargo.toml`.
- **Docs**: `docs/COMPUTER.md`, `site/docs/computer-use.md`,
  `docker/computer/README.md`, `docs/research/computer-use-vs-muse-grok.md` §6,
  guidance do harness em `src-tauri/src/harness/mod.rs`.

## Observações / limitações conhecidas

- O smoke nativo de OCR/janelas não foi executado nesta execução (testes
  `#[ignore]`, exigem desktop real e movem foco/janela); a compilação e as
  unidades puras estão cobertas pelo `cargo test --lib`.
- `find_text`/`ocr:true` dependem de pacote de idioma OCR do Windows; sem ele a
  resposta é `COMPUTER_OCR_UNAVAILABLE`.
- `docs/COMPUTER.md` e `site/docs/computer-use.md` documentam que o desktop
  privado (Docker) não tem UI Automation/OCR e que o browser controlado usa
  perfil isolado por conversa (não herda o perfil pessoal).
- Sem mudanças em `src/**` (frontend); `pnpm typecheck`/`pnpm test` não foram
  necessário para esta entrega.
