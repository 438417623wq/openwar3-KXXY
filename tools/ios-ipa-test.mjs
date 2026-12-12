import assert from 'node:assert/strict';
import { checkContents, checkDeviceExecutable } from './release-ios.mjs';

// Both iPhone and Apple Silicon Simulator builds have the same CPU type.
const bin = Buffer.alloc(80);
for (const [at, n] of [[0, 0xfeedfacf], [4, 0x0100000c], [12, 2], [16, 2], [20, 48], [32, 0x32], [36, 24], [40, 2], [44, 0x001a0000], [48, 0x001a0000], [56, 0x80000028], [60, 24]]) bin.writeUInt32LE(n, at);
checkDeviceExecutable(bin);
bin.writeUInt32LE(0x001b0000, 48); // A newer SDK is fine as long as minos still covers both generations.
checkDeviceExecutable(bin);
bin.writeUInt32LE(0x001b0000, 44);
assert.throws(() => checkDeviceExecutable(bin), /target iOS 26\.0/);
bin.writeUInt32LE(0x001a0000, 44);
bin.writeUInt32LE(0x00120000, 48);
assert.throws(() => checkDeviceExecutable(bin), /SDK older than iOS 26\.0/);
bin.writeUInt32LE(0x001a0000, 48);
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

import { buildErrorAnnotations } from './ios-build-errors.mjs';
import { bootTestPhone, matchingRuntime, selectSimulator, simulatorPhoneType } from './release-ios.mjs';

const runtime = (version, isAvailable = true) => ({ identifier: `com.apple.CoreSimulator.SimRuntime.iOS-${version.replaceAll('.', '-')}`, version, isAvailable });
const runtimes = [runtime('27.2'), runtime('26.0.2'), runtime('26.0.1'), runtime('26.2', false)];
assert.equal(matchingRuntime(runtimes, '26.0.1').version, '26.0.1');
assert.equal(matchingRuntime(runtimes, '26.0').version, '26.0.2');
assert.equal(matchingRuntime(runtimes, '27.0').version, '27.2');
assert.equal(matchingRuntime(runtimes, '18.5'), undefined);
assert.equal(matchingRuntime([{ identifier: 'com.apple.CoreSimulator.SimRuntime.tvOS-26-0', version: '26.0', isAvailable: true }], '26.0'), undefined);

const phone = 'aaaaaaaa-0000-0000-0000-000000000001', other = 'bbbbbbbb-0000-0000-0000-000000000002';
const ios26 = 'com.apple.CoreSimulator.SimRuntime.iOS-26-0';
const ios27 = 'com.apple.CoreSimulator.SimRuntime.iOS-27-2';
const sim = {
  [ios26]: [{ name: 'iPhone 16', udid: phone, isAvailable: true, state: 'Shutdown' }],
  [ios27]: [{ name: 'iPhone 15', udid: other, isAvailable: true, state: 'Booted' }],
};
const dest26 = `{ platform:iOS Simulator, id:${phone}, name:iPhone 16 }`;
const dest27 = `{ platform:iOS Simulator, id:${other}, name:iPhone 15 }`;
const destinations = `Available destinations for the "OpenWar3" scheme:\n${dest26}\n${dest27}`;
assert.deepEqual(selectSimulator(sim, destinations, '26.0', 'iPhone 16'), { id: phone, runtime: ios26 });
assert.deepEqual(selectSimulator(sim, destinations, '27.2', 'iPhone 15'), { id: other, runtime: ios27 });
assert.throws(() => selectSimulator(sim, destinations, '26.0', 'iPhone 15'), /no eligible iPhone Simulator/);
assert.throws(() => selectSimulator(sim, `${dest26}\nIneligible destinations:\n${dest27}`, '27.2', 'iPhone 15'), /no eligible iPhone Simulator/);

