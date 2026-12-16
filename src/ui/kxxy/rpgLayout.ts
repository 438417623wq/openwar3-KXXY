// Ported from KXXY 0.5.921 (62305762) MeleeUIRpg.ensureLayout and RpgHudLayout geometry.
// AGPL-3.0; see android/CONTROLS-SOURCE.md. All geometry and module offsets retained.
// Coordinates are y-up (measured from the bottom), as the Java layout methods return them.
import { LOL_SKILL_KEYS, type ControlsState, type ModuleConfig, type RpgLayoutState } from './state';
export interface Box { x: number; y: number; w: number; h: number; cx: number; cy: number; r: number }
export interface RpgBoxOptions {
  /** The layout being edited/drawn; defaults to the scheme's own (customRpgLayout for CUSTOM). */
  layout?: RpgLayoutState;
  /** Nearby loot rows (0..6) the drawer holds. Java recomputes the drawer for the live count. */
  lootCount?: number;
}
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const SKILL_ANGLES = [186, 154, 122, 88];
const EXTRA_SKILL_ANGLES = [170, 138, 106];
const LOL_SKILL_MODULES = ['skillG', 'skillC', 'skillF', 'skillD'];
const ZERO: Box = { x: 0, y: 0, w: 0, h: 0, cx: 0, cy: 0, r: 0 };

// RpgHudLayout.learningGeometry's default overlaps the permanent LOL R cell (88°).
// Use the editor's .016 gap at the right edge for the untouched button only.
export function learnDefaultOffset(width: number, height: number, buttonScale: number): number {
  return Math.min(width, height) * (.22 - .09 * buttonScale - .016) / Math.max(1, width);
}
function learnX(width: number, scale: number, size: number, custom: boolean, dx: number, dy: number): number {
  const x = custom && !dx && !dy ? width - size - scale * .016 : width - scale * .22 + dx * width;
  return clamp(x, 0, Math.max(0, width - size));
}

