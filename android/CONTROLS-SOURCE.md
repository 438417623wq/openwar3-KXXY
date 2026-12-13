# KXXY controls

The native control overlay, key editor, icons, layout book and RPG layout editor
under `app/src/main/java/com/etheller/warsmash` are copied from the user-supplied
`KXXY-controls-src-20261208.zip`, source revision `07a8f7c9` of W3AndroidEngine-KXXY-CN.
Their license is AGPL-3.0; see `licenses/KXXY-AGPL-3.0.txt`. Original authorship
and comments are retained. PenButton is from the same local source checkout.

OpenWar3 adapters: KxxyControls, TouchInputRouter and the small GameOptions
persistence bridge replace the source engine connection. RtsOverlay imports the
host application's generated R class. Other modifications are recorded beside
the affected code. libGDX supplies the original key constants and JSON reader;
it does not render the OpenWar3 world.

The 12 Java files under `controls-source/java/com/etheller/warsmash` are the
source inputs read by `../tools/kxxy-ios-defaults.mjs` to generate the iPhone's
control defaults and icons. They are retained from the user-supplied
`KXXY-controls-src-20261208.zip`, source revision `07a8f7c9` of W3AndroidEngine-KXXY-CN,
with the control update described below. Their license is AGPL-3.0; see
`licenses/KXXY-AGPL-3.0.txt`. Original authorship and comments are retained.

This is a source snapshot, not a complete Android control implementation. It lives
outside `app/src/main/java` so Android does not compile it. The retained
KxxyControls and GameOptions sources include the OpenWar3 adapter and persistence
changes; other modifications are recorded beside the affected code. The generator
reads their data without compiling or running Java. Its exact 12-file list and
SHA-256 hashes are recorded in `../tools/kxxy-ios-sources.json`; libGDX's key
constants are recorded separately in `../tools/kxxy-input-keys.json`.

The APK's `launcher.js` is kept at `controls-source/launcher/launcher.js` as a
reference for the iPhone launcher's wording and behaviour. It is outside Android's
app assets and is not shipped. The APK page and stylesheet remain unchanged in
`../public/launcher/index.html` and `../public/launcher/launcher.css`, used by
`../src/ui/iosLauncher.ts`. The same manifest records all three launcher hashes,
and `../tools/kxxy-ios-defaults-test.mjs` checks the files against it.

## Floating ball and Auto L/R update

Compared that baseline with [W3AndroidEngine-KXXY-CN `main` at
`7625b804172f9ae2e571949a61daaafa650f05d7`](https://github.com/438417623wq/W3AndroidEngine-KXXY-CN/tree/7625b804172f9ae2e571949a61daaafa650f05d7).
The revision was obtained with `git ls-remote`; pinned raw source was read, not executed.
This control delta, including the browser translation, is from the same AGPL-3.0 project.

- [`RtsOverlay.buildPanel → buildUnifiedTabbedPanel → schemeCardGrid`](https://github.com/438417623wq/W3AndroidEngine-KXXY-CN/blob/7625b804172f9ae2e571949a61daaafa650f05d7/android/src/com/etheller/warsmash/android/RtsOverlay.java#L1775-L1786)
  is the live selector, **not** the leftover `schemeBar()` method. The four tabs are 方案 / 镜头 / 专属 / 显示.
  The first has two rows of three cards in enum order: 键鼠, 触控, RTS, Moba, RPG, 自动 (智能左右键).
  `ControlScheme.AUTO_LR` serializes as `AutoLR`: a sixth independent finger scheme, not an RTS toggle,
  a native Touch sublayout, or a MOBA/RPG HUD. The native ball's new mark is `RtsIcons.glyph("auto")`.
  Its drag, edge docking and three-second tuck are unchanged. Native panel scrolling keeps the original
  batched events for unsplit overlay touches, shows a fading scrollbar and boosts flings by 1.45.
  The shared sliders now allow pan 0.2–4 and zoom 0.35–5; old values, 120–500 ms box hold and layout books survive.
- [`AutoMouseResolver`](https://github.com/438417623wq/W3AndroidEngine-KXXY-CN/blob/7625b804172f9ae2e571949a61daaafa650f05d7/core/src/com/etheller/warsmash/input/touch/AutoMouseResolver.java),
  [`MeleeUIInput.autoSelectionCapabilities/autoTargetKindAt`](https://github.com/438417623wq/W3AndroidEngine-KXXY-CN/blob/7625b804172f9ae2e571949a61daaafa650f05d7/core/src/com/etheller/warsmash/viewer5/handlers/w3x/ui/MeleeUIInput.java#L2086-L2189):
  a single tap immediately chooses **one** button. Open ground uses ordinary right-click move/rally, **not attack-move**.
  Enemy or attackable destructible needs an attacker or mover (a tower counts); a resource needs a worker or rally,
  an item needs inventory. A friendly unit with a genuine smart interaction takes right; ordinary own/allied
  units and shops take left. An aimed command, build placement or carried item takes left. Capabilities are the
  union of the live selection the player can command, not the currently focused unit or its open command-card page.
  OpenWar3 reads its existing visible picks and order predicates; the click is dispatched by the same mouse path as before.
- [`AutoMouseGestureListener`](https://github.com/438417623wq/W3AndroidEngine-KXXY-CN/blob/7625b804172f9ae2e571949a61daaafa650f05d7/core/src/com/etheller/warsmash/input/touch/AutoMouseGestureListener.java),
  `TouchInputRouter.activate`, `GestureRecognizer`, `TouchSettings`, and `AutoMouseControlTest`:
  a drag pans, a stationary `boxHoldMs` then drag selects, and a stationary hold/release forces left inspection.
  An aimed drag positions the target rather than starting a box. A minimap tap is primary; a minimap hold sends
  just the secondary press, without jumping the camera on release. A two-finger tap cancels targeting or sends
  a fallback right-click at the midpoint in the world; a two-finger pan/pinch is never an order. On-screen Shift
  is a held modifier, not the RTS L/R latch. Other HUD elements keep OpenWar3's own UI handlers.

The browser translation keeps the existing control editors and settings. The
launcher files retained for the iPhone are described above; no donor combat AI,
RPG health-bar/target-lock systems, engine runtime, or game assets are part of this port.
