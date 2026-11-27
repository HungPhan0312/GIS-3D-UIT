/**
 * Ghi topo SSM vào 6 bảng trong một giao dịch của người gọi.
 * Hàm insert tự kiểm tra mesh trong bộ nhớ, ghi NODE/BODY/FACE/FACE_NODE,
 * rồi đọc lại và kiểm tra biên khép kín + pháp tuyến ra ngoài.
 */

import { buildingAttributesToSsm, treeAttributesToSsm } from "../geometry/generator.js";
import { SsmValidationError, validateMesh } from "../geometry/validate.js";

let savepointSeq = 0;

/** Một giao dịch (SAVEPOINT) để thêm/sửa/xóa cuộn lại toàn bộ khi có lỗi. */
export function runInTransaction(db, fn) {
  const name = `sp${++savepointSeq}`;
  db.exec(`SAVEPOINT ${name}`);
  try {
    const value = fn();
    db.exec(`RELEASE ${name}`);
    return value;
  } catch (error) {
    db.exec(`ROLLBACK TO ${name}`);
    db.exec(`RELEASE ${name}`);
    throw error;
  }
}

function nearly(a, b) {
  return Math.abs(Number(a) - Number(b)) <= 1e-5;
}

function insertNode(db, node) {
  const result = db.prepare("INSERT INTO NODE (X, Y, Z) VALUES (?, ?, ?)").run(node.x, node.y, node.z);
  return Number(result.lastInsertRowid);
}

function persistMesh(db, mesh, { bodyType, maCay = null, maCongTrinh = null, reuseRootId = null }) {
  const idns = mesh.nodes.map((node) => {
    if (node.isRoot) {
      if (reuseRootId == null) {
        throw new SsmValidationError("Mesh đánh dấu gốc cây nhưng chưa có IDNGoc");
      }
      return reuseRootId;
    }
    return insertNode(db, node);
  });

  const body = db
    .prepare("INSERT INTO BODY (BODYTYPE, MaCay, MaCongTrinh) VALUES (?, ?, ?)")
    .run(bodyType, maCay, maCongTrinh);
  const idb = Number(body.lastInsertRowid);

  const insertFace = db.prepare("INSERT INTO FACE (Huong, IDB) VALUES (?, ?)");
  const insertFaceNode = db.prepare("INSERT INTO FACE_NODE (IDF, IDN, ThuTu) VALUES (?, ?, ?)");

  for (const face of mesh.faces) {
    const faceRow = insertFace.run(face.huong, idb);
    const idf = Number(faceRow.lastInsertRowid);
    face.indices.forEach((localIndex, order) => {
      insertFaceNode.run(idf, idns[localIndex], order + 1);
    });
  }

  const stored = readBodyMesh(db, idb);
  try {
    validateMesh(stored);
  } catch (error) {
    const owner = maCay ?? maCongTrinh;
    throw new SsmValidationError(`Dữ liệu đã ghi của ${bodyType} (${owner}) không đạt SSM: ${error.message}`);
  }
  return idb;
}

export function readBodyMesh(db, idb) {
  const faceRows = db.prepare("SELECT IDF AS idf, Huong AS huong, IDB AS idb FROM FACE WHERE IDB = ? ORDER BY IDF").all(idb);
  const faceNodeStmt = db.prepare(
    "SELECT IDN AS idn, ThuTu AS thuTu FROM FACE_NODE WHERE IDF = ? ORDER BY ThuTu",
  );
  const nodeStmt = db.prepare("SELECT X AS x, Y AS y, Z AS z FROM NODE WHERE IDN = ?");
  const idnToIndex = new Map();
  const nodes = [];
  const faces = [];

  for (const face of faceRows) {
    const links = faceNodeStmt.all(face.idf);
    const indices = [];
    for (const link of links) {
      if (!idnToIndex.has(link.idn)) {
        const node = nodeStmt.get(link.idn);
        if (!node) throw new SsmValidationError(`FACE ${face.idf} trỏ tới NODE ${link.idn} không tồn tại`);
        idnToIndex.set(link.idn, nodes.length);
        nodes.push({ x: node.x, y: node.y, z: node.z, idn: link.idn });
      }
      indices.push(idnToIndex.get(link.idn));
    }
    faces.push({ huong: face.huong, indices, idf: face.idf });
  }

  return { nodes, faces };
}

