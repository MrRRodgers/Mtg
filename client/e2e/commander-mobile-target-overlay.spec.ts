/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { devices, expect, test } from "@playwright/test";
import { BOLT_SAVE, openSave, savedGame } from "./phoneLayoutState";
import { expectReach44 } from "./hitTargetReach";

test.use({ ...devices["Pixel 7"], serviceWorkers: "block" });

for (const viewport of [
  { width: 839, height: 387 },
  { width: 568, height: 320 },
  { width: 412, height: 839 },
]) {
  test.describe(`Board targeting leaves enemy cards reachable on ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test("the stack stays in the prompt until requested, and an enemy card tap actually selects it", async ({ page }) => {
      await page.route("**/audio/**", (route) => route.abort());
      // This is an engine-authored 4-seat pending Lightning Bolt, with a
      // legal Grizzly Bears on every seat and the spell already on the stack.
      await openSave(page, BOLT_SAVE);
      const prompt = page.locator("[data-targeting-prompt]");
      const tab = prompt.getByTestId("stack-collapsed-tab");
      const stack = page.getByTestId("stack-panel");
      const enemy = page.locator('[data-permanent-card="4"]');
      await expect(tab).toBeVisible();
      await expect(tab).toHaveAccessibleName(/show the stack/i);
      await expectReach44(tab);
      await expect(stack.locator("[data-stack-entry]")).toHaveCount(0);
      await expect(page.locator("[data-stack-callout]")).toHaveCount(0);

      // The actual stack is still available on request, and can be moved out
      // of the way again without changing the pending target or the game.
      await tab.tap();
      const collapse = prompt.getByRole("button", { name: /collapse stack/i });
      await expect(collapse).toBeVisible();
      await expectReach44(collapse);
      await expect(stack.locator("[data-stack-entry]")).not.toHaveCount(0);
      await collapse.tap();
      await expect(tab).toBeVisible();
      await expect(stack.locator("[data-stack-entry]")).toHaveCount(0);
      if (viewport.height === 320) {
        const actions = page.locator("[data-board-choice-actions] button");
        await expect(actions).toHaveCount(5);
        for (const action of await actions.all()) await expectReach44(action);
      }

      await expect(enemy).toBeVisible();
      // Check the real painted center, not only visibility; the former stack
      // and callout intercepted exactly this pointer path.
      await expect.poll(() => enemy.evaluate((card) => {
        const box = card.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return Boolean(hit && card.contains(hit));
      })).toBe(true);
      await enemy.tap();
      await expect.poll(async () => (await savedGame(page)).stack.map((entry) =>
        entry.kind.type === "Spell" ? entry.kind.data.ability?.targets : undefined))
        .toEqual([[{ Object: 4 }]]);
      await expect(prompt).toHaveCount(0);
    });
  });
}

test.describe("Bronzebeak target selection on a phone", () => {
  test.use({ viewport: { width: 839, height: 387 } });
  test("real Bronzebeak: no automatic text; manually inspect; then tap enchantment", async ({ page }) => {
    await page.route("**/audio/**", (route) => route.abort());
    await openSave(page, gunzipSync(readFileSync(new URL("./fixtures/bronzebeakTargetSave.json.gz", import.meta.url))).toString("utf8"));
    const prompt = page.locator("[data-targeting-prompt]");
    const tab = prompt.getByTestId("stack-collapsed-tab");
    const stack = page.getByTestId("stack-panel");
    await expect(tab).toBeVisible();
    await expect(page.locator("[data-stack-callout]")).toHaveCount(0);
    await tab.tap();
    await expect(stack.locator("[data-stack-entry]")).not.toHaveCount(0);
    await expect(page.locator("[data-stack-callout]")).toHaveCount(0);
    const inspect = stack.getByTestId("stack-callout-toggle");
    await expect(inspect).toBeVisible();
    await inspect.tap();
    await expect(page.locator("[data-stack-callout]")).toBeVisible();
    await prompt.getByRole("button", { name: /collapse stack/i }).tap();
    await expect(page.locator("[data-stack-callout]")).toHaveCount(0);
    const enchantment = page.locator('[data-permanent-card="110"]');
    await expect(enchantment).toBeVisible();
    await expect.poll(() => enchantment.evaluate((card) => {
      const box = card.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return Boolean(hit && card.contains(hit));
    })).toBe(true);
    await enchantment.tap();
    await expect.poll(async () => {
      const waiting = (await savedGame(page)).waiting_for;
      return waiting?.type === "TriggerTargetSelection" ? waiting.data.selection.selected_slots : undefined;
    }).toContainEqual({ Object: 110 });
  });
});

for (const viewport of [
  { width: 839, height: 387 },
  { width: 568, height: 320 },
  { width: 412, height: 839 },
]) {
  test.describe(`Hand inspection during a real triggered target choice on ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });
    test("can close the drawer without changing the trigger, then choose its target", async ({ page }) => {
      await page.route("**/audio/**", (route) => route.abort());
      await openSave(page, gunzipSync(readFileSync(new URL("./fixtures/bronzebeakTargetSave.json.gz", import.meta.url))).toString("utf8"));
      const prompt = page.locator("[data-targeting-prompt]");
      await expect(prompt).toBeVisible();
      const before = (await savedGame(page)).waiting_for;
      expect(before?.type).toBe("TriggerTargetSelection");

      await page.getByRole("button", { name: /^View full hand/ }).tap();
      const drawer = page.getByRole("dialog", { name: /^Hand \(/ });
      const close = drawer.getByRole("button", { name: "Close", exact: true });
      await expect(close).toBeVisible();
      // Painted hit-testing, not just layout: the portaled targeting banner
      // and stack toggle used to sit ABOVE this full-screen modal drawer.
      await expect.poll(() => close.evaluate(button => {
        const rect = button.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return !!hit && button.contains(hit);
      })).toBe(true);
      expect((await savedGame(page)).waiting_for).toEqual(before);
      await close.tap();
      await expect(drawer).not.toBeVisible();
      await expect(prompt).toBeVisible();
      expect((await savedGame(page)).waiting_for).toEqual(before);

      // The real engine accepts the same selection after closing the drawer.
      await page.locator('[data-permanent-card="110"]').tap();
      await expect.poll(async () => {
        const waiting = (await savedGame(page)).waiting_for;
        return waiting?.type === "TriggerTargetSelection" ? waiting.data.selection.selected_slots : undefined;
      }).toContainEqual({ Object: 110 });
    });
  });
}
