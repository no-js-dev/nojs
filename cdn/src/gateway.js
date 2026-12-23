// ═══════════════════════════════════════════════════════════════════════
//  GATEWAY — public HTTP contract of the CDN
//
//  Runs on every request and is never cached itself. It turns a public path
//  into one exact file and builds the response headers from scratch: no
//  request header is forwarded and no origin header is copied.
// ═══════════════════════════════════════════════════════════════════════

import { discard } from "./discard.js";

const IMMUTABLE = "public, max-age=31536000, immutable";
const MOVING = "public, max-age=300";

const contentType = (file) =>
  file.endsWith(".map") ? "application/json; charset=utf-8" : "application/javascript; charset=utf-8";

const COMMON_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "X-Content-Type-Options": "nosniff",
};

function errorResponse(request, status, message, headers) {
  return new Response(request.method === "HEAD" ? null : `${message}\n`, {
    status,
    headers: {
      ...COMMON_HEADERS,
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    },
  });
}

// Weak comparison (RFC 9110 §8.8.3.2): the edge marks the ETag as weak when it
// compresses the body, and browsers send it back that way.
function matchesEtag(header, etag) {
  if (!header) return false;
  return header.split(",").some((value) => {
    const candidate = value.trim();
    return candidate === "*" || candidate.replace(/^W\//, "") === etag;
  });
}

export function createGateway(routes) {
  // loadFile(key) answers with the verified file, or with a 404 / 502.
  return async function handle(request, loadFile) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return errorResponse(request, 405, "Method not allowed", { Allow: "GET, HEAD" });
    }

    const target = routes.paths.get(new URL(request.url).pathname);
    if (!target) return errorResponse(request, 404, "Not found: unknown version or file");

    const etag = `"${target.sha256}"`;
    const headers = {
      ...COMMON_HEADERS,
      "Access-Control-Expose-Headers": "X-NoJS-Version",
      "Cache-Control": target.exact ? IMMUTABLE : MOVING,
      "Content-Type": contentType(target.file),
      ETag: etag,
      Vary: "Accept-Encoding",
      "X-NoJS-Version": target.version,
    };

    // The digest identifies the bytes, so this needs neither cache nor origin.
    if (matchesEtag(request.headers.get("If-None-Match"), etag)) {
      return new Response(null, { status: 304, headers });
    }

    let file;
    try {
      file = await loadFile(target.key);
    } catch (error) {
      console.error("cdn: loading the file failed", target.key, String(error));
      return errorResponse(request, 502, "Bad gateway: the origin did not answer");
    }
    if (file.status !== 200) {
      discard(file);
      return file.status === 404
        ? errorResponse(request, 404, "Not found: the origin does not have this file")
        : errorResponse(request, 502, "Bad gateway: the origin did not answer correctly");
    }
    if (request.method === "HEAD") {
      discard(file);
      return new Response(null, { headers });
    }
    return new Response(file.body, { headers });
  };
}
