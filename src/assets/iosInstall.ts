import type { MpqRangeReader, RangedInstallFile } from "../vfs/rangedMpq";
import { checkInstallRange, isInstallSlice, readInstallSlice, type FileUrl } from "./remoteInstall";

/** The iPhone's local /file route serves offset+length as a distinct 200 response (docs/ios.md).
 *  Only the manifest supplies the archive size; probing it with an ordinary GET is never safe. */
export function iosMpqFile(url: FileUrl, name: string, size: number): File & RangedInstallFile {
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error(`${name}: invalid archive size`);
  const file = url(name);
  const sliceUrl = (start: number, end: number): string => {
    checkInstallRange(name, size, start, end);
    return `${file}&offset=${start}&length=${end - start}`;
  };
  const mpqReader: MpqRangeReader = {
    size,
    read: async (start, end) => {
      const slice = sliceUrl(start, end);
      if (start === end) return new Uint8Array();
      return readInstallSlice(await fetch(slice), name, end - start);
    },
    readSync: (start, end) => {
      const slice = sliceUrl(start, end);
      if (start === end) return new Uint8Array();
      // Synchronous XHR on the main thread cannot set responseType. x-user-defined
      // preserves the high bytes as U+F780…F7FF; their low eight bits are the file's.
      const xhr = new XMLHttpRequest();
      xhr.open("GET", slice, false);
      xhr.overrideMimeType("text/plain; charset=x-user-defined");
      xhr.send();
      const length = end - start;
      if (!isInstallSlice(xhr.status, (key) => xhr.getResponseHeader?.(key) ?? null, length) || xhr.responseText.length !== length) {
        throw new Error(`${name}: synchronous range read failed`);
      }
      const text = xhr.responseText, bytes = new Uint8Array(length);
      for (let i = 0; i < length; i++) {
        const code = text.charCodeAt(i);
        if (code > 255 && (code < 0xf780 || code > 0xf7ff)) throw new Error(`${name}: invalid binary range response`);
        bytes[i] = code & 255;
      }
      return bytes;
    },
  };
  // PickedInstall also holds maps (real Files). Unlike a lazy map, an archive must NOT
  // carry a whole-file GET that a caller could accidentally trigger.
  const unsupported = (): never => { throw new Error(`${name}: use the MPQ range reader`); };
  const whole = async (): Promise<never> => unsupported();
  return { name, size, type: "", lastModified: 0, webkitRelativePath: name,
    arrayBuffer: whole, bytes: whole, text: whole, slice: unsupported, stream: unsupported, mpqReader };
}
