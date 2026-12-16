'use strict';
// Layout reference: user's landscape launcher screenshot, 2026-12-08.
// Original CSS/SVG; no code or artwork from the reference Winlator repository.
const $ = id => document.getElementById(id);
let state = {}, current = '', shownMaps = '';
let selectedMode = 'saf', lastActiveKey = null;

function activeModeOf(s) {
  return s.ready ? (s.saf ? 'saf' : 'copy') : null;
}

function renderMode() {
  const isMount = selectedMode === 'saf';
  const active = activeModeOf(state);
  const switching = !!active && active !== selectedMode;
  $('mode-mount').classList.toggle('active', isMount);
  $('mode-copy').classList.toggle('active', !isMount);
  $('mode-mount').setAttribute('aria-selected', String(isMount));
  $('mode-copy').setAttribute('aria-selected', String(!isMount));
  $('mode-mount').disabled = $('mode-copy').disabled = !!state.busy || !!state.browserRunning;

  if (isMount) {
    $('mode-hint').textContent = state.canUseSaf && active !== 'saf'
      ? '检测到已授权目录，点击下方按钮可直接切回挂载'
      : '原地读取本地目录，不复制文件，原目录加图立即生效';
  } else {
    $('mode-hint').textContent = state.canUseManaged && active !== 'copy'
      ? '本机已有 MPQ 副本，点击下方按钮可直接切回副本'
      : '复制经典 MPQ 到应用私有存储，离线独立保存';
  }

  let primaryLabel;
  if (state.busy) primaryLabel = '正在处理 ';
  else if (switching) {
    if (isMount && state.canUseSaf) primaryLabel = '切换到挂载目录 ';
    else if (!isMount && state.canUseManaged) primaryLabel = '切换到本地副本 ';
    else primaryLabel = isMount ? '选择目录挂载 ' : '选择目录复制导入 ';
  } else if (state.ready) primaryLabel = '开始游戏 ';
  else primaryLabel = isMount ? '选择目录挂载 ' : '选择目录复制导入 ';
  $('primary').firstChild.textContent = primaryLabel;

  $('replace').textContent = isMount ? '更换挂载目录' : '重新复制导入';
  $('mods-sub').textContent = !state.ready ? '未就绪' : (state.saf ? '经典版 · 直挂' : '经典版 · 副本');
  $('footer-mode').textContent = state.ready
    ? (state.saf ? '当前：直接挂载目录（不占双份空间）' : '当前：应用内 MPQ 副本')
    : (isMount ? '预设：直接挂载目录' : '预设：复制导入到应用内');
}

function refresh() {
  try { state = JSON.parse(AndroidHost.state()); } catch { state = { error: '请从安卓应用打开此页面' }; }
  const active = activeModeOf(state);
  const activeKey = `${active ?? 'none'}:${state.folder ?? ''}`;
  if (lastActiveKey === null) {
    if (active) selectedMode = active;
    lastActiveKey = activeKey;
  } else if (activeKey !== lastActiveKey) {
    if (active) selectedMode = active;
    lastActiveKey = activeKey;
  }
  $('version').textContent = state.version || '';
  $('badge').textContent = state.ready ? (state.saf ? '经典资源已就绪 · 直接挂载' : '经典资源已就绪 · 本地副本') : '等待选择游戏资源';
  $('badge').classList.toggle('ready', !!state.ready);
  $('primary').disabled = !!state.busy || !!state.scanning;
  $('replace').disabled = $('import-extra').disabled = !!state.busy || !!state.browserRunning;
  $('browser').disabled = !!state.busy || !!state.scanning || !state.ready;
  $('stop-browser').hidden = !state.browserRunning;
  $('browser-hint').textContent = !state.ready ? '先准备游戏资源，即可选择浏览器游戏' : state.browserRunning ? '游戏期间请保持服务运行；存档按浏览器分别保存' : '选择喜欢的浏览器，继续使用当前资源';
  $('status').textContent = state.error || (state.busy ? state.progress : state.scanning ? '正在刷新地图列表…' : '');
  $('status').classList.toggle('error', !!state.error);
  $('progress').hidden = !state.busy;
  renderMode();
  if ($('dialog').open && ['maps', 'campaigns'].includes(current) && shownMaps !== JSON.stringify([state.ready, state.maps, state.mapMeta])) {
    const scroll = $('dialog-content').scrollTop;
    show(current);
    $('dialog-content').scrollTop = scroll;
  }
}

