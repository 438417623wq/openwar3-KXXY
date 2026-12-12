#!/usr/bin/env node
// An unsigned device build for the player's own signing tool. Never export a simulator .app.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const app = 'Payload/OpenWar3.app';
const project = join(root, 'ios', 'OpenWar3.xcodeproj');
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const iosTarget = '26.0'; // The deployment floor, not the SDK or the newest tested OS.
const [major, minor] = iosTarget.split('.').map(Number);
const minOS = (major << 16) | (minor << 8); // mach-o/loader.h: xxxx.yy.zz
const run = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
const output = (cmd, args) => execFileSync(cmd, args, { maxBuffer: 32 * 1024 * 1024 });

// Mach-O loader.h: arm64 alone is not evidence of a phone build; the Apple Silicon simulator
// is arm64 too. LC_BUILD_VERSION names PLATFORM_IOS (2), not PLATFORM_IOSSIMULATOR (7).
export function checkDeviceExecutable(bytes) {
  if (bytes.length < 32 || bytes.readUInt32LE(0) !== 0xfeedfacf || bytes.readUInt32LE(4) !== 0x0100000c || bytes.readUInt32LE(12) !== 2) {
    throw new Error('Expected a thin arm64 Mach-O executable');
  }
  const end = 32 + bytes.readUInt32LE(20);
  if (end > bytes.length) throw new Error('Truncated Mach-O header');
  let at = 32, device = false, entry = false;
  for (let i = 0; i < bytes.readUInt32LE(16); i++) {
    if (at + 8 > end) throw new Error('Truncated Mach-O load command');
    const cmd = bytes.readUInt32LE(at), length = bytes.readUInt32LE(at + 4);
    if (length < 8 || at + length > end) throw new Error('Invalid Mach-O load command');
    if (cmd === 0x32) {
      if (length < 24 || bytes.readUInt32LE(at + 8) !== 2) throw new Error('Not built for an iPhone device');
      if (bytes.readUInt32LE(at + 12) !== minOS) throw new Error(`Executable does not target iOS ${iosTarget}`);
      if (bytes.readUInt32LE(at + 16) < minOS) throw new Error(`Executable was built with an SDK older than iOS ${iosTarget}`);
      device = true;
    }
    if (cmd === 0x80000028 && length >= 24) entry = true; // LC_MAIN
    at += length;
  }
  if (at !== end || !device || !entry) throw new Error('Missing iOS executable entry or platform');
}

export function checkContents(entries, html) {
  const names = new Set(entries);
  if (names.size !== entries.length) throw new Error('Duplicate IPA member');
  for (const name of names) {
    if ((name !== 'Payload/' && name !== `${app}/` && !name.startsWith(`${app}/`)) || name.includes('\\') || name.split('/').some(p => p === '..' || p === '.') ||
        /(?:\.(?:mpq|w3[mnx]|blp|mdx|p12|mobileprovision|jks|keystore)|\/\.build\.info|\/data\.\d{3})$/i.test(name) || name.includes('/_CodeSignature/')) {
      throw new Error(`Unexpected file in unsigned IPA: ${name}`);
    }
  }
  for (const name of ['Info.plist', 'OpenWar3', 'dist/index.html']) {
    if (!names.has(`${app}/${name}`)) throw new Error(`IPA is missing ${name}`);
  }
  const entry = html.match(/<script\b[^>]*\bsrc="\/?(assets\/[\w.-]+\.js)"[^>]*>/i)?.[1];
  if (!entry || !names.has(`${app}/dist/${entry}`)) throw new Error('Missing built game entry script');
}

