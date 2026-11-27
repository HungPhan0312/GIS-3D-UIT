import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { coverageFromDatabase } from "../analysis/coverage.js";
import { intersectionsFromDatabase } from "../analysis/intersect3d.js";
import { dbPath, isMainModule, openDatabase, projectRoot } from "../db/connection.js";
import {
  AdminError,
  createBuilding,
  createTree,
  editBuilding,
  editTree,
  removeBuilding,
  removeTree,
} from "./admin.js";
import { authenticate, clearSessionCookie, createSession, readSession, sessionCookie } from "./auth.js";
import { SsmValidationError } from "../geometry/validate.js";
import { buildScenePayload } from "./scene-data.js";

const port = Number(process.env.PORT) || 4173;
const publicRoot = path.join(projectRoot, "public");
const threeRoot = path.join(projectRoot, "node_modules", "three");

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".glb": "model/gltf-binary",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function contentType(file) {
  return types[path.extname(file).toLowerCase()] ?? "application/octet-stream";
}

function resolveUnder(root, urlPath) {
  const relative = decodeURIComponent(urlPath).replace(/^\/+/, "");
  const file = path.resolve(root, relative);
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  return file;
}

function sendFile(res, file) {
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Không tìm thấy tệp");
      return;
    }
    res.writeHead(200, {
      "Content-Type": contentType(file),
      "Content-Length": stat.size,
      "Cache-Control": file.endsWith(".glb") ? "public, max-age=3600" : "no-cache",
    });
    fs.createReadStream(file).pipe(res);
  });
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new AdminError("Nội dung yêu cầu quá lớn"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new AdminError("JSON không hợp lệ"));
      }
    });
    req.on("error", reject);
  });
}

function statusOf(error) {
  if (error instanceof AdminError) return error.status;
  if (error instanceof SsmValidationError || error.name === "AnalysisInputError") return 400;
  return 500;
}

async function dispatch(req, res, database) {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const { pathname } = url;
  const admin = readSession(req.headers.cookie);

  if (pathname === "/api/auth/me" && req.method === "GET") {
    sendJson(res, 200, admin ? { authenticated: true, username: admin.username } : { authenticated: false });
    return;
  }
  if (pathname === "/api/auth/login" && req.method === "POST") {
    const body = await readBody(req);
    const username = String(body.username ?? "").trim();
    if (!authenticate(username, body.password ?? "")) {
      sendJson(res, 401, { error: "Sai tài khoản hoặc mật khẩu" });
      return;
    }
    res.setHeader("Set-Cookie", sessionCookie(createSession(username)));
    sendJson(res, 200, { authenticated: true, username });
    return;
  }
  if (pathname === "/api/auth/logout" && req.method === "POST") {
    res.setHeader("Set-Cookie", clearSessionCookie());
    sendJson(res, 200, { authenticated: false });
    return;
  }

  if (pathname === "/api/scene" && (req.method === "GET" || req.method === "HEAD")) {
    sendJson(res, 200, buildScenePayload(database));
    return;
  }
  if (
    (pathname === "/api/analysis/coverage" || pathname === "/api/analysis/intersections") &&
    (req.method === "GET" || req.method === "HEAD")
  ) {
    const body =
      pathname === "/api/analysis/coverage" ? coverageFromDatabase(database) : intersectionsFromDatabase(database);
    sendJson(res, 200, body);
    return;
  }

  const treeMatch = pathname.match(/^\/api\/admin\/trees\/([^/]+)$/);
  const buildingMatch = pathname.match(/^\/api\/admin\/buildings\/([^/]+)$/);
  if (pathname === "/api/admin/trees" || treeMatch || pathname === "/api/admin/buildings" || buildingMatch) {
    if (!admin) {
      sendJson(res, 401, { error: "Cần đăng nhập quản trị" });
      return;
    }
    if (pathname === "/api/admin/trees" && req.method === "POST") {
      sendJson(res, 201, createTree(database, await readBody(req)));
      return;
    }
    if (treeMatch && req.method === "PUT") {
      sendJson(res, 200, editTree(database, decodeURIComponent(treeMatch[1]), await readBody(req)));
      return;
    }
    if (treeMatch && req.method === "DELETE") {
      sendJson(res, 200, removeTree(database, decodeURIComponent(treeMatch[1])));
      return;
    }
    if (pathname === "/api/admin/buildings" && req.method === "POST") {
      sendJson(res, 201, createBuilding(database, await readBody(req)));
      return;
    }
    if (buildingMatch && req.method === "PUT") {
      sendJson(res, 200, editBuilding(database, decodeURIComponent(buildingMatch[1]), await readBody(req)));
      return;
    }
    if (buildingMatch && req.method === "DELETE") {
      sendJson(res, 200, removeBuilding(database, decodeURIComponent(buildingMatch[1])));
      return;
    }
    res.writeHead(405, { Allow: "POST, PUT, DELETE" });
    res.end();
    return;
  }

  if (pathname.startsWith("/api/")) {
    sendJson(res, 404, { error: "Không có API này" });
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" });
    res.end();
    return;
  }
  if (pathname === "/vendor/three" || pathname.startsWith("/vendor/three/")) {
    const file = resolveUnder(threeRoot, pathname.slice("/vendor/three/".length));
    if (!file) {
      res.writeHead(403);
      res.end();
      return;
    }
    sendFile(res, file);
    return;
  }
  const requested = pathname === "/" ? "/index.html" : pathname;
  const file = resolveUnder(publicRoot, requested);
  if (!file) {
    res.writeHead(403);
    res.end();
    return;
  }
  sendFile(res, file);
}

export function startServer(database) {
  return http.createServer((req, res) => {
    dispatch(req, res, database).catch((error) => {
      if (res.headersSent) return;
      sendJson(res, statusOf(error), { error: error.message || "Lỗi máy chủ" });
    });
  });
}

if (isMainModule(import.meta.url)) {
  if (!fs.existsSync(dbPath)) {
    console.error("Chưa có cơ sở dữ liệu. Chạy: npm run db:setup");
    process.exit(1);
  }
  const db = openDatabase();
  const server = startServer(db);
  server.listen(port, () => {
    console.log(`Bản đồ 3D: http://localhost:${port}`);
  });
}
