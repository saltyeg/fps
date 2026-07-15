import { SIMULATION_HZ, type PlayerState, type SimulationEvent } from "@fps/shared";

export type CombatFeedback = Readonly<{
  label: string;
  tone: "hit" | "headshot" | "kill";
}>;

export const combatFeedbackForEvent = (
  event: SimulationEvent,
  localPlayerId: string,
): CombatFeedback | undefined => {
  if (event.type === "hit" && event.shooterId === localPlayerId) {
    return {
      label: event.region === "head"
        ? `HEADSHOT · ${event.damage}`
        : `${event.region.toUpperCase()} · ${event.damage}`,
      tone: event.region === "head" ? "headshot" : "hit",
    };
  }
  if (event.type === "kill" && event.killerId === localPlayerId) {
    return {
      label: event.region === "head" ? "HEADSHOT ELIMINATION" : "ELIMINATION",
      tone: "kill",
    };
  }
  return undefined;
};

export type DeathPresentation = Readonly<{
  hidden: boolean;
  detail: string;
}>;

export const deathPresentation = (
  player: PlayerState,
  roundEnabled: boolean,
): DeathPresentation => {
  if (player.alive) return { hidden: true, detail: "" };
  if (roundEnabled) return { hidden: false, detail: "Waiting for the next round" };
  return {
    hidden: false,
    detail: `Respawning in ${(player.respawnTicksRemaining / SIMULATION_HZ).toFixed(1)}s`,
  };
};
