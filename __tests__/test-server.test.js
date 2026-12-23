/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn } = require('child_process');

const SERVER_SRC = path.resolve(__dirname, '..', 'test-server.js');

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

// Raw request path (no client-side normalisation of ".."), resolves with { status, body }
function get(port, rawPath) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: rawPath }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
}

describe('test-server path guard', () => {
  let base, child, port;

  beforeAll(async () => {
    // <base>/app is the served ROOT; <base>/app-private shares its name prefix
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'nojs-test-server-'));
    fs.mkdirSync(path.join(base, 'app', 'docs'), { recursive: true });
    fs.mkdirSync(path.join(base, 'app-private'));
    fs.mkdirSync(path.join(base, 'app', 'e2e'));
    fs.mkdirSync(path.join(base, 'app', '.dummy'));
    fs.writeFileSync(path.join(base, 'app', '.dummy', 'config'), 'hunter2');
    fs.writeFileSync(path.join(base, 'app', '.dummyrc'), 'hunter2');
    fs.writeFileSync(path.join(base, 'app', 'notes'), 'hunter2');
    fs.writeFileSync(path.join(base, 'app', 'notes.json'), 'hunter2');
    fs.writeFileSync(path.join(base, 'app', 'e2e', '.dummyrc'), 'hunter2');
    fs.writeFileSync(path.join(base, 'app', 'e2e', 'page.html'), '<p>fixture</p>');
    fs.symlinkSync(path.join(base, 'app-private', 'secret.json'), path.join(base, 'app', 'e2e', 'link.json'));
    fs.writeFileSync(path.join(base, 'app', 'docs', 'index.html'), '<p>docs</p>');
    fs.writeFileSync(path.join(base, 'app', 'docs', 'ok.json'), '{"ok":true}');
    fs.writeFileSync(path.join(base, 'app-private', 'secret.json'), '{"SECRET":"hunter2"}');
    fs.copyFileSync(SERVER_SRC, path.join(base, 'app', 'test-server.js'));
    fs.mkdirSync(path.join(base, 'app', 'scripts'));
    fs.copyFileSync(path.resolve(__dirname, '..', 'scripts', 'pages-path.js'), path.join(base, 'app', 'scripts', 'pages-path.js'));

    port = await freePort();
    child = spawn(process.execPath, ['test-server.js'], {
      cwd: path.join(base, 'app'),
      env: { ...process.env, PORT: String(port) },
    });
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => reject(new Error('test-server exited early: ' + code)));
      child.stdout.on('data', (d) => { if (String(d).includes('Test Server')) resolve(); });
    });
  });

  afterAll(() => {
    if (child) { child.removeAllListeners('exit'); child.kill(); }
    if (base) fs.rmSync(base, { recursive: true, force: true });
  });

  test('sibling directory sharing the ROOT name prefix is forbidden', async () => {
    const res = await get(port, '/../app-private/secret.json');
    expect(res.status).toBe(403);
    expect(res.body).not.toContain('hunter2');
  });

  test('plain traversal outside ROOT is forbidden', async () => {
    const res = await get(port, '/../../etc/passwd.json');
    expect(res.status).toBe(403);
  });

  test('docs and e2e files are still served', async () => {
    expect(await get(port, '/e2e/page.html')).toEqual({ status: 200, body: '<p>fixture</p>' });
    const res = await get(port, '/ok.json');
    expect(res.status).toBe(200);
    expect(res.body).toBe('{"ok":true}');
  });

  test('docs pages follow the GitHub Pages path rules', async () => {
    fs.writeFileSync(path.join(base, 'app', 'docs', 'faq.html'), '<p>faq</p>');
    fs.writeFileSync(path.join(base, 'app', 'docs', '404.html'), '<p>not found</p>');
    expect(await get(port, '/')).toEqual({ status: 200, body: '<p>docs</p>' });
    expect(await get(port, '/faq?x=1')).toEqual({ status: 200, body: '<p>faq</p>' });
    expect(await get(port, '/nope')).toEqual({ status: 404, body: '<p>not found</p>' });
    expect(await get(port, '/nope.json')).toEqual({ status: 404, body: 'Not Found' });
  });

  test.each(['/.dummy/config', '/.dummyrc', '/%2edummy/config', '/e2e/.dummyrc', '/e2e/%2Edummyrc', '/e2e%5c.dummyrc'])('%s is forbidden', async (url) => {
    const res = await get(port, url);
    expect(res.status).toBe(403);
    expect(res.body).not.toContain('hunter2');
  });

  test.each(['/notes', '/notes.json', '/e2e/../notes.json', '/e2e/link.json', '//notes.json'])('%s is not served: outside the public folders', async (url) => {
    const res = await get(port, url);
    expect([403, 404]).toContain(res.status);
    expect(res.body).not.toContain('hunter2');
  });

  test('odd requests get an answer and the server stays up', async () => {
    expect((await get(port, '/' + 'a'.repeat(300))).status).toBe(404);
    expect((await get(port, '/e2e/' + 'a'.repeat(300) + '.html')).status).toBe(404);
    expect((await get(port, '/e2e/page.html/x')).status).toBe(404);
    expect((await get(port, '/%')).status).toBe(400);
    expect((await get(port, '/e2e/%c0%ae')).status).toBe(400);
    expect((await get(port, '/?%')).status).toBe(200);
    expect((await get(port, '/ok.json')).status).toBe(200);
  });
});
