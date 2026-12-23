#!/usr/bin/env node
// ═══════════════════════════════════════════════════════════════════════
//  CHECK-LIVE — a deployed (or local) Worker answers as the table says
//
//  Asks for the headers of every public path, for the full body of the
//  newest files, and for the error cases.
//
//  node scripts/check-live.js <base URL> [--wait <seconds>]
//    --wait   time for the new version to reach the edge before checking
// ═══════════════════════════════════════════════════════════════════════

import { parseArgs } from "node:util";
import { createRoutes } from "../src/routes.js";
import { forEachLimited, readTable, request, sha256, sleep } from "./support.js";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { wait: { type: "string", default: "0" } },
});
if (positionals.length !== 1) {
  process.stderr.write("usage: node scripts/check-live.js <base URL> [--wait <seconds>]\n");
  process.exit(1);
}

const base = new URL(positionals[0]).origin;
const table = readTable();
const { paths } = createRoutes(table);
const newest = new Set(Object.values(table).map(({ aliases }) => aliases.latest));
const errors = [];
let checks = 0;

function expect(what, actual, expected) {
  checks++;
  if (actual !== expected) errors.push(`${what}: got ${actual}, expected ${expected}`);
}

function expectFile(label, response, target) {
  expect(`${label} status`, response.status, 200);
  expect(`${label} X-NoJS-Version`, response.headers.get("X-NoJS-Version"), target.version);
  expect(`${label} Cache-Control`, response.headers.get("Cache-Control"),
    target.exact ? "public, max-age=31536000, immutable" : "public, max-age=300");
  expect(`${label} Content-Type`, response.headers.get("Content-Type"),
    target.file.endsWith(".map") ? "application/json; charset=utf-8" : "application/javascript; charset=utf-8");
  expect(`${label} Access-Control-Allow-Origin`, response.headers.get("Access-Control-Allow-Origin"), "*");
  expect(`${label} Cross-Origin-Resource-Policy`, response.headers.get("Cross-Origin-Resource-Policy"), "cross-origin");
  expect(`${label} X-Content-Type-Options`, response.headers.get("X-Content-Type-Options"), "nosniff");
}

async function expectError(path, status, options) {
  const response = await request(base + path, options);
  await response.body?.cancel();
  const label = `${options?.method ?? "GET"} ${path}`;
  expect(`${label} status`, response.status, status);
  expect(`${label} Cache-Control`, response.headers.get("Cache-Control"), "no-store");
}

const deadline = Date.now() + Number(values.wait) * 1000;
const latest = table.nojs.aliases.latest;
for (;;) {
  const response = await request(`${base}/latest/no.js`, { method: "HEAD" }).catch(() => null);
  if (response?.headers.get("X-NoJS-Version") === latest || Date.now() + 5000 > deadline) break;
  await sleep(5000);
}

await forEachLimited(paths, 6, async ([path, target]) => {
  try {
    expectFile(`HEAD ${path}`, await request(base + path, { method: "HEAD" }), target);
    if (!newest.has(target.version)) return;
    const response = await request(base + path);
    expectFile(`GET ${path}`, response, target);
    expect(`GET ${path} SHA-256`, sha256(Buffer.from(await response.arrayBuffer())), target.sha256);
  } catch (error) {
    errors.push(`${path}: ${error.message}`);
  }
});

const exact = `/${latest}/no.js`;
const query = await request(`${base}${exact}?cache=bust`);
expect(`GET ${exact}?cache=bust SHA-256`, sha256(Buffer.from(await query.arrayBuffer())), paths.get(exact).sha256);
const revalidated = await request(base + exact, { headers: { "If-None-Match": `"${paths.get(exact).sha256}"` } });
expect(`GET ${exact} with If-None-Match status`, revalidated.status, 304);
await expectError("/0.0.0/no.js", 404);
await expectError("/1.8.0/no.js", 404);
await expectError(`/${latest}/other.js`, 404);
await expectError(exact, 405, { method: "POST" });

for (const error of errors) process.stderr.write(`cdn: ERROR ${error}\n`);
process.stdout.write(`cdn: ${base}: ${checks} checks, ${errors.length} failed, latest ${latest}\n`);
process.exitCode = errors.length ? 1 : 0;