function line(text, small) {
  const div = document.createElement('div'); div.className = 'entry'; div.textContent = text;
  if (small) { const s = document.createElement('small'); s.textContent = small; div.append(s); }
  $('dialog-content').append(div);
}

function show(kind) {
  current = kind;
  $('dialog-content').replaceChildren();
  $('import-extra').hidden = !state.ready || !['maps','campaigns'].includes(kind);
  $('dialog-title').textContent = { maps:'地图管理', campaigns:'战役管理', mods:'模组管理', help:'手机操作说明', about:'关于 OpenWar3 · KXXY' }[kind];
  if (kind === 'maps' || kind === 'campaigns') {
    shownMaps = JSON.stringify([state.ready, state.maps, state.mapMeta]);
    const list = (state.maps || []).filter(p => p.toLowerCase().endsWith('.w3n') === (kind === 'campaigns'));
    line(kind === 'maps' ? '已导入的地图可在游戏「单人游戏 → 自定义游戏」选择。' : '原版战役位于游戏「单人游戏 → 战役」；自定义战役在下方管理。');
    if (kind === 'maps' && state.ready && !state.saf) line('当前读取应用内 MPQ 副本。', '向原来的游戏资源目录添加地图不会同步；请点「导入」选择新地图，或在主界面切换到「直接挂载」模式。');
    if (!list.length) line(state.ready ? '尚未导入自定义文件。' : '请先准备经典版游戏资源。');
    list.forEach(p => line(p.split('\\').pop(), p));
  } else if (kind === 'mods') {
    line('当前资源：经典 Warcraft III', state.ready ? (state.saf ? '直接挂载：' + state.folder : '应用内副本：' + (state.archives || []).join(' · ')) : '尚未选择资源');
    for (const [k, label] of [['maps','地图管理'], ['campaigns','战役管理']]) {
      const button = document.createElement('button'); button.className = 'entry'; button.textContent = label;
      button.onclick = () => show(k); $('dialog-content').append(button);
    }
    if (state.saf && state.canUseManaged) {
      const button = document.createElement('button'); button.className = 'entry'; button.textContent = '切换回已导入的 MPQ 副本';
      button.disabled = state.busy || state.browserRunning;
      button.onclick = () => { $('dialog').close(); AndroidHost.useManaged(); }; $('dialog-content').append(button);
    }
    if (!state.saf && state.canUseSaf) {
      const button = document.createElement('button'); button.className = 'entry'; button.textContent = '切换回已授权的挂载目录';
      if (state.safFolder) { const s = document.createElement('small'); s.textContent = state.safFolder; button.append(s); }
      button.disabled = state.busy || state.browserRunning;
      button.onclick = () => { $('dialog').close(); AndroidHost.useSaf(); }; $('dialog-content').append(button);
    }
    line('兼容经典地图与自定义战役。Windows DLL / EXE 插件和重制版高清模组不在此版本的支持范围内。');
    line('更换读取模式或基础资源请关闭此窗口，在主界面切换「直接挂载」或「复制导入」后操作。');
  } else if (kind === 'about') {
    line('OpenWar3 · KXXY 安卓版', '项目维护：438417623wq / KXXY');
    for (const [label, url] of [
      ['我的项目 · OpenWar3 KXXY', 'https://github.com/438417623wq/openwar3-KXXY'],
      ['上游引擎 · OpenWar3', 'https://github.com/elevchyt/openwar3'],
      ['操控源码 · KXXY', 'https://github.com/438417623wq/W3AndroidEngine-KXXY-CN'],
      ['操控项目上游 · W3AndroidEngine', 'https://github.com/nikoltu/W3AndroidEngine'],
      ['MOBA 操控来源 · Warsmash-Mobile-MOBA', 'https://github.com/Veigar890/Warsmash-Mobile-MOBA']
    ]) {
      const entry = document.createElement('a'); entry.className = 'entry project-link'; entry.href = url;
      const name = document.createElement('strong'); name.textContent = label;
      const address = document.createElement('small'); address.textContent = url; entry.append(name, address);
      entry.onclick = event => { event.preventDefault(); AndroidHost.openProjectLink(url); };
      $('dialog-content').append(entry);
    }
    line('开源致谢', 'OpenWar3：MIT；KXXY 操控源码：AGPL-3.0。保留原作者及上游项目署名。游戏资源由玩家从自己的本地安装导入。');
  } else {
    line('资源读取模式', '主界面支持两种模式：「直接挂载（推荐）」原地授权读取本地 Warcraft III 目录（支持 MPQ 与 1.30.1/1.30.4/1.31.1 CASC），不复制文件且原目录加图立即生效；「复制导入」将经典 MPQ 复制到应用私有存储作为离线副本。两种模式互不删除，可随时切换。');
    line('浏览器游戏', '首页点「使用浏览器打开」选择浏览器。浏览器中的「操控」菜单可切换模式和全屏；游戏期间请保持应用的本机资源服务运行。不同浏览器与应用内的设置、档案分别保存。返回应用可停止服务。');
    line('悬浮球 / 模式', '点悬浮球，在「方案」中选择键鼠、触控、RTS、MOBA、RPG 或自动。悬浮球可以拖动到屏幕另一侧。');
    line('自动 · 智能左右键', '点己方单位进行选择；选中可移动单位后点地面移动，选中工人后点树木或金矿采集。长按可强制查看。');
    line('RTS', '拖动平移镜头；按住后拖动框选；左右键按钮切换落点操作；Shift / Ctrl 配合数字键编队。');
    line('MOBA / RPG', '左侧摇杆移动选中的单位；技能点按后选择目标，或拖动瞄准后松手。拖到顶部取消。停止与守住独立，丢弃按钮配合物品栏和地面使用。');
    line('镜头 / 选中', '点单位选中，双指拖动和平移缩放。英雄、工人和部队按钮快速选择；没有选中单位时战斗按钮不可用。');
    line('返回 / 菜单', '使用屏幕上的取消和菜单按钮。手机返回键可回资源管理，对局结束前请先保存。');
  }
  if (!$('dialog').open) $('dialog').showModal();
}

