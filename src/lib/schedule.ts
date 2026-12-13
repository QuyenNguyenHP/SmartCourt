/**
 * Lịch, giá và tình trạng sân. Không phụ thuộc Next.js để có thể kiểm thử trực tiếp.
 */
import { db } from "./db";
import {
  addDays,
  isValidDate,
  isValidTime,
  localNow,
  minutesToTime,
  timeToMinutes,
  weekdayOf,
  zonedToUtc,
} from "./time";

/** Khách được đặt trước tối đa bao nhiêu ngày (tính cả hôm nay). */
export const BOOKING_WINDOW_DAYS = 14;

export class BookingError extends Error {
  constructor(
    public code:
      | "INVALID_INPUT"
      | "BRANCH_NOT_FOUND"
      | "COURT_NOT_FOUND"
      | "CLOSED"
      | "NOT_ALIGNED"
      | "TOO_SHORT"
      | "IN_PAST"
      | "TOO_FAR"
      | "NO_PRICE"
      | "SLOT_TAKEN"
      | "TOO_MANY_HOLDS"
      | "REQUEST_MISMATCH"
      | "NOT_FOUND"
      | "INVALID_STATE"
      | "HOLD_EXPIRED"
      | "FORBIDDEN"
      | "CONSENT_REQUIRED"
      | "CAMERA_ERROR"
      | "ALREADY_RECORDING"
      | "NOT_RECORDING"
      | "LIMIT",
    message: string,
  ) {
    super(message);
    this.name = "BookingError";
  }
}

export type Branch = {
  id: string;
  organization_id: string;
  code: string;
  slug: string;
  name: string;
  address: string | null;
  hotline: string | null;
  map_url: string | null;
  timezone: string;
  slot_minutes: number;
  min_booking_minutes: number;
  hold_minutes: number;
  is_public: number;
};

const BRANCH_COLUMNS = `id, organization_id, code, slug, name, address, hotline, map_url, timezone,
  slot_minutes, min_booking_minutes, hold_minutes, is_public`;

export function getBranchBySlug(slug: string, opts: { publicOnly: boolean }): Branch | null {
  const row = db()
    .prepare(
      `SELECT ${BRANCH_COLUMNS} FROM branches
       WHERE slug = ? AND closed_on IS NULL ${opts.publicOnly ? "AND is_public = 1" : ""}`,
    )
    .get(slug.toLowerCase()) as Branch | undefined;
  return row ?? null;
}

export function getBranchById(id: string): Branch | null {
  return (db().prepare(`SELECT ${BRANCH_COLUMNS} FROM branches WHERE id = ?`).get(id) as Branch | undefined) ?? null;
}

export type Court = { id: string; code: string; name: string; has_camera: number; camera_fee_per_hour: number };

/** Sân đang hoạt động vào một ngày (bỏ sân chưa mở hoặc đã ngừng). */
export function listCourts(branchId: string, date: string): Court[] {
  return db()
    .prepare(
      `SELECT id, code, name, has_camera, camera_fee_per_hour FROM courts
       WHERE branch_id = ? AND opened_on <= ? AND (closed_on IS NULL OR closed_on > ?)
       ORDER BY sort_order, code`,
    )
    .all(branchId, date, date)
    .map((r) => ({ ...(r as Court) }));
}

/** Giờ mở cửa của một ngày, tính cả ngày lễ / ngoại lệ. null = đóng cửa. */
export function openingWindow(branchId: string, date: string): { open: string; close: string } | null {
  const ex = db()
    .prepare("SELECT is_closed, open_time, close_time FROM opening_exceptions WHERE branch_id = ? AND date = ?")
    .get(branchId, date) as { is_closed: number; open_time: string | null; close_time: string | null } | undefined;
  if (ex) {
    if (ex.is_closed || !ex.open_time || !ex.close_time) return null;
    return { open: ex.open_time, close: ex.close_time };
  }
  const row = db()
    .prepare("SELECT open_time, close_time FROM opening_hours WHERE branch_id = ? AND weekday = ?")
    .get(branchId, weekdayOf(date)) as { open_time: string; close_time: string } | undefined;
  return row ? { open: row.open_time, close: row.close_time } : null;
}

