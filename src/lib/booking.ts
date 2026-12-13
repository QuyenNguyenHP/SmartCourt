/**
 * Nghiệp vụ đặt sân: giữ chỗ, xác nhận, hủy, hết hạn.
 * Mọi thay đổi lịch đi qua court_slots trong cùng một giao dịch.
 * Không phụ thuộc Next.js; việc kiểm tra quyền nằm ở lớp gọi (server action).
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { db, transaction } from "./db";
import { newId, sha256 } from "./crypto";
import { serverSecret } from "./secret";
import { BookingError, getBranchById, quote, type Branch, type Quote, type QuoteSlot } from "./schedule";

export type BookingStatus = "HELD" | "CONFIRMED" | "CANCELLED" | "EXPIRED";
export type BookingSource = "web" | "counter" | "assistant";

/** Số đơn đang giữ tối đa cho một số điện thoại, tránh giữ chỗ tràn lan. */
export const MAX_ACTIVE_HOLDS_PER_PHONE = 2;

// ---------- Liên kết bí mật ----------

/** Token xem đơn = HMAC(khóa máy chủ, id đơn). Có thể tạo lại để gửi lại cho khách. */
export function bookingToken(bookingId: string): string {
  return createHmac("sha256", serverSecret()).update(`booking:${bookingId}`).digest("base64url").slice(0, 32);
}

export function verifyBookingToken(bookingId: string, token: string | undefined | null): boolean {
  if (!token) return false;
  const a = Buffer.from(bookingToken(bookingId));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------- Hết hạn giữ chỗ ----------

export function releaseExpired(conn: DatabaseSync, nowIso: string): number {
  const expired = conn
    .prepare("SELECT id, branch_id FROM bookings WHERE status = 'HELD' AND hold_expires_at <= ?")
    .all(nowIso) as { id: string; branch_id: string }[];
  for (const b of expired) {
    conn.prepare("DELETE FROM court_slots WHERE booking_id = ? AND state = 'HELD'").run(b.id);
    conn
      .prepare("UPDATE bookings SET status = 'EXPIRED', updated_at = ? WHERE id = ? AND status = 'HELD'")
      .run(nowIso, b.id);
    audit(conn, { branchId: b.branch_id, action: "booking.expire", entityId: b.id, at: nowIso });
  }
  return expired.length;
}

/** Giải phóng các ô đang giữ đã quá hạn. Gọi định kỳ và trước mỗi lượt đặt mới. */
export function expireHolds(now: Date = new Date()): number {
  return transaction((conn) => releaseExpired(conn, now.toISOString()));
}

// ---------- Giữ chỗ ----------

export type HoldInput = {
  branch: Branch;
  courtId: string;
  date: string;
  start: string;
  end: string;
  customer: { name: string; phone: string; email?: string | null };
  requestId: string;
  source: BookingSource;
  utm?: Record<string, string> | null;
  createdBy?: string | null;
  /** Bắt buộc với sân có camera khi khách tự đặt trên web. */
  recordingConsent?: boolean;
};

export type HoldResult = { bookingId: string; code: string; token: string; reused: boolean };

export function normalizePhone(raw: string): string | null {
  let p = raw.replace(/[\s.\-()]/g, "");
  if (p.startsWith("+84")) p = "0" + p.slice(3);
  else if (p.startsWith("84") && p.length === 11) p = "0" + p.slice(2);
  return /^0\d{9}$/.test(p) ? p : null;
}

export function newBookingCode(branchCode: string): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(6);
  let s = "";
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return `${branchCode}-${s}`;
}

export function isSlotConflict(err: unknown): boolean {
  const msg = (err as Error)?.message ?? "";
  return msg.includes("UNIQUE constraint failed: court_slots") || msg.includes("PRIMARY KEY");
}

