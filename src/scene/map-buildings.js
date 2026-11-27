/**
 * Tòa B và Tòa C lấy từ tường trong map.glb sau rig Oxyz.
 *
 * map.glb chỉ có một mesh. Hai tòa không phải node riêng: tam giác vật liệu
 * UIT và FrontColor được gom theo cụm tường sát 12 cây sân giữa.
 * Tòa B là lăng trụ theo đa giác mép tường. Tòa C là hình chữ nhật song song pháp tuyến tường.
 */

import { readFileSync } from "node:fs";
import { distanceToRing, pointInRing, ringArea } from "../geometry/polygon2d.js";
import { validateMesh } from "../geometry/validate.js";
import { modelPointToThree, resolveCampusAlignment } from "./campus-align.js";
import { extractStudyTrees } from "./map-trees.js";

export const NGUON_CONG_TRINH = "MAP_GLB";

const CELL = 2;
const X0 = -60;
const Y0 = -30;
const X1 = 150;
const Y1 = 120;
const COLS = Math.ceil((X1 - X0) / CELL);
const ROWS = Math.ceil((Y1 - Y0) / CELL);

const WALLS = new Set([
  "UIT_azure",
  "UIT_main_blue",
  "UIT_suporting_blue",
  "UIT_glasswindow_main",
  "UIT_glasswindow_supporting",
]);

const FACADE = new Set([
  ...WALLS,
  "FrontColor",
]);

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
  const data = new Float32Array(accessor.count * 3);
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

function cellOf(x, y) {
  const c = Math.floor((x - X0) / CELL);
  const r = Math.floor((y - Y0) / CELL);
  if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return -1;
  return r * COLS + c;
}

function cellCenter(id) {
  const r = Math.floor(id / COLS);
  const c = id % COLS;
  return { x: X0 + (c + 0.5) * CELL, y: Y0 + (r + 0.5) * CELL };
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function distPoint(x, y, trees) {
  let best = Infinity;
  for (const tree of trees) {
    const d = Math.hypot(x - tree.x0, y - tree.y0);
    if (d < best) best = d;
  }
  return best;
}

function grow(seeds, allow, gap) {
  const chosen = new Uint8Array(COLS * ROWS);
  const queue = [];
  for (const id of seeds) {
    if (!allow[id] || chosen[id]) continue;
    chosen[id] = 1;
    queue.push(id);
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const id = queue[qi];
    const r = Math.floor(id / COLS);
    const c = id % COLS;
    for (let dr = -gap; dr <= gap; dr++) {
      for (let dc = -gap; dc <= gap; dc++) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nc < 0 || nr >= ROWS || nc >= COLS) continue;
        const nid = nr * COLS + nc;
        if (!allow[nid] || chosen[nid]) continue;
        chosen[nid] = 1;
        queue.push(nid);
      }
    }
  }
  return chosen;
}

function weldDiagonal(mask) {
  const next = mask.slice();
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS - 1; c++) {
      const a = r * COLS + c;
      const b = a + 1;
      const d = a + COLS;
      const e = d + 1;
      if (mask[a] && mask[e] && !mask[b] && !mask[d]) next[b] = 1;
      if (mask[b] && mask[d] && !mask[a] && !mask[e]) next[a] = 1;
    }
  }
  return next;
}

function dilate(mask, radius, block) {
  const out = new Uint8Array(mask.length);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const id = r * COLS + c;
      if (!mask[id]) continue;
      for (let dr = -radius; dr <= radius; dr++) {
        for (let dc = -radius; dc <= radius; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nc < 0 || nr >= ROWS || nc >= COLS) continue;
          const nid = nr * COLS + nc;
          if (block?.[nid]) continue;
          out[nid] = 1;
        }
      }
    }
  }
  return out;
}

function erode(mask, radius) {
  const out = new Uint8Array(mask.length);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      let keep = true;
      for (let dr = -radius; dr <= radius && keep; dr++) {
        for (let dc = -radius; dc <= radius; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nc < 0 || nr >= ROWS || nc >= COLS || !mask[nr * COLS + nc]) {
            keep = false;
            break;
          }
        }
      }
      if (keep) out[r * COLS + c] = 1;
    }
  }
  return out;
}

function fillEnclosed(mask, forbid) {
  const outside = new Uint8Array(mask.length);
  const queue = [];
  const pushEmpty = (id) => {
    if (mask[id] || outside[id]) return;
    outside[id] = 1;
    queue.push(id);
  };
  for (let c = 0; c < COLS; c++) {
    pushEmpty(c);
    pushEmpty((ROWS - 1) * COLS + c);
  }
  for (let r = 0; r < ROWS; r++) {
    pushEmpty(r * COLS);
    pushEmpty(r * COLS + COLS - 1);
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const id = queue[qi];
    const r = Math.floor(id / COLS);
    const c = id % COLS;
    if (c > 0) pushEmpty(id - 1);
    if (c + 1 < COLS) pushEmpty(id + 1);
    if (r > 0) pushEmpty(id - COLS);
    if (r + 1 < ROWS) pushEmpty(id + COLS);
  }
  const filled = mask.slice();
  for (let id = 0; id < mask.length; id++) {
    if (!mask[id] && !outside[id] && !forbid?.[id]) filled[id] = 1;
  }
  return filled;
}

