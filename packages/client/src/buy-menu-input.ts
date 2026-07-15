import type { EconomyEvent } from "@fps/shared";

export interface BuyMenuKeyContext {
  readonly code: string;
  readonly repeat: boolean;
  readonly editorMode: boolean;
  readonly canBuy: boolean;
  readonly menuOpen: boolean;
}

export type BuyMenuKeyAction =
  | Readonly<{ kind: "none" }>
  | Readonly<{
      kind: "set-open";
      open: boolean;
      releasePointerLock: boolean;
    }>;

export interface BuyMenuPresentationContext {
  readonly menuOpen: boolean;
  readonly canBuy: boolean;
  readonly phase: string;
}

export interface BuyMenuPresentation {
  readonly hidden: boolean;
  readonly purchasesEnabled: boolean;
  readonly status: string;
}

export interface BuyButtonPresentationContext {
  readonly purchasesEnabled: boolean;
  readonly credits: number;
  readonly cost: number;
  readonly owned: boolean;
}

export interface BuyButtonPresentation {
  readonly disabled: boolean;
  readonly detail: string;
}

export const getBuyButtonPresentation = (
  context: BuyButtonPresentationContext,
): BuyButtonPresentation => {
  if (context.owned) return { disabled: true, detail: "Owned" };
  const cost = context.cost === 0 ? "Free" : `¤ ${context.cost.toLocaleString()}`;
  if (!context.purchasesEnabled) return { disabled: true, detail: cost };
  if (context.credits < context.cost) return { disabled: true, detail: `${cost} · Too expensive` };
  return { disabled: false, detail: cost };
};

export const buyResultMessage = (event: EconomyEvent): string => {
  if (event.accepted) {
    return `Purchased ${event.weaponId.toUpperCase()} · ¤ ${event.credits.toLocaleString()} remaining`;
  }
  const reason = event.reason === "insufficient_credits"
    ? "Insufficient credits"
    : event.reason === "already_owned"
      ? "Already owned"
      : event.reason === "wrong_phase"
        ? "Buy phase ended"
        : "Purchase rejected";
  return `${reason} · ¤ ${event.credits.toLocaleString()}`;
};

export const getBuyMenuKeyAction = (
  context: BuyMenuKeyContext,
): BuyMenuKeyAction => {
  if (
    context.editorMode ||
    context.code !== "KeyB" ||
    context.repeat
  ) {
    return { kind: "none" };
  }

  const open = !context.menuOpen;
  return {
    kind: "set-open",
    open,
    releasePointerLock: open,
  };
};

export const getBuyMenuPresentation = (
  context: BuyMenuPresentationContext,
): BuyMenuPresentation => ({
  hidden: !context.menuOpen,
  purchasesEnabled: context.canBuy,
  status: context.canBuy
    ? "Purchases available"
    : context.phase === "warmup"
      ? "Purchases unlock during Buy Phase"
      : `Purchases unavailable during ${context.phase.toUpperCase()}`,
});
