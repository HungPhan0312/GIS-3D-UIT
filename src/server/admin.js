/**
 * CRUD quản trị. Mọi thêm/sửa/xóa chạy trong một giao dịch của repository.
 */

import { assertBuildingAttributes, assertTreeAttributes } from "../geometry/generator.js";
import { SsmValidationError } from "../geometry/validate.js";
import {
  deleteCayXanh,
  deleteCongTrinh,
  insertCayXanh,
  insertCongTrinh,
  runInTransaction,
  updateCayXanh,
  updateCongTrinh,
} from "../db/repository.js";

const CODE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/;

export class AdminError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "AdminError";
    this.status = status;
  }
}

function text(value, label, max) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) throw new AdminError(`${label} bắt buộc`);
  if (trimmed.length > max) throw new AdminError(`${label} tối đa ${max} ký tự`);
  return trimmed;
}

function number(value, label) {
  const parsed = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (!Number.isFinite(parsed)) throw new AdminError(`${label} phải là số`);
  return parsed;
}

function code(value, label) {
  const trimmed = text(value, label, 20);
  if (!CODE.test(trimmed)) throw new AdminError(`${label} chỉ gồm chữ, số, gạch dưới hoặc gạch ngang`);
  return trimmed;
}

export function parseTree(input, maCay = input?.maCay) {
  const tree = {
    maCay: code(maCay, "MaCay"),
    loaiCay: text(input?.loaiCay, "LoaiCay", 100),
    tinhTrang: text(input?.tinhTrang, "TinhTrang", 100),
    chieuCao: number(input?.chieuCao, "ChieuCao"),
    caoDayTan: number(input?.caoDayTan, "CaoDayTan"),
    duongKinhThan: number(input?.duongKinhThan, "DuongKinhThan"),
    banKinhTan: number(input?.banKinhTan, "BanKinhTan"),
    x0: number(input?.x0, "X0"),
    y0: number(input?.y0, "Y0"),
    z0: number(input?.z0, "Z0"),
  };
  try {
    assertTreeAttributes(tree);
  } catch (error) {
    throw new AdminError(error.message);
  }
  return tree;
}

export function parseBuilding(input, maCongTrinh = input?.maCongTrinh) {
  const building = {
    maCongTrinh: code(maCongTrinh, "MaCongTrinh"),
    tenCongTrinh: text(input?.tenCongTrinh, "TenCongTrinh", 150),
    center: {
      x: number(input?.center?.x, "Tâm X"),
      y: number(input?.center?.y, "Tâm Y"),
      z: number(input?.center?.z, "Tâm Z"),
    },
    size: {
      dai: number(input?.size?.dai, "Chiều dài"),
      rong: number(input?.size?.rong, "Chiều rộng"),
      cao: number(input?.size?.cao, "Chiều cao"),
    },
  };
  try {
    assertBuildingAttributes(building);
  } catch (error) {
    throw new AdminError(error.message);
  }
  if (!(building.size.dai > 0 && building.size.rong > 0 && building.size.cao > 0)) {
    throw new AdminError("Kích thước hộp phải lớn hơn 0");
  }
  return building;
}

function rethrow(error) {
  if (error instanceof AdminError || error instanceof SsmValidationError) throw error;
  const message = String(error?.message ?? "");
  if (message.includes("UNIQUE")) throw new AdminError("Mã đã tồn tại");
  if (message.includes("CHECK")) throw new AdminError("Dữ liệu không thỏa ràng buộc hình thái");
  throw error;
}

export function createTree(db, input) {
  const tree = parseTree(input);
  try {
    return runInTransaction(db, () => {
      const exists = db.prepare("SELECT 1 AS ok FROM CAY_XANH WHERE MaCay = ?").get(tree.maCay);
      if (exists) throw new AdminError("MaCay đã tồn tại");
      return insertCayXanh(db, tree);
    });
  } catch (error) {
    rethrow(error);
  }
}

export function editTree(db, maCay, input) {
  const tree = parseTree(input, maCay);
  try {
    const result = updateCayXanh(db, tree);
    if (!result) throw new AdminError("Không tìm thấy cây", 404);
    return result;
  } catch (error) {
    rethrow(error);
  }
}

export function removeTree(db, maCay) {
  const codeValue = code(maCay, "MaCay");
  if (!deleteCayXanh(db, codeValue)) throw new AdminError("Không tìm thấy cây", 404);
  return { maCay: codeValue };
}

export function createBuilding(db, input) {
  const building = parseBuilding(input);
  try {
    return runInTransaction(db, () => {
      const exists = db.prepare("SELECT 1 AS ok FROM CONG_TRINH WHERE MaCongTrinh = ?").get(building.maCongTrinh);
      if (exists) throw new AdminError("MaCongTrinh đã tồn tại");
      return insertCongTrinh(db, building);
    });
  } catch (error) {
    rethrow(error);
  }
}

export function editBuilding(db, maCongTrinh, input) {
  const building = parseBuilding(input, maCongTrinh);
  try {
    const result = updateCongTrinh(db, building);
    if (!result) throw new AdminError("Không tìm thấy công trình", 404);
    return result;
  } catch (error) {
    rethrow(error);
  }
}

export function removeBuilding(db, maCongTrinh) {
  const codeValue = code(maCongTrinh, "MaCongTrinh");
  if (!deleteCongTrinh(db, codeValue)) throw new AdminError("Không tìm thấy công trình", 404);
  return { maCongTrinh: codeValue };
}
