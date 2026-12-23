import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkContents, checkDeviceExecutable, checkInfoPlist, checkKxxyContents, KXXY_MARKERS, saveIpa, verifyIpa } from '../release-ios.mjs';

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
bin.writeUInt32LE(2, 40);
// Xcode 27 can still produce a device app with the older iOS 18 deployment floor.
const bin18 = Buffer.from(bin);
bin18.writeUInt32LE(0x00120000, 44);
bin18.writeUInt32LE(0x001b0000, 48);
checkDeviceExecutable(bin18, '18.0');
assert.throws(() => checkDeviceExecutable(bin18, '26.0'), /target iOS 26\.0/);
// A signed/ad-hoc-signed executable still has an iOS platform and entry point, but is not unsigned.
const signed = Buffer.concat([bin, Buffer.alloc(16)]);
for (const [at, n] of [[16, 3], [20, 64], [80, 0x1d], [84, 16], [88, 96], [92, 0]]) signed.writeUInt32LE(n, at);
assert.throws(() => checkDeviceExecutable(signed), /LC_CODE_SIGNATURE/);
assert.throws(() => checkDeviceExecutable(signed.subarray(0, 88)), /Truncated/);
checkDeviceExecutable(bin);

// Mirror our source Info.plist with Xcode's substitutions and ordinary device-build metadata.
const version = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
const plist = readFileSync(new URL('../../ios/OpenWar3/Info.plist', import.meta.url), 'utf8')
  .replaceAll('$(DEVELOPMENT_LANGUAGE)', 'en').replaceAll('$(EXECUTABLE_NAME)', 'OpenWar3')
  .replaceAll('$(PRODUCT_BUNDLE_IDENTIFIER)', 'dev.openwar3.kxxy.ios').replaceAll('$(PRODUCT_NAME)', 'OpenWar3')
  .replaceAll('$(MARKETING_VERSION)', version).replaceAll('$(CURRENT_PROJECT_VERSION)', '1')
  .replaceAll('$(PRODUCT_MODULE_NAME)', 'OpenWar3')
  .replace('<dict>', `<dict>
    <key>CFBundleSupportedPlatforms</key><array><string>iPhoneOS</string></array>
    <key>MinimumOSVersion</key><string>26.0</string>
    <key>UIDeviceFamily</key><array><integer>1</integer></array>
    <key>DTPlatformName</key><string>iphoneos</string>
    <key>DTSDKName</key><string>iphoneos26.0</string>`);
const field = (key, value) => plist.replace(new RegExp(`(<key>${key}</key>\\s*<string>)[^<]*`), (_, start) => start + value);
const checkPlist = xml => checkInfoPlist(Buffer.from(xml));
checkPlist(plist);
checkPlist(field('MinimumOSVersion', '26.0.0'));
const plist18 = field('MinimumOSVersion', '18.0');
checkInfoPlist(Buffer.from(plist18), '18.0');
assert.throws(() => checkInfoPlist(Buffer.from(plist18), '26.0'), /MinimumOSVersion must be iOS 26\.0/);
checkPlist(plist.replaceAll('\n', '\r\n'));
checkPlist(field('CFBundleDisplayName', 'OpenWar3 &amp; KXXY'));
const badPlists = [
  [field('CFBundleShortVersionString', '0.0.0'), /CFBundleShortVersionString/],
  [field('CFBundleIdentifier', 'dev.openwar3.wrong'), /CFBundleIdentifier/],
  [field('CFBundleExecutable', 'Other'), /CFBundleExecutable/],
  [plist.replace('<string>iPhoneOS</string>', '<string>iPhoneSimulator</string>'), /iPhoneOS/],
  [plist.replace('<array><string>iPhoneOS</string></array>', '<string>iPhoneOS</string>'), /iPhoneOS/],
  ...['25.0', '27.0', '26.0.1', '26', '26.0 '].map(os => [field('MinimumOSVersion', os), /MinimumOSVersion/]),
];
for (const [xml, error] of badPlists) assert.throws(() => checkPlist(xml), error);
for (const key of ['CFBundleShortVersionString', 'CFBundleIdentifier', 'CFBundleExecutable', 'MinimumOSVersion']) {
  assert.throws(() => checkPlist(plist.replace(new RegExp(`<key>${key}</key>\\s*<string>[^<]*</string>`), '')), new RegExp(key));
}
assert.throws(() => checkPlist(plist.replace('<array><string>iPhoneOS</string></array>', '<array><string>iPhoneOS</string><string>iPhoneSimulator</string></array>')), /iPhoneOS/);
const idField = '<key>CFBundleIdentifier</key><string>dev.openwar3.kxxy.ios</string>';
assert.throws(() => checkPlist(plist.replace(idField, `<key>Nested</key><dict>${idField}</dict>`)), /CFBundleIdentifier/);
for (const xml of [
  plist.replace(idField, `${idField}${idField}`),
  plist.replace(idField, `${idField}<key>CFBundleIdentifier</key><string>wrong</string>`),
  plist.replace('<true/>', '<true></true>'),
  plist.replace('<integer>1</integer>', '<integer>1e0</integer>'),
  plist.replace('<dict/>', '<dict>'),
  plist.replace('<dict/>', '\f<dict/>'),
  plist.replace('<dict/>', '<dict><key>Dangling</key></dict>'),
  plist.replace('<dict/>', '<dict/><string>trailing</string>'),
  field('CFBundleDisplayName', '&unknown;'),
  field('CFBundleDisplayName', 'bad\u0000text'),
  plist.replace('<dict/>', '<data/>'),
  plist + '<dict/>',
]) assert.throws(() => checkPlist(xml), /Info.plist.*(?:schema|xml1)/);
assert.throws(() => checkPlist(plist.replace('<plist version="1.0">', '<!ENTITY fake "data"><plist version="1.0">')), /xml1/);
assert.throws(() => checkPlist('bplist00'), /xml1/);
assert.throws(() => checkInfoPlist(Buffer.from([0xff])), /encoded data/);

