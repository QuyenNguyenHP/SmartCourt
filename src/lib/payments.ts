/**
 * Thanh toán chuyển khoản tự xác nhận (SmartCourt_Plan.md, mục 05).
 *
 * Luồng:
 *   1. Khách giữ sân (HELD) -> máy chủ tạo yêu cầu thanh toán với mã đơn số (orderCode), số tiền đúng
 *      của đơn và hạn = hạn giữ chỗ. Khách quét VietQR (hoặc mở trang thanh toán payOS).
 *   2. Ngân hàng báo tiền về -> payOS gọi webhook. Máy chủ kiểm tra chữ ký HMAC-SHA256 bằng checksum key,
 *      rồi đối chiếu mã đơn và số tiền. Nếu webhook không tới, tác vụ nền tra cứu trạng thái qua API.
 *   3. Đúng tiền, đơn còn giữ -> xác nhận đơn, ghi khoản thu (mã giao dịch duy nhất) trong một giao dịch DB.
 *      Webhook lặp lại trả kết quả cũ, không ghi tiền hai lần.
 *   4. Sai tiền, trả hai lần, trả khi đơn đã hủy, không khớp đơn -> vào danh sách cần đối soát cho nhân viên.
 *      Trả sau khi hết hạn giữ: nếu sân vẫn trống thì tự giữ lại và xác nhận, nếu không thì cần đối soát.
 *
 * Chưa cấu hình payOS (thiếu PAYOS_CLIENT_ID / PAYOS_API_KEY / PAYOS_CHECKSUM_KEY) thì chạy chế độ mô phỏng:
 * vẫn đủ luồng trên, có nút "giả lập đã chuyển khoản" trên máy dev để thử.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { db, transaction } from "./db";
import { newId } from "./crypto";
import { audit, confirmBooking, releaseExpired } from "./booking";
import { BookingError } from "./schedule";

const PAYOS_API = "https://api-merchant.payos.vn";

export type Provider = "payos" | "mock";

export function payosConfig() {
  const clientId = process.env.PAYOS_CLIENT_ID;
  const apiKey = process.env.PAYOS_API_KEY;
  const checksumKey = process.env.PAYOS_CHECKSUM_KEY;
  return clientId && apiKey && checksumKey ? { clientId, apiKey, checksumKey } : null;
}

export const activeProvider = (): Provider => (payosConfig() ? "payos" : "mock");

/** Có cho phép nút giả lập chuyển khoản không (chỉ khi chưa cấu hình payOS và không phải production). */
export const canSimulate = () => activeProvider() === "mock" && process.env.NODE_ENV !== "production";

// ---------- Chữ ký payOS ----------

function sortObj(o: Record<string, unknown>) {
  return Object.keys(o)
    .sort()
    .reduce<Record<string, unknown>>((acc, k) => ((acc[k] = o[k]), acc), {});
}

/** Chuỗi ký của payOS cho dữ liệu webhook / phản hồi: khóa theo alphabet, key=value nối bằng &. */
export function payosDataString(data: Record<string, unknown>): string {
  const sorted = sortObj(data);
  return Object.keys(sorted)
    .filter((k) => sorted[k] !== undefined)
    .map((k) => {
      let v: unknown = sorted[k];
      if (v && Array.isArray(v)) v = JSON.stringify(v.map((x) => (x && typeof x === "object" ? sortObj(x as Record<string, unknown>) : x)));
      if (v === null || v === undefined || v === "undefined" || v === "null") v = "";
      return `${k}=${v}`;
    })
    .join("&");
}

export const hmacHex = (key: string, s: string) => createHmac("sha256", key).update(s).digest("hex");

