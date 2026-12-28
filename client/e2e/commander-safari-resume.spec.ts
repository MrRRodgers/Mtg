import { devices, expect, test } from "@playwright/test";
import { BOLT_SAVE, openSave, openScene, savedGame } from "./phoneLayoutState";

// WebKit with an iPhone viewport tests Safari's engine and IndexedDB, not a
// physical iPhone's OS memory pressure or graphics process.
test.use({ ...devices["iPhone 13"], serviceWorkers: "block" });

test("a reload during target selection retries a transient IndexedDB read without losing the match", async ({ page }) => {
  await openSave(page, BOLT_SAVE, "split");
  const before = await savedGame(page);
  const url = page.url();
  expect(before.players).toHaveLength(4);
  await page.addInitScript(() => {
    const id = JSON.parse(localStorage.getItem("phase-active-game") ?? "null")?.id;
    const original = IDBObjectStore.prototype.get;
    let refused = false;
    IDBObjectStore.prototype.get = function (key) {
      if (!refused && key === `phase-game:${id}`) {
        refused = true;
        sessionStorage.setItem("reopen-test-refused-primary", "yes");
        throw new DOMException("Simulated transient read refusal", "InvalidStateError");
      }
      return original.call(this, key);
    };
  });
  await page.reload();
  await expect(page.getByTestId("player-area-0")).toBeVisible({ timeout: 90000 });
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => sessionStorage.getItem("reopen-test-refused-primary"))).toBe("yes");
  const after = await savedGame(page);
  expect(after.turn_number).toBe(before.turn_number);
  expect(after.players.map((player) => player.life)).toEqual(before.players.map((player) => player.life));
  expect(after.players[0].hand).toEqual(before.players[0].hand);
  expect(after.waiting_for.type).toBe(before.waiting_for.type);
  // The resumed pending action remains playable, not merely visible.
  const choice = page.getByRole("button", { name: /^Choose:/ }).first();
  await expect(choice).toBeVisible();
  await choice.tap();
  await expect.poll(async () => (await savedGame(page)).stack.some((entry) =>
    entry.kind.type === "Spell" && (entry.kind.data.ability?.targets.length ?? 0) > 0,
  )).toBe(true);
});

test("a missing primary does not hide Resume when a durable checkpoint exists", async ({ page }) => {
  await openScene(page, "board", 4);
  const before = await savedGame(page);
  // Leave the game and fully reload the menu first, so no live worker can
  // write a replacement autosave while the test removes the primary.
  await page.goto("./");
  await expect(page.getByRole("button", { name: /resume/i })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /resume/i })).toBeVisible();
  // Deliberately change only this isolated browser's test fixture, modeling
  // a lost primary snapshot with intact turn history.
  await page.evaluate(async () => {
    const id = JSON.parse(localStorage.getItem("phase-active-game") ?? "null").id;
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("phase-game-state");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("phase-game-state", "readwrite");
        const store = tx.objectStore("phase-game-state");
        const primary = store.get(`phase-game:${id}`);
        primary.onsuccess = () => {
          if (!primary.result) { tx.abort(); return; }
          store.put([primary.result], `phase-game-checkpoints:${id}`);
          store.delete(`phase-game:${id}`);
        };
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  });
  await page.reload();
  const resume = page.getByRole("button", { name: /resume/i });
  await expect(resume).toBeVisible({ timeout: 30000 });
  await resume.tap();
  await expect(page.getByTestId("player-area-0")).toBeVisible({ timeout: 90000 });
  // The engine publishes the restored board before its capture promise
  // finishes. Verify the fallback is actually written as a durable primary.
  await expect.poll(async () => {
    try { return (await savedGame(page)).turn_number; } catch { return null; }
  }, { timeout: 30000 }).toBe(before.turn_number);
  const after = await savedGame(page);
  expect(after.players).toHaveLength(4);
  expect(after.turn_number).toBe(before.turn_number);
  expect(after.players.map((player) => player.life)).toEqual(before.players.map((player) => player.life));
  expect(after.players[0].hand).toEqual(before.players[0].hand);
});
