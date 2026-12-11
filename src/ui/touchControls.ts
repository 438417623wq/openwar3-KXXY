import { virtualMouse } from "./gamepad";

// The gestures and thresholds are the general controls from v0.4.32 (5fb8e45e,
// docs/android.md, “Touch controls”), not WC3 mechanics. The game still receives a mouse:
// a tap selects, two fingers right-click, a drag holds middle, tap-drag holds left, and
// a pinch turns the wheel. No orders, selection rules or camera speeds belong here.
const TAP_SLOP = 12, DOUBLE_SLOP = 40, DOUBLE_MS = 350, HOLD_MS = 250;
const TOGETHER_MS = 120, PINCH_SLOP = 24, PINCH_NOTCH = 36;
const NO_MODS = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false };
const eligible = typeof window !== "undefined" &&
  (window as Window & { ow3native?: { platform?: string } }).ow3native?.platform === "ios" && navigator.maxTouchPoints > 0;
let on = false;
export const touchControlsOn = (): boolean => on;

/** The trusted tap that opens the native folder picker must NOT be replaced by a click.
 * mountInstall calls this only after the gate (including cancel/retry) has finished. */
export function enableGameTouch(): void {
  if (!eligible || on) return;
  on = true;
  document.documentElement.classList.add("touch-controls");
}

type Mode = "idle" | "pending" | "second" | "pan" | "hold" | "scroll" | "two" | "pinch" | "done";
let mode: Mode = "idle";
let first = -1, second = -1;
let startX = 0, startY = 0, lastX = 0, lastY = 0, startAt = 0;
let secondX = 0, secondY = 0, secondAt = 0, spread0 = 0, notches = 0, twoMoved = false;
let origin: Element | null = null, scrollEl: Element | null = null;
let lastTap: { x: number; y: number; at: number; target: Element | null } | null = null;

function byId(list: TouchList, id: number): Touch | undefined {
  for (let i = 0; i < list.length; i++) if (list[i].identifier === id) return list[i];
}

function click(x: number, y: number, button: 0 | 2, clicks: number): void {
  virtualMouse.moveTo(x, y, 0, 0);
  virtualMouse.press(button, NO_MODS, clicks);
  virtualMouse.release(button, NO_MODS, clicks);
  if (button === 2) virtualMouse.contextMenu(NO_MODS);
}

function start(e: TouchEvent): void {
  for (let i = 0; i < e.changedTouches.length; i++) {
    const t = e.changedTouches[i];
    if (mode === "idle") {
      first = t.identifier;
      startX = lastX = t.clientX;
      startY = lastY = t.clientY;
      startAt = e.timeStamp;
      origin = virtualMouse.targetAt(startX, startY);
      // A neighbouring HUD button (or a just-replaced menu) is a new tap, even within 40px.
      if (lastTap && lastTap.target === origin && startAt - lastTap.at < DOUBLE_MS && Math.hypot(startX - lastTap.x, startY - lastTap.y) < DOUBLE_SLOP) {
        mode = "second";
      } else {
        mode = "pending";
        lastTap = null;
        virtualMouse.moveTo(startX, startY, 0, 0); // resting a finger can show the tooltip
      }
    } else if (mode === "pending" || mode === "second") {
      mode = "two";
      second = t.identifier;
      secondX = t.clientX;
      secondY = t.clientY;
      secondAt = e.timeStamp;
      const a = byId(e.touches, first);
      spread0 = Math.hypot(secondX - (a?.clientX ?? lastX), secondY - (a?.clientY ?? lastY));
      notches = 0;
      twoMoved = false;
      lastTap = null;
    }
  }
}

function moveOne(t: Touch): void {
  const dx = t.clientX - lastX, dy = t.clientY - lastY;
  if (!dx && !dy) return;
  lastX = t.clientX;
  lastY = t.clientY;
  if (mode === "pending" || mode === "second") {
    if (Math.hypot(lastX - startX, lastY - startY) <= TAP_SLOP) return;
    if (mode === "pending" && origin?.id !== "map") {
      // Middle-drag pans only the world. A drag on a menu scrolls its actual topmost list.
      mode = "scroll";
      for (let el = origin; el; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) { scrollEl = el; break; }
      }
      if (scrollEl) scrollEl.scrollTop -= lastY - startY;
      return;
    }
    mode = mode === "second" ? "hold" : "pan";
    lastTap = null;
    virtualMouse.moveTo(startX, startY, 0, 0);
    virtualMouse.press(mode === "hold" ? 0 : 1, NO_MODS, mode === "hold" ? 1 : 0);
    virtualMouse.moveTo(lastX, lastY, lastX - startX, lastY - startY);
  } else if (mode === "pan" || mode === "hold") {
    virtualMouse.moveTo(lastX, lastY, dx, dy);
  } else if (mode === "scroll" && scrollEl) scrollEl.scrollTop -= dy;
}

