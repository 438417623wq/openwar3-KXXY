import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

// Production TypeScript with fake transport/DOM boundaries; no install, network or build.
const root = new URL('../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
function load(path, imports = {}, extra = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: name => imports[name] ?? {}, console, Uint8Array, ArrayBuffer, Map, Set, WeakMap,
    AbortController, setTimeout, clearTimeout, TextDecoder, Blob, ...extra }, { filename: fileURLToPath(new URL(path, root)) });
  return exports;
}
const catalogApi = load('src/assets/mapCatalog.ts');
const { MapCatalog, isLooseMapPath } = catalogApi;
const stockPath = 'Maps\\FrozenThrone\\Same.w3x', customPath = 'Maps\\Download\\Same.w3x';
const stock = { name: 'stock' }, old = { name: 'old custom' }, standalone = { name: 'other builtin' };
const source = (paths, time = 1) => ({ maps: paths, mapMeta: Object.fromEntries(paths.map(p => [p, { size: 3, mtime: time }])) });
const initial = source([stockPath, customPath]);
const files = new Map([[stockPath, old], [customPath, { name: 'different directory' }]]);
const cat = new MapCatalog(initial, files);
cat.setFallbacks(new Map([[stockPath, stock], ['Maps\\Builtin.w3m', standalone]]));
const maps = new Map([...files, ['Maps\\Builtin.w3m', standalone]]);
cat.bind(maps);
cat.replace(initial, () => { throw new Error('unchanged files should not be recreated'); });
assert.equal(cat.sync(maps, isLooseMapPath).length, 0);
assert.equal(maps.get(stockPath), old, 'loose wins over archive');
assert.equal(maps.size, 3, 'equal basename in a different folder stays separate');
const replacement = { name: 'replacement' };
cat.replace(source([stockPath, customPath], 2), () => replacement);
cat.sync(maps, isLooseMapPath);
assert.equal(maps.get(stockPath), replacement, 'same path and size with newer mtime replaces File identity');
cat.replace(source([customPath], 2), () => { throw new Error('unchanged file'); });
cat.sync(maps, isLooseMapPath);
assert.equal(maps.get(stockPath), stock, 'deleting loose overlay restores archived twin');
assert.equal(maps.get('Maps\\Builtin.w3m'), standalone, 'refresh never removes unrelated archived map');
const roc = new Map([...maps].filter(([p]) => !p.endsWith('.w3x')));
cat.bind(roc);
cat.sync(roc, p => isLooseMapPath(p) && !p.endsWith('.w3x'));
assert.equal(roc.size, 1, 'RoC view never grows TFT maps');
assert.equal(maps.size, 3, 'filtering a view never deletes original maps');
const session = { name: 'session-only' };
maps.set(customPath, session);
cat.replace(source([customPath], 2), () => { throw new Error('unchanged file'); });
cat.sync(maps, isLooseMapPath);
assert.equal(maps.get(customPath), session, 'unchanged disk does not discard newer session import');
cat.replace(source([]), () => { throw new Error('no new files'); });
cat.sync(maps, isLooseMapPath);
assert.equal(maps.get(customPath), session, 'unsaved session-only imports are kept');
const unknown = new MapCatalog({ maps: [customPath] }, new Map([[customPath, old]]));
const unknownMaps = new Map([[customPath, old]]); unknown.bind(unknownMaps);
unknown.replace({ maps: [customPath] }, () => replacement); unknown.sync(unknownMaps, isLooseMapPath);
assert.equal(unknownMaps.get(customPath), replacement, 'provider without mtime does not keep stale bytes');

