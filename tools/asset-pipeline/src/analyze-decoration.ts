import { parseMapAuthoring } from "@fps/shared";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { buildDecorationCandidatePlan, type DecorationCandidatePlan } from "./decoration-candidate-plan";
import {
  analyzeDecorationPlacement,
  type DecorationPlacementAnalysis,
  type PlacementWallPatch,
} from "./decoration-placement-analysis";

const args = process.argv.slice(2);
const mapIndex = args.indexOf("--map-dir");
const mapValue = mapIndex >= 0 ? args[mapIndex + 1] : undefined;
const authoringIndex = args.indexOf("--authoring-file");
const authoringValue = authoringIndex >= 0 ? args[authoringIndex + 1] : undefined;
if (!mapValue) {
  throw new Error(
    "Usage: pnpm plan:decoration -- --map-dir maps/<name> [--authoring-file path]",
  );
}
const mapDirectory = resolve(process.env.INIT_CWD ?? process.cwd(), mapValue);
const decorationDirectory = join(mapDirectory, "decoration");
const authoringPath = authoringValue
  ? resolve(process.env.INIT_CWD ?? process.cwd(), authoringValue)
  : join(mapDirectory, "authoring.json");
const authoringContents = await readFile(authoringPath, "utf8");
const [plan, authoring] = await Promise.all([
  buildDecorationCandidatePlan(mapDirectory, { authoringContents }),
  Promise.resolve(parseMapAuthoring(JSON.parse(authoringContents))),
]);
const analysis = await analyzeDecorationPlacement(mapDirectory, {
  policy: {
    quietSpawnRadiusMeters: plan.densityRules.quietSpawnRadiusMeters,
    ropeExclusionPaddingMeters: plan.densityRules.ropeExclusionPaddingMeters,
    siteReviewRingMeters: plan.densityRules.siteReviewRingMeters,
  },
  zones: plan.zones.map((zone) => ({ ...zone, kind: "route" as const })),
  exclusions: plan.exclusions,
  authoringContents,
});

const escape = (value: string): string => value
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;");

type Projection = Readonly<{
  minimumX: number;
  maximumX: number;
  minimumZ: number;
  maximumZ: number;
  width: number;
  height: number;
  padding: number;
}>;

const projectionFor = (placementAnalysis: DecorationPlacementAnalysis): Projection => {
  const bounds = placementAnalysis.patches.reduce(
    (result, patch) => {
      const extentX = Math.abs(patch.horizontalAxis[0]) * patch.widthMeters / 2;
      const extentZ = Math.abs(patch.horizontalAxis[2]) * patch.widthMeters / 2;
      return {
        minimumX: Math.min(result.minimumX, patch.centerMeters[0] - extentX),
        maximumX: Math.max(result.maximumX, patch.centerMeters[0] + extentX),
        minimumZ: Math.min(result.minimumZ, patch.centerMeters[2] - extentZ),
        maximumZ: Math.max(result.maximumZ, patch.centerMeters[2] + extentZ),
      };
    },
    {
      minimumX: Number.POSITIVE_INFINITY,
      maximumX: Number.NEGATIVE_INFINITY,
      minimumZ: Number.POSITIVE_INFINITY,
      maximumZ: Number.NEGATIVE_INFINITY,
    },
  );
  const worldWidth = bounds.maximumX - bounds.minimumX;
  const worldHeight = bounds.maximumZ - bounds.minimumZ;
  const width = 980;
  return {
    ...bounds,
    width,
    height: width * worldHeight / worldWidth,
    padding: 26,
  };
};

const project = (projection: Projection, x: number, z: number) => ({
  x: projection.padding
    + (x - projection.minimumX) / (projection.maximumX - projection.minimumX)
      * (projection.width - projection.padding * 2),
  y: projection.padding
    + (projection.maximumZ - z) / (projection.maximumZ - projection.minimumZ)
      * (projection.height - projection.padding * 2),
});

const patchLine = (projection: Projection, patch: PlacementWallPatch, className: string): string => {
  const halfWidth = patch.widthMeters / 2;
  const start = project(
    projection,
    patch.centerMeters[0] - patch.horizontalAxis[0] * halfWidth,
    patch.centerMeters[2] - patch.horizontalAxis[2] * halfWidth,
  );
  const end = project(
    projection,
    patch.centerMeters[0] + patch.horizontalAxis[0] * halfWidth,
    patch.centerMeters[2] + patch.horizontalAxis[2] * halfWidth,
  );
  return `<line class="${className}" x1="${start.x.toFixed(2)}" y1="${start.y.toFixed(2)}" x2="${end.x.toFixed(2)}" y2="${end.y.toFixed(2)}" />`;
};

