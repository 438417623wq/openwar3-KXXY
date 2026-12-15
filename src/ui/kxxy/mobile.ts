// KXXY controls 0.5.921 (62305762), AGPL-3.0. Geometry and gesture thresholds originate in
// MeleeUIRpg/MeleeUIMobile; HudDriver replaces the Warsmash engine connection. RPG and LOL
// (ControlScheme.CUSTOM) share the RpgHudLayout, each with its own saved layout; LOL keeps
// eight fixed QWER/GCFD command-card cells, no skill paging and a 3-column backpack.
import { androidMatch } from '../androidMatch';
import type { CommandButton } from '../hud';
import { isRpgLike, type ControlsState, type RpgLayoutState } from './state';
import { rpgLayout, rpgLearningGeometry, rpgLootGeometry, type Box } from './rpgLayout';
import './mobile.css';
const NL = String.fromCharCode(10);
const plain = (s: string) => s.replace(/[|]c[0-9a-f]{8}|[|]r/gi, '').replace(/[|]n/g, ' ');
const LOL_LETTERS = 'QWERGCFD';
type Action = { id: number; slot: number; kind: 'skill' | 'item' | 'attack'; x: number; y: number; cx: number; cy: number; at: number; drag: boolean; cancel: boolean; button?: CommandButton };
export class KxxyMobile {
  private root = document.createElement('nav');
  private nodes = new Map<string, HTMLElement>();
  private boxes: Record<string, Box> = {};
  private layoutW = 0; private layoutH = 0;
  private page = 0; private kind = ''; private bagCollapsed = false; private bagOverride: boolean | null = null; private lootOpen = false;
  private learnOpen = false; private itemOrbs: number[] = [];
  private stick: { id: number; x: number; y: number; lastX: number; lastY: number; at: number; busyAt: number; walked: boolean } | null = null;
  private action: Action | null = null; private followUntil = 0; private timer = 0;
  private minimap: { el: HTMLElement; parent: Node; next: ChildNode | null; style: string } | null = null;
  private info = document.createElement('aside');
  constructor(private state: () => ControlsState, private live: () => boolean, private key: (key: string) => void, private feedback: () => void) {
    this.root.className = 'kxxy-mobile'; this.root.ariaLabel = 'KXXY 移动操控'; this.root.hidden = true;
    this.info.className = 'kxxy-info'; this.info.hidden = true; document.body.append(this.root, this.info);
  }
  private get driver() { return androidMatch?.driver; }
  private get custom() { return this.state().scheme === 'Custom'; }
  private get rpg() { return isRpgLike(this.state().scheme); }
  private layoutState(): RpgLayoutState { const st = this.state(); return this.custom ? st.customRpgLayout ?? st.rpgLayout : st.rpgLayout; }
  private visible(id: string): boolean { const m = this.layoutState().modules?.[id]; return m ? m.v !== false : true; }
  private commands(): CommandButton[] { return this.driver?.commandCard().filter(c => !['move', 'stop', 'hold', 'attack', 'patrol', 'learnpage'].includes(c.id)) ?? []; }
  private command(id: string): void { if (this.live()) this.driver?.runCommand(id); }
  private active(): boolean { return this.rpg; }
  private slotCount(): number { return this.custom ? 8 : 7; }
  private place(el: HTMLElement, id: string): void {
    const b = this.boxes[id]; if (!b) return;
    this.placeBox(el, b);
  }
  private placeBox(el: HTMLElement, b: Box): void {
    Object.assign(el.style, { left: b.x + 'px', top: (innerHeight - b.y - b.h) + 'px', width: b.w + 'px', height: b.h + 'px', borderRadius: b.r ? '50%' : '' });
    el.style.setProperty('--control-font', Math.max(7, Math.min(b.w * .23, b.h * .3)) + 'px');
  }
  private module(el: HTMLElement, id: string): void {
    const m = this.layoutState().modules?.[id]; if (m) { el.style.opacity = String(m.a); if (m.v === false) el.hidden = true; }
  }
  private element(id: string, label: string, action?: () => void, mod?: string, cls = ''): HTMLButtonElement {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'kxxy-button ' + cls; b.textContent = label; b.ariaLabel = label; b.dataset.control = id;
    this.place(b, id); if (mod) this.module(b, mod); if (action) b.onclick = () => { if (this.live()) { this.feedback(); action(); } };
    this.root.append(b); this.nodes.set(id, b); return b;
  }
  private panel(id: string, mod?: string): HTMLElement { const el = document.createElement('section'); el.className = 'kxxy-panel'; el.dataset.control = id; this.place(el, id); if (mod) this.module(el, mod); this.root.append(el); this.nodes.set(id, el); return el; }
  layout(): void {
    this.release(); this.restoreMinimap(); this.root.replaceChildren(); this.nodes.clear(); this.learnOpen = false; this.itemOrbs = [];
    this.kind = this.state().scheme; this.root.dataset.scheme = this.kind;
    if (!this.active()) { this.root.hidden = true; document.body.classList.remove('kxxy-active'); return; }
    const st = this.state(); this.bagCollapsed = this.custom ? false : this.bagOverride ?? !!st.rpgInventoryCollapsed;
    this.layoutW = innerWidth; this.layoutH = innerHeight;
    this.boxes = rpgLayout(innerWidth, innerHeight, st, { layout: this.layoutState(), lootCount: 0 });
    this.buildRpg(); this.bindStick('joystickCircle'); this.mountMinimap();
  }
  private buildRpg(): void {
    // ⑨ Backpack: Hero/Warehouse tab + collapse chevron + compact footer (LOL stays 3 columns, expanded).
    this.panel('inventoryPanelRect', 'inventory');
    this.element('inventoryHeaderRect', '背包', () => this.toggleBag(), 'inventory', 'teal');
    this.element('inventoryHeroTabRect', '英雄包 ⇄', () => this.cycleBag(), 'inventory', 'teal');
    this.element('inventoryCollapseBtn', '▾', () => this.toggleBag(), 'inventory', 'teal');
    for (let i = 0; i < 6; i++) this.bindAction(this.element('itemSlotRects' + i, String(i + 1), undefined, 'inventory', 'item'), 'item', i);
    this.element('inventoryFooterTransferBtn', '传物', () => this.showInfo('长按物品后拖到接收单位，或先长按物品再点接收单位。'), 'inventory', 'teal');
    this.element('inventoryFooterQuickBtn', '快施', () => this.toggleQuickCast(), 'inventory', 'teal');
    // ②③⑤⑩ Top pills, units, stats, resources.
    this.element('heroPortraitRect', '英雄', () => this.driver?.selectHero(0, true), 'units', 'portrait');
    this.element('warehousePortraitRect', '仓库', () => this.cycleBag(), 'units', 'portrait');
    this.element('transferBtn', '传物', () => this.showInfo('长按物品后拖到接收单位，或先长按物品再点接收单位。'), 'units', 'teal');
    this.element('cameraLockBtn', '跟随', () => this.driver?.toggleCameraLock(), 'units', 'teal');
    this.element('questBtn', '任务', () => this.key('F9'), 'topActions');
    this.element('alliesBtn', '盟友', () => this.key('F11'), 'topActions');
    this.element('chatBtn', '聊天', () => this.driver?.openConsolePanel('chat'), 'topActions');
    this.element('zoomBtn', '视野', () => { const s = this.state(); s.viewZoom = s.viewZoom >= 1.5 ? .6 : s.viewZoom + .3; androidMatch?.zoom(s.viewZoom); }, 'topActions');
    this.element('menuBtn', '菜单', () => this.driver?.openConsolePanel('menu'), 'topMenu');
    this.element('skillToggleBtn', '技能', () => this.toggleSkills(), 'topMenu', 'teal');
    this.element('multiboardBtn', '藏面板', () => { document.body.classList.toggle('kxxy-hide-board'); }, 'topMenu');
    for (const id of ['goldPill', 'lumberPill', 'foodPill']) this.panel(id, 'topResources');
    this.element('pingBtn', '信号', () => this.driver?.armSignal(), 'minimap', 'teal');
    this.panel('statsBarRect', 'classicStats');
    // ① Recall orb.
    this.element('recallRect', '回城', () => this.recall(), 'recall', 'teal');
    // ⑦ Combat cluster: stop/hold (RPG only), Attack, micro buttons, skill cells, learning orb, item skill orbs.
    this.element('stopCircle', '停S', () => this.command('stop'), 'stop', 'slate');
    this.element('holdCircle', '守H', () => this.command('hold'), 'hold', 'slate');
    this.bindAction(this.element('attackCircle', '⚔' + NL + '攻击', undefined, 'combat', 'attack'), 'attack', 0);
    this.bindAction(this.element('minionCircle', '兵', undefined, 'combat', 'teal'), 'attack', 1);
    this.bindAction(this.element('gateCircle', '城', undefined, 'combat'), 'attack', 2);
    this.element('skillPageCircle', '1/1页', () => this.nextPage(), 'combat', 'teal');
    this.element('skillShowPill', '+ 显技', () => { if (!this.custom) this.state().rpgSkillsHidden = false; }, undefined, 'teal');
    for (let i = 0; i < 8; i++) {
      this.bindAction(this.element('skillCircles' + i, this.custom ? LOL_LETTERS[i] : '技能 ' + (i + 1), undefined, i < 4 ? 'skill' + (i + 1) : i < 7 ? 'combat' : 'skillD', this.custom ? 'skill lol' : 'skill'), 'skill', i);
      this.element('learnCircles' + i, '+', () => this.learnSlot(i), 'learnBadge', 'learn');
      this.element('autoCastCircles' + i, '自', () => { const c = this.combinedCmd(i); if (c?.altId) this.command(c.altId); }, i < 4 ? 'skill' + (i + 1) : 'combat', 'teal autocast');
    }
    this.element('learnButtonRect', '学习', () => this.toggleLearn(), 'learnButton', 'learn');
    this.element('learnBadgeRect', '', () => this.toggleLearn(), 'learnBadge', 'learnbadge');
    for (let i = 0; i < 12; i++) this.bindLearnCell(this.element('learnCell' + i, '', undefined, undefined, 'learn'));
    for (let i = 0; i < 6; i++) this.bindAction(this.element('itemSkillCircles' + i, '', undefined, 'itemSkills', 'skill itemorb'), 'item', () => this.itemOrbs[i] ?? -1);
    // Pickup + nearby loot.
    this.element('pickupBtn', '拾取', () => this.pickup(), 'pickup', 'teal');
    this.element('lootListBtn', '物品列表', () => { this.lootOpen = !this.lootOpen; this.refreshLoot(); }, 'lootDrawer', 'teal');
    this.panel('lootDrawerRect', 'lootDrawer');
    this.element('lootPetBtn', '宠物拾取', () => { this.cycleBag(); this.pickup(); }, 'lootDrawer', 'teal');
    for (let i = 0; i < 6; i++) this.element('lootRowRects' + i, '', () => this.pickup(i), 'lootDrawer');
    this.element('npcInteractBtn', '交互', () => this.nearbyNpc(), 'npc', 'teal');
    // ⑥ Custom text/keyboard command buttons.
    for (const c of this.layoutState().commands ?? []) { const b = this.element('command:' + c.id, c.l, () => c.c === '__ESC__' ? this.key('Escape') : this.driver?.sendChat(c.c, { scope: 'all' })); b.hidden = !c.v; b.style.opacity = String(c.a); }
    this.element('cancelCircle', '×', () => this.key('Escape'), undefined, 'cancel').hidden = true;
  }
  private toggleBag(): void {
    if (this.custom) return;
    this.bagOverride = !this.bagCollapsed; this.layout();
  }
  private toggleQuickCast(): void {
    if (this.custom) return;
    const st = this.state(); st.rpgQuickCast = !st.rpgQuickCast;
    this.showInfo(st.rpgQuickCast ? '快捷施法：开' : '快捷施法：关');
  }
  private toggleSkills(): void {
    if (this.custom) { this.showInfo('LOL 八键常驻：G C F D / Q W E R'); return; }
    const st = this.state(); st.rpgSkillsHidden = !st.rpgSkillsHidden;
    this.showInfo(st.rpgSkillsHidden ? '技能栏：已关闭' : '技能栏：已显示');
  }
  private recall(): void {
    const items = this.driver?.inventory() ?? [];
    const slot = items.findIndex(it => !!it && /回城|Town Portal|传送/i.test(it.name));
    if (slot >= 0) { this.driver?.useInventory(slot, true); this.showInfo('回城'); }
    else this.showInfo('回城需要回城卷轴或传送物品');
  }
  private toggleLearn(): void {
    if (this.learnOpen) { this.command('cancel'); this.learnOpen = false; }
    else { this.command('learnpage'); this.learnOpen = true; }
  }
  private learnList(): CommandButton[] { return this.driver?.commandCard().filter(c => c.id.startsWith('learn:')) ?? []; }
  private learnCell(i: number): void { const c = this.learnList()[i]; if (c && !c.disabled) this.command(c.id); }
  private learnSlot(i: number): void {
    if (this.custom) return;
    this.command('learnpage'); const c = this.learnList()[this.page * this.slotCount() + i]; if (c && !c.disabled) this.command(c.id);
  }
  private nextPage(): void {
    const count = this.slotCount();
    this.page++;
    if (this.page >= Math.max(1, Math.ceil(this.commands().length / count))) { this.page = 0; if (this.driver?.cardPage() !== 'root') this.command('cancel'); }
  }
  /** Resolve the command a skill cell shows: RPG pages through the combat commands, LOL reads
   *  LolCommandGrid's fixed cell (QWER on row 2, GCFD on row 1) regardless of hotkeys. */
  private lolButton(slot: number): CommandButton | undefined {
    const row = slot < 4 ? 2 : 1, col = slot % 4;
    return this.driver?.commandCard().find(c => c.row === row && c.col === col);
  }
  private combinedCmd(i: number): CommandButton | undefined {
    return this.custom ? this.lolButton(i) : this.commands()[this.page * this.slotCount() + i];
  }
  private bindLearnCell(b: HTMLButtonElement): void {
    b.hidden = true;
    b.addEventListener('click', () => { if (!this.live()) return; this.feedback(); const i = Number(b.dataset.index ?? 0); this.learnCell(i); });
  }
  private bindStick(id: string): void {
    const stick = this.element(id, '', undefined, 'joystick', 'joystick'); stick.ariaLabel = '移动摇杆'; const knob = document.createElement('i'); stick.append(knob);
    const move = (e: PointerEvent) => { const b = this.boxes[id], dx = e.clientX - b.cx, dy = e.clientY - (innerHeight - b.cy), reach = b.r * .65, k = Math.max(reach, Math.hypot(dx, dy)); if (!this.stick) return; this.stick.x = dx / k; this.stick.y = dy / k; knob.style.transform = `translate(${dx / k * reach}px,${dy / k * reach}px)`; };
    stick.onpointerdown = e => { if (!this.live() || this.stick) return; e.preventDefault(); stick.setPointerCapture(e.pointerId); this.stick = { id: e.pointerId, x: 0, y: 0, lastX: 0, lastY: 0, at: 0, busyAt: performance.now(), walked: false }; move(e); this.walk(); this.timer = window.setInterval(() => this.walk(), 30); };
    stick.onpointermove = e => { if (this.stick?.id === e.pointerId) move(e); };
    const end = (e: PointerEvent) => { if (this.stick?.id !== e.pointerId) return; this.stopStick(); knob.style.transform = ''; }; stick.onpointerup = end; stick.onpointercancel = end; stick.onlostpointercapture = end;
  }
  private walk(): void {
    const p = this.stick; if (!p || !this.live()) { this.stopStick(); return; } const now = performance.now(), length = Math.hypot(p.x, p.y), dead = this.rpg ? this.state().rpgJoystickDeadzone : .2;
    if (length <= dead) { if (p.walked) this.driver?.stopSelected(); p.walked = false; p.busyAt = now; return; } if (this.action || androidMatch?.targeting()) return;
    if (androidMatch?.busy() && now - p.busyAt < 1500) return; const dot = (p.x * p.lastX + p.y * p.lastY) / (length * Math.hypot(p.lastX, p.lastY) || 1);
    if (now - p.at < (this.rpg ? 110 : 120) || (dot > Math.cos(Math.PI / 15) && now - p.at < (this.rpg ? 320 : 350))) return;
    androidMatch?.walkDirection(p.x, p.y, this.rpg ? 520 : 500); this.driver?.followSelection(true); p.walked = true; p.lastX = p.x; p.lastY = p.y; p.at = now;
  }
  private stopStick(): void { clearInterval(this.timer); this.timer = 0; if (this.stick?.walked && this.live() && !androidMatch?.busy()) this.driver?.stopSelected(); if (this.stick) this.followUntil = performance.now() + (this.rpg ? this.state().rpgFollowHoldSec * 1000 : 0); this.stick = null; this.root.querySelectorAll<HTMLElement>('.joystick i').forEach(e => e.style.transform = ''); }
  private bindAction(b: HTMLButtonElement, kind: Action['kind'], slot: number | (() => number)): void {
    const resolveSlot = () => typeof slot === 'function' ? slot() : slot;
    b.onpointerdown = e => { if (!this.live() || this.action) return; e.preventDefault(); b.setPointerCapture(e.pointerId); const r = b.getBoundingClientRect();
      this.action = { id: e.pointerId, slot: resolveSlot(), kind, x: e.clientX, y: e.clientY, cx: r.x + r.width / 2, cy: r.y + r.height / 2, at: performance.now(), drag: false, cancel: false, button: kind === 'skill' ? this.combinedCmd(typeof slot === 'function' ? 0 : slot as number) : undefined }; b.classList.add('pressed'); this.feedback(); };
    b.onpointermove = e => { const a = this.action; if (!a || a.id !== e.pointerId) return; a.x = e.clientX; a.y = e.clientY; a.drag ||= Math.hypot(a.x - a.cx, a.y - a.cy) > innerHeight * (this.rpg ? .025 : .03); const c = this.boxes[this.rpg ? 'cancelCircle' : 'CANCEL']; a.cancel = !!c && Math.hypot(a.x - c.cx, a.y - (innerHeight - c.cy)) < c.r * 1.25; this.nodes.get(this.rpg ? 'cancelCircle' : 'CANCEL')!.hidden = !a.drag; this.root.classList.toggle('aim-cancel', a.cancel); };
    const end = (e: PointerEvent) => { const a = this.action; if (!a || a.id !== e.pointerId) return; this.action = null; b.classList.remove('pressed'); this.nodes.get(this.rpg ? 'cancelCircle' : 'CANCEL')!.hidden = true; if (e.type !== 'pointerup' || a.cancel || !this.live()) return; const held = performance.now() - a.at;
      if (a.kind === 'skill') { if (!a.button) return; if (held >= 450 && !a.drag) { if (a.button.altId) this.command(a.button.altId); else this.showInfo(plain(a.button.name) + NL + plain(a.button.desc)); return; } if (a.button.disabled || a.button.passive) return; this.command(a.button.id); }
      else if (a.kind === 'item') { if (a.slot < 0 || !this.driver?.inventory()[a.slot]) return; if (held >= 350) { this.driver?.moveInventory(a.slot, false); if (a.drag) androidMatch?.aim(a.x, a.y); return; } this.driver?.useInventory(a.slot); }
      else { if (!a.drag) { this.attack(a.slot); return; } this.command('attack'); }
      if (a.drag && androidMatch?.targeting()) { const anchor = androidMatch.anchor(); if (anchor) { const dx = a.x - a.cx, dy = a.y - a.cy, m = Math.min(1, innerHeight * .55 / (Math.hypot(dx, dy) || 1)); androidMatch.aim(anchor.x + dx * m, anchor.y + dy * m); } }
    }; b.onpointerup = end; b.onpointercancel = end; b.onlostpointercapture = end;
  }
  private attack(kind: number): void { const targets = androidMatch?.nearby('enemies', this.rpg ? 880 : 800).filter(t => kind === 1 ? !t.hero && !t.building : kind === 2 ? t.building : true) ?? []; const priority = kind === 1 ? this.state().creepPriority : this.state().targetPriority; if (priority) targets.sort((a, b) => priority === 1 ? a.hp / a.maxHp - b.hp / b.maxHp : a.hp - b.hp); this.command('attack'); const p = targets[0] ?? androidMatch?.anchor(); if (p) androidMatch?.aim(p.x, p.y); }
  private cycleBag(): void { const units = androidMatch?.nearby('owned', Infinity).filter(t => !t.building) ?? [], id = this.driver?.selection()?.id, next = units[(units.findIndex(t => t.id === id) + 1) % units.length]; if (next) this.driver?.selectSingle(next.id); }
  private pickup(i = 0): void { const p = androidMatch?.nearby('items', 950)[i]; if (p) androidMatch?.smart(p.x, p.y); else this.showInfo('附近没有可拾取的物品'); }
  private nearbyNpc(): void { const p = androidMatch?.nearby('neutral', 950)[0]; if (p) this.driver?.selectSingle(p.id); else this.showInfo('附近没有可交互单位'); }
  private showInfo(text: string): void { this.info.textContent = text; this.info.hidden = false; window.setTimeout(() => this.info.hidden = true, 3500); }
  private refreshLoot(): void {
    if (!this.rpg) return;
    const items = androidMatch?.nearby('items', 950) ?? [];
    const count = this.lootOpen ? Math.min(6, items.length) : 0;
    if (this.layoutW && this.layoutH) {
      const loot = rpgLootGeometry(this.layoutW, this.layoutH, this.state(), count, { layout: this.layoutState() });
      this.boxes.lootDrawerRect = loot.drawer; this.boxes.lootPetBtn = loot.pet;
      for (let i = 0; i < 6; i++) this.boxes['lootRowRects' + i] = loot.rows[i];
      const drawer = this.nodes.get('lootDrawerRect')!, pet = this.nodes.get('lootPetBtn')!;
      this.place(drawer, 'lootDrawerRect'); this.place(pet, 'lootPetBtn');
      const vis = this.lootOpen && this.visible('lootDrawer') && this.visible('pickup');
      drawer.hidden = !vis; pet.hidden = !vis;
      for (let i = 0; i < 6; i++) { const el = this.nodes.get('lootRowRects' + i)!; el.hidden = !vis || !items[i]; if (items[i]) el.textContent = plain(items[i].name); this.place(el, 'lootRowRects' + i); }
    }
  }
  private paint(id: string, c: CommandButton | undefined, label: string): void { const b = this.nodes.get(id); if (!b) return; const icon = c?.disabled ? c.disabledIcon : c?.icon, bg = icon ? `url("${icon}")` : ''; if (b.style.backgroundImage !== bg) b.style.backgroundImage = bg; b.textContent = c?.cooldownLeft ? String(Math.ceil(c.cooldownLeft)) : icon ? '' : label; b.ariaLabel = c ? plain(c.name) : label; b.classList.toggle('unavailable', !!c?.disabled); b.style.setProperty('--cooldown', String((c?.cooldownFrac ?? 0) * 360) + 'deg'); }
  update(live: boolean): void {
    if (this.kind !== this.state().scheme) this.layout(); const enabled = live && this.active(); this.root.hidden = !enabled; document.body.classList.toggle('kxxy-active', enabled); if (!enabled) { this.restoreMinimap(); return; } this.mountMinimap();
    if (!this.stick && performance.now() > this.followUntil) this.driver?.followSelection(false);
    const selection = this.driver?.selection(), r = this.driver?.resources(), card = this.commands(), st = this.state();
    const custom = this.custom, skillsHidden = !custom && !!st.rpgSkillsHidden;
    document.body.classList.toggle('kxxy-building', !!selection?.isBuilding);
    const count = this.slotCount(); this.page = Math.min(this.page, Math.max(0, Math.ceil(Math.max(1, card.length) / count) - 1));
    if (this.learnOpen && this.driver?.cardPage() !== 'learn') this.learnOpen = false;

    // Skill cells: RPG pages 7 per page; LOL's eight cells are fixed and never paged.
    for (let i = 0; i < 8; i++) {
      const b = this.nodes.get('skillCircles' + i)!, learn = this.nodes.get('learnCircles' + i)!, auto = this.nodes.get('autoCastCircles' + i)!;
      const modId = i < 4 ? 'skill' + (i + 1) : i < 7 ? 'combat' : 'skillD';
      const modVis = custom ? true : this.visible(modId);
      const c = i < count ? this.combinedCmd(i) : undefined;
      b.hidden = skillsHidden || !modVis || i >= count || (custom ? false : !c && !this.isLearnableUnit(i));
      if (!b.hidden) { if (custom) this.paintLol(i, c); else this.paint('skillCircles' + i, c, ''); }
      learn.hidden = custom || skillsHidden || !this.visible('learnBadge') || !selection?.skillPoints || i >= 7;
      auto.hidden = custom || skillsHidden || !modVis || !c?.altId || i >= count;
    }
    if (this.nodes.get('skillPageCircle')) this.nodes.get('skillPageCircle')!.hidden = custom || skillsHidden || !this.visible('combat');
    if (this.nodes.get('skillPageCircle') && this.rpg) this.nodes.get('skillPageCircle')!.textContent = `${this.page + 1}/${Math.max(1, Math.ceil(card.length / count))}页`;

    // Learning orb, badge and open learning bar (single-row layout left of the orb).
    const learnBtn = this.nodes.get('learnButtonRect') as HTMLButtonElement;
    const badge = this.nodes.get('learnBadgeRect') as HTMLButtonElement;
    const learnVisible = this.visible('learnButton') && (custom || !skillsHidden);
    if (learnBtn) { learnBtn.hidden = !learnVisible; learnBtn.textContent = this.learnOpen ? '返回' : '学习'; }
    if (badge) { badge.hidden = !learnVisible || !this.visible('learnBadge') || !(selection?.skillPoints || 0); badge.textContent = selection?.skillPoints ? String(selection.skillPoints) : ''; }
    const learnCmds = this.learnOpen ? this.learnList() : [];
    const learnGeom = this.layoutW && this.layoutH ? rpgLearningGeometry(this.layoutW, this.layoutH, st, Math.max(1, learnCmds.length), { layout: this.layoutState() }) : null;
    if (learnGeom) {
      if (learnBtn) this.placeBox(learnBtn, learnGeom.orb);
      if (badge) this.placeBox(badge, learnGeom.badge);
    }
    const learnCells = learnGeom?.cells ?? [];
    for (let i = 0; i < 12; i++) {
      const cell = this.nodes.get('learnCell' + i) as HTMLButtonElement; if (!cell) continue;
      const c = this.learnOpen && this.visible('learnBar') && i < learnCells.length ? learnCmds[i] : undefined;
      cell.hidden = !c; if (!c) continue;
      cell.dataset.index = String(i); this.placeBox(cell, learnCells[i]); this.paint('learnCell' + i, c, String(i + 1));
    }

    // Inventory texts and footer states.
    const invCustom = custom;
    if (this.nodes.get('inventoryHeaderRect')) this.nodes.get('inventoryHeaderRect')!.textContent = invCustom ? '英雄包' : this.bagCollapsed ? '背包 ▸' : '背包 ▾';
    if (this.nodes.get('inventoryCollapseBtn')) { const n = this.nodes.get('inventoryCollapseBtn')!; n.hidden = invCustom || !this.visible('inventory'); n.textContent = this.bagCollapsed ? '▸' : '▾'; }
    if (this.nodes.get('inventoryFooterQuickBtn')) this.nodes.get('inventoryFooterQuickBtn')!.textContent = invCustom ? '快施:开' : st.rpgQuickCast ? '快施:开' : '快施:关';
    if (this.nodes.get('inventoryFooterTransferBtn')) this.nodes.get('inventoryFooterTransferBtn')!.hidden = !invCustom && this.bagCollapsed || !this.visible('inventory');
    if (this.nodes.get('inventoryFooterQuickBtn')) this.nodes.get('inventoryFooterQuickBtn')!.hidden = !invCustom && this.bagCollapsed || !this.visible('inventory');
    const skToggle = this.nodes.get('skillToggleBtn'); if (skToggle) skToggle.textContent = custom ? 'LOL' : skillsHidden ? '技能:关' : '技能:开';
    const showPill = this.nodes.get('skillShowPill'); if (showPill) showPill.hidden = !skillsHidden;
    const stop = this.nodes.get('stopCircle'), hold = this.nodes.get('holdCircle');
    if (stop) stop.hidden = custom || skillsHidden || !this.visible('stop');
    if (hold) hold.hidden = custom || skillsHidden || !this.visible('hold');

    const items = this.driver?.inventory() ?? [];
    for (let i = 0; i < 6; i++) {
      const b = this.nodes.get('itemSlotRects' + i)!, it = items[i], bg = it?.icon ? `url("${it.icon}")` : '';
      b.hidden = (!invCustom && this.bagCollapsed) || !this.visible('inventory');
      if (b.style.backgroundImage !== bg) b.style.backgroundImage = bg;
      b.textContent = it?.cooldownLeft ? String(Math.ceil(it.cooldownLeft)) : it?.charges ? String(it.charges) : '';
      b.ariaLabel = it ? plain(it.name) : '空物品栏 ' + (i + 1);
    }
    // Active item-skill orbs (RPG only): usable, non-disabled inventory items in slot order.
    const usable = items.map((it, idx) => ({ it, idx })).filter(x => !!x.it && x.it.usable && !x.it.disabled && !x.it.patronView);
    this.itemOrbs = usable.map(x => x.idx);
    for (let i = 0; i < 6; i++) {
      const orb = this.nodes.get('itemSkillCircles' + i); if (!orb) continue;
      const entry = usable[i];
      orb.hidden = custom || skillsHidden || !this.visible('itemSkills') || !entry;
      if (!entry) continue;
      const it = entry.it!; const bg = it.icon ? `url("${it.icon}")` : '';
      if (orb.style.backgroundImage !== bg) orb.style.backgroundImage = bg;
      orb.textContent = it.cooldownLeft ? String(Math.ceil(it.cooldownLeft)) : it.charges ? String(it.charges) : '';
      orb.ariaLabel = plain(it.name);
    }

    if (this.rpg) {
      if (r) { this.nodes.get('goldPill')!.textContent = '金 ' + Math.floor(r.gold); this.nodes.get('lumberPill')!.textContent = '木 ' + Math.floor(r.lumber); this.nodes.get('foodPill')!.textContent = `人 ${r.foodUsed}/${r.foodMax}`; }
      this.nodes.get('statsBarRect')!.textContent = selection ? [`${plain(selection.properName || selection.name)}${selection.isHero ? ' · ' + selection.level + '级' : ''}`, `生命 ${Math.ceil(selection.hp)}/${selection.maxHp}　魔法 ${Math.floor(selection.mana)}/${selection.maxMana}`, `攻击 ${selection.damageMin}–${selection.damageMax}　护甲 ${selection.armorTotal.toFixed(1)}`, selection.isHero ? `力量 ${selection.strength}　敏捷 ${selection.agility}　智力 ${selection.intelligence}` : ''].join(NL) : '';
      const hero = this.driver?.heroBar()[0], portrait = this.nodes.get('heroPortraitRect')!; if (hero) { const url = this.driver?.blpUrl(hero.icon); portrait.style.backgroundImage = url ? `url("${url}")` : ''; }
      const npc = androidMatch?.nearby('neutral', 950)[0], button = this.nodes.get('npcInteractBtn')!; button.hidden = !npc || !this.visible('npc'); if (npc) button.textContent = plain(npc.name); this.refreshLoot();
    }
  }
  private isLearnableUnit(i: number): boolean {
    if (this.custom) return false;
    const c = this.commands()[this.page * this.slotCount() + i];
    return !!c && !c.disabled;
  }
  private paintLol(slot: number, c: CommandButton | undefined): void {
    const b = this.nodes.get('skillCircles' + slot); if (!b) return;
    this.paint('skillCircles' + slot, c, LOL_LETTERS[slot]);
    b.ariaLabel = c ? `${LOL_LETTERS[slot]} · ${plain(c.name)}` : LOL_LETTERS[slot];
  }
  private mountMinimap(): void { if (this.minimap || !this.active()) return; const el = document.querySelector<HTMLElement>('.hud-minimap'); if (!el?.parentNode) return; this.minimap = { el, parent: el.parentNode, next: el.nextSibling, style: el.style.cssText }; this.root.prepend(el); el.classList.add('kxxy-minimap'); this.place(el, 'minimapRect'); this.module(el, 'minimap'); }
  private restoreMinimap(): void { if (!this.minimap) return; const { el, parent, next, style } = this.minimap; if (next?.parentNode === parent) parent.insertBefore(el, next); else parent.appendChild(el); el.style.cssText = style; el.classList.remove('kxxy-minimap'); el.hidden = false; this.minimap = null; }
  release(): void { this.stopStick(); this.action = null; this.info.hidden = true; this.driver?.followSelection(false); this.followUntil = 0; this.root.querySelectorAll('.pressed').forEach(e => e.classList.remove('pressed')); const cancel = this.nodes.get(this.rpg ? 'cancelCircle' : 'CANCEL'); if (cancel) cancel.hidden = true; }
}
