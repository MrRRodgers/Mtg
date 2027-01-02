/// <reference lib="dom" />
import { devices, expect, test } from "@playwright/test";
import { openSave, savedGame, sceneState } from "./phoneLayoutState";
import { expectReach44 } from "./hitTargetReach";

// Load an engine-shaped Discover offer through the shipped saved-game UI.
// The rules engine still owns both answers; this fixture exercises the prompt's
// real rendering and the "put into hand" outcome, not a mocked React page.
function discoverState() {
  const state = sceneState("board", 4);
  const players = state.players as { hand: number[] }[];
  const objects = state.objects as Record<number, { zone: string }>;
  const hit = 900; // Lightning Bolt from the layout fixture.
  players[0].hand = players[0].hand.filter((id) => id !== hit);
  objects[hit].zone = "Exile";
  state.exile = [hit];
  state.waiting_for = {
    type: "CastOffer",
    data: {
      player: 0,
      kind: { type: "Discover", hit_card: hit, exiled_misses: [], source_id: 104, discover_value: 3 },
    },
  };
  return state;
}

test.use({ ...devices["Pixel 7"], serviceWorkers: "block" });

for (const viewport of [
  { width: 839, height: 387 },
  { width: 568, height: 320 },
  { width: 412, height: 839 },
]) {
  test.describe(`Discover card preview on ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test("the card is immediately visible, can be enlarged, and both answers remain reachable", async ({ page }) => {
      await page.route("**/audio/**", route => route.abort());
      await openSave(page, JSON.stringify(discoverState()));
      const dialog = page.getByRole("dialog", { name: "Cast Lightning Bolt?" });
      const preview = dialog.getByRole("button", { name: "View full card: Lightning Bolt" });
      const cast = dialog.getByRole("button", { name: /^Cast Lightning Bolt/ });
      const hand = dialog.getByRole("button", { name: /^Put into hand/ });
      await expect(preview).toBeVisible();
      // Artless network fixtures still render the card's real name and engine
      // rules; don't count only the button label as the preview.
      await expect(preview.getByRole("img", { name: "Lightning Bolt" })).toBeVisible();
      for (const control of [preview, cast, hand]) {
        const rect = (await control.boundingBox())!;
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.y).toBeGreaterThanOrEqual(0);
        expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width + 1);
        expect(rect.y + rect.height).toBeLessThanOrEqual(viewport.height + 1);
        await expectReach44(control);
      }
      await preview.tap();
      const enlarged = page.locator("[data-card-preview]:not(.pointer-events-none)");
      await expect(enlarged).toBeVisible();
      await page.touchscreen.tap(3, 3);
      await expect(enlarged).not.toBeVisible();
      await expect(dialog).toBeVisible();

      await dialog.getByRole("button", { name: "Move dialog out of the way" }).tap();
      await page.getByRole("button", { name: "Restore dialog" }).tap();
      await expect(preview).toBeVisible();
      await hand.tap();
      await expect(dialog).not.toBeVisible();
      await expect.poll(async () => {
        const game = await savedGame(page);
        return game.players[0].hand.some(id => game.objects[id]?.name === "Lightning Bolt");
      }).toBe(true);
    });
  });
}
