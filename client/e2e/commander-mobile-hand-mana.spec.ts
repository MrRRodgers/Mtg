/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { devices, expect, test } from "@playwright/test";
import { openSave, sceneState } from "./phoneLayoutState";

function abilitiesOf(letter: string, name: string): object[] {
  const fixture = readFileSync(new URL(`../../crates/engine/tests/fixtures/integration_cards/${letter}.jsonl`, import.meta.url), "utf8");
  const row = fixture.split("\n").find(line => line.startsWith(`{"key":"${name}",`));
  if (!row) throw new Error(`No fixture for ${name}`);
  return JSON.parse(row).card.abilities;
}

function manaState() {
  const state = sceneState("board", 4);
  const objects = state.objects as Record<number, Record<string, unknown>>;
  const solRing = abilitiesOf("s", "sol ring");
  const birds = abilitiesOf("b", "birds of paradise");
  const elves = abilitiesOf("l", "llanowar elves");
  for (const [id, abilities] of [[103, solRing], [109, birds], [106, elves]] as const) {
    objects[id].abilities = abilities;
    objects[id].base_abilities = abilities;
  }
  // Second artifact is already tapped; the first is an untapped real Sol Ring.
  objects[180] = { ...objects[103], id: 180, card_id: 180, tapped: true };
  (state.battlefield as number[]).push(180);
  // A summoning-sick mana creature must not show as an available source.
  objects[106].summoning_sick = true;
  objects[106].entered_battlefield_turn = state.turn_number;
  // Start with a real pool unit separately from available land/mana-rock activations.
  (state.players as Record<string, unknown>[])[0].mana_pool = {
    mana: [{ color: "Blue", source_id: 100, pip_id: 1, snow: false, restrictions: [] }],
  };
  state.next_pip_id = 2;
  return state;
}

test.use({ ...devices["Pixel 7"], serviceWorkers: "block" });

for (const viewport of [{ width: 839, height: 387 }, { width: 568, height: 320 }, { width: 412, height: 839 }]) {
  test.describe(`Hand mana ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });
    test("live legal mana appears in the hand header without counting tapped sources", async ({ page }) => {
      await page.route("**/audio/**", route => route.abort());
      await openSave(page, JSON.stringify(manaState()));
      await page.getByRole("button", { name: /^View full hand/ }).tap();
      const drawer = page.getByRole("dialog", { name: /^Hand \(/ });
      const summary = drawer.getByRole("group", { name: "Available mana and mana pool" });
      await expect(summary).toBeVisible();
      const lands = summary.locator('[data-hand-mana-kind="land"]');
      await expect(lands.locator('[data-mana-output="{G}"]')).toHaveCount(1);
      await expect(lands.locator('[data-mana-output="{R}"]')).toHaveCount(1);
      await expect(lands.locator('[data-mana-output="{U}"]')).toHaveCount(0);
      const artifacts = summary.locator('[data-hand-mana-kind="artifact"]');
      await expect(artifacts.locator('[data-mana-output="{C}{C}"]')).toHaveCount(1);
      await expect(artifacts.locator('[data-hand-mana-source]')).toHaveCount(1);
      await expect(artifacts).not.toContainText("×2");
      const other = summary.locator('[data-hand-mana-kind="other"]');
      await expect(other.locator('[data-hand-mana-source]')).toHaveCount(1);
      await expect(other.locator('[data-hand-mana-source]')).toHaveAttribute("title", /Birds of Paradise/);
      await expect(summary.locator("[data-hand-mana-pool]")).toContainText("1");
      const rect = (await summary.boundingBox())!;
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width + 1);
      const card = drawer.locator('[data-drawer-card][data-object-id="900"]');
      await expect(card).toBeVisible();
      // Read both moving elements in one paint; separate bounding-box calls
      // can sample different frames of the drawer's entrance animation.
      await expect.poll(() => card.evaluate(element => {
        const header = document.querySelector("[data-hand-mana-summary]")!;
        const cardRect = element.getBoundingClientRect();
        const headerRect = header.getBoundingClientRect();
        return cardRect.top >= headerRect.bottom - 1 && cardRect.top + 44 <= innerHeight;
      })).toBe(true);
      await drawer.getByRole("button", { name: "Close" }).tap();
      await expect(drawer).not.toBeVisible();
    });
  });
}
