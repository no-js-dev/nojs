/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolvePagesPath } = require('../scripts/pages-path.js');

describe('GitHub Pages path rules', () => {
  let base, root;
  const file = (...p) => path.join(root, ...p);

  beforeAll(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'nojs-pages-path-'));
    root = path.join(base, 'site');
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
    fs.mkdirSync(path.join(root, 'assets'));
    fs.mkdirSync(path.join(base, 'site-private'));
    fs.writeFileSync(path.join(base, 'site-private', 'secret.html'), '');
    for (const f of ['index.html', '404.html', 'faq.html', 'docs.html', 'docs/loops.html', 'assets/a.css']) {
      fs.writeFileSync(file(f), '');
    }
  });

  afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

  test.each([
    ['/', 'index.html'],
    ['/faq', 'faq.html'],
    ['/faq.html', 'faq.html'],
    ['/docs/loops', 'docs/loops.html'],
    ['/assets/a.css', 'assets/a.css'],
  ])('%s is served from %s', (url, expected) => {
    expect(resolvePagesPath(root, url)).toEqual({ status: 200, file: file(expected) });
  });

  test('a page wins over a folder with the same name', () => {
    expect(resolvePagesPath(root, '/docs')).toEqual({ status: 200, file: file('docs.html') });
  });

  test('a folder without a page redirects to its trailing slash', () => {
    expect(resolvePagesPath(root, '/assets')).toEqual({ status: 301, location: '/assets/' });
    expect(resolvePagesPath(root, '//assets')).toEqual({ status: 301, location: '/assets/' });
  });

  test.each(['/nope', '/faq/', '/docs/', '/assets/', '/docs/nope'])('%s answers 404 with 404.html', (url) => {
    expect(resolvePagesPath(root, url)).toEqual({ status: 404, file: file('404.html') });
  });

  test('a site without 404.html has no file to serve', () => {
    expect(resolvePagesPath(path.join(root, 'assets'), '/nope')).toEqual({ status: 404, file: null });
  });

  test.each(['/../site-private/secret.html', '/%2e%2e/site-private/secret'])('%s is forbidden', (url) => {
    expect(resolvePagesPath(root, url).status).toBe(403);
  });

  test.each([
    '/.dummy', '/.dummy/config', '/docs/.dummy', '/%2edummy/config', '/%2Edummy', '/docs%2f.dummy', '/docs\\.dummy', '/docs%5c.dummy', '/./faq',
  ])('%s is forbidden: a segment starts with a dot', (url) => {
    expect(resolvePagesPath(root, url)).toEqual({ status: 403, file: null });
  });

  test.each([
    ['a name longer than the file system allows', '/' + 'a'.repeat(300)],
    ['the same with a trailing slash', '/' + 'a'.repeat(300) + '/'],
    ['a path below a file', '/faq.html/x'],
    ['a path below a file, trailing slash', '/faq.html/x/'],
  ])('%s answers 404', (_, url) => {
    expect(resolvePagesPath(root, url)).toEqual({ status: 404, file: file('404.html') });
  });

  test('what the process may not read answers 404', () => {
    if (process.getuid?.() === 0) return;
    fs.writeFileSync(file('locked.html'), '');
    fs.mkdirSync(file('locked-dir'));
    fs.writeFileSync(file('locked-dir', 'a.html'), '');
    fs.chmodSync(file('locked.html'), 0);
    fs.chmodSync(file('locked-dir'), 0);
    try {
      expect(resolvePagesPath(root, '/locked').status).toBe(404);
      expect(resolvePagesPath(root, '/locked-dir/a').status).toBe(404);
    } finally {
      fs.chmodSync(file('locked.html'), 0o600);
      fs.chmodSync(file('locked-dir'), 0o700);
    }
  });

  test('symbolic links are followed only inside the root', () => {
    fs.symlinkSync(path.join(base, 'site-private', 'secret.html'), file('out.html'));
    fs.symlinkSync(path.join(base, 'site-private'), file('out-dir'), 'junction');
    fs.symlinkSync(file('faq.html'), file('in.html'));
    expect(resolvePagesPath(root, '/out').status).toBe(404);
    expect(resolvePagesPath(root, '/out-dir').status).toBe(404);
    expect(resolvePagesPath(root, '/out-dir/secret').status).toBe(404);
    expect(resolvePagesPath(root, '/in')).toEqual({ status: 200, file: file('in.html') });
  });

  test('a redirect always stays on the same host', () => {
    fs.mkdirSync(file('host', 'x'), { recursive: true });
    fs.mkdirSync(file('\\host', 'x'), { recursive: true });
    fs.mkdirSync(file('a b\r\nc'));
    expect(resolvePagesPath(root, '//host/x').location).toBe('/host/x/');
    expect(resolvePagesPath(root, '/\\host/x').location ?? '/').not.toMatch(/^[\\/]{2}/);
    expect(resolvePagesPath(root, '/a%20b%0d%0ac').location).toBe('/a%20b%0D%0Ac/');
    for (const url of ['//host/x', '/\\host/x', '/%5chost/x', '/%2fhost/x', '///host/x']) {
      const { location } = resolvePagesPath(root, url);
      expect(new URL(location ?? '/', 'http://localhost').host).toBe('localhost');
    }
  });

  test.each(['/%', '/a%00b', '/%c0%ae%c0%ae/x'])('%s is a bad request', (url) => {
    expect(resolvePagesPath(root, url)).toEqual({ status: 400, file: null });
  });
});
