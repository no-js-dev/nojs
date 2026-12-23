const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
// TEST_SERVER_HOST: interface to bind (default: all interfaces, IPv4 + IPv6); 127.0.0.1 for loopback only
const HOST = process.env.TEST_SERVER_HOST || undefined;
const ROOT = __dirname;
// NOJS_BUILD_PATH: serve another no.js build at /__local__/no.js (scripts/compat-check.sh runs the
// compat suite against a build of any git ref this way, without touching dist/)
const LOCAL_BUILD = process.env.NOJS_BUILD_PATH
  ? path.resolve(process.env.NOJS_BUILD_PATH)
  : path.join(ROOT, 'dist/iife/no.js');
// NOJS_ELEMENTS_PATH: override to point at a custom nojs-elements.js build (CI, worktrees, standalone clones)
const LOCAL_ELEMENTS = process.env.NOJS_ELEMENTS_PATH || path.join(ROOT, '..', 'NoJS-Elements', 'dist', 'iife', 'nojs-elements.js');
const LOCAL_ELEMENTS_SCRIPT = '/__local__/nojs-elements.js';

const CDN_PATTERN = /https:\/\/cdn\.no-js\.dev\//g;
const LOCAL_SCRIPT = '/__local__/no.js';

// Playground previews run in their own origin and load the docs site's files, which
// GitHub Pages serves to any origin. Nothing else gets the header.
function isInsideDocs(filePath) {
  try {
    return fs.realpathSync(filePath).startsWith(fs.realpathSync(path.join(ROOT, 'docs')) + path.sep);
  } catch {
    return false;
  }
}

const MIME = {
  '.html': 'text/html',
  '.css':  'text/css',
  '.js':   'application/javascript',
  '.json': 'application/json',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.ico':  'image/x-icon',
  '.woff2':'font/woff2',
  '.map':  'application/json',
  '.tpl':  'text/html',
  '.md':   'text/markdown',
};

// Resolved path must be ROOT itself or below it (a bare startsWith(ROOT) also matches siblings like ROOT-x)
const ROOT_PREFIX = ROOT.endsWith(path.sep) ? ROOT : ROOT + path.sep;
function isInsideRoot(p) {
  return p === ROOT || p.startsWith(ROOT_PREFIX);
}

function serveFile(filePath, res) {
  const ext = path.extname(filePath);
  if (isInsideDocs(filePath)) res.setHeader('Access-Control-Allow-Origin', '*');

  // For HTML files: rewrite CDN URL → local path on-the-fly
  if (ext === '.html') {
    fs.readFile(filePath, 'utf8', (err, html) => {
      if (err) { res.writeHead(500); res.end('Error'); return; }
      const rewritten = html.replace(CDN_PATTERN, LOCAL_SCRIPT);
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(rewritten);
    });
    return;
  }

  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
}

// ── SSE connection tracking (global + per-channel via ?chan=) ──
let _sseActive = 0;
const _sseChannels = new Map();

function trackSseConnection(req, res, chan) {
  _sseActive++;
  if (chan) _sseChannels.set(chan, (_sseChannels.get(chan) || 0) + 1);
  let closed = false;
  const decrement = () => {
    if (closed) return;
    closed = true;
    _sseActive--;
    if (chan) {
      const n = (_sseChannels.get(chan) || 1) - 1;
      if (n <= 0) _sseChannels.delete(chan);
      else _sseChannels.set(chan, n);
    }
  };
  req.on('close', decrement);
  res.on('close', decrement);
}

