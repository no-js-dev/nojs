/**
 * @jest-environment node
 */
import { createRoutes } from "../src/routes.js";
import { bodyOf, createCdn, table } from "./support.js";

const IMMUTABLE = "public, max-age=31536000, immutable";
const MOVING = "public, max-age=300";
const CORE = "no-js-dev/nojs";
const ELEMENTS = "no-js-dev/nojs-elements";
const JS = "application/javascript; charset=utf-8";
const JSON_TYPE = "application/json; charset=utf-8";

const realFetch = globalThis.fetch;
let cdn;
let errorLog;

beforeEach(() => {
  cdn = createCdn();
  errorLog = jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  errorLog.mockRestore();
  globalThis.fetch = realFetch;
});

async function expectError(response, status) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
  expect(response.headers.get("X-NoJS-Version")).toBeNull();
  expect(response.headers.get("ETag")).toBeNull();
}

describe("cdn worker: URLs", () => {
  test.each([
    ["/1.12.0/no.js", CORE, "1.12.0", "no.js", IMMUTABLE],
    ["/1.12.0/no.js.map", CORE, "1.12.0", "no.js.map", IMMUTABLE],
    ["/1.9.0/no.js", CORE, "1.9.0", "no.js", IMMUTABLE],
    ["/9.0.0-beta.1/no.js", CORE, "9.0.0-beta.1", "no.js", IMMUTABLE],
    ["/1.9/no.js", CORE, "1.9.1", "no.js", MOVING],
    ["/1.9/no.js.map", CORE, "1.9.1", "no.js.map", MOVING],
    ["/1/no.js", CORE, "1.12.0", "no.js", MOVING],
    ["/1/no.js.map", CORE, "1.12.0", "no.js.map", MOVING],
    ["/latest/no.js", CORE, "1.12.0", "no.js", MOVING],
    ["/latest/no.js.map", CORE, "1.12.0", "no.js.map", MOVING],
    ["/no.js", CORE, "1.12.0", "no.js", MOVING],
    ["/no.js.map", CORE, "1.12.0", "no.js.map", MOVING],
    ["/", CORE, "1.12.0", "no.js", MOVING],
    ["/1.10.0/elements.js", ELEMENTS, "1.10.0", "nojs-elements.js", IMMUTABLE],
    ["/1.10.0/elements.js.map", ELEMENTS, "1.10.0", "nojs-elements.js.map", IMMUTABLE],
    ["/1.10.0/nojs-elements.js.map", ELEMENTS, "1.10.0", "nojs-elements.js.map", IMMUTABLE],
    ["/1.10/elements.js", ELEMENTS, "1.10.0", "nojs-elements.js", MOVING],
    ["/1/elements.js", ELEMENTS, "1.11.0", "nojs-elements.js", MOVING],
    ["/latest/elements.js", ELEMENTS, "1.11.0", "nojs-elements.js", MOVING],
    ["/latest/nojs-elements.js.map", ELEMENTS, "1.11.0", "nojs-elements.js.map", MOVING],
    ["/elements.js", ELEMENTS, "1.11.0", "nojs-elements.js", MOVING],
    ["/elements", ELEMENTS, "1.11.0", "nojs-elements.js", MOVING],
    ["/nojs-elements.js.map", ELEMENTS, "1.11.0", "nojs-elements.js.map", MOVING],
    ["/elements/", ELEMENTS, "1.11.0", "nojs-elements.js", MOVING],
    ["/elements/nojs-elements.js.map", ELEMENTS, "1.11.0", "nojs-elements.js.map", MOVING],
  ])("%s", async (path, repo, version, file, cacheControl) => {
    const response = await cdn.get(path);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(bodyOf(repo, version, file));
    expect(cdn.calls.map(({ url }) => url)).toEqual([
      `https://cdn.jsdelivr.net/gh/${repo}@${version}/dist/iife/${file}`,
    ]);
    expect(Object.fromEntries(response.headers)).toEqual({
      "access-control-allow-origin": "*",
      "access-control-expose-headers": "X-NoJS-Version",
      "cache-control": cacheControl,
      "content-type": file.endsWith(".map") ? JSON_TYPE : JS,
      "cross-origin-resource-policy": "cross-origin",
      etag: expect.stringMatching(/^"[0-9a-f]{64}"$/),
      vary: "Accept-Encoding",
      "x-content-type-options": "nosniff",
      "x-nojs-version": version,
    });
  });

  test("immutable is sent on exact versions only", () => {
    for (const [path, target] of createRoutes(table).paths) {
      expect([path, target.exact]).toEqual([path, path.startsWith(`/${target.version}/`)]);
    }
  });

  test("the root target is separate from latest", async () => {
    const other = structuredClone(table);
    other.nojs.versions["9.0.0"] = other.nojs.versions["1.12.0"];
    other.nojs.aliases.latest = "9.0.0";
    jest.resetModules();
    jest.doMock("../src/packages.js", () => {
      const actual = jest.requireActual("../src/packages.js");
      return { ...actual, PACKAGES: { ...actual.PACKAGES, nojs: { ...actual.PACKAGES.nojs, root: "1" } } };
    });
    const { paths } = require("../src/routes.js").createRoutes(other);
    jest.dontMock("../src/packages.js");
    expect(paths.get("/").version).toBe("1.12.0");
    expect(paths.get("/no.js").version).toBe("1.12.0");
    expect(paths.get("/latest/no.js").version).toBe("9.0.0");
  });

  test("a root target that is not an alias stops the Worker from starting", () => {
    const other = structuredClone(table);
    delete other.nojs.aliases.latest;
    expect(() => createRoutes(other)).toThrow('root target "latest"');
  });

  test.each([
    "/1.13.2/no.js", "/9.9.9/no.js", "/1.8.0/no.js", "/1.8/no.js", "/3/no.js", "/9/no.js", "/9.0.0/no.js",
    "/1.12.0/other.js", "/1.12.0/", "/1.12.0", "/1.12.0/no.js/", "/1.12.0/no.js.map.map", "/foo", "/foo/no.js",
    "/main/no.js", "/v1.12.0/no.js", "/01.12.0/no.js", "/1.19.0.0/no.js", "/1.x/no.js", "/^1/no.js",
    "/Latest/no.js", "/NO.JS", "/../etc/passwd", "/1.12.0/../other.js", "/1.12.0/%2e%2e/other.js",
    "/1.12.0/..%2fno.js", "/1.12.0%2Fno.js", "/1.12.0/no%2Ejs", "/1.12.0/no.js%00", "/1.12.0/no.js%3Fx", "/1.12.0/no.js;x",
    "//1.12.0/no.js", "/1.12.0//no.js", "/@main/dist/iife/no.js", "/1.12.0@main/no.js",
    "/constructor/no.js", "/__proto__/no.js", "/toString", "/hasOwnProperty/elements.js",
    "/1.9.0/elements.js", "/1.12.0/elements.js", "/elements/no.js", "/elements/1.10.0", "/1.10.0/nojs-elements.js",
  ])("%s is a 404 that never reaches the origin", async (path) => {
    await expectError(await cdn.get(path), 404);
    expect(cdn.calls).toEqual([]);
  });

  test("dot segments resolve inside the public paths", async () => {
    const response = await cdn.get("/foo/../../1.9.0/%2e%2e/1.9.1/no.js");
    expect(response.headers.get("X-NoJS-Version")).toBe("1.9.1");
  });
});

