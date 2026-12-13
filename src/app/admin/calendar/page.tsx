import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { adminContext, isMonth, pct, pickBranch, sp1 } from "@/lib/admin";
import { db } from "@/lib/db";
import { daySchedule } from "@/lib/schedule";
import { addDays, weekdayOf } from "@/lib/time";
import { monthDays, monthRangeUtc, nextMonth } from "@/lib/reports";

export const metadata: Metadata = { title: "Lịch tháng" };

const HEAD = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

async function Calendar({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ctx = await adminContext();
  const branch = pickBranch(ctx, sp1(sp, "branch"));
  const month = isMonth(sp1(sp, "month")) ? sp1(sp, "month") : ctx.today.slice(0, 7);
  const prevMonth = addDays(`${month}-01`, -1).slice(0, 7);
  const days = monthDays(month);
  const { from, to } = monthRangeUtc(month, branch.timezone);

  const bookingCount = new Map(
    (
      db()
        .prepare(
          `SELECT date(starts_at, '+7 hours') AS d, COUNT(*) AS n FROM bookings
           WHERE branch_id = ? AND status IN ('HELD', 'CONFIRMED') AND starts_at >= ? AND starts_at < ? GROUP BY d`,
        )
        .all(branch.id, from, to) as { d: string; n: number }[]
    ).map((r) => [r.d, r.n]),
  );

  const stats = days.map((d) => {
    const s = daySchedule(branch, d);
    let open = 0;
    let sold = 0;
    let held = 0;
    let maint = 0;
    for (const c of s.courts)
      for (const cell of c.cells) {
        if (cell.state === "maintenance") maint++;
        else open++;
        if (cell.state === "sold") sold++;
        if (cell.state === "held") held++;
      }
    return { date: d, closed: !s.open, open, sold, held, maint, occ: open ? sold / open : null, bookings: bookingCount.get(d) ?? 0 };
  });
  const totalOpen = stats.reduce((s, x) => s + x.open, 0);
  const totalSold = stats.reduce((s, x) => s + x.sold, 0);
  const step = branch.slot_minutes / 60;
  const lead = (weekdayOf(days[0]) + 6) % 7; // số ô trống trước ngày 1 (tuần bắt đầu thứ 2)
  const q = (m: string) => `/admin/calendar?branch=${branch.code}&month=${m}`;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="tag">Lịch tháng · Chi nhánh {branch.code}</p>
          <h1 className="mt-1 text-2xl font-bold">
            Tháng <span className="font-mono">{month.slice(5)}/{month.slice(0, 4)}</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ctx.branches.length > 1 &&
            ctx.branches.map((b) => (
              <Link key={b.id} href={`/admin/calendar?branch=${b.code}&month=${month}`} className={`btn sm ${b.id === branch.id ? "on" : ""}`}>
                {b.code}
              </Link>
            ))}
          <span className="mx-1 h-5 w-px bg-dq-line" />
          <Link href={q(prevMonth)} className="btn sm">
            ←
          </Link>
          <Link href={q(ctx.today.slice(0, 7))} className={`btn sm ${month === ctx.today.slice(0, 7) ? "on" : ""}`}>
            Tháng này
          </Link>
          <Link href={q(nextMonth(month))} className="btn sm">
            →
          </Link>
        </div>
      </div>

      <section className="mt-4 grid grid-cols-3 gap-3">
        <div className="panel">
          <p className="tag">Lấp đầy tháng</p>
          <p className="big">{pct(totalOpen ? totalSold / totalOpen : null)}</p>
        </div>
        <div className="panel">
          <p className="tag">Giờ đã bán</p>
          <p className="big">
            {(totalSold * step).toLocaleString("vi-VN")}
            <small>h</small>
          </p>
        </div>
        <div className="panel">
          <p className="tag">Giờ còn trống</p>
          <p className="big">
            {((totalOpen - totalSold) * step).toLocaleString("vi-VN")}
            <small>h</small>
          </p>
        </div>
      </section>

      <section className="panel mt-4">
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {HEAD.map((h) => (
            <p key={h} className="tag mut text-center">
              {h}
            </p>
          ))}
          {Array.from({ length: lead }).map((_, i) => (
            <div key={`e${i}`} />
          ))}
          {stats.map((s) => {
            const isToday = s.date === ctx.today;
            const occ = s.occ ?? 0;
            return (
              <Link
                key={s.date}
                href={`/admin/day?branch=${branch.code}&date=${s.date}`}
                className={`group flex min-h-20 flex-col justify-between rounded-xl border p-1.5 transition hover:border-dq-cyan/60 sm:min-h-24 sm:p-2.5 ${
                  isToday ? "border-dq-cyan/70 shadow-[0_0_16px_rgba(79,195,247,0.2)]" : "border-dq-line bg-dq-bg/30"
                } ${s.closed ? "opacity-40" : ""}`}
              >
                <div className="flex items-start justify-between">
                  <span className={`font-mono text-sm font-semibold ${isToday ? "text-dq-cyan" : ""}`}>{Number(s.date.slice(8))}</span>
                  {s.held > 0 && <span className="dot warn" title="Có đơn đang giữ" />}
                </div>
                {s.closed ? (
                  <span className="text-[10px] text-dq-mut">Nghỉ</span>
                ) : (
                  <div>
                    <p className="hidden font-mono text-[11px] text-dq-mut sm:block">
                      {s.bookings} đơn · {(s.sold * step).toLocaleString("vi-VN")}h
                    </p>
                    <div className="mt-1 flex items-center gap-1.5">
                      <div className="bar thin flex-1">
                        <i style={{ width: `${occ * 100}%` }} />
                      </div>
                      <span className="font-mono text-[10px] text-dq-txt">{Math.round(occ * 100)}%</span>
                    </div>
                    {s.maint > 0 && <p className="mt-0.5 text-[10px] text-dq-bad">Bảo trì</p>}
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      </section>
    </>
  );
}

export default function CalendarPage(props: PageProps<"/admin/calendar">) {
  return (
    <Suspense fallback={<p className="py-10 text-center text-xs text-dq-mut">Đang tải …</p>}>
      <Calendar searchParams={props.searchParams} />
    </Suspense>
  );
}
