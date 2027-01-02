/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { devices, expect, test } from "@playwright/test";
import { database, openSave, savedGame } from "./phoneLayoutState";

test.use({ serviceWorkers: "block" });
const { defaultBrowserType: _browser, ...pixel } = devices["Pixel 7"];
// This is a real four-seat Commander engine export: seat 2 casts Dan Lewis on
// its own main phase; seat 0 must choose a target for Kaervek the Merciless.
const save = gunzipSync(readFileSync(new URL("./fixtures/commanderKaervekUndoSave.json.gz", import.meta.url))).toString("utf8");
const cards = { ...database };
for (const name of ["kaervek the merciless", "kederekt parasite", "grizzly bears", "dan lewis",
  "isamaru, hound of konda", "rograkh, son of rohgahh", "hope of ghirapur", "swamp", "mountain", "plains", "wastes"]) {
  const record = readFileSync(new URL(`../../crates/engine/tests/fixtures/integration_cards/${name[0]}.jsonl`, import.meta.url), "utf8")
    .split("\n").find(line => line.startsWith(`{"key":${JSON.stringify(name)},`));
  if (!record) throw new Error("Missing fixture card: " + name);
  Object.assign(cards, { [name]: JSON.parse(record).card });
}
for (const mobile of [false, true]) {
  test.describe(mobile ? "phone triggered target undo" : "desktop triggered target undo", () => {
    test.use(mobile ? pixel : { viewport: { width: 1440, height: 900 }, hasTouch: false });
    test("undo a lethal accidental Kaervek target on another player's turn, then select a different target", async ({ page }) => {
      test.setTimeout(240_000);
      const poll = { timeout: 60_000, intervals: [250, 500, 1000] };
      await page.route("**/audio/**", route => route.abort());
      const dialogs: string[] = [];
      page.on("dialog", async dialog => { dialogs.push(dialog.message()); await dialog.accept(); });
      await openSave(page, save, "auto", { priorityPassingMode: "SkipLowUseWindows", phaseStops: [] }, cards);
      const initial = await savedGame(page);
      expect(initial.active_player).toBe(2);
      expect(initial.phase).toBe("PreCombatMain");
      expect(initial.waiting_for.type).toBe("TriggerTargetSelection");
      expect(initial.objects[402].zone).toBe("Battlefield");
      expect(initial.objects[403].zone).toBe("Battlefield");
      const undo = page.locator("[data-undo-button]");
      await expect(undo).not.toBeVisible();
      const press = async (locator: ReturnType<typeof page.locator>) => mobile ? locator.tap({ timeout: 30_000 }) : locator.click({ timeout: 30_000 });
      const collapse = page.getByRole("button", { name: "Collapse stack panel" });
      if (await collapse.isVisible()) await press(collapse);
      const own = page.locator('[data-permanent-card="402"]');
      await expect(own).toBeVisible();
      await press(own);
      // No manual passes: those are distinct undo steps. The engine and bot
      // loops resolve this actual trigger while the human auto-passes.
      await expect.poll(async () => (await savedGame(page)).objects[402]?.zone, poll).toBe("Graveyard");
      console.log("KAERVEK_ACCIDENTAL_TARGET_RESOLVED", mobile);
      await expect(undo).toBeEnabled({ timeout: 30_000 });
      await press(undo);
      await expect.poll(async () => (await savedGame(page)).objects[402]?.zone, poll).toBe("Battlefield");
      const restored = await savedGame(page);
      expect(restored.active_player).toBe(initial.active_player);
      expect(restored.turn_number).toBe(initial.turn_number);
      expect(restored.phase).toBe(initial.phase);
      expect(restored.waiting_for).toEqual(initial.waiting_for);
      expect(restored.stack).toEqual(initial.stack);
      expect(restored.players.map(p => p.life)).toEqual(initial.players.map(p => p.life));
      await expect(own).toBeVisible();
      await expect(undo).not.toBeVisible();
      console.log("KAERVEK_PENDING_OFFER_RESTORED", mobile);
      // The surviving own creature is not altered by choosing a different
      // target. On a focused phone board, navigate once to the opponent's
      // seat without targeting the player or changing the actual offer.
      if (await collapse.isVisible()) await press(collapse);
      const alt = page.locator('[data-permanent-card="403"]');
      if (mobile && !await alt.isVisible()) {
        const focus = page.getByRole("button", { name: "View Isamaru's board (click again to target Isamaru)", exact: true });
        await expect(focus).toBeVisible();
        await press(focus);
        await expect(alt).toBeVisible({ timeout: 30_000 });
        const focused = await savedGame(page);
        expect(focused.waiting_for).toEqual(initial.waiting_for);
        expect(focused.stack).toEqual(initial.stack);
        expect(focused.players.map(p => p.life)).toEqual(initial.players.map(p => p.life));
      }
      await expect(alt).toBeVisible();
      await press(alt);
      await expect.poll(async () => (await savedGame(page)).objects[403]?.zone, poll).toBe("Graveyard");
      expect((await savedGame(page)).objects[402].zone).toBe("Battlefield");
      console.log("KAERVEK_ALTERNATE_TARGET_RESOLVED", mobile, dialogs);
      // A large actual rewind may legitimately ask confirmation if many bot
      // actions landed, but the exact turn/phase assertions above must pass.
      expect(dialogs.length).toBeLessThanOrEqual(1);
      if (dialogs.length) expect(dialogs[0]).toContain(`Undo this target choice on turn ${initial.turn_number} (Main Phase 1)`);
    });
  });
}
