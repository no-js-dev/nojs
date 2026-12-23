// ═══════════════════════════════════════════════════════════════════════
//  ROUTES — every public path, listed up front from the version table
//
//  A request path is only ever looked up, never parsed: a path that is not
//  in the map is a 404, and nothing the client sends reaches the origin URL.
// ═══════════════════════════════════════════════════════════════════════

import { PACKAGES } from "./packages.js";

function createTarget(id, table, version, file, exact) {
  const sha256 = table[id].versions[version][file];
  return {
    version,
    file,
    exact,
    sha256,
    // The digest leads the internal path, so it is part of the cache key.
    key: `/${sha256}/${id}/${version}/${file}`,
    originPath: `/gh/${PACKAGES[id].repo}@${version}/${PACKAGES[id].dir}/${file}`,
  };
}

export function createRoutes(table) {
  const paths = new Map();
  const keys = new Map();

  const add = (path, target) => {
    paths.set(path, target);
    keys.set(target.key, target);
  };

  for (const [id, pkg] of Object.entries(PACKAGES)) {
    const { versions, aliases } = table[id];
    const root = aliases[pkg.root];
    if (!root) throw new Error(`${id}: root target "${pkg.root}" is not an alias of the version table`);

    for (const [name, file] of Object.entries(pkg.names)) {
      for (const version of Object.keys(versions)) {
        add(`/${version}/${name}`, createTarget(id, table, version, file, true));
      }
      for (const [alias, version] of Object.entries(aliases)) {
        add(`/${alias}/${name}`, createTarget(id, table, version, file, false));
      }
      add(`/${name}`, createTarget(id, table, root, file, false));
    }
    for (const [path, file] of Object.entries(pkg.rootPaths)) {
      add(path, createTarget(id, table, root, file, false));
    }
  }

  return { paths, keys };
}
