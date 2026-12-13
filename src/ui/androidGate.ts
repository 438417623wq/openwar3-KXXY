import { ANDROID_INSTALL_BASE } from '../assets/androidInstall';
import { loadNativeInstall } from '../assets/nativeInstall';
import { loadProfile } from '../vfs/loader';
import { DEFAULT_PROFILE } from '../vfs/profiles';
import type { GateLoad, LoadGate } from './gate';

export function mountAndroidGate(root: HTMLElement, loaded: (r: GateLoad) => void): LoadGate {
  const gate = document.createElement('div');
  gate.className = 'android-load';
  const title = document.createElement('h1'); title.textContent = '准备进入战场';
  const status = document.createElement('p'); status.setAttribute('role', 'status');
  const bar = document.createElement('progress');
  const back = document.createElement('a'); back.href = '/launcher/index.html'; back.textContent = '返回资源管理';
  const host = (window as Window & { AndroidHost?: { returnToLauncher(): void } }).AndroidHost;
  if (host?.returnToLauncher) back.onclick = e => { e.preventDefault(); host.returnToLauncher(); };
  gate.append(title, status, bar, back); root.append(gate);
  let disposed = false;
  void loadNativeInstall(ANDROID_INSTALL_BASE).then(install => loadProfile(install, DEFAULT_PROFILE, (message, fraction) => {
    status.textContent = message;
    if (fraction !== undefined) { bar.max = 1; bar.value = fraction; }
    else bar.removeAttribute('value');
  })).then(result => { if (!disposed) loaded(result); }).catch(err => {
    console.error('[android-install]', err); status.textContent = String(err instanceof Error ? err.message : err); bar.hidden = true;
  });
  return { dispose() { disposed = true; gate.remove(); } };
}
