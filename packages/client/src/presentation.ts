import type { SimulationEvent } from "@fps/shared";

export type ViewmodelState = Readonly<{
  kick: number;
  lateral: number;
  flash: number;
}>;

export type ViewmodelProfile = Readonly<{
  scale: Readonly<{ x: number; y: number; z: number }>;
  muzzleZ: number;
  hasStock: boolean;
}>;

export const IDLE_VIEWMODEL_STATE: ViewmodelState = {
  kick: 0,
  lateral: 0,
  flash: 0,
};

export const viewmodelProfile = (weaponId: string): ViewmodelProfile => {
  if (["classic", "ghost", "sheriff"].includes(weaponId)) {
    return {
      scale: { x: 0.9, y: 0.9, z: weaponId === "sheriff" ? 0.72 : 0.64 },
      muzzleZ: -0.31,
      hasStock: false,
    };
  }
  if (weaponId === "operator") {
    return { scale: { x: 1.06, y: 1.06, z: 1.2 }, muzzleZ: -0.63, hasStock: true };
  }
  return { scale: { x: 1, y: 1, z: 1 }, muzzleZ: -0.52, hasStock: true };
};

export const applyViewmodelShot = (
  state: ViewmodelState,
  shotIndex: number,
): ViewmodelState => ({
  kick: Math.min(1, state.kick + 0.58 + Math.min(shotIndex, 8) * 0.035),
  lateral: (shotIndex % 2 === 0 ? 1 : -1) * Math.min(1, 0.28 + shotIndex * 0.055),
  flash: 1,
});

export const advanceViewmodel = (
  state: ViewmodelState,
  deltaSeconds: number,
): ViewmodelState => {
  const recoilDecay = Math.exp(-15 * Math.max(0, deltaSeconds));
  const flashDecay = Math.exp(-45 * Math.max(0, deltaSeconds));
  return {
    kick: state.kick * recoilDecay,
    lateral: state.lateral * recoilDecay,
    flash: state.flash * flashDecay,
  };
};

export type RoundAnnouncement = Readonly<{
  title: string;
  detail: string;
  tone: "neutral" | "attackers" | "defenders";
  durationMs: number;
}>;

export const roundAnnouncementForEvent = (
  event: SimulationEvent,
): RoundAnnouncement | undefined => {
  if (event.type === "spikePlanted") {
    return {
      title: "SPIKE PLANTED",
      detail: "DEFEND UNTIL DETONATION",
      tone: "attackers",
      durationMs: 1_500,
    };
  }
  if (event.type === "spikeDefused") {
    return {
      title: "SPIKE DEFUSED",
      detail: "DEFENDERS SECURE THE ROUND",
      tone: "defenders",
      durationMs: 1_800,
    };
  }
  if (event.type === "spikeDetonated") {
    return {
      title: "SPIKE DETONATED",
      detail: "ATTACKERS SECURE THE ROUND",
      tone: "attackers",
      durationMs: 1_800,
    };
  }
  if (event.type !== "roundTransition" || event.phase === "warmup") return undefined;
  if (event.phase === "buy") {
    return { title: `ROUND ${event.roundNumber}`, detail: "BUY PHASE", tone: "neutral", durationMs: 1_250 };
  }
  if (event.phase === "live") {
    return { title: "ROUND LIVE", detail: "PLANT OR DEFEND THE SPIKE", tone: "neutral", durationMs: 900 };
  }
  const winner = event.winner === "attackers" ? "ATTACKERS" : "DEFENDERS";
  return {
    title: event.phase === "matchEnd" ? `${winner} WIN THE MATCH` : `${winner} WIN`,
    detail: event.phase === "matchEnd" ? "MATCH COMPLETE" : "ROUND COMPLETE",
    tone: event.winner ?? "neutral",
    durationMs: event.phase === "matchEnd" ? 3_500 : 2_000,
  };
};