type PriceRule = {
  court_id: string | null;
  weekday: number | null;
  start_time: string;
  end_time: string;
  price_per_hour: number;
  priority: number;
};

function priceRules(branchId: string, date: string): PriceRule[] {
  return db()
    .prepare(
      `SELECT court_id, weekday, start_time, end_time, price_per_hour, priority FROM price_rules
       WHERE branch_id = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to >= ?)`,
    )
    .all(branchId, date, date) as PriceRule[];
}

/**
 * Giá/giờ áp dụng cho một ô bắt đầu lúc `time`. Ưu tiên: priority cao hơn, rồi quy tắc
 * riêng cho sân, rồi quy tắc riêng cho thứ trong tuần.
 */
function pricePerHour(rules: PriceRule[], courtId: string, weekday: number, time: string): number | null {
  let best: PriceRule | null = null;
  const score = (r: PriceRule) => [r.priority, r.court_id ? 1 : 0, r.weekday !== null ? 1 : 0];
  for (const r of rules) {
    if (r.court_id && r.court_id !== courtId) continue;
    if (r.weekday !== null && r.weekday !== weekday) continue;
    if (!(r.start_time <= time && time < r.end_time)) continue;
    if (!best) {
      best = r;
      continue;
    }
    const [a, b] = [score(r), score(best)];
    if (a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] > b[2])))) best = r;
  }
  return best ? best.price_per_hour : null;
}

export type QuoteSlot = {
  slot_start: string; // ISO UTC
  local: string; // 'HH:MM'
  price_per_hour: number; // đã gồm phụ phí camera nếu có
  price: number;
  camera_fee_per_hour?: number;
};

export type Quote = {
  branch: Branch;
  court: Court;
  date: string;
  start: string;
  end: string;
  startsAt: string;
  endsAt: string;
  minutes: number;
  slots: QuoteSlot[];
  total: number;
};

/**
 * Kiểm tra và báo giá một ca. Máy chủ luôn tự tính, không tin giá gửi từ trình duyệt.
 * Ca 19:00–21:00 gồm các ô 19:00, 19:30, 20:00, 20:30 (không chiếm ô 21:00).
 */
export function quote(
  branch: Branch,
  courtId: string,
  date: string,
  start: string,
  end: string,
  now: Date = new Date(),
  opts: { staff?: boolean } = {},
): Quote {
  if (!isValidDate(date) || !isValidTime(start) || !isValidTime(end)) {
    throw new BookingError("INVALID_INPUT", "Ngày hoặc giờ không hợp lệ.");
  }
  const court = listCourts(branch.id, date).find((c) => c.id === courtId);
  if (!court) throw new BookingError("COURT_NOT_FOUND", "Sân không tồn tại hoặc chưa hoạt động ngày này.");

  const today = localNow(branch.timezone, now).date;
  // Nhân viên nhập lịch cố định được ghi cả buổi đã qua trong kỳ và đặt xa hơn 14 ngày.
  if (!opts.staff) {
    if (date < today) throw new BookingError("IN_PAST", "Không thể đặt cho ngày đã qua.");
    if (date > addDays(today, BOOKING_WINDOW_DAYS - 1)) {
      throw new BookingError("TOO_FAR", `Chỉ nhận đặt trước tối đa ${BOOKING_WINDOW_DAYS} ngày.`);
    }
  }

  const window = openingWindow(branch.id, date);
  if (!window) throw new BookingError("CLOSED", "Chi nhánh nghỉ ngày này.");

  const startMin = timeToMinutes(start);
  const endMin = timeToMinutes(end);
  const step = branch.slot_minutes;
  if (startMin % step !== 0 || endMin % step !== 0) {
    throw new BookingError("NOT_ALIGNED", `Giờ đặt phải theo bước ${step} phút.`);
  }
  if (endMin - startMin < branch.min_booking_minutes) {
    throw new BookingError("TOO_SHORT", `Thời gian thuê tối thiểu ${branch.min_booking_minutes} phút.`);
  }
  if (startMin < timeToMinutes(window.open) || endMin > timeToMinutes(window.close)) {
    throw new BookingError("CLOSED", `Chi nhánh mở cửa ${window.open}–${window.close} ngày này.`);
  }

  const startsAt = zonedToUtc(date, start, branch.timezone);
  if (!opts.staff && startsAt.getTime() <= now.getTime()) throw new BookingError("IN_PAST", "Giờ bắt đầu đã qua.");

  const rules = priceRules(branch.id, date);
  const weekday = weekdayOf(date);
  const slots: QuoteSlot[] = [];
  for (let m = startMin; m < endMin; m += step) {
    const local = minutesToTime(m);
    const base = pricePerHour(rules, court.id, weekday, local);
    if (base === null) throw new BookingError("NO_PRICE", `Chưa có giá cho khung ${local}. Liên hệ chi nhánh.`);
    const camera = court.has_camera ? court.camera_fee_per_hour : 0;
    const pph = base + camera;
    slots.push({
      slot_start: zonedToUtc(date, local, branch.timezone).toISOString(),
      local,
      price_per_hour: pph,
      price: Math.round((pph * step) / 60),
      ...(camera ? { camera_fee_per_hour: camera } : {}),
    });
  }

  return {
    branch,
    court,
    date,
    start,
    end,
    startsAt: startsAt.toISOString(),
    endsAt: zonedToUtc(date, end, branch.timezone).toISOString(),
    minutes: endMin - startMin,
    slots,
    total: slots.reduce((s, x) => s + x.price, 0),
  };
}