document.querySelectorAll('[data-panel]').forEach(b => b.onclick = () => show(b.dataset.panel));
$('mode-mount').onclick = () => { if (!state.busy && !state.browserRunning) { selectedMode = 'saf'; renderMode(); } };
$('mode-copy').onclick = () => { if (!state.busy && !state.browserRunning) { selectedMode = 'copy'; renderMode(); } };
$('primary').onclick = () => {
  if (state.busy || state.scanning) return;
  const active = activeModeOf(state);
  if (state.ready && active === selectedMode) return AndroidHost.startGame();
  if (selectedMode === 'saf') {
    if (state.canUseSaf) return AndroidHost.useSaf();
    return AndroidHost.pickFolderMode('saf');
  }
  if (state.canUseManaged) return AndroidHost.useManaged();
  return AndroidHost.pickFolderMode('copy');
};
$('replace').onclick = () => AndroidHost.pickFolderMode(selectedMode);
$('browser').onclick = () => AndroidHost.openBrowser();
$('stop-browser').onclick = () => AndroidHost.stopBrowser();
$('refresh').onclick = () => { AndroidHost.refresh(); setTimeout(refresh, 350); };
$('help').onclick = () => show('help');
$('about').onclick = () => show('about');
$('close').onclick = () => $('dialog').close();
$('import-extra').onclick = () => { $('dialog').close(); AndroidHost.importMaps(); };
refresh(); setInterval(refresh, 1000);
