import { devices, expect, test, type Page } from "@playwright/test";
import { openScene, savedGame } from "./phoneLayoutState";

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
