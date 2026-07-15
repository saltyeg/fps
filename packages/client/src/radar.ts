import type { PlayerState, SimulationState, SimulationWorld, Vec3 } from "@fps/shared";

export type RadarProjection = Readonly<{
  minimumX: number;
  maximumX: number;
  minimumZ: number;
  maximumZ: number;
}>;

export type RadarPoint = Readonly<{ x: number; y: number }>;

export type RadarPlayerContact = Readonly<{
  id: string;
  position: Vec3;
  yaw: number;
  team: PlayerState["team"];
  local: boolean;
  hasSpike: boolean;
}>;

export type RadarSpikeContact = Readonly<{
  position: Vec3;
  planted: boolean;
}>;

export const createRadarProjection = (world: SimulationWorld): RadarProjection => {
  const width = Math.max(0.001, world.bounds.max.x - world.bounds.min.x);
  const depth = Math.max(0.001, world.bounds.max.z - world.bounds.min.z);
  const size = Math.max(width, depth);
  const centerX = (world.bounds.min.x + world.bounds.max.x) / 2;
  const centerZ = (world.bounds.min.z + world.bounds.max.z) / 2;
  return {
    minimumX: centerX - size / 2,
    maximumX: centerX + size / 2,
    minimumZ: centerZ - size / 2,
    maximumZ: centerZ + size / 2,
  };
};

export const projectRadarPoint = (
  projection: RadarProjection,
  position: Pick<Vec3, "x" | "z">,
): RadarPoint => ({
  x: (position.x - projection.minimumX) / (projection.maximumX - projection.minimumX),
  y: (projection.maximumZ - position.z) / (projection.maximumZ - projection.minimumZ),
});

export const orientRadarPoint = (
  point: RadarPoint,
  team: PlayerState["team"],
): RadarPoint => team === "attackers"
  ? { x: 1 - point.x, y: 1 - point.y }
  : point;

export const radarHeadingVector = (
  yaw: number,
  team: PlayerState["team"] = "defenders",
): RadarPoint => {
  const direction = { x: Math.sin(yaw), y: -Math.cos(yaw) };
  return team === "attackers"
    ? {
        x: -direction.x === 0 ? 0 : -direction.x,
        y: -direction.y === 0 ? 0 : -direction.y,
      }
    : direction;
};

export const radarPlayerContacts = (
  state: SimulationState,
  localPlayerId: string,
): readonly RadarPlayerContact[] => {
  const localPlayer = state.players[localPlayerId];
  if (!localPlayer) return [];
  return Object.values(state.players)
    .filter((player) => player.alive && player.team === localPlayer.team)
    .sort((left, right) => {
      if (left.id === right.id) return 0;
      if (left.id === localPlayerId) return 1;
      if (right.id === localPlayerId) return -1;
      return left.id.localeCompare(right.id);
    })
    .map((player) => ({
      id: player.id,
      position: player.position,
      yaw: player.yaw,
      team: player.team,
      local: player.id === localPlayerId,
      hasSpike: player.hasSpike,
    }));
};

export const radarSpikeContact = (
  state: SimulationState,
  localPlayerId: string,
): RadarSpikeContact | undefined => {
  const localPlayer = state.players[localPlayerId];
  const spike = state.round.spike;
  if (!localPlayer || !spike.position) return undefined;
  if (spike.status === "dropped" && localPlayer.team === "attackers") {
    return { position: spike.position, planted: false };
  }
  if (spike.status === "planted" || spike.status === "defusing") {
    return { position: spike.position, planted: true };
  }
  return undefined;
};

const RADAR_SIZE = 256;
const RADAR_PADDING = 10;

const canvasPoint = (
  projection: RadarProjection,
  position: Pick<Vec3, "x" | "z">,
  team: PlayerState["team"],
) => {
  const projected = orientRadarPoint(projectRadarPoint(projection, position), team);
  const drawable = RADAR_SIZE - RADAR_PADDING * 2;
  return {
    x: RADAR_PADDING + projected.x * drawable,
    y: RADAR_PADDING + projected.y * drawable,
  };
};

const drawPolygon = (
  context: CanvasRenderingContext2D,
  projection: RadarProjection,
  vertices: readonly (readonly [number, number])[],
  team: PlayerState["team"],
): void => {
  for (const [index, vertex] of vertices.entries()) {
    const point = canvasPoint(projection, { x: vertex[0], z: vertex[1] }, team);
    if (index === 0) context.moveTo(point.x, point.y);
    else context.lineTo(point.x, point.y);
  }
  context.closePath();
};

export class RadarRenderer {
  readonly #canvas: HTMLCanvasElement;
  readonly #context: CanvasRenderingContext2D;
  readonly #backdrops: Readonly<Record<PlayerState["team"], HTMLCanvasElement>>;
  readonly #projection: RadarProjection;

