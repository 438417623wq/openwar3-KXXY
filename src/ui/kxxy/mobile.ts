// KXXY controls 0.5.921 (62305762), AGPL-3.0. Geometry, visual palettes and gesture state
// originate in MeleeUIRpg / LolJadeBars / MeleeUIRpgShop; HudDriver + AndroidMatchHost replace
// the Warsmash engine connection. Built with plain DOM/SVG nodes (no innerHTML) so headless
// unit tests and WebViews behave identically.
import { androidMatch, type RpgTarget } from '../androidMatch';
import type { CommandButton } from '../hud';
import { isRpgLike, type ControlsState, type RpgLayoutState } from './state';
import { rpgLayout, rpgLearningGeometry, rpgLootGeometry, rpgPassiveGeometry, type Box } from './rpgLayout';
import { RpgController } from './rpgController';
import {
  defenseTypeLabel, formatCompactHp, LolHeroVitals, paletteColorAt, parseItemQualityColor, TargetHpTrail,
} from './lolVitals';
import './mobile.css';

const NL = String.fromCharCode(10);
const plain = (s: string) => (s ?? '').replace(/[|]c[0-9a-f]{8}|[|]r/gi, '').replace(/[|]n/g, ' ').trim();
const SVG_NS = 'http://www.w3.org/2000/svg';

