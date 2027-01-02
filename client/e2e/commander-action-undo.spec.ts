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
      // On a loaded CI WebKit runner, traced individual operations took
      // 20–32 seconds before the first undo itself. Keep exact state checks,
      // avoid duplicate IDB transactions, and allow the real asynchronous
      // checkpoint to commit rather than expiring mid-action.
      test.setTimeout(480_000);
      const savePoll = { timeout: 60_000, intervals: [1000, 1500, 2500] };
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
      const pressReadyUndo = async () => {
        await expect(undo).toBeEnabled({ timeout: 30_000 });
        await press(undo);
      };
      const playHand = async (id: number, zone: "Battlefield" | "Stack") => {
        const card = page.locator(`[data-drawer-card][data-object-id="${id}"]`);
        if (!await card.isVisible()) await press(hand);
        await expect(card).toBeVisible();
        // WebKit may expose the drawer before its enter transition settles.
        // Require a genuinely hittable card, then the engine's saved zone
        // rather than assuming the drawer visually closes at a fixed time.
        // A lower-row card may be outside the mobile hand's scroll viewport.
        // Use Playwright's real actionability check after scrolling to it.
        await card.scrollIntoViewIfNeeded();
        await card.click({ trial: true });
        await page.waitForTimeout(250);
        await press(card);
        await expect.poll(async () => {
          const saved = await savedGame(page);
          return saved.objects[id]?.zone;
        }, savePoll).toBe(zone);
        const drawer = page.getByRole("dialog", { name: /^Hand \(/ });
        if (await drawer.isVisible()) await press(drawer.getByRole("button", { name: "Close" }));
        await expect(card).not.toBeVisible();
      };
      // Use the real app and real WASM autosaves, not a mocked dispatcher.
      await playHand(904, "Battlefield");
      await expect(undo).toBeVisible();
      await press(page.locator('[data-permanent-card="101"]'));
      await expect.poll(async () => (await savedGame(page)).objects[101]?.tapped, savePoll).toBe(true);
      const afterTap = await savedGame(page);
      await playHand(906, "Stack");
      // The cast and its auto-pay belong to one undo; the prior mana tap
      // and land play remain independent.
      await pressReadyUndo();
      await expect.poll(async () => (await savedGame(page)).objects[906]?.zone, savePoll).toBe("Hand");
      console.log("UNDO_CAST_SAVED");
      let restored = await savedGame(page);
      expect(restored.objects[904]?.zone).toBe("Battlefield");
      expect(restored.objects[101]?.tapped).toBe(true);
      expect(restored.players[0].mana_pool).toEqual(afterTap.players[0].mana_pool);
      await pressReadyUndo();
      await expect.poll(async () => (await savedGame(page)).objects[101]?.tapped, savePoll).toBe(false);
      console.log("UNDO_MANA_SAVED");
      expect((await savedGame(page)).objects[904]?.zone).toBe("Battlefield");
      await pressReadyUndo();
      // Assert the actual battlefield and exhausted history before separately
      // asserting durable IndexedDB state. An ignored click must still fail.
      await expect(page.locator('[data-permanent-card="904"]')).toHaveCount(0, { timeout: 30_000 });
      await expect(undo).not.toBeVisible({ timeout: 30_000 });
      console.log("UNDO_LAND_LIVE");
      await expect.poll(async () => (await savedGame(page)).objects[904]?.zone, savePoll).toBe("Hand");
      console.log("UNDO_LAND_SAVED");
      await expect(undo).not.toBeVisible();
      expect(unexpectedDialogs, "each deliberate move must undo without a large-rewind prompt").toEqual([]);
      restored = await savedGame(page);
      expect(restored.objects[906]?.zone).toBe("Hand");
      expect(restored.lands_played_this_turn).toBe(state.lands_played_this_turn ?? 0);
    });
  });
}
