import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { buildBoundary, buildBuildingGroup, buildCoverageLayer, buildTreeGroup, statusColor } from "./ssm-mesh.js";

function easeInOut(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
}

const VIEW_ELEVATION = (26 * Math.PI) / 180;
const VIEW_BEARING = (13 * Math.PI) / 180;
export const SSM_ROTATION_X = -Math.PI / 2;
const GIS_AXIS_Y = 30;

export function gisToWorld(x, y, z) {
  const yOnMap = 2 * GIS_AXIS_Y - y;
  return new THREE.Vector3(x, z, -yOnMap);
}

export function applySsmFrame(group) {
  group.rotation.x = SSM_ROTATION_X;
  group.scale.set(1, -1, 1);
  group.position.set(0, 0, -2 * GIS_AXIS_Y);
}

export function displayAlignment(alignment) {
  return {
    rotationY: -alignment.rotationY,
    scale: {
      x: alignment.scale.x,
      y: alignment.scale.y,
      z: -alignment.scale.z,
    },
    position: {
      x: alignment.position.x,
      y: alignment.position.y,
      z: -2 * GIS_AXIS_Y - alignment.position.z,
    },
  };
}

export function framePose(centerX, centerY, centerZ, span) {
  const distance = Math.max(span, 40) * 1.28;
  const horizontal = distance * Math.cos(VIEW_ELEVATION);
  const height = distance * Math.sin(VIEW_ELEVATION);
  return {
    position: gisToWorld(
      centerX + horizontal * Math.sin(VIEW_BEARING),
      centerY + horizontal * Math.cos(VIEW_BEARING),
      centerZ + height,
    ),
    target: gisToWorld(centerX, centerY, centerZ),
  };
}

