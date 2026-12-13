/**
 * Nạp dữ liệu mẫu cho môi trường thử.
 *   npm run db:seed          -> chỉ nạp nếu DB còn trống
 *   npm run db:reset         -> xóa DB rồi nạp lại
 *
 * Mật khẩu tài khoản thử lấy từ SEED_PASSWORD nếu có, nếu không sẽ sinh ngẫu nhiên.
 * Danh sách tài khoản được ghi vào data/seed-credentials.txt (không đưa lên git).
 */
import { existsSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DB_PATH, db, transaction } from "../src/lib/db";
import { hashPassword, newId, newToken } from "../src/lib/crypto";
import { upsertUser } from "./users";

const reset = process.argv.includes("--reset");

if (reset) {
  for (const suffix of ["", "-wal", "-shm"]) {
    if (existsSync(DB_PATH + suffix)) rmSync(DB_PATH + suffix);
  }
  console.log(`Đã xóa ${DB_PATH}`);
}

const conn = db();
const existing = conn.prepare("SELECT COUNT(*) AS n FROM organizations").get() as { n: number };
if (existing.n > 0) {
  console.log("DB đã có dữ liệu. Dùng `npm run db:reset` nếu muốn nạp lại từ đầu.");
  process.exit(0);
}

const now = new Date().toISOString();
const today = now.slice(0, 10);

type BranchSeed = {
  code: string;
  name: string;
  courts: number;
  isPublic: boolean;
  address: string;
};

const BRANCHES: BranchSeed[] = [
  { code: "A", name: "SmartCourt A", courts: 4, isPublic: true, address: "Địa chỉ chi nhánh A (cập nhật sau)" },
  { code: "B", name: "SmartCourt B", courts: 5, isPublic: false, address: "Địa chỉ chi nhánh B (cập nhật sau)" },
  { code: "C", name: "SmartCourt C", courts: 6, isPublic: false, address: "Địa chỉ chi nhánh C (cập nhật sau)" },
];

type UserSeed = {
  email: string;
  name: string;
  role: "owner" | "manager" | "reception" | "accountant";
  branch: string | null;
};

const USERS: UserSeed[] = [
  { email: "owner@smartcourt.test", name: "Chủ chuỗi", role: "owner", branch: null },
  { email: "manager.a@smartcourt.test", name: "Quản lý A", role: "manager", branch: "A" },
  { email: "manager.b@smartcourt.test", name: "Quản lý B", role: "manager", branch: "B" },
  { email: "reception.a@smartcourt.test", name: "Lễ tân A", role: "reception", branch: "A" },
  { email: "accountant@smartcourt.test", name: "Kế toán A", role: "accountant", branch: "A" },
];

async function main() {
  // Băm mật khẩu trước, ngoài giao dịch.
  const credentials: { email: string; password: string; hash: string }[] = [];
  for (const u of USERS) {
    const password = process.env.SEED_PASSWORD || newToken().slice(0, 14);
    credentials.push({ email: u.email, password, hash: await hashPassword(password) });
  }

  transaction((t) => {
    const orgId = newId();
    t.prepare("INSERT INTO organizations (id, code, name, created_at) VALUES (?, ?, ?, ?)").run(
      orgId,
      "SMARTCOURT",
      "SmartCourt",
      now,
    );

    const branchIds = new Map<string, string>();
    for (const b of BRANCHES) {
      const branchId = newId();
      branchIds.set(b.code, branchId);
      t.prepare(
        `INSERT INTO branches (id, organization_id, code, slug, name, address, hotline, timezone, currency,
           slot_minutes, min_booking_minutes, hold_minutes, is_public, opened_on, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Asia/Ho_Chi_Minh', 'VND', 30, 60, 10, ?, ?, ?)`,
      ).run(branchId, orgId, b.code, b.code.toLowerCase(), b.name, b.address, null, b.isPublic ? 1 : 0, today, now);

      for (let i = 1; i <= b.courts; i++) {
        const nn = String(i).padStart(2, "0");
        t.prepare(
          `INSERT INTO courts (id, branch_id, code, name, sort_order, opened_on, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(newId(), branchId, `${b.code}${nn}`, `Sân ${nn}`, i, today, now);
      }

      // Mở cửa 06:00–22:00 mọi ngày.
      for (let wd = 0; wd <= 6; wd++) {
        t.prepare(
          "INSERT INTO opening_hours (branch_id, weekday, open_time, close_time) VALUES (?, ?, '06:00', '22:00')",
        ).run(branchId, wd);
      }

      // Bảng giá mẫu: trước 18h 100.000đ/giờ, từ 18h 150.000đ/giờ.
      const price = t.prepare(
        `INSERT INTO price_rules (id, branch_id, court_id, weekday, start_time, end_time, price_per_hour,
           valid_from, priority, created_at)
         VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, 0, ?)`,
      );
      price.run(newId(), branchId, "06:00", "18:00", 100_000, today, now);
      price.run(newId(), branchId, "18:00", "22:00", 150_000, today, now);
    }

    for (const [i, u] of USERS.entries()) {
      const userId = newId();
      t.prepare(
        "INSERT INTO users (id, email, name, password_hash, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)",
      ).run(userId, u.email, u.name, credentials[i].hash, now);
      t.prepare(
        `INSERT INTO memberships (id, user_id, organization_id, branch_id, role, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(newId(), userId, orgId, u.branch ? branchIds.get(u.branch)! : null, u.role, now);
    }

    t.prepare(
      "INSERT INTO audit_logs (id, action, entity, data, created_at) VALUES (?, 'seed', 'system', ?, ?)",
    ).run(newId(), JSON.stringify({ branches: BRANCHES.map((b) => b.code) }), now);
  });

  // Tài khoản quản trị nhanh cho máy dev (không tạo khi NODE_ENV=production).
  const devAdmin = process.env.NODE_ENV !== "production";
  if (devAdmin) await upsertUser("admin", "admin", "owner");

  // Chi nhánh A: 2 sân có camera ghi hình, phụ phí 50.000đ/giờ.
  conn
    .prepare(
      "UPDATE courts SET has_camera = 1, camera_fee_per_hour = 50000 WHERE code IN ('A01', 'A02') AND branch_id = (SELECT id FROM branches WHERE code = 'A')",
    )
    .run();

  const credFile = path.join(path.dirname(DB_PATH), "seed-credentials.txt");
  writeFileSync(
    credFile,
    [
      "# Tài khoản thử do scripts/seed.ts tạo. Chỉ dùng cho môi trường thử, không đưa lên git.",
      ...(devAdmin ? ["admin\towner\tadmin"] : []),
      ...credentials.map((c, i) => `${c.email}\t${USERS[i].role}${USERS[i].branch ? ` ${USERS[i].branch}` : ""}\t${c.password}`),
      "",
    ].join("\n"),
  );

  const summary = conn
    .prepare(
      `SELECT b.code, b.is_public, COUNT(c.id) AS courts
       FROM branches b LEFT JOIN courts c ON c.branch_id = b.id
       GROUP BY b.id ORDER BY b.code`,
    )
    .all();
  console.log("Đã nạp dữ liệu mẫu:", summary);
  console.log(`Tài khoản thử: ${credFile}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
