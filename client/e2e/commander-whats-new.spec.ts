import { expect, test } from "@playwright/test";

// Exercise the shipped data endpoints and the real menu/modal; no changelog
// intercepts or mocks. A prefixed build must not use the upstream feed.
for (const viewport of [{ width: 393, height: 852 }, { width: 852, height: 393 }]) {
  test.describe("Commander Table news " + viewport.width + "x" + viewport.height, () => {
    test.use({ viewport, serviceWorkers: "block" });
    test("shows Commander Table releases and advances the old unread watermark", async ({ page, baseURL }) => {
      const origin = new URL(baseURL!).origin;
      await page.addInitScript(() => {
        localStorage.setItem("phase-preferences", JSON.stringify({
          version: 43,
          state: { language: "en", lastSeenChangelogId: 234, masterVolume: 0 },
        }));
      });
      const metaResponse = page.waitForResponse(response =>
        new URL(response.url()).pathname.endsWith("/changelog-meta.json")
      );
      await page.goto("./");
      const meta = await metaResponse;
      expect(meta.ok()).toBe(true);
      expect(new URL(meta.url()).origin).toBe(origin);
      expect(new URL(meta.url()).pathname).toBe("/Mtg/changelog-meta.json");
      const { latestId } = await meta.json();
      expect(latestId).toBeGreaterThan(234);
      const button = page.getByRole("button", { name: /what.s new/i });
      await expect(button).toBeVisible();
      await expect.poll(() => page.evaluate(() =>
        JSON.parse(localStorage.getItem("phase-preferences")!).state.lastSeenChangelogId
      )).toBe(234);
      const feedResponse = page.waitForResponse(response =>
        new URL(response.url()).pathname.endsWith("/changelog.json")
      );
      await button.click();
      const feed = await feedResponse;
      expect(feed.ok()).toBe(true);
      expect(new URL(feed.url()).origin).toBe(origin);
      expect(new URL(feed.url()).pathname).toBe("/Mtg/changelog.json");
      const { entries } = await feed.json();
      expect(entries[0].id).toBe(latestId);
      const dialog = page.getByRole("dialog", { name: /what.s new/i });
      await expect(dialog).toBeVisible();
      // Search the actual rendered list so these historical entries remain
      // findable even after future releases push them off the first page.
      const search = dialog.getByRole("searchbox");
      for (const title of [
        "Commander Table: Step-by-step Undo",
        "Commander Table: Rankle modal rules",
        "Commander Table: Stacked Treasure previews",
        "Commander Table: Mobile controls refined",
        "Commander Table: Profiles and clearer previews",
        "Commander Table: Battlefield and selection improvements",
        "Commander Table: Play against three bots",
        "The game log explains what happened",
      ]) {
        await search.fill(title);
        await expect(dialog.getByRole("heading", { name: title, exact: true })).toBeVisible();
      }
      await search.fill("Wildfire Devils");
      await expect(dialog.getByRole("heading", { name: "Commander Table: Mobile controls refined", exact: true })).toBeVisible();
      await expect.poll(() => page.evaluate(() =>
        JSON.parse(localStorage.getItem("phase-preferences")!).state.lastSeenChangelogId
      )).toBe(latestId);
      console.log("COMMANDER_CHANGELOG_LOCAL", { latestId, length: entries.length, viewport });
    });
  });
}
