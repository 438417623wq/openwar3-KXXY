/** Keep the phone's resource service available while its browser page is visible.
 * The native service's wake lock expires after 60 s without activity, so this must
 * also run while a match has all its assets cached. Page Visibility + pagehide /
 * pageshow stop background heartbeats and resume a page restored from bfcache.
 * This is transport lifetime only; no game state or simulation timers are changed.
 */
export function keepAndroidBrowserServiceAlive(): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  let pending: AbortController | undefined;
  const ping = (): void => {
    if (document.hidden || pending) return;
    const request = new AbortController();
    pending = request;
    const timeout = setTimeout(() => request.abort(), 5000);
    void fetch('/browser/active', { cache: 'no-store', signal: request.signal })
      .catch(() => { /* The load gate reports resource failures; a heartbeat may retry. */ })
      .finally(() => { clearTimeout(timeout); if (pending === request) pending = undefined; });
  };
  const stop = (): void => {
    clearInterval(timer); timer = undefined;
    pending?.abort(); pending = undefined;
  };
  const resume = (): void => {
    stop();
    if (!document.hidden) { ping(); timer = setInterval(ping, 15000); }
  };
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', resume);
  resume();
  return () => {
    stop();
    document.removeEventListener('visibilitychange', resume);
    window.removeEventListener('pagehide', stop);
    window.removeEventListener('pageshow', resume);
  };
}