const intentClass = (assetId: string): string => {
  if (assetId.includes("faultline") || assetId.includes("site-a")) return "selected coral";
  if (assetId.includes("confluence") || assetId.includes("site-b")) return "selected teal";
  if (assetId.includes("hazard")) return "selected hazard";
  if (assetId.includes("service")) return "selected bone";
  return "selected weather";
};

const MAP_SVG_STYLES = `
  .map-bg{fill:#09171a}.nav-route{fill:none;stroke:#386d67;stroke-width:2;opacity:.25;stroke-dasharray:5 5}
  .wall{stroke-width:1.45;opacity:.62}.wall.quiet-concrete{stroke:#62706d;opacity:.45}.wall.neutral-transit{stroke:#718482}.wall.a-transit{stroke:#9b6a60}.wall.b-transit{stroke:#4f8b86}.wall.utility-concrete{stroke:#746f85}.wall.site-a-perimeter{stroke:#bd846c}.wall.site-b-perimeter{stroke:#5d9993}
  .selected{stroke-width:6;opacity:1;stroke-linecap:round}.selected.coral{stroke:#d96b5f}.selected.teal{stroke:#4fa99d}.selected.bone{stroke:#d8d2bd}.selected.hazard{stroke:#e4bb61}.selected.weather{stroke:#8db8b3}.selected.planned{stroke:#bd8cff;stroke-dasharray:8 5}
  .site{fill:#e4bb6124;stroke:#e4bb61;stroke-width:1.6}.site-label{fill:#ffe08a;font:900 18px Roboto,Arial,sans-serif;text-anchor:middle}.rope{fill:none;stroke:#9d82db;stroke-width:2}.rope-label,.zone-label{fill:#829794;font:9px Roboto,Arial,sans-serif}.zone-label{text-anchor:middle;opacity:.58}.spawn.attackers{fill:#ef7063}.spawn.defenders{fill:#62a8df}.placement-marker{fill:#071115;stroke:#f6fff9;stroke-width:1.4}.planned-marker{stroke:#d8b5ff}.placement-label{fill:#fff;font:900 10px Roboto,Arial,sans-serif;text-anchor:middle;dominant-baseline:central}
`;

