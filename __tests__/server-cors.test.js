/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

// Raw request path; resolves with { status, cors }
function get(port, rawPath) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: rawPath }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, cors: res.headers['access-control-allow-origin'] }));
    }).on('error', reject);
  });
}

describe('test-server.js: Access-Control-Allow-Origin', () => {
  let base, child;
  const port = 20000 + (process.pid % 20000);

  beforeAll(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'nojs-server-cors-'));
    const put = (name, text) => {
      fs.mkdirSync(path.dirname(path.join(base, name)), { recursive: true });
      fs.writeFileSync(path.join(base, name), text);
    };
    put('docs/index.html', 'home');
    put('docs/404.html', 'not found');
    put('docs/playground/data/a.json', '{}');
    put('dist/iife/no.js', '');
    put('elements.js', '');
    put('e2e/page.html', 'fixture');
    put('e2e/data.json', '{}');
    fs.symlinkSync(path.join(base, 'e2e', 'data.json'), path.join(base, 'docs', 'link.json'));
    put('test-server.js', fs.readFileSync(path.join(ROOT, 'test-server.js')));
    if (fs.existsSync(path.join(ROOT, 'scripts/pages-path.js'))) {
      put('scripts/pages-path.js', fs.readFileSync(path.join(ROOT, 'scripts/pages-path.js')));
    }
    child = spawn(process.execPath, ['test-server.js'], {
      cwd: base,
      env: { ...process.env, PORT: String(port), NOJS_BUILD_PATH: '', TEST_SERVER_HOST: '127.0.0.1', NOJS_ELEMENTS_PATH: path.join(base, 'elements.js') },
    });
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => reject(new Error('test-server exited early: ' + code)));
      child.stdout.on('data', (d) => { if (String(d).includes('Test Server')) resolve(); });
    });
  });

  afterAll(() => {
    if (child) { child.removeAllListeners('exit'); child.kill(); }
    fs.rmSync(base, { recursive: true, force: true });
  });

  test.each(['/', '/playground/data/a.json', '/__local__/no.js', '/__local__/nojs-elements.js'])('%s has it', async (url) => {
    expect(await get(port, url)).toEqual({ status: 200, cors: '*' });
  });

  test.each(['/e2e/page.html', '/e2e/data.json'])('%s is outside docs/ and has none', async (url) => {
    expect(await get(port, url)).toEqual({ status: 200, cors: undefined });
  });

  test.each(['/docs/../e2e/data.json', '/link.json', '/docs/link.json', '/missing.json', '/docs/missing.json', '/../outside.json', '/sse/none'])('%s has none', async (url) => {
    expect((await get(port, url)).cors).toBeUndefined();
  });

  test('an unknown page has it only when a page answers with 200', async () => {
    const { status, cors } = await get(port, '/missing');
    expect(cors).toBe(status === 200 ? '*' : undefined);
  });
});