describe("cdn worker: requests", () => {
  test("query strings and aliases share one cache entry", async () => {
    for (const path of ["/1.12.0/no.js", "/1.12.0/no.js?v=1", "/latest/no.js?a&b", "/1/no.js", "/?x=/1.9.0/no.js"]) {
      expect(await (await cdn.get(path)).text()).toBe(bodyOf(CORE, "1.12.0", "no.js"));
    }
    expect(cdn.calls).toHaveLength(1);
    expect(cdn.cache.size).toBe(1);
  });

  test("no request header reaches the origin or changes the answer", async () => {
    const plain = await cdn.get("/1.9.0/no.js");
    const other = createCdn();
    const response = await other.get("/1.9.0/no.js", {
      headers: {
        Authorization: "Bearer x",
        Origin: "https://evil.example",
        Range: "bytes=0-3",
        "X-Forwarded-Host": "evil.example",
        "X-HTTP-Method-Override": "DELETE",
        "X-Original-URL": "/1.12.0/no.js",
        "X-Rewrite-URL": "/1.12.0/no.js",
      },
    });
    expect(response.status).toBe(200);
    expect([...response.headers]).toEqual([...plain.headers]);
    expect(await response.text()).toBe(bodyOf(CORE, "1.9.0", "no.js"));
    expect(other.calls[0].init.headers).toBeUndefined();
  });

  test("HEAD answers like GET without a body", async () => {
    const get = await cdn.get("/1.12.0/no.js");
    const head = await cdn.get("/1.12.0/no.js", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect([...head.headers]).toEqual([...get.headers]);
    expect(head.body).toBeNull();

    const missing = await cdn.get("/9.9.9/no.js", { method: "HEAD" });
    await expectError(missing, 404);
    expect(missing.body).toBeNull();
  });

  test.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])("%s is refused", async (method) => {
    const response = await cdn.get("/1.12.0/no.js", { method });
    await expectError(response, 405);
    expect(response.headers.get("Allow")).toBe("GET, HEAD");
    expect(cdn.calls).toEqual([]);
  });

  test("If-None-Match gets a 304 without touching the origin", async () => {
    const etag = `"${table.nojs.versions["1.12.0"]["no.js"]}"`;
    for (const value of [etag, `W/${etag}`, `"other", W/${etag}`, "*"]) {
      const response = await cdn.get("/latest/no.js", { headers: { "If-None-Match": value } });
      expect(response.status).toBe(304);
      expect(response.body).toBeNull();
      expect(response.headers.get("ETag")).toBe(etag);
      expect(response.headers.get("Cache-Control")).toBe(MOVING);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    }
    expect(cdn.calls).toEqual([]);

    const old = `"${table.nojs.versions["1.11.0"]["no.js"]}"`;
    expect((await cdn.get("/latest/no.js", { headers: { "If-None-Match": old } })).status).toBe(200);
  });
});

