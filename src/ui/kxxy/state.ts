// RtsOverlayState at KXXY 0.5.921 (62305762): six schemes, per-mode ModeProfiles and
// RpgHudLayout v2 (30 modules, learning config, LOL's independent layout). Old saved
// states (Moba scheme, v1 RPG layouts) are migrated the way ControlScheme.parse and
// RpgHudLayout.read migrate them.
export const PAN_RANGE = [.2, 4] as const;
export const ZOOM_RANGE = [.35, 5] as const;
export const HAPTIC_RANGE = [0, 3] as const;
export const ASPECT_NAMES = ['铺满', '16:9', '16:10', '4:3'] as const;
export const RENDER_SCALES = [100, 85, 75, 60, 50] as const;

/** ControlScheme values in enum order; CUSTOM is the LOL scheme in the sixth slot. */
export type Scheme = 'Mouse' | 'Touch' | 'RTS' | 'Rpg' | 'AutoLR' | 'Custom';
export const SCHEMES: readonly Scheme[] = ['Mouse', 'Touch', 'RTS', 'Rpg', 'AutoLR', 'Custom'];
export type ProfileScheme = 'RTS' | 'Rpg' | 'AutoLR' | 'Custom';
export const PROFILE_SCHEMES: readonly ProfileScheme[] = ['RTS', 'Rpg', 'AutoLR', 'Custom'];
export const isRpgLike = (scheme: Scheme): boolean => scheme === 'Rpg' || scheme === 'Custom';
export const supportsEnhancedOverlay = (scheme: Scheme): boolean =>
  scheme === 'RTS' || scheme === 'Rpg' || scheme === 'AutoLR' || scheme === 'Custom';
/** ControlScheme.parse: "LOL" is CUSTOM and the old "Moba" value migrates to RPG. */
export function parseScheme(value: unknown, fallback: Scheme): Scheme {
  if (typeof value !== 'string') return fallback;
  const text = value.trim().toLowerCase();
  if (text === 'lol') return 'Custom';
  if (text === 'moba') return 'Rpg';
  for (const scheme of SCHEMES) if (scheme.toLowerCase() === text) return scheme;
  return fallback;
}

/** RtsOverlayState/RpgHudLayout wire format (0.5.921). `w`/`h` are widthScale/heightScale. */
export interface ModuleConfig { dx: number; dy: number; s: number; w?: number; h?: number; a: number; v: boolean }
export interface LearningConfig { pageSize: number; direction: number; spacing: number; autoOpen: boolean }
export interface RpgCommand { id: string; l: string; c: string; x: number; y: number; s: number; a: number; v: boolean }
export interface RpgLayoutState { v?: number; modules: Record<string, ModuleConfig>; commands: RpgCommand[]; learning?: LearningConfig }
export interface ModeProfile {
  groupBarVisible: boolean; shiftVisible: boolean; keyLayerVisible: boolean;
  healthBars?: boolean; damageFloatText?: boolean; healthBarColors?: number[][];
}
export interface ControlsState {
  type: 'state'; scheme: Scheme;
  panSpeed: number; boxHoldMs: number; viewZoom: number; aspect: number; renderScale: number; right: boolean;
  groupBarVisible: boolean; shiftVisible: boolean; rpgJoystickScale: number; rpgJoystickDeadzone: number;
  keyLayerVisible?: boolean; haptic?: number; rpgCompactStats?: boolean; editingControls?: boolean;
  rpgFollowHoldSec: number; rpgQuickCast: boolean; rpgInventoryCollapsed: boolean; rpgMultiboardHidden: boolean;
  rpgAutoAttack?: boolean; rpgAutoChase?: boolean; rpgRangeIndicators?: boolean; rpgSkillsHidden?: boolean;
  rpgDefaultCameraLocked?: boolean; rpgMinimapEnemies?: boolean; rpgPreciseAttack?: boolean;
  rpgHealthBars?: boolean; rpgDamageFloatText?: boolean; rpgHealthBarColors?: number[][];
  rpgZoomPresets?: number[]; customSkillKeys?: number[];
  profiles?: Record<ProfileScheme, ModeProfile>;
  minimapCreeps?: boolean;
  rpgCustomCommands: string; targetPriority: number; creepPriority: number; invertScreenDrag: boolean;
  rpgLayout: RpgLayoutState; customRpgLayout?: RpgLayoutState;
}

