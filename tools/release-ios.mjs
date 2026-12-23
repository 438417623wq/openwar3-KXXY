#!/usr/bin/env node
// An unsigned device build for the player's own signing tool. Never export a simulator .app.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const app = 'Payload/OpenWar3.app';
const project = join(root, 'ios', 'OpenWar3.xcodeproj');
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
// Info.plist uses $(PRODUCT_BUNDLE_IDENTIFIER); only this project's explicit OpenWar3 app settings count.
const bundleIds = new Set([...readFileSync(join(project, 'project.pbxproj'), 'utf8')
  .matchAll(/\bPRODUCT_BUNDLE_IDENTIFIER\s*=\s*([\w.-]+);\s*PRODUCT_NAME\s*=\s*OpenWar3\s*;/g)].map(match => match[1]));
if (bundleIds.size !== 1) throw new Error('Expected one OpenWar3 bundle identifier in the Xcode project');
const [bundleId] = bundleIds;
const iosTarget = process.env.OW3_IOS_DEPLOYMENT_TARGET ?? '26.0'; // The deployment floor, not the SDK or the newest tested OS.
const minOSCode = target => {
  if (!/^(?:18|26)\.0$/.test(target)) throw new Error(`Unsupported iOS deployment target: ${target}`);
  const [major, minor] = target.split('.').map(Number);
  return (major << 16) | (minor << 8); // mach-o/loader.h: xxxx.yy.zz
};
const minOS = minOSCode(iosTarget);
const run = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
const output = (cmd, args) => execFileSync(cmd, args, { maxBuffer: 32 * 1024 * 1024 });

