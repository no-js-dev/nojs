# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run build              # esbuild → dist/iife/no.js (minified + sourcemaps) + dist/compiler/compiler.mjs
npm test                   # Jest (jsdom)
npm run test:watch         # Jest watch mode
npm run test:coverage      # Jest with coverage
npm run test:e2e           # Playwright (chromium, firefox, webkit)
npm run test:e2e:headed    # Playwright with visible browser
npm run test:all           # Jest + Playwright
npm run bench              # Loop performance benchmarks (__benchmarks__/)
npm start                  # Dev server for docs site (port 3999)
npm run docs:build         # Regenerate the docs site pages (docs/<route>.html, 404.html, sitemap.xml)
npm run docs:check         # Fail if a docs site page is stale (also run by npm test)
```

Run a single test file: `npx jest --no-coverage __tests__/filters.test.js`

Coverage for a specific module: `npx jest --coverage --collectCoverageFrom='src/<module>.js' __tests__/<module>.test.js`

No linter configured.

## Architecture

**No.JS** is an HTML-first reactive framework — one `<script>` tag, zero external dependencies, no build step for users. Walks the DOM on init, matches HTML attributes to directives, executes them by priority.

### Build outputs

| Format | Entry | Output | Use case |
|--------|-------|--------|----------|
| IIFE | `src/cdn.js` | `dist/iife/no.js` | CDN `<script>` tag |
| ESM | `src/compiler.js` | `dist/compiler/compiler.mjs` | `@no-js-dev/nojs/compiler` (ADR-024 parser, Node-safe) |

`build.js` uses esbuild.

### Core modules (src/)

- **index.js** — Public API, plugin system, lifecycle. Exposes `NoJS.config()`, `init()`, `use()`, `directive()`, `filter()`, `validator()`, `router`, `store`, etc.
- **globals.js** — Shared mutable state: `_config`, `_stores`, `_interceptors`, plugin registry. `_log()` only fires when `_config.debug` is true; `_warn()` always fires.
- **context.js** — Reactive Proxy-based contexts with parent chain inheritance (lexical scoping). `createContext()`, `findContext()`, `$watch`. Batch operations via `_startBatch()` / `_endBatch()`.
- **evaluate.js** — CSP-safe expression parser (no eval/Function). Allow-list approach: `_SAFE_GLOBALS` for JS builtins, `_BROWSER_GLOBALS` for curated browser APIs. Expression cache is LRU-bounded (`_config.exprCacheSize`, default 500). Functions: `evaluate()`, `resolve()`, `_interpolate()`.
- **dom.js** — DOM walking, template loading (`_loadTemplateElement`), disposal (`_disposeTree`), `processTree()`. Templates with `route` attribute are treated as route templates; without it, they're content-includes that get injected inline.
- **router.js** — SPA routing: hash/history mode, file-based routes, nested outlets, View Transition API, guards, prefetch, head management. `_loadNestedIndexRoutes()` handles `route-index` on nested outlets after VT completes.
- **fetch.js** — HTTP with interceptors, caching, retries, CSRF, credential handling. Sentinel symbols: `CANCEL`, `RESPOND`, `REPLACE`.
- **registry.js** — Directive registration via `registerDirective(name, handler)`. Core directives frozen after init — plugins can add but not override.
- **filters.js** — 32+ built-in filters (currency, date, uppercase, etc.). Self-register on import. Custom: `NoJS.filter('name', fn)`.
- **directives/** — 15+ directive files organized by category (state, http, binding, conditionals, loops, styling, events, refs, validation, i18n, dnd, head, animations). One file per category, side-effect imports for registration.
  - **Loop/else pattern:** loop directives (`foreach`, `each`, `for`) support empty-state rendering via `else="templateId"` on the loop element, referencing a `<template>`. The sibling else pattern was removed in v1.15. The conditional `else` handler skips elements that carry a loop directive.

### Directive priority order

0 (state/store) → 1 (fetch/i18n/head) → 2 (computed/watch) → 5 (ref) → 10 (structural: if/each/for/use) → 15 (dnd) → 20 (bind/events/style/model) → 30 (validate)

### Code style

- Private API uses `_` prefix: `_config`, `_loadRemoteTemplates()`, `_disposeTree()`
- Logging: `_log()` / `_warn()` from `globals.js` — never `console.log`
- Global state: always import from `globals.js`
- Caching: `Map` objects (`_templateHtmlCache`, `_i18nCache`, `_autoTemplateCache`)

## Mandatory Safety Rules

These rules exist because real bugs were found and fixed. Every rule has a tracked origin issue.

### 1. Disposal before clearing DOM

Always `_disposeTree()` children BEFORE `innerHTML = ""`. Iterate `el.children`, not the parent (disposing the parent breaks re-rendering).

```js
// WRONG — leaks contexts, listeners, watchers
el.innerHTML = "";

