/**
 * Dựng Three.js BufferGeometry từ các dòng của bảng FACE, FACE_NODE, NODE.
 *
 * Mỗi FACE thành một tam giác riêng (không dùng đỉnh chung trong buffer)
 * để pháp tuyến phẳng, đúng hướng SSM:
 * - Huong = 1: thứ tự ThuTu 1-2-3
 * - Huong = -1: đảo đỉnh 2 và 3, pháp tuyến ngược lại
 *
 * faceId / bodyId là Float32. Số nguyên đến 2^24 còn chính xác trong float32,
 * đủ cho quy mô đồ án.
 */

import { BufferGeometry, Float32BufferAttribute } from "three";
import { faceNormal, length } from "./math.js";

function groupFaceNodes(faceNodes) {
  const byFace = new Map();
  for (const row of faceNodes) {
    const idf = row.idf ?? row.IDF;
    if (!byFace.has(idf)) byFace.set(idf, []);
    byFace.get(idf).push(row);
  }
  return byFace;
}

function nodeMap(nodes) {
  const map = new Map();
  for (const row of nodes) {
    const idn = row.idn ?? row.IDN;
    map.set(idn, {
      idn,
      x: row.x ?? row.X,
      y: row.y ?? row.Y,
      z: row.z ?? row.Z,
    });
  }
  return map;
}

/**
 * @param {{ idf:number, idb:number, huong:number }[]} faces
 * @param {{ idf:number, idn:number, thuTu:number }[]} faceNodes
 * @param {{ idn:number, x:number, y:number, z:number }[]} nodes
 */
export function ssmRecordsToBufferGeometry(faces, faceNodes, nodes) {
  const byId = nodeMap(nodes);
  const byFace = groupFaceNodes(faceNodes);
  const positions = [];
  const normals = [];
  const faceIds = [];
  const bodyIds = [];

  for (const face of faces) {
    const idf = face.idf ?? face.IDF;
    const idb = face.idb ?? face.IDB;
    const huong = face.huong ?? face.Huong;
    const rows = (byFace.get(idf) ?? []).slice().sort((a, b) => {
      const ta = a.thuTu ?? a.ThuTu;
      const tb = b.thuTu ?? b.ThuTu;
      return ta - tb;
    });
    if (rows.length !== 3) {
      throw new Error(`FACE ${idf} không có đúng 3 NODE`);
    }
    const ordered = rows.map((row) => {
      const idn = row.idn ?? row.IDN;
      const p = byId.get(idn);
      if (!p) throw new Error(`Thiếu NODE ${idn} của FACE ${idf}`);
      return p;
    });
    if (huong === -1) {
      const tmp = ordered[1];
      ordered[1] = ordered[2];
      ordered[2] = tmp;
    } else if (huong !== 1) {
      throw new Error(`FACE ${idf} có Huong không hợp lệ: ${huong}`);
    }

    const n = faceNormal(ordered[0], ordered[1], ordered[2]);
    const len = length(n) || 1;
    const nx = n.x / len;
    const ny = n.y / len;
    const nz = n.z / len;
    for (const p of ordered) {
      positions.push(p.x, p.y, p.z);
      normals.push(nx, ny, nz);
      faceIds.push(idf);
      bodyIds.push(idb);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("faceId", new Float32BufferAttribute(faceIds, 1));
  geometry.setAttribute("bodyId", new Float32BufferAttribute(bodyIds, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
