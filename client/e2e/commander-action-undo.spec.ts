/// <reference lib="dom" />
import { devices, expect, test } from "@playwright/test";
import { openSave, savedGame, sceneState } from "./phoneLayoutState";

test.use({ serviceWorkers: "block" });
const { defaultBrowserType: _browser, ...pixel } = devices["Pixel 7"];
for (const mobile of [false, true]) {
  test.describe(mobile ? "mobile action undo" : "desktop action undo", () => {
    const device = mobile ? pixel : { viewport: { width: 1440, height: 900 }, hasTouch: false };
    test.use(device);
    test("land, mana and creature spell undo one deliberate move at a time", async ({ page }) => {
      await page.route("**/audio/**", route => route.abort());
      const unexpectedDialogs: string[] = [];
      page.on("dialog", async dialog => { unexpectedDialogs.push(dialog.message()); console.log("UNEXPECTED_UNDO_DIALOG", dialog.message()); await dialog.dismiss(); });
      const state = sceneState("board", 4);
      const objects = state.objects as Record<number, Record<string, unknown>>;
      // Grizzly Bears is a genuine 1G creature; use the same fixture
      // card definition already on the board, with a distinct hand identity.
      objects[906] = { ...objects[105], id: 906, card_id: 906, zone: "Hand" };
      await openSave(page, JSON.stringify(state));
      const hand = page.getByRole("button", { name: /^View full hand/ }).first();
      const undo = page.locator("[data-undo-button]");
      const press = async (locator: ReturnType<typeof page.locator>) => mobile ? locator.tap() : locator.click();
      const playHand = async (id: number) => {
        const card = page.locator(`[data-drawer-card][data-object-id="${id}"]`);
        if (!await card.isVisible()) await press(hand);
        await expect(card).toBeVisible();
        await press(card);
        await expect(card).not.toBeVisible();
      };
      // Use the real app and real WASM autosaves, not a mocked dispatcher.
      await playHand(904);
      await expect.poll(async () => (await savedGame(page)).objects[904]?.zone).toBe("Battlefield");
      await expect(undo).toBeVisible();
      await press(page.locator('[data-permanent-card="101"]'));
      await expect.poll(async () => (await savedGame(page)).objects[101]?.tapped).toBe(true);
      const afterTap = await savedGame(page);
      await playHand(906);
      await expect.poll(async () => (await savedGame(page)).objects[906]?.zone).toBe("Stack");
      // The cast and its auto-pay belong to one undo; the prior mana tap
      // and land play remain independent.
      await press(undo);
      await expect.poll(async () => (await savedGame(page)).objects[906]?.zone).toBe("Hand");
      let restored = await savedGame(page);
      expect(restored.objects[904]?.zone).toBe("Battlefield");
      expect(restored.objects[101]?.tapped).toBe(true);
      expect(restored.players[0].mana_pool).toEqual(afterTap.players[0].mana_pool);
      await press(undo);
      await expect.poll(async () => (await savedGame(page)).objects[101]?.tapped).toBe(false);
      expect((await savedGame(page)).objects[904]?.zone).toBe("Battlefield");
      await press(undo);
      await expect.poll(async () => (await savedGame(page)).objects[904]?.zone).toBe("Hand");
      await expect(undo).not.toBeVisible();
      expect(unexpectedDialogs, "each deliberate move must undo without a large-rewind prompt").toEqual([]);
      restored = await savedGame(page);
      expect(restored.objects[906]?.zone).toBe("Hand");
      expect(restored.lands_played_this_turn).toBe(state.lands_played_this_turn ?? 0);
    });
  });
}
