import { test, expect, Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { createPagesServer } from '../pages-server';

// The docs site as GitHub Pages serves it. SITE_DOCS points the server at
// another docs/ folder, e.g. one exported from an older commit.
const DOCS = path.resolve(__dirname, '../../docs');
const SERVED = process.env.SITE_DOCS ? path.resolve(process.env.SITE_DOCS) : DOCS;
const CORE = fs.readFileSync(path.resolve(__dirname, '../../dist/iife/no.js'), 'utf8');
const PORT = Number(process.env.SITE_PAGES_PORT || 0);
const ORIGIN = 'https://no-js.dev';

const ROUTES = [...fs.readFileSync(path.join(DOCS, 'sitemap.xml'), 'utf8').matchAll(/<loc>https:\/\/no-js\.dev(\/[^<]*)<\/loc>/g)]
  .map((m) => m[1])
  .filter((r) => !r.endsWith('.txt'));

let server: Server;
let base: string;

test.beforeAll(async ({}, info) => {
  server = createPagesServer(SERVED);
  await new Promise<void>((done) => server.listen(PORT ? PORT + info.parallelIndex : 0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

// Nothing leaves the machine: fonts, analytics and demo APIs get empty answers.
// The pagination demos call endpoints that only docs/dev-server.js has.
test.beforeEach(async ({ context }) => {
  await context.route((url) => url.origin !== base, (route) => {
    const type = route.request().resourceType();
    const contentType = type === 'stylesheet' ? 'text/css' : type === 'script' ? 'application/javascript' : 'application/json';
    return route.fulfill({ status: 200, contentType, headers: { 'access-control-allow-origin': '*' }, body: contentType === 'application/json' ? '[]' : '' });
  });
  // The playground preview loads the framework from the CDN
  await context.route('https://cdn.no-js.dev/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: CORE }));
  await context.route('**/api/demo/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '' }));
});

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

async function ready(page: Page) {
  await expect(page.locator('#nojs-boot')).toHaveCount(0, { timeout: 15000 });
}

// Page text without two parts that vary from one load to the next: the playground
// console (clock times, repeated lines in Firefox) and the "On this page" links,
// which the site sometimes fails to build on in-app navigation.
async function visibleText(page: Page): Promise<string> {
  const read = () => page.evaluate(() => {
    let text = (document.querySelector('.layout-container') as HTMLElement).innerText;
    for (const part of document.querySelectorAll<HTMLElement>('#toc-nav, .pg-console-body')) text = text.replace(part.innerText, '');
    return text.replace(/\s+/g, ' ').trim();
  });
  let last = await read();
  for (;;) {
    await page.waitForTimeout(150);
    const text = await read();
    if (text === last) return text;
    last = text;
  }
}

async function head(page: Page) {
  return page.evaluate(() => {
    const attr = (sel: string, name: string) => document.querySelector(sel)?.getAttribute(name) ?? null;
    return {
      title: document.title,
      description: attr('meta[name="description"]', 'content'),
      canonical: attr('link[rel="canonical"]', 'href'),
      ogUrl: attr('meta[property="og:url"]', 'content'),
      ogTitle: attr('meta[property="og:title"]', 'content'),
      ogDescription: attr('meta[property="og:description"]', 'content'),
      twitterTitle: attr('meta[property="twitter:title"]', 'content'),
      twitterDescription: attr('meta[property="twitter:description"]', 'content'),
    };
  });
}

test.describe('Docs site on GitHub Pages', () => {
  test('1 — The sitemap lists every page template and only real URLs', () => {
    const pages = [
      ...fs.readdirSync(path.join(DOCS, 'templates')).filter((f) => f.endsWith('.tpl')).map((f) => '/' + f.slice(0, -4)),
      ...fs.readdirSync(path.join(DOCS, 'templates/docs')).filter((f) => f.endsWith('.tpl') && f !== 'sidebar.tpl').map((f) => '/docs/' + f.slice(0, -4)),
    ].map((r) => (r === '/home' ? '/' : r));
    expect([...ROUTES].sort()).toEqual(pages.sort());
    expect(fs.readFileSync(path.join(DOCS, 'sitemap.xml'), 'utf8')).not.toContain('#');
  });

  for (const route of ROUTES) {
    test(`2 — ${route} opens directly with its own head and the app's text`, async ({ page, context }) => {
      const errors = collectErrors(page);
      const response = await page.goto(base + route);
      expect(response!.status()).toBe(200);
      expect(new URL(page.url()).pathname).toBe(route);

      // What a crawler reads from the file itself
      const raw = await response!.text();
      const title = raw.match(/<title>([^<]*)<\/title>/)![1].replace(/&amp;/g, '&');
      expect(raw).toContain(`<link rel="canonical" href="${ORIGIN}${route}">`);

      // The same values once core has started
      await ready(page);
      const live = await head(page);
      expect(live.title).toBe(title);
      expect(live.canonical).toBe(ORIGIN + route);
      expect(live.ogUrl).toBe(ORIGIN + route);
      expect([live.ogTitle, live.twitterTitle]).toEqual([title, title]);
      expect(live.description!.length).toBeGreaterThan(30);
      expect([live.ogDescription, live.twitterDescription]).toEqual([live.description, live.description]);
      const text = await visibleText(page);

      // The same route reached inside the app
      const app = await context.newPage();
      await app.goto(base + '/');
      await ready(app);
      if (route !== '/') await app.evaluate((r) => (window as any).NoJS.router.push(r), route);
      await expect.poll(() => visibleText(app)).toBe(text);
      expect(text).not.toContain('Page not found');
      expect(await app.title()).toBe(title);

      await expect(page.locator('.static-page')).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }

  test('3 — Titles and descriptions are unique', async ({ request }) => {
    const seen = { title: new Set<string>(), description: new Set<string>() };
    for (const route of ROUTES) {
      const html = await (await request.get(base + route)).text();
      seen.title.add(html.match(/<title>([^<]*)/)![1]);
      seen.description.add(html.match(/<meta name="description" content="([^"]*)/)![1]);
    }
    expect(seen.title.size).toBe(ROUTES.length);
    expect(seen.description.size).toBe(ROUTES.length);
  });

  test('4 — Unknown paths answer 404 and show the not-found page', async ({ page }) => {
    for (const url of ['/nope', '/docs/nope', '/faq/']) {
      expect((await page.request.get(base + url)).status(), url).toBe(404);
    }
    await page.goto(base + '/nope');
    await ready(page);
    await expect(page.locator('[route-view]').first()).toContainText('Page not found');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  });

  test('5 — Old #/faq links still open the home page', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto(base + '/#/faq');
    await ready(page);
    await expect(page.locator('h1.headline')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/');
    expect(errors).toEqual([]);
  });

  test('6 — Links, Back and reload work from a page opened directly', async ({ page }) => {
    await page.goto(base + '/docs/loops');
    await ready(page);
    await page.locator('.docs-sidebar a[href="/docs/filters"]').click();
    await expect(page).toHaveURL(base + '/docs/filters');
    await expect(page.locator('#filters-text')).toBeVisible();
    await expect(page).toHaveTitle('Filters — NoJS Docs');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', ORIGIN + '/docs/filters');

    expect((await page.reload())!.status()).toBe(200);
    await ready(page);
    await expect(page.locator('#filters-text')).toBeVisible();

    await page.goBack();
    await expect(page.locator('#loops-foreach')).toBeVisible();
    await expect(page).toHaveTitle('Loops — NoJS Docs');
  });

  test('7 — The chosen language translates page and title, and survives a reload', async ({ page }) => {
    await page.goto(base + '/faq');
    await ready(page);
    const english = await page.locator('h1').innerText();
    await page.locator('.lang-select-toggle').click();
    await page.locator('.lang-select-menu button', { hasText: 'PT' }).click();
    await expect(page.locator('h1')).toHaveText('Perguntas Frequentes');
    await expect(page).toHaveTitle('Perguntas Frequentes — NoJS');
    expect(english).not.toBe('Perguntas Frequentes');

    await page.goto(base + '/docs/loops');
    await ready(page);
    await expect(page.locator('h1')).toHaveText('Documentação');
    await expect(page.locator('.nav-links a[route="/examples"]')).toHaveText('Exemplos');
  });

  test('8 — The static copy is never painted while core starts', async ({ page, browserName }) => {
    // A visitor whose browser is not in English would see the text change
    await page.addInitScript(() => {
      localStorage.setItem('nojs-locale', 'es');
      const seen: string[] = ((window as any).__seen = []);
      const sample = () => {
        const layout = document.querySelector('.layout-container');
        const curtain = document.getElementById('nojs-boot');
        if (document.querySelector('.static-page')?.getClientRects().length) seen.push('static page');
        if (layout && !curtain && document.readyState === 'loading' && getComputedStyle(layout).visibility !== 'hidden') seen.push('shell before curtain');
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    await page.route('**/locales/**', async (route) => { await new Promise((r) => setTimeout(r, 300)); await route.continue(); });
    await page.goto(base + '/features');
    await ready(page);
    expect(await page.evaluate(() => (window as any).__seen)).toEqual([]);
    await expect(page.locator('html')).not.toHaveClass(/booting/);
  });

  test('9 — Without core the static copy is shown', async ({ page }) => {
    await page.route('**/__local__/**', (route) => route.abort());
    await page.goto(base + '/faq');
    await expect(page.locator('#nojs-boot')).toHaveCount(0, { timeout: 15000 });
    await expect(page.locator('.static-page h1')).toHaveText('Frequently Asked Questions');
    await expect(page.locator('.static-page h1')).toBeVisible();
  });
});

test.describe('Docs site without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  for (const route of ROUTES) {
    test(`10 — ${route} has its text and links in the HTML`, async ({ page }) => {
      await page.goto(base + route);
      await expect(page.locator('#nojs-boot')).toBeHidden();
      await expect(page.locator('.static-page h1')).toBeVisible();
      await expect(page.locator('.nav-links a[href="/docs"]')).toHaveText('Docs');
      const template = route === '/' ? 'home' : route === '/docs' ? 'docs/getting-started' : route.slice(1);
      const ids = [...fs.readFileSync(path.join(DOCS, 'templates', template + '.tpl'), 'utf8').matchAll(/<h[23][^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
      if (route.startsWith('/docs')) expect(ids.length).toBeGreaterThan(1);
      for (const id of ids) await expect(page.locator(`.static-page [id="${id}"]`)).not.toBeEmpty();
      // Plain HTML: nothing for core to run
      const attrs = await page.locator('.static-page *').evaluateAll((els) => [...new Set(els.flatMap((e) => e.getAttributeNames()))]);
      expect(attrs.sort()).toEqual(attrs.filter((a) => ['alt', 'class', 'colspan', 'href', 'id', 'lang', 'rowspan', 'src'].includes(a)).sort());
    });
  }
});
