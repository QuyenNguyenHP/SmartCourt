/**
 * Lịch cố định: khách thuê một khung giờ lặp lại theo thứ trong tuần, trong một khoảng ngày
 * (thường là một tháng hoặc một năm). Mỗi buổi là một đơn CONFIRMED riêng, chiếm ô SOLD như đơn thường,
 * nên lịch trống của khách, báo cáo và chống trùng đều dùng chung cơ chế.
 *
 * Buổi của lịch cố định được coi là khách đã đến chơi (không cần xác nhận hay check-in).
 */
import type { DatabaseSync } from "node:sqlite";
import { db, transaction } from "./db";
import { newId, newToken, sha256 } from "./crypto";
import { audit, bookingToken, newBookingCode, normalizePhone, PAYMENT_METHODS, type PaymentMethod } from "./booking";
import { BookingError, quote, type Branch, type Quote, type QuoteSlot } from "./schedule";
import { addDays, isValidDate, weekdayOf, zonedToUtc } from "./time";
import { allocate } from "./reports";

export const MAX_SERIES_DAYS = 366;

export type SeriesInput = {
  branch: Branch;
  courtId: string;
  weekdays: number[]; // 0 = CN
  start: string;
  end: string;
  startsOn: string;
  endsOn: string;
  customer: { name: string; phone: string };
  packageAmount: number | null; // null = tính theo bảng giá
  payment: { method: PaymentMethod } | null; // null = chưa thu
  note?: string | null;
  createdBy: string;
};

export type Occurrence = {
  date: string;
  ok: boolean;
  reason?: string;
  quote?: Quote;
  amount: number;
};

export type SeriesPlan = {
  occurrences: Occurrence[];
  ok: Occurrence[];
  conflicts: Occurrence[];
  total: number;
};

