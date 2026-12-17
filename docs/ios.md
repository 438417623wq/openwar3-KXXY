# KXXY 界面版 iPhone iOS 18+ 构建

本指南对应独立维护的 `ios18` 分支，最低系统为 iOS 18.0。CI 构建的未签名 arm64 真机包命名为 `OpenWar3-KXXY-<版本>-ios18.0-kxxy-ui-unsigned.ipa`，同目录 `.sha256` 用于核对 IPA。安装前需自行签名，升级请保留原签名身份和应用标识 `dev.openwar3.kxxy.ios`。

工作区原有的 Build 23 包最低要求 iOS 26.0，不能用于 iOS 18；请只用 `ios18` 分支构建的 IPA 验证本版本。该分支沿用 KXXY 启动器、控件和原生 WebKit 壳；实际最低系统兼容性以 Xcode 16.4/iOS 18.5 模拟器及签名后的真机测试为准。

## 安装和资源

在 Actions 的 **KXXY interface iOS 18 and 27 unsigned build** 下载该次产物。`OpenWar3-KXXY-ios18.0-kxxy-ui-unsigned` 只在 iOS 18 模拟器测试成功后上传；`ahead-of-simulator` 是先保留的真机编译与包体校验产物，不代表模拟器测试通过。iOS 18 验证最低支持系统，iOS 27 检查较新系统的兼容性；两项结果分别查看，不能以其中一项成功代替另一项。解开外层 ZIP，保持里面的 IPA 完整，自行签名；不需要向项目提供 Apple 密码或证书。保留相同应用标识和签名身份升级，卸载会删除本地数据。

将玩家自己的完整经典版魔兽目录放入「文件 → 我的 iPhone → War3重返战场」。在中文启动器点本机目录入口，进入含 `War3.mpq`／`War3x.mpq` 的层级再点 Open。系统目录选择仍可用；若系统右上角“打开”不响应，请用本机目录入口。这里只浏览应用 Documents，不能读取其它应用的私有目录。选择完成有检查提示和取消，30 秒超时不保存迟到结果。iCloud 目录需先复制到本机。

应用内的本机目录按相对位置记忆，外部目录仍通过系统书签恢复。启动器显示就绪后，点「开始游戏」进入菜单。Maps 子目录中的 `.w3m`／`.w3x` 和 Campaigns 中的 `.w3n` 会列入资源管理。通过系统「文件」管理自有资源后，在启动器刷新。自定义游戏列表里轻点文件夹进入，轻点「上一层」逐级返回，轻点地图只选中并预览。

点「复制导入 → 选择 MPQ 导入」，也可以点「目录打不开？直接多选 MPQ 文件」，一次选中同一版本的全部经典归档，至少包含 `War3.mpq` 和 `War3x.mpq`。iOS 会将归档复制到应用私有存储，请预留空间。看到「MPQ 已保存在本机，重启后自动读取」后，下次启动可直接开始游戏。旧版网页临时选择的文件需要重新选一次。取消或导入检查失败时保留上一次选择。Build 23 使用 WebKit 私有存储保存副本，切换到挂载目录仍保留它。成功导入下一组 MPQ 后才清理上一组副本。空间不足时可以临时使用本次文件，原文件不变。仅多选 MPQ 不会导入同级 Maps 和 Campaigns，额外单选的地图和战役仅本次有效。

## KXXY 操控

开局后悬浮球打开「方案／镜头／专属／显示」四页。六套方案为键鼠、触控、RTS、RPG、智能自动、LOL。复用 APK 适配层的真实游戏输入、选中单位能力和指令合法性。RTS 按住后拖动框选，直接拖动平移；自动方案按目标与所选单位选择左右键。RPG 支持双背包，LOL 固定显示 QWER 和 GCFD。旧 Moba 方案迁移到 RPG。RTS、RPG、智能自动和 LOL 各自保存显示配置。

按键布局、模式配置和悬浮球位置存到同一应用本地网页存储，重启后恢复；布局文件兼容 KXXY 格式。默认配置和图标来自 fork 的控件源码，许可及出处见 `android/CONTROLS-SOURCE.md` 和包内 `licenses/`。`tools/kxxy-ios-defaults.mjs` 从独立的 `android/controls-source/` 生成数据，`tools/kxxy-ios-sources.json` 记录来源 SHA-256；来源原文不参与 Android 编译。OpenWar3 引擎为 MIT，KXXY 控件及对应移植为 AGPL-3.0；保留原作者署名。

