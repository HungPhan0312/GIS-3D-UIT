import { mountAdmin } from "./admin.js";
import { STATUS_COLOR } from "./ssm-mesh.js";
import { Viewer } from "./viewer.js";

const viewer = new Viewer(document.querySelector("#view"));
globalThis.__viewer = viewer;
const loading = document.querySelector("#loading");
const loadingText = document.querySelector("#loading-text");
const list = document.querySelector("#tree-list");
const search = document.querySelector("#search");
const statusFilter = document.querySelector("#status-filter");
const info = document.querySelector("#info");
const infoKicker = document.querySelector("#info-kicker");
const infoTitle = document.querySelector("#info-title");
const infoFields = document.querySelector("#info-fields");
const compass = document.querySelector("#compass");
const treeCount = document.querySelector("#tree-count");

let payload = null;
const records = new Map();

function fold(value) {
  return String(value)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase();
}

function meters(value) {
  return `${Number(value).toFixed(2)} m`;
}

function coord(value) {
  return Number(value).toFixed(2);
}

function setLoading(text) {
  loading.hidden = !text;
  if (text) loadingText.textContent = text;
}

function renderList() {
  const query = fold(search.value.trim());
  const status = statusFilter.value;
  const trees = payload.trees.filter((tree) => {
    if (status && tree.tinhTrang !== status) return false;
    if (!query) return true;
    return [tree.maCay, tree.loaiCay, tree.tinhTrang].some((field) => fold(field).includes(query));
  });
  list.replaceChildren();
  if (!trees.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "Không có cây khớp bộ lọc.";
    list.append(empty);
    return;
  }
  for (const tree of trees) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tree-item";
    button.dataset.id = tree.id;
    if (viewer.selectedId === tree.id) button.setAttribute("aria-current", "true");
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = `#${STATUS_COLOR[tree.tinhTrang].toString(16).padStart(6, "0")}`;
    const text = document.createElement("span");
    text.className = "tree-copy";
    const name = document.createElement("strong");
    name.textContent = `${tree.maCay} · ${tree.loaiCay}`;
    const meta = document.createElement("small");
    meta.textContent = `${tree.tinhTrang} · cao ${Number(tree.chieuCao).toFixed(1)} m`;
    text.append(name, meta);
    button.append(swatch, text);
    button.addEventListener("click", () => choose(tree.id, { fly: true }));
    list.append(button);
  }
}

function field(label, value) {
  const row = document.createElement("div");
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  dd.textContent = value;
  row.append(dt, dd);
  return row;
}

function bodyLine(body) {
  const label = body.bodyType === "THAN" ? "Thân (THAN)" : body.bodyType === "TAN" ? "Tán (TAN)" : "Khối (CONG_TRINH)";
  return `${label}: ${body.nodeCount} NODE, ${body.faceCount} FACE`;
}

function showInfo(id, pickedBody) {
  const record = records.get(id);
  if (!record) {
    info.hidden = true;
    return;
  }
  info.hidden = false;
  infoFields.replaceChildren();
  if (record.kind === "cay") {
    infoKicker.textContent = pickedBody === "THAN" ? "Cây xanh · đang chọn thân" : pickedBody === "TAN" ? "Cây xanh · đang chọn tán" : "Cây xanh";
    infoTitle.textContent = record.maCay;
    const topo = record.bodies.map(bodyLine);
    if (!record.bodies.some((body) => body.bodyType === "THAN")) {
      topo.unshift("Thân (THAN): không tạo khối vì CaoDayTan = 0");
    }
    const rows = [
      ["Mã cây", record.maCay],
      ["Loài cây", record.loaiCay],
      ["Chiều cao", meters(record.chieuCao)],
      ["Cao đáy tán", meters(record.caoDayTan)],
      ["Đường kính thân", meters(record.duongKinhThan)],
      ["Bán kính tán", meters(record.banKinhTan)],
      ["Tình trạng", record.tinhTrang],
      ["Gốc (X, Y, Z)", `${coord(record.x0)}, ${coord(record.y0)}, ${coord(record.z0)} m`],
      ["Nguồn hình", record.source === "map" ? "Mesh map.glb" : "Khối SSM (cây thêm mới)"],
      ["Topo SSM", topo.join("\n")],
    ];
    for (const [label, value] of rows) infoFields.append(field(label, value));
  } else {
    infoKicker.textContent = "Công trình lân cận";
    infoTitle.textContent = record.tenCongTrinh;
    const center = record.center
      ? `${coord(record.center.x)}, ${coord(record.center.y)}, ${coord(record.center.z)} m`
      : "—";
    const size = record.size
      ? `${coord(record.size.dai)} × ${coord(record.size.rong)} × ${coord(record.size.cao)} m`
      : "—";
    const rows = [
      ["Mã công trình", record.maCongTrinh],
      ["Tên công trình", record.tenCongTrinh],
      ["Tâm (X, Y, Z)", center],
      ["Kích thước dài × rộng × cao", size],
      ["Nguồn hình", record.source === "map" ? "Mesh map.glb" : "Khối SSM"],
      ["Topo SSM", record.bodies.map(bodyLine).join("\n")],
    ];
    for (const [label, value] of rows) infoFields.append(field(label, value));
  }
  for (const item of list.querySelectorAll(".tree-item")) {
    if (item.dataset.id === id) item.setAttribute("aria-current", "true");
    else item.removeAttribute("aria-current");
  }
}

