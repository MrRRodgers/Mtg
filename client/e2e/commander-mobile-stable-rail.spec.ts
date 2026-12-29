/// <reference lib="dom" />
import { devices, expect, test, type Page } from "@playwright/test";
import { openSave, sceneState } from "./phoneLayoutState";

const pixel = devices["Pixel 7"];
test.use({ ...pixel, serviceWorkers: "block" });

type Rect = [number, number, number, number];
type Snapshot = { cards: Record<string, Rect>; hand: Rect[]; hud: Rect; rail: Rect; action: Rect; status: Rect };

async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const rect = (el: Element): [number, number, number, number] => {
      const r = el.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height];
    };
    const own = document.querySelector('[data-testid="player-area-0"]')!;
    const visible = (selector: string) => Array.from(document.querySelectorAll(selector)).find(el => {
      const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0;
    })!;
    return {
      cards: Object.fromEntries(Array.from(own.querySelectorAll("[data-permanent-card]")).filter(el => el.getBoundingClientRect().width > 0)
        .map(el => [el.getAttribute("data-permanent-card")!, rect(el)])),
      hand: Array.from(document.querySelectorAll("[data-hand-card]")).filter(el => el.getBoundingClientRect().width > 0).map(rect),
      hud: rect(visible('[data-flex-zone="playerHud"]')),
      rail: rect(visible("[data-mobile-action-right]")),
      action: rect(visible('[data-testid="action-column"]')),
      status: rect(visible('[data-stable-phone-status], [data-phone-portrait-status]')),
    };
  });
}

const close = (actual: Rect, expected: Rect, description: string) => actual.forEach((value, i) =>
  expect(Math.abs(value - expected[i]), `${description} field ${i}: ${value} vs ${expected[i]}`).toBeLessThanOrEqual(1));

function sameGeometry(current: Snapshot, reference: Snapshot, label: string) {
  expect(Object.keys(current.cards)).toEqual(Object.keys(reference.cards));
  for (const id of Object.keys(current.cards)) close(current.cards[id], reference.cards[id], `${label} card ${id}`);
  if (label !== "short-hand") {
    expect(current.hand.length).toBe(reference.hand.length);
    current.hand.forEach((card, i) => close(card, reference.hand[i], `${label} hand ${i}`));
  }
  close(current.hud, reference.hud, `${label} HUD`);
  close(current.action, reference.action, `${label} action controls`);
  close(current.status, reference.status, `${label} status rows`);
  close(current.rail, reference.rail, `${label} right column`);
}

for (const orientation of ["landscape", "portrait"] as const) {
  test.describe(orientation, () => {
    const viewport = orientation === "landscape" ? { width: pixel.viewport.height, height: pixel.viewport.width } : pixel.viewport;
    test.use({ viewport });
    test("status changes preserve the actual four-seat battlefield, right dock and touch controls", async ({ page, context }) => {
      let reference: Snapshot | undefined;
      for (const variant of ["main", "draw", "end", "auto-summary", "auto-choice-only", "short-hand", "opponent"] as const) {
        const p = variant === "main" ? page : await context.newPage();
        await p.route("**/audio/**", route => route.abort());
        const state = sceneState("board", 4);
        if (variant === "draw") state.phase = "Draw";
        if (variant === "end") state.phase = "End";
        if (variant === "opponent") {
          state.active_player = 1;
          state.priority_player = 1;
          state.waiting_for = { type: "Priority", data: { player: 1 } };
        }
        if (variant === "short-hand") {
          const players = state.players as { hand: number[]; library: number[] }[];
          const moved = players[0].hand.splice(3);
          for (const id of moved) {
            players[0].library.push(id);
            (state.objects as Record<number, { zone: string }>)[id].zone = "Library";
          }
        }
        if (variant === "auto-summary" || variant === "auto-choice-only") {
          state.may_trigger_auto_choices = [{ selector: { type: "ExactInstance", data: { player: 0, source_id: 105, origin: { type: "Printed", trigger_index: 0 } } }, choice: { type: "Accept" } }];
          if (variant === "auto-summary") {
            state.priority_yields = [{ player: 0, target: { AllCopies: { card_id: 1, trigger_description: null } } }];
            state.day_night = "Day";
          }
        }
        await openSave(p, JSON.stringify(state), "split");
        await expect(p.getByRole("button", { name: /Current phase:/ }).filter({ visible: true })).toBeVisible();
        if (variant === "auto-summary" || variant === "auto-choice-only") {
          await expect(p.getByRole("button", { name: /^Auto-deciding/ }).filter({ visible: true })).toBeVisible();
        }
        if (variant === "auto-summary") {
          await expect(p.getByRole("button", { name: /^Auto-passing/ }).filter({ visible: true })).toBeVisible();
        }
        await p.waitForTimeout(1000);
        const current = await snapshot(p);
        const plate = p.locator('[data-player-hud="0"] [data-hud-plate]');
        if (variant === "opponent") await expect(plate).not.toHaveAttribute("data-turn-active", "true");
        else await expect(plate).toHaveAttribute("data-turn-active", "true");
        expect(current.hand.length).toBeGreaterThan(0);
        expect(Object.keys(current.cards).length).toBeGreaterThanOrEqual(6);
        if (!reference) reference = current;
        else sameGeometry(current, reference, variant);
        // Ryan's recording showed the *same* phase, priority and Auto-deciding
        // count oscillating multiple frames per second. Compare every card,
        // land, HUD and rail box across two seconds without a state change.
        if (variant === "auto-summary" || variant === "auto-choice-only") {
          expect(Object.keys(current.cards).filter(id => [100, 101, 102].includes(Number(id))).length).toBeGreaterThanOrEqual(2);
          for (let frame = 0; frame < 20; frame++) {
            await p.waitForTimeout(100);
            sameGeometry(await snapshot(p), current, `${variant} stable sample ${frame + 1}`);
          }
          console.log(`${orientation} ${variant}: 20 stable samples, rail=${JSON.stringify(current.rail)}, HUD=${JSON.stringify(current.hud)}, cards=${JSON.stringify(current.cards)}, hand=${JSON.stringify(current.hand)}`);
        }
        const [x, y, w, h] = current.action;
        expect(x).toBeGreaterThan(viewport.width / 2);
        expect(x + w).toBeLessThanOrEqual(viewport.width + 1);
        expect(y + h).toBeLessThanOrEqual(viewport.height + 1);
        // The actual controls, not just the reserved container, have their taps.
        await p.screenshot({ path: `test-results/stable-rail-${orientation}-${variant}.png` });
        const hand = p.getByRole("button", { name: /^View full hand/ }).filter({ visible: true }).first();
        await hand.tap();
        await expect(p.getByRole("button", { name: "Close", exact: true })).toBeVisible();
        await p.getByRole("button", { name: "Close", exact: true }).tap();
        const phase = p.getByRole("button", { name: /Current phase:/ }).filter({ visible: true });
        await phase.tap();
        await expect(p.getByRole("dialog")).toBeVisible();
        await p.close();
      }
    });
  });
}