function closeFootprint(mask, protect) {
  const grown = dilate(mask, 1, protect);
  const shrunk = erode(grown, 1);
  const merged = mask.slice();
  for (let i = 0; i < merged.length; i++) if (shrunk[i]) merged[i] = 1;
  return fillEnclosed(weldDiagonal(merged), protect);
}

function traceLoops(mask) {
  const outgoing = new Map();
  const add = (x1, y1, x2, y2) => {
    const key = `${x1},${y1}`;
    const list = outgoing.get(key);
    if (list) list.push([x2, y2]);
    else outgoing.set(key, [[x2, y2]]);
  };
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const id = r * COLS + c;
      if (!mask[id]) continue;
      const north = r + 1 < ROWS && mask[id + COLS];
      const south = r > 0 && mask[id - COLS];
      const east = c + 1 < COLS && mask[id + 1];
      const west = c > 0 && mask[id - 1];
      if (!south) add(c, r, c + 1, r);
      if (!east) add(c + 1, r, c + 1, r + 1);
      if (!north) add(c + 1, r + 1, c, r + 1);
      if (!west) add(c, r + 1, c, r);
    }
  }

  const seen = new Set();
  const loops = [];
  for (const [key, ends] of outgoing) {
    for (const end of ends) {
      const startId = `${key}>${end[0]},${end[1]}`;
      if (seen.has(startId)) continue;
      const [sx, sy] = key.split(",").map(Number);
      let x = sx;
      let y = sy;
      let nx = end[0];
      let ny = end[1];
      const loop = [];
      for (let guard = 0; guard < COLS * ROWS * 4; guard++) {
        const edge = `${x},${y}>${nx},${ny}`;
        if (seen.has(edge)) break;
        seen.add(edge);
        loop.push([x, y]);
        if (nx === sx && ny === sy) break;
        const options = outgoing.get(`${nx},${ny}`);
        const next = options?.find(([px, py]) => !seen.has(`${nx},${ny}>${px},${py}`));
        if (!next) break;
        x = nx;
        y = ny;
        nx = next[0];
        ny = next[1];
      }
      if (loop.length >= 4) loops.push(loop);
    }
  }
  return loops;
}

function loopArea(loop) {
  let sum = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

function toMeters(loop) {
  return loop.map(([c, r]) => ({ x: round2(X0 + c * CELL), y: round2(Y0 + r * CELL), z: 0 }));
}

function largestRing(mask) {
  const loops = traceLoops(mask);
  if (!loops.length) return [];
  loops.sort((a, b) => Math.abs(loopArea(b)) - Math.abs(loopArea(a)));
  const ring = toMeters(loops[0]);
  if (ringArea(ring) < 0) ring.reverse();
  return ring;
}

function convexHull(points) {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const point of pts) {
    while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const point = pts[i];
    while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), point) <= 0) upper.pop();
    upper.push(point);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function westBuildingMask(zmax, trees) {
  const seed = new Uint8Array(COLS * ROWS);
  for (let id = 0; id < seed.length; id++) {
    if (zmax[id] < 12) continue;
    const center = cellCenter(id);
    if (center.x < 40 && center.y > 0 && center.y < 74 && distPoint(center.x, center.y, trees) > 2.4) seed[id] = 1;
  }
  const closed = closeFootprint(seed);
  return largestComponent((id) => closed[id]);
}

function largestComponent(pred) {
  const allow = new Uint8Array(COLS * ROWS);
  for (let id = 0; id < allow.length; id++) if (pred(id)) allow[id] = 1;
  const seen = new Uint8Array(allow.length);
  let best = [];
  for (let id = 0; id < allow.length; id++) {
    if (!allow[id] || seen[id]) continue;
    const cells = [id];
    seen[id] = 1;
    for (let qi = 0; qi < cells.length; qi++) {
      const current = cells[qi];
      const row = Math.floor(current / COLS);
      const col = current % COLS;
      for (const [dr, dc] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nr = row + dr;
        const nc = col + dc;
        if (nr < 0 || nc < 0 || nr >= ROWS || nc >= COLS) continue;
        const next = nr * COLS + nc;
        if (!allow[next] || seen[next]) continue;
        seen[next] = 1;
        cells.push(next);
      }
    }
    if (cells.length > best.length) best = cells;
  }
  const mask = new Uint8Array(COLS * ROWS);
  for (const id of best) mask[id] = 1;
  return mask;
}

