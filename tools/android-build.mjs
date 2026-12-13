#!/usr/bin/env node
// KXXY's original android:build entry point. It must never populate a second assets/web tree
// alongside Capacitor's assets/public. Use precisely the same sync and Gradle path as a release.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
execFileSync(process.execPath, [fileURLToPath(new URL('./release-android.mjs', import.meta.url)), '--debug', ...process.argv.slice(2)], { stdio: 'inherit' });
