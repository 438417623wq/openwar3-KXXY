#!/usr/bin/env node
// Build only the KXXY APK. --debug is a separate Android application, never a release update.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const android = join(root, 'android');
const args = new Set(process.argv.slice(2));
const debug = args.has('--debug'), publish = args.has('--publish');
if ([...args].some(a => !['--debug', '--publish', '--offline'].includes(a))) throw new Error('Use --debug, --offline or --publish.');
if (debug && publish) throw new Error('A debug APK cannot be published.');
const repo = '438417623wq/openwar3-KXXY';
if (publish && process.env.GITHUB_REPOSITORY && process.env.GITHUB_REPOSITORY.toLowerCase() !== repo.toLowerCase()) {
  throw new Error(`This APK can only be published from ${repo}.`);
}
if (!debug && !existsSync(join(android, 'kxxy-keystore.properties')) && !process.env.KXXY_KEYSTORE_FILE) {
  throw new Error('No fork signing key: use android/kxxy-keystore.properties or KXXY_KEYSTORE_FILE / KXXY_KEYSTORE_PASSWORD / KXXY_KEY_ALIAS / KXXY_KEY_PASSWORD.');
}
const win = process.platform === 'win32';
const env = { ...process.env };
if (!env.ANDROID_HOME && !env.ANDROID_SDK_ROOT && !existsSync(join(android, 'local.properties'))) {
  env.ANDROID_HOME = win ? join(env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'Android', 'Sdk') :
    join(homedir(), ...(process.platform === 'darwin' ? ['Library', 'Android', 'sdk'] : ['Android', 'Sdk']));
}
// Use this Node for Vite and Capacitor's subprocesses too (e.g. a standalone Windows runtime).
env.PATH = dirname(process.execPath) + (win ? ';' : ':') + (env.PATH ?? env.Path ?? '');
function run(cmd, argv, cwd = root) { execFileSync(cmd, argv, { cwd, env, stdio: 'inherit' }); }
function node(script, ...argv) { run(process.execPath, [resolve(root, script), ...argv]); }
node('tools/tests/import-cycle-test.mjs');
node('node_modules/typescript/bin/tsc', '--noEmit');
node('node_modules/typescript/bin/tsc', '-p', 'tsconfig.node.json');
node('node_modules/vite/bin/vite.js', 'build');
node('node_modules/@capacitor/cli/bin/capacitor', 'sync', 'android');
const gradleArgs = [debug ? ':app:assembleDebug' : ':app:assembleRelease', '--console=plain', ...(args.has('--offline') ? ['--offline'] : [])];
// Windows cannot execFileSync() a .bat directly. No user strings cross cmd; the wrapper's cwd
// is passed separately, so an SDK or workspace under Program Files also works.
if (win) run(env.ComSpec || 'cmd.exe', ['/d', '/c', 'gradlew.bat', ...gradleArgs], android);
else run(join(android, 'gradlew'), gradleArgs, android);
const variant = debug ? 'debug' : 'release';
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const out = join(root, 'release', `OpenWar3-KXXY-${version}-android${debug ? '-debug' : ''}.apk`);
mkdirSync(dirname(out), { recursive: true });
copyFileSync(join(android, 'app', 'build', 'outputs', 'apk', variant, `app-${variant}.apk`), out);
console.log(`Built ${out}`);
if (publish) run('gh', ['release', 'upload', `v${version}`, out, '--repo', repo, '--clobber']);
