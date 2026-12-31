/// <reference lib="dom" />
import { devices, expect, test } from "@playwright/test";
import { openSave, sceneState, savedGame } from "./phoneLayoutState";
test.use({...devices["Pixel 7"],viewport:{width:568,height:320},serviceWorkers:"block"});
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

type ReviewWindow = Window & {
  __commanderSupportReviewShow:()=>void;
  __commanderSupportReviewNoticeActive:()=>boolean;
};
test("authentic restored status notice overlaps the live launcher without intercepting; Dismiss works",async({page})=>{
  await openSave(page,JSON.stringify(crowdedSupportState()),"auto",{battlefieldCardDisplay:"art_crop",collapseLands:"off",collapseSupport:"auto",commandZoneDisplay:"inline"});
  const before=(await savedGame(page)).battlefield;
  const launcher=page.locator('[data-testid=player-area-0] [data-flex-zone=support-col] [data-zone-summary] button[data-grouped-ids]');
  const notice=page.locator('section[aria-live="polite"]').filter({has:page.getByRole("button",{name:"Dismiss",exact:true})});
  await expect(launcher).toBeVisible();
  // Review-only exposure sets the real UI store presentation after the board
  // has opened; no engine state or actual game data is modified.
  await page.evaluate(()=>(window as unknown as ReviewWindow).__commanderSupportReviewShow());
  await expect(notice).toBeVisible();
  const measured=await launcher.evaluate(el=>{
    const r=el.getBoundingClientRect(),n=Array.from(document.querySelectorAll<HTMLElement>('section[aria-live="polite"]')).find(s=>Array.from(s.querySelectorAll("button")).some(b=>b.textContent?.trim()==="Dismiss"))!;
    // Deliberately align the notice body over the real point that the production
    // failure observed. Freeze the review-only animation, not pointer behavior.
    n.style.setProperty("transform","none","important");
    n.style.setProperty("position","fixed","important");
    n.style.setProperty("margin","0","important");
    n.style.setProperty("left","60px","important");
    n.style.setProperty("width","448px","important");
    const x=r.x+r.width/2,y=r.y+r.height/2;
    n.style.setProperty("top",`${y-n.getBoundingClientRect().height+7}px`,"important");
    const b=n.getBoundingClientRect(),hit=document.elementFromPoint(x,y);
    return {x,y,covered:x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom,
      hit:el.contains(hit),hitClass:hit?.getAttribute("class"),noticePointer:getComputedStyle(n).pointerEvents,
      notice:{x:b.x,y:b.y,w:b.width,h:b.height}};
  });
  console.log("REVIEW_NOTICE_OVERLAP",JSON.stringify(measured));
  expect(measured.covered,"actual restored notice deliberately overlaps target point").toBe(true);
  expect(measured.hit,"RESTORE_NOTICE_MUST_PASS_POINTER").toBe(true);
  await page.touchscreen.tap(measured.x,measured.y);
  const drawer=page.getByRole("dialog");
  await expect(drawer).toBeVisible();
  await drawer.getByRole("button",{name:"Close",exact:true}).tap();
  await expect(drawer).toHaveCount(0);
  expect((await savedGame(page)).battlefield).toEqual(before);
  // Fresh, explicit presentation in the same stable board proves the real
  // Dismiss control, independent of a prior restore's transient lifetime.
  await page.evaluate(()=>(window as unknown as ReviewWindow).__commanderSupportReviewShow());
  await expect(notice).toBeVisible();
  const dismiss=notice.getByRole("button",{name:"Dismiss",exact:true});
  const d=await dismiss.evaluate(el=>{
    const n=el.closest("section")!;
    n.style.setProperty("transform","none","important");
    const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    return {x,y,hit:el.contains(document.elementFromPoint(x,y))};
  });
  expect(d.hit,"intentional Dismiss control still receives taps").toBe(true);
  expect(await page.evaluate(()=>(window as unknown as ReviewWindow).__commanderSupportReviewNoticeActive())).toBe(true);
  await page.touchscreen.tap(d.x,d.y);
  await expect.poll(()=>page.evaluate(()=>(window as unknown as ReviewWindow).__commanderSupportReviewNoticeActive())).toBe(false);
  await expect(notice).toHaveCount(0);
  expect((await savedGame(page)).battlefield).toEqual(before);
});
