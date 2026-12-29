/// <reference lib="dom" />
import { devices, expect, test, type Page, type Locator } from "@playwright/test";
import { openSave, savedGame, sceneState } from "./phoneLayoutState";

test.use({ ...devices["Pixel 7"], serviceWorkers: "block" });

function shieldBoard(many: boolean) {
  const state = sceneState("blockers", 2);
  const objects = state.objects as Record<number, Record<string, unknown>>;
  // Scavenging Ooze's printed 2/2; 5 +1/+1 and 1 shield were legally
  // placed earlier in this fixture's match. The engine derives the public UI rows.
  Object.assign(objects[115], {
    name: "Scavenging Ooze", base_name: "Scavenging Ooze",
    card_types: { supertypes: [], core_types: ["Creature"], subtypes: ["Ooze"] },
    base_card_types: { supertypes: [], core_types: ["Creature"], subtypes: ["Ooze"] },
    mana_cost: { type: "Cost", generic: 1, shards: ["Green"] },
    base_mana_cost: { type: "Cost", generic: 1, shards: ["Green"] },
    power: 7, base_power: 2, toughness: 7, base_toughness: 2, tapped: true,
    color: ["Green"], base_color: ["Green"],
    counters: many ? { P1P1: 5, shield: 1, charge: 2, lore: 3, stun: 1 } : { P1P1: 5, shield: 1 },
  });
  state.battlefield = (state.battlefield as number[]).filter(id => id !== 118 && id !== 119);
  const combat = state.combat as { attackers: {object_id: number}[] };
  combat.attackers = combat.attackers.filter(a => a.object_id === 115);
  const prompt = (state.waiting_for as {data:{valid_block_targets:Record<string,number[]>}}).data;
  for (const id of Object.keys(prompt.valid_block_targets)) prompt.valid_block_targets[id] = [115];
  state.format_config = { ...(state.format_config as object), format: "Commander", uses_commander: true, command_zone: true, commander_damage_threshold: 21, deck_size: {type:"Exactly",data:100}, default_deck_copy_limit:{type:"UpTo",data:1}, sideboard_policy:{type:"Forbidden"}, singleton:true,max_players:6,min_players:2 };
  return state;
}
async function hold(page: Page, tile: Locator) {
  await tile.scrollIntoViewIfNeeded();
  const r = (await tile.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{x:r.x+r.width/2,y:r.y+r.height/2}] });
  await page.waitForTimeout(850);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}
type Box = { x: number; y: number; width: number; height: number };
function overlaps(a: Box, b: Box) {
  return Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>1 &&
    Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>1;
}
async function assertCounterTile(tile: Locator, many = false) {
  const plus = tile.locator('[data-live-counter="P1P1"]');
  const shield = tile.locator('[data-live-counter="shield"]');
  await expect(plus).toHaveText(/5$/);
  await expect(shield).toHaveText(/1$/);
  await expect(plus.locator(".ms-counter-plus")).toBeVisible();
  await expect(shield.locator(".ms-counter-shield")).toBeVisible();
  const pt = (await tile.locator("[data-permanent-pt]").boundingBox())!;
  const tileBox = (await tile.boundingBox())!;
  for (const badge of [plus, shield]) {
    const r = (await badge.boundingBox())!;
    expect(overlaps(r,pt), "counter must not overlap displayed P/T").toBe(false);
    expect(r.x).toBeGreaterThanOrEqual(tileBox.x-1);
    expect(r.x+r.width).toBeLessThanOrEqual(tileBox.x+tileBox.width+1);
    expect(r.y).toBeGreaterThanOrEqual(tileBox.y-1);
    expect(r.y+r.height).toBeLessThanOrEqual(tileBox.y+tileBox.height+1);
    expect(await badge.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }),"badge is not clipped or covered").toBe(true);
  }
  // A tapped card rotates both adjacent rectangles; their screen-aligned
  // bounding boxes can overlap even though their painted polygons cannot.
  // The sibling layout positions in the shared strip prove no local overlap.
  const separated = await tile.locator("[data-battlefield-counter-strip]").evaluate(strip => {
    const a = strip.querySelector<HTMLElement>('[data-live-counter="P1P1"]')!.parentElement!;
    const b = strip.querySelector<HTMLElement>('[data-live-counter="shield"]')!.parentElement!;
    return a.offsetParent === b.offsetParent &&
      (a.offsetLeft + a.offsetWidth <= b.offsetLeft || b.offsetLeft + b.offsetWidth <= a.offsetLeft);
  });
  expect(separated).toBe(true);
  if (many) {
    const overflow = tile.locator("[data-live-counter-overflow]");
    await expect(overflow).toHaveText("+3");
    await expect(overflow).toHaveAttribute("aria-label", /charge ×2/);
  }
}
for (const {width,height,many,display} of [
  {width:852,height:393,many:false,display:"art_crop"},
  {width:568,height:320,many:true,display:"art_crop"},
  {width:393,height:852,many:true,display:"art_crop"},
  {width:852,height:393,many:false,display:"full_card"},
]) {
  test(`visible counters ${width}×${height} ${display} ${many ? "multiple" : "two"}`, async ({page}) => {
    await page.setViewportSize({width,height});
    await openSave(page,JSON.stringify(shieldBoard(many)),"auto",{battlefieldCardDisplay:display,collapseLands:"off",collapseSupport:"off"});
    const tile=page.locator('[data-permanent-card="115"]');
    await expect(tile).toBeVisible();
    const savedBefore=await savedGame(page);
    expect(savedBefore.objects[115].counters.shield).toBe(1);
    expect(savedBefore.objects[115].counters.P1P1).toBe(5);
    await assertCounterTile(tile,many);
    await hold(page,tile);
    const preview=page.locator("[data-card-preview]");
    await expect(preview).toBeVisible();
    const summary=preview.locator("[data-card-preview-counters]");
    await expect(summary.locator('[data-preview-counter="P1P1"]')).toHaveText("+1/+1 ×5");
    await expect(summary.locator('[data-preview-counter="shield"]')).toHaveText("shield ×1");
    if(many) {
      await expect(summary.locator("[data-preview-counter]")).toHaveCount(5);
      await expect(summary.locator('[data-preview-counter="charge"]')).toHaveText("charge ×2");
      await expect(summary.locator('[data-preview-counter="lore"]')).toHaveText("lore ×3");
      await expect(summary.locator('[data-preview-counter="stun"]')).toHaveText("stun ×1");
    }
    const cardFace=preview.locator("div.relative.shrink-0.overflow-hidden.rounded-lg");
    await expect(cardFace).toBeVisible();
    expect(overlaps((await summary.boundingBox())!,(await cardFace.boundingBox())!),"counter panel cannot cover card art").toBe(false);
    const report=preview.getByRole("button",{name:"Report a problem",exact:true});
    await expect(report).toBeVisible();
    expect(overlaps((await report.boundingBox())!,(await summary.boundingBox())!)).toBe(false);
    await page.touchscreen.tap(3,3);
    await expect(preview).not.toBeVisible();
    // A real draft selection on the same attacking creature remains reachable,
    // and the uncommitted block cannot change the authoritative counters.
    if(width===852) {
      await page.waitForTimeout(750);
      await page.locator('[data-permanent-card="104"]').tap();
      await tile.tap();
      await expect(page.getByRole("button",{name:"Confirm Blockers (1)",exact:true})).toBeVisible();
      await assertCounterTile(tile,many);
    }
    expect((await savedGame(page)).objects[115].counters).toEqual(savedBefore.objects[115].counters);
  });
}

