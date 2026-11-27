import assert from "node:assert/strict";
import test from "node:test";
import { ssmRecordsToBufferGeometry } from "./buffer-geometry.js";
import {
  buildingAttributesToSsm,
  ellipsoidVolume,
  generateBox,
  generateCanopy,
  generateTrunk,
  regularPrismVolume,
  treeAttributesToSsm,
} from "./generator.js";
import { signedVolume } from "./validate.js";

const tree = {
  maCay: "CX-TEST",
  loaiCay: "Kiểm thử",
  tinhTrang: "Mô phỏng",
  chieuCao: 10,
  caoDayTan: 2,
  duongKinhThan: 0.4,
  banKinhTan: 3,
  x0: 1,
  y0: 2,
  z0: 0.5,
};

test("thân trụ có thể tích lăng trụ và tán ellipsoid nằm trong khối giải tích", () => {
  const trunk = generateTrunk({
    x0: 0,
    y0: 0,
    z0: 0,
    caoDayTan: 4,
    duongKinhThan: 0.8,
    segments: 12,
  });
  const expected = regularPrismVolume(0.4, 4, 12);
  assert.ok(Math.abs(signedVolume(trunk) - expected) / expected < 1e-9);

  const canopy = generateCanopy({
    x0: 0,
    y0: 0,
    z0: 0,
    chieuCao: 10,
    caoDayTan: 2,
    banKinhTan: 3,
    stacks: 8,
    slices: 12,
  });
  const analytic = ellipsoidVolume(3, 3, 4);
  const volume = signedVolume(canopy);
  assert.ok(volume < analytic);
  assert.ok(volume / analytic > 0.9);
  assert.equal(canopy.meta.center.z, 6);
});

test("CaoDayTan = 0 không tạo THAN và cực nam tán trùng gốc", () => {
  const ssm = treeAttributesToSsm({ ...tree, caoDayTan: 0, chieuCao: 2.4, banKinhTan: 1.3 });
  assert.deepEqual(
    ssm.bodies.map((body) => body.bodyType),
    ["TAN"],
  );
  const south = ssm.bodies[0].mesh.nodes.find((node) => node.isRoot);
  assert.ok(south);
  assert.equal(south.x, tree.x0);
  assert.equal(south.y, tree.y0);
  assert.equal(south.z, tree.z0);
  assert.equal(generateTrunk({ ...tree, caoDayTan: 0, duongKinhThan: 0.2 }), null);
});

test("hộp công trình đủ 12 FACE và thể tích đúng kích thước", () => {
  const building = buildingAttributesToSsm({
    maCongTrinh: "CT-T",
    tenCongTrinh: "Hộp kiểm thử",
    center: { x: 10, y: 20, z: 3 },
    size: { dai: 4, rong: 6, cao: 6 },
  });
  assert.equal(building.mesh.faces.length, 12);
  assert.equal(building.mesh.nodes.length, 8);
  assert.ok(Math.abs(signedVolume(building.mesh) - 4 * 6 * 6) < 1e-9);
  assert.equal(generateBox({ center: { x: 0, y: 0, z: 1 }, size: { dai: 2, rong: 2, cao: 2 } }).faces.length, 12);
});

test("BufferGeometry tôn trọng Huong và số đỉnh bằng 3 lần số FACE", () => {
  const box = generateBox({ center: { x: 0, y: 0, z: 1 }, size: { dai: 2, rong: 2, cao: 2 } });
  const nodes = box.nodes.map((node, index) => ({ idn: index + 1, ...node }));
  const faces = box.faces.map((face, index) => ({
    idf: index + 1,
    idb: 7,
    huong: face.huong,
  }));
  const faceNodes = box.faces.flatMap((face, index) =>
    face.indices.map((local, order) => ({
      idf: index + 1,
      idn: local + 1,
      thuTu: order + 1,
    })),
  );
  const geometry = ssmRecordsToBufferGeometry(faces, faceNodes, nodes);
  assert.equal(geometry.getAttribute("position").count, 12 * 3);
  assert.equal(geometry.getAttribute("normal").count, 12 * 3);
  assert.equal(geometry.getAttribute("bodyId").getX(0), 7);

  const triNodes = [
    { idn: 1, x: 0, y: 0, z: 0 },
    { idn: 2, x: 1, y: 0, z: 0 },
    { idn: 3, x: 0, y: 1, z: 0 },
  ];
  const triFaces = [{ idf: 10, idb: 1, huong: 1 }];
  const triLinks = [
    { idf: 10, idn: 1, thuTu: 1 },
    { idf: 10, idn: 2, thuTu: 2 },
    { idf: 10, idn: 3, thuTu: 3 },
  ];
  const keep = ssmRecordsToBufferGeometry(triFaces, triLinks, triNodes);
  assert.ok(keep.getAttribute("normal").getZ(0) > 0.9);

  const flipped = ssmRecordsToBufferGeometry([{ ...triFaces[0], huong: -1 }], triLinks, triNodes);
  assert.ok(flipped.getAttribute("normal").getZ(0) < -0.9);
});