// RIGHT
for (const child of [...el.children]) _disposeTree(child);
el.innerHTML = "";
```

Applies to: every directive that swaps content (`if`/`else`, `each`/`foreach`, `get`/`post`, `switch`/`case`, `use`, `error-boundary`).

### 2. Event listener cleanup

Always register cleanup via `_onDispose()` immediately after `addEventListener`. Exception: `{ once: true }` auto-removes.

```js
el.addEventListener(event, handler, opts);
_onDispose(() => el.removeEventListener(event, handler, opts));
```

### 3. Watcher unsubscribe

Always capture `$watch()` return value and register via `_onDispose()`.

```js
const unwatch = ctx.$watch(fn);
_onDispose(() => { if (unwatch) unwatch(); _storeWatchers.delete(fn); });
```

### 4. Timer guards

Timers need both a disconnection guard AND `_onDispose` cleanup.

```js
const id = setInterval(() => {
  if (!el.isConnected) { clearInterval(id); return; }
  doRequest();
}, interval);
_onDispose(() => clearInterval(id));
```

### 5. Safety-net timeouts

Use `|| 0` (next tick), not hardcoded durations. If all code paths have a safety-net timeout, ALL analogous paths must too.

### 6. HTML sanitization

Always DOMParser-based, never regex. Blocked tags in `_BLOCKED_TAGS`. URL attributes (`href`, `src`, `action`, etc.) pass through `_sanitizeAttrValue()` — blocks `javascript:`, `vbscript:`, non-image `data:` URIs. Returns `"#"` for blocked values.

### 7. Expression identifier resolution

Allow-list only (`_SAFE_GLOBALS`, `_BROWSER_GLOBALS`). Unknown identifiers → `undefined`. Scope variables shadow browser globals. `_execStatement` throws `ReferenceError` for unlisted function calls. Never mutate cached `keys[]`/`vals{}` from `_collectKeys()`.

### 8. Expression error handling

Catch expression errors, warn via `_warn()`, return `undefined`. One broken attribute must not abort the entire page render.

### 9. Cloned elements

Strip directive attributes from clones before `processTree()` to prevent double-execution.

### 10. Storage persistence

`persist-fields` uses allow-list filtering. Never persist entire context objects to localStorage.

### 11. Plugin security

Freeze core directives after init. Validate plugin globals recursively. Plugins receive redacted headers unless `{ trusted: true }`.

### 12. Credential handling

Sensitive headers (authorization, x-api-key, cookie, etc.) are logged as `[REDACTED]` in debug mode. Strip before passing to untrusted interceptors.

## Testing

### Unit tests (Jest)

Config: `jest.config.js` — jsdom environment, babel-jest transform, ES2020.

Files: `__tests__/*.test.js` — grouped by feature: `core.test.js`, `directives-core.test.js`, `directives-data.test.js`, `directives-ui.test.js`, `directives-head.test.js`, `router.test.js`, `fetch.test.js`, `i18n.test.js`, `filters.test.js`, `animations.test.js`, `validation.test.js`, `plugins.test.js`, `registry.test.js`.

Coverage target: ≥80% on new code.

### E2E tests (Playwright)

Config: `e2e/playwright.config.ts` — `testIdAttribute: 'data-test'`, baseURL `http://localhost:3000`, cross-browser required (Chromium + Firefox + WebKit).

Structure: `e2e/examples/<feature>.html` (fixture) + `e2e/tests/<feature>.spec.ts` (spec).

Fixture rules: each scenario in `<section>`, NoJS loaded from `/__local__/no.js`, use `data-test` attributes. Network mocking via `page.route()`. Include `@axe-core/playwright` accessibility tests.

Test naming: `'N — Description'` format.

Dev server: `test-server.js` auto-started by Playwright.

### Docs site

`docs/` — static HTML + CSS, published by GitHub Pages as is. `docs/<route>.html`, `docs/404.html` and `docs/sitemap.xml` are generated by `scripts/site-pages.mjs`: never edit them; run `npm run docs:build` after changing `docs/index.html`, a template, an EN locale or anything in core that changes what the pages render. Dev server: `npm start` (port 3999). The pages load core from the CDN (`cdn.no-js.dev`) in production; the dev server swaps in the local build.

Templates: `docs/templates/*.tpl`. Styles: `docs/assets/style.css`. No hardcoded user-facing text — always use `t="key.path"` i18n placeholders.

## i18n Structure

Locales: `docs/locales/{en,pt,es,fr,it}/` with JSON files per namespace (shell.json, landing.json, features.json, docs.json, examples.json, faq.json, playground.json).

**EN is the source of truth.** Other locales must match EN key structure. JSON format: 2-space indent, UTF-8, no trailing commas.

Template usage: `t="namespace.key.path"`, `t-html` modifier for HTML content, `bind-placeholder="$i18n.t('key.path')"`.

## Commit & Release Flow

### Conventional commits

```
<type>[scope][!]: <description>
```

| Type | Bump | Example |
|------|------|---------|
| `feat` | MINOR | `feat(router): add wildcard route support` |
| `fix` | PATCH | `fix(evaluate): prevent prototype pollution` |
| `perf` | MINOR | `perf(evaluate): cache compiled expressions` |
| `docs`, `chore`, `refactor`, `test`, `style`, `ci` | PATCH | `chore: release v1.11.0` |
| `BREAKING CHANGE:` in body or `!` after type | MAJOR | `feat(router)!: change default hash mode` |

### Branch conventions

- `release/vX.Y.Z` — release branches
- `feat/<name>`, `fix/<name>`, `chore/<desc>`, `docs/<name>`, `test/<name>` — work branches
- Never commit directly to `main` — all repos have protected branches

### Ecosystem versioning

All repos share the **same version**. Never bump individually. Highest bump across all repos wins.

Each repo's `.versionrc.json` is the source of truth for its version locations; `scripts/version.mjs` syncs (`sync`) and verifies (`check`) them. Never edit a version string by hand.

| Repo | Source | Other declared locations | Build |
|------|--------|--------------------------|-------|
| **NoJS** | `package.json` | `package-lock.json` (root + `packages[""]`), `src/index.js` (`version: "x.y.z"`), `docs/llms.txt` ("Latest release" line), `dist/iife/no.js` + `.map`, `dist/compiler/compiler.mjs` (generated) | `node build.js` |
| **NoJS-Elements** | `package.json` | `package-lock.json` (×2), `docs/index.html` + `docs/404.html` (`version: '…'` in `<body state>`), `dist/{cjs,esm,iife}/nojs-elements.js` banner (generated) | `npm run build` |
| **NoJS-LSP** | `package.json` | `package-lock.json` (×2), `docs/index.html` + `docs/404.html` (`version: '…'` in `<body state>`), `docs/getting-started.md` (`nojs-lsp-x.y.z.vsix`) | none |
| **NoJS-Server** | `package.json` | `package-lock.json` (×2), `src/cli/index.ts` (`VERSION`), `scripts/build-integrator.mjs` (`__NOJS_VERSION__`), `README.md` (badge + "pre-release (x.y.z)") | none |
| **NoJS-Skill** | `.claude-plugin/plugin.json` | `nojs/SKILL.md` (frontmatter `metadata.version` + `**Version**` table row) | none |

Version mentions come in three kinds:

1. **Declarations of the current version** — listed in `.versionrc.json` `files`; always synced by `sync`, verified by `check` (exact count per file; a missing location fails with `file:line`).
2. **Historical mentions** (`CHANGELOG.md`, "as of v1.13.0", `.github/reviews/`) — never touched; `scanExclude` keeps them out of the stale scan.
3. **State claims** ("Counts on main at x.y.z") — never changed automatically; files listed in `reviewAllowlist` are reported as `REVIEW`, not as failures.

`check` also scans every tracked file for the previous release (highest `v*` tag below the current version) and fails on any mention outside those lists.

All repos live under `/Users/erick/_projects/_personal/NoJS/`.

### Release steps

Order is strict — never skip or reorder:

1. **Rebase** working branches onto `main` if needed
2. **Investigate** commits since last tag: `git log v<prev>..HEAD --oneline` in each repo
3. **Sync** framework changes to satellite repos — see sync mapping below
4. **Decide** semver bump based on conventional commit analysis
5. **Update** `CHANGELOG.md` in each repo (Keep a Changelog format, commit hash links)
6. **Bump** ALL repos on the release branch with `git release X.Y.Z` — syncs every `.versionrc.json` location, runs the build (Core `node build.js`, Elements `npm run build`), stages them with `CHANGELOG.md` and commits `chore: release vX.Y.Z`. It never tags. (Fallback: `npm run version:sync -- X.Y.Z` / `node scripts/version.mjs sync X.Y.Z`, then commit.)
7. **Verify**: `npm run version:check` (`git release-check`) passes in every repo; LSP `npm run compile`
8. **Push** release branch + **create PR** → main (CI runs `version:check`)
9. **Merge** PR (merge commit, not squash)
10. **Tag** the merge commit: `git tag vX.Y.Z <merge-commit>` — the `reference-transaction` hook runs `version.mjs check --tag vX.Y.Z` on that commit and refuses a mismatching tag
11. **Push** the tag: `git push origin vX.Y.Z` — the `pre-push` hook verifies it again
12. **Publish**: NoJS nothing (CDN-only), Elements nothing (CDN-only), LSP automatic via GitHub Actions, Skill → nothing
13. **Cleanup** delete release branches (local + remote)
14. **Verify** all versions match, tags exist, CDN updates

Hooks and the `release` / `release-check` aliases are installed by `npm install` (`prepare` → `husky && node scripts/version.mjs install`). Core keeps them in `.husky/` (`version.mjs install` adds the `reference-transaction` stub husky does not generate); the other repos use `.githooks/` via `core.hooksPath`.

Pre-publish checks: delete old VSIX before `npx vsce package`.

### CDN deployment

`cdn.no-js.dev` serves `dist/iife/no.js` via jsDelivr. After pushing a version tag, CDN auto-updates via jsDelivr from the GitHub release.

The versioned CDN Worker in `cdn/` replaces this once it is deployed: see `docs/adr/ADR-003-versioned-cdn.md` and `docs/maintainers/cdn-runbook.md`.

### Ecosystem sync mapping

When NoJS framework changes, propagate to satellite repos:

| Framework change | LSP files to update | Skill files to update |
|-----------------|--------------------|-----------------------|
| New/changed directive | `directives.json`, `snippets/nojs.json`, `nojs-custom-data.json` | `references/directives.md`, `SKILL.md` |
| New/changed filter | `filters.json` | `references/filters.md`, `SKILL.md` |
| New/changed validator | `validators.json` | `references/validation.md` |
| New config option | config support | `references/api.md`, `SKILL.md` |
| New API method | — | `references/api.md`, `SKILL.md` |
| New context key (`$something`) | completions | `SKILL.md` |

Sync branches: `chore/sync-<description>`. Validate LSP sync: `npx tsc --noEmit && npx jest --no-coverage`.

## Project structure

```
NoJS/
├── src/                   # Framework source
│   ├── directives/        # Built-in directives (one file per category)
│   ├── index.js           # Public API entry
│   ├── cdn.js             # IIFE entry (auto-init)
│   └── globals.js         # Shared state
├── dist/                  # Build output (iife)
├── docs/                  # Documentation site
│   ├── templates/         # Page templates (.tpl)
│   ├── locales/           # i18n JSON files (en, pt, es, fr, it)
│   ├── assets/            # CSS, images
│   └── dev-server.js      # Local dev server
├── __tests__/             # Jest unit tests
├── e2e/                   # Playwright E2E tests
│   ├── tests/             # Spec files (.spec.ts)
│   └── examples/          # HTML fixtures
├── __benchmarks__/        # Performance benchmarks
├── cdn/                   # Cloudflare Worker behind cdn.no-js.dev (own package.json)
├── .github/
│   ├── specs/             # Feature specifications
│   └── reviews/           # Code/QA review reports
├── build.js               # esbuild config
├── jest.config.js         # Jest config
├── test-server.js         # E2E test server
└── CHANGELOG.md           # Release notes (Keep a Changelog)
```
