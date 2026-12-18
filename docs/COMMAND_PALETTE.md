# Command palette (⌘K) — audit and behavior contract

> Reference document for Zylara's command palette (DESIGN §10). It records
> the audit of the v1 implementation, the problems found, the target behavior
> contract and the architecture that implements it. Execution plan and
> evidence live in `docs/goals/command-palette-v1/`.

## 1. Executive summary

The v1 palette (`src/components/palette/CommandPalette.tsx`, 402 lines) is a
working Radix overlay with 10 fixed actions, substring search and ↑/↓/Enter
navigation. **Nine of the ten actions run end to end**; the tenth
("Search conversations") is dead code — it sets `uiStore.searchOpen`, a flag that
no component consumes. The backend already exposes `search_conversations` (title +
message content) and the renderer already has `api.searchConversations`, but
**no surface uses that search**.

Main gaps beyond the broken action: search without accent normalization
("configuracoes" does not find "Settings"), no fuzzy, no recent commands, no
conversation search, no jump to Settings tabs, commands that do not
know context (e.g. "Clear attachments" celebrates success with no attachments), incomplete
keyboard (no Home/End/PageUp/PageDown, no wrap, no IME guard, Esc does not
clear the search before closing) and partial accessibility (groups/listbox without
association, count not announced, no loading state).

v2 turns the palette into a command and search hub: capability-aware local
commands + asynchronous conversation/message search with local merge +
persisted recents + full keyboard + match highlighting + loading/empty/error
states. In the Agents layout, the same modal also searches personas
and threads from every persona, with no new dependencies and no backend changes.

## 2. Scope and method

- Static code audit (renderer) + reading of the IPC contract
  (`src-tauri/src/commands/conversations.rs`, `src-tauri/src/db.rs`).
- Baseline verified before any change: `pnpm typecheck` OK,
  `pnpm test` **53 files / 1176 tests** green.
- Out of scope: user-customizable commands, new backend,
  UI/browser automation (forbidden by AGENTS.md).

## 3. Audit of the previous implementation

### 3.1 Shell and interactions

| Item | Status | Evidence / note |
| --- | --- | --- |
| Open/close with ⌘K/Ctrl+K | ✅ | `App.tsx` (global listener toggles `commandPaletteOpen`) |
| Open via the Sidebar buttons | ✅ | `Sidebar.tsx` calls `setCommandPaletteOpen(true)` |
| Close with Esc | ✅ | `CommandPalette.tsx` (`preventDefault` + `setOpen(false)`) — but it always closes |
| Focus trap / aria-modal | ✅ | Radix `Dialog` |
| ↑/↓/Enter navigation | ✅ | `handleKeyDown`; selection clamped to the list size |
| Mouse hover/click | ✅ | `onMouseEnter` selects, `onClick` executes |
| Active row scroll | ✅ | `scrollIntoView({ block: 'nearest' })` |
| Reset on open | ✅ | effect zeroes query/index on open |
| Groups with fixed order | ⚠️ | `GROUP_ORDER` filters by a fixed list: an action with a new group **silently disappears** |
| Substring search | ⚠️ | `.includes` on label/description/keywords/group with case folding, **without normalizing accents** |
| Footer count | ✅ | "N commands" |
| Empty state | ✅ | icon + "No commands found" |
| Highlighted match | ❌ | no snippet highlighting |
| Statistics / settings tabs | ❌ | "Open settings" reopens on the last used tab; there is no way to target a tab |
| Loading/error state | ❌ | there is no asynchronous search in v1 |

### 3.2 Actions

