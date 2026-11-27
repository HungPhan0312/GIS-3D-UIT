/**
 * Giao nhau 3D giữa BODY tán (TAN) và BODY công trình.
 * Lọc thô bằng AABB, rồi tam giác–tam giác và điểm trong khối.
 * Chỉ đọc mesh đã nạp sẵn; không ghi NODE / FACE.
 */

import { listBodies, listCongTrinh } from "../db/read-ssm.js";
import { readBodyMesh } from "../db/repository.js";
import { add, cross, dot, effectiveOrder, length, scale, sub } from "../geometry/math.js";
import { validateMesh } from "../geometry/validate.js";

const PLANE_EPS = 1e-6;
const POINT_EPS = 1e-5;
const SEGMENT_EPS = 1e-4;
const BARY_SLACK = 1e-4;

const RAYS = [
  { x: 0.973, y: 0.162, z: 0.163 },
  { x: 0.211, y: 0.947, z: 0.241 },
  { x: 0.318, y: 0.274, z: 0.908 },
  { x: -0.64, y: 0.53, z: 0.556 },
];

export const RELATION = {
  tiepXucBien: "tiepXucBien",
  giaoTheTich: "giaoTheTich",
};

const NHAN = {
  tiepXucBien: "Tiếp xúc biên",
  giaoTheTich: "Giao nhau có phần thể tích chung",
};

function planeDistance(normal, origin, point) {
  const len = length(normal);
  if (!(len > 1e-12)) return 0;
  const meters = dot(normal, sub(point, origin)) / len;
  return Math.abs(meters) <= PLANE_EPS ? 0 : meters;
}

function separated(distances) {
  return distances.every((d) => d > 0) || distances.every((d) => d < 0);
}

function barycentric(p, a, b, c) {
  const v0 = sub(b, a);
  const v1 = sub(c, a);
  const v2 = sub(p, a);
  const d00 = dot(v0, v0);
  const d01 = dot(v0, v1);
  const d11 = dot(v1, v1);
  const d20 = dot(v2, v0);
  const d21 = dot(v2, v1);
  const denom = d00 * d11 - d01 * d01;
  if (Math.abs(denom) < 1e-14) return null;
  const v = (d11 * d20 - d01 * d21) / denom;
  const w = (d00 * d21 - d01 * d20) / denom;
  return { u: 1 - v - w, v, w };
}

function regionOf(point, a, b, c) {
  const bc = barycentric(point, a, b, c);
  if (!bc) return "outside";
  const { u, v, w } = bc;
  if (u < -BARY_SLACK || v < -BARY_SLACK || w < -BARY_SLACK) return "outside";
  if (u <= BARY_SLACK || v <= BARY_SLACK || w <= BARY_SLACK) return "boundary";
  return "interior";
}

function uniquePoints(points) {
  const unique = [];
  for (const point of points) {
    const known = unique.some((other) => length(sub(point, other)) <= POINT_EPS);
    if (!known) unique.push(point);
  }
  if (unique.length <= 2) return unique;
  let best = [unique[0], unique[1]];
  let bestLen = -1;
  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) {
      const span = length(sub(unique[i], unique[j]));
      if (span > bestLen) {
        bestLen = span;
        best = [unique[i], unique[j]];
      }
    }
  }
  return best;
}

function planeHits(vertices, distances) {
  const points = [];
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3;
    const da = distances[i];
    const db = distances[j];
    if (da === 0 && db === 0) {
      points.push(vertices[i], vertices[j]);
    } else if (da === 0) {
      points.push(vertices[i]);
    } else if (db === 0) {
      points.push(vertices[j]);
    } else if (da * db < 0) {
      const t = da / (da - db);
      points.push(add(vertices[i], scale(sub(vertices[j], vertices[i]), t)));
    }
  }
  return uniquePoints(points);
}

function pointOnSegment(point, a, b) {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  if (len2 <= POINT_EPS * POINT_EPS) return length(sub(point, a)) <= POINT_EPS * 5;
  const t = Math.max(0, Math.min(1, dot(sub(point, a), ab) / len2));
  return length(sub(point, add(a, scale(ab, t)))) <= POINT_EPS * 5;
}

