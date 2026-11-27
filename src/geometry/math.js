/**
 * Phép toán vec3 dùng chung cho bộ sinh SSM.
 * Tọa độ theo hệ Oxyz, đơn vị mét.
 */

export function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function scale(a, s) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function length(a) {
  return Math.hypot(a.x, a.y, a.z);
}

export function centroid3(a, b, c) {
  return {
    x: (a.x + b.x + c.x) / 3,
    y: (a.y + b.y + c.y) / 3,
    z: (a.z + b.z + c.z) / 3,
  };
}

/** Pháp tuyến bàn tay phải của tam giác (chưa chuẩn hóa). Độ dài = 2 lần diện tích. */
export function faceNormal(a, b, c) {
  return cross(sub(b, a), sub(c, a));
}

/**
 * Thứ tự đỉnh có hiệu lực sau khi áp dụng Huong.
 * Huong = 1 giữ thứ tự NODE; Huong = -1 đảo pháp tuyến (đổi chỗ đỉnh 2 và 3).
 */
export function effectiveOrder(face) {
  const [i, j, k] = face.indices;
  if (face.huong === 1) return [i, j, k];
  if (face.huong === -1) return [i, k, j];
  throw new Error(`Huong không hợp lệ: ${face.huong}`);
}
