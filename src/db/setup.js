import { dbPath, openDatabase } from "./connection.js";
import { migrate } from "./migrate.js";
import { seedDatabase } from "./seed.js";

const db = openDatabase();
try {
  migrate(db);
  const summary = seedDatabase(db);
  console.log("Schema + seed OK:", dbPath);
  console.log(
    `CAY_XANH=${summary.cay} CONG_TRINH=${summary.congTrinh} BODY=${summary.body} FACE=${summary.face} NODE=${summary.node}`,
  );
  console.log("Nguồn dữ liệu: MAP_GLB (cây, Tòa B, Tòa C và ranh giới đo từ map.glb).");
} finally {
  db.close();
}
