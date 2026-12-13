"use server";

import { refresh } from "next/cache";
import {
  cancelBooking,
  confirmBooking,
  createClosure,
  createCounterBooking,
  endClosure,
  getBooking,
  PAYMENT_METHODS,
  type PaymentMethod,
} from "@/lib/booking";
import { requireUser, roleAt } from "@/lib/auth";
import { adminContext, CAN, requireRole } from "@/lib/admin";
import { addExpense, deleteExpense, type ExpenseCategory } from "@/lib/expenses";
import { BookingError, getBranchById } from "@/lib/schedule";
import { db } from "@/lib/db";
import { newId } from "@/lib/crypto";
import { isValidDate, isValidTime, zonedToUtc } from "@/lib/time";

export type AdminActionState = { error?: string; ok?: string; nonce?: string };

const get = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Chạy một thao tác quản trị: lỗi nghiệp vụ trả về để hiển thị, lỗi khác ném tiếp. */
async function run(fn: () => Promise<string> | string): Promise<AdminActionState> {
  try {
    const ok = await fn();
    refresh();
    return { ok, nonce: newId(6) };
  } catch (err) {
    if (err instanceof BookingError) return { error: err.message, nonce: newId(6) };
    throw err;
  }
}

async function authorizeBooking(bookingId: string) {
  const user = await requireUser();
  const booking = getBooking(bookingId);
  if (!booking) throw new BookingError("NOT_FOUND", "Không tìm thấy đơn.");
  const role = roleAt(user, booking.branch);
  if (!role || !CAN.bookings.includes(role)) {
    throw new BookingError("FORBIDDEN", "Bạn không có quyền thao tác đơn của chi nhánh này.");
  }
  return { user, booking };
}

function method(f: FormData): PaymentMethod {
  const m = get(f, "method") as PaymentMethod;
  if (!PAYMENT_METHODS.includes(m)) throw new BookingError("INVALID_INPUT", "Chọn phương thức thanh toán.");
  return m;
}

export async function confirmAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(async () => {
    const { user, booking } = await authorizeBooking(get(form, "id"));
    confirmBooking(booking.id, user.id, new Date(), { method: method(form) });
    return `Đã xác nhận ${booking.code}`;
  });
}

export async function cancelAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(async () => {
    const { user, booking } = await authorizeBooking(get(form, "id"));
    cancelBooking(booking.id, { actorUserId: user.id, reason: get(form, "reason") });
    return `Đã hủy ${booking.code}`;
  });
}

export async function counterBookingAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(async () => {
    const ctx = await adminContext();
    const branch = getBranchById(get(form, "branchId"));
    if (!branch) throw new BookingError("BRANCH_NOT_FOUND", "Không tìm thấy chi nhánh.");
    requireRole(ctx, branch.id, CAN.bookings);
    const start = get(form, "start");
    const dur = Number(get(form, "duration"));
    if (!isValidTime(start) || !Number.isInteger(dur) || dur <= 0) throw new BookingError("INVALID_INPUT", "Chọn giờ và thời lượng.");
    const endMin = Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + dur;
    const end = `${String(Math.floor(endMin / 60)).padStart(2, "0")}:${String(endMin % 60).padStart(2, "0")}`;
    const r = createCounterBooking({
      branch,
      courtId: get(form, "courtId"),
      date: get(form, "date"),
      start,
      end,
      customer: { name: get(form, "name"), phone: get(form, "phone") },
      requestId: get(form, "requestId"),
      createdBy: ctx.user.id,
      payment: { method: method(form) },
    });
    return `Đã tạo đơn tại quầy ${r.code}`;
  });
}

export async function closureAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(async () => {
    const ctx = await adminContext();
    const branch = getBranchById(get(form, "branchId"));
    if (!branch) throw new BookingError("BRANCH_NOT_FOUND", "Không tìm thấy chi nhánh.");
    requireRole(ctx, branch.id, CAN.maintenance);
    const date = get(form, "date");
    const start = get(form, "start");
    const end = get(form, "end");
    if (!isValidDate(date) || !isValidTime(start) || !isValidTime(end)) throw new BookingError("INVALID_INPUT", "Ngày giờ không hợp lệ.");
    const courtId = get(form, "courtId") || null;
    createClosure({
      branch,
      courtId,
      startsAt: zonedToUtc(date, start, branch.timezone).toISOString(),
      endsAt: zonedToUtc(date, end, branch.timezone).toISOString(),
      reason: get(form, "reason"),
      createdBy: ctx.user.id,
    });
    return `Đã khóa ${courtId ? "sân" : "toàn bộ sân"} ${start}–${end}`;
  });
}

export async function endClosureAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(async () => {
    const ctx = await adminContext();
    const id = get(form, "id");
    const c = db().prepare("SELECT branch_id FROM closures WHERE id = ?").get(id) as { branch_id: string } | undefined;
    if (!c) throw new BookingError("NOT_FOUND", "Không tìm thấy lệnh khóa.");
    requireRole(ctx, c.branch_id, CAN.maintenance);
    endClosure(id, ctx.user.id);
    return "Đã mở khóa sân";
  });
}

export async function addExpenseAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(async () => {
    const ctx = await adminContext();
    const branchId = get(form, "branchId") || null;
    if (branchId) requireRole(ctx, branchId, CAN.expenses);
    else if (!ctx.isOwner) throw new BookingError("FORBIDDEN", "Chỉ chủ chuỗi nhập được chi phí chung toàn chuỗi.");
    const courtId = get(form, "courtId") || null;
    if (courtId) {
      const ok = db().prepare("SELECT 1 FROM courts WHERE id = ? AND branch_id = ?").get(courtId, branchId);
      if (!ok) throw new BookingError("COURT_NOT_FOUND", "Sân không thuộc chi nhánh đã chọn.");
    }
    const amount = Number(get(form, "amount").replace(/[.,\s]/g, ""));
    addExpense({
      organizationId: ctx.organizationId,
      branchId,
      courtId,
      category: get(form, "category") as ExpenseCategory,
      amount,
      period: get(form, "period"),
      spentOn: get(form, "spentOn"),
      isEstimate: form.get("isEstimate") === "on",
      note: get(form, "note"),
      documentRef: get(form, "documentRef"),
      createdBy: ctx.user.id,
    });
    return `Đã ghi ${amount.toLocaleString("vi-VN")}đ`;
  });
}

export async function deleteExpenseAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(async () => {
    const ctx = await adminContext();
    const id = get(form, "id");
    const row = db().prepare("SELECT branch_id FROM expenses WHERE id = ?").get(id) as { branch_id: string | null } | undefined;
    if (!row) throw new BookingError("NOT_FOUND", "Không tìm thấy khoản chi.");
    if (row.branch_id) requireRole(ctx, row.branch_id, CAN.expenses);
    else if (!ctx.isOwner) throw new BookingError("FORBIDDEN", "Chỉ chủ chuỗi xóa được chi phí chung toàn chuỗi.");
    deleteExpense(id, ctx.user.id, get(form, "reason") || "Xóa từ trang chi phí");
    return "Đã xóa khoản chi";
  });
}
