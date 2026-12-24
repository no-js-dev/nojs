// ═══════════════════════════════════════════════════════════════════════
//  FIXTURE — stands for jsDelivr and for a user's site, on one local port
//
//  The core file is this checkout's own dist/iife/no.js under made-up
//  versions, so the pages run the real framework and need no network.
//
//  node browser/fixture.js <port> <worker origin>
//  Writes generated/browser-versions.json before it starts to listen.
// ═══════════════════════════════════════════════════════════════════════

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PACKAGES, filesOf } from "../src/packages.js";
import { buildPackageTable } from "../scripts/table.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "..", "dist", "iife");
const OUTPUT = join(ROOT, "generated", "browser-versions.json");
const [port, worker] = process.argv.slice(2);

const digest = (algorithm, body, encoding) => createHash(algorithm).update(body).digest(encoding);

const core = {
  "no.js": readFileSync(join(DIST, "no.js")),
  "no.js.map": readFileSync(join(DIST, "no.js.map")),
};
const older = { ...core, "no.js": Buffer.concat([core["no.js"], Buffer.from("\n/* older */\n")]) };
const elements = {
  "nojs-elements.js": Buffer.from('window.elementsLoadedAfterCore = typeof window.NoJS === "object";\n//# sourceMappingURL=nojs-elements.js.map\n'),
  "nojs-elements.js.map": Buffer.from('{"version":3,"sources":[],"mappings":""}'),
};

const RELEASES = {
  nojs: { "1.2.3": core, "1.2.2": older },
  "nojs-elements": { "1.2.3": elements },
};

const files = new Map();
const table = {};
for (const [id, pkg] of Object.entries(PACKAGES)) {
  const releases = Object.entries(RELEASES[id]).map(([version, bodies]) => {
    for (const [file, body] of Object.entries(bodies)) {
      files.set(`/gh/${pkg.repo}@${version}/${pkg.dir}/${file}`, body);
    }
    return {
      tag: `v${version}`,
      files: Object.fromEntries(Object.entries(bodies).map(([file, body]) => [file, digest("sha256", body, "hex")])),
    };
  });
  table[id] = buildPackageTable(releases, filesOf(pkg));
}

const integrity = (body) => `sha384-${digest("sha384", body, "base64")}`;
const page = (scripts) => `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Fixture</title>${scripts}</head>
<body>
  <div state="{ count: 1 }">
    <button on:click="count++">Add</button>
    <output bind="'Count: ' + count"></output>
  </div>
</body>
</html>`;
const script = (path, attributes = "") => `<script src="${worker}${path}"${attributes}></script>`;
const sri = (path, body) => script(path, ` integrity="${integrity(body)}" crossorigin="anonymous"`);

const PAGES = {
  "/snippet": page(script("/")),
  "/snippet-elements": page(script("/") + script("/elements/")),
  "/exact-integrity": page(sri("/1.2.3/no.js", core["no.js"])),
  "/older-integrity": page(sri("/1.2.2/no.js", older["no.js"])),
  "/wrong-integrity": page(sri("/1.2.3/no.js", older["no.js"])),
};

mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, JSON.stringify(table));

createServer((request, response) => {
  const file = files.get(request.url);
  const html = PAGES[request.url];
  if (file) response.end(file);
  else if (html) response.setHeader("Content-Type", "text/html; charset=utf-8").end(html);
  else response.writeHead(request.url === "/ready" ? 200 : 404).end();
}).listen(Number(port), "127.0.0.1");
