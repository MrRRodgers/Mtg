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
