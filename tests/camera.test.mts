/** Sân có camera: phụ phí, đồng ý ghi hình, check-in → ghi → tải → tự xóa. Chạy: npm test */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "smartcourt-camera-"));
process.env.SMARTCOURT_DB = path.join(dir, "test.db");
process.env.SMARTCOURT_SECRET = "test-secret";
process.env.SMARTCOURT_VIDEO_DIR = path.join(dir, "videos");
process.env.RECORDER_MOCK_VIDEO = "0"; // không cần ffmpeg khi chạy test

const { db } = await import("../src/lib/db");
const booking = await import("../src/lib/booking");
const schedule = await import("../src/lib/schedule");
const rec = await import("../src/lib/recording");
const { zonedToUtc } = await import("../src/lib/time");

const TZ = "Asia/Ho_Chi_Minh";
const DAY = "2027-03-02";
const NOW = zonedToUtc("2027-03-02", "08:00", TZ);
const at = (time: string, date = DAY) => zonedToUtc(date, time, TZ);
let seq = 0;

before(() => {
  const c = db();
  const t = "2027-01-01T00:00:00.000Z";
  c.prepare("INSERT INTO organizations VALUES ('org', 'ORG', 'Org', ?)").run(t);
  c.prepare(
    "INSERT INTO branches (id, organization_id, code, slug, name, opened_on, created_at, is_public) VALUES ('A', 'org', 'A', 'a', 'A', '2027-01-01', ?, 1)",
  ).run(t);
  for (let wd = 0; wd <= 6; wd++) c.prepare("INSERT INTO opening_hours VALUES ('A', ?, '06:00', '22:00')").run(wd);
  c.prepare(
    "INSERT INTO price_rules (id, branch_id, start_time, end_time, price_per_hour, valid_from, created_at) VALUES ('p1', 'A', '06:00', '22:00', 100000, '2027-01-01', ?)",
  ).run(t);
  c.prepare("INSERT INTO courts (id, branch_id, code, name, opened_on, created_at, has_camera, camera_fee_per_hour) VALUES ('A01', 'A', 'A01', 'A01', '2027-01-01', ?, 1, 50000)").run(t);
  c.prepare("INSERT INTO courts (id, branch_id, code, name, opened_on, created_at) VALUES ('A03', 'A', 'A03', 'A03', '2027-01-01', ?)").run(t);
});

after(() => {
  db().close();
  rmSync(dir, { recursive: true, force: true });
});

const A = () => schedule.getBranchBySlug("a", { publicOnly: true })!;

function hold(courtId: string, start: string, end: string, consent: boolean) {
  return booking.createHold(
    {
      branch: A(),
      courtId,
      date: DAY,
      start,
      end,
      customer: { name: "Khách", phone: `0912${String(100000 + ++seq)}` },
      requestId: `camera-request-${seq}`,
      source: "web",
      recordingConsent: consent,
    },
    NOW,
  );
}

function confirmed(courtId: string, start: string, end: string, consent = true) {
  const r = hold(courtId, start, end, consent);
  booking.confirmBooking(r.bookingId, null, NOW);
  return r.bookingId;
}

function expectError(fn: () => unknown, code: string) {
  assert.throws(fn, (err: unknown) => err instanceof schedule.BookingError && err.code === code);
}

