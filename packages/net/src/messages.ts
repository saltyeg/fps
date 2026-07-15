import { z } from "zod";
import {
  DEFAULT_SIMULATION_SEED,
  type InputCommand,
  type PlayerState,
  type RoundState,
  type SimulationEvent,
} from "@fps/shared";

export const PROTOCOL_VERSION = 1;

const vector2Schema = z.object({ x: z.number().finite(), y: z.number().finite() });
const vector3Schema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
});
const buttonsSchema = z.object({
  fire: z.boolean(),
  jump: z.boolean(),
  crouch: z.boolean(),
  walk: z.boolean(),
  use: z.boolean(),
});
export const inputCommandSchema = z.object({
  playerId: z.string().min(1),
  tick: z.number().int().nonnegative(),
  move: vector2Schema,
  yaw: z.number().finite(),
  pitch: z.number().finite(),
  buttons: buttonsSchema,
  verticalMove: z.number().min(-1).max(1).optional(),
  noclipToggle: z.boolean().optional(),
  buy: z.object({ weaponId: z.string().min(1) }).optional(),
  equip: z.enum(["primary", "secondary", "knife", "spike"]).optional(),
});

export const clientMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("join"),
    protocolVersion: z.literal(PROTOCOL_VERSION),
    playerName: z.string().trim().min(1).max(24),
  }),
  z.object({
    type: z.literal("input"),
    sequence: z.number().int().nonnegative(),
    lastSnapshotId: z.number().int().nonnegative(),
    command: inputCommandSchema,
  }),
]);

const playerStateSchema = z.custom<PlayerState>(
  (value) =>
    typeof value === "object" &&
    value !== null &&
    typeof (value as { id?: unknown }).id === "string" &&
    vector3Schema.safeParse((value as { position?: unknown }).position).success,
  "Invalid player state",
);
const simulationEventSchema = z.custom<SimulationEvent>(
  (value) => typeof value === "object" && value !== null && "type" in value,
  "Invalid combat event",
);
const roundStateSchema = z.custom<RoundState>(
  (value) =>
    typeof value === "object" &&
    value !== null &&
    typeof (value as { phase?: unknown }).phase === "string",
  "Invalid round state",
);

export const serverMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("welcome"),
    protocolVersion: z.literal(PROTOCOL_VERSION),
    playerId: z.string().min(1),
    serverTick: z.number().int().nonnegative(),
    simulationHz: z.number().positive(),
    snapshotHz: z.number().positive(),
    mapName: z.string().min(1),
  }),
  z.object({
    type: z.literal("snapshot"),
    snapshotId: z.number().int().positive(),
    baseSnapshotId: z.number().int().nonnegative(),
    full: z.boolean(),
    serverTick: z.number().int().nonnegative(),
    randomSeed: z.number().int().nonnegative().default(DEFAULT_SIMULATION_SEED),
    acknowledgedInputTick: z.number().int(),
    round: roundStateSchema,
    players: z.record(z.string(), playerStateSchema),
    removedPlayerIds: z.array(z.string()),
  }),
  z.object({
    type: z.literal("events"),
    serverTick: z.number().int().nonnegative(),
    events: z.array(simulationEventSchema),
  }),
  z.object({ type: z.literal("error"), code: z.string(), message: z.string() }),
]);

export type ClientMessage =
  | Readonly<{ type: "join"; protocolVersion: 1; playerName: string }>
  | Readonly<{
      type: "input";
      sequence: number;
      lastSnapshotId: number;
      command: InputCommand;
    }>;
export type ServerMessage = z.infer<typeof serverMessageSchema>;
export type WelcomeMessage = Extract<ServerMessage, { type: "welcome" }>;
export type SnapshotMessage = Extract<ServerMessage, { type: "snapshot" }>;

export const parseClientMessage = (data: string): ClientMessage =>
  clientMessageSchema.parse(JSON.parse(data)) as ClientMessage;

export const parseServerMessage = (data: string): ServerMessage =>
  serverMessageSchema.parse(JSON.parse(data));
