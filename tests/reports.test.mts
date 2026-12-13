/**
 * Kiểm thử nghiệm thu M2 (SmartCourt_Plan.md, mục 04 "Dữ liệu kiểm thử báo cáo A02").
 * Chạy: npm test
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "smartcourt-report-"));
process.env.SMARTCOURT_DB = path.join(dir, "test.db");
process.env.SMARTCOURT_SECRET = "test-secret";

const { db } = await import("../src/lib/db");
const booking = await import("../src/lib/booking");
const schedule = await import("../src/lib/schedule");
const expenses = await import("../src/lib/expenses");
const reports = await import("../src/lib/reports");
const { zonedToUtc, addDays } = await import("../src/lib/time");

const TZ = "Asia/Ho_Chi_Minh";
const at = (date: string, time: string) => zonedToUtc(date, time, TZ);
let seq = 0;

function setup() {
  const c = db();
  const t = "2026-01-01T00:00:00.000Z";
  c.prepare("INSERT INTO organizations VALUES ('org', 'ORG', 'Org', ?)").run(t);
  c.prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u1', 'u@x.test', 'U', 'x', ?)").run(t);
  for (const code of ["R", "S"]) {
    c.prepare(
      `INSERT INTO branches (id, organization_id, code, slug, name, opened_on, created_at, is_public)
       VALUES (?, 'org', ?, ?, ?, '2026-01-01', ?, 1)`,
    ).run(code, code, code.toLowerCase(), `Chi nhánh ${code}`, t);
    for (let wd = 0; wd <= 6; wd++) c.prepare("INSERT INTO opening_hours VALUES (?, ?, '06:00', '22:00')").run(code, wd);
    // Giá bình quân 150.000đ/giờ như dữ liệu mẫu (không giảm, không hoàn).
    c.prepare(
      "INSERT INTO price_rules (id, branch_id, start_time, end_time, price_per_hour, valid_from, created_at) VALUES (?, ?, '06:00', '22:00', 150000, '2026-01-01', ?)",
    ).run(`${code}-p`, code, t);
  }
  const court = (id: string, branch: string, opened: string) =>
    c.prepare("INSERT INTO courts (id, branch_id, code, name, opened_on, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, branch, id, id, opened, t);
  court("R02", "R", "2026-01-01");
  court("R03", "R", "2026-07-16"); // thêm sân giữa tháng 7
  court("S01", "S", "2026-01-01");
}

const R = () => schedule.getBranchBySlug("r", { publicOnly: true })!;

/** Đặt và xác nhận một ca, khách trả tiền mặt một ngày trước ngày chơi (hoặc tại `paidAt`). */
function sell(date: string, start: string, end: string, paidAt?: Date) {
  const now = paidAt ?? at(addDays(date, -1), "12:00");
  const r = booking.createHold(
    {
      branch: R(),
      courtId: "R02",
      date,
      start,
      end,
      customer: { name: "Khách", phone: `09${String(10_000_000 + ++seq)}` },
      requestId: `report-${seq}-${date}-${start.replace(":", "")}`,
      source: "web",
    },
    now,
  );
  booking.confirmBooking(r.bookingId, "u1", now, { method: "cash" });
  return r.bookingId;
}

function closure(courtId: string | null, date: string, start: string, end: string) {
  booking.createClosure(
    { branch: R(), courtId, startsAt: at(date, start).toISOString(), endsAt: at(date, end).toISOString(), reason: "Bảo trì", createdBy: "u1" },
    at("2026-05-01", "08:00"),
  );
}

function expense(branchId: string | null, courtId: string | null, amount: number, period: string) {
  expenses.addExpense({
    organizationId: "org",
    branchId,
    courtId,
    category: courtId ? "repair" : branchId ? "rent" : "marketing",
    amount,
    period,
    spentOn: `${period}-05`,
    isEstimate: false,
    createdBy: "u1",
  });
}

