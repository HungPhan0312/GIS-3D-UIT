/**
 * Công trình lân cận và ranh giới nghiên cứu đo từ map.glb.
 *
 * Hệ tọa độ cục bộ Oxyz, đơn vị mét:
 *   - Trục X hướng về phía đông (về phía Tòa C).
 *   - Trục Y hướng về phía bắc.
 *   - Trục Z hướng lên. Z = 0 là mặt sân của hệ SSM.
 *
 * Ranh giới là đa giác sân cây giữa Tòa B và Tòa C, ôm các gốc cây nghiên cứu
 * và bám mép ngoài hai tòa, không cắt xuyên thân nhà.
 * Cây xanh lấy từ mesh map.glb, xem src/scene/map-trees.js.
 * Khối SSM của Tòa B / Tòa C là lăng trụ lồi khớp dấu chân tường, xem src/scene/map-buildings.js.
 */

import { campusBuildings, NGUON_CONG_TRINH, studyRing } from "../scene/map-buildings.js";

export const NGUON_DU_LIEU = NGUON_CONG_TRINH;

/** Ring khép. Đỉnh cuối trùng đỉnh đầu. */
export const studyArea = {
  nguon: NGUON_CONG_TRINH,
  ma: "RG-BC",
  ten: "Ranh giới sân cây giữa Tòa B và Tòa C, UIT",
  heToaDo: "Oxyz cục bộ, mét, Z = 0",
  ghiChu:
    "Đa giác đo từ map.glb, ôm toàn bộ gốc cây nghiên cứu giữa Tòa B và Tòa C, " +
    "bám mép ngoài hai tòa và không cắt xuyên thân nhà.",
  ring: studyRing(),
};

/** Tòa B (CT001) và Tòa C (CT002). Mỗi bản ghi kèm mesh SSM đã kiểm tra. */
export const congTrinh = campusBuildings();
