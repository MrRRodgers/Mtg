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
for (const display of ["full_card", "art_crop"] as const) {
  test.describe(`commander gold border on ${display}`, () => {
    test.use(display === "art_crop" ? { ...pixel, viewport: { width: 839, height: 387 } } : { viewport: { width: 1440, height: 900 }, hasTouch: false });
    test("actual friendly and enemy commanders alone get a visible gold outline", async ({ page }) => {
      test.setTimeout(180_000);
      await page.route("**/audio/**", route => route.abort());
      await openSave(page, save, "auto", { battlefieldCardDisplay: display }, cards);
      const state = await savedGame(page);
      for (const id of [397, 398]) expect(state.objects[id].is_commander).toBe(true);
      for (const id of [401, 402]) expect(state.objects[id].is_commander ?? false).toBe(false);
      const collapse = page.getByRole("button", { name: "Collapse stack panel" });
      if (await collapse.isVisible()) await collapse.click({ timeout: 20_000 });
      for (const id of [397, 398]) {
        const card = page.locator(`[data-permanent-card="${id}"]`);
        const outline = card.locator("[data-commander-outline]");
        await expect(outline).toBeVisible();
        expect(await outline.evaluate(el => {
          const bounds = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return bounds.width > 0 && bounds.height > 0 && parseFloat(style.borderTopWidth) >= 1
            && style.borderTopStyle === "solid" && style.pointerEvents === "none";
        })).toBe(true);
      }
      for (const id of [401, 402]) await expect(page.locator(`[data-permanent-card="${id}"] [data-commander-outline]`)).toHaveCount(0);
      await expect(page.locator("[data-commander-outline]")).toHaveCount(2);
    });
  });
}
