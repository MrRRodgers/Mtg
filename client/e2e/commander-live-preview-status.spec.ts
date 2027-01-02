/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { devices, expect, test, type Page, type Locator } from "@playwright/test";
import { database, openSave, savedGame, sceneState } from "./phoneLayoutState";

// Chromium must retain its real CDP touch path. For the WebKit proof use its
// iPhone profile and the same portable press/hold/release path as the other
// manual-card-preview Safari regression.
test.use({ ...devices[process.env.PREVIEW_WEBKIT_PROFILE === "1" ? "iPhone 13" : "Pixel 7"], serviceWorkers: "block" });
const hostId = 104;
const gearId = 990;
const auraId = 991;
const tempId = 992;
const printed = (key: string) => {
  const shard = key[0];
  const source = readFileSync(new URL(`../../crates/engine/tests/fixtures/integration_cards/${shard}.jsonl`, import.meta.url), "utf8");
  const row = source.split("\n").find(line => line.startsWith(`{"key":"${key}",`));
  if (!row) throw Error("Missing exact card fixture: " + key);
  return JSON.parse(row).card;
};
const gear = printed("basilisk collar");
const aura = printed("benevolent blessing");
const mom = printed("mother of runes");
const cardDb = { ...database, "basilisk collar": gear, "benevolent blessing": aura, "mother of runes": mom };

function board() {
  const state = sceneState("board", 4);
  const objects = state.objects as Record<number, Record<string, unknown>>;
  const host = objects[hostId];
  // A real printed Serra Angel with two equipped/enchanted grants, a
  // separately chosen temporary protection and counters from previous action.
  Object.assign(host, {
    keywords: ["Flying", "Vigilance"], base_keywords: ["Flying", "Vigilance"],
    counters: { shield: 1, P1P1: 2 }, power: 6, toughness: 6,
    attachments: [gearId, auraId], base_characteristics_initialized: true,
    base_controller: 0, color: ["White"], base_color: ["White"],
  });
  const add = (id: number, card: ReturnType<typeof printed>, extra: Record<string, unknown>) => {
    objects[id] = {
      ...objects[103], id, card_id: id, name: card.name, base_name: card.name,
      card_types: card.card_type, base_card_types: card.card_type,
      mana_cost: card.mana_cost, base_mana_cost: card.mana_cost,
      power: card.power?.value ?? null, base_power: card.power?.value ?? null,
      toughness: card.toughness?.value ?? null, base_toughness: card.toughness?.value ?? null,
      keywords: card.keywords, base_keywords: card.keywords,
      abilities: card.abilities, base_abilities: card.abilities,
      trigger_definitions: card.triggers, base_trigger_definitions: card.triggers,
      static_definitions: card.static_abilities, base_static_definitions: card.static_abilities,
      replacement_definitions: card.replacements, base_replacement_definitions: card.replacements,
      base_characteristics_initialized: true, base_controller: 0, timestamp: id,
      counters: {}, attachments: [], ...extra,
    };
    (state.battlefield as number[]).push(id);
  };
  add(gearId, gear, { attached_to: {type:"Object",data:hostId} });
  add(auraId, aura, { attached_to: {type:"Object",data:hostId}, chosen_attributes: [{type:"Color",value:"Black"}], color:["White"],base_color:["White"] });
  add(tempId, mom, { tapped:true, color:["White"],base_color:["White"] });
  // Mother of Runes' exact live until-end-of-turn grant (same projection
  // fixture shape used by the core keyword-marker browser suite).
  Object.assign(state, {
    transient_continuous_effects: [{
      id: 1, source_id: tempId, source_name: mom.name, public_source_name: mom.name,
      controller: 0, timestamp: 993, duration: "UntilEndOfTurn",
      affected: { type:"SpecificObject", id:hostId },
      affected_recipient: { object_id:hostId, incarnation:0 },
      modifications: [{type:"AddKeyword", keyword:{Protection:{Color:"Red"}}}],
    }],
    ability_onset_record: "Recorded", next_continuous_effect_id: 2, next_object_id: 1000, next_timestamp: 994,
    phase: "End", ring_bearer: {0:hostId},
  });
  // Sparse lanes so a compact landscape hold selects the painted host rather
  // than an unrelated card; each opponent has ordinary live library cards.
  const keep = new Set([100,101,102,103,104,105,110,114,120,124,130,134,gearId,auraId,tempId]);
  const old = state.battlefield as number[];
  state.battlefield = old.filter(id => keep.has(id));
  for (const id of old) if (!keep.has(id)) delete objects[id];
  const players = state.players as {id:number;library:number[];hand:number[]}[];
  for (const other of players.slice(1)) {
    for (let i=0;i<5;i++) {
      const id=1100+other.id*10+i;
      objects[id]={...objects[950],id,card_id:id,owner:other.id,controller:other.id,base_controller:other.id,zone:"Library"};
      other.library.push(id);
    }
  }
  state.next_object_id=1150;
  return state;
}