function overlapOnLine(ptsA, ptsB) {
  if (ptsA.length === 0 || ptsB.length === 0) return [];
  if (ptsA.length === 1 && ptsB.length === 1) {
    return length(sub(ptsA[0], ptsB[0])) <= POINT_EPS * 5 ? [ptsA[0]] : [];
  }
  if (ptsA.length === 1) return pointOnSegment(ptsA[0], ptsB[0], ptsB[1]) ? [ptsA[0]] : [];
  if (ptsB.length === 1) return pointOnSegment(ptsB[0], ptsA[0], ptsA[1]) ? [ptsB[0]] : [];

  const dir = sub(ptsA[1], ptsA[0]);
  const len2 = dot(dir, dir);
  if (len2 <= POINT_EPS * POINT_EPS) {
    return pointOnSegment(ptsA[0], ptsB[0], ptsB[1]) ? [ptsA[0]] : [];
  }
  const param = (point) => dot(sub(point, ptsA[0]), dir) / len2;
  let t0 = param(ptsB[0]);
  let t1 = param(ptsB[1]);
  if (t0 > t1) [t0, t1] = [t1, t0];
  const lo = Math.max(0, t0);
  const hi = Math.min(1, t1);
  if (hi < lo - 1e-6) return [];
  const start = add(ptsA[0], scale(dir, lo));
  const end = add(ptsA[0], scale(dir, hi));
  if (length(sub(start, end)) <= SEGMENT_EPS) return [start];
  return [start, end];
}

function dropAxis(normal) {
  const ax = Math.abs(normal.x);
  const ay = Math.abs(normal.y);
  const az = Math.abs(normal.z);
  if (ax >= ay && ax >= az) return (point) => ({ x: point.y, y: point.z });
  if (ay >= ax && ay >= az) return (point) => ({ x: point.x, y: point.z });
  return (point) => ({ x: point.x, y: point.y });
}

function orient2(a, b, c) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function onSeg2(point, a, b) {
  return (
    point.x >= Math.min(a.x, b.x) - 1e-7 &&
    point.x <= Math.max(a.x, b.x) + 1e-7 &&
    point.y >= Math.min(a.y, b.y) - 1e-7 &&
    point.y <= Math.max(a.y, b.y) + 1e-7
  );
}

function segmentsTouch(a, b, c, d) {
  const o1 = orient2(a, b, c);
  const o2 = orient2(a, b, d);
  const o3 = orient2(c, d, a);
  const o4 = orient2(c, d, b);
  const sign = (value) => (value > 1e-8 ? 1 : value < -1e-8 ? -1 : 0);
  const s1 = sign(o1);
  const s2 = sign(o2);
  const s3 = sign(o3);
  const s4 = sign(o4);
  if (s1 !== s2 && s3 !== s4) return true;
  if (s1 === 0 && onSeg2(c, a, b)) return true;
  if (s2 === 0 && onSeg2(d, a, b)) return true;
  if (s3 === 0 && onSeg2(a, c, d)) return true;
  if (s4 === 0 && onSeg2(b, c, d)) return true;
  return false;
}

function pointInTri2(point, a, b, c) {
  const o1 = orient2(a, b, point);
  const o2 = orient2(b, c, point);
  const o3 = orient2(c, a, point);
  const neg = o1 < -1e-8 || o2 < -1e-8 || o3 < -1e-8;
  const pos = o1 > 1e-8 || o2 > 1e-8 || o3 > 1e-8;
  return !(neg && pos);
}

function coplanarHit(a0, a1, a2, b0, b1, b2, normal) {
  const project = dropAxis(normal);
  const a = [a0, a1, a2].map(project);
  const b = [b0, b1, b2].map(project);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      if (segmentsTouch(a[i], a[(i + 1) % 3], b[j], b[(j + 1) % 3])) return true;
    }
  }
  return pointInTri2(a[0], b[0], b[1], b[2]) || pointInTri2(b[0], a[0], a[1], a[2]);
}

