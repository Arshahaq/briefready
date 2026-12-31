import "server-only";
import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual, createHash } from "node:crypto";
import { cookies } from "next/headers";
import { cache } from "react";
import { neon } from "@neondatabase/serverless";

const COOKIE_NAME = "briefready_session";
const SESSION_DAYS = 30;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, 64, SCRYPT_OPTIONS, (error, key) => error ? reject(error) : resolve(key as Buffer));
  });
}

export type AccountRole = "client" | "freelancer";
export type AuthUser = { id: string; email: string; role: AccountRole; displayName: string };

function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("storage_not_configured");
  return neon(url);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return `scrypt$${SCRYPT_OPTIONS.N}$${SCRYPT_OPTIONS.r}$${SCRYPT_OPTIONS.p}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const parts = encoded.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt" || Number(parts[1]) !== SCRYPT_OPTIONS.N || Number(parts[2]) !== SCRYPT_OPTIONS.r || Number(parts[3]) !== SCRYPT_OPTIONS.p) return false;
  try {
    const salt = Buffer.from(parts[4], "base64url");
    const expected = Buffer.from(parts[5], "base64url");
    if (salt.length !== 16 || expected.length !== 64) return false;
    const actual = await deriveKey(password, salt);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export async function createAccount(input: { email: string; password: string; role: AccountRole; displayName: string }): Promise<AuthUser> {
  const id = randomUUID();
  const passwordHash = await hashPassword(input.password);
  const sql = db();
  const rows = await sql`
    INSERT INTO accounts (id, email, password_hash, role, display_name)
    VALUES (${id}::uuid, ${input.email}, ${passwordHash}, ${input.role}, ${input.displayName})
    RETURNING id, email, role, display_name AS "displayName"
  `;
  if (input.role === "freelancer") {
    await sql`INSERT INTO freelancer_profiles (account_id) VALUES (${id}::uuid) ON CONFLICT DO NOTHING`;
  }
  return rows[0] as AuthUser;
}

export async function findAccountByEmail(email: string): Promise<(AuthUser & { passwordHash: string }) | null> {
  const rows = await db()`
    SELECT id, email, role, display_name AS "displayName", password_hash AS "passwordHash"
    FROM accounts WHERE email = ${email} LIMIT 1
  `;
  return (rows[0] as (AuthUser & { passwordHash: string }) | undefined) ?? null;
}

export async function startLoginSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await db()`
    INSERT INTO account_sessions (id, account_id, token_hash, expires_at)
    VALUES (${randomUUID()}::uuid, ${userId}::uuid, ${tokenHash}, ${expiresAt.toISOString()})
  `;
  (await cookies()).set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export const currentUser = cache(async (): Promise<AuthUser | null> => {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token || token.length > 80) return null;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const rows = await db()`
    SELECT a.id, a.email, a.role, a.display_name AS "displayName"
    FROM account_sessions s JOIN accounts a ON a.id = s.account_id
    WHERE s.token_hash = ${tokenHash} AND s.expires_at > now()
    LIMIT 1
  `;
  return (rows[0] as AuthUser | undefined) ?? null;
});

export async function endLoginSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (token && token.length <= 80) {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    await db()`DELETE FROM account_sessions WHERE token_hash = ${tokenHash}`;
  }
  jar.delete(COOKIE_NAME);
}

export function homeForRole(role: AccountRole): string {
  return role === "client" ? "/client" : "/freelancer";
}
