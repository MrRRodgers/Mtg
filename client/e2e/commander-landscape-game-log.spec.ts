/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test";
import { openSave, sceneState } from "./phoneLayoutState";

test.use({ hasTouch: true, serviceWorkers: "block" });

async function openLog(page: Page) {
  await page.getByRole("button", { name: "Game menu", exact: true }).tap();
  await page.getByRole("button", { name: "Open Game Log", exact: true }).tap();
  await expect(page.locator("[data-game-log-panel]")).toBeVisible();
}

async function geometry(page: Page) {
  return page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>("[data-game-log-panel]")!;
    const list = panel.querySelector<HTMLElement>('[role="region"]')!;
    const body = list.parentElement!;
    const r = panel.getBoundingClientRect(), l = list.getBoundingClientRect(), b = body.getBoundingClientRect();
    return {
      height: r.height,
      width: r.width,
      viewportHeight: innerHeight,
      bottom: r.bottom,
      visibleList: Math.max(0, Math.min(l.bottom, b.bottom, r.bottom, innerHeight) - Math.max(l.top, b.top, r.top, 0)),
      position: getComputedStyle(panel).position,
    };
  });
}

test("landscape game log exposes a full reading area without moving the board", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 369 });
  await page.route("**/audio/**", route => route.abort());
  await openSave(page, JSON.stringify(sceneState("board", 4)), "split");
  const board = page.locator("[data-game-board-column]");
  const before = (await board.boundingBox())!;
  await openLog(page);
  const panel = page.locator("[data-game-log-panel]");
  await panel.getByRole("button", { name: "Details", exact: true }).tap();
  await expect(panel.getByRole("button", { name: "Details", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => {
    const g = await geometry(page);
    return g.visibleList;
  }).toBeGreaterThanOrEqual(145);
  const g = await geometry(page);
  expect(g.position).toBe("fixed");
  expect(g.height).toBeGreaterThanOrEqual(g.viewportHeight * .85);
  expect(g.bottom).toBeLessThanOrEqual(g.viewportHeight + 1);
  const whileOpen = (await board.boundingBox())!;
  for (const key of ["x", "y", "width", "height"] as const) expect(Math.abs(whileOpen[key] - before[key])).toBeLessThanOrEqual(1);
  await expect(panel.getByRole("button", { name: /Copy \d+ filtered log entr/ })).toBeVisible();
  await expect(panel.getByRole("button", { name: /Export \d+ filtered log entr/ })).toBeVisible();
  await panel.getByRole("button", { name: /^Filters/ }).tap();
  await expect(panel.getByRole("searchbox", { name: "Search game log" })).toBeVisible();
  await panel.getByRole("searchbox", { name: "Search game log" }).fill("Pantlaza");
  await panel.getByRole("button", { name: /^Filters/ }).tap();
  await panel.getByRole("button", { name: "Close game log", exact: true }).tap();
  await expect(panel).toHaveCount(0);
  const after = (await board.boundingBox())!;
  for (const key of ["x", "y", "width", "height"] as const) expect(Math.abs(after[key] - before[key])).toBeLessThanOrEqual(1);
});

test("portrait keeps its existing docked log and close control", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/audio/**", route => route.abort());
  await openSave(page, JSON.stringify(sceneState("board", 4)), "split");
  await openLog(page);
  const g = await geometry(page);
  expect(g.position).toBe("relative");
  expect(g.height).toBeLessThanOrEqual(g.viewportHeight * .51);
  await page.locator("[data-game-log-panel]").getByRole("button", { name: "Close game log", exact: true }).tap();
  await expect(page.locator("[data-game-log-panel]")).toHaveCount(0);
});