| Action | Status | Actual effect | Problems |
| --- | --- | --- | --- |
| New chat | ✅ | `chatStore.startNewConversation` (global ⌘N also exists) | — |
| Search conversations | ❌ **broken** | `uiStore.setSearchOpen(true)` | the `searchOpen` flag is not read by any component; the palette closes and nothing happens |
| Export conversation | ✅ | `api.exportConversation(id, 'markdown')` + toast | Markdown only; silent cancellation; no JSON |
| Copy last answer | ✅ | `copyText` + toasts | — |
| Clear attachments | ⚠️ | `clearAttachments()` + "Attachments removed" toast | shows success even with 0 pending attachments |
| Open settings | ⚠️ | `setSettingsOpen(true)` | opens on the last used tab; impossible to target a tab |
| Change model | ✅ | `setModelPickerOpen`; lock with padlock + explanation | — |
| Toggle sidebar | ✅ | `toggleSidebar` | — |
| Open artifacts panel | ✅ | `openArtifactList`; toast when empty | — |
| Toggle theme | ⚠️ | light ↔ dark + `saveSettings` | loses the "System" option; no indication of the current theme |

### 3.3 Prioritized gaps (basis of v2)

| # | Gap | Severity |
| --- | --- | --- |
| A1 | "Search conversations" dead and `uiStore.searchOpen` with no consumer | **High** |
| A2 | Conversation search by title/content exposed nowhere | **High** |
| A3 | Search does not normalize accents nor tolerate typos ("configuracoes"); case is already folded | **High** |
| A4 | Esc closes the palette instead of clearing the search (diverges from ModelPicker §8) | Medium |
| A5 | No recent commands/frequency | Medium |
| A6 | No direct jump to Settings tabs | Medium |
| A7 | Actions ignore context (empty attachments, no conversation, no streaming) | Medium |
| A8 | Useful actions not exposed: sources, skills, tool toggles, focus composer, stop/regenerate, data folder, catalog | Medium |
| A9 | Incomplete keyboard: no Home/End/PageUp/PageDown/wrap, no Ctrl+N/P, no IME composition guard | Medium |
| A10 | Global shortcuts (⌘B/⌘N/⌘,) keep acting in the background with the palette open | Medium |
| A11 | Fixed groups hide actions from unlisted groups | Medium |
| A12 | No match highlighting, no search loading/error, no per-section count | Low/Medium |
| A13 | Partial accessibility: groups without `role="group"`/`aria-labelledby`, count without `aria-live`, static `aria-expanded`, listbox labeled "Commands" even with conversations | Medium |
| A14 | Dead code: `searchOpen`, `attachmentsOpen`, `types.CommandItem`/`AttachmentDraft`, `uiStore.fontScale`/`reduceMotion` unused | Low |
| A15 | Fixed 640 px width and `max-h-[360px]` list, no adaptation for short windows | Low |
| A16 | No state indication (checked) for theme/tools | Low |

## 4. Target behavior contract (v2)

### 4.1 Data sources

1. **Commands** — typed local catalog, built on every render from the
   stores (`chatStore`, `uiStore`, `appStore`) + `api`; availability is
   computed from context.
2. **Conversations** — `api.searchConversations(query)` (the backend searches title +
   content; returns sorted by pinned/updated). 160 ms debounce and a
   minimum of 2 characters (an empty query never calls the backend). A monotonic
   token discards out-of-order responses. Normalized local results
   (title + `preview`) are always merged with the backend ones by id, which
   fixes the accents SQLite's `LIKE` does not fold. Error/environment without
   Tauri ⇒ local fallback with `requireMatch`, without breaking the palette. In the
   Agents layout, the search includes every public persona thread, including
   task-owned conversations, while excluding channel-private threads.
3. **Personas** — in the Agents layout, `selectActiveAgents` provides the chat
   destinations; search by name, role, description and department with the accent matcher,
   multi-token and fuzzy. Selecting a persona opens its home; selecting a thread
   sets the owning persona before opening the conversation.
4. **Recents** — ids of executed commands, `localStorage`
   (`zylara.palette.recents`, max. 6, dedupe at the front), used in "Suggestions" and
   as a ranking tiebreaker.

