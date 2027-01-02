/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import { openSave, sceneState, savedGame } from "./phoneLayoutState";
test.use({...devices["Pixel 7"],viewport:{width:852,height:393},serviceWorkers:"block"});
function combatBoard(seats=2){
  const state=sceneState("attackers",seats);
  const objects=state.objects as Record<number,Record<string,unknown>>;
  const battlefield=state.battlefield as number[];
  const copy=(source:number,id:number,name:string,overrides:Record<string,unknown>={})=>{
    objects[id]={...objects[source],id,card_id:id,name,base_name:name,...overrides};battlefield.push(id);
  };
  for(const [i,name] of ["Rootbound Crag","Mountain","Island","Sheltered Thicket","Rockfall Vale","Command Tower","Cinder Glade"].entries()){
    if(i<3)Object.assign(objects[100+i],{name,base_name:name,tapped:true});
    else copy(100+(i%3),200+i,name,{tapped:true});
  }
  for(const [i,name] of ["Harbinger of the Hunt","Dragon Token","Thunderbreak Regent","Gadrak, the Crown-Scourge","Ureni of the Unwritten","Atarka, World Render"].entries())
    Object.assign(objects[104+i],{name,base_name:name,tapped:i>=3});
  for(const [i,name] of ["Arcane Signet","Temur Ascendancy","Dragon Tempest","Reflections of Littjara"].entries()){
    const enchantmentType={supertypes:[],core_types:["Enchantment"],subtypes:[]};
    if(i===0)Object.assign(objects[103],{name,base_name:name});
    else copy(103,220+i,name,{card_types:enchantmentType,base_card_types:enchantmentType});
  }
  for(const [i,name] of ["Terastodon","Elder Deep-Fiend","Solemn Simulacrum","Mulldrifter","Y'shtola, Night's Blessed"].entries())
    Object.assign(objects[114+i],{name,base_name:name,tapped:false});
  copy(110,230,"Sunken Hollow",{owner:1,controller:1,tapped:true});
  copy(111,231,"Glacial Fortress",{owner:1,controller:1,tapped:true});
  copy(112,232,"Arcane Sanctum",{owner:1,controller:1,tapped:true});
  for(const id of [110,111,112])objects[id].tapped=true;
  for(const [i,name] of ["Thought Vessel","Tome of Legends","Authority of the Consuls","Bastion of Remembrance"].entries()){
    if(i===0)Object.assign(objects[113],{name,base_name:name,tapped:true});
    else copy(113,240+i,name,{owner:1,controller:1,tapped:i===1});
  }
  objects[114].tapped=true;
  objects[115].tapped=true;
  state.battlefield=battlefield.filter(id=>id!==119&&objects[id].controller!==2);
  const gadrak=JSON.parse(readFileSync(new URL("../../crates/engine/tests/fixtures/integration_cards/g.jsonl",import.meta.url),"utf8").split("\n").find(line=>line.startsWith('{"key":"gadrak, the crown-scourge",'))!).card;
  objects[107].static_definitions=gadrak.static_abilities;
  objects[107].base_static_definitions=gadrak.static_abilities;
  state.format_config={...(state.format_config as object),format:"Commander",uses_commander:true,command_zone:true,commander_damage_threshold:21,deck_size:{type:"Exactly",data:100},default_deck_copy_limit:{type:"UpTo",data:1},sideboard_policy:{type:"Forbidden"},singleton:true,max_players:6,min_players:2};
  const leaders=[{id:980,source:105,owner:0},{id:981,source:116,owner:1}];
  for(const {id,source,owner} of leaders)objects[id]={...objects[source],id,card_id:id,owner,controller:owner,zone:"Command",is_commander:true};
  state.command_zone=leaders.map(x=>x.id);
  state.waiting_for={type:"DeclareAttackers",data:{player:0,valid_attacker_ids:[104,105,106],valid_attack_targets:[{type:"Player",data:1}],attacker_constraints:{107:{kind:"CantAttack",sources:[107]}}}};
  const players=state.players as {life:number;hand:number[];library:number[]}[];
  players[0].life=19;players[1].life=52;
  if(seats===3){players[2].life=0;Object.assign(players[2],{is_eliminated:true});}
  objects[990]={...objects[900],id:990,card_id:990};players[0].hand.push(990);
  return state;
}
type Box={x:number;y:number;width:number;height:number};
const overlap=(a:Box,b:Box)=>Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>1 &&
  Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>1;
