/** Sân có camera: phụ phí, mã điều khiển trong giờ đặt, ghi / dừng / chụp ảnh, tải về, tự xóa. Chạy: npm test */
import { after, afterEach, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
const cam = await import("../src/lib/camera");
const { zonedToUtc } = await import("../src/lib/time");

const TZ = "Asia/Ho_Chi_Minh";
const DAY = "2027-03-02";
const NOW = zonedToUtc(DAY, "08:00", TZ);
const at = (time: string) => zonedToUtc(DAY, time, TZ);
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
  c.prepare(
    "INSERT INTO courts (id, branch_id, code, name, opened_on, created_at, has_camera, camera_fee_per_hour, camera_entity) VALUES ('A01', 'A', 'A01', 'A01', '2027-01-01', ?, 1, 50000, 'camera.san_a01')",
  ).run(t);
  c.prepare("INSERT INTO courts (id, branch_id, code, name, opened_on, created_at) VALUES ('A03', 'A', 'A03', 'A03', '2027-01-01', ?)").run(t);
});

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of ["HA_URL", "HA_TOKEN", "HA_MEDIA_DIR", "CAMERA_DRIVER"]) delete process.env[k];
});

after(() => {
  db().close();
  rmSync(dir, { recursive: true, force: true });
});

const A = () => schedule.getBranchBySlug("a", { publicOnly: true })!;

function hold(courtId: string, start: string, end: string, consent: boolean, source: "web" | "counter" = "web") {
  return booking.createHold(
    {
      branch: A(),
      courtId,
      date: DAY,
      start,
      end,
      customer: { name: "Khách", phone: `0912${String(100000 + ++seq)}` },
      requestId: `camera-request-${seq}`,
      source,
      recordingConsent: consent,
    },
    NOW,
  );
}

function confirmed(start: string, end: string, consent = true, courtId = "A01", source: "web" | "counter" = "web") {
  const r = hold(courtId, start, end, consent, source);
  booking.confirmBooking(r.bookingId, null, NOW);
  return r.bookingId;
}

async function rejects(p: Promise<unknown>, code: string) {
  await assert.rejects(p, (err: unknown) => err instanceof schedule.BookingError && err.code === code);
}