let requestCount = 0, fail = true, hung = false, lastRequest;
const timers = new Map(); let timerId = 0;
const remote = load('src/assets/remoteInstall.ts', {}, {
  setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id),
  fetch: async (url, options) => {
    requestCount++; lastRequest = { url, options };
    if (hung) return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    if (fail) throw new Error('temporary read failure');
    return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
  },
});
const file = remote.lazyMapFile(p => `/file?path=${encodeURIComponent(p)}`, customPath, { size: 3, mtime: 12 });
assert.equal(requestCount, 0, 'listing does not read map bytes');
await assert.rejects(file.arrayBuffer(), /temporary/);
fail = false;
await file.arrayBuffer();
assert.equal(requestCount, 2, 'failed Promise is not cached permanently');
assert.match(lastRequest.url, /mapSize=3&mapMtime=12$/);
await file.arrayBuffer(); assert.equal(requestCount, 2, 'successful bytes reused');
remote.invalidateLazyMapFile(file); await file.arrayBuffer(); assert.equal(requestCount, 3);
remote.invalidateLazyMapFile(file); hung = true;
const waiting = file.arrayBuffer();
for (const callback of [...timers.values()]) callback();
await assert.rejects(waiting, /aborted/);
assert.equal(timers.size, 0, 'timeouts cleaned up on every outcome');
hung = false; await file.arrayBuffer();

const storage = new Map(), document = new EventTarget(), window = new EventTarget();
document.hidden = false;
let imported = null, refreshes = 0;
const infoFor = bytes => ({ name: `Map ${bytes[0]}`, slots: [{}], maxPlayers: 1, isMelee: false });
const menu = load('src/ui/mapBrowser.ts', {
  '../platform/kxxy': load('src/platform/kxxy.ts', {}, { window }),
  '../data/edition': { isRoc: () => false, onEditionChange() {} },
  '../assets/nativeInstall': { nativeMapSource: () => 'test', nativeMapImport: () => imported, refreshNativeMaps: async () => { refreshes++; return []; } },
  '../assets/remoteInstall': remote,
  '../assets/opfs': { MAPS_PREFIX: 'Maps\\' },
  '../world/mapInfo': { parseMapInfo: infoFor },
  '../world/mapPreview': { readMapPreview: () => null },
  '../world/mapRead': {
    readMapInfoOf: async (file, name) => infoFor(new Uint8Array(await file.arrayBuffer())),
    readMapPreviewOf: async () => null,
    decodeMinimap: async () => null,
  },
  './contextMenu': { closeContextMenu() {}, openContextMenu() {} },
  './glueDialog': { showGlueDialog() {} },
  './workingIndicator': { mountWorking() {} },
  './plusBadge': { clearPlusBadge() {}, markPlusMap() {} },
  '../game/chat': { stripMarkup: text => text },
  '../compat/mapFormat': { unsupportedReason: () => null },
  '../data/units': { loadUnitRegistry: () => new Map() },
  './gameFont': { gameFontsReady: () => true },
  './mapFind': { MapFind: class { skin() {} dispose() {} }, findSkinVars: () => ({}) },
  './mapSites': {}, './modal': { modalOver() {} },
  './mapSitesPanel': { MapSitesEntry: class { dispose() {} place() {} } },
}, { document, window, localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) } });
const makeFile = byte => ({ arrayBuffer: async () => new Uint8Array([byte]).buffer });
const mapA = 'Maps\\Download\\A.w3x', mapB = 'Maps\\Download\\B.w3x';
const menuMaps = new Map([[stockPath, makeFile(1)], [mapA, makeFile(2)], [mapB, makeFile(3)]]);
const vfs = { rawBytes: () => null };
const browser = new menu.MapBrowser(vfs, menuMaps);
await browser.openFolder('Download'); await browser.choose(mapA);
assert.equal(browser.selected.path, mapA);
browser.dispose();
const restored = new menu.MapBrowser(vfs, menuMaps);
assert.equal(restored.cwd, 'Download', 'folder is remembered instead of resetting to FrozenThrone');
await restored.refresh(); assert.equal(restored.selected.path, mapA, 'selected map restored after menu return');
menuMaps.set(mapA, makeFile(9));
assert.equal((await menu.readMapInfo(menuMaps, mapA)).name, 'Map 9', 'new File cannot use old path metadata');
let release;
menuMaps.set(mapA, { arrayBuffer: () => new Promise(resolve => { release = resolve; }) });
const slow = restored.choose(mapA);
await restored.choose(mapB);
release(new Uint8Array([7]).buffer); await slow;
assert.equal(restored.selected.path, mapB, 'old async choice cannot replace the latest selection');
imported = { path: stockPath, token: 'new-import' };
await restored.refresh();
assert.equal(restored.cwd, 'FrozenThrone');
assert.equal(restored.selected.path, stockPath, 'native import is revealed and selected');
const badPath = 'Maps\\Download\\Retry.w3x';
menuMaps.set(badPath, { arrayBuffer: async () => { throw new Error('provider offline'); } });
await restored.refresh(); await restored.openFolder('Download');
assert.equal(restored.entries.find(e => e.path === badPath).invalid, false, 'read failure stays visible');
assert.match(restored.entries.find(e => e.path === badPath).readError, /retry/i);
restored.screen = { element: { isConnected: true } };
const beforeResume = refreshes;
window.dispatchEvent(new Event('ow3:resume')); await restored.refresh();
assert.equal(refreshes, beforeResume + 1, 'foreground refresh is coalesced');
restored.dispose();
window.dispatchEvent(new Event('ow3:resume')); assert.equal(refreshes, beforeResume + 1, 'disposed menu never scans during match');

