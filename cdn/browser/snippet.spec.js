// A page on another origin loads the Worker's files the way users do.

import { expect, test } from "@playwright/test";

async function expectWorkingPage(page) {
  await expect(page.locator("output")).toHaveText("Count: 1");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.locator("output")).toHaveText("Count: 2");
}

test("the current snippet runs NoJS", async ({ page }) => {
  await page.goto("/snippet");
  await expectWorkingPage(page);
});

test("the current snippet with Elements loads both, in order", async ({ page }) => {
  await page.goto("/snippet-elements");
  await expectWorkingPage(page);
  expect(await page.evaluate(() => window.elementsLoadedAfterCore)).toBe(true);
});

for (const [path, version] of [["/exact-integrity", "1.2.3"], ["/older-integrity", "1.2.2"]]) {
  test(`integrity with crossorigin runs NoJS (${version})`, async ({ page }) => {
    const answer = page.waitForResponse((response) => response.url().endsWith(`/${version}/no.js`));
    await page.goto(path);
    expect((await answer).headers()["x-nojs-version"]).toBe(version);
    await expectWorkingPage(page);
  });
}

test("integrity of another version blocks the file", async ({ page }) => {
  await page.goto("/wrong-integrity");
  expect(await page.evaluate(() => typeof window.NoJS)).toBe("undefined");
  await expect(page.locator("output")).toBeEmpty();
});

test("scripts can read the version from another origin", async ({ page }, { config }) => {
  await page.goto("/snippet");
  const version = await page.evaluate(
    async (url) => (await fetch(url)).headers.get("X-NoJS-Version"),
    `${config.metadata.worker}/latest/no.js?from=page`,
  );
  expect(version).toBe("1.2.3");
});
