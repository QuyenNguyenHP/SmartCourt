import "server-only";
import { headers } from "next/headers";

/** Địa chỉ gốc của trang (để payOS đưa khách quay lại). Ưu tiên PUBLIC_BASE_URL khi chạy thật. */
export async function baseUrl(): Promise<string> {
  const fixed = process.env.PUBLIC_BASE_URL?.replace(/\/+$/, "");
  if (fixed) return fixed;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}
