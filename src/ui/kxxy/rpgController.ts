// KXXY 0.5.921 (62305762) RPG/LOL touch behaviour, ported from MeleeUIRpg's gesture state
// machine onto the APK's AndroidMatchHost bridge (AGPL-3.0; see android/CONTROLS-SOURCE.md).
// The DOM view (mobile.ts) paints widgets and forwards pointer events here; every simulation
// change goes through the host (orders, casts, items, learning, recall teleport).
import { androidMatch, type RpgSkillInfo, type RpgTarget } from '../androidMatch';
import type { CommandButton } from '../hud';
import type { ControlsState } from './state';

export interface LayoutBox { x: number; y: number; w: number; h: number; cx: number; cy: number; r: number }
export interface RpgGeometry { W: number; H: number; boxes: Record<string, LayoutBox> }
export interface RpgControllerUi {
  toast(text: string): void;
  refresh(): void;
  openRecallMenu(): void;
  closeRecallMenu(): void;
}

const ATTACK_ALL = 0, ATTACK_MINION = 1, ATTACK_GATE = 2;
const PICKUP_RANGE = 950, ATTACK_SEARCH_RANGE = 880, AUTO_CHASE_RADIUS = 900, AUTO_CHASE_LEASH = 900;
const AUTO_CHASE_SECONDS = 6, AUTO_CHASE_RETRY_MS = 800, BUSY_OVERRIDE_MS = 1500;
const REORDER_MIN_MS = 110, REORDER_MAX_MS = 320, REORDER_ANGLE_COS = Math.cos((12 * Math.PI) / 180);
const ORDER_LAG_MS = 300, WALK_REACH = 520, SWIPE_SLOP = 0.024, CARRY_OUT_SLOP = 0.015;
const CANCEL_SCALE = 1.3, PICKUP_SCALE = 1.12;
const SKILL_INFO_HOLD_MS = 450, AUTOCAST_HOLD_MS = 450, CARRY_HOLD_MS = 350, AIM_LOCK_RADIUS = 260;
const RECALL_HOLD_MS = 800, RECALL_SECONDS = 2, RECALL_NEAR = 192;
const LOL_LETTERS = 'QWERGCFD';
const LOL_KEY_CODES = ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyG', 'KeyC', 'KeyF', 'KeyD'] as const;

type GestureKind = 'skill' | 'item' | 'itemSkill' | 'attack' | 'attackMinion' | 'attackGate';
interface AimShape { target: 'none' | 'unit' | 'point'; range: number; area: number }
interface Gesture {
  pointerId: number; kind: GestureKind; slot: number;
  unitId: number | null; ownerId: number | null;
  button: CommandButton | null;
  lol: { unit: number | null; id: string; page: string } | null;
  downX: number; downY: number; curX: number; curY: number; downAt: number;
  dragged: boolean; carrying: boolean; heldIssued: boolean;
  shape: AimShape; validAim: boolean; aimX: number; aimY: number; lockedEnemy: number | null;
}
interface LootGesture { pointerId: number; index: number; downX: number; downY: number; downAt: number; dragged: boolean; item: RpgTarget | null; picker: number | null }
interface LearnGesture { pointerId: number; index: number; downX: number; downY: number; downAt: number; dragged: boolean }
interface StickState { nx: number; ny: number; lastX: number; lastY: number; lastAt: number; busyAt: number; walked: boolean; active: boolean }
interface RecallPending { heroId: number; x: number; y: number; srcX: number; srcY: number; at: number }
interface RecallPref { mode: 'here' | 'chat'; x?: number; y?: number }

const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const plain = (s: string): string => (s ?? '').replace(/[|]c[0-9a-f]{8}|[|]r/gi, '').replace(/[|]n/g, ' ').trim();

export class RpgController {
  private geom: RpgGeometry = { W: 0, H: 0, boxes: {} };
  private action: Gesture | null = null;
  private lootGesture: LootGesture | null = null;
  private learnGesture: LearnGesture | null = null;
  private recallGesture: { pointerId: number; heroId: number | null; downX: number; downY: number; downAt: number; dragged: boolean } | null = null;
  private stick: StickState | null = null;
  private ready = false;

  // Learning bar (MeleeUIRpg.LearningState).
  private learnOpen = false; private learnPending = false; private learnPoints = 0; private learnEligible: string[] = [];
  // Bag / loot / skills / shop view state.
  private viewingWarehouseBag = false;
  lootOpen = false;
  shopId: number | null = null;
  shopSelling = false;
  // Camera.
  private cameraLocked = true;
  private lockedFollowId: number | null = null;
  private groupFollowing = false;
  private followUntil = 0;
  // Attack / auto attack.
  private manualLockedEnemy: number | null = null;
  private autoAttackKind = ATTACK_ALL;
  private autoAttackTarget: number | null = null;
  private lastAttackTarget: number | null = null;
  private autoStopped = false;
  private nextAutoScanAt = 0;
  private attackPending = false; private attackOrderedAt = 0;
  private autoChaseTarget: number | null = null; private autoChaseAnchorSet = false;
  private autoChaseAnchorX = 0; private autoChaseAnchorY = 0; private autoChaseUntil = 0;
  private autoChaseWalking = false; private autoChaseRetryAt = 0; private autoChaseIssuedAt = 0;
  // Recall.
  private recallPending: RecallPending | null = null;
  private recallLastAt = 0;
  // Skill page.
  private skillPage = 0;
  skillPageDirty = true;

  constructor(private state: () => ControlsState, private driver: () => import('../hud').HudDriver | undefined, private ui: RpgControllerUi,
    private settingsChanged: () => void = () => {}) {}

  private get host() { return androidMatch; }
  private get custom(): boolean { return this.state().scheme === 'Custom'; }
  private get H(): number { return this.geom.H; }
  private get unit(): number { return Math.min(this.geom.W || 1, this.geom.H || 1); }
  private box(id: string): LayoutBox | undefined { return this.geom.boxes[id]; }

  // --- settings and small helpers -------------------------------------------------------

  private get autoAttackOn(): boolean { return this.state().rpgAutoAttack !== false; }
  private get autoChaseOn(): boolean { return this.state().rpgAutoChase !== false; }
  private get quickCastOn(): boolean { return this.custom || this.state().rpgQuickCast !== false; }
  private get preciseAttackOn(): boolean { return this.state().rpgPreciseAttack !== false; }
  get rangeIndicatorsOn(): boolean { return this.state().rpgRangeIndicators !== false; }
  get skillsHidden(): boolean { return !this.custom && this.state().rpgSkillsHidden === true; }
  private get followHoldMs(): number { return Math.max(0, this.state().rpgFollowHoldSec ?? 3) * 1000; }

  setGeometry(W: number, H: number, boxes: Record<string, LayoutBox>): void {
    this.geom = { W, H, boxes };
    if (!this.ready) {
      this.ready = true;
      this.cameraLocked = this.state().rpgDefaultCameraLocked !== false;
    }
    this.clampPage();
  }

  /** Convert client (y-down) coordinates to layout y-up. */
  private yUp(y: number): number { return this.H - y; }
  private containsBox(id: string, x: number, y: number): boolean {
    const b = this.box(id); if (!b) return false;
    const uy = this.yUp(y);
    return x >= b.x && x <= b.x + b.w && uy >= b.y && uy <= b.y + b.h;
  }
  private containsCircle(id: string, x: number, y: number, scale = 1): boolean {
    const b = this.box(id); if (!b) return false;
    return Math.hypot(x - b.cx, this.yUp(y) - b.cy) <= b.r * scale;
  }
  private dist(x1: number, y1: number, x2: number, y2: number): number { return Math.hypot(x1 - x2, y1 - y2); }

  // --- selection / identity -------------------------------------------------------------

