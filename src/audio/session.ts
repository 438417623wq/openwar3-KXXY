// The page's sound on the iPhone (docs/ios.md, "声音").
//
// WebKit works out an app's audio session from what the page plays. A page whose sound is all
// WebAudio is `ambient` unless it says otherwise (Audio Session API §6.1: "An AudioContext is an
// element … Its default type is ambient"), and on iOS an ambient session follows the Ring/Silent
// switch: a game with the switch on silent is silent whatever its media volume. The 0.4.30 shell
// declared nothing, and its AudioContext was first made after the install had loaded — past the
// tap that started the game, the moment WebKit takes as the gesture. Three things here, none of
// them the Android app's business, whose WebView has none of this:
//
//   - the page declares that it plays (Audio Session API, WebKit since Safari 16.4);
//   - the launcher makes the one AudioContext inside the tap, for the sound board to take over;
//   - after an interruption (a call, another app's audio), the session coming back wakes the board.

interface AudioSessionLike { type: string; state?: string; addEventListener?(type: 'statechange', fn: () => void): void; removeEventListener?(type: 'statechange', fn: () => void): void }

const session = (): AudioSessionLike | null =>
  (navigator as Navigator & { audioSession?: AudioSessionLike }).audioSession ?? null;

/** Say that this page plays, so the silent switch does not mute it. False where the API is absent. */
export function declarePlayback(): boolean {
  const s = session();
  if (!s) return false;
  try { s.type = 'playback'; } catch { return false; }
  return true;
}

let primed: AudioContext | null = null;

/** The context made in the tap, for the one board that will own it. Null when nobody primed one
 * (every host but the iPhone), in which case the board makes its own as it always did. */
export function takePrimedAudioContext(): AudioContext | null {
  const ctx = primed;
  primed = null;
  return ctx;
}

/** Make the page's AudioContext now, inside a user's tap, and ask for it to run. */
export function primeAudio(): void {
  declarePlayback();
  if (primed) return;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  const ctx: AudioContext | null = (() => { try { return new Ctor(); } catch { return null; } })();
  if (!ctx) return;
  primed = ctx;
  if (ctx.state !== 'running') void ctx.resume().catch(() => {});
}

/** Call `wake` whenever an interrupted session is active again. Returns how to stop listening. */
export function onResume(wake: () => void): () => void {
  const s = session();
  if (!s?.addEventListener || !s.removeEventListener) return () => {};
  const handler = (): void => { if (s.state === 'active') wake(); };
  s.addEventListener('statechange', handler);
  return () => s.removeEventListener!('statechange', handler);
}
