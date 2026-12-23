// Headless gate contract: no install, WebView, generated JS or real timers required.
// The source under test is the iOS cloud tree; keep the root game's gate out of this test.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');
const source = join(__dirname, '../../src/ui/gate.ts');
const code = ts.transpileModule(readFileSync(source, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
class UnsupportedBuildError extends Error {}

function page(local = false, ios = false) {
  const elements = [], listeners = new Map(), intervals = new Map(), timeouts = new Map(), frames = new Map(), mountedIOS = [];
  let now = 0, nextId = 0, pickerCalls = 0, readCalls = 0, profileCalls = 0, unbound = 0, built = 0;
  let inClick = false, picker = deferred(), read = deferred(), profile = deferred(), progress;
  const remembered = deferred(), values = [], loaded = [];
  class Element {
    hidden = false; disabled = false; textContent = ''; children = []; attrs = {};
    constructor(tag) {
      this.tag = tag;
      const classes = new Set();
      this.classList = { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) };
      elements.push(this);
    }
    append(...children) { for (const el of children) { this.children.push(el); if (typeof el === 'object' && el !== null) el.parent = this; } }
    appendChild(el) { this.append(el); }
    setAttribute(name, value) { this.attrs[name] = value; }
    remove() { this.parent.children = this.parent.children.filter(el => el !== this); }
  }
  const button = new Element('button'), buttonRoot = new Element('span'), barRoot = new Element('div');
  buttonRoot.append(button);
  const bar = { root: barRoot, set: value => values.push(value), setLabel: label => { bar.label = label; } };
  let onRead = () => {};
  const native = {
    isDesktopApp: () => true,
    hasLocalInstallPicker: () => local,
    pickLocalNativeInstall: () => {
      assert.ok(inClick);
      assert.equal(button.disabled, true);
      assert.match(status().textContent, /On My iPhone/);
      pickerCalls++;
      return picker.promise;
    },
    rememberedInstall: () => remembered.promise,
    pickNativeInstall: () => {
      assert.ok(inClick, 'native picker must be called directly in the click, without a timer/await first');
      assert.equal(button.disabled, true, 'disable before invoking the bridge');
      assert.match(status().textContent, /choose.*system picker/i, 'feedback before invoking the bridge');
      pickerCalls++;
      return picker.promise;
    },
    loadNativeInstall: () => { readCalls++; onRead(); return read.promise; },
  };
  const window = {
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    setInterval(fn) { const id = ++nextId; intervals.set(id, fn); return id; },
    clearInterval(id) { intervals.delete(id); },
  };
  const modules = {
    '../assets/nativeInstall': native,
    '../assets/opfs': {},
    // The load gate's logo (upstream: a WebP asset import).
    './openwar3-logo.webp': { default: 'openwar3-logo.webp' },
    '../vfs/loader': { loadProfile: (install, defaultProfile, report) => {
      assert.equal(install, 'picked install'); assert.equal(defaultProfile, 'default profile');
      profileCalls++; progress = report; return profile.promise;
    } },
    '../vfs/profiles': { DEFAULT_PROFILE: 'default profile' },
    '../vfs/version': {
      RECOMMENDED_INSTALL: 'Legacy', SUPPORTED_BUILDS: 'classic', UnsupportedBuildError,
      refusedFolderMessage: why => `Refused: ${why}`, wrongVersionMessage: () => 'Wrong version',
    },
    '@openwar3/ui/dom': {
      createPanel: () => { built++; return new Element('div'); },
      createGlueButton: opts => {
        built++;
        button.textContent = opts.label;
        return { root: buttonRoot, button, setDisabled: value => { button.disabled = value; }, setLabel: label => { button.textContent = label; } };
      },
      createProgressBar: () => { built++; return bar; },
      bindHotkeys: () => { built++; return () => { unbound++; }; },
    },
    // The iPhone is handed the KXXY launcher instead (src/ui/iosLauncher.ts, tools/ios-launcher-test.cjs).
    '../platform/kxxy': { isIOSApp: () => ios },
    './iosLauncher': { mountIOSLauncher: (rootElement, loaded) => {
      assert.equal(ios, true, 'the launcher is mounted on the iPhone alone');
      mountedIOS.push({ rootElement, loaded });
      return { dispose() { unbound++; } };
    } },
  };
  const exports = {};
  runInNewContext(code, {
    exports, require: name => { assert.ok(name in modules, `Unexpected import ${name}`); return modules[name]; },
    window, document: { createElement: tag => new Element(tag) }, Error,
    performance: { now: () => now },
    setTimeout: fn => { const id = ++nextId; timeouts.set(id, fn); return id; },
    clearTimeout: id => timeouts.delete(id),
    requestAnimationFrame: fn => { const id = ++nextId; frames.set(id, fn); return id; },
    cancelAnimationFrame: id => frames.delete(id),
  }, { filename: source });
  const root = new Element('root');
  const gate = exports.mountLoadGate(root, result => loaded.push(result));
  const status = () => elements.find(el => el.attrs.role === 'status');
  const cancel = () => elements.find(el => el.className === 'load-gate-link load-gate-cancel');
  const fire = detail => { for (const fn of listeners.get('ow3-install-selection') || []) fn({ detail }); };
  const click = () => { inClick = true; try { return button.onclick(); } finally { inClick = false; } };
  const run = map => { const [id, fn] = map.entries().next().value; map.delete(id); fn(); };
  return {
    gate, root, button, buttonRoot, bar, values, intervals, timeouts, frames, remembered, loaded,
    status, cancel, fire, click,
    localButton: () => elements.find(e => e.className === 'load-gate-link load-gate-local'),
    clickLocal: () => { inClick = true; try { return elements.find(e => e.className === 'load-gate-link load-gate-local').onclick(); } finally { inClick = false; } },
    get picker() { return picker; }, get read() { return read; }, get profile() { return profile; },
    get pickerCalls() { return pickerCalls; }, get readCalls() { return readCalls; },
    get profileCalls() { return profileCalls; }, get unbound() { return unbound; },
    get listenerCount() { return listeners.get('ow3-install-selection')?.size || 0; },
    get mountedIOS() { return mountedIOS; }, get built() { return built; },
    progress: (...args) => progress(...args),
    onRead: fn => { onRead = fn; },
    nextPick: () => { picker = deferred(); read = deferred(); profile = deferred(); },
    tick: () => { now += 1000; for (const fn of intervals.values()) fn(); },
    timeout: () => run(timeouts), frame: () => run(frames),
  };
}
const ready = async () => {
  const p = page();
  assert.equal(p.button.disabled, true, 'remembered-install check is guarded');
  await p.click(); assert.equal(p.pickerCalls, 0);
  p.remembered.resolve({ path: null, valid: false, present: false, version: null });
  await flush(); assert.equal(p.button.disabled, false);
  return p;
};
const noTimers = p => {
  assert.equal(p.intervals.size + p.timeouts.size + p.frames.size, 0, 'all animation and completion timers released');
};
const idle = p => {
  assert.equal(p.button.disabled, false);
  assert.equal(p.buttonRoot.hidden, false);
  assert.equal(p.bar.root.hidden, true);
  assert.equal(p.cancel().hidden, true);
  assert.equal(p.button.textContent, 'Choose Warcraft III Folder');
  noTimers(p);
};
const select = async p => {
  const pending = p.click(); p.picker.resolve({ path: 'Classic' }); await flush(); return { pending };
};

(async () => {
  const p = await ready();
  const originalStatus = p.status().textContent;
  p.fire('checking'); assert.equal(p.status().textContent, originalStatus, 'ignore stages outside selection');
  for (const outcome of ['cancel', 'refused', 'error']) {
    p.nextPick();
    const pending = p.click();
    assert.equal(p.pickerCalls, ['cancel', 'refused', 'error'].indexOf(outcome) + 1);
    assert.equal(p.button.disabled, true);
    assert.match(p.button.textContent, /choosing/i);
    assert.match(p.status().textContent, /system picker/i);
    assert.equal(p.cancel().hidden, true, 'no pretend JS cancellation of the native picker');
    noTimers(p); // In particular there is no JS timeout racing the native promise.
    await p.click(); assert.equal(p.pickerCalls, ['cancel', 'refused', 'error'].indexOf(outcome) + 1);
    p.fire('checking'); assert.match(p.status().textContent, /checking.*folder/i);
    p.fire('unexpected'); assert.match(p.status().textContent, /checking.*folder/i);
    p.fire('choosing'); assert.match(p.status().textContent, /system picker/i);
    if (outcome === 'cancel') p.picker.resolve(null);
    else if (outcome === 'refused') p.picker.resolve({ refused: 'not an install' });
    else p.picker.reject(new Error('Native selection timed out'));
    await pending;
    idle(p);
    assert.equal(p.readCalls, 0, 'cancel/refused/error never reads or clears the remembered install');
    assert.equal(p.status().classList.contains('error'), outcome !== 'cancel');
    assert.match(p.status().textContent, outcome === 'cancel' ? /no.*selected/i : outcome === 'refused' ? /refused.*not an install/i : /timed out/i);
    const message = p.status().textContent;
    p.fire('checking'); assert.equal(p.status().textContent, message);
  }
  p.gate.dispose(); assert.equal(p.listenerCount, 0); assert.equal(p.unbound, 1);

  // The animation must already be alive inside read(), including on remembered auto-mounts.
  for (const auto of [false, true]) {
    const q = auto ? page() : await ready();
    q.onRead(() => {
      assert.equal(q.bar.root.hidden, false); assert.equal(q.buttonRoot.hidden, true);
      assert.equal(q.button.disabled, true); assert.equal(q.cancel().hidden, false);
      assert.equal(q.bar.label, 'Loading game data…');
      assert.equal(q.intervals.size, 1, 'start creep before awaiting read()');
    });
    let pending;
    if (auto) { q.remembered.resolve({ path: 'Classic', valid: true }); await flush(); }
    else ({ pending } = await select(q));
    q.tick(); assert.ok(q.values.at(-1) > 0 && q.values.at(-1) < 0.1);
    q.fire('checking'); assert.equal(q.bar.label, 'Loading game data…'); assert.equal(q.status().textContent, '');
    q.read.reject('manifest unavailable'); await pending; await flush();
    idle(q); assert.match(q.status().textContent, /manifest unavailable/);
    q.gate.dispose();
  }

  // Successful selection still mounts the same install and profile, with monotone progress
  // and the existing completion hold + animation frame before handing off to the menu.
  const s = await ready();
  const { pending: success } = await select(s);
  s.read.resolve('picked install'); await flush(); assert.equal(s.profileCalls, 1);
  s.progress('preload', 0.6); assert.equal(s.intervals.size, 0);
  const high = s.values.at(-1); s.progress('old report', 0.2); assert.equal(s.values.at(-1), high);
  s.profile.resolve('mounted game'); await flush();
  assert.equal(s.bar.label, 'Data successfully loaded'); assert.equal(s.values.at(-1), 1);
  assert.equal(s.loaded.length, 0); assert.equal(s.cancel().hidden, true);
  s.timeout(); await flush(); s.frame(); s.timeout(); await success;
  assert.deepEqual(s.loaded, ['mounted game']); noTimers(s); s.gate.dispose();

  for (const error of [new Error('bad archive'), new UnsupportedBuildError('Unsupported classic build')]) {
    const q = await ready(); const { pending } = await select(q);
    q.read.resolve('picked install'); await flush(); q.profile.reject(error); await pending;
    idle(q); assert.ok(q.status().classList.contains('error')); assert.ok(q.status().textContent.includes(error.message));
    q.gate.dispose();
  }

  // Cancelling a pending read clears immediately; an abandoned result cannot mount, and its
  // finally must not clear the NEW mount's timer when it eventually settles.
  const c = await ready(); const { pending: abandoned } = await select(c);
  const oldRead = c.read; c.cancel().onclick(); idle(c);
  c.nextPick(); const { pending: retry } = await select(c);
  oldRead.resolve('abandoned install'); await abandoned;
  assert.equal(c.profileCalls, 0); assert.equal(c.intervals.size, 1);
  c.cancel().onclick(); idle(c); c.read.reject(new Error('late read error')); await retry;
  assert.equal(c.status().textContent, ''); c.gate.dispose();

  // A late preload report must not touch the new mount either.
  const a = await ready(); const { pending: oldMount } = await select(a);
  a.read.resolve('picked install'); await flush();
  const oldProfile = a.profile;
  a.cancel().onclick(); idle(a); a.nextPick(); const { pending: newMount } = await select(a);
  const before = a.values.length; a.progress('stale preload', 0.9);
  assert.equal(a.values.length, before); assert.equal(a.intervals.size, 1);
  oldProfile.resolve('abandoned game'); await oldMount;
  assert.equal(a.intervals.size, 1); assert.equal(a.loaded.length, 0);
  a.gate.dispose(); noTimers(a); a.read.resolve('picked install'); await newMount;

  // Dispose during every async boundary: remove the stage listener and hotkeys, release
  // timers immediately, and prevent late promises from reading, mounting or opening a menu.
  for (const stage of ['remembered', 'picker resolve', 'picker reject', 'read', 'profile', 'hold', 'frame', 'frame timeout']) {
    const q = stage === 'remembered' ? page() : await ready();
    let pending;
    if (stage.startsWith('picker')) pending = q.click();
    else if (stage !== 'remembered') {
      ({ pending } = await select(q));
      if (stage !== 'read') { q.read.resolve('picked install'); await flush(); }
      if (['hold', 'frame', 'frame timeout'].includes(stage)) { q.profile.resolve('mounted game'); await flush(); }
      if (stage.startsWith('frame')) { q.timeout(); await flush(); }
      if (stage === 'frame timeout') q.frame();
    }
    q.gate.dispose();
    noTimers(q); assert.equal(q.listenerCount, 0); assert.equal(q.root.children.length, 0); assert.equal(q.unbound, 1);
    const before = q.values.length, message = q.status().textContent;
    q.fire('checking'); assert.equal(q.status().textContent, message);
    if (stage === 'remembered') q.remembered.resolve({ path: 'Classic', valid: true });
    else if (stage === 'picker resolve') q.picker.resolve({ path: 'Classic' });
    else if (stage === 'picker reject') q.picker.reject(new Error('late picker error'));
    else if (stage === 'read') q.read.resolve('picked install');
    else if (stage === 'profile') { q.progress('late preload', 1); q.profile.resolve('mounted game'); }
    await pending; await flush();
    noTimers(q); assert.equal(q.loaded.length, 0); assert.equal(q.values.length, before);
    if (stage === 'remembered' || stage.startsWith('picker')) assert.equal(q.readCalls, 0);
    if (stage === 'read') assert.equal(q.profileCalls, 0);
    await q.click();
  }
  const local = page(true);
  local.remembered.resolve({ path: null, valid: false }); await flush();
  assert.equal(local.localButton().disabled, false);
  assert.equal(local.localButton().hidden, false);
  const localPick = local.clickLocal();
  assert.equal(local.localButton().disabled, true);
  await local.clickLocal(); assert.equal(local.pickerCalls, 1);
  local.picker.resolve(null); await localPick;
  assert.equal(local.localButton().disabled, false);
  assert.match(local.status().textContent, /No Warcraft III folder selected/);
  local.gate.dispose();

  // On the iPhone the gate IS the KXXY launcher: the desktop gate is not built at all — no
  // panel, no button, no remembered-install read — and the launcher gets the same root and handoff.
  const phone = page(false, true);
  assert.equal(phone.mountedIOS.length, 1);
  assert.equal(phone.mountedIOS[0].rootElement, phone.root);
  assert.equal(typeof phone.mountedIOS[0].loaded, 'function', 'the launcher hands its mount to the same menu path');
  assert.equal(phone.built, 0); assert.equal(phone.readCalls, 0); assert.equal(phone.pickerCalls, 0);
  assert.equal(phone.listenerCount, 0, 'the desktop gate\'s stage listener is not on the iPhone');
  phone.gate.dispose(); assert.equal(phone.unbound, 1);
  const desktop = await ready();
  assert.equal(desktop.mountedIOS.length, 0); assert.ok(desktop.built > 0); desktop.gate.dispose();
  console.log('iOS gate: immediate picker feedback, retry, local browser, stage events, pre-read progress, mount handoff, cancellation, disposal and the iPhone handoff passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
