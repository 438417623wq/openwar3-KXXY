// In-memory input regression for the KXXY iOS port (docs/ios.md, "KXXY 操控").
// docs/android.md describes the generic TouchEvent layer; platform/kxxy.ts deliberately
// excludes KXXY hosts from it. Run the real platform gate, both input layers and gestures;
// only the DOM, clocks, game endpoints and overlay rendering are stand-ins. No build output,
// game data, WebView, network or real timers are needed.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join, posix } = require('node:path');
const { createContext, runInContext } = require('node:vm');
const ts = require('typescript');
const modules = new Map([
  'render/mobilePerf', 'platform/kxxy', 'ui/touchControls', 'ui/androidTouch', 'ui/androidMatch',
  'ui/kxxy/state', 'ui/kxxy/rtsGesture', 'ui/kxxy/autoTouch',
].map(name => [name, ts.transpileModule(readFileSync(join(__dirname, '../../src', `${name}.ts`), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText]));

function page(config = {}) {
  const trace = [], generic = [], pans = [], zooms = [], aims = [], autoTargets = [];
  const timeouts = new Map(), intervals = new Map(), cache = new Map();
  let now = 1000, nextId = 0, browserStarts = 0, hostReads = 0, mobileStarts = 0, browserSend;
  let modal = false, targeting = false;
  // Deliberate test settings, not assertions about the shipped defaults.
  let state = { type: 'state', scheme: 'RTS', panSpeed: 1, boxHoldMs: 250,
    viewZoom: 1, right: false, invertScreenDrag: false, editingControls: false };
  class Event {
    constructor(type, init = {}) {
      Object.assign(this, { type, isTrusted: false, bubbles: false, cancelable: false,
        defaultPrevented: false, stopped: false, timeStamp: now }, init);
    }
    preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
    stopImmediatePropagation() { this.stopped = true; }
  }
  class Target {
    listeners = new Map(); parentNode = null;
    addEventListener(type, fn, options) {
      const entries = this.listeners.get(type) || [];
      entries.push({ fn, capture: options === true || !!options?.capture });
      this.listeners.set(type, entries);
    }
    dispatchEvent(e) {
      e.target = this;
      const path = [];
      for (let node = this; node; node = node.parentNode) path.push(node);
      const deliver = (node, capture) => {
        e.currentTarget = node;
        for (const entry of node.listeners.get(e.type) || []) {
          if (e.stopped) break;
          if (entry.capture === capture) entry.fn(e);
        }
      };
      // Window capture MUST run before document capture: that is the regression being pinned.
      for (const node of [...path].reverse()) deliver(node, true);
      for (const node of path) if (node === this || e.bubbles) deliver(node, false);
      return !e.defaultPrevented;
    }
  }
  class Element extends Target {
    id = ''; style = {}; children = []; attrs = {}; captures = new Set();
    clientWidth = 800; clientHeight = 400;
    constructor() {
      super();
      const classes = new Set();
      this.classList = { add: name => classes.add(name), remove: name => classes.delete(name),
        contains: name => classes.has(name), toggle: (name, force = !classes.has(name)) => {
          if (force) classes.add(name); else classes.delete(name); return force;
        } };
    }
    append(...children) { for (const child of children) { this.children.push(child); child.parentNode = this; } }
    get parentElement() { return this.parentNode instanceof Element ? this.parentNode : null; }
    closest(selectors) {
      for (let el = this; el instanceof Element; el = el.parentElement) {
        if (selectors.split(',').some(s => {
          s = s.trim();
          return s === '#' + el.id || (s.startsWith('.') && el.classList.contains(s.slice(1))) ||
            (s === '[data-native-touch="true"]' && el.attrs['data-native-touch'] === 'true');
        })) return el;
      }
      return null;
    }
    setAttribute(name, value) { this.attrs[name] = value; }
    getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; }
    setPointerCapture(id) { this.captures.add(id); }
    hasPointerCapture(id) { return this.captures.has(id); }
    releasePointerCapture(id) { this.captures.delete(id); }
  }
  class Canvas extends Element {}
  const window = new Target(), document = new Target(); document.parentNode = window;
  const html = new Element(), body = new Element(), map = new Canvas(), gate = new Element(), hud = new Element();
  html.parentNode = document; html.append(body); body.append(map, gate, hud); map.id = 'map';
  gate.setAttribute('data-native-touch', 'true');
  Object.assign(document, { documentElement: html, body, hidden: false,
    createElement: () => new Element(), getElementById: id => id === 'map' ? map : null,
    querySelector: selector => selector === '#map' ? map :
      selector === 'meta[name="ow3-android-browser"]' && config.browserMarker ? {} : null,
    elementFromPoint: x => x < 600 ? map : hud,
  });
  const visibility = [], updates = [];
  const host = { controlsState: () => { hostReads++; return JSON.stringify(state); },
    controlsVisible: show => visibility.push(show), controlsFeedback() {}, controlsReleased() {},
    controlsUpdated: value => updates.push({ ...value }),
  };
  Object.assign(window, { innerWidth: 800, innerHeight: 400,
    ow3native: config.platform ? { platform: config.platform } : undefined,
    setTimeout: (fn, delay = 0) => { const id = ++nextId; timeouts.set(id, { fn, at: now + delay }); return id; },
    clearTimeout: id => timeouts.delete(id),
    setInterval: fn => { const id = ++nextId; intervals.set(id, fn); return id; },
  });
  if (config.androidHost) window.AndroidHost = host;
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    map.addEventListener(type, e => trace.push(e));
  }
  for (const type of ['keydown', 'keyup']) body.addEventListener(type, e => trace.push(e));
  const virtualMouse = { shown: () => false };
  for (const method of ['moveTo', 'press', 'release', 'contextMenu', 'wheel']) {
    virtualMouse[method] = (...args) => generic.push({ method, args });
  }
  const stubs = new Map([
    ['@capacitor/core', { Capacitor: { isNativePlatform: () => !!config.native } }],
    ['ui/gamepad', { matchHost: () => null, virtualMouse }],
    ['ui/modal', { anyModalOpen: () => modal }],
    ['ui/kxxy/mobile', { KxxyMobile: class {
      constructor() { mobileStarts++; } layout() {} release() {} update() {}
    } }],
    ['ui/browserControls', { createBrowserControls: async send => { browserStarts++; browserSend = send; return host; } }],
    ['ui/androidTouch.css', {}],
  ]);
  const context = createContext({ window, document, URLSearchParams,
    location: new URL((config.origin || 'https://example.test') + '/' + (config.search || '')),
    navigator: { maxTouchPoints: config.points ?? 5 },
    matchMedia: query => ({ matches: query === '(pointer: coarse)' ? !!config.coarse : !!config.fine }),
    Element, HTMLElement: Element, HTMLCanvasElement: Canvas,
    PointerEvent: Event, KeyboardEvent: Event, MouseEvent: Event, WheelEvent: Event,
    innerWidth: 800, innerHeight: 400, performance: { now: () => now },
    setTimeout: window.setTimeout, clearTimeout: window.clearTimeout,
  });
  function load(name) {
    if (stubs.has(name)) return stubs.get(name);
    if (cache.has(name)) return cache.get(name);
    assert.ok(modules.has(name), `Unexpected import: ${name}`);
    const exports = {}; cache.set(name, exports);
    const evaluate = runInContext(`(function(exports, require) {\n${modules.get(name)}\n})`, context,
      { filename: join(__dirname, '../../src', `${name}.ts`) });
    evaluate(exports, path => load(path.startsWith('.') ? posix.normalize(posix.join(posix.dirname(name), path)) : path));
    return exports;
  }
  const fire = (target, type, init = {}) => {
    const event = new Event(type, { isTrusted: true, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event); return event;
  };
  assert.equal(load('render/mobilePerf').mobilePerf(), ['ios', 'android'].includes(config.platform), 'phone performance follows the native bridge');
  const touch = load('ui/touchControls'), platform = load('platform/kxxy'), android = load('ui/androidTouch');
  const match = { canAct: () => true, targeting: () => targeting, placingBuilding: () => false,
    autoButton: (x, y) => { autoTargets.push([x, y]); return 2; },
    aim: (x, y) => aims.push([x, y]), pan: (x, y) => pans.push([x, y]), zoom: value => zooms.push(value),
  };
  const tick = () => { for (const fn of intervals.values()) fn(); };
  return { window, document, html, body, map, gate, hud, touch, platform, android,
    trace, generic, pans, zooms, aims, autoTargets, intervals, timeouts, visibility, updates, fire,
    get browserStarts() { return browserStarts; }, get hostReads() { return hostReads; }, get mobileStarts() { return mobileStarts; },
    set modal(value) { modal = value; }, set targeting(value) { targeting = value; },
    startMatch() { load('ui/androidMatch').setAndroidMatch(match); body.classList.add('in-game'); tick(); },
    tick,
    controls(event) { (browserSend || window.ow3NativeControls)(event); },
    change(patch) { state = { ...state, ...patch }; this.controls(state); },
    pointer(type, at, x = 100, y = 40, id = 7, target = map, clock = at) {
      now = clock;
      return fire(target, 'pointer' + type, { pointerType: 'touch', pointerId: id, timeStamp: at, clientX: x, clientY: y });
    },
    timers(at) {
      now = at;
      for (const [id, timer] of timeouts) if (timer.at <= now) { timeouts.delete(id); timer.fn(); }
    },
    events: type => trace.filter(e => e.type === type),
    clear() { trace.length = generic.length = pans.length = zooms.length = aims.length = autoTargets.length = 0; },
  };
}
const pressed = p => p.events('pointerdown').map(e => [e.button, e.clientX, e.clientY]);
const tap = (p, at, x = 100, y = 40) => { p.pointer('down', at, x, y); p.pointer('up', at + 30, x, y); };
const passes = (event, label) => {
  assert.equal(event.stopped, false, label); assert.equal(event.defaultPrevented, false, label);
};
function gatePasses(p) {
  for (const type of ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'click']) {
    passes(p.fire(p.gate, type, { pointerType: 'touch', sourceCapabilities: { firesTouchEvents: true } }),
      `${type}: native chooser and launcher keep their genuine input`);
  }
}
const IOS = { platform: 'ios', native: true, coarse: true, search: '?touch' };
const ANDROID = { platform: 'android', native: true, coarse: true, search: '?touch',
  origin: 'https://appassets.androidplatform.net', androidHost: true };

