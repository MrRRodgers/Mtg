/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { devices, expect, test } from "@playwright/test";
import { database, openSave, savedGame } from "./phoneLayoutState";

test.use({ serviceWorkers: "block" });
const { defaultBrowserType: _browser, ...pixel } = devices["Pixel 7"];
// Real four-player save; debug setup moved both actual commander objects
// to the battlefield without assigning a commander flag to ordinary cards.
const save = gunzipSync(readFileSync(new URL("./fixtures/commanderGoldOutlineSave.json.gz", import.meta.url))).toString("utf8");
const cards = { ...database };
for (const name of ["prodigal sorcerer", "grizzly bears", "lightning bolt", "baral, chief of compliance",
  "rograkh, son of rohgahh", "isamaru, hound of konda", "hope of ghirapur", "wastes", "plains"]) {
  const record = readFileSync(new URL(`../../crates/engine/tests/fixtures/integration_cards/${name[0]}.jsonl`, import.meta.url), "utf8")
    .split("\n").find(line => line.startsWith(`{"key":${JSON.stringify(name)},`));
  if (!record) throw new Error("Missing fixture card: " + name);
  Object.assign(cards, { [name]: JSON.parse(record).card });
}
type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) =>
  Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>1
  && Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>1;

const scenarios = [
  { label:"desktop full", display:"full_card", touch:false, viewport:{width:1440,height:900} },
  { label:"landscape artwork", display:"art_crop", touch:true, viewport:{width:839,height:387} },
  { label:"portrait artwork", display:"art_crop", touch:true, viewport:{width:412,height:839} },
  { label:"landscape full", display:"full_card", touch:true, viewport:{width:839,height:387} },
] as const;
for (const scene of scenarios) {
  test.describe("commander crown: " + scene.label, () => {
    test.use(scene.touch ? { ...pixel, viewport:scene.viewport } : { viewport:scene.viewport, hasTouch:false });
    test("only the actual battlefield commanders have a static gold crown, not a ring", async ({ page }) => {
      test.setTimeout(180_000);
      await page.route("**/audio/**", route => route.abort());
      // Use a deterministic, synthetic face on exactly one full-card commander
      // to exercise the loaded-art branch; the other uses the readable fallback.
      let artData: object = {};
      if (scene.label==="desktop full") {
        const normal="https://cards.scryfall.io/normal/b/a/baf80db7-2ca8-4bfc-b5b6-25ed51878dd7.jpg";
        const oracle="baf80db7-2ca8-4bfc-b5b6-25ed51878dd7";
        const entry={oracle_id:oracle,name:"Baral, Chief of Compliance",face_names:["baral, chief of compliance"],faces:[{normal,small:normal,art_crop:normal}],mana_cost:"{1}{U}",cmc:2,type_line:"Legendary Creature — Human Wizard",colors:["U"],color_identity:["U"],keywords:[]};
        artData={"baral, chief of compliance":entry,[oracle]:entry};
        await page.route("https://cards.scryfall.io/**/b/a/baf80db7-2ca8-4bfc-b5b6-25ed51878dd7.jpg*",route=>route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680" viewBox="0 0 488 680"><rect width="488" height="680" fill="#101827"/><rect x="25" y="75" width="438" height="310" rx="12" fill="#0e7490"/><text x="30" y="45" fill="#fff">Baral</text><text x="425" y="45" fill="#fff">1U</text><text x="425" y="630" fill="#fff">1/3</text></svg>'}));
      }
      await openSave(page, save, "auto", { battlefieldCardDisplay:scene.display, commandZoneDisplay:"compact" }, cards, artData);
      if (scene.label==="desktop full") {
        const image=page.locator('[data-permanent-card="397"] img[alt="Baral, Chief of Compliance"]');
        await expect.poll(()=>image.evaluate((el:HTMLImageElement)=>el.complete&&el.naturalWidth)).toBe(488);
      }
      const state = await savedGame(page);
      for (const id of [397,398]) expect(state.objects[id].is_commander).toBe(true);
      for (const id of [401,402]) expect(state.objects[id].is_commander ?? false).toBe(false);
      expect(state.command_zone).toEqual([399,400]);
      const collapse = page.getByRole("button", { name:"Collapse stack panel" });
      if (await collapse.isVisible()) await collapse.click({ timeout:20_000 });
      for (const id of [397,398]) {
        const card = page.locator(`[data-permanent-card="${id}"]`);
        const mark = card.locator("[data-commander-badge]");
        await expect(mark).toBeVisible();
        await expect(mark).toHaveAccessibleName("Commander");
        const geometry=await mark.evaluate(el => {
          const card=el.closest("[data-permanent-card]")!;
          const bounds=el.getBoundingClientRect(), face=card.getBoundingClientRect(), style=getComputedStyle(el);
          const hit=document.elementFromPoint(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
          return {
            bounds:bounds.toJSON(),face:face.toJSON(),hit:hit?.outerHTML.slice(0,250),
            size:bounds.width>=3&&bounds.height>=3&&bounds.width<=22&&bounds.height<=22,
            contained:bounds.x>=face.x-1&&bounds.y>=face.y-1&&bounds.right<=face.right+1&&bounds.bottom<=face.bottom+1,
            neutral:style.pointerEvents==="none"&&style.boxShadow==="none"&&style.animationName==="none"&&parseFloat(style.borderTopWidth)===0,
            hitCard:!!hit&&card.contains(hit)&&!el.contains(hit),
            notControl:!hit?.closest("button,[role=button]"),
            gold:el.querySelector("svg path")?.getAttribute("fill")==="#fbbf24",
          };
        });
        console.log("CROWN_GEOMETRY", JSON.stringify({scene:scene.label,id,...geometry}));
        expect(geometry.size&&geometry.contained&&geometry.neutral&&geometry.hitCard&&geometry.notControl&&geometry.gold,JSON.stringify(geometry)).toBe(true);
        const pt=card.locator("[data-permanent-pt]");
        if (await pt.count()) expect(overlaps((await mark.boundingBox())!,(await pt.boundingBox())!),"crown cannot cover power/toughness").toBe(false);
        const name=card.locator('[data-card-label="name"]');
        if(await name.count()) expect(overlaps((await mark.boundingBox())!,(await name.first().boundingBox())!),"crown cannot obscure name, either printed or fallback").toBe(false);
        const keywords=card.getByRole("button",{name:/Keywords of/});
        if(await keywords.count()) expect(overlaps((await mark.boundingBox())!,(await keywords.boundingBox())!),"crown cannot cover the keyword inspection control").toBe(false);
      }
      for (const id of [401,402]) await expect(page.locator(`[data-permanent-card="${id}"] [data-commander-badge]`)).toHaveCount(0);
      await expect(page.locator("[data-commander-badge]")).toHaveCount(2);
      await expect(page.locator("[data-commander-outline]")).toHaveCount(0);
      await page.screenshot({path:`test-results/commander-crown-${scene.label.replaceAll(" ","-")}.png`});

      if (scene.label==="landscape artwork") {
        // This exact four-player engine fixture has an untapped Prodigal
        // Sorcerer in a legal priority window during an opponent's combat.
        // Its activated ability offers all four creatures as actual targets.
        const sorcerer=page.locator('[data-permanent-card="401"]');
        await sorcerer.tap();
        await expect(page.locator("[data-targeting-prompt]")).toBeVisible();
        for (const id of [397,398,402]) {
          const tile=page.locator(`[data-permanent-card="${id}"]`);
          await expect(tile.locator("[data-card-affordance-highlight]")).toBeVisible();
        }
        await expect(page.locator('[data-permanent-card="397"] [data-commander-badge]')).toBeVisible();
        // The crown must not intercept an intended target. Select the actual
        // card at its crown's painted center, where the pointer reaches the
        // existing card surface.
        const crown=page.locator('[data-permanent-card="397"] [data-commander-badge]');
        const box=(await crown.boundingBox())!;
        await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
        await expect.poll(async()=>JSON.stringify((await savedGame(page)).stack)).toContain('"Object":397');
      }

      if (scene.label==="portrait artwork" || scene.label==="desktop full") {
        // A different seat's commander remains in its existing command dock.
        // No extra ring or badge is added to command-zone content.
        // Desktop auto-layout displays the three split seat panes
        // simultaneously; only a phone has opponent focus tabs.
        if(scene.touch){
          const tab=page.getByRole("button",{name:"View Isamaru's board",exact:true});
          await expect(tab).toBeVisible();
          await tab.tap();
        }
        const dock=scene.touch
          ? page.locator('[data-command-dock="opponent"]')
          : page.getByTestId("opponent-seat-pane-2").locator('[data-command-dock="opponent"]');
        await expect(dock).toBeVisible();
        await expect(dock.locator("[data-commander-badge]")).toHaveCount(0);
        const launcher=dock.locator("button").first();
        if(scene.touch) await launcher.tap(); else await launcher.click();
        const command=page.locator('[data-command-card="399"]');
        await expect(command).toBeVisible();
        await expect(command.locator("[data-commander-badge]")).toHaveCount(0);
        expect((await savedGame(page)).objects[399].zone).toBe("Command");
      }
    });
  });
}

test.describe("commander crown alongside counters",()=>{
  test.use({...pixel, viewport:{width:839,height:387}});
  test("a synthetic counter presentation variant retains the existing live counter and card preview",async({page,browserName})=>{
    const variant=JSON.parse(save);
    variant.state.objects[397].counters={P1P1:2,shield:1};
    await page.route("**/audio/**", route=>route.abort());
    await openSave(page, JSON.stringify(variant), "auto", {battlefieldCardDisplay:"art_crop"},cards);
    const tile=page.locator('[data-permanent-card="397"]');
    const badge=tile.locator("[data-commander-badge]");
    const counters=tile.locator('[data-live-counter="P1P1"],[data-live-counter="shield"]');
    await expect(badge).toBeVisible();
    await expect(counters).toHaveCount(2);
    for(const counter of await counters.all()){
      expect(overlaps((await badge.boundingBox())!,(await counter.boundingBox())!),"crown does not cover a live counter").toBe(false);
    }
    await tile.scrollIntoViewIfNeeded();
    const r=(await tile.boundingBox())!;
    const point={x:r.x+r.width/2,y:r.y+r.height/2};
    const preview=page.locator("[data-card-preview]");
    // Chromium has CDP touch; WebKit exercises the same pointer handlers
    // through the suite's established synthetic touch contact.
    if(browserName==="chromium"){
      const cdp=await page.context().newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[point]});
      await expect(preview).toBeVisible({timeout:5000});
      await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
      await cdp.detach();
    }else{
      const contact={bubbles:true,pointerId:17,pointerType:"touch",isPrimary:true,button:0,clientX:point.x,clientY:point.y};
      await tile.dispatchEvent("pointerdown",contact);
      await expect(preview).toBeVisible({timeout:5000});
      await tile.dispatchEvent("pointerup",contact);
    }
    await expect(preview).toBeVisible();
    await expect(preview.locator('[data-preview-counter="shield"]')).toHaveText("shield ×1");
    await expect(preview.locator("[data-commander-badge]")).toHaveCount(0);
    await page.touchscreen.tap(3,3);
    await expect(preview).not.toBeVisible();
  });
});
