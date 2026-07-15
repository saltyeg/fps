declare module "occt-import-js" {
  type Occt = {
    ReadStepFile(content: Uint8Array, params: Record<string, unknown> | null): unknown;
  };
  const initialize: () => Promise<Occt>;
  export default initialize;
}
