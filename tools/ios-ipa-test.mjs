import assert from 'node:assert/strict';
import { checkContents, checkDeviceExecutable } from './release-ios.mjs';

// Both iPhone and Apple Silicon Simulator builds have the same CPU type.
const bin = Buffer.alloc(80);
for (const [at, n] of [[0, 0xfeedfacf], [4, 0x0100000c], [12, 2], [16, 2], [20, 48], [32, 0x32], [36, 24], [40, 2], [44, 0x000f0700], [56, 0x80000028], [60, 24]]) bin.writeUInt32LE(n, at);
checkDeviceExecutable(bin);
bin.writeUInt32LE(0x00100000, 44); // Changing only Info.plist can't make an iOS 16 binary work on iPhone 7.
assert.throws(() => checkDeviceExecutable(bin), /target iOS 15\.7/);
bin.writeUInt32LE(0x000f0700, 44);
bin.writeUInt32LE(7, 40);
assert.throws(() => checkDeviceExecutable(bin), /iPhone device/);
assert.throws(() => checkDeviceExecutable(bin.subarray(0, 64)), /Truncated/);
assert.throws(() => checkDeviceExecutable(Buffer.from('<html>')), /Mach-O/);
const app = 'Payload/OpenWar3.app/';
const names = ['Payload/', app, ...['OpenWar3', 'Info.plist', 'dist/index.html', 'dist/assets/game-123.js'].map(n => app + n)];
const page = '<script type="module" crossorigin src="/assets/game-123.js"></script>';
checkContents(names, page);
assert.throws(() => checkContents(names.slice(0, -1), page), /entry script/);
for (const name of ['War3.mpq', 'Maps/camp.w3x', 'data/data.003', 'embedded.mobileprovision', '../../private', '_CodeSignature/CodeResources']) {
  assert.throws(() => checkContents([...names, app + name], page), /Unexpected/);
}
console.log('iOS IPA verifier: device vs simulator, executable, web entry and file boundaries passed');
