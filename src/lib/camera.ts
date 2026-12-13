/**
 * Camera sân do khách tự điều khiển bằng mã.
 *
 *   Đặt sân camera (đồng ý ghi hình) -> vé có MÃ CAMERA, chỉ hiệu lực trong giờ đã đặt
 *   -> khách mở /cam, nhập mã -> Bắt đầu ghi / Dừng ghi / Chụp ảnh (bao nhiêu lần cũng được)
 *   -> hết giờ chơi: mã hết hiệu lực, video đang ghi tự dừng
 *   -> video và ảnh tải được trên trang vé tới 48 giờ sau giờ chơi, rồi tự xóa.
 *
 * Camera không bao giờ tự ghi. Mã chỉ điều khiển camera của đúng sân đã đặt, đúng giờ đã đặt.
 * Khách không được vào Home Assistant: SmartCourt giữ khóa truy cập và chỉ gọi một danh sách
 * lệnh cố định (bắt đầu ghi, dừng ghi, chụp ảnh).
 *
 * Máy ghi (driver):
 *   - mock: tạo video / ảnh mẫu bằng ffmpeg để chạy thử toàn bộ luồng khi chưa có thiết bị.
 *   - homeassistant: gọi REST API của Home Assistant (script bắt đầu / dừng ghi, camera.snapshot).
 *     Home Assistant ghi tệp vào thư mục dùng chung với SmartCourt. Xem docs/home-assistant.md.
 */
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { db, DB_PATH, transaction } from "./db";
import { newId, sha256 } from "./crypto";
import { audit } from "./booking";
import { BookingError } from "./schedule";
import { serverSecret } from "./secret";
import { utcToLocal } from "./time";

export const RETENTION_HOURS = 48;
export const MAX_VIDEOS = 30;
export const MAX_PHOTOS = 200;
/** Một tệp đang hoàn tất quá lâu thì coi là lỗi. */
const PROCESSING_TIMEOUT_MS = 10 * 60_000;

export const VIDEO_DIR = process.env.SMARTCOURT_VIDEO_DIR ?? path.join(path.dirname(DB_PATH), "recordings");

// ---------- Mã camera ----------

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // bỏ 0/O, 1/I/L để khách đọc không nhầm

/** Mã 8 ký tự tính từ khóa bí mật của máy chủ: không lưu bản rõ, luôn tính lại được. */
function rawCode(bookingId: string): string {
  const mac = createHmac("sha256", serverSecret()).update(`camera:${bookingId}`).digest();
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[mac[i] % ALPHABET.length];
  return s;
}

export const formatCode = (raw: string) => `${raw.slice(0, 4)}-${raw.slice(4)}`;
export const normalizeCode = (input: string) => input.toUpperCase().replace(/[^A-Z0-9]/g, "");

type CamBooking = {
  id: string;
  code: string;
  branch_id: string;
  branch_name: string;
  court_id: string;
  court_code: string;
  court_name: string;
  status: string;
  starts_at: string;
  ends_at: string;
  recording_consent: number;
  has_camera: number;
  camera_entity: string | null;
  camera_code_hash: string | null;
};

const CAM_SQL = `SELECT b.id, b.code, b.branch_id, br.name AS branch_name, b.court_id, c.code AS court_code, c.name AS court_name,
         b.status, b.starts_at, b.ends_at, b.recording_consent, c.has_camera, c.camera_entity, b.camera_code_hash
  FROM bookings b JOIN courts c ON c.id = b.court_id JOIN branches br ON br.id = b.branch_id`;

function camBooking(where: string, ...args: (string | number)[]): CamBooking | undefined {
  const r = db().prepare(`${CAM_SQL} WHERE ${where}`).get(...args) as CamBooking | undefined;
  return r ? { ...r } : undefined;
}

/**
 * Mã camera của một đơn đã xác nhận trên sân camera (null nếu không áp dụng).
 * Lần đầu gọi thì ghi bản băm để tra ngược khi khách nhập mã.
 */
export function issueCameraCode(bookingId: string): string | null {
  const b = camBooking("b.id = ?", bookingId);
  if (!b || !b.has_camera || b.status !== "CONFIRMED") return null;
  const raw = rawCode(bookingId);
  if (!b.camera_code_hash) db().prepare("UPDATE bookings SET camera_code_hash = ? WHERE id = ?").run(sha256(raw), bookingId);
  return formatCode(raw);
}