/** RpgHudLayout.allModuleIds() in 0.5.921: 30 modules (skills and LOL utility split out of combat). */
export const RPG_MODULE_IDS = [
  'minimap', 'units', 'topActions', 'topResources', 'topMenu', 'inventory', 'pickup', 'lootDrawer',
  'stop', 'hold', 'npc', 'shop', 'targetLock', 'joystick', 'classicStats', 'recall', 'combat',
  'learnButton', 'learnBar', 'learnBadge', 'passiveBar', 'itemSkills',
  'skill1', 'skill2', 'skill3', 'skill4', 'skillG', 'skillC', 'skillF', 'skillD',
] as const;
export const RPG_SKILL_MODULES = ['skill1', 'skill2', 'skill3', 'skill4'] as const;
export const LOL_UTILITY_MODULES = ['skillG', 'skillC', 'skillF', 'skillD'] as const;
/** RpgHudLayout.lolDefaultLayout hides these four for the LOL scheme. */
export const LOL_DEFAULT_HIDDEN = ['stop', 'hold', 'itemSkills', 'passiveBar'] as const;
/** LOL's permanent combat/inventory/skill cells cannot be hidden by an old RPG layout (forLol). */
export const LOL_PERMANENT_MODULES = [
  'combat', 'inventory', 'skill1', 'skill2', 'skill3', 'skill4', 'skillG', 'skillC', 'skillF', 'skillD',
] as const;
export const DEFAULT_LEARNING: LearningConfig = { pageSize: 4, direction: 0, spacing: .12, autoOpen: true };
export const DEFAULT_RPG_COMMANDS = 'hg,qb,cx,++,--,-clear,zisha,hc';
export const RPG_HEALTH_BAR_GROUPS = 4;
export const RPG_HEALTH_BAR_STOPS = 3;
export const DEFAULT_ZOOM_PRESETS = [.65, 1, 1.65, 2.2, 3];
/** LolCommandGrid.keys(): Q W E R G C F D from libGDX Input.Keys. */
export const LOL_SKILL_KEYS = [45, 51, 33, 46, 35, 31, 34, 32] as const;

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const numberIn = (value: unknown, fallback: number, min: number, max: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const boolIn = (value: unknown, fallback: boolean): boolean => typeof value === 'boolean' ? value : fallback;

export const defaultModule = (): ModuleConfig => ({ dx: 0, dy: 0, s: 1, w: 1, h: 1, a: 1, v: true });
function readModule(raw: unknown): ModuleConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  return {
    dx: numberIn(r.dx, 0, -.85, .85), dy: numberIn(r.dy, 0, -.85, .85),
    s: numberIn(r.s, 1, .65, 1.45), w: numberIn(r.w, 1, .5, 2), h: numberIn(r.h, 1, .5, 2),
    a: numberIn(r.a, 1, .25, 1), v: boolIn(r.v, true),
  };
}
function readCommand(raw: unknown): RpgCommand | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : '';
  if (!id) return null;
  const label = typeof r.l === 'string' && r.l.trim() ? r.l.trim() : '指令';
  const command = typeof r.c === 'string' ? r.c.trim() : '';
  return {
    id, l: label, c: command,
    x: numberIn(r.x, .58, .03, .97), y: numberIn(r.y, .12, .04, .96),
    s: numberIn(r.s, 1, .65, 1.45), a: numberIn(r.a, 1, .25, 1), v: boolIn(r.v, true),
  };
}
export function readLearning(raw: unknown): LearningConfig {
  const r = object(raw);
  return {
    pageSize: Math.round(numberIn(r.pageSize, DEFAULT_LEARNING.pageSize, 2, 8)),
    direction: Math.round(numberIn(r.direction, DEFAULT_LEARNING.direction, 0, 2)),
    spacing: numberIn(r.spacing, DEFAULT_LEARNING.spacing, 0, .5),
    autoOpen: boolIn(r.autoOpen, DEFAULT_LEARNING.autoOpen),
  };
}
const LEGACY_COMMANDS: readonly RpgCommand[] = [
  { id: 'cmd_hg', l: 'hg', c: 'hg', x: .578, y: .088, s: 1, a: 1, v: true },
  { id: 'cmd_qb', l: 'qb', c: 'qb', x: .632, y: .088, s: 1, a: 1, v: true },
  { id: 'cmd_esc', l: 'ESC', c: '__ESC__', x: .578, y: .172, s: 1, a: 1, v: true },
  { id: 'cmd_cx', l: 'cx', c: 'cx', x: .632, y: .172, s: 1, a: 1, v: true },
];
const untouchedLegacy = (c: RpgCommand): boolean => LEGACY_COMMANDS.some(o =>
  o.id === c.id && o.l === c.l && o.c === c.c && o.x === c.x && o.y === c.y && o.s === c.s && o.a === c.a && o.v === c.v);

/** RpgHudLayout.read: v1 layouts split their old combat config into the missing skills; untouched
 * legacy command buttons are dropped; every id is present in allModuleIds order. */
