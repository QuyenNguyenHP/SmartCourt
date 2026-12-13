/**
 * Tạo hoặc cập nhật một tài khoản quản trị.
 *   npm run user:add -- <tên đăng nhập hoặc email> <mật khẩu> [owner|manager|reception|accountant] [mã chi nhánh]
 * Tài khoản đã có thì đổi mật khẩu và vai trò. Mặc định vai trò owner (toàn chuỗi).
 */
import { pathToFileURL } from "node:url";
import { db, transaction } from "../src/lib/db";
import { hashPassword, newId } from "../src/lib/crypto";

const ROLES = ["owner", "manager", "reception", "accountant"] as const;
type Role = (typeof ROLES)[number];

export async function upsertUser(login: string, password: string, role: Role = "owner", branchCode?: string) {
  const key = login.trim().toLowerCase();
  if (!key || !password) throw new Error("Thiếu tên đăng nhập hoặc mật khẩu.");
  if (!ROLES.includes(role)) throw new Error(`Vai trò phải là một trong: ${ROLES.join(", ")}`);
  if (process.env.NODE_ENV === "production" && password.length < 12) {
    throw new Error("Môi trường production cần mật khẩu từ 12 ký tự.");
  }
  if (role === "owner" && branchCode) throw new Error("Owner là toàn chuỗi, không gắn chi nhánh.");
  if (role !== "owner" && !branchCode) throw new Error("Vai trò này cần mã chi nhánh (ví dụ A).");

  const conn = db();
  const org = conn.prepare("SELECT id FROM organizations ORDER BY created_at LIMIT 1").get() as { id: string } | undefined;
  if (!org) throw new Error("DB chưa có dữ liệu. Chạy `npm run db:seed` trước.");
  const branch = branchCode
    ? (conn.prepare("SELECT id FROM branches WHERE organization_id = ? AND code = ?").get(org.id, branchCode.toUpperCase()) as
        | { id: string }
        | undefined)
    : undefined;
  if (branchCode && !branch) throw new Error(`Không có chi nhánh ${branchCode}.`);

  const hash = await hashPassword(password);
  const now = new Date().toISOString();
  return transaction((t) => {
    const existing = t.prepare("SELECT id FROM users WHERE email = ?").get(key) as { id: string } | undefined;
    const userId = existing?.id ?? newId();
    if (existing) {
      t.prepare("UPDATE users SET password_hash = ?, is_active = 1 WHERE id = ?").run(hash, userId);
      t.prepare("DELETE FROM memberships WHERE user_id = ?").run(userId);
      t.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
    } else {
      t.prepare("INSERT INTO users (id, email, name, password_hash, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)").run(
        userId,
        key,
        login.trim(),
        hash,
        now,
      );
    }
    t.prepare(
      "INSERT INTO memberships (id, user_id, organization_id, branch_id, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(newId(), userId, org.id, branch?.id ?? null, role, now);
    t.prepare("INSERT INTO audit_logs (id, action, entity, entity_id, data, created_at) VALUES (?, ?, 'user', ?, ?, ?)").run(
      newId(),
      existing ? "user.update" : "user.create",
      userId,
      JSON.stringify({ login: key, role, branch: branchCode ?? null }),
      now,
    );
    return { userId, created: !existing };
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [login, password, role, branch] = process.argv.slice(2);
  upsertUser(login ?? "", password ?? "", (role as Role) ?? "owner", branch)
    .then((r) => console.log(`${r.created ? "Đã tạo" : "Đã cập nhật"} tài khoản ${login} (${role ?? "owner"}${branch ? ` ${branch}` : ""}).`))
    .catch((e: Error) => {
      console.error(e.message);
      process.exit(1);
    });
}
