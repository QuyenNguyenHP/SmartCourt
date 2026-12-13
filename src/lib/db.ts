import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * SQLite nằm ngay trong thư mục mã nguồn: ./data/smartcourt.db
 * Có thể đổi bằng biến môi trường SMARTCOURT_DB (ví dụ cho môi trường thử).
 */
export const DB_PATH = process.env.SMARTCOURT_DB
  ? path.resolve(process.env.SMARTCOURT_DB)
  : path.join(process.cwd(), "data", "smartcourt.db");

const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations");

function open(): DatabaseSync {
  mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = NORMAL;
  `);
  migrate(db);
  return db;
}

function migrate(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  )`);
  const applied = new Set(
    (db.prepare("SELECT version FROM schema_migrations").all() as { version: string }[]).map(
      (r) => r.version,
    ),
  );
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(sql);
      db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(
        file,
        new Date().toISOString(),
      );
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw new Error(`Migration ${file} thất bại: ${(err as Error).message}`);
    }
  }
}

// Giữ một kết nối duy nhất, kể cả khi Next.js nạp lại module lúc dev.
const g = globalThis as unknown as { __smartcourtDb?: DatabaseSync };

export function db(): DatabaseSync {
  if (!g.__smartcourtDb) g.__smartcourtDb = open();
  return g.__smartcourtDb;
}

/**
 * Chạy fn trong một giao dịch ghi (BEGIN IMMEDIATE): SQLite chỉ có một người ghi
 * tại một thời điểm, nên hai yêu cầu giữ cùng ô sân sẽ được xếp hàng và đúng một
 * yêu cầu thành công nhờ khóa chính của court_slots.
 */
export function transaction<T>(fn: (conn: DatabaseSync) => T): T {
  const conn = db();
  if (conn.isTransaction) return fn(conn);
  conn.exec("BEGIN IMMEDIATE");
  try {
    const result = fn(conn);
    conn.exec("COMMIT");
    return result;
  } catch (err) {
    if (conn.isTransaction) conn.exec("ROLLBACK");
    throw err;
  }
}
