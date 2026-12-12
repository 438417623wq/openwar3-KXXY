import type { FileUrl } from './remoteInstall';
import { rangedInstallFile } from './rangedInstall';

export const ANDROID_INSTALL_BASE = '/_ow3install';

/** Compatibility entry point for the KXXY WebView and its loopback browser.
 * Their native bridge and offset/length protocol stay unchanged. */
export function androidMpqFile(url: FileUrl, name: string, size: number): File {
  return rangedInstallFile(url, name, size);
}
