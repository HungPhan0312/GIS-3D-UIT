/**
 * Giao diện quản trị: đăng nhập, danh sách và biểu mẫu cây / công trình.
 * API ghi yêu cầu cookie phiên. Sau mỗi lần ghi, bản đồ tải lại cảnh.
 */

const eyebrow = document.querySelector(".eyebrow");
const openLogin = document.querySelector("#open-login");
const openAdmin = document.querySelector("#open-admin");
const logoutButton = document.querySelector("#logout");
const loginModal = document.querySelector("#login-modal");
const loginForm = document.querySelector("#login-form");
const loginError = document.querySelector("#login-error");
const adminPanel = document.querySelector("#admin");
const adminList = document.querySelector("#admin-list");
const adminAdd = document.querySelector("#admin-add");
const recordModal = document.querySelector("#record-modal");
const recordForm = document.querySelector("#record-form");
const confirmModal = document.querySelector("#confirm-modal");
const confirmForm = document.querySelector("#confirm-form");
const confirmText = document.querySelector("#confirm-text");

const state = { user: null, tab: "trees" };

function show(node, visible) {
  node.hidden = !visible;
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers ?? {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (response.status === 401) {
    state.user = null;
    paintSession();
    throw new Error(body.error || "Cần đăng nhập quản trị");
  }
  if (!response.ok) throw new Error(body.error || `Lỗi ${response.status}`);
  return body;
}

function paintSession() {
  const signedIn = Boolean(state.user);
  show(openLogin, !signedIn);
  show(openAdmin, signedIn);
  show(logoutButton, signedIn);
  eyebrow.textContent = signedIn ? "IE402 · Quản trị" : "IE402 · Người dùng";
  if (!signedIn) show(adminPanel, false);
}

function renderAdmin(getPayload) {
  const payload = getPayload();
  adminList.replaceChildren();
  if (!payload) {
    adminList.textContent = "Đang tải dữ liệu…";
    return;
  }
  const rows = state.tab === "trees" ? payload.trees : payload.buildings;
  adminAdd.textContent = state.tab === "trees" ? "Thêm cây" : "Thêm công trình";
  for (const button of adminPanel.querySelectorAll(".tab")) {
    button.setAttribute("aria-selected", String(button.dataset.tab === state.tab));
  }
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "Chưa có bản ghi.";
    adminList.append(empty);
    return;
  }
  for (const row of rows) {
    const item = document.createElement("div");
    item.className = "tree-item";
    const copy = document.createElement("span");
    copy.className = "tree-copy";
    const title = document.createElement("strong");
    const detail = document.createElement("small");
    if (state.tab === "trees") {
      title.textContent = `${row.maCay} · ${row.loaiCay}`;
      detail.textContent = `${row.tinhTrang} · cao ${Number(row.chieuCao).toFixed(2)} m`;
    } else {
      title.textContent = `${row.maCongTrinh}`;
      detail.textContent = row.tenCongTrinh;
    }
    copy.append(title, detail);
    const actions = document.createElement("span");
    actions.className = "row-actions";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = "Sửa";
    edit.addEventListener("click", () => openForm(row));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Xóa";
    remove.addEventListener("click", () => openConfirm(row));
    actions.append(edit, remove);
    item.append(copy, actions);
    adminList.append(item);
  }
}

function field(name, label, value, { type = "text", required = true, disabled = false, step = "0.01" } = {}) {
  const wrap = document.createElement("label");
  wrap.className = "field";
  const caption = document.createElement("span");
  caption.textContent = label;
  const input = document.createElement("input");
  input.name = name;
  input.type = type;
  input.required = required;
  input.disabled = disabled;
  if (type === "number") input.step = step;
  input.value = value ?? "";
  wrap.append(caption, input);
  return wrap;
}