before(() => {
  setup();
  // Tháng 6/2026 (30 ngày), sân R02 mở 06:00–22:00 = 16 giờ/ngày.
  for (let d = 1; d <= 30; d++) {
    const date = `2026-06-${String(d).padStart(2, "0")}`;
    sell(date, "06:00", "15:00"); // 9 giờ × 30 ngày = 270 giờ
    if (d <= 2) sell(date, "15:00", "21:00"); // + 2 × 6 giờ = 282 giờ
  }
  // Bảo trì 10 giờ: 7 giờ ngày 3 + 3 giờ ngày 4.
  closure("R02", "2026-06-03", "15:00", "22:00");
  closure("R02", "2026-06-04", "19:00", "22:00");
  closure(null, "2026-06-04", "20:00", "22:00"); // trùng khoảng trên: không được trừ hai lần
  closure("R02", "2026-06-05", "22:00", "23:00"); // ngoài giờ mở cửa: không trừ

  expense("R", "R02", 3_300_000, "2026-06"); // chi phí trực tiếp
  expense("R", null, 12_000_000, "2026-06"); // chi phí chung của chi nhánh R (chỉ R02 hoạt động)

  // Trả ngày 30/6 cho ca 1/7.
  sell("2026-07-01", "06:00", "07:00", at("2026-06-30", "12:00"));

  expense("R", null, 7_520_000, "2026-07");
  expense(null, null, 1_000_001, "2026-07"); // chi phí chung toàn chuỗi, số lẻ để thử làm tròn
});

after(() => {
  db().close();
  rmSync(dir, { recursive: true, force: true });
});

const june = (branchIds = ["R", "S"]) => reports.monthlyReport({ month: "2026-06", organizationId: "org", branchIds });
const july = (branchIds = ["R", "S"]) => reports.monthlyReport({ month: "2026-07", organizationId: "org", branchIds });

describe("Báo cáo tháng: dữ liệu mẫu A02", () => {
  test("Công suất 470 giờ (480 giờ mở cửa trừ 10 giờ bảo trì, không trừ trùng)", () => {
    const r02 = june().courts.find((c) => c.courtCode === "R02")!;
    assert.equal(r02.sellableMin / 60, 470);
  });

  test("Bán 282 giờ, lấp đầy 60%", () => {
    const r02 = june().courts.find((c) => c.courtCode === "R02")!;
    assert.equal(r02.soldMin / 60, 282);
    assert.equal(reports.occupancy(r02), 0.6);
  });

  test("Doanh thu 42.300.000đ, lợi nhuận 27.000.000đ, biên 63,83%", () => {
    const r02 = june().courts.find((c) => c.courtCode === "R02")!;
    assert.equal(r02.netRevenue, 42_300_000);
    assert.equal(r02.directCost, 3_300_000);
    assert.equal(r02.overhead, 12_000_000);
    assert.equal(r02.profit, 27_000_000);
    assert.equal(Math.round(reports.margin(r02)! * 10000) / 100, 63.83);
  });

  test("Biểu đồ nhiệt cộng lại đúng số giờ đã bán", () => {
    const rep = june(["R"]);
    const sold = rep.heat.flat().reduce((s, c) => s + c.sold, 0);
    assert.equal(sold, 282);
  });
});

describe("Nghiệm thu M2", () => {
  test("Đơn trả ngày 30/6 cho ca 1/7: vào dòng tiền tháng 6, doanh thu tháng 7", () => {
    const j6 = june(["R"]);
    const j7 = july(["R"]);
    assert.equal(j6.chain.netRevenue, 42_300_000, "doanh thu tháng 6 không gồm ca 1/7");
    // Tiền thu trong tháng 6: các ca 2–30/6 (trả trước 1 ngày, 267 giờ) + ca 1/7 trả ngày 30/6.
    assert.equal(j6.chain.cashIn, 267 * 150_000 + 150_000);
    assert.equal(j7.chain.netRevenue, 150_000);
    assert.equal(j7.chain.cashIn, 0);
  });

  test("Tổng chi phí phân bổ khớp số đã nhập", () => {
    const j6 = june();
    assert.equal(j6.chain.directCost + j6.chain.overhead, 3_300_000 + 12_000_000);
    const j7 = july();
    assert.equal(j7.chain.overhead, 7_520_000 + 1_000_001);
  });

  test("Thêm sân giữa tháng: chỉ tính công suất từ ngày mở thật", () => {
    const j7 = july();
    const r03 = j7.courts.find((c) => c.courtCode === "R03")!;
    const r02 = j7.courts.find((c) => c.courtCode === "R02")!;
    assert.equal(r03.sellableMin / 60, 16 * 16); // 16/7 → 31/7
    assert.equal(r02.sellableMin / 60, 31 * 16);
    // Chi phí chung chi nhánh R chia theo giờ có thể bán: 496 : 256.
    const s01 = j7.courts.find((c) => c.courtCode === "S01")!;
    const branchShare = reports.allocate(7_520_000, [496, 256]);
    assert.equal(branchShare[0], 4_960_000);
    assert.equal(r02.overhead + r03.overhead + s01.overhead, 8_520_001);
    // Sân chưa mở trong tháng 6 không có công suất tháng 6.
    assert.equal(june().courts.find((c) => c.courtCode === "R03")!.sellableMin, 0);
  });

  test("Phân quyền: chỉ thấy chi nhánh được giao, tỉ lệ phân bổ không đổi", () => {
    const all = july();
    const onlyS = july(["S"]);
    assert.deepEqual(onlyS.courts.map((c) => c.courtCode), ["S01"]);
    assert.equal(onlyS.chain.netRevenue, 0);
    assert.equal(
      onlyS.courts[0].overhead,
      all.courts.find((c) => c.courtCode === "S01")!.overhead,
      "chi phí chung phân bổ cho S01 không đổi khi lọc",
    );
  });

  test("Lọc theo phương thức thanh toán và theo sân", () => {
    const transfer = reports.monthlyReport({ month: "2026-06", organizationId: "org", branchIds: ["R"], method: "transfer" });
    assert.equal(transfer.chain.soldMin, 0);
    const onlyR02 = reports.monthlyReport({ month: "2026-07", organizationId: "org", branchIds: ["R"], courtId: "R02" });
    assert.deepEqual(onlyR02.courts.map((c) => c.courtCode), ["R02"]);
  });

  test("Thiếu chi phí chung thì cảnh báo", () => {
    const may = reports.monthlyReport({ month: "2026-05", organizationId: "org", branchIds: ["R"] });
    assert.ok(may.branches[0].warnings.some((w) => w.includes("Chưa đủ chi phí")));
    assert.equal(june(["R"]).branches[0].warnings.length, 0);
  });

  test("Lấp đầy N/A khi không có giờ có thể bán", () => {
    assert.equal(reports.occupancy({ soldMin: 0, sellableMin: 0 }), null);
  });
});

