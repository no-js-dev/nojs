import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.CDN_PORT || 5600);
const WORKER = `http://127.0.0.1:${PORT}`;
const FIXTURE = `http://127.0.0.1:${PORT + 1}`;

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.js",
  forbidOnly: !!process.env.CI,
  workers: 1,
  reporter: "list",
  outputDir: join(tmpdir(), "nojs-cdn-browser"),
  use: { baseURL: FIXTURE },
  metadata: { worker: WORKER },
  projects: ["chromium", "firefox", "webkit"].map((name) => ({ name, use: { browserName: name } })),
  // Started in order: the Worker needs the version table the fixture writes.
  webServer: [
    {
      command: `node browser/fixture.js ${PORT + 1} ${WORKER}`,
      url: `${FIXTURE}/ready`,
      cwd: ROOT,
      reuseExistingServer: false,
    },
    {
      command: "node node_modules/wrangler/bin/wrangler.js dev --config browser/wrangler.jsonc --ip 127.0.0.1"
        + ` --port ${PORT} --inspector-port ${PORT + 2}`
        + ` --var ORIGIN_BASE:${FIXTURE} --show-interactive-dev-session=false`,
      url: `${WORKER}/no.js`,
      cwd: ROOT,
      reuseExistingServer: false,
      env: { WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" },
    },
  ],
});
