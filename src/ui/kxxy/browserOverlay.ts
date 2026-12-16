// KXXY 0.5.921 (62305762) RtsOverlay / RtsKeyEditor / RpgLayoutEditorView, browser UI port.
// The native sources supply the book, action catalog, themes, 36 original icons and the
// ModeProfile/RpgHudLayout v2 defaults (LOL's eight fixed skill cells are its custom layout).
import type { NativeEvent } from '../androidTouch';
import { isIOSApp } from '../../platform/kxxy';
import { IOS_BALL_MARKS, IOS_BROWSER_SNAPSHOT, IOS_CONTROL_ICONS } from './iosDefaults';
import {
  DEFAULT_RPG_COMMANDS, DEFAULT_ZOOM_PRESETS, LOL_PERMANENT_MODULES, PAN_RANGE, RPG_MODULE_IDS, ZOOM_RANGE,
  defaultModule, forLol, isRpgLike, lolDefaultLayout, normalizeState, supportsEnhancedOverlay,
  type ControlsState, type ModeProfile, type ProfileScheme, type RpgLayoutState, type Scheme,
} from './state';
import { learnDefaultOffset, rpgLayout, rpgLearningGeometry, rpgPassiveGeometry } from './rpgLayout';
import {
  activeLayout, clamp, clone, color, effectiveTrigger, exportBook, isModifierAction, KeyRuntime,
  readBook, readLayout, triggerAllowed, uid,
  type BrowserSnapshot, type ControlIcon, type KeyBinding, type LayoutBook,
} from './overlayModel';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag); n.className = cls; n.textContent = text; return n;
};
const button = (text: string, action: () => void, cls = '') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = action; return b; };

