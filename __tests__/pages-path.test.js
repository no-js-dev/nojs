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

  test.each(['/%', '/a%00b'])('%s is a bad request', (url) => {
    expect(resolvePagesPath(root, url)).toEqual({ status: 400, file: null });
  });
});
