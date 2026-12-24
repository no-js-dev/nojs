# ADR-003: Versioned CDN as a Cloudflare Worker

- **Status:** Accepted, not deployed yet
- **Date:** 2026-12-23
- **Tracking:** [#456](https://github.com/no-js-dev/nojs/issues/456)

## Context

`cdn.no-js.dev` is a domain forward: every path answers with a redirect to
jsDelivr at `@main`. Three consequences:

- Users cannot pin a version on our own URL, so they cannot use Subresource
  Integrity (SRI) with it.
- A merge to `main` that changes `dist/` reaches every site without a release.
  ADR-001 assumed that the endpoint serves the latest tagged release.
- Wrong paths look right: `/foo` and `/elements/` both return core.

jsDelivr already stores every tag of this repository, and its files are
byte-identical to the ones in the tags.

## Decision

`cdn.no-js.dev` becomes a Cloudflare Worker (`cdn/`) that proxies the exact
version from jsDelivr. The URL and header contract is in the tracking issue.
This record covers how it is built.

1. **Paths are looked up, not parsed.** A script lists the published `v*` tags
   and writes a table of versions, aliases and file digests. The Worker turns
   the table into a map with every public path. Anything else is a 404, and no
   text from the request becomes part of the origin URL.
2. **Aliases ship with a deploy.** The table is generated in each deploy and
   never committed. Nothing changes between deploys, so an alias moves only
   when a release is deployed. A stable tag without its files stops the build.
3. **Bytes are checked against the git tag.** The table holds the SHA-256 of
   each file. The Worker answers 502 when the origin's body has another digest,
   so an error page, a truncated body or a changed file is neither served nor
   cached.
4. **Two entrypoints, one cache.** The public entrypoint runs on every request
   and is not cached. It calls an internal entrypoint that sits behind
   [Workers Cache](https://developers.cloudflare.com/workers/cache/), keyed by
   digest, package, version and file. Query strings and request headers are
   never part of the key, and all aliases of a version share its entry.
   `cross_version_cache` keeps the entries across deploys.
5. **The root is its own constant.** `CORE_ROOT` in `cdn/src/packages.js` sets
   what `/` and `/no.js` serve, so the root can stay on 1.x when `/latest/`
   moves to 2.x.
6. **Elements is served by the same Worker** as `/{version}/elements.js`, from
   the tags of its own repository. Its bundle names its source map
   `nojs-elements.js.map`, so that name works too.

### Request handling

| Case | Behavior |
|---|---|
| Query string | Ignored |
| Encoded characters, double slashes, other letter case | 404 |
| `.` and `..` segments | Resolved by the URL standard before the lookup, then the same rules |
| `HEAD` | Same status and headers as `GET` |
| `If-None-Match` | 304 without contacting cache or origin; the ETag is the SHA-256 |
| `Range` | Ignored, answers 200 with the full file, as [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110#section-14.2) allows |
| Compression | Left to Cloudflare, by the visitor's `Accept-Encoding` |
| Origin redirect | 502; an exact version never redirects |
| Origin silent for 10 seconds | 502 |
| Any error | `no-store` |

### While jsDelivr is down

Files in Cloudflare's cache keep being served, and browsers revalidate with a
304. A file that is not in the cache answers 502 until jsDelivr is back. There
is no second origin.

## Consequences

- An exact version can be pinned with SRI. SRI on an alias breaks at the next
  release and must not be documented.
- Users stop receiving unreleased `dist/` changes from `main`.
- A release is not on the CDN until the deploy workflow has run. Tags start it
  only while the repository variable `CDN_ENABLED` is `true`. An Elements
  release needs a manual run of the workflow in this repository.
- A published tag must never move. If one did, its digest would no longer match
  jsDelivr and the workflow would stop before deploying.
- Each visit counts as two Worker requests, because Workers Cache bills calls
  between entrypoints. Limits and prices are in the
  [runbook](../maintainers/cdn-runbook.md).
- The docs site keeps its unversioned snippets, as ADR-001 decided.

## Alternatives considered

- **Redirect to jsDelivr.** Cheaper, but users would depend on a second host in
  their Content Security Policy, and the version header would be lost.
- **Store the builds in Cloudflare.** Survives a jsDelivr outage, but adds a
  second copy that can differ from the tag.
- **Workers Cache in front of a single entrypoint.** Half the billed requests,
  but the query string would be part of the cache key.
- **The Cache API.** It has neither tiered caching nor request collapsing, so
  each data center would fetch each file on its own.
- **Read the tags at runtime.** An alias could move without a deploy, and the
  Worker would depend on a second service.