/** "none" | "contact" | "penetrate" */
export function triangleRelation(a0, a1, a2, b0, b1, b2) {
  const nA = cross(sub(a1, a0), sub(a2, a0));
  const dB = [planeDistance(nA, a0, b0), planeDistance(nA, a0, b1), planeDistance(nA, a0, b2)];
  if (separated(dB)) return "none";

  const nB = cross(sub(b1, b0), sub(b2, b0));
  const dA = [planeDistance(nB, b0, a0), planeDistance(nB, b0, a1), planeDistance(nB, b0, a2)];
  if (separated(dA)) return "none";

  if (dA.every((d) => d === 0) || dB.every((d) => d === 0)) {
    const normal = length(nA) >= length(nB) ? nA : nB;
    return coplanarHit(a0, a1, a2, b0, b1, b2, normal) ? "contact" : "none";
  }

  const overlap = overlapOnLine(planeHits([a0, a1, a2], dA), planeHits([b0, b1, b2], dB));
  if (overlap.length === 0) return "none";
  if (overlap.length === 1) return "contact";

  const mid = scale(add(overlap[0], overlap[1]), 0.5);
  const sideA = regionOf(mid, a0, a1, a2);
  const sideB = regionOf(mid, b0, b1, b2);
  if (sideA === "interior" || sideB === "interior") return "penetrate";
  return "contact";
}

export function meshTriangles(mesh) {
  return mesh.faces.map((face) => {
    const [i, j, k] = effectiveOrder(face);
    return [mesh.nodes[i], mesh.nodes[j], mesh.nodes[k]];
  });
}

export function aabbOf(mesh) {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const node of mesh.nodes) {
    min.x = Math.min(min.x, node.x);
    min.y = Math.min(min.y, node.y);
    min.z = Math.min(min.z, node.z);
    max.x = Math.max(max.x, node.x);
    max.y = Math.max(max.y, node.y);
    max.z = Math.max(max.z, node.z);
  }
  return { min, max };
}

export function aabbDisjoint(a, b, eps = 1e-6) {
  return (
    a.max.x < b.min.x - eps ||
    a.min.x > b.max.x + eps ||
    a.max.y < b.min.y - eps ||
    a.min.y > b.max.y + eps ||
    a.max.z < b.min.z - eps ||
    a.min.z > b.max.z + eps
  );
}

