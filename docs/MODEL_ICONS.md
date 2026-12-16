# Model brand icons — LobeHub Icons integration

> Status: **implemented and verified** (2026-10-24). Visual source:
> [icons.lobehub.com](https://icons.lobehub.com) (project
> [lobehub/lobe-icons](https://github.com/lobehub/lobe-icons), MIT license).
> This document records the library analysis, the integration decision, the
> family → brand mapping and how to maintain it.

## 1. Goal

Replace the generic initials of model avatars ("DS", "GL", "DE") with
**each brand's official icon** in the composer pill, the selector popover, the
models dialog, the details bubble and the blocked model dialog — keeping Zylara's
calm visual language (tokens, neutral surfaces) and readability in the light and
dark themes.

## 2. Library analysis

LobeHub publishes the collection in two distinct npm packages:

| Package | Analyzed version | Content | Size | Dependencies |
| --- | --- | --- | --- | --- |
| `@lobehub/icons` | 6.9.0 | 353 brands as React components (354 folders in `es/`; one is the `hooks` infrastructure); each `es/<Brand>/` folder exposes `Mono`, `Color`, `Avatar`, `Combine`, `Text`, `Brand`, `BrandColor`, `BrandMono`, `modelConfig`, `providerConfig`… | ~9.8 MB (unpacked) | runtime: `es-toolkit`, `lucide-react`, `polished`; **peer: `@lobehub/ui` ^6** (full UI kit), `react` ^19 |
| `@lobehub/icons-static-svg` | 1.98.0 | 978 flat SVG files in `icons/` (`<brand>.svg` mono with `fill="currentColor"`, `<brand>-color.svg`, `<brand>-text.svg`, `brand` variants) | ~800 KB (packed) / ~2.4 MB (unpacked) | none |

Details that weighed on the decision:

1. **The React package only imports `@lobehub/ui` in the `Avatar`, `Combine`,
   `Brand`, `Text` variants and in the `ModelIcon`/`ProviderIcon` helpers** (via
   `features/IconAvatar` and `features/IconCombine`). Each brand's `Mono` and
   `Color` components are pure SVG. Even so, the `@lobehub/ui` peer is
   declared in `package.json`, and pnpm 10 would auto-install it (full kit,
   antd-like) just to compile — unnecessary cost to render glyphs.
2. The library has **an official model → brand resolution table** in
   `src/features/modelConfig.ts` (`modelMappings`), with regex per model line
   (`modelMappings` is the source of truth used by LobeChat's `ModelIcon`). It is this
   table that grounds our family mapping (§4).
3. The **mono** variants are the recommended ones for themed UI: `fill="currentColor"`,
   so the glyph inherits the theme's `text-*` (light/dark) and coexists with the
   token tiles the app already uses. The `color` variants have fixed colors — several
   would be illegible in the dark theme (OpenAI/Grok are `#000`, Qwen is `#082dff`).
4. For an offline Tauri app, importing 16 SVGs via Vite `?raw` is better than
   loading 978 files, a 9.8 MB component catalog or a CDN.

### Decision

- Dependency: **`@lobehub/icons-static-svg@1.98.0`** (exact pin — the file
  names are the contract; updates require reviewing the map and the tests).
- Rendering: **mono** inline SVGs (`?raw` + `dangerouslySetInnerHTML` of an
  internal constant, never of user input), tinted via `currentColor`.
- No CDN, no LobeHub React components, no `@lobehub/ui`.

## 3. Architecture

```
data/catalog.json  (family por modelo)
        │
        ▼
src/lib/modelIcons.ts ── modelIconForFamily(family) ──► ModelIconKey | null
        │                                              (aliases: openai, anthropic, zhipu…)
        ▼
src/lib/modelIconAssets.ts ── MODEL_ICON_SVG[key]  (16 SVGs LobeHub via `?raw`)
        │
        ▼
src/components/models/FamilyAvatar.tsx ── tile circular com tokens + glifo
        │
        ├─ ModelRow (lista/popover)      ── 20/24 px
        ├─ ModelDetailPanel (bolha)      ── 26/32 px
        ├─ ModelPill (composer)          ── 18/20 px
        └─ ModelPickerDialog (bloqueado) ── 32 px
```

- **`src/lib/modelIcons.ts`** (pure, no JSX/assets): keys, labels,
  normalization (`trim`, lowercase, `_`/space → `-`), vendor aliases and
  initials fallback. Testable without DOM.
- **`src/lib/modelIconAssets.ts`**: imports the 16 mono SVGs with `?raw`. Only the
  used brands enter the bundle (tree-shaking by explicit import).
- **`FamilyAvatar`**: keeps the previous public API (`FamilyAvatarProps`,
  `FamilyAvatar`, `familyAvatarVisual`) and the circular tile with the color tokens
  per family; when a brand exists, the inside of the tile becomes the glyph (~58% of the
  size, inheriting `currentColor`); when there is none, the initials remain.
- No change to the IPC contract, backend or `data/catalog.json`: the icon is
  derived in the renderer from `ModelInfo.family`.

### Colors

The tile reuses the tokens that already existed for each family (no loose hex):

| Brand | Tile |
| --- | --- |
| Claude | `bg-warning-soft text-warning` |
| DeepSeek | `bg-surface-active text-accent` |
| Gemini | `bg-accent-soft text-accent` |
| Z.ai (GLM) | `bg-accent-soft text-accent` |
| OpenAI (GPT) | `bg-success-soft text-success` |
| Grok | `bg-surface-active text-foreground` |
| Hunyuan | `bg-accent-soft text-accent` |
| Kimi | `bg-accent-soft text-accent` |
| LongCat | `bg-success-soft text-success` |
| Xiaomi MiMo | `bg-danger-soft text-danger` |
| MiniMax | `bg-danger-soft text-danger` |
| Mistral | `bg-warning-soft text-warning` |
| Meta (Muse) | `bg-warning-soft text-warning` |
| NVIDIA (Nemotron) | `bg-success-soft text-success` |
| Qwen | `bg-accent-soft text-accent` |
| StepFun | `bg-success-soft text-success` |
| fallback | `bg-surface-hover text-foreground-muted` |

## 4. Family → brand mapping

Mirrors LobeHub's official `modelMappings` v6.9.0, normalized to our catalog's
families (`.research/catalog-raw.json` → `data/catalog.json`):

| Family in catalog | LobeHub icon | File | Evidence in LobeHub's `modelConfig.ts` |
| --- | --- | --- | --- |
| `claude` | Claude | `claude.svg` | `claude` |
| `deepseek` | DeepSeek | `deepseek.svg` | `deepseek` |
| `gemini` | Gemini | `gemini.svg` | `gemini` |
| `glm` | **Z.ai (ZAI)** | `zai.svg` | `^glm-5`, `/glm-5`, `-glm-5` — match **before** ChatGLM |
| `gpt` | OpenAI | `openai.svg` | `^gpt-`, `/gpt-`, `openai` |
| `grok` | Grok | `grok.svg` | `^grok-`, `/grok-` |
| `hy` | Hunyuan | `hunyuan.svg` | `hunyuan`, `hy3`, `hy4` |
| `kimi` | Kimi | `kimi.svg` | `kimi`, `moonshot` |
| `longcat` | LongCat | `longcat.svg` | `longcat` |
| `mimo` | Xiaomi MiMo | `xiaomimimo.svg` | `^mimo-`, `/mimo-` |
| `minimax` | Minimax | `minimax.svg` | `minimax`, `abab` |
| `mistral` | Mistral | `mistral.svg` | `mistral`, `codestral`, `devstral`, … |
| `muse` | **Meta** | `meta.svg` | `(^|/)muse-(spark|wonder)($|-)` (Muse models belong to Meta) |
| `nemotron` | NVIDIA | `nvidia.svg` | `nemotron`, `nemoretriever`, `neva-`, `nv-` |
| `qwen` | Qwen | `qwen.svg` | `qwen`, `qwq`, `qvq`, `wanx`, `tongyi` |
| `step` | StepFun | `stepfun.svg` | `step` |
| `default` | **no brand** | — | Beam/Omen/Big Pickle/Flint do not exist in the collection → fallback |

Aliases accepted by the resolver (to survive catalog changes):
`anthropic→claude`, `google→gemini`, `openai/codex→openai`, `xai→grok`,
`zhipu/chatglm/glmv/glm-v→zai`, `hunyuan→hunyuan`, `moonshot→kimi`, `meta/metaai→meta`,
`nvidia→nvidia`, `stepfun→stepfun`, `xiaomi-mimo→xiaomimimo`. They are
product decisions: they point to the family's main brand in the app (e.g. `anthropic` and
`claude` show the same glyph), they do not replicate the vendor × model distinction
of the official table when it does not appear in the catalog.

### Known limitations

- Resolution is **by family**, not by model id. Today this gets all
  the catalog's 120 models right. If models from sub-brands that LobeHub
  distinguishes enter (e.g. old GLM → ChatGLM, `gemini-*-image` → Nano Banana,
  `gpt-*-codex` → Codex variant), resolution by id/name will need to evolve
  (as LobeHub's `ModelIcon` does with regex) before displaying the
  glyph — the family alone would become ambiguous.
- `default` (Beam/Omen/Big Pickle/Flint) stays on the initials fallback; if
  LobeHub publishes a brand for them, just follow §5.

### Fallback

Families without an official brand (`default` and future ones) keep the neutral avatar with
**initials from the model name** (e.g. "Beam Free" → `BF`, "Big Pickle" → `BP`),
not from the family — so the tile keeps identifying the model. It is the equivalent
of LobeHub's `DefaultAvatar`, adapted to the app's language.

## 5. How to add/update a brand

1. Check the file name in
   `node_modules/@lobehub/icons-static-svg/icons/` (e.g. `nova.svg`) and whether it is
   mono (`fill="currentColor"`).
2. `src/lib/modelIcons.ts`: add the key to `ModelIconKey`,
   `MODEL_ICON_LABELS` and the alias map.
3. `src/lib/modelIconAssets.ts`: import the SVG with `?raw` and register it in
   `MODEL_ICON_SVG`.
4. `src/components/models/FamilyAvatar.tsx`: add the brand's token tile
   in `BRAND_VISUALS`.
5. Update `src/lib/__tests__/modelIcons.test.ts` (spec + official titles) and
   `docs/DESIGN.md` §7/§8 if the visual behavior changes.
6. `pnpm test && pnpm typecheck`.

When bumping the package version, review the file names and titles (the integrity
tests break on purpose if an asset disappears or stops being mono).

## 6. Tests

- `src/lib/__tests__/modelIcons.test.ts` (28 tests): coverage of all
  catalog families, aliases, normalization, initials fallback, prototype
  regressions (`constructor` etc.) and integrity of the 16 SVGs (24×24,
  `currentColor`, no hex `fill`).
- `src/components/models/FamilyAvatar.test.tsx` (66 tests): each family
  renders the brand's official `<title>`; fallback without SVG; `aria-hidden`;
  sizes; `className`/`title`; tokens per brand.
- `src/lib/__tests__/modelIcons.edge.test.ts` (71 tests) and
  `src/components/models/FamilyAvatar.edge.test.tsx` (56 tests): independent
  verification (spec hardcoded from the official source, hostile inputs,
  worst-case visual, smoke in `ModelRow`).

### Final verification (2026-10-24)

| Command | Result |
| --- | --- |
| `pnpm test` | **23 files / 757 tests** green |
| `pnpm typecheck` | no errors |
| `pnpm build` | renderer build OK (SVGs enter the main bundle; no CDN, no `@lobehub/ui`) |

## 7. License and attribution

The SVGs are distributed by **LobeHub** under the **MIT** license
(`@lobehub/icons-static-svg`, project `lobehub/lobe-icons`). Use in this app is
via the npm dependency declared in `package.json` (pinned version), without manual
copying of files; the original copyright notice remains in the installed
package. When adding new icons manually outside the package, include the project's
MIT notice.