/** Reparenting a seat in WebKit can detach the initially found tile before
 * Playwright's scroll action settles. The game board is already viewport
 * contained. Wait for a real painted, reachable point on the current live
 * element instead of retaining a stale DOM node or forcing a click. */
async function probePaintedPoint(locator: Locator, cardFace: boolean) {
  return locator.evaluate((el, face) => {
    const r=el.getBoundingClientRect();
    for (const x of [0.5,0.7,0.35,0.2,0.8]) for (const y of [0.45,0.3,0.6,0.2,0.8]) {
      const px=r.x+r.width*x, py=r.y+r.height*y;
      const node=document.elementFromPoint(px,py);
      const own=face ? node?.closest("[data-permanent-card]")===el && !node.closest("button") : !!node && el.contains(node);
      if(own) return {x:px,y:py};
    }
    return null;
  }, cardFace, {timeout:1000}).catch(() => null);
}

async function paintedPoint(locator: Locator, cardFace: boolean) {
  const hit: { point: { x: number; y: number } | null } = { point: null };
  await expect.poll(async () => {
    hit.point = await probePaintedPoint(locator,cardFace);
    return hit.point != null;
  }, {timeout:10000,message: "actual painted element has a reachable point"}).toBe(true);
  if(!hit.point) throw Error("The painted UI control disappeared");
  return hit.point;
}

async function hold(page: Page, tile: Locator, browserName: string) {
  if(browserName!=="chromium") {
    const point=await paintedPoint(tile,true);
    const init={bubbles:true,pointerId:17,pointerType:"touch",isPrimary:true,button:0,clientX:point.x,clientY:point.y};
    await tile.dispatchEvent("pointerdown",init,{timeout:5000});
    await expect(page.locator("[data-card-preview]")).toBeVisible({timeout:5000});
    await tile.dispatchEvent("pointerup",init,{timeout:5000});
    return;
  }
  await tile.scrollIntoViewIfNeeded();
  const r = await tile.boundingBox();
  if (!r) throw Error("No host painted bounds");
  // Make sure the touch lands on the actual host, not the attached mini card.
  const point = await tile.evaluate(el => {
    const r=el.getBoundingClientRect();
    for (const x of [0.5,0.7,0.35]) for (const y of [0.45,0.3,0.6]) {
      const hit=document.elementFromPoint(r.x+r.width*x,r.y+r.height*y);
      if (hit?.closest("[data-permanent-card]")===el && !hit.closest("button")) return {x:r.x+r.width*x,y:r.y+r.height*y};
    }
    return {x:r.x+r.width/2,y:r.y+r.height/2};
  });
  const cdp=await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[point]});
  await page.waitForTimeout(850);
  await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await cdp.detach();
}

type Box={x:number;y:number;width:number;height:number};
function overlaps(a:Box,b:Box) {
  return Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>1
    && Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>1;
}
async function checkGeometry(page:Page, preview:Locator) {
  const rail=preview.locator("[data-card-preview-status-rail]");
  const frame=preview.locator("div.relative.shrink-0.overflow-hidden.rounded-lg");
  const report=preview.getByRole("button",{name:"Report a problem",exact:true});
  for (const [name,el] of [["rail",rail],["frame",frame],["report",report]] as const) {
    await expect(el).toBeVisible();
    const r=(await el.boundingBox())!;
    const v=page.viewportSize()!;
    expect(r.x,`${name} must stay onscreen`).toBeGreaterThanOrEqual(-1);
    expect(r.y,`${name} must stay onscreen`).toBeGreaterThanOrEqual(-1);
    expect(r.x+r.width,`${name} must stay onscreen`).toBeLessThanOrEqual(v.width+1);
    expect(r.y+r.height,`${name} must stay onscreen`).toBeLessThanOrEqual(v.height+1);
  }
  expect(overlaps((await rail.boundingBox())!,(await frame.boundingBox())!)).toBe(false);
  expect(overlaps((await rail.boundingBox())!,(await report.boundingBox())!)).toBe(false);
  expect(overlaps((await report.boundingBox())!,(await frame.boundingBox())!)).toBe(false);
  return rail;
}

