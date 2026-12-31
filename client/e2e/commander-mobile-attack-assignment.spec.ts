/// <reference lib="dom" />
import { expect, test, type Locator, type Page } from "@playwright/test";
import { database, openSave, savedGame, sceneState } from "./phoneLayoutState";

const oldControl = process.env.COMMANDER_ATTACK_PICKER_EXPECT_OLD === "1";
const chosen = [104, 105];
type Target = { type: "Player" | "Planeswalker"; data: number };
type Captured = [number, Target][];

function fixture(crowded: boolean) {
  const state = sceneState("attackers", 4);
  const objects = state.objects as Record<number, Record<string, unknown>>;
  const battlefield = state.battlefield as number[];
  // Only the two different visible creatures under test can attack.
  for (const id of battlefield) {
    if (objects[id].controller === 0 && !chosen.includes(id) && (objects[id].card_types as {core_types: string[]}).core_types.includes("Creature")) objects[id].tapped = true;
  }
  const targets: Target[] = [1, 2, 3].map(data => ({ type: "Player", data }));
  // Real attackable planeswalker permanents provide a crowded legal target list,
  // without changing or simulating the engine's action dispatcher.
  const cards: Record<string, unknown> = { ...database };
  if (crowded) {
    const types = { supertypes: ["Legendary"], core_types: ["Planeswalker"], subtypes: [] };
    const names = ["Jace Beleren", "Liliana Vess", "Chandra Nalaar"];
    for (let i = 0; i < 9; i++) {
      const id = 300 + i, owner = 1 + Math.floor(i / 3), name = names[i % names.length];
      cards[name.toLowerCase()] = {
        ...database["sol ring"], name, card_type: types, loyalty: "3", oracle_text: null,
      };
      objects[id] = {
        ...objects[114], id, card_id: id, owner, controller: owner, name, base_name: name,
        card_types: types, base_card_types: types, power: null, base_power: null,
        toughness: null, base_toughness: null, loyalty: 3, base_loyalty: 3,
        counters: { loyalty: 3 }, tapped: false,
      };
      battlefield.push(id);
      targets.push({ type: "Planeswalker", data: id });
    }
  }
  state.waiting_for = {
    type: "DeclareAttackers",
    data: { player: 0, valid_attacker_ids: chosen, valid_attack_targets: targets },
  };
  return { state, cards, targets };
}

// Observe real commands without stubbing or changing them.
async function observe(page: Page) {
  await page.addInitScript(() => {
    const sent: unknown[] = [];
    (window as unknown as { __attackAssignmentCommands: unknown[] }).__attackAssignmentCommands = sent;
    const original = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, ...args: Parameters<typeof original>) {
      const message = args[0] as {request?: {command?: {action?: {type?: string;data?: {attacks?: unknown}}}}};
      const action = message?.request?.command?.action;
      if (action?.type === "DeclareAttackers") sent.push(action.data?.attacks);
      return (original as (...args: unknown[]) => void).apply(this, args);
    } as typeof original;
  });
}
const sent = (page: Page) => page.evaluate(() =>
  (window as unknown as { __attackAssignmentCommands: Captured[] }).__attackAssignmentCommands);
const hit = (locator: Locator) => locator.evaluate(el => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && el.contains(document.elementFromPoint(r.x + r.width/2, r.y+r.height/2));
});

