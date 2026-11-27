/**
 * Kiểm tra topo SSM của một BODY khi hoàn tất ghi dữ liệu.
 *
 * Điều kiện (đồ án, mục chuyển ERD → mô hình quan hệ):
 * - Mỗi FACE đúng 3 NODE phân biệt, không thẳng hàng (tam giác phẳng, lồi).
 * - Biên khép kín: mỗi cạnh vô hướng thuộc đúng 2 FACE, hai chiều ngược nhau.
 * - Pháp tuyến có hiệu lực (sau Huong) hướng ra ngoài: mesh kín và thể tích có dấu dương.
 * - Đặc trưng Euler V − E + F = 2 (khối đồng phôi cầu, lồi hoặc lõm).
 */

import { effectiveOrder, faceNormal, length } from "./math.js";

export class SsmValidationError extends Error {
  constructor(message, details = undefined) {
    super(message);
    this.name = "SsmValidationError";
    this.details = details;
  }
}

const AREA_EPS = 1e-8;

/**
 * Thể tích có dấu. Mesh kín, pháp tuyến ra ngoài → thể tích dương.
 * V = (1/6) Σ det(p0, p1, p2).
 */
export function signedVolume(mesh) {
  let acc = 0;
  for (const face of mesh.faces) {
    const [i, j, k] = effectiveOrder(face);
    const a = mesh.nodes[i];
    const b = mesh.nodes[j];
    const c = mesh.nodes[k];
    acc += a.x * (b.y * c.z - b.z * c.y) - a.y * (b.x * c.z - b.z * c.x) + a.z * (b.x * c.y - b.y * c.x);
  }
  return acc / 6;
}

/**
 * @param {{ nodes: {x:number,y:number,z:number}[], faces: {huong:1|-1, indices:number[]}[] }} mesh
 * @returns {{ volume: number, faceCount: number, nodeCount: number, edgeCount: number }}
 */
export function validateMesh(mesh) {
  if (!mesh?.nodes?.length || !mesh?.faces?.length) {
    throw new SsmValidationError("BODY không có NODE hoặc FACE");
  }
  if (mesh.faces.length < 4) {
    throw new SsmValidationError("BODY khép kín cần ít nhất 4 FACE tam giác");
  }

  const used = new Set();
  for (const face of mesh.faces) {
    if (face.huong !== 1 && face.huong !== -1) {
      throw new SsmValidationError(`Huong phải là 1 hoặc -1, nhận ${face.huong}`);
    }
    if (!Array.isArray(face.indices) || face.indices.length !== 3) {
      throw new SsmValidationError("Mỗi FACE phải có đúng 3 NODE");
    }
    const [i, j, k] = face.indices;
    if (new Set([i, j, k]).size !== 3) {
      throw new SsmValidationError("3 NODE của FACE phải phân biệt");
    }
    for (const idx of face.indices) {
      if (!Number.isInteger(idx) || idx < 0 || idx >= mesh.nodes.length) {
        throw new SsmValidationError(`Chỉ số NODE nằm ngoài mesh: ${idx}`);
      }
      const n = mesh.nodes[idx];
      if (![n.x, n.y, n.z].every(Number.isFinite)) {
        throw new SsmValidationError("Tọa độ NODE không hữu hạn");
      }
      used.add(idx);
    }
    const [a, b, c] = effectiveOrder(face).map((idx) => mesh.nodes[idx]);
    const area2 = length(faceNormal(a, b, c));
    if (!(area2 > AREA_EPS)) {
      throw new SsmValidationError("FACE thẳng hàng hoặc suy biến (không phải tam giác)");
    }
  }

  if (used.size !== mesh.nodes.length) {
    throw new SsmValidationError("Có NODE không tham gia FACE nào của BODY");
  }

  const directed = new Map();
  for (const face of mesh.faces) {
    const [a, b, c] = effectiveOrder(face);
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const key = `${u},${v}`;
      directed.set(key, (directed.get(key) ?? 0) + 1);
    }
  }

  const seen = new Set();
  let edgeCount = 0;
  for (const key of directed.keys()) {
    if (seen.has(key)) continue;
    const [u, v] = key.split(",");
    const rev = `${v},${u}`;
    const forward = directed.get(key);
    const backward = directed.get(rev) ?? 0;
    if (forward !== 1 || backward !== 1) {
      throw new SsmValidationError(
        "Biên BODY không khép kín hoặc hướng FACE không nhất quán",
        { edge: key, forward, backward },
      );
    }
    seen.add(key);
    seen.add(rev);
    edgeCount += 1;
  }

  const vCount = mesh.nodes.length;
  const fCount = mesh.faces.length;
  const euler = vCount - edgeCount + fCount;
  if (euler !== 2) {
    throw new SsmValidationError(`BODY không phải khối kín lồi (V-E+F=${euler}, kỳ vọng 2)`, {
      vCount,
      edgeCount,
      fCount,
    });
  }

  const volume = signedVolume(mesh);
  if (!(volume > 0)) {
    throw new SsmValidationError(`Thể tích có dấu không dương (${volume})`);
  }

  return { volume, faceCount: fCount, nodeCount: vCount, edgeCount };
}
