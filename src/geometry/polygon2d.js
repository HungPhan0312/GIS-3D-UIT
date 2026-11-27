/**
 * Đa giác phẳng trên mặt Oxy (đơn vị mét).
 * Ring có thể khép (đỉnh đầu lặp lại ở cuối) hoặc để hở.
 */

function isClosed(ring) {
  if (ring.length < 2) return false;
  const a = ring[0];
  const b = ring[ring.length - 1];
  return a.x === b.x && a.y === b.y;
}

export function openRing(ring) {
  return isClosed(ring) ? ring.slice(0, -1) : ring.slice();
}

/** Diện tích có dấu. Dương nếu đỉnh đi ngược chiều kim đồng hồ (nhìn từ +Z). */
export function ringArea(ring) {
  const pts = openRing(ring);
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

function distancePointToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** 0 nếu điểm nằm trong ring, ngược lại khoảng cách mét tới cạnh gần nhất. */
export function distanceToRing(x, y, ring) {
  if (pointInRing(x, y, ring)) return 0;
  const pts = openRing(ring);
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    best = Math.min(best, distancePointToSegment(x, y, a.x, a.y, b.x, b.y));
  }
  return best;
}

/** Ray casting. Điểm nằm trên biên có thể trả về true hoặc false. */
export function pointInRing(x, y, ring) {
  const pts = openRing(ring);
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const cross = (yi > y) !== (yj > y);
    if (cross) {
      const xHit = ((xj - xi) * (y - yi)) / (yj - yi) + xi;
      if (x < xHit) inside = !inside;
    }
  }
  return inside;
}
