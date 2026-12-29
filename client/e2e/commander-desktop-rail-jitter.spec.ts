/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import ts from "typescript";
import { openSave, sceneState } from "./phoneLayoutState";

test.use({ viewport: { width: 900, height: 600 }, serviceWorkers: "block" });

test("an animated wrapping rail reservation converges and responds to external changes", async ({ page }) => {
  // Isolate the browser layout feedback with the production effect itself.
  // No HUD is rendered, so its two unrelated placement helpers are unused.
  const source = readFileSync(new URL("../src/hooks/useRailFootprintReserve.ts", import.meta.url), "utf8")
    .replace(/^import .*?;\n/gm, "").replace("export function useRailFootprintReserve", "function useRailFootprintReserve");
  const hook = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  // The retained transform models the card projection during a wrap: when
  // reserve temporarily resets padding, the projected visual box lags behind.
  await page.setContent(`<style>
    * { box-sizing:border-box }
    #area { position:absolute; left:0; top:300px; width:800px; height:200px }
    #row { width:100%; display:flex; flex-wrap:wrap; justify-content:flex-end; gap:8px; position:absolute; bottom:0; min-height:60px }
    [data-permanent-card] { width:100px; height:60px; background:#333; border:1px solid white; flex-shrink:0 }
    #row[data-rail-padded] [data-permanent-card] { transform:translateX(-130px) }
    #rail { position:absolute; left:700px; top:380px; width:100px; height:100px }
    #rail button { width:100px; height:100px }
  </style><div id="area"><div data-rail-yield id="row">${Array.from({length:7}, (_,i) =>
    '<div data-permanent-card="' + i + '"></div>').join("")}</div></div>
  <div id="rail" data-flex-zone="actionRail"><button>rail</button></div>`);
  await page.addScriptTag({ content: "const useLayoutEffect=(fn)=>{window.cleanup=fn()};const onlyFadingPictures=()=>false;const choosePlateSpot=()=>null;" +
    hook + "\nuseRailFootprintReserve({current:document.querySelector('#area')},true,0);" });
  async function check(label: string, padded: boolean) {
    await page.waitForTimeout(500);
    const samples = await page.evaluate(async () => {
      const result: [string, number, number, boolean, boolean][] = [];
      for (let i = 0; i < 100; i++) {
        await new Promise(r => setTimeout(r, 30));
        const row = document.querySelector<HTMLElement>("#row")!;
        const rail = document.querySelector("#rail button")!.getBoundingClientRect();
        const overlap = Array.from(row.querySelectorAll("[data-permanent-card]")).some(card => {
          const r = card.getBoundingClientRect();
          return r.left < rail.right && r.right > rail.left && r.top < rail.bottom && r.bottom > rail.top;
        });
        result.push([row.style.paddingRight, row.getBoundingClientRect().top, row.getBoundingClientRect().height,
          row.hasAttribute("data-rail-padded"), overlap]);
      }
      return result;
    });
    expect(new Set(samples.map(s => JSON.stringify(s))).size, label + ": no repeating wrap").toBe(1);
    expect(samples[0][3], label + ": reservation").toBe(padded);
    expect(samples[0][4], label + ": no card obscured").toBe(false);
  }
  await check("initial rail overlap", true);
  await page.locator("#rail").evaluate(el => { el.style.top = "20px"; });
  await check("rail moved away", false);
  await page.locator("#rail").evaluate(el => { el.style.top = "380px"; });
  await check("rail moved back", true);
  await page.locator("#area").evaluate(el => { el.style.width = "650px"; });
  await check("narrow area", false);
  await page.locator("#area").evaluate(el => { el.style.width = "800px"; });
  await check("wide area", true);
  await page.locator("#row").evaluate(el => el.replaceChildren());
  await check("cards removed", false);
  await page.locator("#row").evaluate(el => {
    for (let i = 0; i < 7; i++) {
      const c = document.createElement("div");
      c.dataset.permanentCard = String(i + 20);
      el.append(c);
    }
  });
  await check("cards added", true);
});

async function stableBattlefield(page: Page) {
  const samples = await page.evaluate(async () => {
    const out: string[] = [];
    const board = document.querySelector('[data-testid="player-area-0"]')!;
    const rect = (el: Element) => {
      const r = el.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map(Math.round);
    };
    for (let i = 0; i < 50; i++) {
      await new Promise(r => setTimeout(r, 40));
      out.push(JSON.stringify({
        rows: Array.from(board.querySelectorAll<HTMLElement>("[data-rail-yield]"), el => [rect(el), el.style.paddingRight, el.style.paddingLeft]),
        cards: Array.from(board.querySelectorAll("[data-permanent-card]"), el => [el.getAttribute("data-permanent-card"), rect(el)]),
      }));
    }
    return out;
  });
  expect(new Set(samples).size).toBe(1);
}

for (const withStack of [false, true]) {
  test(`desktop crowded battlefield remains still with stack ${withStack ? "visible" : "empty"}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const state = sceneState("board", 2);
    const objects = state.objects as Record<number, Record<string, unknown>>;
    const battlefield = state.battlefield as number[];
    const copy = (source: number, id: number, name: string, tapped: boolean) => {
      objects[id] = { ...objects[source], id, card_id: id, name, base_name: name, tapped };
      battlefield.push(id);
    };
    ["Wooded Foothills", "Cinder Glade", "Temple of Abandon", "Yavimaya Coast", "Rootbound Crag", "Forest", "Mountain", "Command Tower"]
      .forEach((name, i) => copy(100 + i % 3, 200 + i, name, i % 3 !== 1));
    ["Arcane Signet", "Worn Powerstone", "Commander Sphere", "Elemental Bond"]
      .forEach((name, i) => copy(103, 220 + i, name, i % 2 === 1));
    state.battlefield = battlefield.filter(id => objects[id].controller === 0 ? !(id >= 107 && id <= 109) : id === 110 || id === 114 || id === 115);
    if (withStack) {
      const stack = sceneState("stack", 2);
      objects[940] = (stack.objects as Record<number, Record<string, unknown>>)[940];
      state.stack = stack.stack;
    } else state.stack = [];
    state.active_player = 1;
    state.phase = "PreCombatMain";
    await openSave(page, JSON.stringify(state), "auto", {
      animationSpeedMultiplier: 1, battlefieldCardDisplay: "art_crop", collapseLands: "off", collapseSupport: "off",
    });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect(page.locator('[data-testid="player-area-0"] [data-permanent-card]')).not.toHaveCount(0);
    await page.waitForTimeout(2000);
    await stableBattlefield(page);
  });
}
