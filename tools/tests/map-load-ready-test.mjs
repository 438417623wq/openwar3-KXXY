// No install, browser or build output needed. Drive the actual load gates and the patched
// viewer's failure branches; initialization defaults must remain non-fatal.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
const require = createRequire(import.meta.url);
const source = p => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
let now = 0, next = 0;
const timers = new Map(), frames = new Map(), listeners = new Set();
const page = { hidden: false, addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn) };
const env = {
  Error, Promise, performance: { now: () => now }, document: page,
  setTimeout: (fn, ms) => { const id = ++next; timers.set(id, { at: now + ms, fn }); return id; },
  clearTimeout: id => timers.delete(id),
  requestAnimationFrame: fn => { const id = ++next; frames.set(id, fn); return id; },
  cancelAnimationFrame: id => frames.delete(id),
};
function compile(p) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source(p), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { ...env, exports }, { filename: p });
  return exports;
}
const { waitForLoad, waitForFrames, LoadTimeoutError } = compile('src/render/loadReady.ts');
const { watchMapInitialization } = compile('src/render/mapInitialization.ts');
function advance(ms) {
  now += ms;
  for (const [id, task] of [...timers]) if (task.at <= now) { timers.delete(id); task.fn(); }
}
function draw() { for (const [id, fn] of [...frames]) { frames.delete(id); fn(); } }
function hidden(on) { page.hidden = on; for (const fn of [...listeners]) fn(); }
function clean() { assert.equal(timers.size, 0); assert.equal(frames.size, 0); assert.equal(listeners.size, 0); }

assert.equal(await waitForLoad(Promise.resolve(7), 'base files', 10), 7);
await assert.rejects(waitForLoad(Promise.reject(new Error('bad SLK')), 'base files', 10), /base files: bad SLK/);
clean();
const pending = waitForLoad(new Promise(() => {}), 'terrain', 10);
const expires = assert.rejects(pending, LoadTimeoutError); advance(11); await expires; clean();
const hold = waitForLoad(new Promise(() => {}), 'first frame', 10);
const holdCheck = assert.rejects(hold, LoadTimeoutError);
advance(4); hidden(true); advance(10000); assert.equal(timers.size, 0);
hidden(false); advance(5); assert.equal(timers.size, 1); advance(2); await holdCheck; clean();
const abort = new AbortController();
const stopped = assert.rejects(waitForLoad(new Promise(() => {}), 'map', 100, abort.signal), /disposed/);
abort.abort(new Error('disposed')); await stopped; clean();
let ready = false;
const frame = waitForFrames(() => ready, 'drawing', 10);
draw(); assert.equal(frames.size, 1); ready = true; draw(); await frame; clean();
const failedFrame = assert.rejects(waitForFrames(() => { throw new Error('GPU failed'); }, 'drawing', 10), /GPU failed/);
draw(); await failedFrame; clean();
const neverDraws = assert.rejects(waitForFrames(() => false, 'drawing', 10), LoadTimeoutError);
advance(11); await neverDraws; clean();

const prototype = { warnOnce() {} };
function engine(hasMain = true) { return { interp: { rt: Object.assign(Object.create(prototype), { functions: new Map(hasMain ? [['main', {}]] : []), hostFunctions: new Map() }) } }; }
assert.throws(() => watchMapInitialization(engine(false)), /main/);
const ordinary = engine(); const finish = watchMapInitialization(ordinary);
ordinary.interp.rt.warnOnce('DzAPI_Example', 'unknown function');
ordinary.interp.rt.warnOnce('BlzOptional', undefined);
ordinary.interp.rt.warnOnce('optionalNative', 'threw: unsupported operation');
finish(); assert.equal(Object.hasOwn(ordinary.interp.rt, 'warnOnce'), false);
const crashed = engine(); const finishCrash = watchMapInitialization(crashed);
crashed.interp.rt.warnOnce('main', 'trigger thread threw: broken init');
assert.throws(finishCrash, /broken init/); assert.equal(Object.hasOwn(crashed.interp.rt, 'warnOnce'), false);
const killed = engine(); const finishKilled = watchMapInitialization(killed);
killed.interp.rt.warnOnce('<unset>x', 'read of uninitialised local "x" — thread killed');
assert.throws(finishKilled, /thread killed/);
const saved = engine(); watchMapInitialization(saved, true)(); assert.equal(Object.hasOwn(saved.interp.rt, 'warnOnce'), false);
const lua = engine(false); lua.interp.rt.hostFunctions.set('main', {}); watchMapInitialization(lua)();

const Viewer = require('mdx-m3-viewer/dist/cjs/viewer/handlers/w3x/viewer').default;
const MapWorld = require('mdx-m3-viewer/dist/cjs/viewer/handlers/w3x/map').default;
await assert.rejects(Viewer.prototype.loadBaseFiles.call({ loadBaseFile: () => Promise.resolve(undefined) }), /base files/);
let baseReady = false;
const table = () => ({ load() {} });
const successful = { loadBaseFile: () => Promise.resolve({ data: '' }), terrainData: table(), cliffTypesData: table(), waterData: table(), doodadsData: table(), doodadMetaData: table(), destructableMetaData: table(), unitsData: table(), unitMetaData: table(), emit: () => { baseReady = true; } };
await Viewer.prototype.loadBaseFiles.call(successful); assert.equal(successful.loadedBaseFiles, true); assert.equal(baseReady, true);
await assert.rejects(MapWorld.prototype.loadTerrainCliffsAndWater.call({ map: { get: () => null } }), /required terrain/);
await assert.rejects(MapWorld.prototype.loadTerrainCliffsAndWater.call({ map: { get: () => ({ bytes: () => new Uint8Array([1, 2]) }) } }), /war3map.w3e/);
const mapSource = source('src/render/mapViewer.ts');
assert.match(mapSource, /await waitForLoad\(viewer\.baseFilesPromise/);
assert.match(mapSource, /await waitForLoad\(map\.terrainPromise/);
assert.match(mapSource, /if \(!map\.terrainReady\) throw/);
assert.match(mapSource, /if \(!this\.rts \|\| !this\.viewer\.map\) throw new Error\("Cannot initialize the custom map/);
assert.match(mapSource, /this\.renderedMap = null; \/\/ require a frame AFTER setup/);
console.log('Load readiness regression checks passed: success, rejection, deadline, background, cancellation, required terrain, initialization defaults/crashes and restore.');
