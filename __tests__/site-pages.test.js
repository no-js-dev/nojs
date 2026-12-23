/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

function run(root, ...args) {
  return spawnSync(process.execPath, ['scripts/site-pages.mjs', ...args], { cwd: root, encoding: 'utf8' });
}

// The copy keeps a few pages, so each run takes a second or two
const KEPT = ['home', 'faq', 'features', 'docs', 'docs/getting-started', 'docs/sidebar', 'docs/sse'];

describe('docs site pages', () => {
  let copy;
  const doc = (f) => path.join(copy, 'docs', f);

  beforeAll(() => {
    copy = fs.mkdtempSync(path.join(os.tmpdir(), 'nojs-site-pages-'));
    fs.cpSync(path.join(ROOT, 'docs'), path.join(copy, 'docs'), {
      recursive: true,
      filter: (src) => !/[\\/](md|adr|design\.pen)$/.test(src),
    });
    for (const f of ['scripts/site-pages.mjs', 'dist/iife/no.js']) {
      fs.mkdirSync(path.dirname(path.join(copy, f)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, f), path.join(copy, f));
    }
    for (const f of fs.readdirSync(doc('templates'), { recursive: true })) {
      const page = String(f).split(path.sep).join('/');
      if (page.endsWith('.tpl') && !KEPT.includes(page.slice(0, -4))) fs.rmSync(doc('templates/' + page));
    }
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(copy, 'node_modules'), 'junction');
  });

  afterAll(() => fs.rmSync(copy, { recursive: true, force: true }));

  test('committed pages are up to date (npm run docs:build)', () => {
    const res = run(ROOT, '--check');
    expect(res.stderr).toBe('');
    expect(res.status).toBe(0);
  }, 120000);

  test('--check names stale, missing and orphan files, and a build repairs them', () => {
    expect(run(copy).status).toBe(0);
    const faq = doc('templates/faq.tpl');
    fs.writeFileSync(faq, fs.readFileSync(faq, 'utf8') + '\n<p>A new paragraph</p>\n');
    fs.rmSync(doc('features.html'));
    fs.rmSync(doc('templates/docs/sse.tpl'));

    const check = run(copy, '--check');
    expect(check.status).toBe(1);
    expect(check.stderr).toContain('STALE docs/faq.html');
    expect(check.stderr).toContain('STALE docs/features.html');
    expect(check.stderr).toContain('STALE docs/sitemap.xml');
    expect(check.stderr).toContain('ORPHAN docs/docs/sse.html');
    expect(check.stderr).not.toContain('docs/docs/getting-started.html');

    expect(run(copy).status).toBe(0);
    expect(fs.readFileSync(doc('faq.html'), 'utf8')).toContain('<p>A new paragraph</p>');
    expect(fs.existsSync(doc('docs/sse.html'))).toBe(false);
    expect(fs.readFileSync(doc('sitemap.xml'), 'utf8')).not.toContain('/docs/sse<');
    expect(run(copy, '--check').status).toBe(0);
  }, 120000);

  test('a page template without a title and description is refused', () => {
    fs.writeFileSync(doc('templates/about.tpl'), '<h1>About</h1>');
    const res = run(copy);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('the template of /about needs a <div hidden page-title');
  }, 120000);
});
