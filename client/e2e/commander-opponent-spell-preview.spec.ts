/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { devices, expect, test, type Page } from "@playwright/test";
import { savedGame } from "./phoneLayoutState";
import { installReach, type ReachWindow } from "./hitTargetReach";

test.use({ ...devices["Pixel 7"], serviceWorkers: "block" });
const cardId = 110;
const save = readFileSync(new URL("./fixtures/opponentSpellPreviewSave.json", import.meta.url), "utf8");
const cards = JSON.parse(readFileSync(new URL("./fixtures/opponentSpellPreviewCards.json", import.meta.url), "utf8"));

declare global { interface Window { opponentPreviewMutationCount: number } }

// This is a genuine engine-produced Commander pending cast. Starting on the
// required AI target choice avoids a Medium bot declining an optional cast.
async function openBotSave(page: Page, hold = false, artLoaded = false) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.route(/\/card-data(?:-[0-9a-f]+)?\.json(?:\?.*)?$/, route => route.fulfill({ json: cards }));
  const imaged = artLoaded ? Object.fromEntries(Object.entries(cards as Record<string, { name?: unknown; scryfall_oracle_id?: unknown }>).flatMap(([key, card], index) => {
    const oracle = typeof card.scryfall_oracle_id === "string" ? card.scryfall_oracle_id : `00000000-0000-4000-8000-${String(index).padStart(12,"0")}`;
    const entry = { oracle_id: oracle, name: card.name ?? key, mana_cost: "", cmc: 1, type_line: "", face_names: [key], colors: [], color_identity: [], keywords: [],
      faces: [{ normal: `https://cards.scryfall.io/normal/1/2/${oracle}.jpg`, art_crop: `https://cards.scryfall.io/art_crop/1/2/${oracle}.jpg` }] };
    return [[key, entry], [oracle, entry]];
  })) : {};
  await page.route("**/scryfall-data.json", route => route.fulfill({ json: imaged }));
  if (artLoaded) await page.route("https://cards.scryfall.io/**", route => route.fulfill({
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#345"/><rect x="20" y="55" width="448" height="350" fill="#ab9"/><rect x="20" y="425" width="448" height="210" fill="#ddd"/></svg>',
  }));
  await page.route("**/scryfall-sets.json", route => route.fulfill({ json: {} }));
  await page.route("https://api.scryfall.com/**", route => route.fulfill({ json: { object: "list", total_cards: 0, has_more: false, data: [] } }));
  await page.addInitScript((hold) => {
    if (!localStorage.getItem("phase-preferences")) localStorage.setItem("phase-preferences", JSON.stringify({
      version: 42,
      state: { pauseToReadOpponentCards: hold, language: "en", nativeEngineEnabled: false, boardBackground: "none",
        animationSpeedMultiplier: 1, pacingMultipliers: { effects: 1, combat: 1, banners: 1 },
        masterVolume: 0, sfxVolume: 0, musicVolume: 0, priorityPassingMode: "FullControl",
        dismissedFlowHelpNudge: true, dismissedSandboxToolsNudge: true,
        dismissedReportCardNudge: true, multiplayerSplitLayoutNudgeDismissed: true,
        logPanelLastChoice: "closed", multiplayerBoardLayout: "auto", collapseSupport: "off" },
    }));
    // Observe actual engine mutation submissions, never synthesize a result.
    window.opponentPreviewMutationCount = 0;
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: { type?: string }, options?: Transferable[] | StructuredSerializeOptions) {
      if (message?.type === "mutateLocal" || message?.type === "submitAction") window.opponentPreviewMutationCount++;
      Reflect.apply(post, this, [message, options]);
    };
  }, hold);
  await page.goto("./");
  await page.getByRole("button", { name: "Load Game State", exact: true }).click();
  await page.getByRole("textbox").fill(save);
  await page.getByRole("button", { name: "Load", exact: true }).click();
  await expect(page.locator("[data-testid=player-area-0]")).toBeVisible({ timeout: 90_000 });
}

