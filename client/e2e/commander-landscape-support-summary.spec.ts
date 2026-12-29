/// <reference lib="dom" />
import { devices, expect, test } from "@playwright/test";
import { openSave, sceneState, savedGame } from "./phoneLayoutState";
test.use({ ...devices["Pixel 7"], viewport:{width:393,height:852}, serviceWorkers:"block" });
for(const {vw,vh,display} of [
  {vw:852,vh:393,display:"compact"},
  {vw:568,vh:320,display:"inline"},
  {vw:568,vh:320,display:"compact"},
  {vw:393,vh:852,display:"inline"},
]) {
  test(`auto support ${vw}x${vh} commander ${display}`, async ({page}) => {
    await page.setViewportSize({width:vw,height:vh});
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
