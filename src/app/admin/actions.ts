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
import { cancelSeries, createSeries, previewSeries } from "@/lib/series";
import { resolveReviewItem } from "@/lib/payments";
import { BookingError, getBranchById } from "@/lib/schedule";
import { db } from "@/lib/db";
import { newId } from "@/lib/crypto";
import { addPhotos, deletePhoto, photoBranch, saveBranchInfo, updatePhoto } from "@/lib/branchProfile";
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

// ---------- Lịch cố định ----------

function seriesInputFrom(form: FormData, ctx: Awaited<ReturnType<typeof adminContext>>) {
  const branch = getBranchById(get(form, "branchId"));
  if (!branch) throw new BookingError("BRANCH_NOT_FOUND", "Không tìm thấy chi nhánh.");
  requireRole(ctx, branch.id, CAN.bookings);
  const start = get(form, "start");
  const dur = Number(get(form, "duration"));
  if (!isValidTime(start) || !Number.isInteger(dur) || dur <= 0) throw new BookingError("INVALID_INPUT", "Chọn giờ và thời lượng.");
  const endMin = Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + dur;
  const end = `${String(Math.floor(endMin / 60)).padStart(2, "0")}:${String(endMin % 60).padStart(2, "0")}`;
  const pkg = get(form, "packageAmount").replace(/[.,\s]/g, "");
  const paid = get(form, "method");
  return {
    branch,
    courtId: get(form, "courtId"),
    weekdays: form.getAll("weekday").map((v) => Number(v)),
    start,
    end,
    startsOn: get(form, "startsOn"),
    endsOn: get(form, "endsOn"),
    customer: { name: get(form, "name"), phone: get(form, "phone") },
    packageAmount: pkg ? Number(pkg) : null,
    payment: paid ? { method: method(form) } : null,
    note: get(form, "note"),
    createdBy: ctx.user.id,
  };
}

export async function seriesAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  try {
    const ctx = await adminContext();
    const input = seriesInputFrom(form, ctx);
    const vnd = (n: number) => n.toLocaleString("vi-VN");
    if (get(form, "intent") === "preview") {
      const p = previewSeries(input);
      const clash = p.conflicts.length
        ? ` Trùng ${p.conflicts.length} buổi: ${p.conflicts
            .slice(0, 8)
            .map((c) => `${c.date.slice(8)}/${c.date.slice(5, 7)} (${c.reason})`)
            .join(", ")}${p.conflicts.length > 8 ? "…" : ""}.`
        : " Không có buổi trùng.";
      if (p.ok.length === 0) return { error: `Không có buổi nào đặt được.${clash}`, nonce: newId(6) };
      return { ok: `Sẽ tạo ${p.ok.length} buổi, tổng ${vnd(p.total)}đ.${clash}`, nonce: newId(6) };
    }
    const r = createSeries(input, { skipConflicts: form.get("skipConflicts") === "on" });
    refresh();
    return {
      ok: `Đã tạo lịch ${r.code}: ${r.created} buổi, ${vnd(r.total)}đ${r.skipped.length ? `, bỏ qua ${r.skipped.length} ngày trùng` : ""}.`,
      nonce: newId(6),
    };
  } catch (err) {
    if (err instanceof BookingError) return { error: err.message, nonce: newId(6) };
    throw err;
  }
}

export async function cancelSeriesAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(async () => {
    const ctx = await adminContext();
    const id = get(form, "id");
    const s = db().prepare("SELECT branch_id FROM booking_series WHERE id = ?").get(id) as { branch_id: string } | undefined;
    if (!s) throw new BookingError("NOT_FOUND", "Không tìm thấy lịch cố định.");
    requireRole(ctx, s.branch_id, CAN.bookings);
    const r = cancelSeries(id, get(form, "fromDate"), ctx.user.id, get(form, "reason"));
    return `Đã dừng lịch, hủy ${r.cancelled} buổi chưa diễn ra.`;
  });
}

// ---------- Đối soát chuyển khoản ----------