const renderMap = (
  placementAnalysis: DecorationPlacementAnalysis,
  candidatePlan: DecorationCandidatePlan,
): string => {
  const projection = projectionFor(placementAnalysis);
  const byId = new Map(placementAnalysis.patches.map((patch) => [patch.id, patch]));
  const baselineById = new Map(
    candidatePlan.baselineWallTreatments.map((treatment) => [treatment.wallPatchId, treatment]),
  );
  const baseWalls = placementAnalysis.patches.map((patch) =>
    patchLine(
      projection,
      patch,
      `wall ${baselineById.get(patch.id)?.finishId ?? "neutral-transit"}`,
    )).join("");
  const navRoutes = placementAnalysis.navigation.routes.map((route) => {
    const points = route.points.map(([x, , z]) => {
      const point = project(projection, x, z);
      return `${point.x.toFixed(2)},${point.y.toFixed(2)}`;
    }).join(" ");
    return `<polyline class="nav-route" points="${points}"/>`;
  }).join("");
  const sites = authoring.bombSites.map((site) => {
    const points = site.vertices.map(([x, z]) => {
      const point = project(projection, x, z);
      return `${point.x.toFixed(2)},${point.y.toFixed(2)}`;
    }).join(" ");
    const centerX = site.vertices.reduce((sum, vertex) => sum + vertex[0], 0) / site.vertices.length;
    const centerZ = site.vertices.reduce((sum, vertex) => sum + vertex[1], 0) / site.vertices.length;
    const center = project(projection, centerX, centerZ);
    return `<polygon class="site" points="${points}"/><text class="site-label" x="${center.x}" y="${center.y}">${escape(site.label)}</text>`;
  }).join("");
  const ropes = authoring.ropes.map((rope) => {
    const point = project(projection, rope.x, rope.z);
    return `<circle class="rope" cx="${point.x}" cy="${point.y}" r="7"/><text class="rope-label" x="${point.x + 10}" y="${point.y - 8}">${escape(rope.id)}</text>`;
  }).join("");
  const spawns = authoring.spawnPoints.map((spawn) => {
    const point = project(projection, spawn.position[0], spawn.position[2]);
    return `<circle class="spawn ${spawn.team}" cx="${point.x}" cy="${point.y}" r="3.5"/>`;
  }).join("");
  const selected = candidatePlan.intents.map((intent, index) => {
    const candidate = intent.selectedCandidate;
    if (!candidate) return "";
    const patch = byId.get(candidate.wallPatchId);
    if (!patch) return "";
    const point = project(
      projection,
      candidate.worldCenterMeters[0],
      candidate.worldCenterMeters[2],
    );
    return `${patchLine(projection, patch, intentClass(intent.assetId))}<circle class="placement-marker" cx="${point.x}" cy="${point.y}" r="9"/><text class="placement-label" x="${point.x}" y="${point.y}">${index + 1}</text>`;
  }).join("");
  const planned = candidatePlan.assetGapIntents.map((intent, index) => {
    const candidate = intent.selectedCandidate;
    if (!candidate) return "";
    const patch = byId.get(candidate.wallPatchId);
    if (!patch) return "";
    const point = project(
      projection,
      candidate.worldCenterMeters[0],
      candidate.worldCenterMeters[2],
    );
    const markerNumber = candidatePlan.intents.length + index + 1;
    return `${patchLine(projection, patch, "selected planned")}<circle class="placement-marker planned-marker" cx="${point.x}" cy="${point.y}" r="9"/><text class="placement-label" x="${point.x}" y="${point.y}">${markerNumber}</text>`;
  }).join("");
  const zones = placementAnalysis.zones.map((zone) => {
    const point = project(projection, zone.centerMeters[0], zone.centerMeters[2]);
    return `<text class="zone-label" x="${point.x}" y="${point.y}">${escape(zone.id)}</text>`;
  }).join("");
  return `<svg viewBox="0 0 ${projection.width} ${projection.height}" role="img" aria-label="Top-down Split decoration placement analysis"><rect class="map-bg" width="100%" height="100%"/>${navRoutes}${baseWalls}${sites}${ropes}${spawns}${selected}${planned}${zones}</svg>`;
};

const renderMapSvg = (
  placementAnalysis: DecorationPlacementAnalysis,
  candidatePlan: DecorationCandidatePlan,
): string => renderMap(placementAnalysis, candidatePlan)
  .replace("<svg ", "<svg xmlns=\"http://www.w3.org/2000/svg\" ")
  .replace(">", `><style>${MAP_SVG_STYLES}</style>`);

const targetText = (intent: DecorationCandidatePlan["intents"][number]): string =>
  intent.target.kind === "zones"
    ? intent.target.zoneIds.join(" + ")
    : `review ring: ${intent.target.siteIds.join(" + ")}`;

