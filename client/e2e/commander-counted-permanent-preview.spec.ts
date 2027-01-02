/// <reference lib="dom" />
import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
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
  // The floating shell can be visible before its image or named fallback.
  // Keep the exact identity assertion, but wait for the async art presentation.
  await expect.poll(async () => preview.evaluate((el,name) => ({
    matches: !!(el.textContent?.includes(name) ||
      Array.from(el.querySelectorAll("[alt],[aria-label]")).find(child =>
        child.getAttribute("alt") === name || child.getAttribute("aria-label") === name)),
    labels: Array.from(el.querySelectorAll("[alt],[aria-label]")).map(child =>
      child.getAttribute("alt") ?? child.getAttribute("aria-label")),
  }), expected).then(result => {
    if (!result.matches) console.log("COUNTED_PREVIEW_PENDING_IDENTITY", expected, result.labels);
    return result.matches;
  }), { timeout: 10000, message: "COUNTED_PREVIEW_MUST_RENDER_EXPECTED_IDENTITY" }).toBe(true);
  await expect(preview).toBeVisible();
  await page.touchscreen.tap(3,3);
  await expect(preview).not.toBeVisible();
}
async function center(el: Locator) {
  await expect(el).toBeVisible();
  const rect = (await el.boundingBox())!;
  return { x: rect.x + rect.width/2, y: rect.y + rect.height/2 };
}
async function expandedThenClose(page: Page, area: Locator, ids: readonly number[], name: string) {
  const drawer=page.getByRole("dialog").filter({has:page.getByRole("button",{name:`Collapse ${name} group`,exact:true})});
  const inline=area.getByRole("button",{name:`Collapse ${name} group`,exact:true});
  await expect.poll(async()=> (await drawer.isVisible()) || (await inline.isVisible())).toBe(true);
  const where=await drawer.isVisible()?drawer:area;
  for(const id of ids) await expect(where.locator(`[data-permanent-card="${id}"]`)).toBeVisible();
  await expect(where.getByRole("button",{name:`Collapse ${name} group`,exact:true})).toBeVisible();
  console.log("COUNT_SHORT_TAP_EXPANDED",name,await drawer.isVisible()?"drawer":"inline",ids);
  if(await drawer.isVisible()) {
    await drawer.getByRole("button",{name:"Close",exact:true}).tap();
    await expect(drawer).not.toBeVisible();
  }
}
async function unchanged(page: Page, before: Awaited<ReturnType<typeof savedGame>>) {
  const after = await savedGame(page);
  await expect(page.getByRole("dialog")).not.toBeVisible();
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
    await expandedThenClose(page,area,group,"Treasure");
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
  const color=dialog.getByRole("button",{name:"White",exact:true});
  if (await color.isVisible()) {
    await color.tap();
    await dialog.getByRole("button",{name:"Confirm",exact:true}).tap();
  } else {
    // The normal ability confirmation owns initial keyboard focus.
    await page.keyboard.press("Enter");
    const manaChoice=page.getByRole("button",{name:"White",exact:true});
    await expect.poll(async()=> (await manaChoice.isVisible()) || (await savedGame(page)).players[0].mana_pool.mana.length === before.players[0].mana_pool.mana.length+1).toBe(true);
    if (await manaChoice.isVisible()) {
      await manaChoice.tap();
      await page.getByRole("button",{name:"Confirm",exact:true}).tap();
    }
  }
  await expect.poll(async()=> (await savedGame(page)).battlefield.includes(ids.own[0])).toBe(false);
  await expect.poll(async()=> (await savedGame(page)).players[0].mana_pool.mana.length).toBe(before.players[0].mana_pool.mana.length+1);
  const spent=await savedGame(page);
  expect(spent.battlefield.includes(ids.opponent[0])).toBe(true);
  expect(spent.battlefield.filter(id=>id===ids.own[0])).toHaveLength(0);
  console.log("TREASURE_SPENT_EXACTLY_ONE",spent.players[0].mana_pool.mana.length-before.players[0].mana_pool.mana.length);
});

test("artifact stack remains a legal target after inspecting its count badge", async ({page,browserName}) => {
  // Exact engine-exported save after the legal cast of Nature's Claim.
  const save=readFileSync(new URL("./fixtures/commander-treasure-target.state.json",import.meta.url),"utf8");
  await openSave(page,save,"auto",{battlefieldCardDisplay:"art_crop",collapseSupport:"off",collapseLands:"off"},null);
  const before=await savedGame(page);
  expect(before.waiting_for?.type).toBe("TargetSelection");
  const group=page.locator('[data-grouped-ids~="12"]');
  await expect(group).toHaveAttribute("data-grouped-ids",/13/);
  const badge=group.locator("..").locator("button[data-permanent-count=pile]");
  const shell=group.locator('xpath=ancestor::*[@data-group-shell][1]');
  const pick=shell.getByRole("button",{name:/Treasure/}).filter({hasText:/Pick/i});
  await expect(pick).toBeVisible();
  await hold(page,browserName,await center(badge),"Treasure");
  expect((await savedGame(page)).waiting_for).toEqual(before.waiting_for);
  expect((await savedGame(page)).battlefield).toEqual(before.battlefield);
  await expect(page.getByRole("button",{name:"#1",exact:true})).toHaveCount(0);
  await pick.tap();
  await page.getByRole("button",{name:"#1",exact:true}).tap();
  await expect.poll(async()=> (await savedGame(page)).waiting_for?.type).toBe("Priority");
  const after=await savedGame(page);
  expect(after.battlefield).toEqual(before.battlefield);
  expect(JSON.stringify(after.stack)).toMatch(/"Object":(?:12|13)/);
});

test("a healthy grouped land count can be held and still expands on tap", async ({page,browserName})=>{
  await openSave(page,JSON.stringify(fixture(false)),"auto",{battlefieldCardDisplay:"art_crop",collapseSupport:"off",collapseLands:"off"},null);
  const before=await savedGame(page);
  const area=page.locator("[data-testid=player-area-0]");
  const land=area.locator('[data-permanent-card="101"]');
  const group=land.locator('xpath=ancestor::*[@data-staggered-group or @data-group-shell][1]');
  const badge=group.locator("button[data-permanent-count]").first();
  await expect(badge).toHaveText("×2");
  await hold(page,browserName,await center(badge),"Forest");
  await unchanged(page,before);
  await expect(badge).toBeVisible();
  await badge.tap();
  await expandedThenClose(page,area,[101,204],"Forest");
  await unchanged(page,before);
});

test("ordinary count short tap baseline expands real members",async ({page})=>{
  await openSave(page,JSON.stringify(fixture(true)),"auto",{battlefieldCardDisplay:"art_crop",collapseSupport:"off",collapseLands:"off"},null);
  const before=await savedGame(page);
  for(const [seat,group] of [[0,ids.own],[1,ids.opponent]] as const){
    const area=page.locator(`[data-testid=player-area-${seat}]`);
    const card=area.locator(`[data-grouped-ids~="${group[0]}"]`);
    const badge=card.locator("..").locator("button[data-permanent-count=pile]");
    await badge.tap();
    await expandedThenClose(page,area,group,"Treasure");
    await unchanged(page,before);
  }
});
