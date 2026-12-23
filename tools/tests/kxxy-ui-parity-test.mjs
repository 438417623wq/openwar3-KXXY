// Verifies KXXY 0.5.921 UI & mode parity: LolHeroVitals, RpgHealthBarPalette, item rarity colors,
// 8-layer floating ball + LOL console + live health-bar previews + draggable RPG/LOL editor in
// BrowserOverlay, and RPG/LOL HUD visual structures (Jade bar, Target Lock War Card, Shop) in KxxyMobile.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

class ClassList {
  constructor(el) { this.el = el; }
  values() { return this.el._cls.split(/\s+/).filter(Boolean); }
  contains(k) { return this.values().includes(k); }
  add(k) { for (const p of String(k).split(/\s+/).filter(Boolean)) if (!this.contains(p)) this.el._cls = [...this.values(), p].join(' '); }
  remove(k) { const drop = new Set(String(k).split(/\s+/).filter(Boolean)); this.el._cls = this.values().filter(x => !drop.has(x)).join(' '); }
  toggle(k, on) { if (on === undefined) on = !this.contains(k); if (on) this.add(k); else this.remove(k); return on; }
}

class El {
  children = []; parentNode = null; hidden = false; _cls = ''; textContent = ''; ariaLabel = ''; type = ''; value = ''; title = '';
  dataset = {}; attrs = {}; listeners = [];
  style = { cssText: '', setProperty(k, v) { this[k] = v; } };
  classList = new ClassList(this);
  constructor(tag) { this.tag = tag; }
  get className() { return this._cls; }
  set className(v) { this._cls = String(v); }
  get nextSibling() { if (!this.parentNode) return null; const a = this.parentNode.children; return a[a.indexOf(this) + 1] ?? null; }
  _unlink() { if (!this.parentNode) return; const a = this.parentNode.children; const i = a.indexOf(this); if (i >= 0) a.splice(i, 1); this.parentNode = null; }
  append(...xs) { for (const x of xs) { x._unlink(); x.parentNode = this; this.children.push(x); } }
  appendChild(x) { this.append(x); return x; }
  prepend(...xs) { for (const x of xs) x._unlink(); for (const x of xs) x.parentNode = this; this.children = [...xs, ...this.children]; }
  insertBefore(x, ref) { x._unlink(); const i = this.children.indexOf(ref); x.parentNode = this; if (i < 0) this.children.push(x); else this.children.splice(i, 0, x); }
  replaceChildren(...xs) { for (const c of this.children) c.parentNode = null; this.children = []; this.append(...xs); }
  remove() { this._unlink(); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this._cls = String(v); }
  addEventListener(type, fn) { this.listeners.push([type, fn]); }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => {
      for (const c of n.children) {
        if (sel === '[data-key]' && c.dataset?.key) out.push(c);
        else if (sel === '.pressed' && c.classList.contains('pressed')) out.push(c);
        walk(c);
      }
    };
    walk(this); return out;
  }
  setPointerCapture() {}
  hasPointerCapture() { return false; }
  releasePointerCapture() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 52, height: 52 }; }
  find(pred) { if (pred(this)) return this; for (const c of this.children) { const r = c.find(pred); if (r) return r; } return null; }
  findAll(pred, out = []) { if (pred(this)) out.push(this); for (const c of this.children) c.findAll(pred, out); return out; }
}

