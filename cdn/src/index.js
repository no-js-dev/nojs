// ═══════════════════════════════════════════════════════════════════════
//  WORKER — cdn.no-js.dev (ADR-003)
//
//  default  gateway, runs on every request          (cache off)
//  Origin   verified files from jsDelivr            (Workers Cache on)
// ═══════════════════════════════════════════════════════════════════════

import { WorkerEntrypoint } from "cloudflare:workers";
import table from "cdn-versions";
import { createGateway } from "./gateway.js";
import { createOrigin } from "./origin.js";
import { createRoutes } from "./routes.js";

const routes = createRoutes(table);
const handle = createGateway(routes);
const load = createOrigin(routes);

export class Origin extends WorkerEntrypoint {
  fetch(request) {
    // ORIGIN_BASE is set only by the local browser tests.
    return load(new URL(request.url).pathname, { base: this.env.ORIGIN_BASE });
  }
}

export default {
  fetch(request, env, ctx) {
    return handle(request, (key) => ctx.exports.Origin.fetch(`https://origin.internal${key}`));
  },
};
