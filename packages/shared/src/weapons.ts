import weaponData from "./data/weapons.json";
import type { DamageBand, WeaponDefinition } from "./types";

export const WEAPONS: Readonly<Record<string, WeaponDefinition>> = Object.freeze(
  Object.fromEntries((weaponData as WeaponDefinition[]).map((weapon) => [weapon.id, weapon])),
);

export const weaponDefinition = (id: string): WeaponDefinition => {
  const weapon = WEAPONS[id];
  if (!weapon) throw new Error(`Unknown weapon: ${id}`);
  return weapon;
};

export const damageAtDistance = (
  weapon: WeaponDefinition,
  distanceMeters: number,
): DamageBand =>
  weapon.damage.find((band) => distanceMeters <= band.maximumDistanceMeters) ??
  weapon.damage[weapon.damage.length - 1]!;
