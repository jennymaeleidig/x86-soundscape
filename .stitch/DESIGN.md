---
name: "x86 Soundscape Design System"
description: "A 1-bit monochrome classic Macintosh System 6 desktop design system with a checkered desktop, striped windows, bitmap icons, and CRT-framed media embeds."
---

# Design System: x86 Soundscape

## 1. Visual Theme & Atmosphere

A retro classic Macintosh desktop (System 1.0 / System 6 era) living inside the browser, built on `@sakun/system.css` (v0.1.11; source and docs reference uploaded under `reference/system-css/`) and a 1-bit monochrome palette. The desktop surface is a tiled 2×2px black-and-white checkerboard (`src/assets/images/2x2bg.png`, applied to `body` with `bg-fixed` and `image-rendering: pixelated`), sitting behind a white menubar, black 1px borders, dithered/pixel bitmap icons, and hard-edged windows with striped title bars. Embedded third-party surfaces (Webamp classic skin, WeatherStar, video surfer) are treated as CRT monitors: grayscale-filtered with 2px scanlines and subtle RGB fringing. The mood is playful, mechanical, nostalgic, and high-contrast — never modern SaaS, never soft shadows, never rounded cards.

## 2. Color Palette & Roles

### Primary Foundation
- **System White (`#ffffff`)**: Checkerboard tile (alternating with black), menubar, window chrome, and all default surface fills. Primary surface token `--primary`.
- **System Black (`#000000`)**: Checkerboard tile (alternating with white), 1px window/menu borders, text, outlines, and inverted hover fills. Secondary token `--secondary`.
- **Desktop Checkerboard (`#ffffff` / `#000000`)**: 2×2px 1-bit tile (`src/assets/images/2x2bg.png`) where each row alternates black/white and the next row inverts — a 1px checkerboard across the full viewport, fixed on scroll (`bg-fixed`). Never replace with a flat white desktop.
- **System Grey (`#a5a5a5`)**: Disabled/secondary controls and muted structural chrome (`--tertiary`).
- **Dark Grey (`#b6b7b8`)**: Disabled control fill (`--disabled`).
- **Scanline Black (`rgba(0,0,0,0.25)`)** and **RGB fringe (`rgba(255,0,0,0.06)` / `rgba(0,255,0,0.02)` / `rgba(0,0,255,0.06)`)**: CRT overlay layers only.

### Accent & Interactive
There is no chromatic accent. Interaction is expressed by full inversion: white on black for hover, focus, active menu items, and selection; black on white at rest.

### Typography & Text Hierarchy
- **Chicago Black (`#000000`)**: All UI text in the pixel "Chicago" bitmap font (`src/assets/fonts/pixChicago.ttf`), rendered without antialiasing expectation (`image-rendering: pixelated`).
- **Idle Dim**: `opacity: 0.55` on Now Playing / Ambience marquee rows when stopped or untuned.

### Functional States
- **Selected applet**: dashed `1px` black outline at 50% opacity, 4px offset.
- **Dragging / active title bar**: hand cursor swap and grabbing cursor over `.window.dragging`.
- **Disabled menu readout**: hover invert suppressed for non-clickable readout rows.

```yaml
colors:
  primary: "#000000"
  on-primary: "#FFFFFF"
  secondary: "#FFFFFF"
  on-secondary: "#000000"
  surface: "#FFFFFF"
  on-surface: "#000000"
  outline: "#000000"
  system-grey: "#A5A5A5"
  dark-grey: "#B6B7B8"
```

## 3. Typography Rules

- **Family**: `"Chicago"` throughout, with monospace-ish bitmap rendering at native sizes. No webfont substitution beyond system fallback.
- **Font asset**: The pixel `"Chicago"` font (`pixChicago.ttf`, internal family `"pix Chicago"`) is stored in the Stitch Canvas project at `fonts/pixChicago.ttf` (repo: `src/assets/fonts/pixChicago.ttf`) and aliased as `font-family: "Chicago"` in `src/styles.css`. Load it with `@font-face` pointing at that project file (or inline it as a base64 data URI in standalone captured HTML).
- **Menubar / controls**: ~12–14px Chicago, regular weight; compact portrait shrink to `0.8rem` and `3px 6px` padding below `640px`.
- **Window body**: `text-base` (16px) body copy, justified in About and Announcements.
- **Metadata**: italic dates and secondary labels at `text-base`.
- **Marquee rows**: single-line scrolling labels that never stop, even under `prefers-reduced-motion`, because the label is functional.

