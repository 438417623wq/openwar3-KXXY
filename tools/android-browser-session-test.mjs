import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Exercise page lifecycle and hung requests with a fake clock; no device or install.
const document = new EventTarget(), window = new EventTarget();
document.hidden = false;
let now = 0, sequence = 0;
const timers = new Map(), requests = [];
const schedule = (fn, delay, repeat = false) => {
  const id = ++sequence; timers.set(id, { fn, at: now + delay, delay, repeat }); return id;
};
const exports = {};
const context = { exports, document, window, AbortController,
  setTimeout: (fn, delay) => schedule(fn, delay), clearTimeout: id => timers.delete(id),
  setInterval: (fn, delay) => schedule(fn, delay, true), clearInterval: id => timers.delete(id),
  fetch: (url, options) => new Promise((resolve, reject) => {
    requests.push({ url, options, resolve });
    options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }),
};
vm.runInNewContext(ts.transpileModule(readFileSync('src/assets/androidBrowserSession.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, context);
const settle = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };
const advance = async ms => {
  const end = now + ms;
  while (true) {
    const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
    if (!next) break;
    const [id, timer] = next; now = timer.at;
    if (timer.repeat) timer.at += timer.delay; else timers.delete(id);
    timer.fn(); await settle();
  }
  now = end;
};
const dispose = exports.keepAndroidBrowserServiceAlive();
assert.equal(requests.length, 1, 'visible page starts immediately');
assert.equal(requests[0].url, '/browser/active');
await advance(5000);
assert.equal(requests[0].options.signal.aborted, true, 'hung ping is bounded');
await advance(10000);
assert.equal(requests.length, 2, 'failed ping does not disable renewal');
document.hidden = true; document.dispatchEvent(new Event('visibilitychange'));
assert.equal(requests[1].options.signal.aborted, true);
await advance(120000);
assert.equal(requests.length, 2, 'hidden page lets the native lease expire');
document.hidden = false; document.dispatchEvent(new Event('visibilitychange'));
assert.equal(requests.length, 3, 'visible page resumes immediately');
window.dispatchEvent(new Event('pagehide'));
await advance(120000);
assert.equal(requests.length, 3, 'bfcache entry stops renewal');
window.dispatchEvent(new Event('pageshow'));
assert.equal(requests.length, 4, 'bfcache restore resumes renewal');
requests[3].resolve({ ok: true }); await settle();
await advance(15000);
assert.equal(requests.length, 5, 'idle but visible match continues renewal');
dispose(); await settle();
window.dispatchEvent(new Event('pageshow'));
await advance(120000);
assert.equal(requests.length, 5, 'dispose removes all hooks');
assert.equal(timers.size, 0);
console.log('Android browser session: visibility, timeout/retry, cached match, bfcache and cleanup passed');
