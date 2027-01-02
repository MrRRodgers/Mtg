import { devices, expect, test, type Page } from "@playwright/test";
import { BOLT_SAVE, database, openSave, openScene, savedGame } from "./phoneLayoutState";

test.use({ ...devices["Pixel 7"], serviceWorkers: "block" });

async function openGameMenu(page: Page) {
  const menu = page.getByRole("button", { name: "Game menu", exact: true });
  await expect(menu).toBeVisible();
  if (await menu.getAttribute("aria-expanded") !== "true") await menu.tap();
  return menu;
}

test("a four-seat Android match survives fullscreen exit, lifecycle freeze and in-tab reload", async ({ page, context }) => {
  await openScene(page, "board", 4);
  const before = await savedGame(page);
  const url = page.url();
  expect(before.players).toHaveLength(4);
  await openGameMenu(page);
  await page.getByRole("button", { name: "Enter fullscreen" }).tap();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await page.getByRole("button", { name: "Exit fullscreen" }).tap();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await openGameMenu(page);
  await page.getByRole("button", { name: "Game menu", exact: true }).tap();

  // The CDP lifecycle state models a suspended browser tab with the engine
  // and page resident; the OS's physical mobile GPU cannot be emulated here.
  const cdp = await context.newCDPSession(page);
  const other = await context.newPage();
  await other.goto("about:blank");
  await other.bringToFront();
  await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
  await cdp.send("Page.setWebLifecycleState", { state: "active" });
  await page.bringToFront();
  await other.close();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByTestId("player-area-0")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByTestId("player-area-0")).toBeVisible({ timeout: 90000 });
  expect(page.url()).toBe(url);
  const after = await savedGame(page);
  expect(after.turn_number).toBe(before.turn_number);
  expect(after.players.map((player) => player.life)).toEqual(before.players.map((player) => player.life));
  expect(after.players[0].hand).toEqual(before.players[0].hand);
  await openGameMenu(page);
  await expect(page.getByRole("button", { name: "Enter fullscreen" })).toBeEnabled();
});

test("opt-in resume requests fullscreen and respects manual exit and reload", async ({ page }) => {
  await openScene(page, "board", 4, "auto", { autoMatchFullscreen: true });
  const before = await savedGame(page);
  expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await openGameMenu(page);
  await page.getByRole("button", { name: "Main Menu", exact: true }).tap();
  const resume = page.getByRole("button", { name: /Resume Game/i });
  await expect(resume).toBeVisible();
  await resume.tap();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await expect(page.getByTestId("player-area-0")).toBeVisible({ timeout: 90000 });
  await openGameMenu(page);
  await page.getByRole("button", { name: "Exit fullscreen" }).tap();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await page.reload();
  await expect(page.getByTestId("player-area-0")).toBeVisible({ timeout: 90000 });
  expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  const after = await savedGame(page);
  expect(after.turn_number).toBe(before.turn_number);
  expect(after.players[0].hand).toEqual(before.players[0].hand);
});

test("Android app-switch fullscreen release preserves the pending choice and a new tab can resume it", async ({ page, context }) => {
  // Match the user's browser path: the game is paused at a real engine choice
  // when Android leaves the fullscreen app. Keep the new tab's fixture routes
  // identical so we also test the actual Resume Game UI, not injected state.
  await context.route(/\/card-data(?:-[0-9a-f]+)?\.json(?:\?.*)?$/, route => route.fulfill({ json: database }));
  await context.route("**/scryfall-data.json", route => route.fulfill({ json: {} }));
  await context.route("**/scryfall-sets.json", route => route.fulfill({ json: {} }));
  await context.route("https://api.scryfall.com/**", route => route.fulfill({ json: { object: "list", total_cards: 0, has_more: false, data: [] } }));
  await openSave(page, BOLT_SAVE, "split");
  const before = await savedGame(page);
  expect(before.players).toHaveLength(4);
  expect(before.waiting_for.type).toBe("TargetSelection");
  await openGameMenu(page);
  await page.getByRole("button", { name: "Enter fullscreen" }).tap();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);

  // Deterministic lifecycle signal: headless Chromium cannot simulate Android
  // app switching or its GPU, but this exercises the actual Fullscreen API.
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  const cdp = await context.newCDPSession(page);
  const other = await context.newPage();
  await other.goto("about:blank");
  await other.bringToFront();
  await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
  await cdp.send("Page.setWebLifecycleState", { state: "active" });
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await other.close();
  await expect(page.getByTestId("player-area-0")).toBeVisible();
  expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  const assertSameChoice = (after: Awaited<ReturnType<typeof savedGame>>) => {
    expect(after.turn_number).toBe(before.turn_number);
    expect(after.players.map(player => player.life)).toEqual(before.players.map(player => player.life));
    expect(after.players[0].hand).toEqual(before.players[0].hand);
    expect(after.waiting_for).toEqual(before.waiting_for);
  };
  assertSameChoice(await savedGame(page));

  // Also model the user's fallback when Chrome's original renderer is lost.
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto("http://127.0.0.1:4178/Mtg/");
  const resume = reopened.getByRole("button", { name: /Resume Game/i });
  await expect(resume).toBeVisible({ timeout: 30000 });
  await resume.tap();
  await expect(reopened.getByTestId("player-area-0")).toBeVisible({ timeout: 90000 });
  assertSameChoice(await savedGame(reopened));
  const choice = reopened.getByRole("button", { name: /^Choose:/ }).first();
  await expect(choice).toBeVisible();
  await choice.tap();
  await expect.poll(async () => (await savedGame(reopened)).stack.some(entry =>
    entry.kind.type === "Spell" && (entry.kind.data.ability?.targets.length ?? 0) > 0,
  )).toBe(true);
});

test("cramped landscape target prompt has a real fullscreen control with no target click-through", async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await openSave(page, BOLT_SAVE);
  const before = await savedGame(page);
  const button = page.locator("[data-targeting-prompt]").getByRole("button", { name: "Enter fullscreen" });
  await expect(button).toBeVisible();
  // Prove the centre is really hit-testable, not a visible overlay that taps
  // the creature underneath it. The target prompt remains live after the tap.
  await expect.poll(() => button.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return rect.width >= 44 && rect.height >= 44 && !!hit && element.contains(hit);
  })).toBe(true);
  const rect = await button.boundingBox();
  if (!rect) throw new Error("fullscreen control has no painted hit surface");
  await page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await expect(page.locator("[data-targeting-prompt]")).toBeVisible();
  const after = await savedGame(page);
  expect(after.waiting_for).toEqual(before.waiting_for);
  expect(after.players.map(player => player.life)).toEqual(before.players.map(player => player.life));
  expect(after.battlefield).toEqual(before.battlefield);
  const enemy = page.locator('[data-permanent-card="4"]');
  await expect(enemy).toBeVisible();
  await enemy.tap();
  await expect.poll(async () => (await savedGame(page)).stack.map(entry =>
    entry.kind.type === "Spell" ? entry.kind.data.ability?.targets : undefined)).toEqual([[{ Object: 4 }]]);
});