const renderHtml = (
  placementAnalysis: DecorationPlacementAnalysis,
  candidatePlan: DecorationCandidatePlan,
): string => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Split decoration placement review</title>
<style>
  :root{color-scheme:dark;--bg:#071115;--panel:#0d1b1e;--line:#2c4143;--text:#edf2ee;--muted:#94a7a3;--coral:#d96b5f;--teal:#4fa99d;--bone:#d8d2bd;--gold:#e4bb61}
  *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:Roboto,Arial,sans-serif}main{max-width:1700px;margin:auto;padding:42px}.eyebrow,.label{font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:#56ddbc;font-weight:800}h1{font-size:48px;margin:8px 0 10px}h2{font-size:26px;margin:0}p{color:var(--muted);line-height:1.55}.gate{border:1px solid #b48a43;color:#f0c978;padding:9px 13px;letter-spacing:.12em;text-transform:uppercase;font-size:11px;font-weight:800}.header{display:flex;justify-content:space-between;gap:24px;align-items:flex-start}.metrics{display:grid;grid-template-columns:repeat(6,1fr);gap:12px;margin:28px 0}.metric,.card,.map-panel,.notice{background:var(--panel);border:1px solid var(--line)}.metric{padding:18px}.metric strong{display:block;font-size:30px}.metric span{color:var(--muted);font-size:12px}.layout{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(420px,1fr);gap:20px;align-items:start}.map-panel{padding:16px;position:sticky;top:16px}.map-panel svg{display:block;width:100%;height:auto}.map-bg{fill:#09171a}.nav-route{fill:none;stroke:#386d67;stroke-width:2;opacity:.25;stroke-dasharray:5 5}.wall{stroke-width:1.45;opacity:.62}.wall.quiet-concrete{stroke:#62706d;opacity:.45}.wall.neutral-transit{stroke:#718482}.wall.a-transit{stroke:#9b6a60}.wall.b-transit{stroke:#4f8b86}.wall.utility-concrete{stroke:#746f85}.wall.site-a-perimeter{stroke:#bd846c}.wall.site-b-perimeter{stroke:#5d9993}.selected{stroke-width:6;opacity:1;stroke-linecap:round}.selected.coral{stroke:var(--coral)}.selected.teal{stroke:var(--teal)}.selected.bone{stroke:var(--bone)}.selected.hazard{stroke:var(--gold)}.selected.weather{stroke:#8db8b3}.selected.planned{stroke:#bd8cff;stroke-dasharray:8 5}.site{fill:#e4bb6124;stroke:#e4bb61;stroke-width:1.6}.site-label{fill:#ffe08a;font-size:18px;font-weight:900;text-anchor:middle}.rope{fill:none;stroke:#9d82db;stroke-width:2}.rope-label,.zone-label{fill:#829794;font-size:9px}.zone-label{text-anchor:middle;opacity:.58}.spawn.attackers{fill:#ef7063}.spawn.defenders{fill:#62a8df}.placement-marker{fill:#071115;stroke:#f6fff9;stroke-width:1.4}.planned-marker{stroke:#d8b5ff}.placement-label{fill:#fff;font-weight:900;font-size:10px;text-anchor:middle;dominant-baseline:central}.intent-list{display:grid;gap:10px}.intent{padding:16px;display:grid;grid-template-columns:34px 1fr;gap:12px}.number{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;background:#173032;color:#fff;font-weight:900}.intent h3{margin:0 0 4px;font-size:16px}.meta{display:flex;flex-wrap:wrap;gap:7px;margin:9px 0}.tag{border:1px solid #345052;padding:4px 7px;font-size:10px;color:#afc1bd}.intent p{font-size:12px;margin:7px 0}.intent code{font-size:11px;color:#c9d8d4}.section-head{display:flex;align-items:end;justify-content:space-between;margin:48px 0 16px}.gaps{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.gap{padding:18px}.gap h3{margin:6px 0}.gap strong{color:#55dcbc}.gap ol{padding-left:20px;color:#b9c8c4;font-size:11px;line-height:1.55}.notice{margin-top:22px;padding:18px;border-left:4px solid var(--gold)}@media(max-width:1100px){main{padding:20px}.metrics{grid-template-columns:repeat(2,1fr)}.layout{grid-template-columns:1fr}.map-panel{position:static}.gaps{grid-template-columns:1fr}h1{font-size:36px}}
</style></head><body><main>
<header class="header"><div><div class="eyebrow">Split · environment-art planning</div><h1>Coverage before production</h1><p>Every playable wall receives a full-surface material treatment, including low-frequency variation through the aiming band. Authored accents remain sparse and geometry-backed. No decal mesh, material atlas, GLB, collision, navmesh, or lightmap has been modified.</p></div><div class="gate">Coverage review · pending</div></header>
<section class="metrics">
  <div class="metric"><strong>${candidatePlan.summary.attackerAuthoredPlacementCount}</strong><span>attacker-side accents</span></div>
  <div class="metric"><strong>${candidatePlan.accentCoverageByZone.find((coverage) => coverage.zoneId === "central-vertical")?.selectedPlacementCount ?? 0}</strong><span>Mid accents · max gap ${candidatePlan.accentCoverageByZone.find((coverage) => coverage.zoneId === "central-vertical")?.maximumPlanarDistanceToPlacementMeters?.toFixed(1) ?? "n/a"} m</span></div>
  <div class="metric"><strong>${candidatePlan.summary.totalPlannedPlacementCount}</strong><span>planned wall placements</span></div>
  <div class="metric"><strong>${candidatePlan.summary.plannedNewAssetCount}</strong><span>new assets planned</span></div>
  <div class="metric"><strong>${candidatePlan.summary.targetUniqueAssetCount}</strong><span>target unique sources</span></div>
  <div class="metric"><strong>${candidatePlan.summary.baselineTreatedWallPatchCount}/${placementAnalysis.statistics.gameplayFacingPatchCount}</strong><span>baseline-treated walls</span></div>
</section>
<section class="layout"><div class="map-panel">${renderMap(placementAnalysis, candidatePlan)}<p>Wall color: planned full-surface finish—coral A-leaning, teal B-leaning, violet utility, pale quiet/neutral · green dashed: nav-path context · solid numbered: approved-source placement · purple dashed numbered: proposed new asset. Purple rings are rope semantics, not decoration markers.</p></div><div class="intent-list">
${candidatePlan.intents.map((intent, index) => {
  const selected = intent.selectedCandidate;
  return `<article class="card intent"><div class="number">${index + 1}</div><div><h3>${escape(intent.id)}</h3><div class="meta"><span class="tag">${escape(intent.assetId)}</span><span class="tag">${escape(targetText(intent))}</span><span class="tag">${escape(intent.preferredHeight)}</span>${selected ? `<span class="tag">${selected.heightAboveFloorIntervalMeters.map((value) => value.toFixed(2)).join("–")} m above floor</span>` : ""}</div><p>${escape(intent.rationale)}</p>${selected ? `<code>${escape(selected.wallPatchId)} · world ${selected.worldCenterMeters.map((value) => value.toFixed(2)).join(" / ")} m · ${intent.candidates.length} reviewed candidates</code>` : `<code>No fitting wall candidate—revise the brief.</code>`}</div></article>`;
}).join("")}
</div></section>
<div class="section-head"><div><div class="eyebrow">Asset gap map</div><h2>Generate only after placement review</h2></div><p>${candidatePlan.summary.plannedNewAssetCount} assets bring the library to ${candidatePlan.summary.targetUniqueAssetCount} unique sources.</p></div>
<section class="gaps">${candidatePlan.assetGaps.map((gap) => {
  const gapIntents = candidatePlan.assetGapIntents.filter((intent) => intent.assetGapId === gap.id);
  return `<article class="card gap"><div class="label">${escape(gap.kind)} · ${gap.count}× · ${gap.nominalSizeMeters.join(" × ")} m</div><h3>${escape(gap.id)}</h3><strong>${escape(gap.targetZoneIds.join(" + "))}</strong><p>${escape(gap.brief)}</p><ol>${gapIntents.map((intent) => {
    const index = candidatePlan.assetGapIntents.indexOf(intent) + candidatePlan.intents.length + 1;
    const selected = intent.selectedCandidate;
    return `<li>#${index} · ${escape(intent.targetZoneId)} · ${selected ? `${escape(selected.wallPatchId)} · ${selected.worldCenterMeters.map((value) => value.toFixed(2)).join(" / ")} m` : "no fitting candidate"}</li>`;
  }).join("")}</ol></article>`;
}).join("")}</section>
<aside class="notice"><strong>Human-review seam:</strong> first-person visibility, truthful arrow direction, overhead ledges for runoff, believable maintenance semantics, and enemy-silhouette readability remain review decisions. Full-wall base color, roughness, and soft wear continue through 1.1–2.1 m at low contrast; only isolated high-contrast graphics and sharp detail are excluded there. The analyzer also enforces geometry fit, playable-side reachability, quiet spawns, rope clearance, repeat spacing, and cluster separation.</aside>
</main></body></html>`;

await Promise.all([
  writeFile(
    join(decorationDirectory, "placement-analysis.json"),
    `${JSON.stringify(analysis, null, 2)}\n`,
  ),
  writeFile(
    join(decorationDirectory, "candidate-plan.json"),
    `${JSON.stringify(plan, null, 2)}\n`,
  ),
  writeFile(
    join(decorationDirectory, "placement-review.html"),
    renderHtml(analysis, plan),
  ),
  writeFile(
    join(decorationDirectory, "placement-map.svg"),
    renderMapSvg(analysis, plan),
  ),
]);

console.log(JSON.stringify({
  mapDirectory,
  stage: plan.stage,
  wallPatches: analysis.statistics.wallPatchCount,
  gameplayFacingWallPatches: analysis.statistics.gameplayFacingPatchCount,
  selectedPlacements: [
    ...plan.intents,
    ...plan.assetGapIntents,
  ].filter((intent) => intent.selectedCandidate).length,
  approvedSourceAssets: plan.summary.approvedSourceAssetCount,
  plannedNewAssets: plan.summary.plannedNewAssetCount,
  targetUniqueAssets: plan.summary.targetUniqueAssetCount,
  outputs: [
    "decoration/placement-analysis.json",
    "decoration/candidate-plan.json",
    "decoration/placement-review.html",
    "decoration/placement-map.svg",
  ],
}, null, 2));
