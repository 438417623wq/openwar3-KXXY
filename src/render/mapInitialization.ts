import type { MapScriptEngine } from "../jass/index";

/** Observe only the synchronous map initialization window. The VM deliberately keeps unknown
 * natives/functions as safe defaults (docs/triggers.md); those are compatibility diagnostics,
 * not failed initialization. A killed/crashed thread is different: its remaining init will
 * never run, so the loading screen must not claim success. No observer survives this call or
 * enters a saved game's object graph (docs/save-games.md). */
export function watchMapInitialization(engine: MapScriptEngine, restore = false): () => void {
  const { rt } = engine.interp;
  if (!rt.functions.has("main") && !rt.hostFunctions.has("main")) {
    throw new Error("The map script has no main() entry point (or could not be compiled).");
  }
  // A save parses the map but runs neither config nor main. A missing config is tolerated:
  // the lobby already supplies its seating, and some hand-authored maps omit that entry.
  if (restore) return () => {};
  const original = rt.warnOnce;
  const hadOwn = Object.prototype.hasOwnProperty.call(rt, "warnOnce");
  let failed: string | null = null;
  rt.warnOnce = (name, detail): void => {
    if (detail && /trigger thread threw:|trigger action threw:|thread killed|was killed|call depth exceeded|thread cap \(/.test(detail)) {
      failed ??= `${name}: ${detail}`;
    }
    original.call(rt, name, detail);
  };
  return () => {
    if (hadOwn) rt.warnOnce = original;
    else Reflect.deleteProperty(rt, "warnOnce");
    if (failed) throw new Error(`Map script initialization failed: ${failed}`);
  };
}