Note: The YAML tokens below declare `"Pixelify Sans"` as the hosted Google Fonts fallback required for theme validation; all components (`components/*.html`) and screens (`screens/*.html`) link `tailwind.config.js` and load `"Chicago"` from `fonts/pixChicago.ttf` via `@font-face` as the primary UI font.

```yaml
typography:
  headline-lg:
    fontFamily: "Pixelify Sans"
    fontSize: 20px
    fontWeight: 700
    lineHeight: 24px
  headline-md:
    fontFamily: "Pixelify Sans"
    fontSize: 16px
    fontWeight: 700
    lineHeight: 20px
  body-md:
    fontFamily: "Pixelify Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
  body-sm:
    fontFamily: "Pixelify Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
  label-lg:
    fontFamily: "Pixelify Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 16px
  label-sm:
    fontFamily: "Pixelify Sans"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 14px
  mono-sm:
    fontFamily: "Pixelify Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 16px
```

## 4. Component Stylings

- **Desktop background**: Full-viewport 2×2px black-and-white checkerboard tile (`src/assets/images/2x2bg.png`) fixed to the viewport (`bg-fixed`), with `image-rendering: pixelated`; windows, menubar, and applets float above it.
- **Menubar**: White bar, 1px black bottom rule, two flex groups (menu items and Now Playing readout block). Hover/focus inverts to black fill with white text; padding `6px 10px`.
- **Window**: White pane inside a 1px black frame, striped title bar, desktop-only flex column with scrolling `.window-pane`. Windows cascade via `--cascade-n` (`top/left: calc(n * 4%)`; portrait `8%`, left `0`).
- **Applet (desktop icon)**: Pixel bitmap icon with a white label tag beneath, stacked in a right-aligned wrapping column with `gap-6` and `top-5 right-5` inset. Drag with CDK, multi-select with drag-to-select box (1px currentColor).
- **Webamp player**: Unmodified Winamp 2.91 classic Mac skin in three stacked windows (player, equalizer, playlist), absolute-positioned by Webamp inside its host. Keep `#webamp` outside system.css's global `.window` / `.title-bar` scope: the classic skin uses those class names, so unscoped library rules add margins/borders/min-width and replace the title bars, breaking the player layout.
- **Pop-up / CRT embed**: Embedded Weather and Surfer panes wrapped in grayscale CRT filter + scanlines; surfer frame sized `min(480px, 90vw)` at 480:581 aspect ratio.
- **Cursors**: Custom pixel art — `normal.png` default, `arrow.png` pointer, `beam.png` text, `hand.png`/`hand2.png` grab/grabbing, resize cursors, `precision.png` crosshair, `wait`.

## 5. Layout Principles

- **Viewport**: Full-bleed absolute desktop filling `100vw × 100vh`; capture viewport standard `1280×800`.
- **Desktop surface**: The checkerboard tile covers the entire viewport behind every window and applet, anchored with `bg-fixed` so it stays put while scrolling content — including in standalone screen captures, which keep `body` class `bg-[url('assets/images/2x2bg.png')] bg-fixed`.
- **Spacing**: `4px`/`8px` baseline; CSS tokens `--element-spacing: 8px`, `--grouped-element-spacing: 6px`.
- **Breakpoints**: Single `max-width: 639px` portrait breakpoint shrinking menubar footprint and tucking windows to the left edge.
- **Density**: Compact chrome, generous empty desktop space; windows overlap/cascade rather than tile.

```yaml
spacing:
  gutter-xs: 4px
  grouped-element: 6px
  element: 8px
  gutter-md: 16px
  desktop-inset: 20px
  applet-gap: 24px
```

```yaml
rounded:
  none: 0px
  DEFAULT: 0px
```

```yaml
motion:
  invert:
    duration: 0ms
    delay: 0ms
    timingFunction: linear
  window-focus:
    duration: 0ms
    delay: 0ms
    timingFunction: linear
```

## 6. Design System Notes for Stitch Generation