// Mach-O loader.h: arm64 alone is not evidence of a phone build; the Apple Silicon simulator
// is arm64 too. LC_BUILD_VERSION names PLATFORM_IOS (2), not PLATFORM_IOSSIMULATOR (7).
export function checkDeviceExecutable(bytes, target = iosTarget) {
  const targetMinOS = target === iosTarget ? minOS : minOSCode(target);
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
    if (cmd === 0x1d) throw new Error('Unsigned executable contains LC_CODE_SIGNATURE'); // mach-o/loader.h, including ad-hoc signatures.
    if (cmd === 0x32) {
      if (length < 24 || bytes.readUInt32LE(at + 8) !== 2) throw new Error('Not built for an iPhone device');
      if (bytes.readUInt32LE(at + 12) !== targetMinOS) throw new Error(`Executable does not target iOS ${target}`);
      if (bytes.readUInt32LE(at + 16) < targetMinOS) throw new Error(`Executable was built with an SDK older than iOS ${target}`);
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

// The page inside the IPA must be the KXXY build and not upstream's. The 0.4.30 IPA was built from
// the upstream page and opened on the wrong interface, and nothing in its manifest or its binary
// said so: the only place the difference shows is the bundled page itself. So the page is read
// back and asked for what minification keeps — class names, storage keys, the generated controls'
// JSON keys, the shell bridge's members and the launcher's own words (esbuild may write a word as
// \uXXXX escapes, so those are read back first) — and for the APK's launcher files and licences.
export const KXXY_MARKERS = {
  files: ['dist/launcher/index.html', 'dist/launcher/launcher.css', 'dist/licenses/KXXY-AGPL-3.0.txt', 'dist/licenses/OpenWar3-MIT.txt'],
  script: ['ios-kxxy-launcher', 'openwar3.browser.overlay.v2', 'rpgCustomCommands', 'TOGGLE_LR', 'KEY:ESC', 'pickLocalInstall', 'pickMpqInstall', 'exportLayout', 'openLink',
    'ow3-install-selection', '/_ow3install', '/manifest.json', 'ios:selected', 'licenses/', '"Mouse"', '"Touch"', '"RTS"', '"Custom"', '"Rpg"', '"AutoLR"', '"playback"', '"statechange"'],
  words: ['重返战场', '打开本机资源目录', '目录打不开？直接多选 MPQ 文件', '开始游戏 ', '正在加载 ', '返回资源管理', '操作控制台', 'LOL 快捷控制台', '切换到挂载目录', '切换到本地副本', '重新复制导入', '尚未选择游戏资源目录', '该目录无法使用：'],
  style: ['.kxxy-overlay', '.kxxy-native', '.kxxy-ball', '.kxxy-mouse-badge', '.kxxy-custom-key', '.kxxy-mode-grid'],
};
const unescapeJs = text => text.replace(/\\u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

export function checkKxxyContents(entries, read) {
  const names = new Set(entries);
  for (const name of KXXY_MARKERS.files) {
    if (!names.has(`${app}/${name}`)) throw new Error(`The KXXY interface is missing ${name}`);
  }
  // launcher.js drives the APK's page through AndroidHost; the iPhone answers the same buttons itself.
  if (names.has(`${app}/dist/launcher/launcher.js`)) throw new Error('The Android launcher script must not ship in the iPhone app');
  const assets = [...names].filter(name => name.startsWith(`${app}/dist/assets/`));
  const script = unescapeJs(assets.filter(name => name.endsWith('.js')).map(name => read(name).toString('utf8')).join('\n'));
  for (const marker of [...KXXY_MARKERS.script, ...KXXY_MARKERS.words]) {
    if (!script.includes(marker)) throw new Error(`The bundled game page is not the KXXY interface: "${marker}" is not in its scripts`);
  }
  const style = assets.filter(name => name.endsWith('.css')).map(name => read(name).toString('utf8')).join('\n');
  for (const marker of KXXY_MARKERS.style) {
    if (!style.includes(marker)) throw new Error(`The bundled game page is not the KXXY interface: "${marker}" is not in its styles`);
  }
}

// packageDevice converts only the staged copy with plutil -convert xml1. This reader accepts the
// string/integer/bool/dict/array schema used by ios/OpenWar3/Info.plist and Xcode's device metadata,
// not binary plists or general XML. Consume the entire document so nested or duplicate identity
// keys cannot stand in for the root fields, and never resolve a DTD or a custom entity.
export function checkInfoPlist(bytes, target = iosTarget) {
  minOSCode(target);
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const body = xml.match(/^[ \t\r\n]*<\?xml version="1\.0" encoding="UTF-8"\?>[ \t\r\n]*<!DOCTYPE plist PUBLIC "-\/\/Apple\/\/DTD PLIST 1\.0\/\/EN" "http:\/\/www\.apple\.com\/DTDs\/PropertyList-1\.0\.dtd">[ \t\r\n]*<plist version="1\.0">([\s\S]*)<\/plist>[ \t\r\n]*$/)?.[1];
  if (body === undefined) throw new Error('Info.plist must be the staged xml1 plist');
  const invalid = () => { throw new Error('Invalid or unsupported Info.plist XML schema'); };
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const text = value => {
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]|\]\]>|&(?!(?:amp|lt|gt|quot|apos);)/.test(value)) invalid();
    return value.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => entities[name]);
  };
  const token = /[ \t\r\n]*(<(?:dict|array)\/?>|<\/(?:dict|array)>|<(key|string|integer)>([^<]*)<\/\2>|<(?:string|true|false)\/>)/y;
  let at = 0;
  const next = () => {
    token.lastIndex = at;
    const found = token.exec(body);
    if (!found) invalid();
    at = token.lastIndex;
    return found;
  };
  const value = (node, depth = 0) => {
    if (depth > 16) invalid();
    const [, tag, type, raw] = node;
    if (type === 'string') return text(raw);
    if (type === 'integer' && /^(?:0|[1-9]\d*)$/.test(raw) && Number.isSafeInteger(Number(raw))) return Number(raw);
    if (tag === '<string/>') return '';
    if (tag === '<true/>' || tag === '<false/>') return tag === '<true/>';
    if (tag === '<dict/>') return Object.create(null);
    if (tag === '<array/>') return [];
    if (tag === '<dict>') {
      const dict = Object.create(null);
      for (let key = next(); key[1] !== '</dict>'; key = next()) {
        if (key[2] !== 'key') invalid();
        const name = text(key[3]);
        if (!name || Object.hasOwn(dict, name)) invalid();
        dict[name] = value(next(), depth + 1);
      }
      return dict;
    }
    if (tag === '<array>') {
      const array = [];
      for (let item = next(); item[1] !== '</array>'; item = next()) array.push(value(item, depth + 1));
      return array;
    }
    invalid();
  };
  const info = value(next());
  if (!info || Array.isArray(info) || typeof info !== 'object' || !/^[ \t\r\n]*$/.test(body.slice(at))) invalid();
  for (const [key, expected] of Object.entries({ CFBundleShortVersionString: version, CFBundleIdentifier: bundleId, CFBundleExecutable: 'OpenWar3' })) {
    if (info[key] !== expected) throw new Error(`Info.plist ${key} must be ${expected}`);
  }
  const platforms = info.CFBundleSupportedPlatforms;
  if (!Array.isArray(platforms) || platforms.length !== 1 || platforms[0] !== 'iPhoneOS') throw new Error('Info.plist is not an iPhoneOS app');
  if (info.MinimumOSVersion !== target && info.MinimumOSVersion !== `${target}.0`) throw new Error(`Info.plist MinimumOSVersion must be iOS ${target}`);
}

