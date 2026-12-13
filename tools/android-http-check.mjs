import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
const dir = 'build/android-http-check';
mkdirSync(dir, { recursive: true });
const run = (name, args) => {
  const exe = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', name + (process.platform === 'win32' ? '.exe' : '')) : name;
  const result = spawnSync(exe, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status) process.exit(result.status);
};
run('javac', ['-encoding', 'UTF-8', '-d', dir, 'android/app/src/main/java/dev/openwar3/android/LoopbackServer.java', 'tools/androidLoopbackCheck.java']);
run('java', ['-cp', dir, 'androidLoopbackCheck']);
