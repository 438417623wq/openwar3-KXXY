#!/usr/bin/env node
// The libGDX key codes the KXXY key layer speaks, taken from the jar the fork's Android build
// compiles against rather than from memory.
//
//   node tools/kxxy-input-keys.mjs --jar <gdx-x.y.z.jar>     rewrites tools/kxxy-input-keys.json
//
// The iPhone build has no libGDX and no Java: a key button sends an Android/libGDX key code
// (src/ui/kxxy/overlayModel.ts KeyRuntime), which src/ui/androidTouch.ts mapKey turns into the
// DOM key the engine's own hotkey handler reads. A wrong number here is a button that silently
// presses the wrong key, and no test on the iPhone could tell. So the numbers are READ out of
// `com/badlogic/gdx/Input$Keys.class` (the `static final int` constants' ConstantValue
// attributes) and kept, with the jar's name and SHA-256, in the JSON beside this script.
//
// The class file is walked by hand: constant pool, then the fields table. JVMS chapter 4.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLASS = 'com/badlogic/gdx/Input$Keys.class';

/** Parse the class file bytes: magic, pool, fields. Returns the int constants by field name. */
export function readIntConstants(bytes) {
  let at = 0;
  const u1 = () => bytes[at++];
  const u2 = () => { const v = bytes.readUInt16BE(at); at += 2; return v; };
  const u4 = () => { const v = bytes.readUInt32BE(at); at += 4; return v; };
  if (u4() !== 0xcafebabe) throw new Error('Not a Java class file');
  u2(); u2(); // minor, major
  const count = u2();
  const pool = new Array(count);
  for (let i = 1; i < count; i++) {
    const tag = u1();
    switch (tag) {
      case 1: { const length = u2(); pool[i] = { tag, text: bytes.subarray(at, at + length).toString('utf8') }; at += length; break; }
      case 3: pool[i] = { tag, value: bytes.readInt32BE(at) }; at += 4; break;
      case 4: at += 4; break;
      case 5: case 6: at += 8; i++; break; // long and double take two pool slots
      case 7: case 8: case 16: case 19: case 20: at += 2; break;
      case 15: at += 3; break;
      case 9: case 10: case 11: case 12: case 17: case 18: at += 4; break;
      default: throw new Error(`Unknown constant pool tag ${tag}`);
    }
  }
  u2(); u2(); u2(); // access flags, this, super
  for (let i = u2(); i > 0; i--) u2(); // interfaces
  const constants = {};
  for (let fields = u2(); fields > 0; fields--) {
    const flags = u2(); const name = pool[u2()].text; u2(); // descriptor
    for (let n = u2(); n > 0; n--) {
      const attribute = pool[u2()].text; const length = u4();
      if (attribute === 'ConstantValue' && length === 2) {
        const entry = pool[u2()];
        if (entry?.tag === 3) constants[name] = entry.value;
      } else at += length;
    }
  }
  return constants;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  if (args[0] !== '--jar' || args.length !== 2) { console.error('Use: node tools/kxxy-input-keys.mjs --jar <gdx-x.y.z.jar>'); process.exitCode = 2; }
  else {
    // bsdtar reads the jar (a ZIP) on macOS and Windows alike; the class is written under a temp
    // folder of the caller's choosing and only its bytes are read.
    const { execFileSync } = await import('node:child_process');
    const { mkdtempSync, existsSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const jar = args[1];
    const temp = mkdtempSync(join(tmpdir(), 'ow3-kxxy-keys-'));
    execFileSync('tar', ['-xf', jar, '-C', temp, CLASS]);
    const file = join(temp, CLASS);
    if (!existsSync(file)) throw new Error(`${jar} does not hold ${CLASS}`);
    const keys = readIntConstants(readFileSync(file));
    const out = {
      source: { jar: jar.split(/[\\/]/).pop(), sha256: createHash('sha256').update(readFileSync(jar)).digest('hex'), class: CLASS },
      keys: Object.fromEntries(Object.entries(keys).sort(([a], [b]) => a.localeCompare(b))),
    };
    writeFileSync(join(dirname(fileURLToPath(import.meta.url)), 'kxxy-input-keys.json'), JSON.stringify(out, null, 2) + '\n');
    const { rmSync } = await import('node:fs');
    rmSync(temp, { recursive: true, force: true });
    console.log(`${Object.keys(keys).length} key constants from ${out.source.jar} (${out.source.sha256})`);
  }
}
