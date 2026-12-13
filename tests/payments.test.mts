/** Chuyển khoản tự xác nhận (nghiệm thu M3, phần thanh toán). Chạy: npm test */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "smartcourt-pay-"));
process.env.SMARTCOURT_DB = path.join(dir, "test.db");
process.env.SMARTCOURT_SECRET = "test-secret";
const CHECKSUM = "test-checksum-key";
process.env.PAYOS_CLIENT_ID = "cid";
process.env.PAYOS_API_KEY = "key";
process.env.PAYOS_CHECKSUM_KEY = CHECKSUM;

const { db } = await import("../src/lib/db");
const booking = await import("../src/lib/booking");
const schedule = await import("../src/lib/schedule");
const pay = await import("../src/lib/payments");
const { zonedToUtc } = await import("../src/lib/time");

const TZ = "Asia/Ho_Chi_Minh";
const NOW = zonedToUtc("2027-05-10", "08:00", TZ);
const later = (min: number) => new Date(NOW.getTime() + min * 60000);

// Giả lập API payOS.
let lookup: Record<number, unknown> = {};
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = String(url);
  if (u.endsWith("/v2/payment-requests") && init?.method === "POST") {
    const b = JSON.parse(String(init.body));
    const expect = pay.payosCreateSignature(b, CHECKSUM);
    if (b.signature !== expect) return new Response(JSON.stringify({ code: "201", desc: "bad signature" }));
    const data = {
      bin: "970422",
      accountNumber: "0123456789",
      accountName: "SMARTCOURT",
      amount: b.amount,
      description: b.description,
      orderCode: b.orderCode,
      currency: "VND",
      paymentLinkId: `pl-${b.orderCode}`,
      status: "PENDING",
      checkoutUrl: `https://pay.payos.vn/web/pl-${b.orderCode}`,
      qrCode: `000201...${b.orderCode}`,
    };
    return new Response(JSON.stringify({ code: "00", desc: "success", data, signature: pay.hmacHex(CHECKSUM, pay.payosDataString(data)) }));
  }
  const m = /\/v2\/payment-requests\/(\d+)$/.exec(u);
  if (m) return new Response(JSON.stringify(lookup[Number(m[1])] ?? { code: "00", data: { status: "PENDING", amountPaid: 0 } }));
  throw new Error(`fetch không mong đợi: ${u}`);
}) as typeof fetch;

before(() => {
  const c = db();
  const t = "2027-01-01T00:00:00.000Z";
  c.prepare("INSERT INTO organizations VALUES ('org', 'ORG', 'Org', ?)").run(t);
  c.prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u1', 'u@x.test', 'U', 'x', ?)").run(t);
  c.prepare(
    "INSERT INTO branches (id, organization_id, code, slug, name, opened_on, created_at, is_public) VALUES ('A', 'org', 'A', 'a', 'A', '2027-01-01', ?, 1)",
  ).run(t);
  for (let wd = 0; wd <= 6; wd++) c.prepare("INSERT INTO opening_hours VALUES ('A', ?, '06:00', '22:00')").run(wd);
  c.prepare(
    "INSERT INTO price_rules (id, branch_id, start_time, end_time, price_per_hour, valid_from, created_at) VALUES ('p1', 'A', '06:00', '22:00', 100000, '2027-01-01', ?)",
  ).run(t);
  for (const id of ["A01", "A02"]) {
    c.prepare("INSERT INTO courts (id, branch_id, code, name, opened_on, created_at) VALUES (?, 'A', ?, ?, '2027-01-01', ?)").run(id, id, id, t);
  }
});

after(() => {
  globalThis.fetch = realFetch;
  db().close();
  rmSync(dir, { recursive: true, force: true });
});

const A = () => schedule.getBranchBySlug("a", { publicOnly: true })!;
let n = 0;
async function hold(start: string, court = "A01", at = NOW) {
  n++;
  const r = booking.createHold(
    { branch: A(), courtId: court, date: "2027-05-11", start, end: `${String(Number(start.slice(0, 2)) + 1).padStart(2, "0")}:00`, customer: { name: "K", phone: `09${String(20_000_000 + n)}` }, requestId: `pay-req-${n}`, source: "web" },
    at,
  );
  const req = await pay.createPaymentRequest(r.bookingId, "https://example.test/booking", at);
  return { ...r, req };
}