- **Atmosphere keywords**: Classic Macintosh System 6, 1-bit monochrome, 2×2px black-and-white checkerboard desktop, pixel bitmap icons, striped title bars, hard 1px black borders, CRT scanlines, Winamp 2.91 classic skin.
- **Component prompts**:
  - A white System 6 window with a 1px black border, striped title bar, and pixel Chicago text, floating over a 1px black-and-white checkered desktop with bitmap applet icons stacked on the right.
  - A white menubar with black Chicago menu labels and an inverted black-on-hover menu item, paired with an idle "Nothing playing" marquee readout on the right, above a 2×2px black-and-white checkerboard desktop.
  - A grayscale CRT-framed embed window with 2px scanlines showing a retro weather display, bordered in hard black with no rounded corners or shadows, over the same checkered desktop.

## 7. system.css Library Reference

- **Library**: `@sakun/system.css` v0.1.11 (MIT), repository <https://github.com/sakofchit/system.css>. A JavaScript-free classic Macintosh System 6 CSS library. A fetched copy lives in this Canvas project under `reference/system-css/`.
- **Uploaded reference files**:
  - `reference/system-css/README.md` — usage, CDN link, and starter markup.
  - `reference/system-css/style.css` — readable source stylesheet (`fonts/...` and `svg-load()` references are build-time placeholders).
  - `reference/system-css/system.css` — compiled npm distribution with SVG assets inlined; safe to link or inline.
  - `reference/system-css/docs.html` — compiled documentation with canonical component markup examples.
  - `reference/system-css/package.json` — package metadata and version.
- **Usage in Stitch output**:
  - Use the library's real class and ARIA/role contract for windows, dialogs, buttons, forms, and menus instead of inventing equivalent custom markup.
  - Component sticker sheets (no Webamp) may load the library directly: link the CDN (`<link rel="stylesheet" href="https://unpkg.com/@sakun/system.css" />`) or the uploaded `reference/system-css/system.css`.
  - Captured app screens embed Webamp (`#webamp`) and already contain the app's compiled, scoped system.css. Keep these screens free of an extra global `<link rel="stylesheet" href="../reference/system-css/system.css" />`: its unscoped `.window` and `.title-bar` rules collide with Webamp's classic skin DOM. If a screen needs the library, scope it to app chrome outside `#webamp`.
  - The app imports `@sakun/system.css/dist/system.css` and overrides system.css's default 22px `body` grid background with the project's 2×2px black-and-white checkerboard (`2x2bg.png`, `bg-fixed`, `image-rendering: pixelated`). Always keep the checkerboard override rather than system.css's default body background.
- **Core classes and selectors**:
  - Windows: `.window`, `.title-bar` with `.close`, `.title`, `.resize` buttons, `.inactive-title-bar`, `.separator`, `.window-pane`, `.details-bar`.
  - Dialogs: `.standard-dialog`, `.modal-dialog`, `.alert-box`, `.modeless-dialog`, `.inner-border`, `.outer-border`.
  - Buttons: `.btn`, `.btn-default`, `.standard-button`.
  - Forms: `.field-row`, hidden `input[type="checkbox"]` / `input[type="radio"]` paired with `<label>`, `select`, `.apple`.
  - Menus: `ul[role="menu-bar"] > li[role="menu-item"]`, `ul[role="menu"] > li[role="menu-item"]`, `.menu-items`, `.divider`.
  - Scrollbars: checkered 4px track and `.window-pane` scrollbar styling.
- **Tokens and fonts**: system.css defines `--box-shadow: 2px 2px`, `--element-spacing: 8px`, `--grouped-element-spacing: 6px`, `--primary: #fff`, `--secondary: #000`, `--tertiary: #a5a5a5`, `--disabled: #b6b7b8`, plus `Chicago`, `Chicago_12`, `Geneva_9`, and `Monaco` fonts. This project keeps the same token values but aliases `"Chicago"` to `pixChicago.ttf` as the primary UI font.
- **Canonical window markup**:

```html
<div class="window" style="width:30rem;">
  <div class="title-bar">
    <button aria-label="Close" class="close"></button>
    <h1 class="title">System.css</h1>
    <button aria-label="Resize" class="resize"></button>
  </div>
  <div class="separator"></div>
  <div class="window-pane">Hello world!</div>
</div>
```

- **Do not** copy system.css's default 22px grid body background or substitute its CDN fonts for `pixChicago.ttf`; combine system.css component markup with this document's checkerboard desktop, monochrome tokens, and pixel Chicago typography.


## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Dropdown Menu** → `@components/dropdown-menu.html` — `dropdown-menu-standard`, `dropdown-menu-with-icon`, `dropdown-menu-with-submenu`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
