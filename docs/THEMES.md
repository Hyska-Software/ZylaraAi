# Custom themes

Zylara installs themes from a local `.zip` package. A theme is **declarative**: it provides palettes (light/dark), radii, fonts and optional wallpaper. There is no arbitrary CSS or JavaScript in the package.

The built-in **Zylara** theme (`themeId: "zylara"`) is the default and cannot be removed. The app also ships seven ready-made themes, with light and dark variants: **Aurora** (`aurora`), **Cursor** (`cursor`, inspired by Cursor IDE and VS Code Dark/Light Modern), **Ember** (`ember`), **Grove** (`grove`), **Nebula** (`nebula`, inspired by Aura Theme), **Nocturne** (`nocturne`, inspired by Dracula/Alucard) and **Phosphor** (`phosphor`, inspired by TUI/terminal: green phosphor, monospaced interface and square corners). They are embedded in the binary (manifests in `src-tauri/themes/*.json`, included via `include_str!`), do not live in `<app-data>/themes` and cannot be reinstalled/removed. The Light/Dark/System mode is independent of the theme: each package provides both palettes.

## Where themes live

```
<app-data>/themes/<id>/
  theme.json
  fonts/...
  images/...
```

The id comes from the manifest. Reinstalling the same id atomically replaces the folder. The folder can be opened in **Settings → Themes → Open themes folder**; use **Reload themes** after copying a folder manually.

## Package

