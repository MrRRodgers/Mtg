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
      // WebKit can publish the live board well before the asynchronous IDB
      // checkpoint write commits. Keep the exact persisted-state assertions,
      // but wait for the real write rather than a five-second default.
      test.setTimeout(240_000);
      await page.route("**/audio/**", route => route.abort());
      const unexpectedDialogs: string[] = [];
      page.on("dialog", async dialog => { unexpectedDialogs.push(dialog.message()); console.log("UNEXPECTED_UNDO_DIALOG", dialog.message()); await dialog.dismiss(); });
      const state = sceneState("board", 4);
      const objects = state.objects as Record<number, Record<string, unknown>>;
      // Grizzly Bears is a genuine 1G creature; use the same fixture
      // card definition already on the board, with a distinct hand identity.
      objects[906] = { ...objects[105], id: 906, card_id: 906, zone: "Hand" };
      page.on("console", msg => { const line = msg.text(); if (/UNDO_CLICK|\[undo\]|stale|\[saveGame\]|save worker|recover|\[dispatch\]/i.test(line)) console.log("BROWSER", msg.type(), line.slice(0, 1000)); });
      page.on("pageerror", err => console.log("BROWSER_ERROR", err.message));
      await openSave(page, JSON.stringify(state));
      await page.evaluate(() => {
        document.addEventListener("click", event => {
          const element = event.target instanceof Element ? event.target : null;
          if (element?.closest("[data-undo-button]")) {
            console.log("UNDO_CLICK", JSON.stringify({
              time: performance.now(),
              land: !!document.querySelector('[data-permanent-card="904"]'),
              undo: !!document.querySelector("[data-undo-button]"),
            }));
          }
        }, true);
      });
      const hand = page.getByRole("button", { name: /^View full hand/ }).first();
      const undo = page.locator("[data-undo-button]");
      const press = async (locator: ReturnType<typeof page.locator>) => mobile ? locator.tap() : locator.click();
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
        }, { timeout: 35000 }).toBe(zone);
        const drawer = page.getByRole("dialog", { name: /^Hand \(/ });
        if (await drawer.isVisible()) await press(drawer.getByRole("button", { name: "Close" }));
        await expect(card).not.toBeVisible();
      };
      // Use the real app and real WASM autosaves, not a mocked dispatcher.
      await playHand(904, "Battlefield");
      await expect.poll(async () => (await savedGame(page)).objects[904]?.zone, { timeout: 35000 }).toBe("Battlefield");
      await expect(undo).toBeVisible();
      await press(page.locator('[data-permanent-card="101"]'));
      await expect.poll(async () => (await savedGame(page)).objects[101]?.tapped, { timeout: 35000 }).toBe(true);
      const afterTap = await savedGame(page);
      await playHand(906, "Stack");
      await expect.poll(async () => (await savedGame(page)).objects[906]?.zone, { timeout: 35000 }).toBe("Stack");
      // The cast and its auto-pay belong to one undo; the prior mana tap
      // and land play remain independent.
      await press(undo);
      await expect.poll(async () => (await savedGame(page)).objects[906]?.zone, { timeout: 35000 }).toBe("Hand");
      console.log("UNDO_CAST_SAVED");
      let restored = await savedGame(page);
      expect(restored.objects[904]?.zone).toBe("Battlefield");
      expect(restored.objects[101]?.tapped).toBe(true);
      expect(restored.players[0].mana_pool).toEqual(afterTap.players[0].mana_pool);
      await press(undo);
      await expect.poll(async () => (await savedGame(page)).objects[101]?.tapped, { timeout: 35000 }).toBe(false);
      console.log("UNDO_MANA_SAVED");
      expect((await savedGame(page)).objects[904]?.zone).toBe("Battlefield");
      await press(undo);
      try {
        await expect.poll(async () => (await savedGame(page)).objects[904]?.zone, { timeout: 35000 }).toBe("Hand");
      } catch (error) {
        const live = await page.evaluate(() => ({
          landVisible: !!document.querySelector('[data-permanent-card="904"]'),
          undoVisible: !!document.querySelector("[data-undo-button]"),
          body: document.body.innerText.slice(0, 4500),
        }));
        const actual = await savedGame(page);
        console.log("UNDO_LAND_FAILURE", JSON.stringify({ live, savedZone: actual.objects[904]?.zone, phase: actual.phase, turn: actual.turn_number, unexpectedDialogs }));
        throw error;
      }
      console.log("UNDO_LAND_SAVED");
      await expect(undo).not.toBeVisible();
      expect(unexpectedDialogs, "each deliberate move must undo without a large-rewind prompt").toEqual([]);
      restored = await savedGame(page);
      expect(restored.objects[906]?.zone).toBe("Hand");
      expect(restored.lands_played_this_turn).toBe(state.lands_played_this_turn ?? 0);
    });
  });
}
