import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { adminContext, CAN, pickBranch, sp1, vnd } from "@/lib/admin";
import { expireHolds, listBookings } from "@/lib/booking";
import { newId } from "@/lib/crypto";
import { db } from "@/lib/db";
import { daySchedule } from "@/lib/schedule";
import { addDays, formatDateVi, isValidDate, utcToLocal, WEEKDAY_LABEL, weekdayOf, zonedToUtc } from "@/lib/time";
import { closureAction, counterBookingAction, endClosureAction } from "../actions";
import { ActionForm, AutoRefresh, MethodSelect } from "../ui";

export const metadata: Metadata = { title: "Lịch ngày" };

async function Day({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ctx = await adminContext();
  expireHolds();
  const branch = pickBranch(ctx, sp1(sp, "branch"));
  const role = ctx.branches.find((b) => b.id === branch.id)!.role;
  const date = isValidDate(sp1(sp, "date")) ? sp1(sp, "date") : ctx.today;
  const schedule = daySchedule(branch, date);
  const from = zonedToUtc(date, "00:00", branch.timezone).toISOString();
  const to = zonedToUtc(addDays(date, 1), "00:00", branch.timezone).toISOString();
  const bookings = listBookings([branch.id], from, to);
  const closures = db()
    .prepare(
      `SELECT cl.id, cl.court_id, c.code AS court_code, cl.starts_at, cl.ends_at, cl.reason
       FROM closures cl LEFT JOIN courts c ON c.id = cl.court_id
       WHERE cl.branch_id = ? AND cl.starts_at < ? AND cl.ends_at > ? ORDER BY cl.starts_at`,
    )
    .all(branch.id, to, from) as { id: string; court_id: string | null; court_code: string | null; starts_at: string; ends_at: string; reason: string }[];

  // Ô nào thuộc đơn nào (để hiện tên khách cho nhân viên).
  const cellInfo = new Map<string, { label: string; sub?: string; first: boolean; status: string }>();
  for (const b of bookings) {
    const startLocal = utcToLocal(b.starts_at, branch.timezone).time;
    for (const s of b.snapshot.slots) {
      cellInfo.set(`${b.court_code}|${s.local}`, {
        label: `${b.series_id ? "↻ " : ""}${b.customer_name ?? ""}`,
        sub: b.code,
        first: s.local === startLocal,
        status: b.status,
      });
    }
  }

  const canBook = CAN.bookings.includes(role);
  const canMaint = CAN.maintenance.includes(role);
  const q = (d: string) => `/admin/day?branch=${branch.code}&date=${d}`;
  const durations = [60, 90, 120, 150, 180];

  return (
    <>
      <AutoRefresh seconds={20} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="tag">Lịch ngày · Chi nhánh {branch.code}</p>
          <h1 className="mt-1 text-2xl font-bold">
            {WEEKDAY_LABEL[weekdayOf(date)]}, <span className="font-mono">{formatDateVi(date)}</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ctx.branches.length > 1 &&
            ctx.branches.map((b) => (
              <Link key={b.id} href={`/admin/day?branch=${b.code}&date=${date}`} className={`btn sm ${b.id === branch.id ? "on" : ""}`}>
                {b.code}
              </Link>
            ))}
          <span className="mx-1 h-5 w-px bg-dq-line" />
          <Link href={q(addDays(date, -1))} className="btn sm" aria-label="Ngày trước">
            ←
          </Link>
          <Link href={q(ctx.today)} className={`btn sm ${date === ctx.today ? "on" : ""}`}>
            Hôm nay
          </Link>
          <Link href={q(addDays(date, 1))} className="btn sm" aria-label="Ngày sau">
            →
          </Link>
          <Link href={`/admin/calendar?branch=${branch.code}&month=${date.slice(0, 7)}`} className="btn sm">
            Tháng
          </Link>
        </div>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_360px]">
        {/* Lưới sân */}
        <section className="panel overflow-hidden">
          {!schedule.open ? (
            <p className="alert warn">Chi nhánh nghỉ ngày này.</p>
          ) : (
            <div className="max-h-[70vh] overflow-auto">
              <table className="w-full border-separate border-spacing-1 text-xs">
                <thead className="sticky top-0 z-10 bg-[#0c1626]">
                  <tr>
                    <th className="w-14 text-left font-mono font-normal text-dq-mut">GIỜ</th>
                    {schedule.courts.map((c) => (
                      <th key={c.id} className="min-w-24 py-1 font-mono font-semibold text-dq-cyan">
                        {c.code}
                        {c.has_camera ? <span title="Sân có camera"> 🎥</span> : null}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {schedule.times.map((t, i) => (
                    <tr key={t}>
                      <td className="font-mono text-dq-mut">{t}</td>
                      {schedule.courts.map((c) => {
                        const cell = c.cells[i];
                        const info = cellInfo.get(`${c.code}|${t}`);
                        const cls =
                          cell.state === "sold"
                            ? "border-dq-cyan/40 bg-dq-cyan/10 text-dq-txt"
                            : cell.state === "held"
                              ? "border-dq-warn/40 bg-dq-warn/10 text-dq-warn"
                              : cell.state === "maintenance"
                                ? "border-dq-bad/40 bg-dq-bad/10 text-dq-bad"
                                : cell.state === "past"
                                  ? "border-dq-line/30 text-dq-mut/30"
                                  : "border-dq-line/60 text-dq-mut/60";
                        return (
                          <td key={c.id} className="p-0">
                            <div className={`h-8 truncate rounded-md border px-1.5 py-1 ${cls}`} title={info?.label}>
                              {info ? (
                                info.first ? (
                                  <span className="font-semibold">{info.label}</span>
                                ) : (
                                  <span className="opacity-50">│</span>
                                )
                              ) : cell.state === "maintenance" ? (
                                "Bảo trì"
                              ) : cell.state === "free" ? (
                                <span className="font-mono">{cell.price ? vnd(cell.price / 1000) + "k" : ""}</span>
                              ) : (
                                ""
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="space-y-4">
          {canBook && schedule.open && (
            <section className="panel accent scroll-mt-24" id="quay">
              <p className="tag">Tạo đơn tại quầy</p>
              <p className="mt-1 text-xs text-dq-mut">Đơn được xác nhận ngay và ghi nhận tiền đã thu.</p>
              <ActionForm action={counterBookingAction} className="mt-3 grid grid-cols-2 gap-2" resetOnOk>
                <input type="hidden" name="branchId" value={branch.id} />
                <input type="hidden" name="date" value={date} />
                <input type="hidden" name="requestId" value={newId(16)} />
                <label className="col-span-2">
                  <span className="label">Sân</span>
                  <select name="courtId" required className="field py-1.5 text-sm">
                    {schedule.courts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} · {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="label">Bắt đầu</span>
                  <select name="start" required className="field py-1.5 font-mono text-sm">
                    {schedule.times.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="label">Thời lượng</span>
                  <select name="duration" required className="field py-1.5 font-mono text-sm" defaultValue={branch.min_booking_minutes}>
                    {durations
                      .filter((d) => d >= branch.min_booking_minutes)
                      .map((d) => (
                        <option key={d} value={d}>
                          {d % 60 ? `${Math.floor(d / 60)}h${d % 60}` : `${d / 60}h`}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="col-span-2">
                  <span className="label">Tên khách</span>
                  <input name="name" required className="field py-1.5 text-sm" />
                </label>
                <label>
                  <span className="label">Điện thoại</span>
                  <input name="phone" required inputMode="tel" className="field py-1.5 font-mono text-sm" />
                </label>
                <label>
                  <span className="label">Thanh toán</span>
                  <MethodSelect />
                </label>
                <button className="btn primary col-span-2 mt-1">Tạo đơn và xác nhận</button>
              </ActionForm>
            </section>
          )}

          {canMaint && schedule.open && (
            <section className="panel scroll-mt-24" id="bao-tri">
              <p className="tag text-dq-bad">Khóa sân bảo trì</p>
              <ActionForm action={closureAction} className="mt-3 grid grid-cols-2 gap-2" resetOnOk>
                <input type="hidden" name="branchId" value={branch.id} />
                <input type="hidden" name="date" value={date} />
                <label className="col-span-2">
                  <span className="label">Sân</span>
                  <select name="courtId" className="field py-1.5 text-sm">
                    {schedule.courts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code}
                      </option>
                    ))}
                    <option value="">Tất cả sân của chi nhánh</option>
                  </select>
                </label>
                <label>
                  <span className="label">Từ</span>
                  <select name="start" className="field py-1.5 font-mono text-sm">
                    {schedule.times.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="label">Đến</span>
                  <select name="end" className="field py-1.5 font-mono text-sm" defaultValue={schedule.close ?? undefined}>
                    {schedule.times.slice(1).concat(schedule.close ? [schedule.close] : []).map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label className="col-span-2">
                  <span className="label">Lý do</span>
                  <input name="reason" required placeholder="Thay lưới, sơn sân, sự cố điện…" className="field py-1.5 text-sm" />
                </label>
                <button className="btn danger col-span-2 mt-1">Khóa sân</button>
              </ActionForm>

              {closures.length > 0 && (
                <div className="mt-4">
                  <p className="tag mut">Đang khóa trong ngày</p>
                  <ul className="mt-1">
                    {closures.map((c) => (
                      <li key={c.id} className="row items-center">
                        <span className="min-w-0">
                          <span className="font-mono text-dq-txt">
                            {c.court_code ?? "Tất cả"} · {utcToLocal(c.starts_at, branch.timezone).time}–
                            {utcToLocal(c.ends_at, branch.timezone).time}
                          </span>
                          <span className="block truncate">{c.reason}</span>
                        </span>
                        {c.ends_at > new Date().toISOString() && (
                          <ActionForm action={endClosureAction}>
                            <input type="hidden" name="id" value={c.id} />
                            <button className="btn sm">Mở khóa</button>
                          </ActionForm>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          <section className="panel">
            <p className="tag">Chú thích</p>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
              <span className="chip cyan">Đã xác nhận</span>
              <span className="chip cyan">↻ Lịch cố định</span>
              <span className="chip warn">Đang giữ</span>
              <span className="chip bad">Bảo trì</span>
              <span className="chip">Trống · giá/ô</span>
            </div>
          </section>
        </aside>
      </div>
    </>
  );
}

export default function DayPage(props: PageProps<"/admin/day">) {
  return (
    <Suspense fallback={<p className="py-10 text-center text-xs text-dq-mut">Đang tải …</p>}>
      <Day searchParams={props.searchParams} />
    </Suspense>
  );
}