export function createHold(input: HoldInput, now: Date = new Date()): HoldResult {
  const name = input.customer.name.trim().slice(0, 80);
  const phone = normalizePhone(input.customer.phone);
  const email = input.customer.email?.trim().slice(0, 120) || null;
  if (!name) throw new BookingError("INVALID_INPUT", "Vui lòng nhập tên người đặt.");
  if (!phone) throw new BookingError("INVALID_INPUT", "Số điện thoại không hợp lệ (10 số, bắt đầu bằng 0).");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(input.requestId)) {
    throw new BookingError("INVALID_INPUT", "Mã yêu cầu không hợp lệ. Tải lại trang và thử lại.");
  }

  const nowIso = now.toISOString();
  const q: Quote = quote(input.branch, input.courtId, input.date, input.start, input.end, now);
  if (q.court.has_camera && input.source !== "counter" && !input.recordingConsent) {
    throw new BookingError("INVALID_INPUT", "Sân này có camera: cần đồng ý ghi hình, hoặc chọn sân không có camera.");
  }

  return transaction((conn) => {
    // Gửi lại cùng mã yêu cầu (mất mạng, bấm hai lần) -> trả lại đơn cũ, không tạo đơn mới.
    const existing = conn
      .prepare("SELECT id, code, court_id, starts_at, ends_at FROM bookings WHERE request_id = ?")
      .get(input.requestId) as
      | { id: string; code: string; court_id: string; starts_at: string; ends_at: string }
      | undefined;
    if (existing) {
      if (existing.court_id !== q.court.id || existing.starts_at !== q.startsAt || existing.ends_at !== q.endsAt) {
        throw new BookingError("REQUEST_MISMATCH", "Yêu cầu đã được dùng cho một lựa chọn khác. Tải lại trang.");
      }
      return { bookingId: existing.id, code: existing.code, token: bookingToken(existing.id), reused: true };
    }

    releaseExpired(conn, nowIso);

    if (input.source !== "counter") {
      const active = conn
        .prepare(
          `SELECT COUNT(*) AS n FROM bookings b JOIN customers c ON c.id = b.customer_id
           WHERE c.phone = ? AND b.status = 'HELD' AND b.hold_expires_at > ?`,
        )
        .get(phone, nowIso) as { n: number };
      if (active.n >= MAX_ACTIVE_HOLDS_PER_PHONE) {
        throw new BookingError(
          "TOO_MANY_HOLDS",
          `Số điện thoại này đang giữ ${active.n} đơn chưa xác nhận. Hoàn tất hoặc hủy bớt rồi đặt tiếp.`,
        );
      }
    }

    // Khách: dùng lại theo số điện thoại.
    let customer = conn.prepare("SELECT id FROM customers WHERE phone = ?").get(phone) as { id: string } | undefined;
    if (customer) {
      conn.prepare("UPDATE customers SET name = ?, email = COALESCE(?, email) WHERE id = ?").run(name, email, customer.id);
    } else {
      customer = { id: newId() };
      conn
        .prepare("INSERT INTO customers (id, name, phone, email, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(customer.id, name, phone, email, nowIso);
    }

    const bookingId = newId();
    const code = newBookingCode(input.branch.code);
    const holdExpires = new Date(now.getTime() + input.branch.hold_minutes * 60000).toISOString();
    conn
      .prepare(
        `INSERT INTO bookings (id, code, request_id, branch_id, court_id, customer_id, starts_at, ends_at, status,
           hold_expires_at, total_amount, price_snapshot, source, utm, access_token_hash, created_by, created_at, updated_at,
           recording_consent)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'HELD', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        bookingId,
        code,
        input.requestId,
        input.branch.id,
        q.court.id,
        customer.id,
        q.startsAt,
        q.endsAt,
        holdExpires,
        q.total,
        JSON.stringify({ date: q.date, start: q.start, end: q.end, slots: q.slots }),
        input.source,
        input.utm && Object.keys(input.utm).length ? JSON.stringify(input.utm) : null,
        sha256(bookingToken(bookingId)),
        input.createdBy ?? null,
        nowIso,
        nowIso,
        input.recordingConsent ? 1 : 0,
      );

    const insertSlot = conn.prepare(
      "INSERT INTO court_slots (court_id, slot_start, booking_id, state) VALUES (?, ?, ?, 'HELD')",
    );
    try {
      for (const s of q.slots) insertSlot.run(q.court.id, s.slot_start, bookingId);
    } catch (err) {
      if (isSlotConflict(err)) {
        // Lỗi ném ra -> transaction() hủy toàn bộ, kể cả đơn vừa tạo.
        throw new BookingError("SLOT_TAKEN", "Rất tiếc, khung giờ này vừa có người giữ. Vui lòng chọn giờ hoặc sân khác.");
      }
      throw err;
    }

    audit(conn, {
      branchId: input.branch.id,
      userId: input.createdBy ?? null,
      action: "booking.hold",
      entityId: bookingId,
      data: { court: q.court.code, start: q.startsAt, end: q.endsAt, total: q.total, source: input.source },
      at: nowIso,
    });
    return { bookingId, code, token: bookingToken(bookingId), reused: false };
  });
}

// ---------- Xác nhận / hủy ----------

type BookingRow = {
  id: string;
  branch_id: string;
  status: BookingStatus;
  hold_expires_at: string | null;
};

function lockBooking(conn: DatabaseSync, bookingId: string): BookingRow {
  const b = conn
    .prepare("SELECT id, branch_id, status, hold_expires_at FROM bookings WHERE id = ?")
    .get(bookingId) as BookingRow | undefined;
  if (!b) throw new BookingError("NOT_FOUND", "Không tìm thấy đơn.");
  return b;
}

export type PaymentMethod = "cash" | "transfer" | "card" | "gateway" | "other";
export const PAYMENT_METHODS: PaymentMethod[] = ["cash", "transfer", "card", "gateway", "other"];
export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  cash: "Tiền mặt",
  transfer: "Chuyển khoản",
  card: "Thẻ",
  gateway: "Cổng thanh toán",
  other: "Khác",
};

export type PaymentInput = {
  method: PaymentMethod;
  amount?: number;
  fee?: number;
  note?: string | null;
  provider?: string | null;
  externalRef?: string | null;
};

/**
 * Xác nhận đơn và (nếu có) ghi nhận tiền đã thu trong cùng giao dịch.
 * M2: nhân viên xác nhận thủ công. M3: cổng thanh toán gọi cùng hàm này sau khi kiểm tra webhook.
 */
export function confirmBooking(
  bookingId: string,
  actorUserId: string | null,
  now: Date = new Date(),
  payment?: PaymentInput,
) {
  const nowIso = now.toISOString();
  transaction((conn) => {
    const b = lockBooking(conn, bookingId);
    if (b.status === "CONFIRMED") return;
    if (b.status !== "HELD") throw new BookingError("INVALID_STATE", "Chỉ xác nhận được đơn đang giữ chỗ.");
    if (b.hold_expires_at && b.hold_expires_at <= nowIso) {
      releaseExpired(conn, nowIso);
      throw new BookingError("HOLD_EXPIRED", "Đơn đã hết hạn giữ chỗ và sân đã được giải phóng.");
    }
    conn.prepare("UPDATE court_slots SET state = 'SOLD' WHERE booking_id = ?").run(bookingId);
    conn
      .prepare("UPDATE bookings SET status = 'CONFIRMED', hold_expires_at = NULL, updated_at = ? WHERE id = ?")
      .run(nowIso, bookingId);
    if (payment) {
      if (!PAYMENT_METHODS.includes(payment.method)) throw new BookingError("INVALID_INPUT", "Phương thức thanh toán không hợp lệ.");
      const total = (conn.prepare("SELECT total_amount FROM bookings WHERE id = ?").get(bookingId) as { total_amount: number })
        .total_amount;
      const amount = payment.amount ?? total;
      if (!Number.isInteger(amount) || amount <= 0) throw new BookingError("INVALID_INPUT", "Số tiền không hợp lệ.");
      conn
        .prepare(
          `INSERT INTO payments (id, booking_id, branch_id, method, provider, external_ref, amount, fee, paid_at, recorded_by,
             note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          newId(),
          bookingId,
          b.branch_id,
          payment.method,
          payment.provider ?? null,
          payment.externalRef ?? null,
          amount,
          payment.fee ?? 0,
          nowIso,
          actorUserId,
          payment.note ?? null,
          nowIso,
        );
    }
    audit(conn, {
      branchId: b.branch_id,
      userId: actorUserId,
      action: "booking.confirm",
      entityId: bookingId,
      data: payment ? { method: payment.method, amount: payment.amount } : undefined,
      at: nowIso,
    });
  });
}

