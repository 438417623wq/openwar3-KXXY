import { lazyMapFile, type FileUrl } from './remoteInstall';
import type { MpqRangeReader, RangedInstallFile } from '../vfs/rangedMpq';

function checkRange(start: number, end: number, size: number): void {
  if (!Number.isSafeInteger(size) || size < 0 || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end > size) {
    throw new Error('Invalid archive byte range');
  }
}

function sliceUrl(url: string, start: number, end: number, size: number): string {
  checkRange(start, end, size);
  // The full file URL already has its path query. The native hosts and the browser
  // install route serve offset/length as an ordinary, exact 200 response. A Range
  // header would skip twice on the intercepted WebView stream (docs/android.md).
  return `${url}&offset=${start}&length=${end - start}`;
}

/** Read exactly [start, end) from a full install file URL (including its path query).
 * rawBytes is synchronous (docs/casc.md); x-user-defined preserves every byte,
 * including 0x80..0xff, without a base64 copy. The VFS bounds its decoded cache. */
export function syncInstallSlice(url: string, start: number, end: number, size: number): Uint8Array {
  const part = sliceUrl(url, start, end, size);
  if (start === end) return new Uint8Array();
  const xhr = new XMLHttpRequest();
  xhr.open('GET', part, false);
  xhr.overrideMimeType('text/plain; charset=x-user-defined');
  xhr.send();
  if (xhr.status !== 200 || xhr.responseText.length !== end - start) throw new Error(`${url}: synchronous range read failed`);
  return Uint8Array.from(xhr.responseText, ch => ch.charCodeAt(0) & 255);
}

/** Synchronous browser reads must not use the SW URL: synchronous XHR was observed
 * bypassing its fetch handler. tools/browser-check.ts tests the Blob path instead. Give
 * each bounded slice its own local Blob URL; ordinary 200 needs no Range support.
 * x-user-defined retains all bytes, and finally releases the URL even on failure. */
export function browserFileSlice(blob: Blob, start: number, end: number): Uint8Array {
  checkRange(start, end, blob.size);
  if (start === end) return new Uint8Array();
  const url = URL.createObjectURL(blob.slice(start, end));
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, false);
    xhr.overrideMimeType('text/plain; charset=x-user-defined');
    xhr.send();
    if (xhr.status !== 200 || xhr.responseText.length !== end - start) throw new Error('Local Blob synchronous range read failed');
    return Uint8Array.from(xhr.responseText, ch => ch.charCodeAt(0) & 255);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A lazy install file with the ranged MPQ reader used by native and browser hosts.
 * The size comes from the manifest, never a whole-archive GET. The existing File
 * facade stays lazy; the MPQ mount uses mpqReader rather than arrayBuffer(). */
export function rangedInstallFile(url: FileUrl, name: string, size: number, readSync?: MpqRangeReader['readSync']): File {
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error(`${name}: invalid archive size`);
  const fileUrl = url(name);
  const reader: MpqRangeReader = {
    size,
    read: async (start, end) => {
      const part = sliceUrl(fileUrl, start, end, size);
      if (start === end) return new Uint8Array();
      const res = await fetch(part);
      if (res.status !== 200) throw new Error(`${name}: range read failed (${res.status})`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length !== end - start) throw new Error(`${name}: truncated read`);
      return bytes;
    },
    readSync: readSync ?? ((start, end) => syncInstallSlice(fileUrl, start, end, size)),
  };
  const file = lazyMapFile(url, name) as File & RangedInstallFile;
  file.mpqReader = reader;
  return file;
}
