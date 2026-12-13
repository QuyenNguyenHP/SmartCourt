import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { DB_PATH } from "./db";

let cached: string | null = null;

/**
 * Khóa bí mật của máy chủ, dùng để ký liên kết xem đơn.
 * Lấy từ SMARTCOURT_SECRET, nếu không có thì tạo một lần và lưu cạnh DB (data/secret.key).
 */
export function serverSecret(): string {
  if (cached) return cached;
  if (process.env.SMARTCOURT_SECRET) return (cached = process.env.SMARTCOURT_SECRET);
  const file = path.join(path.dirname(DB_PATH), "secret.key");
  if (!existsSync(file)) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, randomBytes(32).toString("base64url"), { flag: "wx" });
  }
  return (cached = readFileSync(file, "utf8").trim());
}
