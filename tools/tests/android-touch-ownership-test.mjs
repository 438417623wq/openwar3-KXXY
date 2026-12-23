import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// touchControls installs capture listeners at import. Test who actually gets them, not
// just the detector: the KXXY ball cannot receive a pointer swallowed at the window.
const compile = path => ts.transpileModule(readFileSync(path, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const kxxy = compile('src/platform/kxxy.ts'), touch = compile('src/ui/touchControls.ts');
function boot(url, { native = false, host = false, loopback = false, coarse = true } = {}) {
  const listeners = [], location = new URL(url);
  const env = { window: { ...(host ? { AndroidHost: {} } : {}), addEventListener: type => listeners.push(type),
      setInterval: () => 0, clearInterval: () => {} },
    document: { querySelector: () => loopback ? {} : null, documentElement: { classList: { add() {} } } },
    location, URLSearchParams, navigator: { maxTouchPoints: coarse ? 2 : 0 },
    matchMedia: query => ({ matches: query === '(pointer: coarse)' ? coarse : !coarse }),
  };
  const platform = {}, controls = {};
  vm.runInNewContext(kxxy, { ...env, exports: platform });
  const imports = { '@capacitor/core': { Capacitor: { isNativePlatform: () => native } }, '../platform/kxxy': platform, './gamepad': {} };
  vm.runInNewContext(touch, { ...env, exports: controls, require: id => imports[id] });
  assert.equal(controls.touchControlsOn(), listeners.includes('pointerdown'));
  return { kxxy: platform.usesKxxyControls(), upstream: controls.touchControlsOn() };
}
const local = { kxxy: true, upstream: false }, mobile = { kxxy: false, upstream: true }, desktop = { kxxy: false, upstream: false };
assert.deepEqual(boot('https://appassets.androidplatform.net/', { native: true, host: true }), local);
assert.deepEqual(boot('http://127.0.0.1:18731/?touch', { loopback: true }), local);
assert.deepEqual(boot('http://127.0.0.1:5173/'), mobile, 'an ordinary loopback page is not the KXXY service');
assert.deepEqual(boot('https://localhost/', { native: true }), mobile);
assert.deepEqual(boot('https://example.test/', { host: true, loopback: true }), mobile, 'a marker on another origin is not the app');
assert.deepEqual(boot('http://localhost/', { coarse: false }), desktop);
assert.deepEqual(boot('http://localhost/?touch', { coarse: false }), mobile);
console.log('Touch ownership: KXXY WebView and service, standard Android, mobile browser and desktop passed');