function hullOfCenters(ids) {
  const ring = convexHull(
    ids.map((id) => {
      const center = cellCenter(id);
      return { x: center.x, y: center.y, id };
    }),
  );
  if (ringArea(ring) < 0) ring.reverse();
  return ring;
}

/**
 * Dải thẳng dày nhất của mặt bằng. Tòa cong hoặc chữ L không được lấy bao lồi cả khối,
 * vì cạnh bao sẽ cắt qua sân. Dải giữ phần tường dài nhất còn nằm trong một băng hẹp.
 */
function bestStripIds(mask, width) {
  const ids = [];
  for (let id = 0; id < mask.length; id++) if (mask[id]) ids.push(id);
  let best = [];
  for (let deg = 0; deg < 180; deg += 2) {
    const theta = (deg * Math.PI) / 180;
    const nx = Math.cos(theta);
    const ny = Math.sin(theta);
    const order = ids
      .map((id) => {
        const center = cellCenter(id);
        return { id, t: center.x * nx + center.y * ny };
      })
      .sort((a, b) => a.t - b.t);
    let start = 0;
    for (let end = 0; end < order.length; end++) {
      while (order[end].t - order[start].t > width) start += 1;
      const count = end - start + 1;
      if (count > best.length) best = order.slice(start, end + 1).map((item) => item.id);
    }
  }
  return best.length ? best : ids;
}

function farthestInterior(ids, ring) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of ring) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  const owned = new Uint8Array(COLS * ROWS);
  for (const id of ids) owned[id] = 1;
  let best = null;
  for (let y = minY; y <= maxY; y += CELL) {
    for (let x = minX; x <= maxX; x += CELL) {
      if (!pointInRing(x, y, ring)) continue;
      const id = cellOf(x, y);
      if (id >= 0 && owned[id]) continue;
      const near = nearestMaskPoint(owned, x, y);
      if (!near) continue;
      if (!best || near.dist > best.dist) best = { x, y, dist: near.dist };
    }
  }
  return best;
}

/**
 * Bao lồi của phần tường bám đường giữa dải. Cắt đỉnh nếu lòng khối
 * cách tường hơn 4 m, để cạnh không bắc qua sân hay khoảng trống của cung nhà.
 */
function fitConvex(mask, width) {
  const strip = bestStripIds(mask, width);
  const points = strip.map((id) => ({ id, ...cellCenter(id) }));
  let mx = 0;
  let my = 0;
  for (const point of points) {
    mx += point.x;
    my += point.y;
  }
  mx /= points.length || 1;
  my /= points.length || 1;
  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (const point of points) {
    const dx = point.x - mx;
    const dy = point.y - my;
    xx += dx * dx;
    xy += dx * dy;
    yy += dy * dy;
  }
  const theta = 0.5 * Math.atan2(2 * xy, xx - yy);
  const ux = Math.cos(theta);
  const uy = Math.sin(theta);
  const vx = -uy;
  const vy = ux;
  const projected = points.map((point) => {
    const dx = point.x - mx;
    const dy = point.y - my;
    return { id: point.id, v: dx * vx + dy * vy };
  });
  const offsets = projected.map((point) => point.v).sort((a, b) => a - b);
  const median = offsets[Math.floor(offsets.length / 2)] ?? 0;
  const half = Math.min(5, width / 2);
  const core = projected.filter((point) => Math.abs(point.v - median) <= half).map((point) => point.id);
  let ids = core.length >= 8 ? core : strip;
  for (let step = 0; step < 80 && ids.length > 8; step++) {
    const ring = hullOfCenters(ids);
    const gap = farthestInterior(ids, ring);
    if (!gap || gap.dist <= 4) break;
    let drop = -1;
    let best = Infinity;
    for (const point of ring) {
      const dist = Math.hypot(point.x - gap.x, point.y - gap.y);
      if (dist < best) {
        best = dist;
        drop = point.id;
      }
    }
    if (drop < 0) break;
    ids = ids.filter((id) => id !== drop);
  }
  const ring = hullOfCenters(ids).map((point) => ({ x: round2(point.x), y: round2(point.y) }));
  if (ringArea(ring) < 0) ring.reverse();
  return ring;
}

