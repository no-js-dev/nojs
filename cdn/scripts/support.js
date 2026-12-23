// ═══════════════════════════════════════════════════════════════════════
//  SUPPORT — shared by the scripts that make real HTTP requests
// ═══════════════════════════════════════════════════════════════════════

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TABLE = join(dirname(fileURLToPath(import.meta.url)), "..", "generated", "versions.json");
const HEADERS = { "User-Agent": "nojs-cdn-check/1.0" };

export function readTable() {
  if (!existsSync(TABLE)) throw new Error("generated/versions.json is missing: run `npm run versions` first");
  return JSON.parse(readFileSync(TABLE, "utf8"));
}

export const sha256 = (body) => createHash("sha256").update(body).digest("hex");
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function request(url, { headers, ...options } = {}) {
  return fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
    ...options,
    headers: { ...HEADERS, ...headers },
  });
}

export async function forEachLimited(items, limit, run) {
  const queue = [...items];
  await Promise.all(Array.from({ length: limit }, async () => {
    while (queue.length) await run(queue.shift());
  }));
}
