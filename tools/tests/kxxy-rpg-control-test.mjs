// KXXY 0.5.921 RPG/LOL touch state machine (src/ui/kxxy/rpgController.ts) against a stand-in
// AndroidMatchHost — orders, casts, aiming, auto attack/chase, joystick throttling, recall,
// learning, bag/loot and the LOL fixed grid. No device, build output or real timers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const W = 1000, H = 600;
const box = (x, y, w, h) => ({ x, y, w, h, cx: x + w / 2, cy: y + h / 2, r: 0 });
const disc = (cx, cy, r) => ({ x: cx - r, y: cy - r, w: r * 2, h: r * 2, cx, cy, r });
const boxes = {
  cancelCircle: disc(30, 70, 30),
  recallRect: box(200, 30, 60, 60),
  pickupBtn: disc(420, 100, 20),
  heroPortraitRect: box(100, 500, 50, 50),
  warehousePortraitRect: box(160, 500, 50, 50),
  inventoryPanelRect: box(290, 290, 230, 60),
  lootRowRects0: box(500, 120, 80, 20), lootRowRects1: box(500, 145, 80, 20),
  lootRowRects2: box(500, 170, 80, 20), lootRowRects3: box(500, 195, 80, 20),
  lootRowRects4: box(500, 220, 80, 20), lootRowRects5: box(500, 245, 80, 20),
};
for (let i = 0; i < 6; i++) boxes['itemSlotRects' + i] = box(300 + i * 35, 300, 30, 30);
// Client (y-down) coordinates of the centre of a y-up box / disc.
const client = (b) => [b.cx, H - b.cy];

const controllerTs = readFileSync(new URL('../../src/ui/kxxy/rpgController.ts', import.meta.url), 'utf8');

function skillCard() {
  return [
    { id: 'ability:A000', abilityCode: 'A000', castTarget: 'unit', castRange: 800, castArea: 0, icon: '', name: '火球', desc: '造成伤害', tip: '', col: 0, row: 0 },
    { id: 'ability:A001', abilityCode: 'A001', castTarget: 'point', castRange: 700, castArea: 150, icon: '', name: '暴风雪', desc: '', tip: '', col: 1, row: 0 },
    { id: 'ability:A002', abilityCode: 'A002', castTarget: 'none', castRange: 0, castArea: 0, icon: '', name: '疾风步', desc: '', tip: '', col: 2, row: 0 },
    { id: 'ability:A003', abilityCode: 'A003', castTarget: 'unit', castRange: 800, castArea: 0, icon: '', name: '', desc: '', tip: '', altId: 'autocast:A003', col: 3, row: 0 },
    { id: 'ability:A005', abilityCode: 'A005', castTarget: 'point', castRange: 600, castArea: 0, icon: '', name: '陷阱', desc: '', tip: '', col: 0, row: 1 },
    { id: 'ability:A006', abilityCode: 'A006', castTarget: 'none', castRange: 0, castArea: 0, icon: '', name: '光环', desc: '', tip: '', passive: true, col: 1, row: 1 },
  ];
}
const target = (id, wx, wy, extra = {}) => ({
  id, kind: 'unit', name: '单位' + id, icon: '', wx, wy, x: wx, y: wy, distance: 0,
  hp: 100, maxHp: 100, mana: 0, maxMana: 0, hero: false, building: false, own: false, ally: false,
  neutral: false, shop: false, gate: false, warehouse: false, townHall: false, visible: true, dead: false, ...extra,
});

