/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test";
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
test.use({hasTouch:true,isMobile:true,serviceWorkers:"block"});
for(const viewport of [{width:393,height:852},{width:852,height:393}]){
  for(const kind of ["attackers","blockers"] as const){
    test(`two deliberate mobile touches confirm ${kind} ${viewport.width}x${viewport.height}`,async({page})=>{
      await page.setViewportSize(viewport);
      await observe(page);
      await openSave(page,JSON.stringify(sceneState(kind,2)),"auto",{animationSpeedMultiplier:1});
      await page.emulateMedia({reducedMotion:"no-preference"});
      const action=kind==="attackers"?"DeclareAttackers":"DeclareBlockers";
      const label=kind==="attackers"?"Attack with None":"Block with None";
      const none=page.getByRole("button",{name:label,exact:true});
      await expect(none).toBeEnabled();
      await page.waitForTimeout(1200);
      const confirm=page.getByRole("button",{name:`Tap Again: ${label}`,exact:true});
      const confirmationPress=kind==="attackers"?"attackNoneConfirm":"blockNoneConfirm";
      // At most one fresh arm if the *test driver* misses the entire existing
      // 1200ms window. WebKit's trace proved a nominal 220ms wait can return
      // 1475ms later under CI scheduling. Never retry a valid failed press.
      let touchedConfirmation=false;
      for(let attempt=0;attempt<2;attempt++){
        const initialBox=(await none.boundingBox())!;
        await page.touchscreen.tap(initialBox.x+initialBox.width/2,initialBox.y+initialBox.height/2);
        await expect(confirm).toBeVisible({timeout:500});
        const before=await observation(page);
        expect(before.actions.filter(a=>a.type===action)).toEqual([]);
        const firstClick=before.inputs.find(i=>i.kind==="click")!;
        await page.waitForTimeout(220);
        const sample=await page.evaluate(({press,firstAt})=>{
          const button=document.querySelector<HTMLElement>(`button[data-corner-press="${press}"]`);
          const elapsed=performance.now()-firstAt;
          if(!button)return {elapsed,point:null,text:null};
          const box=button.getBoundingClientRect();
          const center={x:box.x+box.width/2,y:box.y+box.height/2};
          return {elapsed,point:button.contains(document.elementFromPoint(center.x,center.y))?center:null,text:button.innerText};
        },{press:confirmationPress,firstAt:firstClick.time});
        if(!sample.point && sample.elapsed>=1200 && attempt===0){
          console.log("COMBAT_SKIP_DRIVER_MISSED_ARM_WINDOW",kind,viewport,sample.elapsed);
          expect((await observation(page)).actions.filter(a=>a.type===action)).toEqual([]);
          await expect(none).toBeVisible();
          await page.evaluate(()=>{(window as unknown as {__skipInput:Input[]}).__skipInput=[];});
          continue;
        }
        expect(sample.point,"the visible confirmation must own its center before the second real touch").not.toBeNull();
        expect(sample.text).toBe(`Tap Again: ${label}`);
        expect(sample.elapsed).toBeGreaterThanOrEqual(180);
        expect(sample.elapsed).toBeLessThan(1200);
        await page.touchscreen.tap(sample.point!.x,sample.point!.y);
        const actual=await observation(page);
        console.log("COMBAT_SKIP_REAL_TOUCH",kind,viewport,JSON.stringify({sample,...actual}));
        const contacts=actual.inputs.filter(i=>i.kind==="pointerdown");
        const second=contacts[1];
        // A second tap can be delayed *after* the ready sample in the protocol
        // transport. Re-arm only when its real browser event proves the 1200ms
        // window elapsed, it hit the original (not confirmation) label, and no
        // declaration was dispatched. Never retry an in-window ignored press.
        if(attempt===0 && contacts.length===2 && second.pointerType==="touch"
          && second.time-firstClick.time>=1200 && second.press===contacts[0].press
          && actual.actions.filter(a=>a.type===action).length===0){
          console.log("COMBAT_SKIP_DRIVER_LATE_ACTUAL_TOUCH",kind,viewport,second.time-firstClick.time);
          await expect(none).toBeVisible({timeout:2500});
          expect((await observation(page)).actions.filter(a=>a.type===action)).toEqual([]);
          await page.evaluate(()=>{(window as unknown as {__skipInput:Input[]}).__skipInput=[];});
          continue;
        }
        touchedConfirmation=true;
        break;
      }
      expect(touchedConfirmation).toBe(true);
      await page.waitForTimeout(200);
      await expect.poll(async()=>(await observation(page)).actions.filter(a=>a.type===action).length).toBe(1);
      const after=await observation(page);
      const clicks=after.inputs.filter(i=>i.kind==="click");
      expect(after.inputs.filter(i=>i.kind==="pointerdown").map(i=>i.pointerType)).toEqual(["touch","touch"]);
      expect(clicks).toHaveLength(2);
      expect(clicks[1].time-clicks[0].time).toBeGreaterThanOrEqual(180);
      expect(clicks[1].time-clicks[0].time).toBeLessThan(1200);
      expect(clicks[1].press).toBe(kind==="attackers"?"attackNoneConfirm":"blockNoneConfirm");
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
      await openSave(page,JSON.stringify(sceneState(kind,2)),"auto",{animationSpeedMultiplier:0});
      const action=kind==="attackers"?"DeclareAttackers":"DeclareBlockers";
      const label=kind==="attackers"?"Attack with None":"Block with None";
      const none=page.getByRole("button",{name:label,exact:true});
      await expect(none).toBeEnabled();
      await page.waitForTimeout(500);
      const box=(await none.boundingBox())!;
      const x=box.x+box.width/2,y=box.y+box.height/2;
      await page.touchscreen.tap(x,y);
      // No pause between the contacts, as with an accidental double touch.
      await page.touchscreen.tap(x,y);
      const rapid=await observation(page);
      const clicks=rapid.inputs.filter(i=>i.kind==="click");
      expect(rapid.inputs.filter(i=>i.kind==="pointerdown").map(i=>i.pointerType)).toEqual(["touch","touch"]);
      expect(clicks).toHaveLength(2);
      expect(clicks[1].time-clicks[0].time).toBeLessThan(180);
      expect(rapid.actions.filter(a=>a.type===action)).toEqual([]);
      const confirm=page.getByRole("button",{name:`Tap Again: ${label}`,exact:true});
      await expect(confirm).toBeVisible({timeout:500});
      await page.waitForTimeout(220);
      const confirmBox=(await confirm.boundingBox({timeout:500}))!;
      await page.touchscreen.tap(confirmBox.x+confirmBox.width/2,confirmBox.y+confirmBox.height/2);
      await expect.poll(async()=>(await observation(page)).actions.filter(a=>a.type===action).length).toBe(1);
      await expect.poll(async()=>(await savedGame(page)).waiting_for.type).not.toBe(action);
      expect((await observation(page)).actions.filter(a=>a.type===action)).toEqual([
        {type:action,data:kind==="attackers"?{attacks:[]}:{assignments:[]}},
      ]);
      console.log("COMBAT_SKIP_RAPID_ARM_ONLY",kind,viewport,JSON.stringify(rapid.inputs));
    });
  }
}
