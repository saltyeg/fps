import {
  applyDebugPlayerAction,
  applyDebugRoundAction,
  type DebugPlayerAction,
} from "@fps/shared";
import type { AuthoritativeRoom } from "./room";

const USAGE = [
  "status",
  "round start | next | reset",
  "money on | off",
  "credits <amount|max> [all|player-id]",
  "heal [all|player-id]",
  "kill [all|player-id]",
  "respawn [all|player-id]",
  "ammo [all|player-id]",
].join("\n");

export type AdminResult = Readonly<{
  ok: boolean;
  message: string;
  data?: unknown;
}>;

export class AdminController {
  #infiniteMoney = false;

  constructor(readonly room: AuthoritativeRoom) {}

  maintain(): void {
    if (this.#infiniteMoney) {
      this.#applyPlayerAction("all", {
        type: "credits",
        amount: this.room.state.economyConfig.maximumCredits,
      });
    }
  }

  execute(args: readonly string[]): AdminResult {
    const [command = "help", action, targetArgument] = args;
    if (command === "help") return { ok: true, message: USAGE };
    if (command === "status") {
      return {
        ok: true,
        message: `tick ${this.room.state.tick} · ${this.room.state.round.phase} · infinite money ${this.#infiniteMoney ? "on" : "off"}`,
        data: {
          tick: this.room.state.tick,
          round: this.room.state.round,
          infiniteMoney: this.#infiniteMoney,
          players: Object.values(this.room.state.players).map((player) => ({
            id: player.id,
            name: player.displayName,
            team: player.team,
            alive: player.alive,
            health: player.health,
            credits: player.credits,
          })),
        },
      };
    }
    if (command === "round") return this.#round(action);
    if (command === "money" && (action === "on" || action === "off")) {
      this.#infiniteMoney = action === "on";
      this.maintain();
      return { ok: true, message: `Infinite money ${action}` };
    }
    if (command === "credits") {
      const amount = action === "max"
        ? this.room.state.economyConfig.maximumCredits
        : Number(action);
      if (!Number.isFinite(amount) || amount < 0) {
        return { ok: false, message: "credits requires a non-negative amount or max" };
      }
      const credits = Math.min(this.room.state.economyConfig.maximumCredits, Math.floor(amount));
      return this.#mutate(targetArgument, { type: "credits", amount: credits }, `Credits set to ${credits}`);
    }
    if (command === "heal") {
      return this.#mutate(action, { type: "heal" }, "Health restored");
    }
    if (command === "kill") {
      return this.#mutate(action, { type: "kill" }, "Players eliminated");
    }
    if (command === "respawn") {
      return this.#mutate(action, { type: "respawn" }, "Players respawned");
    }
    if (command === "ammo") {
      return this.#mutate(action, { type: "ammo" }, "Ammo refilled");
    }
    return { ok: false, message: `Unknown admin command.\n${USAGE}` };
  }

  #round(action?: string): AdminResult {
    if (action === "start") {
      this.room.state = applyDebugRoundAction(this.room.state, "start");
      return { ok: true, message: `Round ${this.room.state.round.roundNumber} started` };
    }
    if (action === "next") {
      if (this.room.state.round.phase === "matchEnd") return this.#round("reset");
      this.room.state = applyDebugRoundAction(this.room.state, "next");
      return { ok: true, message: `Advancing from ${this.room.state.round.phase} on the next server tick` };
    }
    if (action === "reset") {
      this.room.state = applyDebugRoundAction(this.room.state, "reset");
      return { ok: true, message: "Match reset to round 1 buy phase" };
    }
    return { ok: false, message: "round requires start, next, or reset" };
  }

  #mutate(
    target: string | undefined,
    action: DebugPlayerAction,
    message: string,
  ): AdminResult {
    const resolvedTarget = target ?? "all";
    const changed = this.#applyPlayerAction(resolvedTarget, action);
    return changed === 0
      ? { ok: false, message: `No player matched ${resolvedTarget}` }
      : { ok: true, message: `${message} for ${changed} player${changed === 1 ? "" : "s"}` };
  }

  #applyPlayerAction(target: string, action: DebugPlayerAction): number {
    const result = applyDebugPlayerAction(this.room.state, target, action);
    this.room.state = result.state;
    return result.changed;
  }
}