async function reachable(card:Locator, lane:Locator) {
  await card.scrollIntoViewIfNeeded();
  // The browser scrolls the unrotated box into view; a tilted face can
  // still hang over the edge. Swipe the horizontal lane a little farther
  // toward the painted center, just as a player can on a phone.
  const painted=(await card.boundingBox())!, viewport=(await lane.boundingBox())!;
  if(painted.x<viewport.x||painted.x+painted.width>viewport.x+viewport.width){
    await lane.evaluate((el,delta)=>{el.scrollLeft+=delta;},painted.x+painted.width/2-viewport.x-viewport.width/2);
  }
  const r=(await card.boundingBox())!, c=(await lane.boundingBox())!;
  expect(r.y).toBeGreaterThanOrEqual(c.y-2);
  expect(r.y+r.height).toBeLessThanOrEqual(c.y+c.height+2);
  expect(r.x).toBeGreaterThanOrEqual(c.x-2);
  expect(r.x+r.width,`card ${await card.getAttribute("data-permanent-card")} fits horizontal scroll cell ${JSON.stringify(c)}`).toBeLessThanOrEqual(c.x+c.width+2);
  expect(await card.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));})).toBe(true);
  await card.tap({trial:true});
}
async function settledCornerButton(page:Page,target:Locator) {
  await expect(target).toBeVisible();
  await page.waitForFunction(element=>{
    const fading=(el:Element)=>(el.getAnimations?.()??[]).some(animation=>animation.playState==="running" &&
      (animation.effect as KeyframeEffect|null)?.getKeyframes?.().some(frame=>"opacity" in frame));
    const button=element as HTMLElement;
    if([button,...Array.from(button.querySelectorAll("[data-corner-label]"))].some(fading))return false;
    return Array.from(document.querySelectorAll(".corner-action-fading > *")).every(picture=>Number(getComputedStyle(picture).opacity)===0);
  },await target.elementHandle(),{timeout:10_000});
}
async function sampleStable(page:Page) {
  const samples=await page.evaluate(async()=>{
    const selectors=["[data-testid=player-area-0] [data-permanent-card]","[data-testid=player-area-1] [data-permanent-card]","[data-hand-card]","[data-testid=action-column]","[data-attack-requirement-badge]"];
    const snapshot=()=>selectors.flatMap(s=>Array.from(document.querySelectorAll(s)).map(el=>{
      const r=el.getBoundingClientRect();
      return [s,el.getAttribute("data-permanent-card"),Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)];
    }));
    const results=[];
    for(let i=0;i<36;i++){
      await new Promise(r=>setTimeout(r,40));
      results.push(JSON.stringify(snapshot()));
    }
    return results;
  });
  expect(new Set(samples).size,"unchanged combat board and hand must not oscillate").toBe(1);
}

