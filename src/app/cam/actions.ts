"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  codeAttemptsLeft,
  giveConsent,
  lookupCode,
  normalizeCode,
  recordFailedCode,
  startVideo,
  stopVideo,
  takePhoto,
} from "@/lib/camera";
import { BookingError } from "@/lib/schedule";

async function clientKey() {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
}

/** Nhập mã ở /cam. Sai quá 10 lần trong 10 phút thì tạm khóa. */
export async function openCodeAction(form: FormData) {
  const raw = normalizeCode(String(form.get("code") ?? ""));
  const key = await clientKey();
  if (codeAttemptsLeft(key) <= 0) redirect("/cam?e=locked");
  const r = lookupCode(raw);
  if (!r.ok && r.reason === "invalid") {
    recordFailedCode(key);
    redirect("/cam?e=invalid");
  }
  redirect(`/cam/${raw}`);
}

/** Các nút trên bảng điều khiển: mã phải còn hiệu lực ở thời điểm bấm. */
async function withCode(form: FormData, fn: (bookingId: string) => Promise<string>) {
  const raw = normalizeCode(String(form.get("code") ?? ""));
  const r = lookupCode(raw);
  if (!r.ok) redirect(`/cam/${raw}`);
  let q = "";
  try {
    q = `?m=${encodeURIComponent(await fn(r.booking.id))}`;
  } catch (err) {
    if (!(err instanceof BookingError)) throw err;
    q = `?e=${encodeURIComponent(err.message)}`;
  }
  redirect(`/cam/${raw}${q}`);
}

export async function consentAction(form: FormData) {
  await withCode(form, async (id) => {
    giveConsent(id);
    return "Đã bật camera cho lượt chơi này.";
  });
}

export async function startAction(form: FormData) {
  await withCode(form, async (id) => {
    await startVideo(id);
    return "Đang ghi hình.";
  });
}

export async function stopAction(form: FormData) {
  await withCode(form, async (id) => {
    const m = await stopVideo(id);
    return m.status === "READY" ? "Đã lưu video." : "Đã dừng ghi, video đang được lưu.";
  });
}

export async function photoAction(form: FormData) {
  await withCode(form, async (id) => {
    await takePhoto(id);
    return "Đã chụp ảnh.";
  });
}
