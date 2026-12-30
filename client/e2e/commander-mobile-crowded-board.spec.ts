/// <reference lib="dom" />
import { devices, expect, test, type Page } from "@playwright/test";
import { openSave, sceneState } from "./phoneLayoutState";
import { expectReach44 } from "./hitTargetReach";

const pixel = devices["Pixel 7"];
test.use({ ...pixel, serviceWorkers: "block" });

function crowdedState(wideHand: boolean) {
  const state = sceneState("board", 4);
  const objects = state.objects as Record<number, Record<string, unknown>>;
  const battlefield = state.battlefield as number[];
  const players = state.players as { hand: number[]; library: number[]; graveyard: number[]; poison_counters: number }[];
  const copy = (source: number, id: number, name: string, overrides: Record<string, unknown> = {}) => {
    objects[id] = { ...objects[source], id, card_id: id, name, base_name: name, ...overrides };
    battlefield.push(id);
  };
  // The reported board had seven land groups (some tapped and stacked),
  // eight different creatures, five support cards, one card in hand and
  // a nonempty graveyard. Give each group a distinct rendered identity.
  for (const [i, name] of ["Wooded Foothills", "Cinder Glade", "Temple of Abandon", "Yavimaya Coast"].entries())
    copy(100 + i % 3, 200 + i, name, { tapped: true });
  copy(104, 210, "Dragon Token", { tapped: true });
  copy(105, 211, "Stormshriek Feral");
  for (const [i, name] of ["Arcane Signet", "Commander's Sphere", "Worn Powerstone"].entries())
    copy(103, 220 + i, name);
  const enchantmentType = { supertypes: [], core_types: ["Enchantment"], subtypes: [] };
  copy(103, 223, "Elemental Bond", { card_types: enchantmentType, base_card_types: enchantmentType });
  players[0].poison_counters = 3;
  const moved = wideHand ? [] : players[0].hand.splice(1);
  if (wideHand) {
    // Seven hand cards plus a nonempty graveyard, and more visible land stacks.
    objects[970] = { ...objects[900], id: 970, card_id: 970, zone: "Graveyard" };
    players[0].graveyard.push(970);
    for (const [i, name] of ["Rootbound Crag", "Frontier Bivouac", "Temple of Mystery"].entries())
      copy(100 + i, 230 + i, name, { tapped: true });
    for (const [i,name] of ["Dragon Tempest Dragon", "Scourge of Valkas", "Terror of the Peaks", "Dragonlord Atarka", "Glorybringer", "Lathliss, Dragon Queen"].entries())
      copy(104 + i, 240 + i, name, { tapped: i % 2 === 0 });
    copy(103, 224, "Dragon's Hoard");
    copy(103, 225, "Dragon Tempest", { card_types: enchantmentType, base_card_types: enchantmentType });
    state.priority_yields = [{ player: 0, target: { AllCopies: { card_id: 1, trigger_description: null } } }];
    state.day_night = "Day";
  }
  for (const id of moved) {
    players[0].graveyard.push(id);
    objects[id].zone = "Graveyard";
  }
  // Mirror sparse focused opponent board from the screenshot; all seats
  // remain active, but only their lands occupy the visible upper lane.
  state.battlefield = battlefield.filter(id => objects[id].controller === 0 || (objects[id].card_types as { core_types: string[] }).core_types.includes("Land"));
  state.phase = "PostCombatMain";
  state.may_trigger_auto_choices = [{ selector: { type: "ExactInstance", data: { player: 0, source_id: 105, origin: { type: "Printed", trigger_index: 0 } } }, choice: { type: "Accept" } }];
  return state;
}
type Box = { x: number; y: number; w: number; h: number; scrollW: number; scrollH: number; style: string | null };
async function collect(page: Page): Promise<Record<string, Box | null>> {
  return page.evaluate(() => {
    const sels = {
      board: '[data-testid="player-area-0"]',
      creatures: '[data-debug-label="Creatures"]',
      middle: '[data-testid="player-area-0"] [data-debug-label="Middle Row"]',
      lands: '[data-flex-zone="lands-col"]',
      support: '[data-flex-zone="support-col"]',
      supportTile: '[data-flex-zone="support-col"] [data-zone-summary]',
      pile: '[data-flex-zone="playerPiles"]',
      hud: '[data-flex-zone="playerHud"]',
      hudSide: '[data-player-hud-side-controls]',
      hand: '[data-hand-card]',
      rail: '[data-mobile-action-right]',
      left: '[data-mobile-action-left]',
      creatureOverview: '[data-creature-overview]',
      creatureHeader: '[data-creature-overview] > div:first-child',
      footer: '[data-phone-footer]',
    };
    return Object.fromEntries(Object.entries(sels).map(([key,selector]) => {
      const el = document.querySelector(selector);
      if (!el) return [key, null];
      const r = el.getBoundingClientRect();
      return [key, { x:r.x, y:r.y, w:r.width, h:r.height, scrollW:el.scrollWidth, scrollH:el.scrollHeight, style:el.getAttribute("style") }];
    }));
  });
}
const overlap = (a: Box, b: Box) =>
  Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x) > 1 &&
  Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y) > 1;

