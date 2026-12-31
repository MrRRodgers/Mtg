/// <reference lib="dom" />
import { expect, test } from "@playwright/test";
import { openSave, savedGame, sceneState } from "./phoneLayoutState";

test.use({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });

test("completed match clears resume, unfinished game still resumes", async ({ page }) => {
  await page.route("**/audio/**", route => route.abort());
  const state = sceneState("board", 2);
  // The opponent has an empty library. A real engine draw on their next turn
  // ends the match; the initial persisted board is deliberately nonterminal.
  state.phase = "End";
  await openSave(page, JSON.stringify(state), "auto", {priorityPassingMode: "Standard"});
  expect((await savedGame(page)).waiting_for.type).toBe("Priority");
  const activeId = await page.evaluate(() => JSON.parse(localStorage.getItem("phase-active-game")!).id);
  await page.evaluate(id => localStorage.setItem("phase-solo-deck-match:" + id, JSON.stringify({deckId: null, outcome: null})), activeId);
  // Leave an unfinished game via the actual menu, then resume it.
  await page.getByRole("button", { name: "Game menu", exact: true }).click();
  await page.getByRole("button", {name: "Main Menu", exact:true}).click();
  await expect(page.getByRole("heading",{name:"Commander Table"})).toBeVisible();
  const resume = page.getByRole("button", {name: /Resume Game/i});
  await expect(resume).toBeVisible();
  await resume.click();
  await expect(page.locator("[data-testid=player-area-0]")).toBeVisible({timeout:90000});
  expect((await savedGame(page)).waiting_for.type).toBe("Priority");
  // No spell casting or damage shortcut: let the opponent draw an empty deck.
  const result = page.getByRole("heading", {name: /Victory/i});
  // Full Control restored from the fixture may expose each priority window.
  // Answer only pass/phase advance controls, never a simulated terminal state.
  for (let i = 0; i < 25 && !await result.isVisible(); i++) {
    const pass = page.getByRole("button", {
      name: /^(End turn|Pass All|Pass Priority|Go to (?:Next Turn|Untap|Upkeep|Draw|Main Phase 1|Combat|Attackers|Blockers|Damage|End of Combat|Main Phase 2|End Step|Cleanup)|Pass|Resolve)$/i,
    }).filter({visible:true});
    if (await pass.count()) {
      const button = pass.first();
      if (await button.isEnabled()) {
        console.log("terminal pass", i, await button.textContent());
        await button.click();
      }
    }
    await page.waitForTimeout(1000);
    const live = await savedGame(page).catch(() => null);
    if (live) console.log("terminal progress", live.turn_number, live.phase, live.waiting_for.type);
  }
  if (!await result.isVisible()) console.log("visible buttons", await page.getByRole("button").filter({visible:true}).allTextContents());
  await expect(result).toBeVisible({timeout:30000});
  await expect.poll(() => page.evaluate(id => JSON.parse(localStorage.getItem("phase-solo-deck-match:" + id)!).outcome, activeId)).toBe("win");
  await page.getByRole("button", {name: /Return to Menu/i}).click();
  await expect(page.getByRole("heading", {name: "Commander Table"})).toBeVisible();
  await expect(resume).not.toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("phase-active-game"))).toBeNull();
  await page.reload();
  await expect(page.getByRole("heading",{name:"Commander Table"})).toBeVisible();
  await expect(resume).not.toBeVisible();
  expect(await page.evaluate(id=>JSON.parse(localStorage.getItem("phase-solo-deck-match:" + id)!).outcome, activeId)).toBe("win");
});
