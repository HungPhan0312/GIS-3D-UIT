/**
 * Cầu nối bảng SSM → Three.js BufferGeometry.
 */

import { ssmRecordsToBufferGeometry } from "../geometry/buffer-geometry.js";
import { readBodyRecords } from "./read-ssm.js";

export function loadBodyBufferGeometry(db, idb) {
  const records = readBodyRecords(db, idb);
  if (!records) return null;
  const geometry = ssmRecordsToBufferGeometry(records.faces, records.faceNodes, records.nodes);
  geometry.userData = { ...records.body };
  return geometry;
}

export function loadAllBufferGeometries(db) {
  const rows = db.prepare("SELECT IDB AS idb FROM BODY ORDER BY IDB").all();
  return rows.map((row) => loadBodyBufferGeometry(db, row.idb));
}
