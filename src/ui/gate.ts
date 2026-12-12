import { pickInstall, requestPersistence, storedInstall, type PickedInstall } from "../assets/opfs";
import { hasLocalInstallPicker, isDesktopApp, loadNativeInstall, pickLocalNativeInstall, pickNativeInstall, rememberedInstall } from "../assets/nativeInstall";
import { loadProfile } from "../vfs/loader";
import { RECOMMENDED_INSTALL, refusedFolderMessage, SUPPORTED_BUILDS, UnsupportedBuildError, wrongVersionMessage } from "../vfs/version";
import { DEFAULT_PROFILE } from "../vfs/profiles";
import type { DataSource } from "../vfs/types";
import { bindHotkeys, createGlueButton, createPanel, createProgressBar } from "@openwar3/ui/dom";
import { isIOSApp } from "../platform/kxxy";
import { mountIOSLauncher } from "./iosLauncher";

// The load-files gate (issue #54). WC3's menus are constructed from the game's own
// UI\FrameDef\*.fdf files and textures, so the install must be mounted before the
// main menu can exist. We therefore prompt for the game folder first, up front —
// a single button in the centre of the screen — and hand the mounted VFS back so
// the caller can build the FDF main menu and continue automatically.
//
// The DESKTOP app asks once and then never again (src/assets/nativeInstall.ts): the folder is
// remembered by the shell, so a launch that already knows where it is puts up nothing to press
// and goes straight to the menu. That is a real difference in kind, not a saved click — a game
// you install does not ask you where it is every time you start it. What is left of this screen
// there is the FIRST run, and the day the folder moves.
//
// There are no FrameDef files to build THIS screen from — it is what reads them — so it is dressed
// in the shared UI kit instead (packages/ui, the same glue button, Human panel and loading bar the
// landing page wears), drawn from scratch with colours sampled off the install's own BLPs.

export interface GateLoad {
  vfs: DataSource;
  mounted: string[];
  missing: string[];
  fileCount: number;
  /** The install's `Maps\` folder — what the Custom Game screen lists (issue #61). */
  maps: Map<string, File>;
  /** Which game files this is, as a replay's header names it (vfs/loader.ts). */
  flavour: string;
}

/** What the bar says while the install mounts. */
const LOADING = "Loading game data…";

/** How the mount's stages share the one bar (see `mount`). The index is read before anything has
 *  a size — the encoding and root files, a few tens of megabytes against the preload's ~291 —
 *  and the last sliver past LOADED_SHARE is the work after the preload (deriving icons) that the
 *  bar's own fill to 1 announces. Ours, not the game's: 1.30.4's own bar is the loading screen's. */
const INDEX_SHARE = 0.1;
const LOADED_SHARE = 0.97;
/** The index stage's creep: ~63 % of its share after this long, never all of it. */
const INDEX_CREEP_MS = 1500;

export interface LoadGate {
  dispose(): void;
}

