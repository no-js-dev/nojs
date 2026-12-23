// ═══════════════════════════════════════════════════════════════════════
//  PACKAGES — what the CDN serves and under which names (ADR-003)
// ═══════════════════════════════════════════════════════════════════════

// What the unversioned URLs serve. Any alias of the generated table works
// ("latest", "1", "1.23"), so the root can stay on 1.x after 2.0 ships
// while /latest/ moves on.
export const CORE_ROOT = "latest";

// repo       GitHub repository; its v* tags are the only source of versions
// dir        directory of the files inside a tag
// names      public name under /{version}/ and / → file in `dir`
// rootPaths  extra unversioned paths → file in `dir`
export const PACKAGES = {
  nojs: {
    repo: "no-js-dev/nojs",
    dir: "dist/iife",
    root: CORE_ROOT,
    names: {
      "no.js": "no.js",
      "no.js.map": "no.js.map",
    },
    rootPaths: {
      "/": "no.js",
    },
  },
};

export const filesOf = (pkg) => [...new Set(Object.values(pkg.names))];