export type CodeLookup =
  | { ok: true; booking: CamBooking }
  | { ok: false; reason: "invalid" | "not_yet" | "ended"; booking?: CamBooking };

/** Tra mã: chỉ hợp lệ với đơn đã xác nhận, trong đúng giờ đã đặt. */
export function lookupCode(input: string, now: Date = new Date()): CodeLookup {
  const raw = normalizeCode(input);
  if (raw.length !== 8) return { ok: false, reason: "invalid" };
  const b = camBooking("b.camera_code_hash = ?", sha256(raw));
  if (!b || b.status !== "CONFIRMED" || !b.has_camera) return { ok: false, reason: "invalid" };
  const nowIso = now.toISOString();
  if (nowIso < b.starts_at) return { ok: false, reason: "not_yet", booking: b };
  if (nowIso >= b.ends_at) return { ok: false, reason: "ended", booking: b };
  return { ok: true, booking: b };
}

// Chặn dò mã: tối đa 10 lần sai mỗi 10 phút cho mỗi địa chỉ.
const attempts = new Map<string, number[]>();
const WINDOW_MS = 10 * 60_000;
const MAX_FAILS = 10;

export function codeAttemptsLeft(key: string, now: Date = new Date()): number {
  const recent = (attempts.get(key) ?? []).filter((t) => now.getTime() - t < WINDOW_MS);
  attempts.set(key, recent);
  return MAX_FAILS - recent.length;
}

export function recordFailedCode(key: string, now: Date = new Date()) {
  const recent = (attempts.get(key) ?? []).filter((t) => now.getTime() - t < WINDOW_MS);
  recent.push(now.getTime());
  attempts.set(key, recent);
  if (attempts.size > 10_000) attempts.clear();
}

// ---------- Máy ghi ----------

type DriverCtx = { key: string; file: string; entity: string | null; seconds: number };
type Outcome = "ready" | "processing";

type Driver = {
  name: "mock" | "homeassistant";
  start(ctx: DriverCtx): Promise<void>;
  stop(ctx: DriverCtx): Promise<Outcome>;
  snapshot(ctx: DriverCtx): Promise<Outcome>;
};

const realMockMedia = () => process.env.RECORDER_MOCK_VIDEO !== "0";

function ffmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let err = "";
    p.stderr.on("data", (d) => (err += String(d)));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(err.slice(0, 300) || `ffmpeg thoát mã ${code}`))));
  });
}

const mockDriver: Driver = {
  name: "mock",
  async start() {},
  async stop({ file, seconds }) {
    mkdirSync(path.dirname(file), { recursive: true });
    if (!realMockMedia()) {
      writeFileSync(file, Buffer.from("SMARTCOURT-DEMO-VIDEO"));
      return "ready";
    }
    const dur = String(Math.max(2, Math.min(20, seconds))); // video mẫu tối đa 20 giây
    await ffmpeg(["-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=25", "-t", dur, "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-movflags", "+faststart", file]);
    return "ready";
  },
  async snapshot({ file }) {
    mkdirSync(path.dirname(file), { recursive: true });
    if (!realMockMedia()) {
      writeFileSync(file, Buffer.from("SMARTCOURT-DEMO-PHOTO"));
      return "ready";
    }
    await ffmpeg(["-f", "lavfi", "-i", "testsrc2=size=1280x720", "-frames:v", "1", "-q:v", "3", file]);
    return "ready";
  },
};

export function haConfig() {
  const url = process.env.HA_URL?.replace(/\/+$/, "");
  const token = process.env.HA_TOKEN;
  if (!url || !token) return null;
  return { url, token, mediaDir: (process.env.HA_MEDIA_DIR ?? "/media/smartcourt").replace(/\/+$/, "") };
}

async function haCall(service: string, body: unknown): Promise<void> {
  const cfg = haConfig();
  if (!cfg) throw new Error("Chưa cấu hình Home Assistant (HA_URL, HA_TOKEN).");
  const res = await fetch(`${cfg.url}/api/services/${service}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Home Assistant trả lỗi ${res.status} cho ${service}`);
}