function overlapCenter(a, b) {
  const min = {
    x: Math.max(a.min.x, b.min.x),
    y: Math.max(a.min.y, b.min.y),
    z: Math.max(a.min.z, b.min.z),
  };
  const max = {
    x: Math.min(a.max.x, b.max.x),
    y: Math.min(a.max.y, b.max.y),
    z: Math.min(a.max.z, b.max.z),
  };
  return [(min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2];
}

function onSurface(tris, point) {
  for (const [a, b, c] of tris) {
    const normal = cross(sub(b, a), sub(c, a));
    const span = length(normal);
    if (!(span > 1e-12)) continue;
    if (Math.abs(dot(normal, sub(point, a))) / span > 1e-5) continue;
    const bc = barycentric(point, a, b, c);
    if (bc && bc.u >= -BARY_SLACK && bc.v >= -BARY_SLACK && bc.w >= -BARY_SLACK) return true;
  }
  return false;
}

function rayHit(origin, dir, a, b, c) {
  const e1 = sub(b, a);
  const e2 = sub(c, a);
  const pvec = cross(dir, e2);
  const det = dot(e1, pvec);
  if (Math.abs(det) < 1e-10) return null;
  const inv = 1 / det;
  const tvec = sub(origin, a);
  const u = dot(tvec, pvec) * inv;
  if (u < -1e-6 || u > 1 + 1e-6) return null;
  const qvec = cross(tvec, e1);
  const v = dot(dir, qvec) * inv;
  if (v < -1e-6 || u + v > 1 + 1e-6) return null;
  const t = dot(e2, qvec) * inv;
  if (t <= 1e-6) return null;
  return { edge: u < 1e-5 || v < 1e-5 || u + v > 1 - 1e-5 };
}

function rayParity(tris, origin, dir) {
  let count = 0;
  for (const [a, b, c] of tris) {
    const hit = rayHit(origin, dir, a, b, c);
    if (!hit) continue;
    if (hit.edge) return null;
    count += 1;
  }
  return count % 2 === 1;
}

/** Điểm nằm hẳn trong lòng khối. Điểm trên biên trả về false. */
export function pointInPolyhedron(mesh, point, tris = meshTriangles(mesh)) {
  if (onSurface(tris, point)) return false;
  for (const dir of RAYS) {
    const inside = rayParity(tris, point, dir);
    if (inside !== null) return inside;
  }
  return false;
}

function pointOutsideAabb(aabb, point) {
  return (
    point.x < aabb.min.x - 1e-6 ||
    point.x > aabb.max.x + 1e-6 ||
    point.y < aabb.min.y - 1e-6 ||
    point.y > aabb.max.y + 1e-6 ||
    point.z < aabb.min.z - 1e-6 ||
    point.z > aabb.max.z + 1e-6
  );
}

function samplePoints(mesh) {
  const centroid = { x: 0, y: 0, z: 0 };
  for (const node of mesh.nodes) {
    centroid.x += node.x;
    centroid.y += node.y;
    centroid.z += node.z;
  }
  const count = mesh.nodes.length || 1;
  centroid.x /= count;
  centroid.y /= count;
  centroid.z /= count;
  return [centroid, ...mesh.nodes];
}

function anyInteriorPoint(points, aabb, tris) {
  for (const point of points) {
    if (pointOutsideAabb(aabb, point)) continue;
    if (pointInPolyhedron(null, point, tris)) return true;
  }
  return false;
}

function triangleHit(canopyTris, buildingTris) {
  let contact = false;
  for (const [a0, a1, a2] of canopyTris) {
    for (const [b0, b1, b2] of buildingTris) {
      const relation = triangleRelation(a0, a1, a2, b0, b1, b2);
      if (relation === "penetrate") return "penetrate";
      if (relation === "contact") contact = true;
    }
  }
  return contact ? "contact" : "none";
}

function prepare(items, label) {
  const ready = [];
  const loi = [];
  for (const item of items) {
    try {
      validateMesh(item.mesh);
      ready.push({
        ...item,
        aabb: aabbOf(item.mesh),
        tris: meshTriangles(item.mesh),
        samples: samplePoints(item.mesh),
      });
    } catch (error) {
      loi.push({ ...label(item), message: error.message });
    }
  }
  return { ready, loi };
}

/**
 * @param {{ canopies: {maCay:string, mesh:object}[], buildings: {maCongTrinh:string, tenCongTrinh?:string, mesh:object}[] }} input
 */
export function analyzeIntersections(input) {
  const canopies = prepare(input?.canopies ?? [], (item) => ({ maCay: item.maCay, maCongTrinh: null }));
  const buildings = prepare(input?.buildings ?? [], (item) => ({
    maCay: null,
    maCongTrinh: item.maCongTrinh,
  }));
  const cap = [];
  let soCapXet = 0;
  let soCapLocTho = 0;

  for (const canopy of canopies.ready) {
    for (const building of buildings.ready) {
      soCapXet += 1;
      if (aabbDisjoint(canopy.aabb, building.aabb)) continue;
      soCapLocTho += 1;

      const hit = triangleHit(canopy.tris, building.tris);
      const contained =
        hit !== "penetrate" &&
        (anyInteriorPoint(canopy.samples, building.aabb, building.tris) ||
          anyInteriorPoint(building.samples, canopy.aabb, canopy.tris));
      const loai = hit === "penetrate" || contained ? RELATION.giaoTheTich : hit === "contact" ? RELATION.tiepXucBien : null;
      if (!loai) continue;
      cap.push({
        maCay: canopy.maCay,
        maCongTrinh: building.maCongTrinh,
        tenCongTrinh: building.tenCongTrinh ?? building.maCongTrinh,
        loai,
        nhan: NHAN[loai],
        focus: overlapCenter(canopy.aabb, building.aabb),
        treeId: `cay:${canopy.maCay}`,
        buildingId: `ct:${building.maCongTrinh}`,
      });
    }
  }

  cap.sort((a, b) => {
    if (a.loai !== b.loai) return a.loai === RELATION.giaoTheTich ? -1 : 1;
    return a.maCay.localeCompare(b.maCay) || a.maCongTrinh.localeCompare(b.maCongTrinh);
  });

  return {
    soCapXet,
    soCapLocTho,
    cap,
    loi: [...canopies.loi, ...buildings.loi],
  };
}

/** Đọc BODY TAN / CONG_TRINH cùng FACE, FACE_NODE, NODE. Không ghi. */
export function intersectionsFromDatabase(db) {
  const canopies = [];
  for (const body of listBodies(db)) {
    if (body.bodyType !== "TAN") continue;
    canopies.push({ maCay: body.maCay, mesh: readBodyMesh(db, body.idb) });
  }
  const buildings = listCongTrinh(db).map((row) => ({
    maCongTrinh: row.maCongTrinh,
    tenCongTrinh: row.tenCongTrinh,
    mesh: readBodyMesh(db, row.idb),
  }));
  return analyzeIntersections({ canopies, buildings });
}