const app = 'Payload/OpenWar3.app/';
const names = ['Payload/', app, ...['OpenWar3', 'Info.plist', 'dist/index.html', 'dist/assets/game-123.js'].map(n => app + n)];
const page = '<script type="module" crossorigin src="/assets/game-123.js"></script>';
checkContents(names, page);
assert.throws(() => checkContents(names.slice(0, -1), page), /entry script/);
for (const name of ['War3.mpq', 'Maps/camp.w3x', 'data/data.003', 'embedded.mobileprovision', '../../private', '_CodeSignature/CodeResources']) {
  assert.throws(() => checkContents([...names, app + name], page), /Unexpected/);
}

// The bundled page is the KXXY interface and not upstream's (tools/release-ios.mjs checkKxxyContents).
// A bundle as the real one is laid out: the APK's launcher files and licences beside the built assets.
const files = Object.fromEntries(KXXY_MARKERS.files.map(name => [app + name, 'x']));
const assets = `${app}dist/assets/`;
const kxxyScript = [...KXXY_MARKERS.script, ...KXXY_MARKERS.words].join('|');
const kxxyStyle = KXXY_MARKERS.style.join(' ');
const good = { ...files, [`${assets}index-abc.js`]: `const a="${kxxyScript}";`, [`${assets}index-abc.css`]: kxxyStyle, [`${assets}map-lazy-1.js`]: 'export {}' };
const read = table => name => { if (!(name in table)) throw new Error(`no member ${name}`); return Buffer.from(table[name]); };
checkKxxyContents(Object.keys(good), read(good));
// …the words read back however the bundler wrote them (\uXXXX), and from any chunk, not only the entry.
const escaped = KXXY_MARKERS.words.map(word => [...word].map(c => `\\u${c.codePointAt(0).toString(16).padStart(4, '0')}`).join('')).join('|');
const split = { ...files, [`${assets}index-abc.js`]: [...KXXY_MARKERS.script.slice(0, 4)].join('|'), [`${assets}launcher-chunk.js`]: `${[...KXXY_MARKERS.script.slice(4)].join('|')}|${escaped}`, [`${assets}style-def.css`]: kxxyStyle };
checkKxxyContents(Object.keys(split), read(split));
// Upstream's page (what the 0.4.30 IPA carried): the APK's files are not in it, and neither are the words.
assert.throws(() => checkKxxyContents([...names, `${assets}index-abc.css`], read({ [`${assets}index-abc.js`]: 'const gate="load-gate"', [`${assets}index-abc.css`]: '.load-gate{}' })), /missing dist\/launcher\/index\.html/);
// …each thing the KXXY interface is known by, taken away one at a time, is the one that is named.
for (const marker of KXXY_MARKERS.script) {
  const table = { ...good, [`${assets}index-abc.js`]: `const a="${[...KXXY_MARKERS.script, ...KXXY_MARKERS.words].filter(m => m !== marker).join('|')}";` };
  assert.throws(() => checkKxxyContents(Object.keys(table), read(table)), new RegExp(`"${marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" is not in its scripts`), marker);
}
for (const marker of KXXY_MARKERS.words) {
  const table = { ...good, [`${assets}index-abc.js`]: `const a="${[...KXXY_MARKERS.script, ...KXXY_MARKERS.words].filter(m => m !== marker).join('|')}";` };
  assert.throws(() => checkKxxyContents(Object.keys(table), read(table)), /is not in its scripts/, marker);
}
for (const marker of KXXY_MARKERS.style) {
  const table = { ...good, [`${assets}index-abc.css`]: KXXY_MARKERS.style.filter(m => m !== marker).join(' ') };
  assert.throws(() => checkKxxyContents(Object.keys(table), read(table)), new RegExp(`"${marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" is not in its styles`), marker);
}
for (const name of KXXY_MARKERS.files) {
  const table = Object.fromEntries(Object.entries(good).filter(([member]) => member !== app + name));
  assert.throws(() => checkKxxyContents(Object.keys(table), read(table)), new RegExp(`missing ${name.replace(/[./]/g, '\\$&')}$`), name);
}
assert.throws(() => checkKxxyContents([...Object.keys(good), `${app}dist/launcher/launcher.js`], read(good)), /Android launcher script must not ship/);
// An asset that cannot be read is a failure, not a pass: the check never assumes what it could not see.
assert.throws(() => checkKxxyContents(Object.keys(good), name => { throw new Error(`no member ${name}`); }), /no member/);
const fixtureDir = mkdtempSync(join(tmpdir(), 'openwar3-ipa-test-'));
try {
  // Exercise the archive-reading path on Windows, macOS and Linux; no installed game or real IPA.
  const archive = join(fixtureDir, 'fixture.ipa');
  const bundled = { ...good, [`${app}OpenWar3`]: bin, [`${app}Info.plist`]: plist,
    [`${app}dist/index.html`]: '<script type="module" src="/assets/index-abc.js"></script>' };
  for (const [name, bytes] of Object.entries(bundled)) {
    const file = join(fixtureDir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
  // GNU tar on the Linux CI runner cannot write ZIP; macOS and Windows ship bsdtar.
  const pack = () => process.platform === 'linux'
    ? execFileSync('zip', ['-q', '-r', archive, 'Payload'], { cwd: fixtureDir })
    : execFileSync('tar', ['--format=zip', '-cf', archive, '-C', fixtureDir, 'Payload']);
  pack();
  const sha = await verifyIpa(archive);
  assert.equal(sha, createHash('sha256').update(readFileSync(archive)).digest('hex'));
  writeFileSync(join(fixtureDir, app, 'Info.plist'), plist18);
  writeFileSync(join(fixtureDir, app, 'OpenWar3'), bin18);
  pack();
  const sha18 = await verifyIpa(archive, '18.0');
  assert.equal(sha18, createHash('sha256').update(readFileSync(archive)).digest('hex'));
  await assert.rejects(() => verifyIpa(archive, '26.0'), /MinimumOSVersion must be iOS 26\.0/);
  writeFileSync(join(fixtureDir, app, 'Info.plist'), plist);
  writeFileSync(join(fixtureDir, app, 'OpenWar3'), bin);
  pack();
  for (const [xml, error] of [...badPlists, ['bplist00', /xml1/]]) {
    writeFileSync(join(fixtureDir, app, 'Info.plist'), xml);
    pack();
    await assert.rejects(() => verifyIpa(archive), error);
  }
  writeFileSync(join(fixtureDir, app, 'Info.plist'), plist);
  writeFileSync(join(fixtureDir, app, 'OpenWar3'), signed);
  pack();
  await assert.rejects(() => verifyIpa(archive), /LC_CODE_SIGNATURE/);
  writeFileSync(join(fixtureDir, app, 'OpenWar3'), bin);
  pack();
  const finalSha = await verifyIpa(archive);

  const published = join(fixtureDir, 'published.ipa');
  saveIpa(archive, published, finalSha);
  const original = readFileSync(published), originalHash = readFileSync(published + '.sha256');
  assert.deepEqual(original, readFileSync(archive));
  assert.equal(originalHash.toString(), `${finalSha}  published.ipa\n`);
  const replacement = join(fixtureDir, 'replacement.ipa');
  writeFileSync(replacement, 'different candidate');
  assert.throws(() => saveIpa(replacement, published, 'different hash'), /Refusing to replace/);
  assert.deepEqual(readFileSync(published), original);
  assert.deepEqual(readFileSync(published + '.sha256'), originalHash);
  const onlyIpa = join(fixtureDir, 'only-ipa.ipa');
  writeFileSync(onlyIpa, 'older IPA');
  assert.throws(() => saveIpa(replacement, onlyIpa, finalSha), /Refusing to replace/);
  assert.equal(readFileSync(onlyIpa, 'utf8'), 'older IPA');
  assert.equal(existsSync(onlyIpa + '.sha256'), false);
  const onlyHash = join(fixtureDir, 'only-hash.ipa');
  writeFileSync(onlyHash + '.sha256', 'older hash');
  assert.throws(() => saveIpa(replacement, onlyHash, finalSha), /Refusing to replace/);
  assert.equal(readFileSync(onlyHash + '.sha256', 'utf8'), 'older hash');
  assert.equal(existsSync(onlyHash), false);
} finally {
  rmSync(fixtureDir, { recursive: true, force: true });
}
console.log('iOS IPA verifier: unsigned device, XML identity/version/minOS, KXXY interface, archive checks and existing-output preservation passed');

import { buildErrorAnnotations } from '../ios-build-errors.mjs';
import { bootTestPhone, matchingRuntime, selectSimulator, simulatorPhoneType } from '../release-ios.mjs';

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
