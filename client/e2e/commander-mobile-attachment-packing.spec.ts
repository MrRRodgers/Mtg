/// <reference lib="dom" />
import { devices, expect, test, type Page } from "@playwright/test";
import { openSave, sceneState } from "./phoneLayoutState";

test.use({ ...devices["Pixel 7"], serviceWorkers: "block" });

/** A public-shape synthetic board matching the report, not Ryan's save. */
function reportedBoard() {
  const state = sceneState("board", 3);
  const objects = state.objects as Record<number, Record<string, unknown>>;
  const battlefield = state.battlefield as number[];
  const players = state.players as { hand: number[]; graveyard: number[] }[];
  // Three distinct creatures on our side; four on each enemy to exercise focus changes.
  const keep = new Set([100, 103, 104, 105, 106, 110, 111, 112, 113, 114, 115, 116, 117,
    120, 121, 122, 123, 124, 125, 126, 127]);
  state.battlefield = battlefield.filter(id => keep.has(id));
  for (const id of battlefield) if (!keep.has(id)) delete objects[id];
  const add = (from: number, id: number, name: string, extra: Record<string, unknown>) => {
    objects[id] = { ...objects[from], id, card_id: id, name, base_name: name, ...extra };
    (state.battlefield as number[]).push(id);
  };
  objects[104].name = objects[104].base_name = "Stark Industries";
  objects[105].name = objects[105].base_name = "Jaws, Relentless Predator";
  objects[106].name = objects[106].base_name = "Marching Duodrone";
  objects[105].attachments = [209];
  const bloodType = { supertypes: [], core_types: ["Artifact"], subtypes: ["Blood"] };
  const junkType = { supertypes: [], core_types: ["Artifact"], subtypes: ["Junk"] };
  const gearType = { supertypes: [], core_types: ["Artifact"], subtypes: ["Equipment"] };
  add(103, 209, "Junk Jet", { card_types: gearType, base_card_types: gearType, attached_to: { type:"Object", data:105 }});
  // Four equivalent Bloods default to a single compact stack. A tapped Blood
  // must never be included; it represents a different state.
  for (const i of [0,1,2,3,7]) add(103, 210+i, "Blood", {
    card_id:0, is_token:true, card_types:bloodType, base_card_types:bloodType,
    tapped:i===7, token_rules_text:"{1}, {T}, Discard a card, Sacrifice this token: Draw a card.",
  });
  add(103, 218, "Junk", { card_id:0, is_token:true, card_types:junkType, base_card_types:junkType });
  for (let i=0; i<4; i++) add(100, 220+i, "Island", { tapped: true });
  objects[100].tapped=true;
  // Distinct enemy lands create the same wide left wing as the report.
  for (const [i, name] of ["Command Tower", "Plains"].entries()) add(111, 230+i, name, { tapped:false });
  const moved=players[0].hand.splice(2);
  for (const id of moved) { players[0].graveyard.push(id); objects[id].zone="Graveyard"; }
  return state;
}

async function paintedCards(page:Page) {
  return page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>("[data-debug-label='Creatures'] > *, [data-debug-label='Opp Creatures'] > *")).map(el=>{
    const lane=el.parentElement!.getBoundingClientRect();
    const box=(r:DOMRect)=>({x:r.x,y:r.y,w:r.width,h:r.height});
    return {lane:box(lane), cards:Array.from(el.querySelectorAll<HTMLElement>("[data-permanent-card]")).filter(e=>!e.closest("[data-attach-peek]")).map(card=>{
      const r=card.getBoundingClientRect(); const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return {id:card.dataset.permanentCard,box:box(r), hit:card.contains(hit), fits:r.top>=lane.top-2&&r.bottom<=lane.bottom+2};
    })};
  }));
}

for(const viewport of [{width:839,height:387},{width:568,height:320}]) {
  test.describe(`attachment packing ${viewport.width}x${viewport.height}`,()=>{
    test.use({viewport});
    test("all distinct creatures and grouped Blood tokens remain accessible",async({page})=>{
      await page.route("**/audio/**",route=>route.abort());
      await openSave(page,JSON.stringify(reportedBoard()), "auto", { collapseLands: "off" });
      const own=page.locator('[data-testid="player-area-0"]');
      const host=own.locator('[data-permanent-card="105"]');
      await expect(host).toBeVisible();
      const geometry=await paintedCards(page);
      console.log("REPORT BOARD GEOMETRY",JSON.stringify(geometry));
      await page.screenshot({path:`test-results/report-board-${viewport.width}.png`});
      const all=geometry.flatMap(row=>row.cards);
      expect(all.map(c=>c.id).sort()).toEqual(["104","105","106","114","115","116","117"]);
      for(const card of all) expect(card.fits&&card.hit,`creature ${card.id}: ${JSON.stringify(card)}`).toBe(true);
      const enemyLands=page.locator('[data-focused-opponent] [data-debug-label="Lands"] [data-permanent-card]');
      await expect(enemyLands).toHaveCount(5);
      for (const land of await enemyLands.all()) {
        await land.scrollIntoViewIfNeeded();
        expect(await land.evaluate(el=>{
          const r=el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }), `opponent land ${await land.getAttribute("data-permanent-card")} must remain reachable`).toBe(true);
      }
      const badge=own.getByRole("button",{name:/view Jaws, Relentless Predator.s attached card/i});
      await expect(badge).toBeVisible();
      await badge.tap();
      const fan=page.locator("[data-attachment-fan]");
      await expect(fan).toBeVisible();
      await expect(fan.locator("[data-object-id='209']")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(fan).toHaveCount(0);
      const support=own.locator('[data-debug-label="Support"]');
      const collapse=support.getByRole("button",{name:/expand Blood/i});
      await expect(collapse).toBeVisible();
      await expect(support.locator('[data-permanent-card="210"]')).toHaveCount(1);
      await expect(support.locator('[data-permanent-card="211"]')).toHaveCount(0);
      await expect(support.locator('[data-permanent-card="217"]')).toHaveCount(1);
      await collapse.tap();
      const drawer=page.locator('[data-battlefield-drawer="right"]');
      await expect(drawer).toBeVisible();
      for (let i=210; i<214; i++) {
        const token=drawer.locator(`[data-permanent-card="${i}"]`);
        await expect(token).toHaveCount(1);
        await token.scrollIntoViewIfNeeded();
        expect(await token.evaluate(el=>{
          const r=el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }), `expanded Blood ${i} must be reachable`).toBe(true);
      }
      await drawer.getByRole("button",{name:"Close",exact:true}).tap();
      await expect(drawer).toHaveCount(0);
      await expect(support.locator('[data-permanent-card="211"]')).toHaveCount(0);
      await expect(support.locator('[data-permanent-card="217"]')).toHaveCount(1);
    });
  });
}
