import * as THREE from "three";

const TRUNK_COLOR = 0x6d4428;
const STATUS_COLOR = {
  "Sinh trưởng tốt": 0x2f8f46,
  "Cần cắt tỉa": 0xc4922a,
  "Sâu bệnh nhẹ": 0xc25b32,
  "Mới trồng": 0x2a8f86,
};
export function statusColor(tinhTrang) {
  return STATUS_COLOR[tinhTrang] ?? 0x3c8f55;
}

export function buildingColor() {
  return 0x8ea0b5;
}

function pushTriangle(positions, normals, a, b, c) {
  const ax = b[0] - a[0];
  const ay = b[1] - a[1];
  const az = b[2] - a[2];
  const bx = c[0] - a[0];
  const by = c[1] - a[1];
  const bz = c[2] - a[2];
  let nx = ay * bz - az * by;
  let ny = az * bx - ax * bz;
  let nz = ax * by - ay * bx;
  const length = Math.hypot(nx, ny, nz) || 1;
  nx /= length;
  ny /= length;
  nz /= length;
  positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
}

export function geometryFromBody(body) {
  const positions = [];
  const normals = [];
  for (const face of body.faces) {
    const points = face.idn.map((idn) => body.nodes[idn] ?? body.nodes[String(idn)]);
    if (points.some((point) => !point)) continue;
    if (face.huong === -1) {
      const swap = points[1];
      points[1] = points[2];
      points[2] = swap;
    }
    pushTriangle(positions, normals, points[0], points[1], points[2]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

function solidMaterial(color, { transparent = false, opacity = 1 } = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.72,
    metalness: 0.02,
    transparent,
    opacity,
    depthWrite: !transparent,
    side: transparent ? THREE.DoubleSide : THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
}

function wireMaterial() {
  return new THREE.MeshBasicMaterial({
    color: 0x102033,
    wireframe: true,
    transparent: true,
    opacity: 0.72,
  });
}

function addOverlay(group, body, color) {
  const geometry = geometryFromBody(body);
  const shell = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.8,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  shell.name = "ssm-shell";
  shell.visible = false;
  shell.raycast = () => {};
  shell.renderOrder = 2;
  group.add(shell);

  const wire = new THREE.Mesh(geometry, wireMaterial());
  wire.name = "ssm-wire";
  wire.visible = false;
  wire.raycast = () => {};
  wire.renderOrder = 3;
  group.add(wire);
}

function addBodyMesh(group, body, material, userData) {
  const geometry = geometryFromBody(body);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData = { ...userData, idb: body.idb, bodyType: body.bodyType, baseOpacity: material.opacity };
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  group.add(mesh);

  const wire = new THREE.Mesh(geometry, wireMaterial());
  wire.name = "ssm-wire";
  wire.visible = false;
  wire.raycast = () => {};
  wire.renderOrder = 2;
  group.add(wire);
  return mesh;
}

export function buildTreeGroup(tree, { solid = true } = {}) {
  const group = new THREE.Group();
  group.name = tree.maCay;
  group.userData = { id: tree.id, kind: "cay", focus: tree.focus, source: tree.source ?? "ssm" };
  const canopy = statusColor(tree.tinhTrang);
  for (const body of tree.bodies) {
    const color = body.bodyType === "THAN" ? TRUNK_COLOR : canopy;
    if (solid) {
      addBodyMesh(group, body, solidMaterial(color), {
        id: tree.id,
        kind: "cay",
        focus: tree.focus,
      });
    } else {
      addOverlay(group, body, color);
    }
  }
  return group;
}

export function buildBuildingGroup(building, { solid = true } = {}) {
  const group = new THREE.Group();
  group.name = building.maCongTrinh;
  group.userData = { id: building.id, kind: "congTrinh", focus: building.focus, source: building.source ?? "ssm" };
  const color = buildingColor();
  for (const body of building.bodies) {
    if (solid) {
      addBodyMesh(group, body, solidMaterial(color, { transparent: true, opacity: 0.42 }), {
        id: building.id,
        kind: "congTrinh",
        focus: building.focus,
      });
    } else {
      addOverlay(group, body, color);
    }
  }
  return group;
}

export function buildCoverageLayer(geometry, { color, opacity, z }) {
  if (!geometry || (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon")) return null;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const group = new THREE.Group();
  group.name = "vung-che-phu";
  for (const rings of polygons) {
    if (!rings?.[0] || rings[0].length < 4) continue;
    const shape = new THREE.Shape(ringToVectors(rings[0]));
    for (const hole of rings.slice(1)) {
      shape.holes.push(new THREE.Path(ringToVectors(hole)));
    }
    const geometry = dropHairlineTriangles(new THREE.ShapeGeometry(shape));
    if (!geometry) continue;
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        depthTest: false,
        side: THREE.DoubleSide,
      }),
    );
    mesh.position.z = z;
    mesh.renderOrder = 20;
    mesh.raycast = () => {};
    group.add(mesh);
  }
  return group.children.length ? group : null;
}

function dropHairlineTriangles(geometry) {
  const position = geometry.getAttribute("position");
  const index = geometry.getIndex();
  const count = index ? index.count : position.count;
  const vertex = (slot) => (index ? index.getX(slot) : slot);
  const dst = [];
  for (let i = 0; i + 2 < count; i += 3) {
    const ia = vertex(i);
    const ib = vertex(i + 1);
    const ic = vertex(i + 2);
    const ax = position.getX(ia);
    const ay = position.getY(ia);
    const bx = position.getX(ib);
    const by = position.getY(ib);
    const cx = position.getX(ic);
    const cy = position.getY(ic);
    if (![ax, ay, bx, by, cx, cy].every(Number.isFinite)) continue;
    const longest = Math.max(Math.hypot(bx - ax, by - ay), Math.hypot(cx - bx, cy - by), Math.hypot(ax - cx, ay - cy));
    const area = Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) * 0.5;
    const thickness = longest > 0 ? (2 * area) / longest : 0;
    if (longest > 2 && thickness < 0.45) continue;
    dst.push(ax, ay, position.getZ(ia), bx, by, position.getZ(ib), cx, cy, position.getZ(ic));
  }
  geometry.dispose();
  if (dst.length < 9) return null;
  const next = new THREE.BufferGeometry();
  next.setAttribute("position", new THREE.Float32BufferAttribute(dst, 3));
  return next;
}

function ringToVectors(ring) {
  const points = ring.map(([x, y]) => new THREE.Vector2(x, y));
  const first = points[0];
  const last = points[points.length - 1];
  if (first && last && first.x === last.x && first.y === last.y) points.pop();
  return points;
}

export function buildBoundary(ring) {
  const points = ring.slice();
  const first = points[0];
  const last = points[points.length - 1];
  if (first && last && first[0] === last[0] && first[1] === last[1]) points.pop();

  const group = new THREE.Group();
  group.name = "ranh-gioi";
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const fill = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshBasicMaterial({
      color: 0x128a86,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  fill.position.z = 0.5;
  fill.raycast = () => {};
  group.add(fill);

  const ribbon = ribbonGeometry(points, 0.45, 1.2);
  const band = new THREE.Mesh(
    ribbon,
    new THREE.MeshBasicMaterial({
      color: 0x0b6e6a,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      opacity: 0.92,
    }),
  );
  band.renderOrder = 4;
  band.raycast = () => {};
  group.add(band);
  return group;
}

function ribbonGeometry(points, width, z) {
  const positions = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy) || 1;
    const ox = (-dy / length) * (width / 2);
    const oy = (dx / length) * (width / 2);
    const leftA = [a[0] - ox, a[1] - oy];
    const rightA = [a[0] + ox, a[1] + oy];
    const rightB = [b[0] + ox, b[1] + oy];
    const leftB = [b[0] - ox, b[1] - oy];
    positions.push(
      leftA[0], leftA[1], z, rightB[0], rightB[1], z, rightA[0], rightA[1], z,
      leftA[0], leftA[1], z, leftB[0], leftB[1], z, rightB[0], rightB[1], z,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}

export { STATUS_COLOR, TRUNK_COLOR };
