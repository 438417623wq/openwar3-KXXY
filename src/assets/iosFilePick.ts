import type { PickedInstall } from './opfs';
import { checkInstallRange } from './remoteInstall';
import { isMpqEraInstall, MPQ_ERA_ORDER } from '../vfs/mpqEra';
import type { MpqRangeReader, RangedInstallFile } from '../vfs/rangedMpq';

// A Files multi-selection grants individual Files, independently of UIDocumentPicker's
// folder grant. Both picker and OPFS Files use slices: the VFS must never
// fall back to arrayBuffer() on a whole retail archive, even on a small-memory iPhone.
function rangedFile(file: File): File & RangedInstallFile {
  const { name, size } = file;
  const slice = (start: number, end: number): Blob => {
    checkInstallRange(name, size, start, end);
    return file.slice(start, end, 'text/plain;charset=x-user-defined');
  };
  const reader: MpqRangeReader = {
    size,
    async read(start, end) {
      const bytes = new Uint8Array(await slice(start, end).arrayBuffer());
      if (bytes.length !== end - start) throw new Error(`${name}：文件读取不完整，请重新选择。`);
      return bytes;
    },
    readSync(start, end) {
      // Synchronous VFS lookups need a synchronous slice too. Revoke each temporary
      // URL immediately so the browser can release the previous slice during a match.
      const blob = slice(start, end);
      if (!blob.size) return new Uint8Array();
      const url = URL.createObjectURL(blob);
      try {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url, false);
        xhr.overrideMimeType('text/plain; charset=x-user-defined');
        xhr.send();
        const text = xhr.responseText;
        if (xhr.status !== 200 || text.length !== end - start) throw new Error(`${name}：无法分段读取，请重新选择。`);
        const bytes = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++) {
          const code = text.charCodeAt(i);
          if (code > 255 && (code < 0xf780 || code > 0xf7ff)) throw new Error(`${name}：分段读取格式错误。`);
          bytes[i] = code & 255;
        }
        return bytes;
      } finally { URL.revokeObjectURL(url); }
    },
  };
  return Object.assign(file, { mpqReader: reader });
}

export function iosPickedArchives(selected: readonly File[]): PickedInstall {
  const files = new Map<string, File>();
  for (const file of selected) {
    const name = file.name.toLowerCase();
    if (!(MPQ_ERA_ORDER as readonly string[]).includes(name)) continue;
    if (files.has(name)) throw new Error(`重复选择了 ${file.name}，请只选择同一个版本的文件。`);
    if (!file.size) throw new Error(`${file.name} 为空，请先将完整文件保存到本机。`);
    files.set(name, rangedFile(file));
  }
  if (!isMpqEraInstall(files.keys())) throw new Error('请一次选中游戏根目录的全部 MPQ 文件，至少要有 War3.mpq 和 War3x.mpq。');
  return { files, casc: null, customKeys: null };
}

// Build 19's GameViewController keeps the same loopback port and WKWebsiteDataStore.
// Store only a generation pointer in localStorage. OPFS holds the player's files, and
// a failed replacement never switches the pointer to a partially written directory.
const CACHE = 'ow3.ios.mpq.v1';
const generation = /^ow3-mpq-[a-f0-9-]{36}$/;

function savedBatch(): { dir: string; sizes: Record<string, number> } | null {
  try {
    const record = JSON.parse(localStorage.getItem(CACHE) ?? 'null');
    return record && generation.test(record.dir) && record.sizes ? record : null;
  } catch { return null; }
}

export const canCacheArchives = (): boolean => typeof navigator !== 'undefined' &&
  typeof navigator.storage?.getDirectory === 'function' && typeof crypto?.randomUUID === 'function';

async function readBatch(dir: FileSystemDirectoryHandle, sizes: Record<string, number>): Promise<PickedInstall> {
  const files: File[] = [];
  for (const name of MPQ_ERA_ORDER) {
    if (!Object.hasOwn(sizes, name)) continue;
    const file = await (await dir.getFileHandle(name)).getFile();
    if (file.size !== sizes[name]) throw new Error('本机 MPQ 副本不完整。');
    files.push(file);
  }
  return iosPickedArchives(files);
}

export async function cachedArchives(): Promise<PickedInstall | null> {
  const saved = savedBatch();
  if (!saved || !canCacheArchives()) return null;
  const root = await navigator.storage.getDirectory();
  return readBatch(await root.getDirectoryHandle(saved.dir), saved.sizes);
}

export function forgetCachedArchives(): void {
  const saved = savedBatch();
  if (!saved) return;
  localStorage.removeItem(CACHE);
  void navigator.storage.getDirectory().then(root => root.removeEntry(saved.dir, { recursive: true })).catch(() => {});
}

export async function cacheArchives(install: PickedInstall, progress: (part: number) => void,
                                    current: () => boolean): Promise<PickedInstall> {
  const old = savedBatch(), root = await navigator.storage.getDirectory();
  const dir = 'ow3-mpq-' + crypto.randomUUID();
  const dest = await root.getDirectoryHandle(dir, { create: true });
  const sizes: Record<string, number> = {};
  const total = [...install.files.values()].reduce((sum, file) => sum + file.size, 0);
  let copied = 0;
  try {
    for (const [name, file] of install.files) {
      const handle = await dest.getFileHandle(name, { create: true });
      const out = await handle.createWritable();
      try {
        for (let at = 0; at < file.size;) {
          if (!current()) throw new Error('导入已取消。');
          const part = file.slice(at, at + 4 * 1024 * 1024);
          await out.write(await part.arrayBuffer());
          at += part.size; copied += part.size; progress(copied / total);
        }
        await out.close();
      } catch (error) { await out.abort().catch(() => {}); throw error; }
      sizes[name] = file.size;
    }
    const saved = await readBatch(dest, sizes);
    if (!current()) throw new Error('导入已取消。');
    localStorage.setItem(CACHE, JSON.stringify({ dir, sizes }));
    if (old) void root.removeEntry(old.dir, { recursive: true }).catch(() => {});
    return saved;
  } catch (error) {
    await root.removeEntry(dir, { recursive: true }).catch(() => {});
    throw error;
  }
}
