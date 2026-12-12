// RtsOverlayState at KXXY 7625b804 (box hold remains 120–500 ms).
export const PAN_RANGE = [.2, 4] as const;
export const ZOOM_RANGE = [.35, 5] as const;

/** Wire format from the original KXXY RtsOverlayState/RpgHudLayout JSON. */
export interface ModuleConfig { dx: number; dy: number; s: number; a: number; v: boolean }
export interface ControlsState {
  type: 'state'; scheme: 'Mouse' | 'Touch' | 'RTS' | 'Moba' | 'Rpg' | 'AutoLR';
  panSpeed: number; boxHoldMs: number; viewZoom: number; aspect: number; renderScale: number; right: boolean;
  groupBarVisible: boolean; shiftVisible: boolean; rpgJoystickScale: number; rpgJoystickDeadzone: number;
  keyLayerVisible?: boolean; haptic?: number; rpgCompactStats?: boolean; editingControls?: boolean;
  rpgFollowHoldSec: number; rpgQuickCast: boolean; rpgInventoryCollapsed: boolean; rpgMultiboardHidden: boolean;
  rpgCustomCommands: string; targetPriority: number; creepPriority: number; invertScreenDrag: boolean;
  rpgLayout: { modules: Record<string, ModuleConfig>; commands: { id: string; l: string; c: string; x: number; y: number; s: number; a: number; v: boolean }[] };
}
