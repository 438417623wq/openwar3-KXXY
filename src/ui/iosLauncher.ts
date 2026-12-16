import launcherHtml from '../../public/launcher/index.html?raw';
import launcherCss from '../../public/launcher/launcher.css?raw';
import { clearNativeMaps, hasMpqInstallPicker, loadNativeInstall, openProjectLink, pickNativeInstall, pickLocalNativeInstall, pickNativeMpqInstall, readNativeManifest, rememberedInstall } from '../assets/nativeInstall';
import { cacheArchives, cachedArchives, canCacheArchives, iosPickedArchives } from '../assets/iosFilePick';
import type { PickedInstall } from '../assets/opfs';
import { primeAudio } from '../audio/session';
import type { InstallManifest } from '../assets/remoteInstall';
import { loadProfile } from '../vfs/loader';
import { DEFAULT_PROFILE } from '../vfs/profiles';
import { refusedFolderMessage, UnsupportedBuildError, wrongVersionMessage } from '../vfs/version';
import { localizeInstallVerdict, localizeLoadStage, localizeShellError } from './installTextZh';
import type { GateLoad, LoadGate } from './gate';

declare const __OW3_VERSION__: string;

/** The APK's stylesheet is written for a page of its own. Worn inside the game page it is scoped
 * to the launcher, so its bare `header`/`main`/`button` rules cannot reach the HUD. `body` is
 * rewritten at selector positions only (`body{`, `html,body{`, `body,` — a rule may start a line),
 * never inside a value. */
