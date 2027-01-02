/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import { database, openSave, savedGame } from "./phoneLayoutState";
import { expectReach44 } from "./hitTargetReach";

const { defaultBrowserType: _browser, ...pixel } = devices["Pixel 7"];
test.use({ ...pixel, serviceWorkers: "block" });
const old = process.env.COMMANDER_KEYWORD_TARGET_EXPECT_OLD === "1";
const fixture = (name: string) => gunzipSync(readFileSync(new URL(`./fixtures/${name}.json.gz`, import.meta.url))).toString("utf8");
const cards = { ...database, ...JSON.parse(readFileSync(new URL("./fixtures/commanderConstrictorMarkerCards.json", import.meta.url), "utf8")) };
const prioritySave = fixture("commanderConstrictorMarkerPriority");
const targetSave = fixture("commanderConstrictorMarkerTarget");
const SOURCE = 401, STELLA = 402, NIV = 403, OWN = 404;
const marker = (page: Page, id: number) => page.locator(`[data-permanent-card="${id}"] [data-keyword-badge]`);
const panel = (page: Page) => page.locator("[data-marker-list]");
const preview = (page: Page) => page.locator("[data-card-preview]");
const poll = { timeout: 60_000, intervals: [250, 500, 1000] };

async function centerHit(locator: Locator) {
  await expect(locator).toBeVisible();
  await expect.poll(() => locator.evaluate(el => {
    const box = el.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return Boolean(hit && el.contains(hit));
  })).toBe(true);
  const r = (await locator.boundingBox())!;
  return {x:r.x + r.width / 2,y:r.y + r.height / 2};
}
async function hold(page: Page, target: Locator, browserName: string, shown?: Locator) {
  const p = await centerHit(target);
  if (browserName === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", {type:"touchStart",touchPoints:[p]});
    if (shown) await expect(shown).toBeVisible({timeout:5000});
    else await page.waitForTimeout(800);
    await cdp.send("Input.dispatchTouchEvent", {type:"touchEnd",touchPoints:[]});
    await cdp.detach();
  } else {
    await target.dispatchEvent("pointerdown", {bubbles:true,pointerId:42,pointerType:"touch",isPrimary:true,button:0,clientX:p.x,clientY:p.y});
    if (shown) await expect(shown).toBeVisible({timeout:5000});
    else await page.waitForTimeout(800);
    await target.dispatchEvent("pointerup", {bubbles:true,pointerId:42,pointerType:"touch",isPrimary:true,button:0,clientX:p.x,clientY:p.y});
  }
}