### 4.2 Information architecture

- **Empty query, all scope:** `Recent conversations` (≤5, pinned/updated
  first) → `Suggestions` (≤5 commands: recents; completed by
  New chat, Change model, Open settings, Toggle theme, Focus message
  field) → command groups in canonical order (Conversations, Navigation,
  Tools, Appearance, Settings, System), excluding those already shown in
  Suggestions. The first item gets the selection.
- **Filled query, all scope (Chat/Code):** `Conversations found` (≤5)
  → commands grouped by category, sorted by score.
- **Agents layout, empty query:** `Chats` lists the active personas in
  catalog order → `Actions` lists capability-aware commands. A filled query gathers
  found conversations first (≤5, including content matches), then
  found personas; compatible actions appear in `Actions`.
- **`>` scope** in the query: commands only (empty ⇒ all groups; in Agents, a
  single `Actions` group).
- **`#` scope** in the query: conversations only (empty ⇒ recents); in Agents, it
  includes personas and public threads (empty ⇒ all active personas).
- Conversations show a highlighted snippet when the match is in the title/`preview`; a
  result that matched only in the content (backend) shows the "Content" badge —
  the IPC does not return the message snippet, and that is not promised.
- Every row is keyboard-navigable; conversations open with Enter and pin/
  unpin with ⌘/Ctrl+Enter (secondary action, announced in the footer).
- Footer: contextual hints (↑↓, ↵, ⌘↵ when a conversation is active, Esc) and total
  count ("N commands · M conversations" or, in Agents, "N chats · M actions").

### 4.3 Command search and ranking

- Normalization: `NFD` + diacritic removal + lowercase; the match always
  reports ranges in the **original** text for highlighting.
- Multi-token query: all tokens must match (AND) in some field.
- Fields and weights: `label` (3) > `keywords` (2) > `description` (1) >
  `group` (0.5). Match types per token: equal (1000) > prefix (800) >
  word prefix (700) > substring (600 − penalties) > subsequence
  (300 − gaps/penalties).
- Tiebreaker: score desc → recent → group order → `localeCompare('pt-BR')`.
- Highlight: `<mark>` with `bg-accent-soft text-accent`, merged ranges.
- Personas (Agents layout): name (3) > role (2) > description (1) > department
  (0.5); all tokens must match, with highlight ranges in the visible field.
  Tiebreakers preserve pinned items and catalog order.
- Real APIs in `src/lib/palette/search.ts`: `normalizeText`,
  `normalizeWithMap`, `tokenize`, `parsePaletteQuery`, `matchText`,
  `matchCommand`, `rankCommands`, `rankAgents`, `matchConversation`,
  `rankConversations`, `mergeConversationResults`, `mergeRanges`, `splitHighlight`.

### 4.4 Keyboard model

| Key | Behavior |
| --- | --- |
| ↑ / ↓ | move (with wrap-around) |
| Ctrl+P / Ctrl+N | equivalent to ↑/↓ |
| Home / End | first / last result |
| PageUp / PageDown | ±10 positions |
| Enter | executes the active item (ignored during IME composition) |
| ⌘/Ctrl+Enter | secondary action: pin/unpin the active conversation (keeps it open); on a command it is a no-op |
| Esc | step 1: clears the whole query/scope and keeps it open; step 2 (empty query): closes |
| ⌘K | closes (global listener) |
| Tab | not intercepted (Radix focus trap) |

**Esc has a single owner:** `DialogContent.onEscapeKeyDown` always calls
`preventDefault()` and then clears the query or closes; the global `App`
handler never reacts to Esc with the palette open. No cascade to `stop()`/panels.

Global shortcuts other than ⌘K are resolved by a pure module
(`src/lib/hotkeys.ts`) that receives a UI snapshot; with the palette open the
result is `null` (except ⌘K). This makes the blocking testable without mounting the app.

### 4.5 Execution, focus and states

