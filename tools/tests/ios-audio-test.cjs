// Headless: how the iPhone gets sound (src/audio/session.ts and SoundBoard.unlock), without
// WebKit. The AudioContext here is a stand-in with WebKit's three states — suspended (no gesture
// yet), running, and interrupted (a call, another app's audio) — and a switch for whether a
// resume is inside a user activation. The two things the 0.4.30 shell got wrong are the two
// these prove: the page's one context is made INSIDE the launcher's tap and handed to the board
// that comes later, and a board that is not running is asked to resume whatever state it is in.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');
const root = join(__dirname, '..', '..');
const load = file => ts.transpileModule(readFileSync(join(root, file), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const flush = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

function rig() {
  const contexts = [], listeners = new Set();
  let activation = true, hasSession = true; // is this resume inside a tap? does WebKit expose the session?
  class FakeContext {
    constructor() { this.state = 'suspended'; this.destination = {}; this.listener = {}; this.resumes = 0; this.gains = []; contexts.push(this); }
    createGain() { const gain = { value: -1 }; this.gains.push(gain); return { gain, connect() {} }; }
    resume() {
      this.resumes++;
      return activation ? (this.state = 'running', Promise.resolve()) : Promise.reject(new Error('NotAllowedError'));
    }
    interrupt() { this.state = 'interrupted'; }
  }
  const session = {
    type: 'ambient', state: 'active',
    addEventListener(type, fn) { assert.equal(type, 'statechange'); listeners.add(fn); },
    removeEventListener(type, fn) { assert.equal(type, 'statechange'); listeners.delete(fn); },
  };
  const window = { AudioContext: FakeContext, setTimeout, clearTimeout };
  const navigator = {};
  Object.defineProperty(navigator, 'audioSession', { get: () => (hasSession ? session : undefined) });
  const sessionApi = {}, soundsApi = {};
  const run = (file, exports, modules) => runInNewContext(load(file), {
    exports, require: name => { assert.ok(name in modules, `${file}: unexpected import ${name}`); return modules[name]; },
    window, navigator, Promise, Error, console, setTimeout, clearTimeout, Math, Number, Map, Set, Array, Object, JSON, String, Uint8Array,
  }, { filename: join(root, file) });
  run('src/audio/session.ts', sessionApi, {});
  run('src/audio/sounds.ts', soundsApi, {
    './session': sessionApi,
    'mdx-m3-viewer/dist/cjs/utils/mappeddata': { MappedData: class { load() {} } },
    'mdx-m3-viewer/dist/cjs/parsers/mdlx/model': { default: class {} },
    '../data/war3skins': { parseWar3Skins: () => ({}), skinValue: () => undefined, WAR3SKINS: '' },
    '../data/edition': { skinVersionSuffix: () => '' },
    '../vfs/layered': { LayeredDataSource: class { constructor() {} } },
    '../vfs/gameText': { decodeGameText: () => '' },
    './responsePacing': { ResponsePacing: class {} },
  });
  return {
    sessionApi, session, contexts, board: () => new soundsApi.SoundBoard({ rawBytes: () => null }),
    set activation(value) { activation = value; },
    set hasSession(value) { hasSession = value; },
    /** WebKit says the session is now `state`, to whoever is listening. */
    sessionState: state => { session.state = state; for (const fn of [...listeners]) fn(); },
    get listening() { return listeners.size; },
    withoutEvents(fn) {
      const { addEventListener, removeEventListener } = session;
      delete session.addEventListener; delete session.removeEventListener;
      try { return fn(); } finally { session.addEventListener = addEventListener; session.removeEventListener = removeEventListener; }
    },
  };
}

(async () => {
  // 1. The page says it plays, before anything is made: an ambient session follows the silent switch.
  const a = rig();
  assert.equal(a.session.type, 'ambient');
  assert.equal(a.sessionApi.declarePlayback(), true);
  assert.equal(a.session.type, 'playback');
  assert.equal(a.contexts.length, 0, 'declaring builds no context');
  a.hasSession = false;
  assert.equal(a.sessionApi.declarePlayback(), false, 'a browser without the Audio Session API is told nothing happened, not made to throw');
  a.sessionApi.primeAudio(); assert.equal(a.contexts.length, 1, 'and priming still makes the context there');

  // 2. The launcher's tap makes the page's ONE context, at once, and asks it to run.
  const b = rig();
  b.sessionApi.primeAudio();
  assert.equal(b.session.type, 'playback', 'priming also declares, for the tap that starts the game');
  assert.equal(b.contexts.length, 1);
  assert.equal(b.contexts[0].state, 'running');
  assert.equal(b.contexts[0].resumes, 1);
  b.sessionApi.primeAudio(); b.sessionApi.primeAudio();
  assert.equal(b.contexts.length, 1, 'a second tap makes no second context');

  // 3. …and the board that exists only after the archives mounted takes that one over.
  const first = b.board();
  assert.equal(first.needsUnlock, true, 'no context of its own yet');
  first.unlock();
  assert.equal(b.contexts.length, 1, 'the board took the primed context and made none of its own');
  assert.equal(first.needsUnlock, false);
  assert.deepEqual(b.contexts[0].gains.map(g => g.value), [0.85, 1], 'its master (0.85) and script bus are wired onto the primed context');
  first.unlock(); assert.equal(b.contexts[0].resumes, 1, 'a running board is not asked to resume again');
  // Handed over ONCE: nothing is left for a later caller, so a board made without a launcher's
  // tap still knows to build its own (7).
  const f = rig();
  f.sessionApi.primeAudio();
  assert.equal(f.sessionApi.takePrimedAudioContext(), f.contexts[0]);
  assert.equal(f.sessionApi.takePrimedAudioContext(), null);
  f.board().unlock(); assert.equal(f.contexts.length, 2, 'nobody primed a second one, so this board made its own');

  // 4. WebKit refused the resume in the launcher (no activation after all): the context is still
  //    handed over suspended, the board keeps asking, and the first allowed ask starts it.
  const c = rig();
  c.activation = false;
  c.sessionApi.primeAudio();
  assert.equal(c.contexts.length, 1); assert.equal(c.contexts[0].state, 'suspended');
  const second = c.board();
  second.unlock();
  assert.equal(c.contexts.length, 1, 'no second context beside the suspended one');
  assert.equal(second.needsUnlock, true);
  assert.ok(c.contexts[0].resumes >= 2);
  c.activation = true; second.unlock(); await flush();
  assert.equal(second.needsUnlock, false); assert.equal(c.contexts[0].state, 'running');

  // 5. An interruption — a call, another app's audio — is a state of its own in WebKit. The board
  //    knows it is not running, and the next tap brings it back. (The old shell asked only a
  //    "suspended" context, so it stayed silent until the game was restarted.)
  c.contexts[0].interrupt();
  assert.equal(second.needsUnlock, true);
  let before = c.contexts[0].resumes;
  second.unlock(); await flush();
  assert.equal(c.contexts[0].resumes, before + 1, 'an interrupted context is asked to resume');
  assert.equal(second.needsUnlock, false);
  // …and a resume that is refused is neither an unhandled rejection nor the end of it.
  c.contexts[0].interrupt(); c.activation = false;
  second.unlock(); await flush();
  assert.equal(second.needsUnlock, true);
  c.activation = true; second.unlock(); await flush();
  assert.equal(second.needsUnlock, false);

  // 6. The session coming back wakes the board by itself (audioSession `statechange`), and only then.
  const d = rig();
  let wakes = 0;
  const stop = d.sessionApi.onResume(() => { wakes++; });
  assert.equal(d.listening, 1);
  d.sessionState('interrupted'); assert.equal(wakes, 0, 'losing the session is not a resume');
  d.sessionState('active'); assert.equal(wakes, 1, 'the session is back: the board is asked to run');
  stop(); assert.equal(d.listening, 0);
  d.sessionState('interrupted'); d.sessionState('active'); assert.equal(wakes, 1, 'released');
  d.withoutEvents(() => {
    const release = d.sessionApi.onResume(() => { wakes += 10; });
    assert.equal(typeof release, 'function');
    release(); // …and a session without events (an older WebKit) is nothing to listen to, not a throw
  });
  assert.equal(wakes, 1);

  // 7. Without the launcher (every other host): nobody primed, the board makes its own as it did,
  //    once, and `needsUnlock` is the one question a tap listener needs to ask.
  const e = rig();
  const third = e.board();
  assert.equal(third.needsUnlock, true);
  third.unlock(); third.unlock();
  assert.equal(e.contexts.length, 1);
  assert.equal(third.needsUnlock, false);
  e.contexts[0].interrupt(); assert.equal(third.needsUnlock, true);
  third.unlock(); assert.equal(third.needsUnlock, false);

  console.log('iOS audio: playback session, context primed in the tap and taken over, refused resume, interruption and recovery passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
