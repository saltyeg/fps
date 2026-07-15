export type EditorMutationKind = "field" | "structure";

export const editorMutationPresentation = (kind: EditorMutationKind): Readonly<{
  rebuildDom: boolean;
  rebuildMarkers: boolean;
}> => ({
  // Field edits must preserve the live input element, selection, and focus.
  rebuildDom: kind === "structure",
  rebuildMarkers: true,
});
