/**
 * Báo cáo tháng (SmartCourt_Plan.md, mục 04).
 *
 * - Giờ có thể bán = giờ mở cửa theo lịch từng ngày (từ ngày sân mở thật) trừ phần giao giữa
 *   khoảng đóng / bảo trì với giờ mở; các khoảng đóng trùng nhau được gộp, không trừ hai lần.
 * - Giờ đã bán = các ô của đơn CONFIRMED rơi vào tháng (không tính giữ tạm, đơn hủy).
 * - Doanh thu thuần = giá đã chốt của các ô phục vụ trong tháng, trừ hoàn tiền liên quan.
 * - Tiền thực thu = tiền nhận theo ngày giao dịch trong tháng, trừ tiền hoàn theo ngày hoàn.
 * - Chi phí trực tiếp = khoản chi gắn sân + phí giao dịch của đơn sân đó.
 * - Chi phí chung (chi nhánh hoặc toàn chuỗi) phân bổ theo giờ có thể bán; tổng phân bổ luôn
 *   bằng đúng số đã nhập (làm tròn theo phần dư lớn nhất).
 *
 * Mọi phép tính chạy trên toàn bộ sân của tổ chức để tỉ lệ phân bổ đúng, rồi mới lọc theo quyền.
 */
import { db } from "./db";
import { openingWindow } from "./schedule";
import { addDays, utcToLocal, zonedToUtc } from "./time";
import type { BookingSource, PaymentMethod } from "./booking";
import type { QuoteSlot } from "./schedule";

export type ReportFilter = {
  month: string; // 'YYYY-MM'
  organizationId: string;
  branchIds: string[]; // chi nhánh người xem được phép thấy
  courtId?: string | null;
  source?: BookingSource | null;
  method?: PaymentMethod | null;
};

export type CourtReport = {
  branchId: string;
  branchCode: string;
  courtId: string;
  courtCode: string;
  sellableMin: number;
  soldMin: number;
  checkinMin: number | null; // đo từ M4 (check-in QR)
  noShows: number | null; // đo từ M4
  bookings: number;
  revenue: number;
  refunds: number;
  netRevenue: number;
  directCost: number;
  overhead: number;
  profit: number;
};

export type Totals = Omit<CourtReport, "branchId" | "branchCode" | "courtId" | "courtCode" | "checkinMin" | "noShows"> & {
  cashIn: number;
  cashRefunds: number;
  netCash: number;
  fees: number;
};

export type BranchReport = Totals & {
  branchId: string;
  branchCode: string;
  branchName: string;
  warnings: string[];
  pendingHolds: number;
};

export type MonthlyReport = {
  month: string;
  courts: CourtReport[];
  branches: BranchReport[];
  chain: Totals & { warnings: string[] };
  /** heat[weekday][hour] = { sellable, sold } theo giờ (0 = Chủ nhật). */
  heat: { sellable: number; sold: number }[][];
};

export const occupancy = (r: { soldMin: number; sellableMin: number }) =>
  r.sellableMin > 0 ? r.soldMin / r.sellableMin : null;
export const margin = (r: { profit: number; netRevenue: number }) => (r.netRevenue > 0 ? r.profit / r.netRevenue : null);

// ---------- tiện ích ----------

export function monthDays(month: string): string[] {
  const first = `${month}-01`;
  const days: string[] = [];
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) days.push(d);
  return days;
}

export function nextMonth(month: string): string {
  return addDays(`${month}-28`, 7).slice(0, 7);
}

export function monthRangeUtc(month: string, timeZone: string) {
  return {
    from: zonedToUtc(`${month}-01`, "00:00", timeZone).toISOString(),
    to: zonedToUtc(`${nextMonth(month)}-01`, "00:00", timeZone).toISOString(),
  };
}

type Interval = [number, number];

function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = list.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Interval[] = [];
  for (const [a, b] of sorted) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

function overlapMs(merged: Interval[], a: number, b: number): number {
  let total = 0;
  for (const [x, y] of merged) {
    if (y <= a) continue;
    if (x >= b) break;
    total += Math.min(b, y) - Math.max(a, x);
  }
  return total;
}