export function mountLoadGate(root: HTMLElement, onLoaded: (r: GateLoad) => void): LoadGate {
  // The iPhone shell opens on the KXXY launcher (the APK's own 资源管理 screen, src/ui/iosLauncher.ts)
  // instead of this gate: the same native folder doors behind it, a different face in front.
  if (isIOSApp()) return mountIOSLauncher(root, onLoaded);
  const native = isDesktopApp();
  const gate = document.createElement("div");
  gate.className = "load-gate";

  const panel = createPanel("div", "load-gate-panel");

  const title = document.createElement("h1");
  title.className = "ow3-heading load-gate-title";
  title.textContent = "OpenWar3";

  const sub = document.createElement("p");
  sub.className = "load-gate-sub";
  // Any classic Warcraft III will do (issue #319): the mount brings every build's game data to
  // the same patch (src/vfs/normalize.ts), so what is NAMED here is the one a player can still
  // get — the Legacy install Battle.net offers to everybody who owns the game.
  sub.textContent = native
    ? `Select your Warcraft III folder. We recommend ${RECOMMENDED_INSTALL}; almost any classic install with The Frozen Throne works (${SUPPORTED_BUILDS}), and its game data is brought to the current patch for you. You will only be asked once: the game remembers where it is. Nothing is uploaded; your install is read from your own disk.`
    : `Select your Warcraft III folder to begin. We recommend ${RECOMMENDED_INSTALL}; almost any classic install with The Frozen Throne works (${SUPPORTED_BUILDS}), and its game data is brought to the current patch for you. The menu is built from the game's own files, so they're loaded first. Nothing is uploaded — your install is read locally in the browser.`;

  /** What the button says when it is not busy. The desktop app changes it once — a player who
   *  is being asked a SECOND time is choosing a folder, not loading files — so a failure has to
   *  restore this rather than the original wording. */
  let idleLabel = "Load Game Files";
  const btn = createGlueButton({ label: idleLabel, hotkey: "L", size: "lg", bordered: true });

  // The bar takes the button's place while the install mounts: there is nothing left to press,
  // and the mount is the one wait on this screen worth watching.
  const bar = createProgressBar({ scale: 1.5 });
  bar.root.classList.add("load-gate-progress");
  bar.root.hidden = true;

  const action = document.createElement("div");
  action.className = "load-gate-action";
  action.append(btn.root, bar.root);

  // A live region: the errors ("wrong folder" and the like) are read out as they appear (issue #310).
  const status = document.createElement("p");
  status.className = "load-gate-status";
  status.setAttribute("role", "status");

  // The folder pick is the ONLY way in: OpenWar3 plays the player's own install and never fetches
  // the game from anywhere.
  const cancelLink = document.createElement("button");
  cancelLink.type = "button";
  cancelLink.className = "load-gate-link load-gate-cancel";
  cancelLink.textContent = "Cancel";
  cancelLink.hidden = true;
  const localLink = document.createElement("button");
  localLink.type = "button";
  localLink.className = "load-gate-link load-gate-local";
  localLink.textContent = "Open OpenWar3 local folder";
  localLink.hidden = !hasLocalInstallPicker();
  localLink.disabled = true;

  /** `cancelable` puts the Cancel link under the bar — a player watching "Loading game data…" may
   *  have realised it is the WRONG folder (or the desktop app went straight into the one it
   *  remembered), and the way out is back to this screen's choice, not a wait for a menu they did
   *  not want. */
  const showBar = (on: boolean, cancelable = false): void => {
    bar.root.hidden = !on;
    btn.root.hidden = on;
    cancelLink.hidden = !on || !cancelable;
    localLink.hidden = on || !hasLocalInstallPicker();
  };

  const fail = (msg: string): void => {
    showBar(false);
    status.textContent = msg;
    status.classList.add("error");
    btn.setDisabled(false);
    localLink.disabled = false;
    btn.setLabel(idleLabel);
  };

  let disposed = false;
  let selecting = false;
  let stopMount: (() => void) | undefined;

  // The iOS bridge may report these stages while its picker promise is pending.
  // Native owns cancellation/timeouts and the remembered authorization (docs/ios.md).
  const selectionStage = (event: Event): void => {
    if (disposed || !selecting) return;
    const stage = (event as CustomEvent<unknown>).detail;
    if (stage === "checking") {
      btn.setLabel("Checking folder…");
      status.textContent = "Checking the selected Warcraft III folder…";
    } else if (stage === "choosing") {
      btn.setLabel("Choosing folder…");
      status.textContent = "Choose your Warcraft III folder in the system picker.";
    }
  };
  if (native) window.addEventListener("ow3-install-selection", selectionStage);

  /** Mount whatever was picked and hand it on. Shared by both doors, because past the picking
   *  there is no difference between them: a `PickedInstall` is a `PickedInstall`. It is handed a
   *  LOADER rather than the install so that reading the folder fails INSIDE the try below: read
   *  first, a folder the shell could not list (an access-denied subfolder on Windows) threw past
   *  every handler and left the button greyed out for good — no message, no way to pick another. */
  const mount = async (read: () => Promise<PickedInstall>): Promise<void> => {
    // A mount cannot be stopped part-way (the CASC index is read in one go, vfs/casc.ts), so
    // Cancel ABANDONS it instead: every await below asks whether it is still the current one,
    // and one that is not hands nothing on — what it read is dropped with it.
    if (disposed) return;
    stopMount?.();
    const gen = ++mountGen;
    const stale = (): boolean => disposed || gen !== mountGen;
    mounting = true;
    btn.setDisabled(true);
    status.textContent = "";
    status.classList.remove("error");
    bar.set(0);
    // One line for the whole wait. The mount narrates itself stage by stage (which archive,
    // the content index, a percentage) and that is a developer's reading, not a player's: what a
    // player needs from this screen is "it is loading", then "it loaded" — or, in red, why not.
    bar.setLabel(LOADING);
    showBar(true, true);
    // Start the animation BEFORE reading the folder: the native manifest can itself be slow.
    let creep: number | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let frame: number | undefined;
    let releaseWait: (() => void) | undefined;
    const stopCreep = (): void => {
      if (creep !== undefined) window.clearInterval(creep);
      creep = undefined;
    };
    const cleanup = (): void => {
      stopCreep();
      if (timeout !== undefined) clearTimeout(timeout);
      if (frame !== undefined) cancelAnimationFrame(frame);
      releaseWait?.();
      releaseWait = undefined;
    };
    stopMount = cleanup;
    try {
      // ONE bar for the whole load, and it only ever moves forward. The mount is stages (vfs/casc.ts:
      // the content index, then the ~291 MB preload, then "Preparing icons…"), and only the
      // preload knows how far through it is — drawn stage by stage, the bar swept the hole while
      // the index was read, then dropped to empty and started again: a bar that went BACK, which
      // reads as "it started over". So the stages share it instead: the index takes the first
      // INDEX_SHARE, which it CREEPS toward on the clock (it has no number to report, and a bar
      // standing at zero reads as hung), the preload maps onto the rest, and the high-water mark
      // means a report that would move it backwards is simply not drawn.
      let shown = 0;
      const advance = (f: number): void => {
        if (stale() || f <= shown) return;
        shown = Math.min(1, f);
        bar.set(shown);
      };
      const crept = performance.now();
      creep = window.setInterval(
        () => advance(INDEX_SHARE * (1 - Math.exp(-(performance.now() - crept) / INDEX_CREEP_MS))),
        100,
      );
      // Browser only: the desktop app reads the folder off disk and has no quota to be evicted.
      if (!native) await requestPersistence();
      if (stale()) return;
      const install = await read();
      if (stale()) return;
      const load = await loadProfile(install, DEFAULT_PROFILE, (_msg, fraction) => {
        if (stale() || fraction == null) return;
        stopCreep();
        advance(INDEX_SHARE + (LOADED_SHARE - INDEX_SHARE) * fraction);
      });
      stopCreep();
      if (stale()) return;
      // Past here it has loaded, and there is nothing left to cancel.
      mounting = false;
      cancelLink.hidden = true;
      bar.set(1);
      bar.setLabel("Data successfully loaded");
      // Let the full bar and that line reach the screen and be READ first: building the menu
      // holds the main thread, and whatever frame was painted last is what the player looks at
      // until it lets go — a confirmation shown for one frame is a confirmation nobody saw.
      await new Promise<void>((resolve) => {
        releaseWait = resolve;
        timeout = setTimeout(resolve, 600);
      });
      if (stale()) return;
      await new Promise<void>((resolve) => {
        releaseWait = resolve;
        frame = requestAnimationFrame(() => { timeout = setTimeout(resolve); });
      });
      if (stale()) return;
      onLoaded(load);
    } catch (err) {
      if (stale()) return;
      mounting = false;
      // An unsupported build is not a failure to read the folder, and its message already says
      // what to do instead. On the desktop the button then CHOOSES a folder, after either kind of
      // failure, as it does for a remembered one that cannot be used (it always opens the picker).
      const unsupported = err instanceof UnsupportedBuildError;
      if (native) idleLabel = "Choose Warcraft III Folder";
      fail(unsupported ? err.message : `Couldn't load that folder: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      cleanup();
      if (stopMount === cleanup) stopMount = undefined;
    }
  };

  /** The mount in flight, if any, and its generation: Cancel bumps the number, which is how a
   *  mount still reading in the background learns it was abandoned. */
  let mounting = false;
  let mountGen = 0;

  const cancelled = (): void => {
    if (disposed || !mounting) return;
    mountGen++;
    stopMount?.();
    stopMount = undefined;
    mounting = false;
    // Back to the choice this screen exists for. On the desktop the button now picks a folder
    // (the shell's dialog), so it says so, as it does for a remembered folder that failed.
    if (native) idleLabel = "Choose Warcraft III Folder";
    showBar(false);
    // The screen as it was before the load, with nothing to say about it: the player chose this.
    status.classList.remove("error");
    status.textContent = "";
    btn.setDisabled(false);
    localLink.disabled = false;
    btn.setLabel(idleLabel);
  };

  cancelLink.onclick = (): void => cancelled();

  const choose = async (local = false): Promise<void> => {
    if (disposed || selecting || mounting || btn.button.disabled) return;
    status.classList.remove("error");
    if (native) {
      selecting = true;
      idleLabel = "Choose Warcraft III Folder";
      btn.setDisabled(true);
      localLink.disabled = true;
      btn.setLabel("Choosing folder…");
      status.textContent = local ? "Choose the game folder copied to Files > On My iPhone > OpenWar3." : "Choose your Warcraft III folder in the system picker.";
      // Keep this call in the real click's stack (touchControls.ts leaves the gate alone).
      // The bridge owns its timeout; a JS race would only pretend the picker was cancelled.
      try {
        const picked = await (local ? pickLocalNativeInstall() : pickNativeInstall());
        if (disposed) return;
        if (picked?.refused) return fail(refusedFolderMessage(picked.refused));
        if (!picked?.path) { status.textContent = "No Warcraft III folder selected. You can choose again."; return; }
        selecting = false;
        return mount(loadNativeInstall);
      } catch (err) {
        if (disposed) return;
        return fail(`Couldn't open that folder: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        selecting = false;
        if (!disposed && !mounting) {
          btn.setDisabled(false);
          localLink.disabled = false;
          btn.setLabel(idleLabel);
        }
      }
    }
    const install = await pickInstall();
    if (!install) { status.textContent = "No folder selected."; return; }
    return mount(async () => install);
  };

  btn.button.onclick = () => choose();
  localLink.onclick = () => choose(true);

  panel.append(title, sub, action, localLink, cancelLink, status);
  gate.appendChild(panel);
  root.appendChild(gate);
  const unbindHotkeys = bindHotkeys(gate);

  // The desktop app's ordinary launch: it already knows where the install is, so nothing here is
  // ever seen — this screen exists for the first run and for the day the folder moves.
  if (native) {
    btn.setDisabled(true);
    void rememberedInstall().catch(() => ({ path: null, valid: false, present: false, version: null })).then(({ path, valid, present, version }) => {
      if (disposed) return;
      if (valid) return mount(loadNativeInstall);
      // A remembered folder that cannot be used is NAMED, and named for the right reason:
      // "pick your folder again" with no explanation is the same screen as a first run, and a
      // folder that is still exactly where it was but has been PATCHED is not a folder that
      // moved. The game checks the version at every launch (src/vfs/version.ts), so this is the
      // screen a player who updated Warcraft III between sessions arrives at.
      if (path) idleLabel = "Choose Warcraft III Folder";
      btn.setDisabled(false);
      localLink.disabled = false;
      btn.setLabel(idleLabel);
      if (path && !present) fail(`Your Warcraft III folder is no longer at ${path}.`);
      else if (path) fail(wrongVersionMessage(version));
    });
  }

  // The browser's twin of that: a copy an older build's "Download game files" left in this
  // origin's storage is this browser's install, so it is mounted without asking (src/assets/opfs.ts).
  if (!native) {
    btn.setDisabled(true);
    void storedInstall().catch(() => null).then((install) => {
      if (disposed) return;
      if (install) return mount(async () => install);
      btn.setDisabled(false);
    });
  }

  return {
    dispose: () => {
      disposed = true;
      selecting = false;
      mountGen++;
      mounting = false;
      stopMount?.();
      stopMount = undefined;
      if (native) window.removeEventListener("ow3-install-selection", selectionStage);
      unbindHotkeys();
      gate.remove();
    },
  };
}
