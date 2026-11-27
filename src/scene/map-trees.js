/**
 * Tách cây xanh trong map.glb (một mesh, nhiều material) thành từng cây.
 *
 * Node glTF xoay +90° quanh X: buffer (x, y, z) → Y-up (x, -z, y).
 * Rig campus-align đưa điểm đó về mét Oxyz (Z hướng lên), cùng quy ước SSM.
 *
 * Mỗi material là một primitive. Cây không phải node riêng: các tam giác
 * cùng material được hàn theo lưới 8 cm rồi tách thành cụm liên thông.
 * Thân gỗ (Color_C08) ghép với tán lá (Color_E08) gần trục thân.
 * Cụm G02_Spring_Lime là bụi hoặc mảng lá, không ghi vào CAY_XANH.
 */

import { readFileSync } from "node:fs";
import { assertTreeAttributes } from "../geometry/generator.js";
import { distanceToRing } from "../geometry/polygon2d.js";
import { canopyOf, ellipsoidsIntersect, horizontalCanopyOverlap } from "../geometry/relations.js";
import { modelPointToThree, resolveCampusAlignment } from "./campus-align.js";

/** Sát ranh: ≤ 6 m. Khoảng sân giữa hai tòa, chưa chạm mặt nhà: ≤ 14 m. */
export const STUDY_MARGIN_M = 14;

/**
 * Vùng tách 12 cây khỏi map.glb. Giữ cố định để đổi đa giác ranh giới
 * hiển thị / che phủ không làm đổi danh sách CAY_XANH.
 */
const CAPTURE_RING = [
  { x: 0, y: 0, z: 0 },
  { x: 64, y: 0, z: 0 },
  { x: 72, y: 22, z: 0 },
  { x: 58, y: 52, z: 0 },
  { x: 16, y: 56, z: 0 },
  { x: -2, y: 28, z: 0 },
  { x: 0, y: 0, z: 0 },
];

const BETWEEN_BUILDINGS = { minX: -12, maxX: 88, minY: -2, maxY: 64 };
export const WELD_EPS_M = 0.08;
export const NGUON_CAY = "MAP_GLB";

/** Một phần của 12 cây. Còn lại giữ Sinh trưởng tốt. */
const TINH_TRANG = {
  CX003: "Cần cắt tỉa",
  CX006: "Cần cắt tỉa",
  CX010: "Cần cắt tỉa",
  CX002: "Sâu bệnh nhẹ",
  CX008: "Sâu bệnh nhẹ",
  CX012: "Sâu bệnh nhẹ",
};

const TRUNK_MATERIALS = ["Color_C08"];
const FOLIAGE_MATERIALS = ["Color_E08"];
const SHRUB_MATERIALS = ["G02_Spring_Lime"];

let cache = null;

function readGlb() {
  const file = readFileSync(new URL("../../public/assets/map.glb", import.meta.url));
  const jsonLen = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLen).toString("utf8"));
  let binStart = 20 + jsonLen;
  const binLen = file.readUInt32LE(binStart);
  binStart += 8;
  const bin = file.subarray(binStart, binStart + binLen);
  return { json, bin };
}

function readFloats(json, bin, accessorIndex) {
  const accessor = json.accessors[accessorIndex];
  const view = json.bufferViews[accessor.bufferView];
  const start = (view.byteOffset || 0) + (accessor.byteOffset || 0);
  const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type];
  const data = new Float32Array(accessor.count * comps);
  for (let i = 0; i < data.length; i++) data[i] = bin.readFloatLE(start + i * 4);
  return data;
}