describe("Sân có camera", () => {
  test("phụ phí camera cộng vào giá; bảng sân hiện cờ camera", () => {
    assert.equal(schedule.quote(A(), "A01", DAY, "10:00", "11:00", NOW).total, 150000);
    assert.equal(schedule.quote(A(), "A03", DAY, "10:00", "11:00", NOW).total, 100000);
    const a01 = schedule.daySchedule(A(), DAY, NOW).courts.find((c) => c.id === "A01")!;
    assert.equal(a01.has_camera, 1);
  });

  test("khách tự đặt sân camera phải đồng ý ghi hình", () => {
    assert.throws(() => hold("A01", "12:00", "13:00", false), (e: unknown) => e instanceof schedule.BookingError && e.code === "INVALID_INPUT");
  });

  test("mã camera chỉ hiệu lực trong giờ đã đặt, chỉ cho đơn đã xác nhận trên sân camera", () => {
    const id = confirmed("09:00", "10:00");
    const code = cam.issueCameraCode(id)!;
    assert.match(code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    assert.equal(cam.issueCameraCode(id), code, "mã ổn định, tính lại được");
    assert.equal(cam.lookupCode(code, at("08:59")).ok, false);
    assert.deepEqual((({ ok, reason }) => ({ ok, reason }))(cam.lookupCode(code, at("08:59")) as { ok: false; reason: string }), { ok: false, reason: "not_yet" });
    const live = cam.lookupCode(code.toLowerCase().replace("-", " "), at("09:30"));
    assert.ok(live.ok && live.booking.id === id, "nhập chữ thường, có khoảng trắng vẫn được");
    assert.equal((cam.lookupCode(code, at("10:00")) as { reason: string }).reason, "ended");
    assert.equal((cam.lookupCode("ABCD-EFGH", at("09:30")) as { reason: string }).reason, "invalid");

    assert.equal(cam.issueCameraCode(confirmed("09:00", "10:00", false, "A03")), null, "sân thường không có mã");
    assert.equal(cam.issueCameraCode(hold("A01", "11:00", "12:00", true).bookingId), null, "đơn chưa xác nhận không có mã");

    booking.cancelBooking(id, { actorUserId: null, reason: "thử" }, at("09:10"));
    assert.equal((cam.lookupCode(code, at("09:30")) as { reason: string }).reason, "invalid", "đơn hủy thì mã hết dùng");
  });

  test("camera không tự ghi; khách bấm ghi / dừng / chụp, nhiều lần, tải về được", async () => {
    const id = confirmed("14:00", "15:00");
    assert.equal(cam.listMedia(id).length, 0);
    await rejects(cam.startVideo(id, at("13:59")), "INVALID_STATE"); // chưa tới giờ

    const v1 = await cam.startVideo(id, at("14:05"));
    assert.equal(v1.status, "RECORDING");
    assert.equal(v1.expires_at, new Date(at("15:00").getTime() + 48 * 3600_000).toISOString());
    await rejects(cam.startVideo(id, at("14:06")), "ALREADY_RECORDING");
    const p1 = await cam.takePhoto(id, at("14:07"));
    assert.equal(p1.status, "READY", "chụp ảnh trong lúc ghi được");
    const done = await cam.stopVideo(id, at("14:20"));
    assert.equal(done.status, "READY");
    assert.equal(done.duration_s, 15 * 60);
    await rejects(cam.stopVideo(id, at("14:21")), "NOT_RECORDING");

    await cam.startVideo(id, at("14:30"));
    await cam.stopVideo(id, at("14:31"));
    const items = cam.listMedia(id);
    assert.deepEqual(items.map((m) => m.kind), ["video", "photo", "video"]);
    const f = cam.downloadable(v1.id, id, at("16:00"));
    assert.ok(f && existsSync(f.file));
    assert.equal(cam.downloadable(v1.id, "khac", at("16:00")), null, "tệp của đơn khác thì không tải được");
    await rejects(cam.startVideo(id, at("15:00")), "INVALID_STATE"); // hết giờ
  });

  test("đang ghi mà hết giờ chơi thì tự dừng đúng giờ; hết 48 giờ thì xóa tệp", async () => {
    const id = confirmed("16:00", "17:00");
    const v = await cam.startVideo(id, at("16:40"));
    await cam.cameraTick(at("16:59"));
    assert.equal(cam.currentRecording(id)?.id, v.id, "chưa hết giờ thì vẫn ghi");
    const r = await cam.cameraTick(new Date(at("17:00").getTime() + 20_000));
    assert.equal(r.stopped, 1);
    const m = cam.listMedia(id)[0];
    assert.equal(m.status, "READY");
    assert.equal(m.ended_at, at("17:00").toISOString(), "dừng đúng giờ hết sân, không ghi lố");
    assert.equal(m.duration_s, 20 * 60);

    const file = cam.downloadable(m.id, id, at("18:00"))!.file;
    const later = new Date(at("17:00").getTime() + 48 * 3600_000 + 1000);
    assert.equal(cam.downloadable(m.id, id, later), null);
    const t = await cam.cameraTick(later);
    assert.ok(t.deleted >= 1);
    assert.equal(cam.listMedia(id).length, 0);
    assert.ok(!existsSync(file));
  });

  test("hủy đơn khi đang ghi thì camera dừng ngay", async () => {
    const id = confirmed("18:00", "19:00");
    await cam.startVideo(id, at("18:05"));
    booking.cancelBooking(id, { actorUserId: null, reason: "mưa" }, at("18:10"));
    await cam.cameraTick(at("18:11"));
    assert.equal(cam.currentRecording(id), undefined);
  });

  test("đơn tại quầy chưa đồng ý ghi hình: phải đồng ý trên bảng điều khiển trước", async () => {
    const id = confirmed("19:00", "20:00", false, "A01", "counter");
    await rejects(cam.startVideo(id, at("19:05")), "CONSENT_REQUIRED");
    cam.giveConsent(id, at("19:05"));
    assert.equal((await cam.startVideo(id, at("19:06"))).status, "RECORDING");
    await cam.stopVideo(id, at("19:07"));
  });

  test("Home Assistant: gọi đúng script, đúng camera của sân, có khóa truy cập; nhận tệp khi HA ghi xong", async () => {
    process.env.HA_URL = "http://ha.test:8123/";
    process.env.HA_TOKEN = "ha-test-token";
    process.env.HA_MEDIA_DIR = "/media/smartcourt";
    const calls: { url: string; auth: string | null; body: Record<string, unknown> }[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), auth: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) });
      return new Response("[]", { status: 200 });
    }) as typeof fetch;
    assert.equal(cam.activeCameraDriver().name, "homeassistant");

    const id = confirmed("20:00", "21:00");
    const v = await cam.startVideo(id, at("20:01"));
    assert.equal(calls[0].url, "http://ha.test:8123/api/services/script/turn_on");
    assert.equal(calls[0].auth, "Bearer ha-test-token");
    assert.deepEqual(calls[0].body, {
      entity_id: "script.smartcourt_record_start",
      variables: { camera: "camera.san_a01", file: `/media/smartcourt/${v.storage_key}` },
    });

    const stopped = await cam.stopVideo(id, at("20:10"));
    assert.equal((calls[1].body as { entity_id: string }).entity_id, "script.smartcourt_record_stop");
    assert.equal(stopped.status, "PROCESSING", "HA chưa ghi xong tệp");
    mkdirSync(cam.VIDEO_DIR, { recursive: true });
    writeFileSync(path.join(cam.VIDEO_DIR, v.storage_key), "video từ HA");
    const t = await cam.cameraTick(at("20:11"));
    assert.equal(t.finished, 1);
    assert.equal(cam.listMedia(id)[0].status, "READY");

    await cam.takePhoto(id, at("20:12"));
    assert.equal(calls[2].url, "http://ha.test:8123/api/services/camera/snapshot");
    assert.equal((calls[2].body as { entity_id: string }).entity_id, "camera.san_a01");
  });

  test("Home Assistant lỗi: báo khách, không để video treo ở trạng thái đang ghi", async () => {
    process.env.HA_URL = "http://ha.test:8123";
    process.env.HA_TOKEN = "ha-test-token";
    globalThis.fetch = (async () => new Response("err", { status: 500 })) as typeof fetch;
    const id = confirmed("21:00", "22:00");
    await rejects(cam.startVideo(id, at("21:01")), "CAMERA_ERROR");
    assert.equal(cam.currentRecording(id), undefined);
    assert.equal(cam.listMedia(id)[0].status, "FAILED");

    db().prepare("UPDATE courts SET camera_entity = NULL WHERE id = 'A01'").run();
    await rejects(cam.startVideo(id, at("21:02")), "CAMERA_ERROR"); // sân chưa gắn camera trong HA
    db().prepare("UPDATE courts SET camera_entity = 'camera.san_a01' WHERE id = 'A01'").run();
  });

  test("chặn dò mã: 10 lần sai trong 10 phút", () => {
    const key = "1.2.3.4";
    for (let i = 0; i < 10; i++) cam.recordFailedCode(key, NOW);
    assert.equal(cam.codeAttemptsLeft(key, NOW), 0);
    assert.equal(cam.codeAttemptsLeft(key, new Date(NOW.getTime() + 11 * 60_000)), 10);
  });
});
