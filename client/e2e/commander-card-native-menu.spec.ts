/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { database, savedGame, sceneState } from "./phoneLayoutState";

test.use({ hasTouch: true, isMobile: true, serviceWorkers: "block" });
const old = process.env.COMMANDER_NATIVE_MENU_EXPECT_OLD === "1";
const realCard = (key: string) => {
  const rows = readFileSync(new URL(`../../crates/engine/tests/fixtures/integration_cards/${key[0]}.jsonl`, import.meta.url), "utf8");
  return JSON.parse(rows.split("\n").find(row => row.startsWith(`{"key":${JSON.stringify(key)},`))!).card as Record<string, unknown>;
};
const cards = { ...database, "treasure map": realCard("treasure map"), "treasure cove": realCard("treasure cove"), "rhystic study": realCard("rhystic study"),
  "serra angel": realCard("serra angel"), island: realCard("island"), "lightning bolt": realCard("lightning bolt") };

function board() {
  const state = sceneState("board", 2);
  const objects = state.objects as Record<number, Record<string, unknown>>;
  const keep = new Set([100, 103, 104, 105, 110, 114]);
  for (const id of state.battlefield as number[]) if (!keep.has(id)) delete objects[id];
  state.battlefield = (state.battlefield as number[]).filter(id => keep.has(id));
  for (const [id, key] of [[103, "treasure map"], [105, "rhystic study"]] as const) {
    const card = cards[key];
    Object.assign(objects[id], {
      name: card.name, base_name: card.name, card_types: card.card_type, base_card_types: card.card_type,
      mana_cost: card.mana_cost, base_mana_cost: card.mana_cost,
      power: null, toughness: null, base_power: null, base_toughness: null,
      keywords: card.keywords, base_keywords: card.keywords,
      abilities: card.abilities, base_abilities: card.abilities,
      trigger_definitions: card.triggers, base_trigger_definitions: card.triggers,
      static_definitions: card.static_abilities, base_static_definitions: card.static_abilities,
      replacement_definitions: card.replacements, base_replacement_definitions: card.replacements,
      printed_ref: { oracle_id: card.scryfall_oracle_id, face_name: card.name },
      base_printed_ref: { oracle_id: card.scryfall_oracle_id, face_name: card.name },
    });
  }
  for (const [id, key] of [[104, "serra angel"], [100, "island"], [900, "lightning bolt"]] as const) {
    const card = cards[key];
    Object.assign(objects[id], { printed_ref: { oracle_id: card.scryfall_oracle_id, face_name: card.name },
      base_printed_ref: { oracle_id: card.scryfall_oracle_id, face_name: card.name } });
  }
  objects[990] = { ...objects[900], id: 990, card_id: 990, zone: "Graveyard" };
  (state.players as { graveyard: number[] }[])[0].graveyard = [990];
  state.next_object_id = 1100;
  return JSON.stringify(state);
}

async function openGame(page: Page, save: string, cardData: Record<string, { name?: unknown; scryfall_oracle_id?: unknown }>) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route(/\/card-data(?:-[0-9a-f]+)?\.json(?:\?.*)?$/, route => route.fulfill({ json: cardData }));
  const imaged = Object.fromEntries(Object.entries(cardData).flatMap(([key, card], index) => {
    const oracle = typeof card.scryfall_oracle_id === "string" ? card.scryfall_oracle_id : `00000000-0000-4000-8000-${String(index).padStart(12,"0")}`;
    const entry = { oracle_id: oracle, name: card.name ?? key, mana_cost: "", cmc: 1, type_line: "",
      face_names: [key], colors: [], color_identity: [], keywords: [],
      faces: [{ normal: `https://cards.scryfall.io/normal/1/2/${oracle}.jpg`, art_crop: `https://cards.scryfall.io/art_crop/1/2/${oracle}.jpg` }] };
    return [[key, entry], [oracle, entry]];
  }));
  await page.route("**/scryfall-data.json", route => route.fulfill({ json: imaged }));
  // Deterministic real <img> branch, independent of external CDN/copyrighted art.
  await page.route("https://cards.scryfall.io/**", route => route.fulfill({
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#345"/><rect x="20" y="55" width="448" height="350" fill="#ab9"/><rect x="20" y="425" width="448" height="210" fill="#ddd"/></svg>',
  }));
  await page.route("**/scryfall-sets.json", route => route.fulfill({ json: {} }));
  await page.route("https://api.scryfall.com/**", route => route.fulfill({ json: { object: "list", total_cards: 0, has_more: false, data: [] } }));
  await page.addInitScript(() => {
    localStorage.setItem("phase-preferences", JSON.stringify({ version: 42, state: {
      language: "en", nativeEngineEnabled: false, boardBackground: "none",
      animationSpeedMultiplier: 0, masterVolume: 0, sfxVolume: 0, musicVolume: 0,
      priorityPassingMode: "FullControl", cardPreviewMode: "side",
      dismissedFlowHelpNudge: true, dismissedSandboxToolsNudge: true,
      dismissedReportCardNudge: true, multiplayerSplitLayoutNudgeDismissed: true,
      logPanelLastChoice: "closed", collapseSupport: "off", collapseLands: "off",
      battlefieldCardDisplay: "art_crop",
    } }));
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Load Game State", exact: true }).click();
  await page.getByRole("textbox").fill(save);
  await page.getByRole("button", { name: "Load", exact: true }).click();
  await expect(page.locator("[data-testid=player-area-0]")).toBeVisible({ timeout: 90_000 });
  await page.getByRole("button", { name: "Dismiss", exact: true }).click({ timeout: 1000 }).catch(() => undefined);
}

async function hold(page: Page, card: Locator, browserName: string) {
  await expect(card).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  const r = (await card.boundingBox())!;
  const point = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  if (browserName === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await expect(page.locator("[data-card-preview]")).toBeVisible({ timeout: 5000 });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
  } else {
    await card.dispatchEvent("pointerdown", { bubbles: true, pointerId: 17, pointerType: "touch",
      isPrimary: true, button: 0, clientX: point.x, clientY: point.y });
    await expect(page.locator("[data-card-preview]")).toBeVisible({ timeout: 5000 });
    await card.dispatchEvent("pointerup", { bubbles: true, pointerId: 17, pointerType: "touch",
      isPrimary: true, button: 0, clientX: point.x, clientY: point.y });
  }
}

async function nativeMenus(image: Locator) {
  return image.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const init = { bubbles: true, cancelable: true, button: 2, clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2 };
    const touch = new PointerEvent("contextmenu", { ...init, pointerType: "touch" });
    const pen = new PointerEvent("contextmenu", { ...init, pointerType: "pen" });
    const legacy = new MouseEvent("contextmenu", init);
    const mouse = new PointerEvent("contextmenu", { ...init, pointerType: "mouse" });
    return [touch, pen, legacy, mouse].map(event => !el.dispatchEvent(event));
  });
}