/**
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {object} tree thuộc tính CAY_XANH + tọa độ gốc x0,y0,z0
 * @returns {{ maCay: string, idnGoc: number, bodies: { bodyType: string, idb: number }[] }}
 */
export function insertCayXanh(db, tree, options = {}) {
  const ssm = treeAttributesToSsm(tree, options);
  const idnGoc = insertNode(db, ssm.root);
  db.prepare(
    `INSERT INTO CAY_XANH
      (MaCay, LoaiCay, ChieuCao, CaoDayTan, DuongKinhThan, BanKinhTan, TinhTrang, IDNGoc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    tree.maCay,
    tree.loaiCay,
    tree.chieuCao,
    tree.caoDayTan,
    tree.duongKinhThan,
    tree.banKinhTan,
    tree.tinhTrang,
    idnGoc,
  );

  const bodies = [];
  for (const body of ssm.bodies) {
    const idb = persistMesh(db, body.mesh, {
      bodyType: body.bodyType,
      maCay: tree.maCay,
      reuseRootId: idnGoc,
    });
    bodies.push({ bodyType: body.bodyType, idb });
  }

  const types = bodies.map((body) => body.bodyType).sort();
  const expected = tree.caoDayTan === 0 ? ["TAN"] : ["TAN", "THAN"];
  if (types.join() !== expected.join()) {
    throw new SsmValidationError(`Cây ${tree.maCay} sinh BODY ${types.join(", ")} thay vì ${expected.join(", ")}`);
  }
  return { maCay: tree.maCay, idnGoc, bodies };
}

/**
 * @returns {{ maCongTrinh: string, idb: number }}
 */
export function insertCongTrinh(db, building) {
  const custom = Boolean(building.mesh);
  const ssm = custom ? { mesh: building.mesh } : buildingAttributesToSsm(building);
  db.prepare("INSERT INTO CONG_TRINH (MaCongTrinh, TenCongTrinh) VALUES (?, ?)").run(
    building.maCongTrinh,
    building.tenCongTrinh,
  );
  const idb = persistMesh(db, ssm.mesh, {
    bodyType: "CONG_TRINH",
    maCongTrinh: building.maCongTrinh,
  });
  const faceCount = db.prepare("SELECT COUNT(*) AS n FROM FACE WHERE IDB = ?").get(idb).n;
  if (!custom && faceCount !== 12) {
    throw new SsmValidationError(`Công trình ${building.maCongTrinh} phải có 12 FACE, nhận ${faceCount}`);
  }
  if (custom && faceCount < 4) {
    throw new SsmValidationError(`Công trình ${building.maCongTrinh} phải có ít nhất 4 FACE, nhận ${faceCount}`);
  }
  return { maCongTrinh: building.maCongTrinh, idb };
}

function deleteOwnedFaces(db, column, id) {
  const owner = column === "MaCongTrinh" ? "b.MaCongTrinh = ?" : "b.MaCay = ?";
  const faces = db
    .prepare(
      `SELECT f.IDF AS idf
       FROM FACE f
       JOIN BODY b ON b.IDB = f.IDB
       WHERE ${owner}`,
    )
    .all(id);
  const removeLink = db.prepare("DELETE FROM FACE_NODE WHERE IDF = ?");
  for (const face of faces) removeLink.run(face.idf);
  db.prepare(`DELETE FROM FACE WHERE IDB IN (SELECT IDB FROM BODY WHERE ${column} = ?)`).run(id);
  db.prepare(`DELETE FROM BODY WHERE ${column} = ?`).run(id);
}

function boxMetrics(nodes) {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const node of nodes) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    minZ = Math.min(minZ, node.z);
    maxX = Math.max(maxX, node.x);
    maxY = Math.max(maxY, node.y);
    maxZ = Math.max(maxZ, node.z);
  }
  return {
    center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: (minZ + maxZ) / 2 },
    size: { dai: maxX - minX, rong: maxY - minY, cao: maxZ - minZ },
  };
}

export function readBuildingShape(db, maCongTrinh) {
  const body = db.prepare("SELECT IDB AS idb FROM BODY WHERE MaCongTrinh = ?").get(maCongTrinh);
  if (!body) return null;
  return boxMetrics(readBodyMesh(db, body.idb).nodes);
}

function deleteOrphanNodes(db) {
  db.prepare(
    `DELETE FROM NODE
     WHERE IDN NOT IN (SELECT IDN FROM FACE_NODE)
       AND IDN NOT IN (SELECT IDNGoc FROM CAY_XANH)`,
  ).run();
}

function readTreeRow(db, maCay) {
  return db
    .prepare(
      `SELECT c.MaCay AS maCay, c.LoaiCay AS loaiCay, c.ChieuCao AS chieuCao, c.CaoDayTan AS caoDayTan,
              c.DuongKinhThan AS duongKinhThan, c.BanKinhTan AS banKinhTan, c.TinhTrang AS tinhTrang,
              c.IDNGoc AS idnGoc, n.X AS x0, n.Y AS y0, n.Z AS z0
       FROM CAY_XANH c
       JOIN NODE n ON n.IDN = c.IDNGoc
       WHERE c.MaCay = ?`,
    )
    .get(maCay);
}

function treeGeometryChanged(current, tree) {
  return ["x0", "y0", "z0", "chieuCao", "caoDayTan", "duongKinhThan", "banKinhTan"].some(
    (key) => !nearly(current[key], tree[key]),
  );
}

/** Xóa cây, topo SSM, và NODE không còn ai tham chiếu (kể cả IDNGoc). */
export function deleteCayXanh(db, maCay) {
  return runInTransaction(db, () => {
    const row = db.prepare("SELECT MaCay AS maCay FROM CAY_XANH WHERE MaCay = ?").get(maCay);
    if (!row) return false;
    deleteOwnedFaces(db, "MaCay", maCay);
    db.prepare("DELETE FROM CAY_XANH WHERE MaCay = ?").run(maCay);
    deleteOrphanNodes(db);
    return true;
  });
}

/**
 * Sửa cây. Chỉ loài và tình trạng thì giữ nguyên mesh.
 * Đổi gốc hoặc kích thước thì xóa BODY/FACE/FACE_NODE cũ và sinh lại trong cùng giao dịch.
 */
export function updateCayXanh(db, tree) {
  return runInTransaction(db, () => {
    const current = readTreeRow(db, tree.maCay);
    if (!current) return null;
    if (!treeGeometryChanged(current, tree)) {
      db.prepare("UPDATE CAY_XANH SET LoaiCay = ?, TinhTrang = ? WHERE MaCay = ?").run(
        tree.loaiCay,
        tree.tinhTrang,
        tree.maCay,
      );
      return { maCay: tree.maCay, idnGoc: current.idnGoc, rebuilt: false };
    }
    deleteCayXanh(db, tree.maCay);
    return { ...insertCayXanh(db, tree), rebuilt: true };
  });
}

/** Xóa công trình, khối CONG_TRINH và NODE mồ côi. */
export function deleteCongTrinh(db, maCongTrinh) {
  return runInTransaction(db, () => {
    const row = db.prepare("SELECT MaCongTrinh AS maCongTrinh FROM CONG_TRINH WHERE MaCongTrinh = ?").get(maCongTrinh);
    if (!row) return false;
    deleteOwnedFaces(db, "MaCongTrinh", maCongTrinh);
    db.prepare("DELETE FROM CONG_TRINH WHERE MaCongTrinh = ?").run(maCongTrinh);
    deleteOrphanNodes(db);
    return true;
  });
}

/** Sửa tên, hoặc sinh lại hộp khi tâm hay kích thước đổi. */
export function updateCongTrinh(db, building) {
  return runInTransaction(db, () => {
    const row = db
      .prepare("SELECT TenCongTrinh AS tenCongTrinh FROM CONG_TRINH WHERE MaCongTrinh = ?")
      .get(building.maCongTrinh);
    if (!row) return null;
    const shape = readBuildingShape(db, building.maCongTrinh);
    const sameShape =
      shape &&
      nearly(shape.center.x, building.center.x) &&
      nearly(shape.center.y, building.center.y) &&
      nearly(shape.center.z, building.center.z) &&
      nearly(shape.size.dai, building.size.dai) &&
      nearly(shape.size.rong, building.size.rong) &&
      nearly(shape.size.cao, building.size.cao);
    if (sameShape) {
      if (row.tenCongTrinh !== building.tenCongTrinh) {
        db.prepare("UPDATE CONG_TRINH SET TenCongTrinh = ? WHERE MaCongTrinh = ?").run(
          building.tenCongTrinh,
          building.maCongTrinh,
        );
      }
      return { maCongTrinh: building.maCongTrinh, rebuilt: false };
    }
    deleteCongTrinh(db, building.maCongTrinh);
    return { ...insertCongTrinh(db, building), rebuilt: true };
  });
}
