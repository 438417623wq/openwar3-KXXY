import type { CapacitorConfig } from "@capacitor/cli";

// Keep the old KXXY WebView origin: localStorage, IndexedDB and OPFS are keyed by it.
// The external browser reads this same dist from its own authenticated loopback origin.
const config: CapacitorConfig = {
  appId: "dev.openwar3.android",
  appName: "OpenWar3",
  webDir: "dist",
  android: {
    // The page is served from https://appassets.androidplatform.net (the old KXXY origin —
    // localStorage, IndexedDB and OPFS are keyed by it). WebGL, OPFS and the install's ranged
    // fetches all work on this secure origin.
    allowMixedContent: false,
    backgroundColor: "#000000",
  },
  server: {
    hostname: "appassets.androidplatform.net",
    androidScheme: "https",
  },
  // A profiling build (OW3_PERF_CONSOLE=1, src/dev/perfLog.ts) prints to logcat in release too.
  ...(process.env.OW3_PERF_CONSOLE ? { loggingBehavior: "production" as const } : {}),
  plugins: {
    // A game is the whole screen: no status or navigation bar (MainActivity also keeps them
    // hidden), and the page is laid out under the camera cutout too — index.html's
    // `viewport-fit=cover`, which a WebView from Chromium 140 on honours. Without it the WebView
    // stopped short of the cutout and left a grey strip down that edge in landscape.
    SystemBars: {
      hidden: true,
      initialViewportFitValueHint: "cover",
    },
  },
};

export default config;
