/// <reference lib="dom" />
import { expect, test, type Locator, type Page } from "@playwright/test";
import { openSave, sceneState, savedGame } from "./phoneLayoutState";

// Export of a real Treasure created by production WASM 4d88b7ee... from
// resolution-TitheLocal.state.json, by declining the optional payment.
const treasure = {"abilities":[{"condition":null,"consumes_source":true,"cost":{"costs":[{"type":"Tap"},{"count":1,"target":{"type":"SelfRef"},"type":"Sacrifice"}],"type":"Composite"},"description":null,"duration":null,"effect":{"produced":{"color_options":["White","Blue","Black","Red","Green"],"count":{"type":"Fixed","value":1},"type":"AnyOneColor"},"type":"Mana"},"forward_result":false,"is_mana_ability":true,"kind":"Activated","optional":false,"optional_targeting":false,"sub_ability":null,"target_prompt":null}],"attached_to":null,"attachments":[],"base_abilities":[{"condition":null,"consumes_source":true,"cost":{"costs":[{"type":"Tap"},{"count":1,"target":{"type":"SelfRef"},"type":"Sacrifice"}],"type":"Composite"},"description":null,"duration":null,"effect":{"produced":{"color_options":["White","Blue","Black","Red","Green"],"count":{"type":"Fixed","value":1},"type":"AnyOneColor"},"type":"Mana"},"forward_result":false,"is_mana_ability":true,"kind":"Activated","optional":false,"optional_targeting":false,"sub_ability":null,"target_prompt":null}],"base_card_types":{"core_types":["Artifact"],"subtypes":["Treasure"],"supertypes":[]},"base_characteristics_initialized":true,"base_color":[],"base_controller":1,"base_keywords":[],"base_name":"Treasure","base_power":null,"base_toughness":null,"card_id":0,"card_types":{"core_types":["Artifact"],"subtypes":["Treasure"],"supertypes":[]},"color":[],"controller":1,"counters":{},"damage_marked":0,"dealt_deathtouch_damage":false,"display_source":"Token","entered_battlefield_turn":2,"face_down":false,"flipped":false,"has_mana_ability":true,"id":12,"incarnation":1,"is_token":true,"keywords":[],"linked_color":"Undefined","loyalty":null,"mana_ability_index":0,"mana_cost":{"generic":0,"shards":[],"type":"Cost"},"name":"Treasure","owner":1,"power":null,"replacement_definitions":[],"static_definitions":[],"summoning_sick":true,"tapped":false,"timestamp":5,"token_art":{"colors":[],"has_abilities":true,"power":null,"subtypes":["Treasure"],"toughness":null},"token_image_ref":{"preset_id":"689f3fc1-adb2-5cbe-9f22-65d4b99d5dd8","scryfall_id":"0559f9f3-eff0-465d-93c1-e875a8afe87f","scryfall_oracle_id":"3c549374-6c37-42e0-8d88-a8555d46732d"},"toughness":null,"transformed":false,"trigger_definitions":[],"zone":"Battlefield"};
const ids = { own: [201, 202], opponent: [211, 212] };
function fixture(stacked: boolean) {
  const state = sceneState("board", 2);
  const objects = state.objects as Record<number, Record<string, unknown>>;
  const battlefield = state.battlefield as number[];
  // Sparse support lanes, like the reported board; own active mana source
  // and the opponent's public artifacts are genuine engine tokens.
  for (const [owner, group] of [[0, ids.own], [1, ids.opponent]] as const) {
    for (const id of group.slice(0, stacked ? 2 : 1)) {
      objects[id] = { ...treasure, id, owner, controller: owner, base_controller: owner, timestamp: id };
      battlefield.push(id);
    }
  }
  // A known healthy non-token group verifies the shared badge implementation.
  objects[204] = { ...objects[101], id: 204, timestamp: 204 };
  objects[204].card_id = objects[101].card_id;
  battlefield.push(204);
  state.next_object_id = 1000;
  return state;
}
test.use({ hasTouch: true, isMobile: true, serviceWorkers: "block", viewport: { width: 852, height: 393 } });

