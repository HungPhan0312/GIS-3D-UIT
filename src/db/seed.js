/**
 * Nạp cây, Tòa B, Tòa C và topo SSM vào 6 bảng.
 * Ranh giới đa giác không nằm trong 6 bảng (không phải BODY);
 * nó được giữ ở src/data/seed-data.js để bước phân tích che phủ dùng sau.
 */

import { ringArea } from "../geometry/polygon2d.js";
import { capChongLap, capGiaoCongTrinh, cayXanh, NGUON_CAY } from "../data/map-cay.js";
import { congTrinh, studyArea } from "../data/seed-data.js";
import { dbPath, isMainModule, openDatabase } from "./connection.js";
import { insertCayXanh, insertCongTrinh } from "./repository.js";

function clearRows(db) {
  db.exec("DELETE FROM FACE_NODE");
  db.exec("DELETE FROM FACE");
  db.exec("DELETE FROM BODY");
  db.exec("DELETE FROM CAY_XANH");
  db.exec("DELETE FROM CONG_TRINH");
  db.exec("DELETE FROM NODE");
  const seq = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'").get();
  if (seq) db.exec("DELETE FROM sqlite_sequence");
}

export function seedDatabase(db) {
  const table = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'NODE'")
    .get();
  if (!table) {
    throw new Error("Chưa có lược đồ. Hãy chạy npm run db:migrate trước.");
  }

  db.exec("BEGIN");
  try {
    clearRows(db);
    for (const building of congTrinh) insertCongTrinh(db, building);
    for (const tree of cayXanh) insertCayXanh(db, tree);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return summarize(db);
}

function summarize(db) {
  const count = (sql) => db.prepare(sql).get().n;
  return {
    nguon: NGUON_CAY,
    node: count("SELECT COUNT(*) AS n FROM NODE"),
    face: count("SELECT COUNT(*) AS n FROM FACE"),
    faceNode: count("SELECT COUNT(*) AS n FROM FACE_NODE"),
    body: count("SELECT COUNT(*) AS n FROM BODY"),
    than: count("SELECT COUNT(*) AS n FROM BODY WHERE BODYTYPE = 'THAN'"),
    tan: count("SELECT COUNT(*) AS n FROM BODY WHERE BODYTYPE = 'TAN'"),
    congTrinh: count("SELECT COUNT(*) AS n FROM BODY WHERE BODYTYPE = 'CONG_TRINH'"),
    cay: count("SELECT COUNT(*) AS n FROM CAY_XANH"),
    ranhGioiDinh: studyArea.ring.length - 1,
    dienTichRanhGioi: ringArea(studyArea.ring),
  };
}

function printSummary(summary) {
  console.log("Seed OK — cây, Tòa B, Tòa C và ranh giới đo từ map.glb.");
  console.log(`Nguồn: ${summary.nguon}`);
  console.log(
    `NODE=${summary.node}  FACE=${summary.face}  FACE_NODE=${summary.faceNode}  BODY=${summary.body}`,
  );
  console.log(`CAY_XANH=${summary.cay}  THAN=${summary.than}  TAN=${summary.tan}  CONG_TRINH=${summary.congTrinh}`);
  console.log(
    `Ranh giới ${studyArea.ten}: ${summary.ranhGioiDinh} đỉnh, diện tích ${summary.dienTichRanhGioi.toFixed(1)} m2`,
  );
  const overlaps = capChongLap.map((pair) => pair.join("–")).join(", ") || "không";
  const hits = capGiaoCongTrinh.map((pair) => `${pair.maCay}∩${pair.maCongTrinh}`).join(", ") || "không";
  console.log(`Chồng hình chiếu tán: ${overlaps}`);
  console.log(`Tán giao dấu chân công trình: ${hits}`);
}

if (isMainModule(import.meta.url)) {
  const db = openDatabase();
  try {
    const summary = seedDatabase(db);
    console.log("CSDL:", dbPath);
    printSummary(summary);
  } finally {
    db.close();
  }
}
