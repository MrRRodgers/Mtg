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
async function paintedPoint(locator: Locator, cardFace: boolean) {
  const hit: { point: { x: number; y: number } | null } = { point: null };
  await expect.poll(async () => {
    hit.point = await locator.evaluate((el, face) => {
      const r=el.getBoundingClientRect();
      for (const x of [0.5,0.7,0.35,0.2,0.8]) for (const y of [0.45,0.3,0.6,0.2,0.8]) {
        const px=r.x+r.width*x, py=r.y+r.height*y;
        const node=document.elementFromPoint(px,py);
        const own=face ? node?.closest("[data-permanent-card]")===el && !node.closest("button") : !!node && el.contains(node);
        if(own) return {x:px,y:py};
      }
      return null;
    }, cardFace, {timeout:1000}).catch(() => null);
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


async function badgeDiagnostic(badge: Locator) {
  return badge.evaluate(el=>{
    const box=(r:DOMRect)=>({x:r.x,y:r.y,width:r.width,height:r.height});
    const rect=el.getBoundingClientRect();
    let hits=0; const covering=new Set<string>();
    for(let i=1;i<=9;i++) for(let j=1;j<=9;j++){
      const node=document.elementFromPoint(rect.x+rect.width*i/10,rect.y+rect.height*j/10);
      if(node && el.contains(node)) hits++;
      else covering.add(node ? [node.tagName,node.getAttribute("aria-label"),node.getAttribute("class"),node.closest("[data-permanent-card]")?.getAttribute("data-permanent-card")].join("|") : "null");
    }
    const ancestors=[];
    for(let n:Element|null=el;n&&ancestors.length<12;n=n.parentElement){
      const css=getComputedStyle(n);
      ancestors.push({tag:n.tagName,class:n.getAttribute("class"),bbox:box(n.getBoundingClientRect()),overflowX:css.overflowX,overflowY:css.overflowY,zoom:css.zoom,transform:css.transform,pointerEvents:css.pointerEvents,z:css.zIndex,clip:css.clipPath});
    }
    return {bbox:box(rect),hitPoints:hits,covering:[...covering],ancestors};
  });
}
test("Crown live package: compact equipment card attachment inspection remains achievable through its existing View All drawer",async({page,browserName})=>{
  await page.setViewportSize({width:568,height:320});
  await page.route("**/audio/**",route=>route.abort());
  await openSave(page,JSON.stringify(board()),"auto",{battlefieldCardDisplay:"art_crop",collapseLands:"off",collapseSupport:"off",priorityPassingMode:"FullControl"},cardDb);
  const own=page.getByTestId("player-area-0");
  const badge=own.getByRole("button",{name:"Show 1 hidden attached card",exact:true});
  await expect(badge).toBeVisible();
  console.log("BASELINE BEFORE PREVIEW",browserName,JSON.stringify(await badgeDiagnostic(badge)));
  await hold(page,own.locator('[data-permanent-card="104"]'),browserName);
  await expect(page.locator("[data-card-preview]")).toBeVisible();
  await page.touchscreen.tap(3,3);
  await expect(page.locator("[data-card-preview]")).not.toBeVisible();
  console.log("BASELINE AFTER PREVIEW",browserName,JSON.stringify(await badgeDiagnostic(badge)));
  await page.screenshot({path:`test-results/crown-lane-${browserName}.png`});
  const overview=own.getByRole("button",{name:"Open creatures drawer (3 creatures)",exact:true});
  await expect(overview).toBeVisible();
  const viewPoint=await paintedPoint(overview,false);
  await page.touchscreen.tap(viewPoint.x,viewPoint.y);
  const drawer=page.locator("[data-battlefield-drawer]");
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('[data-permanent-card="104"]')).toBeVisible();
  const drawerBadge=drawer.getByRole("button",{name:"Show 1 hidden attached card",exact:true});
  await expect(drawerBadge).toBeVisible();
  console.log("BASELINE DRAWER BADGE",browserName,JSON.stringify(await badgeDiagnostic(drawerBadge)));
  const point=await paintedPoint(drawerBadge,false);
  await page.touchscreen.tap(point.x,point.y);
  const fan=page.locator("[data-attachment-fan]");
  await expect(fan).toBeVisible();
  await expect(fan.locator('[data-object-id="990"]')).toBeVisible();
  await expect(fan.locator('[data-object-id="991"]')).toBeVisible();
  await page.screenshot({path:`test-results/crown-fan-${browserName}.png`});
});
