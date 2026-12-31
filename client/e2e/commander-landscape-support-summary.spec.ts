/// <reference lib="dom" />
import { devices, expect, test } from "@playwright/test";
import { database, openSave, sceneState, savedGame } from "./phoneLayoutState";
test.use({ ...devices["Pixel 7"], viewport:{width:393,height:852}, serviceWorkers:"block" });
function crowdedSupportState() {
  const state = sceneState("board", 3);
  const objects = state.objects as Record<number, Record<string,unknown>>;
  const players = state.players as {hand:number[];graveyard:number[];life:number}[];
  const battlefield = state.battlefield as number[];
  objects[100] = {...objects[100], name:"Rootbound Crag",base_name:"Rootbound Crag",tapped:true};
  objects[102] = {...objects[102], tapped:true};
  objects[103] = {...objects[103], name:"Arcane Signet",base_name:"Arcane Signet"};
  const enchantmentType = {supertypes:[],core_types:["Enchantment"],subtypes:[]};
  objects[200] = {...objects[103], id:200,card_id:200,name:"Temur Ascendancy",base_name:"Temur Ascendancy",card_types:enchantmentType,base_card_types:enchantmentType};
  battlefield.push(200);
  state.battlefield = battlefield.filter(id => objects[id].controller===0 ? id===100||id===102||id===103||id===200||id===104||id===105 : true);
  for (let i=0;i<3;i++) {
    const id=201+i, name=["Dragon Tempest","Elemental Bond","Rhythm of the Wild","Garruk's Uprising","Fervor","Impact Tremors","Warstorm Surge","Greater Good"][i];
    objects[id]={...objects[200],id,card_id:id,name,base_name:name};
    (state.battlefield as number[]).push(id);
  }
  for(const id of players[0].hand.splice(4)){players[0].graveyard.push(id);objects[id].zone="Graveyard";}
  players[0].life=35; players[1].life=38; players[2].life=31;
  state.format_config={...(state.format_config as object),format:"Commander",uses_commander:true,command_zone:true,commander_damage_threshold:21,deck_size:{type:"Exactly",data:100},default_deck_copy_limit:{type:"UpTo",data:1},sideboard_policy:{type:"Forbidden"},singleton:true,max_players:6,min_players:2};
  const leaders=[{id:980,source:105,owner:0},{id:981,source:116,owner:1},{id:982,source:126,owner:2}];
  for(const {id,source,owner} of leaders) objects[id]={...objects[source],id,card_id:id,owner,controller:owner,zone:"Command",is_commander:true};
  state.command_zone=leaders.map(leader=>leader.id);
  const blockers=sceneState("blockers",3);
  state.active_player=1;
  state.priority_player=0;
  state.phase=blockers.phase;
  const attackerIds=[114,115];
  state.combat={...(blockers.combat as object),attackers:attackerIds.map(id=>({object_id:id,defending_player:0,attack_target:{type:"Player",data:0},band_id:null}))};
  state.waiting_for={type:"DeclareBlockers",data:{player:0,valid_blocker_ids:[104,105],valid_block_targets:{104:attackerIds,105:attackerIds},block_capacities:{104:1,105:1},block_draft_rooms:{104:[1],105:[1]}}};
  for(const [i,name] of ["Rootbound Crag 2","Mountain 2"].entries()){
    const id=230+i;
    objects[id]={...objects[100+i],id,card_id:id,name,base_name:name,tapped:true};
    (state.battlefield as number[]).push(id);
  }
  return state;
}
for(const {vw,vh,display} of [
  {vw:852,vh:393,display:"compact"},
  {vw:568,vh:320,display:"inline"},
  {vw:568,vh:320,display:"compact"},
  {vw:393,vh:852,display:"inline"},
]) {
  test(`auto support ${vw}x${vh} commander ${display}`, async ({page}) => {
    await page.setViewportSize({width:vw,height:vh});
    const state = crowdedSupportState();
    await openSave(page, JSON.stringify(state),"auto",{battlefieldCardDisplay:"art_crop",collapseLands:"off",collapseSupport:"auto",commandZoneDisplay:display});
    await page.waitForTimeout(1500);
    const before=(await savedGame(page)).battlefield;
    const own=page.locator("[data-testid=player-area-0]");
    const support=own.locator("[data-flex-zone=support-col]");
    const summary=support.locator("[data-zone-summary]");
    await expect(summary).toBeVisible();
    const menu=summary.locator("select");
    const button=summary.locator("button[data-grouped-ids]");
    await expect(button).toHaveAttribute("data-grouped-ids",/200/);
    expect((await button.getAttribute("data-grouped-ids"))!.split(" ").map(Number).sort((a,b)=>a-b)).toEqual([103,200,201,202,203]);
    await expect(menu).toHaveValue("auto");
    const fullyVisible=await button.evaluate(el=>{
      const r=el.getBoundingClientRect(), c=el.closest("[data-flex-zone=support-col]")!.getBoundingClientRect();
      return r.top>=c.top-1&&r.bottom<=c.bottom+1&&r.left>=c.left-1&&r.right<=c.right+1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    });
    expect(fullyVisible,"collapsed support drawer launcher completely within wing and tappable").toBe(true);
    expect(await menu.evaluate(el=>{const r=el.getBoundingClientRect(),c=el.closest("[data-flex-zone=support-col]")!.getBoundingClientRect();return r.left>=c.left-1&&r.right<=c.right+1&&r.top>=c.top-1&&r.bottom<=c.bottom+1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),"collapse dropdown visible and tappable").toBe(true);
    expect(await support.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"no support overflow").toBe(true);
    if(vw>vh) {
      const box=await button.boundingBox(), selectBox=await menu.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(43);
      expect(selectBox!.height).toBeGreaterThanOrEqual(43);
      expect(box!.x+box!.width).toBeLessThanOrEqual(selectBox!.x+1);
    }
    expect(await button.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"no summary text overflow").toBe(true);
    await button.tap();
    await expect(page.getByRole("dialog")).toBeVisible();
    const drawer=page.getByRole("dialog");
    const drawerCards=drawer.locator("[data-permanent-card]");
    await expect(drawerCards).toHaveCount(5);
    expect((await drawerCards.evaluateAll(els=>els.map(el=>Number(el.getAttribute("data-permanent-card"))))).sort((a,b)=>a-b)).toEqual([103,200,201,202,203]);
    for(const card of await drawerCards.all()){
      await card.scrollIntoViewIfNeeded();
      expect(await card.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));})).toBe(true);
      await card.tap({trial:true});
    }
    expect((await savedGame(page)).battlefield).toEqual(before);
    await drawer.getByRole("button",{name:"Close",exact:true}).tap();
    await expect(drawer).not.toBeVisible();
    await menu.selectOption("off");
    const inline=support.locator("[data-permanent-card]");
    await expect(inline).toHaveCount(5);
    for(const card of await inline.all()){
      await card.scrollIntoViewIfNeeded();
      expect(await card.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));})).toBe(true);
    }
    expect((await savedGame(page)).battlefield).toEqual(before);
  });
}