function openForm(record) {
  const editing = Boolean(record);
  const tree = state.tab === "trees";
  recordForm.replaceChildren();
  const title = document.createElement("h2");
  title.textContent = editing
    ? tree
      ? `Sửa cây ${record.maCay}`
      : `Sửa công trình ${record.maCongTrinh}`
    : tree
      ? "Thêm cây xanh"
      : "Thêm công trình";
  recordForm.append(title);
  const grid = document.createElement("div");
  grid.className = "form-grid";
  if (state.tab === "trees" && (tree || !record)) {
    grid.append(
      field("maCay", "Mã cây", record?.maCay, { disabled: editing }),
      field("loaiCay", "Loài cây", record?.loaiCay ?? ""),
      field("tinhTrang", "Tình trạng", record?.tinhTrang ?? "Sinh trưởng tốt"),
      field("chieuCao", "Chiều cao (m)", record?.chieuCao ?? 8, { type: "number" }),
      field("caoDayTan", "Cao đáy tán (m)", record?.caoDayTan ?? 2, { type: "number" }),
      field("duongKinhThan", "Đường kính thân (m)", record?.duongKinhThan ?? 0.4, { type: "number" }),
      field("banKinhTan", "Bán kính tán (m)", record?.banKinhTan ?? 3, { type: "number" }),
      field("x0", "X0 (m)", record?.x0 ?? 30, { type: "number" }),
      field("y0", "Y0 (m)", record?.y0 ?? 20, { type: "number" }),
      field("z0", "Z0 (m)", record?.z0 ?? 0, { type: "number" }),
    );
    recordForm.dataset.kind = "tree";
    recordForm.dataset.id = record?.maCay ?? "";
  } else {
    grid.append(
      field("maCongTrinh", "Mã công trình", record?.maCongTrinh, { disabled: editing }),
      field("tenCongTrinh", "Tên công trình", record?.tenCongTrinh ?? ""),
      field("cx", "Tâm X (m)", record?.center?.x ?? 30, { type: "number" }),
      field("cy", "Tâm Y (m)", record?.center?.y ?? 20, { type: "number" }),
      field("cz", "Tâm Z (m)", record?.center?.z ?? 6, { type: "number" }),
      field("dai", "Dài theo X (m)", record?.size?.dai ?? 10, { type: "number" }),
      field("rong", "Rộng theo Y (m)", record?.size?.rong ?? 8, { type: "number" }),
      field("cao", "Cao theo Z (m)", record?.size?.cao ?? 12, { type: "number" }),
    );
    recordForm.dataset.kind = "building";
    recordForm.dataset.id = record?.maCongTrinh ?? "";
  }
  const error = document.createElement("p");
  error.className = "form-error";
  error.hidden = true;
  const actions = document.createElement("div");
  actions.className = "form-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "ghost";
  cancel.textContent = "Hủy";
  cancel.addEventListener("click", () => show(recordModal, false));
  const save = document.createElement("button");
  save.type = "submit";
  save.className = "action";
  save.textContent = "Lưu";
  actions.append(cancel, save);
  recordForm.append(grid, error, actions);
  show(recordModal, true);
}

function formData(form) {
  const data = {};
  for (const element of form.elements) {
    if (!element.name || element.disabled) continue;
    data[element.name] = element.type === "number" ? element.value : element.value.trim();
  }
  return data;
}

function treeBody(data, id) {
  return {
    maCay: id || data.maCay,
    loaiCay: data.loaiCay,
    tinhTrang: data.tinhTrang,
    chieuCao: Number(data.chieuCao),
    caoDayTan: Number(data.caoDayTan),
    duongKinhThan: Number(data.duongKinhThan),
    banKinhTan: Number(data.banKinhTan),
    x0: Number(data.x0),
    y0: Number(data.y0),
    z0: Number(data.z0),
  };
}

function buildingBody(data, id) {
  return {
    maCongTrinh: id || data.maCongTrinh,
    tenCongTrinh: data.tenCongTrinh,
    center: { x: Number(data.cx), y: Number(data.cy), z: Number(data.cz) },
    size: { dai: Number(data.dai), rong: Number(data.rong), cao: Number(data.cao) },
  };
}

function openConfirm(record) {
  const tree = state.tab === "trees";
  confirmText.textContent = tree
    ? `Xóa cây ${record.maCay} (${record.loaiCay})? Toàn bộ BODY, FACE và FACE_NODE của cây này sẽ bị xóa.`
    : `Xóa công trình ${record.maCongTrinh} (${record.tenCongTrinh})? Khối hộp SSM của công trình sẽ bị xóa.`;
  confirmForm.dataset.kind = tree ? "tree" : "building";
  confirmForm.dataset.id = tree ? record.maCay : record.maCongTrinh;
  show(confirmModal, true);
}