async function assertClearBoard(page: Page, wide: boolean) {
  const b = await collect(page);
  const board = b.board!, middle = b.middle!, footer = b.footer!, hud = b.hud!, pile = b.pile!;
  const rail = b.rail!, left = b.left!, support = b.support!, tile = b.supportTile!;
  // The previous release took 274 CSS pixels from the landscape battlefield.
  // Require the actual card lanes to retain the board's width.
  expect(middle.w).toBeGreaterThanOrEqual(board.w - 16);
  expect(b.creatures!.w).toBeGreaterThanOrEqual(board.w - 16);
  expect(middle.y + middle.h).toBeLessThanOrEqual(footer.y + 1);
  expect(tile.y).toBeGreaterThanOrEqual(support.y - 1);
  expect(tile.y + tile.h).toBeLessThanOrEqual(support.y + support.h + 1);
  expect(footer.y).toBeGreaterThanOrEqual(board.y + board.h - 1);
  expect(overlap(hud, pile), "life badge over library/graveyard").toBe(false);
  expect(overlap(hud, tile), "life badge over support").toBe(false);
  expect(overlap(rail, tile), "rail over support").toBe(false);
  // All eight creature IDs remain present (or reached via the crowded
  // overview). For the land row, every actual rendered card must be
  // accessible by scrolling that row, without being hidden by another lane.
  const own = page.locator('[data-testid="player-area-0"]');
  const lands = own.locator('[data-debug-label="Lands"] [data-permanent-card]');
  expect(await lands.count()).toBe(wide ? 10 : 7);
  for (const land of await lands.all()) {
    await land.scrollIntoViewIfNeeded();
    const hit = await land.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    expect(hit, `covered land ${await land.getAttribute("data-permanent-card")}`).toBe(true);
  }
  // Return to the beginning of the intentionally scrollable lands band.
  // The screenshot now represents a fresh, untouched crowded board.
  await page.locator('[data-flex-zone="lands-col"]').evaluate(el => { el.scrollTop=0; });
  const creatureIds = await own.locator('[data-debug-label="Creatures"] [data-permanent-card]').count();
  expect(creatureIds).toBe(wide ? 14 : 8);
  if (b.creatureHeader) {
    expect(b.creatureHeader.y + b.creatureHeader.h).toBeLessThanOrEqual(middle.y + 1);
    const scroller = own.locator("[data-creature-scroll-x]");
    if (await scroller.count()) {
      const fullCard = await scroller.evaluate(el => {
        const viewport=el.getBoundingClientRect();
        const card=el.querySelector("[data-permanent-card]")!.getBoundingClientRect();
        return { fits:card.top >= viewport.top-2 && card.bottom <= viewport.bottom+2, h:card.height, height:viewport.height, scrollW:el.scrollWidth, clientW:el.clientWidth };
      });
      expect(fullCard.fits, JSON.stringify(fullCard)).toBe(true);
      expect(fullCard.h).toBeGreaterThanOrEqual(26);
      // Make each creature reachable in the inline scroll strip, not merely
      // present in the DOM behind a permanently clipped area.
      const inline = scroller.locator("[data-permanent-card]");
      for (const creature of await inline.all()) {
        await creature.scrollIntoViewIfNeeded();
        expect(await creature.evaluate(el => {
          const r=el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }), `covered creature ${await creature.getAttribute("data-permanent-card")}`).toBe(true);
      }
      await scroller.evaluate(el => { el.scrollLeft=0; });
      await expect(own.getByRole("button", { name: /Open creatures drawer/ })).toBeVisible();
    }
  }
  // Fan cards may intentionally overlap each other. Nothing in the dock
  // (life/Undo, piles or either status/action column) may cover a face.
  const cards = await page.locator("[data-hand-card]").evaluateAll(els => els.map(el => {
    const r=el.getBoundingClientRect();
    return {x:r.x,y:r.y,w:r.width,h:r.height,scrollW:el.scrollWidth,scrollH:el.scrollHeight,style:null};
  }));
  expect(cards.length).toBe(wide ? 7 : 1);
  if (board.w > board.h && (await page.viewportSize())!.width > (await page.viewportSize())!.height) {
    const fanLeft = Math.min(...cards.map(card => card.x));
    const fanRight = Math.max(...cards.map(card => card.x + card.w));
    expect(Math.abs((fanLeft + fanRight) / 2 - (board.x + board.w / 2)), "landscape hand centred on the board").toBeLessThanOrEqual(3);
  }

  for (const card of cards) {
    for (const [name, box] of [["HUD", hud], ["HUD side controls", b.hudSide!], ["piles", pile], ["right dock", rail], ["left dock", left]] as const) {
      if (box.w && box.h) expect(overlap(card,box), `hand card overlaps ${name}`).toBe(false);
    }
  }
  for (const selector of ['[data-graveyard-pile="0"]', '[data-flex-zone="playerPiles"] [data-library-top-cast]']) {
    const available = await page.locator(selector).evaluate(el => {
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    });
    expect(available, `covered pile ${selector}`).toBe(true);
  }
  const oppScroll = page.locator("[data-opponent-rows-scroller]").first();
  if (await oppScroll.count()) {
    const clipped = await oppScroll.evaluate(el => {
      const r=el.getBoundingClientRect();
      return Array.from(el.querySelectorAll("[data-permanent-card]")).some(card => {
        const c=card.getBoundingClientRect();
        return c.top < r.top-2 || c.bottom > r.bottom+2;
      });
    });
    expect(clipped, "sparse opponent row must not cut off its lands").toBe(false);
  }
  console.log("crowded geometry", JSON.stringify({board,middle,footer,hud,pile,tile,rail,cards}));
}

