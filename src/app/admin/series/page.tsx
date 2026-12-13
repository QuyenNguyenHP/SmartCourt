import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { adminContext, branchesWith, CAN, pickBranch, sp1, vnd } from "@/lib/admin";
import { listCourts, openingWindow } from "@/lib/schedule";
import { listSeries } from "@/lib/series";
import { addDays, formatDateVi, minutesToTime, timeToMinutes, WEEKDAY_SHORT } from "@/lib/time";
import { cancelSeriesAction, seriesAction } from "../actions";
import { ActionForm, MethodSelect } from "../ui";

export const metadata: Metadata = { title: "Lịch cố định" };

const WEEK = [1, 2, 3, 4, 5, 6, 0];

async function Series({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ctx = await adminContext();
  if (branchesWith(ctx, CAN.bookings).length === 0) return <p className="alert warn">Tài khoản của bạn không quản lý lịch đặt sân.</p>;
  const branch = pickBranch(ctx, sp1(sp, "branch"), CAN.bookings);
  const courts = listCourts(branch.id, ctx.today);
  const w = openingWindow(branch.id, ctx.today) ?? { open: "06:00", close: "22:00" };
  const times: string[] = [];
  for (let m = timeToMinutes(w.open); m < timeToMinutes(w.close); m += branch.slot_minutes) times.push(minutesToTime(m));
  const rows = listSeries(branch.id);
  const active = rows.filter((r) => r.status === "ACTIVE");
  const ended = rows.filter((r) => r.status !== "ACTIVE");
  const days = (s: string) => s.split(",").map(Number).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => WEEKDAY_SHORT[d]).join(" · ");

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="tag">Lịch cố định · Chi nhánh {branch.code}</p>
          <h1 className="mt-1 text-2xl font-bold">Khách thuê theo tháng / năm</h1>
        </div>
        {branchesWith(ctx, CAN.bookings).length > 1 && (
          <div className="flex gap-2">
            {branchesWith(ctx, CAN.bookings).map((b) => (
              <Link key={b.id} href={`/admin/series?branch=${b.code}`} className={`btn sm ${b.id === branch.id ? "on" : ""}`}>
                {b.code}
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[380px_1fr]">
        <section className="panel accent self-start">
          <p className="tag">Thêm lịch cố định</p>
          <p className="mt-1 text-xs text-dq-mut">
            Mỗi buổi được ghi như đơn đã xác nhận: sân hiện là đã có khách, khách lẻ không đặt được giờ đó. Được nhập cả các buổi đã qua
            trong kỳ.
          </p>
          <ActionForm action={seriesAction} className="mt-3 grid grid-cols-2 gap-2" keepValues>
            <input type="hidden" name="branchId" value={branch.id} />
            <label className="col-span-2">
              <span className="label">Tên khách / CLB</span>
              <input name="name" required className="field py-1.5 text-sm" />
            </label>
            <label className="col-span-2">
              <span className="label">Điện thoại</span>
              <input name="phone" required inputMode="tel" className="field py-1.5 font-mono text-sm" />
            </label>
            <label className="col-span-2">
              <span className="label">Sân</span>
              <select name="courtId" required className="field py-1.5 text-sm">
                {courts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.name}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="col-span-2">
              <span className="label">Thứ trong tuần</span>
              <div className="flex flex-wrap gap-1.5">
                {WEEK.map((d) => (
                  <label key={d} className="cursor-pointer">
                    <input type="checkbox" name="weekday" value={d} aria-label={WEEKDAY_SHORT[d]} className="peer sr-only" />
                    <span className="btn sm peer-checked:border-dq-cyan peer-checked:bg-dq-cyan/15 peer-checked:text-dq-cyan peer-focus-visible:outline">
                      {WEEKDAY_SHORT[d]}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label>
              <span className="label">Bắt đầu</span>
              <select name="start" required className="field py-1.5 font-mono text-sm" defaultValue="18:00">
                {times.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">Thời lượng</span>
              <select name="duration" required className="field py-1.5 font-mono text-sm" defaultValue={120}>
                {[60, 90, 120, 150, 180, 240].filter((d) => d >= branch.min_booking_minutes).map((d) => (
                  <option key={d} value={d}>
                    {d % 60 ? `${Math.floor(d / 60)}h${d % 60}` : `${d / 60}h`}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">Từ ngày</span>
              <input name="startsOn" type="date" required defaultValue={ctx.today} className="field py-1.5 font-mono text-sm" />
            </label>
            <label>
              <span className="label">Đến ngày</span>
              <input name="endsOn" type="date" required defaultValue={addDays(ctx.today, 30)} className="field py-1.5 font-mono text-sm" />
            </label>
            <label className="col-span-2">
              <span className="label">Giá trọn gói (để trống = tính theo bảng giá)</span>
              <input name="packageAmount" inputMode="numeric" placeholder="vd 3000000" className="field py-1.5 font-mono text-sm" />
            </label>
            <label className="col-span-2">
              <span className="label">Thanh toán</span>
              <MethodSelect optional />
            </label>
            <label className="col-span-2">
              <span className="label">Ghi chú</span>
              <input name="note" className="field py-1.5 text-sm" />
            </label>
            <label className="col-span-2 flex items-center gap-2 text-sm text-dq-mut">
              <input type="checkbox" name="skipConflicts" className="accent-dq-cyan" /> Bỏ qua ngày trùng (tạo các buổi còn lại)
            </label>
            <button name="intent" value="preview" className="btn mt-1">
              Kiểm tra
            </button>
            <button name="intent" value="create" className="btn primary mt-1">
              Tạo lịch
            </button>
          </ActionForm>
        </section>

        <div className="space-y-4">
          <section className="panel">
            <div className="flex items-center justify-between">
              <p className="tag">Đang chạy</p>
              <span className="chip">{active.length}</span>
            </div>
            {active.length === 0 ? (
              <p className="mt-2 text-sm text-dq-mut">Chưa có lịch cố định nào.</p>
            ) : (
              <ul className="mt-2 divide-y divide-dashed divide-dq-line">
                {active.map((r) => (
                  <li key={r.id} className="grid gap-3 py-3 md:grid-cols-[1fr_auto]">
                    <div className="min-w-0 text-sm">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="chip cyan">{r.court_code}</span>
                        <span className="font-mono font-semibold">
                          {days(r.weekdays)} · {r.start_time}–{r.end_time}
                        </span>
                        <span className="font-mono text-xs text-dq-mut">{r.code}</span>
                      </p>
                      <p className="mt-1">
                        {r.customer_name} ·{" "}
                        <a href={`tel:${r.customer_phone}`} className="font-mono">
                          {r.customer_phone}
                        </a>
                      </p>
                      <p className="text-xs text-dq-mut">
                        <span className="font-mono">
                          {formatDateVi(r.starts_on)} → {formatDateVi(r.ends_on)}
                        </span>{" "}
                        · {r.sessions} buổi, còn {r.upcoming} · {r.package_amount !== null ? "trọn gói" : "theo bảng giá"}{" "}
                        <span className="font-mono text-dq-txt">{vnd(r.total)}đ</span> ·{" "}
                        {r.paid >= r.total ? (
                          <span className="text-dq-ok">đã thu đủ</span>
                        ) : (
                          <span className="text-dq-warn">còn thu {vnd(r.total - r.paid)}đ</span>
                        )}
                        {r.note ? ` · ${r.note}` : ""}
                      </p>
                    </div>
                    <details className="md:w-64">
                      <summary className="btn sm danger cursor-pointer list-none">Dừng lịch…</summary>
                      <ActionForm action={cancelSeriesAction} className="mt-2 grid gap-2">
                        <input type="hidden" name="id" value={r.id} />
                        <label>
                          <span className="label">Hủy các buổi từ ngày</span>
                          <input name="fromDate" type="date" required defaultValue={ctx.today} className="field py-1.5 font-mono text-sm" />
                        </label>
                        <input name="reason" required placeholder="Lý do" className="field py-1.5 text-sm" />
                        <button className="btn danger solid sm">Xác nhận dừng</button>
                      </ActionForm>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {ended.length > 0 && (
            <section className="panel">
              <p className="tag mut">Đã dừng</p>
              <ul className="mt-1">
                {ended.map((r) => (
                  <li key={r.id} className="row">
                    <span className="min-w-0 truncate">
                      {r.court_code} · {days(r.weekdays)} {r.start_time}–{r.end_time} · {r.customer_name}
                    </span>
                    <b className="text-dq-mut!">{r.code}</b>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="text-xs text-dq-mut">
            Dừng lịch chỉ hủy các buổi chưa diễn ra; tiền đã thu không tự hoàn. Gia hạn: tạo lịch mới cho kỳ tiếp theo.
          </p>
        </div>
      </div>
    </>
  );
}

export default function SeriesPage(props: PageProps<"/admin/series">) {
  return (
    <Suspense fallback={<p className="py-10 text-center text-xs text-dq-mut">Đang tải …</p>}>
      <Series searchParams={props.searchParams} />
    </Suspense>
  );
}
