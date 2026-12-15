# KXXY controls

The native control overlay, key editor, icons, layout book, RPG layout editor and
their data model under `app/src/main/java/com/etheller/warsmash` are copied from the
user-supplied `floating-ball-modes-src-0.5.921.zip` (**0.5.921-stable**, versionCode
5921, source commit `6230576233ad446100263244095967e0fd1a4d35`, 2026-12-15) of
W3AndroidEngine-KXXY-CN. Earlier snapshots came from `KXXY-controls-src-20261208.zip`
(`07a8f7c9`) and the 7625b804 Auto L/R update. Their license is AGPL-3.0; see
`licenses/KXXY-AGPL-3.0.txt`. Original authorship and comments are retained.
PenButton is from the same local source lineage.

OpenWar3 adapters: KxxyControls, TouchInputRouter, RpgHealthBarEditor and the small
GameOptions persistence bridge replace the source engine connection. RtsOverlay imports
the host application's generated R class. Other modifications are recorded beside the
affected code. libGDX supplies the original key constants and JSON reader; it does not
render the OpenWar3 world.

## Controls source snapshot (for the iPhone defaults generator)

The 14 Java files under `controls-source/java/com/etheller/warsmash` are the source
inputs read by `../tools/kxxy-ios-defaults.mjs` to generate the iPhone's control
defaults, icons, six scheme marks, per-mode profiles and both RpgHudLayout v2 layouts
(RPG and LOL). Their license is AGPL-3.0; see `licenses/KXXY-AGPL-3.0.txt`. Original
authorship and comments are retained.

This is a source snapshot, not a complete Android control implementation. It lives
outside `app/src/main/java` so Android does not compile it. The retained KxxyControls,
RtsIcons, RtsOverlaySettings and GameOptions sources include the OpenWar3 adapter and
persistence changes; other modifications are recorded beside the affected code. The
generator reads their data without compiling or running Java. Its exact 14-file list and
SHA-256 hashes are recorded in `../tools/kxxy-ios-sources.json`; libGDX's key constants
are recorded separately in `../tools/kxxy-input-keys.json`.

The APK's `launcher.js` is kept at `controls-source/launcher/launcher.js` as a
reference for the iPhone launcher's wording and behaviour. It is outside Android's
app assets and is not shipped. The APK page and stylesheet remain unchanged in
`../public/launcher/index.html` and `../public/launcher/launcher.css`, used by
`../src/ui/iosLauncher.ts`. The same manifest records all three launcher hashes,
and `../tools/kxxy-ios-defaults-test.mjs` checks the files against it.

## 0.5.921 modes update (floating ball, RPG / LOL, Auto L/R)

The newer source package `floating-ball-modes-src-0.5.921.zip` was merged over the
07a8f7c9 / 7625b804 port. It is the same AGPL-3.0 project; native Android sources were
replaced, the 14 generator inputs were refreshed, `src/ui/kxxy/iosDefaults.ts` and
`tools/kxxy-ios-sources.json` were regenerated, and the TypeScript browser/iOS port was
updated to the new contracts while migrating saved old states.

### Six schemes and per-mode profiles

- `ControlScheme` order: `MOUSE_KEYBOARD("Mouse")`, `TOUCH("Touch")`, `RTS("RTS")`,
  `RPG("Rpg")`, `AUTO_LR("AutoLR")`, `CUSTOM("Custom")`. `ControlScheme.parse("LOL")`
  returns CUSTOM; the old `"Moba"` value migrates to RPG. `isRpgLike()` is RPG or CUSTOM;
  `supportsEnhancedOverlay()` is RTS / RPG / AUTO_LR / CUSTOM.
- `RtsOverlay.buildUnifiedTabbedPanel` → `schemeCardGrid` shows six 2×3 cards: 键鼠
  (外接设备), 触控 (原生触控), RTS (拉屏框选), RPG (摇杆+双背包), 智能自动 (智能左右键),
  LOL (QWER + GCFD). Tabs remain 方案 / 镜头 / 专属 / 显示. The shared sliders allow pan
  0.2–4 and zoom 0.35–5; box hold stays 120–500 ms.