const server = http.createServer((req, res) => {
  // ── SSE streaming endpoints ──
  if (req.url.startsWith('/sse/')) {
    const parsedUrl = new URL(req.url, `http://localhost:${PORT}`);
    const pathname = parsedUrl.pathname;
    const chan = parsedUrl.searchParams.get('chan') || null;
    const SSE_HEADERS = { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' };

    if (pathname === '/sse/stats') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ active: chan ? (_sseChannels.get(chan) || 0) : _sseActive }));
      return;
    }

    if (pathname === '/sse/messages') {
      const count = parseInt(parsedUrl.searchParams.get('count') || '3');
      const delay = parseInt(parsedUrl.searchParams.get('delay') || '100');
      const start = parseInt(parsedUrl.searchParams.get('start') || '0');
      const event = parsedUrl.searchParams.get('event') || null;
      const begin = () => {
        res.writeHead(200, SSE_HEADERS);
        trackSseConnection(req, res, chan);
        let i = 0;
        const iv = setInterval(() => {
          if (i >= count) { clearInterval(iv); res.end(); return; }
          if (event) res.write(`event: ${event}\n`);
          res.write(`data: ${JSON.stringify({ text: `Message ${i + 1}`, index: i })}\n\n`);
          i++;
        }, delay);
        req.on('close', () => clearInterval(iv));
      };
      // ?start=N delays the SSE headers so $sse.connecting is deterministically observable
      if (start > 0) {
        const t = setTimeout(begin, start);
        req.on('close', () => clearTimeout(t));
      } else {
        begin();
      }
      return;
    }

    if (pathname === '/sse/error') {
      if (req.headers['last-event-id']) { res.writeHead(204); res.end(); return; }
      res.writeHead(200, SSE_HEADERS);
      trackSseConnection(req, res, chan);
      // retry: 100 makes the browser reconnect deterministically fast (default delay is browser-specific)
      res.write(`retry: 100\nid: 1\ndata: ${JSON.stringify({ text: 'First message', index: 0 })}\n\n`);
      setTimeout(() => res.end(), 50);
      return;
    }

    if (pathname === '/sse/infinite') {
      res.writeHead(200, SSE_HEADERS);
      trackSseConnection(req, res, chan);
      // First tick immediately (fresh streams observably restart at Tick 1), then one per second
      let i = 0;
      const tick = () => {
        res.write(`data: ${JSON.stringify({ text: `Tick ${i + 1}`, index: i })}\n\n`);
        i++;
      };
      tick();
      const iv = setInterval(tick, 1000);
      req.on('close', () => clearInterval(iv));
      return;
    }

    if (pathname === '/sse/credentials') {
      if (req.headers['last-event-id']) { res.writeHead(204); res.end(); return; }
      if (!(req.headers.cookie || '').includes('auth=')) {
        res.writeHead(401); res.end('Unauthorized'); return;
      }
      res.writeHead(200, SSE_HEADERS);
      trackSseConnection(req, res, chan);
      res.write(`retry: 100\nid: 1\ndata: ${JSON.stringify({ text: 'Authenticated', index: 0 })}\n\n`);
      setTimeout(() => res.end(), 50);
      return;
    }

    res.writeHead(404); res.end('Not Found'); return;
  }

  let url = req.url.split('?')[0];

  // ── Serve local build at /__local__/no.js ──
  if (url === LOCAL_SCRIPT) {
    res.writeHead(200, { 'Content-Type': 'application/javascript', 'Access-Control-Allow-Origin': '*' });
    fs.createReadStream(LOCAL_BUILD).pipe(res);
    return;
  }

  // ── Serve NoJS-Elements at /__local__/nojs-elements.js ──
  if (url === LOCAL_ELEMENTS_SCRIPT) {
    fs.stat(LOCAL_ELEMENTS, (err) => {
      if (err) { res.writeHead(404); res.end('NoJS-Elements build not found'); return; }
      res.writeHead(200, { 'Content-Type': 'application/javascript', 'Access-Control-Allow-Origin': '*' });
      fs.createReadStream(LOCAL_ELEMENTS).pipe(res);
    });
    return;
  }

  // ── SPA fallback: root or extensionless path → docs/index.html ──
  let filePath = path.join(ROOT, url === '/' ? 'docs/index.html' : url);
  if (!path.extname(url)) filePath = path.join(ROOT, 'docs/index.html');

  // Path traversal guard: resolved path must stay within ROOT
  if (!isInsideRoot(filePath)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      // Fallback: try docs/ subdirectory (the docs site assets are under docs/)
      const docsPath = path.join(ROOT, 'docs', url);
      if (!isInsideRoot(docsPath)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      fs.stat(docsPath, (err2, stats2) => {
        if (err2 || !stats2?.isFile()) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        serveFile(docsPath, res);
      });
      return;
    }

    serveFile(filePath, res);
  });
});

server.listen(PORT, HOST, () => {
  const { address } = server.address();
  console.log(`\n  🚀 No.JS Test Server — http://localhost:${PORT} (bound to ${address})`);
  console.log(`  📁 Serving from project root: ${ROOT}\n`);
});
