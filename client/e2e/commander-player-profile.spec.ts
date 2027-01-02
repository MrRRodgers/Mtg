import { devices, expect, test, type Page } from "@playwright/test";
import { BOLT_SAVE, database, openSave, savedGame } from "./phoneLayoutState";
const deckName = "Portable test deck";
const deckRaw = JSON.stringify({main:[{name:"Island",count:99}],sideboard:[],commander:["Baral, Chief of Compliance"]});
async function offlineCards(page:Page) {
  await page.route(/\/card-data(?:-[0-9a-f]+)?\.json(?:\?.*)?$/,r=>r.fulfill({json:database}));
  await page.route("**/feeds/**", r=>r.abort());
  await page.route("https://api.scryfall.com/**",r=>r.fulfill({json:{object:"list",total_cards:0,has_more:false,data:[]}}));
}
async function profileDialog(page:Page) {
  await page.getByRole("button",{name:"Open player profile"}).click();
  const dialog=page.getByRole("dialog",{name:"Player profile"});
  await expect(dialog).toBeVisible();
  return dialog;
}
test("profile backup round-trips between separate device contexts and keeps genuine old save",async({browser}, info)=>{
  test.setTimeout(180_000);
  const baseURL=String(info.project.use.baseURL);
  const iphone=browser.browserType().name()==="webkit"?devices["iPhone 13"]:{};
  // Seed a previously saved legacy browser profile before the first app boot.
  // Avoid writing storage after goto and starting a second navigation while
  // app startup is in progress (WebKit reported an interrupted frame load on
  // that synthetic reload). These are synthetic records, not user data.
  const source=await browser.newContext({
    ...iphone,baseURL,viewport:{width:393,height:852},isMobile:true,hasTouch:true,serviceWorkers:"block",acceptDownloads:true,
    storageState:{cookies:[],origins:[{origin:new URL(baseURL).origin,localStorage:[
      {name:"phase-deck:"+deckName,value:deckRaw},
      {name:"phase-deck-metadata",value:JSON.stringify({[deckName]:{addedAt:1,matchRecordId:"portable-deck-id"}})},
      {name:"phase-solo-deck-match:legacy-win",value:JSON.stringify({deckId:"portable-deck-id",outcome:"win"})},
      {name:"phase-llm-endpoints",value:"not-exportable"},
      {name:"phase-preferences",value:JSON.stringify({state:{language:"en",masterVolume:0.23},version:43})},
    ]}]},
  });
  const dest=await browser.newContext({...iphone,baseURL,viewport:{width:852,height:393},isMobile:true,hasTouch:true,serviceWorkers:"block",acceptDownloads:true});
  const fresh=await browser.newContext({...iphone,baseURL,viewport:{width:393,height:852},isMobile:true,hasTouch:true,serviceWorkers:"block",acceptDownloads:true});
  try {
    const p=await source.newPage();await offlineCards(p);
    await p.goto("./");
    const beforeOpen=Date.now();
    const dialog=await profileDialog(p);
    console.log("Profile open + visible (ms):",Date.now()-beforeOpen);
    await dialog.getByRole("button",{name:"Edit profile"}).click();
    await dialog.getByLabel("Display name").fill("Portable Ryan");
    for(const avatar of ["shield","swords","spark","crown","leaf","wave","bello"]){
      await expect(dialog.getByRole("button",{name:avatar,exact:true})).toBeVisible();
    }
    await dialog.getByRole("button",{name:"bello",exact:true}).click();
    await expect(dialog.getByRole("button",{name:"bello",exact:true})).toHaveAttribute("aria-pressed","true");
    await expect.poll(()=>dialog.getByRole("button",{name:"bello",exact:true}).locator("img").evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBe(320);
    await dialog.getByRole("button",{name:"Save profile"}).click();
    await expect(dialog.getByRole("status")).toHaveText("Profile saved.");
    await expect(dialog.getByRole("heading",{name:"Portable Ryan",exact:true})).toBeInViewport();
    await expect(dialog.getByText("100 XP · 400 XP to next level · 100% win rate",{exact:true})).toBeVisible();
    const downloaded=await Promise.all([p.waitForEvent("download"),dialog.getByRole("button",{name:"Export profile backup"}).click()]).then(([d])=>d);
    const stream=await downloaded.createReadStream();
    if(!stream) throw new Error("No backup download stream");
    const chunks: Buffer[]=[]; for await(const chunk of stream) chunks.push(Buffer.from(chunk));
    const backupFile={name:"profile-backup.json",mimeType:"application/json",buffer:Buffer.concat(chunks)};
    const payload=JSON.parse(backupFile.buffer.toString("utf8"));
    expect(payload.playerProfile.name).toBe("Portable Ryan");
    expect(payload.playerProfile.avatar).toBe("bello");
    expect(Object.keys(payload.matchRecords)).toEqual(["legacy-win"]);
    expect(JSON.stringify(payload)).not.toContain("not-exportable");
    expect(JSON.parse(payload.preferences).state.masterVolume).toBe(0.23);
    await source.close();

    const newDevice=await fresh.newPage();await offlineCards(newDevice);await newDevice.goto("./");
    const freshDialog=await profileDialog(newDevice);
    await freshDialog.getByLabel("Select profile backup file").setInputFiles(backupFile);
    await freshDialog.getByRole("checkbox").check();
    await Promise.all([newDevice.waitForEvent("load"),freshDialog.getByRole("button",{name:"Back up and replace"}).click()]);
    await expect(newDevice.getByRole("button",{name:"Open player profile"})).toContainText("Portable Ryan");
    await expect.poll(()=>newDevice.getByRole("button",{name:"Open player profile"}).locator("img").evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBe(320);
    await expect(newDevice.getByRole("button",{name:"Open player profile"}).locator("img")).toHaveAttribute("src",/profile-portraits\/bello\.webp$/);
    expect(await newDevice.evaluate(()=>JSON.parse(localStorage.getItem("phase-preferences")!).state.masterVolume)).toBe(0.23);
    const bad=await profileDialog(newDevice);
    await bad.getByLabel("Select profile backup file").setInputFiles({name:"bad.json",mimeType:"application/json",buffer:Buffer.from("{broken")});
    await expect(bad.getByRole("status")).toHaveText("Backup contains invalid JSON.");
    expect(await newDevice.evaluate(()=>JSON.parse(localStorage.getItem("phase-player-profile")!).name)).toBe("Portable Ryan");
    await fresh.close();

    const q=await dest.newPage();
    // Existing genuine saved match loaded through the shipped game's UI.
    await offlineCards(q);
    await openSave(q,BOLT_SAVE);
    await q.goto("./");
    const beforePointer=await q.evaluate(()=>localStorage.getItem("phase-active-game"));
    const previousSave=await savedGame(q);
    const importDialog=await profileDialog(q);
    await importDialog.getByLabel("Select profile backup file").setInputFiles(backupFile);
    await expect(importDialog.getByText("Portable Ryan · 1 decks · 1 completed matches")).toBeVisible();
    await expect(importDialog.getByRole("button",{name:"Merge into this profile"})).toHaveCount(0);
    await importDialog.getByRole("checkbox").check();
    await Promise.all([q.waitForEvent("load"),importDialog.getByRole("button",{name:"Back up and replace"}).click()]);
    await expect(q.getByRole("button",{name:"Open player profile"})).toContainText("Portable Ryan");
    await expect(q.getByRole("button",{name:"Open player profile"})).toContainText("1 matches");
    expect(await q.evaluate(()=>localStorage.getItem("phase-active-game"))).toEqual(beforePointer);
    expect(await savedGame(q)).toEqual(previousSave);
    const restored=await q.evaluate(({deckName})=>({
      deck:localStorage.getItem("phase-deck:"+deckName),
      record:JSON.parse(localStorage.getItem("phase-solo-deck-match:legacy-win")!),
    }),{deckName});
    expect(restored.deck).toEqual(deckRaw);expect(restored.record.deckId).toBe("portable-deck-id");

    const repeat=await profileDialog(q);
    await repeat.getByLabel("Select profile backup file").setInputFiles(backupFile);
    await Promise.all([q.waitForEvent("load"),repeat.getByRole("button",{name:"Merge into this profile"}).click()]);
    await expect(q.getByRole("button",{name:"Open player profile"})).toContainText("1 matches");
    expect(await savedGame(q)).toEqual(previousSave);
  } finally {await source.close();await dest.close();await fresh.close();}
});
for(const viewport of [{width:568,height:320},{width:852,height:393},{width:393,height:852},{width:1440,height:900}]) {
  test.describe("profile viewport "+viewport.width+"x"+viewport.height,()=>{
  test.use({viewport});
  test("profile controls remain reachable at "+viewport.width+"x"+viewport.height,async({page})=>{
    await page.setViewportSize(viewport);await offlineCards(page);await page.goto("./");
    const dlg=await profileDialog(page);
    await dlg.getByRole("button",{name:"Edit profile"}).click();
    for(const button of [dlg.getByRole("button",{name:"Save profile"}),dlg.getByRole("button",{name:"Export profile backup"}),dlg.getByRole("button",{name:"Import profile backup"})]){
      await button.scrollIntoViewIfNeeded();await expect(button).toBeInViewport({ratio:0.9});
    }
  });
  });
}