- ZIP up to 24 MB, with up to 256 files.
- `theme.json` at the root **or** inside a single first-level folder (`meu-tema/theme.json`).
- Only files referenced by the manifest are extracted (`fonts` and `wallpaper`).
- File names use `/`, no `..`, no absolute path and no `\`.

## Manifest

```json
{
  "schemaVersion": 1,
  "id": "ocean",
  "name": "Ocean",
  "version": "1.0.0",
  "author": "Jane Doe",
  "description": "Azul profundo para uso noturno.",
  "tokens": {
    "light": {
      "background": "#f7fbff",
      "surface": "#eef5ff",
      "surface-raised": "#ffffff",
      "surface-hover": "#e3edff",
      "surface-active": "#d8e6ff",
      "foreground": "#0a1020",
      "foreground-muted": "#46536b",
      "foreground-subtle": "#6b7890",
      "border": "#d6e2f5",
      "border-strong": "#b9cbe6",
      "accent": "#2563eb",
      "accent-hover": "#1d4ed8",
      "accent-foreground": "#ffffff",
      "accent-soft": "#e8f0ff",
      "success": "#15803d",
      "success-soft": "#e8f8ee",
      "warning": "#a16207",
      "warning-soft": "#fff7e0",
      "danger": "#dc2626",
      "danger-soft": "#fef2f2",
      "user-bubble": "#e8f0ff",
      "code-bg": "#f4f8ff",
      "terminal-selection": "#2563eb33",
      "radius-md": "0.875rem"
    },
    "dark": {
      "background": "#071018",
      "surface": "#0b1624",
      "surface-raised": "#102033",
      "surface-hover": "#152942",
      "surface-active": "#1b3350",
      "foreground": "#e8f0ff",
      "foreground-muted": "#a7b8d0",
      "foreground-subtle": "#7186a3",
      "border": "#1c3048",
      "border-strong": "#2b4565",
      "accent": "#60a5fa",
      "accent-hover": "#93c5fd",
      "accent-foreground": "#04101f",
      "accent-soft": "#10263f",
      "success": "#4ade80",
      "success-soft": "#0d2418",
      "warning": "#fbbf24",
      "warning-soft": "#2a2110",
      "danger": "#f87171",
      "danger-soft": "#2b1313",
      "user-bubble": "#152942",
      "code-bg": "#0a1522",
      "terminal-selection": "#60a5fa44",
      "radius-md": "0.875rem"
    }
  },
  "fonts": {
    "sans": "fonts/Manrope.woff2",
    "mono": "fonts/JetBrainsMono.woff2"
  },
  "wallpaper": {
    "light": "images/ocean-light.webp",
    "dark": "images/ocean-dark.webp"
  }
}
```

### Tokens

The keys are CSS custom property names **without** `--`; values are applied to `<html>`.

Required in both modes (all colors):

| Group | Tokens |
|---|---|
| Surfaces | `background`, `surface`, `surface-raised`, `surface-hover`, `surface-active` |
| Text | `foreground`, `foreground-muted`, `foreground-subtle` |
| Borders | `border`, `border-strong` |
| Brand | `accent`, `accent-hover`, `accent-foreground`, `accent-soft` |
| States | `success`, `success-soft`, `warning`, `warning-soft`, `danger`, `danger-soft` |
| Chat/code/terminal | `user-bubble`, `code-bg`, `terminal-selection` |

The border colors (`border`, `border-strong`) **do not draw closed outlines**: no element uses a four-sided `border` utility. They feed 1px dividers (`divide-*`, `border-b`, `hr`, `Separator`), scrollbars, the slider track, the calendar grid and tokenized inset hairline rings (`ring-border`/box-shadow) used by cards and controls. Surfaces and the Clesson-derived ambient/glow/shadow utilities (`--ui-*`, `.ui-card`, `.ui-btn-primary`, `.ui-nav-active`, `.ui-user-bubble`, `.ui-switch`) are computed from the semantic colors above, so overriding `background`, `surface`, `accent`, `success`, `border` and the other palette tokens automatically restyles them in both modes; no extra theme tokens are required. Separation between blocks comes from surface contrast, so `background`, `surface`, `surface-raised` and `surface-hover` must be visibly distinct from each other in both modes — a theme with equal surfaces leaves blocks without a visible outline.

The app symbol (titlebar, welcome, splash, assistant avatar and About) follows the theme brand: the body uses `accent`, the muzzle/ears/paw cutouts use `background` and the eye uses `foreground`. The built-in Zylara theme keeps the official art, and the tile, favicon and system icons are never recolored.

Optional:

- Colors: `accent-ring`, `context-system`, `context-tools`, `context-messages`, `assistant-bubble`, `terminal-ansi-{black,red,green,yellow,blue,magenta,cyan,white}` and `terminal-ansi-bright-{black,red,green,yellow,blue,magenta,cyan,white}`.
- `ui-font` (keyword `sans` or `mono`): switches the interface family. `mono` sets the **JetBrains Mono** already embedded in the app across the whole UI (this is what the **Phosphor** theme uses for the terminal look); `sans` keeps Inter. The value becomes the `<html data-ui-font>` attribute and feeds `--theme-ui-font`; no CSS is injected and only declared values are accepted.
- Radii (`px`, `rem` or `em` lengths): `radius-xs`, `radius-sm`, `radius-md`, `radius-lg`, `radius-xl`, `radius-2xl`, `radius-3xl`. The app consumes them via `--theme-radius-*`, which allows changing the rounding without rebuilding the CSS.
- The **Settings → Themes → Rounded borders** switch turns off all radii in the interface, including those defined by the theme; turning it back on restores the theme's radii without restarting the app. The preference lives in `settings.json` as `borderRadiusEnabled`.

The **Settings → Themes → Animate while responding** switch completely removes the composer's running indicator: with it off, the input looks like the idle state, with no orbit or colored border. The preference lives in `settings.json` as `chatExecutionAnimationEnabled` (default `true`).

Accepted color formats: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `transparent` and `rgb()`, `rgba()`, `hsl()`, `hsla()`, `oklch()`, `oklab()`, `lab()`, `lch()`, `color(...)` functions.

Missing and optional tokens keep the built-in value corresponding to the active mode.

### Fonts

`fonts.sans` and `fonts.mono` are optional and point to `woff2`, `woff`, `ttf` or `otf` files (up to 4 MB each). The font is registered under an internal theme name and used by the interface; if the file fails, the theme keeps the default font. The integrated terminal keeps the embedded **JetBrains Mono** as default and only changes family when the user chooses another one in Settings → Terminal.

### Wallpaper

`wallpaper.light` and `wallpaper.dark` are optional and accept `png`, `jpg`/`jpeg`, `webp` or `gif` (up to 8 MB and 8192 px per side). The image is applied to the `body` as a fixed background. The app surfaces are opaque by default: for the wallpaper to show, use surface colors with alpha (`background`, `surface`, `surface-raised`, …, for example `#0b1624cc`).

## Developing a theme

