import assert from "node:assert/strict";
import test from "node:test";
import { analyzeCoverage, bufferCircle, planarArea } from "./coverage.js";

const square = (minX, minY, maxX, maxY) => [
  { x: minX, y: minY },
  { x: maxX, y: minY },
  { x: maxX, y: maxY },
  { x: minX, y: maxY },
  { x: minX, y: minY },
];

test("không có cây thì diện tích che phủ và tỷ lệ bằng 0", () => {
  const result = analyzeCoverage({
    ring: square(0, 0, 10, 10),
    trees: [],
    heToaDo: "Oxyz cục bộ, mét",
  });
  assert.equal(result.soCay, 0);
  assert.equal(result.dienTichKhuVuc, 100);
  assert.equal(result.dienTichChePhu, 0);
  assert.equal(result.dienTichChongLap, 0);
  assert.equal(result.tyLeChePhu, 0);
  assert.equal(result.chePhu, null);
  assert.equal(result.chongLap, null);
});

test("hai tán chồng nhau không bị cộng trùng diện tích", () => {
  const trees = [
    { maCay: "A", x0: 0, y0: 0, banKinhTan: 10 },
    { maCay: "B", x0: 10, y0: 0, banKinhTan: 10 },
  ];
  const result = analyzeCoverage({
    ring: square(-30, -30, 40, 40),
    trees,
    heToaDo: "Oxyz cục bộ, mét",
  });
  const sum = planarArea(bufferCircle(0, 0, 10)) + planarArea(bufferCircle(10, 0, 10));
  assert.ok(result.dienTichChongLap > 100);
  assert.ok(result.dienTichChePhu < sum - 50);
  assert.ok(Math.abs(result.dienTichChePhu + result.dienTichChongLap - sum) < 1);
  assert.ok(Math.abs(result.tyLeChePhu - (result.dienTichChePhu / result.dienTichKhuVuc) * 100) < 1e-9);
  assert.equal(result.chePhu.type === "Polygon" || result.chePhu.type === "MultiPolygon", true);
  assert.equal(result.chongLap.type === "Polygon" || result.chongLap.type === "MultiPolygon", true);
});

test("phần tán nằm ngoài ranh giới bị cắt bỏ", () => {
  const inside = analyzeCoverage({
    ring: square(-30, -30, 40, 40),
    trees: [{ maCay: "A", x0: 0, y0: 0, banKinhTan: 10 }],
    heToaDo: "mét",
  });
  const clipped = analyzeCoverage({
    ring: square(0, 0, 20, 20),
    trees: [{ maCay: "A", x0: 0, y0: 0, banKinhTan: 10 }],
    heToaDo: "mét",
  });
  assert.ok(clipped.dienTichChePhu > 70 && clipped.dienTichChePhu < 90);
  assert.ok(clipped.dienTichChePhu < inside.dienTichChePhu / 2 + 5);
  assert.equal(clipped.dienTichChongLap, 0);

  const outside = analyzeCoverage({
    ring: square(0, 0, 10, 10),
    trees: [{ maCay: "A", x0: -30, y0: 0, banKinhTan: 5 }],
    heToaDo: "mét",
  });
  assert.equal(outside.dienTichChePhu, 0);
  assert.equal(outside.dienTichChongLap, 0);
});

test("vùng chồng lặp là phần phủ bởi ít nhất hai tán, không cộng ba lần", () => {
  const trees = [
    { maCay: "A", x0: 0, y0: 0, banKinhTan: 10 },
    { maCay: "B", x0: 8, y0: 0, banKinhTan: 10 },
    { maCay: "C", x0: 4, y0: 7, banKinhTan: 10 },
  ];
  const result = analyzeCoverage({
    ring: square(-30, -30, 40, 40),
    trees,
    heToaDo: "mét",
  });
  const sum = trees.reduce((total, tree) => total + planarArea(bufferCircle(tree.x0, tree.y0, tree.banKinhTan)), 0);
  const pair = analyzeCoverage({
    ring: square(-30, -30, 40, 40),
    trees: trees.slice(0, 2),
    heToaDo: "mét",
  });
  assert.ok(result.dienTichChePhu < sum - 100);
  assert.ok(result.dienTichChongLap + 1 >= pair.dienTichChongLap);
  assert.ok(result.dienTichChongLap < pair.dienTichChongLap * 3);
});

test("từ chối ranh giới suy biến và hệ tọa độ lệch", () => {
  assert.throws(
    () =>
      analyzeCoverage({
        ring: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 2, y: 0 },
          { x: 0, y: 0 },
        ],
        trees: [],
        heToaDo: "mét",
      }),
    /diện tích bằng 0/,
  );
  assert.throws(
    () =>
      analyzeCoverage({
        ring: square(0, 0, 1, 1),
        trees: [{ maCay: "A", x0: 0, y0: 0, banKinhTan: 1, heToaDo: "WGS84" }],
        heToaDo: "mét",
      }),
    /không cùng hệ tọa độ/,
  );
  assert.throws(
    () => analyzeCoverage({ ring: square(0, 0, 1, 1), trees: [], heToaDo: "WGS84" }),
    /đơn vị mét/,
  );
});
