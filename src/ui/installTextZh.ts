import { RECOMMENDED_INSTALL, SUPPORTED_BUILDS } from '../vfs/version';

// The iPhone launcher's language (tools/tests/ios-launcher-test.cjs keeps it honest).
//
// The engine says what happened to a folder, and what it is doing with one, in the desktop's own
// sentences (vfs/version.ts; the `onProgress` lines in vfs/loader.ts, mpqEra.ts and casc.ts). Those
// stay the one source of what happened: this recognises exactly them and says the same in Chinese.
// Anything it does not recognise is handed back unchanged, so a sentence the engine learns later
// is shown in English rather than hidden — and the test, which runs every sentence the engine can
// produce through here, names it.

/** `SUPPORTED_BUILDS` as a Chinese list: "1.17 to 1.27b, 1.28.5, …, 1.30.4 and 1.31.1" → "1.17 至 1.27b、1.28.5、…、1.30.4 和 1.31.1". */
const builds = (): string => {
  const [from, rest = ''] = SUPPORTED_BUILDS.split(' to ');
  const list = rest.split(/, | and /);
  return [from, ...list.slice(0, -1)].join('、') + (list.length > 1 ? ` 和 ${list[list.length - 1]}` : '');
};

const ZH_TAIL = `支持的版本：${builds()}。建议使用 Warcraft III 1.29（战网提供的“Warcraft III (Legacy)”安装）。`;
// What may follow the sentence, and is said again by ZH_TAIL: which builds play, and what to bring.
// The engine writes it three ways — both halves after a wrong version or a changed MPQ folder; the
// recommendation alone after a folder with no game data; "— use" after Reign of Chaos alone — or
// not at all (vfs/version.ts).
const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const EN_TAIL = new RegExp(`(?: Supported versions: ${literal(SUPPORTED_BUILDS)}\\.)?(?:(?: We recommend | — use )${literal(RECOMMENDED_INSTALL)}\\.)?$`);

// [the engine's sentence, what the launcher says]. The captures are what differ per folder. The
// sentence is matched alone: localizeInstallVerdict takes the tail off first.
const SENTENCES: ReadonlyArray<readonly [RegExp, (...parts: string[]) => string]> = [
  [/^That folder is Warcraft III (.+?), which OpenWar3 does not support( \(Reforged keeps its files differently\))?\.$/,
    (version, reforged) => `此目录是 Warcraft III ${version}${reforged ? '（重制版的文件存放方式不同）' : ''}，OpenWar3 不支持。`],
  [/^That folder does not say which Warcraft III it is\.$/,
    () => '此目录没有说明自己是哪个版本的 Warcraft III。'],
  [/^That folder is (a Warcraft III [\d.]+|an older Warcraft III) build OpenWar3 does not support, or its game files have been changed\.$/,
    era => `此目录是 OpenWar3 不支持的 ${era.replace(/^a /, '').replace(/^an older /, '较旧的 ')} 版本，或其游戏文件已被修改。`],
  [/^That folder is Reign of Chaos without The Frozen Throne\. OpenWar3 plays both out of a Frozen Throne install$/,
    () => '此目录只有混乱之治，没有冰封王座；OpenWar3 的两个版本都从冰封王座的安装目录读取。'],
  [/^That folder has no Warcraft III game data in it\. Select the Warcraft III folder itself — the one with Warcraft III\.exe in it\.$/,
    () => '此目录里没有 Warcraft III 的游戏数据。请选择 Warcraft III 目录本身，也就是有 Warcraft III.exe 的那一层。'],
];

/** The engine's refusal in Chinese, or the text as it came. */
export function localizeInstallVerdict(message: string): string {
  const sentence = message.slice(0, EN_TAIL.exec(message)!.index);
  for (const [pattern, say] of SENTENCES) {
    const match = pattern.exec(sentence);
    if (match) return say(...match.slice(1)) + ZH_TAIL;
  }
  return message;
}

// The stages a mount reports, in the order a player meets them (MPQ-era first, then a store).
const STAGES: ReadonlyArray<readonly [RegExp, (...parts: string[]) => string]> = [
  [/^Mounting (.+)…$/, archive => `正在挂载 ${archive}…`],
  [/^Reading the content index…$/, () => '正在读取内容索引…'],
  [/^Loading game data…(?: (\d+)%)?$/, percent => `正在加载游戏数据…${percent ? ` ${percent}%` : ''}`],
  [/^Bringing the game data up to date…$/, () => '正在把游戏数据更新到当前版本…'],
  [/^Preparing icons…$/, () => '正在准备图标…'],
];