- `RtsOverlayState.ModeProfile` holds `groupBarVisible`, `shiftVisible`,
  `keyLayerVisible`, `healthBars`, `damageFloatText`, `healthBarColors` **separately for
  RTS / Rpg / AutoLR / Custom** (`profileFor`; key layer visible by default for RTS and
  AUTO_LR, hidden for RPG and LOL; health bars and damage floats on). `RtsOverlaySettings.loadInto/saveFrom` persist them under per-scheme keys.
  `RpgHealthBarPalette.DEFAULTS` supplies the 4 owner groups × 3 low/mid/high ARGB stops;
  the 显示 tab exposes 全部单位血条 / 伤害飘字 / 血条颜色设置 per mode and the
  `RpgHealthBarEditor` edits those twelve colours.
- `RtsIcons.markName`: Mouse→mouse, Touch→tap, RTS→swords, Rpg/Custom→rpg, AutoLR→auto
  (`moba` removed). The RTS ball still draws the left/right mouse corner badge.
- `RtsKeyBinding`: `isGroupAction`, `isLockable`, `triggerAllowed`, `defaultTrigger`,
  `effectiveTrigger` replace the old instant-action special case. Mouse buttons and
  `TOGGLE_LR` stay TAP; group keys cannot latch; lone modifiers default to LATCH.
- `applyScheme`'s `clearRpgCombatZone` moves a ball resting in the bottom-right combat
  zone (ballX ≥ 0.56, ballY ≥ 0.40) to x 0.06, y ≈ 0.596 the first time RPG/LOL is chosen.

### RPG / LOL HUD layout v2 (`RpgHudLayout`)

- 30 module ids: `minimap, units, topActions, topResources, topMenu, inventory, pickup,
  lootDrawer, stop, hold, npc, shop, targetLock, joystick, classicStats, recall, combat,
  learnButton, learnBar, learnBadge, passiveBar, itemSkills, skill1..4, skillG, skillC,
  skillF, skillD`. `ModuleConfig` gains `widthScale` / `heightScale` (JSON `w`/`h`,
  clamped 0.5–2; offsets stay ±0.85, scale 0.65–1.45, alpha 0.25–1).
- JSON is `{"v":2,"modules":{...},"commands":[...],"learning":{...}}`. `read()` migrates
  v1: missing skills (skill1..4, skillG/C/F/D) inherit the old `combat` config, and
  untouched legacy commands (`cmd_hg`, `cmd_qb`, `cmd_esc`, `cmd_cx`) are dropped.
  `defaultLayout()` has no built-in commands; the default custom-command string remains
  `hg,qb,cx,++,--,-clear,zisha,hc`.
- `LearningConfig` = `{pageSize:4, direction:0, spacing:0.12, autoOpen:true}`; learning
  geometry provides the orb, badge, wrapping bar and single-row bar (`learningGeometry`,
  `learningCellGeometry`, `learningSingleRowCellGeometry`).
- Two independent layouts in state: `rpgLayout` (RPG) and `customRpgLayout` (LOL, from
  `lolDefaultLayout()`: hides `stop, hold, itemSkills, passiveBar`; `forLol()` forces
  `combat, inventory, skill1..4, skillG/C/F/D` visible).
- Geometry ported to `../src/ui/kxxy/rpgLayout.ts` from `MeleeUIRpg.ensureLayout` and
  `RpgHudLayout`: `recallGeometry`, the redesigned 2-column (RPG) / 3-column (LOL)
  backpack with Hero/Warehouse tab, collapse chevron and footer 传物 / 快施,
  `targetLockGeometry` (uses w/h scales) + unlock button, `learnButton`/`learnBadge`,
  `skillGeometry`/`extraSkillGeometry`/`customSkillGeometry`, `lolSkillGeometry`
  (Q W E R on the inner arc, G C F D in an upper row from skillG/C/F/D),
  `itemSkillBarGeometry`/`itemSkillCellGeometry` (3×2 orbs), `passiveBarGeometry`/
  `passiveCellGeometry`, `pickupGeometry`/`lootToggleGeometry`/`lootDrawerGeometry`/
  `lootRowGeometry`, `npcGeometry`, `shopGeometry`.
