import { describe, expect, it } from "vitest";

import {
  buyResultMessage,
  getBuyButtonPresentation,
  getBuyMenuKeyAction,
  getBuyMenuPresentation,
} from "./buy-menu-input";

describe("buy menu keyboard input", () => {
  it("opens a visible, read-only menu outside Buy Phase", () => {
    const action = getBuyMenuKeyAction({
        code: "KeyB",
        repeat: false,
        editorMode: false,
        canBuy: false,
        menuOpen: false,
      });

    expect(action).toEqual({
      kind: "set-open",
      open: true,
      releasePointerLock: true,
    });
    expect(
      getBuyMenuPresentation({
        menuOpen: action.kind === "set-open" && action.open,
        canBuy: false,
        phase: "warmup",
      }),
    ).toEqual({
      hidden: false,
      purchasesEnabled: false,
      status: "Purchases unlock during Buy Phase",
    });
  });

  it("opens the menu and releases pointer lock when buying is available", () => {
    expect(
      getBuyMenuKeyAction({
        code: "KeyB",
        repeat: false,
        editorMode: false,
        canBuy: true,
        menuOpen: false,
      }),
    ).toEqual({ kind: "set-open", open: true, releasePointerLock: true });
  });

  it("closes an open menu without requesting another pointer-lock release", () => {
    expect(
      getBuyMenuKeyAction({
        code: "KeyB",
        repeat: false,
        editorMode: false,
        canBuy: true,
        menuOpen: true,
      }),
    ).toEqual({ kind: "set-open", open: false, releasePointerLock: false });
  });

  it("ignores repeats, other keys, and map-authoring mode", () => {
    expect(
      getBuyMenuKeyAction({
        code: "KeyB",
        repeat: true,
        editorMode: false,
        canBuy: true,
        menuOpen: false,
      }),
    ).toEqual({ kind: "none" });
    expect(
      getBuyMenuKeyAction({
        code: "KeyA",
        repeat: false,
        editorMode: false,
        canBuy: true,
        menuOpen: false,
      }),
    ).toEqual({ kind: "none" });
    expect(
      getBuyMenuKeyAction({
        code: "KeyB",
        repeat: false,
        editorMode: true,
        canBuy: true,
        menuOpen: false,
      }),
    ).toEqual({ kind: "none" });
  });
});

describe("buy button presentation", () => {
  it("disables owned and unaffordable weapons", () => {
    expect(getBuyButtonPresentation({
      purchasesEnabled: true,
      credits: 3_000,
      cost: 2_900,
      owned: true,
    })).toEqual({ disabled: true, detail: "Owned" });
    expect(getBuyButtonPresentation({
      purchasesEnabled: true,
      credits: 800,
      cost: 2_900,
      owned: false,
    })).toEqual({ disabled: true, detail: "¤ 2,900 · Too expensive" });
  });

  it("enables an affordable weapon during buy phase", () => {
    expect(getBuyButtonPresentation({
      purchasesEnabled: true,
      credits: 800,
      cost: 800,
      owned: false,
    })).toEqual({ disabled: false, detail: "¤ 800" });
  });

  it("formats authoritative accepted and rejected results", () => {
    expect(buyResultMessage({
      type: "buyResult",
      tick: 10,
      playerId: "local",
      weaponId: "sheriff",
      accepted: true,
      credits: 0,
    })).toBe("Purchased SHERIFF · ¤ 0 remaining");
    expect(buyResultMessage({
      type: "buyResult",
      tick: 11,
      playerId: "local",
      weaponId: "vandal",
      accepted: false,
      reason: "insufficient_credits",
      credits: 800,
    })).toBe("Insufficient credits · ¤ 800");
  });
});