/** A mount's stage line in Chinese, or the line as it came. */
export function localizeLoadStage(message: string): string {
  for (const [pattern, say] of STAGES) {
    const match = pattern.exec(message);
    if (match) return say(...match.slice(1));
  }
  return message;
}

// What the iPhone shell and the install door hand the page as a failure (GameBridge.swift's reply
// and picker errors, assets/nativeInstall.ts, and the range readers under assets/). They are the
// shell's own diagnostics in English; here each is said in Chinese with nothing of the detail
// lost. tools/tests/ios-launcher-test.cjs reads every one of them out of its source and asks for it.
const SHELL: ReadonlyArray<readonly [RegExp, (...parts: string[]) => string]> = [
  [/^A folder selection is already in progress\.$/, () => '已有一次目录选择正在进行，请先完成或取消它。'],
  [/^Close the current panel, then choose the folder again\.$/, () => '请先关闭当前面板，再重新选择目录。'],
  [/^Checking this folder took too long\. Keep the game files under On My iPhone > OpenWar3, then choose the local folder\.$/,
    () => '检查这个目录超时。请确认游戏文件放在「我的 iPhone → War3重返战场」下，再重新选择本机目录。'],
  [/^Checking this folder took too long\. Copy the complete game folder to On My iPhone, then try again\.$/,
    () => '检查这个目录超时。请把完整的游戏目录复制到「我的 iPhone」后再试。'],
  [/^Choose one Warcraft III folder, not an individual file\.$/, () => '请选择 Warcraft III 的目录，而不是单个文件。'],
  [/^Could not read this folder: (.+)$/, detail => `无法读取这个目录：${detail}`],
  [/^OpenWar3's local folder is unavailable\.$/, () => 'OpenWar3 的本机目录现在不可用。'],
  [/^Not one of the about page's project links\.$/, () => '只能打开「关于」页列出的项目地址。'],
  [/^No layout was given\.$/, () => '没有可保存的布局内容。'],
  // Said to a message that is not the game document's, which is no player's doing: opening again clears it.
  [/^(?:Not the game document|Not a game operation|Unknown game operation)\.$/, () => '游戏页面暂时无法使用这个功能，请重新打开应用。'],
  [/^The install could not be read \((.+)\)\.$/, status => `无法读取游戏目录（${status}）。`],
  [/^Missing archive sizes in the iPhone install manifest\.$/, () => '资源清单缺少归档大小，无法读取。'],
  [/^Load failed$/, () => '读取失败（Load failed），请重试。'],
  // The range readers: "<file>: <what went wrong>" (assets/iosInstall.ts, rangedInstall.ts, remoteInstall.ts).
  [/^(\S+) \[(\d+),(\d+)\): (\d+)$/, (file, from, to, status) => `读取 ${file} 第 ${from}–${to} 字节失败（HTTP ${status}）`],
  [/^(\S+): (\d{3}) (.+)$/, (file, status, reason) => `读取 ${file} 失败（HTTP ${status} ${reason}）`],
  [/^(\S+): invalid archive byte range \[(\d+),(\d+)\) of (\d+)$/, (file, from, to, size) => `读取 ${file} 失败：请求的字节范围 ${from}–${to} 超出文件大小 ${size}`],
  [/^(\S+): range read failed \((\d+)\)$/, (file, status) => `读取 ${file} 失败：分段读取失败（HTTP ${status}）`],
  [/^(\S+): (.+)$/, (file, tail) => READ_TAIL[tail] ? `读取 ${file} 失败：${READ_TAIL[tail]}` : `${file}: ${tail}`],
];
const READ_TAIL: Readonly<Record<string, string>> = {
  'invalid archive size': '归档大小无效',
  'invalid binary range response': '读到的内容无效',
  'synchronous range read failed': '同步读取失败',
  'truncated read': '读取不完整',
  'use the MPQ range reader': '内部读取方式有误',
  'invalid data file size': '数据文件大小无效',
  'missing query range support': '本机服务不支持分段读取',
  'missing range response body': '读取没有返回内容',
  'oversized range response': '返回的内容多于请求的范围',
  'truncated range response': '读取不完整',
};

/** A failure the shell or the install door reported, in Chinese, or the text as it came. */
export function localizeShellError(message: string): string {
  for (const [pattern, say] of SHELL) {
    const match = pattern.exec(message);
    if (match) return say(...match.slice(1));
  }
  return message;
}