/** Đơn tại quầy: giữ chỗ rồi xác nhận và ghi nhận tiền ngay trong một thao tác. */
export function createCounterBooking(
  input: Omit<HoldInput, "source"> & { createdBy: string; payment: PaymentInput },
  now: Date = new Date(),
): HoldResult {
  const { payment, ...hold } = input;
  return transaction(() => {
    const r = createHold({ ...hold, source: "counter" }, now);
    if (!r.reused) confirmBooking(r.bookingId, input.createdBy, now, payment);
    return r;
  });
}

// ---------- Bảo trì / khóa sân ----------

/**
 * Khóa sân bảo trì: tạo closure và chiếm các ô giờ (state MAINTENANCE) để không ai đặt được.
 * courtId null = khóa mọi sân của chi nhánh. Nếu có đơn trong khoảng này thì từ chối.
 */
export function createClosure(
  input: { branch: Branch; courtId: string | null; startsAt: string; endsAt: string; reason: string; createdBy: string },
  now: Date = new Date(),
): string {
  const reason = input.reason.trim().slice(0, 200);
  if (!reason) throw new BookingError("INVALID_INPUT", "Cần nhập lý do khóa sân.");
  const start = new Date(input.startsAt);
  const end = new Date(input.endsAt);
  if (!(start < end)) throw new BookingError("INVALID_INPUT", "Giờ kết thúc phải sau giờ bắt đầu.");
  const step = input.branch.slot_minutes * 60000;
  if (start.getTime() % step !== 0 || end.getTime() % step !== 0) {
    throw new BookingError("NOT_ALIGNED", `Giờ khóa phải theo bước ${input.branch.slot_minutes} phút.`);
  }
  const nowIso = now.toISOString();

  return transaction((conn) => {
    const courts = (
      input.courtId
        ? conn.prepare("SELECT id, code FROM courts WHERE id = ? AND branch_id = ?").all(input.courtId, input.branch.id)
        : conn.prepare("SELECT id, code FROM courts WHERE branch_id = ? AND closed_on IS NULL").all(input.branch.id)
    ) as { id: string; code: string }[];
    if (courts.length === 0) throw new BookingError("COURT_NOT_FOUND", "Không tìm thấy sân.");

    releaseExpired(conn, nowIso);
    const id = newId();
    conn
      .prepare(
        "INSERT INTO closures (id, branch_id, court_id, starts_at, ends_at, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, input.branch.id, input.courtId, start.toISOString(), end.toISOString(), reason, input.createdBy, nowIso);

    const insert = conn.prepare(
      "INSERT INTO court_slots (court_id, slot_start, closure_id, state) VALUES (?, ?, ?, 'MAINTENANCE')",
    );
    for (const c of courts) {
      for (let t = start.getTime(); t < end.getTime(); t += step) {
        try {
          insert.run(c.id, new Date(t).toISOString(), id);
        } catch (err) {
          // Ô đã bị một lệnh khóa khác chiếm: cho phép chồng lệnh (báo cáo gộp khoảng trùng).
          const existing = conn
            .prepare("SELECT state FROM court_slots WHERE court_id = ? AND slot_start = ?")
            .get(c.id, new Date(t).toISOString()) as { state: string } | undefined;
          if (existing?.state === "MAINTENANCE") continue;
          if (isSlotConflict(err)) {
            throw new BookingError(
              "SLOT_TAKEN",
              `Sân ${c.code} đã có đơn hoặc đang khóa trong khoảng này. Đổi sân cho khách trước rồi mới khóa.`,
            );
          }
          throw err;
        }
      }
    }
    audit(conn, {
      branchId: input.branch.id,
      userId: input.createdBy,
      action: "closure.create",
      entityId: id,
      reason,
      data: { courts: courts.map((c) => c.code), start: input.startsAt, end: input.endsAt },
      at: nowIso,
    });
    return id;
  });
}

/** Mở khóa sớm: xóa các ô bảo trì từ thời điểm hiện tại, rút ngắn closure. */
export function endClosure(closureId: string, actorUserId: string, now: Date = new Date()) {
  const nowIso = now.toISOString();
  transaction((conn) => {
    const c = conn.prepare("SELECT id, branch_id, starts_at, ends_at FROM closures WHERE id = ?").get(closureId) as
      | { id: string; branch_id: string; starts_at: string; ends_at: string }
      | undefined;
    if (!c) throw new BookingError("NOT_FOUND", "Không tìm thấy lệnh khóa sân.");
    if (c.ends_at <= nowIso) return;
    if (c.starts_at >= nowIso) {
      // Chưa bắt đầu: hủy hẳn lệnh khóa (nhật ký vẫn giữ lại).
      conn.prepare("DELETE FROM court_slots WHERE closure_id = ?").run(closureId);
      conn.prepare("DELETE FROM closures WHERE id = ?").run(closureId);
    } else {
      conn.prepare("DELETE FROM court_slots WHERE closure_id = ? AND slot_start >= ?").run(closureId, nowIso);
      conn.prepare("UPDATE closures SET ends_at = ? WHERE id = ?").run(nowIso, closureId);
    }
    // Lệnh khóa khác còn hiệu lực chồng lên khoảng vừa mở: trả các ô đó cho lệnh còn lại.
    const step =
      (conn.prepare("SELECT slot_minutes FROM branches WHERE id = ?").get(c.branch_id) as { slot_minutes: number })
        .slot_minutes * 60000;
    const others = conn
      .prepare(
        "SELECT id, court_id, starts_at, ends_at FROM closures WHERE branch_id = ? AND id <> ? AND ends_at > ? AND starts_at < ?",
      )
      .all(c.branch_id, closureId, nowIso, c.ends_at) as { id: string; court_id: string | null; starts_at: string; ends_at: string }[];
    const reclaim = conn.prepare(
      "INSERT OR IGNORE INTO court_slots (court_id, slot_start, closure_id, state) VALUES (?, ?, ?, 'MAINTENANCE')",
    );
    for (const o of others) {
      const courts = (
        o.court_id
          ? [{ id: o.court_id }]
          : conn.prepare("SELECT id FROM courts WHERE branch_id = ? AND closed_on IS NULL").all(c.branch_id)
      ) as { id: string }[];
      const from = Math.max(Date.parse(o.starts_at), Date.parse(nowIso) - (Date.parse(nowIso) % step));
      for (const ct of courts) {
        for (let t = from; t < Date.parse(o.ends_at); t += step) reclaim.run(ct.id, new Date(t).toISOString(), o.id);
      }
    }
    audit(conn, { branchId: c.branch_id, userId: actorUserId, action: "closure.end", entityId: closureId, at: nowIso });
  });
}

export function cancelBooking(
  bookingId: string,
  opts: { actorUserId: string | null; reason: string },
  now: Date = new Date(),
) {
  const nowIso = now.toISOString();
  const reason = opts.reason.trim().slice(0, 200);
  if (!reason) throw new BookingError("INVALID_INPUT", "Cần nhập lý do hủy.");
  transaction((conn) => {
    const b = lockBooking(conn, bookingId);
    if (b.status === "CANCELLED") return;
    if (b.status !== "HELD" && b.status !== "CONFIRMED") {
      throw new BookingError("INVALID_STATE", "Đơn này không còn hiệu lực để hủy.");
    }
    conn.prepare("DELETE FROM court_slots WHERE booking_id = ?").run(bookingId);
    conn
      .prepare(
        "UPDATE bookings SET status = 'CANCELLED', cancel_reason = ?, hold_expires_at = NULL, updated_at = ? WHERE id = ?",
      )
      .run(reason, nowIso, bookingId);
    audit(conn, {
      branchId: b.branch_id,
      userId: opts.actorUserId,
      action: "booking.cancel",
      entityId: bookingId,
      reason,
      data: { from: b.status },
      at: nowIso,
    });
  });
}

// ---------- Đọc ----------

export type BookingView = {
  id: string;
  code: string;
  status: BookingStatus;
  branch: Branch;
  court_code: string;
  court_name: string;
  starts_at: string;
  ends_at: string;
  hold_expires_at: string | null;
  total_amount: number;
  snapshot: { date: string; start: string; end: string; slots: QuoteSlot[] };
  source: BookingSource;
  customer_name: string | null;
  customer_phone: string | null;
  series_id: string | null;
  cancel_reason: string | null;
  created_at: string;
};

const VIEW_SQL = `
  SELECT b.id, b.code, b.status, b.branch_id, b.starts_at, b.ends_at, b.hold_expires_at, b.total_amount,
         b.price_snapshot, b.source, b.series_id, b.cancel_reason, b.created_at,
         c.code AS court_code, c.name AS court_name, cu.name AS customer_name, cu.phone AS customer_phone
  FROM bookings b
  JOIN courts c ON c.id = b.court_id
  LEFT JOIN customers cu ON cu.id = b.customer_id`;

type ViewRow = Omit<BookingView, "branch" | "snapshot"> & { branch_id: string; price_snapshot: string };

function toView(row: ViewRow, branches = new Map<string, Branch>()): BookingView {
  let branch = branches.get(row.branch_id);
  if (!branch) {
    branch = getBranchById(row.branch_id)!;
    branches.set(row.branch_id, branch);
  }
  const { price_snapshot, ...rest } = row;
  delete (rest as Partial<ViewRow>).branch_id;
  return { ...rest, branch, snapshot: JSON.parse(price_snapshot) };
}

export function getBooking(bookingId: string): BookingView | null {
  const row = db().prepare(`${VIEW_SQL} WHERE b.id = ?`).get(bookingId) as ViewRow | undefined;
  return row ? toView(row) : null;
}

/** Chỉ trả thông tin lịch công khai. Mã đơn không cấp quyền quản lý vé. */
export function lookupBooking(raw: string, now = new Date()) {
  const compact = raw.trim().toUpperCase().replace(/[\s-]/g, "");
  if (!/^[A-Z0-9]{1,16}[A-HJ-NP-Z2-9]{6}$/.test(compact)) return null;
  const code = compact.slice(0, -6) + "-" + compact.slice(-6);
  const row = db().prepare("SELECT id FROM bookings WHERE code = ?").get(code) as { id: string } | undefined;
  const b = row && getBooking(row.id);
  if (!b) return null;
  const expired = b.status === "HELD" && b.hold_expires_at && b.hold_expires_at <= now.toISOString();
  return {
    code: b.code, status: expired ? "EXPIRED" as const : b.status,
    venue: b.branch.name, court: b.court_name, courtCode: b.court_code,
    date: b.snapshot.date, start: b.snapshot.start, end: b.snapshot.end,
    total: b.total_amount,
  };
}

/** Đơn của các chi nhánh trong khoảng thời gian (theo giờ bắt đầu), bỏ đơn hết hạn. */
export function listBookings(branchIds: string[], fromIso: string, toIso: string): BookingView[] {
  if (branchIds.length === 0) return [];
  const marks = branchIds.map(() => "?").join(",");
  const cache = new Map<string, Branch>();
  return (
    db()
      .prepare(
        `${VIEW_SQL} WHERE b.branch_id IN (${marks}) AND b.starts_at >= ? AND b.starts_at < ?
         AND b.status IN ('HELD', 'CONFIRMED') ORDER BY b.starts_at, c.sort_order`,
      )
      .all(...branchIds, fromIso, toIso) as ViewRow[]
  ).map((r) => toView(r, cache));
}

/** Đơn đang giữ chờ nhân viên xác nhận. */
export function listPendingHolds(branchIds: string[], now: Date = new Date()): BookingView[] {
  if (branchIds.length === 0) return [];
  const marks = branchIds.map(() => "?").join(",");
  const cache = new Map<string, Branch>();
  return (
    db()
      .prepare(
        `${VIEW_SQL} WHERE b.branch_id IN (${marks}) AND b.status = 'HELD' AND b.hold_expires_at > ?
         ORDER BY b.hold_expires_at`,
      )
      .all(...branchIds, now.toISOString()) as ViewRow[]
  ).map((r) => toView(r, cache));
}

// ---------- Nhật ký ----------

export function audit(
  conn: DatabaseSync,
  e: {
    branchId: string;
    userId?: string | null;
    action: string;
    entityId: string;
    reason?: string;
    data?: unknown;
    at: string;
  },
) {
  conn
    .prepare(
      `INSERT INTO audit_logs (id, user_id, branch_id, action, entity, entity_id, data, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(newId(), e.userId ?? null, e.branchId, e.action, e.action.split(".")[0], e.entityId, e.data ? JSON.stringify(e.data) : null, e.reason ?? null, e.at);
}
