// No game data, WebView or compile-output directory required. Drive the iOS listeners with
// timestamped TouchLists; inspect the events the REAL gamepad cursor delivered to the page.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');
const modules = Object.fromEntries(['touchControls', 'gamepad', 'inputSource'].map(name => [name,
  ts.transpileModule(readFileSync(join(__dirname, '../src/ui', `${name}.ts`), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText,
]));

function page(platform, maxTouchPoints) {
  const listeners = new Map(), trace = [], cache = {};
  const window = {
    innerWidth: 800, innerHeight: 400, ow3native: platform ? { platform } : undefined,
    addEventListener(type, fn) { listeners.set(type, [...(listeners.get(type) || []), fn]); },
  };
  class Event {
    constructor(type, init) { Object.assign(this, { type, isTrusted: false, defaultPrevented: false, stopped: false }, init); }
    preventDefault() { this.defaultPrevented = true; }
    stopImmediatePropagation() { this.stopped = true; }
  }
  const send = e => { for (const fn of listeners.get(e.type) || []) { fn(e); if (e.stopped) break; } return e; };
  class Element {
    classList = { add() {}, remove() {}, toggle() {} }; style = {}; isConnected = true;
    constructor(id, parentElement) { Object.assign(this, { id, parentElement }); }
    append(...els) { for (const el of els) el.parentElement = this; }
    appendChild(el) { this.append(el); }
    contains(el) { return !!el && (el === this || this.contains(el.parentElement)); }
    closest() { return null; }
    removeAttribute() {}
    dispatchEvent(e) { send(e); if (!e.stopped) trace.push({ target: this.id, e }); return !e.defaultPrevented; }
  }
  const html = new Element('html'), body = new Element('body', html), world = new Element('map', body), menu = new Element('list', body);
  Object.assign(menu, { scrollTop: 0, clientHeight: 50, scrollHeight: 100 });
  const doc = { documentElement: html, body, activeElement: body, addEventListener() {}, createElement: () => new Element(), elementsFromPoint: x => [x < 600 ? world : menu, body] };
  function load(name) {
    if (cache[name]) return cache[name];
    const exports = cache[name] = {};
    if (modules[name]) runInNewContext(modules[name], {
      exports, require: path => load(path.slice(2)), window, document: doc, navigator: { maxTouchPoints },
      Element, HTMLElement: Element, MouseEvent: Event, PointerEvent: Event, WheelEvent: Event,
      getComputedStyle: el => ({ overflowY: el === menu ? 'auto' : 'visible', cursor: 'default' }),
      performance: { now: () => 1000 }, // all delivered in the SAME frame, however far apart the touches were
    });
    return exports;
  }
  const touch = load('touchControls');
  const event = (type, init) => send(new Event(type, { isTrusted: true, ...init }));
  return { touch, menu, event, listeners, trace,
    finger: (type, timeStamp, touches, changedTouches) => event('touch' + type, { timeStamp, touches, changedTouches }),
    events: type => trace.filter(r => r.e.type === type).map(r => r.e),
  };
}
const finger = (identifier, clientX, clientY = 40) => ({ identifier, clientX, clientY });
const a = finger(7, 100), b = finger(3, 180);
for (const [platform, points] of [['ios', 0], [undefined, 5], ['desktop', 5], ['android', 5]]) {
  const p = page(platform, points);
  p.touch.enableGameTouch();
  assert.equal(p.touch.touchControlsOn(), false);
  assert.equal(p.listeners.size, 0, 'no hooks on other shells, browsers or touchless devices');
}
const p = page('ios', 5);
const fire = p.finger;
const tap = (t, point, duration = 30) => { fire('start', t, [point], [point]); fire('end', t + duration, [], [point]); };
const clear = () => { p.trace.length = 0; };
const pressed = () => p.events('pointerdown').map(e => [e.button, e.clientX, e.clientY]);
const details = () => p.events('pointerup').map(e => e.detail);
// At the load gate even a trusted WebKit touch-generated click can reach the native chooser.
assert.equal(fire('start', 0, [a], [a]).defaultPrevented, false);
assert.equal(fire('end', 20, [], [a]).defaultPrevented, false);
for (const type of ['pointerdown', 'pointerup', 'click']) assert.equal(p.event(type, { pointerType: 'touch' }).stopped, false);
assert.equal(p.trace.length, 0);
p.touch.enableGameTouch(); p.touch.enableGameTouch();
assert.equal(p.touch.touchControlsOn(), true);
assert.equal(p.event('pointerdown', { pointerType: 'touch' }).stopped, true);
assert.equal(p.event('pointerdown', { pointerType: 'mouse' }).stopped, false);
assert.equal(p.event('click', { pointerType: 'touch' }).stopped, true);
assert.equal(p.event('click', { isTrusted: false, pointerType: 'mouse' }).stopped, false);

// Slightly off-position second tap, or one held still too long. No wall-clock timer is involved.
tap(100, a); tap(410, finger(8, 111), 130);
assert.deepEqual(pressed(), [[0, 100, 40], [0, 100, 40]]);
assert.deepEqual(details(), [1, 2]); assert.equal(p.events('dblclick').length, 1);
clear(); tap(1000, a); tap(1140, a, 270); tap(2200, a);
assert.deepEqual(details(), [1, 1, 1]); assert.equal(p.events('dblclick').length, 0);

// Together: midpoint. Staggered: first finger aims. Either finger can lift first.
for (const [t, delay, expectedX] of [[3000, 0, 140], [4000, 160, 100]]) {
  clear();
  if (!delay) fire('start', t, [a, b], [a, b]);
  else { fire('start', t, [a], [a]); fire('start', t + delay, [a, b], [b]); }
  fire('end', t + 200, [a], [b]); fire('end', t + 220, [], [a]);
  assert.deepEqual(pressed(), [[2, expectedX, 40]]); assert.equal(p.events('contextmenu').length, 1);
  assert.equal(p.events('click').length, 0);
}
// A world drag uses middle, with real movement deltas. A tap-drag uses left and stays captured
// by the world even when the finger ends over another surface.
clear(); fire('start', 5000, [a], [a]);
const drag = finger(7, 130, 51);
fire('move', 5030, [drag], [drag]); fire('end', 5070, [], [drag]);
assert.deepEqual(pressed(), [[1, 100, 40]]);
assert.deepEqual(p.events('pointermove').filter(e => e.buttons === 4).map(e => [e.movementX, e.movementY]), [[30, 11]]);
assert.equal(p.events('pointerup')[0].buttons, 0); assert.equal(p.events('click').length, 0);
clear(); tap(6000, a); clear(); fire('start', 6100, [a], [a]); fire('move', 6400, [drag], [drag]); fire('end', 6500, [], [finger(7, 610)]);
assert.deepEqual(pressed(), [[0, 100, 40]]);
assert.ok(p.events('pointermove').some(e => e.buttons === 1 && e.clientX === 610));
assert.equal(p.trace.find(r => r.e.type === 'pointerup').target, 'map');

// Pinch out and back one notch; the moving midpoint aims the wheel, lifting never orders.
clear(); fire('start', 7000, [a, b], [a, b]);
const wide = finger(3, 244); fire('move', 7030, [a, wide], [wide]); fire('move', 7060, [a, b], [b]);
fire('end', 7090, [b], [a]); fire('end', 7100, [], [b]);
assert.deepEqual(p.events('wheel').map(e => [e.deltaY, e.clientX]), [[-100, 172], [100, 140]]);
assert.deepEqual(pressed(), []);
// Cancel (or background) is not a click/box; the next gesture starts without a held button.
for (const [interrupt, t] of [['cancel', 8000], ['blur', 9000]]) {
  clear(); tap(t, a); clear(); fire('start', t + 100, [a], [a]); fire('move', t + 130, [drag], [drag]);
  if (interrupt === 'blur') p.event('blur'); else fire('cancel', t + 150, [], [drag]);
  assert.equal(p.events('pointercancel')[0].buttons, 0); assert.equal(p.events('click').length, 0);
  clear(); tap(t + 500, b); assert.deepEqual(details(), [1]);
}
clear(); const row = finger(7, 620, 90), rowUp = finger(7, 620, 60);
fire('start', 10000, [row], [row]); fire('end', 10060, [], [rowUp]);
assert.equal(p.menu.scrollTop, 30); assert.deepEqual(pressed(), []);
console.log('iOS touch: native gate, platform isolation, taps, right orders, pan, box capture, pinch, scroll and interruption passed');
