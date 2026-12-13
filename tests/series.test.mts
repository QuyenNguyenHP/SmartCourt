/** Lịch cố định (khách thuê theo tháng / năm). Chạy: npm test */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "smartcourt-series-"));
process.env.SMARTCOURT_DB = path.join(dir, "test.db");
process.env.SMARTCOURT_SECRET = "test-secret";

const { db } = await import("../src/lib/db");
const booking = await import("../src/lib/booking");
const schedule = await import("../src/lib/schedule");
const series = await import("../src/lib/series");
const reports = await import("../src/lib/reports");
const { zonedToUtc } = await import("../src/lib/time");

const TZ = "Asia/Ho_Chi_Minh";
const NOW = zonedToUtc("2027-03-01", "08:00", TZ); // Thứ hai 1/3/2027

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
    "INSERT INTO price_rules (id, branch_id, start_time, end_time, price_per_hour, valid_from, created_at) VALUES ('p1', 'A', '06:00', '18:00', 100000, '2027-01-01', ?)",
  ).run(t);
  c.prepare(
    "INSERT INTO price_rules (id, branch_id, start_time, end_time, price_per_hour, valid_from, created_at) VALUES ('p2', 'A', '18:00', '22:00', 150000, '2027-01-01', ?)",
  ).run(t);
  for (const id of ["A01", "A02"]) {
    c.prepare("INSERT INTO courts (id, branch_id, code, name, opened_on, created_at) VALUES (?, 'A', ?, ?, '2027-01-01', ?)").run(id, id, id, t);
  }
});

after(() => {
  db().close();
  rmSync(dir, { recursive: true, force: true });
});

const A = () => schedule.getBranchBySlug("a", { publicOnly: true })!;
const base = (over: Partial<Parameters<typeof series.createSeries>[0]> = {}) => ({
  branch: A(),
  courtId: "A01",
  weekdays: [1, 3, 5], // T2, T4, T6
  start: "18:00",
  end: "20:00",
  startsOn: "2027-03-01",
  endsOn: "2027-03-31",
  customer: { name: "CLB Sáng Thứ", phone: "0912345678" },
  packageAmount: null,
  payment: null,
  createdBy: "u1",
  ...over,
});

