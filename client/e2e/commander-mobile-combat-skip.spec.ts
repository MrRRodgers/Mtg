/// <reference lib="dom" />
import { expect, test, type Page, type Locator } from "@playwright/test";
import { openSave, sceneState, savedGame } from "./phoneLayoutState";
type Sent={type:string;data:unknown};
type Input={kind:string;detail:number;pointerType?:string;press?:string;label?:string;time:number;animationProgress?:Array<number|null>};
async function observe(page:Page){
  await page.addInitScript(()=>{
    const state=window as unknown as {__skipSent:Sent[];__skipInput:Input[]};
    state.__skipSent=[];state.__skipInput=[];
    const send=Worker.prototype.postMessage;
    Worker.prototype.postMessage=function(this:Worker,...args:Parameters<typeof send>){
      const action=(args[0] as {request?:{command?:{action?:Sent}}}|null)?.request?.command?.action;
      if(action)state.__skipSent.push(action);
      return (send as (...args:unknown[])=>void).apply(this,args);
    } as typeof send;
    for(const kind of ["pointerdown","pointerup","click","dblclick"])document.addEventListener(kind,ev=>{
      const button=(ev.target as Element).closest<HTMLElement>("button[data-corner-press]");
      if(button)state.__skipInput.push({kind,detail:(ev as MouseEvent).detail,pointerType:(ev as PointerEvent).pointerType,
        press:button.dataset.cornerPress,label:button.innerText,time:performance.now(),
        animationProgress:[button,...Array.from(button.querySelectorAll<HTMLElement>("[data-corner-label]"))].flatMap((el:HTMLElement)=>el.getAnimations?.().map((a:Animation)=>a.effect?.getComputedTiming().progress??null)??[])});
    },true);
  });
}
const observation=(page:Page)=>page.evaluate(()=>{
  const state=window as unknown as {__skipSent:Sent[];__skipInput:Input[]};
  return {inputs:state.__skipInput,actions:state.__skipSent};
});
const pointOn=(button:Locator)=>button.evaluate(el=>{
  const box=el.getBoundingClientRect(),x=box.x+box.width/2,y=box.y+box.height/2;
  return el.contains(document.elementFromPoint(x,y))?{x,y}:null;
});
test.use({hasTouch:true,isMobile:true,serviceWorkers:"block"});
for(const viewport of [{width:393,height:852},{width:852,height:393}]){
  for(const kind of ["attackers","blockers"] as const){
    test(`two deliberate mobile touches confirm ${kind} ${viewport.width}x${viewport.height}`,async({page})=>{
      await page.setViewportSize(viewport);
      await observe(page);
      await page.clock.install();
      await page.emulateMedia({reducedMotion:"reduce"});
      await openSave(page,JSON.stringify(sceneState(kind,2)),"auto",{animationSpeedMultiplier:1});
      const action=kind==="attackers"?"DeclareAttackers":"DeclareBlockers";
      const label=kind==="attackers"?"Attack with None":"Block with None";
      const none=page.getByRole("button",{name:label,exact:true});
      await expect(none).toBeEnabled();
      await page.waitForTimeout(1200);
      const confirm=page.getByRole("button",{name:`Tap Again: ${label}`,exact:true});
      // Freeze the app's monotonic clock while driving actual native touch input.
      // Whole-suite WebKit scheduling delays were confirmed at 301ms and >1s.
      // Test physical hit targets and real engine dispatch independently of runner lag.
      await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+3000));
      const initialBox=(await none.boundingBox())!;
      await page.touchscreen.tap(initialBox.x+initialBox.width/2,initialBox.y+initialBox.height/2);
      await expect(confirm).toBeVisible({timeout:500});
      expect((await observation(page)).actions.filter(a=>a.type===action)).toEqual([]);
      await page.clock.runFor(250);
      const sample=await pointOn(confirm);
      expect(sample).not.toBeNull();
      await page.touchscreen.tap(sample!.x,sample!.y);
      const actual=await observation(page);
      console.log("COMBAT_SKIP_REAL_TOUCH_CONTROLLED_CLOCK",kind,viewport,JSON.stringify({sample,...actual}));
      await page.clock.resume();
      await page.waitForTimeout(200);
      await expect.poll(async()=>(await observation(page)).actions.filter(a=>a.type===action).length).toBe(1);
      const after=await observation(page);
      const clicks=after.inputs.filter(i=>i.kind==="click");
      expect(after.inputs.filter(i=>i.kind==="pointerdown").map(i=>i.pointerType)).toEqual(["touch","touch"]);
      expect(clicks).toHaveLength(2);
      expect(clicks[1].time-clicks[0].time).toBeGreaterThanOrEqual(180);
      expect(clicks[1].time-clicks[0].time).toBeLessThan(1200);
      expect(clicks[1].press).toBe(kind==="attackers"?"attackNoneConfirm":"blockNoneConfirm");
      expect(clicks[1].label).toBe(`Tap Again: ${label}`);
      console.log("COMBAT_SKIP_TWO_TOUCHES",kind,viewport,JSON.stringify(after));
      if(clicks[1].detail===2)console.log("COMBAT_SKIP_DETAIL2_ACCEPTED",kind,viewport);
      await expect.poll(async()=>(await savedGame(page)).waiting_for.type).not.toBe(action);
      expect(after.actions.filter(a=>a.type===action)).toEqual([{type:action,data:kind==="attackers"?{attacks:[]}:{assignments:[]}}]);
      await page.waitForTimeout(300);
      expect((await observation(page)).actions.filter(a=>a.type===action)).toHaveLength(1);
    });
    test(`rapid accidental touches only arm ${kind} ${viewport.width}x${viewport.height}`,async({page})=>{
      await page.setViewportSize(viewport);
      await observe(page);
      await page.clock.install();
      await page.emulateMedia({reducedMotion:"reduce"});
      await openSave(page,JSON.stringify(sceneState(kind,2)),"auto",{animationSpeedMultiplier:0});
      const action=kind==="attackers"?"DeclareAttackers":"DeclareBlockers";
      const label=kind==="attackers"?"Attack with None":"Block with None";
      const none=page.getByRole("button",{name:label,exact:true});
      await expect(none).toBeEnabled();
      await page.waitForTimeout(500);
      await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+3000));
      const box=(await none.boundingBox())!;
      const x=box.x+box.width/2,y=box.y+box.height/2;
      await page.touchscreen.tap(x,y);
      // A native second tap at a deterministic short interval, independent of runner delays.
      const confirm=page.getByRole("button",{name:`Tap Again: ${label}`,exact:true});
      await expect(confirm).toBeVisible({timeout:500});
      await page.clock.runFor(20);
      const rapidPoint=await pointOn(confirm);
      expect(rapidPoint).not.toBeNull();
      await page.touchscreen.tap(rapidPoint!.x,rapidPoint!.y);
      const rapid=await observation(page);
      const clicks=rapid.inputs.filter(i=>i.kind==="click");
      expect(rapid.inputs.filter(i=>i.kind==="pointerdown").map(i=>i.pointerType)).toEqual(["touch","touch"]);
      expect(clicks).toHaveLength(2);
      expect(clicks[1].time-clicks[0].time).toBeLessThan(180);
      expect(clicks[1].label).toBe(`Tap Again: ${label}`);
      expect(rapid.actions.filter(a=>a.type===action)).toEqual([]);
      await expect(confirm).toBeVisible({timeout:500});
      await page.clock.runFor(230);
      const finalPoint=await pointOn(confirm);
      expect(finalPoint).not.toBeNull();
      await page.touchscreen.tap(finalPoint!.x,finalPoint!.y);
      const final=await observation(page);
      console.log("COMBAT_SKIP_FINAL_CONTROLLED_TOUCH",kind,viewport,JSON.stringify(final));
      expect(final.inputs.filter(i=>i.kind==="pointerdown").map(i=>i.pointerType)).toEqual(["touch","touch","touch"]);
      expect(final.inputs.filter(i=>i.kind==="click")[2].label).toBe(`Tap Again: ${label}`);
      await page.clock.resume();
      await expect.poll(async()=>(await observation(page)).actions.filter(a=>a.type===action).length).toBe(1);
      await expect.poll(async()=>(await savedGame(page)).waiting_for.type).not.toBe(action);
      expect((await observation(page)).actions.filter(a=>a.type===action)).toEqual([
        {type:action,data:kind==="attackers"?{attacks:[]}:{assignments:[]}},
      ]);
      console.log("COMBAT_SKIP_RAPID_ARM_ONLY",kind,viewport,JSON.stringify(rapid.inputs));
    });
  }
}
