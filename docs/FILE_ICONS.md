# File type icons — Material Icon Theme integration

> Status: **implemented and verified** (2026-10-28). Visual source:
> [material-icon-theme](https://github.com/material-extensions/vscode-material-icon-theme)
> (`material-icon-theme@5.40.0`, MIT license). This document records the
> library analysis, the decision, the resolution map, the colors and how to maintain it.

## 1. Goal

Replace the **placeholder icons** of the Code workbench files (lucide
`FileCode`/`FileText`/`FileImage`… repeated for dozens of extensions) with
**real icons, one per file type, with the language/type color** — PDF in
red, Rust in orange, TypeScript in blue, Markdown in light blue, etc. —
as in code editors (VS Code/Zed), keeping the tree readable in the light
and dark theme.

Surfaces covered: **FileTree** (Files tab), **preview header**,
**file row of the Changes tab** and the **composer/chat attachment chips**
(the chip tile uses the same glyph per file name; images keep the real
thumbnail). Folders keep the lucide pair
`Folder`/`FolderOpen` (tinted by the `accent` token), without colored icons — the
folder × file distinction is clearer that way.

## 2. Library analysis

The models icon library (`@lobehub/icons-static-svg`) **does not work** for
this: it is a collection of AI/provider brands (977 brands + variants), and a
scan of the 978 SVGs has no file type icon (`pdf`, `rust`, `markdown`, `file`,
`folder`…). For PDF/Rust/etc. another source is needed.

Alternatives evaluated (all consulted in the npm registry):

| Package | Version | License | Content | Size (unpacked) | Verdict |
| --- | --- | --- | --- | --- | --- |
| `material-icon-theme` | 5.40.0 | **MIT** | 1,256 **colored** SVGs + `dist/material-icons.json` manifest (2,156 file names, 1,391 extensions) | 1.68 MB | **chosen** |
| `@iconify-json/material-icon-theme` | 1.2.74 | MIT | the same set in Iconify JSON | 898 KB | would amount to an Iconify runtime/plugin and non-tree-shakeable data; rejected |
| `@iconify-json/vscode-icons` | 1.2.94 | MIT | ~1,250 colored SVGs in Iconify JSON (`file_type_*`) | 3.4 MB | viable, but heavier and with less direct names; rejected |
| `devicon` | 2.18.0 | MIT | language/framework logos | 139 MB | no document icons (PDF/Word), huge package; rejected |
| `simple-icons` | 16.36.0 | CC0-1.0 | monochrome brands (color comes from a brand hex) | 16 MB | no PDF/Word/Excel and no "file" shapes; rejected |
| `file-icons-js` | 1.1.0 | MIT | Atom icons via font/`font-family` | 537 KB | not an SVG component and depends on a font; rejected |
| `lucide-react` (already in the app) | 1.61 | ISC | **line**, generic icons | — | keeps folders and UI; does not represent file type |

Details that weighed on the decision:

1. **Ready colored SVGs** — the user requirement is the language/type color,
   not a monochrome glyph tinted by token. Material Icon Theme already delivers
   `fill`/gradients with the official colors (Rust `#ff7043`, PDF `#ef5350`,
   TypeScript `#0288d1`, Markdown `#42a5f5`…).
2. **VS Code manifest as the basis** for "extension/name → icon": the map
   follows `dist/material-icons.json` (`.mdx` → MDX, `.scss` → Sass, `tsconfig.*.json`
   → TSConfig…), with **intentional substitutions** where the upstream icon is
   not in the bundle or a different glyph better represents the type:
   `.ogg` → audio (manifest: video), `.o`/`.so`/`.dylib` → `lib`
   (manifest: 3D/`dll`), `.pl` → Perl (manifest: Prolog), `security.md` →
   Markdown (manifest: `lock`), `poetry.lock`/`Pipfile.lock`/`uv.lock` →
   `lock` (manifest: `poetry`/`json`), `*.blend`/`*.unity`/`*.fbx` → 3D,
   `Cargo.toml`/`Cargo.lock` → Rust (the manifest has no entry and would fall into
   `toml`/`lock`), `analysis_options.yaml` → Dart, `podfile.lock` → Ruby.
3. **Offline/Tauri**: we import only the SVGs used via Vite `?raw`, without CDN,
   without an icon font and without importing the package JS (the package's
   `chroma-js` dependency does not enter the bundle — only the `.svg` files).
4. **Bundle under control**: 115 files, 66.9 KB of raw SVG in total
   (≈36.8 KB in the main gzipped chunk, measured in the build; ~2.7% of main). The
   icons enter the initial chunk because the workbench can open at any
   moment; lazy-load of `CodePanel` remains as a future optimization. The rest of the
   1,256 brands stays out.
5. **License**: MIT, compatible with the "MIT or similar" requirement; the attribution
   remains in the installed package (§9).

### Decision

- Dependency **`material-icon-theme@5.40.0`** (exact pin — file names and
  colors are the contract; updating requires reviewing the map and tests).
- **Colored inline** SVGs (`?raw` + `dangerouslySetInnerHTML` from an internal
  constant, never from user input); no `img`, no CDN, no font.
- **Pure** resolution in `src/lib/fileIcons.ts` (testable without DOM).
- A rendering component `FileIcon` reused across the three surfaces.

## 3. Architecture

```
src/lib/fileIcons.ts
   ├─ FILE_ICON_KEYS / FileIconKey / FILE_ICON_FALLBACK ('file')
   ├─ EXTENSION_ICONS (220 extensions)
   ├─ FILE_NAME_ICONS (121 names: package.json, Cargo.toml, Dockerfile…)
   ├─ NAME_PATTERNS (26: Dockerfile.*, compose*.yml, tsconfig.*.json, vite.config.*…)
   └─ fileIconKeyFor(pathOrName) ─────────────┐
                                              │  FileIconKey
src/lib/fileIconAssets.ts                     │
   └─ FILE_ICON_SVG[key] (115 SVGs, ?raw) ────┤
                                              ▼
src/components/code/FileIcon.tsx  ── <span data-file-icon="rust"> SVG inline
   ├─ FileTree (files, 16px)
   ├─ FilePreview (header, 14px)
   └─ ChangesPanel (file row, 14px)
```

Why separate `fileIcons.ts` from `fileIconAssets.ts`: resolution is pure logic
(hundreds of test cases without DOM/assets) and the assets are only data. The type
`Readonly<Record<FileIconKey, string>>` makes the compiler require that **every**
declared key has an SVG and that **no** SVG is orphaned; a runtime test repeats
the check.

## 4. Resolution order

`fileIconKeyFor(pathOrName)` never throws and always returns a known key:

1. **GitHub Actions workflow** by path (`.github/workflows/*.yml|yaml`)
   → `github-actions-workflow` (the only path-based rule).
2. **Exact name** (lowercase): `package.json` → `nodejs`, `Cargo.toml` → `rust`,
   `Dockerfile` → `docker`, `.gitignore` → `git`, `README.md` → `readme`,
   `LICENSE` → `license`, `tauri.conf.json` → `tauri`, etc.
3. **TypeScript declarations**: `*.d.ts`, `*.d.mts`, `*.d.cts` → `typescript-def`.
4. **Families by pattern** (variable extension/no extension): `Dockerfile.dev`,
   `docker-compose.test.yml`, `Makefile.am`, `tsconfig.build.json`,
   `vite.config.mts`, `tailwind.config.cjs`, `svelte.config.js`,
   `requirements-dev.txt`, `.bashrc`/`.zshrc`/`.profile`, `LICENSE-MIT`…
5. **Extension** (lowercase, without the dot): `rs` → `rust`, `tsx` → `react_ts`,
   `pdf` → `pdf`, `md` → `markdown`, `png` → `image`, `zip` → `zip`…
6. **Fallback** `file` (neutral gray glyph) for unknown types and extensionless filenames, plus prototype keys (`constructor`, `__proto__` — the map is
   consulted with `Object.hasOwn`).

Robustness details: normalizes Windows `\`, trailing slashes, surrounding spaces
and case; accepts a full path or a name; non-string/`null`/empty inputs fall
into the fallback.

## 5. Colors

The colors come from the SVGs themselves (there is no `text-*` tinting the glyph). Sample:

| Type | Icon | Brand color |
| --- | --- | --- |
| Rust | `rust` | `#ff7043` |
| PDF | `pdf` | `#ef5350` |
| TypeScript | `typescript` | `#0288d1` |
| TSX/React | `react_ts` / `react` | `#0288d1` / `#00bcd4` |
| JavaScript | `javascript` | `#ffca28` |
| Markdown | `markdown` | `#42a5f5` |
| JSON | `json` | `#f9a825` |
| Python | `python` | `#0288d1` + `#fdd835` |
| Go | `go` | `#00acc1` |
| Java | `java` | `#f44336` |
| Docker | `docker` | `#0288d1` |
| Vue | `vue` | `#41b883` |
| Svelte | `svelte` | `#ff5722` |
| CSS / Sass | `css` / `sass` | `#7e57c2` / `#ec407a` |
| YAML | `yaml` | `#ff5252` |
| HTML | `html` | `#e65100` |
| Git | `git` | `#e64a19` |
| Lock | `lock` | `#ffd54f` |
| Fallback | `file` | `#90a4ae` |

**Conscious exception to the token rule**: `docs/DESIGN.md` §3 forbids loose hex in
components. File type icons are **brand assets** (like the logo in
`public/brand/`): the color is the visual data of the type and must not change with
the theme. No `bg-*`/`text-*` is applied to the glyph; the sizes/`gap` remain in
Tailwind classes and the rest of the row (name, badges) follows 100% the tokens.

## 6. Coverage

- **115 brands** in `FILE_ICON_SVG`.
- **220 extensions** in `EXTENSION_ICONS` (languages, markup, data, docs,
  images, media, fonts, compressed files, binaries, 3D).
- **121 names** in `FILE_NAME_ICONS` (JS/TS tooling/config, Rust, Python, Go,
  Ruby, Dart, Docker, docs and repository metadata).
- **26 patterns** of family.
- Neutral fallback for the rest (unknown extension → `file`).

Icons deliberately **not** included (they stay in the fallback/generic icon so as
not to inflate the bundle): niche languages (Ada, COBOL, Fortran…), CI
icons (AppVeyor, Drone, Travis), Adobe/Figma/Sketch, Unity/Blender etc.

Known gaps of common names (they fall into the neutral `file` today; adding one is a
line in `EXTENSION_ICONS`/`FILE_NAME_ICONS` + asset): `.tsbuildinfo`, `.har`,
`.jsonld`, `.webmanifest`, `.xhtml`, `.envrc`, `py.typed`, `.clang-format`,
`.justfile`.

## 7. How to add/update a type

1. Check the file name in `node_modules/material-icon-theme/icons/`
   (e.g., `elixir.svg`) and whether it is colored.
2. `src/lib/fileIconAssets.ts`: add the `import … from 'material-icon-theme/icons/<name>.svg?raw'`
   and the entry in `FILE_ICON_SVG` (TypeScript flags a missing/extra key).
3. `src/lib/fileIcons.ts`: add the key in `FILE_ICON_KEYS` and the rule in
   `EXTENSION_ICONS`/`FILE_NAME_ICONS`/`NAME_PATTERNS` (the resolution order
   matters — exact name wins over extension).
4. Update the tests (`src/lib/__tests__/fileIcons*.test.ts`) with at least one
   case for the new type; if the color is relevant, the color table of the integrity
   test.
5. `pnpm typecheck && pnpm test`. If the visual behavior changes, update
   `docs/DESIGN.md` §5 (Code mode).

When **bumping the version** of the package: review file names and colors; the integrity
tests fail on purpose if an asset disappears, stops being colored
(`fill`/`stop-color` hex), becomes `currentColor`, gains `<script>`/`on*=`/an external
ref, or changes the verified brand colors.

## 8. Tests

| File | Coverage |
| --- | --- |
| `src/lib/__tests__/fileIcons.test.ts` (134 tests) | spec per language/data/media, special names, path resolution, workflows, `.d.ts`, coverage/fallback |
| `src/lib/__tests__/fileIcons.edge.test.ts` (11 tests) | hostile inputs (case, `\`, trailing slashes, prototypes, `null`/non-string, 10k-char names, fuzz of 500 inputs) + integrity of the 115 SVGs + brand colors |
| `src/components/code/FileIcon.test.tsx` | rendering, `data-file-icon`, `aria-hidden`, size/className |
| `src/components/code/FileTree.test.tsx` | icon per type in the tree, folder without `data-file-icon`, fallback |
| `src/components/code/FilePreview.test.tsx` / `ChangesPanel.test.tsx` | icon in the preview header and in the change row |

Verification (2026-10-28): `pnpm typecheck` with no errors, `pnpm test` **104 files
/ 1912 tests** green and `pnpm build` OK with the 115 SVGs in the main chunk —
checked by independent audit (`task-3`, report in
`.research/file-icons-audit-2026-10-28/REPORT.md`, outside Git).

## 9. License and attribution

The SVGs are from **Material Icon Theme** (`material-icon-theme`), **MIT**
license — Copyright (c) 2025 Material Extensions. Use is via a declared and
**pinned** npm dependency in `package.json`, without manual copying of files; the original
copyright notice remains in `node_modules/material-icon-theme/LICENSE`. If
any SVG is copied outside the package, include the project's MIT notice.

> **Distribution pending item**: the installer does not yet ship a
> *third-party notices* file — the MIT license requires the copyright notice to
> accompany redistributed copies. The SVGs enter the renderer bundle (same situation
> as the LobeHub model icons); before a public distribution, include the
> MIT notice in the "About" dialog/installer or in `THIRD-PARTY-NOTICES`.

> Note: the package declares `chroma-js` as an implementation dependency
> (theme CLI); the app imports **only** `.svg` files via `?raw`, so that
> code does not enter the renderer bundle.