/** Cắt cạnh dài của bao lồi nếu phía trong cạnh là khoảng trống, không phải tường. */
function trimBridges(ring, mask) {
  let poly = ring.map((point) => ({ x: point.x, y: point.y }));
  const centroid = maskCentroid(mask);
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 28) continue;
      const ix = -dy / len;
      const iy = dx / len;
      let gapSum = 0;
      let samples = 0;
      for (let t = 0.2; t <= 0.8; t += 0.2) {
        samples += 1;
        let hit = 28;
        for (let step = 1; step <= 28; step++) {
          const id = cellOf(a.x + dx * t + ix * step, a.y + dy * t + iy * step);
          if (id >= 0 && mask[id]) {
            hit = step;
            break;
          }
        }
        gapSum += hit;
      }
      if (gapSum / samples < 4) continue;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      let wall = null;
      for (let step = 1; step <= 40; step++) {
        const id = cellOf(mx + ix * step, my + iy * step);
        if (id >= 0 && mask[id]) {
          wall = { x: mx + ix * Math.max(0, step - 1.2), y: my + iy * Math.max(0, step - 1.2) };
          break;
        }
      }
      if (!wall) continue;
      let start = { x: wall.x, y: wall.y };
      let end = { x: wall.x + iy, y: wall.y - ix };
      if (leftOf(start, end, centroid) < 0) {
        const swap = start;
        start = end;
        end = swap;
      }
      const next = clipHalfPlane(poly, start, end);
      if (next.length < 3) continue;
      const nextArea = Math.abs(ringArea(next));
      const prevArea = Math.abs(ringArea(poly));
      if (nextArea < prevArea * 0.5 || nextArea > prevArea - 1) continue;
      poly = next;
      changed = true;
      break;
    }
    if (!changed) break;
  }
  if (ringArea(poly) < 0) poly.reverse();
  return poly.map((point) => ({ x: round2(point.x), y: round2(point.y) }));
}

function hullOfMask(mask) {
  const seen = new Set();
  const points = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (!mask[r * COLS + c]) continue;
      for (const [dc, dr] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]) {
        const x = round2(X0 + (c + dc) * CELL);
        const y = round2(Y0 + (r + dr) * CELL);
        const key = `${x},${y}`;
        if (seen.has(key)) continue;
        seen.add(key);
        points.push({ x, y });
      }
    }
  }
  return convexHull(points);
}

function leftOf(a, b, point) {
  return (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
}

function clipHalfPlane(poly, a, b) {
  const inside = (point) => leftOf(a, b, point) >= -1e-6;
  const intersect = (s, e) => {
    const dx = e.x - s.x;
    const dy = e.y - s.y;
    const denom = (b.x - a.x) * dy - (b.y - a.y) * dx;
    if (Math.abs(denom) < 1e-9) return inside(s) ? s : e;
    const t = Math.min(1, Math.max(0, ((a.x - s.x) * dy - (a.y - s.y) * dx) / denom));
    return { x: round2(s.x + t * dx), y: round2(s.y + t * dy) };
  };
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const next = poly[(i + 1) % poly.length];
    const curIn = inside(cur);
    const nextIn = inside(next);
    if (nextIn) {
      if (!curIn) out.push(intersect(cur, next));
      out.push(next);
    } else if (curIn) {
      out.push(intersect(cur, next));
    }
  }
  const cleaned = [];
  for (const point of out) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return poly;
    if (Math.abs(point.x) > 400 || Math.abs(point.y) > 400) return poly;
    const prev = cleaned[cleaned.length - 1];
    if (prev && Math.hypot(prev.x - point.x, prev.y - point.y) < 0.04) continue;
    cleaned.push(point);
  }
  if (cleaned.length >= 2 && Math.hypot(cleaned[0].x - cleaned.at(-1).x, cleaned[0].y - cleaned.at(-1).y) < 0.04) {
    cleaned.pop();
  }
  return cleaned.length >= 3 ? cleaned : poly;
}

function nearestMaskPoint(mask, x, y) {
  let best = null;
  let bestDist = Infinity;
  for (let id = 0; id < mask.length; id++) {
    if (!mask[id]) continue;
    const center = cellCenter(id);
    const dist = Math.hypot(center.x - x, center.y - y);
    if (dist < bestDist) {
      bestDist = dist;
      best = center;
    }
  }
  return best ? { x: best.x, y: best.y, dist: bestDist } : null;
}

function maskCentroid(mask) {
  let x = 0;
  let y = 0;
  let count = 0;
  for (let id = 0; id < mask.length; id++) {
    if (!mask[id]) continue;
    const center = cellCenter(id);
    x += center.x;
    y += center.y;
    count += 1;
  }
  return { x: x / (count || 1), y: y / (count || 1) };
}

