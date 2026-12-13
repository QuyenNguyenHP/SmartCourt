"use server";

import { headers } from "next/headers";
import { lookupBooking } from "@/lib/booking";

const attempts = new Map<string, { count: number; until: number }>();

export async function findTicket(_: unknown, form: FormData) {
  const h = await headers();
  const key = (h.get("x-forwarded-for")?.split(",")[0] || h.get("x-real-ip") || "local").trim();
  const now = Date.now();
  let bucket = attempts.get(key);
  if (!bucket || bucket.until <= now) {
    if (attempts.size >= 5000) {
      for (const [k, v] of attempts) if (v.until <= now) attempts.delete(k);
      if (attempts.size >= 5000) return { error: "Hệ thống đang bận. Vui lòng thử lại sau một phút." };
    }
    bucket = { count: 0, until: now + 60000 };
    attempts.set(key, bucket);
  }
  if (++bucket.count > 15) return { error: "Bạn đã tra cứu nhiều lần. Hãy thử lại sau một phút." };
  const code = form.get("code");
  const ticket = typeof code === "string" && code.length <= 32 ? lookupBooking(code) : null;
  if (!ticket) return { error: "Không tìm thấy đơn. Hãy kiểm tra mã đặt sân trên vé và thử lại." };
  return { ticket };
}
