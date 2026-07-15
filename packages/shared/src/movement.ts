import { FIXED_DELTA_SECONDS } from "./config";
import {
  clampMagnitude2,
  horizontalLength,
  moveToward2,
  normalize2,
  type Vec2,
} from "./math";
import type { InputCommand, PlayerState, SimulationState } from "./types";
import { moveCapsuleInWorld } from "./world";

const EMPTY_MOVE: Vec2 = { x: 0, y: 0 };

const commandForPlayer = (
  playerId: string,
  tick: number,
  inputs: readonly InputCommand[],
): InputCommand | undefined =>
  inputs.find((input) => input.playerId === playerId && input.tick === tick);

const worldMoveDirection = (move: Vec2, yaw: number): Vec2 => {
  const normalized = normalize2(clampMagnitude2(move, 1));
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return {
    // The right-handed Babylon camera looks along local -Z. At shared yaw 0
    // it faces world +Z, making camera-right world -X.
    x: normalized.y * sin - normalized.x * cos,
    y: normalized.y * cos + normalized.x * sin,
  };
};

const isCounterStrafing = (velocity: Vec2, desiredDirection: Vec2): boolean =>
  velocity.x * desiredDirection.x + velocity.y * desiredDirection.y < -0.01;

const applyGroundFriction = (
  velocity: Vec2,
  scalePerSecond: number,
  flatMetersPerSecondSquared: number,
): Vec2 => {
  const speed = Math.hypot(velocity.x, velocity.y);
  if (speed === 0) return EMPTY_MOVE;

  // Community measurements fit release deceleration to Ae^(-3.3t) - 28.6t.
  // Applying that curve one fixed tick at a time keeps it frame-rate independent.
  const nextSpeed = Math.max(
    0,
    speed * Math.exp(-scalePerSecond * FIXED_DELTA_SECONDS) -
      flatMetersPerSecondSquared * FIXED_DELTA_SECONDS,
  );
  const ratio = nextSpeed / speed;
  return { x: velocity.x * ratio, y: velocity.y * ratio };
};