/** Webhook payOS có chữ ký hợp lệ. */
function webhook(orderCode: number, amount: number, reference: string, key = CHECKSUM) {
  const data = {
    orderCode,
    amount,
    description: "X",
    accountNumber: "0123456789",
    reference,
    transactionDateTime: "2027-05-10 08:05:00",
    currency: "VND",
    paymentLinkId: `pl-${orderCode}`,
    code: "00",
    desc: "Thành công",
    counterAccountBankId: "",
    counterAccountBankName: "",
    counterAccountName: null,
    counterAccountNumber: "",
    virtualAccountName: "",
    virtualAccountNumber: "",
  };
  return { code: "00", desc: "success", success: true, data, signature: pay.hmacHex(key, pay.payosDataString(data)) };
}

const status = (id: string) => (db().prepare("SELECT status FROM bookings WHERE id = ?").get(id) as { status: string }).status;
const paymentsOf = (id: string) => (db().prepare("SELECT method, provider, external_ref, amount FROM payments WHERE booking_id = ?").all(id) as object[]).map((r) => ({ ...r })) as {
  method: string;
  provider: string;
  external_ref: string;
  amount: number;
}[];

describe("Chuyển khoản tự xác nhận (payOS)", () => {
  test("AI chỉ chọn điều kiện tìm kiếm, giá và sân lấy từ dữ liệu thật", async () => {
    const { searchChat } = await import("../src/lib/chat");
    const key = process.env.OPENAI_API_KEY;
    const previousFetch = globalThis.fetch;
    let request = "";
    try {
      process.env.OPENAI_API_KEY = "test";
      globalThis.fetch = async (_, init) => {
        request = String(init?.body);
        const content = JSON.stringify({ date:"2027-05-12", start:"14:00", minutes:60, court:1, total:1, paid:true });
        return Response.json({choices:[{ message:{content} }]});
      };
      const result = await searchChat(A(), "Chiều ngày kia, 0901234567", undefined, NOW);
      assert.match(request,/Chiều ngày kia/);
      assert.ok(!request.includes("0901234567"));
      assert.equal(result.offers[0].start,"14:00");
      assert.equal(result.offers[0].total,100000);
      assert.ok(!("paid" in result));
    } finally {
      globalThis.fetch = previousFetch;
      if (key === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = key;
    }
  });
  test("Chat tra lịch, giữ sân, loại giờ đã giữ và chỉ xác nhận khi payOS báo đúng tiền", async () => {
    const { searchChat, parseLocal } = await import("../src/lib/chat");
    const key = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      assert.deepEqual(parseLocal("Mai 18h trong 90 phút", "2027-05-10"), {
        date: "2027-05-11", start: "18:00", minutes: 90,
      });
      const first = await searchChat(A(), "Ngày mai 18h trong 1 tiếng", undefined, NOW);
      const next = await searchChat(A(), "sân 2", first.state, NOW);
      assert.equal(next.offers.length, 1);
      const o = next.offers[0];
      assert.equal(o.id,"A02");
      assert.equal(o.total,100000);
      const r = booking.createHold({
        branch:A(), courtId:o.id, date:o.date, start:o.start, end:o.end, source:"assistant",
        customer:{ name:"Khách", phone:"0900000111" }, requestId:"chat-test-01",
      }, NOW);
      const req = await pay.createPaymentRequest(r.bookingId, "https://example.test/booking", NOW);
      const busy = await searchChat(A(), "18h", next.state, NOW);
      assert.ok(!busy.offers.some(x => x.start === o.start));
      assert.equal(status(r.bookingId),"HELD");
      pay.handlePayosWebhook(webhook(req.order_code, req.amount, "chat-payment"), later(1));
      assert.equal(status(r.bookingId),"CONFIRMED");
      assert.equal(pay.getPaymentRequest(r.bookingId)?.status,"PAID");
    } finally {
      if (key !== undefined) process.env.OPENAI_API_KEY = key;
    }
  });
  test("Tạo mã: đúng số tiền của đơn, nội dung là mã đơn (≤ 9 ký tự), có QR và link thanh toán", async () => {
    const h = await hold("08:00");
    assert.equal(h.req.amount, 100_000);
    assert.ok(h.req.description.length <= 9);
    assert.equal(h.req.description, h.code.replace("-", ""));
    assert.ok(h.req.qr_code && h.req.checkout_url);
    // Gọi lại không tạo yêu cầu mới.
    const again = await pay.createPaymentRequest(h.bookingId, "https://example.test/booking", NOW);
    assert.equal(again.order_code, h.req.order_code);
  });

  test("Trả đúng tiền: đơn tự xác nhận, ghi khoản thu với mã giao dịch; webhook lặp không ghi tiền lần hai", async () => {
    const h = await hold("09:00");
    const r = pay.handlePayosWebhook(webhook(h.req.order_code, 100_000, "TF001"), later(3));
    assert.ok(r && r !== "ignored");
    assert.equal(r.outcome, "confirmed");
    assert.equal(status(h.bookingId), "CONFIRMED");
    assert.deepEqual(paymentsOf(h.bookingId), [{ method: "gateway", provider: "payos", external_ref: "TF001", amount: 100_000 }]);
    const slot = db().prepare("SELECT state FROM court_slots WHERE booking_id = ? LIMIT 1").get(h.bookingId) as { state: string };
    assert.equal(slot.state, "SOLD");

    const dup = pay.handlePayosWebhook(webhook(h.req.order_code, 100_000, "TF001"), later(4));
    assert.ok(dup && dup !== "ignored" && dup.duplicate && dup.outcome === "confirmed");
    assert.equal(paymentsOf(h.bookingId).length, 1);
  });

  test("Chữ ký sai hoặc dữ liệu bị sửa: từ chối, không xác nhận", async () => {
    const h = await hold("10:00");
    assert.equal(pay.handlePayosWebhook(webhook(h.req.order_code, 100_000, "TF002", "wrong-key"), later(2)), null);
    const tampered = webhook(h.req.order_code, 1_000, "TF003");
    tampered.data.amount = 100_000; // sửa số tiền sau khi ký
    assert.equal(pay.handlePayosWebhook(tampered, later(2)), null);
    assert.equal(status(h.bookingId), "HELD");
  });

  test("Chuyển thiếu hoặc thừa: không xác nhận, vào danh sách đối soát", async () => {
    const h = await hold("11:00");
    const r = pay.handlePayosWebhook(webhook(h.req.order_code, 50_000, "TF004"), later(2));
    assert.ok(r && r !== "ignored");
    assert.equal(r.outcome, "needs_review");
    assert.match(r.reason!, /Sai số tiền/);
    assert.equal(status(h.bookingId), "HELD");
    assert.ok(pay.listReviewItems(["A"], false).some((x) => x.reference === "TF004"));
  });

  test("Trả sau khi hết hạn giữ: sân còn trống thì tự xác nhận, sân đã có người thì cần đối soát", async () => {
    const h1 = await hold("12:00");
    const r1 = pay.handlePayosWebhook(webhook(h1.req.order_code, 100_000, "TF005"), later(15));
    assert.ok(r1 && r1 !== "ignored");
    assert.equal(r1.outcome, "late_confirmed");
    assert.equal(status(h1.bookingId), "CONFIRMED");

    const h2 = await hold("13:00");
    // Hết hạn, người khác đặt mất giờ đó.
    const other = booking.createHold(
      { branch: A(), courtId: "A01", date: "2027-05-11", start: "13:00", end: "14:00", customer: { name: "B", phone: "0977111222" }, requestId: "pay-other-1", source: "web" },
      later(12),
    );
    const r2 = pay.handlePayosWebhook(webhook(h2.req.order_code, 100_000, "TF006"), later(13));
    assert.ok(r2 && r2 !== "ignored");
    assert.equal(r2.outcome, "needs_review");
    assert.equal(status(h2.bookingId), "EXPIRED");
    assert.equal(status(other.bookingId), "HELD", "không ghi đè đơn của người khác");
  });

  test("Hủy trước khi nhận tiền, hoặc nhân viên đã xác nhận rồi khách vẫn chuyển: cần đối soát", async () => {
    const h1 = await hold("14:00");
    booking.cancelBooking(h1.bookingId, { actorUserId: null, reason: "Khách đổi ý" }, later(1));
    const r1 = pay.handlePayosWebhook(webhook(h1.req.order_code, 100_000, "TF007"), later(2));
    assert.ok(r1 && r1 !== "ignored" && r1.outcome === "needs_review");
    assert.equal(status(h1.bookingId), "CANCELLED");

    const h2 = await hold("15:00");
    booking.confirmBooking(h2.bookingId, "u1", later(1), { method: "cash" });
    const r2 = pay.handlePayosWebhook(webhook(h2.req.order_code, 100_000, "TF008"), later(2));
    assert.ok(r2 && r2 !== "ignored" && r2.outcome === "needs_review");
    assert.equal(paymentsOf(h2.bookingId).length, 1, "không ghi khoản thu thứ hai");
  });

  test("Webhook mẫu khi đăng ký và giao dịch không khớp đơn", () => {
    assert.equal(pay.handlePayosWebhook({ ...webhook(123, 3000, "TF230204212323"), data: { ...webhook(123, 3000, "x").data, description: "VQRIO123" }, signature: pay.hmacHex(CHECKSUM, pay.payosDataString({ ...webhook(123, 3000, "x").data, description: "VQRIO123" })) }), "ignored");
    const r = pay.handlePayosWebhook(webhook(999999, 10_000, "TF009"), later(1));
    assert.ok(r && r !== "ignored" && r.outcome === "needs_review" && r.reason === "Không khớp đơn nào");
  });

  test("Mất webhook: tác vụ nền tra cứu payOS thấy đã trả và tự xác nhận", async () => {
    const h = await hold("16:00");
    lookup[h.req.order_code] = {
      code: "00",
      data: { status: "PAID", amount: 100_000, amountPaid: 100_000, transactions: [{ reference: "TF010", amount: 100_000, transactionDateTime: "2027-05-10 08:06:00" }] },
    };
    await pay.pollPendingPayments(later(5));
    assert.equal(status(h.bookingId), "CONFIRMED");
    assert.equal(paymentsOf(h.bookingId)[0].external_ref, "TF010");
    // Webhook đến muộn sau đó: trùng mã giao dịch, không ghi thêm.
    pay.handlePayosWebhook(webhook(h.req.order_code, 100_000, "TF010"), later(6));
    assert.equal(paymentsOf(h.bookingId).length, 1);
    lookup = {};
  });

  test("Đánh dấu đã xử lý mục đối soát", () => {
    const item = pay.listReviewItems(["A"], true)[0];
    pay.resolveReviewItem(item.id, "u1", "Đã hoàn tiền cho khách");
    assert.ok(!pay.listReviewItems(["A"], true).some((x) => x.id === item.id));
  });
});

describe("Chế độ mô phỏng (chưa cấu hình payOS)", () => {
  test("Tạo mã minh họa và nút giả lập xác nhận đơn", async () => {
    const saved = process.env.PAYOS_CHECKSUM_KEY;
    delete process.env.PAYOS_CHECKSUM_KEY;
    try {
      assert.equal(pay.activeProvider(), "mock");
      const h = await hold("17:00", "A02");
      assert.equal(h.req.provider, "mock");
      const r = pay.simulateTransfer(h.bookingId, later(2));
      assert.equal(r.outcome, "confirmed");
      assert.equal(status(h.bookingId), "CONFIRMED");
    } finally {
      process.env.PAYOS_CHECKSUM_KEY = saved;
    }
  });
});
