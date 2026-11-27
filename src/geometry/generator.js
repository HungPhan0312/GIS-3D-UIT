/**
 * Bộ sinh hình học SSM (Procedural SSM Generator).
 *
 * Chuyển tham số thuộc tính của cây / công trình thành topo
 * NODE + FACE (BODY được gắn khi ghi CSDL).
 *
 * Quy ước hướng:
 * - Mỗi FACE là tam giác, Huong = 1.
 * - Thứ tự 3 NODE theo quy tắc bàn tay phải cho pháp tuyến hướng ra ngoài.
 * - Huong = -1 vẫn được tầng đọc/BufferGeometry tôn trọng, nhưng bộ sinh
 *   không cần đảo vì winding đã hướng ra ngoài.
 *
 * Xấp xỉ:
 * - THAN: lăng trụ đều đứng (đáy đa giác đều), khép kín bằng nắp.
 * - TAN: ellipsoid lấy mẫu theo kinh/vĩ tuyến, mỗi ô là 1 hoặc 2 tam giác.
 * - CONG_TRINH: hộp chữ nhật, 12 tam giác (6 mặt × 2).
 */

import { dot, faceNormal } from "./math.js";
import { SsmValidationError, validateMesh } from "./validate.js";

export const DEFAULT_TRUNK_SEGMENTS = 12;
export const DEFAULT_CANOPY_STACKS = 8;
export const DEFAULT_CANOPY_SLICES = 12;

function assertPositive(name, value) {
  if (!(typeof value === "number" && Number.isFinite(value) && value > 0)) {
    throw new SsmValidationError(`${name} phải là số > 0`);
  }
}

/**
 * Thân cây: trụ đứng từ z0 đến z0 + caoDayTan, bán kính = duongKinhThan / 2.
 * CaoDayTan == 0 → không tạo khối (trả về null).
 *
 * @returns {{ nodes: object[], faces: object[] } | null}
 */
export function generateTrunk({
  x0,
  y0,
  z0,
  caoDayTan,
  duongKinhThan,
  segments = DEFAULT_TRUNK_SEGMENTS,
}) {
  if (!Number.isFinite(caoDayTan) || caoDayTan < 0) {
    throw new SsmValidationError("CaoDayTan phải >= 0");
  }
  if (caoDayTan === 0) return null;
  assertPositive("DuongKinhThan", duongKinhThan);
  if (!Number.isInteger(segments) || segments < 3) {
    throw new SsmValidationError("Số cạnh đáy thân phải là số nguyên >= 3");
  }
  for (const [name, value] of [
    ["X0", x0],
    ["Y0", y0],
    ["Z0", z0],
  ]) {
    if (!Number.isFinite(value)) throw new SsmValidationError(`${name} không hữu hạn`);
  }

  const radius = duongKinhThan / 2;
  const nodes = [];
  for (let i = 0; i < segments; i++) {
    const ang = (2 * Math.PI * i) / segments;
    nodes.push({ x: x0 + radius * Math.cos(ang), y: y0 + radius * Math.sin(ang), z: z0 });
  }
  for (let i = 0; i < segments; i++) {
    const ang = (2 * Math.PI * i) / segments;
    nodes.push({
      x: x0 + radius * Math.cos(ang),
      y: y0 + radius * Math.sin(ang),
      z: z0 + caoDayTan,
    });
  }
  const bottomCenter = nodes.length;
  nodes.push({ x: x0, y: y0, z: z0, isRoot: true });
  const topCenter = nodes.length;
  nodes.push({ x: x0, y: y0, z: z0 + caoDayTan });

  const faces = [];
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    const bi = i;
    const bj = j;
    const ti = segments + i;
    const tj = segments + j;
    faces.push({ huong: 1, indices: [bi, bj, ti] });
    faces.push({ huong: 1, indices: [bj, tj, ti] });
    faces.push({ huong: 1, indices: [bottomCenter, bj, bi] });
    faces.push({ huong: 1, indices: [topCenter, ti, tj] });
  }

  const mesh = { nodes, faces };
  validateMesh(mesh);
  return mesh;
}

function ellipsoidPoint(cx, cy, cz, a, b, c, theta, phi) {
  const st = Math.sin(theta);
  const ct = Math.cos(theta);
  return {
    x: cx + a * st * Math.cos(phi),
    y: cy + b * st * Math.sin(phi),
    z: cz + c * ct,
  };
}

function orientOutward(nodes, i0, i1, i2, outwardAt) {
  const a = nodes[i0];
  const b = nodes[i1];
  const c = nodes[i2];
  const n = faceNormal(a, b, c);
  const mid = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3, z: (a.z + b.z + c.z) / 3 };
  if (dot(n, outwardAt(mid)) >= 0) return [i0, i1, i2];
  return [i0, i2, i1];
}

