import { test, expect, Page, Frame } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const CORE = fs.readFileSync(path.resolve(__dirname, '../../dist/iife/no.js'), 'utf8');
const ELEMENTS_PATH = process.env.NOJS_ELEMENTS_PATH || path.resolve(__dirname, '../../../NoJS-Elements/dist/iife/nojs-elements.js');
const ELEMENTS = fs.existsSync(ELEMENTS_PATH) ? fs.readFileSync(ELEMENTS_PATH, 'utf8') : '';

// The same encoding as ctx.sharePlayground in docs/playground/engine.js
function shareLink(project: unknown): string {
  const code = Buffer.from(JSON.stringify(project), 'utf8').toString('base64');
  return '/playground#/playground?code=' + encodeURIComponent(code);
}

function files(contents: Record<string, string>) {
  return Object.fromEntries(Object.entries(contents).map(([name, content]) => [name, { name, content }]));
}

async function preview(page: Page): Promise<Frame> {
  const handle = await page.locator('.preview-iframe').elementHandle();
  return (await handle!.contentFrame())!;
}

const consoleLines = (page: Page) => page.locator('.console-msg');

test.describe('Playground', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await context.route((url) => url.origin !== new URL(baseURL!).origin, (route) => {
      const { hostname } = new URL(route.request().url());
      const script = (body: string) => route.fulfill({ contentType: 'application/javascript', body });
      if (hostname === 'cdn.no-js.dev') return script(CORE);
      if (hostname === 'cdn-elements.no-js.dev') return script(ELEMENTS);
      return route.fulfill({ body: '' });
    });
  });

  test('1 — The default example renders its board from playground/data', async ({ page }) => {
    await page.goto('/playground');
    const frame = page.frameLocator('.preview-iframe');
    await expect(frame.locator('h1')).toHaveText('Project Board');
    await expect(frame.locator('header').first()).toContainText('Total: 6 tasks');
    await expect(frame.locator('section h2')).toHaveText(['To Do', 'In Progress', 'Done']);
    await frame.getByRole('button', { name: '+ New column' }).click();
    await expect(frame.locator('section h2')).toHaveCount(4);
    await expect(consoleLines(page).first()).toContainText('[No.JS] Initializing...');
    await expect(page.locator('.code-editable')).toContainText('Templates: reusable HTML fragments');

    test.skip(!ELEMENTS, 'NoJS Elements build not found: the cards need its drag-list');
    await expect(frame.locator('article')).toHaveCount(6);
  });

  test('2 — Editing the code updates the preview', async ({ page }) => {
    await page.goto('/playground');
    await expect(page.frameLocator('.preview-iframe').locator('h1')).toHaveText('Project Board');
    await page.locator('.code-editable').fill('<p id="out" state="{ n: 2 }" bind="n * 21"></p>');
    await expect(page.frameLocator('.preview-iframe').locator('#out')).toHaveText('42');
  });

  test('3 — A shared project loads its style, script, data and template files', async ({ page }) => {
    await page.goto(shareLink(files({
      'index.html': '<link rel="stylesheet" href="s.css"><script src="a.js"></script><p id="p">text</p>'
        + '<div get="d.json" as="d"><i bind="d.v"></i></div><template src="t.tpl"></template>',
      's.css': '#p { color: rgb(1, 2, 3); }',
      'a.js': 'console.log("script é ran")',
      'd.json': '{ "v": "data é" }',
      't.tpl': '<u>template é</u>',
    })));
    const frame = page.frameLocator('.preview-iframe');
    await expect(frame.locator('#p')).toHaveCSS('color', 'rgb(1, 2, 3)');
    await expect(frame.locator('i')).toHaveText('data é');
    await expect(frame.locator('u')).toHaveText('template é');
    await expect(consoleLines(page).first()).toHaveText('script é ran');
    await expect(page.locator('.pg-file-pill')).toHaveCount(6);
  });

  test('4 — Storage works inside a preview', async ({ page }) => {
    await page.goto(shareLink(files({
      'index.html': '<div state="{ n: 1 }" persist="localStorage" persist-key="k"><b bind="n"></b><button on:click="n++">+</button></div>'
        + '<script>localStorage.setItem("a", 1); localStorage.b = 2; sessionStorage.setItem("c", "3"); localStorage.removeItem("zz");'
        + 'console.log(localStorage.getItem("a"), localStorage.b, localStorage.length, sessionStorage.c, localStorage.getItem("no"), localStorage.key(0), Object.keys(localStorage).join())</script>',
    })));
    await expect(consoleLines(page).first()).toHaveText('1 2 2 3 null a a,b');
    const frame = await preview(page);
    await frame.locator('button').click();
    await expect(frame.locator('b')).toHaveText('2');
    await expect.poll(() => frame.evaluate(() => localStorage.getItem('nojs_state_k'))).toContain('"n":2');
  });

  test('5 — A #id link scrolls inside the preview', async ({ page }) => {
    await page.goto(shareLink(files({ 'index.html': '<a href="#end">go</a><div style="height:3000px"></div><p id="end">END</p>' })));
    const frame = await preview(page);
    await frame.locator('a').click();
    await expect.poll(() => frame.evaluate(() => scrollY)).toBeGreaterThan(1000);
    expect(frame.url()).toBe('about:srcdoc');
  });

  test('6 — A preview runs in its own origin and leaves the page around it unchanged', async ({ page, context }) => {
    const attempts = [
      'parent.document.title = "changed"',
      'parent.localStorage.setItem("changed", "1")',
      'top.document.body.dataset.changed = "1"',
      'frameElement.removeAttribute("sandbox"); if (!frameElement) throw 0',
      'top.location = "/faq"',
      'if (!window.open("/faq")) throw 0',
    ];
    const link = shareLink(files({
      'index.html': '<form action="/faq" target="_top"><button id="s">s</button></form><a id="t" href="/faq" target="_top">t</a><a id="b" href="/faq" target="_blank">b</a><script>'
        + `var done = []; [${attempts.map((a) => JSON.stringify(a)).join()}].forEach(function (code, i) { try { (0, eval)(code); done.push(i); } catch (e) {} });`
        + 'try { document.getElementById("s").click(); document.getElementById("t").click(); document.getElementById("b").click(); } catch (e) {}'
        + 'setTimeout(function () { console.log("origin " + self.origin + ", reached " + done.length); }, 300);</script>',
    }));
    await page.goto(link);
    const title = await page.title();
    await expect(consoleLines(page).last()).toHaveText('origin null, reached 0');
    expect(new URL(page.url()).pathname).toBe('/playground');
    expect(await page.title()).toBe(title);
    expect(await page.title()).not.toBe('changed');
    expect(await page.evaluate(() => [localStorage.getItem('changed'), document.body.dataset.changed ?? null])).toEqual([null, null]);
    await expect(page.locator('.preview-iframe')).toHaveAttribute('sandbox', 'allow-scripts');
    expect(context.pages()).toHaveLength(1);
  });

  test('7 — Console messages are shown as text and only from the preview', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(shareLink(files({
      'index.html': `<script>
        var send = function (m) { parent.postMessage(Object.assign({ type: 'playground-console' }, m), '*'); };
        send({}); send({ args: 'text' }); send({ args: { join: 1 } }); parent.postMessage(null, '*');
        send({ method: { a: 1 }, args: ['<b class="injected">one</b>', { a: 1 }, 7], time: '<b class="injected">t</b>' });
        send({ method: 'error', args: ['x'.repeat(50000)] });
        console.log('<img class="injected" src=x>', 'last');
      </script>`,
    })));
    await expect(consoleLines(page)).toHaveCount(3);
    await expect(consoleLines(page).nth(0)).toHaveText('<b class="injected">one</b>');
    expect((await consoleLines(page).nth(1).innerText()).length).toBe(10000);
    await expect(consoleLines(page).nth(2)).toHaveText('<img class="injected" src=x> last');
    await expect(page.locator('.console-time').first()).not.toContainText('injected');

    await page.evaluate(() => window.postMessage({ type: 'playground-console', method: 'log', args: ['other window'] }, '*'));
    await page.waitForTimeout(200);
    await expect(consoleLines(page)).toHaveCount(3);
    await expect(page.locator('.injected')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('8 — File names and code from a link are shown as text', async ({ page }) => {
    const name = '<b class="injected">x</b>.html';
    await page.goto(shareLink({
      [name]: { name: '<i class="injected">other</i>', content: '<p id="ok">fine</p><b class="injected">"\'\u0000#0#\u0000</b>' },
      'list.html': { name: ['a'], content: ['not text'] },
      'text.html': 'not a file',
      'none.html': null,
    }));
    await expect(page.frameLocator('.preview-iframe').locator('#ok')).toHaveText('fine');
    await expect(page.locator('.pg-file-pill')).toHaveCount(2);
    await expect(page.locator('.pg-file-pill').first()).toContainText(name);
    await expect(page.locator('.code-editable')).toContainText('<b class="injected">');
    await expect(page.locator('.injected')).toHaveCount(0);
  });

  for (const [label, project] of Object.entries({ 'an empty project': {}, 'a list': [], 'null': null, 'text': 'x' })) {
    test(`9 — A link with ${label} opens the default example`, async ({ page }) => {
      await page.goto(shareLink(project));
      await expect(page.frameLocator('.preview-iframe').locator('h1')).toHaveText('Project Board');
    });
  }

  test('10 — The engine starts once per visit and again when the page is opened again', async ({ page }) => {
    await page.goto(shareLink(files({ 'index.html': '<script>console.log("run")</script>' })));
    await expect(consoleLines(page)).toHaveText(['run']);
    await page.waitForTimeout(600);
    await expect(consoleLines(page)).toHaveText(['run']);

    for (const route of ['/playground', '/faq', '/playground']) {
      await page.locator(`.nav-links a[route="${route}"]`).click();
      if (route === '/playground') await expect(page.frameLocator('.preview-iframe').locator('h1')).toHaveText('Project Board');
    }
  });

  test('11 — The home page editor preview runs in its own origin', async ({ page }) => {
    await page.goto('/');
    const handle = await page.locator('#hero-live-preview').elementHandle();
    await expect.poll(async () => (await handle!.contentFrame())!.locator('li').count()).toBe(5);
    expect(await (await handle!.contentFrame())!.evaluate(() => self.origin)).toBe('null');
  });

  test('12 — Storage and #id links work inside the home page editor preview', async ({ page }) => {
    await page.goto('/');
    const handle = await page.locator('#hero-live-preview').elementHandle();
    const frame = async () => (await handle!.contentFrame())!;
    await expect.poll(async () => (await frame()).locator('li').count()).toBe(5);

    await page.locator('.editor-expand-btn').click();
    await page.locator('#hero-editor-mount textarea').fill(
      '<p id="out"></p><script>localStorage.setItem("a", 1); localStorage.b = 2; sessionStorage.setItem("c", "3");'
      + 'document.getElementById("out").textContent = [localStorage.getItem("a"), localStorage.b, localStorage.length, sessionStorage.c].join();</script>'
      + '<div state="{ n: 1 }" persist="localStorage" persist-key="k"><b bind="n"></b><button on:click="n++">+</button></div>'
      + '<div state="{ m: 5 }" persist="sessionStorage" persist-key="s"><i bind="m"></i></div>'
      + '<a href="#end">go</a><div style="height:3000px"></div><p id="end">END</p>');
    const preview = page.frameLocator('#hero-live-preview');
    await expect(preview.locator('#out')).toHaveText('1,2,2,3');
    await expect(preview.locator('i')).toHaveText('5');
    await preview.locator('button').click();
    await expect(preview.locator('b')).toHaveText('2');
    await expect.poll(async () => (await frame()).evaluate(() => localStorage.getItem('nojs_state_k'))).toContain('"n":2');

    await preview.locator('a').click();
    await expect.poll(async () => (await frame()).evaluate(() => scrollY)).toBeGreaterThan(1000);
    expect((await frame()).url()).toBe('about:srcdoc');
    expect(await page.evaluate(() => [localStorage.getItem('a'), localStorage.getItem('nojs_state_k')])).toEqual([null, null]);
  });
});
