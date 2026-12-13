"use server";

import { refresh } from "next/cache";
import { cancelBooking, confirmBooking, getBooking } from "@/lib/booking";
import { requireUser, roleAt, type Role } from "@/lib/auth";
import { BookingError } from "@/lib/schedule";

export type AdminActionState = { error?: string; ok?: string };

const CAN_EDIT_BOOKINGS: Role[] = ["owner", "manager", "reception"];

/** Kiểm tra quyền trên chi nhánh của đơn, không tin dữ liệu gửi từ trình duyệt. */
async function authorize(bookingId: string) {
  const user = await requireUser();
  const booking = getBooking(bookingId);
  if (!booking) throw new BookingError("NOT_FOUND", "Không tìm thấy đơn.");
  const role = roleAt(user, booking.branch);
  if (!role || !CAN_EDIT_BOOKINGS.includes(role)) {
    throw new BookingError("FORBIDDEN", "Bạn không có quyền thao tác đơn của chi nhánh này.");
  }
  return { user, booking };
}

export async function confirmAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  try {
    const { user, booking } = await authorize(String(form.get("id") ?? ""));
    confirmBooking(booking.id, user.id);
    refresh();
    return { ok: `Đã xác nhận ${booking.code}` };
  } catch (err) {
    if (err instanceof BookingError) return { error: err.message };
    throw err;
  }
}

export async function cancelAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  try {
    const { user, booking } = await authorize(String(form.get("id") ?? ""));
    cancelBooking(booking.id, { actorUserId: user.id, reason: String(form.get("reason") ?? "") });
    refresh();
    return { ok: `Đã hủy ${booking.code}` };
  } catch (err) {
    if (err instanceof BookingError) return { error: err.message };
    throw err;
  }
}
