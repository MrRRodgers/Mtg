/// <reference lib="dom"/>
import { devices, expect, test, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openSave, sceneState, savedGame } from "./phoneLayoutState";
test.use({...devices["Pixel 7"],serviceWorkers:"block"});
type Box={x:number,y:number,w:number,h:number};
function board(count:number, supp=2) {
  const state=sceneState("board",4);
  const objects=state.objects as Record<number,Record<string,unknown>>;
  const battlefield=state.battlefield as number[];
  state.battlefield=battlefield.filter(id=>{
    const o=objects[id];
    if(o.controller===1)return id<118;
    if(o.controller!==0)return true;
    return id<104||id<104+count;
  });
  for(let i=6;i<count;i++){
    const id=200+i;
    objects[id]={...objects[104+i%6],id,card_id:id,name:"Creature "+i,base_name:"Creature "+i,tapped:false};
    (state.battlefield as number[]).push(id);
  }
  for(let i=1;i<supp;i++){
    const id=300+i;
    objects[id]={...objects[103],id,card_id:id,name:"Artifact "+i,base_name:"Artifact "+i,tapped:false};
    (state.battlefield as number[]).push(id);
  }
  state.format_config={...(state.format_config as object),format:"Commander",uses_commander:true,command_zone:true,commander_damage_threshold:21,deck_size:{type:"Exactly",data:100},default_deck_copy_limit:{type:"UpTo",data:1},sideboard_policy:{type:"Forbidden"},singleton:true,max_players:6,min_players:2};
  const leaders=[{id:980,source:105,owner:0},{id:981,source:116,owner:1},{id:982,source:126,owner:2},{id:983,source:136,owner:3}];
  for(const {id,source,owner} of leaders)objects[id]={...objects[source],id,card_id:id,owner,controller:owner,zone:"Command",is_commander:true};
  state.command_zone=leaders.map(x=>x.id);
  return state;
}
async function collect(page:Page){
  return page.evaluate(()=>{
    const sels={
      own:'[data-testid="player-area-0"]',
      ownC:'[data-testid="player-area-0"] [data-debug-label="Creatures"]',
      ownL:'[data-testid="player-area-0"] [data-flex-zone="lands-col"]',
      // The support card content deliberately grows/shrinks with sparse room.
      // Its backing wing, not its content box, is the invariant grid track.
      ownS:'[data-testid="player-area-0"] [data-viewer-compact-support], [data-testid="player-area-0"] [data-flex-zone="support-col"]',
      opp:'[data-focused-opponent]',
      oppC:'[data-focused-opponent] [data-creature-row]',
      hand:'[data-flex-zone="playerHandRow"]',
      handFace:'[data-hand-card]',
      hud:'[data-phone-hud-anchor]',
      ownCommand:'[data-command-dock="player"]',
      oppCommand:'[data-command-dock="opponent"]',
      pile:'[data-flex-zone="playerPiles"]',
      rail:'[data-mobile-action-right]',
      footer:'[data-phone-footer]',
    };
    const box=(r:DOMRect)=>({x:r.x,y:r.y,w:r.width,h:r.height});
    const result:Record<string,{box:Box}|null>={};
    for(const [key,s] of Object.entries(sels)){
      const el=document.querySelector(s);
      if(!el){result[key]=null;continue;}
      const r=el.getBoundingClientRect();
      result[key]={box:box(r)};
    }
    const faceBoxes=Array.from(document.querySelectorAll('[data-testid="player-area-0"] [data-debug-label="Creatures"] [data-permanent-card]')).map(e=>{
      const r=e.getBoundingClientRect();
      return {id:e.getAttribute("data-permanent-card"),...box(r)};
    });
    return {boxes:result,faceBoxes,stable:!!document.querySelector("[data-viewer-stable-combat-lanes]")};
  });
}
type Geometry = Awaited<ReturnType<typeof collect>>;
function nearRect(actual:Box, expected:Box, label:string) {
  for(const k of ["x","y","w","h"] as const)
    expect(Math.abs(actual[k]-expected[k]),label+" "+k).toBeLessThanOrEqual(2);
}
function nearBoxes(actual:Geometry, expected:Geometry, label:string) {
  for(const key of Object.keys(expected.boxes)){
    const a=actual.boxes[key]?.box,b=expected.boxes[key]?.box;
    expect(!!a,label+" "+key+" presence").toBe(!!b);
    if(a&&b)nearRect(a,b,label+" "+key);
  }
}
const captureBaseline=process.env.ARENA_CAPTURE_BASELINE==="1";
const baselineDir=process.env.ARENA_BASELINE_DIR;
for(const viewport of [{width:568,height:320},{width:780,height:349},{width:780,height:350},{width:839,height:387},{width:412,height:839}]){
  const label=viewport.width+"x"+viewport.height;
  test.describe(label,()=>{
    test.use({viewport});
    test("centered combat and fixed dock through creature group counts", async({context})=>{
      test.setTimeout(180_000);
      const landscape=viewport.width>viewport.height;
      const expectStable=landscape&&viewport.height>=350;
      const baselineFile=baselineDir?join(baselineDir,label+".json"):undefined;
      const baseline:Record<number,Geometry>|undefined=!captureBaseline&&baselineFile&&existsSync(baselineFile)?JSON.parse(readFileSync(baselineFile,"utf8")):undefined;
      const captured:Record<number,Geometry>={};
      let reference:Geometry|undefined;
      for(const count of (landscape?[2,5,7]:[2,7])){
        const p=await context.newPage();
        await p.route("**/audio/**",r=>r.abort());
        await openSave(p, JSON.stringify(board(count)), "auto", {collapseLands:"off",collapseSupport:"off",commandZoneDisplay:"compact",battlefieldCardDisplay:"art_crop"});
        await p.waitForTimeout(1000);
        const g=await collect(p);
        console.log("ARENA_GEOMETRY", JSON.stringify({viewport,count,captureBaseline,...g}));
        if(captureBaseline){
          if(!baselineDir) throw new Error("A baseline directory is required");
          mkdirSync(baselineDir,{recursive:true});
          captured[count]=g;
          await p.screenshot({path:join(baselineDir,`before-${label}-${count}.png`)});
          await p.close();
          continue;
        }
        await p.screenshot({path:`test-results/arena-${label}-${count}.png`});
        expect(g.stable,"new placement must remain out of ultra-short and portrait layouts").toBe(expectStable);
        if(!reference) reference=g;

        // The prior packaged app is also measured by this proof. At every
        // unchanged viewport ALL resting geometry must match it, not just
        // the layout flag. Keep the old modes in production unchanged.
        if(!expectStable&&baseline){
          nearBoxes(g,baseline[count],"unchanged prior "+label+" count "+count);
          expect(g.faceBoxes.map(c=>c.id)).toEqual(baseline[count].faceBoxes.map(c=>c.id));
          for(const [i,face] of g.faceBoxes.entries())nearRect(face,baseline[count].faceBoxes[i],"unchanged prior face "+face.id);
        }
        if(expectStable){
          for(const key of ["own","ownC","ownL","ownS","opp","oppC","hand","ownCommand","oppCommand","pile","rail","footer"]){
            const a=reference.boxes[key]?.box,b=g.boxes[key]?.box;
            expect(!!a,key+" presence").toBe(!!b);
            if(a&&b)nearRect(b,a,key+" count "+count);
          }
          if(count===2&&baseline){
            expect(g.boxes.ownC!.box.w,"sparse centre gets meaningful new space").toBeGreaterThan(baseline[count].boxes.ownC!.box.w*1.12);
            for(const key of ["hand","ownCommand","pile","rail","footer"]){
              const a=g.boxes[key]?.box,b=baseline[count].boxes[key]?.box;
              if(a&&b)nearRect(a,b,"preserve "+key+" against prior app");
            }
          }
        }
        // Strict card reachability in the new behavior, in portrait, and
        // in the unchanged ultra-short board's sparse case. The existing
        // crowded/attachment/combat tests still cover the old dense modes.
        if(expectStable||!landscape||count===2){
          const cards=p.locator('[data-testid="player-area-0"] [data-debug-label="Creatures"] [data-permanent-card]');
          if(await cards.count()!==count){
            const launcher=p.locator('[data-testid="player-area-0"]').getByRole("button",{name:/Open creatures drawer|Click to view all/i});
            await expect(launcher.first()).toBeVisible();
            await launcher.first().tap();
            const drawer=p.getByRole("dialog",{name:`Creatures (${count})`});
            await expect(drawer).toBeVisible();
            await expect(drawer.locator("[data-permanent-card]")).toHaveCount(count);
            await drawer.getByRole("button",{name:"Close",exact:true}).tap();
            await expect(drawer).not.toBeVisible();
          }
          for(const card of await cards.all()){
            await card.scrollIntoViewIfNeeded();
            expect(await card.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})).toBe(true);
          }
          if(landscape){
            const enemyCards=p.locator('[data-focused-opponent] [data-creature-row] [data-permanent-card]');
            await expect(enemyCards).toHaveCount(4);
            for(const enemy of await enemyCards.all()){
              const face=(await enemy.boundingBox())!;
              const lane=(await p.locator('[data-focused-opponent] [data-creature-row]').boundingBox())!;
              expect(face.y).toBeGreaterThanOrEqual(lane.y-2);
              expect(face.y+face.height).toBeLessThanOrEqual(lane.y+lane.height+2);
              expect(await enemy.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})).toBe(true);
            }
          }
        }
        if(count===2){
          const before=await savedGame(p);
          const hand=p.getByRole("button",{name:/^View full hand/}).filter({visible:true}).first();
          await hand.tap();
          await expect(p.getByRole("button",{name:"Close",exact:true})).toBeVisible();
          await p.getByRole("button",{name:"Close",exact:true}).tap();
          const after=await savedGame(p);
          expect(after.battlefield).toEqual(before.battlefield);
          expect(after.waiting_for).toEqual(before.waiting_for);
        }
        expect(g.boxes.ownCommand).not.toBeNull();
        expect(g.boxes.oppCommand).not.toBeNull();
        await p.close();
      }
      if(captureBaseline&&baselineFile)writeFileSync(baselineFile,JSON.stringify(captured,null,2));
    });
  });
}