export function mountAdmin({ reloadScene, getPayload, focus }) {
  paintSession();
  api("/api/auth/me")
    .then((body) => {
      state.user = body.authenticated ? body.username : null;
      paintSession();
    })
    .catch(() => {});

  openLogin.addEventListener("click", () => {
    loginError.hidden = true;
    show(loginModal, true);
  });
  document.querySelector("#login-cancel").addEventListener("click", () => show(loginModal, false));
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    loginError.hidden = true;
    const data = new FormData(loginForm);
    try {
      const body = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: data.get("username"), password: data.get("password") }),
      });
      state.user = body.username;
      paintSession();
      show(loginModal, false);
      loginForm.reset();
      show(adminPanel, true);
      renderAdmin(getPayload);
    } catch (error) {
      loginError.hidden = false;
      loginError.textContent = error.message;
    }
  });

  openAdmin.addEventListener("click", () => {
    show(adminPanel, true);
    renderAdmin(getPayload);
  });
  document.querySelector("#admin-close").addEventListener("click", () => show(adminPanel, false));
  logoutButton.addEventListener("click", async () => {
    await api("/api/auth/logout", { method: "POST", body: "{}" });
    state.user = null;
    paintSession();
    show(adminPanel, false);
    show(recordModal, false);
    show(confirmModal, false);
  });

  for (const button of adminPanel.querySelectorAll(".tab")) {
    button.addEventListener("click", () => {
      state.tab = button.dataset.tab;
      renderAdmin(getPayload);
    });
  }
  adminAdd.addEventListener("click", () => openForm(null));

  recordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const error = recordForm.querySelector(".form-error");
    error.hidden = true;
    const data = formData(recordForm);
    const editing = Boolean(recordForm.dataset.id);
    const kind = recordForm.dataset.kind;
    try {
      if (kind === "tree") {
        const body = treeBody(data, editing ? recordForm.dataset.id : "");
        if (!(body.chieuCao > 0)) throw new Error("ChieuCao phải lớn hơn 0");
        if (!(body.caoDayTan >= 0 && body.caoDayTan < body.chieuCao)) {
          throw new Error("CaoDayTan phải từ 0 đến nhỏ hơn ChieuCao");
        }
        if (!(body.duongKinhThan > 0 && body.banKinhTan > 0)) {
          throw new Error("Đường kính thân và bán kính tán phải lớn hơn 0");
        }
        const url = editing ? `/api/admin/trees/${encodeURIComponent(body.maCay)}` : "/api/admin/trees";
        await api(url, { method: editing ? "PUT" : "POST", body: JSON.stringify(body) });
        await reloadScene();
        focus(`cay:${body.maCay}`);
      } else {
        const body = buildingBody(data, editing ? recordForm.dataset.id : "");
        if (!(body.size.dai > 0 && body.size.rong > 0 && body.size.cao > 0)) {
          throw new Error("Kích thước hộp phải lớn hơn 0");
        }
        const url = editing
          ? `/api/admin/buildings/${encodeURIComponent(body.maCongTrinh)}`
          : "/api/admin/buildings";
        await api(url, { method: editing ? "PUT" : "POST", body: JSON.stringify(body) });
        await reloadScene();
        focus(`ct:${body.maCongTrinh}`);
      }
      show(recordModal, false);
      renderAdmin(getPayload);
    } catch (err) {
      error.hidden = false;
      error.textContent = err.message;
    }
  });

  document.querySelector("#confirm-cancel").addEventListener("click", () => show(confirmModal, false));
  confirmForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const kind = confirmForm.dataset.kind;
    const id = confirmForm.dataset.id;
    const url =
      kind === "tree"
        ? `/api/admin/trees/${encodeURIComponent(id)}`
        : `/api/admin/buildings/${encodeURIComponent(id)}`;
    try {
      await api(url, { method: "DELETE" });
      show(confirmModal, false);
      await reloadScene();
      renderAdmin(getPayload);
    } catch (error) {
      confirmText.textContent = error.message;
    }
  });
}
