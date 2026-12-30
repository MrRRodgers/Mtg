/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { devices, expect, test, type Locator } from "@playwright/test";
import { database, openSave, savedGame } from "./phoneLayoutState";
import { expectReach44 } from "./hitTargetReach";
const save = readFileSync(new URL("./fixtures/freeCastWindowSave.json", import.meta.url), "utf8");
const cards = JSON.parse(readFileSync(new URL("./fixtures/freeCastWindowCards.json", import.meta.url), "utf8"));
test.use({ ...devices["Pixel 7"], serviceWorkers:"block" });

async function reachable(button: Locator) {
  await button.scrollIntoViewIfNeeded();
  await expect(button).toBeInViewport({ratio:0.95});
  await expectReach44(button);
  // Prove the peek/dismiss overlay doesn't intercept the actual button center.
  expect(await button.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  })).toBe(true);
}

for(const viewport of [{width:852,height:393},{width:568,height:320},{width:393,height:852}]){
  test(`free-cast options can be previewed without choosing at ${viewport.width}×${viewport.height}`,async({page})=>{
    await page.setViewportSize(viewport);
    await openSave(page,save,"auto",{collapseLands:"off",collapseSupport:"off"},{...database,...cards});
    const dialog=page.getByRole("dialog",{name:"Cast a spell for free"});
    await expect(dialog).toBeVisible();
    // Import first writes the fixture, then WASM restores it with a fresh
    // interaction session and persists that authoritative state. Wait for
    // that save before requiring full equality throughout preview/dismiss.
    const importedSession=JSON.parse(save).state.interaction_session_id as string;
    await expect.poll(async()=>{
      const state=await savedGame(page);
      const {interaction_session_id:session}=state as typeof state & {interaction_session_id?:string};
      return !!session && session!==importedSession;
    }).toBe(true);
    const before=await savedGame(page);
    expect(before.waiting_for.type).toBe("CastOffer");
    expect(before.exile).toEqual([950,960]);
    await expect(dialog.locator("[data-free-cast-preview]")).toHaveCount(2);
    for(const [name,id] of [["Generous Gift",950],["Angelic Sleuth",960]] as const){
      const previewButton=dialog.getByRole("button",{name:`View full card: ${name}`,exact:true});
      const cast=dialog.getByRole("button",{name:new RegExp(`^Cast ${name}`)});
      await expect(previewButton.getByRole("img",{name})).toBeVisible();
      await reachable(previewButton);
      await reachable(cast);
      await previewButton.tap();
      const enlarged=page.locator("[data-card-preview]:not(.pointer-events-none)");
      await expect(enlarged).toBeVisible();
      await expect(enlarged.getByRole("img",{name})).toBeVisible();
      // The deterministic artless fixture must still render the exact card
      // rules, not just a large title; the player can make an informed choice.
      await expect(enlarged.getByText(name==="Generous Gift" ? /Destroy target permanent/ : /Whenever another permanent you control leaves the battlefield/)).toBeVisible();
      expect(await savedGame(page)).toEqual(before);
      await page.touchscreen.tap(3,3);
      await expect(enlarged).not.toBeVisible();
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("[data-free-cast-option]")).toHaveCount(2);
      await expect(dialog.locator(`[data-free-cast-preview="${id}"]`)).toBeVisible();
      expect(await savedGame(page)).toEqual(before);
      // Existing opponent's unrelated private hand card cannot become a preview choice.
      await expect(dialog.getByRole("button",{name:/Lightning Bolt|Hidden Card/})).toHaveCount(0);
    }
    const sleuth=dialog.getByRole("button",{name:/^Cast Angelic Sleuth/});
    await reachable(sleuth);
    await sleuth.tap();
    // Actual rules engine cast has not required mana, and the other legal offer remains.
    await expect(page.getByText("Something went wrong",{exact:true})).toHaveCount(0);
    await expect(dialog.getByRole("button",{name:"View full card: Angelic Sleuth",exact:true})).toHaveCount(0);
    await expect(dialog.getByRole("button",{name:"View full card: Generous Gift",exact:true})).toBeVisible();
    await expect.poll(async()=>{
      const game=await savedGame(page);
      return {exile:game.exile,stack:game.stack.map(entry=>({id:entry.source_id,mana:entry.kind.type==="Spell"?entry.kind.data.actual_mana_spent:null}))};
    }).toEqual({exile:[950],stack:[{id:960,mana:0}]});
    const done=dialog.getByRole("button",{name:/^Done/});
    await reachable(done);
    await done.tap();
    await expect(dialog).not.toBeVisible();
    await expect.poll(async()=>{
      const game=await savedGame(page);
      return {waiting:game.waiting_for.type,exile:game.exile,angel:game.objects[960]?.zone,opponentHand:game.players[1].hand};
    }).toEqual({waiting:"Priority",exile:[950],angel:"Stack",opponentHand:[970]});
  });
}
