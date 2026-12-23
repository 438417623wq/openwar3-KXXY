// MeleeUIRpg.hidesConsole() handoff between the classic HUD (FDF top/bottom console art and
// HUD console sockets / hero bar) and the KXXY RPG HUD, including the minimap mount/restore
// round trip. A tiny DOM stands in for the WebView; the real mobile/layout/controller modules
// run unchanged.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

class ClassList {
  constructor(el) { this.el = el; }
  values() { return this.el._cls.split(/\s+/).filter(Boolean); }
  contains(k) { return this.values().includes(k); }
  add(k) { if (!this.contains(k)) this.el._cls = [...this.values(), k].join(' '); }
  remove(k) { this.el._cls = this.values().filter((x) => x !== k).join(' '); }
  toggle(k, on) { if (on === undefined) on = !this.contains(k); if (on) this.add(k); else this.remove(k); return on; }
}
class El {
  children = []; parentNode = null; hidden = false; _cls = ''; textContent = ''; ariaLabel = ''; type = '';
  dataset = {}; attrs = {}; listeners = [];
  style = { cssText: '', setProperty(k, v) { this[k] = v; } };
  classList = new ClassList(this);
  constructor(tag) { this.tag = tag; }
  get className() { return this._cls; }
  set className(v) { this._cls = String(v); }
  get nextSibling() {
    if (!this.parentNode) return null;
    const a = this.parentNode.children;
    return a[a.indexOf(this) + 1] ?? null;
  }
  _unlink() {
    if (!this.parentNode) return;
    const a = this.parentNode.children;
    const i = a.indexOf(this);
    if (i >= 0) a.splice(i, 1);
    this.parentNode = null;
  }
  append(...xs) { for (const x of xs) { x._unlink(); x.parentNode = this; this.children.push(x); } }
  appendChild(x) { this.append(x); }
  prepend(...xs) {
    for (const x of xs) x._unlink();
    for (const x of xs) x.parentNode = this;
    this.children = [...xs, ...this.children];
  }
  insertBefore(x, ref) {
    x._unlink();
    const i = this.children.indexOf(ref);
    x.parentNode = this;
    if (i < 0) this.children.push(x); else this.children.splice(i, 0, x);
  }
  replaceChildren(...xs) {
    for (const c of this.children) c.parentNode = null;
    this.children = [];
    this.append(...xs);
  }
  remove() { this._unlink(); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this._cls = String(v); }
  addEventListener(type, fn) { this.listeners.push([type, fn]); }
  querySelectorAll() { return []; }
  setPointerCapture() {}
}

const hudConsole = new El('div');
hudConsole.className = 'hud-console';
const minimapEl = new El('div');
minimapEl.className = 'hud-minimap';
minimapEl.style.cssText = 'orig';
hudConsole.append(minimapEl);
const body = new El('body');
const document = {
  body, hidden: false, activeElement: null,
  createElement: (tag) => new El(tag),
  createElementNS: (_ns, tag) => new El(tag),
  querySelector: (sel) => (sel === '.hud-minimap' ? minimapEl : null),
  addEventListener() {},
};
let timer = 0;
const window = {
  innerWidth: 900, innerHeight: 480,
  setTimeout: () => ++timer, clearTimeout() {}, setInterval: () => ++timer, clearInterval() {},
  addEventListener() {},
};
const sandbox = {
  document, window, console, Element: El,
  innerWidth: 900, innerHeight: 480, performance: { now: () => 1000 },
  setTimeout: () => ++timer, clearTimeout() {}, setInterval: () => ++timer, clearInterval() {},
  localStorage: {
    _m: new Map(),
    getItem(k) { return this._m.get(k) ?? null; },
    setItem(k, v) { this._m.set(k, v); },
  },
};

function compile(name, deps) {
  const path = new URL(`../../src/ui/kxxy/${name}.ts`, import.meta.url);
  const js = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(js, {
    ...sandbox, exports: module.exports, module,
    require: (id) => {
      assert.ok(id in deps, `${name}: unexpected dependency ${id}`);
      return deps[id];
    },
  }, { filename: path.pathname });
  return module.exports;
}

let selId = 1;
const panels = [];
const units = new Map();
const mk = (id, extra = {}) => ({
  id, kind: 'unit', name: 'U' + id, icon: '', wx: 100 + id, wy: 100, x: 100 + id, y: 100, distance: 0,
  hp: 100, maxHp: 100, mana: 0, maxMana: 0, hero: false, building: false, own: false, ally: false,
  neutral: false, shop: false, gate: false, warehouse: false, townHall: false, visible: true, dead: false,
  ...extra,
});
units.set(1, mk(1, { own: true, hero: true }));
units.set(2, mk(2, { own: true, warehouse: true }));
units.set(5, mk(5, { own: true, building: true }));
units.set(6, mk(6, { own: false }));
units.set(7, mk(7, { own: false, shop: true }));
const selInfo = () => ({
  ...mk(selId ?? 0), properName: 'U' + selId, isHero: selId === 1, level: 1,
  damageMin: 10, damageMax: 12, armorTotal: 1, strength: 10, agility: 10, intelligence: 10,
});
const driver = {
  selection: () => (selId === null ? null : selInfo()),
  selectionId: () => selId,
  resources: () => ({ gold: 500, lumber: 100, foodUsed: 1, foodMax: 12 }),
  heroBar: () => [], blpUrl: (p) => p, cardPage: () => 'root', commandCard: () => [],
  followSelection() {}, runCommand() {}, useInventory() {}, clearOrderMode() {},
  openConsolePanel(p) { panels.push(p); return true; },
};
const calls = [];
const host = {
  get driver() { return driver; },
  targeting: () => false,
  rpgConsoleHidden: (h) => calls.push(h),
  rpgHeroId: () => 1, rpgWarehouseId: () => 2,
  rpgUnit: (id) => units.get(id) ?? null,
  rpgSkills: () => [], rpgSkillPoints: () => 0, rpgInventory: () => [], rpgNearby: () => [],
  rpgCombat: () => null, rpgCameraLock: () => true, rpgSelect: () => true,
  rpgMode: () => ({ multiplayer: false, singlePlayer: true, replay: false }), rpgMapKey: () => 'test:0',
};
const androidNS = { get androidMatch() { return host; } };

