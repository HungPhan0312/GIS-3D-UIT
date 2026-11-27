import fs from "node:fs";
import { dbPath, isMainModule, openDatabase, schemaPath } from "./connection.js";

/**
 * Tạo lại 6 bảng SSM. Migration này xóa dữ liệu hình học hiện có
 * trong file SQLite rồi dựng schema từ đầu — phù hợp giai đoạn đồ án,
 * khi seed là nguồn dữ liệu.
 */
export function migrate(db) {
  const sql = fs.readFileSync(schemaPath, "utf8");
  db.exec("PRAGMA foreign_keys = OFF");
  db.exec(sql);
  const seq = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'").get();
  if (seq) db.exec("DELETE FROM sqlite_sequence");
  db.exec("PRAGMA foreign_keys = ON");
}

if (isMainModule(import.meta.url)) {
  const db = openDatabase();
  try {
    migrate(db);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((row) => row.name);
    console.log("Migration OK:", dbPath);
    console.log("Bảng:", tables.join(", "));
  } finally {
    db.close();
  }
}