function choose(id, { fly = false } = {}) {
  viewer.select(id);
  showInfo(id);
  if (fly) viewer.flyToObject(id);
  const item = list.querySelector(`[data-id="${id}"]`);
  item?.scrollIntoView({ block: "nearest" });
}

function fillStatusOptions(trees) {
  const current = statusFilter.value;
  statusFilter.replaceChildren(new Option("Tất cả tình trạng", ""));
  for (const status of new Set(trees.map((tree) => tree.tinhTrang))) {
    statusFilter.append(new Option(status, status));
  }
  if ([...statusFilter.options].some((option) => option.value === current)) statusFilter.value = current;
}

viewer.onSelect = (pick) => {
  if (!pick) {
    info.hidden = true;
    for (const item of list.querySelectorAll(".tree-item")) item.removeAttribute("aria-current");
    return;
  }
  showInfo(pick.id, pick.bodyType);
};

viewer.onFrame = (angle) => {
  compass.style.transform = `rotate(${angle}rad)`;
};

document.querySelector("#reset-view").addEventListener("click", () => viewer.resetView());
document.querySelector("#info-close").addEventListener("click", () => {
  viewer.clearSelection();
  info.hidden = true;
  for (const item of list.querySelectorAll(".tree-item")) item.removeAttribute("aria-current");
});
search.addEventListener("input", renderList);
statusFilter.addEventListener("change", renderList);
document.addEventListener("keydown", (event) => {
  if (event.key === "/" && document.activeElement !== search) {
    event.preventDefault();
    search.focus();
  }
  if (event.key === "Escape") {
    viewer.clearSelection();
    viewer.clearClash();
    info.hidden = true;
  }
});

for (const input of document.querySelectorAll("[data-layer]")) {
  input.addEventListener("change", () => viewer.setLayer(input.dataset.layer, input.checked));
}

const coverageButton = document.querySelector("#run-coverage");
const coverageResult = document.querySelector("#coverage-result");
const coverageLayer = document.querySelector("#layer-coverage");
const clashButton = document.querySelector("#run-clash");
const clashSummary = document.querySelector("#clash-summary");
const clashEmpty = document.querySelector("#clash-empty");
const clashList = document.querySelector("#clash-list");

viewer.onClashClear = () => {
  for (const item of clashList.children) item.removeAttribute("aria-current");
};

function formatArea(value) {
  return `${Number(value).toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²`;
}

function formatPercent(value) {
  return `${Number(value).toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

function metric(label, value) {
  const row = document.createElement("div");
  const term = document.createElement("dt");
  term.textContent = label;
  const data = document.createElement("dd");
  data.textContent = value;
  row.append(term, data);
  return row;
}

async function readAnalysis(url) {
  const response = await fetch(url);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Không phân tích được (${response.status})`);
  return body;
}

coverageButton.addEventListener("click", async () => {
  coverageButton.disabled = true;
  const label = coverageButton.textContent;
  coverageButton.textContent = "Đang tính che phủ…";
  try {
    const result = await readAnalysis("/api/analysis/coverage");
    coverageResult.replaceChildren(
      metric("Diện tích khu vực nghiên cứu", formatArea(result.dienTichKhuVuc)),
      metric("Tổng diện tích che phủ thực tế", formatArea(result.dienTichChePhu)),
      metric("Diện tích phần tán chồng lặp", formatArea(result.dienTichChongLap)),
      metric("Tỷ lệ che phủ", formatPercent(result.tyLeChePhu)),
    );
    coverageResult.hidden = false;
    viewer.showCoverage(result);
    coverageLayer.checked = true;
    viewer.setLayer("coverage", true);
  } catch (error) {
    coverageResult.replaceChildren(metric("Lỗi", error.message));
    coverageResult.hidden = false;
  } finally {
    coverageButton.disabled = false;
    coverageButton.textContent = label;
  }
});