export function rpgLayout(W: number, H: number, state: ControlsState, opts: RpgBoxOptions = {}): Record<string, Box> {
  const s = Math.min(W, H);
  const custom = state.scheme === 'Custom';
  const layout = opts.layout ?? (custom ? state.customRpgLayout ?? state.rpgLayout : state.rpgLayout);
  const rects: Record<string, Box> = {};
  const module = (id: string): { dx: number; dy: number; scale: number; alpha: number; visible: boolean; widthScale: number; heightScale: number } => {
    const m: ModuleConfig | undefined = layout?.modules?.[id];
    return { dx: m?.dx ?? 0, dy: m?.dy ?? 0, scale: m?.s ?? 1, alpha: m?.a ?? 1, visible: m?.v ?? true, widthScale: m?.w ?? 1, heightScale: m?.h ?? 1 };
  };
  const set = (id: string, x: number, y: number, a: number, b?: number) => {
    rects[id] = b === undefined
      ? { x: x - a, y: y - a, w: a * 2, h: a * 2, cx: x, cy: y, r: a }
      : { x, y, w: a, h: b, cx: x + a / 2, cy: y + b / 2, r: 0 };
  };
  const setBox = (id: string, box: Box) => { rects[id] = box; };

  // RpgHudLayout.recallGeometry
  const mRecall = module('recall');
  {
    const rw = s * .075 * mRecall.scale * mRecall.widthScale;
    const rh = s * .095 * mRecall.scale * mRecall.heightScale;
    const rx = clamp(W * .375 + Math.min(W * .30, s * .66) * .5 + s * .012 + mRecall.dx * W, 0, Math.max(0, W - rw));
    const ry = clamp(s * .035 + mRecall.dy * H, 0, Math.max(0, H - rh));
    set('recallRect', rx, ry, rw, rh);
  }

  // ① Top-left minimap.
  {
    const m = module('minimap');
    const mmW = Math.min(W * .155, s * .32) * m.scale;
    const mmH = s * .315 * m.scale;
    const mmX = clamp(W * .014 + m.dx * W, 0, Math.max(0, W - mmW));
    const mmY = clamp(H - H * .022 - mmH + m.dy * H, 0, Math.max(0, H - mmH));
    set('minimapRect', mmX, mmY, mmW, mmH);
    set('pingBtn', mmX + mmW - s * .068 * m.scale, mmY + s * .008, s * .060 * m.scale, s * .036 * m.scale);
  }

  // ②③ Hero & Warehouse & Transfer / Follow.
  {
    const m = module('units');
    const uSc = m.scale;
    const portW = s * .102 * uSc, portH = s * .114 * uSc;
    const portX = W * .014 + m.dx * W;
    const portY = H - H * .022 - s * .315 - s * .016 - portH + m.dy * H;
    set('heroPortraitRect', portX, portY, portW, portH);
    set('warehousePortraitRect', portX + portW + s * .010 * uSc, portY, portW, portH);
    const sideBtnX = rects.warehousePortraitRect.x + portW + s * .010 * uSc;
    const sideBtnW = s * .098 * uSc, sideBtnH = (portH - s * .010 * uSc) * .5;
    set('transferBtn', sideBtnX, portY + sideBtnH + s * .010 * uSc, sideBtnW, sideBtnH);
    set('cameraLockBtn', sideBtnX, portY, sideBtnW, sideBtnH);
  }

  // ⑩ Top Pills — A: Quests / Allies / Chat / Zoom.
  {
    const m = module('topActions'), sc = m.scale;
    const pillH = s * .068 * sc, taX = W * .178 + m.dx * W, taY = H - H * .022 - pillH + m.dy * H;
    const gap = s * .009 * sc;
    set('questBtn', taX, taY, s * .088 * sc, pillH);
    set('alliesBtn', rects.questBtn.x + rects.questBtn.w + gap, taY, s * .082 * sc, pillH);
    set('chatBtn', rects.alliesBtn.x + rects.alliesBtn.w + gap, taY, s * .082 * sc, pillH);
    set('zoomBtn', rects.chatBtn.x + rects.chatBtn.w + gap, taY, s * .108 * sc, pillH);
  }

  // ⑧ Top Pills — C: Skill Toggle + Multiboard toggle + Menu.
  {
    const m = module('topMenu'), sc = m.scale;
    const tmH = s * .068 * sc, menuW = s * .114 * sc, skToggleW = s * .096 * sc, mbW = s * .096 * sc, tmGap = s * .008 * sc;
    const tmRight = W - W * .014 + m.dx * W, tmY = H - H * .022 - tmH + m.dy * H;
    set('menuBtn', tmRight - menuW, tmY, menuW, tmH);
    set('skillToggleBtn', rects.menuBtn.x - tmGap - skToggleW, tmY, skToggleW, tmH);
    set('multiboardBtn', rects.skillToggleBtn.x - tmGap - mbW, tmY, mbW, tmH);
  }

  // ⑩ Top Pills — B: Gold / Lumber / Food, anchored to the right block.
  {
    const m = module('topResources'), sc = m.scale;
    const resH = s * .068 * sc, gap = s * .008 * sc;
    const goldW = s * .128 * sc, lumberW = s * .104 * sc, foodW = s * .108 * sc;
    const blockW = goldW + lumberW + foodW + gap * 2;
    const resX = rects.multiboardBtn.x - s * .014 - blockW + m.dx * W;
    const resY = H - H * .022 - resH + m.dy * H;
    set('goldPill', resX, resY, goldW, resH);
    set('lumberPill', rects.goldPill.x + goldW + gap, resY, lumberW, resH);
    set('foodPill', rects.lumberPill.x + lumberW + gap, resY, foodW, resH);
  }

  // ⑨ Redesigned HoK-style right inventory: integrated Hero/Warehouse tab + collapse + footer.
  {
    const m = module('inventory'), iSc = m.scale;
    const collapsed = !custom && state.rpgInventoryCollapsed;
    const slotSize = s * .068 * iSc, slotGap = s * .008 * iSc, invPad = s * .010 * iSc;
    const invHeaderH = s * .046 * iSc, invFooterH = s * .036 * iSc;
    const cols = custom ? 3 : 2, rows = 6 / cols;
    const invW = slotSize * cols + slotGap * (cols - 1) + invPad * 2;
    const invH = collapsed ? invHeaderH : invHeaderH + slotSize * rows + slotGap * (rows - 1) + invFooterH + invPad * 2;
    const invX = W - W * .014 - invW + m.dx * W;
    const invTop = H - H * .022 - s * .072 + m.dy * H;
    const invY = invTop - invH;
    set('inventoryPanelRect', invX, invY, invW, invH);
    set('inventoryHeaderRect', invX, invTop - invHeaderH, invW, invHeaderH);
    const collapseW = s * .042 * iSc, tabInnerPad = s * .006 * iSc;
    const switchW = Math.max(s * .06, invW - collapseW - tabInnerPad * 3);
    const tabH = invHeaderH - tabInnerPad * 1.5, tabY = (invTop - invHeaderH) + tabInnerPad * .75;
    set('inventoryHeroTabRect', invX + tabInnerPad, tabY, switchW, tabH);
    set('inventoryCollapseBtn', invX + invW - collapseW - tabInnerPad, tabY, collapseW, tabH);
    for (let i = 0; i < 6; i++) {
      const row = Math.floor(i / cols), col = i % cols;
      const sx = invX + invPad + col * (slotSize + slotGap);
      const sy = invTop - invHeaderH - invPad * .7 - (row + 1) * slotSize - row * slotGap;
      set('itemSlotRects' + i, sx, sy, slotSize, slotSize);
    }
    const footerY = invY + invPad * .5, halfFootW = (invW - invPad * 2 - slotGap) * .5;
    set('inventoryFooterTransferBtn', invX + invPad, footerY, halfFootW, invFooterH);
    set('inventoryFooterQuickBtn', invX + invPad + halfFootW + slotGap, footerY, halfFootW, invFooterH);
  }

  // Editable Target Lock HUD & Camera Recenter pill.
  {
    const m = module('targetLock');
    const lockW = Math.min(W, s * .68 * m.scale * m.widthScale);
    const lockH = Math.min(H, s * .115 * m.scale * m.heightScale);
    const lockX = clamp(W * .5 - lockW * .5 + m.dx * W, 0, Math.max(0, W - lockW));
    const lockY = clamp(H - s * .165 + m.dy * H, 0, Math.max(0, H - lockH));
    set('targetLockRect', lockX, lockY, lockW, lockH);
    const lockPad = Math.max(3, lockH * .085), lockPortSz = Math.max(1, lockH - lockPad * 2);
    const lockMainW = Math.max(1, lockW - lockPortSz - lockPad * 3.2);
    const lockRowH = Math.max(10, (lockH - lockPad * 2) * .24);
    const unlockW = Math.min(lockMainW * .32, Math.max(lockRowH * 2.5, s * .068 * m.scale));
    const unlockH = Math.max(lockRowH * .92, s * .022 * m.scale);
    set('targetUnlockBtn', lockX + lockPad + lockMainW - unlockW, lockY + lockH - lockPad - unlockH, unlockW, unlockH);
    const recW = s * .21, recH = s * .052;
    set('recenterCamBtn', W * .5 - recW * .5, H - s * .230, recW, recH);
  }

  // ⑦ Combat Cluster (Attack orb + golden fan + satellites).
  {
    const mCombat = module('combat'), cSc = mCombat.scale;
    const atkR = s * .098 * cSc;
    const atkCx = W - s * .195 * cSc + mCombat.dx * W;
    const atkCy = s * .182 * cSc + mCombat.dy * H;
    set('attackCircle', atkCx, atkCy, atkR);

    const skillGeometry = (slot: number): [number, number, number] => {
      const m = module('skill' + (slot + 1));
      const u = s * m.scale;
      const angle = SKILL_ANGLES[slot] * Math.PI / 180;
      const r = u * (slot === 3 ? .065 : .058), margin = r * 1.15;
      return [
        clamp(W - u * .195 + Math.cos(angle) * u * .302 + m.dx * W, margin, Math.max(margin, W - margin)),
        clamp(u * .182 + Math.sin(angle) * u * .302 + m.dy * H, margin, Math.max(margin, H - margin)),
        r,
      ];
    };
    const extraSkillGeometry = (extraIndex: number): [number, number, number] => {
      const u = s * mCombat.scale;
      const cx0 = W - u * .195 + mCombat.dx * W, cy0 = u * .182 + mCombat.dy * H;
      const angle = EXTRA_SKILL_ANGLES[Math.max(0, Math.min(2, extraIndex))] * Math.PI / 180;
      const ringR = u * .435, radius = u * .047, margin = radius * 1.15;
      return [
        clamp(cx0 + Math.cos(angle) * ringR, margin, Math.max(margin, W - margin)),
        clamp(cy0 + Math.sin(angle) * ringR, margin, Math.max(margin, H - margin)),
        radius,
      ];
    };
    const lolSkillGeometry = (slot: number): [number, number, number] => {
      if (slot < 4) return skillGeometry(slot);
      const m = module(LOL_SKILL_MODULES[slot - 4]);
      const u = s * m.scale, radius = u * .043;
      const right = W - u * .10 + m.dx * W;
      const x = right - (3 - (slot - 4)) * u * .115;
      const y = u * .62 + m.dy * H;
      const margin = radius * 1.15;
      return [
        clamp(x, margin, Math.max(margin, W - margin)),
        clamp(y, margin, Math.max(margin, H - margin)),
        radius,
      ];
    };
    const badgeScale = module('learnBadge').scale;
    const slotCount = custom ? 8 : 7;
    for (let i = 0; i < slotCount; i++) {
      const [cx, cy, r] = custom ? lolSkillGeometry(i) : i < 4 ? skillGeometry(i) : extraSkillGeometry(i - 4);
      set('skillCircles' + i, cx, cy, r);
      set('learnCircles' + i, cx + r * .72, cy + r * .72, r * .40 * badgeScale);
      set('autoCastCircles' + i, cx + r * .72, cy - r * .72, r * .40);
    }
    for (let i = 0; i < 6; i++) {
      const index = Math.max(0, Math.min(5, i)), col = index % 3, row = Math.floor(index / 3);
      const cfg = module('itemSkills');
      const orbR = s * .036 * cfg.scale, gap = orbR * .34;
      const barW = 3 * orbR * 2 + 2 * gap, barH = 2 * orbR * 2 + gap;
      const baseX = W - barW - s * .21, baseY = s * .45 - barH * .5;
      const bx = clamp(baseX + cfg.dx * W, 0, Math.max(0, W - Math.min(W, barW)));
      const by = clamp(baseY + cfg.dy * H, 0, Math.max(0, H - Math.min(H, barH)));
      if (i === 0) set('itemSkillBarRect', bx, by, Math.min(W, barW), Math.min(H, barH));
      const step = orbR * 2 + orbR * .34;
      // Java itemSkillBarGeometry clamps the bar before placing cells relative to its clamped origin.
      const cellCx = bx + orbR + col * step;
      const cellCy = (by + Math.min(H, barH)) - orbR - row * step;
      set('itemSkillCircles' + i, cellCx, cellCy, orbR);
    }

    const microR = s * .042 * cSc;
    set('minionCircle', atkCx - s * .132 * cSc, atkCy - s * .095 * cSc, microR);
    set('gateCircle', atkCx + s * .115 * cSc, atkCy + s * .138 * cSc, microR);

    const outerR = s * .44 * cSc;
    const mStop = module('stop');
    set('stopCircle', atkCx + Math.cos(154 * Math.PI / 180) * outerR + mStop.dx * W,
      atkCy + Math.sin(154 * Math.PI / 180) * outerR + mStop.dy * H, s * .042 * mStop.scale);
    const mHold = module('hold');
    set('holdCircle', atkCx + Math.cos(122 * Math.PI / 180) * outerR + mHold.dx * W,
      atkCy + Math.sin(122 * Math.PI / 180) * outerR + mHold.dy * H, s * .042 * mHold.scale);
    set('skillPageCircle', atkCx + Math.cos(100 * Math.PI / 180) * outerR,
      atkCy + Math.sin(100 * Math.PI / 180) * outerR, s * .045 * cSc);
    set('cancelCircle', atkCx - s * .44 * cSc, atkCy + s * .42 * cSc, s * .056 * cSc);
    const showSkW = s * .118 * cSc, showSkH = s * .050 * cSc;
    set('skillShowPill', atkCx - atkR - showSkW - s * .018 * cSc, atkCy + s * .04 * cSc, showSkW, showSkH);
  }

  // Learning orb + bar + badge.
  {
    const mButton = module('learnButton');
    const buttonSize = s * .09 * mButton.scale;
    const bx = learnX(W, s, buttonSize, custom, mButton.dx, mButton.dy);
    const by = clamp(s * .47 + mButton.dy * H, 0, Math.max(0, H - buttonSize));
    set('learnButtonRect', bx, by, buttonSize, buttonSize);
    const mBadge = module('learnBadge');
    const bw = s * .035 * mBadge.scale, bh = s * .035 * mBadge.scale;
    set('learnBadgeRect', clamp(bx + buttonSize - bw * .65, 0, Math.max(0, W - bw)),
      clamp(by + buttonSize - bh * .65, 0, Math.max(0, H - bh)), bw, bh);
  }

  // Pickup orb, list toggle and loot drawer.
  {
    const mCombat = module('combat'), pick = module('pickup');
    const radius = s * .054 * pick.scale, margin = radius * 1.2;
    const pickCx = clamp(W - s * mCombat.scale * (0.195 + 0.44 * 0.9945219) + (mCombat.dx + pick.dx) * W, margin, Math.max(margin, W - margin));
    const pickCy = clamp(s * mCombat.scale * (0.182 - 0.44 * 0.1045285) + (mCombat.dy + pick.dy) * H,
      radius + s * .055 * pick.scale, Math.max(radius + s * .055 * pick.scale, H - margin));
    set('pickupBtn', pickCx, pickCy, radius);
    const toggleW = s * .134 * pick.scale, toggleH = s * .044 * pick.scale;
    set('lootListBtn', clamp(pickCx - toggleW * .5, 0, Math.max(0, W - toggleW)),
      Math.max(s * .008, pickCy - radius - s * .050 * pick.scale), toggleW, toggleH);
    const loot = rpgLootGeometry(W, H, state, opts.lootCount ?? 0, opts);
    setBox('lootDrawerRect', loot.drawer);
    setBox('lootPetBtn', loot.pet);
    for (let i = 0; i < 6; i++) setBox('lootRowRects' + i, loot.rows[i]);
  }

  // Contextual NPC / Shop / Waygate interact button.
  {
    const m = module('npc');
    const npcW = Math.min(W, s * .21 * m.scale), npcH = Math.min(H, s * .064 * m.scale);
    set('npcInteractBtn', clamp(W * (.605 + m.dx), 0, Math.max(0, W - npcW)), clamp(H * (.545 + m.dy), 0, Math.max(0, H - npcH)), npcW, npcH);
  }

  // Shop panel bounds (RpgHudLayout.shopGeometry).
  {
    const m = module('shop');
    const x = W * .178;
    const baseW = Math.min(W - x - s * .025, Math.max(s * .90, Math.min(W * .51, W - x - s * .69)));
    const baseH = H * .65;
    const sc = Math.min(m.scale, Math.min(W / baseW, H / baseH));
    const w = baseW * sc, h = baseH * sc;
    set('shopRect', clamp(x + m.dx * W, 0, Math.max(0, W - w)), clamp(H * (.225 + m.dy), 0, Math.max(0, H - h)), w, h);
  }

  // ④ Bottom-left movement joystick.
  {
    const m = module('joystick');
    const joyRadius = s * (0.050 * state.rpgJoystickScale) * m.scale;
    const joyCx = Math.max(joyRadius + s * .038, W * .112 + m.dx * W);
    const joyCy = Math.max(joyRadius + s * .045, H * .225 + m.dy * H);
    set('joystickCircle', joyCx, joyCy, joyRadius);
  }

  // ⑤ Classic War3 bottom-center info panel.
  {
    const m = module('classicStats'), sSc = m.scale;
    const joy = rects.joystickCircle, pick = rects.pickupBtn;
    const statsX = Math.max(W * .375 - Math.min(W * .30, s * .66) * sSc * .5 + m.dx * W, joy.cx + joy.r + s * .012);
    const statsY = s * .018 + m.dy * H;
    const statsRoom = (pick.cx - pick.r) - s * .014 - statsX;
    const statsW = Math.max(s * .18, Math.min(Math.min(W * .30, s * .66) * sSc, statsRoom));
    const statsH = s * .185 * sSc;
    set('statsBarRect', statsX, statsY, statsW, statsH);
  }

  // ⑥ Custom text command buttons.
  for (const c of layout?.commands ?? []) {
    const bw = s * .095 * c.s, bh = s * .068 * c.s;
    set('command:' + c.id, c.x * W - bw / 2, c.y * H - bh / 2, bw, bh);
  }
  return rects;
}