/**
 * Tán cây: ellipsoid tâm (x0, y0, z0 + caoDayTan + c),
 * bán trục ngang a = b = banKinhTan, bán trục đứng c = (chieuCao - caoDayTan) / 2.
 */
export function generateCanopy({
  x0,
  y0,
  z0,
  chieuCao,
  caoDayTan,
  banKinhTan,
  stacks = DEFAULT_CANOPY_STACKS,
  slices = DEFAULT_CANOPY_SLICES,
}) {
  assertPositive("ChieuCao", chieuCao);
  assertPositive("BanKinhTan", banKinhTan);
  if (!Number.isFinite(caoDayTan) || caoDayTan < 0 || caoDayTan >= chieuCao) {
    throw new SsmValidationError("CaoDayTan phải >= 0 và < ChieuCao");
  }
  if (!Number.isInteger(stacks) || stacks < 2 || !Number.isInteger(slices) || slices < 3) {
    throw new SsmValidationError("Lưới tán cần stacks >= 2 và slices >= 3");
  }

  const a = banKinhTan;
  const b = banKinhTan;
  const c = (chieuCao - caoDayTan) / 2;
  const cx = x0;
  const cy = y0;
  const cz = z0 + caoDayTan + c;

  const nodes = [];
  nodes.push({ x: cx, y: cy, z: cz + c });
  for (let i = 1; i < stacks; i++) {
    const theta = (Math.PI * i) / stacks;
    for (let j = 0; j < slices; j++) {
      const phi = (2 * Math.PI * j) / slices;
      nodes.push(ellipsoidPoint(cx, cy, cz, a, b, c, theta, phi));
    }
  }
  const south = {
    x: cx,
    y: cy,
    z: cz - c,
  };
  if (caoDayTan === 0) {
    south.x = x0;
    south.y = y0;
    south.z = z0;
    south.isRoot = true;
  }
  nodes.push(south);

  const northIndex = 0;
  const southIndex = nodes.length - 1;
  const ringIndex = (ring, j) => 1 + (ring - 1) * slices + (j % slices);

  const outwardAt = (p) => ({
    x: (p.x - cx) / (a * a),
    y: (p.y - cy) / (b * b),
    z: (p.z - cz) / (c * c),
  });

  const faces = [];
  const push = (i0, i1, i2) => {
    faces.push({ huong: 1, indices: orientOutward(nodes, i0, i1, i2, outwardAt) });
  };

  for (let j = 0; j < slices; j++) {
    push(northIndex, ringIndex(1, j), ringIndex(1, (j + 1) % slices));
  }
  for (let ring = 1; ring < stacks - 1; ring++) {
    for (let j = 0; j < slices; j++) {
      const j2 = (j + 1) % slices;
      const v00 = ringIndex(ring, j);
      const v01 = ringIndex(ring, j2);
      const v10 = ringIndex(ring + 1, j);
      const v11 = ringIndex(ring + 1, j2);
      push(v00, v10, v01);
      push(v01, v10, v11);
    }
  }
  const southRing = stacks - 1;
  for (let j = 0; j < slices; j++) {
    push(southIndex, ringIndex(southRing, (j + 1) % slices), ringIndex(southRing, j));
  }

  const mesh = {
    nodes,
    faces,
    meta: {
      center: { x: cx, y: cy, z: cz },
      radii: { a, b, c },
    },
  };
  validateMesh(mesh);
  return mesh;
}

/**
 * Công trình: hộp chữ nhật.
 * size.dai theo trục X, size.rong theo trục Y, size.cao theo trục Z.
 * center là tâm hình học của hộp (hộp đặt trên mặt sân khi center.z = cao / 2).
 */