const haDriver: Driver = {
  name: "homeassistant",
  async start({ key, entity }) {
    await haCall("script/turn_on", {
      entity_id: "script.smartcourt_record_start",
      variables: { camera: entity, file: `${haConfig()!.mediaDir}/${key}` },
    });
  },
  async stop({ key, entity, file }) {
    await haCall("script/turn_on", {
      entity_id: "script.smartcourt_record_stop",
      variables: { camera: entity, file: `${haConfig()!.mediaDir}/${key}` },
    });
    return existsSync(file) ? "ready" : "processing";
  },
  async snapshot({ key, entity, file }) {
    await haCall("camera/snapshot", { entity_id: entity, filename: `${haConfig()!.mediaDir}/${key}` });
    return existsSync(file) ? "ready" : "processing";
  },
};

export function activeCameraDriver(): Driver {
  const forced = process.env.CAMERA_DRIVER;
  if (forced === "mock") return mockDriver;
  if (forced === "homeassistant" || haConfig()) return haDriver;
  return mockDriver;
}

// ---------- Video và ảnh ----------

export type MediaRow = {
  id: string;
  booking_id: string;
  court_id: string;
  kind: "video" | "photo";
  driver: string;
  status: "RECORDING" | "PROCESSING" | "READY" | "FAILED" | "DELETED";
  started_at: string;
  ended_at: string | null;
  storage_key: string;
  size_bytes: number | null;
  duration_s: number | null;
  expires_at: string;
  error: string | null;
  downloads: number;
};

const fileOf = (m: Pick<MediaRow, "storage_key">) => path.join(VIDEO_DIR, path.basename(m.storage_key));

function media(id: string): MediaRow | undefined {
  const r = db().prepare("SELECT * FROM camera_media WHERE id = ?").get(id) as MediaRow | undefined;
  return r ? { ...r } : undefined;
}

export function listMedia(bookingId: string): MediaRow[] {
  return (
    db()
      .prepare("SELECT * FROM camera_media WHERE booking_id = ? AND status <> 'DELETED' ORDER BY created_at")
      .all(bookingId) as MediaRow[]
  ).map((r) => ({ ...r }));
}

export function currentRecording(bookingId: string): MediaRow | undefined {
  return listMedia(bookingId).find((m) => m.status === "RECORDING");
}

function markReady(id: string, file: string) {
  db().prepare("UPDATE camera_media SET status = 'READY', size_bytes = ? WHERE id = ? AND status IN ('PROCESSING', 'RECORDING')").run(statSync(file).size, id);
}

function markFailed(id: string, err: unknown) {
  db()
    .prepare("UPDATE camera_media SET status = 'FAILED', error = ?, ended_at = COALESCE(ended_at, ?) WHERE id = ?")
    .run(String((err as Error)?.message ?? err).slice(0, 300), new Date().toISOString(), id);
}

/** Kiểm tra đơn đang trong giờ chơi và được dùng camera. */
function activeBooking(bookingId: string, now: Date): CamBooking {
  const b = camBooking("b.id = ?", bookingId);
  if (!b || !b.has_camera || b.status !== "CONFIRMED") throw new BookingError("INVALID_STATE", "Đơn này không dùng được camera.");
  const nowIso = now.toISOString();
  if (nowIso < b.starts_at) throw new BookingError("INVALID_STATE", "Chưa tới giờ chơi, mã camera chưa có hiệu lực.");
  if (nowIso >= b.ends_at) throw new BookingError("INVALID_STATE", "Đã hết giờ chơi, mã camera đã hết hiệu lực.");
  if (!b.recording_consent) throw new BookingError("CONSENT_REQUIRED", "Cần đồng ý ghi hình trước khi dùng camera.");
  return b;
}

function needsEntity(driver: Driver, b: CamBooking) {
  if (driver.name === "homeassistant" && !b.camera_entity) {
    throw new BookingError("CAMERA_ERROR", "Sân chưa được gắn camera. Vui lòng báo nhân viên.");
  }
}

export function giveConsent(bookingId: string, now: Date = new Date()) {
  const b = camBooking("b.id = ?", bookingId);
  if (!b || b.recording_consent) return;
  db().prepare("UPDATE bookings SET recording_consent = 1, updated_at = ? WHERE id = ?").run(now.toISOString(), bookingId);
  audit(db(), { branchId: b.branch_id, action: "camera.consent", entityId: bookingId, at: now.toISOString() });
}

/** Giờ địa phương trong tên tệp: 20261213-0830. */
const stamp = (iso: string) => {
  const l = utcToLocal(iso, "Asia/Ho_Chi_Minh");
  return `${l.date.replace(/-/g, "")}-${l.time.replace(":", "")}`;
};