export async function verifyIpa(file) {
  // bsdtar reads ZIP on both macOS and Windows. Inspect members, never extract to disk.
  const members = output('tar', ['-tf', file]).toString().trimEnd().split(/\r?\n/);
  checkContents(members, output('tar', ['-xOf', file, `${app}/dist/index.html`]).toString());
  checkDeviceExecutable(output('tar', ['-xOf', file, `${app}/OpenWar3`]));
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

const xcode = ['-project', project, '-scheme', 'OpenWar3'];

export function selectSimulator(devices, destinations, sdk, phone) {
  // simctl also lists devices belonging to other Xcode versions on a hosted Mac.
  const runtimePrefix = `com.apple.CoreSimulator.SimRuntime.iOS-${sdk.split('.')[0]}-`;
  const available = destinations.split('Ineligible destinations')[0];
  const ids = new Set(available.split('\n').filter(line => /platform:\s*iOS Simulator\s*,/.test(line))
    .map(line => line.match(/\bid:\s*([a-f0-9-]{36})\b/i)?.[1]?.toUpperCase()).filter(Boolean));
  for (const runtime of Object.keys(devices).filter(key => key.startsWith(runtimePrefix)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))) {
    const found = devices[runtime].filter(d => d.isAvailable && d.name === phone && ids.has(d.udid.toUpperCase()));
    const device = found.find(d => d.state === 'Booted') ?? found[0];
    if (device) return { id: device.udid, runtime };
  }
  throw new Error(`The active Xcode has no eligible iPhone Simulator destination for ${phone} on iOS ${sdk.split('.')[0]}`);
}

function compileDevice(temp) {
  const buildNumber = process.env.GITHUB_RUN_NUMBER ?? '1';
  if (!/^\d+$/.test(buildNumber)) throw new Error('Invalid build number');
  run('xcodebuild', [...xcode, '-derivedDataPath', join(temp, 'build'), '-configuration', 'Release', '-sdk', 'iphoneos', '-destination', 'generic/platform=iOS', 'ARCHS=arm64', 'ONLY_ACTIVE_ARCH=NO', 'CODE_SIGNING_ALLOWED=NO', 'CODE_SIGNING_REQUIRED=NO', `MARKETING_VERSION=${version}`, `CURRENT_PROJECT_VERSION=${buildNumber}`, 'build']);
}

// A Simulator SDK can compile without a single installed runtime or device. On a fresh
// CI image, pair a runtime with this Xcode and create only the test device we will delete.
export function matchingRuntime(runtimes, sdk) {
  const available = runtimes.filter(r => r.isAvailable && r.identifier?.includes('.iOS-') && r.version?.split('.')[0] === sdk.split('.')[0]);
  return available.find(r => r.version === sdk) ?? available.sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))[0];
}

export function simulatorPhoneType(runtime, deviceTypes, preferred) {
  // Some hosted images have this runtime but do not include every iPhone model.
  // A runtime may list identifiers rather than full device type records.
  const supported = runtime.supportedDeviceTypes?.map(t => typeof t === 'string' ? t : t.identifier).filter(Boolean) ?? [];
  const phones = deviceTypes.filter(t => t.name && (t.productFamily === 'iPhone' || t.name.startsWith('iPhone ')) &&
    (!supported.length || supported.includes(t.identifier)));
  for (const name of [preferred, 'iPhone 16', 'iPhone 15']) {
    const match = phones.find(t => t.name === name);
    if (match) return match;
  }
  return phones[0];
}

