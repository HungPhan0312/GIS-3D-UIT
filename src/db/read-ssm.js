/** Đọc các dòng SSM phục vụ dựng BufferGeometry và tra cứu. */

export function listCayXanh(db) {
  return db
    .prepare(
      `SELECT MaCay AS maCay, LoaiCay AS loaiCay, ChieuCao AS chieuCao, CaoDayTan AS caoDayTan,
              DuongKinhThan AS duongKinhThan, BanKinhTan AS banKinhTan, TinhTrang AS tinhTrang,
              IDNGoc AS idnGoc, n.X AS x0, n.Y AS y0, n.Z AS z0
       FROM CAY_XANH c
       JOIN NODE n ON n.IDN = c.IDNGoc
       ORDER BY MaCay`,
    )
    .all();
}

export function listCongTrinh(db) {
  return db
    .prepare(
      `SELECT c.MaCongTrinh AS maCongTrinh, c.TenCongTrinh AS tenCongTrinh, b.IDB AS idb
       FROM CONG_TRINH c
       JOIN BODY b ON b.MaCongTrinh = c.MaCongTrinh
       ORDER BY c.MaCongTrinh`,
    )
    .all();
}

export function listBodies(db) {
  return db
    .prepare(
      `SELECT IDB AS idb, BODYTYPE AS bodyType, MaCay AS maCay, MaCongTrinh AS maCongTrinh
       FROM BODY
       ORDER BY IDB`,
    )
    .all();
}

/** Toàn bộ FACE, FACE_NODE, NODE của một BODY. */
export function readBodyRecords(db, idb) {
  const body = db
    .prepare(
      `SELECT IDB AS idb, BODYTYPE AS bodyType, MaCay AS maCay, MaCongTrinh AS maCongTrinh
       FROM BODY WHERE IDB = ?`,
    )
    .get(idb);
  if (!body) return null;
  const faces = db
    .prepare("SELECT IDF AS idf, Huong AS huong, IDB AS idb FROM FACE WHERE IDB = ? ORDER BY IDF")
    .all(idb);
  const faceNodes = db
    .prepare(
      `SELECT fn.IDF AS idf, fn.IDN AS idn, fn.ThuTu AS thuTu
       FROM FACE_NODE fn
       JOIN FACE f ON f.IDF = fn.IDF
       WHERE f.IDB = ?
       ORDER BY fn.IDF, fn.ThuTu`,
    )
    .all(idb);
  const nodes = db
    .prepare(
      `SELECT DISTINCT n.IDN AS idn, n.X AS x, n.Y AS y, n.Z AS z
       FROM NODE n
       JOIN FACE_NODE fn ON fn.IDN = n.IDN
       JOIN FACE f ON f.IDF = fn.IDF
       WHERE f.IDB = ?
       ORDER BY n.IDN`,
    )
    .all(idb);
  return { body, faces, faceNodes, nodes };
}

export function readAllBodyRecords(db) {
  return listBodies(db).map((body) => readBodyRecords(db, body.idb));
}
