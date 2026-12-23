// The iPhone has no Java behind its WebView, so the control state, action catalog, key themes and
// icon pictures the Android app hands its browser face (KxxyControls.browserSnapshot /
// browserIcons) are GENERATED from the same sources by tools/kxxy-ios-defaults.mjs. This proves
// the committed file is that output and not a hand edit, names every APK file it came from by
// SHA-256, and checks that what came out is a controls model the overlay can load: six schemes,
// a catalog whose codes are libGDX's, a default layout whose keys the catalog knows, icons that
// decode to drawings.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { buildDefaults, renderDefaultsTs, sourceManifest, root, SOURCES, SCHEME_MARKS } from '../kxxy-ios-defaults.mjs';

const OUT = join(root, 'src/ui/kxxy/iosDefaults.ts');
const MANIFEST = join(root, 'tools/kxxy-ios-sources.json');
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const read = file => readFileSync(join(root, file), 'utf8');
const committed = readFileSync(OUT, 'utf8');

// --- generated, not written ----------------------------------------------------------------------------
assert.equal(renderDefaultsTs(buildDefaults()), committed, 'src/ui/kxxy/iosDefaults.ts is stale: run node tools/kxxy-ios-defaults.mjs');
const manifestText = JSON.stringify(sourceManifest(), null, 2) + '\n';
assert.equal(manifestText, readFileSync(MANIFEST, 'utf8'), 'tools/kxxy-ios-sources.json is stale: run node tools/kxxy-ios-defaults.mjs');
const manifest = JSON.parse(manifestText);

// --- provenance: every file named is the file on disk -------------------------------------------------
const launcher = Object.entries(manifest.launcher);
assert.deepEqual(readdirSync(join(root, 'public/launcher')).sort(), launcher.filter(([, entry]) => entry.shipped).map(([name]) => name).sort(),
  'public/launcher ships exactly the APK page files the manifest says are worn');
for (const [name, entry] of launcher) {
  assert.equal(sha(join(root, entry.file)), entry.sha256, `${entry.file} (${name}) is not the APK file the manifest names`);
  assert.ok(read(entry.file).length > 100, `${entry.file} is not an empty stand-in`);
}
assert.equal(manifest.launcher['launcher.js'].shipped, false, 'the APK page\'s script (AndroidHost calls) is kept as source, not shipped');
const java = new Set(Object.values(SOURCES));
assert.deepEqual(manifest.java.map(entry => entry.file).sort(), [...java].map(name => `android/controls-source/java/com/etheller/warsmash/${name}`).sort());
for (const { file, sha256 } of manifest.java) {
  assert.equal(sha(join(root, file)), sha256, `${file} is not the source the defaults were made from`);
  assert.ok(committed.includes(`//   ${sha256}  ${file}\n`), `iosDefaults.ts names ${file} by the same hash`);
}
assert.deepEqual(manifest.libgdx, JSON.parse(read('tools/kxxy-input-keys.json')).source);
// Nothing but the control sources is under the KXXY Java package, and the licences travel with them.
assert.deepEqual(readdirSync(join(root, 'android/controls-source/java/com/etheller/warsmash')).sort(), ['android', 'input', 'viewer5']);
assert.equal(sha(join(root, 'android/licenses/KXXY-AGPL-3.0.txt')), sha(join(root, 'public/licenses/KXXY-AGPL-3.0.txt')), 'the AGPL text shipped is the one kept beside the sources');

