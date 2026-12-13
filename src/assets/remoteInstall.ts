import type { ByteReader, CascFiles } from "../vfs/casc";
import { decodeGameText } from "../vfs/gameText";
import type { MapFingerprint, MapListing } from "./mapCatalog";

// An install read over URLs rather than off a picked folder.
//
// Two callers want exactly this and must not answer it differently: the `?dev` boot, which
// fetches the developer's install from the dev server (src/dev/devBoot.ts), and the DESKTOP app,
// which fetches the player's own through its `ow3-install://` scheme (src/assets/nativeInstall.ts).
// Same manifest, same two routes, same ranged reads — so the fetching lives here once and each
// caller brings only its own URL shape.
//
// The one thing that is NOT here is which files to fetch: the dev boot wants a named map or
// twenty of them, and the desktop app wants the player's whole folder. That is the caller's.

/** What a served install says it holds. Built by `enumerateInstall` (electron/install.mjs);
 *  paths speak WC3's `\` separator so they can key `InstallFiles` verbatim. */
export interface InstallManifest extends MapListing {
  archives: string[];
  /** Actual archive names → byte lengths. Required for the iPhone's ranged MPQ handles. */
  sizes?: Record<string, number>;
  /** Present when the install is 1.30+ (issue #102); null for an MPQ-era one. */
  casc: CascManifest | null;
  /** The folder's own `CustomKeys.txt`, as an install-relative path — or null when it has
   *  none (issue #142). A loose file the PLAYER writes, so it is named rather than assumed:
   *  a folder with no such file is the normal case. */
  customKeys: string | null;
}

export interface CascManifest {
  buildInfo: string;
  config: string[];
  idx: string[];
  /** `data.NNN` → its path, so the browser can range-read it. */
  data: Record<number, string>;
}

/** Builds the URL that serves one install-relative path. */
export type FileUrl = (path: string) => string;

const baseName = (path: string): string => path.split("\\").pop() ?? path;

export async function fetchInstallFile(url: FileUrl, path: string): Promise<File> {
  const res = await fetch(url(path));
  if (!res.ok) throw new Error(`${path}: ${res.status} ${res.statusText}`);
  return new File([await res.blob()], baseName(path));
}

export const fetchInstallBytes = async (url: FileUrl, path: string): Promise<Uint8Array> =>
  new Uint8Array(await (await fetchInstallFile(url, path)).arrayBuffer());

export const fetchInstallText = async (url: FileUrl, path: string): Promise<string> =>
  (await fetchInstallFile(url, path)).text();

/** …and one read as a Warcraft III DATA file (vfs/gameText.ts), whose player may have saved it as
 *  ANSI — assets/opfs.ts `readGameText` is the picker's half of the same rule. */
export const fetchInstallGameText = async (url: FileUrl, path: string): Promise<string> =>
  decodeGameText(await fetchInstallBytes(url, path));

/** Validate half-open byte ranges before doing any I/O. */
export function checkInstallRange(path: string, size: number, start: number, end: number): void {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end > size) {
    throw new Error(`${path}: invalid archive byte range [${start},${end}) of ${size}`);
  }
}

/** MPQ offset/length is a distinct 200 resource; a CASC range is partial content. */
export function isInstallSlice(status: number, header: (key: string) => string | null, length: number, contentRange: string | null = null): boolean {
  const declared = header("content-length");
  return status === (contentRange === null ? 200 : 206) && header("content-range") === contentRange &&
    (declared === null || (/^\d+$/.test(declared) && Number(declared) === length));
}

/** A server ignoring a slice could send gigabytes. Reject its headers before consuming the
 *  body and, even without Content-Length, never buffer more than the requested bytes. */
export async function readInstallSlice(res: Response, path: string, length: number, contentRange?: string): Promise<Uint8Array> {
  if (!isInstallSlice(res.status, (key) => res.headers.get(key), length, contentRange)) {
    void res.body?.cancel().catch(() => {});
    throw new Error(`${path}: invalid range response (${res.status}, expected ${contentRange ?? `${length} bytes`})`);
  }
  const stream = res.body?.getReader();
  if (!stream) throw new Error(`${path}: missing range response body`);
  const bytes = new Uint8Array(length);
  let at = 0;
  try {
    for (;;) {
      const { done, value } = await stream.read();
      if (done) break;
      if (value.length > length - at) {
        void stream.cancel().catch(() => {});
        throw new Error(`${path}: oversized range response`);
      }
      bytes.set(value, at);
      at += value.length;
    }
  } finally { stream.releaseLock(); }
  if (at !== length) throw new Error(`${path}: truncated range response`);
  return bytes;
}

/** A CASC `data.NNN`, often a gigabyte (docs/casc.md). The desktop scheme and dev server
 *  take an HTTP Range header; the iPhone advertises query ranges on HEAD instead. */
