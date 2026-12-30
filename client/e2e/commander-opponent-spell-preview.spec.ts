/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { devices, expect, test, type Page } from "@playwright/test";
import { savedGame } from "./phoneLayoutState";
import { expectReach44 } from "./hitTargetReach";

test.use({ ...devices["Pixel 7"], serviceWorkers: "block" });
const cardId = 104;
const save = readFileSync(new URL("./fixtures/opponentSpellPreviewSave.json", import.meta.url), "utf8");
const cards = JSON.parse(readFileSync(new URL("./fixtures/opponentSpellPreviewCards.json", import.meta.url), "utf8"));

// This is a genuine engine-produced pending cast. Starting on the required
// AI target choice avoids letting Medium AI randomly decline an optional cast.
async function openBotSave(page: Page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.route(/\/card-data(?:-[0-9a-f]+)?\.json(?:\?.*)?$/, route => route.fulfill({ json: cards }));
  await page.route("**/scryfall-data.json", route => route.fulfill({ json: {} }));
  await page.route("**/scryfall-sets.json", route => route.fulfill({ json: {} }));
  await page.route("https://api.scryfall.com/**", route => route.fulfill({ json: { object: "list", total_cards: 0, has_more: false, data: [] } }));
  await page.addInitScript(() => {
    localStorage.setItem("phase-preferences", JSON.stringify({
      version: 42,
      state: { language: "en", nativeEngineEnabled: false, boardBackground: "none",
        animationSpeedMultiplier: 1, pacingMultipliers: { effects: 1, combat: 1, banners: 1 },
        masterVolume: 0, sfxVolume: 0, musicVolume: 0, priorityPassingMode: "FullControl",
        dismissedFlowHelpNudge: true, dismissedSandboxToolsNudge: true,
        dismissedReportCardNudge: true, multiplayerSplitLayoutNudgeDismissed: true,
        logPanelLastChoice: "closed", multiplayerBoardLayout: "auto", collapseSupport: "off" },
    }));
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Load Game State", exact: true }).click();
  await page.getByRole("textbox").fill(save);
  await page.getByRole("button", { name: "Load", exact: true }).click();
  await expect(page.locator("[data-testid=player-area-0]")).toBeVisible({ timeout: 90_000 });
}

async function pass(page: Page) {
  const button = page.getByRole("button", { name: "Pass Priority", exact: true });
  await expect(button).toBeEnabled();
  await button.tap();
}

for (const viewport of [{ width: 839, height: 387 }, { width: 412, height: 839 }]) {
  test(`bot spell remains readable, skips without passing, and does not replay at ${viewport.width}×${viewport.height}`, async ({ page, browserName }) => {
    await page.setViewportSize(viewport);
    await openBotSave(page);
    const preview = page.getByTestId("opponent-spell-preview");
    // The resumed pending cast was never artificially made public. The actual
    // AI must choose a target, complete the cast and hand priority to the human.
    await expect.poll(async () => {
      const game = await savedGame(page);
      return { zone: game.objects[String(cardId)]?.zone, waiting: game.waiting_for, stack: game.stack.map(s => s.source_id) };
    }).toEqual({ zone: "Stack", waiting: { type: "Priority", data: { player: 0 } }, stack: [cardId] });
    await expect(page.locator(`[data-stack-entry="${cardId}"]`)).toBeVisible();
    await expect(preview).toHaveCount(0);
    await pass(page);
    await expect(preview).toBeVisible({ timeout: 20_000 });
    await expect(preview.getByText("Lightning Bolt", { exact: true }).first()).toBeVisible();
    await expect(preview).toBeInViewport({ ratio: 0.98 });
    const skip = preview.getByRole("button", { name: "Skip opponent card preview" });
    await expectReach44(skip);
    await expect(skip).toBeInViewport({ ratio: 0.98 });
    expect(await skip.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })).toBe(true);
    await expect.poll(async () => {
      const game = await savedGame(page);
      return { zone: game.objects[String(cardId)]?.zone, waiting: game.waiting_for, stack: game.stack.length };
    }).toEqual({ zone: "Graveyard", waiting: { type: "Priority", data: { player: 0 } }, stack: 0 });
    await expect(preview).toContainText(/deals 3 damage to any target/);
    await expect(page.getByRole("button", { name: "Pass Priority", exact: true })).toBeEnabled();
    const before = await savedGame(page);
    await page.waitForTimeout(1000);
    await expect(preview).toBeVisible();
    await page.screenshot({ path: `test-results/opponent-spell-preview-${browserName}-${viewport.width}.png` });
    await skip.tap();
    await expect(preview).toHaveCount(0);
    expect(await savedGame(page)).toEqual(before);
    await page.reload();
    await expect(page.locator("[data-testid=player-area-0]")).toBeVisible({ timeout: 90_000 });
    await expect(preview).toHaveCount(0);
  });
}
