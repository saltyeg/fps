import { describe, expect, it } from "vitest";
import { createPlayerName } from "./player-name";

describe("client player name", () => {
  it("uses randomUUID when the origin exposes it", () => {
    expect(createPlayerName({
      randomUUID: () => "1234abcd-rest-of-the-id",
      getRandomValues: (bytes) => bytes,
    })).toBe("Player-1234");
  });

  it("works when a plain-HTTP LAN origin does not expose randomUUID", () => {
    expect(createPlayerName({
      getRandomValues: (bytes) => {
        bytes.set([0xab, 0xcd]);
        return bytes;
      },
    })).toBe("Player-abcd");
  });
});
