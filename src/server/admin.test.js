import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../db/migrate.js";
import { insertCayXanh, runInTransaction, updateCongTrinh } from "../db/repository.js";
import { createBuilding, createTree, editBuilding, editTree, removeBuilding, removeTree } from "./admin.js";
import { startServer } from "./index.js";

function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  return db;
}

function counts(db) {
  return Object.fromEntries(
    ["NODE", "FACE", "FACE_NODE", "BODY", "CAY_XANH", "CONG_TRINH"].map((table) => [
      table,
      db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n,
    ]),
  );
}

const tree = {
  maCay: "CX-NEW",
  loaiCay: "Phượng",
  tinhTrang: "Mới trồng",
  chieuCao: 8,
  caoDayTan: 2,
  duongKinhThan: 0.4,
  banKinhTan: 3,
  x0: 12,
  y0: 8,
  z0: 0,
};

const building = {
  maCongTrinh: "CT-X",
  tenCongTrinh: "Nhà kiểm thử",
  center: { x: 4, y: 5, z: 3 },
  size: { dai: 6, rong: 4, cao: 6 },
};

test("giao dịch thêm cây cuộn lại toàn bộ khi lỗi giữa chừng", () => {
  const db = freshDb();
  const before = counts(db);
  assert.throws(() =>
    runInTransaction(db, () => {
      insertCayXanh(db, tree);
      throw new Error("hỏng sau khi ghi");
    }),
  );
  assert.deepEqual(counts(db), before);
});

test("thêm, sửa loài, sửa kích thước và xóa cây trong một giao dịch", () => {
  const db = freshDb();
  const created = createTree(db, tree);
  assert.deepEqual(
    created.bodies.map((body) => body.bodyType).sort(),
    ["TAN", "THAN"],
  );
  assert.throws(() => createTree(db, tree), /MaCay đã tồn tại/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM CAY_XANH").get().n, 1);

  const kept = editTree(db, tree.maCay, { ...tree, loaiCay: "Phượng vĩ" });
  assert.equal(kept.rebuilt, false);
  assert.equal(db.prepare("SELECT LoaiCay AS loai FROM CAY_XANH").get().loai, "Phượng vĩ");
  assert.equal(db.prepare("SELECT IDB AS idb FROM BODY WHERE BODYTYPE = 'TAN'").get().idb, created.bodies.find((body) => body.bodyType === "TAN").idb);

  editTree(db, tree.maCay, { ...tree, loaiCay: "Phượng vĩ", chieuCao: 9, caoDayTan: 0 });
  const types = db
    .prepare("SELECT BODYTYPE AS bodyType FROM BODY WHERE MaCay = ? ORDER BY BODYTYPE")
    .all(tree.maCay)
    .map((row) => row.bodyType);
  assert.deepEqual(types, ["TAN"]);

  const other = createTree(db, { ...tree, maCay: "CX-KEEP", x0: 40 });
  removeTree(db, tree.maCay);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM CAY_XANH WHERE MaCay = ?").get(tree.maCay).n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM BODY WHERE MaCay = ?").get(tree.maCay).n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM CAY_XANH WHERE MaCay = ?").get(other.maCay).n, 1);
  const orphans = db
    .prepare(
      `SELECT COUNT(*) AS n FROM NODE
       WHERE IDN NOT IN (SELECT IDN FROM FACE_NODE)
         AND IDN NOT IN (SELECT IDNGoc FROM CAY_XANH)`,
    )
    .get().n;
  assert.equal(orphans, 0);
  assert.throws(() => createTree(db, { ...tree, chieuCao: 1, caoDayTan: 1 }), /CaoDayTan/);
});

test("thêm, sửa hộp và xóa công trình đồng bộ BODY", () => {
  const db = freshDb();
  const created = createBuilding(db, building);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM FACE WHERE IDB = ?").get(created.idb).n, 12);

  const renamed = editBuilding(db, building.maCongTrinh, { ...building, tenCongTrinh: "Nhà mới" });
  assert.equal(renamed.rebuilt, false);
  assert.equal(db.prepare("SELECT IDB AS idb FROM BODY").get().idb, created.idb);
  assert.throws(() =>
    updateCongTrinh(db, { ...building, tenCongTrinh: "Nhà mới", size: { dai: -5, rong: 4, cao: 6 } }),
  );
  assert.equal(db.prepare("SELECT TenCongTrinh AS ten FROM CONG_TRINH").get().ten, "Nhà mới");
  assert.equal(db.prepare("SELECT IDB AS idb FROM BODY").get().idb, created.idb);

  const before = counts(db);
  assert.throws(() => editBuilding(db, building.maCongTrinh, { ...building, size: { dai: 0, rong: 4, cao: 6 } }));
  assert.deepEqual(counts(db), before);

  editBuilding(db, building.maCongTrinh, { ...building, tenCongTrinh: "Nhà mới", size: { dai: 8, rong: 4, cao: 6 } });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM FACE f JOIN BODY b ON b.IDB = f.IDB WHERE b.MaCongTrinh = ?").get(building.maCongTrinh).n, 12);
  removeBuilding(db, building.maCongTrinh);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM CONG_TRINH").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM BODY").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM NODE").get().n, 0);
});

test("API ghi bị chặn khi chưa đăng nhập và mở sau khi đăng nhập", async () => {
  const db = freshDb();
  const server = startServer(db);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  try {
    const denied = await fetch(`${base}/api/admin/trees`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(tree),
    });
    assert.equal(denied.status, 401);

    const scene = await fetch(`${base}/api/scene`);
    assert.equal(scene.status, 200);

    const bad = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "sai" }),
    });
    assert.equal(bad.status, 401);

    const login = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123" }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie");
    assert.match(cookie, /ie402_session=/);

    const created = await fetch(`${base}/api/admin/trees`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie.split(";")[0] },
      body: JSON.stringify(tree),
    });
    assert.equal(created.status, 201);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM CAY_XANH").get().n, 1);

    const logout = await fetch(`${base}/api/auth/logout`, { method: "POST" });
    assert.equal(logout.status, 200);
    const after = await fetch(`${base}/api/admin/trees/${tree.maCay}`, {
      method: "DELETE",
      headers: { Cookie: logout.headers.get("set-cookie").split(";")[0] },
    });
    assert.equal(after.status, 401);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM CAY_XANH").get().n, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
