/**
 * Quan hệ không gian giữa tán ellipsoid và giữa tán với hộp công trình.
 * Dùng chung cho seed (cặp kiểm thử) và verify.
 */

export function canopyOf(tree) {
  const c = (tree.chieuCao - tree.caoDayTan) / 2;
  return {
    center: { x: tree.x0, y: tree.y0, z: tree.z0 + tree.caoDayTan + c },
    radii: { a: tree.banKinhTan, b: tree.banKinhTan, c },
  };
}

export function pointInEllipsoid(point, ellipsoid) {
  const dx = (point.x - ellipsoid.center.x) / ellipsoid.radii.a;
  const dy = (point.y - ellipsoid.center.y) / ellipsoid.radii.b;
  const dz = (point.z - ellipsoid.center.z) / ellipsoid.radii.c;
  return dx * dx + dy * dy + dz * dz <= 1 + 1e-9;
}

export function ellipsoidHitsBox(ellipsoid, building) {
  const min = {
    x: building.center.x - building.size.dai / 2,
    y: building.center.y - building.size.rong / 2,
    z: building.center.z - building.size.cao / 2,
  };
  const max = {
    x: building.center.x + building.size.dai / 2,
    y: building.center.y + building.size.rong / 2,
    z: building.center.z + building.size.cao / 2,
  };
  const radii = { x: ellipsoid.radii.a, y: ellipsoid.radii.b, z: ellipsoid.radii.c };
  let distance2 = 0;
  for (const axis of ["x", "y", "z"]) {
    const value = ellipsoid.center[axis];
    const unit = radii[axis];
    if (value < min[axis]) distance2 += ((min[axis] - value) / unit) ** 2;
    else if (value > max[axis]) distance2 += ((value - max[axis]) / unit) ** 2;
  }
  return distance2 <= 1;
}

export function ellipsoidsIntersect(first, second) {
  const min = {
    x: Math.max(first.center.x - first.radii.a, second.center.x - second.radii.a),
    y: Math.max(first.center.y - first.radii.b, second.center.y - second.radii.b),
    z: Math.max(first.center.z - first.radii.c, second.center.z - second.radii.c),
  };
  const max = {
    x: Math.min(first.center.x + first.radii.a, second.center.x + second.radii.a),
    y: Math.min(first.center.y + first.radii.b, second.center.y + second.radii.b),
    z: Math.min(first.center.z + first.radii.c, second.center.z + second.radii.c),
  };
  if (min.x > max.x || min.y > max.y || min.z > max.z) return false;
  const step = 0.35;
  for (let x = min.x; x <= max.x + 1e-9; x += step) {
    for (let y = min.y; y <= max.y + 1e-9; y += step) {
      for (let z = min.z; z <= max.z + 1e-9; z += step) {
        const point = { x, y, z };
        if (pointInEllipsoid(point, first) && pointInEllipsoid(point, second)) return true;
      }
    }
  }
  return false;
}

/** Hình chiếu ngang hai tán đè lên nhau. */
export function horizontalCanopyOverlap(a, b) {
  const distance = Math.hypot(a.x0 - b.x0, a.y0 - b.y0);
  return distance < a.banKinhTan + b.banKinhTan - 1e-6;
}