export function normalizeRpgLayout(raw: unknown, base?: RpgLayoutState): RpgLayoutState {
  const r = object(raw);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base ? copy(base) : {
    v: 2, modules: Object.fromEntries(RPG_MODULE_IDS.map(id => [id, defaultModule()])), commands: [], learning: { ...DEFAULT_LEARNING },
  };
  const version = typeof r.v === 'number' && Number.isFinite(r.v) ? r.v : 1;
  const rawModules = object(r.modules);
  const hasModules = Object.keys(rawModules).length > 0;
  const combat = readModule(rawModules.combat);
  const modules: Record<string, ModuleConfig> = {};
  for (const id of RPG_MODULE_IDS) {
    let cfg = readModule(rawModules[id]);
    if (!cfg && hasModules && ((RPG_SKILL_MODULES as readonly string[]).includes(id) || (LOL_UTILITY_MODULES as readonly string[]).includes(id))) {
      cfg = combat ? { ...combat } : null;
    }
    modules[id] = cfg ?? defaultModule();
  }
  let commands = Array.isArray(r.commands) ? r.commands.map(readCommand).filter((c): c is RpgCommand => !!c) : [];
  if (version < 2) commands = commands.filter(c => !untouchedLegacy(c));
  return { v: 2, modules, commands, learning: readLearning(r.learning) };
}
/** RpgHudLayout.forLol: LOL keeps its eight skill cells and combat/inventory visible. */
export function forLol(layout: RpgLayoutState): RpgLayoutState {
  const out = copy(layout);
  for (const id of LOL_PERMANENT_MODULES) if (out.modules[id]) out.modules[id].v = true;
  return out;
}
export function lolDefaultLayout(base: RpgLayoutState): RpgLayoutState {
  const out = copy(base);
  for (const id of LOL_DEFAULT_HIDDEN) if (out.modules[id]) out.modules[id].v = false;
  return out;
}

function readColors(raw: unknown, fallback: number[][]): number[][] {
  if (!Array.isArray(raw) || raw.length !== RPG_HEALTH_BAR_GROUPS) return copy(fallback);
  const out: number[][] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length !== RPG_HEALTH_BAR_STOPS || row.some(v => typeof v !== 'number' || !Number.isFinite(v))) return copy(fallback);
    out.push(row.map(v => (v as number) | 0xff000000));
  }
  return out;
}
function readZoomPresets(raw: unknown, fallback: number[]): number[] {
  if (!Array.isArray(raw)) return [...fallback];
  const valid: number[] = [];
  for (const value of raw) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const clamped = Math.max(ZOOM_RANGE[0], Math.min(ZOOM_RANGE[1], value));
    if (!valid.some(existing => Math.abs(existing - clamped) < .02)) valid.push(clamped);
  }
  if (!valid.length) return [...fallback];
  return valid.sort((a, b) => a - b);
}
const readProfile = (raw: unknown, fallback: ModeProfile): ModeProfile => {
  const r = object(raw);
  return {
    groupBarVisible: boolIn(r.groupBarVisible, fallback.groupBarVisible),
    shiftVisible: boolIn(r.shiftVisible, fallback.shiftVisible),
    keyLayerVisible: boolIn(r.keyLayerVisible, fallback.keyLayerVisible),
    healthBars: boolIn(r.healthBars, fallback.healthBars ?? true),
    damageFloatText: boolIn(r.damageFloatText, fallback.damageFloatText ?? true),
    healthBarColors: readColors(r.healthBarColors, fallback.healthBarColors ?? [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]),
  };
};

