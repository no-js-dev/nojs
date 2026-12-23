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

function isFile(p) {
  return fs.statSync(p, { throwIfNoEntry: false })?.isFile() ?? false;
}

function isDirectory(p) {
  return fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

// Returns { status, file } or { status: 301, location } or { status: 403 }.
// `file` is null when nothing matches and the root has no 404.html.
function resolvePagesPath(root, urlPath) {
  let pathname;
  try {
    pathname = decodeURIComponent(urlPath);
  } catch {
    return { status: 400, file: null };
  }
  if (pathname.includes('\0')) return { status: 400, file: null };

  const base = path.resolve(root);
  const target = path.join(base, pathname);
  if (target !== base && !target.startsWith(base + path.sep)) return { status: 403, file: null };

  if (pathname.endsWith('/')) {
    const index = path.join(target, 'index.html');
    if (isFile(index)) return { status: 200, file: index };
  } else {
    if (isFile(target)) return { status: 200, file: target };
    if (isFile(target + '.html')) return { status: 200, file: target + '.html' };
    if (isDirectory(target)) return { status: 301, location: urlPath.replace(/^\/+/, '/') + '/' };
  }

  const notFound = path.join(base, '404.html');
  return { status: 404, file: isFile(notFound) ? notFound : null };
}

module.exports = { resolvePagesPath };