async function openPreview(page: Page, hold = false, artLoaded = false) {
  await openBotSave(page, hold, artLoaded);
  await page.evaluate(installReach);
  const preview = page.getByTestId("opponent-spell-preview");
  // The saved pending cast was never artificially made public. The real AI
  // chooses a target, completes the cast and hands actual priority to seat 0.
  await expect(page.getByRole("button", { name: "Pass Priority", exact: true })).toBeEnabled({ timeout: 20_000 });
  await expect(page.locator(`[data-stack-entry="${cardId}"]`)).toBeVisible();
  await expect(preview).toHaveCount(0);
  const pass = page.getByRole("button", { name: "Pass Priority", exact: true });
  // Restoring a pending AI cast can change the action rail during the first
  // crossfade. The production press guard intentionally refuses taps on a
  // still-changing offer, even if Playwright considers its DOM button enabled.
  // Wait for the real offer to settle and be hit-testable, then use one tap.
  await expect.poll(() => pass.evaluate(button => {
    const rail = button.closest("[data-action-button-panel]");
    if (!rail || rail.hasAttribute("data-corner-held") || rail.hasAttribute("data-corner-moving")) return false;
    if (button.matches(':disabled, [aria-disabled="true"]')) return false;
    if (rail.querySelector(".corner-action-fading > *")) return false;
    if ([button, ...Array.from(button.querySelectorAll("[data-corner-label]"))].some(el =>
      el.getAnimations().some(animation => animation.playState === "running" &&
        (animation.effect?.getComputedTiming().progress ?? 1) < 0.5))) return false;
    const rect = button.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 &&
      button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  }), { timeout: 10_000 }).toBe(true);
  const mutationBeforePass = await page.evaluate(() => window.opponentPreviewMutationCount);
  if ((page.viewportSize()?.width ?? 0) >= 1100) await pass.click();
  else await pass.tap();
  await expect(preview).toBeVisible({ timeout: 20_000 });
  await expect(preview.locator("img[alt=\"Lightning Bolt\"], [data-opponent-preview-fallback]")).toBeVisible();
  if (!artLoaded && await preview.locator("[data-opponent-preview-fallback]").count()) {
    await expect(preview.getByText("Lightning Bolt", { exact: true })).toBeVisible();
    await expect(preview).toContainText(/deals 3 damage to any target/);
  }
  await expect(preview).toBeInViewport({ ratio: 0.98 });
  await expect(page.getByRole("button", { name: "Pass Priority", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.opponentPreviewMutationCount)).toBeGreaterThan(mutationBeforePass);
  return preview;
}

for (const viewport of [{ width: 839, height: 387 }, { width: 412, height: 839 }]) {
  test(`bot preview skips without dispatching or replaying at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const preview = await openPreview(page);
    const skip = preview.getByRole("button", { name: "Skip opponent card preview" });
    // Same full-span probe as expectReach44, installed before the timed card
    // appears so an expired notice cannot obscure the failure diagnostics.
    expect(await skip.evaluate(el => (window as unknown as ReachWindow).reachOf(el))).toEqual({ centre: true, wide: true, tall: true });
    await expect(skip).toBeInViewport({ ratio: 0.98 });
    expect(await skip.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })).toBe(true);
    const before = await page.evaluate(() => window.opponentPreviewMutationCount);
    await skip.tap({ timeout: 1500 });
    await expect(preview).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Pass Priority", exact: true })).toBeEnabled();
    expect(await page.evaluate(() => window.opponentPreviewMutationCount)).toBe(before);
    // The automatic bot pass need not be immediately persisted; real human
    // action and actual live priority above are the authority, not stale saves.
    await expect.poll(async () => {
      const game = await savedGame(page);
      return { zone: game.objects[String(cardId)]?.zone, stack: game.stack.length };
    }).toEqual({ zone: "Graveyard", stack: 0 });
    await page.reload();
    await expect(page.locator("[data-testid=player-area-0]")).toBeVisible({ timeout: 90_000 });
    await expect(preview).toHaveCount(0);
  });

  test(`bot preview stays readable and does not overlap its card at ${viewport.width}×${viewport.height}`, async ({ page, browserName }) => {
    await page.setViewportSize(viewport);
    const preview = await openPreview(page);
    const skip = preview.getByRole("button", { name: "Skip opponent card preview" });
    const before = await skip.boundingBox();
    const geometry = await preview.evaluate(el => {
      const art = el.querySelector("[data-opponent-preview-art]")!.getBoundingClientRect();
      const button = el.querySelector("button")!.getBoundingClientRect();
      const notice = el.getBoundingClientRect();
      return { gap: art.left - button.right, within: art.right <= notice.right && button.left >= notice.left && button.bottom <= notice.bottom, height: art.height, duplicate: !!el.querySelector("[data-opponent-preview-text]") };
    });
    expect(geometry.gap).toBeGreaterThanOrEqual(3);
    expect(geometry.height).toBeGreaterThan(180);
    expect(geometry.duplicate).toBe(false);
    expect(geometry.within).toBe(true);
    await page.waitForTimeout(1000);
    await expect(preview).toBeVisible();
    expect(await skip.boundingBox()).toEqual(before);
    await page.screenshot({ path: `test-results/opponent-spell-preview-${browserName}-${viewport.width}.png` });
    await expect(preview).toHaveCount(0, { timeout: 4500 });
    await expect(page.getByRole("button", { name: "Pass Priority", exact: true })).toBeEnabled();
  });
}

for (const viewport of [{ width: 839, height: 387 }, { width: 412, height: 839 }]) {
  test(`opt-in card persists beyond 2.8 seconds and backdrop tap dismisses only at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const preview = await openPreview(page, true);
    const before = await page.evaluate(() => window.opponentPreviewMutationCount);
    await page.waitForTimeout(3400);
    await expect(preview).toBeVisible();
    const backdrop = page.getByTestId("opponent-preview-backdrop");
    await expect(backdrop).toBeVisible();
    // The backdrop must actually win hit-testing even above a live action.
    const pass = page.getByRole("button", { name: "Pass Priority", exact: true });
    const rect = await pass.boundingBox();
    expect(rect).not.toBeNull();
    const point = { x: rect!.x + rect!.width / 2, y: rect!.y + rect!.height / 2 };
    expect(await backdrop.evaluate((el, point) => document.elementFromPoint(point.x, point.y) === el, point)).toBe(true);
    // Tapping through to the underlying action would mutate the game.
    await page.touchscreen.tap(point.x, point.y);
    await expect(preview).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Pass Priority", exact: true })).toBeEnabled();
    expect(await page.evaluate(() => window.opponentPreviewMutationCount)).toBe(before);
    await expect.poll(async () => (await savedGame(page)).objects[String(cardId)]?.zone).toBe("Graveyard");
  });
}

