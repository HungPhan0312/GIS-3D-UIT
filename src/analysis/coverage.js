/**
 * Phân tích che phủ 2D. Chỉ tính trên bản sao hình học, không ghi CSDL.
 *
 * Vùng đệm tròn dùng @turf/circle. Thư viện này đo bán kính theo mặt cầu,
 * nên mỗi tâm được đưa về gốc (0, 0) rồi dịch lại — khi đó đơn vị "degrees"
 * trùng số mét trên mặt phẳng cục bộ. Hợp / cắt dùng union và intersect
 * (đại số đa giác phẳng). Diện tích lấy công thức Shoelace vì turf.area
 * tính trên ellipsoid WGS84, không phải mét vuông của hệ Oxy.
 */

import { circle, featureCollection, intersect, polygon, union } from "@turf/turf";
import { studyArea } from "../data/seed-data.js";
import { listCayXanh } from "../db/read-ssm.js";
import { ringArea } from "../geometry/polygon2d.js";

const CIRCLE_STEPS = 72;

export class AnalysisInputError extends Error {
  constructor(message) {
    super(message);
    this.name = "AnalysisInputError";
  }
}

function assertMeterCrs(heToaDo) {
  const text = String(heToaDo ?? "");
  if (!text.includes("mét") && !/met/i.test(text)) {
    throw new AnalysisInputError("Dữ liệu phải cùng hệ tọa độ phẳng XY, đơn vị mét.");
  }
}

/** @param {{ x: number, y: number }[]} ring */
export function assertStudyRing(ring) {
  if (!Array.isArray(ring) || ring.length < 4) {
    throw new AnalysisInputError("Ranh giới phải là đa giác khép trên mặt phẳng XY.");
  }
  for (const point of ring) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      throw new AnalysisInputError("Tọa độ ranh giới không hữu hạn hoặc không nằm trên mặt phẳng XY.");
    }
  }
  const area = Math.abs(ringArea(ring));
  if (!(area > 0)) {
    throw new AnalysisInputError("Ranh giới có diện tích bằng 0.");
  }
  return area;
}

function closedCoords(ring) {
  const coords = ring.map((point) => [point.x, point.y]);
  const first = coords[0];
  const last = coords[coords.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) coords.push([first[0], first[1]]);
  if (ringArea(ring) < 0) coords.reverse();
  return coords;
}

/** Đệm tròn bán kính mét quanh (x, y), tâm tạm đưa về gốc để Turf khỏi méo theo vĩ độ. */
export function bufferCircle(x, y, radius) {
  const feature = circle([0, 0], radius, { steps: CIRCLE_STEPS, units: "degrees" });
  for (const ring of feature.geometry.coordinates) {
    for (const coord of ring) {
      coord[0] += x;
      coord[1] += y;
    }
  }
  return feature;
}

function unionAll(features) {
  const list = features.filter(Boolean);
  if (list.length === 0) return null;
  if (list.length === 1) return list[0];
  return union(featureCollection(list));
}

function clipTo(feature, boundary) {
  if (!feature) return null;
  return intersect(featureCollection([feature, boundary]));
}

export function planarArea(feature) {
  if (!feature?.geometry) return 0;
  const geometry = feature.geometry;
  const polygons =
    geometry.type === "Polygon"
      ? [geometry.coordinates]
      : geometry.type === "MultiPolygon"
        ? geometry.coordinates
        : [];
  let area = 0;
  for (const rings of polygons) {
    if (!rings?.[0]) continue;
    area += Math.abs(ringArea(rings[0].map(([x, y]) => ({ x, y }))));
    for (let i = 1; i < rings.length; i++) {
      area -= Math.abs(ringArea(rings[i].map(([x, y]) => ({ x, y }))));
    }
  }
  return Math.max(0, area);
}

function geometryOf(feature) {
  return feature?.geometry ?? null;
}

/**
 * @param {{ ring: {x:number,y:number}[], trees: {maCay?:string,x0:number,y0:number,banKinhTan:number,heToaDo?:string}[], heToaDo?: string }} input
 */
export function analyzeCoverage(input) {
  const heToaDo = input?.heToaDo ?? "Oxyz cục bộ, mét";
  assertMeterCrs(heToaDo);
  const dienTichKhuVuc = assertStudyRing(input?.ring);
  const trees = input.trees ?? [];
  if (!Array.isArray(trees)) {
    throw new AnalysisInputError("Danh sách cây không hợp lệ.");
  }

  const buffers = [];
  for (const tree of trees) {
    if (tree?.heToaDo && tree.heToaDo !== heToaDo) {
      throw new AnalysisInputError("Các lớp không cùng hệ tọa độ phẳng XY.");
    }
    if (!Number.isFinite(tree?.x0) || !Number.isFinite(tree?.y0) || !Number.isFinite(tree?.banKinhTan)) {
      throw new AnalysisInputError(
        `Cây ${tree?.maCay ?? "?"} thiếu tọa độ gốc (X0, Y0) hoặc bán kính tán theo mét.`,
      );
    }
    if (tree.banKinhTan < 0) {
      throw new AnalysisInputError(`Cây ${tree.maCay ?? "?"} có bán kính tán âm.`);
    }
    if (tree.banKinhTan === 0) continue;
    buffers.push(bufferCircle(tree.x0, tree.y0, tree.banKinhTan));
  }

  const boundary = polygon([closedCoords(input.ring)]);
  if (buffers.length === 0) {
    return {
      heToaDo,
      soCay: 0,
      dienTichKhuVuc,
      dienTichChePhu: 0,
      dienTichChongLap: 0,
      tyLeChePhu: 0,
      chePhu: null,
      chongLap: null,
    };
  }

  const dissolved = unionAll(buffers);
  const overlaps = [];
  for (let i = 0; i < buffers.length; i++) {
    for (let j = i + 1; j < buffers.length; j++) {
      const shared = intersect(featureCollection([buffers[i], buffers[j]]));
      if (shared) overlaps.push(shared);
    }
  }
  const overlap = unionAll(overlaps);
  const chePhu = clipTo(dissolved, boundary);
  const chongLap = clipTo(overlap, boundary);
  const dienTichChePhu = planarArea(chePhu);
  const dienTichChongLap = planarArea(chongLap);

  return {
    heToaDo,
    soCay: buffers.length,
    dienTichKhuVuc,
    dienTichChePhu,
    dienTichChongLap,
    tyLeChePhu: (dienTichChePhu / dienTichKhuVuc) * 100,
    chePhu: geometryOf(chePhu),
    chongLap: geometryOf(chongLap),
  };
}

/** Đọc CAY_XANH + NODE. Ranh giới là đa giác nghiên cứu của bản đồ, không có bảng riêng. */
export function coverageFromDatabase(db) {
  const trees = listCayXanh(db).map((row) => ({
    maCay: row.maCay,
    x0: row.x0,
    y0: row.y0,
    banKinhTan: row.banKinhTan,
  }));
  return analyzeCoverage({
    ring: studyArea.ring,
    trees,
    heToaDo: studyArea.heToaDo,
  });
}