function testPhone() {
  const list = kind => JSON.parse(output('xcrun', ['simctl', 'list', kind, '--json']))[kind];
  const sdk = output('xcrun', ['--sdk', 'iphonesimulator', '--show-sdk-version']).toString().trim();
  const sdkMajor = sdk.split('.')[0];
  const testOS = process.env.OW3_TEST_IOS_MAJOR ?? sdkMajor;
  const phone = process.env.OW3_TEST_IPHONE ?? 'iPhone 16';
  if (!['26', '27'].includes(testOS) || sdkMajor !== testOS) throw new Error(`iOS ${testOS} simulator tests need the matching SDK (found ${sdk})`);
  if (!['iPhone 15', 'iPhone 16'].includes(phone)) throw new Error('Use iPhone 15 or iPhone 16 for this compatibility test');

  const shown = spawnSync('xcodebuild', [...xcode, '-sdk', 'iphonesimulator', '-showdestinations'], { encoding: 'utf8' });
  if (shown.status === 0 && process.env.GITHUB_ACTIONS !== 'true') {
    let selected;
    try { selected = selectSimulator(list('devices'), `${shown.stdout}\n${shown.stderr}`, sdk, phone); }
    catch { /* A compatible runtime can be installed without this iPhone model. */ }
    if (selected) {
      const runtime = list('runtimes').find(r => r.isAvailable && r.identifier === selected.runtime);
      if (runtime) return { id: selected.id, created: false, phone, version: runtime.version };
    }
  }
  let runtime = matchingRuntime(list('runtimes'), sdk);
  if (!runtime && process.env.GITHUB_ACTIONS === 'true') {
    run('xcodebuild', ['-downloadPlatform', 'iOS', '-buildVersion', sdk]);
    runtime = matchingRuntime(list('runtimes'), sdk);
  }
  if (!runtime) throw new Error(`Install an iOS ${sdk} simulator runtime in Xcode Settings > Components`);
  const type = simulatorPhoneType(runtime, list('devicetypes'), phone);
  if (!type) throw new Error(`No iPhone Simulator device type for iOS ${runtime.version}`);
  if (shown.status === 0 && process.env.GITHUB_ACTIONS !== 'true' && type.name !== phone) {
    // Reuse an eligible device of the fallback model rather than making a clone.
    let selected;
    try { selected = selectSimulator(list('devices'), `${shown.stdout}\n${shown.stderr}`, sdk, type.name); }
    catch { /* Create it below if the image installed only the device type. */ }
    const existing = selected && list('runtimes').find(r => r.isAvailable && r.identifier === selected.runtime);
    if (existing) return { id: selected.id, created: false, phone: type.name, version: existing.version };
  }
  const id = output('xcrun', ['simctl', 'create', `OpenWar3-Test-${process.pid}`, type.identifier, runtime.identifier]).toString().trim();
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) throw new Error('simctl did not create an iPhone test device');
  return { id, created: true, phone: type.name, version: runtime.version };
}

function testSummary(result) {
  return JSON.parse(output('xcrun', ['xcresulttool', 'get', 'test-results', 'summary', '--path', result]));
}

export function bootTestPhone(id, created, invoke = spawnSync) {
  const boot = () => invoke('xcrun', ['simctl', 'bootstatus', id, '-b'], { stdio: 'inherit', timeout: 120000, killSignal: 'SIGKILL' });
  let result = boot();
  if (result.status === 0 && !result.error) return;
  if (!created) throw new Error('The selected Simulator did not finish booting; no existing device was modified');
  console.log('Fresh Simulator boot failed; reset this test device once and retry');
  invoke('xcrun', ['simctl', 'shutdown', id], { stdio: 'ignore', timeout: 20000 });
  result = invoke('xcrun', ['simctl', 'erase', id], { stdio: 'inherit', timeout: 60000 });
  if (result.status !== 0 || result.error) throw new Error('The fresh Simulator could not be reset after boot failure');
  result = boot();
  if (result.status !== 0 || result.error) throw new Error('The fresh Simulator failed to boot twice; no app tests ran');
}

function testSimulator(temp) {
  const { id, created, phone, version } = testPhone(), result = join(temp, 'Simulator.xcresult');
  const target = `${phone} / iOS ${version}`;
  console.log(`Testing ${target} in Simulator`);
  try {
    bootTestPhone(id, created);
    run('xcodebuild', [...xcode, '-derivedDataPath', join(temp, 'sim-build'), '-configuration', 'Debug', '-sdk', 'iphonesimulator', '-destination', `platform=iOS Simulator,id=${id}`, '-parallel-testing-enabled', 'NO', '-test-timeouts-enabled', 'YES', '-default-test-execution-time-allowance', '180', '-maximum-test-execution-time-allowance', '240', '-resultBundlePath', result, 'test']);
    const { passedTests, skippedTests = 0 } = testSummary(result);
    if (!Number.isInteger(passedTests) || passedTests < 1) throw new Error(`XCTest did not report a passing test on ${target}`);
    const report = `${target}: ${passedTests} passed, ${skippedTests} skipped`;
    console.log(process.env.GITHUB_ACTIONS === 'true' ? `::notice title=iOS simulator tests::${report}` : report);
  } catch (error) {
    // Parallel XCTest runners don't always put the assertion in stdout. The xcresult
    // still contains the failing test and its message; never replace the original failure.
    if (existsSync(result)) {
      try {
        const summary = testSummary(result);
        for (const f of summary.testFailures ?? []) console.error(`XCTest: error: ${f.testIdentifierString ?? f.testName}: ${f.failureText}`);
      } catch { /* Some Xcodes only populate xcresult after XCTest launched. */ }
    }
    throw error;
  } finally {
    if (created) {
      spawnSync('xcrun', ['simctl', 'shutdown', id], { stdio: 'ignore' });
      run('xcrun', ['simctl', 'delete', id]);
    }
  }
}

