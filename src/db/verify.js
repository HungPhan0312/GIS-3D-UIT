import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  capChongLap,
  capGiaoCongTrinh,
  capGiaoEllipsoid,
  cayKhongThan,
  cayXanh,
} from "../data/map-cay.js";
import { congTrinh, studyArea } from "../data/seed-data.js";
import { treeAttributesToSsm } from "../geometry/generator.js";
import { pointInRing, ringArea } from "../geometry/polygon2d.js";
import { canopyOf, ellipsoidsIntersect, horizontalCanopyOverlap } from "../geometry/relations.js";
import { canopyTouchesFootprint } from "../scene/map-buildings.js";
import { signedVolume } from "../geometry/validate.js";
import { treeInStudyArea } from "../scene/map-trees.js";
import { loadBodyBufferGeometry } from "./load-geometry.js";
import { migrate } from "./migrate.js";
import { deleteCayXanh, readBodyMesh, updateCayXanh } from "./repository.js";
import { seedDatabase } from "./seed.js";

function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  return db;
}

test("migration tạo đúng 6 bảng và chạy lại được", () => {
  const db = freshDb();
  migrate(db);
  const fk = db.prepare("PRAGMA foreign_keys").get();
  assert.equal(fk.foreign_keys, 1);
  const names = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((row) => row.name);
  assert.deepEqual(names, ["BODY", "CAY_XANH", "CONG_TRINH", "FACE", "FACE_NODE", "NODE"]);

  const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name);
  assert.deepEqual(columns("NODE"), ["IDN", "X", "Y", "Z"]);
  assert.deepEqual(columns("BODY"), ["IDB", "BODYTYPE", "MaCay", "MaCongTrinh"]);
  assert.deepEqual(columns("FACE"), ["IDF", "Huong", "IDB"]);
  assert.deepEqual(columns("FACE_NODE"), ["IDF", "IDN", "ThuTu"]);
  assert.deepEqual(columns("CAY_XANH"), [
    "MaCay",
    "LoaiCay",
    "ChieuCao",
    "CaoDayTan",
    "DuongKinhThan",
    "BanKinhTan",
    "TinhTrang",
    "IDNGoc",
  ]);
  assert.deepEqual(columns("CONG_TRINH"), ["MaCongTrinh", "TenCongTrinh"]);
  db.close();
});

