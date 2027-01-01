/// <reference lib="dom" />
import { expect, test } from "@playwright/test";
import { database, openSave, savedGame, sceneState } from "./phoneLayoutState";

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

test("another Home tab cannot erase an unfinished launch before its first checkpoint arrives", async ({ page, context }) => {
  await page.route("**/audio/**", route => route.abort());
  await openSave(page, JSON.stringify(sceneState("board", 4)), "split");
  const original = await page.evaluate(() => JSON.parse(localStorage.getItem("phase-active-game")!));
  const checkpoint = await page.evaluate(async id => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("phase-game-state");
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
    try {
      return await new Promise<unknown>((resolve, reject) => {
        const req = db.transaction("phase-game-state").objectStore("phase-game-state").get("phase-game:" + id);
        req.onerror = () => reject(req.error); req.onsuccess = () => resolve(req.result);
      });
    } finally { db.close(); }
  }, original.id);
  expect(checkpoint).toBeTruthy();
  await page.getByRole("button", { name: "Game menu", exact: true }).click();
  await page.getByRole("button", { name: "Main Menu", exact: true }).click();
  await expect(page.getByRole("heading",{name:"Commander Table"})).toBeVisible();

  const other = await context.newPage();
  await other.route("**/audio/**", route => route.abort());
  await other.route(/\/card-data(?:-[0-9a-f]+)?\.json(?:\?.*)?$/, route => route.fulfill({ json: database }));
  await other.route("**/scryfall-data.json", route => route.fulfill({ json: {} }));
  await other.route("**/scryfall-sets.json", route => route.fulfill({ json: {} }));
  await other.route("https://api.scryfall.com/**", route => route.fulfill({ json:{object:"list",total_cards:0,has_more:false,data:[]} }));
  const pendingId = "00000000-0000-4000-8000-000000000099";
  await other.addInitScript(id => {
    const reads = new Set<string>();
    const originalGet = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      const request = originalGet.call(this, key);
      if (typeof key === "string" && key.endsWith(id)) {
        request.addEventListener("success", () => reads.add(key));
      }
      return request;
    };
    Object.defineProperty(window, "__resumeRaceReads", { get: () => [...reads] });
  }, pendingId);
  await other.goto("./");
  await expect(other.getByRole("button", {name:/Resume Game/i})).toBeVisible();

  // Same order as a real fresh launch: pointer is published synchronously
  // from the starting tab, while the initial checkpoint is still pending.
  const pending = { ...original, id: pendingId };
  await page.evaluate(meta => localStorage.setItem("phase-active-game", JSON.stringify(meta)), pending);
  await expect.poll(() => other.evaluate(() => (window as unknown as {__resumeRaceReads:string[]}).__resumeRaceReads))
    .toContain("phase-game-checkpoints:" + pendingId);
  await expect(other.getByRole("button", {name:/Resume Game/i})).not.toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("phase-active-game") ?? "null")?.id)).toBe(pendingId);

  // The originating tab finishes saving. This is an actual engine-authored
  // envelope, not a fake terminal state. Resume it via the other Home tab.
  await page.evaluate(async ({id, record}) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("phase-game-state");
      req.onerror = () => reject(req.error); req.onsuccess = () => resolve(req.result);
    });
    try {
      await new Promise<void>((resolve,reject) => {
        const tx = db.transaction("phase-game-state","readwrite");
        tx.objectStore("phase-game-state").put(record, "phase-game:"+id);
        tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
      });
    } finally { db.close(); }
  }, {id: pendingId, record: checkpoint});
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(other.getByRole("button",{name:/Resume Game/i})).toBeVisible();
  await other.getByRole("button",{name:/Resume Game/i}).click();
  await expect(other.locator("[data-testid=player-area-0]")).toBeVisible({timeout:90000});
  expect((await savedGame(other)).waiting_for.type).toBe("Priority");
  await other.close();
});
