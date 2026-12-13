import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { db } from "./db";
import { newId, newToken, sha256, verifyPassword } from "./crypto";

export const SESSION_COOKIE = "sc_session";
const SESSION_HOURS = 12;

export type Role = "owner" | "manager" | "reception" | "accountant";

export type Membership = {
  organizationId: string;
  branchId: string | null; // null = toàn chuỗi
  role: Role;
};

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  memberships: Membership[];
};

// ---------- Đăng nhập ----------

// Giới hạn thử sai đơn giản trong bộ nhớ: 5 lần / 15 phút cho mỗi email.
const failures = new Map<string, { count: number; until: number }>();
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

export type LoginResult = { ok: true } | { ok: false; error: string };

export async function login(email: string, password: string): Promise<LoginResult> {
  const key = email.trim().toLowerCase();
  const f = failures.get(key);
  if (f && f.count >= MAX_FAILURES && f.until > Date.now()) {
    return { ok: false, error: "Đăng nhập sai quá nhiều lần. Thử lại sau 15 phút." };
  }

  const user = db()
    .prepare("SELECT id, password_hash FROM users WHERE email = ? AND is_active = 1")
    .get(key) as { id: string; password_hash: string } | undefined;

  // Luôn băm để thời gian phản hồi không lộ email có tồn tại hay không.
  const valid = await verifyPassword(
    password,
    user?.password_hash ?? "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA",
  );

  if (!user || !valid) {
    const next = f && f.until > Date.now() ? f.count + 1 : 1;
    failures.set(key, { count: next, until: Date.now() + LOCK_MS });
    return { ok: false, error: "Tên đăng nhập hoặc mật khẩu không đúng." };
  }
  failures.delete(key);

  const token = newToken();
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_HOURS * 3600 * 1000);
  const ua = (await headers()).get("user-agent")?.slice(0, 200) ?? null;
  db()
    .prepare("INSERT INTO sessions (id, user_id, expires_at, created_at, user_agent) VALUES (?, ?, ?, ?, ?)")
    .run(sha256(token), user.id, expires.toISOString(), now.toISOString(), ua);
  db()
    .prepare("INSERT INTO audit_logs (id, user_id, action, entity, entity_id, created_at) VALUES (?, ?, 'login', 'user', ?, ?)")
    .run(newId(), user.id, user.id, now.toISOString());

  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
  });
  return { ok: true };
}

export async function logout() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) db().prepare("DELETE FROM sessions WHERE id = ?").run(sha256(token));
  store.delete(SESSION_COOKIE);
}

// ---------- Phiên hiện tại ----------

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  await connection(); // phiên phụ thuộc thời điểm hiện tại: luôn đọc theo từng request

  const row = db()
    .prepare(
      `SELECT u.id, u.email, u.name
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ? AND u.is_active = 1`,
    )
    .get(sha256(token), new Date().toISOString()) as
    | { id: string; email: string; name: string }
    | undefined;
  if (!row) return null;

  const memberships = (
    db()
      .prepare("SELECT organization_id, branch_id, role FROM memberships WHERE user_id = ?")
      .all(row.id) as { organization_id: string; branch_id: string | null; role: Role }[]
  ).map((m) => ({ organizationId: m.organization_id, branchId: m.branch_id, role: m.role }));

  return { ...row, memberships };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

// ---------- Phân quyền (luôn kiểm tra phía máy chủ) ----------

export function isOwner(user: CurrentUser): boolean {
  return user.memberships.some((m) => m.role === "owner");
}

/** Vai trò của người dùng tại một chi nhánh; owner có quyền ở mọi chi nhánh trong tổ chức. */
export function roleAt(user: CurrentUser, branch: { id: string; organization_id: string }): Role | null {
  const owner = user.memberships.find((m) => m.role === "owner" && m.organizationId === branch.organization_id);
  if (owner) return "owner";
  return user.memberships.find((m) => m.branchId === branch.id)?.role ?? null;
}

export type AdminBranch = {
  id: string;
  organization_id: string;
  code: string;
  slug: string;
  name: string;
  is_public: number;
  timezone: string;
  role: Role;
};

/** Danh sách chi nhánh người dùng được xem. Mọi trang quản trị lọc qua hàm này. */
export function accessibleBranches(user: CurrentUser): AdminBranch[] {
  const rows = db()
    .prepare(
      `SELECT id, organization_id, code, slug, name, is_public, timezone
       FROM branches WHERE closed_on IS NULL ORDER BY code`,
    )
    .all() as Omit<AdminBranch, "role">[];
  return rows.flatMap((b) => {
    const role = roleAt(user, b);
    return role ? [{ ...b, role }] : [];
  });
}

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Chủ chuỗi",
  manager: "Quản lý",
  reception: "Lễ tân",
  accountant: "Kế toán",
};