export const stepPlayerMovement = (
  player: PlayerState,
  command: InputCommand | undefined,
  state: SimulationState,
): PlayerState => {
  if (!player.alive) {
    return { ...player, velocity: { x: 0, y: 0, z: 0 } };
  }
  const config = state.movementConfig;
  const buttons = command?.buttons;
  const moveDirection = worldMoveDirection(command?.move ?? EMPTY_MOVE, command?.yaw ?? player.yaw);
  const noclip = command?.noclipToggle ? !player.noclip : player.noclip;
  if (noclip) {
    const vertical = Math.max(-1, Math.min(1, command?.verticalMove ?? 0));
    const inputLength = Math.hypot(moveDirection.x, moveDirection.y, vertical);
    const normalizedScale = inputLength > 1 ? 1 / inputLength : 1;
    const precisionScale = buttons?.walk ? config.walkSpeedMultiplier : 1;
    const speed = config.runSpeedMetersPerSecond * config.noclipSpeedMultiplier * precisionScale;
    const velocity = {
      x: moveDirection.x * normalizedScale * speed,
      y: vertical * normalizedScale * speed,
      z: moveDirection.y * normalizedScale * speed,
    };
    return {
      ...player,
      position: {
        x: player.position.x + velocity.x * FIXED_DELTA_SECONDS,
        y: player.position.y + velocity.y * FIXED_DELTA_SECONDS,
        z: player.position.z + velocity.z * FIXED_DELTA_SECONDS,
      },
      velocity,
      yaw: command?.yaw ?? player.yaw,
      pitch: command?.pitch ?? player.pitch,
      grounded: false,
      crouchAlpha: 0,
      capsuleHeight: config.standingCapsuleHeightMeters,
      noclip,
      tagTicksRemaining: Math.max(0, player.tagTicksRemaining - 1),
    };
  }
  const hasMoveInput = moveDirection.x !== 0 || moveDirection.y !== 0;
  const crouchTarget = buttons?.crouch === true ? 1 : 0;
  const crouchStep = FIXED_DELTA_SECONDS / config.crouchTransitionSeconds;
  const crouchAlpha = Math.min(
    1,
    Math.max(0, player.crouchAlpha + Math.sign(crouchTarget - player.crouchAlpha) * crouchStep),
  );
  const capsuleHeight =
    config.standingCapsuleHeightMeters +
    (config.crouchedCapsuleHeightMeters - config.standingCapsuleHeightMeters) * crouchAlpha;

  let maximumSpeed = config.runSpeedMetersPerSecond;
  if (buttons?.walk) maximumSpeed *= config.walkSpeedMultiplier;
  if (crouchAlpha > 0) {
    maximumSpeed = Math.min(maximumSpeed, config.crouchSpeedMetersPerSecond);
  }
  if (player.tagTicksRemaining > 0) maximumSpeed *= config.tagSpeedMultiplier;

  const currentHorizontal = { x: player.velocity.x, y: player.velocity.z };
  const desiredHorizontal = {
    x: moveDirection.x * maximumSpeed,
    y: moveDirection.y * maximumSpeed,
  };
  let horizontal: Vec2;
  if (!player.grounded) {
    horizontal = moveToward2(
      currentHorizontal,
      desiredHorizontal,
      config.airAccelerationMetersPerSecondSquared * FIXED_DELTA_SECONDS,
    );
  } else if (!hasMoveInput) {
    horizontal = applyGroundFriction(
      currentHorizontal,
      config.groundFrictionScalePerSecond,
      config.groundFlatFrictionMetersPerSecondSquared,
    );
  } else if (isCounterStrafing(currentHorizontal, moveDirection)) {
    const afterFriction = applyGroundFriction(
      currentHorizontal,
      config.groundFrictionScalePerSecond,
      config.groundFlatFrictionMetersPerSecondSquared,
    );
    horizontal = moveToward2(
      afterFriction,
      desiredHorizontal,
      config.groundAccelerationMetersPerSecondSquared * FIXED_DELTA_SECONDS,
    );
  } else {
    horizontal = moveToward2(
      currentHorizontal,
      desiredHorizontal,
      config.groundAccelerationMetersPerSecondSquared * FIXED_DELTA_SECONDS,
    );
  }

  const startedJump = player.grounded && buttons?.jump === true;
  let verticalVelocity = startedJump
    ? config.jumpVelocityMetersPerSecond
    : player.grounded
      ? 0
      : player.velocity.y;
  let verticalDisplacement = 0;
  if (!player.grounded || startedJump) {
    // Integrate the constant-gravity arc analytically over one tick. This avoids
    // adding or losing half a gravity step at takeoff and preserves the tuned apex.
    verticalDisplacement =
      verticalVelocity * FIXED_DELTA_SECONDS -
      0.5 * config.gravityMetersPerSecondSquared * FIXED_DELTA_SECONDS ** 2;
    verticalVelocity -= config.gravityMetersPerSecondSquared * FIXED_DELTA_SECONDS;
  }

  const movement = moveCapsuleInWorld(
    player.position,
    {
      x: horizontal.x * FIXED_DELTA_SECONDS,
      y: verticalDisplacement,
      z: horizontal.y * FIXED_DELTA_SECONDS,
    },
    capsuleHeight,
    state.world,
    config,
  );
  const grounded =
    movement.position.y <= movement.groundHeight + 0.0001 && verticalVelocity <= 0;

  return {
    ...player,
    position: movement.position,
    velocity: {
      x: movement.blockedX ? 0 : horizontal.x,
      y: grounded ? 0 : verticalVelocity,
      z: movement.blockedZ ? 0 : horizontal.y,
    },
    yaw: command?.yaw ?? player.yaw,
    pitch: command?.pitch ?? player.pitch,
    grounded,
    crouchAlpha,
    capsuleHeight,
    noclip,
    tagTicksRemaining: Math.max(0, player.tagTicksRemaining - 1),
  };
};

export const playerHorizontalSpeed = (player: PlayerState): number =>
  horizontalLength(player.velocity);
