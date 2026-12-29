/// <reference lib="dom" />
import { devices, expect, test } from "@playwright/test";
import { openSave, sceneState } from "./phoneLayoutState";
test.use({ ...devices["Pixel 7"], viewport:{width:393,height:852}, serviceWorkers:"block" });
for (const {width,height,dense} of [
  {width:393,height:852,dense:false},
  {width:360,height:780,dense:false},
  {width:393,height:852,dense:true},
]) {
  test(`portrait ${width}x${height} ${dense ? "dense" : "sparse"} support stays accessible above the controls`, async ({page}) => {
    await page.setViewportSize({width,height});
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
    state.battlefield = battlefield.filter(id => objects[id].controller===0 ? id===100||id===102||id===103||id===200 : true);
    if(dense) for (let i=0;i<8;i++) {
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
    state.active_player=2;
    state.phase="EndCombat";
    await openSave(page, JSON.stringify(state),"auto",{battlefieldCardDisplay:"art_crop",collapseLands:"off",collapseSupport:"off",commandZoneDisplay:"inline"});
    await page.waitForTimeout(1500);
    const support = page.locator("[data-testid=player-area-0] [data-flex-zone=support-col]");
    const cards = support.locator("[data-permanent-card]");
    await expect(cards).toHaveCount(dense?10:2);
    const own=page.locator("[data-testid=player-area-0]");
    await expect(own.locator("[data-command-dock]")).toBeVisible();
    await expect(own).toHaveAttribute("data-viewer-empty-creature-lane", "");
    const lands=own.locator("[data-flex-zone=lands-col] [data-permanent-card]");
    await expect(lands).toHaveCount(2);
    for(const land of await lands.all()) {
      const hit=await land.evaluate(el => {
        const r=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      });
      expect(hit,"tapped land remains reachable").toBe(true);
    }
    await expect(page.locator("[data-hand-card]")).toHaveCount(4);
    const lane=await support.boundingBox(), board=await own.boundingBox();
    const footer=await page.locator("[data-phone-footer]").boundingBox();
    expect(lane!.y+lane!.height).toBeLessThanOrEqual(footer!.y);
    expect(lane!.y).toBeGreaterThanOrEqual(board!.y);
    if(dense) expect(await support.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
    for (const card of await cards.all()) {
      if(dense) await card.scrollIntoViewIfNeeded();
      const clipped = await card.evaluate(el => {
        const r=el.getBoundingClientRect();
        const cell=el.closest("[data-flex-zone=support-col]")!.getBoundingClientRect();
        return r.top<cell.top-1||r.bottom>cell.bottom+1||r.left<cell.left-1||r.right>cell.right+1;
      });
      expect(clipped,"all support card faces inside visible support lane").toBe(false);
      const hit=await card.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return [r.top+3,r.top+r.height/2,r.bottom-3].every(y=>el.contains(document.elementFromPoint(r.left+r.width/2,y)));
      });
      expect(hit,"card face is unobscured and tappable").toBe(true);
      await card.tap({trial:true});
    }
  });
}