function validate(input: SeriesInput) {
  if (!isValidDate(input.startsOn) || !isValidDate(input.endsOn)) throw new BookingError("INVALID_INPUT", "Ngày bắt đầu / kết thúc không hợp lệ.");
  if (input.startsOn > input.endsOn) throw new BookingError("INVALID_INPUT", "Ngày kết thúc phải sau ngày bắt đầu.");
  const span = (Date.parse(input.endsOn) - Date.parse(input.startsOn)) / 86400000;
  if (span > MAX_SERIES_DAYS) throw new BookingError("INVALID_INPUT", "Một lịch cố định dài tối đa 1 năm. Tạo lịch mới cho năm tiếp theo.");
  const days = [...new Set(input.weekdays)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  if (days.length === 0) throw new BookingError("INVALID_INPUT", "Chọn ít nhất một thứ trong tuần.");
  if (input.packageAmount !== null && (!Number.isInteger(input.packageAmount) || input.packageAmount < 0)) {
    throw new BookingError("INVALID_INPUT", "Giá trọn gói không hợp lệ.");
  }
  if (input.payment && !PAYMENT_METHODS.includes(input.payment.method)) throw new BookingError("INVALID_INPUT", "Phương thức thanh toán không hợp lệ.");
  return days;
}

/** Các buổi của lịch và buổi nào bị trùng (đơn khác, bảo trì, nghỉ, chưa có giá…). */
function plan(conn: DatabaseSync, input: SeriesInput, now: Date): SeriesPlan {
  const days = validate(input);
  const taken = conn.prepare("SELECT state FROM court_slots WHERE court_id = ? AND slot_start = ?");
  const occurrences: Occurrence[] = [];
  for (let d = input.startsOn; d <= input.endsOn; d = addDays(d, 1)) {
    if (!days.includes(weekdayOf(d))) continue;
    try {
      const q = quote(input.branch, input.courtId, d, input.start, input.end, now, { staff: true });
      const busy = q.slots.map((s) => taken.get(q.court.id, s.slot_start) as { state: string } | undefined).find(Boolean);
      if (busy) {
        occurrences.push({ date: d, ok: false, reason: busy.state === "MAINTENANCE" ? "Sân bảo trì" : "Đã có đơn khác", amount: 0 });
      } else {
        occurrences.push({ date: d, ok: true, quote: q, amount: q.total });
      }
    } catch (e) {
      if (!(e instanceof BookingError)) throw e;
      occurrences.push({ date: d, ok: false, reason: e.message, amount: 0 });
    }
  }
  const ok = occurrences.filter((o) => o.ok);
  // Giá trọn gói: chia cho từng buổi theo tỉ lệ giá bảng (tổng luôn đúng bằng giá gói).
  if (input.packageAmount !== null && ok.length > 0) {
    allocate(input.packageAmount, ok.map((o) => o.amount)).forEach((v, i) => (ok[i].amount = v));
  }
  return { occurrences, ok, conflicts: occurrences.filter((o) => !o.ok), total: ok.reduce((s, o) => s + o.amount, 0) };
}

export function previewSeries(input: SeriesInput, now: Date = new Date()): SeriesPlan {
  return plan(db(), input, now);
}

function newSeriesCode(): string {
  return `CD-${newToken().replace(/[^A-Za-z0-9]/g, "").slice(0, 5).toUpperCase()}`;
}

/**
 * Tạo lịch cố định. Nếu có buổi trùng mà skipConflicts = false thì không tạo gì và báo danh sách trùng.
 * Toàn bộ chạy trong một giao dịch: hoặc tạo đủ các buổi hợp lệ, hoặc không tạo buổi nào.
 */
export function createSeries(
  input: SeriesInput,
  opts: { skipConflicts: boolean },
  now: Date = new Date(),
): { seriesId: string; code: string; created: number; skipped: Occurrence[]; total: number } {
  const name = input.customer.name.trim().slice(0, 80);
  const phone = normalizePhone(input.customer.phone);
  if (!name) throw new BookingError("INVALID_INPUT", "Nhập tên khách.");
  if (!phone) throw new BookingError("INVALID_INPUT", "Số điện thoại không hợp lệ (10 số, bắt đầu bằng 0).");
  const nowIso = now.toISOString();

  return transaction((conn) => {
    const p = plan(conn, input, now);
    if (p.ok.length === 0) throw new BookingError("INVALID_INPUT", "Không có buổi nào đặt được trong khoảng ngày đã chọn.");
    if (p.conflicts.length > 0 && !opts.skipConflicts) {
      throw new BookingError(
        "SLOT_TAKEN",
        `Có ${p.conflicts.length} buổi bị trùng: ${p.conflicts
          .slice(0, 6)
          .map((c) => `${c.date.slice(8)}/${c.date.slice(5, 7)}`)
          .join(", ")}${p.conflicts.length > 6 ? "…" : ""}. Tích "Bỏ qua ngày trùng" để tạo các buổi còn lại.`,
      );
    }

    let customer = conn.prepare("SELECT id FROM customers WHERE phone = ?").get(phone) as { id: string } | undefined;
    if (customer) conn.prepare("UPDATE customers SET name = ? WHERE id = ?").run(name, customer.id);
    else {
      customer = { id: newId() };
      conn.prepare("INSERT INTO customers (id, name, phone, created_at) VALUES (?, ?, ?, ?)").run(customer.id, name, phone, nowIso);
    }

    const seriesId = newId();
    const code = newSeriesCode();
    const weekdays = [...new Set(input.weekdays)].sort().join(",");
    conn
      .prepare(
        `INSERT INTO booking_series (id, code, branch_id, court_id, customer_id, weekdays, start_time, end_time, starts_on, ends_on,
           package_amount, note, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        seriesId,
        code,
        input.branch.id,
        input.courtId,
        customer.id,
        weekdays,
        input.start,
        input.end,
        p.ok[0].date,
        p.ok.at(-1)!.date,
        input.packageAmount,
        input.note?.trim().slice(0, 200) || null,
        input.createdBy,
        nowIso,
      );

    const insertBooking = conn.prepare(
      `INSERT INTO bookings (id, code, request_id, branch_id, court_id, customer_id, starts_at, ends_at, status, total_amount,
         price_snapshot, source, access_token_hash, created_by, created_at, updated_at, series_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?, ?, 'counter', ?, ?, ?, ?, ?)`,
    );
    const insertSlot = conn.prepare("INSERT INTO court_slots (court_id, slot_start, booking_id, state) VALUES (?, ?, ?, 'SOLD')");
    const insertPayment = conn.prepare(
      `INSERT INTO payments (id, booking_id, branch_id, method, amount, fee, paid_at, recorded_by, note, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
    );

    for (const o of p.ok) {
      const q = o.quote!;
      // Giá từng ô theo giá đã chia cho buổi này (giá gói) để báo cáo doanh thu đúng tháng phục vụ.
      const prices = input.packageAmount === null ? q.slots.map((s) => s.price) : allocate(o.amount, q.slots.map((s) => s.price));
      const slots: QuoteSlot[] = q.slots.map((s, i) => ({ ...s, price: prices[i] }));
      const id = newId();
      insertBooking.run(
        id,
        newBookingCode(input.branch.code),
        `series-${seriesId}-${o.date}`,
        input.branch.id,
        q.court.id,
        customer.id,
        q.startsAt,
        q.endsAt,
        o.amount,
        JSON.stringify({ date: q.date, start: q.start, end: q.end, slots, series: code }),
        sha256(bookingToken(id)),
        input.createdBy,
        nowIso,
        nowIso,
        seriesId,
      );
      for (const s of slots) insertSlot.run(q.court.id, s.slot_start, id);
      if (input.payment && o.amount > 0) {
        insertPayment.run(newId(), id, input.branch.id, input.payment.method, o.amount, nowIso, input.createdBy, `Lịch cố định ${code}`, nowIso);
      }
    }

    audit(conn, {
      branchId: input.branch.id,
      userId: input.createdBy,
      action: "series.create",
      entityId: seriesId,
      data: { code, sessions: p.ok.length, skipped: p.conflicts.map((c) => c.date), total: p.total, paid: !!input.payment },
      at: nowIso,
    });
    return { seriesId, code, created: p.ok.length, skipped: p.conflicts, total: p.total };
  });
}

/**
 * Dừng lịch cố định từ một ngày (gồm cả ngày đó): hủy các buổi chưa diễn ra từ ngày này, giải phóng sân.
 * Buổi đã qua giữ nguyên. Tiền đã thu không tự hoàn: xử lý hoàn tiền riêng theo chính sách.
 */
export function cancelSeries(seriesId: string, fromDate: string, actorUserId: string, reason: string, now: Date = new Date()) {
  if (!isValidDate(fromDate)) throw new BookingError("INVALID_INPUT", "Ngày dừng không hợp lệ.");
  const why = reason.trim().slice(0, 200);
  if (!why) throw new BookingError("INVALID_INPUT", "Cần nhập lý do dừng lịch.");
  const nowIso = now.toISOString();
  return transaction((conn) => {
    const s = conn
      .prepare(
        `SELECT s.id, s.branch_id, s.starts_on, s.status, b.timezone FROM booking_series s JOIN branches b ON b.id = s.branch_id
         WHERE s.id = ?`,
      )
      .get(seriesId) as { id: string; branch_id: string; starts_on: string; status: string; timezone: string } | undefined;
    if (!s) throw new BookingError("NOT_FOUND", "Không tìm thấy lịch cố định.");
    if (s.status !== "ACTIVE") throw new BookingError("INVALID_STATE", "Lịch này đã dừng.");
    const fromIso = zonedToUtc(fromDate, "00:00", s.timezone).toISOString();
    const cutoff = fromIso > nowIso ? fromIso : nowIso; // không hủy buổi đã bắt đầu
    const ids = (
      conn
        .prepare("SELECT id FROM bookings WHERE series_id = ? AND status = 'CONFIRMED' AND starts_at >= ?")
        .all(seriesId, cutoff) as { id: string }[]
    ).map((r) => r.id);
    const delSlots = conn.prepare("DELETE FROM court_slots WHERE booking_id = ?");
    const cancel = conn.prepare("UPDATE bookings SET status = 'CANCELLED', cancel_reason = ?, updated_at = ? WHERE id = ?");
    for (const id of ids) {
      delSlots.run(id);
      cancel.run(`Dừng lịch cố định: ${why}`, nowIso, id);
    }
    const remaining = (
      conn.prepare("SELECT MAX(starts_at) AS last FROM bookings WHERE series_id = ? AND status = 'CONFIRMED'").get(seriesId) as {
        last: string | null;
      }
    ).last;
    if (!remaining) {
      conn.prepare("UPDATE booking_series SET status = 'CANCELLED', cancelled_at = ? WHERE id = ?").run(nowIso, seriesId);
    } else {
      conn
        .prepare("UPDATE booking_series SET ends_on = MIN(ends_on, ?), status = CASE WHEN ? <= starts_on THEN 'CANCELLED' ELSE status END, cancelled_at = ? WHERE id = ?")
        .run(addDays(fromDate, -1), fromDate, nowIso, seriesId);
    }
    audit(conn, {
      branchId: s.branch_id,
      userId: actorUserId,
      action: "series.cancel",
      entityId: seriesId,
      data: { from: fromDate, cancelled: ids.length },
      reason: why,
      at: nowIso,
    });
    return { cancelled: ids.length };
  });
}

export type SeriesRow = {
  id: string;
  code: string;
  court_code: string;
  customer_name: string;
  customer_phone: string;
  weekdays: string;
  start_time: string;
  end_time: string;
  starts_on: string;
  ends_on: string;
  package_amount: number | null;
  status: string;
  note: string | null;
  sessions: number;
  upcoming: number;
  total: number;
  paid: number;
};

export function listSeries(branchId: string, nowIso: string = new Date().toISOString()): SeriesRow[] {
  return (
    db()
      .prepare(
        `SELECT s.id, s.code, c.code AS court_code, cu.name AS customer_name, cu.phone AS customer_phone, s.weekdays, s.start_time,
                s.end_time, s.starts_on, s.ends_on, s.package_amount, s.status, s.note,
                (SELECT COUNT(*) FROM bookings b WHERE b.series_id = s.id AND b.status = 'CONFIRMED') AS sessions,
                (SELECT COUNT(*) FROM bookings b WHERE b.series_id = s.id AND b.status = 'CONFIRMED' AND b.starts_at > ?) AS upcoming,
                (SELECT COALESCE(SUM(b.total_amount), 0) FROM bookings b WHERE b.series_id = s.id AND b.status = 'CONFIRMED') AS total,
                (SELECT COALESCE(SUM(p.amount), 0) FROM payments p JOIN bookings b ON b.id = p.booking_id WHERE b.series_id = s.id) AS paid
         FROM booking_series s
         JOIN courts c ON c.id = s.court_id
         JOIN customers cu ON cu.id = s.customer_id
         WHERE s.branch_id = ?
         ORDER BY s.status, s.starts_on DESC`,
      )
      .all(nowIso, branchId) as SeriesRow[]
  ).map((r) => ({ ...r }));
}
