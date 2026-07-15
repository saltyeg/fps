export type TracerLifetime = Readonly<{
  createdAtMs: number;
  renderedFrames: number;
}>;

export const createTracerLifetime = (createdAtMs: number): TracerLifetime => ({
  createdAtMs,
  renderedFrames: 0,
});

export const recordTracerRender = (lifetime: TracerLifetime): TracerLifetime => ({
  ...lifetime,
  renderedFrames: lifetime.renderedFrames + 1,
});

export const shouldDisposeTracer = (lifetime: TracerLifetime, nowMs: number): boolean =>
  lifetime.renderedFrames >= 2 && nowMs - lifetime.createdAtMs >= 90;
