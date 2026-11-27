/**
 * Cây xanh đo từ map.glb. Seed và API dùng cùng một lần tách mesh.
 */

import { campusBuildings, canopyTouchesFootprint } from "../scene/map-buildings.js";
import { extractStudyTrees, NGUON_CAY } from "../scene/map-trees.js";

const extracted = extractStudyTrees();
const buildings = campusBuildings();

export { NGUON_CAY };
export const cayXanh = extracted.trees;
export const capChongLap = extracted.capChongLap;
export const capGiaoEllipsoid = extracted.capGiaoEllipsoid;
export const capGiaoCongTrinh = cayXanh.flatMap((tree) =>
  buildings
    .filter((building) => canopyTouchesFootprint(tree, building))
    .map((building) => ({ maCay: tree.maCay, maCongTrinh: building.maCongTrinh })),
);
export const cayKhongThan = extracted.cayKhongThan;
export const mapTreeSkipped = extracted.skipped;
