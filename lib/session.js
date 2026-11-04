// Stateless, signed login session cookie. No session store — the cookie
// itself carries the user's identity, HMAC-signed with SESSION_SECRET so it
// can't be forged or edited client-side. Verifying it is just a signature +
// expiry check, no DB round-trip.

import { createHmac, timingSafeEqual } from "node:crypto";

const COOKIE_NAME = "tt_session";
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET isn't set on this server");
  return s;
}

function sign(encoded) {
  return createHmac("sha256", secret()).update(encoded).digest("base64url");
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key) out[key] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function isHttps(req) {
  return req.headers["x-forwarded-proto"] === "https";
}

/** Sets the session cookie. `payload` should NOT include `exp` — this adds it. */
export function setSessionCookie(req, res, payload) {
  const body = { ...payload, exp: Date.now() + SESSION_TTL_MS };
  const encoded = Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  const value = `${encoded}.${sign(encoded)}`;
  const attrs = [`Path=/`, `HttpOnly`, `SameSite=Lax`, `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`];
  if (isHttps(req)) attrs.push("Secure");
  res.setHeader("Set-Cookie", `${COOKIE_NAME}=${value}; ${attrs.join("; ")}`);
}

export function clearSessionCookie(req, res) {
  const attrs = [`Path=/`, `HttpOnly`, `SameSite=Lax`, `Max-Age=0`];
  if (isHttps(req)) attrs.push("Secure");
  res.setHeader("Set-Cookie", `${COOKIE_NAME}=; ${attrs.join("; ")}`);
}

/** Returns the session payload ({ username, role, accountId, displayName, exp }) or null. */
export function readSession(req) {
  const raw = parseCookies(req.headers.cookie)[COOKIE_NAME];
  if (!raw) return null;
  const dot = raw.lastIndexOf(".");
  if (dot === -1) return null;
  const encoded = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);

  let expectedSig;
  try {
    expectedSig = sign(encoded);
  } catch {
    return null; // SESSION_SECRET not configured - fail closed, not open
  }
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!payload.exp || payload.exp < Date.now()) return null;
  return payload;
}

/** Call at the top of a protected API handler. Writes 401 and returns null if there's no valid session. */
export function requireSession(req, res) {
  const session = readSession(req);
  if (!session) {
    res.status(401).json({ error: "Not authenticated" });
    return null;
  }
  return session;
}