const body = new El('body');
const docEl = new El('html');
let timerId = 0;
const doc = {
  body, documentElement: docEl, hidden: false, activeElement: null,
  createElement: (tag) => new El(tag),
  createElementNS: (_ns, tag) => new El(tag),
  querySelector: () => null,
  addEventListener() {},
};
const win = {
  innerWidth: 960, innerHeight: 480,
  setTimeout: () => ++timerId, clearTimeout() {}, setInterval: () => ++timerId, clearInterval() {},
  addEventListener() {}, removeEventListener() {},
};
let stored = null;
const sandbox = {
  document: doc, window: win, console, Element: El, btoa: (s) => Buffer.from(s).toString('base64'),
  innerWidth: 960, innerHeight: 480, performance: { now: () => 2000 },
  setTimeout: () => ++timerId, clearTimeout() {}, setInterval: () => ++timerId, clearInterval() {},
  crypto: { randomUUID: () => 'test-uuid-' + (++timerId) },
  localStorage: { getItem: () => stored, setItem: (_, v) => { stored = v; }, removeItem: () => { stored = null; } },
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

// 1. LolHeroVitals + palette + item quality + armor type labels.
const vitalsMod = compile('lolVitals', {});
const vitals = new vitalsMod.LolHeroVitals();
vitals.update(1, 1000, 1000, 500, 500, 0.016);
assert.equal(vitals.hp, 1);
assert.equal(vitals.percent, '100%');
assert.equal(vitals.critical(), false);

// Damage triggers amber trail that trails behind hp.
vitals.update(1, 200, 1000, 400, 500, 0.016);
assert.equal(vitals.hp, 0.2);
assert.ok(vitals.trail > 0.9, 'damage trail starts at previous HP');
assert.equal(vitals.critical(), true, '<25% HP is critical');
vitals.update(1, 200, 1000, 400, 500, 0.2);
assert.ok(vitals.trail > vitals.hp && vitals.trail < 1, 'trail decays smoothly');

// Heal triggers flash and merged +HP popup.
vitals.update(1, 450, 1000, 400, 500, 0.05);
assert.equal(vitals.healText, '+250');
assert.ok(vitals.healFlash() > 0.5);
vitals.update(1, 600, 1000, 400, 500, 0.05);
assert.equal(vitals.healText, '+400', 'rapid heals merge into one readable popup');

assert.equal(vitalsMod.compactNumber(12500), '1.2万');
assert.equal(vitalsMod.compactNumber(250000000), '2.5亿');
assert.equal(vitalsMod.parseItemQualityColor('|cff00ff88翠玉长剑|r'), 'rgb(64,255,136)');
assert.equal(vitalsMod.parseItemQualityColor('普通短剑'), 'rgb(235,199,112)');
assert.equal(vitalsMod.defenseTypeLabel('fort'), '城甲');
assert.equal(vitalsMod.defenseTypeLabel('hero'), '英雄');
assert.equal(vitalsMod.paletteColorAt(0xffff0000, 0xffffff00, 0xff00ff00, 0.5), 'rgb(255,255,0)');

// 2. BrowserOverlay: 8-layer ball on non-iOS, docked tap expands first, LOL panel + 8-key preview,
//    health-bar live preview sheet, and draggable Chinese-labeled RPG/LOL layout editor.
const stateMod = compile('state', {});
const overlayModelMod = compile('overlayModel', { './state': stateMod });
const rpgLayoutMod = compile('rpgLayout', { './state': stateMod });
const defaultsMod = compile('iosDefaults', {});
const { BrowserOverlay } = compile('browserOverlay', {
  './state': stateMod, './overlayModel': overlayModelMod, './rpgLayout': rpgLayoutMod,
  '../../platform/kxxy': { isIOSApp: () => false }, './iosDefaults': defaultsMod,
});

const overlay = new BrowserOverlay(defaultsMod.IOS_BROWSER_SNAPSHOT, [...defaultsMod.IOS_CONTROL_ICONS], () => {});
const ball = body.find(e => e.ariaLabel === '悬浮球：操作控制台');
assert.ok(ball, 'floating ball mounted');
const mark = ball.find(e => e.classList.contains('kxxy-ball-mark'));
assert.equal(mark.hidden, false, 'non-iOS ball still wears the authentic KXXY vector glyph');
const mouseBadge = ball.find(e => e.classList.contains('kxxy-mouse-badge'));
assert.equal(mouseBadge.hidden, false, 'RTS mode shows inward-facing mouse L/R badge on all platforms');

// Docked tap expands without opening panel immediately.
ball.classList.add('docked');
ball.onclick();
assert.equal(ball.classList.contains('docked'), false, 'tapping docked ball expands it first');
const panel = body.find(e => e.classList.contains('kxxy-control-center'));
assert.equal(panel.hidden, true, 'expanding a docked ball does not jump straight into the panel');

// Second tap opens panel, switch to LOL, inspect 专属 tab & health-bar live preview.
ball.onclick();
assert.equal(panel.hidden, false);
const grid = panel.find(e => e.classList.contains('kxxy-mode-grid'));
grid.children[5].onclick(); // Custom = LOL
assert.equal(panel.find(e => e.tag === 'strong').textContent, 'LOL 快捷控制台');
const tabs = panel.find(e => e.classList.contains('kxxy-segments'));
tabs.children[2].onclick(); // 专属
const lolPreview = panel.find(e => e.classList.contains('kxxy-lol-grid-preview'));
assert.ok(lolPreview, 'LOL tab renders fixed 8-key GCFD/QWER grid preview');
assert.deepEqual(lolPreview.children.map(c => c.textContent), ['G', 'C', 'F', 'D', 'Q', 'W', 'E', 'R']);

// Health bar live preview cards.
tabs.children[3].onclick(); // 显示
const hbBtn = panel.find(e => e.textContent.includes('血条颜色设置'));
hbBtn.onclick();
const sheet = body.find(e => e.classList.contains('kxxy-property-sheet'));
assert.equal(sheet.hidden, false);
assert.equal(sheet.findAll(e => e.classList.contains('kxxy-hb-preview')).length, 4, '4 live gradient health-bar previews');

// Enter LOL layout editor and verify Chinese module labels, toolbar docking/collapse,
// key picker, zoom presets, learning settings and GCFD utility row sheet.
tabs.children[0].onclick();
assert.equal(panel.findAll(e => e.classList.contains('kxxy-stat-tile')).length, 3, '3-column summary stat tiles');
const editLol = panel.find(e => e.textContent.includes('编辑LOL 八键布局'));
editLol.onclick();
const toolbar = body.find(e => e.classList.contains('kxxy-edit-toolbar'));
assert.ok(toolbar.classList.contains('bottom'), 'RPG/LOL editor toolbar defaults to bottom');
toolbar.find(e => e.textContent === '⇅移顶').onclick();
assert.equal(toolbar.classList.contains('bottom'), false, 'toolbar docks to top');
toolbar.find(e => e.textContent === '收起').onclick();
assert.equal(toolbar.hidden, true, 'toolbar collapses cleanly');
body.find(e => e.classList.contains('kxxy-expand-toolbar')).onclick();
assert.equal(toolbar.hidden, false, 'expand pill restores toolbar');

toolbar.find(e => e.textContent === '+键盘钮').onclick();
assert.ok(sheet.find(e => e.textContent === '添加自定义键盘按钮'), 'key picker opens');
sheet.find(e => e.textContent === 'F2').onclick();
sheet.find(e => e.textContent === '确定放置').onclick();
assert.ok(JSON.parse(overlay.controlsState()).customRpgLayout.commands.some(c => c.c === '__KEY__:F2'), 'added F2 keyboard button');

toolbar.find(e => e.textContent === '⚙预设').onclick();
assert.ok(sheet.find(e => e.textContent === '功能预设与默认视距档位'), 'zoom presets dialog opens');
sheet.find(e => e.textContent === '广角防守 2.2×').onclick();
assert.equal(JSON.parse(overlay.controlsState()).viewZoom, 2.2, 'quick preset applies 2.2x zoom');

toolbar.find(e => e.textContent === '学习条').onclick();
assert.ok(sheet.find(e => e.textContent === '学习条设置'), 'learning settings sheet opens');

toolbar.find(e => e.textContent === 'GCFD整排').onclick();
assert.ok(sheet.find(e => e.textContent === 'G / C / F / D 整排调整'), 'LOL utility row sheet opens');
sheet.find(e => e.textContent === '↑ 上移').onclick();
assert.ok(JSON.parse(overlay.controlsState()).customRpgLayout.modules.skillG.dy > 0, 'GCFD row nudges together');
sheet.find(e => e.textContent === '恢复四键默认排列').onclick();
assert.equal(JSON.parse(overlay.controlsState()).customRpgLayout.modules.skillG.dy, 0, 'GCFD row resets cleanly');

const handles = body.findAll(e => e.classList.contains('kxxy-rpg-handle'));
assert.ok(handles.some(h => h.textContent === 'Q 格'), 'LOL editor labels Q cell');
assert.ok(handles.some(h => h.textContent === 'D 格'), 'LOL editor labels D cell');
assert.ok(handles.some(h => h.textContent === '翡翠状态栏'), 'LOL editor labels Jade stats bar');
assert.ok(handles.some(h => h.textContent === '小地图'), 'LOL editor labels minimap');

// Verify learning geometry direction=1 (right) and direction=2 (up).
const lolDefaults = { ...defaultsMod.IOS_BROWSER_SNAPSHOT, scheme: 'Custom' };
for (const [width, height] of [[852, 393], [960, 480]]) {
  const boxes = rpgLayoutMod.rpgLayout(width, height, lolDefaults);
  const orb = rpgLayoutMod.rpgLearningGeometry(width, height, lolDefaults, 4).orb;
  assert.equal(boxes.learnButtonRect.x, orb.x);
  assert.ok(orb.x > boxes.skillCircles3.x + boxes.skillCircles3.w, 'LOL learning button clears R');
}
const stDir = stateMod.normalizeState({ ...defaultsMod.IOS_BROWSER_SNAPSHOT, scheme: 'Rpg' }, defaultsMod.IOS_BROWSER_SNAPSHOT);
stDir.rpgLayout.learning = { pageSize: 4, direction: 1, spacing: 0.12, autoOpen: true };
const gRight = rpgLayoutMod.rpgLearningGeometry(960, 480, stDir, 4);
assert.ok(gRight.cells[0].x >= gRight.orb.x, 'direction=1 places learning cells to the right');
stDir.rpgLayout.learning.direction = 2;
const gUp = rpgLayoutMod.rpgLearningGeometry(960, 480, stDir, 4);
assert.ok(gUp.cells[0].y >= gUp.orb.y + gUp.orb.h, 'direction=2 places learning cells upward');

// 3. KxxyMobile: verify RPG War Card / Resource Bar / Shop and LOL Jade Bar + World Jade Bar.
const units = new Map([
  [1, { id: 1, kind: 'unit', name: '剑圣', properName: '萨穆罗', icon: 'hero.png', wx: 100, wy: 100, x: 300, y: 240, distance: 0, hp: 620, maxHp: 1000, mana: 180, maxMana: 300, hero: true, building: false, own: true, ally: true, neutral: false, shop: false, gate: false, warehouse: false, townHall: false, visible: true, dead: false, level: 7 }],
  [9, { id: 9, kind: 'unit', name: '地精商店', icon: 'shop.png', wx: 200, wy: 100, x: 420, y: 240, distance: 100, hp: 500, maxHp: 500, mana: 0, maxMana: 0, hero: false, building: true, own: false, ally: false, neutral: true, shop: true, gate: false, warehouse: false, townHall: false, visible: true, dead: false }],
  [12, { id: 12, kind: 'unit', name: '深渊领主', icon: 'boss.png', wx: 250, wy: 150, x: 500, y: 200, distance: 160, hp: 2400, maxHp: 5000, mana: 400, maxMana: 600, hero: false, building: false, own: false, ally: false, neutral: false, shop: false, gate: false, warehouse: false, townHall: false, visible: true, dead: false, level: 12, boss: true, damageMin: 80, damageMax: 95, damageBonus: 12, armor: 10, armorBonus: 3, armorType: 'heavy', moveSpeed: 290, invulnerable: false }],
]);
const driver = {
  selection: () => ({ id: 1, name: '剑圣', properName: '萨穆罗', icon: 'hero.png', isHero: true, level: 7, hp: 620, maxHp: 1000, mana: 180, maxMana: 300, xp: 450, xpThis: 300, xpNext: 600, damageMin: 42, damageMax: 56, damageBonus: 8, armor: 6, armorBonus: 2, armorTotal: 8, primaryAttr: 'agi', strength: 22, agility: 35, intelligence: 16, strengthBonus: 0, agilityBonus: 6, intelligenceBonus: 0, buffs: [{ icon: 'b.png', name: '疾风步', tip: '', hostile: false, level: 1 }] }),
  selectionId: () => 1,
  resources: () => ({ gold: 1250, lumber: 340, foodUsed: 5, foodMax: 24 }),
  heroBar: () => [{ icon: 'hero.png' }], blpUrl: (p) => p, cardPage: () => 'root',
  commandCard: () => [
    { id: 'cast:AOwk', abilityCode: 'AOwk', name: '疾风步', icon: 'wk.png', row: 2, col: 0, disabled: false, active: false, gold: 0, lumber: 0, food: 0, hotkey: 'Q', desc: '' },
    { id: 'buy:phea', name: '治疗药水', icon: 'pot.png', row: 0, col: 0, disabled: false, active: false, gold: 150, lumber: 0, food: 0, hotkey: 'P', desc: '恢复生命' },
  ],
  followSelection() {}, runCommand() {}, useInventory() {}, clearOrderMode() {}, openConsolePanel: () => true,
};
const host = {
  driver,
  targeting: () => false,
  rpgConsoleHidden() {},
  rpgHeroId: () => 1, rpgWarehouseId: () => null,
  rpgUnit: (id) => units.get(id) ?? null,
  rpgSkills: () => [], rpgSkillPoints: () => 2,
  rpgInventory: () => [],
  rpgNearby: (kind) => kind === 'interact' ? [units.get(9)] : kind === 'item' ? [{ id: 50, kind: 'item', name: '|cffaa44ff紫罗兰之戒|r', rawName: '|cffaa44ff紫罗兰之戒|r', icon: 'ring.png', wx: 120, wy: 120, x: 320, y: 260, distance: 30, hp: 75, maxHp: 75, mana: 0, maxMana: 0, hero: false, building: false, own: false, ally: false, neutral: true, shop: false, gate: false, warehouse: false, townHall: false, visible: true, dead: false, charge: 3 }] : [units.get(12)],
  rpgCombat: () => ({ id: 1, x: 100, y: 100, facing: 0, range: 128, cooldownLeft: 0, swingLeft: -1, order: 'idle', dead: false, weapon: true }),
  rpgWorldToScreen: () => ({ x: 400, y: 240 }),
  rpgWorldCircle: () => ({ x: 400, y: 240, r: 40 }),
  rpgCameraLock: () => true, rpgSelect: () => true,
  rpgInteract: () => ({ kind: 'shop', ok: true }),
  rpgPrepareLol: () => true, rpgCanHit: () => true, rpgCanPursue: () => true,
  rpgMode: () => ({ multiplayer: false, singlePlayer: true, replay: false }), rpgMapKey: () => 'test:0',
};
const androidNS = { androidMatch: host };
const ctrlMod = compile('rpgController', { '../androidMatch': androidNS });
const mobileMod = compile('mobile', {
  '../androidMatch': androidNS, './state': stateMod, './rpgLayout': rpgLayoutMod,
  './rpgController': ctrlMod, './lolVitals': vitalsMod, './mobile.css': {},
});

const rpgState = stateMod.normalizeState({ ...defaultsMod.IOS_BROWSER_SNAPSHOT, scheme: 'Rpg' }, defaultsMod.IOS_BROWSER_SNAPSHOT);
const mobile = new mobileMod.KxxyMobile(() => rpgState, () => true, () => {}, () => {});
mobile.update(true);
assert.ok(mobile.root.find(e => e.classList.contains('kxxy-resource-bar')), 'RPG renders unified glass resource bar');
assert.ok(mobile.root.find(e => e.classList.contains('kxxy-stats-classic')), 'RPG renders classic War3 stats panel');
assert.ok(mobile.root.find(e => e.classList.contains('kxxy-minimap-frame')), 'RPG renders ornate gold minimap corner frame');
assert.ok(mobile.root.find(e => e.classList.contains('kxxy-joy-ticks')), 'RPG joystick renders 4-way compass ticks');

// Open shop via NPC button & verify RPG shop panel opens with Buy/Sell tabs.
const npcBtn = mobile.root.find(e => e.dataset?.control === 'npcInteractBtn');
assert.equal(npcBtn.hidden, false);
npcBtn.onclick();
const shop = mobile.root.find(e => e.classList.contains('kxxy-shop-panel'));
assert.equal(shop.hidden, false, 'tapping nearby shop opens MeleeUIRpgShop overlay');
assert.ok(shop.find(e => e.textContent === '购买') && shop.find(e => e.textContent === '出售'), 'shop panel has Buy and Sell tabs');

// Switch to LOL mode & verify Jade stats panel, 8 permanent QWER/GCFD badges, and world Jade bar.
rpgState.scheme = 'Custom';
mobile.update(true);
assert.ok(mobile.root.find(e => e.classList.contains('kxxy-stats-lol')), 'LOL renders Jade bevel stats panel');
const lolKeys = mobile.root.findAll(e => e.classList.contains('kxxy-lol-key')).map(e => e.textContent);
assert.deepEqual(lolKeys, ['Q', 'W', 'E', 'R', 'G', 'C', 'F', 'D'], 'LOL keeps all 8 persistent QWER/GCFD key badges');
const svg = mobile.root.find(e => e.classList.contains('kxxy-world-overlay'));
assert.ok(svg.children.some(c => c.tag === 'rect' && c.attrs.fill === '#1fd181'), 'LOL renders world-space overhead Jade HP bar');

console.log('KXXY UI parity passed: LolHeroVitals trail/heal/compact, 8-layer ball, LOL console, live health-bar preview, draggable Chinese layout editor, RPG shop and LOL Jade HUD');
