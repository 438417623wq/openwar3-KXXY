// KXXY 0.5.921 (62305762), AGPL-3.0: AutoMouseResolver and MeleeUIInput's read of the
// selection. This chooses a MOUSE BUTTON; it does not select anything or issue an order.
import type { RtsController } from '../../game/rts';
import { isOffField, type SimUnit, type SimWorld } from '../../sim/world';

export const CAP = { move: 1, attack: 2, worker: 4, rally: 8, inventory: 16 } as const;
export type AutoTarget = 'interface' | 'minimap' | 'own' | 'shop' | 'other' | 'smart' | 'ground' | 'enemy' | 'resource' | 'item' | 'destructible';
const RIGHT_WITH: Partial<Record<AutoTarget, number>> = {
  ground: CAP.move | CAP.rally, enemy: CAP.move | CAP.attack, destructible: CAP.move | CAP.attack,
  resource: CAP.worker | CAP.rally, item: CAP.inventory,
};
export function autoMouseButton(kind: AutoTarget, caps: number): 0 | 2 {
  return kind === 'smart' || (caps & (RIGHT_WITH[kind] ?? 0)) !== 0 ? 2 : 0;
}

// MeleeUIInput.selectionHasSmartAction excludes plain follow, self and rally. Only
// interactions the *existing* OpenWar3 right click handles count; never probe by ordering.
function smartTarget(world: SimWorld, u: SimUnit, t: SimUnit, commandsTarget: boolean): boolean {
  if (u.id === t.id || world.acceptsRally(u.id)) return false;
  if (t.waygate?.active && !u.building && !u.neutralPassive && u.speed > 0) return true;
  const own = u.owner === t.owner, worker = u.worker, building = t.building;
  if (building && building.constructionLeft > 0 && !building.selfBuilds) {
    // SimWorld.assignBuilder: only a Human assistant can join a builder still working.
    return own && !!worker && (u.race === 'human' || !building.builderIds.some(id =>
      id !== u.id && world.units.get(id)?.constructing === t.id));
  }
  if (worker && t.hp < t.maxHp && world.repairRefusal(u.id, t.id) === null) return true;
  if (building && own && worker && ((worker.carryGold > 0 && t.depotGold) || (worker.carryLumber > 0 && t.depotLumber))) return true;
  if (worker?.minesInRing && t.mineId && world.hauntedMine(t.mineId, true)) return true;
  if (world.holdRoom(t) >= u.cargoSize && t.garrisonCap > 0 && !u.garrisonCap) {
    if (world.isTransport(t)) return world.mayRide(u) && !u.sapper;
    if (own && worker && (t.abilities.some(a => a.code === 'Abun') || (t.mineId && worker.deliversInPlace))) return true;
  }
  if (commandsTarget && world.isTransport(u) && !t.garrisonCap && world.mayRide(t) && !t.sapper && world.holdRoom(u) >= t.cargoSize) return true;
  if (world.isReplenisher(t.id) && !u.building && (u.hp < u.maxHp || u.mana < u.maxMana)) {
    const ab = t.abilities.find(a => a.code === 'Ambt' && a.level > 0), def = ab && world.abilityDefOf(ab);
    if (def && world.allied(t, u) && world.targetError(t, u, def.targetFlags, def.code) === null) return true;
  }
  return false;
}

/** x/y are canvas CSS pixels, exactly as for RtsController's mouse paths. */
export function autoWorldButton(rts: RtsController, x: number, y: number): 0 | 2 {
  const world = rts.simWorld, hit = rts.inspectWorldAt(x, y);
  const units = rts.selectedUnitIds().map(id => rts.simView.units.get(id)).filter((u): u is SimUnit =>
    !!u && u.hp > 0 && !isOffField(u) && rts.localCommands(u.id));
  if (!units.length || hit.kind === 'none') return 0;
  const ids = units.map(u => u.id);
  const caps = (rts.selectionCanMove(ids) ? CAP.move : 0) | (rts.selectionCanAttack(ids) ? CAP.attack : 0) |
    (units.some(u => u.isPeon) ? CAP.worker : 0) | (units.some(u => world.acceptsRally(u.id)) ? CAP.rally : 0) |
    (units.some(u => u.inventory.length > 0) ? CAP.inventory : 0);
  if (hit.kind !== 'unit') return autoMouseButton(hit.kind === 'tree' || hit.kind === 'mine' ? 'resource' : hit.kind, caps);
  const t = rts.simView.units.get(hit.id);
  if (!t) return 0;
  if (t.targetKey) return autoMouseButton(t.invulnerable ? 'ground' : 'destructible', caps);
  const own = hit.side === 'own', shop = world.isShopUnit(t.id);
  if (!own && t.mineId) return autoMouseButton('resource', caps);
  if (hit.side === 'enemy') return autoMouseButton('enemy', caps);
  if (!own && shop) return 0; // a tavern opens; it is not a follow order
  return autoMouseButton(units.some(u => smartTarget(world, u, t, own)) ? 'smart' : shop ? 'shop' : own ? 'own' : 'other', caps);
}
