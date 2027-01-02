/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test";
import { openSave, sceneState, savedGame } from "./phoneLayoutState";
type Sent={type:string;data:unknown};
type Input={kind:string;detail:number;pointerType?:string;press?:string;label?:string;time:number};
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
        press:button.dataset.cornerPress,label:button.innerText,time:performance.now()});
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
    test(`observe current mobile ${kind} ${viewport.width}x${viewport.height}`,async({page})=>{
      await page.setViewportSize(viewport);
      await observe(page);
      await openSave(page,JSON.stringify(sceneState(kind,2)),"auto",{animationSpeedMultiplier:1});
      await page.emulateMedia({reducedMotion:"no-preference"});
      const action=kind==="attackers"?"DeclareAttackers":"DeclareBlockers";
      const label=kind==="attackers"?"Attack with None":"Block with None";
      const none=page.getByRole("button",{name:label,exact:true});
      await expect(none).toBeEnabled();
      await page.waitForTimeout(1200);
      await none.tap();
      const confirm=page.getByRole("button",{name:`Tap Again: ${label}`,exact:true});
      await expect(confirm).toBeVisible();
      const before=await observation(page);
      expect(before.actions.filter(a=>a.type===action)).toEqual([]);
      // Second fresh touch after the 160ms crossfade, still inside the explicit
      // 1200ms arm window. Log the browser's actual detail/pointer type.
      await page.waitForTimeout(240);
      await confirm.tap();
      await page.waitForTimeout(200);
      let after=await observation(page);
      console.log("COMBAT_SKIP_AFTER_TWO",kind,viewport,JSON.stringify(after));
      const initialCount=after.actions.filter(a=>a.type===action).length;
      expect(initialCount).toBeLessThanOrEqual(1);
      if(initialCount===0){
        await expect(confirm).toBeVisible();
        await confirm.tap();
        await expect.poll(async()=>(await observation(page)).actions.filter(a=>a.type===action).length).toBe(1);
        after=await observation(page);
        console.log("COMBAT_SKIP_REQUIRED_THIRD",kind,viewport,JSON.stringify(after));
      }
      await expect.poll(async()=>(await savedGame(page)).waiting_for.type).not.toBe(action);
      expect(after.actions.filter(a=>a.type===action)).toEqual([{type:action,data:kind==="attackers"?{attacks:[]}:{assignments:[]}}]);
    });
  }
}
