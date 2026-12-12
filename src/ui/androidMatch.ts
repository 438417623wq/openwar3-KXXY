import type { HudDriver } from './hud';
export interface MobileTarget { id: number; name: string; icon: string; x: number; y: number; distance: number; hp: number; maxHp: number; building: boolean; hero: boolean; owned: boolean }

/** Mobile presentation only. The adapter uses the same HudDriver and order gates as the
 * original console/gamepad (docs/gamepad.md); it never mutates simulation state. */
export interface AndroidMatchHost {
  driver: HudDriver;
  canAct(): boolean;
  targeting(): boolean;
  placingBuilding(): boolean;
  /** The ordinary mouse button a KXXY AutoLR world tap means, with viewport coordinates. */
  autoButton(x: number, y: number): 0 | 2;
  anchor(): { x: number; y: number } | null;
  aim(x: number, y: number): void;
  walk(x: number, y: number): void;
  pan(dx: number, dy: number): void;
  zoom(factor: number): void;
  busy(): boolean;
  walkDirection(x: number, y: number, reach: number): void;
  smart(x: number, y: number): void;
  nearby(kind: 'items' | 'enemies' | 'owned' | 'neutral', range: number): MobileTarget[];
}
export let androidMatch: AndroidMatchHost | null = null;
export function setAndroidMatch(host: AndroidMatchHost | null): void { androidMatch = host; }