const stateMod = compile('state', {});
const layoutMod = compile('rpgLayout', { './state': stateMod });
const ctrlMod = compile('rpgController', { '../androidMatch': androidNS });
const vitalsMod = compile('lolVitals', {});
const mobileMod = compile('mobile', {
  '../androidMatch': androidNS, './state': stateMod, './rpgLayout': layoutMod,
  './rpgController': ctrlMod, './lolVitals': vitalsMod, './mobile.css': {},
});

const state = { scheme: 'Rpg', viewZoom: 1, editingControls: false, rpgLayout: { modules: {} }, customRpgLayout: { modules: {} } };
const mobile = new mobileMod.KxxyMobile(() => state, () => true, () => {}, () => {});

// 1. Hero selected: RPG replaces the classic console art (rpgConsoleHidden true) and takes the
//    minimap into the RPG minimap slot.
mobile.update(true);
assert.equal(calls.at(-1), true, 'hidesConsole() hides the classic console art');
assert.equal(body.classList.contains('kxxy-console-replaced'), true);
assert.equal(body.classList.contains('kxxy-classic'), false);
assert.equal(minimapEl.parentNode, mobile.root, 'minimap mounted in the RPG slot');
assert.equal(minimapEl.classList.contains('kxxy-minimap'), true);
assert.notEqual(minimapEl.parentNode, hudConsole);

// 2. Own non-warehouse building: classic top/bottom console returns, minimap goes back to the
//    classic console slot and the RPG shell falls back to classic mode (portraits + joystick).
selId = 5;
mobile.update(true);
assert.equal(calls.at(-1), false, 'classic console restored for an own building');
assert.equal(body.classList.contains('kxxy-console-replaced'), false);
assert.equal(body.classList.contains('kxxy-classic'), true);
assert.equal(body.classList.contains('kxxy-building'), false, 'no legacy building class left behind');
assert.equal(minimapEl.parentNode, hudConsole, 'minimap restored to the classic console slot');
assert.equal(minimapEl.classList.contains('kxxy-minimap'), false);
assert.equal(minimapEl.style.cssText, 'orig', 'minimap inline style restored');

// 3. Every RPG-replacing selection mounts the minimap again; returning to a building hands it back.
for (const [id, label] of [[1, 'hero'], [7, 'shop'], [2, 'warehouse'], [null, 'no selection']]) {
  selId = id;
  mobile.update(true);
  assert.equal(body.classList.contains('kxxy-console-replaced'), true, `${label}: console replaced`);
  assert.equal(minimapEl.parentNode, mobile.root, `${label}: minimap mounted`);
  assert.equal(calls.at(-1), true, `${label}: host told to hide classic art`);
  selId = 5;
  mobile.update(true);
  assert.equal(minimapEl.parentNode, hudConsole, `${label} -> building: minimap handed back`);
  assert.equal(calls.at(-1), false, `${label} -> building: classic art restored`);
}

// 4. Enemy selection keeps the classic console (hidesConsole false).
selId = 6;
mobile.update(true);
assert.equal(body.classList.contains('kxxy-console-replaced'), false);
assert.equal(body.classList.contains('kxxy-classic'), true, 'enemy selection shows the classic console');
assert.equal(minimapEl.parentNode, hudConsole);

// 5. live=false (menu/dialog) restores the classic console art and hides the RPG root.
selId = 1;
mobile.update(true);
mobile.update(false);
assert.equal(calls.at(-1), false, 'live=false restores the classic console art');
assert.equal(body.classList.contains('kxxy-active'), false);
assert.equal(body.classList.contains('kxxy-console-replaced'), false);
assert.equal(body.classList.contains('kxxy-classic'), false);
assert.equal(mobile.root.hidden, true);
assert.equal(minimapEl.parentNode, hudConsole, 'minimap restored on leave');

// 6. Editing controls keeps the classic console (the RPG HUD is not live then).
state.editingControls = true;
mobile.update(true);
assert.equal(body.classList.contains('kxxy-console-replaced'), false, 'editing controls keeps the classic console');
assert.equal(body.classList.contains('kxxy-classic'), true);
state.editingControls = false;
mobile.update(true);
assert.equal(body.classList.contains('kxxy-console-replaced'), true);
assert.equal(minimapEl.parentNode, mobile.root);

// 7. Top bar Quests/Allies buttons open the same console panels as the native strip.
panels.length = 0;
const findBtn = (id) => mobile.root.children.find((el) => el.dataset?.control === id);
findBtn('questBtn').onclick();
findBtn('alliesBtn').onclick();
assert.deepEqual(panels, ['quests', 'allies']);

// 8. Switching away from the RPG scheme (non-live update) restores the classic art.
mobile.update(false);
assert.equal(calls.at(-1), false);
assert.equal(minimapEl.parentNode, hudConsole);

console.log('KXXY console HUD handoff: hidesConsole replacement, FDF art switch, classic minimap round-trip and top-bar panels passed');
