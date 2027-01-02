/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { devices, expect, test } from "@playwright/test";
import { BOLT_SAVE, database, openSave, savedGame } from "./phoneLayoutState";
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

      // The mixed creature/player buttons and stack prompt must also stay
      // behind an explicitly opened hand, without committing any target.
      const before = (await savedGame(page)).waiting_for;
      await page.getByRole("button", { name: /^View full hand/ }).tap();
      const drawer = page.getByRole("dialog", { name: /^Hand \(/ });
      const close = drawer.getByRole("button", { name: "Close", exact: true });
      await expect(close).toBeVisible();
      await expect.poll(() => close.evaluate(button => {
        const rect = button.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return !!hit && button.contains(hit);
      })).toBe(true);
      await close.tap();
      await expect(drawer).not.toBeVisible();
      expect((await savedGame(page)).waiting_for).toEqual(before);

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
  test.describe(`Kaervek's real damage trigger with a crowded board on ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });
    test("hand and creature drawers are inspection controls, not damage target choices", async ({ page }) => {
      await page.route("**/audio/**", (route) => route.abort());
      // Actual four-player Commander state exported by the candidate WASM:
      // Kaervek is triggering from an opponent's Divination. All four players
      // and all 15 creatures (including the viewer's Kederekt Parasite) are
      // legal targets. This is not a synthetic waiting_for object.
      await openSave(page, gunzipSync(readFileSync(new URL("./fixtures/kaervekCrowdedTargetSave.json.gz", import.meta.url))).toString("utf8"));
      const prompt = page.locator("[data-targeting-prompt]");
      await expect(prompt).toBeVisible();
      await expect(prompt).toContainText("Kaervek the Merciless");
      const before = (await savedGame(page)).waiting_for;
      expect(before?.type).toBe("TriggerTargetSelection");
      if (before?.type !== "TriggerTargetSelection") throw new Error("Expected triggered choice");
      expect(before.data.selection.current_legal_targets).toContainEqual({ Object: 402 });
      expect(before.data.selection.current_legal_targets).toContainEqual({ Object: 422 });
      expect(before.data.selection.current_legal_targets).toContainEqual({ Player: 1 });

      await page.getByRole("button", { name: /^View full hand/ }).tap();
      const hand = page.getByRole("dialog", { name: /^Hand \(/ });
      const close = hand.getByRole("button", { name: "Close", exact: true });
      await expect(close).toBeVisible();
      // Every point inside the painted Close control must hit it, not the
      // overlapping prompt/Stack toggle. The 568x320 baseline failed even at
      // the centre of Close, hitting Stack instead.
      await expect.poll(() => close.evaluate(button => {
        const rect = button.getBoundingClientRect();
        return [0.2, 0.5, 0.8].every(x => [0.2, 0.5, 0.8].every(y => {
          const hit = document.elementFromPoint(rect.x + rect.width * x, rect.y + rect.height * y);
          return !!hit && button.contains(hit);
        }));
      })).toBe(true);
      expect((await savedGame(page)).waiting_for).toEqual(before);
      await close.tap();
      await expect(hand).not.toBeVisible();
      await expect(prompt).toBeVisible();
      expect((await savedGame(page)).waiting_for).toEqual(before);

      // The crowded lane exposes a genuine View All Creatures launcher.
      // A touch to its visible button must not commit any highlighted creature
      // target underneath it (the reported Kaervek/Kederekt Parasite accident).
      const launcher = page.getByRole("button", { name: "Open creatures drawer (14 creatures)" });
      await expect(launcher).toBeVisible();
      await expect.poll(() => launcher.evaluate(button => {
        const rect = button.getBoundingClientRect();
        return [0.2, 0.5, 0.8].every(x => [0.2, 0.5, 0.8].every(y => {
          const hit = document.elementFromPoint(rect.x + rect.width * x, rect.y + rect.height * y);
          return !!hit && button.contains(hit);
        }));
      })).toBe(true);
      await launcher.tap();
      const creatures = page.getByRole("dialog", { name: "Creatures (14)" });
      await expect(creatures).toBeVisible();
      expect((await savedGame(page)).waiting_for).toEqual(before);
      await creatures.getByRole("button", { name: "Close", exact: true }).tap();
      await expect(creatures).not.toBeVisible();
      expect((await savedGame(page)).waiting_for).toEqual(before);

      // Deliberately choose an opposing creature through the normal board.
      const opposingCreature = page.locator('[data-permanent-card="422"]');
      if (!(await opposingCreature.isVisible())) {
        const opposingLauncher = page.getByRole("button", { name: "Open creatures drawer (1 creature)" });
        await expect(opposingLauncher).toBeVisible();
        await opposingLauncher.tap();
        const opposingDrawer = page.getByRole("dialog", { name: "Creatures (1)" });
        await expect(opposingDrawer).toBeVisible();
        await opposingDrawer.locator('[data-permanent-card="422"]').tap();
        await opposingDrawer.getByRole("button", { name: "Close", exact: true }).tap();
      } else {
        await opposingCreature.tap();
      }
      await expect.poll(async () => (await savedGame(page)).stack.find(entry =>
        entry.kind.type === "TriggeredAbility" && entry.source_id === 401
      )?.kind).toMatchObject({ type: "TriggeredAbility", data: { ability: { targets: [{ Object: 422 }] } } });
      await expect(prompt).toHaveCount(0);
      expect((await savedGame(page)).objects[402].zone).toBe("Battlefield");
    });
  });
}


test.describe("Portrait mixed targets never cover a legal permanent", () => {
  test.use({ viewport: { width: 412, height: 839 } });
  test("Kaervek / Dan Lewis: the player buttons and Kederekt Parasite are separately reachable", async ({ page }) => {
    await page.route("**/audio/**", route => route.abort());
    // A second real engine-authored fixture: Kaervek's mandatory trigger after
    // seat 2 casts Dan Lewis. The old portrait full-width player-choice footer
    // physically intercepted a tap intended for Kederekt Parasite (id 402).
    const save = gunzipSync(readFileSync(new URL("./fixtures/commanderKaervekUndoSave.json.gz", import.meta.url))).toString("utf8");
    const cards = { ...database };
    for (const name of ["kaervek the merciless", "kederekt parasite", "grizzly bears", "dan lewis",
      "isamaru, hound of konda", "rograkh, son of rohgahh", "hope of ghirapur", "swamp", "mountain", "plains", "wastes"]) {
      const record = readFileSync(new URL(`../../crates/engine/tests/fixtures/integration_cards/${name[0]}.jsonl`, import.meta.url), "utf8")
        .split("\n").find(line => line.startsWith(`{"key":${JSON.stringify(name)},`));
      if (!record) throw new Error("Missing fixture card: " + name);
      Object.assign(cards, { [name]: JSON.parse(record).card });
    }
    await openSave(page, save, "auto", { priorityPassingMode: "FullControl", phaseStops: [] }, cards);
    const collapse = page.getByRole("button", { name: "Collapse stack panel" });
    if (await collapse.isVisible()) await collapse.tap();
    const initial = (await savedGame(page)).waiting_for;
    expect(initial?.type).toBe("TriggerTargetSelection");
    const playerChoices = page.locator("[data-board-choice-actions] button");
    await expect(playerChoices).toHaveCount(4);
    for (const choice of await playerChoices.all()) {
      await expectReach44(choice);
      await expect.poll(() => choice.evaluate(button => {
        const rect = button.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return !!hit && button.contains(hit);
      })).toBe(true);
    }
    for (const id of [402, 403]) {
      // Seat 1's Grizzly Bears is not mounted while portrait follows active
      // seat 2. An intentional first tap on the opponent's focus affordance
      // updates only the displayed board, then the actual enemy is reachable.
      if (id === 403) {
        const focus = page.getByRole("button", { name: "View Isamaru's board (click again to target Isamaru)", exact: true });
        await expect(focus).toBeVisible();
        await focus.tap();
        expect((await savedGame(page)).waiting_for).toEqual(initial);
      }
      const creature = page.locator(`[data-permanent-card="${id}"]`);
      await expect(creature).toBeVisible();
      await expect.poll(() => creature.evaluate(card => {
        const rect = card.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return !!hit && card.contains(hit);
      })).toBe(true);
    }
    expect((await savedGame(page)).waiting_for).toEqual(initial);
    // Now make an intentional different choice by tapping the player control.
    await playerChoices.nth(1).tap();
    await expect.poll(async () => (await savedGame(page)).waiting_for?.type).not.toBe("TriggerTargetSelection");
    expect((await savedGame(page)).objects[402]?.zone).toBe("Battlefield");
  });
});