async function hold(page: Page, browserName: string, point: {x:number;y:number}, expected: string) {
  const preview = page.locator("[data-card-preview]");
  const hit = await page.evaluate(({x,y}) => {
    const el = document.elementFromPoint(x,y);
    return { badge: el?.closest("[data-permanent-count]")?.getAttribute("data-permanent-count") ?? null,
      card: el?.closest("[data-permanent-card]")?.getAttribute("data-permanent-card") ?? null };
  }, point);
  console.log("TREASURE_HIT", expected, point, hit);
  if (browserName === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    try {
      await expect(preview, "COUNTED_PERMANENT_HOLD_MUST_PREVIEW").toBeVisible({ timeout: 3000 });
    } finally {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await cdp.detach();
    }
  } else {
    // WebKit has no held-touch CDP; perform a hit-tested actual pointer hold
    // with its own timer and exercise the post-release synthesized click too.
    await page.evaluate(({x,y}) => {
      const el = document.elementFromPoint(x,y);
      if (!el) throw new Error("No hit-tested element");
      (window as unknown as { __heldElement: Element }).__heldElement = el;
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles:true, cancelable:true, pointerId:17, pointerType:"touch", isPrimary:true, button:0, clientX:x, clientY:y }));
    }, point);
    try {
      await expect(preview, "COUNTED_PERMANENT_HOLD_MUST_PREVIEW").toBeVisible({ timeout: 3000 });
    } finally {
      await page.evaluate(({x,y}) => {
        const el = (window as unknown as { __heldElement: Element }).__heldElement;
        const options = { bubbles:true, cancelable:true, pointerId:17, pointerType:"touch", isPrimary:true, button:0, clientX:x, clientY:y };
        el.dispatchEvent(new PointerEvent("pointerup", options));
        el.dispatchEvent(new PointerEvent("click", { ...options, detail:1 }));
      }, point);
    }
  }
  await expect(preview).toBeVisible();
  expect(await preview.evaluate((el,name) => el.textContent?.includes(name) ||
    !!Array.from(el.querySelectorAll("[alt],[aria-label]")).find(child => child.getAttribute("alt") === name || child.getAttribute("aria-label") === name), expected)).toBe(true);
  await page.touchscreen.tap(3,3);
  await expect(preview).not.toBeVisible();
}
async function center(el: Locator) {
  await expect(el).toBeVisible();
  const rect = (await el.boundingBox())!;
  return { x: rect.x + rect.width/2, y: rect.y + rect.height/2 };
}
async function unchanged(page: Page, before: Awaited<ReturnType<typeof savedGame>>) {
  const after = await savedGame(page);
  expect(after.battlefield).toEqual(before.battlefield);
  expect(after.waiting_for).toEqual(before.waiting_for);
  expect(after.players.map(p=>[p.hand,p.life,p.mana_pool])).toEqual(before.players.map(p=>[p.hand,p.life,p.mana_pool]));
  for(const id of [...ids.own,...ids.opponent]) expect(after.objects[id]?.tapped).toEqual(before.objects[id]?.tapped);
}
test("counted Treasure badge and artwork hold preview without consuming or expanding; short tap still expands", async ({ page, browserName }) => {
  await openSave(page, JSON.stringify(fixture(true)), "auto", { battlefieldCardDisplay:"art_crop", collapseSupport:"off", collapseLands:"off" }, null);
  const before = await savedGame(page);
  for (const [seat, group] of [[0,ids.own],[1,ids.opponent]] as const) {
    const area = page.locator(`[data-testid=player-area-${seat}]`);
    const card = area.locator(`[data-grouped-ids~="${group[0]}"]`);
    await expect(card).toHaveAttribute("data-grouped-ids", new RegExp(String(group[1])));
    const slot = card.locator("..");
    const badge = slot.locator("button[data-permanent-count=pile]");
    await expect(badge).toHaveText("×2");
    const p = await center(badge);
    expect(await badge.evaluate(el=>{ const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)); }), "badge hit region must be real").toBe(true);
    await hold(page,browserName,p,"Treasure");
    await unchanged(page,before);
    await expect(card).toBeVisible();
    const art = await center(card);
    await hold(page,browserName,art,"Treasure");
    await unchanged(page,before);
    await expect(card).toBeVisible();
    await badge.tap();
    for (const id of group) await expect(area.locator(`[data-permanent-card="${id}"]`)).toBeVisible();
    await expect(area.locator(`[data-grouped-ids~="${group[0]}"]`)).toHaveCount(0);
    await unchanged(page,before);
  }
});
test("single Treasure own and opponent holds still preview; ordinary own tap can spend one Treasure", async ({page,browserName}) => {
  await openSave(page, JSON.stringify(fixture(false)), "auto", { battlefieldCardDisplay:"art_crop", collapseSupport:"off", collapseLands:"off" }, null);
  const before=await savedGame(page);
  for (const id of [ids.own[0],ids.opponent[0]]) {
    const tile=page.locator(`[data-permanent-card="${id}"]`);
    await hold(page,browserName,await center(tile),"Treasure");
    await unchanged(page,before);
  }
  const own=page.locator(`[data-permanent-card="${ids.own[0]}"]`);
  await own.tap();
  // The actual engine must open a legal mana choice or the ability chooser;
  // never silently consume a token on hold.
  const dialog=page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  expect(await dialog.textContent()).toMatch(/mana|Treasure/i);
  console.log("TREASURE_TAP_DIALOG", await dialog.textContent());
});
