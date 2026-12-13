"use server";

import { redirect } from "next/navigation";
import { createHold } from "@/lib/booking";
import { BookingError, getBranchBySlug } from "@/lib/schedule";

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
      requestId: get("requestId"),
      source: "web",
      utm,
    });
  } catch (err) {
    if (err instanceof BookingError) return { error: err.message, code: err.code };
    console.error(err);
    return { error: "Có lỗi khi giữ sân. Vui lòng thử lại." };
  }
  redirect(`/booking/${result.bookingId}?t=${result.token}`);
}
