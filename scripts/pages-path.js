// Maps a request path to a file the way GitHub Pages does for no-js.dev.
// Shared by docs/dev-server.js, test-server.js and e2e/pages-server.js.
//
//   /faq        → faq, else faq.html, else (faq/ is a folder) 301 to /faq/
//   /faq/       → faq/index.html only
//   no match    → 404.html with status 404
//
// `<name>.html` wins over a `<name>/` folder, so docs/docs.html answers /docs
// next to the docs/docs/ folder.

const fs = require('fs');
const path = require('path');

// The real path of `target`, or null when it does not exist, cannot be read or
// is a symbolic link that leaves `root`. Any file system error counts as "no
// match": a request must never bring the server down.
function realPathInside(root, target) {
  try {
    const base = fs.realpathSync(root);
    const real = fs.realpathSync(target);
    if (real !== base && !real.startsWith(base + path.sep)) return null;
    fs.accessSync(real, fs.constants.R_OK);
    return real;
  } catch {
    return null;
  }
}

function isFile(root, target) {
  const real = realPathInside(root, target);
  try {
    return real !== null && fs.statSync(real).isFile();
  } catch {
    return false;
  }
}

function isDirectory(root, target) {
  const real = realPathInside(root, target);
  try {
    return real !== null && fs.statSync(real).isDirectory();
  } catch {
    return false;
  }
}

// Decodes a request path once. { status: 400 } for malformed encoding,
// { status: 403 } when a segment starts with a dot (dotfiles, "." and "..").
function decodePath(urlPath) {
  let pathname;
  try {
    pathname = decodeURIComponent(urlPath);
  } catch {
    return { status: 400 };
  }
  if (pathname.includes('\0')) return { status: 400 };
  if (/(^|[\\/])\./.test(pathname)) return { status: 403 };
  return { pathname };
}

// Returns { status, file }, or { status: 301, location } for a folder.
// `file` is null when nothing can be served, not even a 404.html.
function resolvePagesPath(root, urlPath) {
  const { status, pathname } = decodePath(urlPath);
  if (status) return { status, file: null };

  const base = path.resolve(root);
  const target = path.join(base, pathname);

  if (pathname.endsWith('/')) {
    const index = path.join(target, 'index.html');
    if (isFile(base, index)) return { status: 200, file: index };
  } else {
    if (isFile(base, target)) return { status: 200, file: target };
    if (isFile(base, target + '.html')) return { status: 200, file: target + '.html' };
    if (isDirectory(base, target)) {
      // Built from the resolved folder, so it can never name another host
      const segments = path.relative(base, target).split(path.sep).filter(Boolean);
      return { status: 301, location: '/' + segments.map((s) => encodeURIComponent(s) + '/').join('') };
    }
  }

  const notFound = path.join(base, '404.html');
  return { status: 404, file: isFile(base, notFound) ? notFound : null };
}

module.exports = { decodePath, isFile, resolvePagesPath };
