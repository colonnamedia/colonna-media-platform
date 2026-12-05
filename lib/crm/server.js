import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "node:crypto";
export const OWNER_EMAIL = "colonnamedia@gmail.com";
export const hashToken = (value) => createHash("sha256").update(value).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");
export function tokenFrom(req) {
  const token = String(req.headers["x-signing-token"] || "");
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw Object.assign(new Error("Signing link is invalid or expired"), { status: 404 });
  return token;
}
export function configured() {
  return Boolean(
    process.env.CRM_SUPABASE_URL &&
      process.env.CRM_SUPABASE_PUBLISHABLE_KEY &&
      process.env.CRM_SUPABASE_SECRET_KEY &&
      process.env.CRM_ADMIN_USER_ID,
  );
}
export function db() {
  if (!configured())
    throw Object.assign(new Error("CRM setup is not complete"), {
      status: 503,
    });
  return createClient(
    process.env.CRM_SUPABASE_URL,
    process.env.CRM_SUPABASE_SECRET_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
export function assertOrigin(req) {
  if (!["POST", "PATCH", "DELETE"].includes(req.method)) return;
  const origin = req.headers.origin;
  const allowed =
    process.env.CRM_PUBLIC_ORIGIN || "https://www.colonnamedia.com";
  if (origin !== allowed)
    throw Object.assign(new Error("Request origin is not allowed"), {
      status: 403,
    });
}
export async function requireAdmin(req, client = db()) {
  const jwt = String(req.headers.authorization || "").replace(/^Bearer /, "");
  if (!jwt) throw Object.assign(new Error("Please sign in"), { status: 401 });
  const { data, error } = await client.auth.getUser(jwt);
  if (error || !data?.user)
    throw Object.assign(new Error("Please sign in again"), { status: 401 });
  const user = data.user;
  if (
    user.id !== process.env.CRM_ADMIN_USER_ID ||
    user.email?.toLowerCase() !== OWNER_EMAIL ||
    !user.email_confirmed_at
  )
    throw Object.assign(new Error("Access restricted"), { status: 403 });
  const { data: aal, error: aalError } =
    await client.auth.mfa.getAuthenticatorAssuranceLevel(jwt);
  if (aalError || aal?.currentLevel !== "aal2")
    throw Object.assign(
      new Error("Google Authenticator verification is required"),
      { status: 403 },
    );
  return user;
}
export function check(result) {
  if (result.error) throw new Error("Database operation failed");
  return result.data;
}
export function body(req) {
  try {
    const v = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    if (!v || Array.isArray(v) || typeof v !== "object") throw Error();
    return v;
  } catch {
    throw Object.assign(new Error("Invalid request"), { status: 400 });
  }
}
export function headers(res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
}
export function fail(res, e) {
  const status = e.status || (e.name === "ZodError" ? 400 : 500);
  return res.status(status).json({
    error:
      status === 500
        ? "Unable to complete this request. Please try again."
        : e.name === "ZodError"
          ? e.issues.map((i) => i.message).join("; ")
          : e.message,
  });
}
export async function audit(client, entity, id, event, actor, details = {}) {
  check(
    await client
      .from("crm_events")
      .insert({ entity, entity_id: id, event, actor, details }),
  );
}
export async function captureLead(lead, serviceIds = []) {
  if (!configured()) return false;
  const result = await db().rpc("crm_capture_inquiry", {
    payload: lead,
    selected_services: serviceIds,
  });
  if (result.error) {
    console.error("CRM inquiry persistence failed", result.error.code);
    return false;
  }
  return result.data;
}
export async function allRows(client, table) {
  const rows = [];
  const size = 1000;
  for (let offset = 0; ; offset += size) {
    const batch = check(
      await client
        .from(table)
        .select("*")
        .order("created_at", { ascending: false })
        .order("id")
        .range(offset, offset + size - 1),
    );
    rows.push(...batch);
    if (batch.length < size) return rows;
  }
}
