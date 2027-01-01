/// <reference lib="dom" />
import { expect, test } from "@playwright/test";
import { openSave, sceneState } from "./phoneLayoutState";

test.use({ serviceWorkers: "block", viewport: { width: 1440, height: 900 }, hasTouch: false });

test("a transient card-image request recovers on the existing board without reloading the game", async ({ page }) => {
  test.setTimeout(120_000);
  const grizzly = "https://art-retry.example/grizzly.svg";
  const angel = "https://art-retry.example/angel.svg";
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="100"><rect width="80" height="100" fill="#537255"/></svg>';
  let available = false;
  let attempts = 0;
  await page.route("**/audio/**", route => route.abort());
  await page.route(grizzly, route => {
    attempts++;
    return available
      ? route.fulfill({ status: 200, contentType: "image/svg+xml", body: svg })
      : route.fulfill({ status: 503, contentType: "text/plain", body: "temporarily unavailable" });
  });
  await page.route(angel, route => route.fulfill({ status: 200, contentType: "image/svg+xml", body: svg }));
  const entry = (name: string, oracle_id: string, src: string) => ({
    oracle_id, name, face_names: [name.toLowerCase()], faces: [{ normal: src, small: src, art_crop: src }],
    mana_cost: "", cmc: 2, type_line: "Creature", colors: [], color_identity: [], keywords: [],
  });
  const bear = entry("Grizzly Bears", "test-bear-retry", grizzly);
  const healthy = entry("Serra Angel", "test-angel-retry", angel);
  await openSave(page, JSON.stringify(sceneState("board", 4)), "auto", {}, undefined, {
    "grizzly bears": bear, "test-bear-retry": bear,
    "serra angel": healthy, "test-angel-retry": healthy,
  });
  const bearTile = page.locator('[data-permanent-card="105"]');
  const healthyTile = page.locator('[data-permanent-card="104"]');
  await expect(bearTile).toBeVisible();
  await expect.poll(() => attempts, { timeout: 20_000 }).toBeGreaterThan(0);
  await expect(bearTile.getByTestId("card-art-fallback")).toBeVisible();
  const failedAttempts = attempts;
  available = true;
  const decoded = async (tile: typeof bearTile, url: string) => tile.locator(`img[src="${url}"]`).evaluateAll(images =>
    images.some(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0));
  await expect.poll(() => decoded(healthyTile, angel), { timeout: 30_000 }).toBe(true);
  await expect.poll(() => decoded(bearTile, grizzly), { timeout: 30_000 }).toBe(true);
  expect(attempts).toBeGreaterThan(failedAttempts);
  await expect(bearTile).toBeVisible();
  expect(await decoded(healthyTile, angel)).toBe(true);
  console.log("CARD_ART_REMOTE_RETRY_RECOVERED", attempts);
});