  get heroId(): number | null { return this.host?.rpgHeroId?.() ?? null; }
  get warehouseId(): number | null { return this.host?.rpgWarehouseId?.() ?? null; }
  private selectionId(): number | null {
    const d = this.driver(); if (!d) return null;
    const id = d.selectionId ? d.selectionId() : d.selection()?.id ?? null;
    return id ?? null;
  }
  /** MeleeUIRpg.controlledUnit(): selected own hero / own warehouse, else the local hero. */
  controlledId(): number | null {
    const hero = this.heroId; if (hero === null) return null;
    const sel = this.selectionId();
    if (sel !== null && sel !== hero) {
      const t = this.host?.rpgUnit?.(sel);
      if (t && t.own && !t.hero && !t.building && t.warehouse) return t.id;
    }
    return hero;
  }
  private controlledHero(): number | null {
    const hero = this.heroId; if (hero === null) return null;
    return this.controlledId() === hero ? hero : null;
  }
  /** The controlled hero id if a hero is currently controlled (stop/hold buttons). */
  controlledHeroUnit(): number | null { return this.controlledHero(); }
  inventoryOwnerId(): number | null {
    if (this.custom && !this.viewingWarehouseBag) return this.controlledId();
    if (this.viewingWarehouseBag) { const wh = this.warehouseId; if (wh !== null) return wh; }
    return this.heroId ?? this.controlledId();
  }
  get viewingWarehouse(): boolean { return this.viewingWarehouseBag; }
  /** MeleeUIRpg.hidesConsole(): whether the RPG overlay replaces the classic HUD. */
  hidesConsole(): boolean {
    if (this.custom) return true;
    const sel = this.selectionId();
    if (sel === null) return true;
    const t = this.host?.rpgUnit?.(sel);
    if (!t) return false;
    return (t.own && (t.hero || t.warehouse)) || t.shop;
  }
  private isChatEntryOpen(): boolean {
    if (typeof document === 'undefined') return false;
    const ae = document.activeElement as HTMLElement | null;
    if (!ae) return false;
    const tag = ae.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || ae.isContentEditable === true;
  }
  private busyCasting(heroId: number): boolean {
    const c = this.host?.rpgCombat?.(heroId);
    return !!c && (c.order === 'cast' || c.swingLeft >= 0);
  }
  private swingBusy(heroId: number): boolean {
    const c = this.host?.rpgCombat?.(heroId);
    return !!c && (c.order === 'cast' || c.swingLeft >= 0 || c.cooldownLeft > 0.001);
  }

  // --- skill buttons ---------------------------------------------------------------------

  get slotCount(): number { return this.custom ? 8 : 7; }
  pageCount(): number { return Math.max(1, Math.ceil(this.skillButtons().length / this.slotCount)); }
  private clampPage(): void {
    this.skillPage = Math.min(this.skillPage, Math.max(0, this.pageCount() - 1));
    if (this.skillPage < 0) this.skillPage = 0;
  }
  get page(): number { return this.skillPage; }
  /** Visible active skill/command buttons in the order they fill the bar. */
  skillButtons(): CommandButton[] {
    const d = this.driver(); if (!d) return [];
    const hero = this.controlledHero();
    if (hero === null) return [];
    const card = d.commandCard();
    const abilities = card.filter((c) => !!c.abilityCode && !c.passive && c.castTarget !== 'passive');
    const others = card.filter((c) => !c.abilityCode && !['move', 'stop', 'hold', 'attack', 'patrol', 'learnpage', 'cancel', 'build'].includes(c.id) && !c.id.startsWith('learn:'));
    const seen = new Set<string>();
    return [...abilities, ...others].filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
  }
  /** MeleeUIRpg.resolveSkillButton: RPG pages through combat skills, LOL reads the fixed grid cell. */
  skillButton(slot: number): CommandButton | undefined {
    if (slot < 0 || slot >= this.slotCount) return undefined;
    if (this.custom) {
      if (this.controlledHero() === null) return undefined;
      const row = slot < 4 ? 2 : 1, col = slot % 4;
      return this.driver()?.commandCard().find((c) => c.row === row && c.col === col);
    }
    const list = this.skillButtons();
    return list[this.skillPage * this.slotCount + slot];
  }
  /** KXXY LolCommandGrid / MeleeUIInput.pressLolCell: resolve the key against the live card
   *  cell after preparing the controlled hero. Empty cells are still consumed so they cannot
   *  fall through to a map-defined legacy hotkey. */
  pressLolKey(code: string): boolean {
    if (!this.custom) return false;
    const slot = (LOL_KEY_CODES as readonly string[]).indexOf(code);
    if (slot < 0) return false;
    if (!this.host?.rpgPrepareLol?.()) return true;
    this.host.rpgCancelArmed?.();
    const button = this.skillButton(slot);
    if (button && !button.disabled && !button.passive && !button.noMana && (button.cooldownLeft ?? 0) <= 0) {
      this.driver()?.runCommand(button.id);
    }
    return true;
  }
  lolLetter(slot: number): string { return LOL_LETTERS[Math.max(0, Math.min(7, slot))] ?? ''; }

  nextPage(): void {
    if (this.custom) { this.ui.toast('LOL 八键常驻：G C F D / Q W E R'); return; }
    const count = this.pageCount();
    const subMenu = this.driver()?.cardPage() !== 'root';
    if (subMenu && this.skillPage + 1 >= count) {
      this.host?.rpgRootCard?.();
      this.skillPage = 0;
      this.ui.toast('返回主技能栏');
    } else {
      this.skillPage = (this.skillPage + 1) % count;
      this.ui.toast(`技能栏：第 ${this.skillPage + 1} 页`);
    }
    this.skillPageDirty = true; this.ui.refresh();
  }

  private skillShape(slot: number): AimShape {
    const b = this.skillButton(slot);
    if (!b || !b.abilityCode) return { target: 'none', range: 0, area: 0 };
    const target = b.castTarget === 'unit' || b.castTarget === 'point' ? b.castTarget : 'none';
    return { target, range: b.castRange ?? 0, area: b.castArea ?? 0 };
  }
  private itemShape(ownerId: number | null, slot: number): AimShape {
    if (ownerId === null) return { target: 'none', range: 0, area: 0 };
    const info = this.host?.rpgItemInfo?.(ownerId, slot);
    return info ? { target: info.target, range: info.range, area: info.area } : { target: 'none', range: 0, area: 0 };
  }

  // --- learning --------------------------------------------------------------------------

  allSkills(): RpgSkillInfo[] { return this.host?.rpgSkills?.() ?? []; }
  combatSkills(): RpgSkillInfo[] { return this.allSkills().filter((s) => !s.passive); }
  learningIndexForSlot(slot: number): number {
    if (this.custom || this.controlledHero() === null) return -1;
    const skills = this.combatSkills();
    const index = this.skillPage * this.slotCount + slot;
    if (index < 0 || index >= skills.length) return -1;
    const id = skills[index].abilityId;
    return this.allSkills().findIndex((s) => s.abilityId === id);
  }
  private canLearnIndex(index: number): boolean {
    const sk = this.allSkills()[index];
    return !!sk && sk.canLearn;
  }
  canLearnSlot(slot: number): boolean { return this.canLearnIndex(this.learningIndexForSlot(slot)); }
  learnSlot(slot: number): void {
    const index = this.learningIndexForSlot(slot);
    if (index < 0) return;
    this.learnHeroSkill(index);
  }
  learnHeroSkill(index: number, skill?: RpgSkillInfo): void {
    const sk = skill ?? this.allSkills()[index];
    if (!sk || !sk.canLearn) { this.ui.toast('当前无法升级此技能'); return; }
    if (this.host?.rpgLearn?.(sk.abilityId)) {
      this.ui.toast(`${sk.name} 升至 ${Math.min(sk.maxLevel, sk.level + 1)} 级`);
      this.ui.refresh();
    }
  }
  private busyWithPointer(): boolean {
    // MeleeUIRpg.LearningState.update: busy means a skill/attack gesture or a learning press.
    return !!this.action || !!this.learnGesture;
  }
  private learnOwner: number | null = null;
  private updateLearningState(): void {
    const owner = this.controlledHero();
    if (owner !== this.learnOwner) { this.learnOwner = owner; this.skillPage = 0; this.skillPageDirty = true; }
    const skills = owner === null ? [] : this.allSkills();
    const points = this.host?.rpgSkillPoints?.() ?? 0;
    const eligible = skills.filter((s) => s.canLearn).map((s) => s.abilityId);
    const layout = this.custom ? this.state().customRpgLayout ?? this.state().rpgLayout : this.state().rpgLayout;
    const autoOpen = layout?.learning?.autoOpen !== false;
    const grew = points > this.learnPoints || eligible.some((id) => !this.learnEligible.includes(id));
    if (autoOpen && eligible.length > 0 && grew) this.learnPending = true;
    if (!autoOpen || eligible.length === 0) this.learnPending = false;
    if (points <= 0 && this.learnPoints > 0) { this.learnOpen = false; this.learnPending = false; }
    this.learnPoints = points;
    this.learnEligible = eligible;
    if (this.learnPending && !this.busyWithPointer()) { this.learnOpen = true; this.learnPending = false; this.ui.refresh(); }
  }
  get learningOpen(): boolean { return this.learnOpen; }
  toggleLearn(): void {
    this.learnOpen = !this.learnOpen;
    if (!this.learnOpen) this.learnPending = false;
    this.ui.refresh();
  }
  beginLearnCell(index: number, pointerId: number, x: number, y: number): void {
    const sk = this.allSkills()[index]; if (!sk) return;
    this.learnGesture = { pointerId, index, downX: x, downY: y, downAt: nowMs(), dragged: false };
  }
  moveLearn(pointerId: number, x: number, y: number): void {
    const g = this.learnGesture; if (!g || g.pointerId !== pointerId) return;
    if (this.dist(x, y, g.downX, g.downY) > this.unit * SWIPE_SLOP) g.dragged = true;
  }
  endLearnCell(pointerId: number, cancel: boolean, x: number, y: number): void {
    const g = this.learnGesture; if (!g || g.pointerId !== pointerId) return;
    this.learnGesture = null;
    const held = nowMs() - g.downAt;
    const moved = g.dragged || this.dist(x, y, g.downX, g.downY) > this.unit * SWIPE_SLOP;
    if (cancel || moved) return;
    const sk = this.allSkills()[g.index]; if (!sk) return;
    if (held >= SKILL_INFO_HOLD_MS) { this.showSkillInfo(sk); return; }
    this.learnHeroSkill(g.index, sk);
  }
  private showSkillInfo(sk: RpgSkillInfo): void {
    this.ui.toast([plain(sk.name), plain(sk.desc || sk.tip)].filter(Boolean).join('\n'));
  }

