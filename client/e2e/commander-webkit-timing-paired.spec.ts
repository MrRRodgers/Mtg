/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test";
import { openScene, savedGame } from "./phoneLayoutState";

type Metrics = {
  scheduledDelay: number; scheduledFromPress: number; callbackFromPress: number;
  callbackWork: number; observerMs: number;
};
const findVisible = (page: Page) => page.locator("[data-player-hand]").evaluate(root => {
  for (const card of Array.from(root.querySelectorAll<HTMLElement>("[data-hand-card][data-object-id]:not([data-card-back])"))) {
    const r = card.getBoundingClientRect();
    for (let fy = .15; fy <= .9; fy += .1) for (let fx = .2; fx <= .8; fx += .1) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy;
      if (x >= 1 && y >= 1 && x < innerWidth - 1 && y < innerHeight - 1
        && document.elementFromPoint(x, y)?.closest("[data-hand-card]") === card) {
        return { x, y, id: Number(card.dataset.objectId) };
      }
    }
  }
  return null;
});

async function activate(page: Page, expectedCard: number, scheduled: number, pointerId: number): Promise<Metrics> {
  await page.bringToFront();
  await expect.poll(() => page.evaluate(() => document.visibilityState)).toBe("visible");
  // Identical pause after visibility changes, not a fake clock; both game
  // fixtures start fully loaded and settle before the paired trials begin.
  await page.waitForTimeout(180);
  const at = (await findVisible(page))!;
  expect(at.id).toBe(expectedCard);
  const hand = page.locator("[data-player-hand]");
  const card = hand.locator(`[data-hand-card][data-object-id="${at.id}"]`);
  const preview = page.locator("[data-card-preview]");
  const drawer = page.locator('[data-hand-drawer-state="open"]');
  await expect(preview).not.toBeVisible();
  await card.evaluate(el => {
    el.removeAttribute("data-test-hold-metrics");
    el.removeAttribute("data-test-hold-latency");
    let started: number | null = null;
    const nativeTimeout = window.setTimeout;
    const schedule = nativeTimeout.bind(window) as (handler: TimerHandler, timeout?: number, ...args: unknown[]) => number;
    window.addEventListener("pointerdown", () => { started = performance.now(); }, { capture: true, once: true });
    window.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
      if (started !== null && typeof handler === "function" && timeout != null && timeout >= 200 && timeout <= 500) {
        const scheduledAt = performance.now();
        return schedule(() => {
          const before = el.getAttribute("data-hand-touch-active") === "true";
          const firedAt = performance.now();
          handler.apply(window, args);
          if (!before && el.getAttribute("data-hand-touch-active") === "true" && started !== null) {
            el.setAttribute("data-test-hold-metrics", JSON.stringify({
              scheduledDelay: timeout, scheduledFromPress: scheduledAt - started,
              callbackFromPress: firedAt - started, callbackWork: performance.now() - firedAt,
            }));
            window.setTimeout = nativeTimeout;
          }
        }, timeout);
      }
      return schedule(handler, timeout, ...args);
    }) as unknown as typeof window.setTimeout;
    const observer = new MutationObserver(() => {
      if (started !== null && el.getAttribute("data-hand-touch-active") === "true") {
        el.setAttribute("data-test-hold-latency", String(performance.now() - started));
        observer.disconnect();
      }
    });
    observer.observe(el, { attributes: true, attributeFilter: ["data-hand-touch-active"] });
  });
  // WebKit's browser API lacks a held real touchscreen contact; deliver the
  // actual pointer events to the real hit-tested fan face, but leave browser
  // timer scheduling, state transitions and rendering real and unmodified.
  const contact = { bubbles: true, pointerId, pointerType: "touch", isPrimary: true,
    button: 0, clientX: at.x, clientY: at.y };
  await card.dispatchEvent("pointerdown", contact);
  await expect(card).toHaveAttribute("data-hand-touch-active", "true");
  await expect(preview).toBeVisible();
  await expect(card).toHaveAttribute("data-test-hold-metrics", /scheduledDelay/);
  await expect.poll(async () => Number(await card.getAttribute("data-test-hold-latency"))).toBeGreaterThan(0);
  const metrics = {
    ...JSON.parse((await card.getAttribute("data-test-hold-metrics"))!) as Omit<Metrics, "observerMs">,
    observerMs: Number(await card.getAttribute("data-test-hold-latency")),
  };
  expect(metrics.scheduledDelay).toBe(scheduled);
  expect(metrics.callbackFromPress - metrics.scheduledFromPress).toBeGreaterThanOrEqual(scheduled - 20);
  await hand.dispatchEvent("pointerup", contact);
  await expect(card).not.toHaveAttribute("data-hand-touch-active", "true");
  await expect(preview).toBeVisible();
  await expect(drawer).toHaveCount(0);
  await page.touchscreen.tap(3, 3);
  await expect(preview).not.toBeVisible();
  await expect(drawer).toHaveCount(0);
  return metrics;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a,b) => a-b), half = sorted.length / 2;
  return (sorted[half-1] + sorted[half]) / 2;
};