function mk<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}
function svgEl(tag: string, attrs: Record<string, string | number>): Element {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}
function makeIconSvg(cls: string, paths: Array<[string, Record<string, string | number>]>): Element | null {
  if (typeof document.createElementNS !== 'function') return null;
  const s = svgEl('svg', { class: cls, viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  for (const [tag, attrs] of paths) s.appendChild(svgEl(tag, attrs));
  return s;
}

interface SkillDom {
  btn: HTMLButtonElement;
  icon: HTMLElement;
  sweep: HTMLElement;
  cd: HTMLElement;
  lvl: HTMLElement;
  key: HTMLElement;
  label: HTMLElement;
}
interface ItemSlotDom {
  btn: HTMLButtonElement;
  icon: HTMLElement;
  cdCurtain: HTMLElement;
  cdText: HTMLElement;
  charge: HTMLElement;
  index: HTMLElement;
}
interface ItemOrbDom {
  btn: HTMLButtonElement;
  icon: HTMLElement;
  sweep: HTMLElement;
  cd: HTMLElement;
  charge: HTMLElement;
}
interface LootRowDom {
  btn: HTMLButtonElement;
  iconWrap: HTMLElement;
  name: HTMLElement;
  sub: HTMLElement;
}

export class KxxyMobile {
  private root = document.createElement('nav');
  private nodes = new Map<string, HTMLElement>();
  private skillDoms: SkillDom[] = [];
  private itemDoms: ItemSlotDom[] = [];
  private itemOrbDoms: ItemOrbDom[] = [];
  private lootRowDoms: LootRowDom[] = [];
  private boxes: Record<string, Box> = {};
  private layoutW = 0; private layoutH = 0;
  private kind = ''; private bagCollapsed = false;
  private itemOrbs: number[] = [];
  private stickPointer: number | null = null; private timer = 0; private attackTimer = 0;
  private minimap: { el: HTMLElement; parent: Node; next: ChildNode | null; style: string } | null = null;
  private consoleHidden = false;
  private info = document.createElement('aside');
  private infoTimer = 0;
  private overlay: SVGSVGElement | null = null;
  private recallMenu: HTMLElement | null = null;
  private shopPanel: HTMLElement | null = null;
  private dragGhost: HTMLElement | null = null;
  private passiveBarEl: HTMLElement | null = null;
  private passiveNodes: HTMLButtonElement[] = [];
  private buffBarEl: HTMLElement | null = null;
  private resValues: { gold?: HTMLElement; lumber?: HTMLElement; food?: HTMLElement } = {};
  private heroPortDom: { art: HTMLElement; hpFill: HTMLElement; lv: HTMLElement } | null = null;
  private whPortDom: { art: HTMLElement; tag: HTMLElement } | null = null;
  private joyDom: { knob: HTMLElement; dz: HTMLElement; beam: HTMLElement; hold: HTMLElement } | null = null;
  private pickupDom: { badge: HTMLElement } | null = null;
  private recallDom: { prog: HTMLElement; label: HTMLElement } | null = null;
  private learnDom: { book: Element | null; back: Element | null; text: HTMLElement } | null = null;
  private lootHeaderDom: { title: HTMLElement; empty: HTMLElement } | null = null;
  private ctrl: RpgController;
  private vitals = new LolHeroVitals();
  private targetTrail = new TargetHpTrail();
  private lastPaintMs = 0;
  private statsMode: '' | 'classic' | 'lol' = '';
  private statsEls: Record<string, HTMLElement> = {};
  private lockEls: Record<string, HTMLElement> = {};

  constructor(private state: () => ControlsState, private live: () => boolean, private key: (key: string) => void, private feedback: () => void,
    private settingsChanged: () => void = () => {}) {
    this.root.className = 'kxxy-mobile'; this.root.ariaLabel = 'KXXY 移动操控'; this.root.hidden = true;
    this.info.className = 'kxxy-info'; this.info.hidden = true; document.body.append(this.root, this.info);
    this.ctrl = new RpgController(state, () => androidMatch?.driver, {
      toast: (text) => this.showInfo(text),
      refresh: () => this.refresh(),
      openRecallMenu: () => this.setRecallMenu(true),
      closeRecallMenu: () => this.setRecallMenu(false),
    }, settingsChanged);
  }
  private get driver() { return androidMatch?.driver; }
  private get host() { return androidMatch; }

  /** Let the LOL fixed-cell scheme claim its eight keys before the legacy command-card handler. */
  pressLolKey(code: string, repeat = false): boolean {
    if (!this.live() || this.state()?.scheme !== 'Custom') return false;
    if (repeat) return /^Key[QWERGCFD]$/.test(code);
    const consumed = this.ctrl.pressLolKey(code);
    if (consumed) this.refresh();
    return consumed;
  }
  private get custom() { return this.state()?.scheme === 'Custom'; }
  private get rpg() { return isRpgLike(this.state()?.scheme); }
  private layoutState(): RpgLayoutState { const st = this.state(); return this.custom ? st.customRpgLayout ?? st.rpgLayout : st.rpgLayout; }
  private visible(id: string): boolean { const m = this.layoutState()?.modules?.[id]; return m ? m.v !== false : true; }
  private active(): boolean { return this.rpg; }
  private refresh(): void { if (this.layoutW && this.layoutH && this.kind === this.state()?.scheme) this.paint(); }
  private place(el: HTMLElement, id: string): void { const b = this.boxes[id]; if (b) this.placeBox(el, b); }
  private placeBox(el: HTMLElement, b: Box): void {
    if (!b) return;
    Object.assign(el.style, { left: b.x + 'px', top: (this.layoutH - b.y - b.h) + 'px', width: b.w + 'px', height: b.h + 'px', borderRadius: b.r ? '50%' : '' });
    el.style.setProperty('--control-font', Math.max(8, Math.min(b.w * .23, b.h * .30)) + 'px');
  }
  private module(el: HTMLElement, id: string): void {
    const m = this.layoutState()?.modules?.[id]; if (m) { el.style.opacity = String(m.a); if (m.v === false) el.hidden = true; }
  }
  private element(id: string, label: string, action?: () => void, mod?: string, cls = ''): HTMLButtonElement {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'kxxy-button ' + cls; b.textContent = label; b.ariaLabel = label; b.dataset.control = id;
    this.place(b, id); if (mod) this.module(b, mod); if (action) b.onclick = () => { if (this.live()) { this.feedback(); action(); } };
    this.root.append(b); this.nodes.set(id, b); return b;
  }
  private panel(id: string, mod?: string, cls = ''): HTMLElement {
    const el = document.createElement('section'); el.className = 'kxxy-panel' + (cls ? ' ' + cls : ''); el.dataset.control = id;
    this.place(el, id); if (mod) this.module(el, mod); this.root.append(el); this.nodes.set(id, el); return el;
  }

  layout(): void {
    this.release(); this.restoreMinimap(); this.root.replaceChildren(); this.nodes.clear();
    this.skillDoms = []; this.itemDoms = []; this.itemOrbDoms = []; this.lootRowDoms = [];
    this.itemOrbs = []; this.passiveNodes = []; this.passiveBarEl = null; this.buffBarEl = null;
    this.overlay = null; this.recallMenu = null; this.shopPanel = null; this.dragGhost = null;
    this.resValues = {};
    this.heroPortDom = null; this.whPortDom = null; this.joyDom = null; this.pickupDom = null;
    this.recallDom = null; this.learnDom = null; this.lootHeaderDom = null;
    this.statsMode = ''; this.statsEls = {}; this.lockEls = {};
    this.kind = this.state()?.scheme ?? ''; this.root.dataset.scheme = this.kind;
    this.root.classList.toggle('kxxy-lol', this.custom);
    if (!this.active()) {
      this.root.hidden = true; this.consoleHidden = false;
      this.host?.rpgConsoleHidden?.(false);
      document.body.classList.remove('kxxy-active', 'kxxy-console-replaced', 'kxxy-classic', 'kxxy-hide-board');
      this.root.classList.remove('kxxy-classic');
      return;
    }
    const st = this.state(); this.bagCollapsed = this.custom ? false : !!st.rpgInventoryCollapsed;
    this.layoutW = innerWidth; this.layoutH = innerHeight;
    this.boxes = rpgLayout(innerWidth, innerHeight, st, { layout: this.layoutState(), lootCount: 0 });
    this.buildRpg();
    this.buildOverlay();
    this.ctrl.setGeometry(innerWidth, innerHeight, this.boxes);
    if (!this.root.hidden) this.applyConsoleMode();
    this.paint();
  }

  private buildRpg(): void {
    // ① Ornate metallic gold minimap corner frame & ping pill.
    const mmFrame = mk('div', 'kxxy-minimap-frame'); mmFrame.dataset.control = 'minimapFrame';
    for (const c of ['tl', 'tr', 'bl', 'br']) mmFrame.append(mk('span', 'kxxy-corner ' + c));
    this.place(mmFrame, 'minimapRect'); this.module(mmFrame, 'minimap');
    this.root.append(mmFrame);
    this.element('pingBtn', '信号', () => this.driver?.armSignal(), 'minimap', 'pill-gold ping');

    // ②③ Hero & Warehouse portrait cards + Transfer / Follow.
    const heroBtn = this.element('heroPortraitRect', '', () => this.ctrl.selectHero(true), 'units', 'portrait');
    heroBtn.ariaLabel = '英雄';
    const hArt = mk('span', 'kxxy-port-art'), hBar = mk('span', 'kxxy-port-hp'), hFill = mk('i'), hLv = mk('span', 'kxxy-plate kxxy-port-lv', '英雄');
    hBar.append(hFill); heroBtn.append(hArt, hBar, hLv);
    this.heroPortDom = { art: hArt, hpFill: hFill, lv: hLv };

    const whBtn = this.element('warehousePortraitRect', '', () => this.ctrl.selectWarehouse(true), 'units', 'portrait');
    whBtn.ariaLabel = '仓库';
    const wArt = mk('span', 'kxxy-port-art'), wTag = mk('span', 'kxxy-plate kxxy-port-wh', '仓库');
    whBtn.append(wArt, wTag);
    this.whPortDom = { art: wArt, tag: wTag };

    this.element('transferBtn', '传物', () => this.ctrl.transferItems(), 'units', 'teal');
    this.element('cameraLockBtn', '锁定:智能', () => this.ctrl.toggleCameraLock(), 'units', 'camlock');

    // ⑩ Top action pills: Quests / Allies / Chat / Zoom.
    this.element('questBtn', '任务', () => { if (!this.driver?.openConsolePanel('quests')) this.key('F9'); }, 'topActions', 'pill-gold');
    this.element('alliesBtn', '盟友', () => { if (!this.driver?.openConsolePanel('allies')) this.key('F11'); }, 'topActions', 'pill-slate');
    this.element('chatBtn', '聊天', () => this.driver?.openConsolePanel('chat'), 'topActions', 'pill-slate');
    this.element('zoomBtn', '视距1.00', () => this.ctrl.cycleZoom(), 'topActions', 'pill-teal');

    // ⑩ Unified dark-glass top resource capsule (Gold / Lumber / Food with glowing gem dots).
    const gBox = this.boxes.goldPill, fBox = this.boxes.foodPill;
    const resBar = mk('section', 'kxxy-panel kxxy-resource-bar'); resBar.dataset.control = 'topResources';
    if (gBox && fBox) {
      this.placeBox(resBar, { x: gBox.x, y: gBox.y, w: (fBox.x + fBox.w) - gBox.x, h: gBox.h, cx: 0, cy: 0, r: 0 });
    }
    this.module(resBar, 'topResources');
    for (const [k, cls] of [['gold', 'gem-gold'], ['lumber', 'gem-lumber'], ['food', 'gem-food']] as const) {
      const seg = mk('span', 'kxxy-res-item ' + cls);
      const val = mk('b', '', '0');
      seg.append(mk('i', 'kxxy-gem'), val);
      resBar.append(seg);
      this.resValues[k] = val;
    }
    this.root.append(resBar);
    // Keep logical panel entries for layout tests / geometry lookups (transparent click-free).
    for (const id of ['goldPill', 'lumberPill', 'foodPill']) { const p = this.panel(id, 'topResources', 'kxxy-res-ghost'); p.hidden = true; }

    // ⑧ Top menu pills: Multiboard / Skill toggle / Menu (with 3-bar icon).
    this.element('multiboardBtn', '藏面板', () => this.toggleMultiboard(), 'topMenu', 'pill-teal');
    this.element('skillToggleBtn', this.custom ? 'LOL' : '技能:开', () => this.toggleSkills(), 'topMenu', 'pill-teal');
    const menuBtn = this.element('menuBtn', '', () => this.driver?.openConsolePanel('menu'), 'topMenu', 'pill-gold pill-menu');
    menuBtn.ariaLabel = '菜单';
    const bars = mk('span', 'kxxy-menu-bars'); bars.append(mk('i'), mk('i'), mk('i'));
    menuBtn.append(bars, mk('span', '', '菜单'));

    // ⑨ Right Backpack: Hero/Warehouse tab + collapse chevron + 6 item slots + compact footer.
    this.panel('inventoryPanelRect', 'inventory', 'kxxy-inv-shell');
    const header = this.element('inventoryHeaderRect', '背包', () => this.toggleCollapse(), 'inventory', 'inv-header');
    header.onclick = () => { if (this.live()) { this.feedback(); this.toggleCollapse(); } };
    this.element('inventoryHeroTabRect', '英雄包 ⇄', () => this.ctrl.toggleBag(), 'inventory', 'inv-tab');
    this.element('inventoryCollapseBtn', '▾', () => this.toggleCollapse(), 'inventory', 'inv-collapse');
    for (let i = 0; i < 6; i++) {
      const b = this.element('itemSlotRects' + i, '', undefined, 'inventory', 'item');
      const icon = mk('span', 'kxxy-slot-art');
      const cdCurtain = mk('span', 'kxxy-slot-cd');
      const cdText = mk('span', 'kxxy-slot-cd-text');
      const charge = mk('span', 'kxxy-plate kxxy-slot-charge');
      const idx = mk('span', 'kxxy-slot-idx', String(i + 1));
      b.append(icon, cdCurtain, cdText, charge, idx);
      this.itemDoms.push({ btn: b, icon, cdCurtain, cdText, charge, index: idx });
      this.bindItemSlot(b, i);
    }
    this.element('inventoryFooterTransferBtn', '传物', () => this.ctrl.transferItems(), 'inventory', 'inv-foot teal');
    this.element('inventoryFooterQuickBtn', '快施:开', () => this.toggleQuickCast(), 'inventory', 'inv-foot');

    // ⑤ Bottom stats panel (Classic War3 or LOL Jade) + Buff strip above it.
    this.panel('statsBarRect', 'classicStats', this.custom ? 'kxxy-stats-lol' : 'kxxy-stats-classic');
    this.buildStatsInner();
    const buffBar = mk('div', 'kxxy-buff-strip'); buffBar.dataset.control = 'buffStrip';
    this.root.append(buffBar); this.buffBarEl = buffBar;

    // ① Recall orb (Castle icon + channel progress ring).
    const recallBtn = this.element('recallRect', '', undefined, 'recall', 'recall-orb');
    recallBtn.ariaLabel = '回城';
    const recallDisc = mk('span', 'kxxy-recall-disc');
    const recallRing = mk('span', 'kxxy-recall-inner-ring');
    const recallProg = mk('span', 'kxxy-recall-prog');
    const castleSvg = makeIconSvg('kxxy-emblem', [
      ['rect', { x: 5, y: 11, width: 14, height: 8, rx: 1, fill: '#fad473' }],
      ['rect', { x: 5, y: 7, width: 3.2, height: 4.5, fill: '#ffe69e' }],
      ['rect', { x: 10.4, y: 7, width: 3.2, height: 4.5, fill: '#ffe69e' }],
      ['rect', { x: 15.8, y: 7, width: 3.2, height: 4.5, fill: '#ffe69e' }],
      ['rect', { x: 10.2, y: 13.5, width: 3.6, height: 5.5, rx: 1, fill: '#08263d' }],
    ]);
    if (castleSvg) recallDisc.append(castleSvg);
    recallDisc.append(recallRing, recallProg);
    const recallLabel = mk('span', 'kxxy-recall-lbl', '回城');
    recallBtn.append(recallDisc, recallLabel);
    this.recallDom = { prog: recallProg, label: recallLabel };
    this.bindRecall(recallBtn);

    // ⑦ Combat cluster: Stop/Hold, Attack orb with sword emblem, Minion/Gate with silhouettes.
    const stop = this.element('stopCircle', '停S', undefined, 'stop', 'slate order-orb');
    stop.onclick = () => { if (this.live()) { this.feedback(); const id = this.ctrl.controlledHeroUnit(); if (id !== null) this.host?.rpgOrder?.(id, 'stop'); this.showInfo('停止 (S)'); } };
    const hold = this.element('holdCircle', '守H', undefined, 'hold', 'slate order-orb');
    hold.onclick = () => { if (this.live()) { this.feedback(); const id = this.ctrl.controlledHeroUnit(); if (id !== null) this.host?.rpgOrder?.(id, 'hold'); this.showInfo('保持原位 (H)'); } };

    const atkBtn = this.element('attackCircle', '', undefined, 'combat', 'attack');
    atkBtn.ariaLabel = '攻击';
    const swordSvg = makeIconSvg('kxxy-sword-svg', [
      ['path', { d: 'M18.5 4.5 L15.5 4.5 L8.5 11.5 L11.5 14.5 L18.5 7.5 Z', fill: '#ffe8a3', stroke: '#f0b848', 'stroke-width': 0.9 }],
      ['path', { d: 'M7 11 L12 16', stroke: '#ffd97a', 'stroke-width': 2.2, 'stroke-linecap': 'round' }],
      ['path', { d: 'M8.8 14.2 L5.2 17.8', stroke: '#d69738', 'stroke-width': 2.4, 'stroke-linecap': 'round' }],
      ['circle', { cx: 4.8, cy: 18.2, r: 1.4, fill: '#ffe8a3' }],
    ]);
    if (swordSvg) atkBtn.append(swordSvg);
    atkBtn.append(mk('span', 'kxxy-atk-lbl', '攻击'));
    this.bindAttack(atkBtn, 0);

    const minionBtn = this.element('minionCircle', '', undefined, 'combat', 'aux-minion');
    minionBtn.ariaLabel = '攻击小兵';
    const minSvg = makeIconSvg('kxxy-aux-svg', [
      ['circle', { cx: 12, cy: 7.5, r: 3.4, fill: '#d9f5e6' }],
      ['path', { d: 'M6.5 18.5 C6.5 13.8 8.8 11.8 12 11.8 C15.2 11.8 17.5 13.8 17.5 18.5 Z', fill: '#d9f5e6' }],
    ]);
    if (minSvg) minionBtn.append(minSvg);
    this.bindAttack(minionBtn, 1);

    const gateBtn = this.element('gateCircle', '', undefined, 'combat', 'aux-gate');
    gateBtn.ariaLabel = '攻击建筑';
    const gateSvg = makeIconSvg('kxxy-aux-svg', [
      ['rect', { x: 5.5, y: 10.5, width: 13, height: 8.5, rx: 1, fill: '#fae0a6' }],
      ['rect', { x: 5.5, y: 6.5, width: 3.1, height: 4.4, fill: '#fae0a6' }],
      ['rect', { x: 10.45, y: 6.5, width: 3.1, height: 4.4, fill: '#fae0a6' }],
      ['rect', { x: 15.4, y: 6.5, width: 3.1, height: 4.4, fill: '#fae0a6' }],
      ['rect', { x: 10, y: 13.4, width: 4, height: 5.6, rx: 1.5, fill: '#331f0f' }],
    ]);
    if (gateSvg) gateBtn.append(gateSvg);
    this.bindAttack(gateBtn, 2);

    this.element('skillPageCircle', '1/1页', () => this.ctrl.nextPage(), 'combat', 'teal page-orb');
    this.element('skillShowPill', '+ 显技', () => { if (!this.custom) { this.state().rpgSkillsHidden = false; this.settingsChanged(); this.refresh(); } }, undefined, 'pill-teal');

    // Circular skills (0..7): RPG 4 main + 3 extra, LOL fixed 4 QWER (gold) + 4 GCFD (teal).
    for (let i = 0; i < 8; i++) {
      const mod = this.custom
        ? (i < 4 ? 'skill' + (i + 1) : ['skillG', 'skillC', 'skillF', 'skillD'][i - 4])
        : (i < 4 ? 'skill' + (i + 1) : 'combat');
      const cls = this.custom ? (i < 4 ? 'skill lol lol-primary' : 'skill lol lol-utility') : (i < 4 ? 'skill skill-main' : 'skill skill-extra');
      const b = this.element('skillCircles' + i, '', undefined, mod, cls);
      const icon = mk('span', 'kxxy-skill-art');
      const sweep = mk('span', 'kxxy-cd-sweep');
      const cd = mk('span', 'kxxy-plate kxxy-skill-cd');
      const lvl = mk('span', 'kxxy-plate kxxy-skill-lv');
      const keyBadge = mk('span', 'kxxy-plate kxxy-lol-key', this.custom ? this.ctrl.lolLetter(i) : '');
      const lbl = mk('span', 'kxxy-skill-lbl');
      b.append(icon, sweep, cd, lvl, keyBadge, lbl);
      this.skillDoms.push({ btn: b, icon, sweep, cd, lvl, key: keyBadge, label: lbl });
      this.bindSkill(b, i);

      const learn = this.element('learnCircles' + i, '+', undefined, 'learnBadge', 'learn-plus');
      learn.onpointerdown = (e) => { if (!this.live()) return; e.preventDefault?.(); e.stopPropagation?.(); this.feedback(); this.ctrl.learnSlot(i); };
      const auto = this.element('autoCastCircles' + i, '自', undefined, i < 4 ? 'skill' + (i + 1) : 'combat', 'autocast-orb');
      auto.onpointerdown = (e) => {
        if (!this.live()) return; e.preventDefault?.(); e.stopPropagation?.(); this.feedback();
        const c = this.ctrl.skillButton(i);
        if (c?.altId) this.driver?.runCommand(c.altId);
        else if (c?.abilityCode) this.host?.rpgAutocast?.(c.abilityCode);
        this.refresh();
      };
    }

    // Learning orb (open book / return arrow SVG + breathing gold aura) + badge + cascading bar cells.
    const learnBtn = this.element('learnButtonRect', '', () => this.ctrl.toggleLearn(), 'learnButton', 'learn-orb');
    learnBtn.ariaLabel = '学习';
    const bookSvg = makeIconSvg('kxxy-learn-svg', [
      ['path', { d: 'M12 6.5 L5.5 8.2 V17.5 L12 15.8 L18.5 17.5 V8.2 Z', fill: 'none', stroke: '#ffe478', 'stroke-width': 1.8, 'stroke-linejoin': 'round' }],
      ['line', { x1: 12, y1: 6.5, x2: 12, y2: 15.8, stroke: '#ffe478', 'stroke-width': 1.8 }],
    ]);
    const backSvg = makeIconSvg('kxxy-learn-svg', [
      ['path', { d: 'M7 11 H15.5 C17.5 11 19 12.6 19 14.5 C19 16.4 17.5 18 15.5 18 H12', fill: 'none', stroke: '#ffe478', 'stroke-width': 2.1, 'stroke-linecap': 'round' }],
      ['path', { d: 'M10.5 7.5 L6.5 11 L10.5 14.5', fill: 'none', stroke: '#ffe478', 'stroke-width': 2.1, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }],
    ]);
    const learnTxt = mk('span', 'kxxy-learn-lbl', '学习');
    if (bookSvg) learnBtn.append(bookSvg);
    if (backSvg) { (backSvg as HTMLElement).setAttribute('style', 'display:none'); learnBtn.append(backSvg); }
    learnBtn.append(learnTxt);
    this.learnDom = { book: bookSvg, back: backSvg, text: learnTxt };

    this.element('learnBadgeRect', '', () => this.ctrl.toggleLearn(), 'learnBadge', 'learnbadge');
    for (let i = 0; i < 12; i++) {
      const cell = this.element('learnCell' + i, '', undefined, undefined, 'learn-cell');
      cell.append(mk('span', 'kxxy-learn-art'), mk('span', 'kxxy-plate kxxy-learn-lv'));
      this.bindLearnCell(cell, i);
    }

    // Active item-skill orbs (RPG only): circular teal rim + sweep + gold charge badge.
    for (let i = 0; i < 6; i++) {
      const b = this.element('itemSkillCircles' + i, '', undefined, 'itemSkills', 'skill itemorb');
      const icon = mk('span', 'kxxy-skill-art');
      const sweep = mk('span', 'kxxy-cd-sweep');
      const cd = mk('span', 'kxxy-plate kxxy-skill-cd');
      const charge = mk('span', 'kxxy-orb-charge');
      b.append(icon, sweep, cd, charge);
      this.itemOrbDoms.push({ btn: b, icon, sweep, cd, charge });
      this.bindItemSkill(b, i);
    }

    // Pickup orb (bag SVG + gold count badge) + Loot toggle + Rarity-colored Loot drawer.
    const pickBtn = this.element('pickupBtn', '', undefined, 'pickup', 'pickup-orb');
    pickBtn.ariaLabel = '拾取';
    const bagSvg = makeIconSvg('kxxy-bag-svg', [
      ['rect', { x: 5.5, y: 9, width: 13, height: 10, rx: 2, fill: 'none', stroke: '#dcc48a', 'stroke-width': 1.9 }],
      ['path', { d: 'M9 9 V6.8 A3 3 0 0 1 15 6.8 V9', fill: 'none', stroke: '#dcc48a', 'stroke-width': 1.9, 'stroke-linecap': 'round' }],
    ]);
    const pickBadge = mk('span', 'kxxy-pickup-count'); pickBadge.hidden = true;
    if (bagSvg) pickBtn.append(bagSvg);
    pickBtn.append(mk('span', 'kxxy-pickup-lbl', '拾取'), pickBadge);
    this.pickupDom = { badge: pickBadge };
    this.bindLoot(pickBtn, -1);

    this.element('lootListBtn', '附近掉落 ▾', () => this.ctrl.toggleLootDrawer(), 'lootDrawer', 'loot-toggle');
    const drawer = this.panel('lootDrawerRect', 'lootDrawer', 'kxxy-loot-drawer');
    const lootTitle = mk('div', 'kxxy-loot-title', '附近掉落 · 0');
    const lootEmpty = mk('div', 'kxxy-loot-empty', '附近暂无掉落');
    drawer.append(lootTitle, lootEmpty);
    this.lootHeaderDom = { title: lootTitle, empty: lootEmpty };
    const pet = this.element('lootPetBtn', '仓库拾取', undefined, 'lootDrawer', 'loot-pet');
    pet.onpointerdown = (e) => { if (!this.live()) return; e.preventDefault?.(); e.stopPropagation?.(); this.feedback(); this.ctrl.pickupWithWarehouse(); this.refresh(); };
    for (let i = 0; i < 6; i++) {
      const rBtn = this.element('lootRowRects' + i, '', undefined, 'lootDrawer', 'loot-row');
      const iconWrap = mk('span', 'kxxy-loot-icon');
      const textWrap = mk('span', 'kxxy-loot-text');
      const nameEl = mk('b', 'kxxy-loot-name');
      const subEl = mk('small', 'kxxy-loot-sub');
      textWrap.append(nameEl, subEl);
      rBtn.append(iconWrap, textWrap);
      this.lootRowDoms.push({ btn: rBtn, iconWrap, name: nameEl, sub: subEl });
      this.bindLoot(rBtn, i);
    }

    this.element('npcInteractBtn', '交互', () => this.ctrl.interactNpc(), 'npc', 'pill-teal npc-pill');

    // Scheme-A Black-Gold & Crimson Target Lock War Card + Recenter / Cancel-aim pill.
    const lockPanel = this.panel('targetLockRect', 'targetLock', 'kxxy-lock-card');
    this.buildTargetLockInner(lockPanel);
    this.element('targetUnlockBtn', '锁定 ×', () => this.ctrl.clearManualLock(), undefined, 'lock-unlock-pill');
    this.element('recenterCamBtn', '✕ 取消选目标', () => { this.ctrl.cancelGesture(); this.host?.rpgCancelArmed?.(); this.refresh(); }, undefined, 'pill-danger');

    // Passive bar shell.
    const pBar = mk('section', 'kxxy-panel kxxy-passive-bar'); pBar.hidden = true;
    this.root.append(pBar); this.passiveBarEl = pBar;

    // ⑥ Custom text/keyboard command buttons (3D keycap lip).
    for (const c of this.layoutState()?.commands ?? []) {
      const isKey = c.c === '__ESC__' || c.c.startsWith('__KEY__:');
      const b = this.element('command:' + c.id, c.l, () => this.runCustomCommand(c.c), undefined, isKey ? 'cmd-keycap teal' : 'cmd-keycap gold');
      b.hidden = !c.v; b.style.opacity = String(c.a);
    }
    const cancel = this.element('cancelCircle', '×', () => { this.ctrl.cancelGesture(); this.host?.rpgCancelArmed?.(); this.refresh(); }, undefined, 'cancel');
    cancel.hidden = true;

    // Carried item floating ghost.
    const ghost = mk('div', 'kxxy-drag-ghost'); ghost.hidden = true;
    this.root.append(ghost); this.dragGhost = ghost;

    // RPG Shop overlay panel.
    this.buildShopPanel();
    this.buildRecallMenu();
    this.bindStick('joystickCircle');
  }

  private buildStatsInner(): void {
    const stats = this.nodes.get('statsBarRect'); if (!stats) return;
    stats.replaceChildren();
    this.statsEls = {};
    this.statsMode = this.custom ? 'lol' : 'classic';
    if (this.custom) {
      // LolJadeBars.panel: beveled gold-bronze shell, large circular gold portrait + level octagon,
      // emerald 10-tick HP bar with gold damage trail, sapphire MP bar, gold XP line, bottom stat row.
      const portWrap = mk('div', 'kxxy-lol-port');
      const art = mk('span', 'kxxy-lol-art');
      const lv = mk('span', 'kxxy-lol-lv', '1');
      portWrap.append(art, lv);
      const right = mk('div', 'kxxy-lol-right');
      const topRow = mk('div', 'kxxy-lol-top');
      const name = mk('b', 'kxxy-lol-name'), pct = mk('span', 'kxxy-lol-pct', '100%');
      topRow.append(name, pct);
      const hpTrack = mk('div', 'kxxy-jade-hp');
      const hpTrail = mk('span', 'kxxy-jade-trail'), hpFill = mk('span', 'kxxy-jade-fill'), hpFlash = mk('span', 'kxxy-jade-flash');
      const hpTicks = mk('span', 'kxxy-jade-ticks');
      for (let i = 1; i < 10; i++) hpTicks.append(mk('i', i === 5 ? 'major' : ''));
      const hpText = mk('span', 'kxxy-bar-lbl kxxy-bar-plate');
      hpTrack.append(hpTrail, hpFill, hpFlash, hpTicks, hpText);
      const mpTrack = mk('div', 'kxxy-jade-mp');
      const mpFill = mk('span', 'kxxy-jade-mp-fill'), mpText = mk('span', 'kxxy-bar-lbl kxxy-bar-plate');
      mpTrack.append(mpFill, mpText);
      const xpTrack = mk('div', 'kxxy-jade-xp'), xpFill = mk('span', 'kxxy-jade-xp-fill');
      xpTrack.append(xpFill);
      const statRow = mk('div', 'kxxy-stat-row');
      const atk = mk('span', 's-atk'), def = mk('span', 's-def'), str = mk('span', 's-attr'), agi = mk('span', 's-attr'), intel = mk('span', 's-attr');
      statRow.append(atk, def, mk('i', 's-div'), str, agi, intel);
      right.append(topRow, hpTrack, mpTrack, xpTrack, statRow);
      stats.append(portWrap, right);
      this.statsEls = { art, lv, name, pct, hpTrack, hpTrail, hpFill, hpFlash, hpText, mpTrack, mpFill, mpText, xpFill, atk, def, str, agi, intel };
    } else {
      // renderClassicStatsBar: left framed square portrait + Lv corner, right name + HP/MP/XP + stat row.
      const portWrap = mk('div', 'kxxy-cls-port');
      const art = mk('span', 'kxxy-cls-art'), lv = mk('span', 'kxxy-cls-lv');
      portWrap.append(art, lv);
      const right = mk('div', 'kxxy-cls-right');
      const name = mk('b', 'kxxy-cls-name');
      const hpTrack = mk('div', 'kxxy-cls-bar hp'), hpFill = mk('span', 'kxxy-cls-fill'), hpText = mk('span', 'kxxy-bar-lbl');
      hpTrack.append(hpFill, hpText);
      const mpTrack = mk('div', 'kxxy-cls-bar mp'), mpFill = mk('span', 'kxxy-cls-fill'), mpText = mk('span', 'kxxy-bar-lbl');
      mpTrack.append(mpFill, mpText);
      const xpTrack = mk('div', 'kxxy-cls-xp'), xpFill = mk('span', 'kxxy-cls-xp-fill');
      xpTrack.append(xpFill);
      const statRow = mk('div', 'kxxy-stat-row');
      const atk = mk('span', 's-atk'), def = mk('span', 's-def'), str = mk('span', 's-attr'), agi = mk('span', 's-attr'), intel = mk('span', 's-attr');
      statRow.append(atk, def, mk('i', 's-div'), str, agi, intel);
      right.append(name, hpTrack, mpTrack, xpTrack, statRow);
      stats.append(portWrap, right);
      this.statsEls = { art, lv, name, hpFill, hpText, mpTrack, mpFill, mpText, xpFill, atk, def, str, agi, intel };
    }
  }

  private buildTargetLockInner(panel: HTMLElement): void {
    panel.replaceChildren();
    const main = mk('div', 'kxxy-lock-main');
    const row1 = mk('div', 'kxxy-lock-r1');
    const tag = mk('span', 'kxxy-lock-tag', '敌方');
    const name = mk('b', 'kxxy-lock-name');
    const statusPill = mk('span', 'kxxy-lock-status', '当前目标');
    row1.append(tag, name, statusPill);

    const hpTrack = mk('div', 'kxxy-lock-hp');
    const hpTrail = mk('span', 'kxxy-lock-trail'), hpFill = mk('span', 'kxxy-lock-fill'), hpText = mk('span', 'kxxy-bar-lbl');
    hpTrack.append(hpTrail, hpFill, hpText);
    const mpTrack = mk('div', 'kxxy-lock-mp'), mpFill = mk('span', 'kxxy-lock-mp-fill');
    mpTrack.append(mpFill);

    const chips = mk('div', 'kxxy-lock-chips');
    const cAtk = mk('span', 'kxxy-lchip'), cDef = mk('span', 'kxxy-lchip'), cSpd = mk('span', 'kxxy-lchip'), cTyp = mk('span', 'kxxy-lchip');
    for (const [c, k, cls] of [[cAtk, '攻', 'k-atk'], [cDef, '甲', 'k-def'], [cSpd, '速', 'k-spd'], [cTyp, '型', 'k-typ']] as const) {
      c.append(mk('i', cls, k), mk('b', '', '--'));
    }
    chips.append(cAtk, cDef, cSpd, cTyp);
    main.append(row1, hpTrack, mpTrack, chips);

    const portWrap = mk('div', 'kxxy-lock-port');
    const portArt = mk('span', 'kxxy-lock-art'), portLv = mk('span', 'kxxy-lock-lv');
    portWrap.append(portArt, portLv);
    panel.append(main, portWrap);
    this.lockEls = { tag, name, statusPill, hpTrail, hpFill, hpText, mpTrack, mpFill, cAtk, cDef, cSpd, cTyp, portArt, portLv };
  }

  private buildShopPanel(): void {
    const shop = mk('section', 'kxxy-shop-panel'); shop.hidden = true;
    shop.onpointerdown = (e) => e.stopPropagation?.();
    this.place(shop, 'shopRect'); this.module(shop, 'shop');
    this.root.append(shop); this.shopPanel = shop;
  }

  private buildOverlay(): void {
    if (typeof document.createElementNS !== 'function') { this.overlay = null; return; }
    const svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
    svg.setAttribute('class', 'kxxy-world-overlay'); svg.setAttribute('aria-hidden', 'true');
    this.root.prepend(svg); this.overlay = svg;
  }
  private buildRecallMenu(): void {
    const menu = document.createElement('section');
    menu.className = 'kxxy-recall-menu'; menu.hidden = true;
    const title = document.createElement('h4'); title.textContent = '回城设置'; menu.append(title);
    const row = (label: string, text: string, mode: 'here' | 'auto' | 'chat') => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'kxxy-button teal';
      b.textContent = label + NL + text;
      b.onclick = (e) => { e.stopPropagation?.(); if (!this.live()) return; this.feedback(); this.ctrl.setRecallMode(mode); };
      menu.append(b);
    };
    row('1 当前点', '保存英雄当前位置', 'here');
    row('2 自动', '最近主基地 / 出生点', 'auto');
    row('3 hg', '地图 hg 指令', 'chat');
    const close = document.createElement('button'); close.type = 'button'; close.className = 'kxxy-button'; close.textContent = '取消';
    close.onclick = (e) => { e.stopPropagation?.(); this.setRecallMenu(false); };
    menu.append(close);
    menu.onpointerdown = (e) => e.stopPropagation?.();
    this.root.append(menu); this.recallMenu = menu;
  }
  private setRecallMenu(open: boolean): void { if (!this.recallMenu) return; this.recallMenu.hidden = !open; }

  // --- pointer plumbing ------------------------------------------------------------------

  private bindSkill(el: HTMLButtonElement, slot: number): void {
    el.onpointerdown = (e) => { if (!this.live()) return; e.preventDefault?.(); el.setPointerCapture?.(e.pointerId); this.feedback(); this.ctrl.beginSkill(slot, e.pointerId, e.clientX, e.clientY); this.paintOverlay(); };
    el.onpointermove = (e) => { if (this.ctrl.moveGesture(e.pointerId, e.clientX, e.clientY)) this.paintOverlay(); };
    const end = (e: PointerEvent) => { this.ctrl.endGesture(e.pointerId, e.type !== 'pointerup' || !this.live(), e.clientX, e.clientY); this.paint(); };
    el.onpointerup = end; el.onpointercancel = end;
  }
  private bindAttack(el: HTMLButtonElement, kind: number): void {
    el.onpointerdown = (e) => {
      if (!this.live()) return; e.preventDefault?.(); el.setPointerCapture?.(e.pointerId); this.feedback();
      this.ctrl.beginAttack(kind, e.pointerId, e.clientX, e.clientY);
      window.clearTimeout(this.attackTimer);
      const pointerId = e.pointerId;
      this.attackTimer = window.setTimeout(() => { this.attackTimer = 0; if (this.ctrl.heldAttack(pointerId)) { this.feedback(); this.paint(); } }, 180);
      this.paintOverlay();
    };
    el.onpointermove = (e) => { if (this.ctrl.moveGesture(e.pointerId, e.clientX, e.clientY)) this.paintOverlay(); };
    const end = (e: PointerEvent) => { window.clearTimeout(this.attackTimer); this.attackTimer = 0; this.ctrl.endGesture(e.pointerId, e.type !== 'pointerup' || !this.live(), e.clientX, e.clientY); this.paint(); };
    el.onpointerup = end; el.onpointercancel = end;
  }
  private bindItemSlot(el: HTMLButtonElement, slot: number): void {
    el.onpointerdown = (e) => { if (!this.live()) return; e.preventDefault?.(); el.setPointerCapture?.(e.pointerId); this.feedback(); this.ctrl.beginItem(slot, e.pointerId, e.clientX, e.clientY); this.paintOverlay(); };
    el.onpointermove = (e) => { if (this.ctrl.moveGesture(e.pointerId, e.clientX, e.clientY)) { this.paintDragGhost(); this.paintOverlay(); } };
    const end = (e: PointerEvent) => { this.ctrl.endGesture(e.pointerId, e.type !== 'pointerup' || !this.live(), e.clientX, e.clientY); this.paint(); };
    el.onpointerup = end; el.onpointercancel = end;
  }
  private bindItemSkill(el: HTMLButtonElement, index: number): void {
    const resolve = () => this.itemOrbs[index] ?? -1;
    el.onpointerdown = (e) => {
      if (!this.live()) return; const slot = resolve(); if (slot < 0) return;
      e.preventDefault?.(); el.setPointerCapture?.(e.pointerId); this.feedback(); this.ctrl.beginItemSkill(slot, e.pointerId, e.clientX, e.clientY); this.paintOverlay();
    };
    el.onpointermove = (e) => { if (this.ctrl.moveGesture(e.pointerId, e.clientX, e.clientY)) this.paintOverlay(); };
    const end = (e: PointerEvent) => { this.ctrl.endGesture(e.pointerId, e.type !== 'pointerup' || !this.live(), e.clientX, e.clientY); this.paint(); };
    el.onpointerup = end; el.onpointercancel = end;
  }
  private bindLearnCell(el: HTMLButtonElement, index: number): void {
    el.hidden = true;
    el.onpointerdown = (e) => { if (!this.live()) return; e.preventDefault?.(); el.setPointerCapture?.(e.pointerId); this.feedback(); this.ctrl.beginLearnCell(index, e.pointerId, e.clientX, e.clientY); };
    el.onpointermove = (e) => this.ctrl.moveLearn(e.pointerId, e.clientX, e.clientY);
    const end = (e: PointerEvent) => { this.ctrl.endLearnCell(e.pointerId, e.type !== 'pointerup' || !this.live(), e.clientX, e.clientY); this.paint(); };
    el.onpointerup = end; el.onpointercancel = end;
  }
  private bindRecall(el: HTMLButtonElement): void {
    el.onpointerdown = (e) => { if (!this.live()) return; e.preventDefault?.(); el.setPointerCapture?.(e.pointerId); this.feedback(); this.ctrl.beginRecall(e.pointerId, e.clientX, e.clientY); };
    el.onpointermove = (e) => this.ctrl.moveRecall(e.pointerId, e.clientX, e.clientY);
    const end = (e: PointerEvent) => { this.ctrl.endRecall(e.pointerId, e.type !== 'pointerup' || !this.live(), e.clientX, e.clientY); this.paint(); };
    el.onpointerup = end; el.onpointercancel = end;
  }
  private bindLoot(el: HTMLButtonElement, index: number): void {
    el.onpointerdown = (e) => { if (!this.live()) return; e.preventDefault?.(); el.setPointerCapture?.(e.pointerId); this.feedback(); this.ctrl.beginLoot(index, e.pointerId, e.clientX, e.clientY); };
    el.onpointermove = (e) => this.ctrl.moveLoot(e.pointerId, e.clientX, e.clientY);
    const end = (e: PointerEvent) => { this.ctrl.endLoot(e.pointerId, e.type !== 'pointerup' || !this.live(), e.clientX, e.clientY); this.paint(); };
    el.onpointerup = end; el.onpointercancel = end;
  }
  private bindStick(id: string): void {
    const stick = this.element(id, '', undefined, 'joystick', 'joystick'); stick.ariaLabel = '移动摇杆';
    const ticks = mk('span', 'kxxy-joy-ticks');
    for (const dir of ['n', 'e', 's', 'w']) ticks.append(mk('b', 't-' + dir));
    const dz = mk('span', 'kxxy-joy-dz');
    const beam = mk('span', 'kxxy-joy-beam');
    const knob = mk('i', 'kxxy-joy-knob');
    const hold = mk('span', 'kxxy-joy-hold'); hold.hidden = true;
    stick.append(ticks, dz, beam, knob, hold);
    this.joyDom = { knob, dz, beam, hold };
    const move = (e: PointerEvent) => {
      const b = this.boxes[id]; if (!b) return;
      const dx = e.clientX - b.cx, dy = e.clientY - (this.layoutH - b.cy);
      const reach = Math.max(1, b.r * .64), len = Math.hypot(dx, dy), k = Math.max(reach, len);
      const px = (dx / k) * reach, py = (dy / k) * reach;
      knob.style.transform = `translate(${px}px,${py}px)`;
      const dist = Math.hypot(px, py);
      if (dist > 4) {
        const ang = Math.atan2(py, px) * 180 / Math.PI;
        beam.style.width = dist + 'px';
        beam.style.transform = `rotate(${ang}deg)`;
        beam.style.opacity = '1';
      } else beam.style.opacity = '0';
      this.ctrl.stickVector(dx / k, dy / k);
    };
    stick.onpointerdown = (e) => {
      if (!this.live() || this.stickPointer !== null) return;
      e.preventDefault?.(); stick.setPointerCapture?.(e.pointerId);
      this.stickPointer = e.pointerId; stick.classList.add('active'); this.feedback();
      this.ctrl.stickDown(); move(e);
      this.timer = window.setInterval(() => {
        if (!this.live() || this.stickPointer === null) { this.stopStick(true); return; }
        this.ctrl.stickTick();
      }, 30);
    };
    stick.onpointermove = (e) => { if (this.stickPointer === e.pointerId) move(e); };
    const end = (e: PointerEvent) => { if (this.stickPointer === e.pointerId) this.stopStick(e.type !== 'pointerup' || !this.live()); };
    stick.onpointerup = end; stick.onpointercancel = end;
  }
  private stopStick(cancel: boolean): void {
    clearInterval(this.timer); this.timer = 0; this.stickPointer = null;
    this.ctrl.stickUp(cancel);
    const stick = this.nodes.get('joystickCircle'); stick?.classList.remove('active');
    if (this.joyDom) {
      this.joyDom.knob.style.transform = '';
      this.joyDom.beam.style.opacity = '0';
    }
  }

  private toggleCollapse(): void {
    if (this.custom) return;
    const st = this.state(); st.rpgInventoryCollapsed = !st.rpgInventoryCollapsed;
    this.settingsChanged(); this.layout();
    this.showInfo(st.rpgInventoryCollapsed ? '背包已折叠' : '背包已展开');
  }
  private toggleQuickCast(): void {
    if (this.custom) return;
    const st = this.state(); st.rpgQuickCast = !st.rpgQuickCast;
    this.settingsChanged();
    this.showInfo(st.rpgQuickCast ? '快捷施法：开' : '快捷施法：关');
    this.refresh();
  }
  private toggleSkills(): void {
    if (this.custom) { this.showInfo('LOL 八键常驻：G C F D / Q W E R'); return; }
    const st = this.state(); st.rpgSkillsHidden = !st.rpgSkillsHidden;
    this.settingsChanged();
    this.showInfo(st.rpgSkillsHidden ? '技能栏：已关闭' : '技能栏：已显示');
    this.refresh();
  }
  private toggleMultiboard(): void {
    const st = this.state(); st.rpgMultiboardHidden = !st.rpgMultiboardHidden;
    this.settingsChanged();
    document.body.classList.toggle('kxxy-hide-board', !!st.rpgMultiboardHidden);
    this.showInfo(st.rpgMultiboardHidden ? '多面板：已隐藏' : '多面板：已显示');
  }
  private runCustomCommand(command: string): void {
    if (command === '__ESC__') { this.key('Escape'); return; }
    if (command && command.startsWith('__KEY__:')) { this.key(this.mapKeyName(command.slice(8))); return; }
    if (command) this.driver?.sendChat(command, { scope: 'all' });
  }
  private mapKeyName(raw: string): string {
    const name = raw.trim().toUpperCase();
    if (/^NUMPAD_([0-9])$/.test(name)) return name.slice(7);
    switch (name) {
      case 'ESCAPE': case 'ESC': return 'Escape';
      case 'TAB': return 'Tab';
      case 'SPACE': return ' ';
      case 'ENTER': return 'Enter';
      case 'BACKSPACE': return 'Backspace';
      case 'UP': return 'ArrowUp';
      case 'DOWN': return 'ArrowDown';
      case 'LEFT': return 'ArrowLeft';
      case 'RIGHT': return 'ArrowRight';
      case 'ALT': return 'Alt';
      case 'CTRL': case 'CONTROL': return 'Control';
      case 'SHIFT': return 'Shift';
      default: return name;
    }
  }
  private showInfo(text: string): void {
    if (!text) return;
    this.info.textContent = text; this.info.hidden = false;
    window.clearTimeout(this.infoTimer);
    this.infoTimer = window.setTimeout(() => { this.info.hidden = true; }, 3500);
  }

  // --- paint -----------------------------------------------------------------------------

  update(live: boolean): void {
    if (this.kind !== this.state()?.scheme) this.layout();
    const enabled = live && this.active();
    this.root.hidden = !enabled;
    document.body.classList.toggle('kxxy-active', enabled);
    if (!enabled) {
      this.consoleHidden = false;
      this.host?.rpgConsoleHidden?.(false);
      document.body.classList.remove('kxxy-console-replaced', 'kxxy-classic', 'kxxy-building', 'kxxy-hide-board');
      this.root.classList.remove('kxxy-classic');
      this.restoreMinimap();
      return;
    }
    this.applyConsoleMode();
    if (live && !this.state().editingControls) this.ctrl.tick();
    this.paint();
  }

  private applyConsoleMode(): void {
    const replaced = this.active() && this.ctrl.hidesConsole() && !this.state().editingControls;
    this.consoleHidden = replaced;
    this.host?.rpgConsoleHidden?.(replaced);
    document.body.classList.toggle('kxxy-console-replaced', replaced);
    document.body.classList.toggle('kxxy-classic', !replaced);
    this.root.classList.toggle('kxxy-classic', !replaced);
    if (replaced) this.mountMinimap(); else this.restoreMinimap();
  }

  private paint(): void {
    if (!this.layoutW || !this.layoutH) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = this.lastPaintMs ? Math.max(0.001, Math.min(0.25, (now - this.lastPaintMs) / 1000)) : 0.016;
    this.lastPaintMs = now;

    const driver = this.driver, st = this.state();
    const selection = driver?.selection(), r = driver?.resources();
    const custom = this.custom, skillsHidden = !custom && st.rpgSkillsHidden === true;
    document.body.classList.toggle('kxxy-hide-board', this.active() && !!st.rpgMultiboardHidden);
    const points = this.host?.rpgSkillPoints?.() ?? 0;

    // Top zoom & multiboard labels.
    const zoomBtn = this.nodes.get('zoomBtn');
    if (zoomBtn) zoomBtn.textContent = `视距${(st.viewZoom ?? 1).toFixed(2)}`;
    const mbBtn = this.nodes.get('multiboardBtn');
    if (mbBtn) mbBtn.textContent = st.rpgMultiboardHidden ? '显面板' : '藏面板';

    // Joystick deadzone ring + follow hold countdown.
    if (this.joyDom) {
      const dzPct = Math.max(12, Math.min(55, (st.rpgJoystickDeadzone ?? .02) * 200));
      this.joyDom.dz.style.width = dzPct + '%';
      this.joyDom.dz.style.height = dzPct + '%';
      const holdSec = this.ctrl.followHoldRemaining(now);
      this.joyDom.hold.hidden = holdSec <= 0.05;
      if (!this.joyDom.hold.hidden) this.joyDom.hold.textContent = `跟随 ${holdSec.toFixed(1)}s`;
    }

    // Recall channel progress ring.
    const recallBtn = this.nodes.get('recallRect');
    if (recallBtn && this.recallDom) {
      const prog = this.ctrl.recallProgress(now);
      recallBtn.classList.toggle('channeling', prog !== null);
      this.recallDom.prog.style.setProperty('--recall-deg', `${(prog ?? 0) * 360}deg`);
      this.recallDom.label.textContent = prog !== null ? `回城 ${Math.max(0.1, (1 - prog) * 2).toFixed(1)}s` : '回城';
    }

    // Skill cells: RPG 7/page vs LOL permanent 8 fixed grid cells.
    const pageBtn = this.nodes.get('skillPageCircle');
    const allSkills = this.ctrl.allSkills();
    const skillLevelByCode = new Map<string, number>();
    for (const sk of allSkills) if (sk.level > 0) { skillLevelByCode.set(sk.code, sk.level); skillLevelByCode.set(sk.abilityId, sk.level); }
    for (let i = 0; i < 8; i++) {
      const sd = this.skillDoms[i], learn = this.nodes.get('learnCircles' + i), auto = this.nodes.get('autoCastCircles' + i);
      if (!sd || !learn || !auto) continue;
      const modId = custom ? (i < 4 ? 'skill' + (i + 1) : ['skillG', 'skillC', 'skillF', 'skillD'][i - 4]) : (i < 4 ? 'skill' + (i + 1) : 'combat');
      const modVis = custom ? true : this.visible(modId);
      const c = i < this.ctrl.slotCount ? this.ctrl.skillButton(i) : undefined;
      sd.btn.hidden = skillsHidden || !modVis || (custom ? false : !c) || i >= this.ctrl.slotCount;
      if (!sd.btn.hidden) {
        this.paintSkillButton(sd, c, custom ? this.ctrl.lolLetter(i) : '', skillLevelByCode, custom);
      }
      learn.hidden = custom || skillsHidden || !this.visible('learnBadge') || !points || i >= 7 || !this.ctrl.canLearnSlot(i);
      auto.hidden = custom || skillsHidden || !modVis || !c?.altId || i >= this.ctrl.slotCount;
      if (!auto.hidden) auto.classList.toggle('on', !!(c?.altId && c?.modal));
    }
    if (pageBtn) {
      pageBtn.hidden = custom || skillsHidden || !this.visible('combat');
      const subMenu = driver?.cardPage?.() !== 'root';
      const cnt = this.ctrl.pageCount();
      pageBtn.textContent = subMenu && this.ctrl.page + 1 >= cnt ? '返回' : `${this.ctrl.page + 1}/${cnt}页`;
    }

    // Learning orb, badge and open cascading learning bar.
    const learnBtn = this.nodes.get('learnButtonRect') as HTMLButtonElement | undefined;
    const badge = this.nodes.get('learnBadgeRect') as HTMLButtonElement | undefined;
    const learnVisible = this.visible('learnButton') && (custom || !skillsHidden);
    if (learnBtn) {
      learnBtn.hidden = !learnVisible;
      learnBtn.classList.toggle('has-points', points > 0);
      learnBtn.classList.toggle('open', this.ctrl.learningOpen);
      if (this.learnDom) {
        if (this.learnDom.book) (this.learnDom.book as HTMLElement).setAttribute('style', this.ctrl.learningOpen ? 'display:none' : '');
        if (this.learnDom.back) (this.learnDom.back as HTMLElement).setAttribute('style', this.ctrl.learningOpen ? '' : 'display:none');
        this.learnDom.text.textContent = this.ctrl.learningOpen ? '返回' : '学习';
      }
    }
    if (badge) {
      badge.hidden = !learnVisible || !this.visible('learnBadge') || !points;
      badge.textContent = points ? String(points) : '';
    }
    const learnGeom = rpgLearningGeometry(this.layoutW, this.layoutH, st, Math.max(1, allSkills.length), { layout: this.layoutState() });
    if (learnBtn) this.placeBox(learnBtn, learnGeom.orb);
    if (badge) this.placeBox(badge, learnGeom.badge);
    const showLearnBar = this.ctrl.learningOpen && !skillsHidden && this.visible('learnBar') && allSkills.length > 0;
    for (let i = 0; i < 12; i++) {
      const cell = this.nodes.get('learnCell' + i) as HTMLButtonElement | undefined; if (!cell) continue;
      const sk = showLearnBar ? allSkills[i] : undefined;
      cell.hidden = !sk;
      if (!sk) continue;
      cell.dataset.index = String(i);
      this.placeBox(cell, learnGeom.cells[i]);
      const art = cell.children[0] as HTMLElement | undefined;
      const lv = cell.children[1] as HTMLElement | undefined;
      const bg = sk.icon ? `url("${sk.icon}")` : '';
      if (art && art.style.backgroundImage !== bg) art.style.backgroundImage = bg;
      if (lv) lv.textContent = sk.level >= sk.maxLevel ? 'MAX' : 'Lv.' + Math.max(0, sk.level);
      cell.ariaLabel = plain(sk.name);
      cell.classList.toggle('unavailable', !sk.canLearn);
      cell.classList.toggle('eligible', sk.canLearn);
    }

    // Inventory & footer states.
    const owner = this.ctrl.inventoryOwnerId();
    const items = this.ctrl.inventory(owner);
    const collapsed = !custom && this.bagCollapsed;
    const header = this.nodes.get('inventoryHeaderRect');
    if (header) header.textContent = collapsed ? '背包 ▸' : custom ? (this.ctrl.viewingWarehouse ? '仓库包' : '英雄包') : '背包 ▾';
    const tab = this.nodes.get('inventoryHeroTabRect');
    if (tab) {
      tab.textContent = this.ctrl.viewingWarehouse ? '仓库包 ⇄' : '英雄包 ⇄';
      tab.classList.toggle('warehouse', this.ctrl.viewingWarehouse);
    }
    const collapseBtn = this.nodes.get('inventoryCollapseBtn');
    if (collapseBtn) { collapseBtn.hidden = custom || !this.visible('inventory'); collapseBtn.textContent = this.bagCollapsed ? '▸' : '▾'; }
    const quickBtn = this.nodes.get('inventoryFooterQuickBtn');
    const qcOn = custom || st.rpgQuickCast !== false;
    if (quickBtn) {
      quickBtn.textContent = qcOn ? '快施:开' : '快施:关';
      quickBtn.classList.toggle('qc-on', qcOn);
      quickBtn.hidden = collapsed || !this.visible('inventory');
    }
    const footTransfer = this.nodes.get('inventoryFooterTransferBtn');
    if (footTransfer) footTransfer.hidden = collapsed || !this.visible('inventory');
    const skToggle = this.nodes.get('skillToggleBtn');
    if (skToggle) skToggle.textContent = custom ? 'LOL' : skillsHidden ? '技能:关' : '技能:开';
    const showPill = this.nodes.get('skillShowPill'); if (showPill) showPill.hidden = !skillsHidden;
    const stop = this.nodes.get('stopCircle'), hold = this.nodes.get('holdCircle');
    if (stop) stop.hidden = custom || skillsHidden || !this.visible('stop');
    if (hold) hold.hidden = custom || skillsHidden || !this.visible('hold');
    const clBtn = this.nodes.get('cameraLockBtn');
    if (clBtn) {
      clBtn.classList.toggle('active', this.ctrl.cameraLockOn);
      clBtn.textContent = this.ctrl.cameraLockOn ? '锁定:智能' : '自由';
    }

    for (let i = 0; i < 6; i++) {
      const sd = this.itemDoms[i]; if (!sd) continue;
      const it = items[i], bg = it?.icon ? `url("${it.icon}")` : '';
      sd.btn.hidden = collapsed || !this.visible('inventory');
      sd.btn.classList.toggle('has-item', !!it);
      if (sd.icon.style.backgroundImage !== bg) sd.icon.style.backgroundImage = bg;
      const cdFrac = it?.cooldownFrac ?? 0;
      sd.cdCurtain.style.height = cdFrac > 0.001 ? `${Math.min(100, cdFrac * 100)}%` : '0%';
      sd.cdText.textContent = it?.cooldownLeft && it.cooldownLeft > 0.1 ? String(Math.ceil(it.cooldownLeft)) : '';
      sd.charge.hidden = !(it?.charges && it.charges > 0);
      if (!sd.charge.hidden) sd.charge.textContent = String(it!.charges);
      sd.index.hidden = !!it;
      sd.btn.ariaLabel = it ? plain(it.name) : '空物品栏 ' + (i + 1);
    }

    // Active item-skill orbs (RPG only).
    const usable = items.map((it, idx) => ({ it, idx })).filter((x) => !!x.it && x.it.usable && !x.it.disabled && !x.it.patronView);
    this.itemOrbs = usable.map((x) => x.idx);
    for (let i = 0; i < 6; i++) {
      const od = this.itemOrbDoms[i]; if (!od) continue;
      const entry = usable[i];
      od.btn.hidden = custom || skillsHidden || !this.visible('itemSkills') || !entry;
      if (!entry) continue;
      const it = entry.it!; const bg = it.icon ? `url("${it.icon}")` : '';
      if (od.icon.style.backgroundImage !== bg) od.icon.style.backgroundImage = bg;
      const cdFrac = it.cooldownFrac ?? 0;
      od.sweep.style.setProperty('--cd-deg', `${cdFrac * 360}deg`);
      od.sweep.hidden = cdFrac <= 0.001;
      od.cd.hidden = !(it.cooldownLeft && it.cooldownLeft > 0.1);
      if (!od.cd.hidden) od.cd.textContent = String(Math.ceil(it.cooldownLeft));
      od.charge.hidden = !(it.charges && it.charges > 0);
      if (!od.charge.hidden) od.charge.textContent = String(it.charges);
      od.btn.ariaLabel = plain(it.name);
    }

    // Unified resource bar values.
    if (r) {
      if (this.resValues.gold) this.resValues.gold.textContent = String(Math.floor(r.gold));
      if (this.resValues.lumber) this.resValues.lumber.textContent = String(Math.floor(r.lumber));
      if (this.resValues.food) this.resValues.food.textContent = r.foodMax > 0 ? `${r.foodUsed}/${r.foodMax}` : String(r.foodUsed);
    }

    // Hero & Warehouse switcher portrait cards.
    const heroBar = driver?.heroBar?.() ?? [];
    const heroId = this.ctrl.heroId;
    const heroUnit = heroId !== null ? this.host?.rpgUnit?.(heroId) ?? null : null;
    const portrait = this.nodes.get('heroPortraitRect');
    if (portrait && this.heroPortDom) {
      const hb = heroBar[0];
      const url = heroUnit?.icon || (hb ? driver?.blpUrl?.(hb.icon) : null) || '';
      const bg = url ? `url("${url}")` : '';
      if (this.heroPortDom.art.style.backgroundImage !== bg) this.heroPortDom.art.style.backgroundImage = bg;
      const hpFrac = heroUnit ? Math.max(0, Math.min(1, heroUnit.hp / Math.max(1, heroUnit.maxHp))) : 0;
      this.heroPortDom.hpFill.style.width = `${hpFrac * 100}%`;
      this.heroPortDom.lv.textContent = heroUnit?.level ? `Lv${heroUnit.level}` : '英雄';
      portrait.classList.toggle('active', !!selection && selection.id === heroId);
      portrait.classList.toggle('dead', !!heroUnit?.dead);
    }
    const whPortrait = this.nodes.get('warehousePortraitRect');
    if (whPortrait && this.whPortDom) {
      const wh = this.ctrl.warehouseId;
      const whUnit = wh !== null ? this.host?.rpgUnit?.(wh) ?? null : null;
      whPortrait.classList.toggle('active', !!wh && selection?.id === wh);
      whPortrait.hidden = wh === null;
      if (whUnit) {
        const bg = whUnit.icon ? `url("${whUnit.icon}")` : '';
        if (this.whPortDom.art.style.backgroundImage !== bg) this.whPortDom.art.style.backgroundImage = bg;
        const count = this.ctrl.inventory(wh).filter(Boolean).length;
        this.whPortDom.tag.textContent = `仓库 ${count}/6`;
      }
    }

    // Bottom stats bar (Classic War3 or LOL Jade) + Buff strip.
    this.paintStatsBar(selection, heroUnit, dt);

    // Contextual NPC / shop / waygate interact button.
    const interacts = this.host?.rpgNearby?.('interact', 1000) ?? [];
    const interact = interacts[0] ?? null;
    const npcBtn = this.nodes.get('npcInteractBtn');
    if (npcBtn) {
      npcBtn.hidden = !interact || !this.visible('npc');
      if (interact) {
        const shops = interacts.filter((x) => x.shop).length;
        npcBtn.textContent = shops > 1 ? `附近交互 · ${shops}` : `交互·${plain(interact.name).slice(0, 6)}`;
      }
    }

    // Scheme-A Target Lock War Card (manual lock OR active attack target).
    this.paintTargetLock(st, dt);

    const recenter = this.nodes.get('recenterCamBtn');
    if (recenter) recenter.hidden = !this.ctrl.hasAction();
    const cancelEl = this.nodes.get('cancelCircle');
    if (cancelEl) {
      const a = this.ctrl.aimState();
      cancelEl.hidden = !(a.active && a.dragged);
      this.root.classList.toggle('aim-cancel', !!(a.active && a.overCancel));
    }

    this.paintPassives(allSkills, custom, skillsHidden, st);
    this.paintLoot(st);
    this.paintShop(interacts);
    this.paintDragGhost();
    this.paintOverlay();
  }

  private paintSkillButton(sd: SkillDom, c: CommandButton | undefined, lolLetter: string, levels: Map<string, number>, custom: boolean): void {
    const icon = c?.disabled ? (c.disabledIcon ?? c.icon) : c?.icon;
    const bg = icon ? `url("${icon}")` : '';
    if (sd.icon.style.backgroundImage !== bg) sd.icon.style.backgroundImage = bg;
    const cdFrac = c?.cooldownFrac ?? 0;
    sd.sweep.hidden = cdFrac <= 0.001;
    sd.sweep.style.setProperty('--cd-deg', `${cdFrac * 360}deg`);
    const hasCd = !!(c?.cooldownLeft && c.cooldownLeft > 0.1);
    sd.cd.hidden = !hasCd;
    if (hasCd) sd.cd.textContent = String(Math.ceil(c!.cooldownLeft!));
    const lv = c?.abilityCode ? (levels.get(c.abilityCode) ?? levels.get(c.id) ?? 0) : 0;
    sd.lvl.hidden = custom || lv <= 0;
    if (!sd.lvl.hidden) sd.lvl.textContent = `Lv.${lv}`;
    sd.key.hidden = !custom;
    if (custom) sd.key.textContent = lolLetter;
    sd.label.hidden = !!icon || custom;
    if (!sd.label.hidden) sd.label.textContent = c ? plain(c.name).slice(0, 4) : '';
    sd.btn.ariaLabel = c ? (custom ? `${lolLetter} · ${plain(c.name)}` : plain(c.name)) : lolLetter;
    sd.btn.classList.toggle('unavailable', !!c?.disabled || (custom && !c));
    sd.btn.classList.toggle('no-mana', !!c?.noMana);
    sd.btn.classList.toggle('autocast-on', !!(c?.altId && c?.modal));
  }

  private paintStatsBar(selection: ReturnType<NonNullable<KxxyMobile['driver']>['selection']> | undefined, heroUnit: RpgTarget | null, dt: number): void {
    const stats = this.nodes.get('statsBarRect'); if (!stats) return;
    if (this.statsMode !== (this.custom ? 'lol' : 'classic')) this.buildStatsInner();
    const els = this.statsEls;
    const shown = selection ?? null;
    if (this.custom) {
      const hHp = shown?.isHero ? shown.hp : (heroUnit?.hp ?? 0);
      const hMaxHp = shown?.isHero ? shown.maxHp : (heroUnit?.maxHp ?? 1);
      const hMp = shown?.isHero ? shown.mana : (heroUnit?.mana ?? 0);
      const hMaxMp = shown?.isHero ? shown.maxMana : (heroUnit?.maxMana ?? 0);
      const hId = shown?.isHero ? shown.id : (heroUnit?.id ?? null);
      this.vitals.update(hId, hHp, hMaxHp, hMp, hMaxMp, dt);
      const v = this.vitals;
      const low = v.critical();
      stats.classList.toggle('critical', low);
      const iconUrl = (shown?.icon ? this.driver?.blpUrl?.(shown.icon) : null) || heroUnit?.icon || '';
      const bg = iconUrl ? `url("${iconUrl}")` : '';
      if (els.art && els.art.style.backgroundImage !== bg) els.art.style.backgroundImage = bg;
      if (els.lv) els.lv.textContent = String(shown?.level ?? heroUnit?.level ?? 1);
      if (els.name) els.name.textContent = plain(shown?.properName || shown?.name || heroUnit?.properName || heroUnit?.name || '英雄');
      if (els.pct) { els.pct.textContent = v.percent; els.pct.classList.toggle('critical', low); }
      if (els.hpFill) els.hpFill.style.width = `${v.hp * 100}%`;
      if (els.hpTrail) els.hpTrail.style.width = `${Math.max(v.hp, v.trail) * 100}%`;
      if (els.hpFlash) els.hpFlash.style.opacity = String(v.healFlash() * 0.55);
      if (els.hpText) els.hpText.textContent = v.hpText.length > 13 ? v.shortHp : v.hpText;
      if (els.mpTrack) els.mpTrack.hidden = v.maxMana <= 0;
      if (els.mpFill) els.mpFill.style.width = `${v.mana * 100}%`;
      if (els.mpText) els.mpText.textContent = v.manaText.length > 13 ? v.shortMana : v.manaText;
      const xpFrac = shown?.isHero && shown.xpNext > shown.xpThis ? Math.max(0, Math.min(1, (shown.xp - shown.xpThis) / (shown.xpNext - shown.xpThis))) : 0;
      if (els.xpFill) els.xpFill.style.width = `${xpFrac * 100}%`;
    } else {
      if (!shown) {
        if (els.name) els.name.textContent = '';
        if (els.hpText) els.hpText.textContent = '';
        if (els.mpTrack) els.mpTrack.hidden = true;
      } else {
        const iconUrl = (shown.icon ? this.driver?.blpUrl?.(shown.icon) : null) || heroUnit?.icon || '';
        const bg = iconUrl ? `url("${iconUrl}")` : '';
        if (els.art && els.art.style.backgroundImage !== bg) els.art.style.backgroundImage = bg;
        if (els.lv) { els.lv.hidden = !shown.isHero; els.lv.textContent = `Lv${shown.level}`; }
        if (els.name) els.name.textContent = `${plain(shown.properName || shown.name)}${shown.isHero ? ' Lv' + shown.level : ''}`;
        const hpFrac = Math.max(0, Math.min(1, shown.hp / Math.max(1, shown.maxHp)));
        if (els.hpFill) els.hpFill.style.width = `${hpFrac * 100}%`;
        if (els.hpText) els.hpText.textContent = `HP ${Math.round(shown.hp)}/${Math.round(shown.maxHp)}`;
        if (els.mpTrack) els.mpTrack.hidden = shown.maxMana <= 0;
        if (shown.maxMana > 0) {
          const mpFrac = Math.max(0, Math.min(1, shown.mana / Math.max(1, shown.maxMana)));
          if (els.mpFill) els.mpFill.style.width = `${mpFrac * 100}%`;
          if (els.mpText) els.mpText.textContent = `MP ${Math.round(shown.mana)}/${Math.round(shown.maxMana)}`;
        }
        const xpFrac = shown.isHero && shown.xpNext > shown.xpThis ? Math.max(0, Math.min(1, (shown.xp - shown.xpThis) / (shown.xpNext - shown.xpThis))) : 0;
        if (els.xpFill) els.xpFill.style.width = `${xpFrac * 100}%`;
      }
    }

    // Shared bottom stat row: Attack / Armor | Str / Agi / Int (primary highlighted).
    if (shown) {
      const dmgBns = shown.damageBonus ? (shown.damageBonus > 0 ? `+${shown.damageBonus}` : String(shown.damageBonus)) : '';
      if (els.atk) els.atk.textContent = shown.damageMax > 0 ? `攻${shown.damageMin}-${shown.damageMax}${dmgBns}` : '攻--';
      const armBns = shown.armorBonus ? (shown.armorBonus > 0 ? `+${Math.round(shown.armorBonus)}` : String(Math.round(shown.armorBonus))) : '';
      if (els.def) els.def.textContent = `护${Math.round(shown.armor ?? shown.armorTotal ?? 0)}${armBns}`;
      const pAttr = String(shown.primaryAttr ?? '').toLowerCase();
      const paintAttr = (node: HTMLElement | undefined, label: string, val: number, main: boolean) => {
        if (!node) return;
        node.hidden = !shown.isHero;
        node.textContent = `${main ? '主·' : ''}${label}${val}`;
        node.classList.toggle('primary-attr', main);
      };
      paintAttr(els.str, '力', (shown.strength ?? 0) + (shown.strengthBonus ?? 0), pAttr === 'str' || pAttr === 'strength');
      paintAttr(els.agi, '敏', (shown.agility ?? 0) + (shown.agilityBonus ?? 0), pAttr === 'agi' || pAttr === 'agility');
      paintAttr(els.intel, '智', (shown.intelligence ?? 0) + (shown.intelligenceBonus ?? 0), pAttr === 'int' || pAttr === 'intelligence');
    }

    // Buff icons cleanly above the stats panel (renderBuffsAboveStats).
    if (this.buffBarEl) {
      const buffs = shown?.buffs ?? [];
      const sb = this.boxes.statsBarRect;
      this.buffBarEl.hidden = !buffs.length || !this.visible('classicStats');
      if (!this.buffBarEl.hidden && sb) {
        const iconSz = Math.max(18, Math.min(this.layoutW, this.layoutH) * .036);
        this.buffBarEl.style.left = sb.x + 'px';
        this.buffBarEl.style.top = (this.layoutH - sb.y - sb.h - iconSz - 6) + 'px';
        this.buffBarEl.replaceChildren();
        for (const bf of buffs.slice(0, 10)) {
          const ic = mk('span', 'kxxy-buff-icon' + (bf.hostile ? ' hostile' : ''));
          ic.style.width = iconSz + 'px'; ic.style.height = iconSz + 'px';
          const url = bf.icon ? this.driver?.blpUrl?.(bf.icon) : null;
          if (url) ic.style.backgroundImage = `url("${url}")`;
          ic.title = plain(bf.name);
          this.buffBarEl.append(ic);
        }
      }
    }
  }

  private paintTargetLock(st: ControlsState, dt: number): void {
    const lockPanel = this.nodes.get('targetLockRect');
    const unlock = this.nodes.get('targetUnlockBtn');
    const hitId = this.ctrl.hitTargetId;
    const lockTarget = hitId !== null ? this.host?.rpgUnit?.(hitId) ?? null : null;
    const isManual = this.ctrl.hasManualLock && !!lockTarget;
    const valid = !!lockTarget && !lockTarget.dead && lockTarget.visible && this.visible('targetLock');
    if (lockPanel) {
      lockPanel.hidden = !valid;
      lockPanel.classList.toggle('manual', isManual);
      if (valid && lockTarget) {
        this.place(lockPanel, 'targetLockRect');
        const els = this.lockEls;
        const isHero = lockTarget.hero, isBoss = !!lockTarget.boss;
        if (els.tag) {
          els.tag.textContent = isHero ? '英雄' : isBoss ? '首领' : lockTarget.building ? '建筑' : '敌方';
          els.tag.className = 'kxxy-lock-tag ' + (isHero ? 't-hero' : isBoss ? 't-boss' : 't-unit');
        }
        if (els.name) els.name.textContent = plain(lockTarget.properName || lockTarget.name || '敌方目标');
        if (els.statusPill) {
          els.statusPill.hidden = isManual;
          els.statusPill.textContent = '当前目标';
        }
        const hpFrac = Math.max(0, Math.min(1, lockTarget.hp / Math.max(1, lockTarget.maxHp)));
        const trailFrac = this.targetTrail.update(lockTarget.id, hpFrac, dt);
        const palette = st.profiles?.[this.custom ? 'Custom' : 'Rpg']?.healthBarColors?.[3]
          ?? st.rpgHealthBarColors?.[3]
          ?? [0xffb81e24, 0xffd92b38, 0xffee4a54];
        const fillColor = lockTarget.invulnerable ? '#e8ba3c' : paletteColorAt(palette[0], palette[1], palette[2], hpFrac);
        if (els.hpTrail) els.hpTrail.style.width = `${trailFrac * 100}%`;
        if (els.hpFill) { els.hpFill.style.width = `${hpFrac * 100}%`; els.hpFill.style.backgroundColor = fillColor; }
        if (els.hpText) {
          els.hpText.textContent = `${formatCompactHp(lockTarget.hp)} / ${formatCompactHp(lockTarget.maxHp)}  ${lockTarget.invulnerable ? '无敌' : Math.round(hpFrac * 100) + '%'}`;
        }
        if (els.mpTrack) els.mpTrack.hidden = lockTarget.maxMana <= 0;
        if (els.mpFill && lockTarget.maxMana > 0) els.mpFill.style.width = `${Math.max(0, Math.min(100, (lockTarget.mana / lockTarget.maxMana) * 100))}%`;
        const setChip = (chip: HTMLElement | undefined, val: string, tone = '') => {
          const b = chip?.children[1] as HTMLElement | undefined;
          if (b) { b.textContent = val; b.className = tone; }
        };
        const dmgBns = lockTarget.damageBonus ?? 0;
        const dmgStr = (lockTarget.damageMax ?? 0) > 0
          ? `${lockTarget.damageMin ?? 0}-${lockTarget.damageMax}${dmgBns ? (dmgBns > 0 ? '+' + dmgBns : dmgBns) : ''}` : '--';
        setChip(els.cAtk, dmgStr, dmgBns > 0 ? 'pos' : dmgBns < 0 ? 'neg' : '');
        const armBns = lockTarget.armorBonus ?? 0;
        const armStr = lockTarget.invulnerable ? '无敌' : `${lockTarget.armor ?? 0}${armBns ? (armBns > 0 ? '+' + armBns : armBns) : ''}`;
        setChip(els.cDef, armStr, lockTarget.invulnerable ? 'gold' : armBns > 0 ? 'pos' : armBns < 0 ? 'neg' : '');
        setChip(els.cSpd, String(lockTarget.moveSpeed ?? 0));
        setChip(els.cTyp, defenseTypeLabel(lockTarget.armorType));
        if (els.portArt) {
          const bg = lockTarget.icon ? `url("${lockTarget.icon}")` : '';
          if (els.portArt.style.backgroundImage !== bg) els.portArt.style.backgroundImage = bg;
        }
        if (els.portLv) {
          els.portLv.hidden = !(lockTarget.level && lockTarget.level > 0);
          if (!els.portLv.hidden) els.portLv.textContent = `Lv.${lockTarget.level}`;
        }
      }
    }
    if (unlock) unlock.hidden = !(valid && isManual);
  }

  private paintPassives(allSkills: ReturnType<RpgController['allSkills']>, custom: boolean, skillsHidden: boolean, st: ControlsState): void {
    const passives = allSkills.filter((s) => s.passive);
    const show = !custom && !skillsHidden && passives.length > 0 && this.visible('passiveBar');
    if (this.passiveBarEl) this.passiveBarEl.hidden = !show;
    if (this.passiveNodes.length !== (show ? passives.length : 0)) {
      for (const n of this.passiveNodes) n.remove();
      this.passiveNodes = [];
      if (show) {
        for (const sk of passives) {
          const b = document.createElement('button'); b.type = 'button'; b.className = 'kxxy-button passive-cell';
          b.append(mk('span', 'kxxy-passive-art'), mk('span', 'kxxy-plate kxxy-passive-lv'), mk('span', 'kxxy-plate kxxy-passive-tag', '被'));
          b.onclick = () => { if (!this.live()) return; this.feedback(); this.showInfo([plain(sk.name), plain(sk.desc || sk.tip)].filter(Boolean).join(NL)); };
          this.root.append(b); this.passiveNodes.push(b);
        }
      }
    }
    if (!show) return;
    const geom = rpgPassiveGeometry(this.layoutW, this.layoutH, st, passives.length, { layout: this.layoutState() });
    if (this.passiveBarEl) {
      this.placeBox(this.passiveBarEl, geom.bar);
      this.passiveBarEl.style.opacity = String(this.layoutState()?.modules?.passiveBar?.a ?? 1);
    }
    passives.forEach((sk, i) => {
      const b = this.passiveNodes[i]; if (!b) return;
      this.placeBox(b, geom.cells[i]);
      const art = b.children[0] as HTMLElement | undefined;
      const lv = b.children[1] as HTMLElement | undefined;
      const bg = sk.icon ? `url("${sk.icon}")` : '';
      if (art && art.style.backgroundImage !== bg) art.style.backgroundImage = bg;
      if (lv) { lv.hidden = sk.level <= 0; lv.textContent = 'Lv.' + sk.level; }
      b.ariaLabel = plain(sk.name);
      b.style.opacity = String(this.layoutState()?.modules?.passiveBar?.a ?? 1);
    });
  }

  private paintLoot(st: ControlsState): void {
    const items = this.ctrl.lootItems();
    const pickBtn = this.nodes.get('pickupBtn');
    if (pickBtn) pickBtn.classList.toggle('has-loot', items.length > 0);
    if (this.pickupDom) {
      this.pickupDom.badge.hidden = items.length === 0;
      if (items.length > 0) this.pickupDom.badge.textContent = items.length > 99 ? '99+' : String(items.length);
    }
    const listBtn = this.nodes.get('lootListBtn');
    if (listBtn) listBtn.textContent = this.ctrl.lootOpen ? '附近掉落 ▴' : '附近掉落 ▾';

    const count = this.ctrl.lootOpen ? Math.min(6, items.length) : 0;
    const loot = rpgLootGeometry(this.layoutW, this.layoutH, st, count, { layout: this.layoutState() });
    this.boxes.lootDrawerRect = loot.drawer; this.boxes.lootPetBtn = loot.pet;
    for (let i = 0; i < 6; i++) this.boxes['lootRowRects' + i] = loot.rows[i];
    const drawer = this.nodes.get('lootDrawerRect'), pet = this.nodes.get('lootPetBtn');
    if (drawer) this.place(drawer, 'lootDrawerRect');
    if (pet) this.place(pet, 'lootPetBtn');
    const vis = this.ctrl.lootOpen && this.visible('lootDrawer') && this.visible('pickup');
    if (drawer) drawer.hidden = !vis;
    if (pet) pet.hidden = !vis;
    if (this.lootHeaderDom) {
      this.lootHeaderDom.title.textContent = items.length > 6 ? `附近掉落 6/${items.length}` : `附近掉落 · ${items.length}`;
      this.lootHeaderDom.empty.hidden = items.length > 0;
    }
    for (let i = 0; i < 6; i++) {
      const rd = this.lootRowDoms[i]; if (!rd) continue;
      const it = items[i];
      rd.btn.hidden = !vis || !it;
      this.place(rd.btn, 'lootRowRects' + i);
      if (!it) continue;
      const quality = parseItemQualityColor(it.rawName ?? it.name);
      rd.iconWrap.style.borderColor = quality;
      const bg = it.icon ? `url("${it.icon}")` : '';
      if (rd.iconWrap.style.backgroundImage !== bg) rd.iconWrap.style.backgroundImage = bg;
      rd.name.textContent = plain(it.name);
      rd.name.style.color = quality;
      rd.sub.textContent = it.charge && it.charge > 0 ? `数量 ×${it.charge} · 点击拾取` : '点击拾取 · 长按说明';
    }
  }

  /** KXXY 0.5.921 MeleeUIRpgShop: contextual NPC shop overlay with Buy / Sell tabs & 4x4 grid. */
  private paintShop(interacts: RpgTarget[]): void {
    const shop = this.shopPanel; if (!shop) return;
    const shops = interacts.filter((x) => x.shop);
    if (this.ctrl.shopId === null || !this.visible('shop')) { shop.hidden = true; return; }
    const active = shops.find((s) => s.id === this.ctrl.shopId) ?? this.host?.rpgUnit?.(this.ctrl.shopId) ?? null;
    if (!active || active.dead || !active.visible) { this.ctrl.closeShop(); shop.hidden = true; return; }
    shop.hidden = false;
    this.place(shop, 'shopRect');
    shop.replaceChildren();

    const head = mk('header', 'kxxy-shop-head');
    head.append(mk('strong', '', plain(active.name)));
    const tabs = mk('div', 'kxxy-shop-tabs');
    const buyTab = mk('button', 'kxxy-shop-tab' + (!this.ctrl.shopSelling ? ' active' : ''), '购买');
    buyTab.type = 'button'; buyTab.onclick = () => { this.ctrl.shopSelling = false; this.refresh(); };
    const sellTab = mk('button', 'kxxy-shop-tab' + (this.ctrl.shopSelling ? ' active' : ''), '出售');
    sellTab.type = 'button'; sellTab.onclick = () => { this.ctrl.shopSelling = true; this.refresh(); };
    const closeBtn = mk('button', 'kxxy-shop-close', '×');
    closeBtn.type = 'button'; closeBtn.onclick = () => this.ctrl.closeShop();
    tabs.append(buyTab, sellTab, closeBtn);
    head.append(tabs);
    shop.append(head);

    const body = mk('div', 'kxxy-shop-body');
    if (shops.length > 1) {
      const npcCol = mk('div', 'kxxy-shop-npcs');
      for (const npc of shops.slice(0, 6)) {
        const nb = mk('button', 'kxxy-shop-npc' + (npc.id === active.id ? ' active' : ''), plain(npc.name).slice(0, 8));
        nb.type = 'button';
        nb.onclick = () => this.ctrl.openShop(npc.id);
        npcCol.append(nb);
      }
      body.append(npcCol);
    }

    const grid = mk('div', 'kxxy-shop-grid');
    if (!this.ctrl.shopSelling) {
      const goods = (this.driver?.commandCard() ?? []).filter((c) => !['cancel', 'move', 'stop', 'hold', 'attack', 'patrol'].includes(c.id));
      if (!goods.length) grid.append(mk('div', 'kxxy-shop-empty', '该商店当前暂无可购买项'));
      for (const g of goods.slice(0, 16)) {
        const cell = mk('button', 'kxxy-shop-cell' + (g.disabled ? ' disabled' : '')); cell.type = 'button';
        const art = mk('span', 'kxxy-shop-art');
        if (g.icon) art.style.backgroundImage = `url("${g.icon}")`;
        const meta = mk('span', 'kxxy-shop-meta');
        meta.append(mk('b', '', plain(g.name).slice(0, 7)));
        const cost = [g.gold ? `金${g.gold}` : '', g.lumber ? `木${g.lumber}` : ''].filter(Boolean).join(' ');
        meta.append(mk('small', '', cost || '免费'));
        cell.append(art, meta);
        let holdTimer = 0, held = false;
        cell.onpointerdown = () => {
          held = false;
          holdTimer = window.setTimeout(() => { held = true; this.showInfo([plain(g.name), plain(g.desc || g.tip || '')].filter(Boolean).join(NL)); }, 450);
        };
        cell.onpointerup = () => {
          window.clearTimeout(holdTimer);
          if (!held && !g.disabled && this.live()) { this.feedback(); this.driver?.runCommand(g.id); this.refresh(); }
        };
        cell.onpointercancel = () => window.clearTimeout(holdTimer);
        grid.append(cell);
      }
    } else {
      const owner = this.ctrl.inventoryOwnerId();
      const inv = this.ctrl.inventory(owner);
      let any = false;
      for (let i = 0; i < inv.length; i++) {
        const it = inv[i]; if (!it) continue;
        any = true;
        const cell = mk('button', 'kxxy-shop-cell'); cell.type = 'button';
        const art = mk('span', 'kxxy-shop-art');
        if (it.icon) art.style.backgroundImage = `url("${it.icon}")`;
        const meta = mk('span', 'kxxy-shop-meta');
        meta.append(mk('b', '', plain(it.name).slice(0, 7)), mk('small', '', it.sellGold ? `回收 金${it.sellGold}` : '点击出售'));
        cell.append(art, meta);
        cell.onclick = () => { if (this.live()) { this.feedback(); this.ctrl.sellItemToShop(i); } };
        grid.append(cell);
      }
      if (!any) grid.append(mk('div', 'kxxy-shop-empty', '当前背包没有可出售的物品'));
    }
    body.append(grid);
    shop.append(body);
  }

  private paintDragGhost(): void {
    const ghost = this.dragGhost; if (!ghost) return;
    const carry = this.ctrl.carryingItem();
    if (!carry) { ghost.hidden = true; return; }
    const it = this.ctrl.inventory(carry.ownerId)[carry.slot];
    if (!it) { ghost.hidden = true; return; }
    ghost.hidden = false;
    ghost.style.left = carry.x + 'px';
    ghost.style.top = carry.y + 'px';
    const bg = it.icon ? `url("${it.icon}")` : '';
    if (ghost.style.backgroundImage !== bg) ghost.style.backgroundImage = bg;
  }

  // --- world overlay (aim rings / range circles / lock ring / LOL world jade bar / pickup) ---

  private paintOverlay(): void {
    const svg = this.overlay; if (!svg) return;
    svg.replaceChildren();
    svg.setAttribute('viewBox', `0 0 ${this.layoutW} ${this.layoutH}`);
    if (!this.live() || !this.active()) return;
    const host = this.host, ctrl = this.ctrl;
    if (!host || typeof document.createElementNS !== 'function') return;
    const add = (tag: string, attrs: Record<string, string | number>): Element => {
      const el = svgEl(tag, attrs);
      svg.appendChild(el); return el;
    };
    const ring = (x: number, y: number, r: number, color: string, width: number, opacity: number, fill = 'none', dash = '') => {
      add('circle', { cx: x, cy: y, r, fill, stroke: color, 'stroke-width': width, opacity, ...(dash ? { 'stroke-dasharray': dash } : {}) });
    };
    const line = (x1: number, y1: number, x2: number, y2: number, color: string, width: number, opacity: number) =>
      add('line', { x1, y1, x2, y2, stroke: color, 'stroke-width': width, 'stroke-linecap': 'round', opacity });

    const hero = ctrl.heroId;
    const combat = hero !== null ? host.rpgCombat?.(hero) : null;
    const heroScreen = hero !== null && combat ? host.rpgWorldToScreen?.(combat.x, combat.y) : null;

    // LOL world-space overhead Jade Bar (LolJadeBars.world).
    if (this.custom && heroScreen && this.vitals.heroId === hero && this.vitals.hp > 0) {
      const s = Math.min(this.layoutW, this.layoutH), size = Math.max(18, s * 0.036);
      const width = size * 5.2, pad = Math.max(1.5, size * 0.08);
      const mp = this.vitals.maxMana > 0;
      const hpH = size * (mp ? 0.38 : 0.49), manaH = mp ? size * 0.16 : 0;
      const totalH = hpH + (mp ? manaH + pad : 0);
      const x = heroScreen.x - width / 2, y = heroScreen.y - size * 2.5;
      if (x + width > 0 && x < this.layoutW && y > 0 && y < this.layoutH) {
        add('rect', { x: x - pad, y: y - pad, width: width + pad * 2, height: totalH + pad * 2, rx: 3, fill: '#071419', opacity: 0.94, stroke: '#d8b464', 'stroke-width': 0.9 });
        add('rect', { x, y, width, height: hpH, fill: '#192a30' });
        if (this.vitals.trail > this.vitals.hp) {
          add('rect', { x: x + width * this.vitals.hp, y, width: width * (this.vitals.trail - this.vitals.hp), height: hpH, fill: '#f2b755' });
        }
        const low = this.vitals.critical();
        add('rect', { x, y, width: width * this.vitals.hp, height: hpH, fill: low ? '#f24b3d' : '#1fd181' });
        add('rect', { x, y, width: width * this.vitals.hp, height: Math.max(1.5, hpH * 0.24), fill: low ? '#ffb580' : '#9affd6', opacity: 0.65 });
        for (let i = 1; i < 10; i++) {
          const th = hpH * (i === 5 ? 0.85 : 0.52);
          add('line', { x1: x + width * i / 10, y1: y, x2: x + width * i / 10, y2: y + th, stroke: '#071419', 'stroke-width': i === 5 ? 1.5 : 0.8, opacity: 0.72 });
        }
        if (mp) {
          const my = y + hpH + pad;
          add('rect', { x, y: my, width, height: manaH, fill: '#0d1b28' });
          add('rect', { x, y: my, width: width * this.vitals.mana, height: manaH, fill: '#3caef8' });
        }
        // Left gold-bronze level badge.
        const bx = x - size * 0.65, by = y - pad;
        add('rect', { x: bx, y: by, width: size * 0.92, height: totalH + pad * 2, rx: 3, fill: '#162b30', stroke: '#ffe1a0', 'stroke-width': 1.2 });
        const lvTxt = add('text', { x: bx + size * 0.46, y: by + (totalH + pad * 2) * 0.68, 'text-anchor': 'middle', fill: '#ffe8b0', 'font-size': Math.round(size * 0.46), 'font-weight': '700' });
        lvTxt.textContent = String(host.rpgUnit?.(hero!)?.level ?? 1);
        if (low) {
          const cx = x + width + size * 0.45, cy = y + totalH / 2;
          add('circle', { cx, cy, r: size * 0.34, fill: '#d6281c', stroke: '#ffd98a', 'stroke-width': 1 });
          const ex = add('text', { x: cx, y: cy + size * 0.16, 'text-anchor': 'middle', fill: '#fff8c4', 'font-size': Math.round(size * 0.45), 'font-weight': '800' });
          ex.textContent = '!';
        }
        if (this.vitals.healTime > 0 && this.vitals.healText) {
          const t = this.vitals.healTime / 0.82;
          const hy = y - size * (0.4 + (1 - t) * 0.8);
          const ht = add('text', { x: heroScreen.x, y: hy, 'text-anchor': 'middle', fill: '#7dffc2', 'font-size': Math.round(size * 0.56), 'font-weight': '700', opacity: Math.min(1, t * 3) });
          ht.textContent = this.vitals.healText;
        }
      }
    }

    // Always-on golden ring under the active attack target.
    const hitId = ctrl.hitTargetId;
    const hitTarget = hitId !== null ? host.rpgUnit?.(hitId) : null;
    if (hitTarget && !hitTarget.dead && hitTarget.visible) {
      const c = host.rpgWorldCircle?.(hitTarget.wx, hitTarget.wy, hitTarget.building ? 85 : 62);
      if (c) { ring(c.x, c.y, c.r * 1.12, '#f59e0b', 2.6, 0.95); ring(c.x, c.y, c.r, '#fde68a', 1.4, 0.65); }
    }

    // Recall channel ground ring.
    const recallProg = ctrl.recallProgress();
    if (recallProg !== null && combat) {
      const rc = host.rpgWorldCircle?.(combat.x, combat.y, 90 + recallProg * 90);
      if (rc) ring(rc.x, rc.y, rc.r, '#4ad4ff', 2.2, 0.85, 'rgba(74,212,255,0.12)', '8 4');
    }

    // Weapon range circle.
    if (ctrl.rangeIndicatorsOn && combat && hero !== null && combat.weapon && combat.range > 0) {
      const c = host.rpgWorldCircle?.(combat.x, combat.y, combat.range);
      const aiming = ctrl.aimState();
      if (c) ring(c.x, c.y, c.r, '#f2c15a', 1.2, aiming.active && aiming.kind === 'attack' ? 0.95 : 0.48);
    }

    // Drag-aim indicators.
    const aim = ctrl.aimState();
    if (aim.active && aim.dragged) {
      const cancelColor = aim.overCancel;
      const isAttack = aim.kind === 'attack' || aim.kind === 'attackMinion' || aim.kind === 'attackGate';
      const isSkill = aim.kind === 'skill' || aim.kind === 'itemSkill';
      const color = cancelColor ? '#f5404d' : isAttack ? '#ffb84d' : '#5ce6f0';
      if (isAttack && combat && hero !== null) {
        const reach = Math.max(880, (combat.range ?? 0) + 320);
        const rc = host.rpgWorldCircle?.(combat.x, combat.y, reach);
        if (rc) ring(rc.x, rc.y, rc.r, color, 1.2, cancelColor ? 0.85 : 0.42, 'none', '6 4');
      } else if (isSkill && aim.shape.range > 0 && combat && hero !== null) {
        const rc = host.rpgWorldCircle?.(combat.x, combat.y, aim.shape.range);
        if (rc) ring(rc.x, rc.y, rc.r, color, 1.4, 0.5);
      } else if (aim.kind === 'item' && combat && hero !== null) {
        const rc = host.rpgWorldCircle?.(combat.x, combat.y, 950);
        if (rc) ring(rc.x, rc.y, rc.r, color, 1.2, 0.35, 'none', '6 4');
      }
      if (aim.validAim && combat && hero !== null) {
        const ap = host.rpgWorldToScreen?.(aim.aimX, aim.aimY);
        if (heroScreen && ap) {
          line(heroScreen.x, heroScreen.y, ap.x, ap.y, color, 2.2, 0.85);
          if (isSkill || aim.kind === 'item') {
            const aoe = aim.shape.area > 30 ? aim.shape.area : 110;
            const ac = host.rpgWorldCircle?.(aim.aimX, aim.aimY, aoe);
            if (ac) ring(ac.x, ac.y, ac.r, color, 2.2, 0.9, 'rgba(92,230,240,0.10)');
            ring(ap.x, ap.y, 20, color, 2, 0.95);
          } else if (isAttack) {
            ring(ap.x, ap.y, 26, color, 2.2, 0.95);
          }
        }
        if (aim.lockedEnemy !== null) {
          const locked = host.rpgUnit?.(aim.lockedEnemy);
          if (locked) {
            const lc = host.rpgWorldCircle?.(locked.wx, locked.wy, 75);
            if (lc) ring(lc.x, lc.y, lc.r, '#ff5347', 2.6, 0.95);
          }
        }
      }
    }

    // Floating pickup markers over nearby ground items.
    if (this.visible('pickup')) {
      for (const it of ctrl.lootItems()) {
        const s = host.rpgWorldToScreen?.(it.wx, it.wy);
        if (!s) continue;
        const quality = parseItemQualityColor(it.rawName ?? it.name);
        const g = add('g', { transform: `translate(${s.x},${s.y})`, style: 'pointer-events:auto;cursor:pointer' });
        g.appendChild(svgEl('circle', { r: 17, fill: 'rgba(14,22,32,0.9)', stroke: quality, 'stroke-width': 1.8 }));
        if (it.icon) {
          g.appendChild(svgEl('image', { href: it.icon, x: -11, y: -11, width: 22, height: 22 }));
        } else {
          const t = svgEl('text', { 'text-anchor': 'middle', dy: 5, fill: quality, 'font-size': 14 });
          t.textContent = '◆'; g.appendChild(t);
        }
        g.addEventListener('pointerdown', (ev) => {
          ev.preventDefault?.(); ev.stopPropagation?.();
          if (!this.live()) return;
          this.feedback(); ctrl.clickGroundItem(it.id); this.paint();
        });
      }
    }
  }

  private mountMinimap(): void {
    if (this.minimap || !this.active() || !this.consoleHidden) return;
    const el = document.querySelector<HTMLElement>('.hud-minimap'); if (!el?.parentNode) return;
    this.minimap = { el, parent: el.parentNode, next: el.nextSibling, style: el.style.cssText };
    this.root.prepend(el); el.classList?.add('kxxy-minimap'); this.place(el, 'minimapRect'); this.module(el, 'minimap');
  }
  private restoreMinimap(): void {
    if (!this.minimap) return;
    const { el, parent, next, style } = this.minimap;
    if (next?.parentNode === parent) parent.insertBefore(el, next); else parent.appendChild(el);
    el.style.cssText = style; el.classList?.remove('kxxy-minimap'); el.hidden = false; this.minimap = null;
  }
  release(): void {
    this.consoleHidden = false;
    this.host?.rpgConsoleHidden?.(false);
    document.body.classList.remove('kxxy-console-replaced', 'kxxy-classic', 'kxxy-building');
    this.root.classList.remove('kxxy-classic');
    this.restoreMinimap();
    this.stopStick(true);
    window.clearTimeout(this.attackTimer); this.attackTimer = 0;
    this.ctrl.release();
    this.info.hidden = true;
    if (this.dragGhost) this.dragGhost.hidden = true;
    if (this.shopPanel) this.shopPanel.hidden = true;
    this.root.querySelectorAll('.pressed').forEach((e) => e.classList.remove('pressed'));
    const cancel = this.nodes.get('cancelCircle'); if (cancel) cancel.hidden = true;
    this.root.classList.remove('aim-cancel');
  }
}