/** Khách bấm "Bắt đầu ghi". */
export async function startVideo(bookingId: string, now: Date = new Date()): Promise<MediaRow> {
  const driver = activeCameraDriver();
  const nowIso = now.toISOString();
  const row = transaction((conn) => {
    const b = activeBooking(bookingId, now);
    needsEntity(driver, b);
    if (currentRecording(bookingId)) throw new BookingError("ALREADY_RECORDING", "Camera đang ghi rồi.");
    const n = (conn.prepare("SELECT COUNT(*) AS n FROM camera_media WHERE booking_id = ? AND kind = 'video'").get(bookingId) as { n: number }).n;
    if (n >= MAX_VIDEOS) throw new BookingError("LIMIT", `Mỗi lượt chơi ghi tối đa ${MAX_VIDEOS} video.`);
    const id = newId();
    conn
      .prepare(
        `INSERT INTO camera_media (id, booking_id, court_id, kind, driver, status, started_at, storage_key, expires_at, created_at)
         VALUES (?, ?, ?, 'video', ?, 'RECORDING', ?, ?, ?, ?)`,
      )
      .run(id, b.id, b.court_id, driver.name, nowIso, `${b.code}-${b.court_code}-${stamp(nowIso)}-${id.slice(0, 4)}.mp4`,
        new Date(Date.parse(b.ends_at) + RETENTION_HOURS * 3600_000).toISOString(), nowIso);
    audit(conn, { branchId: b.branch_id, action: "camera.record_start", entityId: b.id, data: { media: id }, at: nowIso });
    return { m: media(id)!, entity: b.camera_entity };
  });
  try {
    await driver.start({ key: row.m.storage_key, file: fileOf(row.m), entity: row.entity, seconds: 0 });
  } catch (err) {
    markFailed(row.m.id, err);
    console.error("[camera] Không bắt đầu ghi được:", err);
    throw new BookingError("CAMERA_ERROR", "Camera không phản hồi. Thử lại hoặc báo nhân viên.");
  }
  return row.m;
}

async function finishVideo(m: MediaRow, endIso: string): Promise<MediaRow> {
  const driver = m.driver === "homeassistant" ? haDriver : mockDriver;
  const seconds = Math.max(0, Math.round((Date.parse(endIso) - Date.parse(m.started_at)) / 1000));
  const updated = db()
    .prepare("UPDATE camera_media SET status = 'PROCESSING', ended_at = ?, duration_s = ? WHERE id = ? AND status = 'RECORDING'")
    .run(endIso, seconds, m.id);
  if (updated.changes === 0) return media(m.id)!; // đã được dừng ở nơi khác
  const entity = (db().prepare("SELECT camera_entity FROM courts WHERE id = ?").get(m.court_id) as { camera_entity: string | null }).camera_entity;
  try {
    if ((await driver.stop({ key: m.storage_key, file: fileOf(m), entity, seconds })) === "ready") markReady(m.id, fileOf(m));
  } catch (err) {
    markFailed(m.id, err);
    console.error("[camera] Lỗi dừng ghi:", err);
  }
  return media(m.id)!;
}

/** Khách bấm "Dừng ghi". */
export async function stopVideo(bookingId: string, now: Date = new Date()): Promise<MediaRow> {
  const b = camBooking("b.id = ?", bookingId);
  const m = currentRecording(bookingId);
  if (!b || !m) throw new BookingError("NOT_RECORDING", "Camera không ghi.");
  const endIso = now.toISOString() < b.ends_at ? now.toISOString() : b.ends_at;
  const done = await finishVideo(m, endIso);
  audit(db(), { branchId: b.branch_id, action: "camera.record_stop", entityId: b.id, data: { media: m.id, status: done.status }, at: now.toISOString() });
  if (done.status === "FAILED") throw new BookingError("CAMERA_ERROR", "Lưu video bị lỗi. Vui lòng báo nhân viên.");
  return done;
}

