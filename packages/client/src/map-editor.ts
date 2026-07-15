import {
  Color3,
  MeshBuilder,
  PointerDragBehavior,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import {
  parseMapAuthoring,
  type MapAuthoring,
  type MapBombSite,
  type MapRope,
  type MapSpawnPoint,
  type PlayerState,
  type Vec3,
} from "@fps/shared";
import {
  editorMutationPresentation,
  type EditorMutationKind,
} from "./map-editor-updates";

type Pose = Readonly<{ position: Vec3; yaw: number }>;
type MutableSpawn = {
  id: string;
  team: PlayerState["team"];
  position: [number, number, number];
  yaw: number;
};
type MutableBombSite = {
  id: string;
  label: string;
  vertices: [number, number][];
  minimumY: number;
  maximumY: number;
};
type MutableRope = {
  id: string;
  x: number;
  z: number;
  minimumY: number;
  maximumY: number;
  radius: number;
};

const cloneSpawn = (spawn: MapSpawnPoint): MutableSpawn => ({
  ...spawn,
  position: [...spawn.position],
});
const cloneSite = (site: MapBombSite): MutableBombSite => ({
  ...site,
  vertices: site.vertices.map((vertex) => [...vertex]),
});
const cloneRope = (rope: MapRope): MutableRope => ({ ...rope });
const rounded = (value: number): number => Math.round(value * 1000) / 1000;
const degrees = (radians: number): number => rounded((radians * 180) / Math.PI);
const radians = (degreesValue: number): number => (degreesValue * Math.PI) / 180;

const material = (
  scene: Scene,
  name: string,
  color: Color3,
  alpha = 0.65,
): StandardMaterial => {
  const result = new StandardMaterial(name, scene);
  result.diffuseColor = color;
  result.emissiveColor = color.scale(0.55);
  result.alpha = alpha;
  result.disableLighting = false;
  return result;
};

export class MapEditor {
  readonly #root: HTMLElement;
  readonly #scene: Scene;
  readonly #mapName: string;
  readonly #getPose: () => Pose | undefined;
  readonly #onGizmoInteraction: (active: boolean) => void;
  readonly #spawns: MutableSpawn[];
  readonly #bombSites: MutableBombSite[];
  readonly #ropes: MutableRope[];
  readonly #markers: TransformNode[] = [];
  readonly #attackerMaterial: StandardMaterial;
  readonly #defenderMaterial: StandardMaterial;
  readonly #siteMaterial: StandardMaterial;
  readonly #draftMaterial: StandardMaterial;
  readonly #ropeMaterial: StandardMaterial;
  #draftSite: MutableBombSite | undefined;
  #selectedSiteId: string | undefined;
  #nextId = 1;
  #status = "UNSAVED CHANGES ARE KEPT IN THIS TAB";

  constructor(options: {
    root: HTMLElement;
    scene: Scene;
    mapName: string;
    initial: MapAuthoring;
    getPose: () => Pose | undefined;
    onGizmoInteraction?: (active: boolean) => void;
  }) {
    this.#root = options.root;
    this.#scene = options.scene;
    this.#mapName = options.mapName;
    this.#getPose = options.getPose;
    this.#onGizmoInteraction = options.onGizmoInteraction ?? (() => undefined);
    this.#spawns = options.initial.spawnPoints.map(cloneSpawn);
    this.#bombSites = options.initial.bombSites.map(cloneSite);
    this.#ropes = options.initial.ropes.map(cloneRope);
    this.#nextId = 1 + this.#spawns.length + this.#bombSites.length + this.#ropes.length;
    this.#attackerMaterial = material(
      options.scene,
      "editor-attacker",
      new Color3(1, 0.34, 0.25),
    );
    this.#defenderMaterial = material(
      options.scene,
      "editor-defender",
      new Color3(0.25, 0.62, 1),
    );
    this.#siteMaterial = material(
      options.scene,
      "editor-site",
      new Color3(1, 0.82, 0.15),
      0.72,
    );
    this.#draftMaterial = material(
      options.scene,
      "editor-site-draft",
      new Color3(1, 0.42, 0.15),
      0.85,
    );
    this.#ropeMaterial = material(
      options.scene,
      "editor-rope",
      new Color3(0.48, 1, 0.72),
      0.82,
    );
    this.#render();
    window.addEventListener("keydown", (event) => this.#shortcut(event));
  }

  #pose(): Pose | undefined {
    const pose = this.#getPose();
    if (!pose) this.#setStatus("PLAYER POSE IS NOT READY", true);
    return pose;
  }

  #id(prefix: string): string {
    const ids = new Set([
      ...this.#spawns.map((item) => item.id),
      ...this.#bombSites.map((item) => item.id),
      ...this.#ropes.map((item) => item.id),
      ...(this.#draftSite ? [this.#draftSite.id] : []),
    ]);
    let candidate: string;
    do candidate = `${prefix}-${this.#nextId++}`;
    while (ids.has(candidate));
    return candidate;
  }

  #captureSpawn(team: PlayerState["team"]): void {
    const pose = this.#pose();
    if (!pose) return;
    const teamCount = this.#spawns.filter((spawn) => spawn.team === team).length + 1;
    this.#spawns.push({
      id: this.#id(team === "attackers" ? "attacker" : "defender"),
      team,
      position: [rounded(pose.position.x), rounded(pose.position.y), rounded(pose.position.z)],
      yaw: rounded(pose.yaw),
    });
    this.#changed(`CAPTURED ${team.toUpperCase()} SPAWN ${teamCount}`);
  }

  #captureRope(): void {
    const pose = this.#pose();
    if (!pose) return;
    const minimumY = rounded(pose.position.y);
    this.#ropes.push({
      id: this.#id("rope"),
      x: rounded(pose.position.x),
      z: rounded(pose.position.z),
      minimumY,
      maximumY: rounded(minimumY + 4),
      radius: 0.75,
    });
    this.#changed("CAPTURED ROPE BOTTOM · MOVE TO THE TOP AND PRESS SET TOP HERE");
  }

  #captureSiteCorner(): void {
    const pose = this.#pose();
    if (!pose) return;
    if (!this.#draftSite) {
      const label = String.fromCharCode(65 + this.#bombSites.length);
      this.#draftSite = {
        id: this.#id(`site-${label.toLowerCase()}`),
        label,
        vertices: [],
        minimumY: rounded(pose.position.y - 0.25),
        maximumY: rounded(pose.position.y + 2),
      };
    }
    this.#draftSite.vertices.push([rounded(pose.position.x), rounded(pose.position.z)]);
    this.#draftSite.minimumY = Math.min(
      this.#draftSite.minimumY,
      rounded(pose.position.y - 0.25),
    );
    this.#draftSite.maximumY = Math.max(
      this.#draftSite.maximumY,
      rounded(pose.position.y + 2),
    );
    this.#changed(
      `CAPTURED ${this.#draftSite.label} CORNER ${this.#draftSite.vertices.length} · WALK TO THE NEXT CORNER`,
    );
  }

  #finishDraftSite(): void {
    const draft = this.#draftSite;
    if (!draft) {
      this.#setStatus("ADD A SITE CORNER FIRST", true);
      return;
    }
    if (draft.vertices.length < 3) {
      this.#setStatus("A BOMB SITE NEEDS AT LEAST THREE CORNERS", true);
      return;
    }
    try {
      parseMapAuthoring({
        schemaVersion: 2,
        mapName: this.#mapName,
        spawnPoints: this.#spawns,
        bombSites: [...this.#bombSites, draft],
        ropes: this.#ropes,
      });
    } catch (error) {
      this.#setStatus(
        error instanceof Error ? error.message.toUpperCase() : "SITE OUTLINE IS INVALID",
        true,
      );
      return;
    }
    this.#bombSites.push(draft);
    this.#selectedSiteId = draft.id;
    this.#draftSite = undefined;
    this.#changed(`FINISHED SITE ${draft.label} · DRAG CORNERS OR EDIT VALUES`);
  }

  #cancelDraftSite(): void {
    if (!this.#draftSite) return;
    const label = this.#draftSite.label;
    this.#draftSite = undefined;
    this.#changed(`CANCELLED SITE ${label}`);
  }

  #recaptureSpawn(index: number): void {
    const pose = this.#pose();
    const spawn = this.#spawns[index];
    if (!pose || !spawn) return;
    spawn.position = [rounded(pose.position.x), rounded(pose.position.y), rounded(pose.position.z)];
    spawn.yaw = rounded(pose.yaw);
    this.#changed(`UPDATED ${spawn.id}`);
  }

  #addCornerToSite(site: MutableBombSite): void {
    const pose = this.#pose();
    if (!pose) return;
    site.vertices.push([rounded(pose.position.x), rounded(pose.position.z)]);
    site.minimumY = Math.min(site.minimumY, rounded(pose.position.y - 0.25));
    site.maximumY = Math.max(site.maximumY, rounded(pose.position.y + 2));
    this.#changed(`ADDED CORNER ${site.vertices.length} TO SITE ${site.label}`);
  }

  #recaptureCorner(site: MutableBombSite, index: number): void {
    const pose = this.#pose();
    if (!pose || !site.vertices[index]) return;
    site.vertices[index] = [rounded(pose.position.x), rounded(pose.position.z)];
    this.#changed(`RECAPTURED ${site.label} CORNER ${index + 1}`);
  }

  #changed(message = "UNSAVED CHANGES", kind: EditorMutationKind = "structure"): void {
    this.#status = message;
    const presentation = editorMutationPresentation(kind);
    if (presentation.rebuildDom) this.#render();
    else {
      this.#setStatus(message);
      if (presentation.rebuildMarkers) this.#renderMarkers();
    }
  }

  #setStatus(message: string, error = false): void {
    this.#status = message;
    const status = this.#root.querySelector<HTMLElement>("[data-editor-status]");
    if (status) {
      status.textContent = message;
      status.classList.toggle("error", error);
    }
  }

  #numberInput(value: number, change: (next: number) => void): HTMLInputElement {
    const input = document.createElement("input");
    input.type = "number";
    input.step = "0.01";
    input.value = String(rounded(value));
    input.addEventListener("input", () => {
      const next = Number(input.value);
      if (!Number.isFinite(next)) return;
      change(next);
      this.#changed("UNSAVED FIELD EDIT", "field");
    });
    return input;
  }

  #vectorEditor(
    label: string,
    vector: [number, number, number],
    change: (axis: number, next: number) => void,
  ): HTMLElement {
    const group = document.createElement("label");
    group.className = "editor-vector";
    const title = document.createElement("span");
    title.textContent = label;
    group.append(title);
    for (let axis = 0; axis < 3; axis += 1) {
      group.append(this.#numberInput(vector[axis] ?? 0, (next) => change(axis, next)));
    }
    return group;
  }

  #button(label: string, action: () => void, danger = false): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.classList.toggle("danger", danger);
    button.addEventListener("click", action);
    return button;
  }

  #spawnRow(spawn: MutableSpawn, index: number): HTMLElement {
    const row = document.createElement("article");
    row.className = `editor-item ${spawn.team}`;
    const heading = document.createElement("header");
    heading.textContent = `${spawn.team === "attackers" ? "ATK" : "DEF"} · ${spawn.id}`;
    row.append(heading);
    row.append(
      this.#vectorEditor("POSITION X / Y / Z", spawn.position, (axis, next) => {
        spawn.position[axis] = next;
      }),
    );
    const yaw = document.createElement("label");
    yaw.className = "editor-scalar";
    yaw.append("YAW °", this.#numberInput(degrees(spawn.yaw), (next) => (spawn.yaw = radians(next))));
    row.append(yaw);
    const actions = document.createElement("div");
    actions.className = "editor-actions";
    actions.append(
      this.#button("Recapture here", () => this.#recaptureSpawn(index)),
      this.#button("Delete", () => {
        this.#spawns.splice(index, 1);
        this.#changed(`DELETED ${spawn.id}`);
      }, true),
    );
    row.append(actions);
    return row;
  }

  #cornerRow(site: MutableBombSite, vertex: [number, number], index: number): HTMLElement {
    const row = document.createElement("div");
    row.className = "editor-corner-row";
    const label = document.createElement("span");
    label.textContent = `CORNER ${index + 1}`;
    row.append(
      label,
      this.#numberInput(vertex[0], (next) => (vertex[0] = next)),
      this.#numberInput(vertex[1], (next) => (vertex[1] = next)),
      this.#button("Here", () => this.#recaptureCorner(site, index)),
      this.#button("×", () => {
        if (site.vertices.length <= 3) {
          this.#setStatus("A FINISHED SITE MUST KEEP AT LEAST THREE CORNERS", true);
          return;
        }
        site.vertices.splice(index, 1);
        this.#changed(`REMOVED ${site.label} CORNER ${index + 1}`);
      }, true),
    );
    return row;
  }

  #siteRow(site: MutableBombSite, index: number): HTMLElement {
    const row = document.createElement("article");
    row.className = "editor-item site";
    row.classList.toggle("selected", this.#selectedSiteId === site.id);
    const heading = document.createElement("header");
    const labelInput = document.createElement("input");
    labelInput.type = "text";
    labelInput.value = site.label;
    labelInput.setAttribute("aria-label", "bomb site label");
    labelInput.addEventListener("input", () => {
      site.label = labelInput.value.trim() || site.label;
      this.#changed("UNSAVED FIELD EDIT", "field");
    });
    heading.append("SITE · ", labelInput, ` · ${site.vertices.length} CORNERS`);
    row.append(heading);

    const height = document.createElement("div");
    height.className = "editor-height-range";
    height.append(
      "HEIGHT MIN / MAX",
      this.#numberInput(site.minimumY, (next) => (site.minimumY = next)),
      this.#numberInput(site.maximumY, (next) => (site.maximumY = next)),
    );
    row.append(height);
    const cornerHeader = document.createElement("div");
    cornerHeader.className = "editor-corner-header";
    cornerHeader.textContent = "OUTLINE CORNERS · X / Z";
    row.append(cornerHeader);
    for (const [vertexIndex, vertex] of site.vertices.entries()) {
      row.append(this.#cornerRow(site, vertex, vertexIndex));
    }

    const actions = document.createElement("div");
    actions.className = "editor-actions wrap";
    actions.append(
      this.#button(
        this.#selectedSiteId === site.id ? "Hide corner handles" : "Edit corner handles",
        () => {
          this.#selectedSiteId = this.#selectedSiteId === site.id ? undefined : site.id;
          this.#changed(
            this.#selectedSiteId
              ? `DRAG THE CORNER DOTS FOR SITE ${site.label}`
              : "CORNER HANDLES HIDDEN",
          );
        },
      ),
      this.#button("Add corner here", () => this.#addCornerToSite(site)),
      this.#button("Delete site", () => {
        this.#bombSites.splice(index, 1);
        if (this.#selectedSiteId === site.id) this.#selectedSiteId = undefined;
        this.#changed(`DELETED SITE ${site.label}`);
      }, true),
    );
    row.append(actions);
    return row;
  }

  #ropeRow(rope: MutableRope, index: number): HTMLElement {
    const row = document.createElement("article");
    row.className = "editor-item rope";
    const heading = document.createElement("header");
    heading.textContent = `ROPE · ${rope.id}`;
    row.append(heading);
    const horizontal = document.createElement("div");
    horizontal.className = "editor-height-range";
    horizontal.append(
      "POSITION X / Z",
      this.#numberInput(rope.x, (next) => (rope.x = next)),
      this.#numberInput(rope.z, (next) => (rope.z = next)),
    );
    row.append(horizontal);
    const height = document.createElement("div");
    height.className = "editor-height-range";
    height.append(
      "HEIGHT MIN / MAX / RADIUS",
      this.#numberInput(rope.minimumY, (next) => (rope.minimumY = next)),
      this.#numberInput(rope.maximumY, (next) => (rope.maximumY = next)),
      this.#numberInput(rope.radius, (next) => (rope.radius = next)),
    );
    row.append(height);
    const actions = document.createElement("div");
    actions.className = "editor-actions wrap";
    actions.append(
      this.#button("Set bottom here", () => {
        const pose = this.#pose();
        if (!pose) return;
        rope.x = rounded(pose.position.x);
        rope.z = rounded(pose.position.z);
        rope.minimumY = rounded(pose.position.y);
        if (rope.maximumY <= rope.minimumY) rope.maximumY = rounded(rope.minimumY + 4);
        this.#changed(`UPDATED ${rope.id} BOTTOM`);
      }),
      this.#button("Set top here", () => {
        const pose = this.#pose();
        if (!pose) return;
        rope.maximumY = rounded(Math.max(pose.position.y, rope.minimumY + 0.5));
        this.#changed(`UPDATED ${rope.id} TOP`);
      }),
      this.#button("Delete rope", () => {
        this.#ropes.splice(index, 1);
        this.#changed(`DELETED ${rope.id}`);
      }, true),
    );
    row.append(actions);
    return row;
  }

  #draftRow(site: MutableBombSite): HTMLElement {
    const row = document.createElement("article");
    row.className = "editor-item site draft";
    const heading = document.createElement("header");
    heading.textContent = `DRAWING SITE ${site.label} · ${site.vertices.length} CORNER${site.vertices.length === 1 ? "" : "S"}`;
    row.append(heading);
    const guidance = document.createElement("p");
    guidance.textContent = "Walk around the plantable boundary and add a corner at each turn. Finish after at least three corners.";
    row.append(guidance);
    const actions = document.createElement("div");
    actions.className = "editor-actions wrap";
    actions.append(
      this.#button("3 · Add corner here", () => this.#captureSiteCorner()),
      this.#button("Finish outline", () => this.#finishDraftSite()),
      this.#button("Cancel", () => this.#cancelDraftSite(), true),
    );
    row.append(actions);
    return row;
  }

  #authoring(): MapAuthoring {
    if (this.#draftSite) {
      throw new Error(`Finish or cancel the draft for site ${this.#draftSite.label} before saving`);
    }
    return parseMapAuthoring({
      schemaVersion: 2,
      mapName: this.#mapName,
      spawnPoints: this.#spawns,
      bombSites: this.#bombSites,
      ropes: this.#ropes,
    });
  }

  async #save(): Promise<void> {
    try {
      this.#setStatus("SAVING…");
      const response = await fetch("/__map-editor/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(this.#authoring()),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? `Save returned ${response.status}`);
      this.#setStatus("SAVED · RESTART SERVER / REFRESH PLAY CLIENTS");
    } catch (error) {
      this.#setStatus(
        `${error instanceof Error ? error.message : "Save failed"} · USE DOWNLOAD AS FALLBACK`,
        true,
      );
    }
  }

  #download(): void {
    try {
      const blob = new Blob([`${JSON.stringify(this.#authoring(), null, 2)}\n`], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${this.#mapName}-authoring.json`;
      link.click();
      URL.revokeObjectURL(url);
      this.#setStatus("DOWNLOADED AUTHORING JSON");
    } catch (error) {
      this.#setStatus(error instanceof Error ? error.message : "Download failed", true);
    }
  }

  #marker(
    name: string,
    position: readonly [number, number, number],
    yaw: number,
    markerMaterial: StandardMaterial,
  ): void {
    const root = new TransformNode(name, this.#scene);
    root.position.set(position[0], position[1], position[2]);
    root.rotation.y = yaw;
    const base = MeshBuilder.CreateCylinder(
      `${name}-base`,
      { diameter: 0.7, height: 0.08 },
      this.#scene,
    );
    base.parent = root;
    base.position.y = 0.04;
    base.material = markerMaterial;
    base.isPickable = false;
    const arrow = MeshBuilder.CreateBox(
      `${name}-arrow`,
      { width: 0.14, height: 0.08, depth: 1.15 },
      this.#scene,
    );
    arrow.parent = root;
    arrow.position.set(0, 0.13, 0.45);
    arrow.material = markerMaterial;
    arrow.isPickable = false;
    this.#markers.push(root);
  }

  #cornerHandle(
    root: TransformNode,
    site: MutableBombSite,
    vertex: [number, number],
    index: number,
    markerMaterial: StandardMaterial,
  ): void {
    const corner = MeshBuilder.CreateSphere(
      `editor-${site.id}-corner-${index}`,
      { diameter: 0.38, segments: 10 },
      this.#scene,
    );
    corner.parent = root;
    corner.position.set(vertex[0], site.minimumY + 0.12, vertex[1]);
    corner.material = markerMaterial;
    corner.isPickable = true;
    const drag = new PointerDragBehavior({ dragPlaneNormal: Vector3.Up() });
    drag.moveAttached = false;
    drag.onDragStartObservable.add(() => this.#onGizmoInteraction(true));
    drag.onDragObservable.add(({ delta }) => {
      vertex[0] = rounded(vertex[0] + delta.x);
      vertex[1] = rounded(vertex[1] + delta.z);
      corner.position.x = vertex[0];
      corner.position.z = vertex[1];
      this.#setStatus(`MOVING ${site.label} CORNER ${index + 1} · X ${vertex[0]} · Z ${vertex[1]}`);
    });
    drag.onDragEndObservable.add(() => {
      window.setTimeout(() => {
        this.#onGizmoInteraction(false);
        this.#changed(`MOVED ${site.label} CORNER ${index + 1}`);
      }, 0);
    });
    corner.addBehavior(drag);
  }

  #siteMarker(site: MutableBombSite, draft = false): void {
    const root = new TransformNode(`editor-${site.id}`, this.#scene);
    const markerMaterial = draft ? this.#draftMaterial : this.#siteMaterial;
    const color = draft ? new Color3(1, 0.42, 0.15) : new Color3(1, 0.82, 0.15);
    const bottom = site.vertices.map(([x, z]) => new Vector3(x, site.minimumY + 0.04, z));
    const top = site.vertices.map(([x, z]) => new Vector3(x, site.maximumY, z));
    const close = (points: Vector3[]): Vector3[] =>
      points.length >= 3 ? [...points, points[0]!.clone()] : points;
    const lines: Vector3[][] = [];
    if (bottom.length >= 2) lines.push(close(bottom), close(top));
    for (let index = 0; index < bottom.length; index += 1) {
      lines.push([bottom[index]!, top[index]!]);
    }
    if (lines.length > 0) {
      const outline = MeshBuilder.CreateLineSystem(
        `editor-${site.id}-outline`,
        { lines },
        this.#scene,
      );
      outline.parent = root;
      outline.color = color;
      outline.isPickable = false;
    }
    const handlesVisible = draft || this.#selectedSiteId === site.id;
    for (const [index, vertex] of site.vertices.entries()) {
      if (handlesVisible) this.#cornerHandle(root, site, vertex, index, markerMaterial);
      else {
        const point = MeshBuilder.CreateSphere(
          `editor-${site.id}-corner-${index}`,
          { diameter: 0.2, segments: 8 },
          this.#scene,
        );
        point.parent = root;
        point.position.set(vertex[0], site.minimumY + 0.08, vertex[1]);
        point.material = markerMaterial;
        point.isPickable = false;
      }
    }
    this.#markers.push(root);
  }

  #ropeMarker(rope: MutableRope): void {
    const root = new TransformNode(`editor-${rope.id}`, this.#scene);
    const height = Math.max(0.05, rope.maximumY - rope.minimumY);
    const shaft = MeshBuilder.CreateCylinder(
      `editor-${rope.id}-shaft`,
      { diameter: 0.08, height, tessellation: 10 },
      this.#scene,
    );
    shaft.parent = root;
    shaft.position.set(rope.x, rope.minimumY + height / 2, rope.z);
    shaft.material = this.#ropeMaterial;
    shaft.isPickable = false;
    for (const [label, y] of [["bottom", rope.minimumY], ["top", rope.maximumY]] as const) {
      const handle = MeshBuilder.CreateSphere(
        `editor-${rope.id}-${label}`,
        { diameter: Math.max(0.22, rope.radius * 0.35), segments: 8 },
        this.#scene,
      );
      handle.parent = root;
      handle.position.set(rope.x, y, rope.z);
      handle.material = this.#ropeMaterial;
      handle.isPickable = false;
    }
    this.#markers.push(root);
  }

  #renderMarkers(): void {
    for (const marker of this.#markers) marker.dispose(false, false);
    this.#markers.length = 0;
    for (const spawn of this.#spawns) {
      this.#marker(
        `editor-${spawn.id}`,
        spawn.position,
        spawn.yaw,
        spawn.team === "attackers" ? this.#attackerMaterial : this.#defenderMaterial,
      );
    }
    for (const site of this.#bombSites) this.#siteMarker(site);
    for (const rope of this.#ropes) this.#ropeMarker(rope);
    if (this.#draftSite) this.#siteMarker(this.#draftSite, true);
  }

  #shortcut(event: KeyboardEvent): void {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    if (event.code === "Digit1") this.#captureSpawn("attackers");
    else if (event.code === "Digit2") this.#captureSpawn("defenders");
    else if (event.code === "Digit3") this.#captureSiteCorner();
    else if (event.code === "Digit4") this.#captureRope();
    else if (event.code === "Enter" && this.#draftSite) this.#finishDraftSite();
    else if (event.code === "KeyK" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void this.#save();
    }
  }

  #render(): void {
    this.#root.replaceChildren();
    const header = document.createElement("header");
    header.className = "editor-header";
    const title = document.createElement("div");
    title.innerHTML = `<strong>MAP AUTHORING</strong><span>${this.#mapName.toUpperCase()} · METERS</span>`;
    const save = this.#button("Save map", () => void this.#save());
    save.className = "primary";
    header.append(title, save);
    this.#root.append(header);

    const hint = document.createElement("p");
    hint.className = "editor-hint";
    hint.textContent = "Spawns capture feet + facing. Bomb sites use polygon outlines. For a rope, stand at its bottom to capture it, then move to its top and use Set top here.";
    this.#root.append(hint);

    const palette = document.createElement("div");
    palette.className = "editor-palette";
    palette.append(
      this.#button("1 · + ATK spawn", () => this.#captureSpawn("attackers")),
      this.#button("2 · + DEF spawn", () => this.#captureSpawn("defenders")),
      this.#button(
        this.#draftSite ? "3 · Add site corner" : "3 · Start site outline",
        () => this.#captureSiteCorner(),
      ),
      this.#button("4 · + rope bottom", () => this.#captureRope()),
    );
    if (this.#draftSite) {
      palette.append(
        this.#button("Finish site", () => this.#finishDraftSite()),
        this.#button("Cancel outline", () => this.#cancelDraftSite(), true),
      );
    }
    this.#root.append(palette);

    const list = document.createElement("div");
    list.className = "editor-list";
    if (this.#draftSite) list.append(this.#draftRow(this.#draftSite));
    for (const [index, spawn] of this.#spawns.entries()) list.append(this.#spawnRow(spawn, index));
    for (const [index, site] of this.#bombSites.entries()) list.append(this.#siteRow(site, index));
    for (const [index, rope] of this.#ropes.entries()) list.append(this.#ropeRow(rope, index));
    if (list.childElementCount === 0) {
      const empty = document.createElement("p");
      empty.className = "editor-empty";
      empty.textContent = "No authored points yet. Walk to a location and use a capture button.";
      list.append(empty);
    }
    this.#root.append(list);

    const footer = document.createElement("footer");
    const status = document.createElement("span");
    status.dataset.editorStatus = "";
    status.textContent = this.#status;
    footer.append(status, this.#button("Download JSON", () => this.#download()));
    this.#root.append(footer);
    this.#renderMarkers();
  }
}
