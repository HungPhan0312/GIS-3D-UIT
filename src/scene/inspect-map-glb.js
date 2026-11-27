/**
 * Khảo sát map.glb sau khi căn GIS Z-up ↔ Three.js Y-up.
 * Chạy: npm run map:inspect
 */

import { capGiaoCongTrinh } from "../data/map-cay.js";
import { ringArea } from "../geometry/polygon2d.js";
import { campusBuildings, studyRing } from "./map-buildings.js";
import { extractStudyTrees } from "./map-trees.js";

const report = extractStudyTrees();
const graph = report.graph;

console.log("Scene graph map.glb (sau node +90° X và rig campus)");
console.log(`  nodes=${graph.nodes.length} meshes=1 primitives=${graph.primitives}`);
for (const node of graph.nodes) {
  console.log(`  node "${node.name}" mesh=${node.mesh} rotation=${JSON.stringify(node.rotation)}`);
}
console.log(`  materials (${graph.materials.length}): ${graph.materials.join(", ")}`);
console.log("");
console.log(`Cây trong / sát khu B–C: ${report.trees.length}`);
console.log("MaCay  Loài           X0      Y0      Z0    Cao    Đáy tán  D thân  R tán  Tam giác");
for (const tree of report.trees) {
  const triangles = tree.parts.reduce((sum, part) => sum + part.triangles.length, 0);
  const parts = tree.parts.map((part) => `${part.material}:${part.triangles.length}`).join(" ");
  console.log(
    `${tree.maCay}  ${tree.loaiCay.padEnd(14)} ${tree.x0.toFixed(2).padStart(7)} ${tree.y0.toFixed(2).padStart(7)} ${tree.z0.toFixed(2).padStart(6)} ${tree.chieuCao.toFixed(2).padStart(6)} ${tree.caoDayTan.toFixed(2).padStart(8)} ${tree.duongKinhThan.toFixed(2).padStart(7)} ${tree.banKinhTan.toFixed(2).padStart(6)}  ${triangles}  ${parts}`,
  );
}
console.log("");
console.log(`Chồng hình chiếu: ${report.capChongLap.map((pair) => pair.join("–")).join(", ") || "không"}`);
console.log(`Giao ellipsoid: ${report.capGiaoEllipsoid.map((pair) => pair.join("–")).join(", ") || "không"}`);
console.log(
  `Giao công trình: ${capGiaoCongTrinh.map((pair) => `${pair.maCay}∩${pair.maCongTrinh}`).join(", ") || "không"}`,
);
const ring = studyRing();
console.log("");
console.log(`Ranh giới nghiên cứu: ${ring.length - 1} đỉnh, diện tích ${ringArea(ring).toFixed(1)} m2`);
for (const building of campusBuildings()) {
  const triangles = building.parts.reduce((sum, part) => sum + part.triangles.length, 0);
  console.log(
    `${building.maCongTrinh} ${building.tenCongTrinh}  tâm (${building.center.x}, ${building.center.y}, ${building.center.z})  ` +
      `dài×rộng×cao ${building.size.dai}×${building.size.rong}×${building.size.cao}  ` +
      `FACE=${building.mesh.faces.length} NODE=${building.mesh.nodes.length}  tam giác map=${triangles}`,
  );
}
if (report.skipped.length) {
  console.log("");
  console.log("Cụm xanh bỏ qua (liền khối, không phải một cây):");
  for (const item of report.skipped) {
    console.log(`  ${item.material} @ (${item.x}, ${item.y}) ${item.size.join("×")} m — ${item.reason}`);
  }
}
if (report.warnings.length) {
  console.log("");
  for (const warning of report.warnings) console.log(`Cảnh báo: ${warning}`);
}
