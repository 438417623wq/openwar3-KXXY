#!/usr/bin/env node
// An unsigned device build for the player's own signing tool. Never export a simulator .app.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const app = 'Payload/OpenWar3.app';
const project = join(root, 'ios', 'OpenWar3.xcodeproj');
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const iosTarget = '15.7'; // The iPhone 7 test device runs 15.7.8. Keep the Xcode project and both version stamps together.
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

function simulator() {
  const devices = JSON.parse(output('xcrun', ['simctl', 'list', 'devices', 'available', '--json'])).devices;
  for (const runtime of Object.keys(devices).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))) {
    if (!runtime.includes('.iOS-')) continue;
    const phones = devices[runtime].filter(d => d.isAvailable && d.name.startsWith('iPhone'));
    if (phones.length) return (phones.find(d => d.state === 'Booted') ?? phones[0]).udid;
  }
  throw new Error('No available iPhone Simulator runtime in Xcode');
}

async function build(test) {
  if (process.platform !== 'darwin') throw new Error('Building the iPhone binary needs macOS/Xcode. Use the iOS build workflow (docs/ios.md).');
  // iOS 15.7.8 has the Safari 15.x WebKit, not the WebKit in the build runner's simulator.
  // Forward Vite's target through the normal build (including typecheck and cycle checks).
  run('pnpm', ['run', 'build', '--target', 'safari15.6']);
  const temp = mkdtempSync(join(tmpdir(), 'openwar3-ios-'));
  try {
    const common = ['-project', project, '-scheme', 'OpenWar3', '-derivedDataPath', join(temp, 'build')];
    if (test) run('xcodebuild', [...common, '-configuration', 'Debug', '-destination', `id=${simulator()}`, '-parallel-testing-enabled', 'NO', 'test']);
    const buildNumber = process.env.GITHUB_RUN_NUMBER ?? '1';
    if (!/^\d+$/.test(buildNumber)) throw new Error('Invalid build number');
    run('xcodebuild', [...common, '-configuration', 'Release', '-sdk', 'iphoneos', '-destination', 'generic/platform=iOS', 'ARCHS=arm64', 'ONLY_ACTIVE_ARCH=NO', 'CODE_SIGNING_ALLOWED=NO', 'CODE_SIGNING_REQUIRED=NO', `MARKETING_VERSION=${version}`, `CURRENT_PROJECT_VERSION=${buildNumber}`, 'build']);
    const built = join(temp, 'build/Build/Products/Release-iphoneos/OpenWar3.app');
    const plist = join(built, 'Info.plist');
    if (output('plutil', ['-extract', 'CFBundleSupportedPlatforms.0', 'raw', '-o', '-', plist]).toString().trim() !== 'iPhoneOS') throw new Error('Not an iPhoneOS app');
    const stamped = output('plutil', ['-extract', 'MinimumOSVersion', 'raw', '-o', '-', plist]).toString().trim();
    if (stamped !== iosTarget && stamped !== `${iosTarget}.0`) throw new Error(`Info.plist requires iOS ${stamped}, expected ${iosTarget}`);
    const stage = join(temp, 'Payload');
    mkdirSync(stage);
    run('ditto', ['--norsrc', built, join(stage, 'OpenWar3.app')]);
    const name = `OpenWar3-KXXY-${version}-ios${iosTarget}-unsigned.ipa`;
    const candidate = join(temp, name);
    run('ditto', ['-c', '-k', '--norsrc', '--keepParent', stage, candidate]);
    const sha = await verifyIpa(candidate);
    const release = join(root, 'release');
    mkdirSync(release, { recursive: true });
    copyFileSync(candidate, join(release, name));
    writeFileSync(join(release, name + '.sha256'), `${sha}  ${name}\n`);
    console.log(`Verified unsigned iPhone device build: release/${name}\nSHA-256: ${sha}`);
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
    } else if (!args.length || (args.length === 1 && args[0] === '--test')) await build(!!args.length);
    else throw new Error('Use release-ios.mjs [--test] or --verify <file.ipa>');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