关于页保留 APK 的五个项目链接，通过原生桥打开，两个许可证可在应用内查看。iPhone 外壳已经全屏，不显示网页全屏按钮；没有 Android 返回键，控制台提供「返回资源管理」并提示未保存进度会丢失。显示页的画面比例／分辨率不保留无效果的选项，分辨率使用游戏内「选项 → 视频」设置，震动接原生触感。悬浮球在对局外隐藏。启动器的资源判定、加载阶段和已知原生错误均为中文；原生本机目录列表的 Open／Cancel 仍沿用外壳的英文按钮。

## 手机性能

iOS 复用 Android 的纹理解码、内存资源读取、界面刷新优化和单机 20 Hz 分步运算。联机和回放保持各自的步频。分步单机模式不录制回放，详见 docs/android.md 的 Performance on a phone。

## 声音验收

上一版用户反馈真机无声。外壳启用 `AVAudioSession.playback`，网页声明 `navigator.audioSession.type = 'playback'`，启动按钮在手势内创建并恢复 AudioContext，SoundBoard 接管同一个上下文；中断恢复时再唤醒声音。依据 Audio Session API §6.1，WebAudio 默认 ambient 会跟随静音开关。代码测试或模拟器不能证明手机扬声器已经发声。真机需分别验收菜单音乐、选兵语音、移动回应、战斗音效、音量设置，以及锁屏／切后台回来后的播放；并确认系统媒体音量及当前音频输出设备。

## 验证范围

Build 23 在桌面 Chromium 的 iOS 桥替身上通过启动器、单人模式和自定义游戏进入 1.29 的 Echo Isles，实测 RTS、RPG 和 LOL 切换。目录与副本切换、重启恢复和导入失败由自动测试覆盖。

早期版本的本地生产页面以 iOS 桥替身在桌面 Chromium 中加载开发者自有的 1.29 安装，进入 Echo Isles 实际对局。已核对中文启动页、关于／许可证、本机目录入口、RTS／MOBA／RPG 实际画面、六方案切换、四页设置、按键拖动保存、布局 JSON 导出、返回资源管理后恢复方案与按键位置。测试服务和游戏资源不进入发布文件。此项不等同于 WebKit、原生文件选择器或 iPhone 触摸／声音测试。

真实点击检查修复了启动器继承 `#ui` 的 `pointer-events:none` 导致按钮无法按下的问题；托管测试还用 `elementFromPoint` 检查三个入口的中心命中，防止仅有 DOM `.click()` 时漏掉这类故障。XCUITest 通过实际 tap 验证本机目录拒绝、取消、重开，以及系统目录入口。云端结果以该次构建为准。

无游戏文件的回归在 `tools/tests.mjs` 登记：`ios-launcher-test.cjs`、`ios-audio-test.cjs`、`kxxy-ios-defaults-test.mjs`、`ios-touch-controls-test.cjs`，加上安装桥与 IPA 包体校验。包体必须包含 KXXY 启动器、六方案数据与样式、许可证和音频会话代码，防止再次误装上游页面。

原 iOS 26/27 维护线整合提交 `a3c2895` 的 [云端验证](https://github.com/438417623wq/openwar3-KXXY/actions/runs/49080547442) 中，iOS 26 真机应用编译和 IPA 校验成功，iOS 26／27 各 16 项原生单元测试通过；目录选择器界面测试尚未全部通过：iOS 26 的无效目录检查触发了 30 秒超时，系统目录选择测试遇到辅助功能查询中断；iOS 27 的系统目录选择测试未观察到选择器打开。这些旧结果不是 iOS 18 兼容性证明；`ios18` 分支的模拟器和真机验证应以本分支对应的 Actions 与签名后实机测试为准。

## 构建

macOS + Xcode 16.4（iOS 18.5 SDK/runtime）或 Xcode 27.x：
```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm dist:ios --test
```

Windows 可以校验包体：`node tools/release-ios.mjs --verify <IPA路径>`，需系统 `tar.exe`。`.github/workflows/ios-build.yml` 只在 `ios18` 分支自动构建，也可手动触发；Xcode 16.4 作业在 iOS 18.5 模拟器测试并生成最低 iOS 18.0 的真机包，Xcode 27.2 作业验证较新系统。不发布 Release，不上传签名材料。Actions 产物保留 14 天。

WKWebView、`dist/` 和 `/_ow3install` 在同一受保护回环服务中。MPQ 只按 offset／length，CASC 按精确闭区间读取。保留取消、权限和路径边界，不将资源服务开放到局域网。构建不包含 Blizzard 游戏资产，游戏只读取玩家本机授权目录。