// KXXY 0.5.921 buildUnifiedTabbedPanel → schemeCardGrid, in ControlScheme enum order.
const MODES: [Scheme, string, string][] = [
  ['Mouse', '键鼠', '外接设备'], ['Touch', '触控', '原生触控'], ['RTS', 'RTS', '拉屏框选'],
  ['Rpg', 'RPG', '摇杆+双背包'], ['AutoLR', '智能自动', '智能左右键'], ['Custom', 'LOL', 'QWER + GCFD'],
];
const TABS = ['方案', '镜头', '专属', '显示'] as const;
const AUTO_HINT = '按所选单位的能力发送左右键：轻点空地移动或集结，轻点己方或商店查看。滑动移屏；停顿拖动框选，停顿松手强制左键。小地图短按切视角、长按右键。双指轻触取消指令，否则在地图上发右键。';
const LOL_HINT = '固定读取命令面板第二排 G C F D、第三排 Q W E R；同格多段技能和形态变化不换位置。八键常驻，无额外翻页；六格背包按真实物品槽显示。';
const MODE_HINT: Partial<Record<Scheme, string>> = { AutoLR: AUTO_HINT, Custom: LOL_HINT };
const SHORT: Partial<Record<Scheme, string>> = { Mouse: '键鼠', Touch: '触控', RTS: 'RTS', Rpg: 'RPG', AutoLR: '自动', Custom: 'LOL' };
const PROFILE_KEY = (scheme: Scheme): ProfileScheme => scheme === 'Rpg' || scheme === 'Custom' || scheme === 'AutoLR' ? scheme : 'RTS';
const ALL_ZOOM_STOPS = [0.45, 0.65, 0.85, 1.00, 1.35, 1.65, 2.20, 3.00, 4.00] as const;
const RPG_KEY_GROUPS: ReadonlyArray<[string, ReadonlyArray<[string, string]>]> = [
  ['常用功能键', [['ESCAPE', 'ESC'], ['F1', 'F1'], ['F2', 'F2'], ['F3', 'F3'], ['F4', 'F4'], ['F5', 'F5'], ['F6', 'F6'], ['F7', 'F7'], ['F8', 'F8'], ['TAB', 'Tab'], ['SPACE', '空格'], ['ENTER', '回车'], ['ALT', 'Alt'], ['CTRL', 'Ctrl'], ['SHIFT', 'Shift']]],
  ['方向键', [['UP', '↑'], ['DOWN', '↓'], ['LEFT', '←'], ['RIGHT', '→']]],
  ['数字与小键盘物品键', [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6'], ['7', '7'], ['8', '8'], ['9', '9'], ['0', '0'], ['NUMPAD_7', '小7'], ['NUMPAD_8', '小8'], ['NUMPAD_4', '小4'], ['NUMPAD_5', '小5'], ['NUMPAD_1', '小1'], ['NUMPAD_2', '小2']]],
  ['字母键 (A-Z)', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(ch => [ch, ch] as [string, string])],
];

const MODULE_LABELS: Record<string, string> = {
  minimap: '小地图', units: '英雄/仓库', topActions: '顶部功能', topResources: '顶部资源', topMenu: '顶部菜单',
  inventory: '右侧背包', pickup: '拾取球', lootDrawer: '掉落列表', stop: '停止 (S)', hold: '保持 (H)',
  npc: 'NPC 交互', shop: '商店面板', targetLock: '目标锁定', joystick: '移动摇杆', classicStats: '属性状态栏',
  recall: '回城', combat: '攻击操作区', learnButton: '学习按钮', learnBar: '学习技能条', learnBadge: '可学红点',
  passiveBar: '被动技能栏', itemSkills: '物品技能球',
  skill1: '技能 1 (Q)', skill2: '技能 2 (W)', skill3: '技能 3 (E)', skill4: '技能 4 (R)',
  skillG: '技能 G', skillC: '技能 C', skillF: '技能 F', skillD: '技能 D',
};
const LOL_MODULE_LABELS: Partial<Record<string, string>> = {
  skill1: 'Q 格', skill2: 'W 格', skill3: 'E 格', skill4: 'R 格',
  skillG: 'G 格', skillC: 'C 格', skillF: 'F 格', skillD: 'D 格',
  classicStats: '翡翠状态栏',
};
const HANDLE_TO_MODULE: Record<string, string> = {
  minimapRect: 'minimap', heroPortraitRect: 'units', questBtn: 'topActions', goldPill: 'topResources',
  menuBtn: 'topMenu', inventoryPanelRect: 'inventory', pickupBtn: 'pickup', lootDrawerRect: 'lootDrawer',
  stopCircle: 'stop', holdCircle: 'hold', npcInteractBtn: 'npc', shopRect: 'shop',
  targetLockRect: 'targetLock', joystickCircle: 'joystick', statsBarRect: 'classicStats', recallRect: 'recall',
  attackCircle: 'combat', learnButtonRect: 'learnButton', learnBadgeRect: 'learnBadge', itemSkillBarRect: 'itemSkills',
  skillCircles0: 'skill1', skillCircles1: 'skill2', skillCircles2: 'skill3', skillCircles3: 'skill4',
  skillCircles4: 'skillG', skillCircles5: 'skillC', skillCircles6: 'skillF', skillCircles7: 'skillD',
};

const LOCK_SVG = 'data:image/svg+xml;base64,' + (typeof btoa === 'function'
  ? btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2.5" fill="none" stroke="#fff" stroke-width="2.2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>')
  : '');

type EditMode = '' | 'keys' | 'rpg';

function hexOfArgb(argb: number): string {
  return '#' + ((argb >>> 0) & 0xffffff).toString(16).padStart(6, '0');
}
function replaceRgb(argb: number, hex: string): number {
  const alpha = (argb >>> 24) & 0xff;
  const rgb = parseInt(hex.slice(1), 16) & 0xffffff;
  return (((alpha || 0xd9) << 24) | rgb) | 0;
}

export class BrowserOverlay {
  private source: BrowserSnapshot;
  private state: ControlsState;
  private books: Record<Scheme, LayoutBook> = {} as Record<Scheme, LayoutBook>;
  private icons: ControlIcon[];
  private root = el('div', 'kxxy-overlay');
  private backdrop = el('div', 'kxxy-backdrop');
  private keyLayer = el('div', 'kxxy-key-layer');
  private groupLayer = el('div', 'kxxy-group-layer');
  private ball = el('button', 'kxxy-ball');
  private ballRing = el('span', 'kxxy-ball-ring');
  private ballMark = el('i', 'kxxy-ball-mark');
  private ballGrip = el('span', 'kxxy-ball-grip');
  private ballLabel = el('span', 'kxxy-ball-label');
  private mouseGlyph = el('i');
  private mouseBadge = el('i', 'kxxy-mouse-badge');
  private badge = el('small', 'kxxy-lock-badge');
  private badgeLock = el('i', 'kxxy-lock-icon');
  private badgeCount = el('span', 'kxxy-lock-count');
  private panel = el('section', 'kxxy-control-center');
  private sheet = el('section', 'kxxy-property-sheet');
  private workbench = el('div', 'kxxy-workbench');
  private toolbar = el('div', 'kxxy-edit-toolbar');
  private expandToolbarPill = button('✎ 展开编辑栏', () => this.setToolbarCollapsed(false), 'kxxy-expand-toolbar');
  private full = button('全屏', () => void this.fullscreen(), 'kxxy-fullscreen');
  private toast = el('div', 'kxxy-overlay-toast');
  private locks = el('span');
  private runtime: KeyRuntime;
  private editing: EditMode = '';
  private selected = '';
  private tab: typeof TABS[number] = '方案';
  private snapToGrid = false;
  private toolbarAtBottom = true;
  private shown = false;
  private ballAt = { x: .06, y: .40 };
  private dockTimer = 0;
  private toastTimer = 0;
  private undo: string[] = [];
  private redo: string[] = [];
  private pendingKeys = new Map<number, number>();

  constructor(source: BrowserSnapshot, icons: ControlIcon[], private send: (event: NativeEvent) => void) {
    const base = clone(IOS_BROWSER_SNAPSHOT);
    // Android's browserSnapshot carries the real book/catalog/themes and may predate a field;
    // normalise onto the generated defaults so old states (Moba, RpgHudLayout v1) load.
    const normalized = normalizeState(source, base);
    this.source = { ...base, ...clone(source), ...normalized } as BrowserSnapshot;
    this.state = normalized;
    this.icons = icons.length ? [...icons] : [...IOS_CONTROL_ICONS];
    for (const [scheme] of MODES) this.books[scheme] = readBook(this.source.book, this.source.catalog, this.source.themes[0]);
    this.restore();
    this.runtime = new KeyRuntime(
      this.source.catalog,
      (code, down) => send({ type: 'key', key: this.source.catalog.find(e => e.codes.includes(code))?.label ?? '', code, down }),
      () => this.paintLocks(),
    );
    this.backdrop.hidden = this.panel.hidden = this.sheet.hidden = this.workbench.hidden = this.toolbar.hidden = this.expandToolbarPill.hidden = this.toast.hidden = true;
    this.root.classList.toggle('kxxy-native', isIOSApp());
    // An iPhone has no page fullscreen to ask for (and the shell is already the whole screen): the
    // button goes rather than promises what WebKit there cannot do.
    this.full.hidden = isIOSApp() || !document.documentElement.requestFullscreen;
    this.ball.type = 'button';
    this.ball.ariaLabel = '悬浮球：操作控制台';
    this.ballGrip.append(el('i'), el('i'));
    this.mouseBadge.append(this.mouseGlyph);
    if (LOCK_SVG) {
      const img = `url("${LOCK_SVG}")`;
      this.badgeLock.style.setProperty('-webkit-mask-image', img);
      this.badgeLock.style.setProperty('mask-image', img);
    }
    this.badge.append(this.badgeLock, this.badgeCount);
    this.ball.append(this.ballRing, this.ballMark, this.ballGrip, this.ballLabel, this.mouseBadge, this.badge);
    this.badge.hidden = true;
    this.mouseBadge.hidden = true;
    this.ball.onclick = () => this.tapBall();
    this.dragBall();
    this.backdrop.onclick = () => { if (!this.panel.hidden) this.openPanel(); };
    this.root.append(this.keyLayer, this.groupLayer, this.workbench, this.backdrop, this.ball, this.full, this.panel, this.toolbar, this.expandToolbarPill, this.sheet, this.toast);
    document.body.append(this.root);
    this.workbench.onclick = e => {
      if (e.target !== this.workbench) return;
      if (!this.sheet.hidden) this.sheet.hidden = true;
      else { this.selected = ''; this.renderKeys(); this.renderRpgHandles(); }
    };
    document.addEventListener('fullscreenchange', () => { this.full.textContent = document.fullscreenElement ? '退出全屏' : '全屏'; });
    window.addEventListener('resize', () => { this.placeBall(); this.renderKeys(); if (this.editing === 'rpg') this.renderRpgHandles(); });
    window.addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.release(); });
    this.placeBall(); this.renderKeys(); this.dock();
  }

  controlsState = (): string => JSON.stringify(this.state);
  controlsVisible = (show: boolean): void => { this.shown = show; if (!show) { this.release(); if (this.editing) this.finishEdit(); } this.renderKeys(); };
  controlsFeedback = (): void => {
    const h = this.state.haptic ?? 2; if (h <= 0) return;
    const native = (window as Window & { ow3native?: { haptic?(level: number): void } }).ow3native;
    if (native?.haptic) native.haptic(h); else navigator.vibrate?.([0, 8, 16, 24][h]);
  };
  controlsReleased = (): void => { this.cancelPending(); this.runtime.reset(false); };
  controlsUpdated = (state: ControlsState): void => {
    this.state.viewZoom = state.viewZoom;
    this.state.rpgInventoryCollapsed = state.rpgInventoryCollapsed;
    this.state.rpgQuickCast = state.rpgQuickCast;
    this.state.rpgSkillsHidden = state.rpgSkillsHidden;
    this.state.rpgMultiboardHidden = state.rpgMultiboardHidden;
    this.save();
  };

  private get book() { return this.books[this.state.scheme]; }
  private get layout() { return activeLayout(this.book); }
  private get key() { return this.layout.keys.find(k => k.id === this.selected); }
  /** RPG uses state.rpgLayout; LOL (CUSTOM) uses its own state.customRpgLayout. */
  private currentRpg(): RpgLayoutState { return this.state.scheme === 'Custom' ? (this.state.customRpgLayout ?? this.state.rpgLayout) : this.state.rpgLayout; }
  private setCurrentRpg(layout: RpgLayoutState): void {
    if (this.state.scheme === 'Custom') this.state.customRpgLayout = forLol(layout);
    else this.state.rpgLayout = layout;
  }
  private profile(): ModeProfile {
    const key = PROFILE_KEY(this.state.scheme), p = this.state.profiles?.[key];
    if (p) return p;
    return {
      groupBarVisible: this.state.groupBarVisible, shiftVisible: this.state.shiftVisible,
      keyLayerVisible: this.state.keyLayerVisible ?? true, healthBars: this.state.rpgHealthBars ?? true,
      damageFloatText: this.state.rpgDamageFloatText ?? true, healthBarColors: this.state.rpgHealthBarColors,
    };
  }
  private patchProfile(patch: Partial<ModeProfile>): void {
    const key = PROFILE_KEY(this.state.scheme);
    if (!this.state.profiles) {
      const blank = (): ModeProfile => ({ groupBarVisible: true, shiftVisible: true, keyLayerVisible: true, healthBars: true, damageFloatText: true, healthBarColors: this.state.rpgHealthBarColors });
      this.state.profiles = { RTS: blank(), Rpg: blank(), AutoLR: blank(), Custom: blank() };
    }
    const profiles = this.state.profiles;
    const current = profiles[key] ?? (profiles[key] = { groupBarVisible: true, shiftVisible: true, keyLayerVisible: true, healthBars: true, damageFloatText: true, healthBarColors: this.state.rpgHealthBarColors });
    Object.assign(current, patch);
    if (key === 'RTS') { this.state.groupBarVisible = current.groupBarVisible; this.state.shiftVisible = current.shiftVisible; this.state.keyLayerVisible = current.keyLayerVisible; }
    if (key === 'Rpg') { this.state.rpgHealthBars = current.healthBars; this.state.rpgDamageFloatText = current.damageFloatText; if (current.healthBarColors) this.state.rpgHealthBarColors = clone(current.healthBarColors); }
  }
  private save(): void {
    try {
      localStorage.setItem('openwar3.browser.overlay.v2', JSON.stringify({
        state: this.state, books: this.books, ball: this.ballAt,
        icons: this.icons.filter(i => i.id.startsWith('file:web-')),
      }));
    } catch { this.message('浏览器存储空间不足，请导出布局后清理自定义图片。'); }
  }
  private restore(): void {
    try {
      const saved = JSON.parse(localStorage.getItem('openwar3.browser.overlay.v2') ?? 'null');
      if (!saved) return;
      for (const [scheme] of MODES) if (saved.books?.[scheme]) this.books[scheme] = readBook(saved.books[scheme], this.source.catalog, this.source.themes[0]);
      if (saved.state && typeof saved.state === 'object') this.state = normalizeState({ ...saved.state, editingControls: false }, this.source);
      if (Number.isFinite(saved.ball?.x) && Number.isFinite(saved.ball?.y)) this.ballAt = { x: clamp(saved.ball.x, 0, 1), y: clamp(saved.ball.y, .05, .95) };
      if (Array.isArray(saved.icons)) this.icons.push(...saved.icons.filter((i: ControlIcon) => i.id?.startsWith('file:web-') && /^data:image\/(png|jpeg|webp);base64,/.test(i.url)));
    } catch { this.state = clone(this.source); }
  }
  private publish(): void { this.state.editingControls = !!this.editing || !this.panel.hidden; this.send(clone(this.state)); this.save(); this.paintBall(); }
  private message(text: string): void { this.toast.textContent = text; this.toast.hidden = false; clearTimeout(this.toastTimer); this.toastTimer = window.setTimeout(() => { this.toast.hidden = true; }, 3500); }
  private cancelPending(): void { for (const t of this.pendingKeys.values()) clearTimeout(t); this.pendingKeys.clear(); }
  private release(): void { this.cancelPending(); this.runtime.reset(); this.send({ type: 'release' }); }
  private snapshot() { return JSON.stringify({ book: this.book, rpg: this.currentRpg() }); }
  private checkpoint(): void { const s = this.snapshot(); if (this.undo.at(-1) !== s) this.undo.push(s); if (this.undo.length > 40) this.undo.shift(); this.redo = []; }
  private history(back: boolean): void {
    const from = back ? this.undo : this.redo, to = back ? this.redo : this.undo, s = from.pop();
    if (!s) return;
    to.push(this.snapshot());
    const data = JSON.parse(s);
    this.books[this.state.scheme] = data.book;
    this.setCurrentRpg(data.rpg);
    this.selected = ''; this.sheet.hidden = true;
    this.publish(); this.renderKeys(); this.renderRpgHandles();
  }

  /** KXXY 0.5.921 RtsOverlay.BallView: 8-layer floating ball with scheme glyph, state ring,
   *  tuck grip bars, inward-facing RTS L/R mouse badge and orange lock capsule on all platforms. */
  private paintBall(): void {
    const mark = IOS_BALL_MARKS[this.state.scheme] ?? null;
    this.ballMark.hidden = !mark;
    if (mark) {
      const image = 'url("' + mark + '")';
      this.ballMark.style.setProperty('-webkit-mask-image', image);
      this.ballMark.style.setProperty('mask-image', image);
    }
    this.ballLabel.hidden = !!mark;
    if (!mark) this.ballLabel.textContent = SHORT[this.state.scheme] ?? this.state.scheme;
    const mouseIcon = this.state.scheme === 'RTS'
      ? (this.icons.find(i => i.id === (this.state.right ? 'mouseRight' : 'mouseLeft'))
        ?? IOS_CONTROL_ICONS.find(i => i.id === (this.state.right ? 'mouseRight' : 'mouseLeft')))
      : null;
    this.mouseBadge.hidden = !mouseIcon;
    if (mouseIcon) {
      const image = 'url("' + mouseIcon.url + '")';
      this.mouseGlyph.style.setProperty('-webkit-mask-image', image);
      this.mouseGlyph.style.setProperty('mask-image', image);
      this.mouseBadge.classList.toggle('right', this.state.right);
    }
    this.ball.classList.toggle('active', !this.panel.hidden || !!this.editing);
  }
  private placeBall(): void {
    const size = this.ball.offsetWidth || 52;
    const left = clamp(this.ballAt.x * innerWidth - size / 2, 4, Math.max(4, innerWidth - size - 4));
    const top = clamp(this.ballAt.y * innerHeight - size / 2, 4, Math.max(4, innerHeight - size - 4));
    this.ball.style.left = left + 'px';
    this.ball.style.top = top + 'px';
    this.ball.classList.toggle('right-edge', this.ballAt.x > .5);
    this.panel.classList.toggle('from-right', this.ballAt.x > .5);
    this.paintBall();
  }
  private dock(): void {
    clearTimeout(this.dockTimer);
    this.ball.classList.remove('docked');
    if (this.panel.hidden && !this.editing) this.dockTimer = window.setTimeout(() => this.ball.classList.add('docked'), 3000);
  }
  private tapBall(): void {
    if (this.ball.classList.contains('docked')) { this.dock(); return; }
    this.openPanel();
  }
  private dragBall(): void {
    let drag: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null;
    this.ball.onpointerdown = e => {
      e.preventDefault();
      clearTimeout(this.dockTimer);
      this.ball.classList.add('pressed');
      const r = this.ball.getBoundingClientRect();
      drag = { x: e.clientX, y: e.clientY, cx: r.left + r.width / 2, cy: r.top + r.height / 2, moved: false };
      this.ball.setPointerCapture(e.pointerId);
    };
    this.ball.onpointermove = e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 10) {
        drag.moved = true;
        this.ball.classList.remove('docked', 'pressed');
        this.ball.classList.add('dragging');
      }
      if (drag.moved) {
        this.ballAt = { x: clamp((drag.cx + dx) / Math.max(1, innerWidth), .04, .96), y: clamp((drag.cy + dy) / Math.max(1, innerHeight), .06, .94) };
        this.placeBall();
      }
    };
    this.ball.onpointerup = e => {
      if (!drag) return;
      const moved = drag.moved;
      drag = null;
      this.ball.classList.remove('dragging', 'pressed');
      if (moved) {
        this.ballAt.x = this.ballAt.x < .5 ? .06 : .94;
        this.placeBall(); this.save();
        this.ball.onclick = () => {};
        setTimeout(() => { this.ball.onclick = () => this.tapBall(); }, 0);
      } else this.controlsFeedback();
      if (this.ball.hasPointerCapture(e.pointerId)) this.ball.releasePointerCapture(e.pointerId);
      this.dock();
    };
    this.ball.onpointercancel = () => { drag = null; this.ball.classList.remove('dragging', 'pressed'); this.dock(); };
  }
  private async fullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        try { await (screen.orientation as ScreenOrientation & { lock?: (s: string) => Promise<void> }).lock?.('landscape'); } catch { /* ignore */ }
      }
    } catch { this.message('浏览器未允许网页全屏，请使用浏览器的全屏菜单。'); }
  }
  private paintLocks(): void {
    const count = this.runtime.latched.size;
    this.badge.hidden = !count;
    this.badgeCount.hidden = count < 2;
    this.badgeCount.textContent = count > 1 ? String(count) : '';
    this.locks.textContent = count ? '已锁定：' + this.layout.keys.filter(k => this.runtime.latched.has(k.id)).map(k => k.label).join(' · ') : '没有锁定的按键';
    this.root.querySelectorAll<HTMLElement>('[data-key]').forEach(n => n.classList.toggle('latched', this.runtime.latched.has(n.dataset.key!)));
  }
  private fire(key: KeyBinding): void {
    if (this.editing || !this.panel.hidden || !this.shown) return;
    this.controlsFeedback();
    if (key.action === 'TOGGLE_LR') { this.state.right = !this.state.right; this.publish(); this.renderKeys(); return; }
    this.runtime.fire(key);
    if (key.action.startsWith('MOUSE_')) this.send({ type: 'mouse', button: key.action === 'MOUSE_LEFT' ? 0 : key.action === 'MOUSE_RIGHT' ? 1 : 2 });
  }
  private bindKey(n: HTMLElement, key: KeyBinding): void {
    n.onpointerdown = e => {
      if (this.editing) {
        const target = e.target as HTMLElement | null;
        if (target?.classList?.contains('kxxy-size-handle')) { this.resizeKey(e, n, key); return; }
        this.dragKey(e, n, key);
        return;
      }
      e.preventDefault(); n.setPointerCapture(e.pointerId); n.classList.add('pressed');
      if (key.trigger === 'long') {
        const x = e.clientX, y = e.clientY;
        n.style.setProperty('--hold-ms', `${key.holdMs}ms`);
        n.classList.add('long-arming');
        const t = window.setTimeout(() => { this.pendingKeys.delete(e.pointerId); n.classList.remove('long-arming'); this.fire(key); }, key.holdMs);
        this.pendingKeys.set(e.pointerId, t);
        n.onpointermove = m => { if (Math.hypot(m.clientX - x, m.clientY - y) > 8) { this.cancelKey(m.pointerId); n.classList.remove('long-arming'); } };
      } else this.fire(key);
    };
    const end = (e: PointerEvent) => {
      this.cancelKey(e.pointerId); n.classList.remove('pressed', 'long-arming');
      if (n.hasPointerCapture(e.pointerId)) n.releasePointerCapture(e.pointerId);
    };
    n.onpointerup = end; n.onpointercancel = end; n.onlostpointercapture = end;
  }
  private cancelKey(id: number): void { const t = this.pendingKeys.get(id); if (t !== undefined) clearTimeout(t); this.pendingKeys.delete(id); }
  private iconNode(id: string): HTMLElement | null {
    const icon = this.icons.find(i => i.id === id) ?? IOS_CONTROL_ICONS.find(i => i.id === id);
    if (!icon) return null;
    if (icon.custom) { const image = el('img'); image.src = icon.url; image.alt = icon.label; image.draggable = false; return image; }
    const mask = el('i');
    mask.style.setProperty('-webkit-mask-image', 'url("' + icon.url + '")');
    mask.style.setProperty('mask-image', 'url("' + icon.url + '")');
    return mask;
  }
  private paintKey(n: HTMLElement, k: KeyBinding): void {
    const size = Math.min(k.size, innerHeight * .4);
    Object.assign(n.style, {
      left: clamp(k.x * innerWidth, size / 2, innerWidth - size / 2) + 'px',
      top: clamp(k.y * innerHeight, size / 2, innerHeight - size / 2) + 'px',
      width: (k.shape === 'capsule' ? size * 1.45 : size) + 'px',
      height: size + 'px',
      opacity: String(k.opacity / 100),
      borderRadius: k.shape === 'circle' ? '50%' : k.shape === 'capsule' ? '999px' : k.shape === 'square' ? '2px' : k.radius / 2 + '%',
    });
    for (const [css, value] of [['--key-bg', k.bg], ['--key-border', k.border], ['--key-fg', k.fg], ['--key-down', k.down], ['--key-down-fg', k.downFg]] as const) {
      n.style.setProperty(css, color(value));
    }
    n.style.fontSize = Math.max(9, size * .23) + 'px';
    n.classList.toggle('has-mods', k.mods.length > 0 && (!k.skinTheme || k.skinTheme === 'default'));
    n.classList.toggle('chosen', this.editing === 'keys' && k.id === this.selected);
  }
  private renderKeys(): void {
    this.cancelPending(); this.keyLayer.replaceChildren(); const p = this.profile();
    this.keyLayer.hidden = !(this.editing === 'keys' || (this.shown && p.keyLayerVisible !== false && supportsEnhancedOverlay(this.state.scheme)));
    if (!supportsEnhancedOverlay(this.state.scheme) && this.editing !== 'keys') this.keyLayer.hidden = true;
    for (const k of this.layout.keys) {
      const b = el('button', 'kxxy-custom-key'); b.type = 'button'; b.dataset.key = k.id; b.ariaLabel = k.label + ' · ' + k.action;
      this.paintKey(b, k);
      const id = k.action === 'TOGGLE_LR' ? (this.state.right ? k.iconAlt || 'mouseRight' : k.icon || 'mouseLeft') : k.icon || this.source.catalog.find(c => c.action === k.action)?.icon || '';
      const icon = this.iconNode(id);
      if (k.textMode !== 'text' && icon) b.append(icon);
      if (k.textMode !== 'icon' || !icon) b.append(el('span', '', k.action === 'TOGGLE_LR' ? (this.state.right ? 'R' : 'L') : k.mods.map(m => m[0]).join('') + k.label));
      if (this.editing === 'keys') b.append(el('b', 'kxxy-size-handle', '↘'));
      this.bindKey(b, k);
      this.keyLayer.append(b);
    }
    this.renderGroups(); this.paintLocks();
  }
  private renderGroups(): void {
    this.groupLayer.replaceChildren(); const p = this.profile();
    this.groupLayer.hidden = !this.shown || !['RTS', 'AutoLR'].includes(this.state.scheme) || !!this.editing;
    const base = readLayout(this.source.defaultLayout, this.source.catalog, this.source.themes[0]).keys[0];
    if (p.groupBarVisible) {
      for (let i = 1; i <= 10; i++) {
        const n = i % 10;
        const k = { ...base, id: 'native-group-' + n, label: String(n), action: 'GROUP:' + n, mods: [], trigger: 'tap' } as KeyBinding;
        const b = el('button', 'kxxy-group-btn', String(n)); b.type = 'button'; b.dataset.key = k.id;
        this.bindKey(b, k); this.groupLayer.append(b);
      }
    }
    if (p.shiftVisible) {
      const k = { ...base, id: 'native-shift', label: 'Shift', action: 'SHIFT', mods: [], trigger: 'hold' } as KeyBinding;
      const b = el('button', 'kxxy-group-btn kxxy-group-shift', 'Shift'); b.type = 'button'; b.dataset.key = k.id;
      this.bindKey(b, k); this.groupLayer.append(b);
    }
  }
  private section(title: string, collapsed = false): HTMLElement {
    const g = el('details', 'kxxy-setting-group'); g.open = !collapsed; g.append(el('summary', '', title));
    const body = el('div', 'kxxy-setting-body'); g.append(body); this.panel.append(g); return body;
  }
  private toggle(p: HTMLElement, label: string, value: boolean, change: (v: boolean) => void): void {
    const row = el('label', 'kxxy-setting-row', label), input = el('input');
    input.type = 'checkbox'; input.checked = value; input.onchange = () => change(input.checked);
    row.append(input); p.append(row);
  }
  private select(p: HTMLElement, label: string, value: string, items: [string, string][], change: (v: string) => void): void {
    const row = el('label', 'kxxy-setting-row', label), input = el('select');
    for (const [id, text] of items) { const o = el('option', '', text); o.value = id; input.append(o); }
    input.value = value; input.onchange = () => change(input.value);
    row.append(input); p.append(row);
  }
  private range(p: HTMLElement, label: string, value: number, min: number, max: number, step: number, change: (v: number) => void, suffix = ''): void {
    const row = el('label', 'kxxy-slider'), caption = el('span', '', label);
    const out = el('output', '', value.toFixed(step < 1 ? 2 : 0) + suffix), input = el('input');
    input.type = 'range'; input.min = String(min); input.max = String(max); input.step = String(step); input.value = String(value);
    input.onpointerdown = () => { if (this.editing) this.checkpoint(); };
    input.oninput = () => { out.textContent = Number(input.value).toFixed(step < 1 ? 2 : 0) + suffix; change(Number(input.value)); };
    row.append(caption, out, input); p.append(row);
  }
  private text(p: HTMLElement, label: string, value: string, change: (v: string) => void): void {
    const row = el('label', 'kxxy-setting-row', label), input = el('input');
    input.type = 'text'; input.value = value; input.maxLength = 160;
    input.onfocus = () => { if (this.editing) this.checkpoint(); };
    input.oninput = () => change(input.value);
    row.append(input); p.append(row);
  }
  private openPanel(): void {
    if (!this.panel.hidden) {
      this.panel.hidden = true; this.backdrop.hidden = true; this.sheet.hidden = true;
      this.publish(); this.dock(); return;
    }
    if (this.editing) this.finishEdit();
    this.panel.hidden = false; this.backdrop.hidden = false;
    this.dock(); clearTimeout(this.dockTimer);
    this.buildPanel(); this.publish();
  }
  private chooseScheme(scheme: Scheme): void {
    if (scheme === this.state.scheme) return;
    this.release(); this.state.scheme = scheme; this.selected = ''; this.undo = []; this.redo = []; this.sheet.hidden = true;
    if (isRpgLike(scheme)) this.clearRpgCombatZone();
    this.save(); this.renderKeys(); this.buildPanel(); this.publish();
    const label = MODES.find(([id]) => id === scheme)?.[1] ?? scheme;
    this.message('已切换 ' + label + ' 模式');
  }
  /** RtsOverlay.clearRpgCombatZone: RPG/LOL's combat cluster fills the bottom-right corner, so a
   *  ball resting there is walked to the free strip on the left edge (x 0.06, between the portrait
   *  block and the joystick) the first time an RPG-like scheme is chosen; afterwards it is the player's. */
  private clearRpgCombatZone(): void {
    if (this.ballAt.x < .56 || this.ballAt.y < .40) return;
    const radius = 24 / Math.max(1, innerHeight), top = .47 + radius, bottom = .72 - radius, targetX = .06, targetY = top < bottom ? (top + bottom) / 2 : .596;
    const from = { ...this.ballAt };
    if (typeof requestAnimationFrame !== 'function') { this.ballAt = { x: targetX, y: targetY }; this.placeBall(); return; }
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 260), k = 1 - (1 - t) * (1 - t);
      this.ballAt = { x: from.x + (targetX - from.x) * k, y: from.y + (targetY - from.y) * k };
      this.placeBall();
      if (t < 1) requestAnimationFrame(step); else { this.ballAt = { x: targetX, y: targetY }; this.placeBall(); this.save(); }
    };
    requestAnimationFrame(step);
  }

  private buildPanel(): void {
    this.panel.replaceChildren();
    const scheme = this.state.scheme, profile = this.profile(), rpgLike = isRpgLike(scheme);
    const header = el('header');
    header.append(el('strong', '', scheme === 'Custom' ? 'LOL 快捷控制台' : '操作控制台'), button('×', () => this.openPanel()));
    this.panel.append(header);
    const tabs = el('div', 'kxxy-segments'); tabs.ariaLabel = '操作控制台页签';
    for (const name of TABS) {
      const b = button(name, () => { this.tab = name; this.sheet.hidden = true; this.buildPanel(); this.panel.scrollTop = 0; });
      b.setAttribute('aria-pressed', String(this.tab === name));
      tabs.append(b);
    }
    this.panel.append(tabs);

    if (this.tab === '方案') {
      const mode = this.section('操控方案（2×3 切换）'), cards = el('div', 'kxxy-mode-grid');
      for (const [id, name, sub] of MODES) {
        const b = button(name, () => this.chooseScheme(id));
        const markUrl = IOS_BALL_MARKS[id];
        if (markUrl) {
          const ico = el('i', 'kxxy-mode-icon');
          ico.style.setProperty('-webkit-mask-image', `url("${markUrl}")`);
          ico.style.setProperty('mask-image', `url("${markUrl}")`);
          b.append(ico);
        }
        b.append(el('small', '', sub));
        b.setAttribute('aria-pressed', String(scheme === id));
        cards.append(b);
      }
      mode.append(cards);
      const summary = this.section(scheme === 'Custom' ? 'LOL 快捷控制台' : scheme === 'Rpg' ? 'RPG 快捷控制台' : scheme === 'RTS' ? 'RTS 快捷控制台' : scheme === 'AutoLR' ? '智能自动左右键速览' : '当前方案 · ' + (MODES.find(([id]) => id === scheme)?.[1] ?? scheme));
      const tiles = el('div', 'kxxy-stat-tiles');
      for (const [k, v] of [['当前视距', `${this.state.viewZoom.toFixed(2)}×`], ['滑屏速度', `${this.state.panSpeed.toFixed(2)}×`], ['当前模式', SHORT[scheme] ?? scheme]] as const) {
        const tile = el('div', 'kxxy-stat-tile');
        tile.append(el('small', '', k), el('b', '', v));
        tiles.append(tile);
      }
      summary.append(tiles);
      if (scheme === 'RTS') {
        const mouseRow = el('div', 'kxxy-setting-row', '单击鼠标键');
        const pair = el('div', 'kxxy-chip-group');
        for (const [isRight, lbl] of [[false, '左键 L'], [true, '右键 R']] as const) {
          const mb = button(lbl, () => { this.state.right = isRight; this.publish(); this.renderKeys(); this.buildPanel(); }, 'kxxy-chip');
          mb.setAttribute('aria-pressed', String(this.state.right === isRight));
          pair.append(mb);
        }
        mouseRow.append(pair); summary.append(mouseRow);
      }
      const hint = MODE_HINT[scheme]; if (hint) summary.append(el('p', '', hint));
      const locks = el('div', 'kxxy-lock-row'); locks.append(this.locks, button('全部解锁', () => this.release())); summary.append(locks); this.paintLocks();
      if (rpgLike) {
        summary.append(button(scheme === 'Custom' ? '✎ 编辑LOL 八键布局' : '✎ 编辑 RPG 布局（含键盘钮与视距预设）', () => this.startEdit('rpg'), 'primary'));
        summary.append(button(scheme === 'Custom' ? '✎ 编辑自定义按键层' : '✎ 编辑自定义按键层（RPG 独立）', () => this.startEdit('keys')));
      } else if (supportsEnhancedOverlay(scheme)) {
        summary.append(button('✎ 编辑自定义按键层（' + SHORT[scheme] + ' 独立）', () => this.startEdit('keys'), 'primary'));
      } else {
        summary.append(el('p', '', '当前为' + SHORT[scheme] + '模式，通用镜头缩放与画质设置位于相邻页签。'));
      }
      if (rpgLike && scheme === 'Rpg') {
        this.toggle(summary, '技能与物品快捷施法', this.state.rpgQuickCast, v => { this.state.rpgQuickCast = v; this.publish(); });
        this.toggle(summary, '隐藏技能栏', this.state.rpgSkillsHidden ?? false, v => { this.state.rpgSkillsHidden = v; this.publish(); });
        this.toggle(summary, '显示锁定目标血条', this.currentRpg().modules.targetLock?.v !== false, v => { const l = clone(this.currentRpg()); const m = l.modules.targetLock; if (m) m.v = v; this.setCurrentRpg(l); this.publish(); this.renderRpgHandles(); });
        this.toggle(summary, '隐藏多面板（记分板）', this.state.rpgMultiboardHidden, v => { this.state.rpgMultiboardHidden = v; this.publish(); });
      } else if (scheme === 'Custom') {
        this.toggle(summary, '显示锁定目标血条', this.currentRpg().modules.targetLock?.v !== false, v => { const l = clone(this.currentRpg()); const m = l.modules.targetLock; if (m) m.v = v; this.setCurrentRpg(l); this.publish(); this.renderRpgHandles(); });
        this.toggle(summary, '隐藏多面板（记分板）', this.state.rpgMultiboardHidden, v => { this.state.rpgMultiboardHidden = v; this.publish(); });
      }
      if (supportsEnhancedOverlay(scheme)) this.layoutTransfer();
    } else if (this.tab === '镜头') {
      if (rpgLike) {
        const tuning = this.section('镜头与轮盘调节');
        this.range(tuning, '视野缩放', this.state.viewZoom, ...ZOOM_RANGE, .05, v => { this.state.viewZoom = v; this.publish(); }, '×');
        const presetsRow = el('div', 'kxxy-preset-row');
        const presets = this.state.rpgZoomPresets?.length ? this.state.rpgZoomPresets : [...DEFAULT_ZOOM_PRESETS];
        for (const z of presets) {
          const b = button(z.toFixed(2) + '×', () => { this.state.viewZoom = z; this.publish(); this.buildPanel(); }, 'kxxy-chip');
          b.setAttribute('aria-pressed', String(Math.abs(this.state.viewZoom - z) < .03));
          presetsRow.append(b);
        }
        tuning.append(presetsRow);
        this.range(tuning, '滑屏速度', this.state.panSpeed, ...PAN_RANGE, .05, v => { this.state.panSpeed = v; this.publish(); }, '×');
        this.range(tuning, '轮盘底座大小', this.state.rpgJoystickScale, 1.2, 3.6, .01, v => { this.state.rpgJoystickScale = v; this.publish(); });
        this.range(tuning, '轮盘死区', this.state.rpgJoystickDeadzone, 0, .25, .01, v => { this.state.rpgJoystickDeadzone = v; this.publish(); });
        this.range(tuning, '静止跟随保持', this.state.rpgFollowHoldSec, 0, 10, .1, v => { this.state.rpgFollowHoldSec = v; this.publish(); }, ' 秒');
        this.toggle(tuning, '开局锁定跟随', this.state.rpgDefaultCameraLocked ?? true, v => { this.state.rpgDefaultCameraLocked = v; this.publish(); });
        this.toggle(tuning, '反转镜头拖动', this.state.invertScreenDrag, v => { this.state.invertScreenDrag = v; this.publish(); });
      } else {
        const tuning = this.section('视野与滑屏调节（全模式通用）');
        this.range(tuning, '滑屏速度', this.state.panSpeed, ...PAN_RANGE, .05, v => { this.state.panSpeed = v; this.publish(); }, '×');
        this.range(tuning, '框选短按时长', this.state.boxHoldMs, 120, 500, 10, v => { this.state.boxHoldMs = v; this.publish(); }, ' ms');
        tuning.append(el('p', '', '手指按住不动，出现绿色起点提示后拖动框选；直接拖动移动镜头。框选从最初按下的位置开始。'));
        this.range(tuning, '视野缩放', this.state.viewZoom, ...ZOOM_RANGE, .05, v => { this.state.viewZoom = v; this.publish(); }, '×');
        this.toggle(tuning, '反转镜头拖动', this.state.invertScreenDrag, v => { this.state.invertScreenDrag = v; this.publish(); });
      }
    } else if (this.tab === '专属') {
      const priorities: [string, string][] = [['0', '距离最近'], ['1', '血量比例最低'], ['2', '当前血量最低']];
      if (scheme === 'Rpg') {
        const battle = this.section('战斗与索敌');
        this.select(battle, '攻击目标优先级', String(this.state.targetPriority), priorities, v => { this.state.targetPriority = Number(v); this.publish(); });
        this.select(battle, '小兵目标优先级', String(this.state.creepPriority), priorities, v => { this.state.creepPriority = Number(v); this.publish(); });
        this.toggle(battle, '精准攻击', this.state.rpgPreciseAttack ?? true, v => { this.state.rpgPreciseAttack = v; this.publish(); });
        this.toggle(battle, '自动普攻', this.state.rpgAutoAttack ?? true, v => { this.state.rpgAutoAttack = v; this.publish(); });
        this.toggle(battle, '自动追击', this.state.rpgAutoChase ?? true, v => { this.state.rpgAutoChase = v; this.publish(); });
        this.toggle(battle, '快捷施法', this.state.rpgQuickCast, v => { this.state.rpgQuickCast = v; this.publish(); });
        this.toggle(battle, '范围指示圈', this.state.rpgRangeIndicators ?? true, v => { this.state.rpgRangeIndicators = v; this.publish(); });
        const info = this.section('RPG 专属信息与布局');
        this.toggle(info, '小地图敌人', this.state.rpgMinimapEnemies ?? true, v => { this.state.rpgMinimapEnemies = v; this.state.minimapCreeps = v; this.publish(); });
        this.toggle(info, '隐藏多面板', this.state.rpgMultiboardHidden, v => { this.state.rpgMultiboardHidden = v; this.publish(); });
        this.toggle(info, '隐藏技能栏', this.state.rpgSkillsHidden ?? false, v => { this.state.rpgSkillsHidden = v; this.publish(); });
        info.append(button('✎ 编辑布局与键位', () => this.startEdit('rpg'), 'primary'), el('p', '', '血条与伤害飘字设置已移至「显示」页签（各模式独立）。'));
      } else if (scheme === 'Custom') {
        const keys = this.section('LOL 固定八键（QWER + GCFD）');
        const mapPreview = el('div', 'kxxy-lol-grid-preview');
        for (const ch of ['G', 'C', 'F', 'D', 'Q', 'W', 'E', 'R']) {
          const cell = el('span', 'kxxy-lol-cell' + ('QWER'.includes(ch) ? ' primary-row' : ''), ch);
          mapPreview.append(cell);
        }
        keys.append(mapPreview, el('p', '', 'Q W E R 对应原生命令面板最下排四格；G C F D 对应中间排四格。每次触发现读当前有效命令，不追踪技能身份。'));
        keys.append(button('✎ 编辑LOL 八键布局', () => this.startEdit('rpg'), 'primary'));
        const battle = this.section('LOL 战斗与索敌');
        this.select(battle, '攻击目标优先级', String(this.state.targetPriority), priorities, v => { this.state.targetPriority = Number(v); this.publish(); });
        this.select(battle, '小兵目标优先级', String(this.state.creepPriority), priorities, v => { this.state.creepPriority = Number(v); this.publish(); });
        this.toggle(battle, '精准攻击', this.state.rpgPreciseAttack ?? true, v => { this.state.rpgPreciseAttack = v; this.publish(); });
        this.toggle(battle, '自动普攻', this.state.rpgAutoAttack ?? true, v => { this.state.rpgAutoAttack = v; this.publish(); });
        this.toggle(battle, '自动追击', this.state.rpgAutoChase ?? true, v => { this.state.rpgAutoChase = v; this.publish(); });
        this.toggle(battle, '范围指示圈', this.state.rpgRangeIndicators ?? true, v => { this.state.rpgRangeIndicators = v; this.publish(); });
        this.toggle(battle, '小地图敌人', this.state.rpgMinimapEnemies ?? true, v => { this.state.rpgMinimapEnemies = v; this.state.minimapCreeps = v; this.publish(); });
        this.toggle(battle, '隐藏多面板', this.state.rpgMultiboardHidden, v => { this.state.rpgMultiboardHidden = v; this.publish(); });
      } else if (scheme === 'AutoLR') {
        this.section('智能自动左右键规则').append(el('p', '', AUTO_HINT));
      }
      if (supportsEnhancedOverlay(scheme) && scheme !== 'Rpg' && scheme !== 'Custom') {
        if (scheme !== 'AutoLR') {
          const mouse = this.section('鼠标单击');
          this.select(mouse, '下一次世界单击', this.state.right ? 'right' : 'left', [['left', '左键'], ['right', '右键']], v => { this.state.right = v === 'right'; this.publish(); this.renderKeys(); });
        }
        const native = this.section('原生界面精简（' + SHORT[scheme] + ' 独立）');
        this.toggle(native, '隐藏原生编队条', !profile.groupBarVisible, v => { this.patchProfile({ groupBarVisible: !v }); this.publish(); this.renderKeys(); });
        this.toggle(native, '隐藏原生 Shift 键', !profile.shiftVisible, v => { this.patchProfile({ shiftVisible: !v }); this.publish(); this.renderKeys(); });
      }
      if (supportsEnhancedOverlay(scheme)) {
        const keys = this.section(SHORT[scheme] + ' 自定义按键层（独立）');
        this.toggle(keys, '显示按键层', profile.keyLayerVisible !== false, v => { this.patchProfile({ keyLayerVisible: v }); this.publish(); this.renderKeys(); });
        this.select(keys, '当前布局', this.book.active, this.book.layouts.map(s => [s.id, s.name]), id => { this.release(); this.book.active = id; this.save(); this.renderKeys(); });
        keys.append(button('✎ 编辑按键布局', () => this.startEdit('keys'), 'primary'), button('管理布局', () => this.layoutManager()));
      } else {
        const keys = this.section(SHORT[scheme] + ' 辅助选项');
        this.toggle(keys, '显示辅助按键层', profile.keyLayerVisible !== false, v => { this.patchProfile({ keyLayerVisible: v }); this.publish(); this.renderKeys(); });
        this.toggle(keys, '隐藏原生编队条', !profile.groupBarVisible, v => { this.patchProfile({ groupBarVisible: !v }); this.publish(); this.renderKeys(); });
        this.toggle(keys, '隐藏原生 Shift 键', !profile.shiftVisible, v => { this.patchProfile({ shiftVisible: !v }); this.publish(); this.renderKeys(); });
      }
      if (isRpgLike(scheme) && scheme === 'Custom') this.layoutTransfer();
    } else {
      if (supportsEnhancedOverlay(scheme)) {
        const bars = this.section('血条板块（' + SHORT[scheme] + ' 独立）');
        this.toggle(bars, '全部单位血条', profile.healthBars !== false, v => { this.patchProfile({ healthBars: v }); this.publish(); });
        this.toggle(bars, '伤害飘字', profile.damageFloatText !== false, v => { this.patchProfile({ damageFloatText: v }); this.publish(); });
        bars.append(button('血条颜色设置 · 实时预览', () => this.healthBarSheet(), 'primary'));
      }
      const picture = this.section('画面与震动（全模式通用）');
      // 画面比例 and 渲染分辨率 are the native Android overlay's: there it letterboxes the game and
      // scales its surface, and here they are two numbers nothing reads. The iPhone says so rather
      // than offering a control that does nothing — the engine's own Resolution row is the way down.
      if(isIOSApp())picture.append(el('p','','画面比例随屏幕铺满。渲染分辨率在游戏内「选项 → 视频 → 分辨率」调整，首次启动已设为低耗设置。'));
      else{this.select(picture,'画面比例',String(this.state.aspect),[['0','铺满'],[String(16/9),'16:9'],['1.6','16:10'],[String(4/3),'4:3']],v=>{this.state.aspect=Number(v);this.publish();});this.select(picture,'渲染分辨率',String(this.state.renderScale),[100,85,75,60,50].map(v=>[String(v),v+'%']),v=>{this.state.renderScale=Number(v);this.publish();});}
      this.select(picture, '按键震动', String(this.state.haptic ?? 2), [['0', '关'], ['1', '轻'], ['2', '中'], ['3', '强']], v => { this.state.haptic = Number(v); this.publish(); this.controlsFeedback(); });
      if (!this.full.hidden) picture.append(button('全屏 / 退出全屏', () => void this.fullscreen()));
      picture.append(button('恢复默认视野与滑屏手感', () => { this.state.panSpeed = this.state.viewZoom = 1; this.state.boxHoldMs = 260; this.publish(); this.buildPanel(); }));
    }
    const foot = el('footer');
    // The Android app's back key returns to its resource manager; an iPhone has none, so the panel
    // has the door: the game page is left (what is not saved of the match is lost) and the launcher
    // comes back, still holding the folder.
    if(isIOSApp())foot.append(button('返回资源管理',()=>this.confirm('返回资源管理？当前对局尚未保存的进度会丢失。',ok=>{if(ok)location.assign('/');})));
    foot.append(button('完成', () => this.openPanel(), 'primary')); this.panel.append(foot);
  }

  private healthBarSheet(): void {
    this.sheet.replaceChildren(); this.sheet.hidden = false;
    const h = el('header'); h.append(el('strong', '', '血条颜色 · ' + SHORT[this.state.scheme]), button('×', () => { this.sheet.hidden = true; })); this.sheet.append(h);
    const body = el('div', 'kxxy-setting-body');
    const p = this.profile();
    const colors = clone(p.healthBarColors ?? this.state.rpgHealthBarColors ?? []);
    const names = ['己方/盟友', '敌方单位', '中立单位', '目标战卡'], stops = ['低血', '中血', '高血'];
    const previews: HTMLElement[] = [];
    const paintPreview = (g: number) => {
      const row = colors[g] ?? [0xffe34d43, 0xffffd34d, 0xff43d17a];
      const bar = previews[g];
      if (bar) bar.style.background = `linear-gradient(90deg, ${hexOfArgb(row[0] ?? 0)}, ${hexOfArgb(row[1] ?? 0)}, ${hexOfArgb(row[2] ?? 0)})`;
    };
    for (let g = 0; g < 4; g++) {
      const card = el('div', 'kxxy-hb-card');
      const titleRow = el('div', 'kxxy-hb-head');
      titleRow.append(el('span', '', names[g] ?? ('组 ' + (g + 1))));
      const preview = el('div', 'kxxy-hb-preview');
      previews.push(preview);
      paintPreview(g);
      card.append(titleRow, preview);
      const pickers = el('div', 'kxxy-hb-stops');
      for (let s = 0; s < 3; s++) {
        const cell = el('label', 'kxxy-hb-stop', stops[s] ?? ('段' + (s + 1)));
        const input = el('input'); input.type = 'color';
        const argb = (colors[g]?.[s] ?? 0xffffffff) >>> 0;
        input.value = hexOfArgb(argb);
        input.oninput = () => {
          const rgb = parseInt(input.value.slice(1), 16) | 0xff000000;
          (colors[g] ?? (colors[g] = []))[s] = rgb | 0;
          paintPreview(g);
          this.patchProfile({ healthBarColors: colors });
          this.publish();
        };
        cell.append(input); pickers.append(cell);
      }
      card.append(pickers);
      body.append(card);
    }
    const foot = el('footer');
    foot.append(button('恢复默认颜色', () => {
      const d = clone(this.source.profiles?.[PROFILE_KEY(this.state.scheme)]?.healthBarColors ?? this.source.rpgHealthBarColors ?? []);
      this.patchProfile({ healthBarColors: d }); this.publish(); this.healthBarSheet();
    }), button('完成', () => { this.sheet.hidden = true; }, 'primary'));
    this.sheet.append(body, foot);
  }

  private layoutTransfer(): void {
    const scheme = SHORT[this.state.scheme] ?? this.state.scheme;
    const transfer = this.section('方案导入导出（' + scheme + ' 独立）', true);
    transfer.append(
      button('导出当前布局', () => this.download(false)),
      button('导出全部布局', () => this.download(true)),
      button('复制全部布局', () => void this.copyBook()),
      button('分享布局', () => void this.shareBook()),
      button('从文件导入', () => this.importFile()),
      button('从剪贴板导入', () => void this.importClipboard()),
      el('p', '', '兼容原版 KXXY 布局 JSON。导入只新增，各控制模式分别保存。'),
    );
  }
  private ask(title: string, value: string, done: (value: string | null) => void): void {
    const d = document.createElement('dialog'); d.className = 'kxxy-dialog';
    const form = el('form'); form.method = 'dialog';
    const h = el('strong', '', title), input = el('input'); input.type = 'text'; input.value = value; input.maxLength = 80;
    const actions = el('footer');
    actions.append(button('取消', () => { d.close(); d.remove(); done(null); }), button('确定', () => { d.close(); d.remove(); done(input.value.trim() || null); }, 'primary'));
    form.append(h, input, actions); d.append(form); document.body.append(d);
    d.addEventListener('close', () => { if (document.body.contains(d)) d.remove(); }, { once: true });
    d.showModal(); input.focus(); input.select();
  }
  private confirm(title: string, done: (ok: boolean) => void): void {
    const d = document.createElement('dialog'); d.className = 'kxxy-dialog';
    const form = el('form'); form.method = 'dialog'; form.append(el('strong', '', title));
    const actions = el('footer');
    actions.append(button('取消', () => { d.close(); d.remove(); done(false); }), button('确定', () => { d.close(); d.remove(); done(true); }, 'primary'));
    form.append(actions); d.append(form); document.body.append(d); d.showModal();
  }
  private layoutManager(): void {
    this.sheet.replaceChildren(); this.sheet.hidden = false;
    const h = el('header'); h.append(el('strong', '', '布局管理'), button('×', () => { this.sheet.hidden = true; })); this.sheet.append(h);
    const list = el('div', 'kxxy-layout-list');
    for (const slot of this.book.layouts) {
      const row = el('div', 'kxxy-layout-row'); row.append(el('span', '', slot.name));
      row.append(button(slot.id === this.book.active ? '当前' : '使用', () => { this.book.active = slot.id; this.save(); this.renderKeys(); this.layoutManager(); }));
      row.append(button('复制', () => {
        if (this.book.layouts.length >= 16) return this.message('最多保存 16 套布局');
        const cp = clone(slot); cp.id = uid(); cp.name = slot.name + ' 副本'; cp.updatedAt = Date.now();
        this.book.layouts.push(cp); this.book.active = cp.id; this.save(); this.renderKeys(); this.layoutManager();
      }));
      row.append(button('重命名', () => this.ask('布局名称', slot.name, n => { if (n) { slot.name = n; slot.updatedAt = Date.now(); this.save(); this.layoutManager(); } })));
      if (this.book.layouts.length > 1) {
        row.append(button('删除', () => this.confirm('删除布局“' + slot.name + '”？', ok => {
          if (ok) {
            this.book.layouts = this.book.layouts.filter(x => x.id !== slot.id);
            if (this.book.active === slot.id) this.book.active = this.book.layouts[0].id;
            this.save(); this.renderKeys(); this.layoutManager();
          }
        })));
      }
      list.append(row);
    }
    const foot = el('footer');
    foot.append(button('新建布局', () => {
      if (this.book.layouts.length >= 16) return this.message('最多保存 16 套布局');
      this.ask('新布局名称', '我的布局', n => {
        if (!n) return;
        const slot = { id: uid(), name: n, updatedAt: Date.now(), layout: clone(this.layout) };
        this.book.layouts.push(slot); this.book.active = slot.id; this.save(); this.renderKeys(); this.layoutManager();
      });
    }, 'primary'));
    this.sheet.append(list, foot);
  }

  /** A layout as a file the player keeps. A WKWebView hands a download nowhere, so in the iPhone
   *  shell the file is written by the app into its own Documents (where Files shows it) and offered
   *  to the share sheet — what RtsLayoutTransfer does on Android with Download/Warsmash/rts. */
  private download(all: boolean): void {
    const name = all ? 'kxxy-layouts.json' : 'kxxy-' + this.state.scheme + '.json', text = exportBook(this.book, all);
    const native = (window as Window & { ow3native?: { exportLayout?(name: string, text: string): Promise<{ path: string }> } }).ow3native;
    if (native?.exportLayout) {
      void native.exportLayout(name, text).then(r => this.message('布局已保存：文件 → 我的 iPhone → OpenWar3 → ' + r.path))
        .catch(e => this.message('保存布局文件失败：' + (e instanceof Error ? e.message : String(e))));
      return;
    }
    const blob = new Blob([text], { type: 'application/json' }), a = el('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  private async copyBook(): Promise<void> { try { await navigator.clipboard.writeText(exportBook(this.book, true)); this.message('布局已复制到剪贴板'); } catch { this.message('剪贴板不可用，请使用导出文件'); } }
  private async shareBook(): Promise<void> {
    const text = exportBook(this.book, true), file = new File([text], 'kxxy-layouts.json', { type: 'application/json' });
    try {
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) await navigator.share({ title: 'KXXY 布局', files: [file] });
      else this.download(true);
    } catch (e) { if ((e as Error).name !== 'AbortError') this.download(true); }
  }
  private importText(text: string): void {
    try {
      if (text.length > 2 * 1024 * 1024) throw new Error('文件过大');
      const raw = JSON.parse(text);
      const incoming = raw.layouts ? readBook(raw, this.source.catalog, this.source.themes[0]) : readLayout(raw, this.source.catalog, this.source.themes[0]);
      if ('keys' in incoming) {
        const slot = { id: uid(), name: '导入布局', updatedAt: Date.now(), layout: incoming };
        this.book.layouts.push(slot); this.book.active = slot.id;
      } else {
        for (const slot of incoming.layouts) {
          if (this.book.layouts.length >= 16) break;
          const cp = clone(slot); cp.id = uid(); cp.name = this.book.layouts.some(x => x.name === cp.name) ? cp.name + ' (导入)' : cp.name;
          this.book.layouts.push(cp);
        }
      }
      if (this.book.layouts.length > 16) this.book.layouts = this.book.layouts.slice(0, 16);
      this.save(); this.renderKeys(); this.message('布局导入完成');
    } catch (e) { this.message((e as Error).message || '布局文件无效'); }
  }
  private importFile(): void {
    const input = el('input'); input.type = 'file'; input.accept = '.json,application/json';
    input.onchange = () => { const file = input.files?.[0]; if (!file) return; file.text().then(t => this.importText(t)).catch(() => this.message('读取文件失败')); };
    input.click();
  }
  private async importClipboard(): Promise<void> { try { this.importText(await navigator.clipboard.readText()); } catch { this.message('无法读取剪贴板'); } }

  private startEdit(mode: EditMode): void {
    this.release(); this.panel.hidden = true; this.backdrop.hidden = true; this.sheet.hidden = true;
    this.editing = mode; this.selected = ''; this.undo = []; this.redo = [];
    this.toolbarAtBottom = mode === 'rpg';
    this.workbench.hidden = false; this.toolbar.hidden = false; this.expandToolbarPill.hidden = true;
    this.toolbar.classList.toggle('bottom', this.toolbarAtBottom);
    this.publish(); this.renderKeys(); this.renderRpgHandles(); this.renderToolbar();
  }
  private finishEdit(): void {
    this.release(); this.editing = ''; this.selected = '';
    this.workbench.hidden = true; this.toolbar.hidden = true; this.expandToolbarPill.hidden = true; this.sheet.hidden = true;
    this.save(); this.publish(); this.renderKeys(); this.renderRpgHandles(); this.dock();
  }
  private setToolbarCollapsed(collapsed: boolean): void {
    this.toolbar.hidden = collapsed;
    this.expandToolbarPill.hidden = !collapsed;
  }
  private toggleToolbarDock(): void {
    this.toolbarAtBottom = !this.toolbarAtBottom;
    this.toolbar.classList.toggle('bottom', this.toolbarAtBottom);
    this.renderToolbar();
  }
  private snapDelta(val: number): number {
    return this.snapToGrid ? Math.round(val / 0.02) * 0.02 : val;
  }
  private renderToolbar(): void {
    this.toolbar.replaceChildren();
    this.toolbar.classList.toggle('bottom', this.toolbarAtBottom);
    this.toolbar.append(
      el('strong', '', this.editing === 'keys' ? '按键布局编辑' : (this.state.scheme === 'Custom' ? 'LOL 八键布局编辑' : 'RPG 布局编辑')),
      button(this.toolbarAtBottom ? '⇅移顶' : '⇅移底', () => this.toggleToolbarDock()),
      button('撤销', () => this.history(true)),
      button('重做', () => this.history(false)),
    );
    const snapBtn = button('吸附网格', () => { this.snapToGrid = !this.snapToGrid; this.renderToolbar(); });
    snapBtn.setAttribute('aria-pressed', String(this.snapToGrid));
    this.toolbar.append(snapBtn);
    if (this.editing === 'keys') {
      this.toolbar.append(
        button('添加按键', () => this.addControl()),
        button('复制', () => this.duplicateKey()),
        button('属性', () => this.openProperties()),
        button('重置', () => this.confirm('恢复当前按键布局为默认 12 键？', ok => {
          if (!ok) return;
          this.checkpoint();
          this.book.layouts.find(s => s.id === this.book.active)!.layout = readLayout(this.source.defaultLayout, this.source.catalog, this.source.themes[0]);
          this.selected = ''; this.sheet.hidden = true; this.renderKeys(); this.publish();
        })),
        button('删除', () => this.deleteSelected()),
      );
    } else {
      const custom = this.state.scheme === 'Custom';
      this.toolbar.append(
        button('+指令钮', () => this.addControl()),
        button('+键盘钮', () => this.openRpgKeyPicker()),
        button('⚙预设', () => this.openRpgPresetsSheet()),
        button('学习条', () => this.openLearningSheet()),
      );
      if (custom) this.toolbar.append(button('GCFD整排', () => this.openUtilityRowSheet()));
      this.toolbar.append(
        button('模块列表', () => this.rpgModuleList()),
        button('属性', () => this.rpgProperties()),
        button('重置全部', () => this.confirm('恢复当前模式全部 HUD 模块为默认布局？', ok => {
          if (!ok) return;
          this.checkpoint();
          const fresh = clone(this.source.rpgLayout);
          this.setCurrentRpg(custom ? lolDefaultLayout(fresh) : fresh);
          this.selected = ''; this.sheet.hidden = true; this.publish(); this.renderRpgHandles();
        })),
      );
    }
    this.toolbar.append(
      button('收起', () => this.setToolbarCollapsed(true)),
      button('完成', () => this.finishEdit(), 'primary'),
    );
  }

  private addControl(): void {
    this.checkpoint();
    if (this.editing === 'keys') {
      if (this.layout.keys.length >= 16) return this.message('每套布局最多 16 个按键');
      const base = this.layout.keys[0] ?? readLayout(this.source.defaultLayout, this.source.catalog, this.source.themes[0]).keys[0];
      const source = clone(base);
      source.id = uid(); source.label = '新按键'; source.action = this.source.catalog[0]?.action ?? source.action;
      source.mods = []; source.trigger = effectiveTrigger(source.action, 'tap'); source.hold = source.trigger === 'hold';
      source.x = .5; source.y = .5;
      this.layout.keys.push(source); this.selected = source.id;
      this.renderKeys(); this.openProperties();
    } else {
      const layout = clone(this.currentRpg());
      const c = { id: uid(), l: 'hg', c: 'hg', x: .52, y: .78, s: 1, a: 1, v: true };
      layout.commands.push(c); this.setCurrentRpg(layout);
      this.selected = 'command:' + c.id;
      this.publish(); this.renderRpgHandles(); this.rpgProperties();
    }
  }
  private duplicateKey(): void {
    const k = this.key; if (!k) return this.message('请先点选一个按键');
    if (this.layout.keys.length >= 16) return this.message('每套布局最多 16 个按键');
    this.checkpoint();
    const copy = clone(k); copy.id = uid(); copy.x = clamp(k.x + .06, .04, .96); copy.y = clamp(k.y + .06, .04, .96);
    this.layout.keys.push(copy); this.selected = copy.id;
    this.renderKeys(); this.publish();
  }
  private deleteSelected(): void {
    if (!this.selected) return;
    this.checkpoint();
    if (this.editing === 'keys') {
      this.book.layouts.find(s => s.id === this.book.active)!.layout.keys = this.layout.keys.filter(k => k.id !== this.selected);
      this.selected = ''; this.sheet.hidden = true; this.renderKeys(); this.publish();
    } else if (this.selected.startsWith('command:')) {
      const id = this.selected.slice(8);
      const layout = clone(this.currentRpg());
      layout.commands = layout.commands.filter(x => x.id !== id);
      this.setCurrentRpg(layout); this.selected = ''; this.sheet.hidden = true;
      this.publish(); this.renderRpgHandles();
    }
  }
  private dragKey(e: PointerEvent, node: HTMLElement, key: KeyBinding): void {
    e.preventDefault(); this.selected = key.id; this.checkpoint();
    this.renderKeys();
    const startX = e.clientX, startY = e.clientY;
    const origX = key.x, origY = key.y;
    let moved = false;
    const move = (m: PointerEvent) => {
      const dx = m.clientX - startX, dy = m.clientY - startY;
      if (Math.hypot(dx, dy) > 4) moved = true;
      if (!moved) return;
      key.x = clamp(this.snapDelta(origX + dx / Math.max(1, innerWidth)), .02, .98);
      key.y = clamp(this.snapDelta(origY + dy / Math.max(1, innerHeight)), .02, .98);
      const liveNode = this.keyLayer.querySelector<HTMLElement>(`[data-key="${key.id}"]`) ?? node;
      this.paintKey(liveNode, key);
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      if (moved) this.publish(); else this.openProperties();
      this.renderKeys();
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up, { once: true });
  }
  private resizeKey(e: PointerEvent, node: HTMLElement, key: KeyBinding): void {
    e.preventDefault(); e.stopPropagation(); this.selected = key.id; this.checkpoint();
    const startX = e.clientX, startY = e.clientY, startSize = key.size;
    const move = (m: PointerEvent) => {
      const delta = (m.clientX - startX + m.clientY - startY) * .75;
      key.size = Math.round(clamp(startSize + delta, 24, 160));
      const liveNode = this.keyLayer.querySelector<HTMLElement>(`[data-key="${key.id}"]`) ?? node;
      this.paintKey(liveNode, key);
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      this.renderKeys(); this.publish();
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up, { once: true });
  }

  /** Full RtsKeyEditor property sheet: action groups, modifiers, trigger/delay, shape/radius/opacity,
   *  skin themes, custom ARGB colors and 36-icon + photo picker. */
  private openProperties(): void {
    const key = this.key; if (!key) return;
    this.sheet.replaceChildren(); this.sheet.hidden = false;
    const h = el('header'); h.append(el('strong', '', '按键属性 · ' + key.label), button('×', () => { this.sheet.hidden = true; })); this.sheet.append(h);
    const body = el('div', 'kxxy-setting-body');

    this.text(body, '显示名称', key.label, v => { key.label = v; this.renderKeys(); this.publish(); });

    // Grouped action picker (RtsKeyCatalog groups).
    const actionRow = el('label', 'kxxy-setting-row', '按键动作');
    const actionSelect = el('select');
    const groups = new Map<string, typeof this.source.catalog>();
    for (const c of this.source.catalog) {
      const g = c.group || '常用';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push(c);
    }
    for (const [groupName, entries] of groups) {
      const optgroup = document.createElement('optgroup'); optgroup.label = groupName;
      for (const c of entries) { const o = el('option', '', c.label); o.value = c.action; optgroup.append(o); }
      actionSelect.append(optgroup);
    }
    actionSelect.value = key.action;
    actionSelect.onchange = () => {
      this.checkpoint();
      const entry = this.source.catalog.find(c => c.action === actionSelect.value);
      key.action = actionSelect.value;
      if (entry && (!key.label || key.label === '新按键')) key.label = entry.label;
      key.trigger = effectiveTrigger(key.action, key.trigger);
      key.hold = key.trigger === 'hold';
      if (isModifierAction(key.action)) key.mods = [];
      this.renderKeys(); this.publish(); this.openProperties();
    };
    actionRow.append(actionSelect); body.append(actionRow);

    // Modifier chords (disabled on bare modifier actions).
    if (!isModifierAction(key.action) && !key.action.startsWith('MOUSE_') && key.action !== 'TOGGLE_LR') {
      const modRow = el('div', 'kxxy-setting-row', '组合修饰键');
      const modGroup = el('div', 'kxxy-chip-group');
      for (const mod of ['SHIFT', 'CTRL', 'ALT'] as const) {
        const active = key.mods.includes(mod);
        const mb = button(mod === 'SHIFT' ? 'Shift' : mod === 'CTRL' ? 'Ctrl' : 'Alt', () => {
          this.checkpoint();
          key.mods = key.mods.includes(mod) ? key.mods.filter(x => x !== mod) : [...key.mods, mod];
          this.renderKeys(); this.publish(); this.openProperties();
        }, 'kxxy-chip');
        mb.setAttribute('aria-pressed', String(active));
        modGroup.append(mb);
      }
      modRow.append(modGroup); body.append(modRow);
    }

    // Trigger mode respecting RtsKeyBinding rules.
    const triggers: [KeyBinding['trigger'], string][] = ([['tap', '点按'], ['hold', '锁定'], ['long', '延迟']] as [KeyBinding['trigger'], string][])
      .filter(([t]) => triggerAllowed(key.action, t));
    this.select(body, '触发方式', effectiveTrigger(key.action, key.trigger), triggers, v => {
      this.checkpoint();
      key.trigger = effectiveTrigger(key.action, v as KeyBinding['trigger']);
      key.hold = key.trigger === 'hold';
      this.publish(); this.openProperties();
    });
    if (key.trigger === 'long') {
      this.range(body, '延迟触发时间', key.holdMs, 150, 600, 10, v => { key.holdMs = v; this.publish(); }, ' ms');
    }

    // Geometry & appearance.
    this.range(body, '按键大小', key.size, 24, 160, 1, v => { key.size = v; this.renderKeys(); this.publish(); }, ' px');
    this.range(body, '不透明度', key.opacity, 20, 100, 1, v => { key.opacity = v; this.renderKeys(); this.publish(); }, '%');
    this.select(body, '显示模式', key.textMode, [['text', '文字'], ['icon', '图标'], ['both', '图文']], v => { key.textMode = v as KeyBinding['textMode']; this.renderKeys(); this.publish(); });
    this.select(body, '按键形状', key.shape, [['rounded', '圆角'], ['circle', '圆形'], ['capsule', '胶囊'], ['square', '方形']], v => { key.shape = v as KeyBinding['shape']; this.renderKeys(); this.publish(); this.openProperties(); });
    if (key.shape === 'rounded') {
      this.range(body, '圆角程度', key.radius, 0, 50, 1, v => { key.radius = v; this.renderKeys(); this.publish(); });
    }

    // Themes (RtsKeySkin.THEMES).
    if (this.source.themes.length) {
      const themeRow = el('div', 'kxxy-setting-block');
      themeRow.append(el('span', 'kxxy-sub-label', '皮肤主题'));
      const grid = el('div', 'kxxy-chip-group');
      for (const th of this.source.themes) {
        const tb = button(th.label || th.id, () => {
          this.checkpoint();
          key.skinTheme = th.id; key.bg = th.bg; key.border = th.border; key.fg = th.fg; key.down = th.down; key.downFg = th.downFg;
          this.renderKeys(); this.publish(); this.openProperties();
        }, 'kxxy-chip');
        tb.setAttribute('aria-pressed', String(key.skinTheme === th.id));
        grid.append(tb);
      }
      themeRow.append(grid); body.append(themeRow);
    }

    // Fine color tweaks.
    const colorBlock = el('div', 'kxxy-hb-stops');
    for (const [lbl, prop] of [['底色', 'bg'], ['边框', 'border'], ['前景', 'fg'], ['按下', 'down']] as const) {
      const cell = el('label', 'kxxy-hb-stop', lbl);
      const inp = el('input'); inp.type = 'color'; inp.value = hexOfArgb(key[prop]);
      inp.oninput = () => { key[prop] = replaceRgb(key[prop], inp.value); key.skinTheme = 'custom'; this.renderKeys(); this.publish(); };
      cell.append(inp); colorBlock.append(cell);
    }
    body.append(colorBlock);

    // Icon picker grid (36 RtsIcons + custom photo upload).
    const iconBlock = el('div', 'kxxy-setting-block');
    iconBlock.append(el('span', 'kxxy-sub-label', '图标选择（支持自定义图片）'));
    const iconGrid = el('div', 'kxxy-icon-grid');
    const noneBtn = button('无', () => { this.checkpoint(); key.icon = ''; this.renderKeys(); this.publish(); this.openProperties(); }, 'kxxy-icon-cell');
    noneBtn.setAttribute('aria-pressed', String(!key.icon));
    iconGrid.append(noneBtn);
    for (const ic of this.icons) {
      const ib = button('', () => {
        this.checkpoint();
        key.icon = ic.id;
        if (key.textMode === 'text') key.textMode = 'both';
        this.renderKeys(); this.publish(); this.openProperties();
      }, 'kxxy-icon-cell');
      ib.title = ic.label; ib.setAttribute('aria-pressed', String(key.icon === ic.id));
      const node = this.iconNode(ic.id);
      if (node) ib.append(node);
      iconGrid.append(ib);
    }
    const uploadBtn = button('+图', () => this.uploadCustomIcon(key), 'kxxy-icon-cell');
    uploadBtn.title = '从相册选择图片';
    iconGrid.append(uploadBtn);
    iconBlock.append(iconGrid); body.append(iconBlock);

    this.sheet.append(body);
    const foot = el('footer');
    foot.append(button('删除', () => { this.sheet.hidden = true; this.deleteSelected(); }), button('完成', () => { this.sheet.hidden = true; }, 'primary'));
    this.sheet.append(foot);
  }

  private uploadCustomIcon(key: KeyBinding): void {
    const input = el('input'); input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp';
    input.onchange = () => {
      const file = input.files?.[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas'); canvas.width = 72; canvas.height = 72;
          const ctx = canvas.getContext('2d'); if (!ctx) return;
          const scale = Math.max(72 / img.width, 72 / img.height);
          const w = img.width * scale, h = img.height * scale;
          ctx.drawImage(img, (72 - w) / 2, (72 - h) / 2, w, h);
          const url = canvas.toDataURL('image/png');
          const id = 'file:' + uid();
          this.icons.push({ id, label: file.name.slice(0, 16), url, custom: true });
          key.icon = id; if (key.textMode === 'text') key.textMode = 'icon';
          this.save(); this.renderKeys(); this.publish(); this.openProperties();
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    };
    input.click();
  }

  private moduleName(id: string): string {
    return (this.state.scheme === 'Custom' ? LOL_MODULE_LABELS[id] : undefined) ?? MODULE_LABELS[id] ?? id;
  }

  /** RpgLayoutEditorView: full 30-module + custom-command draggable visual editor. */
  private renderRpgHandles(): void {
    this.workbench.replaceChildren();
    if (this.editing !== 'rpg') return;
    const layout = this.currentRpg();
    const custom = this.state.scheme === 'Custom';
    const boxes = rpgLayout(innerWidth, innerHeight, this.state, { layout, lootCount: 3 });

    // Place handles for the mapped layout boxes + dedicated learning bar & passive bar.
    const extraBoxes: Record<string, { x: number; y: number; w: number; h: number; cx: number; cy: number }> = {};
    if (typeof rpgLearningGeometry === 'function') {
      const lg = rpgLearningGeometry(innerWidth, innerHeight, this.state, 4, { layout });
      extraBoxes.learnBar = lg.bar;
    }
    if (!custom && typeof rpgPassiveGeometry === 'function') {
      const pg = rpgPassiveGeometry(innerWidth, innerHeight, this.state, 3, { layout });
      extraBoxes.passiveBar = pg.bar;
    }

    const entries: Array<[string, string, { cx: number; cy: number; w: number; h: number }]> = [];
    for (const [boxKey, modId] of Object.entries(HANDLE_TO_MODULE)) {
      if (custom && ['stop', 'hold', 'itemSkills', 'passiveBar'].includes(modId)) continue;
      if (!custom && ['skillG', 'skillC', 'skillF', 'skillD'].includes(modId)) continue;
      const box = boxes[boxKey]; if (!box) continue;
      if (layout.modules[modId]?.v === false) continue;
      entries.push([modId, this.moduleName(modId), box]);
    }
    for (const [modId, box] of Object.entries(extraBoxes)) {
      if (layout.modules[modId]?.v === false) continue;
      entries.push([modId, this.moduleName(modId), box]);
    }
    for (const c of layout.commands) {
      if (!c.v) continue;
      const box = boxes['command:' + c.id]; if (!box) continue;
      entries.push(['command:' + c.id, c.l, box]);
    }

    for (const [id, label, box] of entries) {
      const n = el('button', 'kxxy-rpg-handle' + (this.selected === id ? ' chosen' : ''), label);
      n.type = 'button';
      n.style.left = box.cx + 'px';
      n.style.top = (innerHeight - box.cy) + 'px';
      n.style.width = Math.max(36, box.w) + 'px';
      n.style.height = Math.max(24, box.h) + 'px';
      n.onpointerdown = e => this.dragRpgHandle(e, id, n);
      this.workbench.append(n);
    }
  }

  private dragRpgHandle(e: PointerEvent, id: string, node: HTMLElement): void {
    e.preventDefault(); e.stopPropagation();
    this.selected = id;
    this.checkpoint();
    const startX = e.clientX, startY = e.clientY;
    const layout = clone(this.currentRpg());
    const isCmd = id.startsWith('command:');
    const cmd = isCmd ? layout.commands.find(x => 'command:' + x.id === id) : null;
    const mod = isCmd ? null : layout.modules[id];
    const adjusted = this.state.scheme === 'Custom' && id === 'learnButton' && mod && !mod.dx && !mod.dy;
    const origX = adjusted ? learnDefaultOffset(innerWidth, innerHeight, mod.s) : isCmd ? (cmd?.x ?? .5) : (mod?.dx ?? 0);
    const origY = isCmd ? (cmd?.y ?? .5) : (mod?.dy ?? 0);
    const origLeft = parseFloat(node.style.left) || 0;
    const origTop = parseFloat(node.style.top) || 0;
    let moved = false;

    const move = (m: PointerEvent) => {
      const dx = m.clientX - startX, dy = m.clientY - startY;
      if (Math.hypot(dx, dy) > 4) moved = true;
      if (!moved) return;
      node.style.left = (origLeft + dx) + 'px';
      node.style.top = (origTop + dy) + 'px';
      if (isCmd && cmd) {
        cmd.x = clamp(this.snapDelta(origX + dx / Math.max(1, innerWidth)), .03, .97);
        cmd.y = clamp(this.snapDelta(origY - dy / Math.max(1, innerHeight)), .04, .96);
      } else if (mod) {
        mod.dx = clamp(this.snapDelta(origX + dx / Math.max(1, innerWidth)), -.85, .85);
        mod.dy = clamp(this.snapDelta(origY - dy / Math.max(1, innerHeight)), -.85, .85);
      }
      this.setCurrentRpg(layout);
      this.publish();
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      this.renderRpgHandles();
      if (!moved) this.rpgProperties();
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up, { once: true });
  }

  private rpgModuleList(): void {
    this.sheet.replaceChildren(); this.sheet.hidden = false;
    const custom = this.state.scheme === 'Custom';
    const h = el('header'); h.append(el('strong', '', custom ? 'LOL 模块管理' : 'RPG 模块管理'), button('×', () => { this.sheet.hidden = true; })); this.sheet.append(h);
    const body = el('div', 'kxxy-setting-body');
    const layout = this.currentRpg();
    for (const id of RPG_MODULE_IDS) {
      if (custom && ['stop', 'hold', 'itemSkills', 'passiveBar'].includes(id)) continue;
      if (!custom && ['skillG', 'skillC', 'skillF', 'skillD'].includes(id)) continue;
      const m = layout.modules[id]; if (!m) continue;
      const locked = custom && (LOL_PERMANENT_MODULES as readonly string[]).includes(id);
      const row = el('div', 'kxxy-layout-row');
      row.append(el('span', '', this.moduleName(id) + (locked ? '（常驻）' : '')));
      row.append(button('编辑', () => { this.selected = id; this.renderRpgHandles(); this.rpgProperties(); }));
      if (!locked) {
        row.append(button(m.v ? '隐藏' : '显示', () => {
          this.checkpoint();
          const next = clone(this.currentRpg());
          if (next.modules[id]) next.modules[id].v = !m.v;
          this.setCurrentRpg(next); this.publish(); this.renderRpgHandles(); this.rpgModuleList();
        }));
      }
      body.append(row);
    }
    this.sheet.append(body);
  }

  private rpgProperties(): void {
    if (!this.selected) return this.rpgModuleList();
    const layout = clone(this.currentRpg());
    const custom = this.state.scheme === 'Custom';
    this.sheet.replaceChildren(); this.sheet.hidden = false;
    const isCmd = this.selected.startsWith('command:');
    const title = isCmd ? '自定义指令属性' : (this.moduleName(this.selected) + ' · 属性');
    const h = el('header'); h.append(el('strong', '', title), button('×', () => { this.sheet.hidden = true; })); this.sheet.append(h);
    const body = el('div', 'kxxy-setting-body');

    const commit = () => { this.setCurrentRpg(layout); this.publish(); this.renderRpgHandles(); };

    if (!isCmd && layout.modules[this.selected]) {
      const id = this.selected;
      const module = layout.modules[id];
      const permanent = custom && (LOL_PERMANENT_MODULES as readonly string[]).includes(id);
      this.range(body, '整体缩放', module.s, .65, 1.45, .01, v => { module.s = v; commit(); }, '×');
      this.range(body, '宽度比例', module.w ?? 1, .5, 2, .01, v => { module.w = v; commit(); }, '×');
      this.range(body, '高度比例', module.h ?? 1, .5, 2, .01, v => { module.h = v; commit(); }, '×');
      this.range(body, '不透明度', module.a, .25, 1, .01, v => { module.a = v; commit(); });
      if (!permanent) this.toggle(body, '显示此模块', module.v, v => { module.v = v; commit(); });
      else body.append(el('p', '', 'LOL 模式下此常驻模块保持显示，不可隐藏。'));
      if (id === 'learnButton' || id === 'learnBar') {
        const learning = layout.learning ?? (layout.learning = { pageSize: 4, direction: 0, spacing: .12, autoOpen: true });
        this.toggle(body, '获得技能点自动弹出学习条', learning.autoOpen, v => { learning.autoOpen = v; commit(); });
        body.append(button('展开学习条完整设置', () => this.openLearningSheet()));
      }
      const nudgeRow = el('div', 'kxxy-setting-row', '位置微调');
      const nudgeBtns = el('div', 'kxxy-chip-group');
      for (const [lbl, ndx, ndy] of [['←', -.005, 0], ['↑', 0, .005], ['↓', 0, -.005], ['→', .005, 0]] as const) {
        nudgeBtns.append(button(lbl, () => {
          this.checkpoint();
          const adjusted = custom && id === 'learnButton' && !module.dx && !module.dy;
          const dx = adjusted ? learnDefaultOffset(innerWidth, innerHeight, module.s) : module.dx;
          module.dx = clamp(dx + ndx, -.85, .85);
          module.dy = clamp(module.dy + ndy, -.85, .85);
          commit();
        }, 'kxxy-chip'));
      }
      nudgeRow.append(nudgeBtns);
      body.append(nudgeRow);
      if (id === 'targetLock') {
        body.append(button('🎨 自定义血条颜色 · 实时预览', () => this.healthBarSheet()));
      }
      const foot = el('footer');
      foot.append(button('重置此模块', () => {
        this.checkpoint();
        layout.modules[id] = defaultModule();
        commit(); this.rpgProperties();
      }), button('完成', () => { this.sheet.hidden = true; }, 'primary'));
      this.sheet.append(body, foot);
      return;
    }

    const c = layout.commands.find(x => 'command:' + x.id === this.selected);
    if (c) {
      this.text(body, '按钮名称', c.l, v => { c.l = v || '指令'; commit(); });
      this.text(body, '发送指令 / 键盘码', c.c, v => { c.c = v; commit(); });
      const quick = el('div', 'kxxy-chip-group');
      for (const preset of [...DEFAULT_RPG_COMMANDS.split(','), '__ESC__', '__KEY__:F1']) {
        quick.append(button(preset === '__ESC__' ? 'ESC' : preset === '__KEY__:F1' ? 'F1' : preset, () => {
          c.c = preset; c.l = preset === '__ESC__' ? 'ESC' : preset === '__KEY__:F1' ? 'F1' : preset;
          commit(); this.rpgProperties();
        }, 'kxxy-chip'));
      }
      body.append(quick);
      body.append(button('⌨ 选择完整键盘按键（F1-F8 / 小键盘 / A-Z）', () => this.openRpgKeyPicker(c.id)));
      this.range(body, '缩放', c.s, .65, 1.45, .01, v => { c.s = v; commit(); }, '×');
      this.range(body, '透明度', c.a, .25, 1, .01, v => { c.a = v; commit(); });
      this.toggle(body, '显示', c.v, v => { c.v = v; commit(); });
      const foot = el('footer');
      foot.append(button('删除指令', () => this.deleteSelected()), button('完成', () => { this.sheet.hidden = true; }, 'primary'));
      this.sheet.append(body, foot);
      return;
    }
    this.sheet.append(body);
  }

  /** RpgLayoutEditorView.openKeyPickerDialog: add or rebind a keyboard button (__KEY__:...). */
  private openRpgKeyPicker(existingId?: string): void {
    const layout = clone(this.currentRpg());
    const existing = existingId ? layout.commands.find(x => x.id === existingId) : null;
    let pickedCode = existing?.c.startsWith('__KEY__:') ? existing.c.slice(8) : 'F1';
    let pickedLabel = existing?.l || (pickedCode === 'ESCAPE' ? 'ESC' : pickedCode);
    this.sheet.replaceChildren(); this.sheet.hidden = false;
    const h = el('header');
    h.append(el('strong', '', existing ? '更换键盘按键' : '添加自定义键盘按钮'), button('×', () => { this.sheet.hidden = true; }));
    this.sheet.append(h);
    const body = el('div', 'kxxy-setting-body');
    const nameRow = el('label', 'kxxy-setting-row', '按钮显示文字');
    const nameInput = el('input'); nameInput.type = 'text'; nameInput.value = pickedLabel; nameInput.maxLength = 24;
    nameInput.oninput = () => { pickedLabel = nameInput.value.trim(); };
    nameRow.append(nameInput); body.append(nameRow);
    const currentBadge = el('p', '', '当前按键：' + pickedCode);
    body.append(currentBadge);
    for (const [groupName, items] of RPG_KEY_GROUPS) {
      const block = el('div', 'kxxy-setting-block');
      block.append(el('span', 'kxxy-sub-label', groupName));
      const chips = el('div', 'kxxy-chip-group');
      for (const [code, disp] of items) {
        const cb = button(disp, () => {
          pickedCode = code; pickedLabel = disp;
          nameInput.value = disp;
          currentBadge.textContent = '当前按键：' + disp + ' (' + code + ')';
          body.querySelectorAll<HTMLElement>('.kxxy-keypick-chip').forEach(n => n.setAttribute('aria-pressed', String(n.dataset.code === code)));
        }, 'kxxy-chip kxxy-keypick-chip');
        cb.dataset.code = code;
        cb.setAttribute('aria-pressed', String(pickedCode === code));
        chips.append(cb);
      }
      block.append(chips);
      body.append(block);
    }
    const foot = el('footer');
    foot.append(button('取消', () => { this.sheet.hidden = true; }), button('确定放置', () => {
      this.checkpoint();
      const next = clone(this.currentRpg());
      const cmd = pickedCode === 'ESCAPE' ? '__ESC__' : '__KEY__:' + pickedCode;
      const lbl = pickedLabel || pickedCode;
      if (existingId) {
        const target = next.commands.find(x => x.id === existingId);
        if (target) { target.l = lbl; target.c = cmd; }
        this.selected = 'command:' + existingId;
      } else {
        const id = 'key_' + uid();
        next.commands.push({ id, l: lbl, c: cmd, x: .50, y: .62, s: 1, a: 1, v: true });
        this.selected = 'command:' + id;
      }
      this.setCurrentRpg(next); this.publish(); this.renderRpgHandles(); this.sheet.hidden = true;
    }, 'primary'));
    this.sheet.append(body, foot);
  }

  /** RpgLayoutEditorView.openPresetsDialog: default view zoom, pan speed, zoom cycle stops and camera lock. */
  private openRpgPresetsSheet(): void {
    this.sheet.replaceChildren(); this.sheet.hidden = false;
    const h = el('header'); h.append(el('strong', '', '功能预设与默认视距档位'), button('×', () => { this.sheet.hidden = true; })); this.sheet.append(h);
    const body = el('div', 'kxxy-setting-body');
    this.range(body, '默认视距', this.state.viewZoom, ...ZOOM_RANGE, .05, v => { this.state.viewZoom = v; this.publish(); }, '×');
    this.range(body, '默认滑屏', this.state.panSpeed, ...PAN_RANGE, .05, v => { this.state.panSpeed = v; this.publish(); }, '×');
    const quickRow = el('div', 'kxxy-chip-group');
    quickRow.append(
      button('标准 1.0×', () => { this.state.viewZoom = 1.00; this.state.panSpeed = 1.20; this.publish(); this.openRpgPresetsSheet(); }, 'kxxy-chip'),
      button('广角防守 2.2×', () => { this.state.viewZoom = 2.20; this.state.panSpeed = 1.80; this.publish(); this.openRpgPresetsSheet(); }, 'kxxy-chip'),
    );
    body.append(quickRow);
    const stopsBlock = el('div', 'kxxy-setting-block');
    stopsBlock.append(el('span', 'kxxy-sub-label', '顶栏「视距」快切循环档位（可多选）'));
    const stopsGrid = el('div', 'kxxy-chip-group');
    const curStops = new Set((this.state.rpgZoomPresets?.length ? this.state.rpgZoomPresets : [...DEFAULT_ZOOM_PRESETS]).map(z => z.toFixed(2)));
    for (const stop of ALL_ZOOM_STOPS) {
      const key = stop.toFixed(2);
      const sb = button(key + '×', () => {
        if (curStops.has(key)) { if (curStops.size > 1) curStops.delete(key); }
        else curStops.add(key);
        this.state.rpgZoomPresets = [...curStops].map(Number).sort((a, b) => a - b);
        this.publish(); this.openRpgPresetsSheet();
      }, 'kxxy-chip');
      sb.setAttribute('aria-pressed', String(curStops.has(key)));
      stopsGrid.append(sb);
    }
    stopsBlock.append(stopsGrid);
    body.append(stopsBlock);
    this.toggle(body, '开局默认智能锁定跟随英雄', this.state.rpgDefaultCameraLocked ?? true, v => { this.state.rpgDefaultCameraLocked = v; this.publish(); });
    const foot = el('footer');
    foot.append(button('完成', () => { this.sheet.hidden = true; }, 'primary'));
    this.sheet.append(body, foot);
  }

  /** RpgLayoutEditorView.editLearningSettings: direction, pageSize, spacing and auto-open. */
  private openLearningSheet(): void {
    const layout = clone(this.currentRpg());
    const learning = layout.learning ?? (layout.learning = { pageSize: 4, direction: 0, spacing: .12, autoOpen: true });
    this.sheet.replaceChildren(); this.sheet.hidden = false;
    const h = el('header'); h.append(el('strong', '', '学习条设置'), button('×', () => { this.sheet.hidden = true; })); this.sheet.append(h);
    const body = el('div', 'kxxy-setting-body');
    const commit = () => { this.setCurrentRpg(layout); this.publish(); this.renderRpgHandles(); };
    this.select(body, '展开方向', String(learning.direction), [['0', '向左'], ['1', '向右'], ['2', '向上']], v => { learning.direction = Number(v); commit(); });
    this.select(body, '每行/列技能数', String(learning.pageSize), ['2', '3', '4', '5', '6', '7', '8'].map(n => [n, n + ' 个']), v => { learning.pageSize = Number(v); commit(); });
    this.range(body, '格间距', learning.spacing, 0, .4, .02, v => { learning.spacing = v; commit(); });
    this.toggle(body, '获得技能点自动展开学习条', learning.autoOpen, v => { learning.autoOpen = v; commit(); });
    const foot = el('footer');
    foot.append(button('完成', () => { this.sheet.hidden = true; }, 'primary'));
    this.sheet.append(body, foot);
  }

  /** RpgLayoutEditorView.editUtilityRow: nudge or reset the entire LOL G/C/F/D row together. */
  private openUtilityRowSheet(): void {
    this.sheet.replaceChildren(); this.sheet.hidden = false;
    const h = el('header'); h.append(el('strong', '', 'G / C / F / D 整排调整'), button('×', () => { this.sheet.hidden = true; })); this.sheet.append(h);
    const body = el('div', 'kxxy-setting-body');
    body.append(el('p', '', '移动整排会保留四个按钮之间的相对位置。'));
    const moveRow = el('div', 'kxxy-chip-group');
    const nudgeAll = (dx: number, dy: number) => {
      this.checkpoint();
      const layout = clone(this.currentRpg());
      for (const id of ['skillG', 'skillC', 'skillF', 'skillD']) {
        const m = layout.modules[id];
        if (!m) continue;
        m.dx = clamp(m.dx + dx, -.85, .85);
        m.dy = clamp(m.dy + dy, -.85, .85);
        m.v = true;
      }
      this.setCurrentRpg(layout); this.publish(); this.renderRpgHandles();
    };
    for (const [lbl, dx, dy] of [['← 左移', -.015, 0], ['↑ 上移', 0, .015], ['↓ 下移', 0, -.015], ['→ 右移', .015, 0]] as const) {
      moveRow.append(button(lbl, () => nudgeAll(dx, dy), 'kxxy-chip'));
    }
    body.append(moveRow);
    const scaleRow = el('div', 'kxxy-chip-group');
    for (const sc of [.85, 1.0, 1.15, 1.30]) {
      scaleRow.append(button(`整排 ${sc.toFixed(2)}×`, () => {
        this.checkpoint();
        const layout = clone(this.currentRpg());
        for (const id of ['skillG', 'skillC', 'skillF', 'skillD']) if (layout.modules[id]) layout.modules[id].s = sc;
        this.setCurrentRpg(layout); this.publish(); this.renderRpgHandles();
      }, 'kxxy-chip'));
    }
    body.append(scaleRow);
    body.append(button('恢复四键默认排列', () => {
      this.checkpoint();
      const layout = clone(this.currentRpg());
      for (const id of ['skillG', 'skillC', 'skillF', 'skillD']) layout.modules[id] = defaultModule();
      this.setCurrentRpg(layout); this.publish(); this.renderRpgHandles();
    }));
    const foot = el('footer');
    foot.append(button('完成', () => { this.sheet.hidden = true; }, 'primary'));
    this.sheet.append(body, foot);
  }
}