// Exercise the actual list click handlers, including a folder already selected by keyboard.
class ListElement extends EventTarget {
  classList = { add() {}, toggle() {} }; style = {}; children = []; scrollTop = 0;
  set textContent(value) { this.children = []; }
  appendChild(child) { this.children.push(child); }
}
document.createElement = () => new ListElement();
const { buildList } = load('src/ui/fdf/widgets.ts', {
  './library': { firstProp: () => undefined }, '../wc3Text': { wc3ToHtml: text => text }, '../gameTip': { setGameTip() {} },
}, { document });
const host = new ListElement(), list = buildList(host, {}, 1);
const screen = { list: () => list, frame: () => null };
const tree = new menu.MapBrowser(vfs, new Map([[mapA, makeFile(2)], ['Maps\\Download\\RPG\\Deep.w3x', makeFile(4)]]));
let opened, launches = 0;
const open = tree.openFolder.bind(tree);
tree.openFolder = path => opened = open(path);
tree.onActivate = () => launches++;
const row = label => {
  const hit = host.children[0].children.find(el => el.children[0].innerHTML === label);
  assert.ok(hit, `expected row ${label}`); return hit;
};
await tree.openFolder(''); tree.fillList(screen);
row('Download').dispatchEvent(new Event('click'));
assert.equal(tree.cwd, '', 'desktop click highlights only');
row('Download').dispatchEvent(new Event('dblclick')); await opened;
assert.equal(tree.cwd, 'Download');
window.ow3native = { platform: 'ios' };
tree.fillList(screen); list.select('folder:Download\\RPG');
row('RPG').dispatchEvent(new Event('click')); await opened;
assert.equal(tree.cwd, 'Download\\RPG', 'tap enters a highlighted nested folder');
for (const parent of ['Download', '']) {
  tree.fillList(screen); row('(up one level)').dispatchEvent(new Event('click')); await opened;
  assert.equal(tree.cwd, parent, 'one tap returns exactly one level');
}
tree.fillList(screen); row('Download').dispatchEvent(new Event('click')); await opened;
assert.equal(tree.cwd, 'Download'); tree.fillList(screen);
let chosen;
tree.choose = async path => { chosen = path; };
row('Map 2').dispatchEvent(new Event('click'));
assert.equal(chosen, mapA); assert.equal(launches, 0, 'a map tap only previews');
tree.dispose();

console.log('Map refresh: loose/archive precedence, replacement/deletion, RoC view, lazy retry/timeout, File identity, iOS folder taps, navigation/import and stale async selection passed');
