import { expect, test, type Locator, type Page } from "@playwright/test";

const categories = ["Gameplay", "AI Opponents", "Experimental", "Visual", "Pacing", "Audio", "Multiplayer", "Data"];

async function openSettings(page: Page) {
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Commander Table" })).toBeVisible({ timeout: 30000 });
  await page.getByRole("button", { name: "Settings", exact: true }).and(page.getByTitle("Settings", { exact: true })).click();
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}
async function hitButton(button: Locator) {
  await button.scrollIntoViewIfNeeded();
  // The existing portrait navigation snaps to category starts horizontally.
  // Explicitly align to that snap point rather than settling halfway between categories.
  await button.evaluate(element => {
    if (element.parentElement?.tagName === "NAV" && getComputedStyle(element.parentElement).flexDirection === "row") {
      element.scrollIntoView({ block: "nearest", inline: "start" });
    }
  });
  await expect(button).toBeInViewport({ ratio: 0.95 });
  expect(await button.evaluate((element) => {
    const r = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  })).toBe(true);
}
async function swipeUp(page: Page, target: Locator) {
  const r = (await target.boundingBox())!;
  const x = r.x + r.width / 2;
  const y = r.y + r.height * 0.8;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 12; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - r.height * 0.6 * i / 12 }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

for (const viewport of [{ width: 852, height: 393 }, { width: 568, height: 320 }]) {
  test.describe(`landscape ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 1, serviceWorkers: "block" });
    test("the settings categories and content scroll independently", async ({ page }) => {
      const dialog = await openSettings(page);
      const sidebar = dialog.locator("aside");
      const nav = sidebar.locator("nav");
      const content = sidebar.locator("+ div");
      await expect(nav.getByRole("button")).toHaveCount(categories.length);
      expect(await sidebar.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
      await expect.poll(() => sidebar.evaluate(el => getComputedStyle(el).overflowY)).toBe("auto");

      // A genuine mobile gesture in the left sidebar must move it without scrolling the content.
      const rightStart = await content.evaluate(el => el.scrollTop);
      await swipeUp(page, sidebar);
      await expect.poll(() => sidebar.evaluate(el => el.scrollTop)).toBeGreaterThan(15);
      expect(await content.evaluate(el => el.scrollTop)).toBe(rightStart);

      // A genuine mobile gesture in the right pane must scroll independently.
      await page.waitForTimeout(400); // settle touch momentum before checking independent panes
      const leftStart = await sidebar.evaluate(el => el.scrollTop);
      await swipeUp(page, content);
      await expect.poll(() => content.evaluate(el => el.scrollTop)).toBeGreaterThan(rightStart + 15);
      expect(await sidebar.evaluate(el => el.scrollTop)).toBe(leftStart);

      for (const name of categories) {
        const button = nav.getByRole("button", { name, exact: true });
        await hitButton(button);
        await button.tap();
        await expect(button).toHaveAttribute("aria-current", "true");
      }
      await hitButton(sidebar.getByRole("button", { name: "Troubleshooting", exact: true }));
      if (viewport.width >= 768) {
        await hitButton(sidebar.getByRole("button", { name: "Reset all preferences", exact: true }));
      } else {
        await hitButton(content.getByRole("button", { name: "Reset all preferences", exact: true }));
      }
      const close = dialog.getByRole("button", { name: "Close Settings", exact: true });
      await hitButton(close);
      await close.tap();
      await expect(dialog).toBeHidden();
    });
  });
}

for (const viewport of [{ width: 393, height: 852 }, { width: 1440, height: 900 }]) {
  test.describe(`control ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, serviceWorkers: "block" });
    test("all settings categories remain reachable", async ({ page }) => {
      const dialog = await openSettings(page);
      const sidebar = dialog.locator("aside");
      const nav = sidebar.locator("nav");
      const content = sidebar.locator("+ div");
      expect(await nav.evaluate(el => getComputedStyle(el).flexDirection)).toBe(viewport.width < 768 ? "row" : "column");
      const initial = await sidebar.boundingBox();
      expect(initial).not.toBeNull();
      // Gameplay has consistently long content; Data can legitimately fit on
      // a desktop. Exercise real scrolling where overflow actually exists.
      await expect.poll(() => content.evaluate(el => getComputedStyle(el).overflowY)).toBe("auto");
      await expect.poll(() => content.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(15);
      const leftStart = await sidebar.evaluate(el => el.scrollTop);
      await content.hover();
      await page.mouse.wheel(0, 240);
      await expect.poll(() => content.evaluate(el => el.scrollTop)).toBeGreaterThan(15);
      expect(await sidebar.evaluate(el => el.scrollTop)).toBe(leftStart);
      for (const name of categories) {
        const button = nav.getByRole("button", { name, exact: true });
        await hitButton(button);
        await button.click();
        await expect(button).toHaveAttribute("aria-current", "true");
      }
      await hitButton(content.getByRole("button", { name: /^Export backup/ }));
      await hitButton(content.getByRole("button", { name: /^Import backup/ }));
      const close = dialog.getByRole("button", { name: "Close Settings", exact: true });
      await hitButton(close);
      await close.click();
      await expect(dialog).toBeHidden();
    });
  });
}