function moveTwo(a: Touch, b: Touch): void {
  const spread = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  if (mode === "two") {
    if (Math.hypot(a.clientX - startX, a.clientY - startY) > TAP_SLOP || Math.hypot(b.clientX - secondX, b.clientY - secondY) > TAP_SLOP) twoMoved = true;
    const d = spread - spread0;
    if (Math.abs(d) <= PINCH_SLOP) return;
    mode = "pinch";
    spread0 += Math.sign(d) * PINCH_SLOP;
  }
  const want = Math.trunc((spread - spread0) / PINCH_NOTCH);
  if (want === notches) return;
  virtualMouse.moveTo((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2, 0, 0);
  while (notches !== want) {
    const step = Math.sign(want - notches);
    notches += step;
    virtualMouse.wheel(new WheelEvent("wheel", { deltaY: -100 * step, deltaMode: WheelEvent.DOM_DELTA_PIXEL }));
  }
}

function move(e: TouchEvent): void {
  // Include the final position from changedTouches: a quick swipe can lift between move events.
  const a = byId(e.changedTouches, first) ?? byId(e.touches, first);
  if (!a) return;
  if (mode === "two" || mode === "pinch") {
    const b = byId(e.changedTouches, second) ?? byId(e.touches, second);
    if (b) moveTwo(a, b);
  } else moveOne(a);
}

function end(e: TouchEvent): void {
  move(e);
  const up = (id: number): boolean => !!byId(e.changedTouches, id);
  if (up(first) || (second >= 0 && up(second))) {
    switch (mode) {
      case "pending":
        click(lastX, lastY, 0, 1);
        lastTap = { x: lastX, y: lastY, at: e.timeStamp, target: origin };
        break;
      case "second":
        // Snap the quick second click ON the first. Use the touches' timestamps, not a timer
        // racing the lift or the time a slow render frame got round to delivering the events.
        if (lastTap && e.timeStamp - startAt < HOLD_MS) click(lastTap.x, lastTap.y, 0, 2);
        else click(startX, startY, 0, 1);
        lastTap = null;
        break;
      case "pan": virtualMouse.release(1, NO_MODS, 0); break;
      case "hold": virtualMouse.release(0, NO_MODS, 1); break;
      case "two":
        if (!twoMoved) {
          const together = secondAt - startAt < TOGETHER_MS;
          click(together ? (startX + secondX) / 2 : startX, together ? (startY + secondY) / 2 : startY, 2, 1);
        }
        break;
    }
    mode = "done"; // no click from the remaining finger after a right tap or pinch
  }
  if (!e.touches.length) reset();
}

function reset(): void {
  mode = "idle";
  first = second = -1;
  origin = scrollEl = null;
}

function cancel(): void {
  if (mode === "hold" || mode === "pan") virtualMouse.cancel(mode === "hold" ? 0 : 1);
  lastTap = null;
  reset();
}

// Reserve capture order BEFORE startGamepad, but leave every event (and every default action)
// alone at the load gate. Other shells and ordinary browsers install no listeners at all.
if (eligible) {
  const listen = (type: string, fn: (e: TouchEvent) => void): void => {
    window.addEventListener(type, (event) => {
      if (!on || !event.isTrusted) return;
      event.preventDefault(); // suppress WebKit's compatibility click; only our mouse is sent
      virtualMouse.fromTouch(() => fn(event as TouchEvent));
    }, { capture: true, passive: false });
  };
  listen("touchstart", start);
  listen("touchmove", move);
  listen("touchend", end);
  listen("touchcancel", (e) => { cancel(); if (e.touches.length) mode = "done"; });
  const interrupt = (): void => { if (on) virtualMouse.fromTouch(cancel); };
  window.addEventListener("blur", interrupt);
  document.addEventListener("visibilitychange", () => { if (document.hidden) interrupt(); });
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "pointerover", "pointerout", "pointerenter", "pointerleave", "gotpointercapture", "lostpointercapture"] as const) {
    window.addEventListener(type, (e) => {
      if (on && e.isTrusted && e.pointerType === "touch") e.stopImmediatePropagation();
    }, true);
  }
  for (const type of ["mousedown", "mouseup", "mousemove", "click", "dblclick", "contextmenu"] as const) {
    window.addEventListener(type, (e) => {
      const caps = (e as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } }).sourceCapabilities;
      if (on && e.isTrusted && ((e as PointerEvent).pointerType === "touch" || caps?.firesTouchEvents)) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    }, true);
  }
}
