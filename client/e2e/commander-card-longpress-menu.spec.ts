/// <reference lib="dom" />
import { expect, test } from "@playwright/test";
import { openScene, savedGame } from "./phoneLayoutState";

test.use({ hasTouch: true, isMobile: true, serviceWorkers: "block" });

for (const viewport of [{ width: 393, height: 852 }, { width: 852, height: 393 }]) {
  test(`card hold opens only its preview at ${viewport.width}x${viewport.height}`, async ({ page, browserName }) => {
    await page.setViewportSize(viewport);
    await openScene(page, "board", 2, "auto", {
      battlefieldCardDisplay: "art_crop", collapseLands: "off", collapseSupport: "off",
    });
    const tile = page.locator('[data-permanent-card="104"]');
    const board = page.locator("[data-game-board-column]");
    const preview = page.locator("[data-card-preview]");
    const menu = page.getByRole("menuitem", { name: /Change background/ });
    await expect(tile).toBeVisible();
    const before = await savedGame(page);
    // The rendered fallback text and art are non-selectable even if a browser
    // would otherwise fail to inherit the outer match's user-select.
    const selection = (el: Element) => {
      const descendants = [el, ...Array.from(el.querySelectorAll("*"))];
      return descendants.every(child => getComputedStyle(child).userSelect === "none");
    };
    expect(await tile.evaluate(selection)).toBe(true);

    const holdTile = async () => {
      const rect = (await tile.boundingBox())!;
      const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      if (browserName === "chromium") {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
        await expect(preview).toBeVisible({ timeout: 5000 });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await cdp.detach();
      } else {
        // WebKit's Playwright touchscreen API lacks a held contact. Exercise
        // the actual pointer-based preview handler with its own hold timer.
        await tile.dispatchEvent("pointerdown", {
          bubbles: true, pointerId: 17, pointerType: "touch", isPrimary: true,
          button: 0, clientX: point.x, clientY: point.y,
        });
        await expect(preview).toBeVisible({ timeout: 5000 });
        await tile.dispatchEvent("pointerup", {
          bubbles: true, pointerId: 17, pointerType: "touch", isPrimary: true,
          button: 0, clientX: point.x, clientY: point.y,
        });
      }
      return point;
    };
    const point = await holdTile();

    await expect(preview).toBeVisible();
    expect(await preview.evaluate(selection)).toBe(true);
    expect(await preview.evaluate(el => {
      return !CSS.supports("-webkit-touch-callout", "none")
        || getComputedStyle(el).getPropertyValue("-webkit-touch-callout") === "none";
    })).toBe(true);
    await expect(menu).toHaveCount(0);

    // Real devices can dispatch the delayed contextmenu to the exposed board
    // rather than the original card. Reproduce that exact event target after
    // the preview, including a legacy mobile MouseEvent.
    const cancelled = await board.evaluate((element, point) => {
      const init = { bubbles: true, cancelable: true, button: 2, clientX: point.x, clientY: point.y };
      const touch = new PointerEvent("contextmenu", { ...init, pointerType: "touch" });
      const legacy = new MouseEvent("contextmenu", init);
      return [!element.dispatchEvent(touch), !element.dispatchEvent(legacy)];
    }, point);
    expect(cancelled).toEqual([true, true]);
    await expect(menu).toHaveCount(0);
    await expect(preview).toBeVisible();
    // Preserve the original actual touchscreen outside-dismissal check
    // independently of the synthetic retargeted-click reproduction below.
    const drawer = page.locator('[data-hand-drawer-state="open"]');
    await page.touchscreen.tap(3, 3);
    await expect(preview).not.toBeVisible();
    await expect(drawer).toHaveCount(0);
    await holdTile();
    await expect(preview).toBeVisible();

    // Reproduce the mobile compatibility-click failure: the contact begins
    // on the preview's backdrop, which unmounts on pointerdown; its release and
    // synthesized click can be delivered to the newly exposed hand.
    const hand = page.locator("[data-player-hand]");
    await expect(hand).toBeVisible();
    const handRect = (await hand.boundingBox())!;
    const touch = { bubbles: true, pointerId: 31, pointerType: "touch", isPrimary: true,
      button: 0, clientX: handRect.x + handRect.width / 2, clientY: handRect.y + handRect.height / 2 };
    await preview.evaluate((el, init) => el.dispatchEvent(new PointerEvent("pointerdown", init)), touch);
    await expect(preview).not.toBeVisible();
    await hand.evaluate((el, init) => {
      el.dispatchEvent(new PointerEvent("pointerup", init));
      el.dispatchEvent(new MouseEvent("click", { ...init, detail: 1, cancelable: true }));
    }, touch);
    await expect(drawer).toHaveCount(0);
    // A genuine new touchscreen tap on the hand's opener must still work.
    const badge = page.locator("button[data-hand-open-control]").filter({ visible: true }).first();
    await expect(badge).toBeVisible();
    await badge.tap();
    await expect(drawer).toBeVisible();
    await drawer.getByRole("button", { name: /close/i }).click();
    await expect(drawer).toHaveCount(0);
    // Looking at a card and dismissing it must not take a game action.
    const after = await savedGame(page);
    expect(after.battlefield).toEqual(before.battlefield);
    expect(after.players.map(p => [p.hand, p.life])).toEqual(before.players.map(p => [p.hand, p.life]));

    // Explicit mouse input still reaches the desktop board settings menu,
    // including on a hybrid display in the narrow layout.
    await board.evaluate(el => el.dispatchEvent(new PointerEvent("contextmenu", {
      bubbles: true, cancelable: true, button: 2, pointerType: "mouse", clientX: 40, clientY: 60,
    })));
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  });

  test(`closed hand hold keeps one readable card without opening or playing at ${viewport.width}x${viewport.height}`, async ({ page, browserName }) => {
    await page.setViewportSize(viewport);
    await openScene(page, "board", 2, "auto", {
      battlefieldCardDisplay: "art_crop", collapseLands: "off", collapseSupport: "off",
    });
    const hand = page.locator("[data-player-hand]");
    const drawer = page.locator('[data-hand-drawer-state="open"]');
    const preview = page.locator("[data-card-preview]");
    await expect(hand).toBeVisible();
    const before = await savedGame(page);
    // Pick a real painted card and a real hittable point, not a guessed
    // coordinate in an occluded fan or the hand's opening badge.
    const findVisible = () => hand.evaluate(root => {
      for (const card of Array.from(root.querySelectorAll<HTMLElement>("[data-hand-card][data-object-id]:not([data-card-back])"))) {
        const rect = card.getBoundingClientRect();
        for (let fy = .15; fy <= .9; fy += .1) for (let fx = .2; fx <= .8; fx += .1) {
          const x = rect.left + rect.width * fx, y = rect.top + rect.height * fy;
          if (x < 1 || x >= innerWidth - 1 || y < 1 || y >= innerHeight - 1) continue;
          if (document.elementFromPoint(x, y)?.closest("[data-hand-card]") === card) {
            return { x, y, id: Number(card.dataset.objectId) };
          }
        }
      }
      return null;
    });
    await expect.poll(findVisible).not.toBeNull();
    const at = (await findVisible())!;
    const name = before.objects[at.id].name;
    const card = hand.locator(`[data-hand-card][data-object-id="${at.id}"]`);
    if (browserName === "chromium") {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: at.y }] });
      await expect(card).toHaveAttribute("data-hand-touch-active", "true");
      await expect(preview).toBeVisible();
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await cdp.detach();
    } else {
      // WebKit has no held-touch CDP API. Deliver the exact browser pointer
      // contact to its real hit-tested fan card and exercise the hold timer.
      const contact = { bubbles: true, pointerId: 67, pointerType: "touch", isPrimary: true,
        button: 0, clientX: at.x, clientY: at.y };
      await card.dispatchEvent("pointerdown", contact);
      await expect(card).toHaveAttribute("data-hand-touch-active", "true");
      await expect(preview).toBeVisible();
      await hand.dispatchEvent("pointerup", contact);
      await hand.evaluate((el, init) => el.dispatchEvent(new MouseEvent("click", { ...init, detail: 1, cancelable: true })), contact);
    }
    // After the lift the held-card drag pose is retired, but the ordinary
    // modal preview stays readable and belongs to exactly the card pressed.
    await expect(card).not.toHaveAttribute("data-hand-touch-active", "true");
    await expect(preview).toBeVisible();
    await expect(preview.getByRole("img", { name, exact: true })).toBeVisible();
    expect(await preview.evaluate(el => getComputedStyle(el).pointerEvents)).not.toBe("none");
    await expect(drawer).toHaveCount(0);
    await page.waitForTimeout(250);
    await expect(preview).toBeVisible();
    await page.touchscreen.tap(3, 3);
    await expect(preview).not.toBeVisible();
    await expect(drawer).toHaveCount(0);
    // The original short-tap affordance on the card itself still opens the
    // full hand, not just the separate badge.
    await expect.poll(findVisible).not.toBeNull();
    const tap = (await findVisible())!;
    await page.touchscreen.tap(tap.x, tap.y);
    await expect(drawer).toBeVisible();
    await drawer.getByRole("button", { name: /close/i }).click();
    await expect(drawer).toHaveCount(0);
    const after = await savedGame(page);
    expect(after.battlefield).toEqual(before.battlefield);
    expect(after.stack).toEqual(before.stack);
    expect(after.players.map(p => [p.hand, p.life])).toEqual(before.players.map(p => [p.hand, p.life]));
  });
}