- `LolCommandGrid`: eight fixed command-card cells — Q W E R read row 2 (bottom),
  G C F D read row 1 (middle); keys are libGDX Q(45) W(51) E(33) R(46) G(35) C(31) F(34)
  D(32). Multi-rank spells and form swaps stay in the same cell; no paging.

### Auto L/R (`AutoMouseResolver` / `AutoMouseGestureListener`)

The resolver's P0 and table are unchanged in substance: an armed command, building
placement or carried item forces left. Interface, minimap, own unit, shop and other are
left; smart-interact is right; ground needs `CAP_MOVABLE|CAP_RALLYABLE`; enemy and
attackable destructible need `CAP_ATTACKER|CAP_MOVABLE`; resource needs
`CAP_WORKER|CAP_RALLYABLE`; item needs `CAP_INVENTORY`. The gesture listener behaves as
before: tap resolves, drag pans, stationary hold forces a left inspection, a hold on the
minimap sends a right click, a drag after the hold draws a selection box, a two-finger
tap cancels targeting / carried items or falls back to a right click in the world
(never through UI), and two-finger drag/pinch pans and zooms. On-screen Shift is a held
modifier, not the RTS L/R latch. OpenWar3 dispatches through its existing mouse path,
picking visible world targets and order predicates.

### TypeScript browser / iPhone port

- `src/ui/kxxy/state.ts`: six-scheme state, defaults, `normalizeState` (old `Moba`,
  top-level visibility → RTS profile, v1 layouts and missing modules, custom layout
  normalization), learning/health-bar/zoom preset validation, `LOL_SKILL_KEYS`.
- `src/ui/kxxy/overlayModel.ts`: `effectiveTrigger`/`triggerAllowed`/`defaultTrigger`
  rules matching `RtsKeyBinding`; wire formats kept.
- `src/ui/kxxy/browserOverlay.ts`: six scheme cards, four tabs, per-scheme persist,
  per-mode ModeProfile toggles (血条/伤害飘字/血条颜色), RPG/LOL layout editing on the
  current layout, LOL eight-key hint and layout transfer, ball marks from generated
  defaults, `clearRpgCombatZone`.
- `src/ui/kxxy/mobile.ts`: RPG pages seven active skill slots (4 + 3 extra arc) with
  learning orb/badge/bar and active item-skill orbs; LOL shows eight fixed cells bound
  to command-card rows 2/1, a 3-column expanded backpack and no paging/hide toggles;
  recall orb, loot drawer/rows, NPC interaction, new backpack tabs/footer/quick cast.
- `tools/kxxy-ios-defaults.mjs`: reads 14 Java sources (adding `RpgHealthBarPalette` and
  `LolCommandGrid`) and emits `IOS_BALL_MARKS`, `IOS_BROWSER_SNAPSHOT` (including
  `profiles`, `rpgLayout`, `customRpgLayout`, `customSkillKeys`, `rpgZoomPresets`,
  `minimapCreeps`, health-bar colours) and `IOS_CONTROL_ICONS`.
- Tests: `tools/kxxy-ios-defaults-test.mjs`, `tools/android-auto-lr-test.mjs` (six
  cards, v2 30-module layouts, LOL geometry, old `Moba` store migration),
  `tools/ios-touch-controls-test.cjs`, `tools/android-touch-ownership-test.mjs`.

The launcher files retained for the iPhone are described above; no donor combat AI,
engine runtime, or game assets are part of this port. OpenWar3's own simulation still
provides the gameplay behind the HUD controls.
