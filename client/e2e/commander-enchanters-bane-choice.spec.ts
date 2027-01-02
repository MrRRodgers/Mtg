/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { devices, expect, test } from "@playwright/test";
import { openSave, savedGame } from "./phoneLayoutState";
import { expectReach44 } from "./hitTargetReach";

const save = gunzipSync(readFileSync(new URL("./fixtures/enchantersBaneChoiceSave.json.gz", import.meta.url))).toString("utf8");
const cards=JSON.parse(readFileSync(new URL("./fixtures/enchantersBaneChoiceCards.json",import.meta.url),"utf8"));
test.use({ ...devices["Pixel 7"], serviceWorkers: "block" });

for (const {width,height,accept} of [
  {width:852,height:393,accept:true},
  {width:393,height:852,accept:false},
]) {
  test(`Enchanter's Bane names its consequences and restores the choice at ${width}×${height}`, async ({page}) => {
    await page.setViewportSize({width,height});
    await page.route("**/audio/**", route => route.abort());
    await openSave(page,save,"auto",{},cards);
    const dialog=page.getByRole("dialog",{name:"Enchanter's Bane - Optional Effect"});
    const sacrifice=dialog.getByRole("button",{name:"Sacrifice enchantment",exact:true});
    const damage=dialog.getByRole("button",{name:"Take damage",exact:true});
    await expect(dialog).toBeVisible();
    await expect.poll(async()=>(await savedGame(page)).waiting_for.type).toBe("OptionalEffectChoice");
    await page.reload();
    await expect(dialog).toBeVisible({timeout:90000});
    await expect(sacrifice).toBeVisible();
    await expect(damage).toBeVisible();
    await expect(dialog.getByRole("button",{name:/^(Yes|No)$/})).toHaveCount(0);
    const before=await savedGame(page);
    expect(before.players[0].life).toBe(40);
    expect(before.objects[401].zone).toBe("Battlefield");
    for (const button of [sacrifice, damage]) {
      await button.scrollIntoViewIfNeeded();
      await expectReach44(button);
      expect(await button.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      })).toBe(true);
    }
    await (accept?sacrifice:damage).tap();
    await expect(dialog).not.toBeVisible();
    await expect.poll(async()=>{
      const game=await savedGame(page);
      return {life:game.players[0].life,zone:game.objects[401].zone};
    }).toEqual({life:accept?40:38,zone:accept?"Graveyard":"Battlefield"});
  });
}