test("successful normal card image stays clear of live counter panel", async ({page}) => {
  await page.setViewportSize({width:852,height:393});
  await openSave(page,JSON.stringify(shieldBoard(false)),"auto",{battlefieldCardDisplay:"art_crop",collapseLands:"off",collapseSupport:"off"});
  // A deterministic image response exercises the real image rendering branch
  // without depending on an external image CDN or bundling copyrighted art.
  const normal = "https://cards.scryfall.io/normal/1/2/12345678-1234-1234-1234-123456789012.jpg";
  const entry = {
    oracle_id:"12345678-1234-1234-1234-123456789012",name:"Scavenging Ooze",
    face_names:["scavenging ooze"],faces:[{normal,art_crop:normal,small:normal}],
    mana_cost:"{1}{G}",cmc:2,type_line:"Creature — Ooze",colors:["G"],color_identity:["G"],keywords:[],
  };
  await page.route("**/scryfall-data.json",route=>route.fulfill({json:{"scavenging ooze":entry,[entry.oracle_id]:entry}}));
  await page.route("https://cards.scryfall.io/**/1/2/12345678-1234-1234-1234-123456789012.jpg*",route=>route.fulfill({
    contentType:"image/svg+xml",
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680" viewBox="0 0 488 680"><rect width="488" height="680" fill="#134e4a"/><rect x="25" y="70" width="438" height="300" rx="12" fill="#fde68a"/><rect x="25" y="400" width="438" height="240" rx="12" fill="#e2e8f0"/><text x="35" y="42" fill="#fff">Scavenging Ooze</text><text x="400" y="630">2/2</text></svg>',
  }));
  await page.reload();
  const tile=page.locator('[data-permanent-card="115"]');
  await expect(tile).toBeVisible({timeout:90000});
  await hold(page,tile);
  const preview=page.locator("[data-card-preview]");
  const image=preview.locator('img[alt="Scavenging Ooze"]');
  await expect(image).toBeVisible({timeout:10000});
  await expect.poll(()=>image.evaluate((el:HTMLImageElement)=>el.complete&&el.naturalWidth===488)).toBe(true);
  const summary=preview.locator("[data-card-preview-counters]");
  await expect(summary.locator('[data-preview-counter="shield"]')).toHaveText("shield ×1");
  expect(overlaps((await summary.boundingBox())!,(await image.boundingBox())!)).toBe(false);
  const r=(await image.boundingBox())!;
  expect(r.width/r.height).toBeCloseTo(488/680,2);
  await page.touchscreen.tap(3,3);
  await expect(preview).not.toBeVisible();
});
