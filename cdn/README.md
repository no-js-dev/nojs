# CDN Worker

Cloudflare Worker behind `cdn.no-js.dev`. It serves the files that jsDelivr has
for each git tag, under short versioned URLs. The design is in
[ADR-003](../docs/adr/ADR-003-versioned-cdn.md), deploy and rollback in the
[runbook](../docs/maintainers/cdn-runbook.md).

It is not part of the framework package and has its own `package.json`. Wrangler
is its only dependency and needs Node.js 22.19 or newer.

| Command | Where | What it needs |
|---|---|---|
| `npm test` | repository root | Nothing; the Worker's unit tests run with the others, offline |
| `npm run versions` | `cdn/` | GitHub; writes `generated/versions.json` from the tags |
| `npm run test:browser` | `cdn/` | `npm ci` here and in the root, Playwright browsers |
| `npm run test:origin` | `cdn/` | `npm run versions`, jsDelivr |
| `npm run test:live -- <URL>` | `cdn/` | `npm run versions`, a running Worker |
| `npm run dev` | `cdn/` | `npm ci`, `npm run versions`, jsDelivr |

`npm run deploy` is for the release workflow.

```text
src/packages.js     packages, public names, root targets
src/routes.js       version table → map of every public path
src/gateway.js      status codes and headers
src/origin.js       jsDelivr, digest check
src/index.js        entrypoints
scripts/            version table, network checks
__tests__/          offline unit tests
browser/            real browsers against the local Worker
```
