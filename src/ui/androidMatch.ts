import type { HudDriver, HudInvSlot, CommandButton } from './hud';

export interface MobileTarget { id: number; name: string; icon: string; x: number; y: number; distance: number; hp: number; maxHp: number; building: boolean; hero: boolean; owned: boolean }

/** A rich target for the RPG controller: world and screen position, faction and role flags. */
export interface RpgTarget {
  id: number; kind: 'unit' | 'item';
  name: string; icon: string;
  /** world position */
  wx: number; wy: number;
  /** viewport/client position (CSS pixels) */
  x: number; y: number;
  distance: number;
  hp: number; maxHp: number; mana: number; maxMana: number;
  hero: boolean; building: boolean;
  own: boolean; ally: boolean; neutral: boolean;
  shop: boolean; gate: boolean; warehouse: boolean; townHall: boolean;
  visible: boolean; dead: boolean;
  /** Optional extended metadata for RPG/LOL target war card & loot rarity colors. */
  properName?: string;
  rawName?: string;
  level?: number;
  damageMin?: number; damageMax?: number; damageBonus?: number;
  armor?: number; armorBonus?: number; armorType?: string;
  moveSpeed?: number;
  invulnerable?: boolean;
  boss?: boolean;
  itemId?: string;
  charge?: number;
  desc?: string;
}

export interface RpgSkillInfo {
  abilityId: string; code: string;
  name: string; icon: string | null;
  level: number; maxLevel: number;
  learned: boolean; canLearn: boolean;
  passive: boolean;
  target: 'none' | 'unit' | 'point' | 'passive';
  range: number; area: number;
  autocast: boolean; autocastOn: boolean;
  tip: string; desc: string;
}