/** Cắt bao lồi tại mặt tường giữa tâm nhà và cây, để khối không phủ sân. */
function shaveCourtyard(hull, mask, trees) {
  let poly = hull.map((point) => ({ x: point.x, y: point.y }));
  const baseArea = Math.abs(ringArea(poly));
  const centroid = maskCentroid(mask);
  for (const tree of trees) {
    const near = nearestMaskPoint(mask, tree.x0, tree.y0);
    if (!near || near.dist > 24) continue;
    const vx = tree.x0 - centroid.x;
    const vy = tree.y0 - centroid.y;
    const vlen = Math.hypot(vx, vy) || 1;
    const dx = vx / vlen;
    const dy = vy / vlen;
    let wall = null;
    for (let step = 1; step <= 48; step++) {
      const x = centroid.x + dx * step * 1.5;
      const y = centroid.y + dy * step * 1.5;
      const id = cellOf(x, y);
      if (id < 0 || !mask[id]) break;
      wall = { x, y };
    }
    if (!wall) wall = { x: near.x, y: near.y };
    const origin = { x: wall.x + dx * 0.45, y: wall.y + dy * 0.45 };
    let tx = -dy;
    let ty = dx;
    if ((centroid.x - origin.x) * -ty + (centroid.y - origin.y) * tx < 0) {
      tx = -tx;
      ty = -ty;
    }
    const a = origin;
    const b = { x: origin.x + tx, y: origin.y + ty };
    if (leftOf(a, b, { x: tree.x0, y: tree.y0 }) >= -0.2) continue;
    if (!poly.some((point) => leftOf(a, b, point) < -0.2)) continue;
    const next = clipHalfPlane(poly, a, b);
    if (next.length < 3) continue;
    const area = Math.abs(ringArea(next));
    if (!(area > 100) || area > baseArea * 1.02) continue;
    if (leftOf(a, b, centroid) < -1) continue;
    poly = next;
  }
  return poly;
}

function cellsInside(poly, mask) {
  let count = 0;
  for (let id = 0; id < mask.length; id++) {
    if (!mask[id]) continue;
    const center = cellCenter(id);
    if (pointInRing(center.x, center.y, poly)) count += 1;
  }
  return count;
}

function courtyardRing(masks, trees) {
  const points = [];
  for (const tree of trees) {
    for (let step = 0; step < 8; step++) {
      const angle = (2 * Math.PI * step) / 8;
      points.push({
        x: round2(tree.x0 + Math.cos(angle) * 4.2),
        y: round2(tree.y0 + Math.sin(angle) * 4.2),
      });
    }
  }
  let poly = convexHull(points);
  if (ringArea(poly) < 0) poly.reverse();
  let overlap = masks.reduce((sum, mask) => sum + cellsInside(poly, mask), 0);
  const extras = [];
  for (const mask of masks) {
    const facade = largestRing(mask);
    for (let i = 0; i < facade.length; i++) {
      const a = facade[i];
      const b = facade[(i + 1) % facade.length];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const ox = b.y - a.y;
      const oy = a.x - b.x;
      const olen = Math.hypot(ox, oy) || 1;
      const outward = { x: ox / olen, y: oy / olen };
      const faces = trees.some((tree) => {
        const vx = tree.x0 - mid.x;
        const vy = tree.y0 - mid.y;
        const dist = Math.hypot(vx, vy);
        return dist <= 16 && dist > 1 && vx * outward.x + vy * outward.y > 0;
      });
      if (!faces) continue;
      extras.push({ x: round2(mid.x + outward.x * 1.2), y: round2(mid.y + outward.y * 1.2) });
    }
  }
  for (const extra of extras) {
    const trialPoints = poly.concat([extra]);
    let trial = convexHull(trialPoints);
    if (ringArea(trial) < 0) trial.reverse();
    const nextOverlap = masks.reduce((sum, mask) => sum + cellsInside(trial, mask), 0);
    if (nextOverlap <= overlap) {
      poly = trial;
      overlap = nextOverlap;
    }
  }
  return poly;
}

function capDistance(nodes, a, b) {
  return Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);
}

function triangleContains(point, a, b, c) {
  const side = (p, u, v) => (v.x - u.x) * (p.y - u.y) - (v.y - u.y) * (p.x - u.x);
  const d1 = side(point, a, b);
  const d2 = side(point, b, c);
  const d3 = side(point, c, a);
  const hasNeg = d1 < -1e-8 || d2 < -1e-8 || d3 < -1e-8;
  const hasPos = d1 > 1e-8 || d2 > 1e-8 || d3 > 1e-8;
  return !(hasNeg && hasPos);
}