### Initial structure

```
meu-tema/
  theme.json
  fonts/        (opcional)
  images/       (opcional)
```

`theme.json` can be at the ZIP root or inside a single first-level folder. The folder name in `<app-data>/themes/` **must be exactly the manifest's `id`**.

### Starting point

Copy the full manifest from the example above. The minimum required is:

- `schemaVersion: 1`
- stable `id` (lowercase, `[a-z0-9._-]`, different from `zylara`, `aurora`, `cursor`, `ember`, `grove`, `nebula`, `nocturne` and `phosphor`)
- `name`
- `tokens.light` and `tokens.dark` with **all 23 required tokens**

`version` defaults to `1.0.0` when omitted; `author`, `description`, `fonts` and `wallpaper` are optional. Keep the same `id` across versions: reinstalling replaces the theme atomically.

### Recommended work order

1. Build the **light** palette first with all required tokens.
2. Derive the **dark** palette and check contrast of `foreground*` over `background`/`surface*`, of `accent-foreground` over `accent` and of the states.
3. Adjust optional context and terminal tokens (`terminal-ansi-*`) if you want the terminal to match the theme.
4. Adjust the radii (`radius-xs`…`radius-3xl`) with `px`, `rem` or `em` values.
5. Add fonts in `fonts.sans`/`fonts.mono`; prefer WOFF2 (variable for all weights) and at most 4 MB per file.
6. Add light/dark wallpaper (up to 8 MB, 8192 px per side). For it to show, use `background`/`surface*` with alpha (`#rrggbbaa`).

### Local iteration

1. Open **Settings → Themes → Open themes folder**.
2. Create `<app-data>/themes/<id>/theme.json` and the referenced assets.
3. Click **Reload themes**. If the theme does not appear, the manifest is invalid, the `id` does not match the folder or an asset/file has a problem.
4. To see the exact validation message, install the ZIP through the **Install theme…** button: backend errors appear in the toast.
5. Changed files? **Reload themes** reapplies the active theme.

### Packaging

Windows (PowerShell):

```powershell
Compress-Archive -Path .\meu-tema\* -DestinationPath .\meu-tema.zip -Force
```

macOS/Linux:

```bash
cd meu-tema
zip -r ../meu-tema.zip .
```

The ZIP must have `theme.json` at the root **or** a single folder containing `theme.json` at the ZIP root. Avoid including a parent folder with loose files.

### Checklist before publishing

- [ ] The ZIP installs without error and the card appears in Themes.
- [ ] **Use** changes surfaces, text, accent, radii and the app symbol color.
- [ ] Light, Dark and System show both palettes correctly.
- [ ] Fonts and wallpaper appear when configured; without them, the theme remains readable.
- [ ] Restarting the app keeps the active theme.
- [ ] Reinstalling the same `id` updates the theme.
- [ ] Removing the active theme returns to Zylara.
- [ ] An invalid ZIP is rejected with a message.
- [ ] The terminal (if customized) remains readable.

### Design limitations

There is no CSS, JavaScript or HTML in the package. Everything the theme can change is in the token list, fonts and wallpaper. For an effect that is not in the list, the token must first be added to the app.

## Limits and security

- ZIP: 24 MB, 256 entries, 256 KB manifest.
- Only referenced files are extracted; extensions and signatures (magic bytes) are validated. Images also have their dimensions checked.
- Symbolic links, paths with `..`, absolute paths, `\` separators and duplicate names are rejected.
- No CSS, JavaScript, HTML or expression is executed. The renderer applies only validated tokens and data URLs of validated assets.
- Reinstalling the same `id` replaces the theme (update). Removing the active theme returns to Zylara. The ids `zylara`, `aurora`, `cursor`, `ember`, `grove`, `nebula`, `nocturne` and `phosphor` are reserved for the built-in themes and cannot be installed or removed.

## Installing and testing

1. Generate the ZIP with `theme.json` at the root (or in a single folder).
2. **Settings → Themes → Install theme…** and select the file.
3. Click **Use** on the theme card.
4. Toggle Light/Dark/System to check both palettes.
5. Restart the app and confirm the theme stays active.
6. Remove the active theme to validate the return to Zylara.

The active theme is persisted in `settings.json` as `themeId`.
