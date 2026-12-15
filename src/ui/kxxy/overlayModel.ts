// KXXY 0.5.921 (62305762): RtsKeyLayout v3 / RtsLayoutBook v1 / RtsKeySkin wire formats and
// RtsKeyBinding's effective trigger rules. Native Java supplies the presets, action codes and
// themes; we preserve these on export.
import type { ControlsState } from './state';
export interface KeyBinding {
  id: string; label: string; action: string; x: number; y: number; size: number;
  mods: string[]; trigger: 'tap' | 'hold' | 'long'; hold: boolean; holdMs: number;
  icon: string; iconAlt: string; textMode: 'text' | 'icon' | 'both';
  shape: 'circle' | 'rounded' | 'capsule' | 'square'; radius: number; opacity: number;
  skinTheme: string; bg: number; border: number; fg: number; down: number; downFg: number;
}
export interface KeyLayout { version: number; keys: KeyBinding[] }
export interface LayoutSlot { id: string; name: string; updatedAt: number; layout: KeyLayout }
export interface LayoutBook { active: string; layouts: LayoutSlot[] }
export interface CatalogEntry { group: string; label: string; action: string; codes: number[]; icon: string }
export interface Theme { id: string; label: string; bg: number; border: number; fg: number; down: number; downFg: number }
export interface ControlIcon { id: string; label: string; url: string; custom: boolean }
export interface BrowserSnapshot extends ControlsState {
  book: unknown; defaultLayout: unknown; catalog: CatalogEntry[]; themes: Theme[];
}
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));
export const uid = (): string => 'web-' + crypto.randomUUID();
const num = (value: unknown, fallback: number, min: number, max: number): number => typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback;
const str = (value: unknown, fallback = ''): string => typeof value === 'string' ? value.slice(0, 160) : fallback;
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
export function readLayout(raw: unknown, catalog: CatalogEntry[], base: Theme): KeyLayout {
  const value = object(raw);
  if (!Array.isArray(value.keys)) throw new Error('文件中没有按键布局');
  if (value.keys.length > 16) throw new Error('每套布局最多 16 个按键');
  const ids = new Set<string>();
  const keys = value.keys.map(rawKey => {
    const k = object(rawKey), action = str(k.action);
    if (!catalog.some(entry => entry.action === action)) throw new Error('未知按键：' + action);
    let id = str(k.id) || uid(); if (ids.has(id)) id = uid(); ids.add(id);
    const requested = k.trigger === 'long' ? 'long' : k.trigger === 'hold' || k.hold === true ? 'hold' : 'tap';
    const trigger = effectiveTrigger(action, requested);
    return { id, label: str(k.label, '?'), action, x: num(k.x, .5, .02, .98), y: num(k.y, .5, .02, .98), size: num(k.size, 44, 24, 160),
      mods: Array.isArray(k.mods) ? [...new Set(k.mods.filter((m): m is string => ['SHIFT','CTRL','ALT'].includes(String(m))))] : [],
      trigger, hold: trigger === 'hold', holdMs: num(k.holdMs, 400, 150, 600), icon: str(k.icon), iconAlt: str(k.iconAlt),
      textMode: k.textMode === 'icon' ? 'icon' : k.textMode === 'both' || Number(value.version) < 3 ? 'both' : 'text',
      shape: ['circle','rounded','capsule','square'].includes(String(k.shape)) ? k.shape : 'rounded',
      radius: num(k.radius, 32, 0, 50), opacity: num(k.opacity, 100, 20, 100), skinTheme: str(k.skinTheme, base.id),
      bg: num(k.bg, base.bg, -2147483648, 4294967295), border: num(k.border, base.border, -2147483648, 4294967295), fg: num(k.fg, base.fg, -2147483648, 4294967295),
      down: num(k.down, base.down, -2147483648, 4294967295), downFg: num(k.downFg, base.downFg, -2147483648, 4294967295),
    } as KeyBinding;
  });
  return { version: 3, keys };
}
export function readBook(raw: unknown, catalog: CatalogEntry[], base: Theme): LayoutBook {
  const value = object(raw);
  if (!Array.isArray(value.layouts) || !value.layouts.length || value.layouts.length > 16) throw new Error('布局数量应为 1–16');
  const ids = new Set<string>();
  const layouts = value.layouts.map(rawSlot => {
    const slot = object(rawSlot); let id = str(slot.id) || uid(); if (ids.has(id)) id = uid(); ids.add(id);
    const layout = readLayout(typeof slot.json === 'string' ? JSON.parse(slot.json) : slot.layout, catalog, base);
    return { id, name: str(slot.name, '导入的布局'), updatedAt: num(slot.updatedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER), layout };
  });
  return { active: layouts.some(slot => slot.id === value.active) ? String(value.active) : layouts[0].id, layouts };
}
export function exportBook(book: LayoutBook, all = true): string {
  return JSON.stringify({ version: 1, active: book.active, layouts: book.layouts.filter(slot => all || slot.id === book.active).map(slot => ({ id: slot.id, name: slot.name, updatedAt: slot.updatedAt, json: JSON.stringify(slot.layout) })) }, null, 2);
}
export const activeLayout = (book: LayoutBook): KeyLayout => book.layouts.find(slot => slot.id === book.active)!.layout;
export function color(argb: number): string { const n = argb >>> 0; return '#' + (n & 0xffffff).toString(16).padStart(6, '0') + (n >>> 24).toString(16).padStart(2, '0'); }