/** Sparse support is ordinary inline card rendering, never a second layout
 * or a summary/drawer. These synthetic public-state scenes load via the same
 * shipped Load Game State screen as the other mobile layout tests. */
function sparseSupportBoard(count:number, creatures:number, tapped=false, attachment=false) {
  const state=sceneState("board",2);
  const objects=state.objects as Record<number,Record<string,unknown>>;
  const battlefield=state.battlefield as number[];
  const keep=new Set([100,101,102,103,...Array.from({length:creatures},(_,i)=>104+i)]);
  state.battlefield=battlefield.filter(id=>objects[id].controller!==0||keep.has(id));
  const names=["Brotherhood Regalia","Treasure Map","Temur Ascendancy","Dragon Tempest","Elemental Bond"];
  for(let i=0;i<count;i++){
    const id=i===0?103:200+i;
    const type=i<2?{supertypes:[],core_types:["Artifact"],subtypes:[]}:{supertypes:[],core_types:["Enchantment"],subtypes:[]};
    objects[id]={...objects[103],id,card_id:id,name:names[i],base_name:names[i],card_types:type,base_card_types:type,tapped:tapped&&i===1,attachments:[]};
    if(i>0)(state.battlefield as number[]).push(id);
  }
  if(attachment){
    const id=290,type={supertypes:[],core_types:["Enchantment"],subtypes:["Aura"]};
    objects[id]={...objects[103],id,card_id:id,name:"Steal Artifact",base_name:"Steal Artifact",card_types:type,base_card_types:type,attached_to:{type:"Object",data:103},attachments:[]};
    objects[103].attachments=[id];
    (state.battlefield as number[]).push(id);
  }
  return state;
}
const ownSupport='[data-testid=player-area-0] [data-flex-zone=support-col]';
const ownLand='[data-testid=player-area-0] [data-permanent-card="101"]';
for(const {width,height,count,creatures,tapped,attachment} of [
  {width:852,height:393,count:2,creatures:1,tapped:false,attachment:false},
  {width:852,height:393,count:2,creatures:0,tapped:false,attachment:false},
  {width:852,height:393,count:2,creatures:0,tapped:true,attachment:false},
  {width:852,height:393,count:2,creatures:0,tapped:false,attachment:true},
  {width:852,height:393,count:1,creatures:1,tapped:false,attachment:false},
  {width:852,height:393,count:3,creatures:1,tapped:true,attachment:false},
  {width:852,height:393,count:4,creatures:1,tapped:false,attachment:false},
  {width:852,height:393,count:2,creatures:1,tapped:false,attachment:true},
  {width:568,height:320,count:2,creatures:1,tapped:true,attachment:false},
  {width:393,height:852,count:2,creatures:1,tapped:false,attachment:false},
]){
  test(`adaptive support ${width}x${height} ${count} cards ${creatures} creatures tapped=${tapped} attachment=${attachment}`,async({page})=>{
    await page.setViewportSize({width,height});
    await openSave(page,JSON.stringify(sparseSupportBoard(count,creatures,tapped,attachment)),"auto",{
      battlefieldCardDisplay:"art_crop",collapseLands:"off",collapseSupport:"off",commandZoneDisplay:"compact",tapRotation:"classic"
    });
    await page.waitForTimeout(1000);
    const support=page.locator(ownSupport), land=page.locator(ownLand), row=support.locator('[data-battlefield-row="support"]');
    const cards=row.locator([103,...Array.from({length:count-1},(_,i)=>201+i)].map(id=>`[data-permanent-card="${id}"]`).join(","));
    await expect(row).toBeVisible();
    await expect(cards).toHaveCount(count);
    const faceWidth=await cards.first().evaluate(el=>parseFloat(getComputedStyle(el).width));
    const landWidth=await land.evaluate(el=>parseFloat(getComputedStyle(el).width));
    console.log("SPARSE SUPPORT FIT",JSON.stringify({width,height,count,creatures,tapped,attachment,faceWidth,landWidth,cell:await support.boundingBox()}));
    if(width===852&&count===2&&creatures===1&&!attachment)
      expect(faceWidth/landWidth,"SPARSE_SUPPORT_MUST_GROW").toBeGreaterThan(1.08);
    if(width===852&&count===2&&creatures===0&&!attachment)
      expect(faceWidth/landWidth,"EMPTY_SUPPORT_MUST_GROW").toBeGreaterThan(1.08);
    if(width>=height&&(count===4||attachment))
      expect(faceWidth/landWidth,"crowded and attachment fallback").toBeLessThanOrEqual(1.02);
    const ordinaryGeometry=()=>page.evaluate(()=>{
      const selectors=["[data-testid=player-area-0] [data-flex-zone=lands-col] [data-permanent-card]","[data-testid=player-area-0] [data-debug-label=Creatures] [data-permanent-card]","[data-testid=player-area-1] [data-permanent-card]","[data-hand-card]","[data-stable-phone-rail]"];
      return selectors.flatMap(s=>Array.from(document.querySelectorAll(s)).map(el=>{
        const r=el.getBoundingClientRect();return [s,el.getAttribute("data-permanent-card"),Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)];
      }));
    });
    if(width>height&&count<=3&&!attachment){
      // Compare exactly the same rendered scene at the former face scale.
      // This is only a CSS control in the test: no game/state changes.
      const before=await ordinaryGeometry();
      const baseline=await page.addStyleTag({content:`${ownSupport}{--art-crop-w:calc(var(--art-crop-base)*var(--card-size-scale)*0.42)!important;--art-crop-h:calc(var(--art-crop-base)*var(--card-size-scale)*0.42*0.85)!important${creatures===0?";margin-top:0!important;margin-bottom:0!important;padding-block:2px!important":""}}`});
      await page.waitForTimeout(350);
      expect(await ordinaryGeometry(),"support size must not reflow lands, creatures, enemy, hand or rail").toEqual(before);
      await baseline.evaluate(el=>el.parentNode?.removeChild(el));
      await page.waitForTimeout(350);
    }
    for(const card of await cards.all()){
      await card.scrollIntoViewIfNeeded();
      await expect.poll(()=>card.evaluate(el=>{
        const r=el.getBoundingClientRect(),c=el.closest('[data-flex-zone="support-col"]')!.getBoundingClientRect();
        return r.top>=c.top-2&&r.bottom<=c.bottom+2&&r.left>=c.left-2&&r.right<=c.right+2&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }),{message:"support face fully reachable, including tilted cards"}).toBe(true);
      await card.tap({trial:true});
      if(width>height&&creatures===0&&!attachment) {
        expect(await card.evaluate(el=>{
          const r=el.getBoundingClientRect(),own=el.closest("[data-play-surface]")!.getBoundingClientRect();
          const overlaps=(a:DOMRect,b:DOMRect)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
          const obstacles=document.querySelectorAll('[data-testid="player-area-1"] [data-permanent-card],[data-hand-card],[data-player-hud],[data-stable-phone-rail] button,[data-testid=action-column]');
          return r.top>=own.top-1&&r.bottom<=own.bottom+1&&Array.from(obstacles).every(b=>!overlaps(r,b.getBoundingClientRect()));
        }),"enlarged empty-lane support stays inside own seat, clear of other cards and controls").toBe(true);
      }
    }
    if(attachment){
      const badge=support.getByRole("button",{name:/view Brotherhood Regalia.s attached card/i});
      await expect(badge).toBeVisible();
      await badge.tap({trial:true});
    }
    await page.screenshot({path:`test-results/sparse-support-${width}-${count}-${creatures}-${tapped}-${attachment}.png`});
    if(width===852&&count===2&&creatures===0&&!tapped&&!attachment){
      await page.setViewportSize({width:393,height:852});
      await expect.poll(()=>support.evaluate(el=>[getComputedStyle(el).marginTop,getComputedStyle(el).marginBottom])).toEqual(["0px","0px"]);
      await expect(cards).toHaveCount(2);
      await page.setViewportSize({width:852,height:393});
      await expect.poll(async()=>await cards.first().evaluate(el=>parseFloat(getComputedStyle(el).width))/await land.evaluate(el=>parseFloat(getComputedStyle(el).width))).toBeGreaterThan(1.08);
    }
  });
}