export async function rangedReader(url: FileUrl, path: string, requireQuery = false): Promise<ByteReader> {
  const file = url(path);
  const head = await fetch(file, { method: "HEAD" });
  if (!head.ok) throw new Error(`${path}: ${head.status} ${head.statusText}`);
  if (head.headers.get("x-ow3-ranges") !== "query") {
    if (requireQuery) throw new Error(`${path}: missing query range support`);
    // No query contract was advertised: leave the desktop scheme and dev server's
    // ordinary HEAD + HTTP Range path alone (electron/install.mjs).
    return {
      size: Number(head.headers.get("content-length") ?? 0),
      slice: async (start, end) => {
        const res = await fetch(file, { headers: { Range: `bytes=${start}-${end - 1}` } });
        if (!res.ok) throw new Error(`${path} [${start},${end}): ${res.status}`);
        return new Uint8Array(await res.arrayBuffer());
      },
    };
  }
  // Content-Length may describe the empty HEAD body, not the file.
  const rawSize = head.headers.get("x-ow3-size");
  const size = Number(rawSize);
  if (head.status !== 200 || !rawSize || !/^\d+$/.test(rawSize) || !Number.isSafeInteger(size) || size <= 0) {
    throw new Error(`${path}: invalid data file size`);
  }
  return {
    size,
    slice: async (start, end) => {
      checkInstallRange(path, size, start, end);
      if (start === end) return new Uint8Array();
      const range = `${start}-${end - 1}`;
      const res = await fetch(`${file}${file.includes("?") ? "&" : "?"}range=${range}`);
      return readInstallSlice(res, path, end - start, `bytes ${range}/${size}`);
    },
  };
}

/** The CASC pieces the mount needs. The `data.NNN` files stay remote and ranged. */
export async function fetchCasc(url: FileUrl, manifest: CascManifest, requireQuery = false): Promise<CascFiles> {
  const casc: CascFiles = {
    buildInfo: await fetchInstallText(url, manifest.buildInfo),
    config: new Map(),
    idx: new Map(),
    data: new Map(),
  };
  const key = (p: string): string => baseName(p).toLowerCase();
  for (const p of manifest.config) casc.config.set(key(p), await fetchInstallText(url, p));
  for (const p of manifest.idx) casc.idx.set(key(p), await fetchInstallBytes(url, p));
  for (const [n, p] of Object.entries(manifest.data)) casc.data.set(Number(n), await rangedReader(url, p, requireQuery));
  return casc;
}

const lazyInvalidators = new WeakMap<File, () => void>();
/** A parse failure can be a partially written file too. Allow the next visit to retry bytes. */
export function invalidateLazyMapFile(file: File): void { lazyInvalidators.get(file)?.(); }

/**
 * A map file that has not been read yet.
 *
 * The browser's own folder picker hands back `File`s that are HANDLES — nothing is in memory
 * until somebody asks — and an install's `Maps\` folder is hundreds of files (209 on the
 * developer's), so fetching them all to put names in a list would read a few hundred megabytes
 * at boot to show a list of names. The screens ask a map for `name` and, once it is highlighted
 * or played, `arrayBuffer()`; this answers the first from the manifest and defers the second.
 *
 * It is a `File` to its callers and not one underneath, which is the honest way round: making a
 * real `File` requires the bytes, and having the bytes is the thing being avoided.
 */
export function lazyMapFile(url: FileUrl, path: string, meta?: MapFingerprint): File {
  const name = baseName(path);
  let bytes: Promise<ArrayBuffer> | null = null;
  const load = (): Promise<ArrayBuffer> => {
    if (bytes) return bytes;
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 30000);
    const revision = meta && meta.size >= 0 && meta.mtime > 0 ? `&mapSize=${meta.size}&mapMtime=${meta.mtime}` : "";
    const request = fetch(url(path) + revision, { cache: "no-store", signal: abort.signal }).then(async (res) => {
      if (!res.ok) throw new Error(`${path}: ${res.status} ${res.statusText}`);
      const body = await res.arrayBuffer();
      if (meta && meta.size >= 0 && body.byteLength !== meta.size) throw new Error(path + '：读取时文件已更改，请刷新地图列表。');
      return body;
    }).finally(() => clearTimeout(timeout));
    bytes = request;
    void request.catch(() => { if (bytes === request) bytes = null; });
    return request;
  };
  const stub = {
    name,
    size: meta?.size ?? 0,
    type: "",
    lastModified: meta?.mtime ?? 0,
    webkitRelativePath: path,
    arrayBuffer: load,
    bytes: async () => new Uint8Array(await load()),
    text: async () => new TextDecoder().decode(await load()),
    slice: (start?: number, end?: number) => new Blob([]).slice(start, end),
    stream: () => new Blob([]).stream(),
  };
  const file = stub as unknown as File;
  lazyInvalidators.set(file, () => { bytes = null; });
  return file;
}