/** Chia `amount` theo trọng số, kết quả nguyên và tổng đúng bằng amount. */
export function allocate(amount: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (weights.length === 0) return [];
  const w = sum > 0 ? weights : weights.map(() => 1);
  const total = sum > 0 ? sum : weights.length;
  const raw = w.map((x) => (amount * x) / total);
  const floor = raw.map(Math.floor);
  let rest = amount - floor.reduce((s, x) => s + x, 0);
  const order = raw.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    floor[i] += 1;
    rest -= 1;
  }
  return floor;
}

// ---------- báo cáo ----------

type BranchRow = {
  id: string;
  code: string;
  name: string;
  timezone: string;
  slot_minutes: number;
  opened_on: string;
  closed_on: string | null;
};
type CourtRow = { id: string; branch_id: string; code: string; opened_on: string; closed_on: string | null };

export function monthlyReport(f: ReportFilter): MonthlyReport {
  const conn = db();
  const branches = conn
    .prepare(
      "SELECT id, code, name, timezone, slot_minutes, opened_on, closed_on FROM branches WHERE organization_id = ? ORDER BY code",
    )
    .all(f.organizationId) as BranchRow[];
  const allCourts = conn
    .prepare(
      `SELECT c.id, c.branch_id, c.code, c.opened_on, c.closed_on FROM courts c
       JOIN branches b ON b.id = c.branch_id WHERE b.organization_id = ? ORDER BY b.code, c.sort_order, c.code`,
    )
    .all(f.organizationId) as CourtRow[];

  const days = monthDays(f.month);
  const heat = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ sellable: 0, sold: 0 })));
  const visible = new Set(f.branchIds);
  const inScope = (c: CourtRow) => visible.has(c.branch_id) && (!f.courtId || f.courtId === c.id);

  const reports = new Map<string, CourtReport>();
  const branchCash = new Map<string, { cashIn: number; cashRefunds: number; fees: number; pending: number }>();

  for (const b of branches) {
    const courts = allCourts.filter((c) => c.branch_id === b.id);
    const { from, to } = monthRangeUtc(f.month, b.timezone);
    const step = b.slot_minutes * 60000;

    for (const c of courts) {
      reports.set(c.id, {
        branchId: b.id,
        branchCode: b.code,
        courtId: c.id,
        courtCode: c.code,
        sellableMin: 0,
        soldMin: 0,
        checkinMin: null,
        noShows: null,
        bookings: 0,
        revenue: 0,
        refunds: 0,
        netRevenue: 0,
        directCost: 0,
        overhead: 0,
        profit: 0,
      });
    }

    // --- Giờ có thể bán ---
    const closures = conn
      .prepare("SELECT court_id, starts_at, ends_at FROM closures WHERE branch_id = ? AND starts_at < ? AND ends_at > ?")
      .all(b.id, to, from) as { court_id: string | null; starts_at: string; ends_at: string }[];
    const closedFor = new Map<string, Interval[]>();
    for (const c of courts) {
      closedFor.set(
        c.id,
        mergeIntervals(
          closures
            .filter((x) => x.court_id === null || x.court_id === c.id)
            .map((x) => [Date.parse(x.starts_at), Date.parse(x.ends_at)] as Interval),
        ),
      );
    }

    for (const day of days) {
      if (b.opened_on > day || (b.closed_on && day >= b.closed_on)) continue;
      const w = openingWindow(b.id, day);
      if (!w) continue;
      const ws = zonedToUtc(day, w.open, b.timezone).getTime();
      const we = zonedToUtc(day, w.close, b.timezone).getTime();
      for (const c of courts) {
        if (c.opened_on > day || (c.closed_on && day >= c.closed_on)) continue;
        const merged = closedFor.get(c.id)!;
        const r = reports.get(c.id)!;
        r.sellableMin += (we - ws - overlapMs(merged, ws, we)) / 60000;
        if (inScope(c)) {
          for (let t = ws; t < we; t += step) {
            const free = Math.min(step, we - t) - overlapMs(merged, t, Math.min(t + step, we));
            const lt = utcToLocal(new Date(t), b.timezone);
            heat[lt.weekday][Number(lt.time.slice(0, 2))].sellable += free / 3600000;
          }
        }
      }
    }

    // --- Giờ đã bán và doanh thu (theo ngày phục vụ) ---
    const bookings = conn
      .prepare(
        `SELECT id, court_id, source, price_snapshot FROM bookings
         WHERE branch_id = ? AND status = 'CONFIRMED' AND starts_at < ? AND ends_at > ?`,
      )
      .all(b.id, to, from) as { id: string; court_id: string; source: BookingSource; price_snapshot: string }[];
    const methodsOf = new Map<string, Set<string>>();
    if (f.method) {
      for (const p of conn
        .prepare("SELECT booking_id, method FROM payments WHERE branch_id = ?")
        .all(b.id) as { booking_id: string; method: string }[]) {
        if (!methodsOf.has(p.booking_id)) methodsOf.set(p.booking_id, new Set());
        methodsOf.get(p.booking_id)!.add(p.method);
      }
    }
    for (const bk of bookings) {
      if (f.source && bk.source !== f.source) continue;
      if (f.method && !methodsOf.get(bk.id)?.has(f.method)) continue;
      const r = reports.get(bk.court_id);
      if (!r) continue;
      const slots = (JSON.parse(bk.price_snapshot) as { slots: QuoteSlot[] }).slots;
      let counted = false;
      for (const s of slots) {
        if (s.slot_start < from || s.slot_start >= to) continue;
        counted = true;
        r.soldMin += b.slot_minutes;
        r.revenue += s.price;
        if (inScope(allCourts.find((c) => c.id === bk.court_id)!)) {
          const lt = utcToLocal(s.slot_start, b.timezone);
          heat[lt.weekday][Number(lt.time.slice(0, 2))].sold += b.slot_minutes / 60;
        }
      }
      if (counted && slots[0] && slots[0].slot_start >= from) r.bookings += 1;
    }

    // Hoàn tiền trừ vào doanh thu của tháng phục vụ; phí giao dịch là chi phí trực tiếp của sân.
    const linked = conn
      .prepare(
        `SELECT bk.court_id, bk.starts_at,
                -- Đơn đã hủy không có doanh thu nên khoản hoàn của nó không trừ vào doanh thu.
                CASE WHEN bk.status = 'CONFIRMED'
                     THEN (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r WHERE r.booking_id = bk.id) ELSE 0 END AS refunded,
                (SELECT COALESCE(SUM(p.fee), 0) FROM payments p WHERE p.booking_id = bk.id) AS fees
         FROM bookings bk WHERE bk.branch_id = ? AND bk.starts_at >= ? AND bk.starts_at < ?`,
      )
      .all(b.id, from, to) as { court_id: string; refunded: number; fees: number }[];
    for (const l of linked) {
      const r = reports.get(l.court_id);
      if (!r) continue;
      r.refunds += l.refunded;
      r.directCost += l.fees;
    }

    // --- Dòng tiền theo ngày giao dịch ---
    const methodSql = f.method ? "AND method = ?" : "";
    const methodArgs = f.method ? [f.method] : [];
    const cash = conn
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS paid, COALESCE(SUM(fee), 0) AS fees FROM payments
         WHERE branch_id = ? AND paid_at >= ? AND paid_at < ? ${methodSql}`,
      )
      .get(b.id, from, to, ...methodArgs) as { paid: number; fees: number };
    const refunded = conn
      .prepare(
        `SELECT COALESCE(SUM(r.amount), 0) AS n FROM refunds r JOIN payments p ON p.id = r.payment_id
         WHERE r.branch_id = ? AND r.refunded_at >= ? AND r.refunded_at < ? ${f.method ? "AND p.method = ?" : ""}`,
      )
      .get(b.id, from, to, ...methodArgs) as { n: number };
    const pending = conn
      .prepare("SELECT COUNT(*) AS n FROM bookings WHERE branch_id = ? AND status = 'HELD' AND starts_at >= ? AND starts_at < ?")
      .get(b.id, from, to) as { n: number };
    branchCash.set(b.id, { cashIn: cash.paid, cashRefunds: refunded.n, fees: cash.fees, pending: pending.n });
  }

  // --- Chi phí ---
  const expenses = conn
    .prepare(
      "SELECT branch_id, court_id, amount FROM expenses WHERE organization_id = ? AND period = ? AND deleted_at IS NULL",
    )
    .all(f.organizationId, f.month) as { branch_id: string | null; court_id: string | null; amount: number }[];
  const hasOverhead = new Set<string>();
  let chainOverhead = 0;
  for (const e of expenses) {
    if (e.court_id) {
      const r = reports.get(e.court_id);
      if (r) r.directCost += e.amount;
    } else if (e.branch_id) {
      hasOverhead.add(e.branch_id);
      const courts = allCourts.filter((c) => c.branch_id === e.branch_id).map((c) => reports.get(c.id)!);
      allocate(e.amount, courts.map((r) => r.sellableMin)).forEach((v, i) => (courts[i].overhead += v));
    } else {
      chainOverhead += e.amount;
    }
  }
  if (chainOverhead > 0) {
    const all = allCourts.map((c) => reports.get(c.id)!);
    allocate(chainOverhead, all.map((r) => r.sellableMin)).forEach((v, i) => (all[i].overhead += v));
  }

  for (const r of reports.values()) {
    r.netRevenue = r.revenue - r.refunds;
    r.profit = r.netRevenue - r.directCost - r.overhead;
  }

  // --- Lọc theo quyền và gộp ---
  const courts = allCourts.filter(inScope).map((c) => reports.get(c.id)!);
  const zero = (): Totals => ({
    sellableMin: 0,
    soldMin: 0,
    bookings: 0,
    revenue: 0,
    refunds: 0,
    netRevenue: 0,
    directCost: 0,
    overhead: 0,
    profit: 0,
    cashIn: 0,
    cashRefunds: 0,
    netCash: 0,
    fees: 0,
  });
  const add = (t: Totals, r: CourtReport) => {
    t.sellableMin += r.sellableMin;
    t.soldMin += r.soldMin;
    t.bookings += r.bookings;
    t.revenue += r.revenue;
    t.refunds += r.refunds;
    t.netRevenue += r.netRevenue;
    t.directCost += r.directCost;
    t.overhead += r.overhead;
    t.profit += r.profit;
  };

  const branchReports: BranchReport[] = branches
    .filter((b) => visible.has(b.id))
    .map((b) => {
      const t = zero();
      for (const r of courts.filter((x) => x.branchId === b.id)) add(t, r);
      const cash = branchCash.get(b.id)!;
      if (!f.courtId) {
        t.cashIn = cash.cashIn;
        t.cashRefunds = cash.cashRefunds;
        t.netCash = cash.cashIn - cash.cashRefunds;
        t.fees = cash.fees;
      }
      const warnings: string[] = [];
      if (!hasOverhead.has(b.id) && chainOverhead === 0) warnings.push("Chưa đủ chi phí: chưa nhập chi phí chung tháng này");
      if (cash.pending > 0) warnings.push(`Còn ${cash.pending} đơn đang giữ chưa xác nhận`);
      return { ...t, branchId: b.id, branchCode: b.code, branchName: b.name, warnings, pendingHolds: cash.pending };
    })
    .filter((b) => !f.courtId || courts.some((c) => c.branchId === b.branchId));

  const chain = zero();
  for (const b of branchReports) {
    for (const k of Object.keys(chain) as (keyof Totals)[]) chain[k] += b[k];
  }
  const chainWarnings = branchReports.flatMap((b) => b.warnings.map((w) => `${b.branchCode}: ${w}`));

  return { month: f.month, courts, branches: branchReports, chain: { ...chain, warnings: chainWarnings }, heat };
}
