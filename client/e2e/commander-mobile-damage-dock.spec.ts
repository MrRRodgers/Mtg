/// <reference lib="dom" />
import { devices, expect, test } from "@playwright/test";
import { openSave, sceneState } from "./phoneLayoutState";
import { expectReach44 } from "./hitTargetReach";

test.use({ ...devices["Pixel 7"], serviceWorkers:"block" });

// Public synthetic board shaped like the report: local commander on the
// battlefield, commander damage from Kotori, several right-wing artifacts,
// and all three bottom-left piles present.
function damageBoard() {
  const state=sceneState("board",3);
  const objects=state.objects as Record<number,Record<string,unknown>>;
  const board=state.battlefield as number[];
  state.format_config={...(state.format_config as object), format:"Commander", uses_commander:true,
    command_zone:true, commander_damage_threshold:21, deck_size:{type:"Exactly",data:100},
    default_deck_copy_limit:{type:"UpTo",data:1}, sideboard_policy:{type:"Forbidden"},
    singleton:true, max_players:6, min_players:2};
  Object.assign(objects[104],{name:"Jaws, Relentless Predator",base_name:"Jaws, Relentless Predator",is_commander:true});
  Object.assign(objects[114],{name:"Kotori, Pilot Prodigy",base_name:"Kotori, Pilot Prodigy",is_commander:true});
  state.commander_damage=[{player:0,commander:114,damage:2}];
  const creaturesToRemove=[107,108,109,118,119,128,129];
  state.battlefield=board.filter(id=>!creaturesToRemove.includes(id));
  for(const id of creaturesToRemove) delete objects[id];
  for(const [i,name] of ["Arcane Signet","Blood","Junk","Sol Talisman"].entries()) {
    const id=200+i;
    objects[id]={...objects[103],id,card_id:id,name,base_name:name};
    (state.battlefield as number[]).push(id);
  }
  const players=state.players as { hand:number[]; graveyard:number[] }[];
  const removed=players[0].hand.splice(2);
  for(const [i,id] of removed.entries()){
    if(i===0){ objects[id].zone="Exile";state.exile=[id]; }
    else {objects[id].zone="Graveyard";players[0].graveyard.push(id);}
  }
  return JSON.stringify(state);
}

for(const viewport of [{width:839,height:387},{width:568,height:320},{width:412,height:839}]) {
  test.describe(`commander damage dock ${viewport.width}x${viewport.height}`,()=>{
    test.use({viewport});
    test("the command-damage tile stays clear of artifacts and opens its tally",async({page})=>{
      await page.route("**/audio/**",route=>route.abort());
      await openSave(page,damageBoard(),"auto",{commandZoneDisplay:"compact",collapseSupport:"off",collapseLands:"off"});
      const dock=page.locator('[data-command-dock="player"]');
      await expect(dock).toHaveCount(1);
      const tile=dock.getByRole("button",{name:/command zone/i});
      await expect(tile).toBeVisible();
      const landscape=viewport.width>viewport.height;
      if(landscape){
        await expect(page.locator('[data-flex-zone="playerPiles"] [data-phone-command-home] [data-command-dock="player"]')).toHaveCount(1);
        await expectReach44(tile);
        const geometry=await page.evaluate(()=>{
          const rect=(el:Element)=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};};
          const box=(q:string)=>rect(document.querySelector(q)!);
          return {
            dock:box('[data-phone-command-home] [data-command-dock="player"] > button'),
            footer:box('[data-phone-footer]'), board:box('[data-game-board-column]'),
            piles:["exile","graveyard","library"].map(zone=>box(`[data-${zone}-pile="0"]`)),
            hand:Array.from(document.querySelectorAll("[data-hand-card]")).map(rect),
            rail:box("[data-stable-phone-rail]"),
          };
        });
        const {dock:icon,footer,piles,hand,rail,board}=geometry;
        const overlap=(a:typeof icon,b:typeof icon)=>Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>1
          && Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)>1;
        expect(icon.y).toBeGreaterThanOrEqual(footer.y-1);
        expect(icon.y+icon.h).toBeLessThanOrEqual(footer.y+footer.h+1);
        for(const other of [...piles,...hand,rail]) expect(overlap(icon,other)).toBe(false);
        const left=Math.min(...hand.map(c=>c.x)),right=Math.max(...hand.map(c=>c.x+c.w));
        expect(Math.abs((left+right)/2-(board.x+board.w/2))).toBeLessThanOrEqual(3);
      } else {
        // Portrait retains the existing command dock placement.
        await expect(page.locator("[data-phone-command-home]")).toHaveCount(0);
      }
      await tile.tap();
      const panel=page.locator('[data-command-panel="player"]');
      await expect(panel).toBeVisible();
      const damage=panel.getByTestId("commander-damage-0");
      await expect(damage).toContainText("Kotori");
      await expect(damage).toContainText("2");
      if(landscape){
        await expect.poll(()=>panel.evaluate(el=>{
          const p=el.getBoundingClientRect(),f=document.querySelector("[data-phone-footer]")!.getBoundingClientRect();
          return p.left>=0 && p.right<=innerWidth+1 && p.top>=f.top-1 && p.bottom<=innerHeight+1;
        })).toBe(true);
      }
      await page.keyboard.press("Escape");
      await expect(panel).toHaveCount(0);
      const support=page.locator('[data-testid="player-area-0"] [data-debug-label="Support"] [data-permanent-card]');
      for(const card of await support.all()){
        await card.scrollIntoViewIfNeeded();
        expect(await card.evaluate(el=>{
          const r=el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }),`artifact ${await card.getAttribute("data-permanent-card")} remains tappable`).toBe(true);
      }
      await page.screenshot({path:`test-results/commander-damage-${viewport.width}.png`});
    });
  });
}
