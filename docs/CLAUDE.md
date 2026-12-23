# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

Static HTML/CSS documentation site for the NoJS framework. No bundler — plain `.html` files and one shared `style.css`. GitHub Pages publishes this folder from `main` as is, without running anything, so generated files are committed (see [Generated Pages](#generated-pages)).

## Development

```bash
# From the repository root
npm start                # http://localhost:3999, same path rules as GitHub Pages (PORT to change)
npm run docs:build       # regenerate the page files after editing index.html, a template or EN locales
npm run docs:check       # fail if a page file is stale (also part of npm test)
npx playwright test --config e2e/playwright.config.ts site-pages   # every route, as GitHub Pages serves it
```

Changes are also verified visually in a browser. After editing, open the affected page and check both desktop and mobile (≤600px) viewports.

## Architecture

### Architecture

Single-page application (SPA) powered by NoJS's `route-view` directive with file-based routing. `index.html` is the shell; page content comes from `templates/*.tpl` files. Every other HTML page is generated from those two (see [Generated Pages](#generated-pages)).

| Route | Template | Purpose |
|-------|----------|---------|
| `/` (home) | `templates/home.tpl` | Landing page with hero, feature cards, directive showcases, and getting-started |
| `/features` | `templates/features.tpl` | Feature overview grid |
| `/docs` | `templates/docs.tpl` | Reference documentation with sidebar navigation and TOC |
| `/examples` | `templates/examples.tpl` | Interactive code examples organized by directive category |
| `/faq` | `templates/faq.tpl` | Accordion-style Q&A |
| `/playground` | `templates/playground.tpl` | Split-pane code editor with live preview |

### Generated Pages

`scripts/site-pages.mjs` renders every route with core (`dist/iife/no.js`) in jsdom and writes:

| File | Content |
|------|---------|
| `<route>.html` (`faq.html`, `docs/loops.html`) | The shell with the route's title, description, canonical, Open Graph and Twitter tags, and its English text |
| `index.html` | The same, in place: edit it freely, except the head values above, the English text of `t="shell.*"` elements and the block between `page:start` and `page:end` |
| `404.html` | The shell with `noindex`; loads the app for unknown paths |
| `sitemap.xml` | Every route, plus `llms*.txt` |

- **Never edit a generated file.** Edit `index.html`, the template or the EN locale, run `npm run docs:build` and commit the result. A change to core that changes what the pages render needs it too, after `npm run build`.
- **Routes** are the templates in the `route-view` folders. A template loaded with `<template src>` (`docs/sidebar.tpl`) is a partial, not a page.
- **Static text** (`.static-page` in the `route-view`) is plain HTML without directives, for clients that run no JavaScript. While core starts it is not displayed (`html.booting`), and the router replaces it before the boot curtain lifts. If core cannot load, it is what the visitor sees.
- URLs have no trailing slash: GitHub Pages serves `faq.html` at `/faq`. `docs.html` answers `/docs` next to the `docs/` folder.

### Shared Layout Pattern

Every page has the same DOM skeleton:

```
<div class="layout-container">
  <div class="nojs-glow" />        ← radial glow background
  <div class="nojs-grid" />        ← dotted grid background
  <nav class="sticky-nav" />       ← shared sticky header (logo + links + GitHub)
  <div class="page-transition-wrapper">
    <div route-view />              ← SPA route outlet (loads templates/*.tpl)
    <footer class="site-footer" />  ← 3-column footer
  </div>
</div>
```

The `route-view` element uses `src="templates/"` and `route-index="home"` for file-based routing. Page templates are `.tpl` files with i18n namespace auto-derivation via the `i18n-ns` attribute.

### Inline JavaScript

Minimal — only vanilla `<script>` blocks at the end of `<body>` in the entry HTML files:

- **index.html**: Playground engine lazy-loader, hero editor init, diamond animation delay shuffler, TOC builder + scrollspy, sticky nav scroll handler, custom `highlight` directive registration
- **playground/engine.js**: Full playground engine (syntax highlighting, file management, preview iframe)
- **playground/editor.js**: Reusable lightweight code editor component
- **playground/preview-setup.js**: Loaded inside both live previews (playground and home page editor): in-memory storage and `#id` links for the preview's own origin

NoJS framework and NoJS Elements are loaded from CDN (`cdn.no-js.dev`, `cdn-elements.no-js.dev`).

### CSS Design System (`style.css`)

Single 3000+ line file. Key tokens in `:root`:

- Fonts: `--font-sans` (Geist), `--font-mono` (Geist Mono) — loaded from Google Fonts
- Colors: `--bg-color` (#07080b), `--accent-blue` (#2563eb), `--text-primary/secondary/muted`, `--glass-bg`, `--border-color`
- Semantic: `--error` (#ef4444), `--success` (#22c55e)
- Layout: `--max-width-section` (72rem / 1152px), `--max-width-content` (48rem / 768px)

Major CSS features:
- **View Transitions API**: `@view-transition { navigation: auto }` with named transitions on `.sticky-nav`, `.page-transition-wrapper`, and `.hero-header` for cross-page fades
- **Isometric background**: `.nojs-diamond` elements use `scaleY(0.57735) rotate(±45°)` to create a projected grid; `moving-highlight` keyframe animation cycles border glow across 8 staggered delay classes
- **Responsive breakpoints**: 768px (stack showcases, fade diamonds) and 600px (single-column, hide GitHub button, hide isometric overlay)

### Design Reference

`DESIGN.md` contains the formal design system spec (YAML frontmatter + markdown) defining exact color values, typography scales, spacing tokens, component definitions, and isometric grid rules. Treat it as the source of truth for visual decisions.

### Other Files

- `index.bkp.html` — backup of an earlier index.html version
- `isometric-grid.glsl` — GLSL fragment shader reference for the isometric grid visual (not used at runtime)
- `design.pen` — Penpot design file export
- `design-md-repo/` — cloned reference repo for the DESIGN.md spec format

## Conventions

- Dark theme only — all colors assume `--bg-color: #07080b` background
- Syntax highlighting in code blocks uses manual `<span>` classes: `.hl-tag`, `.hl-attr`, `.hl-str`, `.hl-cmt`, `.hl-kw`, `.hl-fn`, `.hl-num`, `.hl-op`, `.hl-prop`, `.hl-sel` (docs pages). The landing page hero editor uses a legacy set: `.tok-tag`, `.tok-attr`, `.tok-str`, `.tok-punc`, `.tok-mustache`
- SVG icons are inlined, not loaded from an icon library
- No `<div>` soup — semantic elements (`<nav>`, `<main>`, `<header>`, `<footer>`, `<article>`, `<section>`, `<details>`) are used throughout
- When adding a new page:
  1. Create `templates/<name>.tpl` (or `templates/docs/<name>.tpl`) — file-based routing resolves it automatically
  2. Start it with `<div hidden page-title="…" page-description="…"></div>`, with `$i18n.t()` keys present in all 5 locales. Both must be unique; the canonical link is set by the shell
  3. Add a nav link with `href="/<name>"` and `route="/<name>"` and its i18n key in the shell locale files
  4. Run `npm run docs:build` and commit the generated `<name>.html` and `sitemap.xml`
