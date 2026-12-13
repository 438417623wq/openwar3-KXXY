// Install map reconciliation, independent of the VFS and the native bridge. The loader
// supplies archive fallbacks; native refresh supplies loose files. As in vfs/loader.ts,
// a loose file wins at the same full, case-insensitive path, never by its basename.
export interface MapFingerprint { size: number; mtime: number }
export interface MapListing {
  maps: string[];
  mapMeta?: Record<string, MapFingerprint>;
  sourceId?: string;
  lastImport?: { path: string; token: string } | null;
}
interface Entry { path: string; file: File; fingerprint?: MapFingerprint }
const keyOf = (path: string): string => path.replace(/\//g, "\\").toLowerCase();
export const isLooseMapPath = (path: string): boolean => /^maps\\.*\.(w3m|w3x)$/i.test(path);
export const isLooseCampaignPath = (path: string): boolean => /^campaigns\\[^\\]+\.w3n$/i.test(path);

export class MapCatalog {
  private loose = new Map<string, Entry>();
  private fallback = new Map<string, Entry>();
  private bindings = new WeakMap<Map<string, File>, Map<string, Entry>>();

  constructor(listing: MapListing, files: ReadonlyMap<string, File>) {
    for (const path of listing.maps) {
      const file = files.get(path);
      if (file) this.loose.set(keyOf(path), { path, file, fingerprint: listing.mapMeta?.[path] });
    }
  }

  setFallbacks(files: ReadonlyMap<string, File>): void {
    this.fallback = new Map([...files].map(([path, file]) => [keyOf(path), { path, file }]));
  }

  /** Bind before the first refresh, including a filtered edition view made by the caller. */
  bind(target: Map<string, File>): void {
    if (!this.bindings.has(target)) this.bindings.set(target, this.snapshot());
  }

  replace(listing: MapListing, create: (path: string, meta?: MapFingerprint) => File): void {
    const next = new Map<string, Entry>();
    for (const raw of listing.maps) {
      const path = raw.replace(/\//g, "\\"), key = keyOf(path);
      if ((!isLooseMapPath(path) && !isLooseCampaignPath(path)) || next.has(key)) continue;
      const old = this.loose.get(key), fingerprint = listing.mapMeta?.[raw];
      // SAF providers may omit last-modified. Without a usable fingerprint, re-open the
      // lazy handle on refresh rather than claiming its previous bytes are still current.
      const unchanged = old?.path === path && fingerprint && fingerprint.size >= 0 && fingerprint.mtime > 0 &&
        old.fingerprint?.size === fingerprint.size && old.fingerprint?.mtime === fingerprint.mtime;
      next.set(key, unchanged ? old : { path, file: create(path, fingerprint), fingerprint });
    }
    this.loose = next;
  }

  private snapshot(): Map<string, Entry> { return new Map([...this.fallback, ...this.loose]); }

  /** Mutate the SAME Map. Keep session-only imports not represented by this source; removing
   * a loose overlay reveals its archived twin, and never deletes unrelated built-in maps. */
  sync(target: Map<string, File>, accepts: (path: string) => boolean): string[] {
    this.bind(target);
    const previous = this.bindings.get(target)!;
    const next = this.snapshot();
    const changed = new Set<string>();
    for (const [path, file] of target) {
      const key = keyOf(path), before = previous.get(key), after = next.get(key);
      if (!accepts(path)) {
        target.delete(path); changed.add(path);
      } else if (before?.file === file && (!after || after.path !== path || after.file !== file)) {
        target.delete(path); changed.add(path);
      }
    }
    for (const [key, entry] of next) {
      if (!accepts(entry.path)) continue;
      const existing = [...target].find(([path]) => keyOf(path) === key);
      // A failed/in-flight download can be newer than the last disk snapshot. Keep it
      // until the source itself reports a change, instead of replacing it with old bytes.
      if (existing && existing[1] !== previous.get(key)?.file && previous.get(key)?.file === entry.file) continue;
      if (existing?.[0] !== entry.path || existing[1] !== entry.file) {
        if (existing) { target.delete(existing[0]); changed.add(existing[0]); }
        target.set(entry.path, entry.file); changed.add(entry.path);
      }
    }
    this.bindings.set(target, next);
    return [...changed];
  }
}

let catalog: MapCatalog | null = null;
let targets: { maps: Map<string, File>; campaigns?: Map<string, File> } | null = null;
export function setNativeMapCatalog(next: MapCatalog | null): void { catalog = next; targets = null; }
export function setNativeMapFallbacks(files: ReadonlyMap<string, File>): void { catalog?.setFallbacks(files); }
/** Called after main.ts splits load.maps into the two long-lived tables. */
export function setNativeMapTargets(maps: Map<string, File>, campaigns?: Map<string, File>): void {
  targets = { maps, campaigns };
  catalog?.bind(maps);
  if (campaigns) catalog?.bind(campaigns);
}
export function syncNativeMapTargets(current: MapCatalog): string[] {
  if (!targets || current !== catalog) return [];
  return [
    ...current.sync(targets.maps, isLooseMapPath),
    ...(targets.campaigns ? current.sync(targets.campaigns, isLooseCampaignPath) : []),
  ];
}