async function openPicker(page: Page, crowded: boolean) {
  const { state, cards } = fixture(crowded);
  await observe(page);
  await openSave(page, JSON.stringify(state), "auto", { battlefieldCardDisplay: "art_crop" }, cards);
  await page.getByRole("button", { name: "Attack with All", exact: true }).click();
  await page.getByRole("button", { name: "Confirm Attackers (2)", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Choose Attack Target" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function inspect(page: Page, label: Locator, browserName: string) {
  const box = (await label.boundingBox())!;
  const point = {x: box.x+box.width/2, y: box.y+box.height/2};
  const preview = page.locator("[data-card-preview]");
  if (browserName === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", {type:"touchStart",touchPoints:[point]});
    await expect(preview).toBeVisible({timeout:5000});
    await cdp.send("Input.dispatchTouchEvent", {type:"touchEnd",touchPoints:[]});
    await cdp.detach();
  } else {
    // WebKit lacks Playwright's native held touch; exercise the real pointer
    // handler on the visible card row using the same event sequence.
    const init = {bubbles:true,pointerId:17,pointerType:"touch",isPrimary:true,button:0,clientX:point.x,clientY:point.y};
    await label.dispatchEvent("pointerdown",init);
    await expect(preview).toBeVisible({timeout:5000});
    await label.dispatchEvent("pointerup",init);
  }
  await expect(preview).toBeVisible();
  await page.touchscreen.tap(3,3);
  await expect(preview).not.toBeVisible();
  expect(await sent(page)).toEqual([]);
}

test.describe("phone distribute attack target", () => {
  test.use({hasTouch:true,isMobile:true,serviceWorkers:"block"});
  for (const viewport of [{width:393,height:852},{width:852,height:393}]) {
    for (const crowded of [false,true]) {
      test(`readable attack rows, ${crowded?"crowded":"three opponents"}, ${viewport.width}x${viewport.height}`, async ({page,browserName}) => {
        test.skip(oldControl && (viewport.width < viewport.height || !crowded), "negative control only reproduces cramped landscape");
        await page.setViewportSize(viewport);
        const dialog = await openPicker(page,crowded);
        await dialog.getByRole("button",{name:"Distribute",exact:true}).tap();
        const rowNames = ["Serra Angel","Grizzly Bears"];
        // Query labels without relying on newly-introduced markup; both old
        // and fixed source render labels in their matrix/accordion.
        const visibleLabels = await Promise.all(rowNames.map(name =>
          dialog.getByText(name,{exact:true}).evaluateAll(els => els.some(el => {
            const r=el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 &&
              el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
          }))));
        if (oldControl) {
          expect(visibleLabels, "the exact H crowded landscape hides at least one attacker at initial entry").toContain(false);
          console.log("MOBILE_ATTACK_ROWS_BASELINE_RED",visibleLabels);
          return;
        }
        expect(visibleLabels, "both attackers should be readable and hit-testable without scrolling").toEqual([true,true]);
        const rows = dialog.locator("[data-attack-target-rows] button[aria-expanded]");
        await expect(rows).toHaveCount(2);
        await expect(rows.first()).toBeInViewport({ratio:1});
        await expect(rows.last()).toBeInViewport({ratio:1});
        const confirm = dialog.getByRole("button",{name:"Assign 2 more",exact:true});
        const cancel = dialog.getByRole("button",{name:"Cancel",exact:true});
        await expect(confirm).toBeDisabled();
        await expect(confirm).toBeInViewport({ratio:1});
        await expect(cancel).toBeInViewport({ratio:1});
        expect(await hit(cancel)).toBe(true);
        expect(await cancel.evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(43.5);
        const before = await savedGame(page);
        const angel = rows.filter({hasText:"Serra Angel"});
        // Holding the name still reads the card and is not a declaration.
        if (!crowded) {
          await inspect(page,angel.locator("[data-card-hover]"),browserName);
          await expect(angel).toHaveAttribute("aria-expanded","false");
        }
        await angel.tap();
        await expect(angel).toHaveAttribute("aria-expanded","true");
        const pluses = dialog.getByRole("button",{name:/^Assign one to /});
        await expect(pluses).toHaveCount(crowded?12:3);
        const first = pluses.first();
        await first.scrollIntoViewIfNeeded();
        expect(await hit(first)).toBe(true);
        await first.tap();
        await expect(dialog.getByRole("button",{name:"Assign 1 more",exact:true})).toBeDisabled();
        const bear = rows.filter({hasText:"Grizzly Bears"});
        await bear.scrollIntoViewIfNeeded();
        await bear.tap();
        const last = dialog.getByRole("button",{name:/^Assign one to /}).last();
        await last.scrollIntoViewIfNeeded();
        expect(await hit(last)).toBe(true);
        await last.tap();
        const declare = dialog.getByRole("button",{name:"Declare 2 Attackers",exact:true});
        await expect(declare).toBeEnabled();
        await expect(declare).toBeInViewport({ratio:1});
        expect(await hit(declare)).toBe(true);
        expect(await hit(cancel)).toBe(true);
        expect(await sent(page)).toEqual([]);
        expect((await savedGame(page)).battlefield).toEqual(before.battlefield);
        // Cancel keeps the draft but does not send damage or attack actions.
        await cancel.tap();
        await expect(dialog).toHaveCount(0);
        expect(await sent(page)).toEqual([]);
        await page.getByRole("button",{name:"Confirm Attackers (2)",exact:true}).tap();
        await expect(declare).toBeEnabled();
        await declare.tap();
        const expected: Captured = [[104,{type:"Player",data:1}],[105,crowded?{type:"Planeswalker",data:308}:{type:"Player",data:3}]];
        await expect.poll(()=>sent(page)).toEqual([expected]);
        await expect(dialog).toHaveCount(0);
        // The real WASM accepts the exact legal assignments, not merely the UI draft.
        await expect.poll(async()=>((await savedGame(page)).combat?.attackers??[]).map(a=>[a.object_id,a.attack_target])).toEqual(expected);
      });
    }
    test(`Attack All still commits the chosen target at ${viewport.width}x${viewport.height}`,async({page})=>{
      test.skip(oldControl,"fixed regression");
      await page.setViewportSize(viewport);
      const dialog=await openPicker(page,false);
      const button=dialog.getByRole("button",{name:/^Attack .+ with 2 creatures$/}).last();
      await button.tap();
      const expected:Captured = [[104,{type:"Player",data:3}],[105,{type:"Player",data:3}]];
      await expect.poll(()=>sent(page)).toEqual([expected]);
      await expect(dialog).toHaveCount(0);
    });
  }
});