/** Mobile presentation only. The adapter uses the same HudDriver and order gates as the
 * original console/gamepad (docs/gamepad.md); it never mutates simulation state directly. */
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

  // --- optional RPG (MeleeUIRpg / RpgControlAdapter port) engine capabilities ---
  /** The local player's controlled hero: a selected own hero, else the first living own hero. */
  rpgHeroId?(): number | null;
  /** The local player's warehouse helper (non-hero own unit with a six-slot inventory). */
  rpgWarehouseId?(): number | null;
  /** Select one unit as the primary selection; `center` also snaps the camera onto it. */
  rpgSelect?(id: number, center?: boolean): boolean;
  /** Lock the camera onto `id` (or release with null), like MeleeUIRpg's cameraLocked. */
  rpgCameraLock?(id: number | null): boolean;
  /** Project a world point to viewport/client pixels. */
  rpgWorldToScreen?(wx: number, wy: number): { x: number; y: number } | null;
  /** Project viewport/client pixels back onto the ground plane. */
  rpgScreenToWorld?(x: number, y: number): { x: number; y: number } | null;
  /** Project a ground disc of `radius` world units to viewport pixels. */
  rpgWorldCircle?(wx: number, wy: number, radius: number): { x: number; y: number; r: number } | null;
  /** Turn a y-up screen drag vector into a world point at `reach * ratio` from the caster. */
  rpgAimWorld?(casterId: number, dx: number, dy: number, reach: number, ratio: number): { x: number; y: number } | null;
  /** Visible nearby targets. `enemy` = hostile visible units; `item` = visible ground items;
   * `ally` = own/allied units; `interact` = usable shops and active waygates. */
  rpgNearby?(kind: 'enemy' | 'item' | 'ally' | 'interact', range: number): RpgTarget[];
  rpgUnit?(id: number): RpgTarget | null;
  /** The controlled hero's learnable/learned hero skills in hero-ability order. */
  rpgSkills?(): RpgSkillInfo[];
  /** Unspent skill points of the local hero (learning bar auto-open). */
  rpgSkillPoints?(): number;
  /** Spend a skill point on one hero ability directly (no command-card learn page). */
  rpgLearn?(abilityId: string): boolean;
  /** Six inventory pockets for any own unit (hero or warehouse). */
  rpgInventory?(unitId: number): Array<HudInvSlot | null>;
  /** Quick-cast a command-card ability at a unit / world point / no target. */
  rpgCast?(code: string, target: 'none' | 'unit' | 'point', targetId: number, wx: number, wy: number): boolean;
  /** Smart-click a ground item with a named worker (hero or warehouse). */
  rpgPickup?(unitId: number, itemId: number): boolean;
  /** Give an item from `fromId`'s pocket to `toId`. */
  rpgGive?(fromId: number, slot: number, toId: number): boolean;
  /** Drop an item at a world point, handing it to a friendly carrier within 150 world units. */
  rpgDrop?(fromId: number, slot: number, wx: number, wy: number): boolean;
  /** Pawn (sell) an inventory slot to a nearby shop. */
  rpgPawn?(fromId: number, slot: number, shopId: number): boolean;
  /** Interact with a nearby shop or waygate. */
  rpgInteract?(unitId: number, targetId: number): { kind: 'shop' | 'gate'; ok: boolean };
  /** Automatic recall point: nearest own town hall, else the player's start. */
  rpgRecallPoint?(heroId: number): { x: number; y: number } | null;
  /** Teleport a hero to its recall point (single-player recall). */
  rpgRecallTeleport?(heroId: number, wx: number, wy: number): boolean;
  /** Single-player / LAN / replay flags for recall rules. */
  rpgMode?(): { multiplayer: boolean; singlePlayer: boolean; replay: boolean };
  /** Stable key for saved per-map recall points. */
  rpgMapKey?(): string;
  /** Cancel/clear the armed command reticle. */
  rpgCancelArmed?(): void;
  /** MeleeUIRpg.hidesConsole(): hide the classic FDF console art while the RPG HUD replaces it. */
  rpgConsoleHidden?(hidden: boolean): void;

  /** Live combat state for a unit (hero auto-attack, swing batching, joystick busy gate). */
  rpgCombat?(unitId: number): { id: number; x: number; y: number; facing: number; range: number; cooldownLeft: number; swingLeft: number; order: string; targetId?: number | null; dead: boolean; weapon: boolean } | null;
  /** Attack command for the RPG controller: a named target, or an attack-move toward a point. */
  rpgAttack?(unitId: number, targetId: number | null, directional: boolean, wx: number, wy: number, automatic: boolean): boolean;
  /** Stop / Hold Position on one unit. */
  rpgOrder?(unitId: number, kind: "stop" | "hold"): boolean;
  /** Can this unit strike that target right now (weapon can hit it AND it is in weapon range)? */
  rpgCanHit?(unitId: number, targetId: number): boolean;
  /** Can this unit ever pursue/hit that target (weapon/alliance gates only)? */
  rpgCanPursue?(unitId: number, targetId: number): boolean;
  /** LOL mode: select the controlled hero, restore the command card root page and clear armed orders. */
  rpgPrepareLol?(): boolean;
  /** Return the command card to its root page and clear any armed order. */
  rpgRootCard?(): void;
  /** How the item in a pocket is aimed (primary item ability) and its range/area. */
  rpgItemInfo?(unitId: number, slot: number): { target: "none" | "unit" | "point"; range: number; area: number } | null;
  /** Use an inventory item on a unit target / world point / no target. */
  rpgUseItem?(unitId: number, slot: number, targetId: number, wx: number, wy: number): boolean;
  /** Swap two inventory pockets of one unit. */
  rpgSwap?(unitId: number, from: number, to: number): boolean;
  /** Flip an ability's autocast (RPG slot badge / long-press). */
  rpgAutocast?(code: string): boolean;

  /** Command-card info for slot resolution. */
  commandCardNow?(): CommandButton[];
}

export let androidMatch: AndroidMatchHost | null = null;
export function setAndroidMatch(host: AndroidMatchHost | null): void { androidMatch = host; }