/** Reads any saved RtsOverlayState (including pre-0.5.921 Moba/v1 states) onto a known-good base. */
export function normalizeState(raw: unknown, base: ControlsState): ControlsState {
  const r = object(raw);
  const out: ControlsState = { ...copy(base), ...copy(r) } as ControlsState;
  delete (out as unknown as Record<string, unknown>).editingControls;
  out.type = 'state';
  out.scheme = parseScheme(r.scheme, base.scheme);
  out.panSpeed = numberIn(r.panSpeed, base.panSpeed, PAN_RANGE[0], PAN_RANGE[1]);
  out.boxHoldMs = Math.round(numberIn(r.boxHoldMs, base.boxHoldMs, 120, 500));
  out.viewZoom = numberIn(r.viewZoom, base.viewZoom, ZOOM_RANGE[0], ZOOM_RANGE[1]);
  out.aspect = numberIn(r.aspect, base.aspect, 0, 4 / 3);
  out.renderScale = numberIn(r.renderScale, base.renderScale, 50, 100);
  out.right = boolIn(r.right, base.right);
  out.haptic = Math.round(numberIn(r.haptic, base.haptic ?? 2, HAPTIC_RANGE[0], HAPTIC_RANGE[1]));
  out.rpgJoystickScale = numberIn(r.rpgJoystickScale, base.rpgJoystickScale, 1.2, 3.6);
  out.rpgJoystickDeadzone = numberIn(r.rpgJoystickDeadzone, base.rpgJoystickDeadzone, 0, .25);
  out.rpgFollowHoldSec = numberIn(r.rpgFollowHoldSec, base.rpgFollowHoldSec, 0, 10);
  for (const key of ['rpgCompactStats', 'rpgQuickCast', 'rpgInventoryCollapsed', 'rpgMultiboardHidden',
    'rpgAutoAttack', 'rpgAutoChase', 'rpgRangeIndicators', 'rpgSkillsHidden', 'rpgDefaultCameraLocked',
    'rpgMinimapEnemies', 'rpgPreciseAttack', 'rpgHealthBars', 'rpgDamageFloatText', 'minimapCreeps'] as const) {
    out[key] = boolIn((r as Record<string, unknown>)[key], base[key] ?? false);
  }
  out.targetPriority = Math.round(numberIn(r.targetPriority, base.targetPriority, 0, 2));
  out.creepPriority = Math.round(numberIn(r.creepPriority, base.creepPriority, 0, 2));
  out.invertScreenDrag = boolIn(r.invertScreenDrag, base.invertScreenDrag);
  out.rpgCustomCommands = typeof r.rpgCustomCommands === 'string' && r.rpgCustomCommands.trim() ? r.rpgCustomCommands.trim() : base.rpgCustomCommands;
  out.minimapCreeps = boolIn(r.minimapCreeps, base.minimapCreeps ?? true);

  const fallbackColors = base.rpgHealthBarColors ?? [
    [0xffe34d43, 0xffffd34d, 0xff43d17a], [0xffb92f3a, 0xffffc247, 0xffff5964],
    [0xffb94731, 0xffffbd4a, 0xffff982e], [0xffb81e24, 0xffd92b38, 0xffee4a54],
  ];
  const baseProfile = (groupBarVisible: boolean, shiftVisible: boolean, keyLayerVisible: boolean, healthBars: boolean, damageFloatText: boolean): ModeProfile => ({
    groupBarVisible, shiftVisible, keyLayerVisible, healthBars, damageFloatText, healthBarColors: copy(fallbackColors),
  });
  const profiles: Record<ProfileScheme, ModeProfile> = base.profiles ? copy(base.profiles) : {
    RTS: baseProfile(base.groupBarVisible, base.shiftVisible, base.keyLayerVisible ?? true, true, true),
    Rpg: baseProfile(true, true, false, base.rpgHealthBars ?? true, base.rpgDamageFloatText ?? true),
    AutoLR: baseProfile(true, true, true, true, true),
    Custom: baseProfile(true, true, false, true, true),
  };
  if (r.profiles && typeof r.profiles === 'object' && !Array.isArray(r.profiles)) {
    const saved = r.profiles as Record<string, unknown>;
    for (const scheme of PROFILE_SCHEMES) {
      profiles[scheme] = readProfile(saved[scheme], base.profiles?.[scheme] ?? profiles[scheme]);
    }
  } else {
    // Legacy states kept one visibility set at the top level; it belonged to RTS.
    profiles.RTS = readProfile({ ...profiles.RTS, groupBarVisible: r.groupBarVisible, shiftVisible: r.shiftVisible, keyLayerVisible: r.keyLayerVisible,
      healthBars: r.rpgHealthBars, damageFloatText: r.rpgDamageFloatText, healthBarColors: r.rpgHealthBarColors }, profiles.RTS);
  }
  out.profiles = profiles;
  out.groupBarVisible = profiles.RTS.groupBarVisible;
  out.shiftVisible = profiles.RTS.shiftVisible;
  out.keyLayerVisible = profiles.RTS.keyLayerVisible;
  out.rpgHealthBars = profiles.Rpg.healthBars;
  out.rpgDamageFloatText = profiles.Rpg.damageFloatText;
  out.rpgHealthBarColors = copy(profiles.Rpg.healthBarColors ?? fallbackColors);
  out.rpgZoomPresets = readZoomPresets(r.rpgZoomPresets, base.rpgZoomPresets ?? DEFAULT_ZOOM_PRESETS);
  // LolCommandGrid.keys() is fixed across maps; setCustomSkillKeys ignores any stored value.
  out.customSkillKeys = [...(base.customSkillKeys ?? LOL_SKILL_KEYS)];
  out.rpgLayout = normalizeRpgLayout(r.rpgLayout, base.rpgLayout);
  out.customRpgLayout = forLol(normalizeRpgLayout(r.customRpgLayout, base.customRpgLayout ?? lolDefaultLayout(base.rpgLayout)));
  return out;
}
