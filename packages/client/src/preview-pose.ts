export type PreviewPose = Readonly<{
  position: Readonly<{ x: number; y: number; z: number }>;
  yaw: number;
  pitch: number;
}>;

/** Parses the offline-only `preview=x,y,z[,yaw,pitch]` environment-art camera seam. */
export const parsePreviewPose = (value: string | null): PreviewPose | undefined => {
  if (!value) return undefined;
  const parts = value.split(",").map(Number);
  if (
    (parts.length !== 3 && parts.length !== 5)
    || parts.some((part) => !Number.isFinite(part))
  ) return undefined;
  return {
    position: { x: parts[0]!, y: parts[1]!, z: parts[2]! },
    yaw: parts[3] ?? 0,
    pitch: parts[4] ?? 0,
  };
};
