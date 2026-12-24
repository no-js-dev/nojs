/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function get(port, rawPath) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: rawPath }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, body, location: res.headers.location }));
    }).on('error', reject);
  });
}

// Both servers run from a temporary project with a few dummy files
describe.each(['docs/dev-server.js', 'e2e/pages-server.js'])('%s', (script) => {
  let base, child, server, port;

  beforeAll(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'nojs-docs-server-'));
    const put = (name, text) => {
      fs.mkdirSync(path.dirname(path.join(base, name)), { recursive: true });
      fs.writeFileSync(path.join(base, name), text);
    };
    put('docs/index.html', 'home');
    put('docs/404.html', 'not found');
    put('docs/faq.html', 'faq');
    put('docs/assets/a.css', 'css');
    put('docs/.dummy/config', 'hunter2');
    put('outside.html', 'hunter2');
    fs.symlinkSync(path.join(base, 'outside.html'), path.join(base, 'docs', 'link.html'));
    for (const f of [script, 'scripts/pages-path.js']) put(f, fs.readFileSync(path.join(ROOT, f)));

    if (script === 'e2e/pages-server.js') {
      server = require(path.join(base, script)).createPagesServer(path.join(base, 'docs'));
      await new Promise((done) => server.listen(0, '127.0.0.1', done));
      port = server.address().port;
      return;
    }
    port = await freePort();
    child = spawn(process.execPath, [script], { cwd: base, env: { ...process.env, PORT: String(port) } });
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => reject(new Error('server exited early: ' + code)));
      child.stdout.on('data', (d) => { if (String(d).includes('No.JS Docs')) resolve(); });
    });
  });

  afterAll(async () => {
    if (child) { child.removeAllListeners('exit'); child.kill(); }
    if (server) await new Promise((done) => server.close(done));
    fs.rmSync(base, { recursive: true, force: true });
  });

  test.each([
    ['/', 200, 'home'],
    ['/faq', 200, 'faq'],
    ['/nope', 404, 'not found'],
    ['/' + 'a'.repeat(300), 404, 'not found'],
    ['/faq.html/x', 404, 'not found'],
    ['/link', 404, 'not found'],
    ['/?%', 200, 'home'],
  ])('%s answers %i', async (url, status, body) => {
    expect(await get(port, url)).toMatchObject({ status, body });
  });

  test.each([['/.dummy/config', 403], ['/%2edummy/config', 403], ['/../outside.html', 403], ['/%', 400]])('%s is refused with %i', async (url, status) => {
    const res = await get(port, url);
    expect(res.status).toBe(status);
    expect(res.body).not.toContain('hunter2');
  });

  test('a folder redirects on the same host', async () => {
    expect(await get(port, '//assets')).toMatchObject({ status: 301, location: '/assets/' });
  });
});
