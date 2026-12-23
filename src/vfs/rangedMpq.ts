import mpqParser from "mdx-m3-viewer/dist/cjs/parsers/mpq";
import MpqFile from "mdx-m3-viewer/dist/cjs/parsers/mpq/file";
import { decodeGameText } from "./gameText";
import { normalizeMpqPath, type DataSource } from "./types";

export interface MpqRangeReader {
  size: number;
  read(start: number, end: number): Promise<Uint8Array>;
  readSync(start: number, end: number): Uint8Array;
}
export interface RangedInstallFile { mpqReader?: MpqRangeReader }

// Storage only: retain the project's patched MPQ decrypt/Huffman/ADPCM codecs.
// Sources: mdx-m3-viewer's Archive.load/File.decode; docs/versions.md layering;
// compare against retail archives with tools/tests/android-mpq-check.cjs.
// Only top-level retail archives use this path; protected maps keep Archive.load.
export class RangedMpqDataSource implements DataSource {
  private archive = new mpqParser.Archive();
  private cache = new Map<MpqFile, number>();
  private pending = new Map<MpqFile, Promise<Uint8Array>>();
  private held = 0;
  // Ours: 12 MiB per archive, at most six archives. Not a game constant.
  private readonly budget = 12 * 1024 * 1024;
  private constructor(readonly label: string, private reader: MpqRangeReader) {}

  static async open(label: string, reader: MpqRangeReader): Promise<RangedMpqDataSource> {
    const source = new RangedMpqDataSource(label, reader);
    const header = await reader.read(0, Math.min(reader.size, 4096));
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    let at = -1;
    for (let i = 0; i + 32 <= header.length; i += 512) {
      if (view.getUint32(i, true) === 0x1a51504d) { at = i; break; }
    }
    if (at < 0 || view.getUint16(at + 12, true) !== 0) throw new Error(label + ': unsupported retail MPQ header');
    const shift = view.getUint16(at + 14, true);
    if (shift > 16) throw new Error(label + ': invalid sector size');
    const archive = source.archive;
    archive.readonly = true;
    archive.headerOffset = at;
    archive.sectorSize = 512 * 2 ** shift;
    const hashCount = view.getUint32(at + 24, true);
    const blockCount = view.getUint32(at + 28, true);
    if (!hashCount || hashCount > 1 << 20 || blockCount > 1 << 20) throw new Error(label + ': invalid MPQ tables');
    const table = async (offset: number, count: number): Promise<Uint8Array> => {
      const start = at + offset, end = start + count * 16;
      if (end > reader.size) throw new Error(label + ': truncated MPQ table');
      return reader.read(start, end);
    };
    archive.hashTable.load(await table(view.getUint32(at + 16, true), hashCount));
    archive.blockTable.load(await table(view.getUint32(at + 20, true), blockCount));
    for (const hash of archive.hashTable.entries) {
      const block = archive.blockTable.entries[hash.blockIndex];
      if (!block || archive.files[hash.blockIndex] || !(block.flags & 0x80000000)) continue;
      if (at + block.offset + block.compressedSize > reader.size) throw new Error(label + ': truncated MPQ file');
      archive.files[hash.blockIndex] = new MpqFile(archive, hash, block, null, null);
    }
    if (source.exists('(listfile)')) {
      const list = decodeGameText(await source.read('(listfile)'));
      archive.applyListfile(list.split(/\r\n|\n|\r/).filter(Boolean));
    }
    return source;
  }
  private file(path: string): MpqFile | null {
    return this.archive.get(path.replace(/\//g, '\\')) ?? this.archive.get(normalizeMpqPath(path));
  }
  exists(path: string): boolean { return this.file(path) !== null; }
  list(): string[] { return this.archive.getFileNames().filter(n => !n.startsWith('(')); }
  private remember(file: MpqFile, bytes: Uint8Array): Uint8Array {
    file.rawBuffer = null;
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
      const start = this.archive.headerOffset + file.block.offset;
      file.rawBuffer = this.reader.readSync(start, start + file.block.compressedSize);
    }
    return this.remember(file, file.bytes());
  }
  async read(path: string): Promise<Uint8Array> {
    const file = this.file(path);
    if (!file) throw new Error(this.label + ': file not found: ' + path);
    if (file.buffer) return this.remember(file, file.buffer);
    let job = this.pending.get(file);
    if (!job) {
      job = (async () => {
        const start = this.archive.headerOffset + file.block.offset;
        const raw = await this.reader.read(start, start + file.block.compressedSize);
        file.rawBuffer = raw;
        return this.remember(file, file.bytes());
      })();
      this.pending.set(file, job);
    }
    try { return await job; } finally { if (this.pending.get(file) === job) this.pending.delete(file); }
  }
}