for (const viewport of [{width:839,height:387},{width:568,height:320},{width:412,height:839}]) {
  test.describe(`keyword and status target priority ${viewport.width}x${viewport.height}`, () => {
    test.use({viewport});
    test("ordinary keyword inspection remains available and its body portal does not select touch text", async ({page,browserName}) => {
      await page.route("**/audio/**", route=>route.abort());
      await openSave(page,prioritySave,"auto",{},cards);
      const before=await savedGame(page);
      expect(before.waiting_for.type).toBe("Priority");
      const flying=marker(page,NIV).getByRole("img",{name:"Flying",exact:true});
      await centerHit(flying);
      await flying.tap();
      const details=panel(page);
      await expect(details).toBeVisible();
      const text=details.getByText("Printed",{exact:true});
      await expect(text).toBeVisible();
      expect(await text.evaluate(el=>getComputedStyle(el).userSelect === "none")).toBe(!old);
      if (!old) {
        // Real held touch on text, plus a cancelable contextmenu event check.
        await hold(page,text,browserName);
        expect(await page.evaluate(()=>window.getSelection()?.toString()??"")).toBe("");
        expect(await text.evaluate(el=>!el.dispatchEvent(new PointerEvent("contextmenu",{bubbles:true,cancelable:true,pointerType:"touch",button:2})))).toBe(true);
      } else console.log("KEYWORD_BASELINE_PORTAL_SELECTABLE",viewport);
      const close=details.getByRole("button",{name:"Close",exact:true});
      await centerHit(close);
      await close.tap();
      await expect(details).toHaveCount(0);
      const after=await savedGame(page);
      expect(after.waiting_for).toEqual(before.waiting_for);
      expect(after.stack).toEqual(before.stack);
      expect(after.players.map(p=>p.life)).toEqual(before.players.map(p=>p.life));
    });

    test("a valid Niv-Mizzet keyword tap chooses the actual Persistent Constrictor target once, not a popup", async ({page,browserName}) => {
      test.setTimeout(240_000);
      await page.route("**/audio/**", route=>route.abort());
      page.on("dialog",async dialog=>{await dialog.accept()});
      await openSave(page,targetSave,"auto",{priorityPassingMode:"SkipLowUseWindows",phaseStops:[]},cards);
      const before=await savedGame(page);
      expect(before.active_player).toBe(1);
      expect(before.phase).toBe("Upkeep");
      expect(before.waiting_for).toMatchObject({type:"TriggerTargetSelection",data:{source_id:SOURCE,selection:{current_legal_targets:[{Object:STELLA},{Object:NIV}]}}});
      const prompt=page.locator("[data-targeting-prompt]");
      await expect(prompt).toBeVisible();
      const enemy=marker(page,NIV);
      const flying=enemy.getByRole("img",{name:"Flying",exact:true});
      await centerHit(flying);
      if(old){
        // Negative control uses exactly the same legal offer and real touch.
        await flying.tap();
        await expect(panel(page)).toBeVisible();
        expect((await savedGame(page)).waiting_for).toEqual(before.waiting_for);
        console.log("KEYWORD_BASELINE_STOLE_TARGET_AND_OPENED_POPUP",viewport);
        const close=panel(page).getByRole("button",{name:"Close",exact:true});
        await centerHit(close);await close.tap();await expect(panel(page)).toHaveCount(0);
        expect((await savedGame(page)).waiting_for).toEqual(before.waiting_for);
        return;
      }
      await expect(enemy).toHaveAttribute("data-target-priority-marker","");
      await expect(enemy).not.toHaveAttribute("data-owns-tap");
      const skip = page.locator("[data-board-choice-actions]").getByRole("button",{name:"Skip",exact:true});
      await centerHit(skip);
      await expectReach44(skip);
      // A lone optional control belongs in the inactive right action dock,
      // not the center hand fan or a creature lane. Check painted bounds, not
      // just pointer reach; the resting hand is deliberately inactive here.
      await expect.poll(() => skip.evaluate(button => {
        const r=button.getBoundingClientRect();
        return Array.from(document.querySelectorAll('[data-flex-zone="playerHandRow"] [data-hand-card]')).every(card=>{
          const c=card.getBoundingClientRect();
          return c.width===0 || c.height===0 || r.right<=c.left || r.left>=c.right || r.bottom<=c.top || r.top>=c.bottom;
        });
      })).toBe(true);
      // The optional control must stay out of the way of opening the hand,
      // which remains an inspection action and cannot decline the trigger.
      const handButton=page.getByRole("button",{name:/^View full hand/});
      await centerHit(handButton);await handButton.tap();
      const drawer=page.getByRole("dialog",{name:/^Hand \(/});
      const handClose=drawer.getByRole("button",{name:"Close",exact:true});
      await centerHit(handClose);await handClose.tap();
      await expect(drawer).not.toBeVisible();
      expect((await savedGame(page)).waiting_for).toEqual(before.waiting_for);
      await centerHit(skip);
      // Non-target keyword tap cannot open an obstructive marker/preview nor
      // choose/activate an overlapping legal target. A separate hold remains.
      const own=marker(page,OWN).getByRole("img",{name:"Flying",exact:true});
      await centerHit(own);await own.tap();
      await expect(panel(page)).toHaveCount(0);
      await expect(preview(page)).not.toBeVisible();
      expect((await savedGame(page)).waiting_for).toEqual(before.waiting_for);
      // A deliberate full-card inspection on the legal target is still a hold,
      // not a choice, and a backdrop tap dismisses only that preview.
      await hold(page,flying,browserName,preview(page));
      expect((await savedGame(page)).waiting_for).toEqual(before.waiting_for);
      if(await preview(page).isVisible()){
        await page.touchscreen.tap(3,3);
        await expect(preview(page)).not.toBeVisible();
      }
      expect((await savedGame(page)).waiting_for).toEqual(before.waiting_for);
      await centerHit(flying);
      await flying.tap();
      await expect(panel(page)).toHaveCount(0);
      await expect.poll(async()=>(await savedGame(page)).objects[NIV]?.counters?.M1M1,poll).toBe(1);
      let after=await savedGame(page);
      expect(after.players[1].life).toBe(before.players[1].life-1);
      expect(after.objects[STELLA]?.counters?.M1M1??0).toBe(0);
      console.log("KEYWORD_TARGET_RESOLVED_ONCE",viewport);
      const undo=page.locator("[data-undo-button]");
      await expect(undo).toBeEnabled({timeout:30_000});
      await centerHit(undo);await undo.tap();
      await expect.poll(async()=>(await savedGame(page)).waiting_for,poll).toEqual(before.waiting_for);
      after=await savedGame(page);
      expect(after.objects[NIV]?.counters?.M1M1??0).toBe(0);
      expect(after.players[1].life).toBe(before.players[1].life);
      expect(after.stack).toEqual(before.stack);
      await expect(panel(page)).toHaveCount(0);
      const stella=page.locator(`[data-permanent-card="${STELLA}"]`);
      await centerHit(stella);await stella.tap();
      await expect.poll(async()=>(await savedGame(page)).objects[STELLA]?.counters?.M1M1,poll).toBe(1);
      after=await savedGame(page);
      expect(after.objects[NIV]?.counters?.M1M1??0).toBe(0);
      expect(after.players[1].life).toBe(before.players[1].life-1);
      console.log("KEYWORD_TARGET_UNDO_AND_ALTERNATE_RESOLVED",viewport);
      await expect(undo).toBeEnabled({timeout:30_000});
      await centerHit(undo);await undo.tap();
      await expect.poll(async()=>(await savedGame(page)).waiting_for,poll).toEqual(before.waiting_for);
      // Explicitly skipping is still legal, only the placement changed. The
      // opponent loses one life exactly once; neither creature gets a counter.
      await centerHit(skip);await expectReach44(skip);await skip.tap();
      await expect.poll(async()=>(await savedGame(page)).players[1].life,poll).toBe(before.players[1].life-1);
      after=await savedGame(page);
      expect(after.waiting_for).not.toEqual(before.waiting_for);
      expect(after.objects[NIV]?.counters?.M1M1??0).toBe(0);
      expect(after.objects[STELLA]?.counters?.M1M1??0).toBe(0);
      console.log("KEYWORD_OPTIONAL_SKIP_RESOLVED_ONCE",viewport);
    });
  });
}
