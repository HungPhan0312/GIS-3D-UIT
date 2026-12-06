import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { cayXanh } from "../data/map-cay.js";
import { CAMPUS_ANCHORS, modelPointToThree, resolveCampusAlignment } from "../scene/campus-align.js";
import { buildScenePayload } from "./scene-data.js";

function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  seedDatabase(db);
  return db;
}

test("API cảnh đọc topo SSM và căn mốc tòa B, tòa C", () => {
  const db = freshDb();
  const scene = buildScenePayload(db);
  db.close();

  assert.equal(scene.nguon, "MAP_GLB");
  assert.equal(scene.trees.length, cayXanh.length);
  assert.ok(scene.trees.length >= 10);
  assert.equal(scene.buildings.length, 2);
  assert.deepEqual(
    scene.buildings.map((building) => building.maCongTrinh),
    ["CT001", "CT002"],
  );
  assert.ok(scene.studyArea.ring.length >= 4);
  assert.ok(scene.studyArea.dienTich > 1000 && scene.studyArea.dienTich < 1800);
  assert.equal(scene.mapBindings.length, cayXanh.length);
  assert.equal(scene.buildingBindings.length, 2);

  for (const tree of scene.trees) {
    assert.equal(tree.source, "map");
    assert.ok(tree.mapAnchor);
    const binding = scene.mapBindings.find((item) => item.maCay === tree.maCay);
    assert.equal(binding.active, true);
    assert.ok(binding.parts.some((part) => part.triangles.length > 0));
    const types = tree.bodies.map((body) => body.bodyType).sort();
    assert.deepEqual(types, tree.caoDayTan === 0 ? ["TAN"] : ["TAN", "THAN"]);
    assert.ok(tree.bodies.some((body) => body.bodyType === "TAN"));
    for (const body of tree.bodies) {
      assert.equal(body.faceCount, body.faces.length);
      assert.ok(body.nodeCount >= 4);
      for (const face of body.faces) {
        assert.ok(face.huong === 1 || face.huong === -1);
        assert.equal(face.idn.length, 3);
        assert.equal(new Set(face.idn).size, 3);
        for (const idn of face.idn) assert.ok(body.nodes[idn]);
      }
    }
  }

  for (const building of scene.buildings) {
    assert.equal(building.source, "map");
    assert.equal(building.bodies.length, 1);
    assert.equal(building.bodies[0].bodyType, "CONG_TRINH");
    assert.equal(building.bodies[0].faceCount, building.bodies[0].faces.length);
    assert.ok(building.bodies[0].faceCount >= 4);
    const binding = scene.buildingBindings.find((item) => item.maCongTrinh === building.maCongTrinh);
    assert.equal(binding.active, true);
    assert.ok(binding.parts.some((part) => part.triangles.length > 0));
  }

  const alignment = resolveCampusAlignment();
  assert.ok(alignment.scale.y > 0);
  assert.ok(alignment.scale.z < 0);
  for (const anchor of [CAMPUS_ANCHORS.buildingB, CAMPUS_ANCHORS.buildingC]) {
    const point = modelPointToThree(alignment, anchor.model.x, alignment.yGround, anchor.model.y);
    assert.ok(Math.abs(point.x - anchor.meter.x) < 1e-6);
    assert.ok(Math.abs(point.y) < 1e-6);
    assert.ok(Math.abs(point.z - -anchor.meter.y) < 1e-6);
  }
  assert.equal(scene.campus.modelUrl, "/assets/map.glb");
});
