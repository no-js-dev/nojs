#!/usr/bin/env node
// ═══════════════════════════════════════════════════════════════════════
//  BUILD-VERSIONS — writes generated/versions.json from the real git tags
//
//  Reads the tags of the published repositories, not of the local checkout,
//  which can hold tags that were never pushed. Records the SHA-256 of every
//  served file as it is in its tag.
//
//  node scripts/build-versions.js [--require vX.Y.Z]
//    --require   fail unless this core tag is in the table; empty is ignored
// ═══════════════════════════════════════════════════════════════════════

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { PACKAGES, filesOf } from "../src/packages.js";
import { buildPackageTable, parseTag } from "./table.js";

const OUTPUT = join(dirname(fileURLToPath(import.meta.url)), "..", "generated", "versions.json");

function git(cwd, args, input) {
  const result = spawnSync("git", args, { cwd, input, maxBuffer: 256 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr || result.error}`);
  return result.stdout;
}

// Fetches the tags without file contents, then only the blobs that are served.
function readReleases(pkg) {
  const repo = mkdtempSync(join(tmpdir(), "nojs-cdn-"));
  try {
    git(repo, ["init", "--quiet", "--bare"]);
    git(repo, ["remote", "add", "origin", `https://github.com/${pkg.repo}.git`]);
    git(repo, ["config", "remote.origin.promisor", "true"]);
    git(repo, ["config", "remote.origin.partialclonefilter", "blob:none"]);
    git(repo, ["fetch", "--quiet", "--depth=1", "--filter=blob:none", "origin", "+refs/tags/v*:refs/tags/v*"]);

    const files = filesOf(pkg);
    const releases = git(repo, ["tag", "--list", "v*"]).toString().split("\n").filter(parseTag).map((tag) => {
      const blobs = {};
      const tree = git(repo, ["ls-tree", `${tag}^{commit}`, "--", ...files.map((file) => `${pkg.dir}/${file}`)]);
      for (const line of tree.toString().split("\n").filter(Boolean)) {
        const [info, path] = line.split("\t");
        blobs[path.slice(pkg.dir.length + 1)] = info.split(" ")[2];
      }
      return { tag, blobs };
    });

    const ids = [...new Set(releases.flatMap(({ blobs }) => Object.values(blobs)))];
    git(repo, ["-c", "fetch.negotiationAlgorithm=noop", "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--filter=blob:none", "--stdin", "origin"], ids.join("\n"));

    const digest = (id) => createHash("sha256").update(git(repo, ["cat-file", "blob", id])).digest("hex");
    return releases.map(({ tag, blobs }) => ({
      tag,
      files: Object.fromEntries(Object.entries(blobs).map(([file, id]) => [file, digest(id)])),
    }));
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

const { values } = parseArgs({ options: { require: { type: "string" } } });
const table = {};
for (const [id, pkg] of Object.entries(PACKAGES)) {
  table[id] = buildPackageTable(readReleases(pkg), filesOf(pkg));
  const { versions, aliases } = table[id];
  process.stdout.write(`cdn: ${id}: ${Object.keys(versions).length} versions, latest ${aliases.latest}\n`);
}
if (values.require && !table.nojs.versions[values.require.replace(/^v/, "")]) {
  process.stderr.write(`cdn: ${values.require} is not a servable tag of ${PACKAGES.nojs.repo}\n`);
  process.exit(1);
}
mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, `${JSON.stringify(table, null, 2)}\n`);
