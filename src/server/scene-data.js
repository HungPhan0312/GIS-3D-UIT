/**
 * Đóng gói đúng các dòng NODE, FACE, FACE_NODE, BODY cho trình xem 3D.
 * Client tự dựng tam giác từ Huong và thứ tự ThuTu — không nhận mesh dựng sẵn.
 */

import { cayXanh, NGUON_CAY } from "../data/map-cay.js";
import { ringArea } from "../geometry/polygon2d.js";
import { studyArea } from "../data/seed-data.js";
import { listBodies, listCayXanh, listCongTrinh, readBodyRecords } from "../db/read-ssm.js";
import { resolveCampusAlignment } from "../scene/campus-align.js";
import { campusBuildings } from "../scene/map-buildings.js";
import { mapAnchorOf } from "../scene/map-trees.js";

function boxOf(nodes) {
  const points = Object.values(nodes ?? {});
  if (!points.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const [x, y, z] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    maxZ = Math.max(maxZ, z);
  }
  return {
    center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: (minZ + maxZ) / 2 },
    size: { dai: maxX - minX, rong: maxY - minY, cao: maxZ - minZ },
  };
}

function serializeBody(db, idb) {
  const records = readBodyRecords(db, idb);
  const linksByFace = new Map();
  for (const link of records.faceNodes) {
    if (!linksByFace.has(link.idf)) linksByFace.set(link.idf, []);
    linksByFace.get(link.idf).push(link);
  }

  const nodes = {};
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const node of records.nodes) {
    nodes[node.idn] = [node.x, node.y, node.z];
    sx += node.x;
    sy += node.y;
    sz += node.z;
  }
  const count = records.nodes.length;

  const faces = records.faces.map((face) => {
    const links = (linksByFace.get(face.idf) ?? []).slice().sort((a, b) => a.thuTu - b.thuTu);
    return {
      idf: face.idf,
      huong: face.huong,
      idn: links.map((link) => link.idn),
    };
  });

  return {
    idb: records.body.idb,
    bodyType: records.body.bodyType,
    nodeCount: count,
    faceCount: faces.length,
    centroid: count ? [sx / count, sy / count, sz / count] : [0, 0, 0],
    nodes,
    faces,
  };
}

export function buildScenePayload(db) {
  const bodies = listBodies(db);
  const byTree = new Map();
  const byBuilding = new Map();
  for (const body of bodies) {
    const packed = serializeBody(db, body.idb);
    if (body.maCay) {
      if (!byTree.has(body.maCay)) byTree.set(body.maCay, []);
      byTree.get(body.maCay).push(packed);
    } else if (body.maCongTrinh) {
      byBuilding.set(body.maCongTrinh, packed);
    }
  }

  const fromMap = new Map(cayXanh.map((tree) => [tree.maCay, tree]));
  const mapBuildings = new Map(campusBuildings().map((building) => [building.maCongTrinh, building]));
  const trees = listCayXanh(db).map((tree) => {
    const origin = fromMap.get(tree.maCay) ?? null;
    return {
      id: `cay:${tree.maCay}`,
      kind: "cay",
      ...tree,
      source: origin ? "map" : "ssm",
      mapAnchor: origin ? mapAnchorOf(origin) : null,
      focus: [tree.x0, tree.y0, tree.z0 + tree.chieuCao * 0.45],
      bodies: byTree.get(tree.maCay) ?? [],
    };
  });
  const present = new Set(trees.map((tree) => tree.maCay));

  const buildings = listCongTrinh(db).map((building) => {
    const body = byBuilding.get(building.maCongTrinh);
    const box = body ? boxOf(body.nodes) : null;
    const focus = body?.centroid ?? [0, 0, 0];
    return {
      id: `ct:${building.maCongTrinh}`,
      kind: "congTrinh",
      maCongTrinh: building.maCongTrinh,
      tenCongTrinh: building.tenCongTrinh,
      source: mapBuildings.has(building.maCongTrinh) ? "map" : "ssm",
      center: box?.center ?? null,
      size: box?.size ?? null,
      focus,
      bodies: body ? [body] : [],
    };
  });
  const presentBuildings = new Set(buildings.map((building) => building.maCongTrinh));

  return {
    nguon: NGUON_CAY,
    ghiChuNguon:
      "Cây xanh, Tòa B, Tòa C và ranh giới nghiên cứu đo từ mesh map.glb. Khối SSM của công trình chỉ hiện khi bật lưới tam giác.",
    studyArea: {
      ma: studyArea.ma,
      ten: studyArea.ten,
      heToaDo: studyArea.heToaDo,
      ghiChu: studyArea.ghiChu,
      dienTich: ringArea(studyArea.ring),
      ring: studyArea.ring.map((point) => [point.x, point.y, point.z]),
    },
    campus: resolveCampusAlignment(),
    trees,
    buildings,
    mapBindings: cayXanh.map((tree) => ({
      maCay: tree.maCay,
      active: present.has(tree.maCay),
      anchor: mapAnchorOf(tree),
      parts: tree.parts,
    })),
    buildingBindings: campusBuildings().map((building) => ({
      maCongTrinh: building.maCongTrinh,
      active: presentBuildings.has(building.maCongTrinh),
      parts: building.parts,
    })),
  };
}
