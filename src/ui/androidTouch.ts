import { usesKxxyControls } from '../platform/kxxy';
import { androidMatch } from './androidMatch';
import { anyModalOpen } from './modal';
import { KxxyMobile } from './kxxy/mobile';
import { ZOOM_RANGE, type ControlsState } from './kxxy/state';
import { installAutoTouch } from './kxxy/autoTouch';
import './androidTouch.css';
import { createBrowserControls } from './browserControls';
import { RtsGesture } from './kxxy/rtsGesture';

type Point = { x: number; y: number };
export type NativeEvent = ControlsState | { type: 'key'; key: string; code: number; down: boolean } | { type: 'mouse'; button: number } | { type: 'release' };
interface NativeHost { controlsState(): string; controlsVisible(show: boolean): void; controlsFeedback(): void; controlsReleased?(): void; controlsUpdated?(state: ControlsState): void }

/** KXXY 0.5.921 (62305762) input transport. The ball, panel, keys and editors are the original
 * Android views; this file connects their events to OpenWar3's existing input path.
 * Gesture ordering follows RtsGestureListener, including one-tap placement, double
 * tap secondary click, held box selection and pan-speed/zoom settings. */
export async function startAndroidTouch(): Promise<void> {
  if (!usesKxxyControls()) return;
  const win = window as unknown as { AndroidHost: NativeHost; ow3NativeControls: (event: NativeEvent) => void };
  const host = win.AndroidHost ?? await createBrowserControls(event => win.ow3NativeControls?.(event));
  document.documentElement.classList.add('android-app');
  let state = JSON.parse(host.controlsState()) as ControlsState;
  let visible = false, lastHost = androidMatch, lastTap = { x: -100, y: -100, at: 0 };
  const held = new Map<number, { key: string; code: string }>();
  const modifiers = () => ({ shiftKey: held.has(59) || held.has(60), ctrlKey: held.has(129) || held.has(130), altKey: held.has(57) || held.has(58) });
  const live = () => !!androidMatch?.canAct() && !anyModalOpen() && !document.hidden && !state.editingControls;
  const mapKey = (key: string, n: number): { key: string; code: string } => {
    if (n >= 29 && n <= 54) return { key: String.fromCharCode(n + 68), code: 'Key' + String.fromCharCode(n + 36) };
    if (n >= 7 && n <= 16) return { key: String(n - 7), code: 'Digit' + (n - 7) };
    if (n >= 144 && n <= 153) return { key: String(n - 144), code: 'Numpad' + (n - 144) };
    if (n >= 131 && n <= 142) return { key: 'F' + (n - 130), code: 'F' + (n - 130) };
    const names: Record<number, [string, string]> = { 19: ['ArrowUp','ArrowUp'],20:['ArrowDown','ArrowDown'],21:['ArrowLeft','ArrowLeft'],22:['ArrowRight','ArrowRight'],
      59:['Shift','ShiftLeft'],60:['Shift','ShiftRight'],129:['Control','ControlLeft'],130:['Control','ControlRight'],57:['Alt','AltLeft'],58:['Alt','AltRight'],
      61:['Tab','Tab'],62:[' ','Space'],66:['Enter','Enter'],67:['Backspace','Backspace'],111:['Escape','Escape'],112:['Delete','Delete'],124:['Insert','Insert'],
      68:['`','Backquote'],69:['-','Minus'],70:['=','Equal'],71:['[','BracketLeft'],72:[']','BracketRight'],73:['\\','Backslash'],74:[';','Semicolon'],75:["'",'Quote'],76:['/','Slash'],55:[',','Comma'],56:['.','Period'],
      92:['PageUp','PageUp'],93:['PageDown','PageDown'],122:['Home','Home'],123:['End','End'],154:['/','NumpadDivide'],155:['*','NumpadMultiply'],156:['-','NumpadSubtract'],157:['+','NumpadAdd'],158:['.','NumpadDecimal'],160:['Enter','NumpadEnter'] };
    const pair = names[n]; return pair ? { key: pair[0], code: pair[1] } : { key, code: key };
  };
  const keyEvent = (pair: { key: string; code: string }, down: boolean) => {
    document.body.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { ...pair, ...modifiers(), bubbles: true, cancelable: true }));
  };
  const tapKey = (key: string) => { keyEvent({ key, code: key }, true); keyEvent({ key, code: key }, false); };
  const mobile = new KxxyMobile(() => state, live, tapKey, () => host.controlsFeedback(), () => host.controlsUpdated?.(state));
  // MeleeUIInput.pressCommandCardKey / LolCommandGrid own QWERGCFD in LOL mode. Capture before
  // GameHud's legacy hotkey handler, including for Android keys dispatched from the native ball.
  window.addEventListener('keydown', e => {
    const target = e.target;
    const typing = target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
    if (typing || e.altKey || e.ctrlKey || e.metaKey) return;
    if (mobile.pressLolKey?.(e.code, e.repeat)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  const points = new Map<number, Point>();
  let canvas: HTMLCanvasElement | null = null, mouseButton = 0, dragging = false, multi = false;
  let start = { x: 0, y: 0 }, previous = start, distance = 0, lastPoint = { x: innerWidth / 2, y: innerHeight / 2 };
  let twoStart = 0, twoStartMid = { x: 0, y: 0 }, twoStartDist = 0, twoMoved = false, twoConsumed = false;
  let gesture: RtsGesture | null = null, armTimer = 0;
  let dragKind: 'aim' | 'box' | 'pan' | null = null;
  const anchor = document.createElement('div'); anchor.className = 'rts-select-anchor'; anchor.textContent = '拖动框选'; anchor.hidden = true; document.body.append(anchor);
  const clearArm = () => { window.clearTimeout(armTimer); anchor.hidden = true; };
  const sendMouse = (target: HTMLElement, type: string, p: Point, button: number, buttons: number, prev: Point, id: number): void => {
    const event = new PointerEvent(type, { pointerType: 'mouse', pointerId: id, isPrimary: true, clientX: p.x, clientY: p.y,
      movementX: p.x - prev.x, movementY: p.y - prev.y, button, buttons, ...modifiers(), view: window, bubbles: true, cancelable: true });
    const rect = target.getBoundingClientRect();
    Object.defineProperties(event, { offsetX: { value: (p.x - rect.left) * target.clientWidth / rect.width }, offsetY: { value: (p.y - rect.top) * target.clientHeight / rect.height } });
    target.dispatchEvent(event);
  };
  const pointer = (type: string, p: Point, buttons: number): void => {
    const target = canvas ?? document.querySelector<HTMLCanvasElement>('#map'); if (!target) return;
    sendMouse(target, type, p, mouseButton, buttons, previous, 1); previous = p;
  };
  const auto = installAutoTouch(() => state, () => visible && live(), sendMouse, () => host.controlsFeedback(), down => {
    const shift = {key: 'Shift', code: 'ShiftLeft'};
    if (down) held.set(59, shift); else held.delete(59);
    keyEvent(shift, down);
  }, () => host.controlsUpdated?.(state), anchor);
  const click = (p: Point, button: number): void => { mouseButton = button; pointer('pointerdown', p, button === 2 ? 2 : button === 1 ? 4 : 1); pointer('pointerup', p, 0); };
  const release = (): void => {
    auto.cancel(); mobile.release();
    clearArm(); gesture = null;
    if (canvas && dragging && dragKind === 'box') pointer('pointercancel', previous, 0);
    if (canvas) for (const id of points.keys()) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    points.clear(); canvas = null; dragging = multi = false; dragKind = null; twoMoved = twoConsumed = false;
    for (const [n, pair] of held) { held.delete(n); keyEvent(pair, false); }
    host.controlsReleased?.();
  };
  win.ow3NativeControls = event => {
    if (event.type === 'release') { release(); return; }
    if (event.type === 'state') {
      if (state.scheme !== event.scheme) { release(); lastTap.at = 0; }
      const zoom = state.viewZoom; state = event;
      if (state.viewZoom !== zoom) androidMatch?.zoom(state.viewZoom);
      mobile.layout(); return;
    }
    if (event.type === 'key') {
      if (event.down && !live()) return;
      const pair = mapKey(event.key, event.code);
      if (event.down) held.set(event.code, pair); else held.delete(event.code);
      keyEvent(pair, event.down);
    } else if (live()) click(lastPoint, event.button === 1 ? 2 : event.button === 2 ? 1 : 0);
  };
  document.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || state.scheme === 'Mouse' || state.scheme === 'AutoLR' || !(e.target instanceof HTMLCanvasElement) || e.target.id !== 'map' || !visible) return;
    e.preventDefault(); e.stopImmediatePropagation(); if (!live()) return;
    canvas = e.target; canvas.setPointerCapture(e.pointerId); points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (points.size === 1) {
      clearArm(); start = previous = lastPoint = { x: e.clientX, y: e.clientY }; dragging = multi = false;
      gesture = state.scheme === 'RTS' ? new RtsGesture(start.x, start.y, performance.now(), state.boxHoldMs) : null;
      pointer('pointermove', start, 0);
      if (gesture) armTimer = window.setTimeout(() => {
        if (gesture?.arm(performance.now()) && points.size === 1 && live() && !androidMatch?.targeting()) {
          anchor.style.left = start.x + 'px'; anchor.style.top = start.y + 'px'; anchor.hidden = false; host.controlsFeedback();
        }
      }, state.boxHoldMs + 1);
    }
    else if (points.size === 2) {
      clearArm(); gesture = null;
      if (dragging && dragKind === 'box') pointer('pointercancel', previous, 0); multi = true; dragging = false; dragKind = null;
      const [a, b] = [...points.values()];
      previous = twoStartMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      distance = twoStartDist = Math.hypot(a.x - b.x, a.y - b.y);
      twoStart = e.timeStamp || performance.now(); twoMoved = false; twoConsumed = false;
    }
  }, { capture: true, passive: false });
  document.addEventListener('pointermove', e => {
    if (e.pointerType !== 'touch' || !points.has(e.pointerId)) return;
    e.preventDefault(); e.stopImmediatePropagation(); points.set(e.pointerId, { x: e.clientX, y: e.clientY }); lastPoint = { x: e.clientX, y: e.clientY };
    if (points.size >= 2) {
      const [a, b] = [...points.values()], p = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const next = Math.hypot(a.x - b.x, a.y - b.y);
      if (Math.hypot(p.x - twoStartMid.x, p.y - twoStartMid.y) > 10 || Math.abs(next - twoStartDist) > 10) twoMoved = true;
      const invert = state.invertScreenDrag ? -1 : 1;
      androidMatch?.pan((p.x - previous.x) * state.panSpeed * invert, (p.y - previous.y) * state.panSpeed * invert); previous = p;
      if (distance > 0 && next > 0) {
        const ratio = next / distance;
        if (Math.abs(ratio - 1) > 0.004) {
          state.viewZoom = Math.max(ZOOM_RANGE[0], Math.min(ZOOM_RANGE[1], state.viewZoom * Math.pow(ratio, 0.72)));
          androidMatch?.zoom(state.viewZoom);
        }
      }
      distance = next;
    } else if (!multi) {
      if (!dragging && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) {
        const intent = gesture?.move(e.clientX, e.clientY, performance.now());
        const targeting = !!androidMatch?.targeting();
        dragKind = targeting ? 'aim' : intent === 'box' ? 'box' : 'pan';
        mouseButton = dragKind === 'box' ? 0 : 1;
        clearArm(); dragging = true;
        if (dragKind === 'box') { pointer('pointermove', start, 0); pointer('pointerdown', start, 1); }
      }
      if (dragging) {
        if (dragKind === 'pan') { const invert = state.invertScreenDrag ? -1 : 1; androidMatch?.pan((e.clientX - previous.x) * state.panSpeed * invert, (e.clientY - previous.y) * state.panSpeed * invert); previous = lastPoint; }
        else if (dragKind === 'box') pointer('pointermove', lastPoint, 1);
        else if (dragKind === 'aim') {
          const aimPt = androidMatch?.placingBuilding() ? { x: lastPoint.x, y: Math.max(0, lastPoint.y - 56) } : lastPoint;
          pointer('pointermove', aimPt, 0);
        }
      }
    }
  }, { capture: true, passive: false });
  const up = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch' || !points.has(e.pointerId)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    clearArm();
    lastPoint = { x: e.clientX, y: e.clientY };
    if (e.type === 'pointercancel' || !live()) { if (dragging && dragKind === 'box') pointer('pointercancel', previous, 0); }
    else if (multi) {
      // KXXY RtsGestureListener.twoFingerTap: quick two-finger tap cancels armed spell/building/drag.
      if (!twoMoved && !twoConsumed && (e.timeStamp || performance.now()) - twoStart <= 250) {
        twoConsumed = true;
        if (androidMatch?.targeting()) {
          host.controlsFeedback();
          if (androidMatch.rpgCancelArmed) androidMatch.rpgCancelArmed();
          else tapKey('Escape');
        }
      }
    }
    else if (dragging) {
      if (dragKind === 'aim') {
        const aimPt = androidMatch?.placingBuilding() ? { x: lastPoint.x, y: Math.max(0, lastPoint.y - 56) } : lastPoint;
        pointer('pointermove', aimPt, 0);
        if (!androidMatch?.placingBuilding()) androidMatch?.aim(aimPt.x, aimPt.y);
      }
      else if (dragKind === 'box') pointer('pointerup', lastPoint, 0);
    }
    else {
      const p = { x: e.clientX, y: e.clientY }, now = performance.now();
      const heldArm = !!gesture?.arm(now);
      if (androidMatch?.targeting()) androidMatch.aim(p.x, p.y);
      else {
        click(p, state.right ? 2 : 0);
        if (heldArm) lastTap.at = 0;
        else if (!state.right && now - lastTap.at < 300 && Math.hypot(p.x-lastTap.x,p.y-lastTap.y) < 24) { click(p, 2); lastTap.at = 0; }
        else lastTap = { ...p, at: now };
      }
    }
    if (canvas?.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    points.delete(e.pointerId); if (!points.size) { canvas = null; dragging = multi = false; dragKind = null; gesture = null; twoMoved = twoConsumed = false; host.controlsUpdated?.(state); }
  };
  document.addEventListener('pointerup', up, { capture: true, passive: false });
  document.addEventListener('pointercancel', up, { capture: true, passive: false });
  document.addEventListener('lostpointercapture', e => { if (e.pointerType === 'touch' && points.has(e.pointerId)) release(); }, true);
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
  window.addEventListener('resize', () => mobile.layout());
  window.setInterval(() => {
    const show = document.body.classList.contains('in-game') && !document.hidden;
    if (show !== visible) { visible = show; host.controlsVisible(show); if (!show) release(); }
    if (androidMatch !== lastHost) { release(); lastHost = androidMatch; androidMatch?.zoom(state.viewZoom); mobile.layout(); }
    auto.update();
    if (!live()) mobile.release();
    mobile.update(show && (live() || !!state.editingControls));
  }, 100);
}
