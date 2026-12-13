"use server";

import { redirect } from "next/navigation";
import { cancelBooking, getBooking, verifyBookingToken } from "@/lib/booking";
import { utcToLocal } from "@/lib/time";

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