for (const orientation of ["landscape", "portrait"] as const) {
  test.describe(orientation, () => {
    const viewport = orientation === "landscape" ? { width: pixel.viewport.height, height: pixel.viewport.width } : pixel.viewport;
    test.use({ viewport });
    for (const wide of [false, true]) {
      test(`crowded board with ${wide ? "14 creatures, ten land groups, seven support cards, seven hand cards and both summaries" : "one hand card"} keeps every lane accessible`, async ({ page }) => {
        await page.route("**/audio/**", route => route.abort());
        await openSave(page, JSON.stringify(crowdedState(wide)), "auto", { collapseLands: "off" });
        await expect(page.getByRole("button", { name: /^Auto-deciding/ }).filter({ visible: true })).toBeVisible();
        if (wide) await expect(page.getByRole("button", { name: /^Auto-passing/ }).filter({ visible: true })).toBeVisible();
        await page.waitForTimeout(1000);
        await assertClearBoard(page, wide);
        await page.screenshot({ path: `test-results/crowded-board-${orientation}-${wide ? "many" : "one"}.png` });
        const creatureDrawer = page.getByRole("button", {name:/Open creatures drawer/});
        if (wide && await creatureDrawer.count() && await creatureDrawer.first().isVisible()) {
          await creatureDrawer.first().tap();
          const drawer = page.getByRole("dialog", { name: "Creatures (14)" });
          await expect(drawer).toBeVisible();
          expect(await drawer.locator("[data-permanent-card]").count()).toBe(14);
          await drawer.getByRole("button", { name: "Close", exact: true }).tap();
        }
        const support = page.getByRole("button", { name: `Open support drawer (${wide ? 7 : 5} permanents)` });
        await support.tap({ timeout: 5000 });
        const drawer = page.getByRole("dialog", { name: `Support (${wide ? 7 : 5})` });
        await expect(drawer).toBeVisible();
        await drawer.getByRole("button", {name: "Close", exact: true}).tap();
        await expect(drawer).not.toBeVisible();
        await page.getByRole("button", { name: /^View full hand/ }).filter({ visible: true }).first().tap();
        await expect(page.getByRole("button", { name: "Close", exact: true })).toBeVisible();
        await page.getByRole("button", { name: "Close", exact: true }).tap();
        const phase = page.getByRole("button", {name:/Current phase:/}).filter({visible:true});
        await phase.tap();
        await expect(page.getByRole("dialog")).toBeVisible();
        await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).tap();
        if (wide) {
          // Ryan's crowded combat screenshot also had Undo beside the HUD.
          // Exercise a real action and verify that new control covers nothing.
          await page.getByRole("button", { name: "Go to End Step", exact: true }).tap();
          const undo = page.locator("[data-undo-button]");
          await expect(undo).toBeVisible();
          await assertClearBoard(page, wide);
          await undo.tap();
        }
        // The pile opens the actual graveyard viewer. Finish here: its card
        // preview is an intentional overlay, not part of battlefield geometry.
        const gy = page.locator('[data-graveyard-pile="0"]');
        await gy.tap({ timeout: 5000 });
        await expect(page.getByRole("dialog", { name: /^Graveyard/ })).toBeVisible();
      });
    }
  });
}

