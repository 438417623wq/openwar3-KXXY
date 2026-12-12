# iPhone 单机测试版

这份横屏 iPhone 构建面向 iPhone 15 和 iPhone 16，最低为 iOS 26.0；同一未签名 IPA 用于 iOS 26.x 和 27.x。实际模拟器版本与通过/跳过的用例数以该次 Actions 的结果为准，不能代替签名后在真机上测试。iPhone 7 请用原 `ios15.7` 包。包内只有 OpenWar3 和网页引擎；玩家需要自己的经典版《魔兽争霸 III》安装文件，建议先用 TFT 1.29 和 `(2)EchoIsles.w3x` 验证。

## 下载、自签、安装（Windows）

1. 在本仓库 **Actions → iOS 26 and 27 unsigned device build** 打开对应的构建。**OpenWar3-KXXY-ios26.0-folderfix-device-trial-unsigned** 是真机编译及包体校验通过后提供的自测包，模拟器可能尚未通过；没有 `device-trial` 的产物仅在该作业模拟器测试通过后提供。它们均未签名，且都不能代替你的真机验证。解开 GitHub 提供的外层 ZIP；里面的 `.ipa` 不要解开，旁边的 `.sha256` 是它的校验值。
2. 在 PowerShell 执行 `Get-FileHash .\OpenWar3-KXXY-<版本>-ios26.0-folderfix-unsigned.ipa -Algorithm SHA256`，与 `.sha256` 对照。这个文件是真机程序，但**尚未签名，不能直接点开安装**。
3. 用支持你当前 iOS 版本的工具自行签名。按系统提示启用开发者模式；若提示开发者不受信任，只信任自己刚用于签名的开发者身份。Apple 密码、双重认证码和证书均不需要提供给本项目。
4. 免费个人签名通常 7 天到期，按签名工具的说明续签。升级时保留相同签名身份和应用标识；卸载会删除应用本地的数据。

网盘或局域网共享可以把 IPA 传到「文件」，不会替它签名或安装。若自签工具需要与电脑首次配对，请用支持数据传输的 USB-C 线；已经配对并开启无线同步时，可按所用工具的说明走无线安装。

## 把自己的游戏目录交给 App

- 先用你平时的文件传输方式把完整游戏目录放进 iPhone「文件」可选的位置。若文件在 iCloud Drive，先用「文件」把整个目录拷贝到“我的 iPhone”；本版选择本地目录，不直接挂载云盘。MPQ 版要选包含 `War3.mpq` 和 `War3x.mpq` 的那一层；地图保留自己的 `Maps` 子目录，不要单选某个 MPQ 或只传 `War3.exe`。
- 在首次启动的选择界面进入该目录，再点右上角“打开”。选择器退出后应看到“Checking game folder…”；可点 Cancel 取消检查。检查超过 30 秒会提示重选，不会保存迟到结果。iOS 保存的是对所选目录的授权，不再复制一份多 GB 的游戏；重启后应自动找到它，目录被移动或授权失效时重新选择。
- 若系统右上角“打开”没有反应，先将完整游戏目录拷到「文件 → 我的 iPhone → OpenWar3」。回到游戏，点 **Open OpenWar3 local folder**，进入该游戏目录后点 Open。这条入口只浏览 App 自己的 Documents，绕过系统 Files 文件提供器；它不能读取其它 App 的目录。原来的 Load Game Files 仍打开系统选择器，不能把本机入口的测试通过说成外部 Files 选择已修复。
- `folderfix` 版只开放 Documents 文件共享。首次检查仍按顶层 `War3.mpq` / `War3x.mpq` 或支持的 CASC 结构判定；不要选外面多套一层的文件夹或压缩包。
- 选择单机地图后，单指点选单位、双指点地面下令、单指拖动平移、双指捏合缩放。KXXY 安卓原生悬浮球不是本版的一部分。
- 真机验收：首次导入 → 完全退出再启动（不重复选目录）→ 在回音岛开局、选兵、移动并战斗 → 锁屏后回来检查画面、手势及音效。模拟器合成数据测试不能代替这一步。

## 构建与校验

在 macOS/Xcode 26 或 27（需 iPhoneOS SDK；带 `--test` 时还需同代 iOS Simulator runtime）上：

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm dist:ios --test
```

产物是 `release/OpenWar3-KXXY-<版本>-ios26.0-folderfix-unsigned.ipa` 和同名 `.sha256`。`pnpm dist:ios` 跳过模拟器，但仍编译并验证真机包。`node tools/release-ios.mjs --verify <文件.ipa>` 可在 Windows 或 macOS 校验包结构、网页入口、真机架构及 SHA-256（需 bsdtar，Windows 自带 `tar.exe`）。`ios26.0` 是最低系统，不是最高支持版本。

工作流 `build/ios26-27` 构建同一份源码：iOS 26 和 iOS 27 分别跑模拟器用例，优先 iPhone 16、iPhone 15；云环境没有该型号时选同代 iOS 的可用 iPhone，结果会记实际型号。只有 26 作业生成 arm64 真机 IPA。下载时核对两项作业的结果；成功的真机编译不能代替另一系统的模拟器结果。不使用签名密钥、安装目录或游戏素材，也不创建 Release。Actions 产物保留 14 天。

## 平台接口

`ios/OpenWar3` 是独立的 WKWebView 外壳，复用 `dist/`、`src/ui/gate.ts` 和已有的通用触控。网页和 `/_ow3install` 使用同一条仅回环地址和每次启动新建的会话凭证；没有 LAN 文件服务器或可向外分享的资源 URL。`src/assets/nativeInstall.ts` 的 `manifest.json` 与 `/file?path=…` 是唯一的安装资料接口。MPQ 的异步和同步读取都用 `offset`/`length`；CASC 的数据段先 HEAD 再读一个闭区间。不允许整档回退，也不从 iPhone 壳写回玩家的安装目录。