export async function resolvePaymentAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(async () => {
    const ctx = await adminContext();
    const id = get(form, "id");
    const e = db().prepare("SELECT branch_id FROM payment_events WHERE id = ?").get(id) as { branch_id: string | null } | undefined;
    if (!e) throw new BookingError("NOT_FOUND", "Không tìm thấy giao dịch.");
    if (e.branch_id) requireRole(ctx, e.branch_id, [...CAN.bookings, "accountant"]);
    else if (!ctx.isOwner) throw new BookingError("FORBIDDEN", "Giao dịch không khớp đơn: chỉ chủ chuỗi xử lý.");
    resolveReviewItem(id, ctx.user.id, get(form, "resolution"));
    return "Đã ghi nhận cách xử lý";
  });
}

// ---------- Sân & camera ----------

export async function courtCameraAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(async () => {
    const ctx = await adminContext();
    const id = get(form, "courtId");
    const c = db().prepare("SELECT branch_id, code FROM courts WHERE id = ?").get(id) as { branch_id: string; code: string } | undefined;
    if (!c) throw new BookingError("COURT_NOT_FOUND", "Không tìm thấy sân.");
    requireRole(ctx, c.branch_id, CAN.courts);
    const hasCamera = form.get("hasCamera") === "on";
    const fee = Number(get(form, "fee").replace(/[.,\s]/g, "") || "0");
    if (!Number.isInteger(fee) || fee < 0 || fee > 1_000_000) throw new BookingError("INVALID_INPUT", "Phụ phí camera không hợp lệ.");
    const entity = get(form, "entity").trim().toLowerCase() || null;
    if (entity && !/^camera\.[a-z0-9_]{1,64}$/.test(entity)) {
      throw new BookingError("INVALID_INPUT", "Camera trong Home Assistant có dạng camera.ten_camera");
    }
    const now = new Date().toISOString();
    db()
      .prepare("UPDATE courts SET has_camera = ?, camera_fee_per_hour = ?, camera_entity = ? WHERE id = ?")
      .run(hasCamera ? 1 : 0, hasCamera ? fee : 0, entity, id);
    db()
      .prepare("INSERT INTO audit_logs (id, user_id, branch_id, action, entity, entity_id, data, created_at) VALUES (?, ?, ?, 'court.camera', 'court', ?, ?, ?)")
      .run(newId(), ctx.user.id, c.branch_id, id, JSON.stringify({ hasCamera, fee, entity }), now);
    return hasCamera ? `${c.code}: có camera, phụ phí ${fee.toLocaleString("vi-VN")}đ/giờ` : `${c.code}: không có camera`;
  });
}


// ---------- Giới thiệu chi nhánh (trang chủ) ----------

function branchFor(ctx: Awaited<ReturnType<typeof adminContext>>, branchId: string) {
  requireRole(ctx, branchId, CAN.courts);
  return branchId;
}

export async function branchInfoAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(async () => {
    const ctx = await adminContext();
    const branchId = branchFor(ctx, get(form, "branchId"));
    saveBranchInfo(branchId, {
      address: get(form, "address"),
      hotline: get(form, "hotline"),
      mapUrl: get(form, "mapUrl"),
      description: String(form.get("description") ?? ""),
      amenities: String(form.get("amenities") ?? ""),
    });
    return "Đã lưu thông tin giới thiệu.";
  });
}

export async function branchPhotoUploadAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(async () => {
    const ctx = await adminContext();
    const branchId = branchFor(ctx, get(form, "branchId"));
    const files = form.getAll("photos").filter((f): f is File => f instanceof File);
    const n = await addPhotos(branchId, files, get(form, "caption"));
    return `Đã tải lên ${n} ảnh.`;
  });
}

export async function branchPhotoEditAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(async () => {
    const ctx = await adminContext();
    const id = get(form, "photoId");
    const p = photoBranch(id);
    if (!p) throw new BookingError("INVALID_INPUT", "Không tìm thấy ảnh.");
    branchFor(ctx, p.branch_id);
    const op = get(form, "op");
    if (op === "delete") {
      deletePhoto(id);
      return "Đã xóa ảnh.";
    }
    updatePhoto(id, get(form, "caption"), op === "up" || op === "down" ? op : null);
    return "Đã lưu.";
  });
}
