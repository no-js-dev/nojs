// Fake origin and version table for the offline tests.

import { createHash } from "node:crypto";
import { createGateway } from "../src/gateway.js";
import { createOrigin } from "../src/origin.js";
import { PACKAGES, filesOf } from "../src/packages.js";
import { createRoutes } from "../src/routes.js";
import { buildPackageTable } from "../scripts/table.js";

export const TAGS = {
  nojs: ["v1.9.0", "v1.10.0", "v1.9.1", "v1.12.0", "v1.11.0", "v1.8.0", "v9.0.0-beta.1"],
  "nojs-elements": ["v1.10.0", "v1.11.0"],
};
const WITHOUT_DIST = new Set(["v1.8.0"]);

export const bodyOf = (repo, version, file) => `/* ${repo} ${version} ${file} */`;
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

export const table = Object.fromEntries(Object.entries(PACKAGES).map(([id, pkg]) => {
  const files = filesOf(pkg);
  const releases = TAGS[id].map((tag) => ({
    tag,
    files: WITHOUT_DIST.has(tag)
      ? {}
      : Object.fromEntries(files.map((file) => [file, sha256(bodyOf(pkg.repo, tag.slice(1), file))])),
  }));
  return [id, buildPackageTable(releases, files)];
}));

const ORIGIN_URL = /^https:\/\/cdn\.jsdelivr\.net\/gh\/([\w-]+\/[\w-]+)@([^/]+)\/dist\/iife\/([\w.-]+)$/;

export function createCdn() {
  const calls = [];
  const cdn = {
    calls,
    // Replaced by the tests that need a failing origin.
    answer: (url) => {
      const [, repo, version, file] = ORIGIN_URL.exec(url);
      return new Response(bodyOf(repo, version, file), {
        headers: { "Set-Cookie": "origin=1", "Cache-Control": "max-age=1", "X-Origin": "1" },
      });
    },
  };

  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return cdn.answer(String(url), init);
  };

  const routes = createRoutes(table);
  const handle = createGateway(routes);
  const load = createOrigin(routes);

  // Stands for Workers Cache in front of the Origin entrypoint: keyed by path,
  // stores only what Cache-Control allows.
  const cache = new Map();
  const loadFile = async (key) => {
    if (!cache.has(key)) {
      const response = await load(key, { timeout: cdn.timeout });
      if (/no-store/.test(response.headers.get("Cache-Control"))) return response;
      cache.set(key, response);
    }
    return cache.get(key).clone();
  };

  cdn.cache = cache;
  cdn.get = (path, init) => handle(new Request(`https://cdn.no-js.dev${path}`, init), loadFile);
  return cdn;
}
