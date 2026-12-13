import { monthlyReport, margin, occupancy } from "@/lib/reports";
import { reportFilter } from "@/lib/report-filter";
import { BookingError } from "@/lib/schedule";

const cell = (v: string | number | null) => {
  const s = v === null ? "" : String(v);
  // Chặn công thức khi mở bằng Excel (CSV injection) và thoát dấu nháy.
  const safe = /^[=+\-@\t\r]/.test(s) && typeof v === "string" ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const ratio = (v: number | null) => (v === null ? "N/A" : Math.round(v * 10000) / 100);

export async function GET(request: Request) {
  const sp = Object.fromEntries(new URL(request.url).searchParams);
  let f;
  try {
    f = await reportFilter(sp);
  } catch (e) {
    if (e instanceof BookingError) return new Response(e.message, { status: 403 });
    throw e;
  }
  const rep = monthlyReport(f.filter);
  const head = [
    "thang",
    "chi_nhanh",
    "san",
    "gio_ban_duoc",
    "gio_da_ban",
    "lap_day_pct",
    "so_don",
    "doanh_thu",
    "hoan_tien",
    "doanh_thu_thuan",
    "chi_phi_truc_tiep",
    "chi_phi_chung",
    "loi_nhuan",
    "bien_pct",
  ];
  const rows = rep.courts.map((r) => [
    rep.month,
    r.branchCode,
    r.courtCode,
    r.sellableMin / 60,
    r.soldMin / 60,
    ratio(occupancy(r)),
    r.bookings,
    r.revenue,
    r.refunds,
    r.netRevenue,
    r.directCost,
    r.overhead,
    r.profit,
    ratio(margin(r)),
  ]);
  const c = rep.chain;
  rows.push([
    rep.month,
    "TONG",
    "",
    c.sellableMin / 60,
    c.soldMin / 60,
    ratio(occupancy(c)),
    c.bookings,
    c.revenue,
    c.refunds,
    c.netRevenue,
    c.directCost,
    c.overhead,
    c.profit,
    ratio(margin(c)),
  ]);
  const csv = "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
  const name = `smartcourt-${rep.month}${f.branch ? `-${f.branch.code}` : ""}${f.court ? `-${f.court.code}` : ""}.csv`;
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
}
