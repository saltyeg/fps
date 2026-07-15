import type { CombatConfig, EconomyConfig, MovementConfig, RoundConfig } from "./config";
import type { Vec2, Vec3 } from "./math";

export type PlayerButtons = Readonly<{
  fire: boolean;
  jump: boolean;
  crouch: boolean;
  walk: boolean;
  use: boolean;
}>;

export type InputCommand = Readonly<{
  playerId: string;
  tick: number;
  move: Vec2;
  yaw: number;
  pitch: number;
  buttons: PlayerButtons;
  verticalMove?: number;
  noclipToggle?: boolean;
  buy?: Readonly<{ weaponId: string }>;
  equip?: WeaponSlot;
}>;

export type HitRegion = "head" | "body" | "legs";

export type DamageBand = Readonly<{
  maximumDistanceMeters: number;
  head: number;
  body: number;
  legs: number;
}>;

export type SprayOffset = Readonly<{ yawDegrees: number; pitchDegrees: number }>;

export type WeaponSlot = "primary" | "secondary";

export type WeaponDefinition = Readonly<{
  id: string;
  displayName: string;
  slot: WeaponSlot;
  cost: number;
  fireRateRoundsPerSecond: number;
  magazineSize: number;
  reserveAmmo: number;
  firstShotSpreadDegrees: number;
  moveInaccuracyDegrees: number;
  airInaccuracyDegrees: number;
  crouchSpreadMultiplier: number;
  automatic: boolean;
  pellets: number;
  damage: readonly DamageBand[];
  sprayPattern: readonly SprayOffset[];
}>;

export type PlayerWeaponState = Readonly<{
  weaponId: string;
  magazineAmmo: number;
  reserveAmmo: number;
  nextFireTick: number;
  lastFireTick: number;
  sprayIndex: number;
  triggerHeld: boolean;
}>;

export type PlayerLoadout = Readonly<{
  primary?: PlayerWeaponState;
  secondary: PlayerWeaponState;
  activeSlot: WeaponSlot;
}>;

export type AxisAlignedBox = Readonly<{
  min: Vec3;
  max: Vec3;
}>;

export type CollisionHeightfield = Readonly<{
  originX: number;
  originZ: number;
  cellSize: number;
  columns: number;
  rows: number;
  heights: Float32Array;
}>;

export type SimulationWorld = Readonly<{
  floorHeight: number;
  bounds: AxisAlignedBox;
  obstacles: readonly AxisAlignedBox[];
  heightfield?: CollisionHeightfield;
}>;

export type PlayerState = Readonly<{
  id: string;
  displayName: string;
  team: "attackers" | "defenders";
  position: Vec3;
  spawnPosition: Vec3;
  velocity: Vec3;
  yaw: number;
  pitch: number;
  grounded: boolean;
  crouchAlpha: number;
  capsuleHeight: number;
  noclip: boolean;
  tagTicksRemaining: number;
  maximumHealth: number;
  health: number;
  alive: boolean;
  respawnTicksRemaining: number;
  credits: number;
  kills: number;
  deaths: number;
  loadout: PlayerLoadout;
}>;

export type RoundPhase = "warmup" | "buy" | "live" | "roundEnd" | "matchEnd";

export type RoundState = Readonly<{
  enabled: boolean;
  phase: RoundPhase;
  phaseEndsAtTick: number;
  roundNumber: number;
  attackerScore: number;
  defenderScore: number;
  attackerLossStreak: number;
  defenderLossStreak: number;
  roundWinner?: PlayerState["team"];
  matchWinner?: PlayerState["team"];
}>;

export type CombatEvent =
  | Readonly<{
      type: "shot";
      tick: number;
      shooterId: string;
      weaponId: string;
      shotIndex: number;
      origin: Vec3;
      end: Vec3;
    }>
  | Readonly<{
      type: "hit";
      tick: number;
      shooterId: string;
      targetId: string;
      region: HitRegion;
      damage: number;
      remainingHealth: number;
      point: Vec3;
    }>
  | Readonly<{
      type: "kill";
      tick: number;
      killerId: string;
      victimId: string;
      region: HitRegion;
    }>;

export type EconomyEvent = Readonly<{
  type: "buyResult";
  tick: number;
  playerId: string;
  weaponId: string;
  accepted: boolean;
  reason?: "wrong_phase" | "unknown_weapon" | "insufficient_credits" | "already_owned";
  credits: number;
}>;

export type RoundEvent = Readonly<{
  type: "roundTransition";
  tick: number;
  phase: RoundPhase;
  roundNumber: number;
  winner?: PlayerState["team"];
}>;

export type SimulationEvent = CombatEvent | EconomyEvent | RoundEvent;

export type SimulationState = Readonly<{
  tick: number;
  randomSeed: number;
  movementConfig: MovementConfig;
  combatConfig: CombatConfig;
  economyConfig: EconomyConfig;
  roundConfig: RoundConfig;
  round: RoundState;
  world: SimulationWorld;
  players: Readonly<Record<string, PlayerState>>;
  events: readonly SimulationEvent[];
}>; 
