#!/usr/bin/env node
// ═══════════════════════════════════════════════════════════════════════
//  VERIFY-ORIGIN — jsDelivr has every file of the table, with the tag's bytes
//
//  A new tag takes a moment to reach jsDelivr, so a missing file is asked for
//  again until the time limit. Different bytes fail at once.
//
//  node scripts/verify-origin.js [--wait <seconds>]
// ═══════════════════════════════════════════════════════════════════════

import { parseArgs } from "node:util";
import { JSDELIVR } from "../src/origin.js";
import { createRoutes } from "../src/routes.js";
import { forEachLimited, readTable, request, sha256, sleep } from "./support.js";

const RETRY_MS = 15_000;
const { values } = parseArgs({ options: { wait: { type: "string", default: "0" } } });
const deadline = Date.now() + Number(values.wait) * 1000;
const targets = [...createRoutes(readTable()).keys.values()];
const errors = [];

async function probe(url) {
  try {
    const response = await request(url);
    if (response.status === 200) return { body: Buffer.from(await response.arrayBuffer()) };
    await response.body?.cancel();
    return { problem: `answered ${response.status}` };
  } catch (error) {
    return { problem: `did not answer (${error.message})` };
  }
}

await forEachLimited(targets, 6, async (target) => {
  const url = JSDELIVR + target.originPath;
  let result = await probe(url);
  while (result.problem && Date.now() + RETRY_MS <= deadline) {
    process.stdout.write(`cdn: waiting for ${url}: ${result.problem}\n`);
    await sleep(RETRY_MS);
    result = await probe(url);
  }
  if (result.problem) errors.push(`${url} ${result.problem}`);
  else if (sha256(result.body) !== target.sha256) errors.push(`${url} differs from the file in the git tag`);
});

for (const error of errors) process.stderr.write(`cdn: ERROR ${error}\n`);
process.stdout.write(`cdn: ${targets.length - errors.length}/${targets.length} files on jsDelivr match their git tag\n`);
process.exit(errors.length ? 1 : 0);