/** Tai thật của đa giác lồi hoặc lõm: đỉnh lồi và đường chéo không nuốt đỉnh khác. */
function capTriangles(nodes, offset, count, upward) {
  const order = [];
  for (let i = 0; i < count; i++) order.push(offset + i);
  const faces = [];
  while (order.length > 3) {
    let best = Infinity;
    let at = -1;
    for (let i = 0; i < order.length; i++) {
      const prevI = (i + order.length - 1) % order.length;
      const nextI = (i + 1) % order.length;
      const prev = nodes[order[prevI]];
      const current = nodes[order[i]];
      const next = nodes[order[nextI]];
      const cross = (current.x - prev.x) * (next.y - current.y) - (current.y - prev.y) * (next.x - current.x);
      if (cross <= 1e-6) continue;
      let blocked = false;
      for (let k = 0; k < order.length; k++) {
        if (k === i || k === prevI || k === nextI) continue;
        if (triangleContains(nodes[order[k]], prev, current, next)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      const span = capDistance(nodes, order[prevI], order[nextI]);
      if (span < best) {
        best = span;
        at = i;
      }
    }
    if (at < 0) throw new Error("Không chia được nắp đa giác lõm");
    const prev = order[(at + order.length - 1) % order.length];
    const current = order[at];
    const next = order[(at + 1) % order.length];
    faces.push({ huong: 1, indices: upward ? [prev, current, next] : [prev, next, current] });
    order.splice(at, 1);
  }
  const [a, b, c] = order;
  faces.push({ huong: 1, indices: upward ? [a, b, c] : [a, c, b] });
  return faces;
}

function pointSegDist(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

/** Giữ các góc tường, bỏ bậc thang raster nếu lệch dây cung dưới epsilon mét. */
function simplifyOutline(ring, epsilon) {
  const pts = [];
  for (const point of ring) {
    const prev = pts[pts.length - 1];
    if (prev && Math.hypot(prev.x - point.x, prev.y - point.y) < 0.2) continue;
    pts.push({ x: point.x, y: point.y });
  }
  if (pts.length >= 2 && Math.hypot(pts[0].x - pts.at(-1).x, pts[0].y - pts.at(-1).y) < 0.2) pts.pop();
  if (pts.length < 4) return pts;
  let far = 1;
  let farD = 0;
  for (let i = 1; i < pts.length; i++) {
    const dist = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
    if (dist > farD) {
      farD = dist;
      far = i;
    }
  }
  const keep = new Set([0, far]);
  const mark = (i, j) => {
    let maxD = 0;
    let at = -1;
    const seq = [];
    for (let k = (i + 1) % pts.length; k !== j; k = (k + 1) % pts.length) seq.push(k);
    for (const k of seq) {
      const dist = pointSegDist(pts[k], pts[i], pts[j]);
      if (dist > maxD) {
        maxD = dist;
        at = k;
      }
    }
    if (maxD > epsilon && at >= 0) {
      mark(i, at);
      keep.add(at);
      mark(at, j);
    }
  };
  mark(0, far);
  mark(far, 0);
  return [...keep].sort((a, b) => a - b).map((index) => pts[index]);
}

/** Mặt bằng Tòa B theo đường bao đã vẽ trên mặt bằng kiến trúc, ngược chiều kim đồng hồ. */
const TOA_B_RING = [
  { x: -30.38, y: 25.6 },
  { x: -28.5, y: 16.5 },
  { x: -26.2, y: 12.2 },
  { x: -23.5, y: 10.2 },
  { x: -21.5, y: 15.5 },
  { x: -16.5, y: 18.5 },
  { x: -13.24, y: 31.51 },
  { x: -12.13, y: 39.95 },
  { x: -8.01, y: 46.18 },
  { x: -1.7, y: 48.48 },
  { x: 10.03, y: 44.49 },
  { x: 21.86, y: 51.99 },
  { x: 21.97, y: 54.23 },
  { x: 5.74, y: 63.84 },
  { x: -4.69, y: 64.56 },
  { x: -16.82, y: 61.9 },
  { x: -26.35, y: 52.71 },
  { x: -33.28, y: 36.98 },
];

/** Lăng trụ đứng của Tòa B theo đa giác mặt bằng đã chốt. */
function outlinePrism(_mask, z0, z1) {
  const ring = TOA_B_RING.map((point) => ({ x: point.x, y: point.y }));
  if (ringArea(ring) < 0) ring.reverse();
  return { ring, mesh: convexPrism(ring, z0, z1) };
}

/** Góc pháp tuyến tường và hình chữ nhật ôm đúng hai cặp mặt đứng của Tòa C. */
function wallRectangleFromMesh(json, bin, alignment, mask) {
  const bins = new Float64Array(180);
  const walls = [];
  const mesh = json.meshes[0];
  for (const primitive of mesh.primitives) {
    const material = json.materials[primitive.material]?.name;
    if (!FACADE.has(material)) continue;
    const positions = readFloats(json, bin, primitive.attributes.POSITION);
    const indices = readIndices(json, bin, primitive.indices);
    for (let t = 0; t < indices.length; t += 3) {
      const tri = [0, 1, 2].map((k) => {
        const index = indices[t + k];
        return bufferToGis(alignment, positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2]);
      });
      const cx = (tri[0].x + tri[1].x + tri[2].x) / 3;
      const cy = (tri[0].y + tri[1].y + tri[2].y) / 3;
      const cz = (tri[0].z + tri[1].z + tri[2].z) / 3;
      const id = cellOf(cx, cy);
      if (id < 0 || !mask[id] || cz < 4) continue;
      const ex = tri[1].x - tri[0].x;
      const ey = tri[1].y - tri[0].y;
      const ez = tri[1].z - tri[0].z;
      const fx = tri[2].x - tri[0].x;
      const fy = tri[2].y - tri[0].y;
      const fz = tri[2].z - tri[0].z;
      let nx = ey * fz - ez * fy;
      let ny = ez * fx - ex * fz;
      let nz = ex * fy - ey * fx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nz /= len;
      if (Math.abs(nz) > 0.35) continue;
      nx /= len;
      ny /= len;
      let ang = Math.atan2(ny, nx);
      if (ang < 0) ang += Math.PI;
      const deg = Math.min(179, Math.floor((ang * 180) / Math.PI));
      bins[deg] += 1;
      walls.push({ tri, deg });
    }
  }
  let peak = 0;
  for (let i = 1; i < bins.length; i++) if (bins[i] > bins[peak]) peak = i;
  let sum = 0;
  let weight = 0;
  for (let delta = -3; delta <= 3; delta++) {
    const index = (peak + delta + 180) % 180;
    const deg = peak + delta < 0 ? peak + delta + 180 : peak + delta > 179 ? peak + delta - 180 : peak + delta;
    sum += deg * bins[index];
    weight += bins[index];
  }
  const theta = ((weight ? sum / weight : peak) * Math.PI) / 180;
  const ux = Math.cos(theta);
  const uy = Math.sin(theta);
  const vx = -uy;
  const vy = ux;
  const across = [];
  const along = [];
  const near = (deg, target) => {
    const d = Math.abs(deg - target) % 180;
    return Math.min(d, 180 - d) <= 12;
  };
  const sideDeg = (theta * 180) / Math.PI;
  const endDeg = (sideDeg + 90) % 180;
  for (const wall of walls) {
    if (near(wall.deg, sideDeg)) {
      for (const point of wall.tri) across.push(point.x * ux + point.y * uy);
    } else if (near(wall.deg, endDeg)) {
      for (const point of wall.tri) along.push(point.x * vx + point.y * vy);
    }
  }
  const span = (values) => {
    values.sort((a, b) => a - b);
    const pick = (t) => values[Math.min(values.length - 1, Math.max(0, Math.round(t * (values.length - 1))))];
    return [pick(0.01), pick(0.99)];
  };
  if (across.length < 12 || along.length < 12) {
    throw new Error("Không đủ tường đứng để dựng hình chữ nhật Tòa C");
  }
  const [minU, maxU] = span(across);
  const [minV, maxV] = span(along);
  const corner = (u, v) => ({ x: round2(u * ux + v * vx), y: round2(u * uy + v * vy) });
  const ring = [corner(minU, minV), corner(maxU, minV), corner(maxU, maxV), corner(minU, maxV)];
  if (ringArea(ring) < 0) ring.reverse();
  return ring;
}

function convexPrism(ring, z0, z1) {
  const n = ring.length;
  const nodes = [];
  for (const point of ring) nodes.push({ x: round2(point.x), y: round2(point.y), z: round2(z0) });
  for (const point of ring) nodes.push({ x: round2(point.x), y: round2(point.y), z: round2(z1) });
  const faces = [...capTriangles(nodes, 0, n, false), ...capTriangles(nodes, n, n, true)];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push({ huong: 1, indices: [i, j, n + j] });
    faces.push({ huong: 1, indices: [i, n + j, n + i] });
  }
  const mesh = { nodes, faces };
  validateMesh(mesh);
  return mesh;
}

function boundsOf(mesh) {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const node of mesh.nodes) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    minZ = Math.min(minZ, node.z);
    maxX = Math.max(maxX, node.x);
    maxY = Math.max(maxY, node.y);
    maxZ = Math.max(maxZ, node.z);
  }
  return {
    center: { x: round2((minX + maxX) / 2), y: round2((minY + maxY) / 2), z: round2((minZ + maxZ) / 2) },
    size: { dai: round2(maxX - minX), rong: round2(maxY - minY), cao: round2(maxZ - minZ) },
    minZ: round2(minZ),
    maxZ: round2(maxZ),
  };
}