// A 390px portrait viewport exposed a fractional-width boundary in the
// hand badge. Check the entire actual touch surface, not just its centre.
test.describe("390px portrait hand badge reach", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  for (const seats of [2, 4]) {
    test(`${seats} seats: the full hand badge retains its 44px touch surface`, async ({ page }) => {
      await page.route("**/audio/**", route => route.abort());
      await openSave(page, JSON.stringify(sceneState("board", seats)), "auto");
      await expectReach44(page.getByRole("button", {name:/^View full hand/}).filter({visible:true}));
    });
  }
});

// Ryan's screenshot: sparse turn-six board, seven hand cards, two lands,
// graveyard present. Test actual visual centring, not just a centre-aligned
// flex container, including a short landscape phone and changing widgets.
for (const viewport of [{ width: 839, height: 387 }, { width: 568, height: 320 }]) {
  test.describe(`centred landscape hand at ${viewport.width}px`, () => {
    test.use({ viewport });
    test("hand is centred and widgets are above the right-side actions", async ({ page }) => {
      const state = sceneState("board", 4);
      const objects = state.objects as Record<number, { zone: string; card_types: {core_types: string[]} }>;
      const players = state.players as { hand: number[]; graveyard: number[] }[];
      state.battlefield = (state.battlefield as number[]).filter(id =>
        (objects[id].card_types.core_types.includes("Land") && id !== 102) || id === 114 || id === 124 || id === 134);
      // Keep the seven-card opening hand and give the graveyard its own pile.
      objects[970] = { ...objects[900], zone: "Graveyard" };
      Object.assign(objects[970], { id: 970, card_id: 970 });
      players[0].graveyard.push(970);
      state.priority_yields = [{ player: 0, target: { AllCopies: { card_id: 1, trigger_description: null } } }];
      state.may_trigger_auto_choices = [{ selector: { type:"ExactInstance", data:{ player:0, source_id:105, origin:{type:"Printed",trigger_index:0}}}, choice:{type:"Accept"}}];
      state.day_night = "Day";
      await page.route("**/audio/**", route => route.abort());
      await openSave(page, JSON.stringify(state), "auto");
      await expect(page.getByRole("button", {name:/Current phase:/}).filter({visible:true})).toBeVisible();
      await page.waitForTimeout(1000);
      const geo = await page.evaluate(() => {
        const box = (el: Element) => { const r=el.getBoundingClientRect(); return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}; };
        const one = (sel: string) => box(document.querySelector(sel)!);
        const cards=Array.from(document.querySelectorAll("[data-hand-card]")).map(box);
        const enemy=Array.from(document.querySelectorAll('[data-debug-label="Opp Creatures"] [data-permanent-card]')).map(box);
        return {cards, enemy, board:one("[data-game-board-column]"), rail:one("[data-stable-phone-rail]"), status:one("[data-stable-phone-status]"), actions:one('[data-testid="action-column"]'), footer:one("[data-phone-footer]"), hud:one('[data-flex-zone="playerHud"]'), undo:one("[data-player-hud-side-controls]"), piles:one('[data-flex-zone="playerPiles"]')};
      });
      expect(geo.cards).toHaveLength(7);
      console.log("sparse landscape geometry",JSON.stringify(geo));
      expect(geo.enemy.length).toBeGreaterThan(0);
      expect(geo.enemy[0].bottom-geo.enemy[0].top,"readable enemy creature").toBeGreaterThanOrEqual(viewport.width >= 800 ? 55 : 36);
      const left = Math.min(...geo.cards.map(c=>c.left));
      const right = Math.max(...geo.cards.map(c=>c.right));
      expect(Math.abs((left+right)/2-(geo.board.left+geo.board.right)/2)).toBeLessThanOrEqual(3);
      expect(geo.status.bottom).toBeLessThanOrEqual(geo.actions.top+1);
      expect(geo.status.left).toBeGreaterThanOrEqual(right-1);
      expect(geo.rail.left).toBeGreaterThanOrEqual(right-1);
      expect(geo.rail.top).toBeGreaterThanOrEqual(geo.footer.top-1);
      expect(left).toBeGreaterThanOrEqual(geo.piles.right-1);
      for (const selector of ['[data-testid="bar-mode-chip"]','[data-testid="bar-manual"]']) {
        const control=page.locator('[data-stable-phone-status]').locator(selector);
        await expectReach44(control);
      }
      await expectReach44(page.getByRole("button",{name:/^View full hand/}).filter({visible:true}));
      await page.screenshot({path:`test-results/centred-landscape-${viewport.width}.png`});
      await page.getByRole("button", {name:/Current phase:/}).filter({visible:true}).tap();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByRole("dialog").getByRole("button", {name:"Close",exact:true}).tap();
      await page.getByRole("button",{name:/^View full hand/}).filter({visible:true}).tap();
      await expect(page.getByRole("button",{name:"Close",exact:true})).toBeVisible();
    });
  });
}