describe("Sân có camera", () => {
  test("phụ phí camera cộng vào giá; bảng sân hiện cờ camera", () => {
    const q = schedule.quote(A(), "A01", DAY, "10:00", "11:00", NOW);
    assert.equal(q.total, 150000); // 100.000 + 50.000
    assert.equal(q.slots[0].camera_fee_per_hour, 50000);
    assert.equal(schedule.quote(A(), "A03", DAY, "10:00", "11:00", NOW).total, 100000);
    const s = schedule.daySchedule(A(), DAY, NOW);
    const a01 = s.courts.find((c) => c.id === "A01")!;
    assert.equal(a01.has_camera, 1);
    assert.equal(a01.cells.find((x) => x.time === "10:00")!.price, 75000); // ô 30 phút
  });

  test("khách tự đặt sân camera phải đồng ý ghi hình", () => {
    expectError(() => hold("A01", "12:00", "13:00", false), "INVALID_INPUT");
    assert.ok(hold("A03", "12:00", "13:00", false).bookingId, "sân thường không cần đồng ý");
  });

  test("check-in → ghi đúng giờ đặt → tải được → tự xóa sau 48 giờ", async () => {
    const id = confirmed("A01", "14:00", "15:00");
    assert.equal(rec.videoState(id, NOW)?.kind, "before_checkin");
    expectError(() => rec.checkIn(id, { by: "customer" }, at("13:30")), "INVALID_STATE"); // trước 15 phút

    rec.checkIn(id, { by: "customer" }, at("13:50"));
    assert.equal(rec.videoState(id, at("13:50"))?.kind, "waiting");
    assert.equal(rec.getRecording(id), null, "chưa tới giờ thì chưa ghi");

    await rec.recordingTick(at("14:00"));
    const r1 = rec.getRecording(id)!;
    assert.equal(r1.status, "RECORDING");
    assert.equal(r1.planned_end, at("15:00").toISOString());

    await rec.recordingTick(at("14:30"));
    assert.equal(rec.getRecording(id)!.status, "RECORDING", "chưa hết giờ thì chưa dừng");

    await rec.recordingTick(at("15:00"));
    const r2 = rec.getRecording(id)!;
    assert.equal(r2.status, "READY");
    assert.equal(r2.duration_s, 3600);
    assert.equal(r2.expires_at, new Date(at("15:00").getTime() + 48 * 3600_000).toISOString());
    const f = rec.downloadableFile(id, at("16:00"));
    assert.ok(f && existsSync(f.file));
    assert.equal(rec.videoState(id, at("16:00"))?.kind, "ready");

    const later = new Date(at("15:00").getTime() + 48 * 3600_000 + 1000);
    assert.equal(rec.downloadableFile(id, later), null, "hết hạn thì không tải được nữa");
    const t = await rec.recordingTick(later);
    assert.equal(t.deleted, 1);
    assert.equal(rec.getRecording(id)!.status, "DELETED");
    assert.ok(!existsSync(f!.file), "tệp đã bị xóa");
  });

  test("check-in muộn thì ghi ngay, vẫn dừng đúng giờ đặt", async () => {
    const id = confirmed("A01", "16:00", "17:00");
    rec.checkIn(id, { by: "customer" }, at("16:20"));
    const r = rec.getRecording(id)!;
    assert.equal(r.status, "RECORDING");
    assert.equal(r.started_at, at("16:20").toISOString());
    await rec.recordingTick(at("17:00"));
    assert.equal(rec.getRecording(id)!.duration_s, 40 * 60);
  });

  test("không check-in thì không ghi; hủy đơn giữa chừng thì dừng ghi", async () => {
    const id = confirmed("A01", "18:00", "19:00");
    await rec.recordingTick(at("18:30"));
    assert.equal(rec.getRecording(id), null);
    assert.equal(rec.videoState(id, at("19:00"))?.kind, "missed");

    const id2 = confirmed("A01", "19:00", "20:00");
    rec.checkIn(id2, { by: "customer" }, at("19:05"));
    booking.cancelBooking(id2, { actorUserId: null, reason: "mưa" }, at("19:10"));
    await rec.recordingTick(at("19:11"));
    assert.equal(rec.getRecording(id2)!.status, "READY");
  });

  test("sân thường và đơn chưa xác nhận không có ghi hình", () => {
    const id = confirmed("A03", "20:00", "21:00", false);
    assert.equal(rec.videoState(id, NOW), null);
    const h = hold("A01", "20:00", "21:00", true);
    assert.equal(rec.videoState(h.bookingId, NOW), null);
    expectError(() => rec.checkIn(h.bookingId, { by: "customer" }, at("20:00")), "INVALID_STATE");
  });
});