export class Viewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.pickables = [];
    this.objects = new Map();
    this.selectedId = null;
    this.flight = null;
    this.onSelect = () => {};
    this.onClashClear = () => {};
    this.clash = null;
    this.clashMarker = null;
    this.layers = {
      campus: true,
      boundary: false,
      trees: true,
      buildings: true,
      wireframe: false,
      coverage: false,
    };

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setClearColor(0xd5e4ee, 1);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(22, 1, 0.2, 4000);
    this.camera.up.set(0, 1, 0);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.zoomToCursor = false;
    this.controls.screenSpacePanning = true;
    this.controls.rotateSpeed = 1;
    this.controls.panSpeed = 1;
    this.controls.zoomSpeed = 1.1;
    this.controls.maxPolarAngle = (88 * Math.PI) / 180;
    this.controls.minPolarAngle = 0.02;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 900;
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    };
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    const hemi = new THREE.HemisphereLight(0xf4f7fb, 0x8d7b63, 1.05);
    hemi.position.set(0, 120, 0);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff6e8, 1.35);
    sun.position.set(-90, 170, 80);
    this.scene.add(sun);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.28));

    this.ssm = new THREE.Group();
    this.ssm.name = "ssm";
    this.ssm.rotation.x = SSM_ROTATION_X;

    this.campusGroup = new THREE.Group();
    this.campusGroup.name = "nen-uit";
    this.boundaryGroup = new THREE.Group();
    this.coverageGroup = new THREE.Group();
    this.coverageGroup.name = "che-phu";
    this.coverageGroup.visible = false;
    this.treeGroup = new THREE.Group();
    this.treeGroup.name = "cay-xanh";
    this.buildingGroup = new THREE.Group();
    this.buildingGroup.name = "cong-trinh";
    this.mapTreeGroup = new THREE.Group();
    this.mapTreeGroup.name = "cay-map";
    this.mapBuildingGroup = new THREE.Group();
    this.mapBuildingGroup.name = "cong-trinh-map";
    this.ssm.add(this.boundaryGroup, this.coverageGroup, this.buildingGroup, this.treeGroup);
    this.scene.add(this.ssm, this.campusGroup, this.mapTreeGroup, this.mapBuildingGroup);
    this.campusMeshes = new Map();
    this.wireGroups = new Map();
    this.payload = null;
    this.campusReady = false;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDown = null;
    this.study = { center: new THREE.Vector3(34, 26, 6), span: 70 };
    const opening = this.studyPose();
    this.camera.position.copy(opening.position);
    this.controls.target.copy(opening.target);

    canvas.addEventListener("contextmenu", (event) => event.preventDefault());
    canvas.addEventListener("pointerdown", (event) => {
      const pan = event.button === 2 || event.shiftKey || event.ctrlKey || event.metaKey;
      this.controls.mouseButtons.LEFT = pan ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
      this.pointerDown = { x: event.clientX, y: event.clientY };
      if (event.button === 0 || event.button === 2) this.canvas.style.cursor = "grabbing";
    }, true);
    canvas.addEventListener("pointerup", (event) => this.onPointerUp(event));
    canvas.addEventListener("pointermove", (event) => this.onPointerMove(event));

    this.northOrigin = new THREE.Vector3();
    this.northTip = new THREE.Vector3();
  }

  resize() {
    const stage = this.canvas.parentElement;
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (width < 1 || height < 1) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  setSceneData(payload, { frame = true } = {}) {
    this.clearClash();
    this.clearGroup(this.coverageGroup);
    this.payload = payload;
    this.clearGroup(this.treeGroup);
    this.clearGroup(this.buildingGroup);
    this.clearGroup(this.boundaryGroup);
    this.clearMapTrees();
    this.clearMapBuildings();
    this.pickables = [];
    this.objects.clear();
    this.wireGroups.clear();

    this.boundaryGroup.add(buildBoundary(payload.studyArea.ring));
    this.boundaryGroup.visible = this.layers.boundary;
    for (const tree of payload.trees) {
      if (tree.source === "map") {
        const wires = buildTreeGroup(tree, { solid: false });
        this.treeGroup.add(wires);
        this.wireGroups.set(tree.id, wires);
        const placeholder = new THREE.Group();
        placeholder.name = tree.maCay;
        placeholder.userData = { id: tree.id, kind: "cay", focus: tree.focus, source: "map" };
        this.objects.set(tree.id, placeholder);
      } else {
        const group = buildTreeGroup(tree, { solid: true });
        this.treeGroup.add(group);
        this.objects.set(tree.id, group);
        this.collectPickables(group);
      }
    }
    for (const building of payload.buildings) {
      if (building.source === "map") {
        const wires = buildBuildingGroup(building, { solid: false });
        wires.visible = this.layers.buildings;
        this.buildingGroup.add(wires);
        this.wireGroups.set(building.id, wires);
        const placeholder = new THREE.Group();
        placeholder.name = building.maCongTrinh;
        placeholder.userData = {
          id: building.id,
          kind: "congTrinh",
          focus: building.focus,
          source: "map",
        };
        this.objects.set(building.id, placeholder);
      } else {
        const group = buildBuildingGroup(building, { solid: true });
        group.visible = this.layers.buildings;
        this.buildingGroup.add(group);
        this.objects.set(building.id, group);
        this.collectPickables(group);
      }
    }
    this.applyWireframe();
    this.treeGroup.visible = this.layers.trees;
    this.buildingGroup.visible = this.layers.buildings;
    if (this.campusReady) this.bindCampusPicks(payload);
    if (frame) this.frameStudy(payload.studyArea.ring, false);
  }

  collectPickables(group) {
    group.traverse((child) => {
      if (child.isMesh && child.name !== "ssm-wire" && child.userData.id) {
        this.pickables.push(child);
      }
    });
  }

  clearGroup(group) {
    for (const child of [...group.children]) {
      child.traverse((node) => {
        node.geometry?.dispose?.();
        if (Array.isArray(node.material)) node.material.forEach((material) => material.dispose?.());
        else node.material?.dispose?.();
      });
      group.remove(child);
    }
  }

  async loadCampus(url, alignment) {
    if (this.campusReady) {
      if (this.payload) this.bindCampusPicks(this.payload);
      return;
    }
    const gltf = await new Promise((resolve, reject) => {
      new GLTFLoader().load(url, resolve, undefined, reject);
    });
    const rig = new THREE.Group();
    rig.name = "campus-rig";
    const shown = displayAlignment(alignment);
    rig.rotation.y = shown.rotationY;
    rig.scale.set(shown.scale.x, shown.scale.y, shown.scale.z);
    rig.position.set(shown.position.x, shown.position.y, shown.position.z);
    rig.add(gltf.scene);
    rig.updateMatrixWorld(true);
    gltf.scene.traverse((node) => {
      if (!node.isMesh) return;
      node.raycast = () => {};
      node.castShadow = false;
      node.receiveShadow = false;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        if (material) material.side = THREE.DoubleSide;
      }
      if (node.geometry?.index && node.material?.name && !Array.isArray(node.material)) {
        node.userData.baseIndex = Array.from(node.geometry.index.array);
        this.campusMeshes.set(node.material.name, node);
      }
    });
    this.campusGroup.add(rig);
    this.campusGroup.updateMatrixWorld(true);
    this.campusGroup.visible = this.layers.campus;
    this.campusReady = true;
    if (this.payload) this.bindCampusPicks(this.payload);
  }

  clearMapBuildings() {
    for (const child of [...this.mapBuildingGroup.children]) {
      child.traverse((node) => {
        node.geometry?.dispose?.();
        if (node.material?.userData?.clonedForTree) node.material.dispose?.();
      });
      this.mapBuildingGroup.remove(child);
    }
  }

  clearMapTrees() {
    for (const child of [...this.mapTreeGroup.children]) {
      child.traverse((node) => {
        node.geometry?.dispose?.();
        if (node.material?.userData?.clonedForTree) node.material.dispose?.();
      });
      this.mapTreeGroup.remove(child);
    }
  }

  restoreCampusIndexes() {
    for (const mesh of this.campusMeshes.values()) {
      const base = mesh.userData.baseIndex;
      if (base) mesh.geometry.setIndex(base.slice());
    }
  }

  stripTriangles(mesh, drop) {
    const base = mesh.userData.baseIndex;
    const kept = [];
    for (let triangle = 0; triangle < base.length / 3; triangle++) {
      if (drop.has(triangle)) continue;
      const offset = triangle * 3;
      kept.push(base[offset], base[offset + 1], base[offset + 2]);
    }
    mesh.geometry.setIndex(kept);
  }

  /** Cây đã tách luôn bị gỡ khỏi nền. Tòa B/C giữ nguyên mesh map.glb khi lớp công trình đang bật. */
  applyCampusMask() {
    this.restoreCampusIndexes();
    const drop = new Map();
    const absorb = (source) => {
      if (!source) return;
      for (const [name, triangles] of source) {
        if (!drop.has(name)) drop.set(name, new Set());
        const target = drop.get(name);
        for (const triangle of triangles) target.add(triangle);
      }
    };
    absorb(this.treeDrops);
    absorb(this.hiddenBuildingDrops);
    if (!this.layers.buildings) absorb(this.buildingDrops);
    for (const [name, mesh] of this.campusMeshes) {
      const triangles = drop.get(name);
      if (triangles?.size) this.stripTriangles(mesh, triangles);
    }
  }

  bakeTreeGeometry(source, triangles, anchor) {
    const baseWorld = gisToWorld(anchor.x0, anchor.y0, anchor.z0);
    const position = source.geometry.attributes.position;
    const normal = source.geometry.attributes.normal;
    const uv = source.geometry.attributes.uv;
    const index = source.userData.baseIndex;
    const positions = new Float32Array(triangles.length * 9);
    const normals = new Float32Array(triangles.length * 9);
    const uvs = uv ? new Float32Array(triangles.length * 6) : null;
    const vertex = new THREE.Vector3();
    const normalVector = new THREE.Vector3();
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(source.matrixWorld);
    let written = 0;
    let uvWritten = 0;
    for (const triangle of triangles) {
      for (let corner = 0; corner < 3; corner++) {
        const vertexIndex = index[triangle * 3 + corner];
        vertex.fromBufferAttribute(position, vertexIndex).applyMatrix4(source.matrixWorld);
        positions[written] = vertex.x - baseWorld.x;
        positions[written + 1] = vertex.y - baseWorld.y;
        positions[written + 2] = vertex.z - baseWorld.z;
        if (normal) {
          normalVector.fromBufferAttribute(normal, vertexIndex).applyMatrix3(normalMatrix).normalize();
          normals[written] = normalVector.x;
          normals[written + 1] = normalVector.y;
          normals[written + 2] = normalVector.z;
        }
        if (uvs) {
          uvs[uvWritten++] = uv.getX(vertexIndex);
          uvs[uvWritten++] = uv.getY(vertexIndex);
        }
        written += 3;
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    if (uvs) geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    return geometry;
  }

  paintCanopy(material, tinhTrang) {
    if (!material?.color) return;
    if (!material.userData.baseColor) material.userData.baseColor = material.color.clone();
    if (!tinhTrang || tinhTrang === "Sinh trưởng tốt") material.color.copy(material.userData.baseColor);
    else material.color.set(statusColor(tinhTrang));
  }

  placeMapTree(group, anchor, tree) {
    const sxy = anchor.banKinhTan > 0 ? tree.banKinhTan / anchor.banKinhTan : 1;
    const sz = anchor.chieuCao > 0 ? tree.chieuCao / anchor.chieuCao : 1;
    group.scale.set(sxy, sz, sxy);
    group.position.copy(gisToWorld(tree.x0, tree.y0, tree.z0));
    group.userData.focus = tree.focus ?? [tree.x0, tree.y0, tree.z0 + tree.chieuCao * 0.45];
    group.userData.id = tree.id;
    group.userData.mapAnchor = anchor;
    group.userData.source = "map";
  }

  absorbTriangles(dropByMaterial, parts) {
    for (const part of parts ?? []) {
      if (!dropByMaterial.has(part.material)) dropByMaterial.set(part.material, new Set());
      const drop = dropByMaterial.get(part.material);
      for (const triangle of part.triangles) drop.add(triangle);
    }
  }

  bindCampusPicks(payload) {
    this.pickables = this.pickables.filter(
      (mesh) => !this.isUnder(mesh, this.mapTreeGroup) && !this.isUnder(mesh, this.mapBuildingGroup),
    );
    this.clearMapTrees();
    this.clearMapBuildings();
    const bindings = payload.mapBindings ?? [];
    const records = new Map(payload.trees.map((tree) => [tree.maCay, tree]));
    const dropByMaterial = new Map();
    for (const binding of bindings) this.absorbTriangles(dropByMaterial, binding.parts);
    this.treeDrops = dropByMaterial;
    this.buildingDrops = new Map();
    this.hiddenBuildingDrops = new Map();
    for (const binding of payload.buildingBindings ?? []) {
      this.absorbTriangles(binding.active ? this.buildingDrops : this.hiddenBuildingDrops, binding.parts);
    }
    this.applyCampusMask();

    for (const binding of bindings) {
      if (!binding.active) continue;
      const record = records.get(binding.maCay);
      if (!record) continue;
      const holder = new THREE.Group();
      holder.name = binding.maCay;
      holder.userData = {
        id: record.id,
        kind: "cay",
        source: "map",
        focus: record.focus,
        mapAnchor: binding.anchor,
      };
      for (const part of binding.parts ?? []) {
        const source = this.campusMeshes.get(part.material);
        if (!source || !part.triangles?.length) continue;
        const material = source.material.clone();
        material.userData.clonedForTree = true;
        material.side = THREE.DoubleSide;
        if (part.material !== "Color_C08") this.paintCanopy(material, record.tinhTrang);
        const mesh = new THREE.Mesh(this.bakeTreeGeometry(source, part.triangles, binding.anchor), material);
        mesh.userData = {
          id: record.id,
          kind: "cay",
          bodyType: part.material === "Color_C08" ? "THAN" : "TAN",
          focus: record.focus,
        };
        holder.add(mesh);
      }
      this.placeMapTree(holder, binding.anchor, record);
      holder.visible = this.layers.trees;
      this.mapTreeGroup.add(holder);
      this.objects.set(record.id, holder);
      this.collectPickables(holder);
    }
    this.mapTreeGroup.visible = this.layers.trees;

    const buildingRecords = new Map(payload.buildings.map((building) => [building.maCongTrinh, building]));
    const worldOrigin = { x0: 0, y0: 0, z0: 0 };
    for (const binding of payload.buildingBindings ?? []) {
      if (!binding.active) continue;
      const record = buildingRecords.get(binding.maCongTrinh);
      if (!record) continue;
      const holder = new THREE.Group();
      holder.name = binding.maCongTrinh;
      holder.position.copy(gisToWorld(0, 0, 0));
      holder.userData = {
        id: record.id,
        kind: "congTrinh",
        source: "map",
        focus: record.focus,
        maCongTrinh: record.maCongTrinh,
      };
      for (const part of binding.parts ?? []) {
        const source = this.campusMeshes.get(part.material);
        if (!source || !part.triangles?.length) continue;
        const material = source.material.clone();
        material.userData.clonedForTree = true;
        material.colorWrite = false;
        material.depthWrite = false;
        material.depthTest = false;
        const mesh = new THREE.Mesh(this.bakeTreeGeometry(source, part.triangles, worldOrigin), material);
        mesh.userData = {
          id: record.id,
          kind: "congTrinh",
          focus: record.focus,
          maCongTrinh: record.maCongTrinh,
        };
        holder.add(mesh);
      }
      holder.visible = this.layers.buildings;
      this.mapBuildingGroup.add(holder);
      this.objects.set(record.id, holder);
      this.collectPickables(holder);
    }
    this.mapBuildingGroup.visible = this.layers.buildings;
    if (this.selectedId) this.paint(this.selectedId, true);
  }

  isUnder(node, ancestor) {
    let parent = node?.parent;
    while (parent) {
      if (parent === ancestor) return true;
      parent = parent.parent;
    }
    return false;
  }

  removePickables(group) {
    const drop = new Set();
    group?.traverse?.((node) => {
      if (node.isMesh) drop.add(node);
    });
    if (drop.size) this.pickables = this.pickables.filter((mesh) => !drop.has(mesh));
  }

  rebuildWires(tree, { solid }) {
    const previous = this.wireGroups.get(tree.id);
    if (previous) {
      this.treeGroup.remove(previous);
      previous.traverse((node) => {
        node.geometry?.dispose?.();
        node.material?.dispose?.();
      });
    }
    if (solid) return;
    const wires = buildTreeGroup(tree, { solid: false });
    wires.visible = this.layers.trees;
    this.treeGroup.add(wires);
    this.wireGroups.set(tree.id, wires);
    this.applyWireframe();
  }

  /**
   * Cây map.glb: ẩn mesh gốc. Cây SSM: gỡ khối đặc.
   * Bản ghi CSDL do phân hệ quản trị xóa riêng.
   */
  dropTree(id) {
    const group = this.objects.get(id);
    this.removePickables(group);
    if (group?.userData?.source === "map") {
      if (group.parent) group.visible = false;
    } else if (group?.parent) {
      this.treeGroup.remove(group);
      this.objects.delete(id);
    }
    const wires = this.wireGroups.get(id);
    if (wires) {
      this.treeGroup.remove(wires);
      this.wireGroups.delete(id);
    }
    if (this.selectedId === id) this.clearSelection();
  }

  /**
   * Sửa cây có sẵn: tịnh tiến/scale mesh map.glb và dựng lại khung SSM.
   * Thêm cây chưa có trong map.glb: dựng khối THAN/TAN từ BODY.
   */
  syncTree(tree) {
    const existing = this.objects.get(tree.id);
    if (tree.source === "map" && existing?.userData?.mapAnchor) {
      existing.visible = this.layers.trees;
      this.placeMapTree(existing, existing.userData.mapAnchor, tree);
      for (const child of existing.children) {
        if (!child.isMesh) continue;
        child.userData.focus = existing.userData.focus;
        if (child.userData.bodyType !== "THAN") {
          const materials = Array.isArray(child.material) ? child.material : [child.material];
          for (const material of materials) this.paintCanopy(material, tree.tinhTrang);
        }
      }
      this.rebuildWires(tree, { solid: false });
      this.removePickables(existing);
      this.collectPickables(existing);
      return;
    }
    this.dropTree(tree.id);
    const group = buildTreeGroup(tree, { solid: true });
    group.visible = this.layers.trees;
    this.treeGroup.add(group);
    this.objects.set(tree.id, group);
    this.collectPickables(group);
    this.applyWireframe();
  }

  setLayer(name, visible) {
    this.layers[name] = visible;
    if (name === "campus") this.campusGroup.visible = visible;
    if (name === "boundary") this.boundaryGroup.visible = visible;
    if (name === "coverage") this.coverageGroup.visible = visible;
    if (name === "trees") {
      this.treeGroup.visible = visible;
      this.mapTreeGroup.visible = visible;
    }
    if (name === "buildings") {
      this.buildingGroup.visible = visible;
      this.mapBuildingGroup.visible = visible;
      this.applyCampusMask();
    }
    if (name === "wireframe") this.applyWireframe();
  }

  applyWireframe() {
    const show = this.layers.wireframe;
    for (const group of [this.treeGroup, this.buildingGroup]) {
      group.traverse((node) => {
        if (node.name === "ssm-wire") node.visible = show;
      });
    }
  }

  frameStudy(ring, animate) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [x, y] of ring) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const span = Math.max(maxX - minX, maxY - minY, 40);
    this.study.center.set(centerX, centerY, 6);
    this.study.span = span;
    const pose = this.studyPose();
    if (animate) this.fly(pose.position, pose.target);
    else this.snap(pose.position, pose.target);
  }

  studyPose() {
    const { center, span } = this.study;
    return framePose(center.x, center.y, center.z, span * 8.4);
  }

  snap(position, target) {
    this.flight = null;
    this.camera.position.copy(position);
    this.controls.target.copy(target);
    this.controls.update();
  }

  fly(position, target) {
    this.flight = {
      started: performance.now(),
      duration: 900,
      fromPos: this.camera.position.clone(),
      toPos: position.clone(),
      fromTarget: this.controls.target.clone(),
      toTarget: target.clone(),
    };
  }

  flyToObject(id) {
    const group = this.objects.get(id);
    if (!group) return;
    const focus = group.userData.focus ?? [0, 0, 0];
    const distance = 55;
    const horizontal = distance * Math.cos(VIEW_ELEVATION);
    const height = distance * Math.sin(VIEW_ELEVATION);
    this.fly(
      gisToWorld(focus[0] - 6, focus[1] - horizontal, focus[2] + height),
      gisToWorld(focus[0], focus[1], focus[2]),
    );
  }

  resetView() {
    const pose = this.studyPose();
    this.fly(pose.position, pose.target);
  }

  showCoverage(result) {
    this.clearGroup(this.coverageGroup);
    const cover = buildCoverageLayer(result?.chePhu, { color: 0x1aa6a6, opacity: 0.42, z: 0.62 });
    const overlap = buildCoverageLayer(result?.chongLap, { color: 0x0a4f48, opacity: 0.8, z: 0.92 });
    if (cover) this.coverageGroup.add(cover);
    if (overlap) this.coverageGroup.add(overlap);
  }

  flyToFocus(focus, span = 16) {
    if (!focus) return;
    const pose = framePose(focus[0], focus[1], focus[2] ?? 4, span);
    this.fly(pose.position, pose.target);
  }

  highlightClash({ treeId, buildingId, color, focus }) {
    this.clearClash();
    this.clearSelection();
    this.clash = { treeId, buildingId };
    this.tint(treeId, color);
    this.tint(buildingId, color);
    this.setClashMarker(focus, color);
    this.flyToFocus(focus);
  }

  clearClash() {
    if (!this.clash && !this.clashMarker) return;
    if (this.clash) {
      this.tint(this.clash.treeId, null);
      this.tint(this.clash.buildingId, null);
      this.clash = null;
    }
    if (this.clashMarker) {
      this.ssm.remove(this.clashMarker);
      this.clashMarker.geometry?.dispose?.();
      this.clashMarker.material?.dispose?.();
      this.clashMarker = null;
    }
    this.onClashClear();
  }

  setClashMarker(focus, color) {
    if (!focus) return;
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.7, 18, 12),
      new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 }),
    );
    marker.position.set(focus[0], focus[1], focus[2]);
    marker.renderOrder = 8;
    marker.raycast = () => {};
    this.ssm.add(marker);
    this.clashMarker = marker;
  }

  tint(id, color) {
    this.tintGroup(this.objects.get(id), color);
    this.tintGroup(this.wireGroups.get(id), color);
  }

  tintGroup(group, color) {
    if (!group) return;
    group.traverse((node) => {
      if (!node.isMesh || !node.material) return;
      if (node.name === "ssm-wire") node.visible = color == null ? this.layers.wireframe : true;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        if (color == null) {
          if (material.userData.clashEmissive) {
            material.emissive.copy(material.userData.clashEmissive);
            material.emissiveIntensity = material.userData.clashIntensity ?? 0;
            delete material.userData.clashEmissive;
            delete material.userData.clashIntensity;
          }
          if (material.userData.clashColor) {
            material.color.copy(material.userData.clashColor);
            delete material.userData.clashColor;
          }
          if (node.userData.clashOpacity != null && material.transparent) {
            material.opacity = node.userData.clashOpacity;
            delete node.userData.clashOpacity;
          }
          continue;
        }
        if (material.color && !material.userData.clashColor) material.userData.clashColor = material.color.clone();
        if (material.color) material.color.set(color);
        if (material.emissive) {
          if (!material.userData.clashEmissive) {
            material.userData.clashEmissive = material.emissive.clone();
            material.userData.clashIntensity = material.emissiveIntensity;
          }
          material.emissive.set(color);
          material.emissiveIntensity = 0.55;
        }
        if (material.transparent && node.userData.baseOpacity != null && node.userData.clashOpacity == null) {
          node.userData.clashOpacity = material.opacity;
          material.opacity = Math.min(0.88, node.userData.baseOpacity + 0.35);
        }
      }
    });
  }

  select(id) {
    this.clearClash();
    if (this.selectedId === id) return;
    this.paint(this.selectedId, false);
    this.selectedId = id;
    this.paint(id, true);
  }

  clearSelection() {
    this.paint(this.selectedId, false);
    this.selectedId = null;
  }

  paint(id, active) {
    const group = id ? this.objects.get(id) : null;
    if (!group) return;
    group.traverse((node) => {
      if (!node.isMesh || node.name === "ssm-wire" || !node.material?.emissive) return;
      node.material.emissive.set(active ? 0xffb703 : 0x000000);
      node.material.emissiveIntensity = active ? 0.7 : 0;
      if (node.userData.baseOpacity != null && node.material.transparent) {
        node.material.opacity = active ? Math.min(0.82, node.userData.baseOpacity + 0.28) : node.userData.baseOpacity;
      }
    });
  }

  onPointerUp(event) {
    if (!this.pointerDown) return;
    const moved = Math.hypot(event.clientX - this.pointerDown.x, event.clientY - this.pointerDown.y);
    this.pointerDown = null;
    if (moved > 5) return;
    const hit = this.intersect(event);
    if (!hit) {
      this.clearClash();
      this.clearSelection();
      this.onSelect(null);
      return;
    }
    const id = hit.object.userData.id;
    this.select(id);
    this.onSelect({
      id,
      bodyType: hit.object.userData.bodyType,
    });
  }

  onPointerMove(event) {
    if (this.pointerDown) {
      this.canvas.style.cursor = "grabbing";
      return;
    }
    const hit = this.intersect(event);
    this.canvas.style.cursor = hit ? "pointer" : "grab";
  }

  intersect(event) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    const hit = hits[0];
    if (!hit || this.campusBlocks(hit.distance)) return null;
    return hit;
  }

  campusBlocks(distance) {
    const found = [];
    for (const mesh of this.campusMeshes.values()) {
      THREE.Mesh.prototype.raycast.call(mesh, this.raycaster, found);
      if (found.some((item) => item.distance < distance - 0.25)) return true;
    }
    return false;
  }

  northAngle() {
    this.northOrigin.copy(this.controls.target);
    this.northTip.copy(this.controls.target).add(new THREE.Vector3(0, 0, 8));
    this.northOrigin.project(this.camera);
    this.northTip.project(this.camera);
    return Math.atan2(this.northTip.x - this.northOrigin.x, this.northTip.y - this.northOrigin.y);
  }

  start() {
    const loop = (now) => {
      if (this.flight) {
        const t = Math.min(1, (now - this.flight.started) / this.flight.duration);
        const k = easeInOut(t);
        this.camera.position.lerpVectors(this.flight.fromPos, this.flight.toPos, k);
        this.controls.target.lerpVectors(this.flight.fromTarget, this.flight.toTarget, k);
        if (t >= 1) this.flight = null;
      }
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      if (this.onFrame) this.onFrame(this.northAngle());
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}
