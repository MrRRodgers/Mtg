/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { devices, expect, test } from "@playwright/test";
import { database, openSave, savedGame } from "./phoneLayoutState";

test.use({ serviceWorkers: "block" });
const { defaultBrowserType: _browser, ...pixel } = devices["Pixel 7"];
// Actual four-seat Commander save made with the reviewed WASM by legal
// attack declaration and casting Bolt; debug only provided setup permanents.
const save = gunzipSync(readFileSync(new URL("./fixtures/commanderCombatUndoSave.json.gz", import.meta.url))).toString("utf8");
const cards = { ...database };
for (const name of ["prodigal sorcerer", "grizzly bears", "lightning bolt", "baral, chief of compliance",
  "rograkh, son of rohgahh", "isamaru, hound of konda", "hope of ghirapur", "wastes", "plains"]) {
  const record = readFileSync(new URL(`../../crates/engine/tests/fixtures/integration_cards/${name[0]}.jsonl`, import.meta.url), "utf8")
    .split("\n").find(line => line.startsWith(`{"key":${JSON.stringify(name)},`));
  if (!record) throw new Error("Missing fixture card: " + name);
  Object.assign(cards, { [name]: JSON.parse(record).card });
}
for (const mobile of [false, true]) {
  test.describe(mobile ? "combat undo on phone" : "combat undo on desktop", () => {
    test.use(mobile ? pixel : { viewport: { width: 1440, height: 900 }, hasTouch: false });
    test("undo accidental tapped creature response while preserving attackers and earlier spell", async ({ page }) => {
      test.setTimeout(180_000);
      await page.route("**/audio/**", route => route.abort());
      const dialogs: string[] = [];
      page.on("dialog", async dialog => { dialogs.push(dialog.message()); await dialog.dismiss(); });
      await openSave(page, save, "auto", {}, cards);
      const poll = { timeout: 60_000, intervals: [500, 1000, 1500] };
      const press = async (locator: ReturnType<typeof page.locator>) => mobile ? locator.tap({ timeout: 20_000 }) : locator.click({ timeout: 20_000 });
      console.log("COMBAT_UNDO_BOARD_LOADED", mobile);
      const initial = await savedGame(page);
      console.log("COMBAT_UNDO_INITIAL_SAVED", mobile);
      expect(initial.phase).toBe("DeclareAttackers");
      expect(initial.stack.map(s => s.source_id)).toEqual([403]);
      expect(initial.objects[401].tapped).toBe(false);
      // On a compact phone, the earlier spell opens the stack panel over the
      // battlefield. Collapse it using the same control a player uses, without
      // passing priority or removing any stack entries.
      if (mobile) {
        const collapse = page.getByRole("button", { name: "Collapse stack panel" });
        if (await collapse.isVisible()) await press(collapse);
      }
      const source = page.locator('[data-permanent-card="401"]');
      await expect(source).toBeVisible();
      await press(source);
      console.log("COMBAT_UNDO_ACTIVATION_TAPPED", mobile);
      const target = page.locator('[data-permanent-card="402"]');
      await expect(page.locator("[data-targeting-prompt]")).toBeVisible({ timeout: 30_000 });
      await press(target);
      console.log("COMBAT_UNDO_TARGET_TAPPED", mobile);
      await expect.poll(async () => (await savedGame(page)).objects[401]?.tapped, poll).toBe(true);
      await expect.poll(async () => (await savedGame(page)).stack.map(s => s.source_id), poll).toEqual([403, 401]);
      const undo = page.locator("[data-undo-button]");
      await expect(undo).toBeEnabled({ timeout: 30_000 });
      await press(undo);
      console.log("COMBAT_UNDO_PRESSED", mobile);
      await expect.poll(async () => (await savedGame(page)).objects[401]?.tapped, poll).toBe(false);
      const restored = await savedGame(page);
      expect(restored.turn_number).toBe(initial.turn_number);
      expect(restored.phase).toBe(initial.phase);
      expect(restored.stack).toEqual(initial.stack);
      expect(restored.combat).toEqual(initial.combat);
      expect(restored.waiting_for).toEqual(initial.waiting_for);
      expect(dialogs).toEqual([]);
      await expect(undo).not.toBeVisible();
    });
  });
}
