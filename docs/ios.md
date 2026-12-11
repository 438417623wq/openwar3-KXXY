# iPhone 单机测试版

首版面向 iOS 15.7 及以上的横屏 iPhone；iPhone 7 / iOS 15.7.8 是本版的真机验收目标，不是已测通过的机型。无需升级到 iOS 16 或越狱。包内只有 OpenWar3 和网页引擎；玩家需要自己的经典版《魔兽争霸 III》安装文件，建议先用 TFT 1.29 和 `(2)EchoIsles.w3x` 验证。

## 下载、自签、安装（Windows）

1. 在本仓库 **Actions → iOS unsigned device build** 打开对应提交。要先自行上机测试，下载 **OpenWar3-KXXY-ios15.7-device-trial-unsigned**：文件名带 `device-trial`，只说明真机包结构、最低系统和 SHA-256 已校验，不代表模拟器或真机对战已通过。**OpenWar3-KXXY-ios15.7-unsigned** 则只在模拟器检查也通过后提供，内容是同一份二进制。先解开 GitHub 提供的外层 ZIP；里面的 `.ipa` 不要解开，旁边的 `.sha256` 是它的校验值。
2. 在 PowerShell 执行 `Get-FileHash .\OpenWar3-KXXY-<版本>-ios15.7-unsigned.ipa -Algorithm SHA256`，与 `.sha256` 对照。这个文件是真机程序，但**尚未签名，不能直接点开安装**。
3. 使用你信任且已配置的个人签名工具，例如 Windows 上的 [AltStore Classic / AltServer](https://faq.altstore.io/altstore-classic/how-to-install-altstore-classic)，按其官方步骤配对自己的 iPhone。在 AltStore 的 **My Apps → +** 选择这个 IPA，用自己的 Apple 账户签名安装。iOS 15.7.8 **没有**“开发者模式”开关；若系统提示开发者不受信任，只在 **设置 → 通用 → VPN 与设备管理** 中信任自己刚用于签名的开发者身份。iOS 16 及以上才按系统提示开启开发者模式。Apple 密码、双重认证码和证书均不需要提供给本项目、GitHub 或其他人。
4. 免费个人签名通常 7 天到期，按签名工具的说明续签。升级时保留相同签名身份和应用标识；卸载会删除应用本地的数据。

网盘或局域网共享可以把 IPA 传到「文件」，不会替它签名或安装。如果这台 iPhone 已在这台 Windows 电脑上开启 Wi‑Fi 同步，可以用已配对的无线连接；否则普通 AltServer 首次配对需要一根支持数据传输的 Lightning 线。

## 把自己的游戏目录交给 App

- 先用你平时的文件传输方式把完整游戏目录放进 iPhone「文件」可选的位置。若文件在 iCloud Drive，先用「文件」把整个目录拷贝到“我的 iPhone”；本版选择本地目录，不直接挂载云盘。MPQ 版要选包含 `War3.mpq` 和 `War3x.mpq` 的那一层；地图保留自己的 `Maps` 子目录，不要单选某个 MPQ 或只传 `War3.exe`。
- 在首次启动的选择界面点选该目录。iOS 保存的是对所选目录的授权，不再复制一份多 GB 的游戏。重新启动后应自动找到它；目录被移动或授权失效时重新选择。
- 选择单机地图后，单指点选单位、双指点地面下令、单指拖动平移、双指捏合缩放。KXXY 安卓原生悬浮球不是本版的一部分。
- 真机验收：首次导入 → 完全退出再启动（不重复选目录）→ 在回音岛开局、选兵、移动并战斗 → 锁屏后回来检查画面、手势及音效。模拟器合成数据测试不能代替这一步。

## 构建与校验

在 macOS/Xcode（需 iPhoneOS SDK；带 `--test` 时还需一个可用的 iPhone 模拟器）上：

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm dist:ios --test
```

产物是 `release/OpenWar3-KXXY-<版本>-ios15.7-unsigned.ipa` 和同名 `.sha256`。`pnpm dist:ios` 跳过模拟器测试，仍会重新构建网页、用 `iphoneos` SDK 编译并校验产物。`node tools/release-ios.mjs --verify <文件.ipa>` 可在 Windows 或 macOS 独立检查包结构、真机 Mach-O、网页入口和校验值（需系统 bsdtar，Windows 自带 `tar.exe`）。模拟器和 iPhone 都可能是 arm64，所以打包器会检查 Mach-O 的 `LC_BUILD_VERSION` 和其中的最低系统版本，还会核对 `Info.plist` 的 `MinimumOSVersion`。请认准 `ios15.7` 文件名，不要拿旧的 iOS 16 包自签。

GitHub 工作流只在指定的 `build/ios-v1` 构建分支推送或手动调度时运行。网页构建、真机编译和 IPA 校验通过后可取带 `device-trial` 的自测包；模拟器仍独立执行，失败会让工作流报错，也不会上传不带 `device-trial` 的产物。它不要 Apple Secrets，不创建 Release，不需要玩家的安装文件；产物按该仓库的 Actions 权限提供，保留 14 天。

## 平台接口

`ios/OpenWar3` 是独立的 WKWebView 外壳，复用 `dist/`、`src/ui/gate.ts` 和已有的通用触控。网页和 `/_ow3install` 使用同一条仅回环地址和每次启动新建的会话凭证；没有 LAN 文件服务器或可向外分享的资源 URL。`src/assets/nativeInstall.ts` 的 `manifest.json` 与 `/file?path=…` 是唯一的安装资料接口。MPQ 的异步和同步读取都用 `offset`/`length`；CASC 的数据段先 HEAD 再读一个闭区间。不允许整档回退，也不从 iPhone 壳写回玩家的安装目录。
