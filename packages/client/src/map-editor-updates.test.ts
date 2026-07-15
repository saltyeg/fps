import { describe, expect, it } from "vitest";
import { editorMutationPresentation } from "./map-editor-updates";

describe("map editor update presentation", () => {
  it("does not rebuild focused form controls for field edits", () => {
    expect(editorMutationPresentation("field")).toEqual({
      rebuildDom: false,
      rebuildMarkers: true,
    });
  });

  it("rebuilds the list after structural changes", () => {
    expect(editorMutationPresentation("structure").rebuildDom).toBe(true);
  });
});