- **Focus:** executing a command closes the palette and schedules the effect for the next
  tick (`setTimeout 0`), after Radix's focus restore and before the destination
  dialog mounts; actions that open Settings/Model Picker let the destination dialog
  take focus. No race between FocusScopes.
- Actions that only change state (theme, sidebar, copy) use the same path
  for uniformity.
- **Loading conversations:** discreet spinner in the input + `aria-hidden` skeleton
  in the section; with the list empty the footer announces "Searching conversations…".
- **Fallback:** local result + discreet notice "History search
  unavailable; showing title and preview."
- **Empty:** "No results for 'term'" + scope hint.
- **Unavailable:** commands that cannot run in the context **do not enter the
  list**; the exception is the locked model (Chat with a started conversation or a turn
  in streaming), which stays visible with a padlock and an explanation on execution. In the
  Code layout, Code sessions allow changing model/provider between turns, and the
  command opens the dialog normally. On reopen, the first row becomes
  active again.
- **Checked:** the current theme and tool toggles show a check icon.

### 4.6 Accessibility

- Input `role="combobox"` with `aria-expanded`, `aria-controls`,
  `aria-autocomplete="list"` and `aria-activedescendant` only when there is an active
  item.
- List `role="listbox"` labeled "Commands and conversations" or "Chats and actions" in the
  Agents layout; sections `role="group"` + `aria-labelledby`; rows `role="option"` with
  `aria-selected` and an explicit `aria-label` (highlighting in spans would break the
  accessible name). An empty list stays outside the listbox (empty/loading state as
  siblings) and `aria-controls` keeps pointing at the mounted listbox.
- An `aria-live="polite"` region announces the result count and the
  "searching" state.
- Initial focus on the input; Radix close restore (commands that open another
  surface schedule the effect, §4.5); targets ≥32 px; visible focus
  `ring-accent`; motion respects `prefers-reduced-motion`.

### 4.7 Visual and microcopy

- 640 px overlay, top ~9 vh, list `max-h-[min(420px,calc(100vh-220px))]`;
  same design system tokens (`bg-surface-raised`, `border-border`,
  `text-foreground`, `bg-surface-hover`, `accent`, `accent-soft`); no loose
  colors.
- Rows 36–52 px, icon/avatar 16–28 px, title 13 px, description 11 px,
  shortcuts in `Kbd` on the right; visible focus with an `accent` ring.
- Microcopy: "Search conversations or commands…" and, in Agents, "Search chats,
  messages and commands…", "Chats", "Actions", "Recent conversations", "Suggestions",
  "Conversations found", "Searching conversations…"/"Searching chats and messages…", "No
  results for '…'", "↑↓ navigate", "↵ execute", "⌘↵ pin/unpin",
  "esc clear search"/"esc close".

## 5. v2 command catalog (31 commands)

