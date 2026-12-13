/**
 * Kiểm thử nghiệm thu M1 (xem SmartCourt_Plan.md, mục 03).
 * Chạy: npm test   (dùng DB tạm, không đụng data/smartcourt.db)
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const dir = mkdtempSync(path.join(tmpdir(), "smartcourt-test-"));
process.env.SMARTCOURT_DB = path.join(dir, "test.db");
process.env.SMARTCOURT_SECRET = "test-secret";

// Nạp module sau khi đặt biến môi trường.
const { db } = await import("../src/lib/db");
const booking = await import("../src/lib/booking");
const schedule = await import("../src/lib/schedule");

// 12:00 ngày 13/12/2026 giờ Việt Nam.
const NOW = new Date("2026-12-13T05:00:00.000Z");
const DAY = "2026-12-14";

let reqSeq = 0;
const rid = () => `test-request-${++reqSeq}-${Math.random().toString(36).slice(2)}`;

function setup() {
  const c = db();
  const t = NOW.toISOString();
  c.prepare("INSERT INTO organizations VALUES ('org', 'ORG', 'Org', ?)").run(t);
  for (const [id, code, n] of [
    ["brA", "A", 4],
    ["brB", "B", 5],
  ] as const) {
    c.prepare(
      `INSERT INTO branches (id, organization_id, code, slug, name, opened_on, created_at, is_public)
       VALUES (?, 'org', ?, ?, ?, '2026-01-01', ?, 1)`,
    ).run(id, code, code.toLowerCase(), `Chi nhánh ${code}`, t);
    for (let i = 1; i <= n; i++) {
      const cc = `${code}0${i}`;
      c.prepare("INSERT INTO courts (id, branch_id, code, name, sort_order, opened_on, created_at) VALUES (?, ?, ?, ?, ?, '2026-01-01', ?)")
        .run(cc, id, cc, `Sân 0${i}`, i, t);
    }
    for (let wd = 0; wd <= 6; wd++) {
      c.prepare("INSERT INTO opening_hours VALUES (?, ?, '06:00', '22:00')").run(id, wd);
    }
    c.prepare("INSERT INTO price_rules (id, branch_id, start_time, end_time, price_per_hour, valid_from, created_at) VALUES (?, ?, '06:00', '18:00', 100000, '2026-01-01', ?)").run(`${id}-p1`, id, t);
    c.prepare("INSERT INTO price_rules (id, branch_id, start_time, end_time, price_per_hour, valid_from, created_at) VALUES (?, ?, '18:00', '22:00', 150000, '2026-01-01', ?)").run(`${id}-p2`, id, t);
  }
}

const A = () => schedule.getBranchBySlug("a", { publicOnly: true })!;
const B = () => schedule.getBranchBySlug("b", { publicOnly: true })!;

function hold(branch: ReturnType<typeof A>, courtId: string, start: string, end: string, opts: Partial<{ phone: string; requestId: string; now: Date; date: string }> = {}) {
  return booking.createHold(
    {
      branch,
      courtId,
      date: opts.date ?? DAY,
      start,
      end,
      customer: { name: "Khách thử", phone: opts.phone ?? `09${String(reqSeq + 10000000).slice(-8)}` },
      requestId: opts.requestId ?? rid(),
      source: "web",
    },
    opts.now ?? NOW,
  );
}

function expectError(fn: () => unknown, code: string) {
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof schedule.BookingError, `cần BookingError, nhận ${err}`);
    assert.equal(err.code, code);
    return true;
  });
}

before(setup);
after(() => {
  db().close();
  rmSync(dir, { recursive: true, force: true });
});

describe("Tính giá", () => {
  test("17:30–19:00 với 100.000đ/giờ trước 18h và 150.000đ/giờ sau 18h = 200.000đ", () => {
    const q = schedule.quote(A(), "A01", DAY, "17:30", "19:00", NOW);
    assert.equal(q.total, 200_000);
    assert.deepEqual(q.slots.map((s) => [s.local, s.price]), [
      ["17:30", 50_000],
      ["18:00", 75_000],
      ["18:30", 75_000],
    ]);
  });

  test("Giờ lưu UTC: 19:00 giờ Việt Nam = 12:00 UTC", () => {
    const q = schedule.quote(A(), "A02", DAY, "19:00", "21:00", NOW);
    assert.equal(q.startsAt, "2026-12-14T12:00:00.000Z");
    assert.equal(q.slots.length, 4); // 19:00, 19:30, 20:00, 20:30 — không chiếm ô 21:00
    assert.equal(q.slots.at(-1)!.local, "20:30");
  });

  test("Từ chối: dưới 60 phút, lệch bước 30 phút, ngoài giờ mở cửa, giờ đã qua, quá xa", () => {
    expectError(() => schedule.quote(A(), "A01", DAY, "19:00", "19:30", NOW), "TOO_SHORT");
    expectError(() => schedule.quote(A(), "A01", DAY, "19:15", "20:15", NOW), "NOT_ALIGNED");
    expectError(() => schedule.quote(A(), "A01", DAY, "21:30", "22:30", NOW), "CLOSED");
    expectError(() => schedule.quote(A(), "A01", "2026-12-13", "11:00", "12:00", NOW), "IN_PAST");
    expectError(() => schedule.quote(A(), "A01", "2027-01-30", "11:00", "12:00", NOW), "TOO_FAR");
    expectError(() => schedule.quote(A(), "B01", DAY, "11:00", "12:00", NOW), "COURT_NOT_FOUND");
  });

  test("Đổi bảng giá sau khi đặt không đổi giá đơn cũ", () => {
    const r = hold(A(), "A04", "06:00", "07:00");
    db().prepare("UPDATE price_rules SET price_per_hour = 999000 WHERE id = 'brA-p1'").run();
    try {
      assert.equal(booking.getBooking(r.bookingId)!.total_amount, 100_000);
    } finally {
      db().prepare("UPDATE price_rules SET price_per_hour = 100000 WHERE id = 'brA-p1'").run();
    }
  });
});

describe("Nghiệm thu M1: chống đặt trùng", () => {
  test("Hai người cùng giữ A02 lúc 19h: chỉ một người thành công", () => {
    const first = hold(A(), "A02", "19:00", "21:00");
    assert.ok(first.bookingId);
    expectError(() => hold(A(), "A02", "19:00", "21:00"), "SLOT_TAKEN");
    // Trùng một phần cũng bị chặn, và không để lại đơn rác.
    const before = (db().prepare("SELECT COUNT(*) n FROM bookings").get() as { n: number }).n;
    expectError(() => hold(A(), "A02", "20:30", "21:30"), "SLOT_TAKEN");
    const afterCount = (db().prepare("SELECT COUNT(*) n FROM bookings").get() as { n: number }).n;
    assert.equal(afterCount, before, "giao dịch lỗi phải hủy cả đơn");
  });

  test("A01 và B02 cùng giờ vẫn đặt được", () => {
    assert.ok(hold(A(), "A01", "19:00", "21:00").bookingId);
    assert.ok(hold(B(), "B02", "19:00", "21:00").bookingId);
  });

  test("Đặt 19h–21h rồi 21h–22h trên cùng sân được phép", () => {
    assert.ok(hold(A(), "A02", "21:00", "22:00").bookingId);
  });

  test("Gửi lại cùng mã yêu cầu không tạo đơn thứ hai", () => {
    const requestId = rid();
    const a = hold(A(), "A03", "08:00", "09:00", { requestId, phone: "0911111111" });
    const b = hold(A(), "A03", "08:00", "09:00", { requestId, phone: "0911111111" });
    assert.equal(b.bookingId, a.bookingId);
    assert.equal(b.reused, true);
    const n = db().prepare("SELECT COUNT(*) n FROM bookings WHERE request_id = ?").get(requestId) as { n: number };
    assert.equal(n.n, 1);
    expectError(() => hold(A(), "A03", "10:00", "11:00", { requestId }), "REQUEST_MISMATCH");
  });

  test("Hai tiến trình tranh cùng ô cùng lúc: đúng một tiến trình thắng", async () => {
    const worker = path.join(import.meta.dirname, "race-worker.mts");
    const run = (phone: string) =>
      new Promise<string>((resolve, reject) => {
        const p = spawn(process.execPath, ["--import", "tsx", worker, phone], {
          env: process.env,
          stdio: ["ignore", "pipe", "inherit"],
        });
        let out = "";
        p.stdout.on("data", (d) => (out += d));
        p.on("error", reject);
        p.on("close", () => resolve(out.trim()));
      });
    const results = await Promise.all([run("0922222221"), run("0922222222"), run("0922222223")]);
    assert.equal(results.filter((r) => r === "OK").length, 1, `kết quả: ${results.join(", ")}`);
    assert.equal(results.filter((r) => r === "SLOT_TAKEN").length, 2, `kết quả: ${results.join(", ")}`);
  });
});

describe("Vòng đời đơn", () => {
  test("Hết hạn giữ 10 phút thì giải phóng ô, người khác đặt được", () => {
    const r = hold(A(), "A04", "14:00", "15:00");
    expectError(() => hold(A(), "A04", "14:00", "15:00"), "SLOT_TAKEN");
    const later = new Date(NOW.getTime() + 11 * 60000);
    assert.equal(booking.lookupBooking(r.code, later)?.status, "EXPIRED");
    assert.ok(booking.expireHolds(later) >= 1);
    assert.equal(booking.getBooking(r.bookingId)!.status, "EXPIRED");
    assert.ok(hold(A(), "A04", "14:00", "15:00", { now: later }).bookingId);
  });

  test("Xác nhận chuyển ô sang đã bán; đơn đã xác nhận không bị hết hạn", () => {
    const r = hold(A(), "A01", "06:00", "07:00");
    booking.confirmBooking(r.bookingId, null, NOW);
    assert.equal(booking.getBooking(r.bookingId)!.status, "CONFIRMED");
    booking.expireHolds(new Date(NOW.getTime() + 60 * 60000));
    assert.equal(booking.getBooking(r.bookingId)!.status, "CONFIRMED");
    const sold = db().prepare("SELECT COUNT(*) n FROM court_slots WHERE booking_id = ? AND state = 'SOLD'").get(r.bookingId) as { n: number };
    assert.equal(sold.n, 2);
    const found = booking.lookupBooking(" " + r.code.toLowerCase().replace("-", " ") + " ", NOW);
    assert.ok(found);
    assert.equal(found.status, "CONFIRMED");
    assert.equal(found.code, r.code);
    assert.equal(found.start, "06:00");
    assert.equal(found.end, "07:00");
    assert.equal(found.date, DAY);
    assert.equal(found.courtCode, "A01");
    assert.deepEqual(Object.keys(found).sort(), ["code","court","courtCode","date","end","start","status","total","venue"]);
    assert.equal(booking.lookupBooking(r.token, NOW), null);
    assert.equal(booking.lookupBooking("A01", NOW), null);
  });

  test("Không xác nhận được đơn đã quá hạn giữ", () => {
    const r = hold(A(), "A03", "15:00", "16:00");
    expectError(() => booking.confirmBooking(r.bookingId, null, new Date(NOW.getTime() + 11 * 60000)), "HOLD_EXPIRED");
  });

  test("Hủy giải phóng ô và lưu lý do", () => {
    const r = hold(A(), "A03", "16:00", "17:00");
    booking.cancelBooking(r.bookingId, { actorUserId: null, reason: "Khách đổi ý" }, NOW);
    const v = booking.getBooking(r.bookingId)!;
    assert.equal(v.status, "CANCELLED");
    assert.equal(v.cancel_reason, "Khách đổi ý");
    assert.ok(hold(A(), "A03", "16:00", "17:00").bookingId);
  });

  test("Một số điện thoại chỉ giữ tối đa 2 đơn chưa xác nhận", () => {
    hold(A(), "A01", "09:00", "10:00", { phone: "0933333333" });
    hold(A(), "A01", "10:00", "11:00", { phone: "0933333333" });
    expectError(() => hold(A(), "A01", "11:00", "12:00", { phone: "0933333333" }), "TOO_MANY_HOLDS");
  });

  test("Liên kết bí mật: đúng token mới xem được", () => {
    const r = hold(A(), "A02", "06:00", "07:00");
    assert.ok(booking.verifyBookingToken(r.bookingId, r.token));
    assert.ok(!booking.verifyBookingToken(r.bookingId, "sai"));
    assert.ok(!booking.verifyBookingToken(r.bookingId, null));
  });

  test("Lịch ngày không lộ thông tin khách và đánh dấu đúng trạng thái", () => {
    const held = hold(A(), "A04", "20:00", "21:00");
    const sold = hold(A(), "A04", "18:00", "19:00");
    booking.confirmBooking(sold.bookingId, null, NOW);
    const s = schedule.daySchedule(A(), DAY, NOW);
    const a04 = s.courts.find((c) => c.code === "A04")!;
    const at = (t: string) => a04.cells.find((c) => c.time === t)!.state;
    assert.equal(at("20:00"), "held");
    assert.equal(at("20:30"), "held");
    assert.equal(at("18:30"), "sold");
    assert.equal(at("19:00"), "free");
    assert.ok(held.bookingId);
    assert.ok(!JSON.stringify(s).includes("Khách thử"));
  });
});
