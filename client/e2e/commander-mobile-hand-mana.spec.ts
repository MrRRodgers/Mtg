/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { devices, expect, test } from "@playwright/test";
import { openSave, sceneState } from "./phoneLayoutState";

function fixtureCard(letter: string, name: string) {
  const fixture = readFileSync(new URL(`../../crates/engine/tests/fixtures/integration_cards/${letter}.jsonl`, import.meta.url), "utf8");
  const row = fixture.split("\n").find(line => line.startsWith(`{"key":"${name}",`));
  if (!row) throw new Error(`No fixture for ${name}`);
  return JSON.parse(row).card;
}

function abilitiesOf(letter: string, name: string): object[] { return fixtureCard(letter, name).abilities; }

function manaState(extended = false, signets = false) {
  const state = sceneState("board", 4);
  const objects = state.objects as Record<number, Record<string, unknown>>;
  const solRing = abilitiesOf("s", "sol ring");
  const birds = abilitiesOf("b", "birds of paradise");
  const elves = abilitiesOf("l", "llanowar elves");
  for (const [id, abilities] of [[103, solRing], [109, birds], [106, elves]] as const) {
    objects[id].abilities = abilities;
    objects[id].base_abilities = abilities;
  }
  // Second artifact is already tapped; the first is an untapped real Sol Ring.
  objects[180] = { ...objects[103], id: 180, card_id: 180, tapped: true };
  (state.battlefield as number[]).push(180);
  // A summoning-sick mana creature must not show as an available source.
  objects[106].summoning_sick = true;
  objects[106].entered_battlefield_turn = state.turn_number;
  // Start with a real pool unit separately from available land/mana-rock activations.
  (state.players as Record<string, unknown>[])[0].mana_pool = {
    mana: [{ color: "Blue", source_id: 100, pip_id: 1, snow: false, restrictions: [] }],
  };
  state.next_pip_id = 2;
  if (extended) {
    // Genuine card definitions from the shipped engine fixture; no frontend
    // legal-action stubs. Include a flexible three-mana rock, B/G dual, a
    // costed filter land, and a restricted-output land.
    for (const [id, key, template] of [[181, "gilded lotus", 103], [182, "wooded bastion", 101], [183, "ancient ziggurat", 101], [184, "woodland cemetery", 101]] as const) {
      const card = fixtureCard(key[0], key);
      objects[id] = { ...objects[template], id, card_id: id, name: card.name, base_name: card.name,
        card_types: card.card_type, base_card_types: card.card_type, mana_cost: card.mana_cost, base_mana_cost: card.mana_cost,
        abilities: card.abilities, base_abilities: card.abilities, tapped: false };
      (state.battlefield as number[]).push(id);
    }
  }
  if (signets) {
    for (const [id, key] of [[185, "rakdos signet"], [186, "azorius signet"]] as const) {
      const card=fixtureCard(key[0],key);
      objects[id]={...objects[103], id,card_id:id,name:card.name,base_name:card.name,
        card_types:card.card_type,base_card_types:card.card_type,mana_cost:card.mana_cost,base_mana_cost:card.mana_cost,
        abilities:card.abilities,base_abilities:card.abilities,tapped:false};
      (state.battlefield as number[]).push(id);
    }
  }
  return state;
}

test.use({ ...devices["Pixel 7"], serviceWorkers: "block" });