for (const viewport of [{ width: 393, height: 852 }, { width: 852, height: 393 }]) {
  test(`balanced old/new same-WebKit timing ${viewport.width}x${viewport.height}`, async ({ browser }) => {
    // Same browser process and viewport; isolated origins/contexts prevent
    // service worker/storage caching one version's bundle into the other.
    const context = async (port: number) => browser.newContext({
      baseURL: `http://127.0.0.1:${port}/Mtg/`, viewport, hasTouch: true,
      isMobile: true, serviceWorkers: "block", locale: "en-US",
    });
    const oldContext = await context(4178), newContext = await context(4179);
    try {
      const oldPage = await oldContext.newPage(), newPage = await newContext.newPage();
      for (const page of [oldPage,newPage]) {
        await openScene(page, "board", 2, "auto", {
          battlefieldCardDisplay: "art_crop", collapseLands: "off", collapseSupport: "off",
        });
        await expect.poll(() => findVisible(page)).not.toBeNull();
        await savedGame(page);
      }
      await newPage.waitForTimeout(1000);
      const oldHand = await savedGame(oldPage), newHand = await savedGame(newPage);
      expect(oldHand.players[0].hand).toEqual(newHand.players[0].hand);
      const id = (await findVisible(newPage))!.id;
      const callbackGains: number[] = [], observerGains: number[] = [];
      for (let pair = 0; pair < 6; pair++) {
        let old: Metrics, fresh: Metrics;
        // Counterbalance order, switching the active page each trial: 3 AB +
        // 3 BA pairs, identical fixture, no game actions and no retrials.
        if (pair%2 === 0) {
          old = await activate(oldPage,id,400,pair*2+81);
          fresh = await activate(newPage,id,250,pair*2+82);
        } else {
          fresh = await activate(newPage,id,250,pair*2+81);
          old = await activate(oldPage,id,400,pair*2+82);
        }
        const callbackGain = (old.callbackFromPress-old.scheduledFromPress) - (fresh.callbackFromPress-fresh.scheduledFromPress);
        const observerGain = old.observerMs - fresh.observerMs;
        callbackGains.push(callbackGain); observerGains.push(observerGain);
        console.log("WEBKIT_INTERLEAVED_TRIAL",JSON.stringify({viewport,pair:pair+1,order:pair%2===0?"old-new":"new-old",old,fresh,callbackGain,observerGain}));
      }
      const summary = {viewport, callbackGains, observerGains,
        medianCallbackGain:median(callbackGains), medianObserverGain:median(observerGains),
        positivePairs:callbackGains.filter(n=>n>0).length};
      const timingVerified = summary.medianCallbackGain>=75 && summary.positivePairs>=4 && summary.medianObserverGain>0;
      // Prespecified outcome, not a claim of success from mere execution.
      console.log("WEBKIT_INTERLEAVED_SUMMARY",JSON.stringify({...summary,timingVerified}));
      for (const [page,before] of [[oldPage,oldHand],[newPage,newHand]] as const) {
        await page.bringToFront();
        const at = (await findVisible(page))!;
        await page.touchscreen.tap(at.x,at.y);
        await expect(page.locator('[data-hand-drawer-state="open"]')).toBeVisible();
        const after = await savedGame(page);
        expect(after.players.map(p=>[p.hand,p.life])).toEqual(before.players.map(p=>[p.hand,p.life]));
        expect(after.battlefield).toEqual(before.battlefield);
        expect(after.stack).toEqual(before.stack);
      }
    } finally {
      await oldContext.close();
      await newContext.close();
    }
  });
}