async function packageDevice(temp) {
  const built = join(temp, 'build/Build/Products/Release-iphoneos/OpenWar3.app');
  const plist = join(built, 'Info.plist');
  if (output('plutil', ['-extract', 'CFBundleSupportedPlatforms.0', 'raw', '-o', '-', plist]).toString().trim() !== 'iPhoneOS') throw new Error('Not an iPhoneOS app');
  const stamped = output('plutil', ['-extract', 'MinimumOSVersion', 'raw', '-o', '-', plist]).toString().trim();
  if (stamped !== iosTarget && stamped !== `${iosTarget}.0`) throw new Error(`Info.plist requires iOS ${stamped}, expected ${iosTarget}`);
  const stage = join(temp, 'Payload');
  mkdirSync(stage);
  run('ditto', ['--norsrc', built, join(stage, 'OpenWar3.app')]);
  const name = `OpenWar3-KXXY-${version}-ios${iosTarget}-folderfix-unsigned.ipa`;
  const candidate = join(temp, name);
  run('ditto', ['-c', '-k', '--norsrc', '--keepParent', stage, candidate]);
  const sha = await verifyIpa(candidate);
  const release = join(root, 'release');
  mkdirSync(release, { recursive: true });
  copyFileSync(candidate, join(release, name));
  writeFileSync(join(release, name + '.sha256'), `${sha}  ${name}\n`);
  console.log(`Verified unsigned iPhone device build: release/${name}\nSHA-256: ${sha}`);
}

const stages = { web: () => run('pnpm', ['run', 'build', '--target', 'safari15.6']), device: compileDevice, simulator: testSimulator, package: packageDevice };

async function build(test, stage) {
  if (process.platform !== 'darwin') throw new Error('Building the iPhone binary needs macOS/Xcode. Use the iOS build workflow (docs/ios.md).');
  if (stage) {
    if (process.env.GITHUB_ACTIONS !== 'true' || !process.env.RUNNER_TEMP || !Object.hasOwn(stages, stage)) throw new Error('Invalid CI stage or runner');
    // Same job, same derived products; only the diagnostic boundary between steps changes.
    const temp = join(process.env.RUNNER_TEMP, 'openwar3-ios');
    mkdirSync(temp, { recursive: true });
    return stages[stage](temp);
  }
  const temp = mkdtempSync(join(tmpdir(), 'openwar3-ios-'));
  try {
    stages.web();
    compileDevice(temp);
    if (test) testSimulator(temp);
    await packageDevice(temp);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const args = process.argv.slice(2);
    if (args[0] === '--verify' && args.length === 2) {
      const file = resolve(args[1]);
      const sha = await verifyIpa(file);
      if (existsSync(file + '.sha256') && readFileSync(file + '.sha256', 'utf8').trim().split(/\s+/)[0] !== sha) throw new Error('SHA-256 mismatch');
      console.log(`${sha}  ${basename(file)} (verified unsigned arm64 iPhone device app)`);
    } else if (args.length === 2 && args[0] === '--ci-stage') await build(false, args[1]);
    else if (!args.length || (args.length === 1 && args[0] === '--test')) await build(!!args.length);
    else throw new Error('Use release-ios.mjs [--test] or --verify <file.ipa>');
  } catch (error) { console.error(`iOS release: ${error.message}`); process.exitCode = 1; }
}