  // --- item / loot helpers ---------------------------------------------------------------

  inventory(unitId: number | null) {
    if (unitId === null) return [];
    return this.host?.rpgInventory?.(unitId) ?? [];
  }
  private showItemInfo(ownerId: number | null, slot: number): void {
    const it = this.inventory(ownerId)[slot]; if (!it) return;
    this.ui.toast([plain(it.name), plain(it.desc)].filter(Boolean).join('\n'));
  }
  private showGroundItemInfo(item: RpgTarget): void {
    this.ui.toast([plain(item.name), plain(item.desc || '')].filter(Boolean).join('\n'));
  }

  private findItemTarget(radius: number): RpgTarget | null {
    return this.host?.rpgNearby?.('item', radius)?.[0] ?? null;
  }
  lootItems(): RpgTarget[] { return this.host?.rpgNearby?.('item', PICKUP_RANGE) ?? []; }

  beginLoot(index: number, pointerId: number, x: number, y: number): void {
    if (this.lootGesture) return;
    const items = this.lootItems();
    const item = index < 0 ? (items[0] ?? null) : (items[index] ?? null);
    this.lootGesture = { pointerId, index, downX: x, downY: y, downAt: nowMs(), dragged: false, item, picker: this.controlledId() };
  }
  moveLoot(pointerId: number, x: number, y: number): void {
    const g = this.lootGesture; if (!g || g.pointerId !== pointerId) return;
    if (this.dist(x, y, g.downX, g.downY) > this.unit * SWIPE_SLOP) g.dragged = true;
  }
  endLoot(pointerId: number, cancel: boolean, x: number, y: number): void {
    const g = this.lootGesture; if (!g || g.pointerId !== pointerId) return;
    this.lootGesture = null;
    const held = nowMs() - g.downAt;
    const dragged = g.dragged || this.dist(x, y, g.downX, g.downY) > this.unit * SWIPE_SLOP;
    if (cancel || dragged) return;
    if (held >= SKILL_INFO_HOLD_MS) { if (g.item) this.showGroundItemInfo(g.item); return; }
    const inside = g.index === -1 ? this.containsCircle('pickupBtn', x, y, PICKUP_SCALE) : this.containsBox('lootRowRects' + g.index, x, y);
    if (!inside) return;
    if (!g.item) { this.ui.toast('周围没有可拾取的地面物品'); return; }
    const picker = g.picker;
    if (picker === null) { this.ui.toast('背包已满或无法拾取'); return; }
    const ok = this.host?.rpgPickup?.(picker, g.item.id) ?? false;
    this.ui.toast(ok ? '拾取：' + plain(g.item.name) : '背包已满或无法拾取');
  }
  pickupWithWarehouse(): void {
    const wh = this.warehouseId;
    if (wh === null) { this.ui.toast('未找到仓库助手'); return; }
    const item = this.findItemTarget(PICKUP_RANGE);
    if (!item) { this.ui.toast('周围没有可拾取的地面物品'); return; }
    const ok = this.host?.rpgPickup?.(wh, item.id) ?? false;
    this.ui.toast(ok ? '已派仓库拾取：' + plain(item.name) : '背包已满或无法拾取');
  }
  /** Tap on a floating pickup marker over a ground item (MeleeUIRpg.tapWorldPickupMarker). */
  clickGroundItem(itemId: number): boolean {
    const item = this.lootItems().find((t) => t.id === itemId);
    if (!item) { this.ui.toast('周围没有可拾取的地面物品'); return false; }
    const picker = this.controlledId();
    if (picker === null) { this.ui.toast('背包已满或无法拾取'); return false; }
    const ok = this.host?.rpgPickup?.(picker, item.id) ?? false;
    this.ui.toast(ok ? '拾取：' + plain(item.name) : '背包已满或无法拾取');
    return ok;
  }
  toggleLootDrawer(): void { this.lootOpen = !this.lootOpen; this.ui.refresh(); }

  // --- bag / units / transfer ------------------------------------------------------------

  toggleBag(): void {
    if (this.custom) return;
    const wh = this.warehouseId;
    if (wh === null) { this.viewingWarehouseBag = false; this.ui.toast('未找到仓库单位'); this.ui.refresh(); return; }
    this.viewingWarehouseBag = !this.viewingWarehouseBag;
    this.ui.toast(this.viewingWarehouseBag ? '物品栏：仓库包' : '物品栏：英雄包');
    this.ui.refresh();
  }
  selectHero(center = true): void {
    const hero = this.heroId;
    if (hero === null) { this.ui.toast('未找到己方英雄'); return; }
    this.host?.rpgSelect?.(hero, center);
    this.viewingWarehouseBag = false;
    this.followUntil = nowMs() + this.followHoldMs;
    this.ui.refresh();
  }
  selectWarehouse(center = true): void {
    const wh = this.warehouseId;
    if (wh === null) { this.ui.toast('当前地图未检测到仓库单位'); return; }
    this.host?.rpgSelect?.(wh, center);
    this.viewingWarehouseBag = true;
    this.followUntil = nowMs() + this.followHoldMs;
    this.ui.refresh();
  }
  transferItems(): void {
    const hero = this.heroId, wh = this.warehouseId;
    if (hero === null || wh === null) { this.ui.toast('需要同时拥有英雄和仓库'); return; }
    const from = this.viewingWarehouseBag ? wh : hero, to = this.viewingWarehouseBag ? hero : wh;
    const inv = this.inventory(from);
    const slot = inv.findIndex((it) => !!it && !it.disabled);
    if (slot < 0) { this.ui.toast('背包为空'); return; }
    const ok = this.host?.rpgGive?.(from, slot, to) ?? false;
    this.ui.toast(ok ? (this.viewingWarehouseBag ? '物品已转移给主英雄' : '物品已转移给仓库助手') : '物品转移失败');
    this.ui.refresh();
  }
  toggleCameraLock(): void {
    this.cameraLocked = !this.cameraLocked;
    if (!this.cameraLocked) {
      this.host?.rpgCameraLock?.(null);
      this.lockedFollowId = null;
    } else {
      this.lockedFollowId = null;
    }
    this.ui.toast(this.cameraLocked ? '镜头锁定：智能跟随' : '镜头：自由视角');
  }
  get cameraLockOn(): boolean { return this.cameraLocked; }

  interactNpc(): void {
    const t = this.host?.rpgNearby?.('interact', 1000)?.[0];
    if (!t) { this.ui.toast('附近没有可交互单位'); return; }
    const unit = this.controlledId() ?? this.heroId;
    if (unit === null) return;
    const res = this.host?.rpgInteract?.(unit, t.id) ?? { kind: 'shop' as const, ok: false };
    if (res.kind === 'gate') {
      this.shopId = null;
      if (res.ok) this.ui.toast('前往传送门'); else this.ui.toast('附近没有可交互单位');
    } else {
      this.lootOpen = false;
      this.shopId = res.ok ? t.id : null;
      this.shopSelling = false;
      this.ui.refresh();
    }
  }
  openShop(id: number): void {
    const unit = this.controlledId() ?? this.heroId;
    if (unit !== null) this.host?.rpgInteract?.(unit, id);
    this.lootOpen = false;
    this.shopId = id;
    this.ui.refresh();
  }
  closeShop(): void {
    if (this.shopId === null) return;
    this.shopId = null;
    this.shopSelling = false;
    const hero = this.heroId;
    if (hero !== null) this.host?.rpgSelect?.(hero, false);
    this.ui.refresh();
  }
  sellItemToShop(slot: number): boolean {
    if (this.shopId === null) return false;
    const owner = this.inventoryOwnerId();
    if (owner === null) return false;
    const ok = this.host?.rpgPawn?.(owner, slot, this.shopId) ?? this.host?.rpgGive?.(owner, slot, this.shopId) ?? false;
    this.ui.toast(ok ? '已出售物品' : '该商店无法回收此物品');
    this.ui.refresh();
    return ok;
  }

