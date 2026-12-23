// Serves a docs folder exactly as GitHub Pages does (scripts/pages-path.js),
// for e2e/tests/site-pages.spec.ts. Only the CDN scripts are local builds.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { resolvePagesPath } = require('../scripts/pages-path.js');

const ROOT = path.resolve(__dirname, '..');
const BUILDS = {
  '/__local__/no.js': path.join(ROOT, 'dist/iife/no.js'),
  '/__local__/nojs-elements.js': process.env.NOJS_ELEMENTS_PATH
    || path.join(ROOT, '..', 'NoJS-Elements', 'dist', 'iife', 'nojs-elements.js'),
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css',
  '.js':   'application/javascript',
  '.json': 'application/json',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.ico':  'image/x-icon',
  '.xml':  'application/xml',
};

function createPagesServer(docs) {
  return http.createServer((req, res) => {
    const url = req.url.split('?')[0];

    if (BUILDS[url]) {
      // Without an Elements checkout the script is empty; core works alone
      res.writeHead(200, { 'Content-Type': 'application/javascript' });
      res.end(fs.existsSync(BUILDS[url]) ? fs.readFileSync(BUILDS[url]) : '');
      return;
    }

    const { status, file, location } = resolvePagesPath(docs, url);
    if (location) { res.writeHead(status, { Location: location }); res.end(); return; }
    if (!file) { res.writeHead(status); res.end(); return; }
    if (status === 200) res.setHeader('Access-Control-Allow-Origin', '*'); // as GitHub Pages does

    let body = fs.readFileSync(file);
    const ext = path.extname(file);
    if (ext === '.html') {
      body = body.toString('utf8')
        .replace('src="https://cdn.no-js.dev/"', 'src="/__local__/no.js"')
        .replace('src="https://cdn-elements.no-js.dev/"', 'src="/__local__/nojs-elements.js"');
    }
    res.writeHead(status, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(body);
  });
}

module.exports = { createPagesServer };