/** Khách bấm "Chụp ảnh". */
export async function takePhoto(bookingId: string, now: Date = new Date()): Promise<MediaRow> {
  const driver = activeCameraDriver();
  const nowIso = now.toISOString();
  const row = transaction((conn) => {
    const b = activeBooking(bookingId, now);
    needsEntity(driver, b);
    const n = (conn.prepare("SELECT COUNT(*) AS n FROM camera_media WHERE booking_id = ? AND kind = 'photo'").get(bookingId) as { n: number }).n;
    if (n >= MAX_PHOTOS) throw new BookingError("LIMIT", `Mỗi lượt chơi chụp tối đa ${MAX_PHOTOS} ảnh.`);
    const id = newId();
    conn
      .prepare(
        `INSERT INTO camera_media (id, booking_id, court_id, kind, driver, status, started_at, ended_at, storage_key, expires_at, created_at)
         VALUES (?, ?, ?, 'photo', ?, 'PROCESSING', ?, ?, ?, ?, ?)`,
      )
      .run(id, b.id, b.court_id, driver.name, nowIso, nowIso, `${b.code}-${b.court_code}-${stamp(nowIso)}-${id.slice(0, 4)}.jpg`,
        new Date(Date.parse(b.ends_at) + RETENTION_HOURS * 3600_000).toISOString(), nowIso);
    return { m: media(id)!, entity: b.camera_entity };
  });
  try {
    if ((await driver.snapshot({ key: row.m.storage_key, file: fileOf(row.m), entity: row.entity, seconds: 0 })) === "ready") {
      markReady(row.m.id, fileOf(row.m));
    }
  } catch (err) {
    markFailed(row.m.id, err);
    console.error("[camera] Lỗi chụp ảnh:", err);
    throw new BookingError("CAMERA_ERROR", "Không chụp được ảnh. Thử lại hoặc báo nhân viên.");
  }
  return media(row.m.id)!;
}

/** Tệp tải được (đúng đơn, còn hạn), hoặc null. */
export function downloadable(mediaId: string, bookingId: string, now: Date = new Date()): { file: string; row: MediaRow } | null {
  const m = media(mediaId);
  if (!m || m.booking_id !== bookingId || m.status !== "READY" || m.expires_at <= now.toISOString()) return null;
  const file = fileOf(m);
  return existsSync(file) ? { file, row: m } : null;
}

export function countDownload(mediaId: string) {
  db().prepare("UPDATE camera_media SET downloads = downloads + 1 WHERE id = ?").run(mediaId);
}

/**
 * Tác vụ nền (mỗi 30 giây): dừng video khi hết giờ chơi hoặc đơn bị hủy, nhận tệp Home Assistant
 * ghi xong, xóa video / ảnh hết hạn 48 giờ.
 */
export async function cameraTick(now: Date = new Date()): Promise<{ stopped: number; finished: number; deleted: number }> {
  const nowIso = now.toISOString();
  const toStop = (
    db()
      .prepare(
        `SELECT m.*, b.ends_at AS b_end FROM camera_media m JOIN bookings b ON b.id = m.booking_id
         WHERE m.status = 'RECORDING' AND (b.ends_at <= ? OR b.status <> 'CONFIRMED')`,
      )
      .all(nowIso) as (MediaRow & { b_end: string })[]
  ).map((r) => ({ ...r }));
  for (const m of toStop) await finishVideo(m, nowIso < m.b_end ? nowIso : m.b_end);

  let finished = 0;
  const processing = (db().prepare("SELECT * FROM camera_media WHERE status = 'PROCESSING'").all() as MediaRow[]).map((r) => ({ ...r }));
  for (const m of processing) {
    if (existsSync(fileOf(m))) {
      markReady(m.id, fileOf(m));
      finished++;
    } else if (now.getTime() - Date.parse(m.ended_at ?? m.started_at) > PROCESSING_TIMEOUT_MS) {
      markFailed(m.id, "Không nhận được tệp từ máy ghi");
    }
  }

  const expired = (
    db().prepare("SELECT id, storage_key FROM camera_media WHERE status IN ('READY', 'FAILED') AND expires_at <= ?").all(nowIso) as {
      id: string;
      storage_key: string;
    }[]
  ).map((r) => ({ ...r }));
  for (const e of expired) {
    rmSync(fileOf(e), { force: true });
    db().prepare("UPDATE camera_media SET status = 'DELETED', deleted_at = ? WHERE id = ?").run(nowIso, e.id);
  }
  return { stopped: toStop.length, finished, deleted: expired.length };
}

/** Sân đang có video ghi (cho màn hình nhân viên). */
export function recordingCourts(): Set<string> {
  return new Set(
    (db().prepare("SELECT court_id FROM camera_media WHERE status = 'RECORDING'").all() as { court_id: string }[]).map((r) => r.court_id),
  );
}
