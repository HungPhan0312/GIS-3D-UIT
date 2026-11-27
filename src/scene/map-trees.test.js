import assert from "node:assert/strict";
import test from "node:test";
import { cayKhongThan, cayXanh, mapTreeSkipped } from "../data/map-cay.js";
import { treeAttributesToSsm } from "../geometry/generator.js";
import { treeInStudyArea } from "./map-trees.js";

test("map.glb tách được cây trong khu giữa tòa B và tòa C", () => {
  assert.ok(cayXanh.length >= 10);
  const codes = new Set(cayXanh.map((tree) => tree.maCay));
  assert.equal(codes.size, cayXanh.length);

  const palm = cayXanh.find((tree) => Math.hypot(tree.x0 - 27, tree.y0 - 4.7) < 1.5);
  assert.ok(palm, "thiếu cây cao gần (27, 5)");
  assert.equal(palm.loaiCay, "Cọ");
  assert.ok(palm.chieuCao > 12);
  assert.ok(palm.caoDayTan > 4);
  assert.ok(palm.parts.some((part) => part.material === "Color_C08" && part.triangles.length > 50));
  assert.ok(palm.parts.some((part) => part.material === "Color_E08" && part.triangles.length > 50));

  for (const tree of cayXanh) {
    assert.equal(tree.nguon, "MAP_GLB");
    assert.ok(treeInStudyArea(tree.x0, tree.y0), tree.maCay);
    assert.ok(tree.chieuCao > tree.caoDayTan);
    assert.ok(tree.duongKinhThan > 0 && tree.duongKinhThan <= 1.2);
    assert.ok(tree.banKinhTan >= 0.2);
    assert.ok(tree.parts.length >= 1);
    const ssm = treeAttributesToSsm(tree);
    assert.equal(ssm.bodies.some((body) => body.bodyType === "THAN"), tree.caoDayTan !== 0);
    assert.ok(ssm.bodies.some((body) => body.bodyType === "TAN"));
  }

  assert.deepEqual(cayKhongThan, []);
  assert.equal(
    cayXanh.some((tree) => tree.loaiCay === "Cây bụi" || tree.caoDayTan === 0),
    false,
  );
  assert.equal(
    cayXanh.some((tree) => Math.hypot(tree.x0 + 8.91, tree.y0 - 23.61) < 1.5),
    false,
  );
  assert.equal(
    cayXanh.some((tree) => Math.hypot(tree.x0 - 13.87, tree.y0 - 44.52) < 1.5),
    false,
  );
  assert.ok(mapTreeSkipped.some((item) => Math.hypot(item.x + 8.91, item.y - 23.61) < 1.5));
  assert.ok(mapTreeSkipped.some((item) => Math.hypot(item.x - 13.87, item.y - 44.52) < 1.5));
});