/** RtsKeyBinding 0.5.921: a mouse button or L/R switch is over at once; a control group digit
 * fires once and cannot be held; a bare modifier must stay down to mean anything, so only a
 * latch is allowed for it. A layout written by an older build gets the trigger that acts right. */
export const isInstantAction = (action: string): boolean => action.startsWith('MOUSE_') || action === 'TOGGLE_LR';
export const isGroupAction = (action: string): boolean => action.startsWith('GROUP:');
export const isModifierAction = (action: string): boolean => action === 'SHIFT' || action === 'CTRL' || action === 'ALT';
export const isLockable = (action: string): boolean => !isInstantAction(action) && !isGroupAction(action);
export const triggerAllowed = (action: string, trigger: KeyBinding['trigger']): boolean =>
  trigger === 'hold' ? isLockable(action) : !isModifierAction(action);
export const defaultTrigger = (action: string): KeyBinding['trigger'] => isModifierAction(action) ? 'hold' : 'tap';
export const effectiveTrigger = (action: string, trigger: KeyBinding['trigger']): KeyBinding['trigger'] =>
  triggerAllowed(action, trigger) ? trigger : defaultTrigger(action);

/** Ref-count overlapping modifier chords; one key's release must not release another's Shift.
 * Durations are TouchInputRouter's original 90 ms (180 ms for camera pan keys).
 */
export class KeyRuntime {
  readonly latched = new Map<string, number[]>();
  private refs = new Map<number, number>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  constructor(private catalog: CatalogEntry[], private send: (code: number, down: boolean) => void, private changed: () => void) {}
  private press(codes: number[]): void { for (const code of codes) { const count = this.refs.get(code) ?? 0; this.refs.set(code, count + 1); if (!count) this.send(code, true); } }
  private release(codes: number[]): void { for (const code of [...codes].reverse()) { const count = this.refs.get(code) ?? 0; if (count > 1) this.refs.set(code, count - 1); else if (count) { this.refs.delete(code); this.send(code, false); } } }
  fire(key: KeyBinding): void {
    const held = this.latched.get(key.id);
    if (held) { this.latched.delete(key.id); this.release(held); this.changed(); return; }
    const mods: Record<string, number> = { SHIFT: 59, CTRL: 129, ALT: 57 };
    const codes = [...new Set([...key.mods.map(m => mods[m]).filter(Boolean), ...(this.catalog.find(c => c.action === key.action)?.codes ?? [])])];
    this.press(codes);
    if (key.trigger === 'hold') { this.latched.set(key.id, codes); this.changed(); }
    else { const timer = setTimeout(() => { this.timers.delete(timer); this.release(codes); }, codes.some(c => [19,20,21,22,124,112].includes(c)) ? 180 : 90); this.timers.add(timer); }
  }
  reset(send = true): void { for (const timer of this.timers) clearTimeout(timer); this.timers.clear(); if (send) for (const code of this.refs.keys()) this.send(code, false); this.refs.clear(); this.latched.clear(); this.changed(); }
}