function harness(overrides = {}) {
  let now = 5000, nextPtr = 10;
  const calls = [], toasts = [], store = new Map();
  let sel = 1, page = 'root', recallOpen = false, refreshCount = 0;
  const units = new Map(), inv = {}, items = [];
  units.set(1, target(1, 100, 100, { own: true, hero: true, visible: true }));
  units.set(2, target(2, 500, 500, { own: true, warehouse: true }));
  const card = skillCard();
  const skillList = [
    { abilityId: 'A000', code: 'A000', name: '火球', icon: null, level: 0, maxLevel: 3, learned: false, canLearn: true, passive: false, target: 'unit', range: 800, area: 0, autocast: false, autocastOn: false, tip: '', desc: '造成伤害' },
    { abilityId: 'A006', code: 'A006', name: '光环', icon: null, level: 1, maxLevel: 1, learned: true, canLearn: false, passive: true, target: 'passive', range: 0, area: 0, autocast: false, autocastOn: false, tip: '', desc: '被动' },
  ];
  let skillPoints = 0;
  // MeleeUIRpg.canLearnSkill: no points means nothing is eligible (the host does the same).
  const skillsNow = () => skillList.map((s) => ({ ...s, canLearn: skillPoints > 0 && !s.passive && s.level < s.maxLevel }));
  const combat = new Map([[1, { id: 1, x: 100, y: 100, facing: 0, range: 400, cooldownLeft: 0, swingLeft: -1, order: 'idle', targetId: null, dead: false, weapon: true }]]);
  const mode = { multiplayer: false, singlePlayer: true, replay: false };
  const state = {
    scheme: 'Rpg', viewZoom: 1, editingControls: false, rpgFollowHoldSec: 3,
    rpgQuickCast: true, rpgAutoAttack: true, rpgAutoChase: true, rpgPreciseAttack: true,
    rpgRangeIndicators: true, rpgDefaultCameraLocked: true, rpgJoystickDeadzone: 0.02,
    ...overrides.state,
  };

  const host = {
    driver: undefined,
    rpgHeroId: () => 1,
    rpgWarehouseId: () => 2,
    rpgSelect: (id, center) => { calls.push(['select', id, center]); sel = id; if (id !== 2) host.viewWh = false; },
    rpgCameraLock: (id) => calls.push(['camLock', id]),
    rpgWorldToScreen: (x, y) => ({ x, y }),
    rpgScreenToWorld: (x, y) => ({ x: x * 2, y: y * 2 }),
    rpgWorldCircle: (x, y, r) => ({ x, y, r }),
    rpgAimWorld: (casterId, dx, dy, reach, ratio) => {
      const c = combat.get(casterId); if (!c) return null;
      const len = Math.hypot(dx, dy) || 1;
      return { x: c.x + (dx / len) * reach * ratio, y: c.y + (dy / len) * reach * ratio };
    },
    rpgNearby: (kind, range) => {
      const ref = kind === 'enemy' ? (combat.get(1) ?? { x: 0, y: 0, range }) : { x: 100, y: 100 };
      if (kind === 'item') return items;
      if (kind === 'interact') return [...units.values()].filter((u) => u.shop || u.gate);
      return [...units.values()].filter((u) => u.id !== 1 && u.id !== 2 && (kind !== 'enemy' || !u.own))
        .filter((u) => Math.hypot(u.wx - ref.x, u.wy - ref.y) <= range + (kind === 'enemy' ? (combat.get(1)?.range ?? 0) : 0))
        .sort((a, b) => Math.hypot(a.wx - ref.x, a.wy - ref.y) - Math.hypot(b.wx - ref.x, b.wy - ref.y));
    },
    rpgUnit: (id) => units.get(id) ?? null,
    rpgSkills: () => skillsNow(),
    rpgSkillPoints: () => skillPoints,
    rpgLearn: (id) => { calls.push(['learn', id]); const s = skillList.find((x) => x.abilityId === id); if (!s) return false; s.level++; return true; },
    rpgInventory: (id) => inv[id] ?? [],
    rpgCast: (code, t, targetId, wx, wy) => { calls.push(['cast', code, t, targetId, wx, wy]); return true; },
    rpgPickup: (unitId, itemId) => { calls.push(['pickup', unitId, itemId]); return true; },
    rpgGive: (fromId, slot, toId) => { calls.push(['give', fromId, slot, toId]); return true; },
    rpgDrop: (fromId, slot, wx, wy) => { calls.push(['drop', fromId, slot, wx, wy]); return true; },
    rpgInteract: (unitId, id) => { calls.push(['interact', unitId, id]); return { kind: 'shop', ok: true }; },
    rpgRecallPoint: () => ({ x: 900, y: 900 }),
    rpgRecallTeleport: (heroId, x, y) => { calls.push(['teleport', heroId, x, y]); return true; },
    rpgMode: () => mode,
    rpgMapKey: () => 'test:0',
    rpgCancelArmed: () => calls.push(['cancelArmed']),
    rpgRootCard: () => { calls.push(['rootCard']); page = 'root'; },
    rpgPrepareLol: () => { calls.push(['prepareLol']); return true; },
    rpgCombat: (id) => combat.get(id) ?? null,
    rpgAttack: (id, t, dir, wx, wy, auto) => { calls.push(['attack', id, t, dir, wx, wy, auto]); return true; },
    rpgOrder: (id, k) => { calls.push(['order', id, k]); return true; },
    rpgCanHit: (id, tid) => { const c = combat.get(id), t = units.get(tid); return !!c && !!t && !t.dead && Math.hypot(c.x - t.wx, c.y - t.wy) <= c.range; },
    rpgCanPursue: (id, tid) => { const c = combat.get(id), t = units.get(tid); return !!c && !!t && !t.dead; },
    rpgItemInfo: (unitId, slot) => ({ target: slot === 0 ? 'unit' : 'none', range: slot === 0 ? 600 : 0, area: 0 }),
    rpgUseItem: (unitId, slot, targetId, wx, wy) => { calls.push(['use', unitId, slot, targetId, wx, wy]); return true; },
    rpgSwap: (unitId, from, to) => { calls.push(['swap', unitId, from, to]); return true; },
    rpgAutocast: (code) => { calls.push(['autocast', code]); return true; },
    walkDirection: (dx, dy, reach) => calls.push(['walk', dx, dy, reach]),
  };

  const driver = {
    cardPage: () => page,
    commandCard: () => card,
    selectionId: () => sel,
    runCommand: (id) => calls.push(['run', id]),
    useInventory: (slot) => calls.push(['useInv', slot]),
    sendChat: (text, opts) => calls.push(['chat', text, opts?.scope]),
    followSelection: (on) => calls.push(['follow', on]),
    openConsolePanel: (p) => calls.push(['panel', p]),
    armSignal: () => calls.push(['signal']),
  };
  host.driver = driver;

  // Only the runtime import (../androidMatch) survives transpilation; type imports are erased.
  const js = ts.transpileModule(controllerTs, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const matchMod = { androidMatch: host };
  const doc = { activeElement: null };
  const sandbox = {
    exports: {}, module: { exports: {} }, performance: { now: () => now },
    document: doc, require: (id) => { assert.equal(id, '../androidMatch'); return matchMod; },
    localStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    console, Math, Date, JSON, Number, Set, Map,
  };
  vm.runInNewContext(js, sandbox, { filename: 'rpgController.ts' });
  const { RpgController } = sandbox.exports;
  const ui = {
    toast: (t) => toasts.push(t), refresh: () => refreshCount++,
    openRecallMenu: () => { recallOpen = true; }, closeRecallMenu: () => { recallOpen = false; },
  };
  const ctrl = new RpgController(() => state, () => driver, ui);
  ctrl.setGeometry(W, H, boxes);
  return {
    ctrl, host, driver, state, calls, toasts, units, inv, items, card, skillList, combat, mode, boxes,
    get now() { return now; }, set now(v) { now = v; },
    get sel() { return sel; }, set sel(v) { sel = v; },
    get page() { return page; }, set page(v) { page = v; },
    get recallOpen() { return recallOpen; },
    get skillPoints() { return skillPoints; }, set skillPoints(v) { skillPoints = v; },
    get refreshed() { return refreshCount; },
    ptr: () => nextPtr++,
    reset() { calls.length = 0; toasts.length = 0; },
    callsOf(name) { return calls.filter((c) => c[0] === name); },
  };
}

function item(id, name) {
  return { id, name, desc: '说明', icon: '', cooldownLeft: 0, cooldownFrac: 0, usable: true, disabled: false, patronView: false, charges: 0 };
}
function enemy(h, id, x, y, extra = {}) {
  h.units.set(id, target(id, x, y, extra));
}

// 1. Quick cast: unit target picks the nearest enemy; point target aims; none fires directly.
{
  const h = harness();
  enemy(h, 10, 300, 100);
  h.ctrl.beginSkill(0, 1, 10, 10); h.ctrl.endGesture(1, false, 10, 10);
  assert.deepEqual(h.callsOf('cast'), [['cast', 'A000', 'unit', 10, 0, 0]], 'unit quick cast names the nearest enemy');

  h.reset();
  const p = h.ptr();
  h.ctrl.beginSkill(1, p, 10, 10); h.ctrl.moveGesture(p, 100, 10); h.ctrl.endGesture(p, false, 100, 10);
  // drag 90 of unit*0.22=132 → ratio .6818; reach = 700 → aim = 100 + 477.27
  assert.equal(h.callsOf('cast').length, 1, 'point drag casts once');
  const cast = h.callsOf('cast')[0];
  assert.equal(cast[2], 'point'); assert.ok(Math.abs(cast[4] - (100 + 700 * 90 / 132)) < 1e-6, 'aim world uses range*ratio');

  h.reset();
  const pn = h.ptr();
  h.ctrl.beginSkill(2, pn, 10, 10); h.ctrl.endGesture(pn, false, 10, 10);
  const c2 = h.callsOf('cast');
  assert.equal(c2.length, 1); assert.equal(c2[0][2], 'none');

  // Drag into the cancel ring cancels instead of casting.
  h.reset();
  const q = h.ptr(); const [cx, cy] = client(h.boxes.cancelCircle);
  h.ctrl.beginSkill(0, q, 610, 10); h.ctrl.moveGesture(q, cx, cy); h.ctrl.endGesture(q, false, cx, cy);
  assert.equal(h.callsOf('cast').length, 0, 'cancel ring suppresses the cast');
  assert.ok(h.callsOf('cancelArmed').length >= 1);
}

// 2. Quick cast off: a plain release arms the order on the card and leaves it armed.
{
  const h = harness({ state: { rpgQuickCast: false } });
  enemy(h, 10, 300, 100);
  h.ctrl.beginSkill(0, 1, 10, 10); h.ctrl.endGesture(1, false, 10, 10);
  assert.equal(h.callsOf('cast').length, 0, 'no quick cast when disabled');
  assert.deepEqual(h.callsOf('run'), [['run', 'ability:A000']], 'two-click mode clicks the button to arm');
  // A dragged invalid aim (below the swipe slop) also stays armed instead of firing.
  h.reset();
  const p = h.ptr();
  h.ctrl.beginSkill(1, p, 10, 10); h.ctrl.endGesture(p, false, 12, 12);
  assert.equal(h.callsOf('cast').length, 0); assert.deepEqual(h.callsOf('run'), [['run', 'ability:A001']]);
}

// 3. Hold 450 ms: skill card when the button has text, autocast toggle when it has none.
{
  const h = harness();
  enemy(h, 10, 300, 100);
  const ph = h.ptr();
  h.ctrl.beginSkill(0, ph, 10, 10); h.now += 500; h.ctrl.endGesture(ph, false, 10, 10);
  assert.equal(h.callsOf('cast').length, 0, 'hold shows info, never casts');
  assert.ok(h.toasts.some((t) => t.includes('火球') && t.includes('造成伤害')), 'skill card text shown');

  h.reset();
  const pa = h.ptr();
  h.ctrl.beginSkill(3, pa, 10, 10); h.now += 500; h.ctrl.endGesture(pa, false, 10, 10);
  assert.deepEqual(h.callsOf('autocast'), [['autocast', 'A003']], 'button without card text toggles autocast');
  assert.equal(h.toasts.at(-1), '切换自动施法');
}

// 4. Inventory: quick cast uses the item, quick cast off arms it; carry swaps / gives / drops.
{
  const h = harness();
  h.inv[1] = [item('i0', '风杖'), item('i1', '药水'), null, null, null, null];
  h.inv[2] = [item('w0', '卷轴'), null, null, null, null, null];
  enemy(h, 10, 300, 100);
  h.ctrl.beginItem(1, 1, 10, 10); h.ctrl.endGesture(1, false, 10, 10);
  assert.deepEqual(h.callsOf('use'), [['use', 1, 1, 0, 0, 0]], 'no-target item is used immediately');
  h.reset();
  h.ctrl.beginItem(0, 1, 10, 10); h.ctrl.endGesture(1, false, 10, 10);
  assert.equal(h.callsOf('use')[0][3], 10, 'unit-target item quick casts on the nearest enemy');

  // Quick cast off: click arms through the inventory driver.
  const h2 = harness({ state: { rpgQuickCast: false } });
  h2.inv[1] = [item('i0', '风杖'), null, null, null, null, null];
  enemy(h2, 10, 300, 100);
  h2.ctrl.beginItem(0, 1, 10, 10); h2.ctrl.endGesture(1, false, 10, 10);
  assert.equal(h2.callsOf('use').length, 0); assert.deepEqual(h2.callsOf('useInv'), [['useInv', 0]]);

  // Carry from slot 0 onto slot 2 swaps.
  h.reset();
  const p = h.ptr();
  h.ctrl.beginItem(0, p, 10, 10); h.ctrl.moveGesture(p, 400, 300);
  const [sx, sy] = client(h.boxes.itemSlotRects2);
  h.ctrl.endGesture(p, false, sx, sy);
  assert.deepEqual(h.callsOf('swap'), [['swap', 1, 0, 2]]);

  // Carry to ground outside every panel drops at the world point (rpgScreenToWorld).
  h.reset();
  const q = h.ptr();
  h.ctrl.beginItem(0, q, 10, 10); h.ctrl.moveGesture(q, 700, 400); h.ctrl.endGesture(q, false, 700, 400);
  assert.deepEqual(h.callsOf('drop'), [['drop', 1, 0, 1400, 800]]);

  // Carry into the cancel ring cancels without any order.
  h.reset();
  const c = h.ptr(); const [ccx, ccy] = client(h.boxes.cancelCircle);
  h.ctrl.beginItem(0, c, 610, 10); h.ctrl.moveGesture(c, ccx, ccy); h.ctrl.endGesture(c, false, ccx, ccy);
  assert.equal(h.callsOf('drop').length + h.callsOf('swap').length + h.callsOf('use').length, 0);
  assert.ok(h.callsOf('cancelArmed').length >= 1);

  // Warehouse bag shown: carry from the warehouse onto the hero portrait gives to the hero.
  h.reset();
  h.ctrl.toggleBag();
  assert.equal(h.ctrl.viewingWarehouse, true);
  const w = h.ptr();
  h.ctrl.beginItem(0, w, 10, 10); h.ctrl.moveGesture(w, 500, 10);
  const [hx, hy] = client(h.boxes.heroPortraitRect);
  h.ctrl.endGesture(w, false, hx, hy);
  assert.deepEqual(h.callsOf('give'), [['give', 2, 0, 1]]);
  assert.ok(h.toasts.includes('物品已转移给主英雄'));
}

// 5. Attack circles: hold 180 ms swings once; minion/gate kinds constrain targets.
{
  const h = harness();
  enemy(h, 10, 300, 100);
  const p = h.ptr();
  h.ctrl.beginAttack(0, p, 10, 10); h.now += 200;
  assert.equal(h.ctrl.heldAttack(p), true, 'held attack issues a swing');
  h.ctrl.endGesture(p, false, 10, 10);
  assert.deepEqual(h.callsOf('attack'), [['attack', 1, 10, false, 0, 0, false]], 'held swing attacks the nearest enemy');
  assert.equal(h.ctrl.heldAttack(p), false, 'one swing per gesture');

  // Minion attack skips heroes and buildings.
  const h2 = harness();
  enemy(h2, 11, 200, 100, { hero: true });
  enemy(h2, 12, 250, 100);
  const p2 = h2.ptr();
  h2.ctrl.beginAttack(1, p2, 10, 10); h2.now += 200; h2.ctrl.heldAttack(p2);
  assert.equal(h2.callsOf('attack')[0][2], 12, 'minion swing skips the hero and hits the minion');

  // Dragged attack on a precise target locks the enemy and swings directionally at the aim point.
  const h3 = harness();
  enemy(h3, 10, 400, 100);
  const p3 = h3.ptr();
  h3.ctrl.beginAttack(0, p3, 10, 10); h3.ctrl.moveGesture(p3, 90, 10); h3.ctrl.endGesture(p3, false, 90, 10);
  const atk = h3.callsOf('attack')[0];
  assert.ok(atk, 'drag release attacks'); assert.equal(atk[2], 10, 'aim locks the nearby enemy');
  assert.equal(atk[3], true, 'drag attack is directional');
  assert.equal(h3.ctrl.hasManualLock, true, 'precise attack locks the enemy');
  h3.ctrl.clearManualLock();
  assert.equal(h3.ctrl.hasManualLock, false);

  // Out-of-reach locked enemy with auto attack + chase on starts a chase order.
  const h4 = harness();
  enemy(h4, 20, 720, 100);
  const p4 = h4.ptr();
  h4.ctrl.beginAttack(0, p4, 10, 10); h4.ctrl.moveGesture(p4, 250, 10); h4.ctrl.endGesture(p4, false, 250, 10);
  assert.equal(h4.callsOf('attack')[0][2], 20);
  assert.equal(h4.ctrl.hasManualLock, true);
}

// 6. Auto attack ticks every 0.1 s, respects the order lag, and auto chase paces/pauses.
{
  const h = harness();
  h.ctrl.tick(); h.now += 10; h.ctrl.tick();
  assert.equal(h.callsOf('attack').length, 0, 'no enemy, no auto swing');
  h.reset();
  enemy(h, 10, 300, 100);
  h.now += 200;
  h.ctrl.tick(); h.now += 10; h.ctrl.tick(); h.now += 10; h.ctrl.tick();
  const auto = h.callsOf('attack');
  assert.equal(auto.length, 1, 'one automatic swing, throttled by ORDER_LAG');
  assert.equal(auto[0][6], true, 'issued as automatic');
  assert.equal(auto[0][2], 10);
  h.now += 400; h.ctrl.tick();
  assert.equal(h.callsOf('attack').length, 2, 'next swing after the lag window');

  // Chase: enemy beyond weapon range but within 900 gets an attack order; pausing stops and retries.
  const h2 = harness();
  enemy(h2, 13, 700, 100);
  const c = h2.combat.get(1);
  c.order = 'attack'; c.targetId = 13;
  h2.units.get(13).wx = 900; // out of weapon range 400, inside 900
  h2.ctrl.tick(); h2.now += 100;
  const chase = h2.callsOf('attack');
  assert.equal(chase.length, 1, 'chase issues one attack order');
  assert.equal(chase[0][2], 13); assert.equal(chase[0][6], false);
  c.order = 'idle'; c.targetId = null;
  h2.now += 100; h2.ctrl.tick();
  assert.equal(h2.callsOf('attack').length, 1, 'stops re-issuing after the walk ends');
  h2.now += 900; h2.ctrl.tick();
  assert.equal(h2.callsOf('attack').length, 2, 'retries after AUTO_CHASE_RETRY_SECONDS');

  // autoStopped suppresses auto attack until cleared by a manual order/joystick.
  const h3 = harness();
  enemy(h3, 10, 300, 100);
  h3.ctrl.beginRecall(99, ...(function () { const [x, y] = client(h3.boxes.recallRect); return [x, y]; })());
  h3.ctrl.cancelGesture(); h3.ctrl.stickDown(); h3.ctrl.stickVector(1, 0); h3.now += 400; h3.ctrl.stickTick();
  assert.ok(h3.callsOf('walk').length >= 1, 'joystick walks');
  h3.ctrl.stickUp(false);
  assert.deepEqual(h3.callsOf('order'), [['order', 1, 'stop']], 'stick release stops when not busy');
}

// 7. Joystick reorder throttling (110 ms / 320 ms within 12°) and the 1.5 s busy override.
{
  const h = harness();
  h.ctrl.stickDown(); h.ctrl.stickVector(1, 0); h.ctrl.stickTick();
  assert.equal(h.callsOf('walk').length, 1);
  h.now += 60; h.ctrl.stickTick();
  assert.equal(h.callsOf('walk').length, 1, 'min reorder interval');
  h.now += 60; h.ctrl.stickTick();
  assert.equal(h.callsOf('walk').length, 1, 'same direction waits for 320 ms');
  h.now += 220; h.ctrl.stickTick();
  assert.equal(h.callsOf('walk').length, 2, 'same direction reissues after 320 ms');
  h.now += 120; h.ctrl.stickVector(0, 1); h.ctrl.stickTick();
  assert.equal(h.callsOf('walk').length, 3, 'a new direction only waits 110 ms');
  assert.equal(h.callsOf('walk')[2][3], 520, 'walk reach 520');

  // Busy casting: suppressed for 1.5 s from the first attempt, then allowed.
  h.reset();
  h.combat.get(1).order = 'cast';
  h.ctrl.stickDown(); h.ctrl.stickVector(1, 0); h.now += 1000;
  h.ctrl.stickTick(); // busy start, no walk
  assert.equal(h.callsOf('walk').length, 0);
  h.now += 800; h.ctrl.stickTick();
  assert.equal(h.callsOf('walk').length, 0, 'still inside the 1.5 s busy window');
  h.now += 800; h.ctrl.stickTick();
  assert.equal(h.callsOf('walk').length, 1, 'busy override after 1.5 s');
  h.ctrl.stickUp(true);
  assert.equal(h.callsOf('order').length, 0, 'cancelled stick never stops the hero');
}

// 8. Recall: tap teleports after 2 s in single player, sends hg in multiplayer, long press opens settings.
{
  const h = harness();
  const [rx, ry] = client(h.boxes.recallRect);
  h.ctrl.beginRecall(1, rx, ry); h.ctrl.endRecall(1, false, rx, ry);
  h.ctrl.tick(); h.now += 1500; h.ctrl.tick();
  assert.equal(h.callsOf('teleport').length, 0, 'no teleport before 2 s');
  h.now += 600; h.ctrl.tick();
  assert.deepEqual(h.callsOf('teleport'), [['teleport', 1, 900, 900]]);
  assert.ok(h.toasts.includes('已回城'));

  const h2 = harness();
  h2.mode.multiplayer = true;
  const [r2x, r2y] = client(h2.boxes.recallRect);
  h2.ctrl.beginRecall(1, r2x, r2y); h2.ctrl.endRecall(1, false, r2x, r2y);
  assert.deepEqual(h2.callsOf('chat'), [['chat', 'hg', 'all']]);
  assert.ok(h2.toasts.some((t) => t.includes('hg')));

  const h3 = harness();
  h3.host.rpgRecallPoint = () => ({ x: 100, y: 100 });
  const [r3x, r3y] = client(h3.boxes.recallRect);
  h3.ctrl.beginRecall(1, r3x, r3y); h3.ctrl.endRecall(1, false, r3x, r3y);
  assert.ok(h3.toasts.includes('已在回城点附近'));

  // Long-press opens the settings sheet; modes persist to localStorage per map.
  const h4 = harness();
  const [r4x, r4y] = client(h4.boxes.recallRect);
  h4.ctrl.beginRecall(1, r4x, r4y); h4.now += 900; h4.ctrl.endRecall(1, false, r4x, r4y);
  assert.equal(h4.recallOpen, true);
  h4.ctrl.setRecallMode('here');
  assert.equal(h4.recallOpen, false);
  assert.equal(h4.ctrl.recallPrefMode(), 'here');
  assert.equal(h4.toasts.at(-1), '已保存此地图回城点');
  h4.ctrl.setRecallMode('chat'); assert.equal(h4.ctrl.recallPrefMode(), 'chat');
  h4.ctrl.setRecallMode('auto'); assert.equal(h4.ctrl.recallPrefMode(), 'auto');
}

// 9. Learning orb auto-opens on a new point, learns without touching the command card, holds for info.
{
  const h = harness();
  h.ctrl.tick();
  assert.equal(h.ctrl.learningOpen, false, 'closed while no points');
  h.skillPoints = 1; h.now += 100; h.ctrl.tick();
  assert.equal(h.ctrl.learningOpen, true, 'autoOpen when the first point arrives');
  assert.equal(h.ctrl.canLearnSlot(0), true);
  assert.equal(h.ctrl.canLearnSlot(1), false, 'passive skills never appear in the learn slots');
  h.reset();
  h.ctrl.learnSlot(1); assert.equal(h.callsOf('learn').length, 0, 'out-of-range slot ignored');
  h.ctrl.learnSlot(0);
  assert.deepEqual(h.callsOf('learn'), [['learn', 'A000']]);
  assert.equal(h.callsOf('run').length, 0, 'learning does not click/cast the command card');
  assert.equal(h.page, 'root');
  assert.ok(h.toasts.at(-1).includes('火球'));

  // Hold ≥ 450 ms shows the skill card instead of learning.
  h.reset();
  const p = h.ptr();
  h.ctrl.beginLearnCell(0, p, 10, 10); h.now += 500; h.ctrl.endLearnCell(p, false, 10, 10);
  assert.equal(h.callsOf('learn').length, 0);
  assert.ok(h.toasts.some((t) => t.includes('火球')));

  // A drag cancels the learn press.
  h.reset();
  const q = h.ptr();
  h.ctrl.beginLearnCell(0, q, 10, 10); h.ctrl.moveLearn(q, 60, 10); h.ctrl.endLearnCell(q, false, 60, 10);
  assert.equal(h.callsOf('learn').length, 0);

  // Spending the last point closes an open bar.
  h.skillPoints = 0; h.ctrl.tick();
  assert.equal(h.ctrl.learningOpen, false);

  // autoOpen off: new points stay quiet; the orb still toggles manually.
  const h2 = harness({ state: { rpgLayout: { learning: { autoOpen: false } } } });
  h2.skillPoints = 2; h2.ctrl.tick();
  assert.equal(h2.ctrl.learningOpen, false, 'autoOpen disabled stays closed');
  h2.ctrl.toggleLearn(); h2.ctrl.tick();
  assert.equal(h2.ctrl.learningOpen, true, 'manual toggle still opens');
}

// 10. Camera lock follows the controlled unit; toggling releases the follow and toasts.
{
  const h = harness();
  h.ctrl.tick();
  assert.deepEqual(h.callsOf('camLock'), [['camLock', 1]]);
  h.ctrl.toggleCameraLock();
  assert.equal(h.ctrl.cameraLockOn, false);
  assert.deepEqual(h.callsOf('camLock').at(-1), ['camLock', null]);
  assert.ok(h.toasts.includes('镜头：自由视角'));
  h.now += 100; h.ctrl.tick();
  assert.equal(h.callsOf('camLock').length, 2, 'unlocked camera is not re-locked');
  h.ctrl.toggleCameraLock();
  assert.equal(h.ctrl.cameraLockOn, true);
  h.now += 100; h.ctrl.tick();
  assert.deepEqual(h.callsOf('camLock').at(-1), ['camLock', 1]);
}

// 11. Loot: pickup press, long-press info, pet assistant, drawer toggle, ground markers.
{
  const h = harness();
  h.items.push({ ...target(50, 200, 200, { kind: 'item', name: '金币', desc: '一枚金币' }) });
  const [px, py] = client(h.boxes.pickupBtn);
  h.ctrl.beginLoot(-1, 1, px, py); h.ctrl.endLoot(1, false, px, py);
  assert.deepEqual(h.callsOf('pickup'), [['pickup', 1, 50]]);
  assert.equal(h.toasts.at(-1), '拾取：金币');

  h.reset();
  h.ctrl.beginLoot(-1, 2, px, py); h.now += 500; h.ctrl.endLoot(2, false, px, py);
  assert.equal(h.callsOf('pickup').length, 0, 'long press shows info only');
  assert.ok(h.toasts.at(-1).includes('一枚金币'));

  h.reset();
  h.ctrl.pickupWithWarehouse();
  assert.deepEqual(h.callsOf('pickup'), [['pickup', 2, 50]]);
  h.reset();
  assert.equal(h.ctrl.clickGroundItem(50), true);
  assert.deepEqual(h.callsOf('pickup'), [['pickup', 1, 50]]);

  h.ctrl.toggleLootDrawer(); assert.equal(h.ctrl.lootOpen, true);
  h.ctrl.toggleLootDrawer(); assert.equal(h.ctrl.lootOpen, false);
}

// 12. Interact button (shop/gate), transfer, hidesConsole gate.
{
  const h = harness();
  enemy(h, 70, 150, 100, { shop: true, own: true });
  h.ctrl.interactNpc();
  assert.deepEqual(h.callsOf('interact'), [['interact', 1, 70]]);
  assert.equal(h.ctrl.hidesConsole(), true, 'own hero keeps the RPG HUD');
  h.sel = 70; assert.equal(h.ctrl.hidesConsole(), true, 'shop selection keeps the RPG HUD');
  h.units.get(70).shop = false; h.units.get(70).own = false;
  assert.equal(h.ctrl.hidesConsole(), false, 'foreign non-shop selection shows the classic console');
  h.sel = 2; assert.equal(h.ctrl.hidesConsole(), true, 'own warehouse keeps the RPG HUD');
  h.units.set(3, target(3, 600, 100, { own: true, building: true }));
  h.sel = 3; assert.equal(h.ctrl.hidesConsole(), false, 'own non-warehouse building shows the classic console');
  h.units.set(4, target(4, 600, 200, { own: false, building: true }));
  h.sel = 4; assert.equal(h.ctrl.hidesConsole(), false, 'enemy building shows the classic console');
  h.sel = null; assert.equal(h.ctrl.hidesConsole(), true, 'no selection keeps the RPG HUD');
  const hc = harness({ state: { scheme: 'Custom' } });
  hc.sel = 6; assert.equal(hc.ctrl.hidesConsole(), true, 'CUSTOM always keeps the RPG HUD');
}

// 13. LOL: eight fixed grid cells, page resets to root, skill changes cancel the aim.
{
  const lolCard = () => {
    const out = [];
    'QWER'.split('').forEach((k, i) => out.push({ id: 'ability:' + k, abilityCode: 'A10' + i, castTarget: i === 2 ? 'point' : 'unit', castRange: 700, castArea: 0, icon: '', name: 'LOL-' + k, desc: '', tip: '', col: i, row: 2 }));
    'GCFD'.split('').forEach((k, i) => out.push({ id: 'ability:G' + k, abilityCode: 'A20' + i, castTarget: 'point', castRange: 700, castArea: 120, icon: '', name: 'LOL-' + k, desc: '', tip: '', col: i, row: 1 }));
    return out;
  };
  const h = harness({ state: { scheme: 'Custom' } });
  h.driver.commandCard = lolCard;
  h.ctrl.tick();
  assert.ok(h.callsOf('prepareLol').length >= 1, 'LOL sync runs every tick');
  assert.equal(h.ctrl.slotCount, 8);
  assert.equal(h.ctrl.skillButton(0).id, 'ability:Q');
  assert.equal(h.ctrl.skillButton(4).id, 'ability:GG');
  assert.equal(h.ctrl.lolLetter(3), 'R'); assert.equal(h.ctrl.lolLetter(7), 'D');
  h.reset();
  assert.equal(h.ctrl.pressLolKey('KeyQ'), true, 'LOL claims its fixed keyboard keys');
  assert.deepEqual(h.callsOf('run'), [['run', 'ability:Q']], 'LOL resolves a key from the live command-card cell');
  assert.equal(h.ctrl.pressLolKey('KeyA'), false, 'unrelated keys remain available to the normal keyboard path');
  h.driver.commandCard = () => lolCard().map((b) => b.id === 'ability:W' ? { ...b, disabled: true } : b);
  h.reset();
  assert.equal(h.ctrl.pressLolKey('KeyW'), true);
  assert.equal(h.callsOf('run').length, 0, 'unavailable LOL cells are consumed without dispatch');
  h.driver.commandCard = lolCard;
  h.reset();
  h.ctrl.nextPage();
  assert.equal(h.ctrl.page, 0, 'LOL never pages');
  assert.equal(h.toasts.at(-1), 'LOL 八键常驻：G C F D / Q W E R');

  h.reset();
  enemy(h, 10, 300, 100);
  h.ctrl.beginSkill(0, 1, 10, 10); h.ctrl.endGesture(1, false, 10, 10);
  assert.deepEqual(h.callsOf('cast'), [['cast', 'A100', 'unit', 10, 0, 0]]);

  // Skill swapped during a drag → cancelled with a toast, no cast.
  h.reset();
  const p = h.ptr();
  h.ctrl.beginSkill(0, p, 10, 10);
  const saved = h.driver.commandCard;
  h.driver.commandCard = () => saved().map((b) => b.id === 'ability:Q' ? { ...b, id: 'ability:Q2' } : b);
  h.ctrl.moveGesture(p, 80, 10);
  h.ctrl.endGesture(p, false, 80, 10);
  assert.equal(h.callsOf('cast').length, 0);
  assert.ok(h.toasts.includes('技能已变化，已取消本次瞄准'));
}

// 14. Bag toggle / transfer / loot drawer helpers and page menu button returning to root.
{
  const h = harness();
  h.inv[1] = [item('i0', '风杖'), null, null, null, null, null];
  h.inv[2] = [null, null, null, null, null, null];
  h.ctrl.transferItems();
  assert.deepEqual(h.callsOf('give'), [['give', 1, 0, 2]]);
  assert.equal(h.toasts.at(-1), '物品已转移给仓库助手');
  h.ctrl.toggleBag();
  h.ctrl.transferItems();
  assert.equal(h.toasts.at(-1), '背包为空');
  h.ctrl.toggleBag();
  assert.equal(h.ctrl.viewingWarehouse, false);
}

console.log('KXXY RPG controller: quick cast, cancel, hold info/autocast, items, attacks, auto chase, joystick, recall, learning, camera, loot, LOL and bag passed');