function maskZ(mask, samples) {
  let minZ = Infinity;
  let maxZ = -Infinity;
  let count = 0;
  for (const sample of samples) {
    const id = cellOf(sample.x, sample.y);
    if (id < 0 || !mask[id]) continue;
    count += 1;
    if (sample.z < minZ) minZ = sample.z;
    if (sample.z > maxZ) maxZ = sample.z;
  }
  if (!count || !(maxZ > minZ)) return null;
  return { minZ, maxZ };
}

function collectParts(json, bin, alignment, masks) {
  const groups = [
    { maCongTrinh: "CT001", mask: masks.B, triangles: new Map() },
    { maCongTrinh: "CT002", mask: masks.C, triangles: new Map() },
  ];
  const mesh = json.meshes[0];
  mesh.primitives.forEach((primitive, primitiveIndex) => {
    const material = json.materials[primitive.material]?.name;
    if (!FACADE.has(material)) return;
    const positions = readFloats(json, bin, primitive.attributes.POSITION);
    const indices = readIndices(json, bin, primitive.indices);
    const triCount = indices.length / 3;
    for (let t = 0; t < triCount; t++) {
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let k = 0; k < 3; k++) {
        const vi = indices[t * 3 + k];
        const point = bufferToGis(alignment, positions[vi * 3], positions[vi * 3 + 1], positions[vi * 3 + 2]);
        sx += point.x;
        sy += point.y;
        sz += point.z;
      }
      sx /= 3;
      sy /= 3;
      sz /= 3;
      if (sz < 3) continue;
      const id = cellOf(sx, sy);
      if (id < 0) continue;
      const owner = masks.B[id] ? groups[0] : masks.C[id] ? groups[1] : null;
      if (!owner) continue;
      if (!owner.triangles.has(material)) owner.triangles.set(material, []);
      owner.triangles.get(material).push(t);
      void primitiveIndex;
    }
  });
  return new Map(
    groups.map((group) => [
      group.maCongTrinh,
      [...group.triangles.entries()].map(([material, triangles]) => ({
        material,
        triangles,
      })),
    ]),
  );
}

