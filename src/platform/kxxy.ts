/** The authenticated loopback page served by BrowserGameService. A plain mobile browser
 * still uses OpenWar3's touch controls; only the service injects this marker. */
export const isAndroidBrowser = (): boolean => typeof window !== 'undefined' &&
  location.hostname === '127.0.0.1' && !!document.querySelector('meta[name="ow3-android-browser"]');

/** The iPhone shell (ios/OpenWar3). It hands the page `ow3native` at document start, before any
 * module here is evaluated, so this is already true when touchControls.ts asks. */
export const isIOSApp = (): boolean => typeof window !== 'undefined' &&
  (window as Window & { ow3native?: { platform?: string } }).ow3native?.platform === 'ios';

/** A desktop browser asked for the KXXY layer (`?kxxy`): the same launcher-less path the iPhone
 * takes, with the bundled defaults, so the controls can be checked without a phone. A test
 * switch like `?touch`; the app never navigates with it. */
export const wantsKxxyControls = (): boolean => typeof window !== 'undefined' &&
  new URLSearchParams(location.search).has('kxxy');

/** Only the APK WebView and its marked loopback page serve the Android install. */
export const isAndroidKxxyHost = (): boolean => typeof window !== 'undefined' &&
  ((location.origin === 'https://appassets.androidplatform.net' && 'AndroidHost' in window) || isAndroidBrowser());

/** The KXXY hosts supply their own input layer. Decide before touchControls.ts installs
 * its window capture listeners, or the first tap never reaches the floating ball. */
export const usesKxxyControls = (): boolean => isAndroidKxxyHost() || isIOSApp() || wantsKxxyControls();
