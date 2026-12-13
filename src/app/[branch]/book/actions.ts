"use server";

import { redirect } from "next/navigation";
import { createHold } from "@/lib/booking";
import { BookingError, getBranchBySlug } from "@/lib/schedule";
import { createPaymentRequest } from "@/lib/payments";
import { baseUrl } from "@/lib/base-url";

export type HoldState = { error?: string; code?: string };

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;

export async function holdAction(_prev: HoldState, form: FormData): Promise<HoldState> {
  const get = (k: string) => String(form.get(k) ?? "").trim();
  const branch = getBranchBySlug(get("branch"), { publicOnly: true });
  if (!branch) return { error: "Chi nhánh không tồn tại." };

  const startMin = get("start");
  const dur = Number(get("duration"));
  if (!/^\d{2}:\d{2}$/.test(startMin) || !Number.isInteger(dur) || dur <= 0 || dur > 16 * 60) {
    return { error: "Chọn giờ bắt đầu và thời lượng." };
  }
  const [h, m] = startMin.split(":").map(Number);
  const endTotal = h * 60 + m + dur;
  const end = `${String(Math.floor(endTotal / 60)).padStart(2, "0")}:${String(endTotal % 60).padStart(2, "0")}`;

  const utm: Record<string, string> = {};
  for (const k of UTM_KEYS) {
    const v = get(k).slice(0, 100);
    if (v) utm[k] = v;
  }

  let result;
  try {
    result = createHold({
      branch,
      courtId: get("court"),
      date: get("date"),
      start: startMin,
      end,
      customer: { name: get("name"), phone: get("phone"), email: get("email") || null },
      recordingConsent: form.get("recordingConsent") === "on",
      requestId: get("requestId"),
      source: "web",
      utm,
    });
  } catch (err) {
    if (err instanceof BookingError) return { error: err.message, code: err.code };
    console.error(err);
    return { error: "Có lỗi khi giữ sân. Vui lòng thử lại." };
  }
  // Tạo mã chuyển khoản ngay để khách trả và được xác nhận tự động. Lỗi cổng thanh toán không chặn việc giữ sân:
  // trang đơn có nút tạo lại mã.
  try {
    await createPaymentRequest(result.bookingId, `${await baseUrl()}/booking/${result.bookingId}?t=${result.token}`);
  } catch (err) {
    console.error("[book] Chưa tạo được mã chuyển khoản:", err);
  }
  redirect(`/booking/${result.bookingId}?t=${result.token}`);
}