describe("cdn worker: origin failures", () => {
  const good = bodyOf(CORE, "1.12.0", "no.js");

  test.each([
    ["404", () => new Response("missing", { status: 404 }), 404],
    ["403", () => new Response("no", { status: 403 }), 502],
    ["429", () => new Response("slow down", { status: 429 }), 502],
    ["500", () => new Response("oops", { status: 500 }), 502],
    ["503", () => new Response("busy", { status: 503 }), 502],
    ["a redirect", () => new Response(null, { status: 302, headers: { Location: "https://evil.example/" } }), 502],
    ["a partial 206", () => new Response(good, { status: 206 }), 502],
    ["an error page with status 200", () => new Response("<h1>Error</h1>"), 502],
    ["a truncated body", () => new Response(good.slice(0, -1)), 502],
    ["an empty body", () => new Response(""), 502],
    ["other bytes of the same length", () => new Response(good.replace("nojs", "evil")), 502],
    ["no answer", () => Promise.reject(new TypeError("network down")), 502],
    ["a body that breaks", () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode("half")); controller.error(new Error("reset")); },
    })), 502],
  ])("%s is reported, never cached, and forgotten when the origin recovers", async (_, answer, status) => {
    const { answer: healthy } = cdn;
    cdn.answer = answer;
    await expectError(await cdn.get("/1.12.0/no.js"), status);
    await expectError(await cdn.get("/latest/no.js", { method: "HEAD" }), status);
    expect(cdn.cache.size).toBe(0);
    expect(cdn.calls[0].init.redirect).toBe("manual");

    cdn.answer = healthy;
    const response = await cdn.get("/1.12.0/no.js");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(good);
  });

  test("an origin that hangs is a 502 after the time limit", async () => {
    cdn.timeout = 20;
    cdn.answer = (_, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
    });
    await expectError(await cdn.get("/1.12.0/no.js"), 502);
  });

  test("a failure inside the cached entrypoint is a 502", async () => {
    const { createGateway } = require("../src/gateway.js");
    const handle = createGateway(createRoutes(table));
    const failing = () => Promise.reject(new Error("internal"));
    await expectError(await handle(new Request("https://cdn.no-js.dev/"), failing), 502);
  });

  test("cached files keep being served while the origin is down", async () => {
    await cdn.get("/1.12.0/no.js");
    cdn.answer = () => Promise.reject(new TypeError("network down"));
    for (const path of ["/1.12.0/no.js", "/latest/no.js", "/"]) {
      expect((await cdn.get(path)).status).toBe(200);
    }
    await expectError(await cdn.get("/1.11.0/no.js"), 502);
  });
});