for(const {width,height,collapseLands} of [
  {width:852,height:393,collapseLands:"off"},
  {width:568,height:320,collapseLands:"off"},
  {width:852,height:393,collapseLands:"auto"},
  {width:568,height:320,collapseLands:"on"},
]){
  test(`combat layout ${width}x${height} lands ${collapseLands}`,async({page})=>{
    await page.setViewportSize({width,height});
    await openSave(page,JSON.stringify(combatBoard()),"auto",{
      animationSpeedMultiplier:1,battlefieldCardDisplay:"art_crop",collapseLands,collapseSupport:"off",commandZoneDisplay:"compact"
    });
    await page.emulateMedia({reducedMotion:"no-preference"});
    await page.waitForTimeout(2000);
    const own=page.locator("[data-testid=player-area-0]"), enemy=page.locator("[data-testid=player-area-1]");
    const ownLane=own.locator("[data-debug-label=Creatures]"), enemyLane=enemy.locator("[data-creature-row]");
    const ownCards=ownLane.locator("[data-permanent-card]"), enemyCards=enemyLane.locator("[data-permanent-card]");
    await expect(ownCards).toHaveCount(6);
    await expect(enemyCards).toHaveCount(5);
    await expect(enemyLane.locator("[data-creature-pile-launcher]")).toHaveCount(0);
    const board=(await own.boundingBox())!, ownBox=(await ownLane.boundingBox())!;
    const land=own.locator("[data-flex-zone=lands-col]"), support=own.locator("[data-flex-zone=support-col]");
    const landBox=(await land.boundingBox())!;
    expect(landBox.width).toBeLessThanOrEqual(board.width*.25);
    expect(ownBox.height).toBeGreaterThanOrEqual(board.height*.75);
    expect((await ownCards.first().boundingBox())!.height).toBeGreaterThanOrEqual(width>=800?49:25);
    // The screen must still show all five opposing faces in the combat row,
    // not a button-only pile or a fifth card painted into our lane.
    const enemyBox=(await enemyLane.boundingBox())!;
    for(const card of await enemyCards.all()){
      const box=(await card.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(enemyBox.y-2);
      expect(box.y+box.height).toBeLessThanOrEqual(enemyBox.y+enemyBox.height+2);
      expect(await card.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));})).toBe(true);
    }
    const enemyHud=(await enemy.locator("[data-player-hud]").boundingBox())!;
    expect(enemyHud.x).toBeGreaterThanOrEqual(0);
    expect(enemyHud.x+enemyHud.width).toBeLessThanOrEqual(width);
    for(const card of await enemyCards.all())expect(overlap(enemyHud,(await card.boundingBox())!),"enemy label must not cover card faces").toBe(false);
    const badge=page.locator("[data-attack-requirement-badge]").filter({hasText:"Can't attack"});
    await expect(badge).toBeVisible();
    const badgeBox=(await badge.boundingBox())!;
    for(const card of [...await enemyCards.all(),...await ownCards.all()])expect(overlap(badgeBox,(await card.boundingBox())!),"constraint badge must not cover cards").toBe(false);
    const none=page.getByRole("button",{name:"Attack with None",exact:true}), all=page.getByRole("button",{name:"Attack with All",exact:true});
    await expect(none).toBeVisible();await expect(all).toBeVisible();
    const noneBox=(await none.boundingBox())!, allBox=(await all.boundingBox())!;
    expect(noneBox.height).toBeGreaterThanOrEqual(43);expect(allBox.height).toBeGreaterThanOrEqual(43);
    expect(Math.abs(noneBox.y-allBox.y)).toBeLessThanOrEqual(2);
    expect(noneBox.x+noneBox.width).toBeLessThanOrEqual(allBox.x+1);
    await expect(page.locator("[data-hand-card]")).toHaveCount(8);
    const handBoxes=await page.locator("[data-hand-card]").evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};}));
    expect(Math.abs((Math.min(...handBoxes.map(b=>b.x))+Math.max(...handBoxes.map(b=>b.x+b.width)))/2-width/2)).toBeLessThanOrEqual(3);
    for(const box of handBoxes){expect(overlap(box,noneBox)).toBe(false);expect(overlap(box,allBox)).toBe(false);}
    await sampleStable(page);
    const before=(await savedGame(page)).battlefield;
    if(collapseLands==="off"){
      const lands=land.locator("[data-permanent-card]");
      await expect(lands).toHaveCount(7);
      expect(await land.evaluate(el=>el.scrollWidth>el.clientWidth+1)).toBe(true);
      for(const card of await lands.all())await reachable(card,land);
      await land.evaluate(el=>{el.scrollLeft=0;});
    }else{
      const summary=land.locator("[data-zone-summary]"), menu=summary.locator("select"), drawerButton=summary.locator("button[data-grouped-ids]");
      await expect(menu).toHaveValue(collapseLands);
      await expect(drawerButton).toBeVisible();
      expect(await land.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      await drawerButton.tap();
      const drawer=page.getByRole("dialog"), cards=drawer.locator("[data-permanent-card]");
      await expect(cards).toHaveCount(7);
      for(const card of await cards.all()){
        await card.scrollIntoViewIfNeeded();
        expect(await card.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));})).toBe(true);
      }
      await drawer.getByRole("button",{name:"Close",exact:true}).tap();
      await expect(drawer).not.toBeVisible();
    }
    const supports=support.locator("[data-permanent-card]");
    await expect(supports).toHaveCount(4);
    for(const card of await supports.all())await reachable(card,support);
    const enemySupport=enemy.locator("[data-debug-label=Support]");
    await expect(enemySupport.locator("[data-permanent-card]")).toHaveCount(4);
    for(const card of await enemySupport.locator("[data-permanent-card]").all())await reachable(card,enemySupport);
    for(const card of await ownCards.all())await reachable(card,ownLane);
    for(const card of await enemyCards.all())await reachable(card,enemyLane);
    // Actual attacker staging retains the engine's legal set, and Confirm
    // stays away from the old Attack All touch location.
    await ownLane.locator('[data-permanent-card="104"]').tap();
    await expect(page.getByRole("button",{name:"Confirm Attackers (1)",exact:true})).toBeVisible();
    const clear=page.getByRole("button",{name:"Clear Attackers",exact:true});
    await settledCornerButton(page,clear);
    await clear.tap();
    await settledCornerButton(page,all);
    // Clear and Attack All intentionally occupy the same secondary slot.
    // Wait beyond the platform double-click window as well as the crossfade
    // so this is a new deliberate touch, not a guarded second click.
    await page.waitForTimeout(750);
    await all.tap();
    const confirm=page.getByRole("button",{name:"Confirm Attackers (3)",exact:true});
    await expect(confirm).toBeVisible();
    expect(overlap((await confirm.boundingBox())!,allBox)).toBe(false);
    expect((await savedGame(page)).battlefield).toEqual(before);
  });
}