// The subsequent screenshot showed a clipped local Dinosaur Egg and an
// unnecessary "Creatures · 2" pile. Both sides have room for distinct cards.
test.describe("sparse boards on both sides", () => {
  test.use({ viewport: { width: 839, height: 387 } });
  for (const enemyCount of [2,4]) test(`five lands, ${enemyCount === 2 ? "one local creature" : "no local creatures"} and ${enemyCount} distinct enemy creatures with one enchantment remain visible`, async ({ page }) => {
    const state=sceneState("board",4);
    const objects=state.objects as Record<number, Record<string,unknown>>;
    const baseIds=[100,101,102,110,111,112,114,115,120,121,122,124,125,130,131,132,134,135];
    if (enemyCount === 2) baseIds.push(104);
    else baseIds.push(116,117,126,127,136,137);
    const battlefield=(state.battlefield as number[]).filter(id => baseIds.includes(id));
    const enchantmentType={supertypes:[],core_types:["Enchantment"],subtypes:[]};
    objects[202]={...objects[103],id:202,card_id:202,name:"Rhythm of the Wild",base_name:"Rhythm of the Wild",card_types:enchantmentType,base_card_types:enchantmentType};
    battlefield.push(202);
    if (enemyCount === 4) {
      // The later board has five opponent land groups and an artifact, too.
      // The focused enemy must retain its wide creature lane even then.
      for (const [id, source, name] of [[203,110,"Swamp"],[204,111,"Castle Locthwain"],[205,113,"Arcane Signet"]] as const) {
        objects[id]={...objects[source],id,card_id:id,name,base_name:name};
        battlefield.push(id);
      }
    }
    for (const [id,source,name] of [[200,100,"Fortified Village"],[201,101,"Restless Ridgeline"]] as const) {
      objects[id]={...objects[source],id,card_id:id,name,base_name:name,tapped:true};
      battlefield.push(id);
    }
    // Commander docks and opponent pile/hand consume their normal real estate.
    const players=state.players as {hand:number[]; library:number[]; graveyard:number[]}[];
    for (const player of [1,2,3]) {
      const id=920+player;
      objects[id]={...objects[900],id,card_id:id,owner:player,controller:player};
      players[player].hand.push(id);
      const lib=960+player;
      objects[lib]={...objects[950],id:lib,card_id:lib,owner:player,controller:player};
      players[player].library.push(lib);
    }
    const leaders=[{id:980,source:105,owner:0},{id:981,source:116,owner:1},{id:982,source:126,owner:2},{id:983,source:136,owner:3}];
    for(const {id,source,owner} of leaders) objects[id]={...objects[source],id,card_id:id,owner,controller:owner,zone:"Command",is_commander:true};
    state.command_zone=leaders.map(leader=>leader.id);
    state.battlefield=battlefield;
    state.phase="EndCombat";
    state.active_player=1;
    state.priority_player=1;
    state.waiting_for={type:"Priority",data:{player:1}};
    await page.route("**/audio/**",route=>route.abort());
    await openSave(page,JSON.stringify(state),"auto",{collapseLands:"off",commandZoneDisplay:"inline"});
    await page.getByRole("button", {name:/^View Llanowar Elves.s board$/}).first().tap();
    await page.waitForTimeout(1200);
    const own=page.locator('[data-testid="player-area-0"]');
    const enemy=page.locator('[data-focused-opponent] [data-debug-label="Opp Creatures"]');
    await expect(enemy.locator("[data-permanent-card]")).toHaveCount(enemyCount);
    await expect(enemy.locator("[data-creature-pile-launcher]")).toHaveCount(0);
    if (enemyCount === 4) await expect(page.locator('[data-focused-opponent] [data-permanent-card="205"]')).toBeVisible();
    const local=own.locator('[data-debug-label="Creatures"] [data-permanent-card]');
    await expect(local).toHaveCount(enemyCount === 2 ? 1 : 0);
    const ownLands=own.locator('[data-debug-label="Lands"] [data-permanent-card]');
    await expect(ownLands).toHaveCount(5);
    const layout=await page.evaluate(()=>{
      const rect=(el:Element)=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};};
      const panel=(query:string)=>rect(document.querySelector(query)!);
      return {
        local:document.querySelector('[data-testid="player-area-0"] [data-permanent-card="104"]') ? panel('[data-testid="player-area-0"] [data-permanent-card="104"]') : null,
        localLane:panel('[data-testid="player-area-0"] [data-debug-label="Creatures"]'),
        support:panel('[data-testid="player-area-0"] [data-permanent-card="202"]'),
        enemyLane:panel('[data-focused-opponent] [data-debug-label="Opp Creatures"]'),
        enemy:Array.from(document.querySelectorAll('[data-focused-opponent] [data-debug-label="Opp Creatures"] [data-permanent-card]')).map(rect)
      };
    });
    console.log("two opposing creatures and local creature",JSON.stringify(layout));
    expect(layout.support.left).toBeGreaterThanOrEqual(839 * 0.64);
    const pairs=layout.enemy.map(card=>[card,layout.enemyLane] as const);
    if (layout.local) pairs.push([layout.local,layout.localLane]);
    for(const [card,lane] of pairs) {
      expect(card.bottom-card.top).toBeGreaterThanOrEqual(40);
      expect(card.top).toBeGreaterThanOrEqual(lane.top-2);
      expect(card.bottom).toBeLessThanOrEqual(lane.bottom+2);
    }
    for(const card of [...await local.all(),...await enemy.locator("[data-permanent-card]").all(),...await ownLands.all()]) {
      await card.scrollIntoViewIfNeeded();
      expect(await card.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})).toBe(true);
    }
    await expect(page.locator('[data-command-dock="player"] [data-command-card]')).toBeVisible();
    await expect(page.locator('[data-command-dock="opponent"] [data-command-card]')).toBeVisible();
    await page.screenshot({path:`test-results/landscape-${enemyCount}-enemy-creatures.png`});
  });
});