for(const viewport of [{width:393,height:852},{width:852,height:393},{width:568,height:320}]) {
  test.describe(`live equipped preview ${viewport.width}×${viewport.height}`,()=>{
    test.use({viewport});
    test("actual engine status projection, no overlay of card or actions, attachment inspection and dismissal remain usable",async({page,browserName})=>{
      await page.route("**/audio/**",route=>route.abort());
      // Use a deterministic non-copyrighted placeholder image of the same
      // intrinsic ratio so layout checks exercise the actual art branch.
      const oracle_id="4b7ac066-e5c7-43e6-9e7e-2739b24a905d";
      const normal=`https://cards.scryfall.io/normal/4/b/${oracle_id}.jpg`;
      const art={oracle_id,name:"Serra Angel",face_names:["serra angel"],faces:[{normal,art_crop:normal,small:normal}],mana_cost:"{3}{W}{W}",cmc:5,type_line:"Creature — Angel",colors:["W"],color_identity:["W"],keywords:["Flying","Vigilance"]};
      await page.route(`https://cards.scryfall.io/**/4/b/${oracle_id}.jpg*`,route=>route.fulfill({
        contentType:"image/svg+xml",
        body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680" viewBox="0 0 488 680"><rect width="488" height="680" fill="#475569"/><rect x="24" y="70" width="440" height="300" rx="12" fill="#fde68a"/><rect x="24" y="400" width="440" height="240" rx="12" fill="#f1f5f9"/><text x="28" y="42" fill="#fff">Serra Angel</text><text x="36" y="440">Flying, vigilance</text><text x="410" y="630">4/4</text></svg>',
      }));
      await openSave(page,JSON.stringify(board()),"auto",{battlefieldCardDisplay:"art_crop",collapseLands:"off",collapseSupport:"off",priorityPassingMode:"FullControl"},cardDb,{"serra angel":art,[oracle_id]:art});
      const before=await savedGame(page);
      expect(before.objects[hostId].attachments).toContain(gearId);
      expect(before.objects[hostId].attachments).toContain(auraId);
      const host=page.locator(`[data-permanent-card="${hostId}"]`);
      await expect(host).toBeVisible();
      await hold(page,host,browserName);
      const preview=page.locator("[data-card-preview]");
      await expect(preview).toBeVisible();
      const rail=await checkGeometry(page,preview);
      const image=preview.locator('img[alt="Serra Angel"]');
      await expect(image).toBeVisible();
      await expect.poll(()=>image.evaluate((el:HTMLImageElement)=>el.complete&&el.naturalWidth===488)).toBe(true);
      expect(overlaps((await rail.boundingBox())!,(await image.boundingBox())!)).toBe(false);
      const flying=rail.locator('[data-preview-keyword="Flying"]');
      await expect(flying.locator('[data-keyword-icon="Flying"]')).toBeVisible();
      await expect(flying.locator('[data-marker-shape="circle"]')).toBeVisible();
      for (const word of ["Deathtouch","Lifelink"]) {
        const row=rail.locator(`[data-preview-keyword="${word}"]`);
        await expect(row).toHaveAttribute("data-keyword-origin","granted");
        await expect(row).toContainText("Basilisk Collar");
        await expect(row.locator('[data-marker-shape="diamond"]')).toHaveCount(1);
      }
      await expect(rail.locator('[data-preview-keyword="Protection from black"]')).toContainText("Benevolent Blessing");
      await expect(rail.locator('[data-preview-keyword="Protection from red"]')).toContainText("Mother of Runes");
      await expect(rail.locator('[data-preview-counter="shield"]')).toHaveText("shield ×1");
      await expect(rail.locator('[data-preview-counter="P1P1"]')).toHaveText("+1/+1 ×2");
      await expect(rail.locator("[data-preview-counter]")).toHaveCount(2);
      await expect(rail.locator('[data-preview-status="ring_bearer"]')).toHaveText("Ring-bearer");
      await expect(rail.locator("button")).toHaveCount(0);
      // Crowded rail can scroll its own contents and stops the touch context
      // menu without intercepting its separate action strip.
      expect(await rail.evaluate(el=>el.scrollHeight >= el.clientHeight)).toBe(true);
      expect(await flying.evaluate(el=>{
        const ev=new PointerEvent("contextmenu",{bubbles:true,cancelable:true,pointerType:"touch"});
        el.dispatchEvent(ev); return ev.defaultPrevented;
      })).toBe(true);
      await page.screenshot({path:`test-results/equipped-preview-${browserName}-${viewport.width}.png`});
      const ring=rail.locator('[data-preview-status="ring_bearer"]');
      console.log("preview geometry and icon checks complete",browserName,viewport.width);
      if(browserName==="chromium") await ring.scrollIntoViewIfNeeded();
      else await ring.evaluate(el=>el.scrollIntoView({block:"nearest",inline:"nearest"}),undefined,{timeout:5000});
      const ringBox=(await ring.boundingBox())!, railBox=(await rail.boundingBox())!;
      expect(ringBox.y).toBeGreaterThanOrEqual(railBox.y-1);
      expect(ringBox.y+ringBox.height).toBeLessThanOrEqual(railBox.y+railBox.height+1);
      await page.touchscreen.tap(3,3);
      await expect(preview).not.toBeVisible();
      console.log("preview read-only scroll and dismiss complete",browserName,viewport.width);
      // At this density one attachment remains visible, and the second
      // is represented by the existing collapsed +1 control.
      const own=page.getByTestId("player-area-0");
      const badge=own.getByRole("button",{name:"Show 1 hidden attached card",exact:true});
      await expect(badge).toBeVisible();
      let overflowDrawer: Locator | undefined;
      if(browserName==="chromium") await badge.tap();
      else {
        // On a cramped horizontally scrolling lane, the little attachment
        // lip can be clipped. Do not fake a direct tap through an occluder:
        // use the board's real View All control if the direct badge has no
        // painted hit point, then the readable host in the opened drawer.
        let point=await probePaintedPoint(badge,false);
        const viewAll=own.locator("[data-creature-overview][data-creature-scroll-horizontal]").getByRole("button",{name:/Open creatures drawer/i});
        if(!point && await viewAll.isVisible()) {
          const viewPoint=await paintedPoint(viewAll,false);
          await page.touchscreen.tap(viewPoint.x,viewPoint.y);
          overflowDrawer=page.locator("[data-battlefield-drawer]");
          await expect(overflowDrawer).toBeVisible();
          await expect(overflowDrawer.locator('[data-permanent-card="104"]')).toBeVisible();
          const readableBadge=overflowDrawer.getByRole("button",{name:"Show 1 hidden attached card",exact:true});
          await expect(readableBadge).toBeVisible();
          point=await paintedPoint(readableBadge,false);
          console.log("using real compact creatures drawer attachment route",browserName,viewport.width);
        }
        const hit=point ?? await paintedPoint(badge,false);
        await page.touchscreen.tap(hit.x,hit.y);
      }
      console.log("attachment badge tapped",browserName,viewport.width);
      const fan=page.locator("[data-attachment-fan]");
      await expect(fan).toBeVisible();
      await expect(fan.locator(`[data-object-id="${gearId}"]`)).toBeVisible();
      await expect(fan.locator(`[data-object-id="${auraId}"]`)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(fan).toHaveCount(0);
      if(overflowDrawer && await overflowDrawer.isVisible()) {
        const close=overflowDrawer.getByRole("button",{name:"Close",exact:true});
        const closePoint=await paintedPoint(close,false);
        await page.touchscreen.tap(closePoint.x,closePoint.y);
        await expect(overflowDrawer).toHaveCount(0);
      }
      console.log("attachment fan roundtrip complete",browserName,viewport.width);
      // On ordinary landscape, really pass the engine's end step. Mother of
      // Runes' temporary keyword expires; the attached grants and counters
      // stay. No test-only derived-state injection.
      if(viewport.width===852) {
        for(let i=0;i<24;i++) {
          const live=await savedGame(page);
          if(!live.objects[hostId].keywords.some(k=>typeof k==="object" && "Protection" in k && JSON.stringify(k).includes('"Red"'))) break;
          const pass=page.getByRole("button",{name:/^(End turn|Pass All|Pass Priority|Go to (?:Next Turn|Untap|Upkeep|Draw|Main Phase 1|Combat|Attackers|Blockers|Damage|End of Combat|Main Phase 2|End Step|Cleanup)|Pass|Resolve)$/i}).filter({visible:true});
          if(await pass.count() && await pass.first().isEnabled()) await pass.first().tap();
          await page.waitForTimeout(750);
        }
        const after=await savedGame(page);
        expect(JSON.stringify(after.objects[hostId].keywords)).not.toContain('"Red"');
        expect(after.objects[hostId].attachments).toContain(gearId);
        expect(after.objects[hostId].counters).toEqual(before.objects[hostId].counters);
        await hold(page,host,browserName);
        await expect(preview.locator('[data-preview-keyword="Protection from red"]')).toHaveCount(0);
        await expect(preview.locator('[data-preview-keyword="Protection from black"]')).toContainText("Benevolent Blessing");
        await expect(preview.locator('[data-preview-keyword="Deathtouch"]')).toContainText("Basilisk Collar");
      }
    });
  });
}
