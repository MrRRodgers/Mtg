/// <reference lib="dom" />
import { devices, expect, test, type Page } from "@playwright/test";
import { openSave, savedGame, sceneState } from "./phoneLayoutState";
import { expectReach44 } from "./hitTargetReach";

test.use({ ...devices["Pixel 7"], serviceWorkers: "block" });
const cardId = 980;

function botReadyToCast() {
  const state = sceneState("board", 2);
  const objects = state.objects as Record<number, Record<string, unknown>>;
  const players = state.players as { hand: number[]; library: number[] }[];
  // One actual public Sol Ring to be cast from the opponent's private hand.
  // Its source is hidden on import and revealed by the real engine cast.
  objects[cardId] = { ...objects[113], id: cardId, card_id: cardId, zone: "Hand",
    name: "Sol Ring", base_name: "Sol Ring", owner: 1, controller: 1,
    entered_battlefield_turn: null, tapped: false };
  players[1].hand = [cardId];
  state.active_player = 1;
  state.priority_player = 0;
  state.priority_passes = [];
  state.waiting_for = { type: "Priority", data: { player: 0 } };
  state.phase = "PreCombatMain";
  state.next_object_id = 1100;
  return JSON.stringify(state);
}

async function pass(page: Page) {
  const button = page.getByRole("button", { name: "Pass Priority", exact: true });
  await expect(button).toBeEnabled();
  await button.tap();
}

for (const viewport of [{ width: 839, height: 387 }, { width: 412, height: 839 }]) {
  test(`bot spell remains readable, skips without passing, and does not replay at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openSave(page, botReadyToCast(), "auto", {
      animationSpeedMultiplier: 1, pacingMultipliers: { effects: 1, combat: 1, banners: 1 },
      priorityPassingMode: "FullControl", collapseSupport: "off",
    });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const preview = page.getByTestId("opponent-spell-preview");
    await expect(preview).toHaveCount(0);
    await pass(page);
    await expect(page.locator(`[data-stack-entry="${cardId}"]`)).toBeVisible({ timeout: 20_000 });
    await expect(preview).toHaveCount(0);
    await pass(page);
    await expect(preview).toBeVisible({ timeout: 20_000 });
    await expect(preview.getByText("Sol Ring", { exact: true }).first()).toBeVisible();
    await expect(preview).toBeInViewport({ ratio: 0.98 });
    const skip = preview.getByRole("button", { name: "Skip opponent card preview" });
    await expectReach44(skip);
    await expect(skip).toBeInViewport({ ratio: 0.98 });
    expect(await skip.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })).toBe(true);
    // The next real priority remains independent of the notice, and the skip
    // must not change the engine's pass mode or advance the game.
    await expect.poll(async () => {
      const game = await savedGame(page);
      return { zone: game.objects[String(cardId)]?.zone, waiting: game.waiting_for, stack: game.stack.length };
    }).toEqual({ zone: "Battlefield", waiting: { type: "Priority", data: { player: 0 } }, stack: 0 });
    await expect(preview).toContainText(/Add/);
    await expect(page.getByRole("button", { name: "Pass Priority", exact: true })).toBeEnabled();
    const before = await savedGame(page);
    // Readable for longer than the usual stack exit animation, rather than
    // a single-frame flash. The actual priority remains available throughout.
    await page.waitForTimeout(1000);
    await expect(preview).toBeVisible();
    await skip.tap();
    await expect(preview).toHaveCount(0);
    expect(await savedGame(page)).toEqual(before);
    await page.reload();
    await expect(page.locator("[data-testid=player-area-0]")).toBeVisible({ timeout: 90_000 });
    await expect(preview).toHaveCount(0);
  });
}