export type CellState = "free" | "held" | "sold" | "maintenance" | "past";

export type DaySchedule = {
  date: string;
  open: string | null;
  close: string | null;
  times: string[]; // giờ bắt đầu của từng ô
  courts: (Court & { cells: { time: string; state: CellState; price: number | null }[] })[];
};

/** Lịch một ngày của chi nhánh. Không chứa tên hay số điện thoại khách. */
export function daySchedule(branch: Branch, date: string, now: Date = new Date()): DaySchedule {
  const window = openingWindow(branch.id, date);
  const courts = listCourts(branch.id, date);
  if (!window) return { date, open: null, close: null, times: [], courts: courts.map((c) => ({ ...c, cells: [] })) };

  const step = branch.slot_minutes;
  const times: string[] = [];
  for (let m = timeToMinutes(window.open); m < timeToMinutes(window.close); m += step) times.push(minutesToTime(m));

  const from = zonedToUtc(date, window.open, branch.timezone).toISOString();
  const to = zonedToUtc(date, window.close, branch.timezone).toISOString();
  const taken = db()
    .prepare(
      `SELECT s.court_id, s.slot_start, s.state
       FROM court_slots s JOIN courts c ON c.id = s.court_id
       WHERE c.branch_id = ? AND s.slot_start >= ? AND s.slot_start < ?`,
    )
    .all(branch.id, from, to) as { court_id: string; slot_start: string; state: "HELD" | "SOLD" | "MAINTENANCE" }[];
  const takenMap = new Map(taken.map((t) => [`${t.court_id}|${t.slot_start}`, t.state]));

  const rules = priceRules(branch.id, date);
  const weekday = weekdayOf(date);
  const nowMs = now.getTime();

  return {
    date,
    open: window.open,
    close: window.close,
    times,
    courts: courts.map((c) => ({
      ...c,
      cells: times.map((time) => {
        const startIso = zonedToUtc(date, time, branch.timezone).toISOString();
        const t = takenMap.get(`${c.id}|${startIso}`);
        const state: CellState =
          t === "SOLD" ? "sold" : t === "HELD" ? "held" : t === "MAINTENANCE" ? "maintenance" : "free";
        const base = pricePerHour(rules, c.id, weekday, time);
        const pph = base === null ? null : base + (c.has_camera ? c.camera_fee_per_hour : 0);
        return {
          time,
          state: state === "free" && new Date(startIso).getTime() <= nowMs ? "past" : state,
          price: pph === null ? null : Math.round((pph * step) / 60),
        };
      }),
    })),
  };
}