for (const viewport of [{ width: 839, height: 387 }, { width: 852, height: 393 }, { width: 568, height: 320 }, { width: 412, height: 839 }, { width: 393, height: 852 }, { width: 1440, height: 900 }]) {
  test.describe(`Hand mana ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, ...(viewport.width === 1440 ? {isMobile:false, hasTouch:false} : {}) });
    test("live legal mana appears in the hand header without counting tapped sources", async ({ page }) => {
      await page.route("**/audio/**", route => route.abort());
      await openSave(page, JSON.stringify(manaState()));
      const opener = page.getByRole("button", { name: /^View full hand/ });
      if (viewport.width === 1440) await opener.click(); else await opener.tap();
      const drawer = page.getByRole("dialog", { name: /^Hand \(/ });
      const summary = drawer.getByRole("group", { name: "Available mana and mana pool" });
      await expect(summary).toBeVisible();
      const counts = {W:1,U:2,B:1,R:2,G:2,C:2};
      for (const [color, amount] of Object.entries(counts)) await expect(summary.locator(`[data-mana-color="${color}"] [data-mana-count]`)).toHaveText(String(amount));
      await expect(summary.locator(`[data-mana-color="C"] [data-artifact-count]`)).toHaveText("A2");
      await expect(summary.locator("[data-hand-mana-total-count]")).toHaveText("6");
      await expect(summary.getByText("Up to each · choose colors")).toBeVisible();
      const details = summary.locator("summary");
      await details.click();
      const lands = summary.locator('[data-hand-mana-kind="land"]');
      await expect(lands.locator('[data-mana-output="{G}"]')).toHaveCount(1);
      await expect(lands.locator('[data-mana-output="{R}"]')).toHaveCount(1);
      await expect(lands.locator('[data-mana-output="{U}"]')).toHaveCount(0);
      const artifacts = summary.locator('[data-hand-mana-kind="artifact"]');
      await expect(artifacts.locator('[data-mana-output="{C}{C}"]')).toHaveCount(1);
      await expect(artifacts.locator('[data-hand-mana-source]')).toHaveCount(1);
      await expect(artifacts).not.toContainText("×2");
      const other = summary.locator('[data-hand-mana-kind="other"]');
      await expect(other.locator('[data-hand-mana-source]')).toHaveCount(1);
      await expect(other.locator('[data-hand-mana-source]')).toHaveAttribute("title", /Birds of Paradise/);
      await expect(summary.locator("[data-hand-mana-pool]")).toContainText("1");
      await details.click();
      const rect = (await summary.boundingBox())!;
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width + 1);
      const card = drawer.locator('[data-drawer-card][data-object-id="900"]');
      await expect(card).toBeVisible();
      // Read both moving elements in one paint; separate bounding-box calls
      // can sample different frames of the drawer's entrance animation.
      await expect.poll(() => card.evaluate(element => {
        const header = document.querySelector("[data-hand-mana-summary]")!;
        const cardRect = element.getBoundingClientRect();
        const headerRect = header.getBoundingClientRect();
        return cardRect.top >= headerRect.bottom - 1 && cardRect.top + 44 <= innerHeight;
      })).toBe(true);
      const close = drawer.getByRole("button", { name: "Close" });
      if (viewport.width === 1440) await close.click(); else await close.tap();
      await expect(drawer).not.toBeVisible();
    });
  });
}

test.describe("Multiple real choice sources", () => {
  test.use({viewport: {width:852,height:393}});
  test("separates possible colors and artifact contributions without inflating costed or restricted mana", async ({page}) => {
    await page.route("**/audio/**", route => route.abort());
    await openSave(page, JSON.stringify(manaState(true)));
    await page.getByRole("button",{name:/^View full hand/}).tap();
    const summary = page.getByRole("group",{name:"Available mana and mana pool"});
    const totals = {W:4,U:5,B:5,R:5,G:6,C:3};
    for (const [color, amount] of Object.entries(totals)) {
      await expect(summary.locator(`[data-mana-color="${color}"] [data-mana-count]`)).toHaveText(String(amount));
      await expect(summary.locator(`[data-mana-color="${color}"] [data-artifact-count]`)).toHaveText(color==="C"?"A2":"A3");
    }
    await expect(summary.locator("[data-mana-excluded]")).toHaveText("Conditional extra not counted");
    await expect(summary.locator("[data-hand-mana-total-count]")).toHaveText("≥11");
    await summary.locator("summary").click();
    await expect(summary.locator('[data-hand-mana-source][title*="Wooded Bastion"]')).toBeVisible();
    await expect(summary.locator('[data-hand-mana-source][title*="Ancient Ziggurat"]')).toBeVisible();
    await summary.locator("summary").click();
    await expect(summary.locator("[data-hand-mana-scroll]")).not.toBeVisible();
    await page.screenshot({path:test.info().outputPath("hand-mana-numeric.png")});
  });
});

test("real tapped Forest moves from source to pool without double counting", async ({page})=>{
  await page.setViewportSize({width:852,height:393});
  await page.route("**/audio/**", route => route.abort());
  await openSave(page, JSON.stringify(manaState()));
  const opener=page.getByRole("button",{name:/^View full hand/});
  await opener.tap();
  let summary=page.getByRole("group",{name:"Available mana and mana pool"});
  await expect(summary.locator('[data-mana-color="G"] [data-mana-count]')).toHaveText("2");
  await expect(summary.locator("[data-hand-mana-pool]")).toHaveText("Pool 1");
  await expect(summary.locator("[data-hand-mana-total-count]")).toHaveText("6");
  await page.getByRole("dialog",{name:/^Hand \(/}).getByRole("button",{name:"Close"}).tap();
  await page.locator('[data-permanent-card="101"]').tap();
  await opener.tap();
  await expect(summary.locator("[data-hand-mana-pool]")).toHaveText("Pool 2");
  await expect(summary.locator("[data-hand-mana-total-count]")).toHaveText("6");
  await expect(summary.locator('[data-mana-color="G"] [data-mana-count]')).toHaveText("2");
  await summary.locator("summary").click();
  await expect(summary.locator('[data-hand-mana-kind="land"] [data-mana-output="{G}"]')).toHaveCount(0);
});

test("real Signets add net available mana without double-counting their payment", async ({page})=>{
  await page.setViewportSize({width:852,height:393});
  await page.route("**/audio/**", route=>route.abort());
  await openSave(page,JSON.stringify(manaState(false,true)));
  const opener=page.getByRole("button",{name:/^View full hand/});
  await opener.tap();
  const summary=page.getByRole("group",{name:"Available mana and mana pool"});
  await expect(summary.locator("[data-hand-mana-total-count]")).toHaveText("8");
  await expect(summary.locator("[data-mana-excluded]")).toHaveText("Conditional colors not counted");
  await expect(summary.locator("[data-hand-mana-pool]")).toHaveText("Pool 1");
  await summary.locator("summary").click();
  await expect(summary.locator('[data-hand-mana-source][title*="Rakdos Signet"]')).toHaveAttribute("data-mana-output","{B}{R}");
  await expect(summary.locator('[data-hand-mana-source][title*="Azorius Signet"]')).toHaveAttribute("data-mana-output","{U}{W}");
});