| id | Group | Label | Availability | Effect |
| --- | --- | --- | --- | --- |
| `nova-conversa` | Conversations | New chat | always | `chatStore.startNewConversation` |
| `fixar-conversa` | Conversations | Pin/Unpin conversation | active conversation | `chatStore.togglePinned` |
| `exportar-markdown` | Conversations | Export conversation (Markdown) | active conversation | `api.exportConversation(id,'markdown')` |
| `exportar-json` | Conversations | Export conversation (JSON) | active conversation | `api.exportConversation(id,'json')` |
| `copiar-ultima-resposta` | Conversations | Copy last answer | last answer with text | clipboard + toast |
| `limpar-anexos` | Conversations | Clear attachments | pending attachments | `chatStore.clearAttachments` |
| `parar-resposta` | Conversations | Stop answer | streaming | `chatStore.stop` |
| `regenerar-resposta` | Conversations | Regenerate answer | not streaming and with an answer | `chatStore.regenerate` |
| `focar-composer` | Navigation | Focus message field | always (returns to chat if needed) | event `zylara:focus-composer` |
| `alternar-sidebar` | Navigation | Toggle sidebar | always | `uiStore.toggleSidebar` |
| `abrir-artefatos` | Navigation | Open artifacts panel | always (toast if empty) | `uiStore.openArtifactList` |
| `abrir-fontes` | Navigation | Open sources panel | always (toast if empty) | `uiStore.openSourcesPanel` |
| `gerenciar-skills` | Navigation | Manage skills | `skillsPanelEnabled` | `uiStore.setActiveView('skills')` |
| `abrir-pasta-skills` | Navigation | Open skills folder | `skillsPanelEnabled` | `api.openSkillsDir` |
| `voltar-ao-chat` | Navigation | Back to chat | skills view active | `uiStore.setActiveView('chat')` |
| `trocar-modelo` | Navigation | Change model | always (blocking explained) | `uiStore.setModelPickerOpen` |
| `busca-web` | Tools | Enable/Disable web search | always | `saveSettings({webSearchEnabled})` |
| `criar-arquivos` | Tools | Enable/Disable file creation | always | `saveSettings({fileCreationEnabled})` |
| `executar-codigo` | Tools | Enable/Disable code execution | always | `saveSettings({codeExecutionEnabled})` |
| `alternar-tema` | Appearance | Toggle theme | always | `setTheme` + `saveSettings` |
| `tema-sistema` | Appearance | Follow system theme | theme ≠ system | same |
| `abrir-configuracoes` | Settings | Open settings | always | `uiStore.openSettings()` |
| `config-geral` … `config-sobre` | Settings | Settings › {tab} (15 tabs, includes Design and Updates) | always (includes Experimental) | `uiStore.openSettings(tab)` |
| `abrir-pasta-dados` | System | Open data folder | always | `api.openDataDir` |
| `recarregar-catalogo` | System | Reload model catalog | always | `appStore.refreshCatalog` |

> The single source of the catalog is `src/components/palette/usePaletteActions.ts`;
> groups/order live in `src/lib/palette/types.ts`; tabs in
> `src/lib/settingsTabs.ts`. Do not duplicate these lists in other files.
> The Experimental tab switches come from the registry in `src/lib/experiments.ts`;
> the palette only navigates to the tab, without duplicating the feature list.

## 6. Implementation architecture

```
src/lib/palette/
  types.ts        contracts (PaletteAction, groups, items, sections)
  search.ts       normalization, scope, score/rank, highlighting, personas and conversations
  recents.ts      localStorage persistence of recent commands
src/lib/settingsTabs.ts        ids + labels of the Settings tabs
src/lib/hotkeys.ts             pure resolution of global shortcuts (snapshot → action)
src/components/palette/
  CommandPalette.tsx           shell: dialog, input, keyboard, lists, footer
  usePaletteActions.ts         capability-aware catalog (single source of commands)
  useConversationSearch.ts     debounced/race-safe asynchronous search + local merge
  PaletteRow.tsx               command row (icon, label, shortcut, state)
  ConversationRow.tsx          conversation row (title, preview, content badge)
  AgentRow.tsx                 persona destination with avatar, role and highlights
  HighlightedText.tsx          match highlighting
  index.ts
src/components/settings/
  tabIcons.ts                  icon per tab (shared with the palette)
```

Flow: `CommandPalette` reads query/scope → `usePaletteActions` (context
commands), `useConversationSearch` (conversations) and, in Agents, `selectActiveAgents`
→ `search.ts` filters/sorts and returns ranges → a flat item list feeds the keyboard,
`aria-activedescendant` and rendering. Execution: closes → records recency →
schedules the effect for the next tick. Conversation → `chatStore.openConversation`.

Contract changes (Lead):
- `uiStore`: **new** `settingsTab`, `setSettingsTab`, `openSettings(tab?)`;
  **removed** `searchOpen`, `attachmentsOpen`, `fontScale`, `reduceMotion`
  (all without consumers proven by grep).