  constructor(canvas: HTMLCanvasElement, world: SimulationWorld) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Radar canvas does not support 2D rendering");
    this.#canvas = canvas;
    this.#context = context;
    this.#projection = createRadarProjection(world);
    canvas.width = RADAR_SIZE;
    canvas.height = RADAR_SIZE;
    this.#backdrops = {
      attackers: document.createElement("canvas"),
      defenders: document.createElement("canvas"),
    };
    for (const team of ["attackers", "defenders"] as const) {
      this.#backdrops[team].width = RADAR_SIZE;
      this.#backdrops[team].height = RADAR_SIZE;
      this.#renderBackdrop(world, team);
    }
  }

  #renderBackdrop(world: SimulationWorld, team: PlayerState["team"]): void {
    const context = this.#backdrops[team].getContext("2d");
    if (!context) return;
    context.fillStyle = "#071216";
    context.fillRect(0, 0, RADAR_SIZE, RADAR_SIZE);
    const heightfield = world.heightfield;
    if (heightfield) {
      let minimumHeight = Number.POSITIVE_INFINITY;
      let maximumHeight = Number.NEGATIVE_INFINITY;
      for (const height of heightfield.heights) {
        if (!Number.isFinite(height)) continue;
        minimumHeight = Math.min(minimumHeight, height);
        maximumHeight = Math.max(maximumHeight, height);
      }
      const heightRange = Math.max(0.001, maximumHeight - minimumHeight);
      const stride = Math.max(1, Math.ceil(Math.max(heightfield.columns, heightfield.rows) / 150));
      for (let row = 0; row < heightfield.rows; row += stride) {
        for (let column = 0; column < heightfield.columns; column += stride) {
          const height = heightfield.heights[row * heightfield.columns + column];
          if (height === undefined || !Number.isFinite(height)) continue;
          const x = heightfield.originX + column * heightfield.cellSize;
          const z = heightfield.originZ + row * heightfield.cellSize;
          const span = heightfield.cellSize * stride;
          const topLeft = canvasPoint(this.#projection, { x, z: z + span }, team);
          const bottomRight = canvasPoint(this.#projection, { x: x + span, z }, team);
          const elevation = (height - minimumHeight) / heightRange;
          const lightness = 18 + elevation * 15;
          context.fillStyle = `hsl(172 14% ${lightness}%)`;
          context.fillRect(
            Math.min(topLeft.x, bottomRight.x),
            Math.min(topLeft.y, bottomRight.y),
            Math.max(0.7, Math.abs(bottomRight.x - topLeft.x) + 0.4),
            Math.max(0.7, Math.abs(bottomRight.y - topLeft.y) + 0.4),
          );
        }
      }
    } else {
      const topLeft = canvasPoint(this.#projection, {
        x: world.bounds.min.x,
        z: world.bounds.max.z,
      }, team);
      const bottomRight = canvasPoint(this.#projection, {
        x: world.bounds.max.x,
        z: world.bounds.min.z,
      }, team);
      context.fillStyle = "#26383a";
      context.fillRect(
        Math.min(topLeft.x, bottomRight.x),
        Math.min(topLeft.y, bottomRight.y),
        Math.abs(bottomRight.x - topLeft.x),
        Math.abs(bottomRight.y - topLeft.y),
      );
    }
    for (const site of world.bombSites) {
      context.beginPath();
      drawPolygon(context, this.#projection, site.vertices, team);
      context.fillStyle = "rgb(255 201 62 / 16%)";
      context.fill();
      context.strokeStyle = "rgb(255 209 71 / 72%)";
      context.lineWidth = 1.4;
      context.stroke();
      const center = site.vertices.reduce(
        (sum, vertex) => ({ x: sum.x + vertex[0], z: sum.z + vertex[1] }),
        { x: 0, z: 0 },
      );
      const labelPoint = canvasPoint(this.#projection, {
        x: center.x / site.vertices.length,
        z: center.z / site.vertices.length,
      }, team);
      context.fillStyle = "#ffe37b";
      context.font = "800 9px Roboto, sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(site.label, labelPoint.x, labelPoint.y);
    }
    context.strokeStyle = "rgb(164 211 199 / 42%)";
    context.lineWidth = 1;
    context.strokeRect(0.5, 0.5, RADAR_SIZE - 1, RADAR_SIZE - 1);
  }

  update(state: SimulationState, localPlayerId: string): void {
    const context = this.#context;
    const team = state.players[localPlayerId]?.team ?? "defenders";
    context.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE);
    context.drawImage(this.#backdrops[team], 0, 0);
    const spike = radarSpikeContact(state, localPlayerId);
    if (spike) {
      const point = canvasPoint(this.#projection, spike.position, team);
      context.save();
      context.translate(point.x, point.y);
      context.rotate(Math.PI / 4);
      context.fillStyle = spike.planted ? "#ff5f69" : "#ffd447";
      context.shadowColor = context.fillStyle;
      context.shadowBlur = 7;
      context.fillRect(-4, -4, 8, 8);
      context.restore();
    }
    for (const contact of radarPlayerContacts(state, localPlayerId)) {
      const point = canvasPoint(this.#projection, contact.position, team);
      const color = contact.local
        ? "#eafff8"
        : contact.team === "attackers"
          ? "#ff675c"
          : "#55aaff";
      if (contact.local) {
        const heading = radarHeadingVector(contact.yaw, team);
        const side = { x: -heading.y, y: heading.x };
        context.beginPath();
        context.moveTo(point.x + heading.x * 8, point.y + heading.y * 8);
        context.lineTo(
          point.x - heading.x * 5 + side.x * 5,
          point.y - heading.y * 5 + side.y * 5,
        );
        context.lineTo(
          point.x - heading.x * 5 - side.x * 5,
          point.y - heading.y * 5 - side.y * 5,
        );
        context.closePath();
        context.fillStyle = color;
        context.shadowColor = "#4affc7";
        context.shadowBlur = 5;
        context.fill();
        context.shadowBlur = 0;
      } else {
        context.beginPath();
        context.arc(point.x, point.y, 4, 0, Math.PI * 2);
        context.fillStyle = color;
        context.fill();
      }
      if (contact.hasSpike) {
        context.beginPath();
        context.arc(point.x, point.y, 7, 0, Math.PI * 2);
        context.strokeStyle = "#ffd447";
        context.lineWidth = 1.5;
        context.stroke();
      }
    }
  }
}