describe("Lịch cố định", () => {
  test("Tháng 3/2027: T2-T4-T6 18h–20h = 14 buổi, giá theo bảng 300.000đ/buổi", () => {
    const p = series.previewSeries(base(), NOW);
    assert.equal(p.ok.length, 14);
    assert.equal(p.conflicts.length, 0);
    assert.equal(p.total, 14 * 300_000);
  });

  test("Buổi trùng đơn khác: không tạo gì trừ khi chọn bỏ qua ngày trùng", () => {
    // Khách lẻ giữ A01 thứ tư 3/3 lúc 19h.
    const r = booking.createHold(
      { branch: A(), courtId: "A01", date: "2027-03-03", start: "19:00", end: "20:00", customer: { name: "Lẻ", phone: "0987000111" }, requestId: "single-0303", source: "web" },
      NOW,
    );
    booking.confirmBooking(r.bookingId, "u1", NOW);
    assert.throws(() => series.createSeries(base(), { skipConflicts: false }, NOW), /1 buổi bị trùng/);
    assert.equal((db().prepare("SELECT COUNT(*) AS n FROM booking_series").get() as { n: number }).n, 0);

    const s = series.createSeries(base(), { skipConflicts: true }, NOW);
    assert.equal(s.created, 13);
    assert.deepEqual(s.skipped.map((x) => x.date), ["2027-03-03"]);
  });

  test("Các buổi chiếm sân như đơn đã bán; khách lẻ không đặt được giờ đó", () => {
    const day = schedule.daySchedule(A(), "2027-03-05", NOW).courts.find((c) => c.id === "A01")!;
    assert.equal(day.cells.find((c) => c.time === "18:30")!.state, "sold");
    assert.throws(
      () =>
        booking.createHold(
          { branch: A(), courtId: "A01", date: "2027-03-05", start: "18:00", end: "19:00", customer: { name: "B", phone: "0987000222" }, requestId: "single-0305", source: "web" },
          NOW,
        ),
      (e: unknown) => e instanceof schedule.BookingError && e.code === "SLOT_TAKEN",
    );
  });

  test("Giá trọn gói chia cho từng buổi, tổng đúng bằng giá gói; báo cáo ra doanh thu theo tháng", () => {
    const s = series.createSeries(
      base({ courtId: "A02", weekdays: [2], startsOn: "2027-03-01", endsOn: "2027-04-30", packageAmount: 2_000_000, payment: { method: "transfer" }, customer: { name: "Anh Minh", phone: "0933000444" } }),
      { skipConflicts: false },
      NOW,
    );
    // Thứ ba trong 3 và 4/2027: 2,9,16,23,30/3 và 6,13,20,27/4 = 9 buổi
    assert.equal(s.created, 9);
    const sum = db().prepare("SELECT SUM(total_amount) AS t, COUNT(*) AS n FROM bookings WHERE series_id = ?").get(s.seriesId) as { t: number; n: number };
    assert.equal(sum.t, 2_000_000);
    const paid = db().prepare("SELECT SUM(p.amount) AS t FROM payments p JOIN bookings b ON b.id = p.booking_id WHERE b.series_id = ?").get(s.seriesId) as { t: number };
    assert.equal(paid.t, 2_000_000, "đã thu đủ tiền gói");

    const march = reports.monthlyReport({ month: "2027-03", organizationId: "org", branchIds: ["A"], courtId: "A02" });
    const april = reports.monthlyReport({ month: "2027-04", organizationId: "org", branchIds: ["A"], courtId: "A02" });
    assert.equal(march.chain.netRevenue + april.chain.netRevenue, 2_000_000);
    assert.equal(march.chain.soldMin, 5 * 120);
    // Thu trước cả gói ngày 1/3: tiền vào dòng tiền tháng 3, tháng 4 không có tiền thu.
    const marchAll = reports.monthlyReport({ month: "2027-03", organizationId: "org", branchIds: ["A"] });
    const aprilAll = reports.monthlyReport({ month: "2027-04", organizationId: "org", branchIds: ["A"] });
    assert.equal(marchAll.chain.cashIn, 2_000_000);
    assert.equal(aprilAll.chain.cashIn, 0);
  });

  test("Được nhập buổi đã qua trong kỳ và đặt xa hơn 14 ngày", () => {
    const later = zonedToUtc("2027-03-20", "08:00", TZ);
    const p = series.previewSeries(base({ courtId: "A02", weekdays: [6], startsOn: "2027-03-01", endsOn: "2027-12-31" }), later);
    assert.ok(p.ok.some((o) => o.date === "2027-03-06"), "buổi đã qua vẫn ghi được");
    assert.ok(p.ok.some((o) => o.date === "2027-12-25"), "đặt xa hơn 14 ngày");
  });

  test("Dài quá một năm bị từ chối", () => {
    assert.throws(() => series.previewSeries(base({ endsOn: "2028-04-01" }), NOW), /tối đa 1 năm/);
  });

  test("Dừng lịch từ một ngày: hủy các buổi từ ngày đó, giải phóng sân, giữ buổi đã qua", () => {
    const s = (db().prepare("SELECT id FROM booking_series WHERE court_id = 'A01'").get() as { id: string }).id;
    const r = series.cancelSeries(s, "2027-03-15", "u1", "Khách chuyển nhà", zonedToUtc("2027-03-10", "08:00", TZ));
    // T2-T4-T6 từ 15/3 đến 31/3: 15,17,19,22,24,26,29,31 = 8 buổi
    assert.equal(r.cancelled, 8);
    const left = db().prepare("SELECT COUNT(*) AS n FROM bookings WHERE series_id = ? AND status = 'CONFIRMED'").get(s) as { n: number };
    assert.equal(left.n, 5);
    const day = schedule.daySchedule(A(), "2027-03-17", NOW).courts.find((c) => c.id === "A01")!;
    assert.equal(day.cells.find((c) => c.time === "18:00")!.state, "free");
    const row = db().prepare("SELECT ends_on, status FROM booking_series WHERE id = ?").get(s) as { ends_on: string; status: string };
    assert.equal(row.ends_on, "2027-03-14");
    assert.equal(row.status, "ACTIVE");
  });
});
