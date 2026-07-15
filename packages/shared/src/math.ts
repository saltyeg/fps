export type Vec2 = Readonly<{ x: number; y: number }>;
export type Vec3 = Readonly<{ x: number; y: number; z: number }>;

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });

export const add3 = (a: Vec3, b: Vec3): Vec3 =>
  vec3(a.x + b.x, a.y + b.y, a.z + b.z);

export const scale3 = (value: Vec3, scale: number): Vec3 =>
  vec3(value.x * scale, value.y * scale, value.z * scale);

export const horizontalLength = (value: Vec3): number =>
  Math.hypot(value.x, value.z);

export const clampMagnitude2 = (value: Vec2, maximum: number): Vec2 => {
  const length = Math.hypot(value.x, value.y);
  if (length <= maximum || length === 0) return value;
  const scale = maximum / length;
  return { x: value.x * scale, y: value.y * scale };
};

export const normalize2 = (value: Vec2): Vec2 => {
  const length = Math.hypot(value.x, value.y);
  if (length === 0) return { x: 0, y: 0 };
  return { x: value.x / length, y: value.y / length };
};

export const moveToward2 = (
  current: Vec2,
  target: Vec2,
  maximumDelta: number,
): Vec2 => {
  const dx = target.x - current.x;
  const dy = target.y - current.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= maximumDelta || distance === 0) return target;
  const scale = maximumDelta / distance;
  return { x: current.x + dx * scale, y: current.y + dy * scale };
};