export function generateBox({ center, size }) {
  if (!center || !size) throw new SsmValidationError("Hộp cần center và size");
  for (const [name, value] of [
    ["center.x", center.x],
    ["center.y", center.y],
    ["center.z", center.z],
  ]) {
    if (!Number.isFinite(value)) throw new SsmValidationError(`${name} không hữu hạn`);
  }
  assertPositive("Dai", size.dai);
  assertPositive("Rong", size.rong);
  assertPositive("Cao", size.cao);

  const hx = size.dai / 2;
  const hy = size.rong / 2;
  const hz = size.cao / 2;
  const { x: cx, y: cy, z: cz } = center;
  const nodes = [
    { x: cx - hx, y: cy - hy, z: cz - hz },
    { x: cx + hx, y: cy - hy, z: cz - hz },
    { x: cx + hx, y: cy + hy, z: cz - hz },
    { x: cx - hx, y: cy + hy, z: cz - hz },
    { x: cx - hx, y: cy - hy, z: cz + hz },
    { x: cx + hx, y: cy - hy, z: cz + hz },
    { x: cx + hx, y: cy + hy, z: cz + hz },
    { x: cx - hx, y: cy + hy, z: cz + hz },
  ];

  const triangles = [
    [0, 3, 2],
    [0, 2, 1],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [2, 3, 7],
    [2, 7, 6],
    [0, 4, 7],
    [0, 7, 3],
    [1, 2, 6],
    [1, 6, 5],
  ];
  const faces = triangles.map((indices) => ({ huong: 1, indices }));
  const mesh = { nodes, faces };
  validateMesh(mesh);
  return mesh;
}

export function assertTreeAttributes(tree) {
  if (!tree?.maCay || String(tree.maCay).length > 20) {
    throw new SsmValidationError("MaCay bắt buộc, tối đa 20 ký tự");
  }
  if (!tree.loaiCay || String(tree.loaiCay).length > 100) {
    throw new SsmValidationError("LoaiCay bắt buộc, tối đa 100 ký tự");
  }
  if (!tree.tinhTrang || String(tree.tinhTrang).length > 100) {
    throw new SsmValidationError("TinhTrang bắt buộc, tối đa 100 ký tự");
  }
  assertPositive("ChieuCao", tree.chieuCao);
  if (!Number.isFinite(tree.caoDayTan) || tree.caoDayTan < 0 || tree.caoDayTan >= tree.chieuCao) {
    throw new SsmValidationError("CaoDayTan phải >= 0 và < ChieuCao");
  }
  assertPositive("DuongKinhThan", tree.duongKinhThan);
  assertPositive("BanKinhTan", tree.banKinhTan);
  for (const key of ["x0", "y0", "z0"]) {
    if (!Number.isFinite(tree[key])) throw new SsmValidationError(`${key} không hữu hạn`);
  }
}

export function assertBuildingAttributes(building) {
  if (!building?.maCongTrinh || String(building.maCongTrinh).length > 20) {
    throw new SsmValidationError("MaCongTrinh bắt buộc, tối đa 20 ký tự");
  }
  if (!building.tenCongTrinh || String(building.tenCongTrinh).length > 150) {
    throw new SsmValidationError("TenCongTrinh bắt buộc, tối đa 150 ký tự");
  }
  if (!building.center || !building.size) {
    throw new SsmValidationError("Công trình cần tâm và kích thước hộp");
  }
}

/**
 * Thuộc tính cây → gốc (POINT/NODE) + các BODY THAN (nếu có) và TAN.
 */
export function treeAttributesToSsm(tree, options = {}) {
  assertTreeAttributes(tree);
  const bodies = [];
  const trunk = generateTrunk({
    x0: tree.x0,
    y0: tree.y0,
    z0: tree.z0,
    caoDayTan: tree.caoDayTan,
    duongKinhThan: tree.duongKinhThan,
    segments: options.trunkSegments ?? DEFAULT_TRUNK_SEGMENTS,
  });
  if (trunk) bodies.push({ bodyType: "THAN", mesh: trunk });
  const canopy = generateCanopy({
    x0: tree.x0,
    y0: tree.y0,
    z0: tree.z0,
    chieuCao: tree.chieuCao,
    caoDayTan: tree.caoDayTan,
    banKinhTan: tree.banKinhTan,
    stacks: options.canopyStacks ?? DEFAULT_CANOPY_STACKS,
    slices: options.canopySlices ?? DEFAULT_CANOPY_SLICES,
  });
  bodies.push({ bodyType: "TAN", mesh: canopy });
  return {
    root: { x: tree.x0, y: tree.y0, z: tree.z0 },
    bodies,
  };
}

/** Thuộc tính công trình → một BODY CONG_TRINH (hộp 12 FACE). */
export function buildingAttributesToSsm(building) {
  assertBuildingAttributes(building);
  return {
    bodyType: "CONG_TRINH",
    mesh: generateBox({ center: building.center, size: building.size }),
  };
}

/** Thể tích lăng trụ đều xấp xỉ thân cây (đáy đa giác đều). */
export function regularPrismVolume(radius, height, segments) {
  return segments * 0.5 * radius * radius * Math.sin((2 * Math.PI) / segments) * height;
}

export function ellipsoidVolume(a, b, c) {
  return (4 / 3) * Math.PI * a * b * c;
}
