import type { CapacitorConfig } from "@capacitor/cli";

// Keep the old KXXY WebView origin: localStorage, IndexedDB and OPFS are keyed by it.
// The external browser reads this same dist from its own authenticated loopback origin.
const config: CapacitorConfig = {
  appId: "dev.openwar3.android",
  appName: "OpenWar3",
  webDir: "dist",
  android: { allowMixedContent: false, backgroundColor: "#000000" },
  server: { hostname: "appassets.androidplatform.net", androidScheme: "https" },
  plugins: { SystemBars: { hidden: true, initialViewportFitValueHint: "cover" } },
};

export default config;