test("landscape blocker draft selects real visible enemy creatures without advancing the match",async({page})=>{
  await page.setViewportSize({width:852,height:393});
  const state=combatBoard();
  const blockers=sceneState("blockers",2);
  const attackerIds=[114,115];
  state.phase="DeclareBlockers";
  state.active_player=1;
  state.priority_player=0;
  state.combat={...(blockers.combat as object),attackers:attackerIds.map(id=>({
    object_id:id,defending_player:0,attack_target:{type:"Player",data:0},band_id:null,
  }))};
  state.waiting_for={type:"DeclareBlockers",data:{player:0,valid_blocker_ids:[104,105,106],
    valid_block_targets:{104:attackerIds,105:attackerIds,106:attackerIds},
    block_capacities:{104:1,105:1,106:1},block_draft_rooms:{104:[1],105:[1],106:[1]}}};
  await openSave(page,JSON.stringify(state),"auto",{battlefieldCardDisplay:"art_crop",collapseLands:"off",collapseSupport:"off"});
  await page.waitForTimeout(1500);
  const before=(await savedGame(page)).battlefield;
  const own=page.locator("[data-testid=player-area-0] [data-debug-label=Creatures]");
  const enemy=page.locator("[data-testid=player-area-1] [data-creature-row]");
  await expect(own.locator("[data-permanent-card]")).toHaveCount(6);
  await expect(enemy.locator("[data-permanent-card]")).toHaveCount(5);
  await own.locator('[data-permanent-card="104"]').tap();
  await enemy.locator('[data-permanent-card="114"]').tap();
  const confirm=page.getByRole("button",{name:"Confirm Blockers (1)",exact:true});
  const clear=page.getByRole("button",{name:"Reset Blocks",exact:true});
  await expect(confirm).toBeVisible();
  await expect(clear).toBeVisible();
  const a=(await confirm.boundingBox())!,b=(await clear.boundingBox())!;
  expect(Math.abs(a.y-b.y)).toBeLessThanOrEqual(2);
  expect(a.x+a.width).toBeLessThanOrEqual(b.x+1);
  await settledCornerButton(page,clear);
  await clear.tap();
  await expect(confirm).not.toBeVisible();
  expect((await savedGame(page)).battlefield).toEqual(before);
});


test("three-seat Commander with one surviving opponent retains six own/five enemy creatures",async({page})=>{
  await page.setViewportSize({width:852,height:393});
  await openSave(page,JSON.stringify(combatBoard(3)),"auto",{battlefieldCardDisplay:"art_crop",collapseLands:"off",collapseSupport:"off",commandZoneDisplay:"compact"});
  await page.waitForTimeout(1500);
  const own=page.locator("[data-testid=player-area-0] [data-debug-label=Creatures]");
  const enemy=page.locator("[data-testid=player-area-1] [data-creature-row]");
  await expect(own.locator("[data-permanent-card]")).toHaveCount(6);
  await expect(enemy.locator("[data-permanent-card]")).toHaveCount(5);
  const area=(await enemy.boundingBox())!;
  for(const card of await enemy.locator("[data-permanent-card]").all()){
    const b=(await card.boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(area.y-2);
    expect(b.y+b.height).toBeLessThanOrEqual(area.y+area.height+2);
    expect(await card.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));})).toBe(true);
  }
  await sampleStable(page);
});

