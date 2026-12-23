// ═══════════════════════════════════════════════════════════════════════
//  ORIGIN — one exact file from jsDelivr, checked against the git tag
//
//  Workers Cache sits in front of this step, keyed by an internal path that
//  starts with the file's SHA-256. Only a complete body with that digest is
//  answered as cacheable, so an error page, a truncated body or a changed
//  file never enters the cache.
// ═══════════════════════════════════════════════════════════════════════

import { discard } from "./discard.js";

export const JSDELIVR = "https://cdn.jsdelivr.net";
const TIMEOUT_MS = 10_000;

const failure = (status) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

const toHex = (buffer) =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");

export function createOrigin(routes) {
  return async function load(key, { base = JSDELIVR, timeout = TIMEOUT_MS } = {}) {
    const target = routes.keys.get(key);
    if (!target) return failure(404);

    const url = base + target.originPath;
    let response;
    let body;
    try {
      // The exact version never redirects; following one would leave the origin.
      response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(timeout) });
      if (response.status !== 200) {
        discard(response);
        console.error("cdn: origin answered", response.status, url);
        return failure(response.status === 404 ? 404 : 502);
      }
      body = await response.arrayBuffer();
    } catch (error) {
      console.error("cdn: origin did not answer", url, String(error));
      return failure(502);
    }

    const digest = toHex(await crypto.subtle.digest("SHA-256", body));
    if (digest !== target.sha256) {
      console.error("cdn: origin bytes differ from the git tag", url, digest);
      return failure(502);
    }
    return new Response(body, {
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Type": "application/octet-stream",
      },
    });
  };
}