async function isolation() {
  // The real platform/kxxy.ts is loaded, not a stub returning the expected answer.
  const cases = [
    ['iOS KXXY (even with ?touch)', IOS, true, false],
    ['iOS KXXY without reported touch points', { ...IOS, points: 0 }, true, false],
    ['Android KXXY WebView', ANDROID, true, false],
    ['Android KXXY loopback browser', { origin: 'http://127.0.0.1:4321', browserMarker: true, coarse: true }, true, false],
    ['desktop KXXY preview wins over ?touch', { search: '?kxxy&touch', points: 0 }, true, false],
    ['desktop browser', { points: 0, fine: true }, false, false],
    ['desktop shell with touch hardware', { platform: 'desktop', fine: true }, false, false],
    ['hybrid fine/coarse browser', { fine: true, coarse: true }, false, false],
    ['ordinary coarse browser', { coarse: true }, false, true],
    ['generic ?touch override', { search: '?touch', fine: true }, false, true],
    ['ordinary Capacitor Android', { platform: 'android', native: true }, false, true],
    ['touchless Capacitor Android', { platform: 'android', native: true, points: 0 }, false, false],
    ['appassets without AndroidHost', { origin: ANDROID.origin, coarse: true }, false, true],
    ['AndroidHost on an unrelated origin', { androidHost: true, fine: true }, false, false],
    ['loopback without service marker', { origin: 'http://127.0.0.1:4321', coarse: true }, false, true],
    ['service marker on an unrelated origin', { browserMarker: true, fine: true }, false, false],
  ];
  for (const [name, config, kxxy, generic] of cases) {
    const p = page(config);
    assert.equal(p.platform.usesKxxyControls(), kxxy, name);
    assert.equal(p.touch.touchControlsOn(), generic, name);
    assert.equal(p.html.classList.contains('touch-controls'), generic, name);
    if (!generic) assert.equal(p.window.listeners.size, 0, `${name}: no generic capture hooks`);
    assert.equal(p.document.listeners.size, 0, `${name}: KXXY waits for startup`);
    gatePasses(p);
    const before = p.window.listeners.size;
    await p.android.startAndroidTouch();
    assert.equal(p.browserStarts, Number(kxxy && !config.androidHost), `${name}: browser/native host selection`);
    assert.equal(p.hostReads, Number(kxxy), name);
    assert.equal(p.mobileStarts, Number(kxxy), name);
    assert.equal(p.intervals.size, Number(kxxy) + Number(generic), name);
    assert.equal(p.html.classList.contains('android-app'), kxxy, name);
    gatePasses(p);
    if (kxxy) {
      // Before a match, neither KXXY nor the generic layer consumes the launcher's input.
      passes(p.pointer('down', 100), name); passes(p.pointer('up', 130), name);
      p.startMatch(); assert.deepEqual(p.visibility, [true], name); p.clear();
      const down = p.pointer('down', 1000), up = p.pointer('up', 1030);
      assert.ok(down.stopped && down.defaultPrevented && up.stopped && up.defaultPrevented, name);
      assert.deepEqual(pressed(p), [[0, 100, 40]], `${name}: exactly one KXXY click reaches the map`);
      assert.equal(p.events('pointerup').length, 1, name);
      assert.ok(p.trace.every(e => !e.isTrusted && e.pointerType === 'mouse'), `${name}: no raw touch leaks`);
      assert.deepEqual(p.generic, [], `${name}: generic virtualMouse never runs`);
      assert.equal(p.map.captures.size, 0, name);
      passes(p.fire(p.map, 'pointerdown', { pointerType: 'mouse' }), `${name}: a real mouse still works`);
    } else {
      assert.equal(p.window.ow3NativeControls, undefined, `${name}: no KXXY callback`);
      assert.equal(p.document.listeners.size, 0, name);
      assert.equal(p.window.listeners.size, before, name);
      const finger = { identifier: 7, clientX: 100, clientY: 40 };
      const down = p.fire(p.map, 'touchstart', { timeStamp: 1000, touches: [finger], changedTouches: [finger] });
      const up = p.fire(p.map, 'touchend', { timeStamp: 1030, touches: [], changedTouches: [finger] });
      assert.equal(down.defaultPrevented, generic, name); assert.equal(up.defaultPrevented, generic, name);
      assert.deepEqual(p.generic.filter(e => e.method === 'press').map(e => e.args[0]), generic ? [0] : [], name);
      assert.equal(p.fire(p.map, 'pointerdown', { pointerType: 'touch' }).stopped, generic, name);
      passes(p.fire(p.map, 'pointerdown', { pointerType: 'mouse' }), name);
      passes(p.fire(p.map, 'pointerdown', { pointerType: 'mouse', isTrusted: false }), name);
    }
  }
  return cases.length;
}

