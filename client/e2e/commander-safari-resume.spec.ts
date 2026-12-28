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
});

test("a missing primary does not hide Resume when a durable checkpoint exists", async ({ page }) => {
  await openScene(page, "board", 4);
  const before = await savedGame(page);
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
          store.put([primary.result], `phase-game-checkpoints:${id}`);
          store.delete(`phase-game:${id}`);
        };
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  });
  await page.goto("./");
  const resume = page.getByRole("button", { name: /resume/i });
  await expect(resume).toBeVisible({ timeout: 30000 });
  await resume.tap();
  await expect(page.getByTestId("player-area-0")).toBeVisible({ timeout: 90000 });
  const after = await savedGame(page);
  expect(after.players).toHaveLength(4);
  expect(after.turn_number).toBe(before.turn_number);
  expect(after.players.map((player) => player.life)).toEqual(before.players.map((player) => player.life));
  expect(after.players[0].hand).toEqual(before.players[0].hand);
});