export async function verifyIpa(file, target = iosTarget) {
  // macOS and Windows ship bsdtar; Linux CI ships GNU tar, which cannot read ZIP.
  // Inspect members without extracting them to disk on every platform.
  const linux = process.platform === 'linux';
  const members = (linux ? output('unzip', ['-Z1', file]) : output('tar', ['-tf', file]))
    .toString().trimEnd().split(/\r?\n/);
  const read = name => linux ? output('unzip', ['-p', file, name]) : output('tar', ['-xOf', file, name]);
  checkContents(members, read(`${app}/dist/index.html`).toString());
  checkInfoPlist(read(`${app}/Info.plist`), target);
  checkKxxyContents(members, read);
  checkDeviceExecutable(read(`${app}/OpenWar3`), target);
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
  run('xcodebuild', [...xcode, '-derivedDataPath', join(temp, 'build'), '-configuration', 'Release', '-sdk', 'iphoneos', '-destination', 'generic/platform=iOS', 'ARCHS=arm64', 'ONLY_ACTIVE_ARCH=NO', 'CODE_SIGNING_ALLOWED=NO', 'CODE_SIGNING_REQUIRED=NO', `IPHONEOS_DEPLOYMENT_TARGET=${iosTarget}`, `MARKETING_VERSION=${version}`, `CURRENT_PROJECT_VERSION=${buildNumber}`, 'build']);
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
  // Fresh iOS 26 runtimes on the Intel runner spend several minutes in LaunchServices migration
  // (Actions #16). Let that migration finish rather than erasing its progress after two minutes.
  const boot = () => invoke('xcrun', ['simctl', 'bootstatus', id, '-b'], { stdio: 'inherit', timeout: 600000, killSignal: 'SIGKILL' });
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

function checkOutputPaths(file) {
  for (const path of [file, file + '.sha256']) {
    if (existsSync(path)) throw new Error(`Refusing to replace existing iOS output: ${basename(path)}`);
  }
}

export function saveIpa(candidate, file, sha) {
  checkOutputPaths(file);
  // The existence check gives an early error; exclusive creation also closes the overwrite race.
  copyFileSync(candidate, file, constants.COPYFILE_EXCL);
  writeFileSync(file + '.sha256', `${sha}  ${basename(file)}\n`, { flag: 'wx' });
}

async function packageDevice(temp) {
  const name = `OpenWar3-KXXY-${version}-ios${iosTarget}-kxxy-ui-unsigned.ipa`;
  const release = join(root, 'release'), destination = join(release, name);
  checkOutputPaths(destination);
  const built = join(temp, 'build/Build/Products/Release-iphoneos/OpenWar3.app');
  const stage = join(temp, 'Payload');
  mkdirSync(stage);
  run('ditto', ['--norsrc', built, join(stage, 'OpenWar3.app')]);
  const plist = join(stage, 'OpenWar3.app', 'Info.plist');
  run('plutil', ['-convert', 'xml1', plist]);
  checkInfoPlist(readFileSync(plist));
  const candidate = join(temp, name);
  run('ditto', ['-c', '-k', '--norsrc', '--keepParent', stage, candidate]);
  const sha = await verifyIpa(candidate);
  mkdirSync(release, { recursive: true });
  saveIpa(candidate, destination, sha);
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
