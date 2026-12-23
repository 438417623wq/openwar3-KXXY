import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Run the actual startGame/loadGame functions with failed file, scene and script dependencies.
// A failure before the loading screen exists must be as recoverable as one after it appeared.
const source = readFileSync('src/main.ts', 'utf8');
const ast = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true);
const functions = ast.statements.filter(node => ts.isFunctionDeclaration(node)
  && ['startGame', 'loadGame'].includes(node.name?.text)).map(node => node.getText(ast)).join('\n');
assert.ok(functions.includes('async function loadGame'));
const compile = text => ts.transpileModule(text, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
} }).outputText;
const reportContext = { exports: {}, console: { info() {} }, Date, Error };
vm.runInNewContext(compile(readFileSync('src/game/mapLoad.ts', 'utf8')), reportContext);

async function run(failAt, beforeScene = false) {
  const calls = [], events = [];
  const failure = new Error('fixture failure: ' + failAt);
  const scene = {
    waitForRequiredMap: async () => fail('terrain'),
    startCustom: async () => fail('script'),
    startMelee: async () => fail('script'),
    preloadForStart: async () => fail('preload'),
    waitForInitialRender: async () => fail('render'),
    holdAtStart: value => events.push(['hold', value]),
    setLoadingScreen() {}, setPendingSave() {}, setReplayKeyframes() {}, setReplayMap() {}, hostFor() {},
  };
  const loading = {
    setProgress() {}, setMinimapPreview() {}, finish() {},
    waitForKey: async () => fail('ready'), dispose: () => calls.push('loading.dispose'),
  };
  function fail(stage) { if (failAt === stage) throw failure; }
  let shown, returnToMenu;
  const context = {
    console: { info() {}, error() {}, warn() {} }, Map, Uint8Array, Error, Date, File,
    performance: { now: () => 0 },
    __OW3_VERSION__: 'test', __OW3_COMMIT__: 'build-id',
    MapLoadAttempt: reportContext.exports.MapLoadAttempt,
    HEADLESS: false,
    mapLoadBusy: false, pendingCampaign: null, campaignState: null,
    meleeConfig: null, matchLink: null, matchBegan: null, replayPatchWas: null,
    replayKeys: null, lastMatch: null, campaignSelectForced: false,
    mapScene: null, mapCanvas: {}, installMaps: new Map(), installFlavour: 'fixture',
    setActiveCampaign() {}, setMapDataSet() {},
    sessionStorage: { setItem: (key, report) => { shown = JSON.parse(report); } },
    glue: { leave: async () => fail('menu'), setScene() {}, show: async () => calls.push('menu.show') },
    glueAudio: { stop() {} }, sounds: { setLoadingGate() {} },
    showLoadingScreen: async () => { fail('screen'); return loading; },
    enterMap: async () => {
      if (!beforeScene) context.mapScene = scene;
      fail('world');
      context.mapScene = scene;
    },
    endMatch: () => { calls.push('endMatch'); context.mapScene = null; },
    freshMapCanvas: () => calls.push('freshMapCanvas'),
    show: () => calls.push('show'),
    showMapLoadFailure: (report, back) => { shown = report; returnToMenu = back; },
    document: { body: { classList: { remove() {} } } },
    loadingCanvas: { hidden: false }, loadingLayer: { replaceChildren() {} },
    nextFrame: async () => {}, previewOf: () => null, fnv64: () => 'hash-fixture',
    MIN_FULL_BAR_MS: 0, START_HOLD_MS: 0, wait: async () => {},
    resolver: { installSource: {} }, showMenuBackground: async () => {}, menuScene: {},
    skirmishScreen: () => ({}),
  };
  vm.createContext(context);
  vm.runInContext(compile(functions), context);
  const map = { name: 'custom.w3x', webkitRelativePath: 'Maps\\Download\\custom.w3x',
    arrayBuffer: async () => { fail('read'); return Uint8Array.of(1, 2, 3).buffer; } };
  await context.startGame(map, { name: 'Custom map', isMelee: false }, { slots: [] }, undefined, undefined, map.webkitRelativePath);
  assert.equal(context.mapLoadBusy, false, 'load lock always releases');
  if (failAt) {
    assert.equal(shown.stage, failAt);
    assert.equal(shown.error, failure.message);
    assert.equal(shown.path, map.webkitRelativePath);
    assert.equal(shown.version, 'test');
    assert.equal(calls.filter(call => call === 'endMatch').length, 1);
    assert.ok(!events.some(([name, value]) => name === 'hold' && value === false), 'failed match never starts ticking');
    assert.equal(context.loadingCanvas.hidden, true);
    assert.equal(typeof returnToMenu, 'function');
    await returnToMenu();
    assert.ok(calls.includes('menu.show'), 'failure can return to a fresh menu');
    if (beforeScene || ['menu', 'read', 'screen'].includes(failAt)) assert.ok(calls.includes('freshMapCanvas'));
  } else {
    assert.equal(shown, undefined);
    assert.ok(events.some(([name, value]) => name === 'hold' && value === false));
    assert.ok(calls.includes('loading.dispose'));
    assert.ok(!calls.includes('endMatch'));
  }
}
for (const stage of ['menu', 'read', 'screen', 'world', 'terrain', 'script', 'preload', 'render', 'ready']) await run(stage);
await run('world', true);
await run(null);
console.log('Map loading: 10 failure paths recover without releasing the world; successful load still begins.');