test.describe("desktop reading", () => {
  test.use({ viewport: { width: 1280, height: 720 }, isMobile: false, hasTouch: false });
  test("desktop mouse dismissal does not submit a game action", async ({ page }) => {
    const preview = await openPreview(page, true);
    await page.waitForTimeout(3200);
    await expect(preview).toBeVisible();
    const before = await page.evaluate(() => window.opponentPreviewMutationCount);
    await page.getByTestId("opponent-preview-backdrop").click({ position: { x: 10, y: 10 } });
    await expect(preview).toHaveCount(0);
    expect(await page.evaluate(() => window.opponentPreviewMutationCount)).toBe(before);
  });
});

test("Pacing option is off on existing saves and persists after toggling", async ({ page }) => {
  await page.setViewportSize({ width: 839, height: 387 });
  await openBotSave(page);
  const openPacing = async () => {
    await page.getByRole("button", { name: "Game menu", exact: true }).click();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Pacing", exact: true }).click();
    return page.getByRole("checkbox", { name: /Keep opponent cards open until dismissed/ });
  };
  const setting = await openPacing();
  await expect(setting).not.toBeChecked();
  await setting.check();
  await expect(setting).toBeChecked();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("phase-preferences")!).state.pauseToReadOpponentCards)).toBe(true);
  await page.reload();
  await expect(page.locator("[data-testid=player-area-0]")).toBeVisible({ timeout: 90_000 });
  await expect(await openPacing()).toBeChecked();
});

for (const viewport of [{ width: 839, height: 387 }, { width: 412, height: 839 }]) {
  for (const hold of [false, true]) {
    test(`real opponent cast renders complete mocked card art, no duplicate text, ${hold ? "held" : "timed"} ${viewport.width}×${viewport.height}`, async ({ page, browserName }) => {
      await page.setViewportSize(viewport);
      const preview = await openPreview(page, hold, true);
      const art = preview.locator('img[alt="Lightning Bolt"]');
      await expect(art).toBeVisible();
      await expect.poll(() => art.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth === 488 && img.naturalHeight === 680)).toBe(true);
      const button = preview.getByRole("button", { name: hold ? "Done reading opponent card" : "Skip opponent card preview" });
      await expect(preview.locator("[data-opponent-preview-text], [data-opponent-preview-fallback]")).toHaveCount(0);
      await expect(preview).not.toContainText(/deals 3 damage to any target/);
      const rects = await preview.evaluate(el => {
        const art = el.querySelector("img")!.getBoundingClientRect();
        const frame = el.querySelector("[data-opponent-preview-art]")!.getBoundingClientRect();
        const button = el.querySelector("button")!.getBoundingClientRect();
        return { height: art.height, width: art.width, frameHeight: frame.height, frameWidth: frame.width,
          separate: button.right <= art.left || button.left >= art.right || button.bottom <= art.top || button.top >= art.bottom };
      });
      expect(rects.height).toBeGreaterThan(180);
      expect(rects.width / rects.height).toBeGreaterThan(0.70);
      expect(rects.width / rects.height).toBeLessThan(0.74);
      expect(rects.height).toBeGreaterThanOrEqual(rects.frameHeight - 3);
      expect(rects.width).toBeGreaterThanOrEqual(rects.frameWidth - 3);
      expect(rects.separate).toBe(true);
      expect(await button.evaluate(el => (window as unknown as ReachWindow).reachOf(el))).toEqual({ centre: true, wide: true, tall: true });
      const before = await page.evaluate(() => window.opponentPreviewMutationCount);
      if (hold) await page.waitForTimeout(3200);
      await expect(art).toBeVisible();
      await page.screenshot({ path: `test-results/opponent-full-art-${browserName}-${viewport.width}-${hold ? "held" : "timed"}.png` });
      await button.tap({ timeout: 1500 });
      await expect(preview).toHaveCount(0);
      expect(await page.evaluate(() => window.opponentPreviewMutationCount)).toBe(before);
      await expect(page.getByRole("button", { name: "Pass Priority", exact: true })).toBeEnabled();
    });
  }
}
