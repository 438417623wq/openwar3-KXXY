// Loading is outside the simulation clock (docs/replays.md): waiting must never step the world.
// These are host deadlines, not Warcraft III timings. A backgrounded WebView cannot draw a
// frame, so its time is not charged; every timer/listener/frame is removed on completion or exit.
export class LoadTimeoutError extends Error {}

export function loadFailure(stage: string, cause: unknown): Error {
  return new Error(`${stage}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
}

export function waitForLoad<T>(
  task: Promise<T>, stage: string, timeoutMs = 60_000, signal?: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const page = typeof document === "undefined" ? null : document;
    let remaining = timeoutMs;
    let began = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    const clean = (): void => {
      if (timer !== undefined) clearTimeout(timer);
      page?.removeEventListener("visibilitychange", visibility);
      signal?.removeEventListener("abort", abort);
    };
    const end = (error: unknown, value?: T): void => {
      if (finished) return;
      finished = true;
      clean();
      if (error !== null) reject(error);
      else resolve(value as T);
    };
    const arm = (): void => {
      if (page?.hidden || finished) return;
      began = performance.now();
      timer = setTimeout(() => end(new LoadTimeoutError(`${stage} did not finish within ${Math.round(timeoutMs / 1000)}s.`)), remaining);
    };
    const visibility = (): void => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
        remaining = Math.max(0, remaining - (performance.now() - began));
      }
      arm();
    };
    const abort = (): void => end(signal?.reason ?? new Error(`${stage} cancelled.`));
    // Attach both branches even if already cancelled: a late rejection must still be consumed.
    task.then((value) => end(null, value), (error) => end(loadFailure(stage, error)));
    if (signal?.aborted) return abort();
    signal?.addEventListener("abort", abort, { once: true });
    page?.addEventListener("visibilitychange", visibility);
    arm();
  });
}

/** A bounded frame-driven readiness check. Exceptions in the predicate reject the wait rather
 * than escaping from rAF and leaving its promise pending forever. */
export async function waitForFrames(
  ready: () => boolean, stage: string, timeoutMs: number, signal?: AbortSignal,
): Promise<void> {
  let frame = 0;
  const pending = new Promise<void>((resolve, reject) => {
    const poll = (): void => {
      try {
        if (ready()) { resolve(); return; }
        frame = requestAnimationFrame(poll);
      } catch (error) { reject(error); }
    };
    frame = requestAnimationFrame(poll);
  });
  try { await waitForLoad(pending, stage, timeoutMs, signal); }
  finally { cancelAnimationFrame(frame); }
}
