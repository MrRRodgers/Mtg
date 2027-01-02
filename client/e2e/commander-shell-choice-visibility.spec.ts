/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { devices, expect, test, type Locator } from "@playwright/test";
import { database, openSave, savedGame } from "./phoneLayoutState";

const webkit = process.env.SHELL_WEBKIT === "1";
test.use({ ...(webkit ? devices["iPhone 13"] : devices["Pixel 7"]), serviceWorkers: "block" });
const baseline = process.env.SHELL_BASELINE === "1";
const cards = { ...database };
for (const name of ["tinybones, the pickpocket", "sadistic shell game", "isamaru, hound of konda",
  "zurgo bellstriker", "baral, chief of compliance", "swamp", "plains", "mountain", "island"]) {
  const record = readFileSync(new URL(`../../crates/engine/tests/fixtures/integration_cards/${name[0]}.jsonl`, import.meta.url), "utf8")
    .split("\n").find(line => line.startsWith(`{"key":${JSON.stringify(name)},`));
  if (!record) throw new Error("Missing fixture card: " + name);
  Object.assign(cards, { [name]: JSON.parse(record).card });
}

async function painted(locator: Locator) {
  return locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!hit && el.contains(hit);
  });
}

for (const viewport of [{ width: 568, height: 320 }, { width: 839, height: 387 }, { width: 412, height: 839 }]) {
  test.describe(`Real Sadistic Shell Game at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });
    for (const seats of [3,4]) {
      test(`${seats} seats: prior choices are readable and inspection does not select a card`, async ({ page, browserName }) => {
        await page.route("**/audio/**", route => route.abort());
        // Exported at the real last chooser's typed WaitingFor after opponents
        // selected the same eligible creature. No UI prompt or legality stubs.
        const save = gunzipSync(readFileSync(new URL(`./fixtures/sadisticShellChoice-${seats}.json.gz`, import.meta.url))).toString("utf8");
        await openSave(page, save, "auto", { priorityPassingMode: "FullControl" }, cards);
        const initial = await savedGame(page);
        const waiting = initial.waiting_for;
        if (waiting.type !== "ChooseFromZoneChoice") throw new Error("Expected actual Shell Game choice");
        const choices = waiting.data.prior_choices ?? [];
        expect(choices).toHaveLength(seats - 1);
        const chosen = choices[0].chosen;
        if (!chosen?.public_name) throw new Error("Expected a publicly named choice");
        expect(choices.every(choice => choice.chosen?.id === chosen.id)).toBe(true);
        const alternate = waiting.data.cards.find(id => id !== chosen.id);
        if (alternate === undefined) throw new Error("Missing a legal alternate");
        const list = page.getByRole("list", { name: "Previous choices" });
        const rows = list.getByRole("listitem");
        await expect(rows).toHaveCount(seats - 1);
        for (const row of await rows.all()) await expect(row).toContainText(chosen.public_name);
        const priorButton = page.getByRole("button", { name: new RegExp(`Object #${chosen.id}(?:\\D|$)`) });
        const alternateButton = page.getByRole("button", { name: new RegExp(`Object #${alternate}(?:\\D|$)`) });
        const confirm = page.getByRole("button", { name: "Confirm", exact: true });
        await expect(confirm).toBeDisabled();
        await expect(priorButton).toBeVisible();
        await expect(alternateButton).toBeVisible();
        // Read painted bounds, not merely accessibility visibility. The
        // baseline documents what had been available without scrolling.
        const geometry = await list.evaluate(el => {
          const body = el.closest(".thin-scrollbar")!;
          const safe = body.getBoundingClientRect();
          const r = el.getBoundingClientRect();
          return {
            list: { top: r.top, bottom: r.bottom, height: r.height },
            body: { top: safe.top, bottom: safe.bottom },
            fullyVisible: r.top >= safe.top - 1 && r.bottom <= safe.bottom + 1,
            rowCount: el.children.length,
            font: getComputedStyle(el.firstElementChild!).fontSize,
            text: el.textContent,
          };
        });
        console.log(baseline ? "BASELINE_SHELL_CHOICES" : "UPDATED_SHELL_CHOICES", viewport, seats, geometry);
        await page.screenshot({ path: test.info().outputPath(`${baseline ? "baseline" : "updated"}-shell-choice.png`) });
        if (!baseline) {
          expect(geometry.fullyVisible).toBe(true);
          await expect(page.locator('[data-prior-zone-choices="compact"]')).toBeVisible();
          const badge = priorButton.locator("[data-prior-picked-count]");
          await expect(badge).toHaveText(`Chosen by ${seats - 1}`);
          await expect(alternateButton.locator("[data-prior-picked-count]")).toHaveCount(0);
          await expect.poll(() => painted(badge)).toBe(true);
          const fits = await badge.evaluate(el => {
            const r = el.getBoundingClientRect();
            const strip = el.closest(".card-choice-strip")!.getBoundingClientRect();
            const footer = document.querySelector('[data-testid="choice-footer"]')?.getBoundingClientRect();
            return r.top >= strip.top - 1 && r.bottom <= strip.bottom + 1 && (!footer || r.bottom <= footer.top);
          });
          expect(fits).toBe(true);
          if (viewport.height < 500) {
            await expect(confirm).toHaveAttribute("data-choice-confirm", "");
            const confirmation = (await confirm.boundingBox())!;
            expect(confirmation.height).toBeGreaterThanOrEqual(44);
          }
        }
        expect((await savedGame(page)).waiting_for).toEqual(waiting);
        // A reachable hold inspects the published card without selection. Chromium
        // uses genuine CDP touch; WebKit uses the established pointer-event
        // hold fallback. Dismissal and all selection taps remain native.
        if (!baseline && viewport.width === 839 && seats === 3) {
          const rect = (await priorButton.boundingBox())!;
          const point = { x: rect.x + rect.width * .5, y: rect.y + rect.height * .3 };
          expect(await priorButton.evaluate((el, at) => el.contains(document.elementFromPoint(at.x, at.y)), point)).toBe(true);
          const finger = { bubbles: true, cancelable: true, pointerId: 78, pointerType: "touch",
            isPrimary: true, button: 0, clientX: point.x, clientY: point.y };
          const cdp = browserName === "chromium" ? await page.context().newCDPSession(page) : null;
          if (cdp) await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
          else await priorButton.dispatchEvent("pointerdown", finger);
          await page.waitForTimeout(700);
          if (cdp) {
            await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
            await cdp.detach();
          } else await priorButton.dispatchEvent("pointerup", finger);
          const preview = page.locator("[data-card-preview]");
          await expect(preview).toBeVisible();
          await expect(confirm).toBeDisabled();
          expect((await savedGame(page)).waiting_for).toEqual(waiting);
          await page.touchscreen.tap(4,4);
          await expect(preview).not.toBeVisible();
        }
        await alternateButton.tap();
        await expect(confirm).toBeEnabled();
        await expect.poll(() => painted(confirm)).toBe(true);
        await confirm.tap();
        // The actual existing engine destroys the distinct selected objects,
        // not the same prior card twice and not an unrelated object.
        await expect.poll(async () => (await savedGame(page)).objects[alternate]?.zone).toBe("Graveyard");
        await expect.poll(async () => (await savedGame(page)).objects[chosen.id]?.zone).toBe("Graveyard");
      });
    }
  });
}
