// Headless: the iPhone's launcher (src/ui/iosLauncher.ts) on the APK's own page, without a
// WebView. The page here is the real public/launcher/index.html and launcher.css, parsed by a
// DOM that is just big enough for what the launcher does — ids, classes, `[data-panel]`, text
// nodes, a dialog — so a button the launcher reaches for and the page does not have fails here,
// and so does a sentence the engine or the shell says and the launcher leaves in English
// (src/ui/installTextZh.ts is run over every one of them). The launcher's words are held to the
// APK's own (android/controls-source/launcher/launcher.js) wherever the two apps agree.
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');
const root = join(__dirname, '..', '..');
const compile = file => {
  const js = ts.transpileModule(readFileSync(join(root, file), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  // Each module in a scope of its own: several run in one context below, and their top-level
  // `const x_1 = require(…)` bindings would otherwise collide on the context's global scope.
  return `(function (exports, require) {${js}\n})`;
};
const read = file => readFileSync(join(root, file), 'utf8');
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const answered = value => { const pending = deferred(); pending.resolve(value); return pending; };
// Let every promise that is already unblocked settle: a macrotask boundary, after which the
// microtask queue has drained whole — awaiting a resolved promise 12 times does not always do.
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };
const VERSION = JSON.parse(read('package.json')).version;
const CHINESE = /[\u4e00-\u9fff]/;

// --- a DOM big enough for the launcher ------------------------------------------------------------------
class Node {
  constructor() { this.parent = null; this.childNodes = []; }
  get firstChild() { return this.childNodes[0] ?? null; }
  replaceChildren(...nodes) { for (const node of this.childNodes) node.parent = null; this.childNodes = []; for (const node of nodes) this.append(node); }
  remove() { if (!this.parent) return; this.parent.childNodes = this.parent.childNodes.filter(node => node !== this); this.parent = null; }
  append(...nodes) { for (let node of nodes) { if (typeof node === 'string') node = new Text(node); node.remove(); node.parent = this; this.childNodes.push(node); } }
}
class Text extends Node {
  constructor(text) { super(); this.text = text; }
  get textContent() { return this.text; }
  set textContent(value) { this.text = String(value); }
}
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'path', 'source', 'stop', 'track', 'wbr']);
// Built from strings, not literals: a regex literal that OPENS with `<!--` is cut short by the
// scanner (HTML-like comments, ECMA-262 Annex B), and these have slashes inside their classes.
const TAGS = new RegExp('<!--[\\s\\S]*?-->|<![^>]*>|<\\/([\\w-]+)\\s*>|<([\\w-]+)((?:\\s+[^\\s=>/]+(?:\\s*=\\s*(?:"[^"]*"|\'[^\']*\'|[^\\s"\'=<>`]+))?)*)\\s*(/?)>|([^<]+)', 'g');
const ATTRS = new RegExp('([^\\s=>/]+)(?:\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'=<>`]+)))?', 'g');
const decode = text => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const encode = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function dom() {
  class Element extends Node {
    constructor(tag) {
      super();
      this.tag = tag; this.attrs = new Map(); this.onclick = null; this.dataset = {};
      const classes = new Set();
      this.classList = {
        add: name => classes.add(name), remove: name => classes.delete(name), has: name => classes.has(name),
        toggle: (name, force) => { const on = force === undefined ? !classes.has(name) : !!force; if (on) classes.add(name); else classes.delete(name); return on; },
      };
    }
    get id() { return this.attrs.get('id') ?? ''; }
    get className() { return this.attrs.get('class') ?? ''; }
    set className(value) { this.attrs.set('class', value); }
    get href() { return this.attrs.get('href') ?? ''; }
    set href(value) { this.attrs.set('href', String(value)); }
    get children() { return this.childNodes.filter(node => node instanceof Element); }
    get textContent() { return this.childNodes.map(node => node.textContent).join(''); }
    set textContent(value) { this.replaceChildren(); if (value !== '') this.append(new Text(String(value))); }
    get innerHTML() {
      return this.childNodes.map(node => node instanceof Text ? encode(node.text)
        : `<${node.tag}${[...node.attrs].map(([name, value]) => name === 'hidden' ? ' hidden' : ` ${name}="${encode(value)}"`).join('')}>${VOID.has(node.tag) ? '' : `${node.innerHTML}</${node.tag}>`}`).join('');
    }
    set innerHTML(html) { this.replaceChildren(); for (const node of parse(html)) this.append(node); }
    prepend(...nodes) { for (let node of [...nodes].reverse()) { if (typeof node === 'string') node = new Text(node); node.remove(); node.parent = this; this.childNodes.unshift(node); } }
    appendChild(node) { this.append(node); return node; }
    click() { assert.equal(this.tag, 'input'); assert.equal(this.type, 'file'); assert.equal(this.multiple, true); this.clicked = true; }
    setAttribute(name, value) { this.attrs.set(name, String(value)); }
    toggleAttribute(name, force) { const on = force === undefined ? !this.attrs.has(name) : !!force; if (on) this.attrs.set(name, ''); else this.attrs.delete(name); return on; }
    removeAttribute(name) { this.attrs.delete(name); }
    showModal() { assert.equal(this.tag, 'dialog'); assert.equal(this.open, false, 'showModal on a closed dialog'); this.open = true; }
    close() { assert.equal(this.tag, 'dialog'); this.open = false; }
    get open() { return this.attrs.get('open') === ''; }
    set open(value) { if (value) this.attrs.set('open', ''); else this.attrs.delete('open'); }
    matches(selector) {
      if (selector.startsWith('#')) return this.id === selector.slice(1);
      if (selector.startsWith('.')) return this.className.split(/\s+/).includes(selector.slice(1));
      const attribute = /^\[([\w-]+)\]$/.exec(selector);
      if (attribute) return this.attrs.has(attribute[1]);
      return this.tag === selector;
    }
    querySelectorAll(selector) { return this.children.flatMap(child => [child, ...child.querySelectorAll(selector)]).filter(node => node.matches(selector)); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  }
  /** The launcher page's own shape: nested elements, attributes, text. Enough of HTML for one page. */
  const parse = html => {
    const top = new Element('#top');
    let current = top;
    for (const match of html.matchAll(TAGS)) {
      if (match[0].startsWith('<!')) continue;
      if (match[1]) {
        let node = current;
        while (node && node.tag !== match[1].toLowerCase()) node = node.parent;
        if (node) current = node.parent;
      } else if (match[2]) {
        const element = new Element(match[2].toLowerCase());
        for (const attribute of match[3].matchAll(ATTRS)) {
          const name = attribute[1].toLowerCase(), value = decode(attribute[2] ?? attribute[3] ?? attribute[4] ?? '');
          element.attrs.set(name, value);
          if (name.startsWith('data-')) element.dataset[name.slice(5).replace(/-(\w)/g, (_, letter) => letter.toUpperCase())] = value;
          if (name === 'hidden') element.hidden = true;
        }
        current.append(element);
        if (!VOID.has(element.tag) && !match[4]) current = element;
      } else if (match[5] !== undefined) {
        current.append(new Text(decode(match[5])));
      }
    }
    return top.childNodes;
  };
  return { Element, parse };
}

// --- the APK's own words, read out of its script ----------------------------------------------------------
const APK = read('android/controls-source/launcher/launcher.js');
const apkLines = new Map([...APK.matchAll(/line\('([^']+)'(?:,\s*'([^']+)')?\)/g)].map(match => [match[1], match[2] ?? '']));
const apkProjects = [...APK.matchAll(/\['([^']+)', '(https:\/\/[^']+)'\]/g)].map(match => [match[1], match[2]]);
// Some of its lines are written as ternaries (`kind === 'maps' ? '…' : '…'`), which the pattern above does not reach.
const apkText = pattern => { const match = pattern.exec(APK); assert.ok(match, `launcher.js still says it this way: ${pattern}`); return match[1]; };

// --- the real modules the launcher leans on ---------------------------------------------------------------
const real = (file, modules) => {
  const exports = {};
  runInNewContext(compile(file), { Object, String, Array, Number, RegExp, JSON }, { filename: join(root, file) })(exports, name => { assert.ok(name in modules, `${file}: unexpected import ${name}`); return modules[name]; });
  return exports;
};
const version = real('src/vfs/version.ts', { './casc': { buildInfoVersion: () => null, isCascInstall: () => false }, './mpqEra': { isMpqEraInstall: () => true } });
const zh = real('src/ui/installTextZh.ts', { '../vfs/version': version });

// --- 1. every sentence the engine says about a folder, in the launcher's language -------------------------
const translated = text => {
  const line = zh.localizeInstallVerdict(text);
  assert.ok(line !== text, `left in English: ${text}`);
  assert.ok(!/That folder|We recommend/.test(line), `half-translated: ${line}`);
  assert.ok(CHINESE.test(line) && line.endsWith('。'), `not a Chinese sentence: ${line}`);
  return line;
};
assert.equal(zh.localizeInstallVerdict('Something the engine has never said.'), 'Something the engine has never said.', 'what is not recognised is shown as it came');
assert.equal(zh.localizeInstallVerdict(`Something new. Supported versions: ${version.SUPPORTED_BUILDS}. We recommend ${version.RECOMMENDED_INSTALL}.`), `Something new. Supported versions: ${version.SUPPORTED_BUILDS}. We recommend ${version.RECOMMENDED_INSTALL}.`, 'a sentence it does not know is never half-translated: the advice stays with it');
// A sentence with no tail — the engine's own words about the folder, without its advice — is still
// its sentence: translated, and given the advice every other refusal carries.
const tailless = version.wrongVersionMessage('2.0.4').replace(/ Supported versions:.*$/, '');
assert.equal(zh.localizeInstallVerdict(tailless), zh.localizeInstallVerdict(version.wrongVersionMessage('2.0.4')));
assert.equal(zh.localizeInstallVerdict('That folder is Reign of Chaos without The Frozen Throne. OpenWar3 plays both out of a Frozen Throne install'), zh.localizeInstallVerdict(version.refusedFolderMessage({ version: null, reignOfChaos: true })));
assert.equal(zh.localizeInstallVerdict('That folder has no Warcraft III game data in it. Select the Warcraft III folder itself — the one with Warcraft III.exe in it.'), zh.localizeInstallVerdict(version.refusedFolderMessage({ version: null, reignOfChaos: false })));
for (const [what, message, expect] of [
  ['a build that does not say which it is', version.wrongVersionMessage(null), ['没有说明']],
  ['1.27a', version.wrongVersionMessage('1.27a'), ['Warcraft III 1.27a，']],
  ['1.26.0.6401', version.wrongVersionMessage('1.26.0.6401'), ['Warcraft III 1.26.0.6401，']],
  ['Reforged', version.wrongVersionMessage('2.0.4'), ['Warcraft III 2.0.4（重制版', '重制版']],
  ['1.32', version.wrongVersionMessage('1.32.10'), ['1.32.10', '重制版']],
  ['a 1.29 build with changed files', version.unsupportedMpqMessage(['War3.mpq', 'War3x.mpq', 'War3Local.mpq', 'Deprecated.mpq']), ['Warcraft III 1.29 版本', '已被修改']],
  ['a 1.28 build', version.unsupportedMpqMessage(['war3.mpq', 'war3x.mpq', 'war3local.mpq']), ['Warcraft III 1.28 版本']],
  ['an older build', version.unsupportedMpqMessage(['war3.mpq', 'war3x.mpq']), ['较旧的 Warcraft III 版本']],
  ['Reign of Chaos alone', version.refusedFolderMessage({ version: null, reignOfChaos: true }), ['冰封王座']],
  ['no game data', version.refusedFolderMessage({ version: null, reignOfChaos: false }), ['Warcraft III.exe']],
]) {
  const line = translated(message);
  for (const part of expect) assert.ok(line.includes(part), `${what}: "${line}" says ${part}`);
  assert.ok(line.includes('1.17、1.27b、1.28.5、1.29.1、1.29.2、1.30.1、1.30.4 和 1.31.1') && line.includes('建议使用 Warcraft III 1.29') && line.includes('Warcraft III (Legacy)'), `${what}: names what is supported and what to bring`);
}
// The five sentences above are ALL of version.ts's. A sixth the engine learns fails here until it is translated.
const sentences = [...read('src/vfs/version.ts').matchAll(/`[^`]*That folder[^`]*`/g)].length;
assert.equal(sentences, 5, `version.ts has ${sentences} "That folder" sentences; tools/ios-launcher-test.cjs and installTextZh.ts must learn the new one`);
// …and so must every stage a mount reports (vfs/loader.ts, mpqEra.ts, casc.ts).
const stages = readdirSync(join(root, 'src/vfs')).filter(name => name.endsWith('.ts'))
  .flatMap(file => [...read(`src/vfs/${file}`).matchAll(/onProgress\?\.\((?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g)].map(match => match[1] ?? match[2] ?? match[3]));
assert.ok(stages.length >= 5);
for (const stage of stages) {
  const sample = /^Mounting/.test(stage) ? 'Mounting War3.mpq…' : /^Loading game data/.test(stage) ? 'Loading game data… 42%' : stage;
  const line = zh.localizeLoadStage(sample);
  assert.ok(line !== sample && CHINESE.test(line) && !/Mounting|Reading|Loading|Bringing|Preparing/.test(line), `stage left in English: ${sample} → ${line}`);
}
assert.equal(zh.localizeLoadStage('Loading game data… 42%'), '正在加载游戏数据… 42%');
assert.equal(zh.localizeLoadStage('Loading game data…'), '正在加载游戏数据…');
assert.equal(zh.localizeLoadStage('Mounting War3.mpq…'), '正在挂载 War3.mpq…');
assert.equal(zh.localizeLoadStage('Something else entirely…'), 'Something else entirely…', 'an unknown stage is shown, not hidden');

// …and every failure the shell or the install door can hand the page: GameBridge.swift's replies
// and picker errors, the install door's own, and the range readers'. Read out of their sources,
// so a sentence the shell learns tomorrow is named here until it is said in Chinese.
const swift = readdirSync(join(root, 'ios/OpenWar3')).filter(name => name.endsWith('.swift')).map(name => read(`ios/OpenWar3/${name}`)).join('\n');
const shellErrors = [...swift.matchAll(/(?:finishPick\(error: |replyHandler\(nil, )"((?:[^"\\\n]|\\.)*)"/g)].map(match => match[1])
  .map(text => text.replace(/\\\(([^)]*)\)/g, (_, what) => /error/.test(what) ? 'The disk is gone.' : 'X'));
assert.ok(shellErrors.length >= 10, `the shell hands the page ${shellErrors.length} different sentences`);
assert.ok(shellErrors.includes('A folder selection is already in progress.') && shellErrors.includes('Could not read this folder: The disk is gone.'), 'the scan reads the shell\'s errors as it writes them');
const doorErrors = ['The install could not be read (500).', 'The install could not be read (404).'];
assert.ok(read('src/assets/nativeInstall.ts').includes('`The install could not be read (${res.status}).`'), 'the install door\'s sentence is the one sampled above');
for (const file of ['src/assets/nativeInstall.ts', 'src/assets/iosInstall.ts', 'src/assets/rangedInstall.ts', 'src/assets/remoteInstall.ts']) {
  for (const match of read(file).matchAll(/new Error\((`(?:[^`\\]|\\.)*`|"(?:[^"\\\n]|\\.)*")\)/g)) {
    doorErrors.push(match[1].slice(1, -1).replace(/\$\{name\}|\$\{url\}/g, 'War3.mpq').replace(/\$\{path\}/g, 'Data/data.001').replace(/\$\{start\}/g, '0').replace(/\$\{end\}/g, '100')
      .replace(/\$\{size\}/g, '200').replace(/\$\{(?:res|head)\.status\}/g, '404').replace(/\$\{(?:res|head)\.statusText\}/g, 'Not Found'));
  }
}
assert.ok(doorErrors.length >= 18, `the install door and its readers fail ${doorErrors.length} ways`);
for (const text of [...shellErrors, ...doorErrors, 'Load failed']) {
  const line = zh.localizeShellError(text);
  assert.ok(line !== text && CHINESE.test(line), `a failure the shell hands the page is left in English: ${text}`);
  // (The browser's own error name may be quoted in brackets: "读取失败（Load failed）".)
  assert.ok(!/\b(?:invalid|failed|missing|truncated|oversized|unavailable|already|Could not|Choose one|took too long)\b/.test(line.replace(/（[^）]*）/g, '')), `half-translated: ${line}`);
  assert.ok(!/\$\{/.test(line), `a placeholder survived: ${line}`);
}
assert.equal(zh.localizeShellError('War3.mpq: range read failed (500)'), '读取 War3.mpq 失败：分段读取失败（HTTP 500）');
assert.equal(zh.localizeShellError('The install could not be read (404).'), '无法读取游戏目录（404）。');
assert.equal(zh.localizeShellError('Something else broke.'), 'Something else broke.', 'what is not known is shown as it came, never swallowed');

// --- 2. the launcher on the real page ------------------------------------------------------------------
const HTML = read('public/launcher/index.html'), CSS = read('public/launcher/launcher.css');
const AGPL = 'GNU AFFERO GENERAL PUBLIC LICENSE\nVersion 3, 19 November 2007\n…', MIT = 'MIT License\nCopyright (c) …';
const MANIFEST = { archives: ['War3.mpq', 'War3x.mpq'], maps: ['Maps\\(2)EchoIsles.w3x', 'Maps\\Frostmourne.w3x', 'Campaigns\\My Campaign.w3n'], sizes: { 'War3.mpq': 405494888, 'War3x.mpq': 414460820 } };
const install = { files: new Map(), casc: null };
const NO_FOLDER = { path: null, valid: false, present: false, version: null };

function page(options = {}) {
  const { Element, parse } = dom();
  const rootElement = new Element('root');
  const listeners = new Set();
  const state = { remembered: options.remembered ?? NO_FOLDER };
  const log = { picks: [], fetches: 0, reads: 0, profiles: [], primes: 0, loaded: [], links: [], licences: [], archives: [] };
  const pending = { picker: deferred(), read: deferred(), profile: deferred(), remembered: options.holdRemembered ? deferred() : null, manifest: null, licence: null };
  let inClick = false, progress = null;
  const inTap = what => assert.ok(inClick, `${what} must be called directly in the click, without a timer/await first`);
  // The shell, as the page reaches it: the object GameBridge.swift defines on the game document.
  const bridge = {
    platform: 'ios', installBase: '/_ow3install',
    installPath: () => pending.remembered ? pending.remembered.promise : Promise.resolve(state.remembered),
    pickInstall: () => { inTap('the system picker'); log.picks.push('system'); return pending.picker.promise; },
    pickMpqInstall: options.mpq ? () => { inTap('the MPQ picker'); log.picks.push('mpq'); return pending.picker.promise; } : undefined,
    pickLocalInstall: () => { inTap('the local picker'); log.picks.push('local'); return pending.picker.promise; },
    openLink: url => { log.links.push(url); return Promise.resolve({ opened: true }); },
  };
  const modules = {
    // Default imports, as CommonJS without interop spells them.
    '../../public/launcher/index.html?raw': { default: HTML },
    '../../public/launcher/launcher.css?raw': { default: CSS },
    '../audio/session': { primeAudio: () => { inTap('primeAudio'); log.primes++; } },
    '../vfs/loader': { loadProfile: (picked, profile, report) => { log.profiles.push({ picked, profile }); progress = report; return pending.profile.promise; } },
    '../vfs/profiles': { DEFAULT_PROFILE: 'default profile' },
    // The rest are real modules, loaded below; these names are what they lean on in turn.
    './casc': { buildInfoVersion: () => null, isCascInstall: () => false },
    './mpqEra': { isMpqEraInstall: () => true },
    '../vfs/mpqEra': { isMpqEraInstall: () => true, MPQ_ERA_ORDER: ['war3.mpq', 'war3x.mpq'] },
    './androidInstall': {},
    // Upstream's on-demand archive reader; iOS still uses iosMpqFile.
    './syncRange': { syncRangeFile: () => ({ byteLength: 0, ow3ReadSync: () => new Uint8Array() }) },
    // The archives are read by slices off disk (assets/iosInstall.ts): the mount never gets them whole.
    './iosInstall': { iosMpqFile: (_fileUrl, name, size) => { log.archives.push({ name, size }); return { name, size }; } },
    './remoteInstall': { lazyMapFile: (_fileUrl, path) => ({ path }), fetchCasc: () => assert.fail('an MPQ-era folder reads no content store'), fetchInstallGameText: () => assert.fail('no CustomKeys.txt in this manifest') },
  };
  const loaded = {};
  const context = {
    require: name => { assert.ok(name in modules, `the launcher's modules: unexpected import ${name}`); return modules[name]; },
    document: {
      createElement: tag => new Element(tag),
      addEventListener(type, fn) { assert.equal(type, 'visibilitychange'); state.resume = fn; },
      removeEventListener(type, fn) { assert.equal(type, 'visibilitychange'); assert.equal(state.resume, fn); delete state.resume; },
    },
    window: {
      ow3native: bridge,
      addEventListener(type, fn) { assert.equal(type, 'ow3-install-selection'); assert.ok(!listeners.has(fn)); listeners.add(fn); },
      removeEventListener(type, fn) { assert.equal(type, 'ow3-install-selection'); assert.ok(listeners.delete(fn), 'a listener that was added'); },
    },
    DOMParser: class {
      parseFromString(html) { const doc = new Element('#document'); for (const node of parse(html)) doc.append(node); doc.body = doc.querySelector('body'); assert.ok(doc.body, 'the launcher page has a body'); return doc; }
    },
    // The launcher reads two things: the install's manifest, and its own licence files.
    ...options.storage,
    AbortController, setTimeout, clearTimeout, URL,
    XMLHttpRequest: class {
      open(method, url, async) { assert.equal(method, 'GET'); assert.equal(async, false); assert.match(url, /^blob:/); }
      overrideMimeType(type) { assert.match(type, /x-user-defined/); }
      send() { this.status = 200; this.responseText = 'bc'; }
    },
    fetch: (url, options) => {
      if (url === '/_ow3install/manifest.json') {
        // The launcher previews the manifest first. The native mount then requests a fresh copy.
        if (options !== undefined) {
          assert.equal(options.cache, 'no-store');
          assert.ok(options.signal instanceof AbortSignal && !options.signal.aborted);
        }
        assert.ok(pending.manifest, 'a manifest was asked for that the test did not arrange');
        log.fetches++;
        return pending.manifest.promise;
      }
      assert.equal(options, undefined);
      const licence = /^\/(licenses\/[\w.-]+\.txt)$/.exec(url);
      if (!licence) assert.fail(`the launcher fetched ${url}: it reads its manifest and its own licence files, nothing else`);
      log.licences.push(licence[1]);
      return pending.licence.promise;
    },
    __OW3_VERSION__: VERSION, Error, Promise, Object, Array, String, Number, JSON, Math, Map, Set, RegExp, console, TypeError,
  };
  const load = file => {
    const exports = {};
    runInNewContext(compile(file), context, { filename: join(root, file) })(exports, context.require);
    loaded[file] = exports;
    return exports;
  };
  // Real modules, each with its own exports, in the page's own context: the launcher reaches its
  // shell through window.ow3native and its words through the engine's version module — one
  // instance of it, under each of the names its importers spell.
  modules['../vfs/version'] = load('src/vfs/version.ts');
  modules['./installTextZh'] = load('src/ui/installTextZh.ts');
  modules['../assets/mapCatalog'] = modules['./mapCatalog'] = load('src/assets/mapCatalog.ts');
  modules['../vfs/mpqEra'].isMpqEraInstall = names => { const have = new Set([...names].map(name => name.toLowerCase())); return have.has('war3.mpq') && have.has('war3x.mpq'); };
  modules['../vfs/gameText'] = {};
  modules['./remoteInstall'].checkInstallRange = load('src/assets/remoteInstall.ts').checkInstallRange;
  modules['../assets/iosFilePick'] = load('src/assets/iosFilePick.ts');
  modules['../assets/nativeInstall'] = load('src/assets/nativeInstall.ts');
  load('src/ui/iosLauncher.ts');
  const gate = loaded['src/ui/iosLauncher.ts'].mountIOSLauncher(rootElement, result => log.loaded.push(result));
  assert.equal(rootElement.children.length, 1);
  const gateElement = rootElement.children[0];
  const $ = id => { const element = gateElement.querySelector('#' + id); assert.ok(element, `the launcher page has #${id}`); return element; };
  return {
    gate, gateElement, rootElement, $, log, pending, listeners, resume: () => state.resume(),
    // The page's own modules: an error must be of the class the launcher itself knows.
    UnsupportedBuildError: loaded['src/vfs/version.ts'].UnsupportedBuildError,
    status: () => ({ text: $('status').textContent, error: $('status').classList.has('error') }),
    click: id => { inClick = true; try { $(id).onclick(); } finally { inClick = false; } },
    buttons: () => ['primary', 'replace', 'browser', 'refresh'].map(id => $(id).attrs.has('disabled')),
    stage: () => { for (const fn of [...listeners]) fn({ detail: 'checking' }); },
    manifest: value => { pending.manifest = answered({ ok: true, text: async () => '', json: async () => value }); },
    noManifest: reason => { pending.manifest = answered({ ok: false, text: async () => reason, json: async () => null }); },
    set remembered(folder) { state.remembered = folder; },
    get progress() { return progress; },
    content: () => $('dialog-content').children,
    primary: () => $('primary').firstChild.textContent,
    badge: () => ({ text: $('badge').textContent, ready: $('badge').classList.has('ready') }),
  };
}
const idle = p => {
  assert.deepEqual(p.buttons(), [false, false, false, false], 'the launcher is ready for another choice');
  assert.equal(p.$('progress').hidden, true);
};

(async () => {
  // The page is the APK's, whole: every id the launcher reaches for is on it, and the Android
  // script is not. The stylesheet is scoped, so none of its bare rules reaches the HUD.
  const p = page();
  assert.equal(p.gateElement.className, 'ios-kxxy-launcher');
  assert.equal(p.gateElement.children[0].tag, 'style');
  const style = p.gateElement.children[0].textContent;
  assert.ok(style.startsWith('@scope (.ios-kxxy-launcher) {\n') && style.trimEnd().endsWith('}'));
  assert.ok(!/(^|[{},])\s*(html,)?body(?=[{,])/.test(style), 'no rule of the APK page still addresses the whole body');
  assert.ok(!style.includes('body'));
  for (const rule of [':scope{margin:0;width:100%;height:100%;overflow:hidden}', ':scope{padding:0 max(20px,env(safe-area-inset-right)) 0 max(20px,env(safe-area-inset-left));font-family:system-ui,',
    '@media(max-height:340px) and (orientation:landscape){:scope{overflow:auto}:scope{min-height:340px}', '@media(orientation:portrait){:scope{height:auto;min-height:100%;overflow:auto}:scope{padding:26px 22px}']) {
    assert.ok(style.includes(rule), `the APK's body rule became a rule of the launcher: ${rule}`);
  }
  // Every rule of the APK's stylesheet survives, inside the scope; ours are five: the scope block
  // itself, the launcher's box, its `[hidden]`, links without the touch-and-hold callout, and the
  // licence text's box.
  const OWN_RULES = ['.ios-kxxy-launcher{position:fixed;inset:0;z-index:1000;pointer-events:auto;overflow:hidden;', '.ios-kxxy-launcher [hidden]{display:none!important}', '.ios-kxxy-launcher a{-webkit-touch-callout:none}', '.ios-kxxy-launcher .entry.license{white-space:pre-wrap;'];
  assert.equal(style.split('{').length, CSS.split('{').length + 1 + OWN_RULES.length, 'as many rules as the APK stylesheet has, plus the scope and the launcher\'s own');
  assert.equal(style.split('}').length, CSS.split('}').length + 1 + OWN_RULES.length);
  let at = style.indexOf('@scope');
  for (const rule of OWN_RULES) { const next = style.indexOf(rule); assert.ok(next > at && style.indexOf(rule, next + 1) === -1, `the launcher's own rule follows the APK's, once: ${rule}`); at = next; }
  assert.ok(style.endsWith('max-height:46vh;overflow:auto}'));
  for (const rule of OWN_RULES.slice(0, 3)) assert.equal(style.split(rule).length, 2);
  assert.equal(p.gateElement.querySelectorAll('script').length, 0, 'launcher.js is not on the iPhone page');
  assert.ok(!p.gateElement.innerHTML.includes('launcher.js'));
  assert.equal(p.gateElement.querySelector('.tiny').textContent, 'iOS · KXXY EDITION');
  assert.equal(p.$('version').textContent, VERSION);
  assert.equal(p.$('browser').textContent, '打开本机资源目录');
  assert.equal(p.$('stop-browser').hidden, false);
  assert.match(p.$('stop-browser').textContent, /多选 MPQ/);
  assert.equal(p.$('import-extra').textContent, '添加地图 / 战役');
  assert.equal(p.primary(), '选择目录挂载 ');
  assert.equal(p.$('primary').children[0].tag, 'span');
  assert.deepEqual(p.gateElement.querySelectorAll('[data-panel]').map(button => button.dataset.panel), ['mods']);
  assert.equal(p.$('dialog').open, false);

  // The default stays in Documents. A late startup probe cannot clear a fresh pick.
  const racing = page({ holdRemembered: true });
  racing.manifest(MANIFEST); racing.click('primary');
  racing.pending.picker.resolve({ path: 'Documents/Classic' }); await flush();
  assert.equal(racing.badge().ready, true, 'no second bookmark resolution after a selection');
  racing.pending.remembered.resolve(NO_FOLDER); await flush();
  assert.equal(racing.badge().ready, true);
  racing.click('stop-browser'); racing.resume(); await flush();
  const returningInput = racing.gateElement.querySelector('input');
  returningInput.files = ['War3.mpq', 'War3x.mpq'].map(name => new File(['abc'], name)); returningInput.onchange();
  assert.match(racing.$('browser-hint').textContent, /重启后需要重新选择/);
  racing.gate.dispose();

  // A native multi-selection takes the same persistent installation path as a folder.
  const saved = { path: 'Application Support/MPQ/test', imported: true };
  const persistent = page({ mpq: true }); await flush();
  persistent.manifest(MANIFEST); persistent.click('stop-browser'); persistent.resume();
  persistent.click('replace'); assert.deepEqual(persistent.log.picks, ['mpq']);
  persistent.pending.picker.resolve(saved); await flush(); idle(persistent);
  assert.match(persistent.$('browser-hint').textContent, /重启后自动读取/);
  assert.equal(persistent.log.fetches, 1);
  persistent.gateElement.querySelector('[data-panel]').onclick();
  persistent.content().find(entry => entry.textContent === '临时多选 MPQ（仅本次）').onclick();
  const tempInput = persistent.gateElement.querySelector('input');
  assert.ok(tempInput.clicked); tempInput.oncancel();
  assert.match(persistent.$('browser-hint').textContent, /重启后自动读取/);
  persistent.gate.dispose();
  const cold = page({ mpq: true, remembered: { ...saved, valid: true, present: true } });
  cold.manifest(MANIFEST); await flush();
  assert.equal(cold.primary(), '开始游戏 '); assert.deepEqual(cold.log.picks, []);
  assert.match(cold.$('browser-hint').textContent, /重启后自动读取/);
  cold.click('stop-browser'); cold.pending.picker.resolve(null); await flush(); idle(cold);
  assert.ok(cold.badge().ready, 'cancelling replacement keeps the saved import');
  cold.pending.picker = deferred(); cold.click('stop-browser');
  cold.pending.picker.reject(new Error('缺少 War3x.mpq')); await flush(); idle(cold);
  assert.match(cold.status().text, /缺少 War3x.mpq/); assert.ok(cold.badge().ready);
  cold.click('primary'); await flush();
  assert.deepEqual(cold.log.archives.map(a => a.name), MANIFEST.archives);
  assert.equal(cold.log.profiles.length, 1);
  cold.gate.dispose();

  // Build 19 shell: no native MPQ operation. Rebuild the launcher and every File object
  // against a shared OPFS stand-in, including failure half way through a replacement.
  const batches = new Map(), prefs = new Map();
  let serial = 0, failCopy = false;
  const storage = {
    crypto: { randomUUID: () => String(++serial).padStart(36, '0') },
    localStorage: { getItem: k => prefs.get(k), setItem: (k, v) => prefs.set(k, v), removeItem: k => prefs.delete(k) },
    navigator: { storage: { getDirectory: async () => ({
      removeEntry: async dir => { batches.delete(dir); },
      async getDirectoryHandle(dir, opts) {
        if (opts?.create) batches.set(dir, new Map());
        const files = batches.get(dir);
        return { getFileHandle: async name => ({
          async createWritable() {
            const parts = [];
            return { async write(bytes) { if (failCopy) throw Error('quota'); parts.push(bytes); },
              async close() { files.set(name, parts); }, async abort() {} };
          },
          async getFile() { return new File(files.get(name), name); },
        }) };
      },
    }) } },
  };
  const cachePage = page({ storage }); await flush();
  const savePick = async value => {
    cachePage.click('stop-browser');
    const field = cachePage.gateElement.querySelector('input');
    field.files = ['War3.mpq', 'War3x.mpq'].map(name => new File([value], name));
    await field.onchange(); idle(cachePage);
  };
  await savePick('abc'); assert.match(cachePage.$('browser-hint').textContent, /重启后自动读取/);
  failCopy = true; await savePick('xyz'); assert.match(cachePage.status().text, /未能保存/);
  assert.equal(batches.size, 1); cachePage.gate.dispose();
  const cacheRestart = page({ storage }); await flush();
  assert.equal(cacheRestart.primary(), '开始游戏 '); assert.equal(cacheRestart.log.fetches, 0);
  cacheRestart.click('primary'); await flush();
  assert.deepEqual([...await cacheRestart.log.profiles[0].picked.files.get('war3.mpq').mpqReader.read(0, 3)], [97, 98, 99]);
  cacheRestart.gate.dispose();

  // The two slots survive a change of mode, a cancelled replacement and a cold restart.
  const both = { storage, remembered: { path: 'Documents/Classic', valid: true } };
  const dual = page(both); dual.manifest(MANIFEST); await flush();
  assert.equal(dual.$('mode-copy').attrs.get('aria-selected'), 'true');
  dual.click('mode-mount'); assert.equal(dual.primary(), '切换到挂载目录 ');
  dual.click('primary'); await flush();
  assert.match(dual.badge().text, /直接挂载/); assert.equal(dual.log.primes, 0);
  dual.click('replace'); dual.pending.picker.resolve({ path: 'Documents/Classic' }); await flush();
  assert.equal(batches.size, 1); dual.gate.dispose();
  const again = page(both); again.manifest(MANIFEST); await flush();
  assert.equal(again.$('mode-mount').attrs.get('aria-selected'), 'true');
  again.click('mode-copy'); assert.equal(again.primary(), '切换到本地副本 ');
  again.click('replace'); again.gateElement.querySelector('input').oncancel();
  assert.match(again.badge().text, /直接挂载/);
  again.click('primary'); await flush(); assert.match(again.badge().text, /本地副本/);
  assert.equal(again.log.picks.length, 0); again.gate.dispose();
  const copyAgain = page(both); await flush();
  assert.match(copyAgain.badge().text, /本地副本/); copyAgain.gate.dispose();

  const files = page(); await flush();
  const input = files.gateElement.querySelector('input');
  files.click('stop-browser'); assert.ok(input.clicked); input.oncancel(); idle(files);
  const pick = (...names) => { input.files = names.map(name => new File(['abc'], name)); input.onchange(); };
  files.click('stop-browser'); pick('war3.mpq'); assert.match(files.status().text, /War3x.mpq/);
  files.click('stop-browser'); pick('war3.mpq', 'War3X.MPQ'); assert.ok(files.badge().ready);
  files.gateElement.querySelector('[data-panel]').onclick();
  files.content().find(entry => entry.textContent === '地图管理').onclick(); files.click('import-extra');
  files.content().find(entry => entry.tag === 'button').onclick(); pick('Test.w3x', 'Campaign.w3n');
  files.click('primary'); await flush();
  assert.equal(files.log.fetches, 0); assert.equal(files.log.picks.length, 0);
  const pickedFiles = files.log.profiles[0].picked.files;
  assert.deepEqual([...pickedFiles.keys()], ['war3.mpq', 'war3x.mpq', 'Maps\\Download\\Test.w3x', 'Campaigns\\Campaign.w3n']);
  const reader = pickedFiles.get('war3.mpq').mpqReader;
  assert.deepEqual([...await reader.read(1, 3)], [98, 99]);
  assert.deepEqual([...reader.readSync(1, 3)], [98, 99]);
  assert.throws(() => reader.readSync(0, 4), /invalid archive byte range/);
  files.gate.dispose();

  // A first launch says what to do and opens the local picker in the tap.
  await flush();
  assert.equal(p.log.fetches, 0, 'nothing remembered: nothing is fetched');
  assert.deepEqual(p.status(), { text: '尚未选择游戏资源目录。', error: false });
  assert.deepEqual(p.badge(), { text: '等待选择游戏资源', ready: false });
  assert.equal(p.$('browser-hint').textContent, '把游戏目录放进「文件 → 我的 iPhone → War3重返战场」，即可选择');
  idle(p);
  p.click('primary');
  assert.deepEqual(p.log.picks, ['local']);
  assert.equal(p.status().text, '请选择游戏资源目录…');
  assert.deepEqual(p.buttons(), [true, true, true, true]);
  assert.equal(p.$('progress').hidden, false);
  p.click('replace'); p.click('browser');
  assert.deepEqual(p.log.picks, ['local'], 'a second tap while the picker is up does nothing');
  p.stage(); assert.equal(p.status().text, '正在检查游戏目录…');
  p.pending.picker.resolve(null); await flush();
  assert.deepEqual(p.status(), { text: '未选择游戏目录，可以重新选择。', error: false });
  idle(p);
  const said = p.status().text; p.stage(); assert.equal(p.status().text, said, 'a stage outside a selection changes nothing');

  // A folder the shell refuses: why, in Chinese, whole.
  for (const [refused, expect] of [
    [{ version: '1.27a', reignOfChaos: false }, ['该目录无法使用：此目录是 Warcraft III 1.27a，', '和 1.31.1']],
    [{ version: '2.0.4', reignOfChaos: false }, ['2.0.4', '重制版']],
    [{ version: null, reignOfChaos: true }, ['冰封王座']],
    [{ version: null, reignOfChaos: false }, ['Warcraft III.exe']],
  ]) {
    p.pending.picker = deferred(); p.click('replace');
    assert.equal(p.log.picks.at(-1), 'system');
    p.pending.picker.resolve({ refused }); await flush();
    assert.ok(p.status().text.startsWith('该目录无法使用：'), p.status().text);
    for (const part of expect) assert.ok(p.status().text.includes(part), `${p.status().text} says ${part}`);
    assert.ok(!/That folder|We recommend/.test(p.status().text));
    assert.equal(p.status().error, true);
    assert.deepEqual(p.badge(), { text: '等待选择游戏资源', ready: false });
    idle(p);
  }
  // A picker that fails is said too, in the launcher's language when the shell's sentence is one
  // it knows, and is not the end of the launcher.
  for (const [failure, text] of [
    ['Checking this folder took too long. Keep the game files under On My iPhone > OpenWar3, then choose the local folder.', '无法打开游戏目录：检查这个目录超时。请确认游戏文件放在「我的 iPhone → War3重返战场」下，再重新选择本机目录。'],
    ['Close the current panel, then choose the folder again.', '无法打开游戏目录：请先关闭当前面板，再重新选择目录。'],
    ['Something the shell has never said.', '无法打开游戏目录：Something the shell has never said.'],
  ]) {
    p.pending.picker = deferred(); p.click('replace');
    p.pending.picker.reject(new Error(failure)); await flush();
    assert.deepEqual(p.status(), { text, error: true });
    idle(p);
  }

  // The iPhone's own Documents door: the local picker, in the tap, and a folder that is taken.
  p.remembered = { path: 'Documents/Warcraft III', valid: true, present: true, version: null };
  p.manifest(MANIFEST);
  p.pending.picker = deferred();
  p.click('browser');
  assert.deepEqual(p.log.picks.at(-1), 'local');
  p.pending.picker.resolve({ path: 'Documents/Warcraft III' }); await flush();
  assert.equal(p.log.fetches, 1);
  assert.deepEqual(p.badge(), { text: '经典资源已就绪 · 直接挂载', ready: true }, `status: ${JSON.stringify(p.status())}`);
  assert.equal(p.primary(), '开始游戏 ');
  assert.equal(p.$('browser-hint').textContent, '目录直接挂载读取，无需复制');
  assert.deepEqual(p.status(), { text: '资源已就绪，点击开始游戏。', error: false });
  idle(p);

  // The dialogs say what the APK's do (launcher.js), line for line where the two apps agree.
  const heads = () => p.content().map(entry => entry.firstChild.textContent);
  const detail = head => p.content().find(entry => entry.firstChild.textContent === head).children[0].textContent;
  p.click('help');
  assert.equal(p.$('dialog').open, true);
  assert.ok(apkLines.has('悬浮球 / 模式'), 'the APK\'s help lines were read out of launcher.js');
  assert.equal(p.$('dialog-title').textContent, APK.match(/help:'([^']+)'/)[1]);
  assert.equal(p.$('import-extra').hidden, true);
  assert.match(detail('悬浮球 / 模式'), /RTS、RPG、智能自动或 LOL/);
  assert.match(detail('RPG / LOL'), /QWER 和 GCFD/);
  for (const head of ['自动 · 智能左右键', 'RTS', '镜头 / 选中']) assert.equal(detail(head), apkLines.get(head), `the help's "${head}" is the APK's line`);
  assert.ok(!heads().includes('浏览器游戏'), 'the Android browser service is not the iPhone\'s');
  assert.equal(detail('返回 / 菜单'), '使用屏幕上的取消和菜单按钮。操作面板底部有「返回资源管理」，对局结束前请先保存。');
  assert.ok(apkLines.get('返回 / 菜单').startsWith('使用屏幕上的取消和菜单按钮。'));
  assert.ok(detail('资源与地图').includes('我的 iPhone → War3重返战场') && detail('资源与地图').includes('无需复制') && detail('资源与地图').includes('Maps') && detail('资源与地图').includes('Campaigns'));
  assert.ok(detail('声音').includes('点一下屏幕'));
  p.click('close'); assert.equal(p.$('dialog').open, false);
  const panel = p.gateElement.querySelector('[data-panel]');
  panel.onclick();
  assert.equal(p.$('dialog-title').textContent, '模组管理');
  const compatibility = '兼容经典地图与自定义战役。Windows DLL / EXE 插件和重制版高清模组不在此版本的支持范围内。';
  assert.ok(apkLines.has(compatibility), 'the mods note is the APK\'s line, read out of launcher.js');
  assert.deepEqual(heads(), ['当前资源：经典 Warcraft III', '地图管理', '战役管理', compatibility, '更换读取模式或基础资源请关闭此窗口，在主界面切换「直接挂载」或「复制导入」后操作。']);
  assert.equal(p.content()[0].children[0].textContent, 'Documents/Warcraft III', 'the mods page names the folder in use');
  assert.equal(p.content().filter(entry => entry.tag === 'button').length, 2);
  p.content().find(entry => entry.textContent === '地图管理').onclick();
  assert.equal(p.$('dialog-title').textContent, '地图管理');
  assert.equal(p.$('import-extra').hidden, false);
  assert.equal(p.content()[0].textContent, apkText(/kind === 'maps' \? '([^']+)' : '[^']+'/), 'the maps page opens on the APK\'s line');
  assert.deepEqual(p.content().slice(1).map(entry => [entry.firstChild.textContent, entry.children[0]?.textContent]),
    [['(2)EchoIsles.w3x', 'Maps\\(2)EchoIsles.w3x'], ['Frostmourne.w3x', 'Maps\\Frostmourne.w3x']]);
  p.click('close');
  panel.onclick();
  p.content().find(entry => entry.textContent === '战役管理').onclick();
  assert.equal(p.$('dialog-title').textContent, '战役管理');
  assert.equal(p.content()[0].textContent, apkText(/kind === 'maps' \? '[^']+' : '([^']+)'/), 'the campaigns page opens on the APK\'s line');
  assert.deepEqual(p.content().slice(1).map(entry => [entry.firstChild.textContent, entry.children[0]?.textContent]), [['My Campaign.w3n', 'Campaigns\\My Campaign.w3n']]);
  p.$('import-extra').onclick();
  assert.ok(p.content()[0].textContent.includes('Maps') && p.content()[0].textContent.includes('Campaigns'));
  p.click('close');
  // The about page: the APK's five projects, as links; the shell opens those addresses alone.
  p.click('about');
  assert.equal(p.$('dialog-title').textContent, APK.match(/about:'([^']+)'/)[1]);
  const links = p.content().filter(entry => entry.tag === 'a');
  assert.deepEqual(links.map(link => [link.children[0].textContent, link.href]), apkProjects);
  assert.equal(apkProjects.length, 5);
  const swiftLinks = [...read('ios/OpenWar3/GameBridge.swift').matchAll(/"(https:\/\/github\.com\/[^"]+)"/g)].map(match => match[1]);
  assert.deepEqual([...swiftLinks].sort(), [...apkProjects.map(([, url]) => url)].sort(), 'GameBridge.swift opens exactly the addresses the page lists, and no other');
  assert.equal(p.content().find(entry => entry.firstChild.textContent === 'OpenWar3 · KXXY iOS 版').children[0].textContent, '项目维护：438417623wq / KXXY');
  assert.equal(detail('开源致谢'), apkLines.get('开源致谢'));
  const iosLine = detail('iOS 外壳与移植');
  for (const part of ['438417623wq/openwar3-KXXY', VERSION, '不附带 Blizzard']) assert.ok(iosLine.includes(part), `the about page says ${part}`);
  p.click('close');
  // …and the licences the about page says are in the box are there to read, out of the app's own files.
  p.click('about');
  const doors = p.content().filter(entry => entry.tag === 'button').map(button => button.textContent);
  assert.deepEqual(doors, ['查看许可证 · KXXY 操控及 iOS 移植 · AGPL-3.0', '查看许可证 · OpenWar3 引擎 · MIT']);
  p.pending.licence = answered({ ok: true, text: async () => AGPL });
  p.content().find(entry => entry.tag === 'button' && entry.textContent.includes('AGPL')).onclick(); await flush();
  assert.deepEqual(p.log.licences, ['licenses/KXXY-AGPL-3.0.txt']);
  assert.equal(p.$('dialog-title').textContent, 'KXXY 操控及 iOS 移植 · AGPL-3.0');
  assert.equal(p.$('import-extra').hidden, true);
  assert.equal(p.content().length, 1); assert.equal(p.content()[0].tag, 'pre');
  assert.equal(p.content()[0].textContent, AGPL);
  p.pending.licence = answered({ ok: false, text: async () => 'Not Found' });
  p.click('close');
  // A link: the shell is asked, the page stays, and a shell that declines is said.
  p.click('about');
  p.content().find(entry => entry.tag === 'a').onclick({ preventDefault() {} }); await flush();
  assert.deepEqual(p.log.links, ['https://github.com/438417623wq/openwar3-KXXY']);
  assert.equal(p.status().error, false);
  p.click('close');
  // With no folder at all the list says so rather than showing an empty page.
  const empty = page();
  await flush();
  empty.gateElement.querySelector('[data-panel]').onclick();
  assert.equal(empty.content()[0].children[0].textContent, '尚未选择资源');
  empty.content().find(entry => entry.textContent === '地图管理').onclick();
  assert.equal(empty.content()[1].textContent, apkText(/line\(state\.ready \? '[^']+' : '([^']+)'\)/), 'with no folder the list says the APK\'s line');
  empty.gate.dispose();
  const listed = page({ remembered: { path: 'X', valid: true } });
  listed.manifest({ archives: [], maps: [] }); await flush();
  listed.gateElement.querySelector('[data-panel]').onclick();
  listed.content().find(entry => entry.textContent === '战役管理').onclick();
  assert.equal(listed.content()[1].textContent, apkText(/line\(state\.ready \? '([^']+)' :/), 'an install with no custom campaigns says the APK\'s line');
  listed.$('dialog-content').scrollTop = 22;
  listed.manifest(MANIFEST); listed.resume(); await flush();
  assert.equal(listed.content()[1].firstChild.textContent, 'My Campaign.w3n');
  assert.equal(listed.$('dialog-content').scrollTop, 22);
  listed.gate.dispose();

  // 开始游戏: the tap primes the sound, the mount reports in Chinese, and the menu is handed the result.
  p.click('primary');
  assert.equal(p.log.primes, 1, 'the page\'s AudioContext is made in the tap');
  assert.equal(p.status().text, '准备进入战场…');
  assert.deepEqual(p.buttons(), [true, true, true, true]);
  const asked = p.log.fetches;
  p.click('primary'); assert.equal(p.log.fetches, asked, 'one mount at a time');
  // The install door reads the manifest again and hands the mount the folder's files and maps.
  await flush();
  assert.equal(p.log.profiles.length, 1, `status: ${JSON.stringify(p.status())}`); assert.equal(p.log.profiles[0].profile, 'default profile');
  assert.deepEqual([...p.log.profiles[0].picked.files.keys()], ['Maps\\(2)EchoIsles.w3x', 'Maps\\Frostmourne.w3x', 'Campaigns\\My Campaign.w3n', 'war3.mpq', 'war3x.mpq'], 'the maps are lazy files, and the archives beside them are ranged files');
  assert.deepEqual(p.log.archives, [{ name: 'War3.mpq', size: 405494888 }, { name: 'War3x.mpq', size: 414460820 }], 'each archive the manifest lists becomes a ranged file of its own size');
  p.progress('Mounting War3.mpq…', 0.25);
  assert.equal(p.status().text, '正在挂载 War3.mpq…');
  assert.equal(p.$('progress').max, 1); assert.equal(p.$('progress').value, 0.25);
  p.progress('Loading game data… 60%', 0.6); assert.equal(p.status().text, '正在加载游戏数据… 60%');
  p.progress('Preparing icons…'); assert.equal(p.$('progress').attrs.has('value'), false, 'no fraction: the bar is busy, not zero');
  assert.deepEqual(p.log.loaded, []);
  p.pending.profile.resolve({ vfs: 'mounted game' }); await flush();
  assert.deepEqual(p.log.loaded, [{ vfs: 'mounted game' }]);
  idle(p);

  // A mount that fails is said with its reason — the shell's sentences in Chinese — and the
  // launcher stays usable; a build the engine will not play is said in the engine's words.
  p.pending.profile = deferred();
  p.noManifest('The install could not be read (404).');
  p.click('primary'); assert.equal(p.log.primes, 2); await flush();
  assert.deepEqual(p.status(), { text: '无法加载资源：无法读取游戏目录（404）。请确认目录完整，或重新选择资源目录。', error: true });
  idle(p);
  p.manifest(MANIFEST); p.pending.profile = deferred();
  p.click('primary');
  await flush();
  assert.equal(p.log.profiles.length, 2);
  p.pending.profile.reject(new Error('War3.mpq: range read failed (500)')); await flush();
  assert.deepEqual(p.status(), { text: '无法加载资源：读取 War3.mpq 失败：分段读取失败（HTTP 500）。请确认目录完整，或重新选择资源目录。', error: true });
  idle(p);
  p.manifest(MANIFEST); p.pending.profile = deferred();
  p.click('primary');
  await flush();
  assert.equal(p.log.profiles.length, 3);
  p.pending.profile.reject(new p.UnsupportedBuildError(version.wrongVersionMessage('1.27a'))); await flush();
  assert.equal(p.status().text, zh.localizeInstallVerdict(version.wrongVersionMessage('1.27a')));
  assert.ok(!p.status().text.includes('That folder') && !p.status().text.includes('无法加载资源'));
  assert.equal(p.status().error, true);
  idle(p);

  // 刷新 asks the shell again; a shell that cannot answer is said, and nothing is left to start.
  const beforeRefresh = p.log.fetches;
  p.manifest(MANIFEST); p.click('refresh'); await flush();
  assert.equal(p.log.fetches, beforeRefresh + 1); assert.equal(p.badge().ready, true); assert.equal(p.status().text, '');
  p.noManifest('no install chosen'); p.click('refresh'); await flush();
  assert.deepEqual(p.status(), { text: '读取资源状态失败：no install chosen', error: true });
  assert.deepEqual(p.badge(), { text: '等待选择游戏资源', ready: false });
  assert.equal(p.primary(), '选择目录挂载 ');
  assert.equal(p.$('browser-hint').textContent, '把游戏目录放进「文件 → 我的 iPhone → War3重返战场」，即可选择');
  idle(p);
  const fetches = p.log.fetches;
  p.remembered = { path: null, valid: false }; p.click('refresh'); await flush();
  assert.equal(p.log.fetches, fetches, 'a folder that is no longer there is not asked for a manifest');
  assert.deepEqual(p.status(), { text: '尚未选择游戏资源目录。', error: false });

  // A folder the shell remembers but cannot play: moved away, or patched since.
  for (const [remembered, expect] of [
    [{ path: 'Documents/Warcraft III', valid: false, present: false, version: null }, ['找不到了', '重新选择']],
    [{ path: 'Documents/Warcraft III', valid: false, present: true, version: '2.0.4' }, ['记住的游戏目录现在用不了。此目录是 Warcraft III 2.0.4', '重制版']],
    [{ path: 'Documents/Warcraft III', valid: false, present: true, version: null }, ['记住的游戏目录现在用不了。请重新选择']],
  ]) {
    const q = page({ remembered });
    await flush();
    assert.equal(q.log.fetches, 0, 'an unusable folder is not asked for a manifest');
    for (const part of expect) assert.ok(q.status().text.includes(part), `${q.status().text} says ${part}`);
    assert.deepEqual(q.status(), { text: q.status().text, error: true });
    assert.equal(q.primary(), '选择目录挂载 '); assert.equal(q.badge().ready, false);
    idle(q); q.gate.dispose();
  }

  // Dispose: the listener goes, the page goes, and nothing that lands later can touch the game.
  const held = page({ holdRemembered: true });
  held.gate.dispose();
  assert.equal(held.listeners.size, 0); assert.equal(held.rootElement.children.length, 0);
  held.pending.remembered.resolve({ path: 'Documents/Warcraft III', valid: true }); await flush();
  assert.equal(held.log.fetches, 0, 'a remembered folder that arrives after dispose is not read');
  for (const stage of ['picker', 'read', 'profile']) {
    const q = page({ remembered: { path: 'Documents/Warcraft III', valid: true } });
    q.manifest(MANIFEST); await flush();
    assert.equal(q.log.fetches, 1);
    if (stage === 'picker') {
      q.click('browser');
      q.gate.dispose();
      q.pending.picker.resolve({ path: 'X' }); await flush();
      assert.equal(q.log.fetches, 1, 'a folder chosen after dispose is not read');
    } else if (stage === 'read') {
      // The install door is still reading when the page goes: it finishes its manifest, and
      // nothing is mounted for it.
      q.click('primary');
      q.gate.dispose();
      await flush();
      assert.equal(q.log.archives.length, 2, 'the door read its manifest');
    } else {
      await flush();
      q.click('primary');
      await flush();
      assert.equal(q.log.profiles.length, 1);
      q.gate.dispose();
      q.pending.profile.resolve({ vfs: 'late' }); await flush();
    }
    assert.deepEqual(q.log.loaded, [], `nothing mounts after dispose during ${stage}`);
    assert.equal(q.log.profiles.length, stage === 'profile' ? 1 : 0, `no new mount starts after dispose (${stage})`);
    assert.equal(q.listeners.size, 0); assert.equal(q.rootElement.children.length, 0);
  }
  // …and a manifest that only answers after dispose starts no mount at all.
  const late = page({ remembered: { path: 'Documents/Warcraft III', valid: true } });
  late.manifest(MANIFEST); await flush();
  late.pending.manifest = deferred();
  late.click('primary'); late.gate.dispose();
  late.pending.manifest.resolve({ ok: true, text: async () => '', json: async () => MANIFEST }); await flush();
  assert.equal(late.log.profiles.length, 0, 'the archives are not mounted for a page that is gone');

  // The load gate routes the iPhone to this launcher and every other host to its own.
  const routed = async ios => {
    const mounted = [];
    const { Element } = dom();
    const gateExports = {};
    runInNewContext(compile('src/ui/gate.ts'), {
      exports: gateExports, Object, String, Array, Promise, Error, console, JSON, Math, Map, Set, Number,
      document: { createElement: tag => new Element(tag) },
      performance: { now: () => 0 }, setTimeout: () => 0, clearTimeout: () => {}, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
      window: { addEventListener() {}, removeEventListener() {}, setInterval: () => 0, clearInterval: () => {} },
    }, { filename: join(root, 'src/ui/gate.ts') })(gateExports, name => ({
        '../assets/opfs': {},
        '../assets/nativeInstall': {
          isDesktopApp: () => true, hasLocalInstallPicker: () => false,
          rememberedInstall: async () => ({ path: null, valid: false }), pickNativeInstall: async () => null, pickLocalNativeInstall: async () => null,
          loadNativeInstall: async () => assert.fail('the routing check mounts nothing'),
        },
        '../vfs/loader': {}, '../vfs/profiles': { DEFAULT_PROFILE: '' }, '../vfs/version': version,
        '@openwar3/ui/dom': {
          createPanel: () => new Element('div'),
          createGlueButton: () => ({ root: new Element('span'), button: new Element('button'), setDisabled() {}, setLabel() {} }),
          createProgressBar: () => ({ root: new Element('div'), set() {}, setLabel() {} }),
          bindHotkeys: () => () => {},
        },
        '../platform/kxxy': { isIOSApp: () => ios },
        './iosLauncher': { mountIOSLauncher: rootElement => { mounted.push(rootElement); return { dispose() {} }; } },
        './openwar3-logo.webp': { default: 'openwar3-logo.webp' },
      })[name] ?? assert.fail(`gate.ts: unexpected import ${name}`));
    const target = new Element('ui');
    const result = gateExports.mountLoadGate(target, () => {});
    await flush();
    return { result, mounted, target };
  };
  const ios = await routed(true);
  assert.equal(ios.mounted.length, 1); assert.equal(ios.mounted[0], ios.target);
  assert.ok(ios.target.children.every(child => !String(child.className).includes('load-gate')), 'on the iPhone the gate IS the launcher: no English gate beside it');
  const other = await routed(false);
  assert.equal(other.mounted.length, 0, 'elsewhere the launcher is never mounted');
  assert.ok(other.target.children.length >= 1, 'the desktop gate went up instead');
  ios.result.dispose(); other.result.dispose();

  console.log(`iOS launcher: ${sentences} folder sentences, ${stages.length} mount stages and ${shellErrors.length + doorErrors.length} shell failures in Chinese, the APK page scoped and scriptless, the APK's own dialog words, project links, licences, picker doors, refusals, remembered folders, primed sound, mount and disposal passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });
