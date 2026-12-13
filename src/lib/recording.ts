/**
 * Ghi hình trận đấu trên sân có camera (giai đoạn 1).
 *
 *   Khách check-in trên trang vé (từ 15 phút trước giờ chơi)
 *     -> tới giờ đặt: bắt đầu ghi (check-in muộn thì ghi ngay)
 *     -> hết giờ đặt: tự dừng, xử lý thành tệp MP4
 *     -> khách tải qua liên kết riêng trong 48 giờ
 *     -> hết hạn: tự xóa tệp.
 *
 * Chỉ ghi khi sân có camera, đơn đã xác nhận, khách đã đồng ý ghi hình và đã check-in.
 * Không bao giờ ghi ngoài giờ đã đặt.
 *
 * Máy ghi (driver):
 *   - mock (giai đoạn 1): tạo video mẫu bằng ffmpeg (hình test), để chạy thử toàn bộ luồng.
 *   - edge (giai đoạn 2): máy nhỏ tại chi nhánh nhận lệnh bắt đầu / dừng, ghi luồng RTSP của camera
 *     bằng ffmpeg rồi tải tệp lên kho. Bảng recordings và luồng trạng thái giữ nguyên.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { db, DB_PATH, transaction } from "./db";
import { newId } from "./crypto";
import { audit } from "./booking";
import { BookingError } from "./schedule";

export const RETENTION_HOURS = 48;
export const CHECKIN_EARLY_MINUTES = 15;

export const VIDEO_DIR = process.env.SMARTCOURT_VIDEO_DIR ?? path.join(path.dirname(DB_PATH), "recordings");

export type RecordingStatus = "RECORDING" | "READY" | "FAILED" | "DELETED";

export type RecordingRow = {
  id: string;
  booking_id: string;
  court_id: string;
  driver: string;
  status: RecordingStatus;
  started_at: string;
  planned_end: string;
  ended_at: string | null;
  storage_key: string | null;
  size_bytes: number | null;
  duration_s: number | null;
  expires_at: string | null;
  error: string | null;
  downloads: number;
};

type CameraBooking = {
  id: string;
  branch_id: string;
  court_id: string;
  code: string;
  status: string;
  starts_at: string;
  ends_at: string;
  recording_consent: number;
  checked_in_at: string | null;
  has_camera: number;
};

function cameraBooking(bookingId: string): CameraBooking | undefined {
  const row = db()
    .prepare(
      `SELECT b.id, b.branch_id, b.court_id, b.code, b.status, b.starts_at, b.ends_at, b.recording_consent, b.checked_in_at,
              c.has_camera
       FROM bookings b JOIN courts c ON c.id = b.court_id WHERE b.id = ?`,
    )
    .get(bookingId) as CameraBooking | undefined;
  return row ? { ...row } : undefined;
}

export function getRecording(bookingId: string): RecordingRow | null {
  const r = db().prepare("SELECT * FROM recordings WHERE booking_id = ?").get(bookingId) as RecordingRow | undefined;
  return r ? { ...r } : null;
}

/** Thời điểm mở check-in của một đơn. */
export const checkinOpensAt = (startsAt: string) => new Date(Date.parse(startsAt) - CHECKIN_EARLY_MINUTES * 60000).toISOString();

function startRecording(b: CameraBooking, nowIso: string): void {
  const exists = db().prepare("SELECT 1 FROM recordings WHERE booking_id = ?").get(b.id);
  if (exists) return;
  db()
    .prepare(
      `INSERT INTO recordings (id, booking_id, court_id, driver, status, started_at, planned_end, created_at)
       VALUES (?, ?, ?, 'mock', 'RECORDING', ?, ?, ?)`,
    )
    .run(newId(), b.id, b.court_id, nowIso > b.starts_at ? nowIso : b.starts_at, b.ends_at, nowIso);
  audit(db(), { branchId: b.branch_id, action: "recording.start", entityId: b.id, at: nowIso });
}

/**
 * Check-in (khách trên trang vé, hoặc nhân viên tại quầy). Nhân viên check-in hộ thì ghi nhận khách đồng ý
 * ghi hình bằng lời (staffConsent).
 */
export function checkIn(bookingId: string, opts: { by: "customer" | "staff"; actorUserId?: string | null; staffConsent?: boolean }, now: Date = new Date()) {
  const nowIso = now.toISOString();
  return transaction((conn) => {
    const b = cameraBooking(bookingId);
    if (!b) throw new BookingError("NOT_FOUND", "Không tìm thấy đơn.");
    if (b.status !== "CONFIRMED") throw new BookingError("INVALID_STATE", "Chỉ check-in được đơn đã xác nhận.");
    if (nowIso < checkinOpensAt(b.starts_at)) {
      throw new BookingError("INVALID_STATE", `Check-in mở từ ${CHECKIN_EARLY_MINUTES} phút trước giờ chơi.`);
    }
    if (nowIso >= b.ends_at) throw new BookingError("INVALID_STATE", "Đã hết giờ chơi.");
    if (opts.by === "staff" && opts.staffConsent && !b.recording_consent) {
      conn.prepare("UPDATE bookings SET recording_consent = 1 WHERE id = ?").run(b.id);
      b.recording_consent = 1;
    }
    if (!b.checked_in_at) {
      conn.prepare("UPDATE bookings SET checked_in_at = ?, updated_at = ? WHERE id = ?").run(nowIso, nowIso, b.id);
      b.checked_in_at = nowIso;
      audit(conn, { branchId: b.branch_id, userId: opts.actorUserId ?? null, action: "booking.checkin", entityId: b.id, data: { by: opts.by }, at: nowIso });
    }
    if (b.has_camera && b.recording_consent && nowIso >= b.starts_at) startRecording(b, nowIso);
    return { recording: !!(b.has_camera && b.recording_consent), startsAt: b.starts_at };
  });
}

// ---------- Máy ghi giả lập ----------

const realMockVideo = () => process.env.RECORDER_MOCK_VIDEO !== "0";

/** Tạo tệp video mẫu (tối đa 20 giây, hình test) thay cho luồng camera thật. */
function mockProduce(file: string, seconds: number): Promise<void> {
  mkdirSync(path.dirname(file), { recursive: true });
  if (!realMockVideo()) {
    writeFileSync(file, Buffer.from("SMARTCOURT-DEMO-VIDEO"));
    return Promise.resolve();
  }
  const dur = String(Math.max(3, Math.min(20, seconds)));
  return new Promise((resolve, reject) => {
    const p = spawn(
      "ffmpeg",
      ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=25", "-t", dur, "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-movflags", "+faststart", file],
      { stdio: ["ignore", "ignore", "pipe"], windowsHide: true },
    );
    let err = "";
    p.stderr.on("data", (d) => (err += String(d)));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(err.slice(0, 300) || `ffmpeg thoát mã ${code}`))));
  });
}

const finalizing = new Set<string>();

async function finalize(r: RecordingRow, now: Date): Promise<void> {
  if (finalizing.has(r.id)) return;
  finalizing.add(r.id);
  const key = `${r.id}.mp4`;
  const file = path.join(VIDEO_DIR, key);
  const seconds = Math.round((Date.parse(r.planned_end) - Date.parse(r.started_at)) / 1000);
  try {
    await mockProduce(file, seconds);
    const endedAt = r.planned_end < now.toISOString() ? r.planned_end : now.toISOString();
    db()
      .prepare(
        `UPDATE recordings SET status = 'READY', ended_at = ?, storage_key = ?, size_bytes = ?, duration_s = ?, expires_at = ?
         WHERE id = ? AND status = 'RECORDING'`,
      )
      .run(endedAt, key, statSync(file).size, seconds, new Date(Date.parse(endedAt) + RETENTION_HOURS * 3600_000).toISOString(), r.id);
  } catch (err) {
    db().prepare("UPDATE recordings SET status = 'FAILED', ended_at = ?, error = ? WHERE id = ?").run(now.toISOString(), String((err as Error).message).slice(0, 300), r.id);
    console.error("[recording] Lỗi xử lý video:", err);
  } finally {
    finalizing.delete(r.id);
  }
}

/** Đường dẫn tệp của bản ghi còn hạn tải, hoặc null. */
export function downloadableFile(bookingId: string, now: Date = new Date()): { file: string; row: RecordingRow } | null {
  const r = getRecording(bookingId);
  if (!r || r.status !== "READY" || !r.storage_key || !r.expires_at || r.expires_at <= now.toISOString()) return null;
  const file = path.join(VIDEO_DIR, path.basename(r.storage_key));
  return existsSync(file) ? { file, row: r } : null;
}

export function countDownload(recordingId: string) {
  db().prepare("UPDATE recordings SET downloads = downloads + 1 WHERE id = ?").run(recordingId);
}

/**
 * Tác vụ nền (mỗi 30 giây): bắt đầu ghi cho khách đã check-in khi tới giờ, dừng khi hết giờ,
 * xóa video hết hạn. Đơn bị hủy giữa chừng thì dừng ghi ngay.
 */
export async function recordingTick(now: Date = new Date()): Promise<{ started: number; finished: number; deleted: number }> {
  const nowIso = now.toISOString();
  const due = db()
    .prepare(
      `SELECT b.id FROM bookings b JOIN courts c ON c.id = b.court_id
       LEFT JOIN recordings r ON r.booking_id = b.id
       WHERE b.status = 'CONFIRMED' AND c.has_camera = 1 AND b.recording_consent = 1 AND b.checked_in_at IS NOT NULL
         AND b.starts_at <= ? AND b.ends_at > ? AND r.id IS NULL`,
    )
    .all(nowIso, nowIso) as { id: string }[];
  for (const d of due) {
    const b = cameraBooking(d.id);
    if (b) transaction(() => startRecording(b, nowIso));
  }

  const toFinish = (
    db()
      .prepare(
        `SELECT r.* FROM recordings r JOIN bookings b ON b.id = r.booking_id
         WHERE r.status = 'RECORDING' AND (r.planned_end <= ? OR b.status <> 'CONFIRMED')`,
      )
      .all(nowIso) as RecordingRow[]
  ).map((r) => ({ ...r }));
  await Promise.all(toFinish.map((r) => finalize(r, now)));

  const expired = (
    db().prepare("SELECT id, storage_key FROM recordings WHERE status = 'READY' AND expires_at <= ?").all(nowIso) as {
      id: string;
      storage_key: string | null;
    }[]
  ).map((r) => ({ ...r }));
  for (const e of expired) {
    if (e.storage_key) rmSync(path.join(VIDEO_DIR, path.basename(e.storage_key)), { force: true });
    db().prepare("UPDATE recordings SET status = 'DELETED', deleted_at = ? WHERE id = ?").run(nowIso, e.id);
  }
  return { started: due.length, finished: toFinish.length, deleted: expired.length };
}

/** Trạng thái hiển thị cho khách / nhân viên. */
export type VideoState =
  | { kind: "no_consent" }
  | { kind: "before_checkin"; opensAt: string }
  | { kind: "checkin_open" }
  | { kind: "waiting"; startsAt: string }
  | { kind: "recording"; until: string }
  | { kind: "processing" }
  | { kind: "ready"; expiresAt: string; sizeBytes: number; durationS: number }
  | { kind: "missed" }
  | { kind: "failed" }
  | { kind: "deleted" };

export function videoState(bookingId: string, now: Date = new Date()): VideoState | null {
  const b = cameraBooking(bookingId);
  if (!b || !b.has_camera || b.status !== "CONFIRMED") return null;
  const nowIso = now.toISOString();
  const r = getRecording(bookingId);
  if (r) {
    if (r.status === "READY") {
      return r.expires_at! > nowIso
        ? { kind: "ready", expiresAt: r.expires_at!, sizeBytes: r.size_bytes ?? 0, durationS: r.duration_s ?? 0 }
        : { kind: "deleted" };
    }
    if (r.status === "DELETED") return { kind: "deleted" };
    if (r.status === "FAILED") return { kind: "failed" };
    return r.planned_end > nowIso ? { kind: "recording", until: r.planned_end } : { kind: "processing" };
  }
  if (nowIso >= b.ends_at) return { kind: "missed" };
  if (!b.recording_consent) return { kind: "no_consent" };
  if (b.checked_in_at) return { kind: "waiting", startsAt: b.starts_at };
  return nowIso < checkinOpensAt(b.starts_at) ? { kind: "before_checkin", opensAt: checkinOpensAt(b.starts_at) } : { kind: "checkin_open" };
}

/** Bản ghi đang chạy theo sân (cho màn hình nhân viên). */
export function recordingCourts(): Set<string> {
  return new Set(
    (db().prepare("SELECT court_id FROM recordings WHERE status = 'RECORDING'").all() as { court_id: string }[]).map((r) => r.court_id),
  );
}