test("seed mô phỏng thỏa SSM, ranh giới và các tình huống kiểm thử", () => {
  const db = freshDb();
  const summary = seedDatabase(db);

  assert.equal(summary.nguon, "MAP_GLB");
  assert.equal(summary.cay, cayXanh.length);
  assert.ok(summary.cay >= 10);
  assert.equal(summary.congTrinh, 2);
  assert.equal(summary.tan, cayXanh.length);
  assert.equal(summary.than, cayXanh.length - cayKhongThan.length);
  assert.equal(summary.faceNode, summary.face * 3);
  assert.ok(summary.dienTichRanhGioi > 1000 && summary.dienTichRanhGioi < 1800);
  assert.ok(ringArea(studyArea.ring) > 0);
  assert.deepEqual(
    congTrinh.map((building) => building.maCongTrinh),
    ["CT001", "CT002"],
  );

  for (const tree of cayXanh) {
    assert.equal(tree.nguon, "MAP_GLB");
    assert.equal(pointInRing(tree.x0, tree.y0, studyArea.ring), true, `${tree.maCay} nằm ngoài ranh giới`);
    assert.ok(treeInStudyArea(tree.x0, tree.y0), `${tree.maCay} không thuộc khu giữa tòa B và tòa C`);
    const than = db.prepare("SELECT COUNT(*) AS n FROM BODY WHERE MaCay = ? AND BODYTYPE = 'THAN'").get(tree.maCay).n;
    const tan = db.prepare("SELECT COUNT(*) AS n FROM BODY WHERE MaCay = ? AND BODYTYPE = 'TAN'").get(tree.maCay).n;
    assert.equal(tan, 1);
    assert.equal(than, tree.caoDayTan === 0 ? 0 : 1);
  }

  for (const building of congTrinh) {
    assert.equal(building.nguon, "MAP_GLB");
    assert.ok(building.mesh.faces.length >= 4);
    for (const tree of cayXanh) {
      assert.equal(
        pointInRing(tree.x0, tree.y0, building.ring),
        false,
        `${tree.maCay} nằm trong khối ${building.maCongTrinh}`,
      );
    }
    const faces = db
      .prepare(
        `SELECT COUNT(*) AS n FROM FACE f
         JOIN BODY b ON b.IDB = f.IDB
         WHERE b.MaCongTrinh = ?`,
      )
      .get(building.maCongTrinh).n;
    assert.equal(faces, building.mesh.faces.length);
  }

  const badFaces = db
    .prepare("SELECT IDF AS idf, COUNT(*) AS n FROM FACE_NODE GROUP BY IDF HAVING COUNT(*) <> 3")
    .all();
  assert.equal(badFaces.length, 0);

  for (const maCay of cayKhongThan) {
    const root = db.prepare("SELECT IDNGoc AS idnGoc FROM CAY_XANH WHERE MaCay = ?").get(maCay);
    const usedByCanopy = db
      .prepare(
        `SELECT COUNT(*) AS n
         FROM FACE_NODE fn
         JOIN FACE f ON f.IDF = fn.IDF
         JOIN BODY b ON b.IDB = f.IDB
         WHERE b.MaCay = ? AND b.BODYTYPE = 'TAN' AND fn.IDN = ?`,
      )
      .get(maCay, root.idnGoc).n;
    assert.ok(usedByCanopy >= 3);
  }

  const byMa = new Map(cayXanh.map((tree) => [tree.maCay, tree]));
  const overlapKey = (a, b) => [a, b].sort().join("|");
  const expectedOverlaps = new Set(capChongLap.map(([a, b]) => overlapKey(a, b)));
  const expectedSolid = new Set(capGiaoEllipsoid.map(([a, b]) => overlapKey(a, b)));
  const foundOverlaps = new Set();
  const foundSolid = new Set();
  for (let i = 0; i < cayXanh.length; i++) {
    for (let j = i + 1; j < cayXanh.length; j++) {
      const a = cayXanh[i];
      const b = cayXanh[j];
      if (!horizontalCanopyOverlap(a, b)) continue;
      const key = overlapKey(a.maCay, b.maCay);
      foundOverlaps.add(key);
      if (ellipsoidsIntersect(canopyOf(a), canopyOf(b))) foundSolid.add(key);
    }
  }
  assert.deepEqual(foundOverlaps, expectedOverlaps);
  assert.deepEqual(foundSolid, expectedSolid);

  for (const pair of capGiaoCongTrinh) {
    const tree = byMa.get(pair.maCay);
    const building = congTrinh.find((item) => item.maCongTrinh === pair.maCongTrinh);
    assert.equal(canopyTouchesFootprint(tree, building), true, `${pair.maCay} ∩ ${pair.maCongTrinh}`);
  }
  for (const tree of cayXanh) {
    for (const building of congTrinh) {
      const expected = capGiaoCongTrinh.some(
        (pair) => pair.maCay === tree.maCay && pair.maCongTrinh === building.maCongTrinh,
      );
      assert.equal(
        canopyTouchesFootprint(tree, building),
        expected,
        `${tree.maCay} ${expected ? "phải" : "không"} giao ${building.maCongTrinh}`,
      );
    }
  }

  const sample = cayXanh.find((tree) => tree.maCay === "CX008");
  const generated = treeAttributesToSsm(sample);
  for (const body of generated.bodies) {
    const row = db
      .prepare("SELECT IDB AS idb FROM BODY WHERE MaCay = ? AND BODYTYPE = ?")
      .get(sample.maCay, body.bodyType);
    const stored = readBodyMesh(db, row.idb);
    assert.ok(Math.abs(signedVolume(stored) - signedVolume(body.mesh)) < 1e-6);

    const geometry = loadBodyBufferGeometry(db, row.idb);
    assert.equal(geometry.getAttribute("position").count, stored.faces.length * 3);
    assert.equal(geometry.userData.maCay, sample.maCay);
    assert.equal(geometry.userData.bodyType, body.bodyType);
    const normal = geometry.getAttribute("normal");
    const position = geometry.getAttribute("position");
    assert.ok(Math.abs(Math.hypot(normal.getX(0), normal.getY(0), normal.getZ(0)) - 1) < 1e-5);
    assert.ok(Number.isFinite(position.getX(0)));
  }

  db.close();
});

