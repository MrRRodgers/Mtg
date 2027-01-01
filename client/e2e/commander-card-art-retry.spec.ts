/// <reference lib="dom" />
import { expect, test } from "@playwright/test";
import { openSave, sceneState } from "./phoneLayoutState";

test.use({ serviceWorkers: "block", viewport: { width: 1440, height: 900 }, hasTouch: false });

test("a transient card-image request recovers on the existing board without reloading the game", async ({ page }) => {
  test.setTimeout(120_000);
  const grizzly = "https://art-retry.example/grizzly.svg";
  const angel = "https://art-retry.example/angel.svg";
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="100"><rect width="80" height="100" fill="#537255"/></svg>';
  let releaseRetry!: () => void;
  const retryAvailable = new Promise<void>(resolve => { releaseRetry = resolve; });
  let attempts = 0;
  await page.route("**/audio/**", route => route.abort());
  await page.route(grizzly, async route => {
    attempts++;
    if (attempts === 1) return route.fulfill({ status: 503, contentType: "text/plain", body: "temporarily unavailable" });
    await retryAvailable;
    return route.fulfill({ status: 200, contentType: "image/svg+xml", body: svg });
  });
  await page.route(angel, route => route.fulfill({ status: 200, contentType: "image/svg+xml", body: svg }));
  const entry = (name: string, oracle_id: string, src: string) => ({
    oracle_id, name, face_names: [name.toLowerCase()], faces: [{ normal: src, small: src, art_crop: src }],
    mana_cost: "", cmc: 2, type_line: "Creature", colors: [], color_identity: [], keywords: [],
  });
  const bear = entry("Runeclaw Bear", "test-bear-retry", grizzly);
  const healthy = entry("Serra Angel", "test-angel-retry", angel);
  const state = sceneState("board", 4);
  const objects = state.objects as Record<number, Record<string, unknown>>;
  objects[105] = { ...objects[105], name: "Runeclaw Bear", base_name: "Runeclaw Bear" };
  await openSave(page, JSON.stringify(state), "auto", {}, undefined, {
    "runeclaw bear": bear, "test-bear-retry": bear,
    "serra angel": healthy, "test-angel-retry": healthy,
  });
  const bearTile = page.locator('[data-permanent-card="105"]');
  const healthyTile = page.locator('[data-permanent-card="104"]');
  await expect(bearTile).toBeVisible();
  await expect.poll(() => attempts, { timeout: 20_000 }).toBeGreaterThan(0);
  await expect(bearTile.getByTestId("card-art-fallback")).toBeVisible();
  releaseRetry();
  const decoded = async (tile: typeof bearTile, url: string) => tile.locator(`img[src="${url}"]`).evaluateAll(images =>
    images.some(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0));
  await expect.poll(() => decoded(healthyTile, angel), { timeout: 30_000 }).toBe(true);
  await expect.poll(() => decoded(bearTile, grizzly), { timeout: 30_000 }).toBe(true);
  expect(attempts).toBeGreaterThanOrEqual(2);
  await expect(bearTile).toBeVisible();
  expect(await decoded(healthyTile, angel)).toBe(true);
  console.log("CARD_ART_REMOTE_RETRY_RECOVERED", attempts);
});