/** RpgHudLayout.lootDrawerGeometry / lootRowGeometry plus the pet-pick button placed by MeleeUIRpg. */
export function rpgLootGeometry(W: number, H: number, state: ControlsState, count: number, opts: RpgBoxOptions = {}) {
  const s = Math.min(W, H);
  const custom = state.scheme === 'Custom';
  const layout = opts.layout ?? (custom ? state.customRpgLayout ?? state.rpgLayout : state.rpgLayout);
  const cfg = layout?.modules?.lootDrawer ?? { dx: 0, dy: 0, s: 1, a: 1, v: true };
  const sc = cfg.s ?? 1, margin = s * .018;
  const w = Math.min(W - margin * 2, s * .40 * sc);
  const rows = Math.max(0, Math.min(6, count));
  const h = s * sc * (0.073 + (rows === 0 ? 0.078 : rows * 0.066));
  const x = W - s * 1.125 + (cfg.dx ?? 0) * W;
  const maxHeight = s * sc * (0.073 + 6 * 0.066);
  const top = clamp(s * .50 + (cfg.dy ?? 0) * H, maxHeight + margin, H - margin);
  const dx = clamp(x, margin, Math.max(margin, W - w - margin));
  const dy = top - h;
  const drawer: Box = { x: dx, y: dy, w, h, cx: dx + w / 2, cy: dy + h / 2, r: 0 };
  const pet: Box = {
    x: dx + w - s * .128, y: dy + h - s * .054, w: s * .116, h: s * .042,
    cx: dx + w - s * .128 + s * .058, cy: dy + h - s * .054 + s * .021, r: 0,
  };
  const rowScale = s * sc;
  const rowsOut: Box[] = [];
  for (let i = 0; i < 6; i++) {
    const rowH = rowScale * .066;
    const rx = dx + rowScale * .012, ry = (dy + h) - rowScale * (0.065 + (i + 1) * 0.066);
    const rw = w - rowScale * .024;
    rowsOut.push({ x: rx, y: ry, w: rw, h: rowH, cx: rx + rw / 2, cy: ry + rowH / 2, r: 0 });
  }
  return { drawer, pet, rows: rowsOut };
}

