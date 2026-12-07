import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  Box3,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  Vector3,
} from "three";
import { migrate } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { buildScenePayload } from "../server/scene-data.js";
import { modelPointToThree, resolveCampusAlignment } from "./campus-align.js";
import { SSM_ROTATION_X, applySsmFrame, framePose, gisToWorld } from "../../public/js/viewer.js";

function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  seedDatabase(db);
  return db;
}

function ssmGroup() {
  const group = new Group();
  group.rotation.x = SSM_ROTATION_X;
  group.updateMatrixWorld(true);
  return group;
}

test("SSM xoay đúng -π/2 và đỉnh cao hơn gốc trên trục +Y", () => {
  assert.equal(SSM_ROTATION_X, -Math.PI / 2);

  const db = freshDb();
  const scene = buildScenePayload(db);
  db.close();
  const group = ssmGroup();
  const positions = [];

  for (const tree of scene.trees) {
    let minZ = Infinity;
    let maxZ = -Infinity;
    let yAtMin = 0;
    let yAtMax = 0;
    for (const body of tree.bodies) {
      for (const coords of Object.values(body.nodes)) {
        positions.push(coords[0], coords[1], coords[2]);
        const world = new Vector3(coords[0], coords[1], coords[2]).applyMatrix4(group.matrixWorld);
        if (coords[2] < minZ) {
          minZ = coords[2];
          yAtMin = world.y;
        }
        if (coords[2] > maxZ) {
          maxZ = coords[2];
          yAtMax = world.y;
        }
      }
    }
    const root = new Vector3(tree.x0, tree.y0, tree.z0).applyMatrix4(group.matrixWorld);
    assert.ok(maxZ > minZ, `${tree.maCay} không có chiều cao`);
    assert.ok(yAtMax > yAtMin, `${tree.maCay} đỉnh thấp hơn đáy`);
    assert.ok(yAtMax > root.y, `${tree.maCay} đỉnh không cao hơn gốc`);
  }

  for (const building of scene.buildings) {
    let minZ = Infinity;
    let maxZ = -Infinity;
    let yAtMin = 0;
    let yAtMax = 0;
    for (const body of building.bodies) {
      for (const coords of Object.values(body.nodes)) {
        positions.push(coords[0], coords[1], coords[2]);
        const world = new Vector3(coords[0], coords[1], coords[2]).applyMatrix4(group.matrixWorld);
        if (coords[2] < minZ) {
          minZ = coords[2];
          yAtMin = world.y;
        }
        if (coords[2] > maxZ) {
          maxZ = coords[2];
          yAtMax = world.y;
        }
      }
    }
    assert.ok(yAtMax > yAtMin, `${building.maCongTrinh} nóc không cao hơn đáy`);
    assert.ok(yAtMax > 0, `${building.maCongTrinh} nóc không nằm trên mặt sân`);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  const mesh = new Mesh(geometry);
  group.add(mesh);
  group.updateMatrixWorld(true);
  const box = new Box3().setFromObject(mesh);
  assert.ok(box.max.y > box.min.y);
  assert.ok(box.max.y > 0);
});

test("map.glb chỉ yaw quanh Y, nóc cao hơn mặt sân", async () => {
  globalThis.self = globalThis;
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const alignment = resolveCampusAlignment();
  const file = readFileSync(new URL("../../public/assets/map.glb", import.meta.url));
  const gltf = await new Promise((resolve, reject) => {
    new GLTFLoader().parse(
      file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
      "",
      resolve,
      reject,
    );
  });

  const rig = new Group();
  rig.rotation.order = "XYZ";
  rig.rotation.y = alignment.rotationY;
  rig.scale.set(alignment.scale.x, alignment.scale.y, alignment.scale.z);
  rig.position.set(alignment.position.x, alignment.position.y, alignment.position.z);
  rig.add(gltf.scene);
  rig.updateMatrixWorld(true);

  assert.equal(rig.rotation.x, 0);
  assert.equal(gltf.scene.rotation.x, 0);

  const box = new Box3().setFromObject(gltf.scene);
  assert.ok(box.max.y > box.min.y);
  assert.ok(box.max.y > box.min.y + 10, `chiều cao nền quá thấp: ${box.max.y - box.min.y}`);
  assert.ok(box.max.y > 8, `nóc nền không ở trên: max.y=${box.max.y}`);

  const roof = modelPointToThree(alignment, 0, 1, 0);
  const floor = modelPointToThree(alignment, 0, alignment.yGround, 0);
  assert.ok(roof.y > floor.y);

  const probe = new Vector3(0, 1, 2.5).applyMatrix4(rig.matrixWorld);
  const expected = modelPointToThree(alignment, 0, 1, 2.5);
  assert.ok(Math.abs(probe.x - expected.x) < 1e-4);
  assert.ok(Math.abs(probe.y - expected.y) < 1e-4);
  assert.ok(Math.abs(probe.z - expected.z) < 1e-4);
});

test("ranh giới và lưới SSM trùng chỗ cây trên bản đồ", () => {
  const group = new Group();
  applySsmFrame(group);
  group.updateMatrixWorld(true);
  const samples = [
    [32.07, 5.93, -1.44],
    [-5.66, 37.38, 23.22],
    [77.96, 18.17, 7.92],
    [0, 30, 0],
  ];
  for (const [x, y, z] of samples) {
    const world = new Vector3(x, y, z).applyMatrix4(group.matrixWorld);
    const expected = gisToWorld(x, y, z);
    assert.ok(world.distanceTo(expected) < 1e-6, `(${x}, ${y}, ${z}) lệch bản đồ`);
  }
});

test("camera mặc định đứng trên mục tiêu", () => {
  const pose = framePose(35, 28, 6, 74);
  assert.ok(pose.position.y > pose.target.y);
  assert.equal(pose.target.y, 6);
});
