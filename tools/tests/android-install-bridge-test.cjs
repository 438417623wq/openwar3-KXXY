// Exercise the manifest and the two Android range protocols without needing a game install.
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
writeFileSync(join(__dirname, '../../.casc-build/package.json'), '{"type":"commonjs"}');
const { loadNativeInstall } = require('../../.casc-build/src/assets/nativeInstall.js');
const { ANDROID_INSTALL_BASE: base } = require('../../.casc-build/src/assets/androidInstall.js');

(async () => {
  const map = 'Maps\\Download\\一 & 二.w3x';
  const archives = ['War3.mpq', 'War3x.mpq'];
  const data = Uint8Array.of(0, 128, 255, 3);
  const casc = { buildInfo: '.build.info', config: [], idx: [], data: { 0: 'Data\\data\\data.000' } };
  const manifest = { archives, sizes: Object.fromEntries(archives.map(a => [a, 4])), maps: [map], customKeys: 'CustomKeys.txt', casc };
  const requests = [];
  const urlOf = path => new URL(path, 'https://appassets.androidplatform.net');
  global.window = {};
  global.fetch = async (path, options) => {
    const url = urlOf(path), query = url.searchParams;
    requests.push(path);
    if (url.pathname === base + '/manifest.json') return Response.json(manifest);
    assert.equal(url.pathname, base + '/file');
    switch (query.get('path')) {
      case 'CustomKeys.txt': return new Response('Ä=好');
      case '.build.info': return new Response('Build Key');
      case map: return new Response(data);
      case 'War3.mpq':
        assert.equal(query.get('offset'), '1'); assert.equal(query.get('length'), '2');
        return new Response(data.slice(1, 3));
      case casc.data[0]:
        if (options?.method === 'HEAD') return new Response(null, { headers: { 'X-OW3-Size': '4', 'X-OW3-Ranges': 'query' } });
        assert.equal(query.get('range'), '1-2'); assert.ok(!options?.headers?.Range);
        // InstallStore.java returns the inclusive byte span for a CASC query slice.
        return new Response(data.slice(1, 3), { status: 206, headers: { 'Content-Range': 'bytes 1-2/4' } });
      default: throw new Error(`Unexpected fetch: ${path}`);
    }
  };
  const classic = await loadNativeInstall(base);
  assert.equal(classic.casc, null, 'real MPQs win over a launcher CASC store');
  assert.equal(requests.length, 2, 'only the manifest and the loose hotkeys, not the archives or map');
  assert.equal(classic.customKeys, 'Ä=好');
  assert.equal(classic.saveMap, undefined, 'ordinary browser has no native write permission');
  const reader = classic.files.get('war3.mpq').mpqReader;
  assert.equal(reader.size, 4);
  assert.deepEqual(await reader.read(1, 3), data.slice(1, 3));
  assert.deepEqual(await reader.read(4, 4), new Uint8Array());
  await assert.rejects(reader.read(-1, 2), /range/);
  await assert.rejects(reader.read(2, 5), /range/);
  assert.deepEqual(new Uint8Array(await classic.files.get(map).arrayBuffer()), data);

  manifest.archives = [];
  const writes = [];
  window.ow3native = { installBase: base, saveMap: (...args) => writes.push(args) };
  const store = await loadNativeInstall();
  assert.equal(store.casc.buildInfo, 'Build Key');
  assert.equal(store.casc.data.get(0).size, 4);
  assert.deepEqual(await store.casc.data.get(0).slice(1, 3), data.slice(1, 3));
  await store.saveMap('new.w3x', data); assert.deepEqual(writes, [['new.w3x', data]]);
  console.log('Android install bridge: lazy MPQs/maps, CASC query slices, loose hotkeys and native writes passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
