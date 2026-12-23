#!/usr/bin/env node
// The KXXY control defaults the iPhone opens with, GENERATED from the fork's own control sources.
//
//   node tools/kxxy-ios-defaults.mjs          rewrites src/ui/kxxy/iosDefaults.ts
//   node tools/tests/kxxy-ios-defaults-test.mjs     fails when that file is no longer what this builds
//
// The Android app's floating layer is Java (RtsOverlay and its editors). Its browser counterpart
// (src/ui/kxxy/browserOverlay.ts, the fork's own translation) needs what the native side would
// hand it: the control state, the layout book, the action catalog, the key themes and the
// icon pictures. On Android the loopback service asks KxxyControls.browserSnapshot() /
// browserIcons() for exactly that, in a WebView with Java behind it. The iPhone has no Java, so
// the same values are READ out of the same Java files here and committed as data:
//
//   - the catalog, key codes, themes, default key layer, control state and RPG layout are parsed
//     out of the sources (a number is the game's, never retyped);
//   - the key codes come from tools/kxxy-input-keys.json, which tools/kxxy-input-keys.mjs read
//     out of the libGDX jar the fork compiles against;
//   - each icon is the Android vector drawing translated stroke for stroke: RtsIcons.drawPath /
//     drawGlyph are replayed on an SVG path builder (24 by 24 box, 2.1 / 2.0 wide round stroke,
//     the 60-of-72 box the Android bitmap gives a 72 px picture), so a key wears the same mark.
//     The five word marks (ESC, TAB, SFT, CTL, ALT) and "?" are text, and their font is the
//     platform's: an iPhone draws them in its system face, not Roboto.
//
// KXXY is AGPL-3.0 (android/licenses/KXXY-AGPL-3.0.txt); these values and pictures are derived
// from it and stay under it. See android/CONTROLS-SOURCE.md.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const root = join(here, '..');
const JAVA = join(root, 'android/controls-source/java/com/etheller/warsmash');
const OUT = join(root, 'src/ui/kxxy/iosDefaults.ts');
const MANIFEST = join(here, 'kxxy-ios-sources.json');
const APK_LAUNCHER_DIR = join(root, 'android/controls-source/launcher');
const APK_LAUNCHER = ['index.html', 'launcher.css', 'launcher.js'];

/** What is read, in the order the header lists them. */
export const SOURCES = {
  catalog: 'input/touch/RtsKeyCatalog.java',
  binding: 'input/touch/RtsKeyBinding.java',
  skin: 'input/touch/RtsKeySkin.java',
  layout: 'input/touch/RtsKeyLayout.java',
  book: 'input/touch/RtsLayoutBook.java',
  state: 'input/touch/RtsOverlayState.java',
  scheme: 'input/touch/ControlScheme.java',
  rpg: 'input/touch/RpgHudLayout.java',
  palette: 'input/touch/RpgHealthBarPalette.java',
  lol: 'input/touch/LolCommandGrid.java',
  icons: 'android/RtsIcons.java',
  settings: 'android/RtsOverlaySettings.java',
  options: 'viewer5/handlers/w3x/ui/GameOptions.java',
  host: 'android/KxxyControls.java',
};

const read = (name) => readFileSync(join(JAVA, name), 'utf8');
const text = Object.fromEntries(Object.entries(SOURCES).map(([key, name]) => [key, read(name)]));
const must = (re, source, what) => {
  const m = re.exec(source);
  if (!m) throw new Error(`KXXY iOS defaults: cannot read ${what} from the Java sources`);
  return m;
};
const all = (re, source) => [...source.matchAll(re)];
const f32 = Math.fround;
const java = (literal) => {
  const s = literal.trim();
  if (s === 'true' || s === 'false') return s === 'true';
  if (s.startsWith('"')) return JSON.parse(s);
  return Number(s.replace(/f$/, ''));
};
/** A Java int written in hex may be past 0x7fffffff: that is how a negative ARGB reads in source. */
const int32 = (hex) => { const v = Number(hex); return v > 0x7fffffff ? v - 0x100000000 : v; };
const stringArray = (source, name) => all(/"([^"]*)"/g, must(new RegExp(`String\\[\\] ${name} = \\{([\\s\\S]*?)\\};`), source, name)[1]).map(m => m[1]);
const stringConstants = (source) => Object.fromEntries(all(/public static final String\s+(\w+)\s*=\s*"([^"]*)";/g, source).map(m => [m[1], m[2]]));