function compute() {
  const { json, bin } = readGlb();
  const alignment = resolveCampusAlignment();
  const trees = extractStudyTrees().trees;
  const samples = [];
  const wall = new Uint8Array(COLS * ROWS);
  const zmax = new Float32Array(COLS * ROWS);
  const mesh = json.meshes[0];
  for (const primitive of mesh.primitives) {
    const material = json.materials[primitive.material]?.name;
    if (!FACADE.has(material)) continue;
    const positions = readFloats(json, bin, primitive.attributes.POSITION);
    for (let i = 0; i < positions.length; i += 3) {
      const point = bufferToGis(alignment, positions[i], positions[i + 1], positions[i + 2]);
      samples.push(point);
      if (point.z < 3.2) continue;
      const id = cellOf(point.x, point.y);
      if (id < 0) continue;
      wall[id] = 1;
      if (point.z > zmax[id]) zmax[id] = point.z;
    }
  }

  const maskB = westBuildingMask(zmax, trees);
  const maskC = largestComponent((id) => {
    if (maskB[id] || zmax[id] < 7 || zmax[id] >= 20) return false;
    const center = cellCenter(id);
    const away = distPoint(center.x, center.y, trees);
    return center.x > 20 && center.y < 64 && away > 2.4 && away <= 34;
  });

  const specs = [
    {
      maCongTrinh: "CT001",
      tenCongTrinh: "Tòa B",
      mask: maskB,
      kiemThu: "Dấu chân tường Tòa B trên map.glb, phía tây sân cây.",
    },
    {
      maCongTrinh: "CT002",
      tenCongTrinh: "Tòa C",
      mask: maskC,
      kiemThu: "Dấu chân tường Tòa C trên map.glb, phía đông và nam sân cây.",
    },
  ];

  const buildings = [];
  for (const spec of specs) {
    const span = maskZ(spec.mask, samples);
    if (!span) throw new Error(`Không đo được cao độ ${spec.tenCongTrinh}`);
    const z0 = 0;
    const z1 = Math.max(span.maxZ, z0 + 0.5);
    const built =
      spec.maCongTrinh === "CT002"
        ? { ring: wallRectangleFromMesh(json, bin, alignment, spec.mask), mesh: null }
        : outlinePrism(spec.mask, z0, z1);
    if (!built.mesh) built.mesh = convexPrism(built.ring, z0, z1);
    const ring = built.ring;
    const meshSolid = built.mesh;
    const box = boundsOf(meshSolid);
    buildings.push({
      nguon: NGUON_CONG_TRINH,
      maCongTrinh: spec.maCongTrinh,
      tenCongTrinh: spec.tenCongTrinh,
      kiemThu: spec.kiemThu,
      center: box.center,
      size: box.size,
      ring,
      mesh: meshSolid,
      mask: spec.mask,
    });
  }

  const study = courtyardRing(
    buildings.map((building) => building.mask),
    trees,
  );
  const studyRing = study.map((point) => ({ x: point.x, y: point.y, z: 0 }));
  studyRing.push({ ...studyRing[0] });

  const parts = collectParts(json, bin, alignment, { B: maskB, C: maskC });
  for (const building of buildings) {
    building.parts = parts.get(building.maCongTrinh) ?? [];
    delete building.mask;
  }

  return { buildings, studyRing, trees };
}

export function extractCampusBuildings() {
  if (!cache) cache = compute();
  return cache;
}

export function campusBuildings() {
  return extractCampusBuildings().buildings;
}

export function studyRing() {
  return extractCampusBuildings().studyRing;
}

/** Tán giao mặt bằng dấu chân tường (phục vụ đối chiếu seed, không thay phép 3D). */
export function canopyTouchesFootprint(tree, building) {
  if (pointInRing(tree.x0, tree.y0, building.ring)) return true;
  return distanceToRing(tree.x0, tree.y0, building.ring) <= tree.banKinhTan + 0.15;
}
