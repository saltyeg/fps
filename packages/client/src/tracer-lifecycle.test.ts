import { describe, expect, it } from "vitest";
import {
  createTracerLifetime,
  recordTracerRender,
  shouldDisposeTracer,
} from "./tracer-lifecycle";

describe("tracer lifecycle", () => {
  it("does not expire an asynchronously received tracer before any frame renders it", () => {
    const tracer = createTracerLifetime(0);
    // A remote shot may arrive between frames. At a temporary 14 fps hitch,
    // the old 55 ms timer fires before the next 71 ms render and the tracer is
    // never visible at all.
    expect(shouldDisposeTracer(tracer, 71)).toBe(false);
  });

  it("expires only after its minimum time and two rendered frames", () => {
    const tracer = createTracerLifetime(0);
    const once = recordTracerRender(tracer);
    const twice = recordTracerRender(once);
    expect(shouldDisposeTracer(once, 200)).toBe(false);
    expect(shouldDisposeTracer(twice, 89)).toBe(false);
    expect(shouldDisposeTracer(twice, 90)).toBe(true);
  });
});