// --- the action catalog (RtsKeyCatalog) and the key each action sends (RtsKeyBinding) -----------------
const K = stringConstants(text.binding);
const GROUP = stringConstants(text.catalog);
const KEYS = JSON.parse(readFileSync(join(here, 'kxxy-input-keys.json'), 'utf8')).keys;
const groupLabel = Object.fromEntries(all(/GROUP_LABELS\.put\((\w+),\s*"([^"]+)"\);/g, text.catalog).map(m => [GROUP[m[1]], m[2]]));
const explicitKeys = all(/^\t\tkey\((\w+),\s*"([^"]+)",\s*"(\w+)",\s*Input\.Keys\.(\w+)\);/gm, text.catalog)
  .map(m => ({ group: GROUP[m[1]], label: m[2], name: m[3], code: KEYS[m[4]] }));
if (explicitKeys.length !== all(/^\t\tkey\(/gm, text.catalog).length || explicitKeys.some(k => !Number.isInteger(k.code))) {
  throw new Error('KXXY iOS defaults: RtsKeyCatalog key() lines changed shape or name a key libGDX lacks');
}
const modifiers = all(/modifier\(COMMON,\s*"([^"]+)",\s*RtsKeyBinding\.(\w+)\);/g, text.catalog).map(m => ({ label: m[1], action: K[m[2]] }));
const mice = all(/actionOnly\(MOUSE,\s*"([^"]+)",\s*RtsKeyBinding\.(\w+)\);/g, text.catalog).map(m => ({ label: m[1], action: K[m[2]] }));
if (modifiers.length !== 3 || mice.length !== 4) throw new Error('KXXY iOS defaults: modifier or mouse entries changed');

const codes = new Map(explicitKeys.map(k => [k.name, k.code]));
const catalog = [];
const key = (group, label, name, code) => { codes.set(name, code); catalog.push({ group, label, action: K.KEY_PREFIX + name }); };
const action = (group, label, a) => catalog.push({ group, label, action: a });
const inGroup = (group) => explicitKeys.filter(k => k.group === group);
for (const k of inGroup('common')) key(k.group, k.label, k.name, k.code);
for (const m of modifiers) action('common', m.label, m.action);
for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') key('letter', c, c, KEYS[c]);
for (let i = 0; i <= 9; i++) key('digit', String(i), String(i), i === 0 ? KEYS.NUM_0 : KEYS[`NUM_${i}`]);
for (let i = 1; i <= 12; i++) key('function', `F${i}`, `F${i}`, KEYS[`F${i}`]);
for (const k of inGroup('function')) key(k.group, k.label, k.name, k.code);
for (const k of inGroup('direction')) key(k.group, k.label, k.name, k.code);
for (const k of inGroup('symbol')) key(k.group, k.label, k.name, k.code);
for (let i = 0; i <= 9; i++) key('numpad', `Num${i}`, `NUMPAD_${i}`, KEYS[`NUMPAD_${i}`]);
for (const k of inGroup('numpad')) key(k.group, k.label, k.name, k.code);
for (const m of mice) action('mouse', m.label, m.action);
for (let i = 1; i <= 9; i++) action('group', String(i), K.GROUP_PREFIX + i);
action('group', '0', K.GROUP_PREFIX + '0');

/** RtsKeyBinding.keyCode: the libGDX key an action presses, or 0 when it presses none. */
function keyCode(a) {
  if (a.startsWith(K.GROUP_PREFIX)) {
    const digit = a.slice(K.GROUP_PREFIX.length).trim()[0];
    return digit >= '1' && digit <= '9' ? KEYS[`NUM_${digit}`] : digit === '0' ? KEYS.NUM_0 : 0;
  }
  if (a.startsWith(K.KEY_PREFIX)) return codes.get(a.slice(K.KEY_PREFIX.length).trim()) ?? 0;
  return { [K.SHIFT]: KEYS.SHIFT_LEFT, [K.CTRL]: KEYS.CONTROL_LEFT, [K.ALT]: KEYS.ALT_LEFT }[a] ?? 0;
}

/** RtsIcons.impliedBy: the picture an action suggests when the player has picked none. */
function impliedBy(a) {
  if (a === K.TOGGLE_LR) return 'lr';
  if (a === K.MOUSE_LEFT) return 'mouseLeft';
  if (a === K.MOUSE_RIGHT) return 'mouseRight';
  if (a === K.MOUSE_MIDDLE) return 'mouseMiddle';
  if (a === K.SHIFT) return 'shift';
  if (a === K.CTRL) return 'ctrl';
  if (a === K.ALT) return 'alt';
  if (a.startsWith(K.GROUP_PREFIX)) return 'group';
  if (a.startsWith(K.KEY_PREFIX)) {
    const name = a.slice(K.KEY_PREFIX.length).toUpperCase();
    return ['ESC', 'TAB', 'ENTER', 'SPACE', 'BACKSPACE', 'UP', 'DOWN', 'LEFT', 'RIGHT'].includes(name) ? name.toLowerCase() : '';
  }
  return '';
}

// --- the key themes (RtsKeySkin) ----------------------------------------------------------------------
const themeIds = Object.fromEntries(all(/public static final String (THEME_\w+) = "(\w+)";/g, text.skin).map(m => [m[1], m[2]]));
const themes = all(/new Theme\((THEME_\w+),\s*"([^"]+)",\s*(0x[0-9A-Fa-f]+),\s*(0x[0-9A-Fa-f]+),\s*(0x[0-9A-Fa-f]+),\s*(0x[0-9A-Fa-f]+),\s*(0x[0-9A-Fa-f]+)\)/g, text.skin)
  .map(m => ({ id: themeIds[m[1]], label: m[2], bg: int32(m[3]), border: int32(m[4]), fg: int32(m[5]), down: int32(m[6]), downFg: int32(m[7]) }));
if (themes.length !== 5) throw new Error('KXXY iOS defaults: RtsKeySkin.THEMES changed');

// --- the default key layer (RtsKeyLayout) as a fresh layout book (RtsLayoutBook) ----------------------
const L = text.layout;
const defaultLayout = must(/public static RtsKeyLayout defaultLayout\(\) \{([\s\S]*?)\n\t\}/, L, 'defaultLayout')[1];
const float = (name, source) => Number(must(new RegExp(`(?:final )?float ${name} = ([\\d.]+)f?;`), source, `defaultLayout's ${name}`)[1]);
const floats = { size: float('size', defaultLayout), left: float('left', defaultLayout), right: float('right', defaultLayout), y: float('y', defaultLayout), step: float('step', defaultLayout) };
const holdMs = Number(must(/public static final int DEFAULT_HOLD_MS = (\d+);/, text.binding, 'DEFAULT_HOLD_MS')[1]);
const layoutVersion = Number(must(/private static final int VERSION = (\d+);/, L, 'layout VERSION')[1]);
// The calls wrap over lines in the Java: one statement is one `layout.add(...)`.
const calls = defaultLayout.replace(/\s*\n\s*/g, ' ');
const layout = { version: layoutVersion, keys: all(/layout\.add\(key\("([^"]+)",\s*"([^"]+)",\s*(.+?),\s*(null|singleton\(RtsKeyBinding\.(\w+)\)),\s*RtsKeyBinding\.Trigger\.(\w+),\s*(\d+|size),\s*(left|right),\s*(y(?:\s*-\s*(?:step|\(step\s*\*\s*(\d+)\)))?)\)\);/g, calls).map(m => {
  const literal = /^RtsKeyBinding\.(\w+)(?: \+ "([^"]*)")?$/.exec(m[3]);
  if (!literal) throw new Error(`KXXY iOS defaults: unknown action expression ${m[3]}`);
  const step = !/\bstep\b/.test(m[9]) ? 0 : m[10] === undefined ? 1 : Number(m[10]);
  const trigger = { TAP: 'tap', LATCH: 'hold', LONG_PRESS: 'long' }[m[6]];
  const item = {
    id: m[1], label: m[2], action: K[literal[1]] + (literal[2] ?? ''),
    x: f32(floats[m[8]]), y: f32(floats.y - (step ? f32(floats.step * step) : 0)), size: m[7] === 'size' ? floats.size : Number(m[7]),
    hold: trigger === 'hold', trigger, holdMs, textMode: 'both', // defaultLayout's key(): the layer shows its pictures
  };
  if (m[5]) item.mods = [K[m[5]]];
  return item;
}) };
if (layout.keys.length !== 12) throw new Error('KXXY iOS defaults: RtsKeyLayout.defaultLayout changed');
const BOOK = stringConstants(text.book);
const book = {
  version: Number(must(/private static final int VERSION = (\d+);/, text.book, 'book VERSION')[1]),
  active: BOOK.DEFAULT_ID,
  layouts: [{ id: BOOK.DEFAULT_ID, name: BOOK.DEFAULT_NAME, updatedAt: 0, json: JSON.stringify(layout) }],
};

// --- the control state (RtsOverlayState, GameOptions, KxxyControls' scheme) ---------------------------
// A field with no initializer holds Java's own default (0, false). One set to a named constant
// (`DEFAULT_RPG_JOYSTICK_SCALE`) is read through that constant.
const stateConstants = Object.fromEntries(all(/public static final (?:float|long|int|String)\s+(\w+) = ([^;]+);/g, text.state).map(m => [m[1], java(m[2])]));
const stateFields = Object.fromEntries(all(/private volatile (float|long|int|boolean|String)\s+(\w+)(?: = ([^;]+))?;/g, text.state).map((m) => {
  const type = m[1], literal = m[3]?.trim();
  const value = literal === undefined ? (type === 'boolean' ? false : 0)
    : /^[A-Z][A-Z0-9_]*$/.test(literal) && literal in stateConstants ? stateConstants[literal] : java(literal);
  return [m[2], value];
}));
if (!Number.isFinite(stateFields.rpgJoystickScale) || typeof stateFields.rpgCustomCommands !== 'string') throw new Error('KXXY iOS defaults: RtsOverlayState defaults unresolved');
const renamed = Object.fromEntries(Object.entries(stateFields).map(([k, v]) => [({ renderScalePercent: 'renderScale', hapticLevel: 'haptic', rightButton: 'right' })[k] ?? k, v]));
delete renamed.book;
const schemeName = must(/settings\.scheme\(ControlScheme\.(\w+)\)/, text.host, 'the starting scheme')[1];
const scheme = must(new RegExp(`\\b${schemeName}\\("(\\w+)"\\)`), text.scheme, `ControlScheme.${schemeName}`)[1];
const schemeBody = must(/public enum ControlScheme \{([\s\S]*?)\n\t\}/, text.scheme, 'ControlScheme values')[1];
const schemeValues = [...schemeBody.matchAll(/(\w+)\("([^"]+)"\)/g)];
if (schemeValues.length !== 6) throw new Error('KXXY iOS defaults: ControlScheme should name six schemes');
const schemeNames = schemeValues.map(m => m[2]);
const options = text.options;
const rpgDefaults = must(/public static ModuleConfig defaults\(\)\s*\{\s*return new ModuleConfig\(([^)]*)\);/, text.rpg, 'ModuleConfig.defaults')[1].split(',').map(s => java(s.trim()));
const RPG = stringConstants(text.rpg);
const rpgBody = must(/public static List<String> allModuleIds\(\) \{([\s\S]*?)\n\t\}/, text.rpg, 'allModuleIds')[1];
const moduleIds = [];
for (const line of rpgBody.split('\n').map(s => s.trim())) {
  const add = /^ids\.add\((MOD_\w+)\);$/.exec(line);
  const addAll = /^Collections\.addAll\(ids, (\w+)\);$/.exec(line);
  if (add) moduleIds.push(RPG[add[1]]);
  else if (addAll) {
    const listNames = all(/MOD_\w+/g, must(new RegExp(`String\\[\\] ${addAll[1]} = \\{([^}]*)\\};`), text.rpg, addAll[1])[1]).map(m => m[0]);
    moduleIds.push(...listNames.map(id => RPG[id]));
  }
}
if (new Set(moduleIds).size !== moduleIds.length || moduleIds.some(id => typeof id !== 'string')) throw new Error('KXXY iOS defaults: RpgHudLayout.allModuleIds names an unknown module');
const [dx, dy, s, a, v] = rpgDefaults;
const moduleDefault = { dx, dy, s, w: 1, h: 1, a, v };
const rpgVersion = Number(must(/sb\.append\("\{\\"v\\":(\d+),\\"modules\\":\{/, text.rpg, 'RpgHudLayout.toJson version')[1]);
const learningDefaults = must(/new LearningConfig\((\d+),\s*(\d+),\s*([\d.]+)f,\s*(true|false)\)/, text.rpg, 'RpgHudLayout LearningConfig defaults');
const learning = { pageSize: Number(learningDefaults[1]), direction: Number(learningDefaults[2]), spacing: Number(learningDefaults[3]), autoOpen: learningDefaults[4] === 'true' };
const lolHidden = new Set(all(/MOD_\w+/g, must(/public static RpgHudLayout lolDefaultLayout\(\) \{([\s\S]*?)\n\t\}/, text.rpg, 'lolDefaultLayout')[1]).map(m => RPG[m[0]]));
if (lolHidden.size === 0) throw new Error('KXXY iOS defaults: RpgHudLayout.lolDefaultLayout hides no module');
const rpgCommands = all(/defaults\.add\(new CommandButton\("([^"]+)",\s*"([^"]+)",\s*("[^"]*"|\w+),\s*([\d.]+)f,\s*([\d.]+)f,\s*([\d.]+)f,\s*([\d.]+)f,\s*(true|false)\)\);/g, text.rpg)
  .map((m) => {
    // The command is a literal, or a constant of the class (CMD_ESCAPE): `stringConstants` already holds its text.
    const c = m[3].startsWith('"') ? java(m[3]) : RPG[m[3]];
    if (typeof c !== 'string') throw new Error(`KXXY iOS defaults: unknown RPG command ${m[3]}`);
    return { id: m[1], l: m[2], c, x: Number(m[4]), y: Number(m[5]), s: Number(m[6]), a: Number(m[7]), v: m[8] === 'true' };
  });
const rpgLayout = {
  v: rpgVersion,
  modules: Object.fromEntries(moduleIds.map(id => [id, { ...moduleDefault }])),
  commands: /public static RpgHudLayout defaultLayout\(\) \{\s*return new RpgHudLayout\(null, Collections\.emptyList\(\)\);/.test(text.rpg) ? [] : rpgCommands,
  learning: { ...learning },
};
const customRpgLayout = {
  ...rpgLayout,
  modules: Object.fromEntries(moduleIds.map(id => [id, { ...moduleDefault, v: lolHidden.has(id) ? false : moduleDefault.v }])),
  learning: { ...learning },
};
// RpgHealthBarPalette.DEFAULTS: [group][stop] ARGB ints; RtsOverlayState's ModeProfile copies them.
const paletteRows = all(/\{\s*(0x[0-9A-Fa-f]+),\s*(0x[0-9A-Fa-f]+),\s*(0x[0-9A-Fa-f]+)\s*\}/g, must(/DEFAULTS = \{([\s\S]*?)\};/, text.palette, 'RpgHealthBarPalette.DEFAULTS')[1]);
const healthBarColors = paletteRows.map(m => [int32(m[1]), int32(m[2]), int32(m[3])]);
const paletteGroupCount = Number(must(/int GROUP_COUNT = (\d+);/, text.palette, 'GROUP_COUNT')[1]);
const paletteStopCount = Number(must(/int STOP_COUNT = (\d+);/, text.palette, 'STOP_COUNT')[1]);
if (healthBarColors.length !== paletteGroupCount || healthBarColors.some(row => row.length !== paletteStopCount)) throw new Error('KXXY iOS defaults: RpgHealthBarPalette.DEFAULTS changed shape');
const lolKeyNames = must(/private static final int\[\] KEYS = \{([\s\S]*?)\};/, text.lol, 'LolCommandGrid.KEYS')[1].split(',').map(s => s.trim().replace(/^Input\.Keys\./, ''));
const lolKeys = lolKeyNames.map(n => { if (!Number.isInteger(KEYS[n])) throw new Error(`KXXY iOS defaults: LolCommandGrid names key ${n} libGDX lacks`); return KEYS[n]; });
const lolLetters = all(/'([A-Z])'/g, must(/char\[\] LETTERS = \{([^}]*)\};/, text.lol, 'LolCommandGrid.LETTERS')[1]).map(m => m[1]).join('');
const expectedLetters = 'QWERGCFD';
if (lolLetters !== expectedLetters || lolKeys.length !== 8) throw new Error('KXXY iOS defaults: LolCommandGrid keys changed');
const zoomPresets = all(/-?[\d.]+f/g, must(/float\[\] DEFAULT_RPG_ZOOM_PRESETS = \{([^}]*)\};/, text.state, 'DEFAULT_RPG_ZOOM_PRESETS')[1]).map(m => Number(m[0].replace(/f$/, '')));
const profile = (keyLayerVisible) => ({ groupBarVisible: true, shiftVisible: true, keyLayerVisible, healthBars: true, damageFloatText: true, healthBarColors: healthBarColors.map(row => [...row]) });
const profiles = { RTS: profile(true), Rpg: profile(false), AutoLR: profile(true), Custom: profile(false) };
const minimapCreeps = must(/prefs\.getBoolean\("minimapCreeps", (true|false)\)/, options, 'minimapCreeps')[1] === 'true';

const snapshot = {
  type: 'state', scheme,
  panSpeed: renamed.panSpeed, boxHoldMs: renamed.boxHoldMs, viewZoom: renamed.viewZoom, aspect: renamed.aspect,
  renderScale: renamed.renderScale, right: renamed.right,
  groupBarVisible: true, shiftVisible: true, keyLayerVisible: true, // RtsOverlayState's RTS profile defaults
  haptic: renamed.haptic,
  rpgJoystickScale: renamed.rpgJoystickScale, rpgJoystickDeadzone: renamed.rpgJoystickDeadzone,
  rpgCompactStats: renamed.rpgCompactStats,
  rpgFollowHoldSec: renamed.rpgFollowHoldSec, rpgAutoAttack: renamed.rpgAutoAttack, rpgAutoChase: renamed.rpgAutoChase,
  rpgRangeIndicators: renamed.rpgRangeIndicators, rpgQuickCast: renamed.rpgQuickCast,
  rpgInventoryCollapsed: renamed.rpgInventoryCollapsed, rpgMultiboardHidden: renamed.rpgMultiboardHidden,
  rpgSkillsHidden: renamed.rpgSkillsHidden, rpgDefaultCameraLocked: renamed.rpgDefaultCameraLocked,
  rpgMinimapEnemies: renamed.rpgMinimapEnemies, rpgPreciseAttack: renamed.rpgPreciseAttack,
  rpgHealthBars: true, rpgDamageFloatText: true,
  rpgHealthBarColors: healthBarColors.map(row => [...row]),
  rpgZoomPresets: zoomPresets, customSkillKeys: lolKeys, profiles,
  rpgCustomCommands: renamed.rpgCustomCommands, rpgLayout, customRpgLayout,
  targetPriority: Number(must(/getInt\("target", (\d+)\)/, options, 'target priority')[1]),
  creepPriority: Number(must(/getInt\("creep", (\d+)\)/, options, 'creep priority')[1]),
  invertScreenDrag: must(/getBoolean\("invert", (true|false)\)/, options, 'invert drag')[1] === 'true',
  minimapCreeps,
  book, defaultLayout: layout,
  catalog: catalog.map(c => ({ group: groupLabel[c.group], label: c.label, action: c.action, codes: keyCode(c.action) ? [keyCode(c.action)] : [], icon: impliedBy(c.action) })),
  themes,
};

// --- the icons (RtsIcons): the Android drawings replayed on SVG ---------------------------------------
const IDS = stringArray(text.icons, 'IDS');
const LABELS = stringArray(text.icons, 'LABELS');
if (IDS.length !== 36 || LABELS.length !== 36) throw new Error('KXXY iOS defaults: RtsIcons.ALL changed');

const n = (x) => String(Math.round(x * 1000) / 1000);
const stroke = (width) => `fill="none" stroke="#fff" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`;
const circle = (x, y, r) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z`;
const roundRect = (l, t, r, b, rx, ry) => `M${n(l + rx)} ${n(t)}H${n(r - rx)}A${n(rx)} ${n(ry)} 0 0 1 ${n(r)} ${n(t + ry)}V${n(b - ry)}A${n(rx)} ${n(ry)} 0 0 1 ${n(r - rx)} ${n(b)}H${n(l + rx)}A${n(rx)} ${n(ry)} 0 0 1 ${n(l)} ${n(b - ry)}V${n(t + ry)}A${n(rx)} ${n(ry)} 0 0 1 ${n(l + rx)} ${n(t)}Z`;
const arc = (l, t, r, b, start, sweep) => {
  const rx = (r - l) / 2, ry = (b - t) / 2, cx = (l + r) / 2, cy = (t + b) / 2;
  const at = (deg) => [cx + rx * Math.cos(deg * Math.PI / 180), cy + ry * Math.sin(deg * Math.PI / 180)];
  const [x0, y0] = at(start), [x1, y1] = at(start + sweep);
  return `M${n(x0)} ${n(y0)}A${n(rx)} ${n(ry)} 0 ${((sweep % 360) + 360) % 360 > 180 ? 1 : 0} ${sweep > 0 ? 1 : 0} ${n(x1)} ${n(y1)}`;
};

/** One drawing: the statements of a `case` in RtsIcons, as the SVG that drawing makes. */
function drawing(icon, width) {
  const parts = [];
  let path = '';
  let clips = 0;
  const P = {
    M: (x, y) => { path += `M${n(x)} ${n(y)}`; }, L: (x, y) => { path += `L${n(x)} ${n(y)}`; },
    Q: (a, b, c, d) => { path += `Q${n(a)} ${n(b)} ${n(c)} ${n(d)}`; }, Z: () => { path += 'Z'; }, reset: () => { path = ''; },
    circle: (x, y, r) => { path += circle(x, y, r); }, rect: (l, t, r, b) => { path += `M${n(l)} ${n(t)}H${n(r)}V${n(b)}H${n(l)}Z`; },
    roundRect: (l, t, r, b, rx, ry) => { path += roundRect(l, t, r, b, rx, ry); }, arc: (l, t, r, b, s, w) => { path += arc(l, t, r, b, s, w); },
  };
  const C = {
    draw: () => { if (path) parts.push(`<path d="${path}" ${stroke(width)}/>`); path = ''; },
    line: (a, b, c, d) => parts.push(`<path d="M${n(a)} ${n(b)}L${n(c)} ${n(d)}" ${stroke(width)}/>`),
    circle: (x, y, r) => parts.push(`<path d="${circle(x, y, r)}" ${stroke(width)}/>`),
    strokeRect: (x, y, w, h) => parts.push(`<path d="M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z" ${stroke(width)}/>`),
  };
  const star = (cx, cy, outer, inner) => {
    for (let i = 0; i < 10; i++) {
      const angle = -Math.PI / 2 + (i * Math.PI / 5), radius = (i % 2) === 0 ? outer : inner;
      path += `${i === 0 ? 'M' : 'L'}${n(f32(cx + f32(Math.cos(angle) * radius)))} ${n(f32(cy + f32(Math.sin(angle) * radius)))}`;
    }
    path += 'Z';
  };
  const chevron = (rotation) => parts.push(`<path d="M5 15L12 8L19 15" transform="rotate(${n(rotation)} 12 12)" ${stroke(width)}/>`);
  const mouse = (left, right) => {
    // The body is stroked; one button (or the wheel) is filled inside it, which is what says which is which.
    const body = roundRect(5, 3, 19, 21, 5, 5), id = `c${++clips}`;
    parts.push(`<path d="${body}" ${stroke(width)}/>`, `<clipPath id="${id}"><path d="${body}"/></clipPath>`);
    parts.push(left || right ? `<path d="M${left ? 5 : 12} 3H${left ? 12 : 19}V11H${left ? 5 : 12}Z" fill="#fff" clip-path="url(#${id})"/>` : '<path d="M11 6H13V12H11Z" fill="#fff"/>');
  };
  const word = () => {
    const mark = { esc: 'ESC', tab: 'TAB', shift: 'SFT', ctrl: 'CTL', alt: 'ALT' }[icon] ?? '?';
    const size = mark.length >= 3 ? 7.4 : 9.5; // RtsIcons.drawWord
    parts.push(`<text x="12" y="${n(12 + size * 0.35)}" text-anchor="middle" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-weight="700" font-size="${size}" fill="#fff">${mark}</text>`);
  };
  return { P, C, star, chevron, mouse, word, svg: () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28.8 28.8"><g transform="translate(2.4 2.4)">${parts.join('')}</g></svg>` };
}

/** RtsIcons.java `case` bodies as JavaScript: one statement, one call on the drawing. Anything the
 * translator does not know is an error, so a new icon cannot quietly go missing. */
function statements(source, name) {
  const start = source.indexOf(`switch (${name}) {`);
  if (start < 0) throw new Error(`KXXY iOS defaults: switch (${name}) not found`);
  // The switch's own body: to the brace that closes it.
  let depth = 1, end = start + `switch (${name}) {`.length;
  for (const open = end; depth > 0; end++) {
    if (source[end] === '{') depth++;
    else if (source[end] === '}' && --depth === 0) break;
    if (end > source.length) throw new Error(`KXXY iOS defaults: switch (${name}) does not close (from ${open})`);
  }
  const body = source.slice(start + `switch (${name}) {`.length, end - 1);
  const marks = all(/(case "(\w+)":|default:)/g, body);
  const drawings = {};
  for (let i = 0; i < marks.length; i++) {
    const id = marks[i][2] ?? 'default';
    let code = '';
    // A case with no break of its own falls through to the next one, which is how the word marks reach `default`.
    for (let j = i; j < marks.length; j++) {
      const segment = body.slice(marks[j].index + marks[j][0].length, marks[j + 1]?.index ?? body.length);
      code += segment;
      if (/\bbreak;/.test(segment)) break;
    }
    code = translate(code);
    if (id !== 'default') drawings[id] = new Function('P', 'C', 'star', 'chevron', 'mouse', 'word', code);
  }
  return drawings;
}

/** The statements of one RtsIcons `case`, as the JavaScript that replays them on a drawing. One
 * statement is one call; anything the translator does not know is an error, so a new icon cannot
 * quietly go missing. */
function translate(code) {
  // A `for` header holds two semicolons of its own, so it is folded to a marker first; a case may
  // open a block of its own (`case "settings": {`), whose braces are dropped.
  const folded = code.replace(/\/\/[^\n]*/g, '').replace(/(\d[\d.]*)f\b/g, '$1').replace(/\s+/g, ' ')
    .replace(/for \(int i = 0; i < (\d+); i\+\+\) \{/g, '@for@i@$1@{');
  // Braces are tracked across the statements: a `for` opens a block that closes with `}`, and a
  // case may open a block of its own (`case "settings": {`) whose braces have no JavaScript.
  let open = 0, caseBlock = false;
  return folded.split(';').map((raw) => {
    let s = raw.trim();
    let m;
    let prefix = '';
    if (s.startsWith('{') && !open && !caseBlock) { caseBlock = true; s = s.slice(1).trim(); }
    if ((m = /^@for@i@(\d+)@\{ ?(.*)$/.exec(s))) { prefix = `for (let i = 0; i < ${m[1]}; i++) {`; open++; s = m[2]; }
    while (s.startsWith('}')) {
      s = s.slice(1).trim();
      if (open) { prefix += '}'; open--; } else if (caseBlock) caseBlock = false;
      else throw new Error('KXXY iOS defaults: RtsIcons closes a block nobody opened');
    }
    if (!s || s === 'break' || s === 'final Path path = new Path()') return prefix;
    if ((m = /^final float (\w+) = (.+)$/.exec(s))) return prefix + `const ${m[1]} = ${m[2]};`;
    if ((m = /^path\.(moveTo|lineTo|quadTo|cubicTo)\((.+)\)$/.exec(s))) return prefix + `P.${{ moveTo: 'M', lineTo: 'L', quadTo: 'Q', cubicTo: 'C' }[m[1]]}(${m[2]});`;
    if (s === 'path.close()') return prefix + 'P.Z();';
    if (s === 'path.reset()') return prefix + 'P.reset();';
    if ((m = /^path\.addCircle\((.+), Path\.Direction\.CW\)$/.exec(s))) return prefix + `P.circle(${m[1]});`;
    if ((m = /^path\.addRect\((.+), Path\.Direction\.CW\)$/.exec(s))) return prefix + `P.rect(${m[1]});`;
    if ((m = /^path\.addRoundRect\(new RectF\(([^)]*)\), ([^,]+), ([^,]+), Path\.Direction\.CW\)$/.exec(s))) return prefix + `P.roundRect(${m[1]}, ${m[2]}, ${m[3]});`;
    if ((m = /^path\.addArc\(new RectF\(([^)]*)\), ([^,]+), ([^)]+)\)$/.exec(s))) return prefix + `P.arc(${m[1]}, ${m[2]}, ${m[3]});`;
    if (s === 'canvas.drawPath(path, paint)') return prefix + 'C.draw();';
    if ((m = /^canvas\.drawLine\((.+), paint\)$/.exec(s))) return prefix + `C.line(${m[1]});`;
    if ((m = /^canvas\.drawCircle\((.+), paint\)$/.exec(s))) return prefix + `C.circle(${m[1]});`;
    if ((m = /^strokeRect\(canvas, paint, (.+)\)$/.exec(s))) return prefix + `C.strokeRect(${m[1]});`;
    if ((m = /^star\(path, (.+)\)$/.exec(s))) return prefix + `star(${m[1]});`;
    if ((m = /^chevron\(canvas, paint, (.+)\)$/.exec(s))) return prefix + `chevron(${m[1]});`;
    if ((m = /^mouse\(canvas, paint, (.+)\)$/.exec(s))) return prefix + `mouse(${m[1]});`;
    if (/^drawWord\(canvas, paint, word\((name|icon)\), (paint\.getColor\(\)|color)\)$/.test(s)) return prefix + 'word();';
    throw new Error(`KXXY iOS defaults: RtsIcons statement not translated: ${s}`);
  }).filter(Boolean).join('\n');
}

const dataUrl = (svg) => 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64');
const render = (drawings, id, width) => { const d = drawing(id, width); (drawings[id] ?? (() => { throw new Error(`KXXY iOS defaults: no drawing for ${id}`); }))(d.P, d.C, d.star, d.chevron, d.mouse, d.word); return d.svg(); };
const iconDrawings = statements(text.icons, 'icon');
const glyphDrawings = statements(text.icons, 'name');
/** The floating ball's scheme marks (RtsOverlay.BallView.markName), drawn by drawGlyph: RPG and CUSTOM
 * (LOL) share the shield. */
export const SCHEME_MARKS = Object.fromEntries(['Mouse', 'Touch', 'RTS', 'Rpg', 'AutoLR', 'Custom'].map(name => {
  if (!schemeNames.includes(name)) throw new Error(`KXXY iOS defaults: ControlScheme no longer names ${name}`);
  return [name, { Mouse: 'mouse', Touch: 'tap', RTS: 'swords', Rpg: 'rpg', AutoLR: 'auto', Custom: 'rpg' }[name]];
}));

export function buildDefaults() {
  const sources = Object.values(SOURCES).map(name => ({ file: `android/controls-source/java/com/etheller/warsmash/${name}`, sha256: createHash('sha256').update(read(name)).digest('hex') }));
  const icons = IDS.map((id, i) => ({ id, label: LABELS[i], custom: false, url: dataUrl(render(iconDrawings, id, 2.1)) }));
  const marks = Object.fromEntries(Object.entries(SCHEME_MARKS).map(([scheme, id]) => [scheme, dataUrl(render(glyphDrawings, id, 2))]));
  return { snapshot, icons, marks, sources };
}

export function renderDefaultsTs({ snapshot: state, icons, marks, sources }) {
  const header = [
    '// GENERATED by tools/kxxy-ios-defaults.mjs from the KXXY control sources under android/. Do not edit:',
    '// `node tools/kxxy-ios-defaults.mjs` rewrites it and tools/tests/kxxy-ios-defaults-test.mjs fails when it drifts.',
    '//',
    '// What the Android app hands its browser face (KxxyControls.browserSnapshot / browserIcons), made here',
    '// for the iPhone, which has no Java behind its WebView: the control state, layout book, action catalog,',
    '// key themes and the icon pictures, every value read out of the same sources. KXXY is AGPL-3.0',
    '// (android/licenses/KXXY-AGPL-3.0.txt); this file is derived from it. Sources, by SHA-256:',
    ...sources.map(s => `//   ${s.sha256}  ${s.file}`),
    `//   ${JSON.parse(readFileSync(join(here, 'kxxy-input-keys.json'), 'utf8')).source.sha256}  libGDX ${JSON.parse(readFileSync(join(here, 'kxxy-input-keys.json'), 'utf8')).source.jar} (tools/kxxy-input-keys.json)`,
    '',
  ].join('\n');
  const icon = (i) => `  ${JSON.stringify(i)},`;
  return header + [
    "import type { BrowserSnapshot, ControlIcon } from './overlayModel';",
    "import type { ControlsState } from './state';",
    '',
    '/** The floating ball\'s mark per scheme: the native ball\'s own glyphs (RtsOverlay.BallView.markName). */',
    `export const IOS_BALL_MARKS: Readonly<Record<ControlsState['scheme'], string>> = ${JSON.stringify(marks, null, 2)};`,
    '',
    '/** A fresh install\'s controls: RtsOverlayState\'s defaults on the RTS scheme, as the APK starts it. */',
    `export const IOS_BROWSER_SNAPSHOT: BrowserSnapshot = ${JSON.stringify(state, null, 2)};`,
    '',
    '/** RtsIcons.ALL: the 36 built-in pictures, each an SVG mask of the Android drawing. */',
    `export const IOS_CONTROL_ICONS: readonly ControlIcon[] = [\n${icons.map(icon).join('\n')}\n];`,
    '',
  ].join('\n');
}

/** Every APK file this build copies or derives from, by SHA-256 (tools/kxxy-ios-sources.json): the
 * launcher page the iPhone wears as it stands, its script — which the iPhone does not run, kept
 * under android/ as the source of what the buttons do — and the control sources. */
export function sourceManifest() {
  const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
  // Where each launcher file lives in THIS tree: the page and its stylesheet are worn by
  // src/ui/iosLauncher.ts from public/launcher; the script that drives them on Android is kept
  // beside the control sources and is not shipped.
  const launcher = { 'index.html': join(root, 'public/launcher/index.html'), 'launcher.css': join(root, 'public/launcher/launcher.css'), 'launcher.js': join(APK_LAUNCHER_DIR, 'launcher.js') };
  return {
    note: 'Written by tools/kxxy-ios-defaults.mjs. The APK files this build copies or derives from, by SHA-256: public/launcher/index.html and launcher.css are the APK\'s page byte for byte, worn by src/ui/iosLauncher.ts; launcher.js (AndroidHost calls) is not shipped. tools/tests/kxxy-ios-defaults-test.mjs fails when a file here drifts from what is shipped.',
    launcher: Object.fromEntries(Object.entries(launcher).map(([name, file]) => [name, { file: file.slice(root.length + 1).replace(/\\/g, '/'), shipped: name !== 'launcher.js', sha256: sha(file) }])),
    java: Object.values(SOURCES).map(name => ({ file: `android/controls-source/java/com/etheller/warsmash/${name}`, sha256: sha(join(JAVA, name)) })),
    libgdx: JSON.parse(readFileSync(join(here, 'kxxy-input-keys.json'), 'utf8')).source,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const built = buildDefaults();
  writeFileSync(OUT, renderDefaultsTs(built));
  writeFileSync(MANIFEST, JSON.stringify(sourceManifest(), null, 2) + '\n');
  console.log(`${OUT.slice(root.length + 1)}: ${built.snapshot.catalog.length} actions, ${built.snapshot.themes.length} themes, ${JSON.parse(built.snapshot.book.layouts[0].json).keys.length} default keys, ${built.icons.length} icons, ${Object.keys(built.marks).length} ball marks`);
  console.log(`${MANIFEST.slice(root.length + 1)}: ${APK_LAUNCHER.length} launcher files, ${new Set(Object.values(SOURCES)).size} sources`);
}
