import "./style.css";
import "@fontsource/roboto/latin-400.css";
import "@fontsource/roboto/latin-800.css";
import "@babylonjs/loaders/glTF";
import {
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  FreeCamera,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PhysicsAggregate,
  PhysicsMotionType,
  PhysicsShapeType,
  Quaternion,
  Scene,
  SceneLoader,
  ShaderMaterial,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";
import {
  FIXED_DELTA_SECONDS,
  DEFAULT_MOVEMENT_CONFIG,
  SIMULATION_HZ,
  WEAPONS,
  activeWeapon,
  createEmptyMapAuthoring,
  createSimulationState,
  decodeCollisionHeightfield,
  parseMapAuthoring,
  playerHorizontalSpeed,
  stepSimulation,
  weaponInSlot,
  type MapAuthoring,
  type PlayerState,
  type SimulationWorld,
} from "@fps/shared";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import {
  buyResultMessage,
  getBuyButtonPresentation,
  getBuyMenuKeyAction,
  getBuyMenuPresentation,
} from "./buy-menu-input";
import {
  combatFeedbackForEvent,
  deathPresentation,
  type CombatFeedback,
} from "./combat-feedback";
import { InputManager } from "./input";
import { MapEditor } from "./map-editor";
import { parseMapDecorationManifest } from "./map-decoration-manifest";
import { renderMapDecorations } from "./map-decoration-renderer";
import { applyWeatheredSurfaceFinish } from "./map-surface-finish";
import { NetworkSession } from "./net/session";
import { predictClientStep } from "./net/prediction";
import { WebSocketTransport } from "./net/websocket-transport";
import {
  IDLE_VIEWMODEL_STATE,
  advanceViewmodel,
  applyViewmodelShot,
  roundAnnouncementForEvent,
  viewmodelProfile,
} from "./presentation";
import { RadarRenderer } from "./radar";
import { createPlayerName } from "./player-name";
import { parsePreviewPose } from "./preview-pose";
import {
  createTracerLifetime,
  recordTracerRender,
  shouldDisposeTracer,
  type TracerLifetime,
} from "./tracer-lifecycle";
import { rightHandedCameraRotation } from "./view";

const canvas = document.querySelector<HTMLCanvasElement>("#game");
if (!canvas) throw new Error("Missing #game canvas");

const speedElement = document.querySelector<HTMLElement>("#speed");
const stanceElement = document.querySelector<HTMLElement>("#stance");
const healthElement = document.querySelector<HTMLElement>("#health");
const ammoElement = document.querySelector<HTMLElement>("#ammo");
const creditsElement = document.querySelector<HTMLElement>("#credits");
const scoreElement = document.querySelector<HTMLElement>("#score");
const phaseElement = document.querySelector<HTMLElement>("#round-phase");
const timerElement = document.querySelector<HTMLElement>("#round-timer");
const objectiveStatus = document.querySelector<HTMLElement>("#objective-status");
const objectiveStatusLabel = objectiveStatus?.querySelector<HTMLElement>("strong");
const objectiveStatusProgress = objectiveStatus?.querySelector<HTMLElement>("i");
const buyMenu = document.querySelector<HTMLElement>("#buy-menu");
const buyGrid = buyMenu?.querySelector<HTMLElement>(".buy-grid");
const buyStatus = buyMenu?.querySelector<HTMLElement>("#buy-status");
const scoreboard = document.querySelector<HTMLElement>("#scoreboard");
const scoreboardBody = scoreboard?.querySelector<HTMLTableSectionElement>("tbody");
const instructions = document.querySelector<HTMLElement>("#instructions");
const networkStatus = document.querySelector<HTMLElement>("#network-status");
const combatFeedbackElement = document.querySelector<HTMLElement>("#combat-feedback");
const combatFeedbackLabel = document.querySelector<HTMLElement>("#combat-feedback-label");
const crosshair = document.querySelector<HTMLElement>(".crosshair");
const roundAnnouncement = document.querySelector<HTMLElement>("#round-announcement");
const roundAnnouncementTitle = roundAnnouncement?.querySelector<HTMLElement>("strong");
const roundAnnouncementDetail = roundAnnouncement?.querySelector<HTMLElement>("span");
const deathOverlay = document.querySelector<HTMLElement>("#death-overlay");
const deathDetail = document.querySelector<HTMLElement>("#death-detail");
const mapEditorRoot = document.querySelector<HTMLElement>("#map-editor");
const radarCanvas = document.querySelector<HTMLCanvasElement>("#radar");
const search = new URLSearchParams(location.search);
const editorMode = search.get("edit") === "1";
document.body.classList.toggle("map-editor-mode", editorMode);

const engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: true });
const scene = new Scene(engine);
// glTF and every generated map artifact use the metadata's right-handed meter
// coordinates. This prevents Babylon's AUTO loader from inserting a mirror root.
scene.useRightHandedSystem = true;
scene.clearColor = new Color4(0.025, 0.055, 0.065, 1);