test("restored automation notice stays visible but does not intercept the narrow support launcher", async ({page})=>{
  await page.setViewportSize({width:568,height:320});
  await openSave(page,JSON.stringify(crowdedSupportState()),"auto",{
    battlefieldCardDisplay:"art_crop",collapseLands:"off",collapseSupport:"auto",commandZoneDisplay:"inline"
  },database,false);
  const notice=page.locator('section[aria-live="polite"]').filter({has:page.getByRole("button",{name:"Dismiss",exact:true})});
  const support=page.locator('[data-testid=player-area-0] [data-flex-zone=support-col]');
  const launcher=support.locator('[data-zone-summary] button[data-grouped-ids]');
  await expect(notice).toBeVisible();
  await expect(launcher).toBeVisible();
  // Deliberately leave the authentic restore notice mounted. Verify that it
  // really covers the tested point, rather than passing after it disappears.
  const captured={value:{covered:false,hit:false,dismissHit:false}};
  await expect.poll(async()=>{
    captured.value=await launcher.evaluate(el=>{
      const r=el.getBoundingClientRect();
      const n=Array.from(document.querySelectorAll('section[aria-live="polite"]')).find(section=>Array.from(section.querySelectorAll("button")).some(b=>b.textContent?.trim()==="Dismiss"));
      if(!n)return {covered:false,hit:false,dismissHit:false};
      const b=n.getBoundingClientRect(), close=n.querySelector("button")!;
      const d=close.getBoundingClientRect();
      const x=r.x+r.width/2,y=r.y+r.height/2;
      return {covered:x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom,
        hit:el.contains(document.elementFromPoint(x,y)),
        dismissHit:close.contains(document.elementFromPoint(d.x+d.width/2,d.y+d.height/2))};
    });
    // Only wait for the real notice's entering animation to reach the point.
    // Never poll for a successful pointer hit or for the notice to disappear.
    return captured.value.covered;
  },{message:"real restoration notice deliberately covers the support launcher"}).toBe(true);
  expect(captured.value.hit,"RESTORE_NOTICE_MUST_PASS_POINTER").toBe(true);
  expect(captured.value.dismissHit,"intentional Dismiss control still receives taps").toBe(true);
  await launcher.tap();
  const drawer=page.getByRole("dialog");
  await expect(drawer).toBeVisible();
  await drawer.getByRole("button",{name:"Close",exact:true}).tap();
  await expect(drawer).toHaveCount(0);
  // The one-shot notice may legitimately clear on a later engine update.
  // Its Dismiss hit was measured while it actually covered the launcher;
  // the focused-button click/keyboard contract is covered by the unit gate.
});

test("restored automation Dismiss receives a real tap while the board stays live",async({page})=>{
  await page.setViewportSize({width:568,height:320});
  await openSave(page,JSON.stringify(sceneState("board",2)),"auto",{},database,false);
  const notice=page.locator('section[aria-live="polite"]').filter({has:page.getByRole("button",{name:"Dismiss",exact:true})});
  const dismiss=notice.getByRole("button",{name:"Dismiss",exact:true});
  await expect(dismiss).toBeVisible();
  await dismiss.tap();
  await expect(notice).toHaveCount(0);
  await expect(page.locator('[data-testid=player-area-0]')).toBeVisible();
});