function safeEqualHex(a: string, b: string) {
  if (!/^[0-9a-f]+$/i.test(a) || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

export function verifyPayosSignature(data: Record<string, unknown>, signature: string, checksumKey: string): boolean {
  return safeEqualHex(hmacHex(checksumKey, payosDataString(data)), String(signature ?? "").toLowerCase());
}

/** Chữ ký khi tạo link: amount, cancelUrl, description, orderCode, returnUrl (theo alphabet). */
export function payosCreateSignature(
  p: { amount: number; cancelUrl: string; description: string; orderCode: number; returnUrl: string },
  checksumKey: string,
) {
  return hmacHex(
    checksumKey,
    `amount=${p.amount}&cancelUrl=${p.cancelUrl}&description=${p.description}&orderCode=${p.orderCode}&returnUrl=${p.returnUrl}`,
  );
}

// ---------- Yêu cầu thanh toán ----------

export type PaymentRequestRow = {
  id: string;
  booking_id: string;
  provider: Provider;
  order_code: number;
  amount: number;
  description: string;
  checkout_url: string | null;
  qr_code: string | null;
  bank_bin: string | null;
  account_number: string | null;
  account_name: string | null;
  status: "PENDING" | "PAID" | "CANCELLED" | "EXPIRED";
  expires_at: string;
  created_at: string;
  paid_at: string | null;
};

export function getPaymentRequest(bookingId: string): PaymentRequestRow | null {
  const row = db()
    .prepare("SELECT * FROM payment_requests WHERE booking_id = ? ORDER BY created_at DESC LIMIT 1")
    .get(bookingId) as PaymentRequestRow | undefined;
  return row ? { ...row } : null;
}

/** Nội dung chuyển khoản: mã đơn bỏ dấu gạch (tối đa 9 ký tự với tài khoản không liên kết payOS). */
export const transferDescription = (bookingCode: string) => bookingCode.replace(/[^A-Za-z0-9]/g, "").slice(0, 9).toUpperCase();

/**
 * Tạo (hoặc dùng lại) yêu cầu thanh toán cho đơn đang giữ. `returnUrl` là trang đơn của khách.
 * Bước gọi API nằm ngoài giao dịch DB; lỗi API đánh dấu yêu cầu CANCELLED để có thể thử lại.
 */
export async function createPaymentRequest(bookingId: string, returnUrl: string, now: Date = new Date()): Promise<PaymentRequestRow> {
  const nowIso = now.toISOString();
  const provider = activeProvider();
  const prepared = transaction((conn) => {
    const b = conn
      .prepare("SELECT id, code, status, hold_expires_at, total_amount FROM bookings WHERE id = ?")
      .get(bookingId) as { id: string; code: string; status: string; hold_expires_at: string | null; total_amount: number } | undefined;
    if (!b) throw new BookingError("NOT_FOUND", "Không tìm thấy đơn.");
    if (b.status !== "HELD" || !b.hold_expires_at || b.hold_expires_at <= nowIso) {
      throw new BookingError("INVALID_STATE", "Đơn không còn chờ thanh toán.");
    }
    if (b.total_amount <= 0) throw new BookingError("INVALID_STATE", "Đơn không có số tiền cần thanh toán.");
    const existing = conn
      .prepare("SELECT * FROM payment_requests WHERE booking_id = ? AND status = 'PENDING' AND expires_at > ? ORDER BY created_at DESC LIMIT 1")
      .get(bookingId, nowIso) as PaymentRequestRow | undefined;
    if (existing && existing.amount === b.total_amount && (existing.qr_code || existing.checkout_url)) return { reuse: { ...existing } };
    if (existing) conn.prepare("UPDATE payment_requests SET status = 'CANCELLED' WHERE id = ?").run(existing.id);

    const max = (conn.prepare("SELECT MAX(order_code) AS m FROM payment_requests").get() as { m: number | null }).m;
    const orderCode = Math.max(max ?? 0, 100000) + 1;
    const id = newId();
    const description = transferDescription(b.code);
    conn
      .prepare(
        `INSERT INTO payment_requests (id, booking_id, provider, order_code, amount, description, status, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
      )
      .run(id, bookingId, provider, orderCode, b.total_amount, description, b.hold_expires_at, nowIso);
    return { id, orderCode, amount: b.total_amount, description, expiresAt: b.hold_expires_at };
  });
  if ("reuse" in prepared && prepared.reuse) return prepared.reuse;
  const p = prepared as { id: string; orderCode: number; amount: number; description: string; expiresAt: string };

  let update: Partial<PaymentRequestRow> & { payment_link_id?: string | null };
  if (provider === "mock") {
    // Chuỗi minh họa; không phải mã chuyển khoản thật.
    update = { qr_code: `SMARTCOURT-DEMO|${p.orderCode}|${p.amount}|${p.description}`, checkout_url: null };
  } else {
    const cfg = payosConfig()!;
    const body = {
      orderCode: p.orderCode,
      amount: p.amount,
      description: p.description,
      returnUrl,
      cancelUrl: returnUrl,
      expiredAt: Math.floor(Date.parse(p.expiresAt) / 1000),
    };
    try {
      const res = await fetch(`${PAYOS_API}/v2/payment-requests`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-client-id": cfg.clientId, "x-api-key": cfg.apiKey },
        body: JSON.stringify({ ...body, signature: payosCreateSignature(body, cfg.checksumKey) }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await res.json()) as { code?: string; desc?: string; data?: Record<string, unknown>; signature?: string };
      if (json.code !== "00" || !json.data) throw new Error(`payOS: ${json.code} ${json.desc}`);
      if (json.signature && !verifyPayosSignature(json.data, json.signature, cfg.checksumKey)) throw new Error("payOS: chữ ký phản hồi không hợp lệ");
      update = {
        checkout_url: String(json.data.checkoutUrl ?? "") || null,
        qr_code: String(json.data.qrCode ?? "") || null,
        payment_link_id: String(json.data.paymentLinkId ?? "") || null,
        bank_bin: String(json.data.bin ?? "") || null,
        account_number: String(json.data.accountNumber ?? "") || null,
        account_name: String(json.data.accountName ?? "") || null,
      };
    } catch (err) {
      db().prepare("UPDATE payment_requests SET status = 'CANCELLED' WHERE id = ?").run(p.id);
      console.error("[payments] Tạo yêu cầu thanh toán lỗi:", err);
      throw new BookingError("INVALID_STATE", "Chưa tạo được mã chuyển khoản. Thử lại sau ít phút hoặc liên hệ quầy.");
    }
  }
  db()
    .prepare(
      `UPDATE payment_requests SET checkout_url = ?, qr_code = ?, payment_link_id = ?, bank_bin = ?, account_number = ?, account_name = ?
       WHERE id = ?`,
    )
    .run(
      update.checkout_url ?? null,
      update.qr_code ?? null,
      update.payment_link_id ?? null,
      update.bank_bin ?? null,
      update.account_number ?? null,
      update.account_name ?? null,
      p.id,
    );
  return getPaymentRequest(bookingId)!;
}

// ---------- Nhận tiền ----------

export type TransferEvent = {
  provider: Provider;
  orderCode: number | null;
  amount: number;
  reference: string; // mã giao dịch ngân hàng (duy nhất)
  paidAt: string; // ISO
  payload: unknown;
};

export type TransferOutcome = { outcome: "confirmed" | "late_confirmed" | "needs_review"; reason?: string; duplicate: boolean; bookingId?: string };

/** Giữ lại các ô của đơn đã hết hạn nếu tất cả còn trống và giờ chơi chưa tới. */
function reacquire(conn: DatabaseSync, bookingId: string, nowIso: string): boolean {
  const b = conn
    .prepare("SELECT court_id, starts_at, price_snapshot FROM bookings WHERE id = ?")
    .get(bookingId) as { court_id: string; starts_at: string; price_snapshot: string };
  if (b.starts_at <= nowIso) return false;
  const slots = (JSON.parse(b.price_snapshot) as { slots: { slot_start: string }[] }).slots;
  const taken = conn.prepare("SELECT 1 FROM court_slots WHERE court_id = ? AND slot_start = ?");
  if (slots.some((s) => taken.get(b.court_id, s.slot_start))) return false;
  const ins = conn.prepare("INSERT INTO court_slots (court_id, slot_start, booking_id, state) VALUES (?, ?, ?, 'SOLD')");
  for (const s of slots) ins.run(b.court_id, s.slot_start, bookingId);
  conn.prepare("UPDATE bookings SET status = 'CONFIRMED', hold_expires_at = NULL, updated_at = ? WHERE id = ?").run(nowIso, bookingId);
  return true;
}

/**
 * Xử lý một giao dịch tiền về. Gọi lại với cùng mã giao dịch trả kết quả cũ.
 * Không bao giờ ghi đè lịch đã bán cho người khác.
 */
export function handleTransfer(evt: TransferEvent, now: Date = new Date()): TransferOutcome {
  const nowIso = now.toISOString();
  return transaction((conn) => {
    const seen = conn
      .prepare("SELECT outcome, reason, booking_id FROM payment_events WHERE provider = ? AND reference = ?")
      .get(evt.provider, evt.reference) as { outcome: TransferOutcome["outcome"]; reason: string | null; booking_id: string | null } | undefined;
    if (seen) return { outcome: seen.outcome, reason: seen.reason ?? undefined, duplicate: true, bookingId: seen.booking_id ?? undefined };

    releaseExpired(conn, nowIso);
    const req =
      evt.orderCode === null
        ? undefined
        : (conn
            .prepare(
              `SELECT r.id, r.booking_id, r.amount, r.status, b.status AS booking_status, b.branch_id, b.code, b.hold_expires_at
               FROM payment_requests r JOIN bookings b ON b.id = r.booking_id WHERE r.order_code = ? AND r.provider = ?`,
            )
            .get(evt.orderCode, evt.provider) as
            | { id: string; booking_id: string; amount: number; status: string; booking_status: string; branch_id: string; code: string; hold_expires_at: string | null }
            | undefined);

    let outcome: TransferOutcome["outcome"] = "needs_review";
    let reason: string | undefined;
    const note = `Chuyển khoản tự động ${evt.provider} · ${evt.reference}`;

    if (!req) {
      reason = "Không khớp đơn nào";
    } else if (evt.amount !== req.amount) {
      reason = `Sai số tiền: nhận ${evt.amount.toLocaleString("vi-VN")}đ, đơn ${req.amount.toLocaleString("vi-VN")}đ`;
    } else if (req.status === "PAID") {
      reason = "Đơn đã được thanh toán trước đó (có thể trả hai lần)";
    } else if (req.booking_status === "HELD") {
      confirmBooking(req.booking_id, null, now, {
        method: "gateway",
        amount: evt.amount,
        provider: evt.provider,
        externalRef: evt.reference,
        note,
      });
      outcome = "confirmed";
    } else if (req.booking_status === "EXPIRED") {
      if (reacquire(conn, req.booking_id, nowIso)) {
        conn
          .prepare(
            `INSERT INTO payments (id, booking_id, branch_id, method, provider, external_ref, amount, fee, paid_at, note, created_at)
             VALUES (?, ?, ?, 'gateway', ?, ?, ?, 0, ?, ?, ?)`,
          )
          .run(newId(), req.booking_id, req.branch_id, evt.provider, evt.reference, evt.amount, nowIso, note, nowIso);
        outcome = "late_confirmed";
        reason = "Trả sau khi hết hạn giữ; sân vẫn trống nên đã xác nhận";
      } else {
        reason = "Trả sau khi hết hạn giữ và sân đã có người khác: cần đổi giờ hoặc hoàn tiền";
      }
    } else if (req.booking_status === "CONFIRMED") {
      reason = "Đơn đã được nhân viên xác nhận trước đó (có thể trả hai lần)";
    } else {
      reason = "Đơn đã hủy trước khi nhận tiền: cần hoàn tiền";
    }

    if (req && (outcome === "confirmed" || outcome === "late_confirmed")) {
      conn.prepare("UPDATE payment_requests SET status = 'PAID', paid_at = ? WHERE id = ?").run(nowIso, req.id);
    }
    conn
      .prepare(
        `INSERT INTO payment_events (id, provider, reference, order_code, booking_id, branch_id, amount, outcome, reason, payload, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        newId(),
        evt.provider,
        evt.reference,
        evt.orderCode,
        req?.booking_id ?? null,
        req?.branch_id ?? null,
        evt.amount,
        outcome,
        reason ?? null,
        JSON.stringify(evt.payload ?? null).slice(0, 4000),
        nowIso,
      );
    if (req) {
      audit(conn, {
        branchId: req.branch_id,
        action: `payment.${outcome}`,
        entityId: req.booking_id,
        data: { reference: evt.reference, amount: evt.amount, reason },
        at: nowIso,
      });
    }
    return { outcome, reason, duplicate: false, bookingId: req?.booking_id };
  });
}

/** Webhook payOS: kiểm tra chữ ký rồi xử lý. Trả null nếu chữ ký sai. */
export function handlePayosWebhook(body: unknown, now: Date = new Date()): TransferOutcome | "ignored" | null {
  const cfg = payosConfig();
  if (!cfg) return null;
  const b = body as { code?: string; success?: boolean; data?: Record<string, unknown>; signature?: string };
  if (!b?.data || typeof b.signature !== "string") return null;
  if (!verifyPayosSignature(b.data, b.signature, cfg.checksumKey)) return null;
  const d = b.data;
  // Chỉ giao dịch thành công mới là tiền về.
  if (b.code !== "00" || (d.code !== undefined && d.code !== "00")) return "ignored";
  const orderCode = Number(d.orderCode);
  // payOS gửi một webhook mẫu (orderCode 123) khi đăng ký địa chỉ webhook: chỉ cần trả 2xx.
  if (orderCode === 123 && String(d.description ?? "").startsWith("VQRIO")) return "ignored";
  return handleTransfer(
    {
      provider: "payos",
      orderCode: Number.isSafeInteger(orderCode) ? orderCode : null,
      amount: Number(d.amount),
      reference: String(d.reference || d.paymentLinkId || `payos-${orderCode}`),
      paidAt: nowIsoFromVn(String(d.transactionDateTime ?? "")) ?? now.toISOString(),
      payload: d,
    },
    now,
  );
}

/** "2023-02-04 18:25:00" giờ Việt Nam -> ISO UTC. */
function nowIsoFromVn(s: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2})?/.exec(s);
  if (!m) return null;
  const t = Date.parse(`${m[1]}T${m[2]}${m[3] ?? ":00"}+07:00`);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/**
 * Dự phòng khi mất webhook: tra cứu các yêu cầu payOS còn chờ. Gọi từ tác vụ nền.
 * Mỗi yêu cầu tra tối đa 20 giây một lần, và chỉ trong lúc đơn còn giữ (cộng 10 phút trễ).
 */
export async function pollPendingPayments(now: Date = new Date()): Promise<number> {
  const nowIso = now.toISOString();
  db().prepare("UPDATE payment_requests SET status = 'EXPIRED' WHERE status = 'PENDING' AND expires_at <= ?").run(
    new Date(now.getTime() - 10 * 60000).toISOString(),
  );
  const cfg = payosConfig();
  if (!cfg) return 0;
  const due = db()
    .prepare(
      `SELECT id, order_code FROM payment_requests
       WHERE provider = 'payos' AND status = 'PENDING' AND (last_checked_at IS NULL OR last_checked_at <= ?) LIMIT 20`,
    )
    .all(new Date(now.getTime() - 20_000).toISOString()) as { id: string; order_code: number }[];
  let handled = 0;
  for (const r of due) {
    db().prepare("UPDATE payment_requests SET last_checked_at = ? WHERE id = ?").run(nowIso, r.id);
    try {
      const res = await fetch(`${PAYOS_API}/v2/payment-requests/${r.order_code}`, {
        headers: { "x-client-id": cfg.clientId, "x-api-key": cfg.apiKey },
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await res.json()) as {
        code?: string;
        data?: { status?: string; amount?: number; amountPaid?: number; transactions?: { reference?: string; amount?: number; transactionDateTime?: string }[] };
      };
      const d = json.data;
      if (json.code !== "00" || !d) continue;
      const tx = Array.isArray(d.transactions) ? d.transactions : [];
      if (d.status === "PAID" || (d.amountPaid ?? 0) > 0) {
        for (const t of tx.length ? tx : [{ reference: `payos-${r.order_code}`, amount: d.amountPaid }]) {
          handleTransfer(
            {
              provider: "payos",
              orderCode: r.order_code,
              amount: Number(t.amount ?? 0),
              reference: String(t.reference ?? `payos-${r.order_code}`),
              paidAt: nowIsoFromVn(String(t.transactionDateTime ?? "")) ?? nowIso,
              payload: { via: "poll", ...t },
            },
            now,
          );
          handled++;
        }
      } else if (d.status === "CANCELLED" || d.status === "EXPIRED") {
        db().prepare("UPDATE payment_requests SET status = ? WHERE id = ?").run(d.status, r.id);
      }
    } catch (err) {
      console.error("[payments] Tra cứu payOS lỗi:", err);
    }
  }
  return handled;
}

/** Chế độ mô phỏng: coi như khách đã chuyển đúng số tiền. Chỉ dùng trên máy dev. */
export function simulateTransfer(bookingId: string, now: Date = new Date(), amount?: number): TransferOutcome {
  if (!canSimulate()) throw new BookingError("FORBIDDEN", "Chỉ giả lập được khi chưa cấu hình payOS và không ở môi trường production.");
  const req = getPaymentRequest(bookingId);
  if (!req || req.provider !== "mock") throw new BookingError("NOT_FOUND", "Đơn chưa có mã chuyển khoản.");
  return handleTransfer(
    {
      provider: "mock",
      orderCode: req.order_code,
      amount: amount ?? req.amount,
      reference: `MOCK-${req.order_code}-${amount ?? req.amount}`,
      paidAt: now.toISOString(),
      payload: { simulated: true },
    },
    now,
  );
}

// ---------- Đối soát ----------

export type ReviewItem = {
  id: string;
  provider: string;
  reference: string | null;
  amount: number | null;
  outcome: string;
  reason: string | null;
  received_at: string;
  booking_id: string | null;
  booking_code: string | null;
  customer_name: string | null;
  customer_phone: string | null;
};

/** Giao dịch cần nhân viên xử lý (chưa đánh dấu xong), của các chi nhánh được xem. */
export function listReviewItems(branchIds: string[], includeUnmatched: boolean): ReviewItem[] {
  const marks = branchIds.map(() => "?").join(",") || "''";
  return (
    db()
      .prepare(
        `SELECT e.id, e.provider, e.reference, e.amount, e.outcome, e.reason, e.received_at, e.booking_id,
                b.code AS booking_code, cu.name AS customer_name, cu.phone AS customer_phone
         FROM payment_events e
         LEFT JOIN bookings b ON b.id = e.booking_id
         LEFT JOIN customers cu ON cu.id = b.customer_id
         WHERE e.outcome = 'needs_review' AND e.resolved_at IS NULL
           AND (e.branch_id IN (${marks}) ${includeUnmatched ? "OR e.branch_id IS NULL" : ""})
         ORDER BY e.received_at DESC LIMIT 50`,
      )
      .all(...branchIds) as ReviewItem[]
  ).map((r) => ({ ...r }));
}

export function resolveReviewItem(id: string, actorUserId: string, resolution: string, now: Date = new Date()) {
  const text = resolution.trim().slice(0, 200);
  if (!text) throw new BookingError("INVALID_INPUT", "Ghi cách đã xử lý (đã hoàn, đổi giờ, đã đối chiếu…).");
  const r = db()
    .prepare("UPDATE payment_events SET resolved_at = ?, resolved_by = ?, resolution = ? WHERE id = ? AND resolved_at IS NULL")
    .run(now.toISOString(), actorUserId, text, id);
  if (r.changes === 0) throw new BookingError("NOT_FOUND", "Mục này đã được xử lý.");
}