function readIndices(json, bin, accessorIndex) {
  const accessor = json.accessors[accessorIndex];
  const view = json.bufferViews[accessor.bufferView];
  const start = (view.byteOffset || 0) + (accessor.byteOffset || 0);
  const index = new Uint32Array(accessor.count);
  if (accessor.componentType === 5123) {
    for (let i = 0; i < accessor.count; i++) index[i] = bin.readUInt16LE(start + i * 2);
  } else if (accessor.componentType === 5125) {
    for (let i = 0; i < accessor.count; i++) index[i] = bin.readUInt32LE(start + i * 4);
  } else {
    throw new Error(`Chỉ số map.glb không đọc được (componentType ${accessor.componentType})`);
  }
  return index;
}

function bufferToGis(alignment, x, y, z) {
  const world = modelPointToThree(alignment, x, -z, y);
  return { x: world.x, y: -world.z, z: world.y };
}

function clusterPrimitive(primitive, material, positions, indices, alignment) {
  const triCount = indices.length / 3;
  const parent = new Int32Array(triCount);
  for (let i = 0; i < triCount; i++) parent[i] = i;
  const find = (v) => {
    while (parent[v] !== v) {
      parent[v] = parent[parent[v]];
      v = parent[v];
    }
    return v;
  };
  const unite = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  const buckets = new Map();
  const triangles = new Array(triCount);
  for (let t = 0; t < triCount; t++) {
    const verts = [0, 1, 2].map((k) => {
      const vi = indices[t * 3 + k];
      return bufferToGis(alignment, positions[vi * 3], positions[vi * 3 + 1], positions[vi * 3 + 2]);
    });
    triangles[t] = verts;
    const seen = new Set();
    for (const point of verts) {
      const key = `${Math.round(point.x / WELD_EPS_M)}|${Math.round(point.y / WELD_EPS_M)}|${Math.round(point.z / WELD_EPS_M)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const list = buckets.get(key);
      if (list) {
        for (const other of list) unite(t, other);
        list.push(t);
      } else buckets.set(key, [t]);
    }
  }

  const groups = new Map();
  for (let t = 0; t < triCount; t++) {
    const root = find(t);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(t);
  }

  const clusters = [];
  for (const ids of groups.values()) {
    const points = [];
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (const id of ids) {
      for (const point of triangles[id]) {
        points.push(point);
        if (point.x < minX) minX = point.x;
        if (point.y < minY) minY = point.y;
        if (point.z < minZ) minZ = point.z;
        if (point.x > maxX) maxX = point.x;
        if (point.y > maxY) maxY = point.y;
        if (point.z > maxZ) maxZ = point.z;
      }
    }
    clusters.push({
      material,
      primitive,
      triangles: ids,
      points,
      minX,
      minY,
      minZ,
      maxX,
      maxY,
      maxZ,
      sx: maxX - minX,
      sy: maxY - minY,
      sz: maxZ - minZ,
    });
  }
  return { triCount, clusters };
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function centroid(points) {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
    z += point.z;
  }
  const n = points.length || 1;
  return { x: x / n, y: y / n, z: z / n };
}

function percentileRadius(points, x0, y0, fraction) {
  const radii = points.map((point) => Math.hypot(point.x - x0, point.y - y0)).sort((a, b) => a - b);
  if (!radii.length) return 0;
  const index = Math.min(radii.length - 1, Math.floor(radii.length * fraction));
  return radii[index];
}

export function treeInStudyArea(x, y) {
  const distance = distanceToRing(x, y, CAPTURE_RING);
  if (distance <= 6) return true;
  return (
    distance <= STUDY_MARGIN_M &&
    x >= BETWEEN_BUILDINGS.minX &&
    x <= BETWEEN_BUILDINGS.maxX &&
    y >= BETWEEN_BUILDINGS.minY &&
    y <= BETWEEN_BUILDINGS.maxY
  );
}

function finalizeTree(tree) {
  tree.x0 = round2(tree.x0);
  tree.y0 = round2(tree.y0);
  tree.z0 = round2(tree.z0);
  tree.chieuCao = Math.max(round2(tree.chieuCao), 0.3);
  tree.caoDayTan = Math.max(0, round2(tree.caoDayTan));
  if (tree.caoDayTan >= tree.chieuCao) tree.caoDayTan = round2(Math.max(0, tree.chieuCao - 0.1));
  if (tree.caoDayTan >= tree.chieuCao) tree.caoDayTan = 0;
  tree.duongKinhThan = Math.max(round2(tree.duongKinhThan), 0.08);
  tree.banKinhTan = Math.max(round2(tree.banKinhTan), 0.2);
  if (tree.caoDayTan === 0) tree.loaiCay = "Cây bụi";
  else if (tree.chieuCao >= 11 && tree.caoDayTan >= tree.chieuCao * 0.35) tree.loaiCay = "Cọ";
  else tree.loaiCay = "Cây bóng mát";
  tree.tinhTrang = TINH_TRANG[tree.maCay] ?? "Sinh trưởng tốt";
  tree.nguon = NGUON_CAY;
  assertTreeAttributes(tree);
  return tree;
}

function measureTrunk(cluster, foliagePoints) {
  const trunkH = cluster.sz || 1;
  const lower = cluster.points.filter((point) => point.z <= cluster.minZ + trunkH * 0.2);
  const axis = centroid(lower.length ? lower : cluster.points);
  let waist = Infinity;
  for (let i = 1; i <= 4; i++) {
    const zLo = cluster.minZ + trunkH * (0.08 + i * 0.07);
    const zHi = zLo + trunkH * 0.07;
    const slice = cluster.points.filter((point) => point.z >= zLo && point.z < zHi);
    if (slice.length < 8) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of slice) {
      if (point.x < minX) minX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.x > maxX) maxX = point.x;
      if (point.y > maxY) maxY = point.y;
    }
    waist = Math.min(waist, Math.max(maxX - minX, maxY - minY));
  }
  const fallback = percentileRadius(lower, axis.x, axis.y, 0.85) * 2;
  const diameter = Math.min(1.2, Math.max(0.15, Number.isFinite(waist) ? waist : fallback));
  const all = foliagePoints.length ? cluster.points.concat(foliagePoints) : cluster.points;
  let maxZ = cluster.maxZ;
  for (const point of foliagePoints) if (point.z > maxZ) maxZ = point.z;
  const chieuCao = maxZ - cluster.minZ;
  let caoDayTan = 0;
  if (foliagePoints.length) {
    const zs = foliagePoints.map((point) => point.z).sort((a, b) => a - b);
    const zCrown = zs[Math.min(zs.length - 1, Math.floor(zs.length * 0.05))];
    caoDayTan = zCrown - cluster.minZ;
  } else {
    const trunkRadius = diameter / 2;
    const bands = 10;
    for (let i = 2; i < bands; i++) {
      const z0 = cluster.minZ + (trunkH * i) / bands;
      const z1 = cluster.minZ + (trunkH * (i + 1)) / bands;
      const slice = cluster.points.filter((point) => point.z >= z0 && point.z <= z1);
      if (slice.length < 6) continue;
      const radius = percentileRadius(slice, axis.x, axis.y, 0.75);
      if (radius > trunkRadius * 1.8) {
        caoDayTan = z0 - cluster.minZ;
        break;
      }
    }
  }
  if (caoDayTan < 0.15) caoDayTan = 0;
  const crownZ = cluster.minZ + Math.max(caoDayTan, chieuCao * 0.45);
  let banKinhTan = 0;
  for (const point of all) {
    if (point.z < crownZ - 0.15) continue;
    banKinhTan = Math.max(banKinhTan, Math.hypot(point.x - axis.x, point.y - axis.y));
  }
  if (banKinhTan < diameter) {
    for (const point of all) {
      banKinhTan = Math.max(banKinhTan, Math.hypot(point.x - axis.x, point.y - axis.y));
    }
  }
  return {
    x0: axis.x,
    y0: axis.y,
    z0: cluster.minZ,
    chieuCao,
    caoDayTan,
    duongKinhThan: diameter,
    banKinhTan: Math.max(banKinhTan, diameter * 0.6, 0.3),
  };
}

function mergeParts(pieces) {
  const byMaterial = new Map();
  for (const piece of pieces) {
    if (!byMaterial.has(piece.material)) byMaterial.set(piece.material, []);
    byMaterial.get(piece.material).push(...piece.triangles);
  }
  return [...byMaterial.entries()].map(([material, triangles]) => ({
    material,
    triangles: [...new Set(triangles)].sort((a, b) => a - b),
  }));
}

function isTrunkCluster(cluster) {
  const width = Math.max(cluster.sx, cluster.sy);
  return cluster.sz >= 3 && width <= 12 && cluster.sz >= width * 0.35;
}

function isFoliageCluster(cluster) {
  const width = Math.max(cluster.sx, cluster.sy);
  return cluster.sz >= 1.2 && width <= 14 && cluster.sz >= width * 0.2;
}

function isShrubCluster(cluster) {
  const width = Math.max(cluster.sx, cluster.sy);
  return (
    cluster.triangles.length >= 10 &&
    cluster.minZ <= 1.5 &&
    cluster.sz >= 1.5 &&
    cluster.sz <= 8 &&
    width <= 6 &&
    width >= 0.8
  );
}

function compute() {
  const { json, bin } = readGlb();
  const alignment = resolveCampusAlignment();
  const mesh = json.meshes[0];
  const wanted = new Set([...TRUNK_MATERIALS, ...FOLIAGE_MATERIALS, ...SHRUB_MATERIALS]);
  const byMaterial = new Map();
  mesh.primitives.forEach((primitive, primitiveIndex) => {
    const material = json.materials[primitive.material]?.name;
    if (!wanted.has(material)) return;
    const positions = readFloats(json, bin, primitive.attributes.POSITION);
    const indices = readIndices(json, bin, primitive.indices);
    byMaterial.set(material, clusterPrimitive(primitiveIndex, material, positions, indices, alignment));
  });

  const trunkClusters = [];
  for (const name of TRUNK_MATERIALS) {
    for (const cluster of byMaterial.get(name)?.clusters ?? []) {
      if (isTrunkCluster(cluster)) trunkClusters.push(cluster);
    }
  }
  const foliageClusters = [];
  for (const name of FOLIAGE_MATERIALS) {
    for (const cluster of byMaterial.get(name)?.clusters ?? []) {
      if (isFoliageCluster(cluster)) foliageClusters.push(cluster);
    }
  }

  const trunks = trunkClusters.map((cluster) => {
    const lower = cluster.points.filter((point) => point.z <= cluster.minZ + cluster.sz * 0.2);
    const axis = centroid(lower.length ? lower : cluster.points);
    return {
      cluster,
      x0: axis.x,
      y0: axis.y,
      halfSpan: Math.max(cluster.sx, cluster.sy) / 2,
      foliage: [],
    };
  });

  const warnings = [];
  for (const foliage of foliageClusters) {
    const cx = (foliage.minX + foliage.maxX) / 2;
    const cy = (foliage.minY + foliage.maxY) / 2;
    let best = null;
    let bestDist = Infinity;
    for (const trunk of trunks) {
      if (foliage.minZ > trunk.cluster.maxZ + 2) continue;
      if (foliage.maxZ < trunk.cluster.minZ - 0.5) continue;
      const dist = Math.hypot(cx - trunk.x0, cy - trunk.y0);
      const reach = Math.max(trunk.halfSpan, 1) + 0.8;
      if (dist <= reach && dist < bestDist) {
        best = trunk;
        bestDist = dist;
      }
    }
    if (best) best.foliage.push(foliage);
    else if (treeInStudyArea(cx, cy)) {
      warnings.push(
        `Tán ${foliage.material} ${foliage.triangles.length} tam giác tại (${cx.toFixed(1)}, ${cy.toFixed(1)}) không gắn được vào thân`,
      );
    }
  }

  const skipped = [];
  const raw = [];
  for (const trunk of trunks) {
    if (!treeInStudyArea(trunk.x0, trunk.y0)) continue;
    const foliagePoints = trunk.foliage.flatMap((cluster) => cluster.points);
    const measured = measureTrunk(trunk.cluster, foliagePoints);
    if (!treeInStudyArea(measured.x0, measured.y0)) continue;
    const dist = distanceToRing(measured.x0, measured.y0, CAPTURE_RING);
    raw.push({
      ...measured,
      dist,
      parts: mergeParts([trunk.cluster, ...trunk.foliage]),
    });
  }

  for (const name of SHRUB_MATERIALS) {
    for (const cluster of byMaterial.get(name)?.clusters ?? []) {
      const cx = (cluster.minX + cluster.maxX) / 2;
      const cy = (cluster.minY + cluster.maxY) / 2;
      if (!treeInStudyArea(cx, cy)) continue;
      const shrub = isShrubCluster(cluster);
      const wide = cluster.sz >= 1.2;
      if (!shrub && !wide) continue;
      skipped.push({
        material: name,
        tris: cluster.triangles.length,
        x: round2(cx),
        y: round2(cy),
        size: [round2(cluster.sx), round2(cluster.sy), round2(cluster.sz)],
        reason: shrub
          ? "Không phải cây, giữ trên nền map.glb"
          : "Cụm liền khối rộng hơn một cây, giữ trên nền map.glb",
      });
    }
  }

  raw.sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0 || a.z0 - b.z0);
  const trees = raw.map((tree, index) => {
    const maCay = `CX${String(index + 1).padStart(3, "0")}`;
    const where = tree.dist <= 1e-6 ? "Trong ranh giới RG-BC" : `Sát ranh giới RG-BC (${tree.dist.toFixed(1)} m)`;
    const finalized = finalizeTree({
      maCay,
      x0: tree.x0,
      y0: tree.y0,
      z0: tree.z0,
      chieuCao: tree.chieuCao,
      caoDayTan: tree.caoDayTan,
      duongKinhThan: tree.duongKinhThan,
      banKinhTan: tree.banKinhTan,
      parts: tree.parts,
      kiemThu: `${where}. Hình học đo từ map.glb.`,
    });
    return finalized;
  });

  const capChongLap = [];
  const capGiaoEllipsoid = [];
  for (let i = 0; i < trees.length; i++) {
    for (let j = i + 1; j < trees.length; j++) {
      if (!horizontalCanopyOverlap(trees[i], trees[j])) continue;
      const pair = [trees[i].maCay, trees[j].maCay].sort();
      capChongLap.push(pair);
      if (ellipsoidsIntersect(canopyOf(trees[i]), canopyOf(trees[j]))) capGiaoEllipsoid.push(pair);
    }
  }
  capChongLap.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  capGiaoEllipsoid.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));

  const cayKhongThan = trees.filter((tree) => tree.caoDayTan === 0).map((tree) => tree.maCay);

  return {
    margin: STUDY_MARGIN_M,
    trees,
    capChongLap,
    capGiaoEllipsoid,
    capGiaoCongTrinh: [],
    cayKhongThan,
    skipped,
    warnings,
    graph: {
      nodes: json.nodes.map((node) => ({
        name: node.name,
        mesh: node.mesh,
        rotation: node.rotation ?? null,
      })),
      materials: json.materials.map((material) => material.name),
      meshName: mesh.name,
      primitives: mesh.primitives.length,
    },
  };
}

export function extractStudyTrees() {
  if (!cache) cache = compute();
  return cache;
}

export function mapAnchorOf(tree) {
  return {
    x0: tree.x0,
    y0: tree.y0,
    z0: tree.z0,
    chieuCao: tree.chieuCao,
    caoDayTan: tree.caoDayTan,
    duongKinhThan: tree.duongKinhThan,
    banKinhTan: tree.banKinhTan,
  };
}