// Screenshot-shaped three-seat combat: fourteen own creatures beneath an
// opposing three-creature summary, seven land groups and nine cards in hand.
function shortCreatureLaneState() {
  const state = crowdedState(true);
  const objects = state.objects as Record<number, Record<string, unknown>>;
  const players = state.players as { hand: number[] }[];
  state.players = players.slice(0, 3);
  state.seat_order = [0, 1, 2];
  state.battlefield = (state.battlefield as number[]).filter(id =>
    ![230, 231, 232, 221, 222, 224, 225].includes(id) && objects[id].controller !== 3).concat([114, 115, 116]);
  for (const id of [978, 979]) {
    objects[id] = { ...objects[900], id, card_id: id };
    players[0].hand.push(id);
  }
  state.phase = "BeginCombat";
  delete state.priority_yields;
  delete state.day_night;
  delete state.may_trigger_auto_choices;
  return state;
}

for (const viewport of [{width:852,height:393},{width:568,height:320},{width:393,height:852}]) {
  test(`short creature lane retains complete cards or a real drawer at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openSave(page, JSON.stringify(shortCreatureLaneState()), "auto", {collapseLands:"off",collapseSupport:"off"});
    const own = page.locator('[data-testid="player-area-0"]');
    const overview = own.locator("[data-creature-overview]");
    const launcher = overview.getByRole("button", {name:"Open creatures drawer (14 creatures)"});
    const scroller = overview.locator("[data-creature-scroll-x]");
    await expect(overview).toBeVisible();
    await expect(launcher).toBeVisible();
    const hit = async (card: import("@playwright/test").Locator) => {
      await card.scrollIntoViewIfNeeded();
      expect(await card.evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      })).toBe(true);
    };
    const geometry = async () => overview.evaluate(el => {
      const bounds=el.getBoundingClientRect();
      const header=el.firstElementChild!.getBoundingClientRect();
      const childBounds=Array.from(el.firstElementChild!.children).map(c=>c.getBoundingClientRect());
      const scroll=el.querySelector("[data-creature-scroll-x]");
      const strip=scroll?.getBoundingClientRect();
      return {
        headerFits:childBounds.every(r=>r.left>=header.left-1&&r.right<=header.right+1&&r.top>=bounds.top-1&&r.bottom<=bounds.bottom+1),
        separated:!strip || header.right<=strip.left+1 || header.bottom<=strip.top+1,
        scrollFits:!strip || Array.from(scroll!.querySelectorAll("[data-permanent-card]")).every(card=>{
          const r=card.getBoundingClientRect();
          return r.top>=strip.top-1&&r.bottom<=strip.bottom+1&&r.height>=26;
        }),
        lane:[bounds.x,bounds.y,bounds.width,bounds.height],
      };
    });
    await expect.poll(async()=>{const g=await geometry();return g.headerFits&&g.separated&&g.scrollFits;}).toBe(true);
    if(viewport.width===852){
      await expect(scroller).toHaveCount(1);
      const cards=scroller.locator("[data-permanent-card]");
      await expect(cards).toHaveCount(14);
      const r=(await scroller.boundingBox())!;
      // A real touch drag must reveal the right end of the row.
      const cdp=await page.context().newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:r.x+r.width*.8,y:r.y+r.height*.5}]});
      for(let i=1;i<=10;i++)await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:r.x+r.width*(.8-.6*i/10),y:r.y+r.height*.5}]});
      await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
      await cdp.detach();
      await expect.poll(()=>scroller.evaluate(el=>el.scrollLeft)).toBeGreaterThan(10);
      for(const card of await cards.all()) await hit(card);
      await scroller.evaluate(el=>{el.scrollLeft=0;});
    } else if(viewport.width===568) {
      await expect(overview).toHaveAttribute("data-creature-summary-only","");
      await expect(scroller).toHaveCount(0);
    } else {
      await expect(overview.locator("[data-permanent-card]")).toHaveCount(14);
      await expect(scroller).toHaveCount(0);
    }
    const lane=(await geometry()).lane;
    for(let i=0;i<30;i++){
      await page.waitForTimeout(33);
      expect((await geometry()).lane).toEqual(lane);
    }
    const lands=own.locator('[data-debug-label="Lands"] [data-permanent-card]');
    await expect(lands).toHaveCount(7);
    for(const land of await lands.all())await hit(land);
    await hit(launcher);
    await launcher.tap();
    const drawer=page.getByRole("dialog",{name:"Creatures (14)"});
    await expect(drawer).toBeVisible();
    const all=drawer.locator("[data-permanent-card]");
    await expect(all).toHaveCount(14);
    for(const card of await all.all())await hit(card);
    await drawer.getByRole("button",{name:"Close",exact:true}).tap();
    await expect(drawer).toBeHidden();
    await page.getByRole("button",{name:"Go to Attackers",exact:true}).tap();
    await expect(page.getByRole("button",{name:"Attack with All",exact:true})).toBeVisible();
    const currentLauncher=own.getByRole("button",{name:"Open creatures drawer (14 creatures)"});
    await expect(currentLauncher).toBeVisible();
    await currentLauncher.tap();
    await expect(drawer).toBeVisible();
    const attacker=drawer.locator('[data-permanent-card="104"]');
    await hit(attacker);
    await attacker.tap();
    await expect(page.locator("[data-card-preview]:not(.pointer-events-none)")).toHaveCount(0);
    await drawer.getByRole("button",{name:"Close",exact:true}).tap();
    await expect(page.getByRole("button",{name:"Confirm Attackers (1)",exact:true})).toBeVisible();
  });
}