  cycleZoom(): void {
    const presets = (this.state() as unknown as { rpgZoomPresets?: number[] }).rpgZoomPresets;
    if (!presets || !presets.length) return;
    const st = this.state(); const cur = st.viewZoom;
    let next = presets[0];
    for (const p of presets) if (p > cur + 0.03) { next = p; break; }
    st.viewZoom = next;
    androidMatch?.zoom(next);
    this.settingsChanged();
    this.ui.toast(`视距 ${next.toFixed(2)}x`);
  }

  // --- recall ----------------------------------------------------------------------------

  private recallKey(): string { return 'kxxy-recall:' + (this.host?.rpgMapKey?.() ?? 'map'); }
  private readRecallPref(): RecallPref | null {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(this.recallKey());
      if (!raw) return null;
      const v = JSON.parse(raw) as RecallPref;
      return v && (v.mode === 'here' || v.mode === 'chat') ? v : null;
    } catch { return null; }
  }
  private writeRecallPref(pref: RecallPref | null): void {
    try {
      if (typeof localStorage === 'undefined') return;
      if (!pref) localStorage.removeItem(this.recallKey());
      else localStorage.setItem(this.recallKey(), JSON.stringify(pref));
    } catch { /* storage unavailable */ }
  }
  recallPrefMode(): 'here' | 'auto' | 'chat' { return this.readRecallPref()?.mode ?? 'auto'; }
  beginRecall(pointerId: number, x: number, y: number): void {
    if (this.recallGesture) return;
    this.recallGesture = { pointerId, heroId: this.controlledId(), downX: x, downY: y, downAt: nowMs(), dragged: false };
  }
  moveRecall(pointerId: number, x: number, y: number): void {
    const g = this.recallGesture; if (!g || g.pointerId !== pointerId) return;
    if (this.dist(x, y, g.downX, g.downY) > this.unit * SWIPE_SLOP) g.dragged = true;
  }
  endRecall(pointerId: number, cancel: boolean, x: number, y: number): void {
    const g = this.recallGesture; if (!g || g.pointerId !== pointerId) return;
    this.recallGesture = null;
    const held = nowMs() - g.downAt;
    if (cancel || g.dragged) return;
    if (this.controlledId() !== g.heroId) return;
    if (!this.containsBox('recallRect', x, y)) return;
    if (held >= RECALL_HOLD_MS) this.recallSettings();
    else this.recallHero();
  }
  private recallSettings(): void {
    const hero = this.heroId;
    if (hero === null || this.host?.rpgMode?.()?.replay) { this.ui.toast('请选择存活且可操作的己方英雄'); return; }
    if (this.host?.rpgUnit?.(hero)?.dead) { this.ui.toast('请选择存活且可操作的己方英雄'); return; }
    this.ui.openRecallMenu();
  }
  setRecallMode(mode: 'here' | 'auto' | 'chat'): void {
    this.ui.closeRecallMenu();
    if (mode === 'here') {
      const c = this.host?.rpgCombat?.(this.heroId ?? -1);
      if (!c || c.dead) { this.ui.toast('请选择存活且可操作的己方英雄'); return; }
      this.writeRecallPref({ mode: 'here', x: c.x, y: c.y });
      this.ui.toast('已保存此地图回城点');
    } else if (mode === 'chat') {
      this.writeRecallPref({ mode: 'chat' });
      this.ui.toast('回城改用地图 hg 指令');
    } else {
      this.writeRecallPref(null);
      this.ui.toast('已恢复自动识别主基地');
    }
  }
  private recallHero(): void {
    const now = nowMs();
    if (now - this.recallLastAt < 400 || this.recallPending) return;
    const hero = this.controlledHero();
    const mode = this.host?.rpgMode?.() ?? { multiplayer: false, singlePlayer: true, replay: false };
    if (mode.replay) return;
    if (hero === null) { this.ui.toast('请选择存活且可操作的己方英雄'); return; }
    const u = this.host?.rpgUnit?.(hero);
    if (!u || u.dead) { this.ui.toast('请选择存活且可操作的己方英雄'); return; }
    const pref = this.readRecallPref();
    if (mode.multiplayer || pref?.mode === 'chat') {
      this.driver()?.sendChat('hg', { scope: 'all' });
      this.ui.toast('已发送 hg，回城效果遵循地图规则');
      this.recallLastAt = now;
      return;
    }
    if (!mode.singlePlayer) { this.ui.toast('当前游戏请使用地图 hg 回城指令'); return; }
    const auto = this.host?.rpgRecallPoint?.(hero) ?? null;
    const point = pref?.mode === 'here' && Number.isFinite(pref.x) && Number.isFinite(pref.y)
      ? { x: pref.x!, y: pref.y! } : auto;
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      this.ui.toast('未找到有效基地，长按回城设置当前位置'); return;
    }
    if (this.dist(u.wx, u.wy, point.x, point.y) < RECALL_NEAR) { this.ui.toast('已在回城点附近'); return; }
    this.action = null; this.stick = null;
    this.autoStopped = true;
    this.recallPending = { heroId: hero, x: point.x, y: point.y, srcX: u.wx, srcY: u.wy, at: now + RECALL_SECONDS * 1000 };
    this.recallLastAt = now;
    this.ui.toast('正在回城…');
  }
  private updateRecall(now: number): void {
    const p = this.recallPending; if (!p) return;
    const u = this.host?.rpgUnit?.(p.heroId);
    if (!u || u.dead) { this.recallPending = null; return; }
    if (now < p.at) return;
    this.recallPending = null;
    const ok = this.host?.rpgRecallTeleport?.(p.heroId, p.x, p.y) ?? false;
    if (!ok) { this.ui.toast('回城点不可通行或英雄暂时无法传送，请长按重新设置'); return; }
    this.autoStopped = true;
    this.cameraLocked = true; this.lockedFollowId = null;
    this.followUntil = now + this.followHoldMs;
    this.ui.toast('已回城');
    this.ui.refresh();
  }

  // --- gestures: begin / move / end -------------------------------------------------------

  gestureActive(): boolean { return !!this.action; }
  beginSkill(slot: number, pointerId: number, x: number, y: number): void {
    if (this.action) return;
    const caster = this.controlledHero(); if (caster === null) return;
    if (this.custom) this.host?.rpgPrepareLol?.();
    const button = this.skillButton(slot) ?? null;
    if (!button && this.custom) return;
    if (!this.custom) {
      if (!button && !this.skillButton(slot)) return;
    }
    this.action = {
      pointerId, kind: 'skill', slot,
      unitId: caster, ownerId: caster, button,
      lol: this.custom ? { unit: caster, id: button?.id ?? '', page: this.driver()?.cardPage() ?? 'root' } : null,
      downX: x, downY: y, curX: x, curY: y, downAt: nowMs(),
      dragged: false, carrying: false, heldIssued: false,
      shape: this.skillShape(slot), validAim: false, aimX: 0, aimY: 0, lockedEnemy: null,
    };
  }
  beginItem(slot: number, pointerId: number, x: number, y: number): void {
    if (this.action) return;
    const owner = this.inventoryOwnerId(); if (owner === null) return;
    if (slot < 0 || slot >= 6) return;
    this.action = {
      pointerId, kind: 'item', slot, unitId: owner, ownerId: owner, button: null, lol: null,
      downX: x, downY: y, curX: x, curY: y, downAt: nowMs(),
      dragged: false, carrying: false, heldIssued: false,
      shape: { target: 'none', range: 0, area: 0 }, validAim: false, aimX: 0, aimY: 0, lockedEnemy: null,
    };
  }
  beginItemSkill(slot: number, pointerId: number, x: number, y: number): void {
    if (this.action) return;
    const owner = this.controlledId(); if (owner === null) return;
    if (this.custom) return;
    this.action = {
      pointerId, kind: 'itemSkill', slot, unitId: owner, ownerId: owner, button: null, lol: null,
      downX: x, downY: y, curX: x, curY: y, downAt: nowMs(),
      dragged: false, carrying: false, heldIssued: false,
      shape: this.itemShape(owner, slot), validAim: false, aimX: 0, aimY: 0, lockedEnemy: null,
    };
  }
  beginAttack(kind: number, pointerId: number, x: number, y: number): void {
    if (this.action) return;
    const caster = this.controlledHero(); if (caster === null) return;
    const k: GestureKind = kind === ATTACK_MINION ? 'attackMinion' : kind === ATTACK_GATE ? 'attackGate' : 'attack';
    const reach = Math.max(ATTACK_SEARCH_RANGE, (this.host?.rpgCombat?.(caster)?.range ?? 0) + 320);
    this.action = {
      pointerId, kind: k, slot: kind, unitId: caster, ownerId: caster, button: null, lol: null,
      downX: x, downY: y, curX: x, curY: y, downAt: nowMs(),
      dragged: false, carrying: false, heldIssued: false,
      shape: { target: 'unit', range: reach, area: 0 }, validAim: false, aimX: 0, aimY: 0, lockedEnemy: null,
    };
  }
  /** MeleeUIRpg.updateHeldAttack: a held attack circle swings after 180 ms without a drag. */
  heldAttack(pointerId: number): boolean {
    const a = this.action;
    if (!a || a.pointerId !== pointerId) return false;
    if (a.kind !== 'attack' && a.kind !== 'attackMinion' && a.kind !== 'attackGate') return false;
    if (a.dragged || a.heldIssued) return false;
    if (a.unitId !== this.controlledHero()) return false;
    const kind = a.kind === 'attackMinion' ? ATTACK_MINION : a.kind === 'attackGate' ? ATTACK_GATE : ATTACK_ALL;
    let ok = false;
    if (kind === ATTACK_ALL) ok = this.issueRpgSwing(ATTACK_ALL, null, false, 0, 0, false);
    else ok = this.attackSpecial(kind === ATTACK_MINION);
    if (ok) a.heldIssued = true;
    return ok;
  }
  moveGesture(pointerId: number, x: number, y: number): boolean {
    const a = this.action; if (!a || a.pointerId !== pointerId) return false;
    a.curX = x; a.curY = y;
    const dist = this.dist(x, y, a.downX, a.downY);
    if (dist > this.unit * SWIPE_SLOP) a.dragged = true;
    if (a.kind === 'item' && !a.carrying && a.ownerId !== null && a.slot >= 0 && a.slot < 6) {
      const outside = dist > this.unit * CARRY_OUT_SLOP && !this.containsBox('itemSlotRects' + a.slot, x, y);
      if (outside || nowMs() - a.downAt >= CARRY_HOLD_MS) {
        a.carrying = true; a.validAim = false; a.lockedEnemy = null;
      }
    }
    if (a.dragged && (a.kind === 'skill' || a.kind === 'itemSkill' || a.kind === 'attack' || a.kind === 'attackMinion' || a.kind === 'attackGate')) {
      this.updateLiveAim(a);
    }
    return true;
  }
  private updateLiveAim(a: Gesture): void {
    const caster = this.heroId;
    if (caster === null) { a.validAim = false; a.lockedEnemy = null; return; }
    const dx = a.curX - a.downX, dy = a.curY - a.downY;
    const len = Math.hypot(dx, dy);
    if (len < 1) { a.validAim = false; a.lockedEnemy = null; return; }
    const maxDrag = Math.max(1, this.unit * 0.22);
    const ratio = clamp(len / maxDrag, 0.12, 1);
    let reach = 950;
    const isAttack = a.kind === 'attack' || a.kind === 'attackMinion' || a.kind === 'attackGate';
    if (isAttack) reach = Math.max(ATTACK_SEARCH_RANGE, (this.host?.rpgCombat?.(caster)?.range ?? 0) + 320);
    else if ((a.kind === 'skill' || a.kind === 'itemSkill') && a.shape.range > 0) reach = a.shape.range;
    const aim = this.host?.rpgAimWorld?.(caster, dx, dy, reach, ratio);
    if (!aim) { a.validAim = false; a.lockedEnemy = null; return; }
    a.aimX = aim.x; a.aimY = aim.y; a.validAim = true;
    let best: RpgTarget | null = null, bestD = AIM_LOCK_RADIUS;
    for (const t of this.host?.rpgNearby?.('enemy', 2400) ?? []) {
      const d = this.dist(t.wx, t.wy, aim.x, aim.y);
      if (d <= bestD) { bestD = d; best = t; }
    }
    a.lockedEnemy = best ? best.id : null;
  }
  cancelGesture(): void {
    this.action = null; this.lootGesture = null; this.learnGesture = null; this.recallGesture = null;
  }
  endGesture(pointerId: number, cancel: boolean, x: number, y: number): void {
    const a = this.action; if (!a || a.pointerId !== pointerId) return;
    a.curX = x; a.curY = y;
    if (a.kind === 'skill' || a.kind === 'itemSkill' || a.kind === 'attack' || a.kind === 'attackMinion' || a.kind === 'attackGate') {
      const movedNow = this.dist(x, y, a.downX, a.downY) > this.unit * SWIPE_SLOP;
      if (movedNow) {
        a.dragged = true;
        if (!cancel) this.updateLiveAim(a);
      }
    }
    a.carrying = a.carrying || this.carryAtRelease(a, cancel);
    this.action = null;
    const held = nowMs() - a.downAt;
    const dragged = a.dragged;
    const overCancel = dragged && this.containsCircle('cancelCircle', x, y, CANCEL_SCALE);
    const validAim = a.validAim, aimX = a.aimX, aimY = a.aimY, locked = a.lockedEnemy;
    if (cancel) { this.ui.refresh(); return; }
    switch (a.kind) {
      case 'skill': this.finishSkill(a, dragged, overCancel, held, validAim, aimX, aimY, locked); break;
      case 'itemSkill': this.finishItemSkill(a, dragged, overCancel, held, validAim, aimX, aimY, locked); break;
      case 'item': this.finishItem(a, dragged, overCancel, x, y); break;
      case 'attack': this.finishAttackAll(a, dragged, overCancel, validAim, aimX, aimY, locked); break;
      case 'attackMinion': case 'attackGate':
        if (!dragged || !overCancel) this.attackSpecial(a.kind === 'attackMinion');
        break;
    }
    this.ui.refresh();
  }
  private carryAtRelease(a: Gesture, cancel: boolean): boolean {
    if (a.kind !== 'item' || a.carrying || cancel || a.ownerId === null || a.slot < 0 || a.slot >= 6) return a.carrying;
    const dist = this.dist(a.curX, a.curY, a.downX, a.downY);
    const outside = dist > this.unit * CARRY_OUT_SLOP && !this.containsBox('itemSlotRects' + a.slot, a.curX, a.curY);
    return nowMs() - a.downAt >= CARRY_HOLD_MS || outside;
  }

  // --- skill resolution ------------------------------------------------------------------

  private finishSkill(a: Gesture, dragged: boolean, overCancel: boolean, held: number, validAim: boolean, aimX: number, aimY: number, locked: number | null): void {
    const caster = this.controlledHero(); if (caster === null) return;
    if (dragged && overCancel) { this.host?.rpgCancelArmed?.(); return; }
    const infoBtn = this.skillButton(a.slot);
    if (!dragged && held >= AUTOCAST_HOLD_MS && infoBtn) {
      // MeleeUIRpg.activeInfo: a hold asks for the skill card first; only a button with no
      // card text at all falls through to the autocast toggle.
      const info = [plain(infoBtn.name), plain(infoBtn.desc || infoBtn.tip || '')].filter(Boolean);
      if (info.length) { this.ui.toast(info.join('\n')); return; }
      if (infoBtn.altId?.startsWith('autocast:') && infoBtn.abilityCode) {
        this.host?.rpgAutocast?.(infoBtn.abilityCode);
        this.ui.toast('切换自动施法');
      }
      return;
    }
    if (this.custom) { this.finishLol(a, dragged, overCancel, validAim, aimX, aimY, locked); return; }
    this.host?.rpgCancelArmed?.();
    const button = this.skillButton(a.slot);
    if (!button || button.passive || button.castTarget === 'passive' || button.disabled) return;
    if (!this.quickCastOn && (!dragged || !validAim)) {
      // Two-click casting (quick cast off): the card click arms the order and leaves it armed.
      if (this.selectionId() !== caster) this.host?.rpgSelect?.(caster);
      if (this.driver()?.cardPage() !== 'root') this.host?.rpgRootCard?.();
      this.driver()?.runCommand(button.id);
      return;
    }
    if (!button.abilityCode) { this.driver()?.runCommand(button.id); return; }
    this.finishTargeting(caster, button.abilityCode, button.castTarget === 'unit' || button.castTarget === 'point' ? button.castTarget : 'none', dragged, validAim, aimX, aimY, locked, '附近无合法目标，已取消施法');
  }
  private finishLol(a: Gesture, dragged: boolean, overCancel: boolean, validAim: boolean, aimX: number, aimY: number, locked: number | null): void {
    if (dragged && overCancel) { this.host?.rpgCancelArmed?.(); return; }
    if (!this.host?.rpgPrepareLol?.()) return;
    const caster = this.controlledHero(); if (caster === null) return;
    const button = this.skillButton(a.slot);
    if (!button) return;
    if (dragged && a.lol && (a.lol.unit !== caster || a.lol.id !== button.id)) {
      this.ui.toast('技能已变化，已取消本次瞄准'); return;
    }
    if (button.disabled || (button.cooldownLeft ?? 0) > 0 || button.noMana) return;
    this.host?.rpgCancelArmed?.();
    const current = this.skillButton(a.slot);
    if (!current || current.disabled) return;
    if (!current.abilityCode) { if (current.castTarget !== 'passive') this.driver()?.runCommand(current.id); return; }
    this.finishTargeting(caster, current.abilityCode, current.castTarget === 'unit' || current.castTarget === 'point' ? current.castTarget : 'none', dragged, validAim, aimX, aimY, locked, '附近无合法目标，已取消施法');
  }
  private pickEnemyForQuick(heroId: number, range: number): number | null {
    if (this.manualLockValid(heroId, range)) return this.manualLockedEnemy;
    return this.host?.rpgNearby?.('enemy', range)?.[0]?.id ?? null;
  }
  /** MeleeUIRpg.finishActiveCommandTargeting + quickCastActiveCommand. */
  private finishTargeting(heroId: number, code: string, targetType: 'none' | 'unit' | 'point', dragged: boolean, validAim: boolean, aimX: number, aimY: number, locked: number | null, failToast: string): boolean {
    const ok = this.castForHero(heroId, code, targetType, dragged, validAim, aimX, aimY, locked);
    if (!ok) {
      this.host?.rpgCancelArmed?.();
      this.ui.toast(failToast);
    } else {
      this.host?.rpgCancelArmed?.();
    }
    return ok;
  }
  private castForHero(heroId: number, code: string, targetType: 'none' | 'unit' | 'point', dragged: boolean, validAim: boolean, aimX: number, aimY: number, locked: number | null): boolean {
    if (this.selectionId() !== heroId) this.host?.rpgSelect?.(heroId);
    const castUnit = (id: number | null): boolean => id !== null && (this.host?.rpgCast?.(code, 'unit', id, 0, 0) ?? false);
    const castPoint = (x: number, y: number): boolean => this.host?.rpgCast?.(code, 'point', 0, x, y) ?? false;
    const quickCast = (): boolean => {
      if (targetType === 'none') return this.host?.rpgCast?.(code, 'none', 0, 0, 0) ?? false;
      const enemy = this.pickEnemyForQuick(heroId, ATTACK_SEARCH_RANGE);
      if (targetType === 'unit') {
        if (enemy !== null && castUnit(enemy)) return true;
        return castUnit(heroId);
      }
      if (enemy !== null) {
        const t = this.host?.rpgUnit?.(enemy);
        if (t && castPoint(t.wx, t.wy)) return true;
      }
      const c = this.host?.rpgCombat?.(heroId);
      if (c) return castPoint(c.x + Math.cos(c.facing) * 420, c.y + Math.sin(c.facing) * 420);
      return false;
    };
    if (dragged && validAim) {
      if (targetType === 'unit') {
        if (locked !== null && castUnit(locked)) { this.manualLockedEnemy = locked; return true; }
        return quickCast();
      }
      if (targetType === 'point') {
        if (castPoint(aimX, aimY)) { if (locked !== null) this.manualLockedEnemy = locked; return true; }
        return quickCast();
      }
      return quickCast();
    }
    return quickCast();
  }
  private useItemFor(ownerId: number, slot: number, shape: AimShape, dragged: boolean, validAim: boolean, aimX: number, aimY: number, locked: number | null, failToast: string): boolean {
    const use = (targetId: number, x: number, y: number): boolean => this.host?.rpgUseItem?.(ownerId, slot, targetId, x, y) ?? false;
    const quick = (): boolean => {
      if (shape.target === 'none') return use(0, 0, 0);
      const enemy = this.pickEnemyForQuick(ownerId, ATTACK_SEARCH_RANGE);
      if (shape.target === 'unit') {
        if (enemy !== null && use(enemy, 0, 0)) return true;
        return use(ownerId, 0, 0);
      }
      if (enemy !== null) { const t = this.host?.rpgUnit?.(enemy); if (t && use(0, t.wx, t.wy)) return true; }
      const c = this.host?.rpgCombat?.(ownerId);
      if (c) return use(0, c.x + Math.cos(c.facing) * 420, c.y + Math.sin(c.facing) * 420);
      return false;
    };
    let ok = false;
    if (dragged && validAim) {
      if (shape.target === 'unit') {
        ok = locked !== null && use(locked, 0, 0);
        if (ok) this.manualLockedEnemy = locked;
        if (!ok) ok = quick();
      } else if (shape.target === 'point') {
        ok = use(0, aimX, aimY);
        if (ok && locked !== null) this.manualLockedEnemy = locked;
        if (!ok) ok = quick();
      } else ok = quick();
    } else ok = quick();
    this.host?.rpgCancelArmed?.();
    if (!ok) this.ui.toast(failToast);
    return ok;
  }
  private finishItemSkill(a: Gesture, dragged: boolean, overCancel: boolean, held: number, validAim: boolean, aimX: number, aimY: number, locked: number | null): void {
    const owner = a.ownerId; if (owner === null) return;
    if (dragged && overCancel) { this.host?.rpgCancelArmed?.(); return; }
    if (!dragged && held >= SKILL_INFO_HOLD_MS) { this.showItemInfo(owner, a.slot); return; }
    const inv = this.inventory(owner);
    if (!inv[a.slot]) return;
    this.host?.rpgCancelArmed?.();
    const shape = this.itemShape(owner, a.slot);
    if (!this.quickCastOn && (!dragged || !validAim)) {
      if (this.selectionId() !== owner) this.host?.rpgSelect?.(owner);
      this.driver()?.useInventory(a.slot);
      return;
    }
    this.useItemAtOwner(owner, a.slot, shape, dragged, validAim, aimX, aimY, locked, '附近无合法目标，已取消使用');
  }
  private useItemAtOwner(owner: number, slot: number, shape: AimShape, dragged: boolean, validAim: boolean, aimX: number, aimY: number, locked: number | null, failToast: string): boolean {
    if (this.selectionId() !== owner) this.host?.rpgSelect?.(owner);
    return this.useItemFor(owner, slot, shape, dragged, validAim, aimX, aimY, locked, failToast);
  }
  private finishItem(a: Gesture, dragged: boolean, overCancel: boolean, x: number, y: number): void {
    const owner = a.ownerId; if (owner === null) return;
    if ((a.carrying || dragged) && overCancel) { this.host?.rpgCancelArmed?.(); return; }
    const inv = this.inventory(owner);
    if (!inv[a.slot]) return;
    if (a.carrying) {
      if (!dragged && this.dist(x, y, a.downX, a.downY) <= this.unit * CARRY_OUT_SLOP) return;
      this.dropOrMoveCarriedItem(owner, a.slot, x, y);
      return;
    }
    this.host?.rpgCancelArmed?.();
    const shape = this.itemShape(owner, a.slot);
    if (!this.quickCastOn && (!dragged || !a.validAim)) {
      if (this.selectionId() !== owner) this.host?.rpgSelect?.(owner);
      this.driver()?.useInventory(a.slot);
      return;
    }
    this.useItemAtOwner(owner, a.slot, shape, dragged, a.validAim, a.aimX, a.aimY, a.lockedEnemy, '附近无合法目标，已取消使用');
  }
  private dropOrMoveCarriedItem(carrier: number, slot: number, x: number, y: number): void {
    for (let i = 0; i < 6; i++) {
      if (this.containsBox('itemSlotRects' + i, x, y)) {
        if (i !== slot) this.host?.rpgSwap?.(carrier, slot, i);
        return;
      }
    }
    if (this.containsBox('heroPortraitRect', x, y)) {
      const hero = this.heroId;
      if (hero !== null && hero !== carrier && (this.host?.rpgGive?.(carrier, slot, hero) ?? false)) this.ui.toast('物品已转移给主英雄');
      return;
    }
    if (this.containsBox('warehousePortraitRect', x, y)) {
      const wh = this.warehouseId;
      if (wh !== null && wh !== carrier && (this.host?.rpgGive?.(carrier, slot, wh) ?? false)) this.ui.toast('物品已转移给仓库助手');
      return;
    }
    if (this.containsBox('inventoryPanelRect', x, y)) return;
    const world = this.host?.rpgScreenToWorld?.(x, y);
    if (!world) return;
    const ok = this.host?.rpgDrop?.(carrier, slot, world.x, world.y) ?? false;
    if (ok) this.ui.toast('物品已放下');
  }

  // --- attacks ---------------------------------------------------------------------------

  private canRpgAttack(heroId: number, targetId: number | null, kind: number): boolean {
    if (targetId === null) return false;
    const t = this.host?.rpgUnit?.(targetId);
    if (!t || t.dead || !t.visible || !this.kindAllows(t, kind)) return false;
    return this.host?.rpgCanHit?.(heroId, targetId) ?? false;
  }
  private canRpgChase(heroId: number, targetId: number | null, kind: number): boolean {
    if (targetId === null || !this.autoChaseOn) return false;
    const t = this.host?.rpgUnit?.(targetId);
    if (!t || t.dead || !t.visible || !this.kindAllows(t, kind)) return false;
    const c = this.host?.rpgCombat?.(heroId);
    if (!c) return false;
    if (this.dist(c.x, c.y, t.wx, t.wy) > AUTO_CHASE_LEASH) return false;
    return this.host?.rpgCanPursue?.(heroId, targetId) ?? false;
  }
  private canEngage(heroId: number, targetId: number | null, kind: number): boolean {
    return this.canRpgAttack(heroId, targetId, kind) || this.canRpgChase(heroId, targetId, kind);
  }
  private kindAllows(t: RpgTarget, kind: number): boolean {
    if (kind === ATTACK_MINION && (t.hero || t.building)) return false;
    if (kind === ATTACK_GATE && !t.building) return false;
    return true;
  }
  private manualLockValid(heroId: number, maxRange: number): boolean {
    const id = this.manualLockedEnemy; if (id === null) return false;
    const t = this.host?.rpgUnit?.(id), c = this.host?.rpgCombat?.(heroId);
    if (!t || !c || t.dead || !t.visible) return false;
    return this.dist(c.x, c.y, t.wx, t.wy) <= maxRange;
  }
  private compareEnemy(a: RpgTarget, b: RpgTarget, kind: number): number {
    const prio = kind === ATTACK_MINION ? (this.state().creepPriority ?? 0) : (this.state().targetPriority ?? 0);
    if (prio === 1) {
      const fa = a.hp / Math.max(1, a.maxHp), fb = b.hp / Math.max(1, b.maxHp);
      if (Math.abs(fa - fb) > 0.005) return fa - fb;
    } else if (prio === 2) {
      if (Math.abs(a.hp - b.hp) > 1) return a.hp - b.hp;
    }
    return a.distance - b.distance;
  }
  private pickRpgTarget(heroId: number, kind: number): number | null {
    for (const id of [this.manualLockedEnemy, this.autoAttackTarget, this.lastAttackTarget]) {
      if (id !== null && this.canRpgAttack(heroId, id, kind)) return id;
    }
    const c = this.host?.rpgCombat?.(heroId);
    if (c?.order === 'attack' && c.targetId && this.canRpgAttack(heroId, c.targetId, kind)) return c.targetId;
    const candidates = (this.host?.rpgNearby?.('enemy', 1200) ?? [])
      .filter((t) => this.kindAllows(t, kind) && (this.host?.rpgCanHit?.(heroId, t.id) ?? false))
      .sort((a, b) => this.compareEnemy(a, b, kind));
    return candidates[0]?.id ?? null;
  }
  private pickAutoTarget(heroId: number, kind: number): number | null {
    for (const id of [this.manualLockedEnemy, this.autoAttackTarget, this.lastAttackTarget]) {
      if (id !== null && this.canEngage(heroId, id, kind)) return id;
    }
    const c = this.host?.rpgCombat?.(heroId);
    if (c?.order === 'attack' && c.targetId && this.canEngage(heroId, c.targetId, kind)) return c.targetId;
    const strikes: RpgTarget[] = [], chases: RpgTarget[] = [];
    for (const t of this.host?.rpgNearby?.('enemy', AUTO_CHASE_RADIUS) ?? []) {
      if (!this.kindAllows(t, kind)) continue;
      if (this.host?.rpgCanHit?.(heroId, t.id)) strikes.push(t);
      else if (this.canRpgChase(heroId, t.id, kind)) chases.push(t);
    }
    if (strikes.length) return strikes.sort((a, b) => this.compareEnemy(a, b, kind))[0].id;
    if (chases.length) return chases.sort((a, b) => this.compareEnemy(a, b, kind))[0].id;
    return null;
  }
  private issueRpgSwing(kind: number, explicitTarget: number | null, directional: boolean, aimX: number, aimY: number, automatic: boolean): boolean {
    const hero = this.controlledHero();
    if (hero === null) return false;
    const c = this.host?.rpgCombat?.(hero);
    if (!c || c.dead || !c.weapon) return false;
    const now = nowMs();
    if ((this.attackPending && now - this.attackOrderedAt < ORDER_LAG_MS) || this.swingBusy(hero)) return false;
    let target: number | null = null;
    if (directional) {
      if (explicitTarget !== null && this.canRpgAttack(hero, explicitTarget, kind)) target = explicitTarget;
    } else {
      target = automatic ? this.autoAttackTarget : this.pickRpgTarget(hero, kind);
      if (target === null || !this.canRpgAttack(hero, target, kind)) target = this.pickRpgTarget(hero, kind);
    }
    if (automatic && target === null) return false;
    this.attackPending = true; this.attackOrderedAt = now;
    const ok = this.host?.rpgAttack?.(hero, target, directional, aimX, aimY, automatic) ?? false;
    if (!ok) return false;
    this.autoStopped = false;
    if (!automatic) this.autoAttackKind = kind;
    this.autoChaseAnchorSet = false; this.autoChaseWalking = false;
    this.lastAttackTarget = target;
    return true;
  }
  private attackSpecial(minionsOnly: boolean): boolean {
    if (!minionsOnly) {
      const hero = this.controlledHero();
      if (hero !== null) {
        const reach = Math.max(1000, (this.host?.rpgCombat?.(hero)?.range ?? 0) + 250);
        const gate = (this.host?.rpgNearby?.('interact', reach) ?? []).find((t) => t.gate);
        if (gate && (this.host?.rpgInteract?.(hero, gate.id)?.ok ?? false)) return true;
      }
    }
    return this.issueRpgSwing(minionsOnly ? ATTACK_MINION : ATTACK_GATE, null, false, 0, 0, false);
  }
  private finishAttackAll(a: Gesture, dragged: boolean, overCancel: boolean, validAim: boolean, aimX: number, aimY: number, locked: number | null): void {
    if (dragged && overCancel) return;
    if (a.heldIssued && !dragged) return;
    if (a.unitId !== this.controlledHero()) return;
    const hero = this.controlledHero();
    if (dragged && locked !== null && this.preciseAttackOn && hero !== null) {
      this.manualLockedEnemy = locked;
      if (this.autoAttackOn && !this.canRpgAttack(hero, locked, ATTACK_ALL)) {
        this.autoStopped = false; this.autoAttackKind = ATTACK_ALL;
        if (!this.stick && !this.busyCasting(hero) && (this.host?.rpgCanPursue?.(hero, locked) ?? false)) {
          const c = this.host?.rpgCombat?.(hero);
          if (c?.weapon) {
            const ok = this.host?.rpgAttack?.(hero, locked, false, 0, 0, false) ?? false;
            if (ok) {
              const now = nowMs();
              this.attackPending = true; this.attackOrderedAt = now;
              this.lastAttackTarget = locked;
              this.autoChaseTarget = locked; this.autoChaseAnchorSet = true;
              this.autoChaseAnchorX = c.x; this.autoChaseAnchorY = c.y;
              this.autoChaseUntil = now + AUTO_CHASE_SECONDS * 1000;
              this.autoChaseWalking = true; this.autoChaseIssuedAt = now;
            }
          }
        }
        return;
      }
    }
    this.issueRpgSwing(ATTACK_ALL, dragged ? locked : null, dragged && validAim, aimX, aimY, false);
  }
  private resetAutoChase(): void {
    this.autoChaseTarget = null; this.autoChaseAnchorSet = false; this.autoChaseWalking = false;
  }
  private cancelApproach(hero: number | null): void {
    if (hero !== null && this.autoChaseWalking) {
      const c = this.host?.rpgCombat?.(hero);
      if (c?.order === 'attack') this.host?.rpgOrder?.(hero, 'stop');
    }
    this.resetAutoChase();
  }
  private updateAutoAttack(now: number): void {
    const hero = this.heroId;
    const controlled = this.controlledId();
    const mode = this.host?.rpgMode?.();
    if (!this.autoAttackOn || hero === null || controlled !== hero || mode?.replay
      || this.lootOpen || !this.hidesConsole() || androidMatch?.targeting?.()
      || this.isChatEntryOpen() || this.learnGesture !== null || this.action !== null || this.autoStopped) {
      this.cancelApproach(hero);
      return;
    }
    const lost = this.autoAttackTarget !== null && !this.canEngage(hero, this.autoAttackTarget, this.autoAttackKind);
    if (lost || now >= this.nextAutoScanAt) {
      this.autoAttackTarget = this.pickAutoTarget(hero, this.autoAttackKind);
      this.nextAutoScanAt = now + 100;
    }
    if (this.stick?.active) return;
    const target = this.autoAttackTarget;
    if (target === null) { this.resetAutoChase(); return; }
    if (this.canRpgAttack(hero, target, this.autoAttackKind)) {
      if (this.swingBusy(hero)) return;
      this.issueRpgSwing(this.autoAttackKind, null, false, 0, 0, true);
      return;
    }
    this.updateAutoChase(hero, target, now);
  }
  private updateAutoChase(hero: number, target: number, now: number): void {
    if (!this.autoChaseOn || !this.canRpgChase(hero, target, this.autoAttackKind)) return;
    const c = this.host?.rpgCombat?.(hero);
    if (!c) return;
    const approaching = c.order === 'attack' && c.targetId === target;
    const walked = this.autoChaseAnchorSet ? this.dist(c.x, c.y, this.autoChaseAnchorX, this.autoChaseAnchorY) : 0;
    if (this.autoChaseWalking) {
      if (approaching && (walked >= AUTO_CHASE_LEASH || now >= this.autoChaseUntil)) {
        this.host?.rpgOrder?.(hero, 'stop');
        this.autoChaseWalking = false; this.autoChaseRetryAt = now + AUTO_CHASE_RETRY_MS;
      } else if (!approaching) {
        this.autoChaseWalking = false; this.autoChaseRetryAt = now + AUTO_CHASE_RETRY_MS;
      }
      return;
    }
    if (now < this.autoChaseRetryAt) return;
    if (this.autoChaseIssuedAt !== 0 && now - this.autoChaseIssuedAt < 350) return;
    if (this.autoChaseTarget !== target || !this.autoChaseAnchorSet) {
      this.autoChaseTarget = target;
      this.autoChaseAnchorX = c.x; this.autoChaseAnchorY = c.y;
      this.autoChaseAnchorSet = true;
      this.autoChaseUntil = now + AUTO_CHASE_SECONDS * 1000;
    }
    if (walked >= AUTO_CHASE_LEASH || now >= this.autoChaseUntil) {
      this.autoChaseRetryAt = now + AUTO_CHASE_RETRY_MS;
      return;
    }
    if (!c.weapon) return;
    const ok = this.host?.rpgAttack?.(hero, target, false, 0, 0, false) ?? false;
    if (!ok) return;
    this.autoChaseIssuedAt = now;
    this.autoChaseWalking = true;
    this.attackPending = true; this.attackOrderedAt = now;
    this.lastAttackTarget = target;
  }

  // --- joystick / camera -----------------------------------------------------------------

  stickDown(): void {
    this.stick = { nx: 0, ny: 0, lastX: 0, lastY: 0, lastAt: 0, busyAt: 0, walked: false, active: true };
    this.lootOpen = false;
  }
  stickVector(x: number, y: number): void {
    if (!this.stick) return;
    this.stick.nx = x; this.stick.ny = y;
  }
  stickTick(): void {
    const s = this.stick; if (!s || !s.active) return;
    const hero = this.controlledHero(); if (hero === null) return;
    const now = nowMs();
    if (this.selectionId() !== hero) this.host?.rpgSelect?.(hero);
    const mag = Math.hypot(s.nx, s.ny);
    const dead = this.state().rpgJoystickDeadzone ?? 0.02;
    if (mag <= dead) { s.busyAt = 0; return; }
    this.autoStopped = false;
    this.autoAttackKind = ATTACK_ALL;
    this.resetAutoChase();
    this.followUntil = now + this.followHoldMs;
    const c = this.host?.rpgCombat?.(hero);
    const busy = !!c && (c.order === 'cast' || c.swingLeft >= 0);
    if (busy) {
      if (s.busyAt === 0) s.busyAt = now;
      if (now - s.busyAt < BUSY_OVERRIDE_MS) return;
    } else s.busyAt = 0;
    const dirX = s.nx / mag, dirY = s.ny / mag;
    const dot = dirX * s.lastX + dirY * s.lastY;
    const elapsed = now - s.lastAt;
    if (elapsed < REORDER_MIN_MS || (elapsed < REORDER_MAX_MS && dot >= REORDER_ANGLE_COS)) return;
    androidMatch?.walkDirection(dirX, dirY, WALK_REACH);
    this.driver()?.followSelection(true); this.groupFollowing = true;
    s.lastX = dirX; s.lastY = dirY; s.lastAt = now; s.walked = true;
    this.attackPending = false;
  }
  stickUp(cancel: boolean): void {
    const s = this.stick;
    if (!s) return;
    this.stick = null;
    this.followUntil = nowMs() + this.followHoldMs;
    const hero = this.controlledHero();
    if (!cancel && s.walked && hero !== null && !this.busyCasting(hero)) this.host?.rpgOrder?.(hero, 'stop');
  }
  stickActive(): boolean { return !!this.stick?.active; }
  private updateCameraFollow(now: number): void {
    const target = this.controlledId();
    if (target === null) return;
    if (this.cameraLocked) {
      if (this.groupFollowing) { this.driver()?.followSelection(false); this.groupFollowing = false; }
      if (this.lockedFollowId !== target) {
        this.host?.rpgCameraLock?.(target);
        this.lockedFollowId = target;
      }
      return;
    }
    if (this.lockedFollowId !== null) {
      this.host?.rpgCameraLock?.(null);
      this.lockedFollowId = null;
    }
    const shouldFollow = this.stickActive() || now < this.followUntil;
    if (shouldFollow && !this.groupFollowing) {
      this.driver()?.followSelection(true);
      this.groupFollowing = true;
    } else if (!shouldFollow && this.groupFollowing) {
      this.driver()?.followSelection(false);
      this.groupFollowing = false;
    }
  }

  // --- per-frame tick --------------------------------------------------------------------

  tick(now = nowMs()): void {
    if (this.custom) this.host?.rpgPrepareLol?.();
    if (this.manualLockedEnemy !== null) {
      const t = this.host?.rpgUnit?.(this.manualLockedEnemy);
      if (!t || t.dead || !t.visible) this.manualLockedEnemy = null;
    }
    this.updateRememberedSettings();
    this.updateLearningState();
    this.updateRecall(now);
    this.updateCameraFollow(now);
    this.updateAutoAttack(now);
    this.updateRecallFlash(now);
  }
  private updateRememberedSettings(): void { /* settings read live from ControlsState */ }
  private updateRecallFlash(_now: number): void { /* recall flash is visual only */ }
  resetPage(): void { this.skillPage = 0; this.clampPage(); }
  release(): void {
    this.action = null; this.lootGesture = null; this.learnGesture = null; this.recallGesture = null;
    this.stick = null; this.shopId = null; this.shopSelling = false;
    if (this.groupFollowing) { this.driver()?.followSelection(false); this.groupFollowing = false; }
    this.resetAutoChase();
  }

  // --- view queries ----------------------------------------------------------------------

  recallProgress(now = nowMs()): number | null {
    const p = this.recallPending;
    if (!p) return null;
    const total = RECALL_SECONDS * 1000;
    return clamp(1 - (p.at - now) / total, 0, 1);
  }
  followHoldRemaining(now = nowMs()): number {
    if (this.cameraLocked || this.stickActive()) return 0;
    return Math.max(0, (this.followUntil - now) / 1000);
  }
  carryingItem(): { ownerId: number; slot: number; x: number; y: number } | null {
    const a = this.action;
    if (!a || a.kind !== 'item' || !a.carrying || a.ownerId === null) return null;
    return { ownerId: a.ownerId, slot: a.slot, x: a.curX, y: a.curY };
  }

  aimState(): { active: boolean; kind: GestureKind | null; slot: number; dragged: boolean; validAim: boolean; aimX: number; aimY: number; lockedEnemy: number | null; shape: AimShape; overCancel: boolean } {
    const a = this.action;
    if (!a) return { active: false, kind: null, slot: -1, dragged: false, validAim: false, aimX: 0, aimY: 0, lockedEnemy: null, shape: { target: 'none', range: 0, area: 0 }, overCancel: false };
    return {
      active: true, kind: a.kind, slot: a.slot, dragged: a.dragged, validAim: a.validAim, aimX: a.aimX, aimY: a.aimY,
      lockedEnemy: a.lockedEnemy, shape: a.shape,
      overCancel: a.dragged && this.containsCircle('cancelCircle', a.curX, a.curY, CANCEL_SCALE),
    };
  }
  get hitTargetId(): number | null { return this.manualLockedEnemy ?? this.autoAttackTarget ?? this.lastAttackTarget; }
  get hasManualLock(): boolean { return this.manualLockedEnemy !== null; }
  clearManualLock(): void {
    if (this.manualLockedEnemy === null) return;
    this.manualLockedEnemy = null;
    this.cancelApproach(this.heroId);
    this.ui.toast('已取消目标锁定');
    this.ui.refresh();
  }
  get actionKind(): GestureKind | null { return this.action?.kind ?? null; }
  get learningGestureActive(): boolean { return this.learnGesture !== null; }
  get lootGestureActive(): boolean { return this.lootGesture !== null; }
  hasAction(): boolean { return this.action !== null; }
}