- `uiStore.setSettingsOpen` still exists (opens/closes preserving the tab);
  `openSettings(tab?)` is the preferred path for deep links. `ModelPickerDialog`
  "Configure" now opens `providers`.
- `types.ts`: removes `CommandItem` and `AttachmentDraft` (unused).
- `SettingsDialog` reads/writes the tab in `uiStore`.
- `App.tsx`: uses `src/lib/hotkeys.ts`; with the palette open only ⌘K acts.

**Ownership of this execution:** there are no concurrent writers. The Lead (single
writer of the cycle) executes first the contract files that belong to it
(`uiStore`, `types`, `App`, `settingsTabs`, `hotkeys`, docs) and then the
ui-systems area files (`components/palette/**`, `components/settings/**`,
`lib/palette/**`), without parallel editing by another area. An independent reviewer
checks the final diff against this contract. If future parallelization happens, the
ui-systems area takes T3–T7 and the Lead keeps only T2/T9/T10.

## 7. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Slow/unstable conversation search | 160 ms debounce, 2-char minimum, race token, local merge, cap of 5 |
| Accents not folded by the backend (ASCII `LIKE`) | always merge with normalized local matches; content-only remains a documented limitation (no backend change) |
| Palette opening over another dialog (Settings/ModelPicker) | closes first + effect scheduled for the next tick; no new overlay flag |
| Focus falling to `<body>` after actions | Radix restore + post-close scheduling; test for actions that open Settings and composer focus |
| Esc change (clear before closing) surprising users | consistent with the models dialog (§8) and the contextual footer |
| Removing store fields breaking something | grep confirms zero consumers; uiStore tests cover the contract |
| Accessibility regression | component tests check roles/`aria-activedescendant` |
| Long list (31 commands + conversations) | sections, count, fuzzy search and scroll with the active row visible |

## 8. Acceptance criteria (evidence in EVIDENCE.md)

1. No dead actions: "Search conversations" no longer exists as an orphan flag and the
   real conversation search appears inline.
2. Search ignores accents/case, supports multi-token and fuzzy with highlighting;
   a content-only result shows the "Content" badge (without promising a snippet).
3. Conversations: backend results (mocked in tests) + local merge; Enter
   opens, ⌘↵ pins/unpins; loading, fallback and empty visible.
4. Recents persisted and "Suggestions" section ordered.
5. Full keyboard and Esc clears before closing; IME does not execute with Enter;
   `src/lib/hotkeys.ts` ensures global shortcuts do not act in the background.
6. Correct contextual actions; settings open on the requested tab; toggles
   show state; actions that open dialogs do not lose focus (scheduled effect
   test).
7. Accessibility: combobox/listbox/groups/aria-live/activedescendant.
8. `pnpm typecheck` and `pnpm test` green (new lib, hotkeys and
   component tests); `pnpm build` OK.
9. Docs updated: DESIGN §10, FILES.md and this contract.

## 9. Non-goals

- New backend or IPC contract change (`search_conversations` already serves).
- Message snippets in the result (would require a new IPC field).
- User-customizable palette (aliases, keybindings, plugins).
- Submenus/command nesting, model `@` scope (the Model Picker
  covers it), font-size commands (the Settings slider already covers it).
- List virtualization (current volume does not require it).
- UI/browser automation as a verification criterion.

## 10. References

- W3C APG Combobox; Radix Dialog; cmdk; GitHub Command Palette; Raycast Search
  Bar/Action Panel; Linear Search; VS Code #173767; MDN `isComposing` /
  `normalize` / `AbortController` — URLs in the cycle research in
  `docs/goals/command-palette-v1/EVIDENCE.md`.
- `docs/DESIGN.md` §8 (Model Picker: Esc clears the search before closing) and §10.
- `docs/FILES.md` (areas, tests and evidence per version).