/** RpgHudLayout.learningGeometry: the learning orb, badge, bar and its cells (single-row layout). */
export function rpgLearningGeometry(W: number, H: number, state: ControlsState, count: number, opts: RpgBoxOptions = {}) {
  const s = Math.min(W, H);
  const custom = state.scheme === 'Custom';
  const layout = opts.layout ?? (custom ? state.customRpgLayout ?? state.rpgLayout : state.rpgLayout);
  const m = (id: string) => layout?.modules?.[id] ?? { dx: 0, dy: 0, s: 1, a: 1, v: true };
  const button = m('learnButton');
  const buttonSize = s * .09 * (button.s ?? 1);
  const bx = learnX(W, s, buttonSize, custom, button.dx ?? 0, button.dy ?? 0);
  const by = clamp(s * .47 + (button.dy ?? 0) * H, 0, H - buttonSize);
  const orb: Box = { x: bx, y: by, w: buttonSize, h: buttonSize, cx: bx + buttonSize / 2, cy: by + buttonSize / 2, r: 0 };
  const badgeCfg = m('learnBadge');
  const badgeSize = s * .035 * (badgeCfg.s ?? 1);
  const badge: Box = {
    x: bx + buttonSize - badgeSize * .65, y: by + buttonSize - badgeSize * .65, w: badgeSize, h: badgeSize,
    cx: bx + buttonSize - badgeSize * .15, cy: by + buttonSize - badgeSize * .15, r: 0,
  };
  const n = Math.max(1, count);
  const barCfg = m('learnBar');
  const learning = layout?.learning;
  const dir = learning?.direction ?? 0; // 0 = left, 1 = right, 2 = up
  const gapRatio = Math.max(0.04, Math.min(0.45, learning?.spacing ?? 0.11));
  const pageSize = Math.max(2, Math.min(8, learning?.pageSize ?? 4));
  const margin = s * .03, orbGap = s * .018;
  const preferredSize = s * .098 * (barCfg.s ?? 1);
  if (dir === 1 || dir === 2) {
    const perLine = Math.min(n, pageSize);
    const avail = dir === 2 ? Math.max(s * .12, H - (by + buttonSize + orbGap) - margin) : Math.max(s * .12, W - (bx + buttonSize + orbGap) - margin);
    const maxFit = avail / (perLine + (perLine - 1) * gapRatio);
    const size = Math.max(s * .044, Math.min(preferredSize, maxFit));
    const step = size * (1 + gapRatio);
    const cells: Box[] = [];
    let minX = W, minY = H, maxX = 0, maxY = 0;
    for (let slot = 0; slot < count; slot++) {
      const line = Math.floor(slot / perLine), idx = slot % perLine;
      const cx = dir === 1
        ? clamp(bx + buttonSize + orbGap + idx * step + (barCfg.dx ?? 0) * W, margin, Math.max(margin, W - size - margin))
        : clamp(bx + (buttonSize - size) * .5 - line * step + (barCfg.dx ?? 0) * W, margin, Math.max(margin, W - size - margin));
      const cy = dir === 1
        ? clamp(by + (buttonSize - size) * .5 + line * step + (barCfg.dy ?? 0) * H, margin, Math.max(margin, H - size - margin))
        : clamp(by + buttonSize + orbGap + idx * step + (barCfg.dy ?? 0) * H, margin, Math.max(margin, H - size - margin));
      cells.push({ x: cx, y: cy, w: size, h: size, cx: cx + size / 2, cy: cy + size / 2, r: 0 });
      minX = Math.min(minX, cx); minY = Math.min(minY, cy); maxX = Math.max(maxX, cx + size); maxY = Math.max(maxY, cy + size);
    }
    const bw = Math.max(size, maxX - minX), bh = Math.max(size, maxY - minY);
    const bar: Box = { x: minX, y: minY, w: bw, h: bh, cx: minX + bw / 2, cy: minY + bh / 2, r: 0 };
    return { orb, badge, bar, cells };
  }
  const rightEdge = Math.max(margin + s * .08, bx - orbGap + (barCfg.dx ?? 0) * W);
  const availW = Math.max(s * .12, rightEdge - margin);
  const maxFitSize = availW / (n + (n - 1) * gapRatio);
  const size = Math.max(s * .044, Math.min(preferredSize, maxFitSize));
  const step = size * (1 + gapRatio);
  const totalW = n * size + (n - 1) * size * gapRatio;
  const startX = clamp(rightEdge - totalW, margin, Math.max(margin, W - totalW));
  const y = clamp(by + (buttonSize - size) * .5 + (barCfg.dy ?? 0) * H, 0, Math.max(0, H - size));
  const bar: Box = { x: startX, y, w: totalW, h: size, cx: startX + totalW / 2, cy: y + size / 2, r: 0 };
  const cells: Box[] = [];
  for (let slot = 0; slot < count; slot++) {
    const cx = startX + slot * step, cy = y;
    cells.push({ x: cx, y: cy, w: size, h: size, cx: cx + size / 2, cy: cy + size / 2, r: 0 });
  }
  return { orb, badge, bar, cells };
}