async function gestures(config) {
  const p = page(config); await p.android.startAndroidTouch(); p.startMatch();
  // androidTouch.ts / RtsGestureListener: tap selects; the second quick tap also orders.
  tap(p, 2000); tap(p, 2150);
  assert.deepEqual(pressed(p), [[0, 100, 40], [0, 100, 40], [2, 100, 40]]);
  p.clear(); p.change({ right: true }); tap(p, 3000);
  assert.deepEqual(pressed(p), [[2, 100, 40]]); p.change({ right: false });

  p.clear(); p.pointer('down', 4000, 100, 80); p.pointer('move', 4020, 140, 110); p.pointer('up', 4040, 140, 110);
  assert.deepEqual(p.pans, [[40, 30]]); assert.deepEqual(pressed(p), [], 'fast drag pans without a selection/order');
  p.clear(); p.pointer('down', 5000, 100, 80); p.timers(5300);
  const anchor = p.body.children.find(el => el.className === 'rts-select-anchor');
  assert.equal(anchor.hidden, false, 'stationary hold arms selection');
  p.pointer('move', 5330, 140, 110); p.pointer('up', 5340, 160, 120);
  assert.deepEqual(pressed(p), [[0, 100, 80]], 'box starts at the original contact');
  assert.deepEqual(p.events('pointerup').map(e => [e.buttons, e.clientX, e.clientY]), [[0, 160, 120]]);
  assert.deepEqual(p.pans, []); assert.equal(anchor.hidden, true); assert.equal(p.map.captures.size, 0);

  p.clear(); p.targeting = true; tap(p, 6000, 120, 80); p.targeting = false;
  assert.deepEqual(p.aims, [[120, 80]]); assert.deepEqual(pressed(p), [], 'armed orders use the match aiming gate');
  p.clear(); p.pointer('down', 7000); p.pointer('down', 7020, 180, 40, 3);
  p.pointer('move', 7050, 260, 40, 3); p.pointer('up', 7080, 260, 40, 3); p.pointer('up', 7100);
  assert.deepEqual(p.pans, [[40, 0]]); // Shared Android/iOS RTS gesture in androidTouch.ts damps a 2x spread.
  assert.deepEqual(p.zooms, [2 ** 0.72]);
  assert.deepEqual(pressed(p), [], 'pinch never leaves a stray click'); assert.equal(p.map.captures.size, 0);

  // Release a held box and modifier on backgrounding; then prove the next tap starts clean.
  p.clear(); p.pointer('down', 8000); p.pointer('move', 8280, 140, 80);
  p.controls({ type: 'key', key: 'Shift', code: 59, down: true });
  p.controls({ type: 'key', key: 'A', code: 29, down: true });
  p.controls({ type: 'key', key: 'A', code: 29, down: false });
  p.fire(p.window, 'blur');
  assert.deepEqual(p.events('keydown').map(e => [e.code, e.shiftKey]), [['ShiftLeft', true], ['KeyA', true]]);
  assert.deepEqual(p.events('keyup').map(e => [e.code, e.shiftKey]), [['KeyA', true], ['ShiftLeft', false]]);
  assert.equal(p.events('pointercancel').length, 1); assert.equal(p.events('pointercancel')[0].buttons, 0);
  assert.equal(p.events('pointerup').length, 0); assert.equal(p.map.captures.size, 0); assert.equal(p.timeouts.size, 0);
  p.clear(); tap(p, 9000); assert.deepEqual(pressed(p), [[0, 100, 40]]);
  p.clear(); p.modal = true; tap(p, 9500); p.controls({ type: 'key', key: 'A', code: 29, down: true });
  assert.ok(p.trace.every(e => e.isTrusted), 'modal blocks translated match touch and native key commands');
  assert.equal(p.map.captures.size, 0); p.modal = false;

  // AutoLR's real handler and RtsGesture/AutoPair share this same startup route on both shells.
  p.change({ scheme: 'AutoLR', viewZoom: 1 }); p.clear(); tap(p, 10000, 120, 80);
  assert.deepEqual(p.autoTargets, [[120, 80]]); assert.deepEqual(pressed(p), [[2, 120, 80]]);
  p.clear(); p.targeting = true; tap(p, 11000); p.targeting = false;
  assert.deepEqual(pressed(p), [[0, 100, 40]]); assert.deepEqual(p.autoTargets, [], 'targeting overrides automatic right click');
  p.clear(); p.pointer('down', 12000); p.pointer('move', 12030, 140, 70); p.pointer('up', 12060, 140, 70);
  assert.deepEqual(p.pans, [[40, 30]]); assert.deepEqual(pressed(p), []);

  // autoTouch.ts rechecks event timestamps if a busy frame delivers the move before the timer.
  p.clear(); p.pointer('down', 13000, 100, 40, 7, p.map, 20000);
  p.pointer('move', 13300, 140, 70, 7, p.map, 20000); p.pointer('up', 13330, 140, 70, 7, p.map, 20000);
  assert.deepEqual(pressed(p), [[0, 100, 40]]); assert.equal(p.events('pointerup')[0].buttons, 0);
  assert.deepEqual(p.pans, [], 'delayed dispatch still makes a held box, not a fast pan');
  p.clear(); p.pointer('down', 21000); p.pointer('down', 21030, 180, 40, 3);
  p.pointer('up', 21100, 180, 40, 3); p.pointer('up', 21120);
  assert.deepEqual(pressed(p), [[2, 140, 40]], 'two-finger tap orders once at its midpoint');

  p.clear(); p.pointer('down', 22000); p.pointer('down', 22020, 180, 40, 3);
  p.pointer('move', 22050, 220, 40, 3); assert.deepEqual(p.zooms, [], 'crossing the pinch threshold does not jump');
  p.pointer('move', 22080, 268, 40, 3); p.pointer('up', 22100, 268, 40, 3); p.pointer('up', 22120);
  assert.deepEqual(p.pans, [[20, 0], [24, 0]]); assert.equal(p.zooms.length, 1);
  assert.ok(Math.abs(p.zooms[0] - 1.08) < 1e-12, 'AutoPair: 1.4x spread gives the source-defined 1.08x camera step');
  assert.deepEqual(pressed(p), []); assert.equal(p.map.captures.size, 0);

  p.clear(); p.pointer('down', 23000); p.pointer('move', 23300, 140, 80); p.pointer('cancel', 23330, 140, 80);
  assert.equal(p.events('pointercancel').length, 1); assert.equal(p.events('pointerup').length, 0);
  assert.equal(p.map.captures.size, 0); assert.equal(p.timeouts.size, 0);
  p.clear(); tap(p, 24000); assert.deepEqual(pressed(p), [[2, 100, 40]], 'cancel leaves the next AutoLR tap usable');
  passes(p.pointer('down', 25000, 620, 40, 7, p.hud), 'ordinary DOM HUD controls keep their pointer input');
  passes(p.pointer('up', 25030, 620, 40, 7, p.hud), 'ordinary DOM HUD controls keep their pointer input');
  gatePasses(p);
  assert.deepEqual(p.generic, [], 'neither KXXY scheme ever called the generic cursor');

  p.change({ scheme: 'Mouse' }); p.clear();
  passes(p.pointer('down', 26000), 'Mouse scheme leaves touches to its overlay'); passes(p.pointer('up', 26030), 'Mouse scheme');
  assert.ok(p.trace.every(e => e.isTrusted), 'Mouse scheme adds no translated events');
  p.body.classList.remove('in-game'); p.tick();
  assert.deepEqual(p.visibility, [true, false], 'leaving the match hides KXXY controls');
  p.change({ scheme: 'RTS' }); p.clear();
  passes(p.pointer('down', 27000), 'back in the menu'); passes(p.pointer('up', 27030), 'back in the menu');
  assert.ok(p.trace.every(e => e.isTrusted));
}

(async () => {
  const count = await isolation();
  console.log(`KXXY touch isolation: ${count} iOS/Android/browser/desktop cases passed`);
  for (const [name, config] of [['iOS browser controls', IOS], ['Android native controls', ANDROID]]) {
    await gestures(config);
    console.log(`${name}: RTS/AutoLR clicks, pan, hold-box, pinch, targeting, cancellation, keys and lifecycle passed`);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