const model15 = { name: 'iPhone 15', identifier: 'phone15' };
const model16 = { name: 'iPhone 16', identifier: 'phone16' };
const modelPro = { name: 'iPhone 16 Pro', identifier: 'phone16pro' };
const tablet = { name: 'iPad Pro', identifier: 'pad' };
const types = [tablet, modelPro, model16, model15];
assert.equal(simulatorPhoneType({}, types, 'iPhone 15'), model15);
assert.equal(simulatorPhoneType({ supportedDeviceTypes: ['phone16', 'pad'] }, types, 'iPhone 15'), model16);
assert.equal(simulatorPhoneType({ supportedDeviceTypes: [modelPro] }, types, 'iPhone 15'), modelPro);
assert.equal(simulatorPhoneType({ supportedDeviceTypes: [tablet] }, types, 'iPhone 15'), undefined);

const bootCommands = [];
let boots = 0;
bootTestPhone('fixture-device', true, (_cmd, args, options) => {
  assert.ok(options.timeout > 0, 'every simulator recovery command has a deadline');
  bootCommands.push(args[1]);
  return { status: args[1] === 'bootstatus' && ++boots === 1 ? 3 : 0 };
});
assert.deepEqual(bootCommands, ['bootstatus', 'shutdown', 'erase', 'bootstatus']);
const existingCommands = [];
assert.throws(() => bootTestPhone('existing-device', false, (_cmd, args) => {
  existingCommands.push(args[1]); return { status: 3 };
}), /no existing device was modified/);
assert.deepEqual(existingCommands, ['bootstatus']);
assert.throws(() => bootTestPhone('fixture-device', true, (_cmd, args) => ({ status: args[1] === 'bootstatus' ? 3 : 0 })), /failed to boot twice/);

const swift = '/runner/work/repo/ios/OpenWar3/GameBridge.swift:12:4: \x1b[31merror:\x1b[0m cannot find \'Store\' in scope (100%)';
const unwrap = 'OpenWar3Tests.swift:89: error: -[OpenWar3Tests.OpenWar3Tests testRead] : XCTUnwrap failed: expected non-nil value of type "URL"';
const failed = "Test case 'OpenWar3Tests.testBoot()' failed on 'Clone 1 of iPhone'";
const generic = 'iOS release: Command failed: xcodebuild -project /private/path BUILD_SETTING=not-for-output';
assert.deepEqual(buildErrorAnnotations([generic, failed, 'export BUILD_SETTING=not-for-output', swift, unwrap, swift,
  'xcodebuild: error: Unable to find a destination matching the provided destination specifier:',
  'iOS release: Command failed: ditto -c -k /private/path', 'iOS release: Missing built game entry script',
  'XCTest: error: OpenWar3Tests/testRead(): XCTUnwrap failed: expected non-nil value of type "URL" (OpenWar3Tests.swift:89)',
].join('\r\n')), [
  "::error file=ios/OpenWar3/GameBridge.swift,line=12,col=4::cannot find 'Store' in scope (100%25)",
  '::error file=ios/OpenWar3Tests/OpenWar3Tests.swift,line=89::testRead: XCTUnwrap failed: expected non-nil value of type "URL"',
  '::error::xcodebuild: Unable to find a destination matching the provided destination specifier:',
  '::error::iOS release: ditto failed', '::error::iOS release: Missing built game entry script', '::error::XCTest: testBoot failed',
]);
const many = buildErrorAnnotations([...Array.from({ length: 12 }, (_, i) => `testCase${i} failed`), swift]);
assert.equal(many.length, 8);
assert.match(many[0], /file=ios\//);
assert.deepEqual(buildErrorAnnotations(`${generic}\n** TEST FAILED **`), ['::error::The iOS stage reported failure, but the supplied logs contain no specific publishable diagnostic.']);
assert.deepEqual(buildErrorAnnotations('** BUILD SUCCEEDED **\n/tmp/Vendor.swift:9: error: not ours'), []);
const safe = buildErrorAnnotations(`iOS release: Authorization: Bearer NOT-FOR-OUTPUT\nignored ${'x'.repeat(9000)}\r${swift}\n::warning::not a diagnostic`);
assert.equal(safe.length, 2);
assert.doesNotMatch(safe.join('\n'), /NOT-FOR-OUTPUT|::warning|\x1b|\r/);
console.log('iOS diagnostics and Xcode simulator destination selection passed');