// A procedural sky keeps the prototype self-contained while giving the PBR
// map a real horizon and a stable overhead daylight reference. infiniteDistance
// makes the dome follow the camera, so its scale never leaks into gameplay.
const skyMaterial = new ShaderMaterial(
  "daylight-sky-material",
  scene,
  {
    vertexSource: `
      precision highp float;
      attribute vec3 position;
      uniform mat4 worldViewProjection;
      varying vec3 vSkyDirection;
      void main(void) {
        vSkyDirection = position;
        gl_Position = worldViewProjection * vec4(position, 1.0);
      }
    `,
    fragmentSource: `
      precision highp float;
      varying vec3 vSkyDirection;
      void main(void) {
        vec3 direction = normalize(vSkyDirection);
        vec3 ground = vec3(0.075, 0.115, 0.125);
        vec3 horizon = vec3(0.52, 0.68, 0.73);
        vec3 zenith = vec3(0.075, 0.18, 0.30);
        float upperSky = smoothstep(-0.04, 0.78, direction.y);
        vec3 color = mix(horizon, zenith, upperSky);
        color = mix(ground, color, smoothstep(-0.22, 0.025, direction.y));
        vec3 sunDirection = normalize(vec3(-0.08, 0.995, 0.055));
        float sun = pow(max(dot(direction, sunDirection), 0.0), 256.0);
        float halo = pow(max(dot(direction, sunDirection), 0.0), 18.0);
        color += vec3(1.0, 0.82, 0.58) * (sun * 0.48 + halo * 0.055);
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  },
  { attributes: ["position"], uniforms: ["worldViewProjection"] },
);
skyMaterial.backFaceCulling = false;
skyMaterial.disableDepthWrite = true;
const skyDome = MeshBuilder.CreateSphere(
  "daylight-sky",
  { diameter: 500, segments: 32, sideOrientation: Mesh.BACKSIDE },
  scene,
);
skyDome.material = skyMaterial;
skyDome.infiniteDistance = true;
skyDome.isPickable = false;
skyDome.applyFog = false;

const havok = await HavokPhysics();
const physics = new HavokPlugin(true, havok);
scene.enablePhysics(
  new Vector3(0, -DEFAULT_MOVEMENT_CONFIG.gravityMetersPerSecondSquared, 0),
  physics,
);

const material = (name: string, color: Color3, roughness = 0.8): PBRMaterial => {
  const result = new PBRMaterial(name, scene);
  result.albedoColor = color;
  result.metallic = 0.05;
  result.roughness = roughness;
  return result;
};

const arenaMeshes = [];
const floor = MeshBuilder.CreateGround("floor", { width: 24, height: 24 }, scene);
arenaMeshes.push(floor);
floor.material = material("floor-mat", new Color3(0.11, 0.16, 0.17));
new PhysicsAggregate(floor, PhysicsShapeType.BOX, { mass: 0 }, scene);

const wallMaterial = material("wall-mat", new Color3(0.24, 0.3, 0.29));
const accentMaterial = material("accent-mat", new Color3(0.9, 0.16, 0.23), 0.55);
const tracerMaterial = new StandardMaterial("tracer-material", scene);
tracerMaterial.diffuseColor = new Color3(0.42, 1, 0.78);
tracerMaterial.emissiveColor = new Color3(0.2, 1, 0.62);
tracerMaterial.disableLighting = true;

const createBox = (
  name: string,
  position: Vector3,
  size: Vector3,
  boxMaterial = wallMaterial,
): void => {
  const mesh = MeshBuilder.CreateBox(name, { width: size.x, height: size.y, depth: size.z }, scene);
  arenaMeshes.push(mesh);
  mesh.position.copyFrom(position);
  mesh.material = boxMaterial;
  new PhysicsAggregate(mesh, PhysicsShapeType.BOX, { mass: 0 }, scene);
};

createBox("north-wall", new Vector3(0, 1.5, 12.25), new Vector3(25, 3, 0.5));
createBox("south-wall", new Vector3(0, 1.5, -12.25), new Vector3(25, 3, 0.5));
createBox("east-wall", new Vector3(12.25, 1.5, 0), new Vector3(0.5, 3, 25));
createBox("west-wall", new Vector3(-12.25, 1.5, 0), new Vector3(0.5, 3, 25));
createBox("center-cover", new Vector3(0, 1, 2.4), new Vector3(3, 2, 0.8), accentMaterial);
createBox("crouch-cover", new Vector3(4.5, 0.5, 0), new Vector3(1, 1, 4));

type RuntimeMapMetadata = MapAuthoring & Readonly<{
  geometry: {
    bounds: {
      min: readonly [number, number, number];
      max: readonly [number, number, number];
    };
  };
  artifacts: { lightmap?: string | null; deterministicCollision?: string };
}>;

const requestedMap = search.get("map") ?? "split";
let runtimeWorld: SimulationWorld | undefined;
let runtimeSpawns: RuntimeMapMetadata["spawnPoints"] = [];
let runtimeAuthoring = createEmptyMapAuthoring(requestedMap);
if (requestedMap && /^[a-z0-9][a-z0-9-]*$/.test(requestedMap)) {
  try {
    const metadata = (await fetch(`/${requestedMap}/meta.json`).then((response) => {
      if (!response.ok) throw new Error(`Map metadata returned ${response.status}`);
      return response.json();
    })) as RuntimeMapMetadata;
    if (!metadata.artifacts.deterministicCollision) {
      throw new Error("Map metadata does not name a deterministic collision artifact");
    }
    const [heightfieldBytes, visual, collision, decorationManifestValue] = await Promise.all([
      fetch(`/${requestedMap}/${metadata.artifacts.deterministicCollision}`).then((response) => {
        if (!response.ok) throw new Error(`Map collision returned ${response.status}`);
        return response.arrayBuffer();
      }),
      SceneLoader.ImportMeshAsync("", `/${requestedMap}/`, "visual.glb", scene),
      SceneLoader.ImportMeshAsync("", `/${requestedMap}/`, "collision.glb", scene),
      fetch(`/${requestedMap}/decoration-runtime.json`).then((response) => {
        if (response.status === 404) return undefined;
        if (!response.ok) throw new Error(`Map decoration returned ${response.status}`);
        return response.json() as Promise<unknown>;
      }),
    ]);
    const heightfield = decodeCollisionHeightfield(heightfieldBytes);
    const vector = (values: readonly [number, number, number]) => ({
      x: values[0],
      y: values[1],
      z: values[2],
    });
    const parsedAuthoring = parseMapAuthoring(metadata);
    runtimeWorld = {
      floorHeight: metadata.geometry.bounds.min[1],
      bounds: {
        min: vector(metadata.geometry.bounds.min),
        max: vector(metadata.geometry.bounds.max),
      },
      obstacles: [],
      heightfield,
      bombSites: parsedAuthoring.bombSites,
      ropes: parsedAuthoring.ropes,
    };
    runtimeSpawns = metadata.spawnPoints;
    runtimeAuthoring = parsedAuthoring;
    for (const mesh of arenaMeshes) mesh.setEnabled(false);
    applyWeatheredSurfaceFinish(visual.meshes, scene);
    if (metadata.artifacts?.lightmap) {
      const lightmap = new Texture(`/${requestedMap}/${metadata.artifacts.lightmap}`, scene);
      lightmap.coordinatesIndex = 1;
      for (const mesh of visual.meshes) {
        if (mesh.material instanceof PBRMaterial) {
          mesh.material.lightmapTexture = lightmap;
          mesh.material.useLightmapAsShadowmap = true;
        }
      }
    }
    if (decorationManifestValue !== undefined) {
      const decorationManifest = parseMapDecorationManifest(decorationManifestValue);
      if (decorationManifest.mapName !== requestedMap) {
        throw new Error(
          `Map decoration is for ${decorationManifest.mapName}, not ${requestedMap}`,
        );
      }
      renderMapDecorations(scene, decorationManifest);
    }
    for (const mesh of collision.meshes) {
      if (mesh.getTotalVertices() === 0) continue;
      mesh.isVisible = false;
      mesh.isPickable = false;
      new PhysicsAggregate(mesh, PhysicsShapeType.MESH, { mass: 0 }, scene);
    }
  } catch (error) {
    if (networkStatus) networkStatus.textContent = "MAP LOAD FAILED · FALLBACK ARENA";
    console.error(`Could not load map ${requestedMap}`, error);
  }
}

const light = new HemisphericLight("sky-light", new Vector3(0, 1, 0), scene);
light.intensity = 2.1;
light.groundColor = new Color3(0.2, 0.25, 0.26);
const sunLight = new DirectionalLight(
  "overhead-sun",
  new Vector3(0.08, -0.995, -0.055),
  scene,
);
sunLight.intensity = 0.55;
sunLight.diffuse = new Color3(1, 0.93, 0.82);

const camera = new FreeCamera("player-camera", new Vector3(0, 1.62, -5), scene);
camera.minZ = 0.03;
camera.fov = (70.53 * Math.PI) / 180;
camera.inputs.clear();
scene.activeCamera = camera;

const polishedViewmodelMaterial = (
  name: string,
  color: Color3,
  metallic: number,
  roughness: number,
): PBRMaterial => {
  const result = new PBRMaterial(name, scene);
  result.albedoColor = color;
  result.metallic = metallic;
  result.roughness = roughness;
  result.clearCoat.isEnabled = true;
  result.clearCoat.intensity = 0.65;
  result.clearCoat.roughness = Math.max(0.04, roughness * 0.55);
  return result;
};
const viewmodelMaterial = polishedViewmodelMaterial(
  "viewmodel-gunmetal",
  new Color3(0.19, 0.25, 0.28),
  0.78,
  0.18,
);
const viewmodelAccentMaterial = polishedViewmodelMaterial(
  "viewmodel-dark-metal",
  new Color3(0.065, 0.085, 0.1),
  0.88,
  0.12,
);
const knifeBladeMaterial = polishedViewmodelMaterial(
  "viewmodel-knife-polished-steel",
  new Color3(0.56, 0.66, 0.69),
  0.35,
  0.08,
);
knifeBladeMaterial.clearCoat.intensity = 1;
knifeBladeMaterial.emissiveColor = new Color3(0.018, 0.024, 0.026);
const knifeGripMaterial = polishedViewmodelMaterial(
  "viewmodel-knife-grip",
  new Color3(0.075, 0.09, 0.105),
  0.55,
  0.22,
);
const spikeBodyMaterial = new PBRMaterial("viewmodel-spike-body", scene);
spikeBodyMaterial.albedoColor = new Color3(0.075, 0.095, 0.105);
spikeBodyMaterial.metallic = 0.12;
spikeBodyMaterial.roughness = 0.58;
const spikePanelMaterial = new PBRMaterial("viewmodel-spike-panel", scene);
spikePanelMaterial.albedoColor = new Color3(0.16, 0.22, 0.23);
spikePanelMaterial.metallic = 0.2;
spikePanelMaterial.roughness = 0.46;

// The weapon is camera-space presentation, not a world entity. Rendering it in
// a late group with a fresh depth buffer prevents walls from clipping through
// it while leaving hitscan entirely in the shared simulation.
scene.setRenderingAutoClearDepthStencil(1, true, true, true);
const viewmodelRoot = new TransformNode("weapon-viewmodel", scene);
viewmodelRoot.parent = camera;
viewmodelRoot.position.set(0.28, -0.25, -0.58);
viewmodelRoot.rotation.set(0.035, -0.075, 0.015);
const gunViewmodelRoot = new TransformNode("gun-viewmodel", scene);
gunViewmodelRoot.parent = viewmodelRoot;
const knifeViewmodelRoot = new TransformNode("knife-viewmodel", scene);
knifeViewmodelRoot.parent = viewmodelRoot;
knifeViewmodelRoot.rotation.set(-0.32, 0.08, -0.6);
const spikeViewmodelRoot = new TransformNode("spike-viewmodel", scene);
spikeViewmodelRoot.parent = viewmodelRoot;
spikeViewmodelRoot.rotation.set(-0.2, 0.15, -0.1);
const viewmodelPart = (
  name: string,
  size: Readonly<{ width: number; height: number; depth: number }>,
  position: Readonly<{ x: number; y: number; z: number }>,
  accent = false,
  parent = gunViewmodelRoot,
  materialOverride?: PBRMaterial,
) => {
  const mesh = MeshBuilder.CreateBox(name, size, scene);
  mesh.parent = parent;
  mesh.position.set(position.x, position.y, position.z);
  mesh.material = materialOverride ?? (accent ? viewmodelAccentMaterial : viewmodelMaterial);
  mesh.renderingGroupId = 1;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  return mesh;
};
viewmodelPart("viewmodel-receiver", { width: 0.115, height: 0.105, depth: 0.42 }, { x: 0, y: 0, z: 0 });
viewmodelPart("viewmodel-barrel", { width: 0.035, height: 0.035, depth: 0.3 }, { x: 0, y: 0.018, z: -0.35 }, true);
const viewmodelStock = viewmodelPart("viewmodel-stock", { width: 0.09, height: 0.09, depth: 0.19 }, { x: 0, y: -0.005, z: 0.29 }, true);
viewmodelPart("viewmodel-grip", { width: 0.07, height: 0.2, depth: 0.09 }, { x: 0, y: -0.13, z: 0.08 }, true);
viewmodelPart("viewmodel-sight", { width: 0.035, height: 0.035, depth: 0.06 }, { x: 0, y: 0.07, z: -0.04 }, true);
const knifeBlade = viewmodelPart(
  "viewmodel-knife-blade",
  { width: 0.055, height: 0.018, depth: 0.52 },
  { x: 0, y: 0, z: -0.22 },
  false,
  knifeViewmodelRoot,
  knifeBladeMaterial,
);
knifeBlade.scaling.z = 1.15;
viewmodelPart(
  "viewmodel-knife-grip",
  { width: 0.075, height: 0.06, depth: 0.2 },
  { x: 0, y: -0.01, z: 0.14 },
  true,
  knifeViewmodelRoot,
  knifeGripMaterial,
);
viewmodelPart(
  "viewmodel-spike-core",
  { width: 0.25, height: 0.28, depth: 0.36 },
  { x: 0, y: 0, z: 0 },
  true,
  spikeViewmodelRoot,
  spikeBodyMaterial,
);
viewmodelPart(
  "viewmodel-spike-panel",
  { width: 0.19, height: 0.18, depth: 0.018 },
  { x: 0, y: 0.01, z: -0.19 },
  false,
  spikeViewmodelRoot,
  spikePanelMaterial,
);
const muzzleFlashMaterial = new StandardMaterial("muzzle-flash-material", scene);
muzzleFlashMaterial.diffuseColor = new Color3(1, 0.54, 0.12);
muzzleFlashMaterial.emissiveColor = new Color3(1, 0.3, 0.035);
muzzleFlashMaterial.disableLighting = true;
const muzzleFlash = MeshBuilder.CreateSphere("viewmodel-muzzle-flash", { diameter: 0.095, segments: 6 }, scene);
muzzleFlash.parent = viewmodelRoot;
muzzleFlash.material = muzzleFlashMaterial;
muzzleFlash.renderingGroupId = 1;
muzzleFlash.alwaysSelectAsActiveMesh = true;
muzzleFlash.isPickable = false;
muzzleFlash.setEnabled(false);

const worldSpikeMaterial = new StandardMaterial("world-spike-material", scene);
worldSpikeMaterial.diffuseColor = new Color3(0.11, 0.15, 0.16);
worldSpikeMaterial.emissiveColor = new Color3(0.05, 0.7, 0.48);
const worldSpike = MeshBuilder.CreateBox(
  "world-spike",
  { width: 0.28, height: 0.42, depth: 0.28 },
  scene,
);
worldSpike.material = worldSpikeMaterial;
worldSpike.isPickable = false;
worldSpike.setEnabled(false);

const capsule = MeshBuilder.CreateCapsule(
  "player-kinematic-capsule",
  {
    radius: DEFAULT_MOVEMENT_CONFIG.capsuleRadiusMeters,
    height: DEFAULT_MOVEMENT_CONFIG.standingCapsuleHeightMeters,
    tessellation: 12,
  },
  scene,
);
capsule.isVisible = false;
capsule.position.set(0, DEFAULT_MOVEMENT_CONFIG.standingCapsuleHeightMeters / 2, -5);
const capsulePhysics = new PhysicsAggregate(
  capsule,
  PhysicsShapeType.CAPSULE,
  { mass: 1, restitution: 0, friction: 0 },
  scene,
);
capsulePhysics.body.setMotionType(PhysicsMotionType.ANIMATED);

let editorGizmoInteraction = false;
const input = new InputManager(canvas, () => !editorGizmoInteraction);
let buyMenuRequested = false;
let scoreboardRequested = false;
let buyFeedback: string | undefined;
let buyFeedbackTimer: number | undefined;
if (buyGrid) {
  const groups = (["primary", "secondary"] as const).map((slot) => {
    const group = document.createElement("section");
    group.className = "weapon-group";
    group.dataset.slot = slot;
    const heading = document.createElement("h2");
    heading.textContent = slot;
    const list = document.createElement("div");
    list.className = "weapon-list";
    const buttons = Object.values(WEAPONS)
      .filter((weapon) => weapon.slot === slot)
      .map((weapon) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.weapon = weapon.id;
        const name = document.createElement("b");
        name.textContent = weapon.displayName;
        const cost = document.createElement("span");
        cost.textContent = weapon.cost === 0 ? "Free" : `¤ ${weapon.cost.toLocaleString()}`;
        button.append(name, cost);
        return button;
      });
    list.append(...buttons);
    group.append(heading, list);
    return group;
  });
  buyGrid.replaceChildren(...groups);
}
const buyButtons = Array.from(
  buyMenu?.querySelectorAll<HTMLButtonElement>("[data-weapon]") ?? [],
);
window.addEventListener("keydown", (event) => {
  if (event.code === "Tab" && !editorMode) {
    event.preventDefault();
    scoreboardRequested = true;
  }
  const buyMenuAction = getBuyMenuKeyAction({
    code: event.code,
    repeat: event.repeat,
    editorMode,
    canBuy:
      Boolean(buyMenu) &&
      simulation.round.enabled &&
      simulation.round.phase === "buy",
    menuOpen: buyMenuRequested,
  });
  if (buyMenuAction.kind === "none") return;

  event.preventDefault();
  buyMenuRequested = buyMenuAction.open;
  // Make the menu visible before releasing pointer lock so B never looks like
  // it merely dropped gameplay focus.
  buyMenu?.classList.toggle("hidden", !buyMenuAction.open);
  if (
    buyMenuAction.releasePointerLock &&
    document.pointerLockElement === canvas
  ) {
    document.exitPointerLock();
  }
});
window.addEventListener("keyup", (event) => {
  if (event.code === "Tab") scoreboardRequested = false;
});
window.addEventListener("blur", () => {
  scoreboardRequested = false;
});
buyButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const weaponId = button.dataset.weapon;
    if (weaponId) {
      input.queueBuy(weaponId);
      buyFeedback = "Purchase requested…";
    }
  });
});
let localPlayerId = "local";
let simulation = createSimulationState([localPlayerId, "target-a", "target-b", "target-c"]);
if (runtimeWorld) {
  const attackers = runtimeSpawns.filter((spawn) => spawn.team === "attackers");
  const defenders = runtimeSpawns.filter((spawn) => spawn.team === "defenders");
  const players = Object.fromEntries(
    Object.entries(simulation.players).map(([id, player], index) => {
      const candidates = index === 0 ? attackers : defenders;
      const spawn = candidates[index % Math.max(1, candidates.length)];
      if (!spawn) return [id, player];
      const position = {
        x: spawn.position[0],
        y: spawn.position[1],
        z: spawn.position[2],
      };
      return [
        id,
        {
          ...player,
          team: spawn.team,
          position,
          spawnPosition: position,
          yaw: spawn.yaw,
        },
      ];
    }),
  );
  simulation = { ...simulation, world: runtimeWorld, players };
}
const previewPose = search.get("offline") === "1"
  ? parsePreviewPose(search.get("preview"))
  : undefined;
if (previewPose) {
  const player = simulation.players[localPlayerId];
  if (player) {
    simulation = {
      ...simulation,
      players: {
        ...simulation.players,
        [localPlayerId]: {
          ...player,
          position: previewPose.position,
          spawnPosition: previewPose.position,
          yaw: previewPose.yaw,
          pitch: previewPose.pitch,
          noclip: true,
          grounded: false,
        },
      },
    };
  }
}
const initialPlayer = simulation.players[localPlayerId];
if (initialPlayer) input.setLook(initialPlayer.yaw, initialPlayer.pitch);
let lookInitializedPlayerId = localPlayerId;
const radarRenderer = radarCanvas
  ? new RadarRenderer(radarCanvas, simulation.world)
  : undefined;
if (editorMode) {
  if (instructions) {
    instructions.querySelector("strong")!.textContent = "Map authoring mode";
    instructions.querySelector("span")!.textContent =
      "Click world to move · Esc releases mouse · 1/2 capture spawns · 3 adds a site corner · 4 captures a rope bottom · Enter finishes site · Ctrl/Cmd+K saves";
  }
  if (mapEditorRoot && runtimeWorld) {
    new MapEditor({
      root: mapEditorRoot,
      scene,
      mapName: requestedMap,
      initial: runtimeAuthoring,
      getPose: () => {
        const player = simulation.players[localPlayerId];
        return player ? { position: player.position, yaw: player.yaw } : undefined;
      },
      onGizmoInteraction: (active) => {
        editorGizmoInteraction = active;
      },
    });
  } else if (mapEditorRoot) {
    mapEditorRoot.textContent = "Map authoring unavailable because the requested map failed to load.";
  }
}
const targetVisuals = new Map<string, TransformNode>();
const createTargetVisual = (playerId: string): TransformNode => {
  const root = new TransformNode(`${playerId}-visual`, scene);
  const body = MeshBuilder.CreateCapsule(
    `${playerId}-body`,
    { radius: 0.3, height: 1.5, tessellation: 12 },
    scene,
  );
  body.parent = root;
  body.position.y = 0.75;
  body.material = accentMaterial;
  const head = MeshBuilder.CreateSphere(`${playerId}-head`, { diameter: 0.36, segments: 12 }, scene);
  head.parent = root;
  head.position.y = 1.64;
  head.material = wallMaterial;
  targetVisuals.set(playerId, root);
  return root;
};
for (const playerId of Object.keys(simulation.players)) {
  if (playerId !== localPlayerId) createTargetVisual(playerId);
}

type ShotEffect = {
  tracer: ReturnType<typeof MeshBuilder.CreateTube>;
  impact: ReturnType<typeof MeshBuilder.CreateSphere>;
  lifetime: TracerLifetime;
};
const shotEffects: ShotEffect[] = [];
const showShot = (origin: { x: number; y: number; z: number }, end: { x: number; y: number; z: number }): void => {
  const tracer = MeshBuilder.CreateTube(
    `tracer-${simulation.tick}`,
    {
      path: [new Vector3(origin.x, origin.y, origin.z), new Vector3(end.x, end.y, end.z)],
      radius: 0.008,
      tessellation: 4,
      cap: 2,
    },
    scene,
  );
  tracer.material = tracerMaterial;
  tracer.isPickable = false;
  const impact = MeshBuilder.CreateSphere(
    `impact-${simulation.tick}`,
    { diameter: 0.075, segments: 6 },
    scene,
  );
  impact.position.set(end.x, end.y, end.z);
  impact.material = accentMaterial;
  impact.isPickable = false;
  shotEffects.push({ tracer, impact, lifetime: createTracerLifetime(performance.now()) });
};
let viewmodelState = IDLE_VIEWMODEL_STATE;
const presentLocalShot = (event: typeof simulation.events[number]): void => {
  if (event.type !== "shot" || event.shooterId !== localPlayerId) return;
  viewmodelState = applyViewmodelShot(viewmodelState, event.shotIndex);
};
let combatFeedbackTimer: number | undefined;
const showCombatFeedback = (feedback: CombatFeedback): void => {
  if (!combatFeedbackElement || !combatFeedbackLabel) return;
  if (combatFeedbackTimer !== undefined) window.clearTimeout(combatFeedbackTimer);
  combatFeedbackLabel.textContent = feedback.label;
  combatFeedbackElement.className = feedback.tone;
  combatFeedbackTimer = window.setTimeout(() => {
    combatFeedbackElement.className = "hidden";
    combatFeedbackTimer = undefined;
  }, feedback.tone === "kill" ? 650 : 280);
};
const presentCombatEvent = (event: typeof simulation.events[number]): void => {
  const feedback = combatFeedbackForEvent(event, localPlayerId);
  if (feedback) showCombatFeedback(feedback);
};
const presentBuyResult = (event: typeof simulation.events[number]): void => {
  if (event.type !== "buyResult" || event.playerId !== localPlayerId) return;
  buyFeedback = buyResultMessage(event);
  if (buyFeedbackTimer !== undefined) window.clearTimeout(buyFeedbackTimer);
  buyFeedbackTimer = window.setTimeout(() => {
    buyFeedback = undefined;
    buyFeedbackTimer = undefined;
  }, 1_800);
};
let roundAnnouncementTimer: number | undefined;
const presentRoundEvent = (event: typeof simulation.events[number]): void => {
  const presentation = roundAnnouncementForEvent(event);
  if (!presentation || !roundAnnouncement) return;
  if (roundAnnouncementTimer !== undefined) window.clearTimeout(roundAnnouncementTimer);
  if (roundAnnouncementTitle) roundAnnouncementTitle.textContent = presentation.title;
  if (roundAnnouncementDetail) roundAnnouncementDetail.textContent = presentation.detail;
  roundAnnouncement.className = presentation.tone;
  roundAnnouncementTimer = window.setTimeout(() => {
    roundAnnouncement.className = "hidden";
    roundAnnouncementTimer = undefined;
  }, presentation.durationMs);
};
const offline = editorMode || search.get("offline") === "1";
const session = offline
  ? undefined
  : new NetworkSession(
      new WebSocketTransport(),
      runtimeWorld ?? simulation.world,
      requestedMap,
    );
if (offline && networkStatus) networkStatus.textContent = "OFFLINE LAB";
session?.onStatus((status) => {
  if (networkStatus) networkStatus.textContent = status;
});
session?.onState((state) => {
  if (session.playerId) {
    localPlayerId = session.playerId;
    if (lookInitializedPlayerId !== localPlayerId) {
      const authoritativePlayer = state.players[localPlayerId];
      if (authoritativePlayer) {
        input.setLook(authoritativePlayer.yaw, authoritativePlayer.pitch);
        lookInitializedPlayerId = localPlayerId;
      }
    }
  }
  simulation = state;
});
session?.onEvents((events) => {
  for (const event of events) {
    if (event.type === "shot" && event.weaponId !== "knife" && event.shooterId !== localPlayerId) {
      showShot(event.origin, event.end);
    }
    presentCombatEvent(event);
    presentBuyResult(event);
    presentRoundEvent(event);
  }
});
if (session) {
  const serverUrl = search.get("server") ?? `ws://${location.hostname}:8080`;
  const playerName = search.get("name") ?? createPlayerName();
  void session.connect(serverUrl, playerName).catch((error: unknown) => {
    if (networkStatus) {
      networkStatus.textContent = error instanceof Error ? "SERVER UNREACHABLE" : "NETWORK ERROR";
    }
  });
}
let accumulator = 0;
let previousTime = performance.now() / 1000;

document.addEventListener("pointerlockchange", () => {
  instructions?.classList.toggle("hidden", document.pointerLockElement === canvas);
});

engine.runRenderLoop(() => {
  const now = performance.now() / 1000;
  const frameDelta = Math.min(0.1, now - previousTime);
  accumulator += frameDelta;
  previousTime = now;
  viewmodelState = advanceViewmodel(viewmodelState, frameDelta);

  while (accumulator >= FIXED_DELTA_SECONDS) {
    if (session?.playerId) localPlayerId = session.playerId;
    const command = input.command(localPlayerId, simulation.tick);
    if (session?.playerId) session.sendInput(command);
    simulation = session
      ? predictClientStep(simulation, localPlayerId, command)
      : stepSimulation(simulation, [command]);
    for (const event of simulation.events) {
      if (event.type === "shot" && event.weaponId !== "knife") showShot(event.origin, event.end);
      presentLocalShot(event);
      presentCombatEvent(event);
      presentBuyResult(event);
      presentRoundEvent(event);
    }
    accumulator -= FIXED_DELTA_SECONDS;
  }

  const player = simulation.players[localPlayerId];
  if (player) {
    const config = simulation.movementConfig;
    const eyeHeight =
      config.standingEyeHeightMeters +
      (config.crouchedEyeHeightMeters - config.standingEyeHeightMeters) * player.crouchAlpha;
    const cameraPosition = new Vector3(
      player.position.x,
      player.position.y + eyeHeight,
      player.position.z,
    );
    camera.position.copyFrom(cameraPosition);
    // A right-handed Babylon camera looks down local -Z. Shared yaw zero looks
    // down world +Z, and shared negative pitch means up.
    const cameraRotation = rightHandedCameraRotation(player.yaw, player.pitch);
    camera.rotation.set(cameraRotation.x, cameraRotation.y, cameraRotation.z);

    const capsulePosition = new Vector3(
      player.position.x,
      player.position.y + player.capsuleHeight / 2,
      player.position.z,
    );
    capsulePhysics.body.setTargetTransform(capsulePosition, Quaternion.Identity());

    if (speedElement) speedElement.textContent = `${playerHorizontalSpeed(player).toFixed(2)} m/s`;
    if (stanceElement) {
      stanceElement.textContent = player.noclip
        ? "NOCLIP · SPACE UP · CTRL DOWN"
        : player.crouchAlpha > 0.5
          ? "CROUCHED"
          : "STANDING";
    }
    if (healthElement) healthElement.textContent = `${player.health} HP`;
    if (ammoElement) {
      const weapon = activeWeapon(player);
      const slotKey = player.loadout.activeSlot === "primary"
        ? "1"
        : player.loadout.activeSlot === "secondary"
          ? "2"
          : "3";
      ammoElement.textContent = player.objectiveEquipped
        ? "4 · SPIKE · HOLD E TO PLANT"
        : weapon.weaponId === "knife"
          ? "3 · KNIFE"
          : `${slotKey} · ${weapon.weaponId.toUpperCase()} · ${weapon.magazineAmmo} / ${weapon.reserveAmmo}`;
    }
    if (creditsElement) creditsElement.textContent = `¤ ${player.credits.toLocaleString()}`;
    viewmodelRoot.setEnabled(player.alive);
    const weapon = activeWeapon(player);
    const profile = viewmodelProfile(weapon.weaponId);
    viewmodelRoot.scaling.set(profile.scale.x, profile.scale.y, profile.scale.z);
    viewmodelRoot.position.set(
      0.28 + viewmodelState.lateral * 0.015,
      -0.25 - viewmodelState.kick * 0.018,
      -0.58 + viewmodelState.kick * 0.06,
    );
    viewmodelRoot.rotation.set(
      0.035 - viewmodelState.kick * 0.13,
      -0.075 + viewmodelState.lateral * 0.018,
      0.015 + viewmodelState.lateral * 0.025,
    );
    viewmodelStock.setEnabled(profile.hasStock);
    gunViewmodelRoot.setEnabled(!player.objectiveEquipped && weapon.weaponId !== "knife");
    knifeViewmodelRoot.setEnabled(!player.objectiveEquipped && weapon.weaponId === "knife");
    spikeViewmodelRoot.setEnabled(player.objectiveEquipped);
    muzzleFlash.position.set(0, 0.018, profile.muzzleZ);
    muzzleFlash.scaling.setAll(0.65 + viewmodelState.flash * 0.7);
    muzzleFlash.setEnabled(
      player.alive &&
      !player.objectiveEquipped &&
      weapon.weaponId !== "knife" &&
      viewmodelState.flash > 0.08,
    );
    crosshair?.classList.toggle("recoil", viewmodelState.kick > 0.12);
    const death = deathPresentation(player, simulation.round.enabled);
    deathOverlay?.classList.toggle("hidden", death.hidden);
    if (deathDetail) deathDetail.textContent = death.detail;
  }

  const round = simulation.round;
  if (scoreElement) scoreElement.textContent = `${round.attackerScore} — ${round.defenderScore}`;
  if (phaseElement) phaseElement.textContent = `${round.phase.toUpperCase()} · R${round.roundNumber}`;
  const remainingTicks = Math.max(
    0,
    ((round.spike.status === "planted" || round.spike.status === "defusing")
      ? round.spike.detonateAtTick ?? round.phaseEndsAtTick
      : round.phaseEndsAtTick) - simulation.tick,
  );
  const remainingSeconds = Math.ceil(remainingTicks / SIMULATION_HZ);
  if (timerElement) {
    timerElement.textContent = `${Math.floor(remainingSeconds / 60)}:${String(remainingSeconds % 60).padStart(2, "0")}`;
  }
  const spike = round.spike;
  const objectiveActive = ["planting", "planted", "defusing"].includes(spike.status);
  objectiveStatus?.classList.toggle("hidden", !objectiveActive);
  objectiveStatus?.classList.toggle("defusing", spike.status === "defusing");
  if (objectiveStatusLabel) {
    objectiveStatusLabel.textContent = spike.status === "planting"
      ? "PLANTING SPIKE"
      : spike.status === "defusing"
        ? "DEFUSING SPIKE"
        : "SPIKE PLANTED";
  }
  if (objectiveStatusProgress) {
    const progress = spike.status === "planting"
      ? spike.progressTicks / simulation.roundConfig.spikePlantTicks
      : spike.status === "defusing"
        ? spike.progressTicks / simulation.roundConfig.spikeDefuseTicks
        : 1;
    objectiveStatusProgress.style.width = `${Math.max(0, Math.min(1, progress)) * 100}%`;
  }
  const worldSpikeVisible = (spike.status === "dropped" || spike.status === "planted" || spike.status === "defusing") && spike.position !== undefined;
  worldSpike.setEnabled(worldSpikeVisible);
  if (worldSpikeVisible && spike.position) {
    worldSpike.position.set(spike.position.x, spike.position.y + 0.21, spike.position.z);
    worldSpike.rotation.y += frameDelta * (spike.status === "dropped" ? 1.2 : 0.12);
    const pulse = spike.status === "planted" || spike.status === "defusing"
      ? 0.7 + Math.sin(now * 8) * 0.18
      : 0.35;
    worldSpikeMaterial.emissiveColor.set(0.08, pulse, 0.38);
  }
  const canBuy = round.enabled && round.phase === "buy";
  const buyPresentation = getBuyMenuPresentation({
    menuOpen: buyMenuRequested,
    canBuy,
    phase: round.phase,
  });
  buyMenu?.classList.toggle("hidden", buyPresentation.hidden);
  if (buyStatus) {
    buyStatus.textContent = `${buyFeedback ?? buyPresentation.status} · Press B to close`;
  }
  for (const button of buyButtons) {
    const definition = button.dataset.weapon
      ? WEAPONS[button.dataset.weapon]
      : undefined;
    if (!definition || !player) {
      button.disabled = true;
      continue;
    }
    const owned = weaponInSlot(player.loadout, definition.slot)?.weaponId === definition.id;
    const presentation = getBuyButtonPresentation({
      purchasesEnabled: buyPresentation.purchasesEnabled,
      credits: player.credits,
      cost: definition.cost,
      owned,
    });
    button.disabled = presentation.disabled;
    button.classList.toggle("owned", owned);
    const detail = button.querySelector("span");
    if (detail) detail.textContent = presentation.detail;
  }
  scoreboard?.classList.toggle("hidden", !scoreboardRequested);
  if (scoreboardRequested && scoreboardBody) {
    const rows = Object.values(simulation.players)
      .sort((left, right) =>
        left.team === right.team ? left.id.localeCompare(right.id) : left.team.localeCompare(right.team),
      )
      .map((entry) => {
        const row = document.createElement("tr");
        row.className = entry.team;
        row.classList.toggle("local", entry.id === localPlayerId);
        const values = [
          `${entry.team === "attackers" ? "ATK" : "DEF"} · ${entry.displayName}`,
          [
            entry.loadout.primary?.weaponId.toUpperCase(),
            entry.loadout.secondary.weaponId.toUpperCase(),
          ].filter(Boolean).join(" + "),
          entry.alive ? String(entry.health) : "DEAD",
          `¤ ${entry.credits.toLocaleString()}`,
          String(entry.kills),
          String(entry.deaths),
        ];
        for (const value of values) {
          const cell = document.createElement("td");
          cell.textContent = value;
          row.append(cell);
        }
        return row;
      });
    scoreboardBody.replaceChildren(...rows);
  }

  for (const playerId of Object.keys(simulation.players)) {
    if (playerId !== localPlayerId && !targetVisuals.has(playerId)) createTargetVisual(playerId);
  }
  for (const [playerId, visual] of targetVisuals) {
    const target = session?.interpolatedPlayer(playerId) ?? simulation.players[playerId];
    if (!target || playerId === localPlayerId) {
      visual.setEnabled(false);
      continue;
    }
    visual.position.set(target.position.x, target.position.y, target.position.z);
    visual.setEnabled(target.alive);
  }

  radarRenderer?.update(simulation, localPlayerId);

  scene.render();
  for (let index = shotEffects.length - 1; index >= 0; index -= 1) {
    const effect = shotEffects[index]!;
    effect.lifetime = recordTracerRender(effect.lifetime);
    if (!shouldDisposeTracer(effect.lifetime, performance.now())) continue;
    effect.tracer.dispose();
    effect.impact.dispose();
    shotEffects.splice(index, 1);
  }
});

window.addEventListener("resize", () => engine.resize());