test("sửa và xóa cây viết lại topo SSM", () => {
  const db = freshDb();
  seedDatabase(db);
  const sample = cayXanh.find((tree) => tree.maCay === "CX008");
  const nextHeight = sample.chieuCao + 1;
  updateCayXanh(db, { ...sample, chieuCao: nextHeight });
  const stored = db.prepare("SELECT ChieuCao AS chieuCao FROM CAY_XANH WHERE MaCay = 'CX008'").get();
  assert.equal(stored.chieuCao, nextHeight);
  const bodies = db.prepare("SELECT COUNT(*) AS n FROM BODY WHERE MaCay = 'CX008'").get().n;
  assert.equal(bodies, sample.caoDayTan === 0 ? 1 : 2);
  assert.equal(deleteCayXanh(db, "CX008"), true);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM CAY_XANH WHERE MaCay = 'CX008'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM BODY WHERE MaCay = 'CX008'").get().n, 0);
  db.close();
});

test("ràng buộc SQL từ chối BODY mồ côi, trùng loại và kích thước cây sai", () => {
  const db = freshDb();
  seedDatabase(db);

  assert.throws(() => {
    db.prepare("INSERT INTO BODY (BODYTYPE, MaCay, MaCongTrinh) VALUES ('TAN', 'CX001', NULL)").run();
  });
  assert.throws(() => {
    db.prepare("INSERT INTO BODY (BODYTYPE, MaCay, MaCongTrinh) VALUES ('THAN', NULL, NULL)").run();
  });
  assert.throws(() => {
    db.prepare("INSERT INTO BODY (BODYTYPE, MaCay, MaCongTrinh) VALUES ('TAN', 'CX008', 'CT-B1')").run();
  });
  assert.throws(() => {
    db.prepare("INSERT INTO BODY (BODYTYPE, MaCay, MaCongTrinh) VALUES ('CONG_TRINH', NULL, 'CT-B1')").run();
  });
  assert.throws(() => {
    db.prepare("UPDATE CAY_XANH SET CaoDayTan = ChieuCao WHERE MaCay = 'CX008'").run();
  });
  assert.throws(() => {
    db.prepare("UPDATE CAY_XANH SET BanKinhTan = 0 WHERE MaCay = 'CX008'").run();
  });
  assert.throws(() => {
    db.prepare("UPDATE CAY_XANH SET ChieuCao = -1 WHERE MaCay = 'CX008'").run();
  });

  const idb = db.prepare("SELECT IDB AS idb FROM BODY LIMIT 1").get().idb;
  assert.throws(() => {
    db.prepare("INSERT INTO FACE (Huong, IDB) VALUES (0, ?)").run(idb);
  });
  const legal = db.prepare("INSERT INTO FACE (Huong, IDB) VALUES (-1, ?)").run(idb);
  const idf = Number(legal.lastInsertRowid);
  const idn = db.prepare("INSERT INTO NODE (X, Y, Z) VALUES (0, 0, 0)").run();
  assert.throws(() => {
    db.prepare("INSERT INTO FACE_NODE (IDF, IDN, ThuTu) VALUES (?, ?, 4)").run(idf, Number(idn.lastInsertRowid));
  });

  db.close();
});