async function readyImage(image: Locator) {
  await expect(image).toBeVisible({ timeout: 10000 });
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
}

for (const viewport of [{ width: 853, height: 393 }, { width: 393, height: 853 }]) {
  test(`all real card-preview images cancel native touch menus at ${viewport.width}x${viewport.height}`, async ({ page, browserName }) => {
    await page.setViewportSize(viewport);
    await openGame(page, board(), cards);
    const before = await savedGame(page);
    const checks = old ? [[103, "Treasure Map"], [105, "Rhystic Study"]] as const : [[103, "Treasure Map"], [105, "Rhystic Study"], [104, "Serra Angel"], [100, "Island"]] as const;
    for (const [id, name] of checks) {
      await hold(page, page.locator(`[data-permanent-card="${id}"]`), browserName);
      const preview = page.locator("[data-card-preview]");
      const image = preview.locator(`img[alt="${name}"]`).first();
      await readyImage(image);
      // Exact H reproduced: image was visible outside the board-column and
      // its cancelable native touch contextmenu event was not prevented.
      expect(await image.evaluate(el => el.closest("[data-game-board-column]") === null)).toBe(true);
      const cancelled = await nativeMenus(image);
      expect(cancelled, `${name}: touch / pen / legacy / explicit mouse`).toEqual(old ? [false, false, false, false] : [true, true, true, false]);
      await expect(preview).toBeVisible();
      const report = preview.getByRole("button", { name: /Report a problem/ });
      if (await report.count()) {
        // Native control within preview must not become part of the guard.
        const preserved = await report.evaluate(el => el.dispatchEvent(new PointerEvent("contextmenu",{ bubbles: true, cancelable: true, pointerType: "touch" })));
        expect(preserved).toBe(true);
      }
      await page.touchscreen.tap(3, 3);
      await expect(preview).not.toBeVisible();
    }
    if (!old) {
      const handImage = page.locator("[data-hand-card] img").first();
      await readyImage(handImage);
      // Board ancestor already owns desktop contextmenu; touch variants must
      // remain canceled when the source is a visible hand face.
      expect((await nativeMenus(handImage)).slice(0, 3)).toEqual([true, true, true]);
      const grave = page.locator('[data-graveyard-pile="0"]');
      await expect(grave).toBeVisible();
      await grave.tap();
      const zoneDialog = page.getByRole("dialog", { name: /^Graveyard/ });
      await expect(zoneDialog).toBeVisible();
      const zoneImage = zoneDialog.locator('img[alt="Lightning Bolt"]').first();
      await readyImage(zoneImage);
      expect((await nativeMenus(zoneImage)).slice(0,3)).toEqual([true,true,true]);
      await page.keyboard.press("Escape");
    }
    const after = await savedGame(page);
    expect(after.battlefield).toEqual(before.battlefield);
    expect(after.players.map(p => [p.hand,p.life,p.graveyard])).toEqual(before.players.map(p => [p.hand,p.life,p.graveyard]));
  });
}

test("real free-cast choice card art cancels touch, not its explicit choose control", async ({page}) => {
  test.skip(old, "old negative control targets the exact reported full preview");
  await page.setViewportSize({width: 853, height: 393});
  const save = readFileSync(new URL("./fixtures/freeCastWindowSave.json", import.meta.url), "utf8");
  const offered = JSON.parse(readFileSync(new URL("./fixtures/freeCastWindowCards.json", import.meta.url), "utf8"));
  await openGame(page, save, { ...database, ...offered });
  const dialog = page.getByRole("dialog", {name:"Cast a spell for free"});
  await expect(dialog).toBeVisible();
  const previewButton = dialog.getByRole("button",{name:"View full card: Generous Gift"});
  const face = previewButton.locator("img").first();
  await readyImage(face);
  expect((await nativeMenus(face)).slice(0,3)).toEqual([true,true,true]);
  const before = await savedGame(page);
  await previewButton.tap();
  await expect(page.locator("[data-card-preview]")).toBeVisible();
  expect((await savedGame(page)).waiting_for).toEqual(before.waiting_for);
  await page.touchscreen.tap(3,3);
  await expect(dialog).toBeVisible();
});