describe("Khóa bảo trì và đơn tại quầy", () => {
  test("Không khóa được khoảng đã có đơn; khóa xong thì khách không đặt được", () => {
    assert.throws(() => closure("R02", "2026-06-10", "08:00", "09:00"), /đã có đơn/);
    const now = at("2026-08-01", "08:00");
    booking.createClosure(
      { branch: R(), courtId: "R02", startsAt: at("2026-08-02", "10:00").toISOString(), endsAt: at("2026-08-02", "12:00").toISOString(), reason: "Thay lưới", createdBy: "u1" },
      now,
    );
    assert.throws(
      () =>
        booking.createHold(
          { branch: R(), courtId: "R02", date: "2026-08-02", start: "11:00", end: "12:00", customer: { name: "A", phone: "0987654321" }, requestId: "closure-test-1", source: "web" },
          now,
        ),
      (e: unknown) => e instanceof schedule.BookingError && e.code === "SLOT_TAKEN",
    );
  });

  test("Mở khóa sớm một lệnh chồng lên lệnh khác: lệnh còn lại vẫn giữ sân", () => {
    const now = at("2026-08-01", "08:00");
    const mk = (courtId: string | null, s: string, e: string) =>
      booking.createClosure(
        { branch: R(), courtId, startsAt: at("2026-08-03", s).toISOString(), endsAt: at("2026-08-03", e).toISOString(), reason: "X", createdBy: "u1" },
        now,
      );
    const first = mk("R02", "10:00", "12:00");
    mk(null, "11:00", "13:00");
    booking.endClosure(first, "u1", now); // lệnh đầu chưa bắt đầu: hủy hẳn
    const states = schedule.daySchedule(R(), "2026-08-03", now).courts.find((c) => c.code === "R02")!.cells;
    const st = (t: string) => states.find((c) => c.time === t)!.state;
    assert.equal(st("10:00"), "free");
    assert.equal(st("11:00"), "maintenance");
    assert.equal(st("12:30"), "maintenance");
  });

  test("Đơn tại quầy được xác nhận ngay và ghi nhận tiền", () => {
    const now = at("2026-08-01", "08:00");
    const r = booking.createCounterBooking(
      {
        branch: R(),
        courtId: "R02",
        date: "2026-08-02",
        start: "15:00",
        end: "16:00",
        customer: { name: "Khách quầy", phone: "0911222333" },
        requestId: "counter-1",
        createdBy: "u1",
        payment: { method: "transfer" },
      },
      now,
    );
    const v = booking.getBooking(r.bookingId)!;
    assert.equal(v.status, "CONFIRMED");
    assert.equal(v.source, "counter");
    const p = db().prepare("SELECT method, amount FROM payments WHERE booking_id = ?").get(r.bookingId) as { method: string; amount: number };
    assert.equal(p.method, "transfer");
    assert.equal(p.amount, 150_000);
  });
});