// --- what came out -------------------------------------------------------------------------------------
// The module's imports are types only: strip them and evaluate the committed file as it is.
const js = ts.transpileModule(committed, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
assert.ok(!/^\s*require\(/m.test(js), 'iosDefaults.ts depends on nothing at run time');
const generated = {};
new Function('exports', js)(generated);
const { IOS_BALL_MARKS: marks, IOS_BROWSER_SNAPSHOT: snapshot, IOS_CONTROL_ICONS: icons } = generated;

// The six schemes are the state's own list (src/ui/kxxy/state.ts), each with the native ball's glyph.
const schemes = read('src/ui/kxxy/state.ts').match(/export const SCHEMES: readonly Scheme\[\] = \[([^\]]+)\]/)[1].match(/'([^']+)'/g).map(name => name.slice(1, -1));
assert.deepEqual(schemes, ['Mouse', 'Touch', 'RTS', 'Rpg', 'AutoLR', 'Custom']);
assert.deepEqual(Object.keys(marks).sort(), [...schemes].sort(), 'one ball mark per scheme');
assert.deepEqual(Object.keys(SCHEME_MARKS).sort(), [...schemes].sort());
const svg = (url, what) => {
  const prefix = 'data:image/svg+xml;base64,';
  assert.ok(url.startsWith(prefix), `${what} is an inline SVG`);
  const drawing = Buffer.from(url.slice(prefix.length), 'base64').toString('utf8');
  assert.ok(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 28\.8 28\.8">/.test(drawing) && drawing.endsWith('</svg>'), `${what} is a whole drawing in RtsIcons' box`);
  assert.equal(drawing.split('<g').length - 1, 1); assert.equal(drawing.split('</g>').length - 1, 1);
  assert.ok(/<(path|circle|line|text)\b/.test(drawing), `${what} draws something`);
  assert.ok(!/NaN|undefined|\[object/.test(drawing), `${what} carries no hole where a number should be`);
  return drawing;
};
for (const [scheme, url] of Object.entries(marks)) svg(url, `the ${scheme} ball mark`);
assert.equal(new Set(Object.values(marks)).size, new Set(Object.values(SCHEME_MARKS)).size, 'different glyphs are different drawings (RPG and LOL share the rpg shield, RtsIcons.markName)');
assert.equal(marks.Rpg, marks.Custom, 'CUSTOM draws RtsIcons\' "rpg" mark');

// A fresh install's controls: inside the ranges the state allows (state.ts), in a sane shape.
const state = read('src/ui/kxxy/state.ts');
const range = name => state.match(new RegExp(`export const ${name} = \\[([^,\\]]+), ([^\\]]+)\\]`)).slice(1, 3).map(Number);
assert.equal(snapshot.type, 'state');
assert.equal(snapshot.scheme, 'RTS', 'the APK starts on RTS');
assert.ok(snapshot.panSpeed >= range('PAN_RANGE')[0] && snapshot.panSpeed <= range('PAN_RANGE')[1]);
assert.ok(snapshot.viewZoom >= range('ZOOM_RANGE')[0] && snapshot.viewZoom <= range('ZOOM_RANGE')[1]);
assert.ok(snapshot.boxHoldMs >= 120 && snapshot.boxHoldMs <= 500, 'box hold 120–500 ms (state.ts)');
assert.ok(Number.isInteger(snapshot.haptic) && snapshot.haptic >= 0 && snapshot.haptic <= 3);
assert.equal(typeof snapshot.right, 'boolean');
for (const [key, value] of Object.entries(snapshot)) {
  if (typeof value === 'number') assert.ok(Number.isFinite(value), `state.${key} is a number`);
}
assert.equal(Object.keys(snapshot.rpgLayout.modules).length, 30, 'RpgHudLayout.allModuleIds() 0.5.921: 30 modules');
assert.equal(snapshot.rpgLayout.v, 2, 'RpgHudLayout.write emits v:2');
assert.deepEqual(snapshot.rpgLayout.commands, [], 'defaultLayout() carries no built-in commands since 0.5.921');
assert.deepEqual(snapshot.rpgLayout.learning, { pageSize: 4, direction: 0, spacing: 0.12, autoOpen: true }, 'LearningConfig defaults');
const MODULE_KEYS = ['dx', 'dy', 's', 'w', 'h', 'a', 'v'];
for (const module of Object.values(snapshot.rpgLayout.modules)) assert.deepEqual(Object.keys(module), MODULE_KEYS);
assert.deepEqual(Object.keys(snapshot.customRpgLayout.modules).length, 30, 'LOL has its own 30-module layout');
for (const module of Object.values(snapshot.customRpgLayout.modules)) assert.deepEqual(Object.keys(module), MODULE_KEYS);
const hidden = Object.entries(snapshot.customRpgLayout.modules).filter(([, module]) => !module.v).map(([id]) => id).sort();
assert.deepEqual(hidden, ['hold', 'itemSkills', 'passiveBar', 'stop'], 'RpgHudLayout.lolDefaultLayout hides stop/hold/itemSkills/passiveBar');
for (const id of ['combat', 'inventory', 'skill1', 'skill2', 'skill3', 'skill4', 'skillG', 'skillC', 'skillF', 'skillD']) {
  assert.equal(snapshot.customRpgLayout.modules[id].v, true, `LOL keeps ${id} visible`);
}
assert.deepEqual(Object.keys(snapshot.profiles).sort(), ['AutoLR', 'Custom', 'RTS', 'Rpg'], 'one ModeProfile per enhanced scheme');
for (const [name, profile] of Object.entries(snapshot.profiles)) {
  assert.equal(profile.groupBarVisible, true, `${name} group bar default`);
  assert.equal(profile.shiftVisible, true, `${name} shift default`);
  assert.equal(profile.keyLayerVisible, name !== 'Rpg' && name !== 'Custom', `${name} key layer default (RPG/CUSTOM off)`);
  assert.equal(profile.healthBars, true);
  assert.equal(profile.damageFloatText, true);
  assert.ok(Array.isArray(profile.healthBarColors) && profile.healthBarColors.length === 4);
  for (const row of profile.healthBarColors) {
    assert.equal(row.length, 3, `${name} has three health-bar stops`);
    for (const color of row) assert.ok(Number.isInteger(color) && color >= -2147483648 && color <= 4294967295, `${name} health bar colour is an ARGB int`);
  }
}
assert.deepEqual(snapshot.customSkillKeys, [45, 51, 33, 46, 35, 31, 34, 32], 'LolCommandGrid.keys(): Q W E R G C F D');
assert.deepEqual(snapshot.rpgZoomPresets, [0.65, 1, 1.65, 2.2, 3]);
assert.equal(snapshot.minimapCreeps, true);

// The catalog: one entry per action, every key a libGDX key, every icon one of the pictures.
const KEYS = JSON.parse(read('tools/kxxy-input-keys.json')).keys;
const keyCodes = new Set(Object.values(KEYS));
assert.ok(keyCodes.size > 150, 'the libGDX key table was read out of the jar');
// One entry per (group, label, action): the common group lists a few letters again, and those must
// be the same key and picture as in the letter group — the overlay takes the first with the action.
const actions = new Set();
const MOUSE = ['MOUSE_LEFT', 'MOUSE_RIGHT', 'MOUSE_MIDDLE', 'TOGGLE_LR'];
const listed = new Set(), first = new Map();
for (const entry of snapshot.catalog) {
  assert.deepEqual(Object.keys(entry), ['group', 'label', 'action', 'codes', 'icon']);
  assert.ok(entry.group && entry.label, `action ${entry.action} is named`);
  assert.ok(!listed.has(`${entry.group}|${entry.label}|${entry.action}`), `action ${entry.action} is listed once in ${entry.group}`);
  listed.add(`${entry.group}|${entry.label}|${entry.action}`);
  const seen = first.get(entry.action);
  if (seen) assert.deepEqual({ codes: entry.codes, icon: entry.icon }, { codes: seen.codes, icon: seen.icon }, `${entry.action} is the same key in every group`);
  else first.set(entry.action, entry);
  actions.add(entry.action);
  assert.ok(Array.isArray(entry.codes));
  if (MOUSE.includes(entry.action)) {
    assert.deepEqual(entry.codes, [], `${entry.action} is a mouse button the overlay presses itself`);
    assert.ok(entry.icon, `${entry.action} has a picture`);
  } else {
    assert.equal(entry.codes.length, 1, `${entry.action} sends one key`);
    assert.ok(keyCodes.has(entry.codes[0]), `${entry.action} sends ${entry.codes[0]}, a libGDX key code (tools/kxxy-input-keys.json)`);
  }
  if (entry.icon) assert.ok(icons.some(icon => icon.id === entry.icon), `${entry.action}'s icon ${entry.icon} exists`);
}
// A few bindings the rest of the overlay states by number (overlayModel.ts KeyRuntime).
const code = action => snapshot.catalog.find(entry => entry.action === action)?.codes[0];
assert.deepEqual([code('SHIFT'), code('CTRL'), code('ALT')], [59, 129, 57], 'modifier keys');
assert.deepEqual(['KEY:UP', 'KEY:DOWN', 'KEY:LEFT', 'KEY:RIGHT', 'KEY:INSERT', 'KEY:DELETE'].map(code), [19, 20, 21, 22, 124, 112], 'pan keys');
assert.equal(code('GROUP:1'), code('KEY:1'), 'control group n sends digit n');
assert.equal(code('KEY:ESC'), KEYS.ESCAPE);

// Themes, the book and the default layout load by the overlay's own rules (overlayModel.ts).
assert.ok(snapshot.themes.length >= 1);
for (const theme of snapshot.themes) {
  assert.deepEqual(Object.keys(theme), ['id', 'label', 'bg', 'border', 'fg', 'down', 'downFg']);
  for (const key of ['bg', 'border', 'fg', 'down', 'downFg']) assert.ok(Number.isInteger(theme[key]) && theme[key] >= -2147483648 && theme[key] <= 4294967295, `theme ${theme.id}.${key} is an ARGB`);
}
const base = snapshot.themes[0];
const layoutOf = raw => {
  assert.ok(Array.isArray(raw.keys) && raw.keys.length <= 16, 'a layout is up to 16 keys');
  return raw.keys.map(key => {
    assert.ok(actions.has(key.action), `default key ${key.id} is an action of the catalog`);
    for (const axis of ['x', 'y']) assert.ok(key[axis] > 0 && key[axis] < 1, `default key ${key.id} sits on the screen`);
    assert.ok(key.size >= 24 && key.size <= 160);
    assert.ok(['tap', 'hold', 'long'].includes(key.trigger));
    // What the APK's layout leaves out, the overlay fills in (overlayModel.ts readLayout).
    if (key.textMode !== undefined) assert.ok(['text', 'icon', 'both'].includes(key.textMode));
    if (key.shape !== undefined) assert.ok(['circle', 'rounded', 'capsule', 'square'].includes(key.shape));
    if (key.icon) assert.ok(icons.some(icon => icon.id === key.icon), `default key ${key.id} wears ${key.icon}`);
    if (key.skinTheme) assert.ok(snapshot.themes.some(theme => theme.id === key.skinTheme), `default key ${key.id} names theme ${key.skinTheme}`);
    return key.id;
  });
};
// Android hands the default layout as an object and the book's layouts as JSON text (RtsLayoutBook).
const defaultLayout = typeof snapshot.defaultLayout === 'string' ? JSON.parse(snapshot.defaultLayout) : snapshot.defaultLayout;
const defaultKeys = layoutOf(defaultLayout);
assert.equal(new Set(defaultKeys).size, defaultKeys.length, 'default key ids are unique');
assert.ok(defaultKeys.length >= 1);
assert.ok(Array.isArray(snapshot.book.layouts) && snapshot.book.layouts.length >= 1 && snapshot.book.layouts.length <= 16);
assert.ok(snapshot.book.layouts.some(slot => slot.id === snapshot.book.active));
for (const slot of snapshot.book.layouts) {
  assert.equal(typeof slot.json, 'string');
  layoutOf(JSON.parse(slot.json));
}

// The pictures: RtsIcons.ALL, each a mask the CSS draws (browserControls.css .kxxy-custom-key i).
assert.ok(icons.length >= 30, `RtsIcons draws its pictures (${icons.length} here)`);
assert.equal(new Set(icons.map(icon => icon.id)).size, icons.length, 'icon ids are unique');
for (const icon of icons) {
  assert.deepEqual(Object.keys(icon), ['id', 'label', 'custom', 'url']);
  assert.equal(icon.custom, false, `${icon.id} is a built-in, not a player's upload`);
  assert.ok(icon.label);
  svg(icon.url, `icon ${icon.id}`);
}
assert.equal(new Set(icons.map(icon => icon.url)).size, icons.length, 'no two icons are the same drawing');
for (const id of ['attack', 'move', 'stop', 'hold', 'mouseLeft', 'mouseRight', 'lr', 'esc', 'tab', 'shift', 'ctrl', 'alt']) assert.ok(icons.some(icon => icon.id === id), `RtsIcons has ${id}`);

// --- the iPhone's differences from the browser face are stated, not silent ------------------------------
// Two rows of the 显示 tab are the native Android overlay's: the web overlay only stores them.
// The iPhone shell hides them and says where the engine's own Resolution row is.
const overlay = read('src/ui/kxxy/browserOverlay.ts');
assert.ok(/if\(isIOSApp\(\)\)picture\.append\(el\('p','',[^)]*\)\);\s*else\{this\.select\(picture,'画面比例'/.test(overlay), 'on the iPhone the two rows nobody reads are replaced by a line that says so');
assert.ok(overlay.includes("if(isIOSApp())foot.append(button('返回资源管理'"), 'the panel has the door the Android back key is');
assert.ok(overlay.includes("if(isIOSApp())foot.append(button('返回资源管理',()=>this.confirm('返回资源管理？当前对局尚未保存的进度会丢失。',ok=>{if(ok)location.assign('/');}))"), '…and it asks first: leaving the page loses an unsaved match');

console.log(`KXXY iOS defaults: ${schemes.length} schemes, ${snapshot.catalog.length} actions, ${snapshot.themes.length} themes, ${defaultKeys.length} default keys, ${icons.length} icons, ${manifest.java.length} sources and ${launcher.length} launcher files by SHA-256, the iPhone's panel differences passed`);
