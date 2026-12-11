import mpqParser from "mdx-m3-viewer/dist/cjs/parsers/mpq";
import { FILE_EXISTS, MAGIC } from "mdx-m3-viewer/dist/cjs/parsers/mpq/constants";
import MpqFile from "mdx-m3-viewer/dist/cjs/parsers/mpq/file";
import { decodeGameText } from "./gameText";
import { normalizeMpqPath, type DataSource } from "./types";

/** Both reads return exactly [start, end); rawBytes() needs the synchronous one. */
export interface MpqRangeReader {
  readonly size: number;
  read(start: number, end: number): Promise<Uint8Array>;
  readSync(start: number, end: number): Uint8Array;
}
export interface RangedInstallFile { mpqReader?: MpqRangeReader }

// Storage only: mdx-m3-viewer's Archive.load / File.decode still own the hash lookup,
// decryption and patched Huffman/ADPCM codecs. Only retail top-level archives take this
// path; nested archives and protected maps keep the ordinary parser (docs/versions.md).
export class RangedMpqDataSource implements DataSource {
  private archive = new mpqParser.Archive();
  private cache = new Map<MpqFile, number>();
  private pending = new Map<MpqFile, Promise<Uint8Array>>();
  private held = 0;
  // Ours: 12 MiB of decoded files per archive, at most six archives.
  private readonly budget = 12 * 1024 * 1024;
  private constructor(readonly label: string, private reader: MpqRangeReader) {}

  private exact(bytes: Uint8Array, length: number): Uint8Array {
    if (bytes.byteLength !== length) throw new Error(`${this.label}: incorrect MPQ read length`);
    // File.decode's sector offsets start at byte zero of the backing buffer. A reader may
    // legitimately hand back a subarray instead of a freshly allocated buffer.
    return bytes.byteOffset === 0 && bytes.buffer.byteLength === length ? bytes : new Uint8Array(bytes);
  }

  private async range(start: number, end: number): Promise<Uint8Array> {
    return this.exact(await this.reader.read(start, end), end - start);
  }

  static async open(label: string, reader: MpqRangeReader): Promise<RangedMpqDataSource> {
    if (!Number.isSafeInteger(reader.size) || reader.size <= 0) throw new Error(`${label}: invalid archive size`);
    const source = new RangedMpqDataSource(label, reader);
    const header = await source.range(0, Math.min(reader.size, 4096));
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    let at = -1;
    for (let i = 0; i + 32 <= header.length; i += 512) {
      if (view.getUint32(i, true) === MAGIC) { at = i; break; }
    }
    if (at < 0 || view.getUint16(at + 12, true) !== 0) throw new Error(`${label}: unsupported retail MPQ header`);
    const shift = view.getUint16(at + 14, true);
    if (shift > 16) throw new Error(`${label}: invalid MPQ sector size`);
    const archive = source.archive;
    archive.readonly = true;
    archive.headerOffset = at;
    archive.sectorSize = 512 * 2 ** shift;
    const hashCount = view.getUint32(at + 24, true), blockCount = view.getUint32(at + 28, true);
    if (!hashCount || hashCount > 1 << 20 || blockCount > 1 << 20) throw new Error(`${label}: invalid MPQ tables`);
    const table = (offset: number, count: number): Promise<Uint8Array> => {
      const start = at + offset, end = start + count * 16;
      if (end > reader.size) throw new Error(`${label}: truncated MPQ table`);
      return source.range(start, end);
    };
    archive.hashTable.load(await table(view.getUint32(at + 16, true), hashCount));
    archive.blockTable.load(await table(view.getUint32(at + 20, true), blockCount));
    for (const hash of archive.hashTable.entries) {
      const block = archive.blockTable.entries[hash.blockIndex];
      if (!block || archive.files[hash.blockIndex] || !(block.flags & FILE_EXISTS)) continue;
      if (at + block.offset + block.compressedSize > reader.size) throw new Error(`${label}: truncated MPQ file`);
      archive.files[hash.blockIndex] = new MpqFile(archive, hash, block, null, null);
    }
    if (source.exists("(listfile)")) {
      const list = decodeGameText(await source.read("(listfile)"));
      archive.applyListfile(list.split(/\r\n|\n|\r/).filter(Boolean));
    }
    return source;
  }

  private file(path: string): MpqFile | null {
    const written = path.replace(/\//g, "\\"), stripped = normalizeMpqPath(path);
    return this.archive.get(written) ?? (written !== stripped ? this.archive.get(stripped) : null);
  }
  exists(path: string): boolean { return this.file(path) !== null; }
  list(): string[] { return this.archive.getFileNames().filter((n) => !n.startsWith("(")); }

  private remember(file: MpqFile): Uint8Array {
    const bytes = file.bytes();
    this.held -= this.cache.get(file) ?? 0;
    this.cache.delete(file);
    this.cache.set(file, bytes.byteLength);
    this.held += bytes.byteLength;
    while (this.held > this.budget && this.cache.size) {
      const [old, size] = this.cache.entries().next().value!;
      this.cache.delete(old); this.held -= size; old.buffer = null;
    }
    return bytes;
  }

  rawBytes(path: string): Uint8Array | null {
    const file = this.file(path);
    if (!file) return null;
    if (!file.buffer) {
      const start = this.archive.headerOffset + file.block.offset, size = file.block.compressedSize;
      file.rawBuffer = this.exact(this.reader.readSync(start, start + size), size);
    }
    return this.remember(file);
  }

  async read(path: string): Promise<Uint8Array> {
    const file = this.file(path);
    if (!file) throw new Error(`${this.label}: file not found: ${path}`);
    if (file.buffer) return this.remember(file);
    let job = this.pending.get(file);
    if (!job) {
      const start = this.archive.headerOffset + file.block.offset;
      job = this.range(start, start + file.block.compressedSize).then((raw) => {
        if (!file.buffer) file.rawBuffer = raw; // a sync read may have filled it meanwhile
        return this.remember(file);
      });
      this.pending.set(file, job);
    }
    try { return await job; } finally { if (this.pending.get(file) === job) this.pending.delete(file); }
  }
}
