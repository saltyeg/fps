export type ClientRandomSource = Readonly<{
  randomUUID?: () => string;
  getRandomValues: (bytes: Uint8Array) => Uint8Array;
}>;

export const createPlayerName = (
  source: ClientRandomSource = globalThis.crypto,
): string => {
  if (typeof source.randomUUID === "function") {
    return `Player-${source.randomUUID().slice(0, 4)}`;
  }

  const bytes = source.getRandomValues(new Uint8Array(2));
  const suffix = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `Player-${suffix}`;
};