// Regression: the phone's tapped-creature clearance used to depend on the
// mounted cards. The short row would drop its clearance when it collapsed,
// find room for the cards again, then lose the room when the cards mounted.
test("three opposing creatures keep tap clearance and a stable drawer across short lane sizes", async ({page}) => {
  await page.setViewportSize({width:780,height:360});
  const state=combatBoard(3);
  const objects=state.objects as Record<number,Record<string,unknown>>;
  const removed=new Set([107,108,109,117,118,119]);
  state.battlefield=(state.battlefield as number[]).filter(id=>!removed.has(id));
  state.waiting_for={type:"DeclareAttackers",data:{player:0,valid_attacker_ids:[104,105,106],valid_attack_targets:[{type:"Player",data:1}]}};
  for(const [id,name,power,toughness,tapped] of [
    [104,"Gleeful Arsonist",1,2,false],[105,"Valgavoth, Harrower of Souls",6,6,false],[106,"Mayhem Devil",3,3,false],
    [114,"Hypnotic Sprite",2,1,true],[115,"Wizard Token",0,1,true],[116,"Y'shtola, Night's Blessed",2,4,false],
  ] as const) Object.assign(objects[id],{name,base_name:name,power,base_power:power,toughness,base_toughness:toughness,tapped});
  await openSave(page,JSON.stringify(state),"auto",{animationSpeedMultiplier:1,battlefieldCardDisplay:"art_crop",collapseLands:"auto",collapseSupport:"off",commandZoneDisplay:"compact"});
  await page.emulateMedia({reducedMotion:"no-preference"});
  const lane=page.locator('[data-testid="player-area-1"] [data-creature-row]');
  await expect(lane).toBeVisible();
  expect(await lane.evaluate(el=>!!el.closest("[data-opponent-compact-lanes]"))).toBe(true);
  const sample=async(size:number)=>{
    await lane.evaluate((node,h)=>{(node as HTMLElement).style.height=h+"px";},size);
    await page.waitForTimeout(1200);
    const results=await lane.evaluate(async(el)=>{
      const results=[];
      for(let i=0;i<36;i++){
        await new Promise(r=>setTimeout(r,25));
        const cards=Array.from(el.querySelectorAll("[data-permanent-card]"));
        results.push({
          padding:getComputedStyle(el).paddingTop,
          summary:!!el.querySelector("[data-creature-summary-only]"),
          cards:cards.map(c=>c.getAttribute("data-permanent-card")).sort(),
        });
      }
      return results;
    });
    const unique=new Set(results.map(r=>JSON.stringify(r)));
    expect(unique.size,`lane ${size}px repeatedly changed layout: ${JSON.stringify([...unique])}`).toBe(1);
    expect(results[0].padding,`tapped clearance at ${size}px`).toBe("8px");
    return results[0];
  };
  let summarized=false;
  for(const size of [64,48,40,32,24,16]){
    const result=await sample(size);
    if(!result.summary)continue;
    summarized=true;
    const launcher=lane.getByRole("button",{name:/open.*creatures|view all/i}).first();
    await launcher.tap();
    const drawer=page.getByRole("dialog");
    await expect(drawer.locator("[data-permanent-card]")).toHaveCount(3);
    // Grow and shrink the underlying row while the duplicate card views are
    // open. The drawer must remain mounted, stable, and readable.
    for(const h of [80,32,80]){
      await sample(h);
      const cards=await drawer.locator("[data-permanent-card]").evaluateAll(els=>els.map(el=>{
        const r=el.getBoundingClientRect();return {id:el.getAttribute("data-permanent-card"),width:r.width,height:r.height,visible:el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
      }));
      expect(cards).toHaveLength(3);
      expect(cards.every(c=>c.width>40&&c.height>40&&c.visible)).toBe(true);
    }
    await drawer.getByRole("button",{name:"Close",exact:true}).tap();
    await expect(drawer).not.toBeVisible();
    break;
  }
  expect(summarized,"the deliberately short lane must reach the counted fallback").toBe(true);
});
