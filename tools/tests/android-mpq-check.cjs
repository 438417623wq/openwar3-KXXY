// Local integration proof: no copyrighted bytes are emitted. Compare every named entry,
// including nested tilesets and Huffman/ADPCM sound bytes, to the existing whole-file reader.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
fs.writeFileSync(path.join(__dirname, '../../.casc-build/package.json'), '{"type":"commonjs"}');
const { MpqDataSource } = require('../../.casc-build/src/vfs/mpq.js');
const { RangedMpqDataSource } = require('../../.casc-build/src/vfs/rangedMpq.js');
(async () => {
  const folder = process.argv[2] || path.join(__dirname, '../../Warcraft III');
  if (!fs.existsSync(folder)) throw new Error('Pass the local Warcraft III install folder');
  let tested = 0;
  for (const name of fs.readdirSync(folder).filter(n => /^(deprecated|war3|war3local|war3x|war3xlocal|war3patch)\.mpq$/i.test(n))) {
    const p = path.join(folder, name), fd = fs.openSync(p, 'r');
    const readSync = (start, end) => { const b = new Uint8Array(end-start); assert.equal(fs.readSync(fd,b,0,b.length,start),b.length); return b; };
    const ranged = await RangedMpqDataSource.open(name, { size:fs.statSync(p).size, readSync, read:async(s,e)=>readSync(s,e) });
    const whole = new MpqDataSource(name, new Uint8Array(fs.readFileSync(p)));
    assert.deepEqual(ranged.list(),whole.list());
    let n=0;
    for (const entry of whole.list()) {
      const expected = whole.rawBytes(entry);
      if (expected === null) { assert.equal(ranged.rawBytes(entry), null); continue; } // unresolved FileNN names are not logical paths
      assert.deepEqual(await ranged.read(entry),expected, name + ':' + entry);
      assert.deepEqual(ranged.rawBytes(entry),expected, name + ':sync:' + entry);
      n++;
    }
    assert.equal(ranged.rawBytes('does-not-exist.ow3'),null);
    assert.equal(ranged.exists('does-not-exist.ow3'),false);
    fs.closeSync(fd); tested+=n; console.log(name + ': ' + n + ' entries byte-identical');
  }
  console.log(tested ? 'PASS: '+tested+' entries; async and synchronous paths agree.' : 'SKIP: no MPQ archives in this install (CASC).');
})().catch(e=>{console.error(e); process.exitCode=1;});
