"use server";

import { redirect } from "next/navigation";
import { cancelBooking, getBooking, verifyBookingToken } from "@/lib/booking";
import { utcToLocal } from "@/lib/time";
import { canSimulate, createPaymentRequest, simulateTransfer } from "@/lib/payments";
import { BookingError } from "@/lib/schedule";
import { baseUrl } from "@/lib/base-url";
import { checkIn } from "@/lib/recording";

/** "Đổi giờ" trước khi trả tiền: hủy đơn đang giữ và quay lại trang chọn giờ. */
export async function changeTimeAction(form: FormData) {
  const id = String(form.get("id") ?? "");
  const token = String(form.get("t") ?? "");
  if (!verifyBookingToken(id, token)) redirect("/");
  const b = getBooking(id);
  if (!b) redirect("/");
  if (b.status === "HELD") {
    cancelBooking(id, { actorUserId: null, reason: "Khách đổi giờ trước khi thanh toán" });
  }
  const local = utcToLocal(b.starts_at, b.branch.timezone);
  const minutes = (new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 60000;
  redirect(`/${b.branch.slug}/book?date=${local.date}&start=${local.time}&dur=${minutes}`);
}

/** Tạo lại mã chuyển khoản (khi lần tạo lúc giữ sân bị lỗi mạng). */
export async function createPaymentAction(form: FormData) {
  const id = String(form.get("id") ?? "");
  const token = String(form.get("t") ?? "");
  if (!verifyBookingToken(id, token)) redirect("/");
  let error = "";
  try {
    await createPaymentRequest(id, `${await baseUrl()}/booking/${id}?t=${token}`);
  } catch (err) {
    if (!(err instanceof BookingError)) throw err;
    error = "&pay_error=1";
  }
  redirect(`/booking/${id}?t=${token}${error}`);
}

/** Chế độ mô phỏng trên máy dev: coi như khách đã chuyển khoản đúng số tiền. */
export async function simulatePaymentAction(form: FormData) {
  const id = String(form.get("id") ?? "");
  const token = String(form.get("t") ?? "");
  if (!verifyBookingToken(id, token)) redirect("/");
  if (canSimulate()) simulateTransfer(id);
  redirect(`/booking/${id}?t=${token}`);
}

/** Khách check-in trên trang vé: sân camera sẽ bắt đầu ghi khi tới giờ chơi. */
export async function checkInAction(form: FormData) {
  const id = String(form.get("id") ?? "");
  const token = String(form.get("t") ?? "");
  if (!verifyBookingToken(id, token)) redirect("/");
  let error = "";
  try {
    checkIn(id, { by: "customer" });
  } catch (err) {
    if (!(err instanceof BookingError)) throw err;
    error = `&checkin_error=${encodeURIComponent(err.code)}`;
  }
  redirect(`/booking/${id}?t=${token}${error}`);
}
