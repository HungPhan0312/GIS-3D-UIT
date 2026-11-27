import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { generateBox } from "../geometry/generator.js";
import { migrate } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { coverageFromDatabase } from "./coverage.js";
import {
  analyzeIntersections,
  intersectionsFromDatabase,
  pointInPolyhedron,
  triangleRelation,
} from "./intersect3d.js";

function box(center, size) {
  return generateBox({ center, size });
}

function pair(canopy, building) {
  return analyzeIntersections({
    canopies: [{ maCay: "CX", mesh: canopy }],
    buildings: [{ maCongTrinh: "CT", tenCongTrinh: "Khối", mesh: building }],
  });
}

test("tam giác xuyên mặt là giao thể tích, cạnh chung là tiếp xúc", () => {
  assert.equal(
    triangleRelation(
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 0.2, y: 0.2, z: -1 },
      { x: 0.2, y: 0.2, z: 1 },
      { x: 0.5, y: 0.2, z: 0.5 },
    ),
    "penetrate",
  );
  assert.equal(
    triangleRelation(
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 0.5, y: 0, z: 1 },
    ),
    "contact",
  );
  assert.equal(
    triangleRelation(
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 3, y: 0, z: 0 },
      { x: 4, y: 0, z: 0 },
      { x: 3, y: 1, z: 0 },
    ),
    "none",
  );
});

test("điểm trong lòng hộp, không tính điểm trên biên", () => {
  const mesh = box({ x: 0, y: 0, z: 0 }, { dai: 2, rong: 2, cao: 2 });
  assert.equal(pointInPolyhedron(mesh, { x: 0, y: 0, z: 0 }), true);
  assert.equal(pointInPolyhedron(mesh, { x: 3, y: 0, z: 0 }), false);
  assert.equal(pointInPolyhedron(mesh, { x: 1, y: 1, z: 1 }), false);
});

test("phân loại tiếp xúc biên, giao thể tích và khối nằm trong khối", () => {
  const unit = { dai: 1, rong: 1, cao: 1 };
  const base = box({ x: 0, y: 0, z: 0.5 }, unit);

  const separate = pair(base, box({ x: 3, y: 0, z: 0.5 }, unit));
  assert.equal(separate.cap.length, 0);
  assert.equal(separate.soCapLocTho, 0);
  assert.equal(separate.soCapXet, 1);

  const touch = pair(base, box({ x: 1, y: 0, z: 0.5 }, unit));
  assert.equal(touch.cap.length, 1);
  assert.equal(touch.cap[0].loai, "tiepXucBien");
  assert.equal(touch.cap[0].nhan, "Tiếp xúc biên");

  const edge = pair(base, box({ x: 1, y: 1, z: 0.5 }, unit));
  assert.equal(edge.cap[0].loai, "tiepXucBien");

  const volume = pair(base, box({ x: 0.5, y: 0, z: 0.5 }, unit));
  assert.equal(volume.cap[0].loai, "giaoTheTich");
  assert.equal(volume.cap[0].nhan, "Giao nhau có phần thể tích chung");

  const inside = pair(
    box({ x: 0, y: 0, z: 0 }, { dai: 1, rong: 1, cao: 1 }),
    box({ x: 0, y: 0, z: 0 }, { dai: 6, rong: 6, cao: 6 }),
  );
  assert.equal(inside.cap[0].loai, "giaoTheTich");
  assert.equal(inside.loi.length, 0);
});

test("khối không khép kín bị báo lỗi và không đưa vào cặp giao", () => {
  const open = {
    nodes: [
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
    ],
    faces: [{ huong: 1, indices: [0, 1, 2] }],
  };
  const result = pair(open, box({ x: 0, y: 0, z: 0 }, { dai: 2, rong: 2, cao: 2 }));
  assert.equal(result.cap.length, 0);
  assert.equal(result.soCapXet, 0);
  assert.equal(result.loi.length, 1);
  assert.match(result.loi[0].message, /FACE|BODY|khép/);
});

test("đọc SSM thật: chỉ đọc, ranh giới mới và không báo lỗi khối", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  seedDatabase(db);

  const fingerprint = () => ({
    counts: Object.fromEntries(
      ["NODE", "FACE", "FACE_NODE", "BODY", "CAY_XANH", "CONG_TRINH"].map((table) => [
        table,
        db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n,
      ]),
    ),
    node: db.prepare("SELECT SUM(X) AS x, SUM(Y) AS y, SUM(Z) AS z FROM NODE").get(),
    face: db.prepare("SELECT SUM(Huong) AS h FROM FACE").get(),
  });

  const before = fingerprint();
  const coverage = coverageFromDatabase(db);
  const hits = intersectionsFromDatabase(db);
  const after = fingerprint();
  assert.deepEqual(after, before);

  assert.ok(coverage.dienTichKhuVuc > 1000 && coverage.dienTichKhuVuc < 1800);
  assert.ok(coverage.dienTichChePhu > 50);
  assert.ok(coverage.dienTichChePhu < coverage.dienTichKhuVuc);
  assert.ok(coverage.dienTichChongLap > 0);
  assert.ok(Math.abs(coverage.tyLeChePhu - (coverage.dienTichChePhu / coverage.dienTichKhuVuc) * 100) < 1e-6);
  assert.ok(coverage.chePhu);
  assert.ok(coverage.chongLap);

  assert.equal(hits.loi.length, 0);
  assert.ok(hits.soCapLocTho <= hits.soCapXet);
  const key = (row) => `${row.maCay}|${row.maCongTrinh}`;
  const found = new Map(hits.cap.map((row) => [key(row), row.loai]));
  const trees = db
    .prepare(
      `SELECT c.MaCay AS maCay, n.X AS x, n.Y AS y
       FROM CAY_XANH c JOIN NODE n ON n.IDN = c.IDNGoc`,
    )
    .all();
  const palm = trees.find((tree) => Math.hypot(tree.x - 76.33, tree.y - 44.84) < 2);
  assert.ok(palm);
  assert.equal(
    trees.some((tree) => Math.hypot(tree.x + 8.91, tree.y - 23.61) < 2 || Math.hypot(tree.x - 13.87, tree.y - 44.52) < 2),
    false,
  );
  assert.equal(found.has(`${palm.maCay}|CT-B1`), false);
  assert.equal(found.has("CX006|CT-B1"), false);
  assert.equal(found.has("CX006|CT-C1"), false);
  assert.equal(found.has("CX006|CT-B2"), false);
  for (const row of hits.cap) {
    assert.ok(row.maCongTrinh === "CT001" || row.maCongTrinh === "CT002");
  }
  for (const row of hits.cap) {
    assert.ok(row.loai === "giaoTheTich" || row.loai === "tiepXucBien");
    assert.equal(row.focus.length, 3);
    assert.ok(row.focus.every(Number.isFinite));
  }
});
