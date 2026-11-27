/**
 * Phiên quản trị ký HMAC. Tài khoản không nằm trong 6 bảng SSM.
 * Mặc định admin / admin123. Đổi bằng ADMIN_USER, ADMIN_PASSWORD, SESSION_SECRET.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

const COOKIE = "ie402_session";
const MAX_AGE_S = 60 * 60 * 8;

export function adminCredentials() {
  return {
    username: process.env.ADMIN_USER || "admin",
    password: process.env.ADMIN_PASSWORD || "admin123",
  };
}

function secret() {
  return process.env.SESSION_SECRET || "ie402-dev-session";
}

function sign(value) {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function authenticate(username, password) {
  const account = adminCredentials();
  return safeEqual(username ?? "", account.username) && safeEqual(password ?? "", account.password);
}

export function createSession(username) {
  const body = Buffer.from(
    JSON.stringify({ username, role: "admin", exp: Date.now() + MAX_AGE_S * 1000 }),
  ).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function readSession(cookieHeader) {
  const match = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(cookieHeader ?? "");
  if (!match) return null;
  const token = decodeURIComponent(match[1]);
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  const expected = sign(body);
  if (!safeEqual(mac, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (payload?.role !== "admin" || !payload.username || !(payload.exp > Date.now())) return null;
    return payload;
  } catch {
    return null;
  }
}

export function sessionCookie(token) {
  return `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${MAX_AGE_S}`;
}

export function clearSessionCookie() {
  return `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}
