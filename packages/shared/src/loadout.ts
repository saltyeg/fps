import type {
  InputCommand,
  PlayerLoadout,
  PlayerState,
  PlayerWeaponState,
  SimulationState,
  WeaponDefinition,
  WeaponSlot,
} from "./types";
import { weaponDefinition } from "./weapons";

export const createWeaponState = (
  definition: WeaponDefinition,
  tick: number,
): PlayerWeaponState => ({
  weaponId: definition.id,
  magazineAmmo: definition.magazineSize,
  reserveAmmo: definition.reserveAmmo,
  nextFireTick: tick,
  lastFireTick: -1_000_000,
  sprayIndex: 0,
  triggerHeld: false,
});

export const createDefaultLoadout = (
  tick: number,
  primaryWeaponId?: string,
): PlayerLoadout => {
  const secondary = createWeaponState(weaponDefinition("classic"), tick);
  const knife = createWeaponState(weaponDefinition("knife"), tick);
  if (!primaryWeaponId) return { secondary, knife, activeSlot: "secondary" };
  return {
    primary: createWeaponState(weaponDefinition(primaryWeaponId), tick),
    secondary,
    knife,
    activeSlot: "primary",
  };
};

export const weaponInSlot = (
  loadout: PlayerLoadout,
  slot: WeaponSlot,
): PlayerWeaponState | undefined =>
  slot === "primary" ? loadout.primary : slot === "secondary" ? loadout.secondary : loadout.knife;

export const activeWeapon = (player: PlayerState): PlayerWeaponState =>
  weaponInSlot(player.loadout, player.loadout.activeSlot) ?? player.loadout.secondary;

export const withWeaponInSlot = (
  player: PlayerState,
  slot: WeaponSlot,
  weapon: PlayerWeaponState,
  equip = false,
): PlayerState => ({
  ...player,
  loadout: {
    ...player.loadout,
    [slot]: weapon,
    ...(equip ? { activeSlot: slot } : {}),
  },
});

export const withActiveWeapon = (
  player: PlayerState,
  weapon: PlayerWeaponState,
): PlayerState => withWeaponInSlot(player, player.loadout.activeSlot, weapon);

export const equipWeaponSlot = (
  player: PlayerState,
  slot: WeaponSlot,
): PlayerState =>
  weaponInSlot(player.loadout, slot)
    ? { ...player, loadout: { ...player.loadout, activeSlot: slot } }
    : player;

export const stepEquipment = (
  state: SimulationState,
  inputs: readonly InputCommand[],
): Readonly<Record<string, PlayerState>> => {
  const players: Record<string, PlayerState> = { ...state.players };
  for (const command of inputs) {
    if (command.tick !== state.tick || !command.equip) continue;
    const player = players[command.playerId];
    if (!player) continue;
    if (command.equip === "spike") {
      if (player.team === "attackers" && player.hasSpike) {
        players[player.id] = { ...player, objectiveEquipped: true };
      }
      continue;
    }
    players[player.id] = {
      ...equipWeaponSlot(player, command.equip),
      objectiveEquipped: false,
    };
  }
  return players;
};
