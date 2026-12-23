// The iPhone's native picker and the MPQ reader use the same JS contract as the KXXY
// app. In particular a missing size must never turn a small lookup into a multi-GB GET.
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
writeFileSync(join(__dirname, '../../.casc-build/package.json'), '{"type":"commonjs"}');
const { loadNativeInstall, pickNativeInstall, rememberedInstall } = require('../../.casc-build/src/assets/nativeInstall.js');

(async () => {
  const base = '/_ow3install';
  const state = { path: 'Classic', present: false, valid: false, version: null };
  global.window = { ow3native: { platform: 'ios', installBase: base, installPath: async () => state, pickInstall: async () => null } };
  assert.equal(await pickNativeInstall(), null);
  assert.deepEqual(await rememberedInstall(), state);
  const archives = ['War3.mpq', 'War3x.mpq'];
  const manifest = { archives, maps: [], casc: null, customKeys: null };
  const part = Uint8Array.of(0, 128, 255);
  const url = `${base}/file?path=War3.mpq&offset=11&length=3`;
  let reads = 0;
  global.fetch = async path => {
    if (path === `${base}/manifest.json`) return Response.json(manifest);
    assert.equal(path, url, 'only the requested slice may leave the install');
    reads++;
    return new Response(part);
  };
  await assert.rejects(loadNativeInstall(), /missing archive sizes/i);
  manifest.sizes = { 'War3.mpq': 32 };
  await assert.rejects(loadNativeInstall(), /invalid archive size/i);
  manifest.sizes['War3x.mpq'] = 24;
  const install = await loadNativeInstall();
  assert.equal(reads, 0, 'mount only asks for the manifest');
  const reader = install.files.get('war3.mpq').mpqReader;
  assert.deepEqual(await reader.read(11, 14), part);
  global.XMLHttpRequest = class {
    open(method, path, async) { assert.deepEqual([method, path, async], ['GET', url, false]); }
    overrideMimeType(type) { assert.match(type, /x-user-defined/); }
    send() { this.status = 200; this.responseText = '\0\uf780\uf7ff'; }
  };
  assert.deepEqual(reader.readSync(11, 14), part);
  assert.throws(() => reader.readSync(11, 33), /invalid archive byte range/i);
  const { nativeMapSource, refreshNativeMaps } = require('../../.casc-build/src/assets/nativeInstall.js');
  const map = 'Maps\\Download\\First.w3x';
  manifest.maps = [map];
  const first = await loadNativeInstall(base, 'Documents/Classic');
  const identity = nativeMapSource();
  assert.match(identity, /^ios:[0-9a-f]+$/);
  const maps = new Map([[map, first.files.get(map)]]);
  const second = 'Maps\\Other.w3m';
  manifest.maps = [map, second];
  await refreshNativeMaps(maps);
  assert.ok(maps.has(second));
  assert.notEqual(maps.get(map), first.files.get(map), 'a refreshed file without metadata must not retain stale bytes');
  manifest.maps = [second];
  await refreshNativeMaps(maps);
  assert.equal(maps.has(map), false);
  await loadNativeInstall(base, 'Documents/Another');
  assert.notEqual(nativeMapSource(), identity);
  assert.equal(reads, 1, 'refresh asks for query-free listings only, never map bodies');
  const file = 'Data\\data\\data.000';
  Object.assign(manifest, { archives: [], casc: { buildInfo: '.build.info', config: [], idx: [], data: { 0: file } } });
  let mode = 'no-header', requests = 0;
  global.fetch = async (path, init) => {
    if (path === `${base}/manifest.json`) return Response.json(manifest);
    const q = new URL(path, 'http://127.0.0.1:12345').searchParams;
    if (q.get('path') === '.build.info') return new Response('Build Key');
    assert.equal(q.get('path'), file);
    if (init?.method === 'HEAD') return new Response(null, { headers: mode === 'no-header' ? {} : { 'X-OW3-Size': '32', 'X-OW3-Ranges': 'query' } });
    requests++;
    assert.equal(q.get('range'), '11-13');
    if (mode === 'whole') return new Response(null, { status: 200 });
    return new Response(part, { status: 206, headers: { 'Content-Range': mode === 'wrong' ? 'bytes 0-2/32' : 'bytes 11-13/32', 'Content-Length': '3' } });
  };
  await assert.rejects(loadNativeInstall());
  mode = 'good';
  const store = (await loadNativeInstall()).casc.data.get(0);
  assert.deepEqual(await store.slice(32, 32), new Uint8Array());
  assert.equal(requests, 0);
  assert.deepEqual(await store.slice(11, 14), part);
  mode = 'whole'; await assert.rejects(store.slice(11, 14));
  mode = 'wrong'; await assert.rejects(store.slice(11, 14));
  console.log('iOS install: picker, required sizes, lazy MPQ and exact CASC ranges passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
