import { test, expect, devices } from "@playwright/test";

// Tested against the real packaged /Mtg/ app. No service worker intercepts
// requests in this test, so an unexpected engine/database warm is observable.
test.use({ ...devices["Pixel 7"], serviceWorkers: "block" });

test("cold menu can reopen with a locally saved deck without loading the rules database", async ({ context, page }) => {
  const base = "http://127.0.0.1:4178/Mtg/";
  const requested: string[] = [];
  context.on("request", (request) => requested.push(request.url()));
  // The menu must work even when optional art/feeds/audio are offline.
  await context.route("**/*", (route) => {
    if (route.request().url().startsWith("http://127.0.0.1:4178/")) return route.continue();
    return route.abort();
  });
  await page.goto(base);
  await expect(page.getByRole("heading", { name: "Commander Table" })).toBeVisible({ timeout: 30000 });
  await page.evaluate(() => {
    localStorage.setItem("phase-active-deck", "Reopen Test");
    localStorage.setItem("phase-deck:Reopen Test", JSON.stringify({
      main: [{ name: "Island", count: 99 }], sideboard: [],
    }));
  });
  // Closing a tab and reopening must preserve browser-local storage.
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto(base);
  await expect(reopened.getByRole("heading", { name: "Commander Table" })).toBeVisible({ timeout: 30000 });
  await expect(reopened.getByRole("button", { name: "Play Commander vs AI" })).toBeEnabled();
  await expect(reopened.locator('svg[data-flag-country="CA"]')).toBeVisible();
  await expect(reopened.getByText("Reopen Test", { exact: true })).toBeVisible();
  expect(await reopened.evaluate(() => localStorage.getItem("phase-deck:Reopen Test"))).toContain("Island");
  expect(requested.filter((url) => /(?:card-data-[a-f0-9]+\.json|engine_wasm_bg-.*\.wasm)$/.test(url))).toEqual([]);
  await reopened.getByRole("button", { name: "Play Commander vs AI" }).click({ timeout: 30000 });
  await expect(reopened).toHaveURL(/\/Mtg\/setup\?format=Commander&players=4/);
});
