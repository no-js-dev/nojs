// ═══════════════════════════════════════════════════════════════════════
//  PACKAGES — what the CDN serves and under which names (ADR-003)
// ═══════════════════════════════════════════════════════════════════════

// What the unversioned URLs serve. Any alias of the generated table works
// ("latest", "1", "1.23"), so the root can stay on 1.x after 2.0 ships
// while /latest/ moves on.
export const CORE_ROOT = "latest";
export const ELEMENTS_ROOT = "latest";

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
  "nojs-elements": {
    repo: "no-js-dev/nojs-elements",
    dir: "dist/iife",
    root: ELEMENTS_ROOT,
    names: {
      "elements.js": "nojs-elements.js",
      "elements.js.map": "nojs-elements.js.map",
      // The bundle ends in "sourceMappingURL=nojs-elements.js.map", which
      // browsers resolve against the script URL.
      "nojs-elements.js.map": "nojs-elements.js.map",
    },
    rootPaths: {
      "/elements": "nojs-elements.js",
      "/elements/": "nojs-elements.js",
      "/elements/nojs-elements.js.map": "nojs-elements.js.map",
    },
  },
};

export const filesOf = (pkg) => [...new Set(Object.values(pkg.names))];
