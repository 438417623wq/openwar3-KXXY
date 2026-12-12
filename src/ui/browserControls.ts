import { BrowserOverlay } from './kxxy/browserOverlay';
import { IOS_BROWSER_SNAPSHOT, IOS_CONTROL_ICONS } from './kxxy/iosDefaults';
import { isAndroidBrowser } from '../platform/kxxy';
import type { NativeEvent } from './androidTouch';
import type { BrowserSnapshot, ControlIcon } from './kxxy/overlayModel';
import './browserControls.css';

export async function createBrowserControls(send: (event: NativeEvent) => void) {
  if (isAndroidBrowser()) {
    // The loopback service: the native controls' own book, catalog and pictures, read from Java.
    const responses = await Promise.all([fetch('/browser/state.json'), fetch('/browser/icons.json')]);
    if (responses.some(response => !response.ok)) throw new Error('浏览器会话已结束，请回到应用重新打开。');
    const [snapshot, icons] = await Promise.all(responses.map(response => response.json())) as [BrowserSnapshot, ControlIcon[]];
    return new BrowserOverlay(snapshot, icons, send);
  }
  // The iPhone has no Java behind its WebView to ask. The same book, catalog, themes and icons were
  // generated from the KXXY sources into the bundle (tools/kxxy-ios-defaults.mjs), so the floating
  // layer opens with what the APK's native one does.
  return new BrowserOverlay(IOS_BROWSER_SNAPSHOT, [...IOS_CONTROL_ICONS], send);
}