export const scopeLauncherCss = (css: string): string =>
  css.replace(/(^|[{},])html,body(?=[{,])/gm, '$1:scope').replace(/(^|[{},])body(?=[{,])/gm, '$1:scope');

/** Why the folder the shell remembered cannot be played, when it cannot. `path` is a label the
 * shell kept; `present`/`valid` are what it found on disk this launch (InstallStore.remembered). */
export const rememberedFolderMessage = (folder: { path: string | null; valid: boolean; present?: boolean; version?: string | null }): string => {
  if (folder.valid) return '';
  if (!folder.path) return '尚未选择游戏资源目录。';
  if (folder.present === false) return '上次的游戏目录找不到了（已移动、删除或未连接），请重新选择。';
  const why = folder.version ? localizeInstallVerdict(wrongVersionMessage(folder.version)) : '';
  return '记住的游戏目录现在用不了。' + (why || '请重新选择资源目录。');
};

/** The about page's project links: the APK's five (launcher.js), in its order. The shell opens
 * these addresses and no others (ios/OpenWar3/GameBridge.swift `ProjectLinks`); tools/ios-launcher-test.cjs
 * holds the two lists together. The first is this app's corresponding source (AGPL-3.0 §13). */
export const PROJECT_LINKS: ReadonlyArray<readonly [label: string, url: string]> = [
  ['我的项目 · OpenWar3 KXXY', 'https://github.com/438417623wq/openwar3-KXXY'],
  ['上游引擎 · OpenWar3', 'https://github.com/elevchyt/openwar3'],
  ['操控源码 · KXXY', 'https://github.com/438417623wq/W3AndroidEngine-KXXY-CN'],
  ['操控项目上游 · W3AndroidEngine', 'https://github.com/nikoltu/W3AndroidEngine'],
  ['MOBA 操控来源 · Warsmash-Mobile-MOBA', 'https://github.com/Veigar890/Warsmash-Mobile-MOBA'],
];

/** The licence texts shipped in the app (public/licenses/, copied to the same paths). */
const LICENSES: ReadonlyArray<readonly [title: string, file: string]> = [
  ['KXXY 操控及 iOS 移植 · AGPL-3.0', 'licenses/KXXY-AGPL-3.0.txt'],
  ['OpenWar3 引擎 · MIT', 'licenses/OpenWar3-MIT.txt'],
];

/** APK launcher artwork/layout is our fork's original CSS/SVG (2026-12-08), driven here the way
 * launcher.js drives it on Android. Keep the native bridge asynchronous and on the trusted root
 * document. */
export function mountIOSLauncher(root: HTMLElement, loaded: (load: GateLoad) => void): LoadGate {
  const gate = document.createElement('div');
  gate.className = 'ios-kxxy-launcher';
  const parsed = new DOMParser().parseFromString(launcherHtml, 'text/html');
  // launcher.js is the Android page's own script (AndroidHost.*); the iPhone answers the same
  // buttons from here, so the script is dropped rather than shipped dead in the app.
  parsed.querySelectorAll('script').forEach(script => script.remove());
  gate.innerHTML = parsed.body.innerHTML;
  const style = document.createElement('style');
  // #ui passes clicks through to the world. The launcher, like the ordinary load gate, must take them back.
  style.textContent = `@scope (.ios-kxxy-launcher) {\n${scopeLauncherCss(launcherCss)}\n}\n.ios-kxxy-launcher{position:fixed;inset:0;z-index:1000;pointer-events:auto;overflow:hidden;color:#e7dbb7;background:#040b15;font-family:system-ui,sans-serif}.ios-kxxy-launcher [hidden]{display:none!important}.ios-kxxy-launcher a{-webkit-touch-callout:none}.ios-kxxy-launcher .entry.license{white-space:pre-wrap;font:11px/1.5 ui-monospace,Menlo,monospace;max-height:46vh;overflow:auto}`;
  gate.prepend(style); root.append(gate);
  const $ = <T extends HTMLElement = HTMLElement>(id: string): T => gate.querySelector<T>('#' + id)!;
  gate.querySelector('.tiny')!.textContent = 'iOS · KXXY EDITION';
  $('version').textContent = __OW3_VERSION__;
  $('browser').textContent = '打开本机资源目录';
  const fallback = $('stop-browser');
  fallback.hidden = false;
  fallback.textContent = '目录打不开？直接多选 MPQ 文件';
  fallback.setAttribute('style', 'width:100%;min-height:32px;font-size:12px');
  const compact = document.createElement('style');
  compact.textContent = `@media(orientation:landscape){.ios-kxxy-launcher main{max-height:86vh;overflow-y:auto;top:53%;transform:translateY(-50%)}.ios-kxxy-launcher footer{pointer-events:none}.ios-kxxy-launcher footer>span:last-child{display:none}}`;
  gate.append(compact);
  $('import-extra').textContent = '添加地图 / 战役';
  let disposed = false, busy = false, manifest: InstallManifest | null = null, folder = '';
  let direct: PickedInstall | null = null, imported = false, revision = 0;
  const extras = new Map<string, File>();
  const input = document.createElement('input');
  input.type = 'file'; input.multiple = true; input.hidden = true;
  gate.append(input);
  const status = (text: string, error = false): void => { if (disposed) return; $('status').textContent = text; $('status').classList.toggle('error', error); };
  // The shell and the engine say what went wrong in their own words; the launcher says it in Chinese.
  const failed = (error: unknown): string => localizeShellError(error instanceof Error ? error.message : String(error));
  // Android launcher.js renderMode previews a tab. Only a successful switch changes the active source.
  // Build 22 remembers one folder grant. WebKit's private file store holds the independent MPQ copy.
  type Mode = 'mount' | 'copy';
  const preference = 'ow3.ios.resourceMode';
  let selected: Mode = 'mount', hasFolder = false, hasCopy = false;
  const remember = (mode: Mode): void => {
    selected = mode;
    try { localStorage.setItem(preference, mode); } catch { /* keep this session */ }
  };
  const active = (): Mode | null => !manifest ? null : direct || imported ? 'copy' : 'mount';
  const paint = (): void => {
    if (disposed) return;
    const mount = selected === 'mount', mode = active(), ready = mode === selected;
    const label = mode === 'mount' ? '直接挂载' : direct && !imported ? '临时文件' : '本地副本';
    for (const id of ['mount', 'copy']) {
      const tab = $('mode-' + id);
      tab.classList.toggle('active', id === selected);
      tab.setAttribute('aria-selected', String(id === selected));
    }
    $('mode-hint').textContent = mount ? '原地读取游戏目录，添加地图后点刷新' : '多选经典 MPQ 文件，复制到应用私有存储';
    $('badge').textContent = mode ? '经典资源已就绪 · ' + label : '等待选择游戏资源';
    $('badge').classList.toggle('ready', !!manifest);
    $('mods-sub').textContent = mode ? '经典版 · ' + label : '未就绪';
    $('footer-mode').textContent = mode ? '当前：' + label : '预设：' + (mount ? '直接挂载' : '复制导入');
    $('primary').firstChild!.textContent = busy ? '正在加载 ' : ready ? '开始游戏 '
      : mount ? hasFolder ? '切换到挂载目录 ' : '选择目录挂载 '
      : hasCopy ? '切换到本地副本 ' : '选择 MPQ 导入 ';
    $('replace').textContent = mount ? '选择资源目录' : '重新复制导入';
    $('browser').hidden = !mount;
    fallback.hidden = !mount;
    for (const id of ['primary', 'replace', 'browser', 'refresh', 'stop-browser', 'mode-mount', 'mode-copy', 'import-extra']) $(id).toggleAttribute('disabled', busy);
    $('progress').hidden = !busy;
    $('browser-hint').textContent = !ready && !mount ? '至少选择 War3.mpq 和 War3x.mpq'
      : !ready && hasFolder ? '可以切回上次授权的游戏目录'
      : direct && !imported ? '本次使用所选文件，重启后需要重新选择'
      : !manifest ? '把游戏目录放进「文件 → 我的 iPhone → War3重返战场」，即可选择'
      : imported ? 'MPQ 已保存在本机，重启后自动读取' : '目录直接挂载读取，无需复制';
  };
  // Ignore stale startup and resume scans after a new selection.
  const current = (id: number): boolean => !disposed && revision === id;
  // Only bound the page's wait. Files can still deliver a late answer, which must
  // never replace the next selection or let an older startup refresh repaint it.
  const bounded = async <T>(work: Promise<T>, ms: number, message: string): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([work, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      })]);
    } finally { clearTimeout(timer); }
  };
  const preview = (next: InstallManifest): void => {
    manifest = next; hasFolder = !imported; remember(imported ? 'copy' : 'mount'); paint(); status('');
    if ($<HTMLDialogElement>('dialog').open && (panel === 'maps' || panel === 'campaigns')) {
      const scroll = $('dialog-content').scrollTop;
      show(panel); $('dialog-content').scrollTop = scroll;
    }
  };
  const useFiles = (install: PickedInstall, saved: boolean): void => {
    if (saved) { hasCopy = true; remember('copy'); } else selected = 'copy';
    if (!direct || !saved || !imported) extras.clear();
    direct = install; imported = saved;
    folder = saved ? '已保存在本机的 MPQ 文件' : '本次选择的 MPQ 文件';
    manifest = { archives: [...install.files.keys()], maps: [], casc: null, customKeys: null };
    paint(); status('资源已就绪。可在模组管理中添加地图或战役。');
  };
  const refresh = async (requested?: Mode): Promise<void> => {
    if (direct && !imported && !requested) { status('本次使用临时文件，重启后恢复上次保存的资源。'); return; }
    const id = ++revision;
    status('正在读取资源目录…');
    try {
      const saved = canCacheArchives() ? await cachedArchives().catch(() => null) : null;
      if (!current(id)) return;
      hasCopy = !!saved;
      let preferMount = requested === 'mount';
      if (!requested) {
        try { preferMount = localStorage.getItem(preference) === 'mount'; } catch { /* Build 22 prefers saved MPQ */ }
      }
      if (saved && !preferMount) {
        useFiles(saved, true);
        // A slow external bookmark must not delay the independent copy.
        void rememberedInstall().then(previous => {
          if (current(id)) { hasFolder = previous.valid && !previous.imported; paint(); }
        }).catch(() => {});
        return;
      }
      if (requested === 'copy') { paint(); status('本地副本无法读取，请重新复制导入。', true); return; }
      const remembered = await bounded(rememberedInstall(), 30000, '上次的目录没有响应，请重新选择或直接多选 MPQ 文件。');
      if (!current(id)) return;
      hasFolder = remembered.valid && !remembered.imported;
      const note = rememberedFolderMessage(remembered);
      if (note && saved) { useFiles(saved, true); status(note, true); return; }
      if (note) { folder = remembered.path ?? ''; manifest = null; paint(); status(note, !!remembered.path); return; }
      // Read the directory first. A failed switch must leave the active MPQ usable.
      const next = await readNativeManifest('/_ow3install');
      if (!current(id)) return;
      if (direct) extras.clear();
      direct = null; folder = remembered.path ?? ''; imported = !!remembered.imported;
      preview(next);
    } catch (error) {
      if (!current(id)) return;
      hasFolder = false;
      if (!direct) manifest = null;
      else selected = 'copy';
      paint(); status('读取资源状态失败：' + failed(error), true);
    }
  };
  const choose = async (mode: 'local' | 'system' | 'mpq'): Promise<void> => {
    if (busy || disposed) return;
    const id = ++revision, archives = mode === 'mpq';
    busy = true; paint(); status(archives ? '请一次选中全部 MPQ 文件，所选资源将复制到本机。' : '请选择游戏资源目录…');
    try {
      // The native import owns its cancellation and timeout after Files finishes copying.
      // A page timer must not unlock a second pick halfway through a large import.
      const result = archives ? await pickNativeMpqInstall()
        : await bounded(mode === 'local' ? pickLocalNativeInstall() : pickNativeInstall(), 120000,
          '未收到目录选择结果。请关闭选择器后刷新，或直接多选 MPQ 文件。');
      if (!current(id)) return;
      if (!result) status(archives ? '未选择文件，可以重新选择。' : '未选择游戏目录，可以重新选择。');
      // Why it was refused is the engine's own sentence (vfs/version.ts: which build, what it
      // recommends), said in Chinese; the words are the desktop door's.
      else if (result.refused) status('该目录无法使用：' + localizeInstallVerdict(refusedFolderMessage(result.refused)), true);
      else {
        // InstallStore.prepareSelection already committed this directory. installPath()
        // would drop its live grant and synchronously resolve the bookmark all over again.
        hasFolder = false;
        folder = result.path ?? ''; imported = !!result.imported; direct = null; manifest = null; extras.clear();
        status('正在读取地图和战役清单…');
        const next = await readNativeManifest('/_ow3install');
        if (current(id)) { preview(next); status('资源已就绪，点击开始游戏。'); }
      }
    } catch (error) { status((archives ? '无法导入 MPQ：' : '无法打开游戏目录：') + failed(error), true); }
    finally { busy = false; paint(); }
  };
  const start = async (): Promise<void> => {
    if (busy || disposed) return;
    if (!manifest) return choose('local');
    ++revision;
    // Still inside the tap: the page's AudioContext is made here and not after the archives have
    // loaded, past the gesture WebKit accepts (audio/session.ts).
    primeAudio();
    busy = true; paint(); status('准备进入战场…');
    try {
      const install = direct ?? await loadNativeInstall(undefined, folder);
      if (direct) clearNativeMaps();
      for (const [path, file] of extras) install.files.set(path, file);
      // The gate can only have gone with the page (nobody returns to it once the game is up), but a
      // mount is seconds of work: none of it after the page is gone.
      if (disposed) return;
      const result = await loadProfile(install, DEFAULT_PROFILE, (message, fraction) => {
        if (disposed) return; status(localizeLoadStage(message));
        const bar = $<HTMLProgressElement>('progress');
        if (fraction === undefined) bar.removeAttribute('value'); else { bar.max = 1; bar.value = fraction; }
      });
      if (!disposed) loaded(result);
    } catch (error) {
      // A build the engine will not play says so in the engine's words; anything else is a read.
      // (The reason ends a sentence of its own or does not; one full stop either way.)
      const reason = failed(error), stop = /[\u3002]$/.test(reason) ? '' : '。';
      const why = error instanceof UnsupportedBuildError ? localizeInstallVerdict(error.message) : '无法加载资源：' + reason + stop + '请确认目录完整，或重新选择资源目录。';
      status(why, true);
    }
    finally { busy = false; paint(); }
  };
  const line = (text: string, small = ''): void => {
    const entry = document.createElement('div'); entry.className = 'entry'; entry.textContent = text;
    if (small) { const detail = document.createElement('small'); detail.textContent = small; entry.append(detail); }
    $('dialog-content').append(entry);
  };
  const TITLES: Readonly<Record<string, string>> = { mods: '模组管理', maps: '地图管理', campaigns: '战役管理', help: '手机操作说明', about: '关于 OpenWar3 · KXXY', licenses: '许可证' };
  const door = (text: string, open: () => void): void => {
    const button = document.createElement('button'); button.className = 'entry'; button.textContent = text;
    button.onclick = open; $('dialog-content').append(button);
  };
  /** One licence text, read out of the app's own files and shown in the dialog. */
  const view = async (title: string, file: string): Promise<void> => {
    $('dialog-title').textContent = title; $('import-extra').hidden = true;
    const body = document.createElement('pre'); body.className = 'entry license'; body.textContent = '正在读取…';
    $('dialog-content').replaceChildren(body);
    try {
      const response = await fetch('/' + file);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      body.textContent = await response.text();
    } catch (error) { body.textContent = '无法读取许可证：' + failed(error); }
  };
  let panel = '';
  const show = (kind: string): void => {
    panel = kind;
    $('dialog-content').replaceChildren();
    $('dialog-title').textContent = TITLES[kind] ?? '资源管理';
    $('import-extra').hidden = !['maps', 'campaigns'].includes(kind);
    if (kind === 'mods') {
      line('当前资源：经典 Warcraft III', imported && !direct && manifest ? '已保存在本机的 MPQ 文件' : folder || '尚未选择资源');
      door('地图管理', () => show('maps')); door('战役管理', () => show('campaigns'));
      // launcher.js's two notes; the second is the Android MPQ import's, so here it is the iPhone's rule.
      line('兼容经典地图与自定义战役。Windows DLL / EXE 插件和重制版高清模组不在此版本的支持范围内。');
      if (hasMpqInstallPicker()) {
        line('多选 MPQ 会保存本机副本。空间不足时也可以临时使用，重启后恢复上次保存的资源。');
        door('临时多选 MPQ（仅本次）', () => { $<HTMLDialogElement>('dialog').close(); pickFiles(true, true); });
      }
      if (active() === 'mount' && hasCopy) door('切换回已导入的 MPQ 副本', () => switchMode('copy'));
      if (active() === 'copy' && hasFolder) door('切换回已授权的挂载目录', () => switchMode('mount'));
      line('更换读取模式或基础资源请关闭此窗口，在主界面切换「直接挂载」或「复制导入」后操作。');
    } else if (kind === 'maps' || kind === 'campaigns') {
      const paths = [...(manifest?.maps ?? []), ...extras.keys()].filter(path => /\.w3n$/i.test(path) === (kind === 'campaigns'));
      line(kind === 'maps' ? '已导入的地图可在游戏「单人游戏 → 自定义游戏」选择。' : '原版战役位于游戏「单人游戏 → 战役」；自定义战役在下方管理。');
      if (kind === 'maps' && active() === 'copy') line('原目录新增的地图不会同步，请单独添加地图或切换回直接挂载。');
      if (!paths.length) line(manifest ? '尚未导入自定义文件。' : '请先准备经典版游戏资源。');
      for (const path of paths) line(path.split('\\').pop()!, path);
    } else if (kind === 'about') {
      line('OpenWar3 · KXXY iOS 版', '项目维护：438417623wq / KXXY');
      for (const [label, url] of PROJECT_LINKS) {
        const entry = document.createElement('a'); entry.className = 'entry project-link'; entry.href = url;
        const name = document.createElement('strong'); name.textContent = label;
        const address = document.createElement('small'); address.textContent = url; entry.append(name, address);
        // The shell cancels every navigation off the game page; it opens these addresses itself.
        entry.onclick = event => { event.preventDefault(); void openProjectLink(url).then(opened => { if (!opened) status('无法打开链接：' + url, true); }).catch(error => status('无法打开链接：' + failed(error), true)); };
        $('dialog-content').append(entry);
      }
      line('开源致谢', 'OpenWar3：MIT；KXXY 操控源码：AGPL-3.0。保留原作者及上游项目署名。游戏资源由玩家从自己的本地安装导入。');
      line('iOS 外壳与移植', '项目地址 github.com/438417623wq/openwar3-KXXY，版本 ' + __OW3_VERSION__ + '。应用不附带 Blizzard 游戏资源。');
      for (const [title, file] of LICENSES) door('查看许可证 · ' + title, () => void view(title, file));
    } else if (kind === 'licenses') {
      for (const [title, file] of LICENSES) door(title, () => void view(title, file));
    } else {
      // Adapt launcher.js to the six modes from KXXY 0.5.921. The folder picker and back button
      // are provided by the iPhone shell and the in-game panel respectively.
      line('悬浮球 / 模式', '点悬浮球，在「方案」中选择键鼠、触控、RTS、RPG、智能自动或 LOL。悬浮球可以拖动到屏幕另一侧。');
      line('自动 · 智能左右键', '点己方单位进行选择；选中可移动单位后点地面移动，选中工人后点树木或金矿采集。长按可强制查看。');
      line('RTS', '拖动平移镜头；按住后拖动框选；左右键按钮切换落点操作；Shift / Ctrl 配合数字键编队。');
      line('RPG / LOL', '左侧摇杆移动，技能可拖动瞄准。RPG 支持双背包，LOL 固定显示 QWER 和 GCFD 八个技能键。');
      line('镜头 / 选中', '点单位选中，双指拖动和平移缩放。英雄、工人和部队按钮快速选择；没有选中单位时战斗按钮不可用。');
      line('返回 / 菜单', '使用屏幕上的取消和菜单按钮。操作面板底部有「返回资源管理」，对局结束前请先保存。');
      line('资源读取模式', '直接挂载读取原目录。复制导入请一次选中同一版本的全部 MPQ。保存成功后可在两种模式间切换。');
      line('资源与地图', '用「文件」把 Warcraft III 游戏根目录放进「我的 iPhone → War3重返战场」，再用「打开本机资源目录」选择；或用「选择资源目录」从「文件」里选。目录直接挂载读取，无需复制。地图放进目录的 Maps，战役放进 Campaigns。');
      line('声音', '没有声音时检查媒体音量，然后点一下屏幕。来电或切到其他应用后再回来，会自动恢复。');
    }
    const dialog = $<HTMLDialogElement>('dialog'); if (!dialog.open) dialog.showModal();
  };
  // Leave accept unset. Files may not know the UTI of .mpq/.w3x and would grey them out.
  // An input cancellation (or no callback from Files) never locks the launcher.
  // The system file sheet may bring WKWebView to the foreground before it sends
  // change/cancel. A resume scan then would invalidate the selected files.
  let fileRequest: number | undefined;
  const pickFiles = (archives: boolean, temporary = false): void => {
    if (busy || disposed) return;
    const id = ++revision;
    fileRequest = id;
    input.value = '';
    input.onchange = async () => {
      fileRequest = undefined;
      if (!current(id) || !input.files?.length) return;
      const selected = Array.from(input.files);
      try {
        if (archives) {
          const install = iosPickedArchives(selected);
          if (!temporary && canCacheArchives()) {
            busy = true; paint(); status('正在保存 MPQ 到本机，请保持应用在前台…');
            const bar = $<HTMLProgressElement>('progress');
            bar.max = 1; bar.value = 0;
            try {
              const copy = await cacheArchives(install, part => { bar.value = part; }, () => current(id));
              if (current(id)) { extras.clear(); useFiles(copy, true); }
            } catch {
              if (current(id)) {
                useFiles(install, false);
                status('未能保存 MPQ，本次仍可进入游戏。请检查本机空间或使用完整目录。', true);
              }
            } finally { busy = false; paint(); }
          } else useFiles(install, false);
        } else {
          const paths = new Map<string, File>();
          for (const file of selected) {
            if (!file.size || !/^[^\\/:]+\.w3[mxn]$/i.test(file.name)) throw new Error('请选择有效的 .w3m、.w3x 地图或 .w3n 战役文件。');
            const path = (/\.w3n$/i.test(file.name) ? 'Campaigns\\' : 'Maps\\Download\\') + file.name;
            if ([...paths.keys(), ...extras.keys(), ...manifest?.maps ?? []].some(key => key.toLowerCase() === path.toLowerCase())) {
              throw new Error(`${file.name} 已存在，请重命名后添加。`);
            }
            paths.set(path, file);
          }
          for (const [path, file] of paths) extras.set(path, file);
          status(`本次已添加 ${paths.size} 个文件，重启后需重新添加。`);
        }
      } catch (error) { status(failed(error), true); }
      finally { input.value = ''; }
    };
    input.oncancel = () => { fileRequest = undefined; if (current(id)) status('未选择文件，可以重新选择。'); };
    status(archives ? '请一次选中根目录下的全部 MPQ 文件。' : '请选择地图或战役文件。');
    input.click();
  };
  const importCopy = (): void => {
    if (!canCacheArchives() && hasMpqInstallPicker()) void choose('mpq');
    else pickFiles(true);
  };
  const switchMode = (mode: Mode): void => {
    if (busy || disposed) return;
    if ($<HTMLDialogElement>('dialog').open) $<HTMLDialogElement>('dialog').close();
    selected = mode;
    if (mode === 'copy' && !hasCopy) return importCopy();
    if (mode === 'mount' && !hasFolder) { void choose('local'); return; }
    busy = true; paint();
    void refresh(mode).finally(() => { busy = false; paint(); });
  };
  for (const mode of ['mount', 'copy'] as const) {
    $('mode-' + mode).onclick = () => { if (!busy) { selected = mode; paint(); status(''); } };
  }
  fallback.onclick = importCopy;
  $('primary').onclick = () => { if (selected === active()) void start(); else switchMode(selected); };
  $('replace').onclick = () => { if (selected === 'copy') importCopy(); else void choose('system'); };
  $('browser').onclick = () => { void choose('local'); };
  $('refresh').onclick = () => { if (!busy) void refresh(); };
  $('help').onclick = () => show('help'); $('about').onclick = () => show('about');
  $('close').onclick = () => $<HTMLDialogElement>('dialog').close();
  $('import-extra').onclick = () => {
    $('dialog-content').replaceChildren();
    line('长期保留请用「文件」将地图放到游戏目录的 Maps、战役放到 Campaigns，再关闭此窗口点击刷新。');
    if (manifest) door('选择文件（仅本次游戏）', () => { $<HTMLDialogElement>('dialog').close(); pickFiles(false); });
  };
  gate.querySelectorAll<HTMLElement>('[data-panel]').forEach(button => button.onclick = () => show(button.dataset.panel!));
  const checking = (event: Event): void => {
    if (busy) status((event as CustomEvent).detail === 'importing' ? '正在保存 MPQ 到本机…' : '正在检查游戏目录…');
  };
  // Android MainActivity.onResume refreshes the APK launcher. In WKWebView the
  // same return from Files arrives via visibilitychange, including with a list open.
  const resume = (): void => {
    if (!document.hidden && !busy && !direct && manifest && fileRequest !== revision) void refresh();
  };
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('ow3-install-selection', checking);
  paint(); void refresh();
  return { dispose() {
    disposed = true;
    document.removeEventListener('visibilitychange', resume);
    window.removeEventListener('ow3-install-selection', checking);
    gate.remove();
  } };
}