function renderClash(result) {
  clashList.replaceChildren();
  const volumes = result.cap.filter((row) => row.loai === "giaoTheTich").length;
  const touches = result.cap.length - volumes;
  const problems = result.loi?.length
    ? ` ${result.loi.length} khối không đủ kín hoặc pháp tuyến không nhất quán nên bị bỏ qua.`
    : "";
  if (result.cap.length === 0) {
    clashSummary.hidden = problems.length === 0;
    clashSummary.textContent = problems.trim();
    clashEmpty.hidden = false;
    clashEmpty.textContent = "Không có cặp tán cây và công trình nào tiếp xúc hoặc giao nhau.";
    return;
  }
  clashEmpty.hidden = true;
  clashSummary.hidden = false;
  clashSummary.textContent = `${volumes} cặp giao nhau có phần thể tích chung, ${touches} cặp tiếp xúc biên.${problems}`;
  for (const row of result.cap) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tree-item";
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = row.loai === "giaoTheTich" ? "#d7263d" : "#f4c430";
    const copy = document.createElement("span");
    copy.className = "tree-copy";
    const title = document.createElement("strong");
    title.textContent = `${row.maCay} · ${row.maCongTrinh}`;
    const detail = document.createElement("small");
    detail.textContent = row.nhan;
    copy.append(title, detail);
    button.append(swatch, copy);
    button.addEventListener("click", () => {
      viewer.highlightClash({
        treeId: row.treeId,
        buildingId: row.buildingId,
        color: row.loai === "giaoTheTich" ? 0xd7263d : 0xf4c430,
        focus: row.focus,
      });
      for (const item of clashList.children) item.removeAttribute("aria-current");
      button.setAttribute("aria-current", "true");
    });
    clashList.append(button);
  }
}

clashButton.addEventListener("click", async () => {
  clashButton.disabled = true;
  const label = clashButton.textContent;
  clashButton.textContent = "Đang kiểm tra giao nhau…";
  try {
    renderClash(await readAnalysis("/api/analysis/intersections"));
  } catch (error) {
    clashList.replaceChildren();
    clashEmpty.hidden = true;
    clashSummary.hidden = false;
    clashSummary.textContent = error.message;
  } finally {
    clashButton.disabled = false;
    clashButton.textContent = label;
  }
});

const stage = document.querySelector("#stage");
const toggleBrowser = document.querySelector("#toggle-browser");
toggleBrowser.addEventListener("click", () => {
  const hidden = document.querySelector("#workspace").classList.toggle("browser-hidden");
  toggleBrowser.setAttribute("aria-expanded", String(!hidden));
  toggleBrowser.textContent = hidden ? "Hiện bảng" : "Ẩn bảng";
  viewer.resize();
});
new ResizeObserver(() => viewer.resize()).observe(stage);
viewer.resize();
viewer.start();

function applyPayload(next, { frame = true } = {}) {
  payload = next;
  records.clear();
  for (const tree of payload.trees) records.set(tree.id, tree);
  for (const building of payload.buildings) records.set(building.id, building);
  viewer.setSceneData(payload, { frame });
  treeCount.textContent = `${payload.trees.length} cây · ${payload.buildings.length} công trình`;
  fillStatusOptions(payload.trees);
  renderList();
  if (viewer.selectedId && records.has(viewer.selectedId)) showInfo(viewer.selectedId);
  else if (viewer.selectedId) {
    viewer.clearSelection();
    info.hidden = true;
  }
}

async function reloadScene() {
  const response = await fetch("/api/scene");
  if (!response.ok) throw new Error(`Không tải được cảnh (${response.status})`);
  applyPayload(await response.json(), { frame: false });
}

mountAdmin({
  reloadScene,
  getPayload: () => payload,
  focus(id) {
    if (!id || !records.has(id)) return;
    choose(id, { fly: true });
  },
});

try {
  setLoading("Đang đọc dữ liệu SSM…");
  const response = await fetch("/api/scene");
  if (!response.ok) throw new Error(`Không tải được cảnh (${response.status})`);
  applyPayload(await response.json());
  setLoading("Đang tải nền khuôn viên UIT…");
  try {
    await viewer.loadCampus(payload.campus.modelUrl, payload.campus);
  } catch (error) {
    console.error(error);
    loadingText.textContent = "Không tải được mô hình nền. Cây và công trình SSM vẫn hiển thị.";
    await new Promise((resolve) => setTimeout(resolve, 1600));
  }
  setLoading("");
} catch (error) {
  loadingText.textContent = error.message;
}
