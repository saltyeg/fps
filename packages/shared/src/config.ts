import ruleData from "./data/rules.json";

export const SIMULATION_HZ = 64;
export const FIXED_DELTA_SECONDS = 1 / SIMULATION_HZ;
export const DEFAULT_SIMULATION_SEED = 0x51f15eed;

export type CombatConfig = Readonly<{
  maximumHealth: number;
  respawnTicks: number;
  maximumHitscanDistanceMeters: number;
  sprayResetTicks: number;
  headRadiusMeters: number;
  headCenterOffsetMeters: number;
  bodyHalfWidthMeters: number;
  bodyMinimumHeightRatio: number;
  bodyMaximumHeightRatio: number;
  legsHalfWidthMeters: number;
  legsMaximumHeightRatio: number;
  movementAccuracyDeadzoneRatio: number;
}>;

export const DEFAULT_COMBAT_CONFIG: CombatConfig = Object.freeze({
  maximumHealth: ruleData.combat.maximumHealth,
  respawnTicks: ruleData.combat.respawnSeconds * SIMULATION_HZ,
  maximumHitscanDistanceMeters: ruleData.combat.maximumHitscanDistanceMeters,
  sprayResetTicks: Math.ceil(ruleData.combat.sprayResetSeconds * SIMULATION_HZ),
  headRadiusMeters: ruleData.combat.headRadiusMeters,
  headCenterOffsetMeters: ruleData.combat.headCenterOffsetMeters,
  bodyHalfWidthMeters: ruleData.combat.bodyHalfWidthMeters,
  bodyMinimumHeightRatio: ruleData.combat.bodyMinimumHeightRatio,
  bodyMaximumHeightRatio: ruleData.combat.bodyMaximumHeightRatio,
  legsHalfWidthMeters: ruleData.combat.legsHalfWidthMeters,
  legsMaximumHeightRatio: ruleData.combat.legsMaximumHeightRatio,
  movementAccuracyDeadzoneRatio: ruleData.combat.movementAccuracyDeadzoneRatio,
});

export type EconomyConfig = Readonly<{
  startingCredits: number;
  maximumCredits: number;
  killReward: number;
  roundWinReward: number;
  lossRewards: readonly [number, number, number];
}>;

export const DEFAULT_ECONOMY_CONFIG: EconomyConfig = Object.freeze({
  ...ruleData.economy,
  lossRewards: ruleData.economy.lossRewards as [number, number, number],
});

export type RoundConfig = Readonly<{
  objective: "elimination";
  roundsToWin: number;
  buyPhaseTicks: number;
  livePhaseTicks: number;
  roundEndTicks: number;
}>;

export const DEFAULT_ROUND_CONFIG: RoundConfig = Object.freeze({
  objective: ruleData.round.objective as "elimination",
  roundsToWin: ruleData.round.roundsToWin,
  buyPhaseTicks: ruleData.round.buyPhaseSeconds * SIMULATION_HZ,
  livePhaseTicks: ruleData.round.livePhaseSeconds * SIMULATION_HZ,
  roundEndTicks: ruleData.round.roundEndSeconds * SIMULATION_HZ,
});

export type MovementConfig = Readonly<{
  capsuleRadiusMeters: number;
  standingCapsuleHeightMeters: number;
  crouchedCapsuleHeightMeters: number;
  standingEyeHeightMeters: number;
  crouchedEyeHeightMeters: number;
  crouchTransitionSeconds: number;
  runSpeedMetersPerSecond: number;
  walkSpeedMultiplier: number;
  crouchSpeedMetersPerSecond: number;
  groundAccelerationMetersPerSecondSquared: number;
  groundFrictionScalePerSecond: number;
  groundFlatFrictionMetersPerSecondSquared: number;
  airAccelerationMetersPerSecondSquared: number;
  gravityMetersPerSecondSquared: number;
  jumpVelocityMetersPerSecond: number;
  tagSpeedMultiplier: number;
  tagDurationTicks: number;
  maximumStepHeightMeters: number;
  noclipSpeedMultiplier: number;
}>;

const { tagDurationSeconds, ...movementData } = ruleData.movement;

export const DEFAULT_MOVEMENT_CONFIG: MovementConfig = Object.freeze({
  ...movementData,
  tagDurationTicks: Math.round(tagDurationSeconds * SIMULATION_HZ),
});