/** RpgHudLayout.passiveBarGeometry / passiveCellGeometry. */
export function rpgPassiveGeometry(W: number, H: number, state: ControlsState, count: number, opts: RpgBoxOptions = {}) {
  const s = Math.min(W, H);
  const custom = state.scheme === 'Custom';
  const layout = opts.layout ?? (custom ? state.customRpgLayout ?? state.rpgLayout : state.rpgLayout);
  const cfg = layout?.modules?.passiveBar ?? { dx: 0, dy: 0, s: 1, a: 1, v: true };
  const n = Math.max(1, count);
  const maxBarW = Math.min(W * .44, s * .62 * (cfg.s ?? 1));
  const gapRatio = .14, preferredCell = s * .062 * (cfg.s ?? 1), padX = s * .016, padY = s * .010;
  const cell = Math.max(s * .036, Math.min(preferredCell, (maxBarW - padX * 2) / (n + (n - 1) * gapRatio)));
  const w = n * cell + (n - 1) * cell * gapRatio + padX * 2, h = cell + padY * 2;
  const x = clamp(W * .43 + (cfg.dx ?? 0) * W - w * .5, s * .02, Math.max(s * .02, W - w - s * .02));
  const y = clamp(s * .148 + (cfg.dy ?? 0) * H, s * .02, Math.max(s * .02, H - h - s * .02));
  const bar: Box = { x, y, w, h, cx: x + w / 2, cy: y + h / 2, r: 0 };
  const cells: Box[] = [];
  const step = cell * (1 + gapRatio);
  for (let i = 0; i < n; i++) {
    const cx = x + padX + i * step, cy = y + padY;
    cells.push({ x: cx, y: cy, w: cell, h: cell, cx: cx + cell / 2, cy: cy + cell / 2, r: 0 });
  }
  return { bar, cells };
}

/** LolCommandGrid.KEYS order Q W E R G C F D and the two rows they read on the command card. */
export const LOL_COMMAND_LETTERS = 'QWERGCFD';
export const lolCommandKey = (slot: number): number => LOL_SKILL_KEYS[Math.max(0, Math.min(7, slot))];
export { ZERO as EMPTY_BOX };
