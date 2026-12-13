import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { hours, pct, vnd } from "@/lib/admin";
import { PAYMENT_LABEL } from "@/lib/booking";
import { db } from "@/lib/db";
import { CATEGORY_LABEL, listExpenses } from "@/lib/expenses";
import { margin, monthlyReport, monthRangeUtc, nextMonth, occupancy, type Totals } from "@/lib/reports";
import { queryString, reportFilter, SOURCE_LABEL } from "@/lib/report-filter";
import { BookingError } from "@/lib/schedule";
import { addDays, formatDateVi, utcToLocal, WEEKDAY_SHORT } from "@/lib/time";
import { FilterSelect } from "../ui";

export const metadata: Metadata = { title: "Báo cáo" };

const WEEK = [1, 2, 3, 4, 5, 6, 0];

function Kpi({ label, value, unit, sub, tone }: { label: string; value: string; unit?: string; sub?: string; tone?: "ok" | "bad" }) {
  return (
    <div className="panel">
      <p className="tag">{label}</p>
      <p className={`big max-sm:text-2xl ${tone === "bad" ? "text-dq-bad" : tone === "ok" ? "text-dq-ok" : ""}`}>
        {value}
        {unit && <small>{unit}</small>}
      </p>
      {sub && <p className="mt-1 text-xs text-dq-mut">{sub}</p>}
    </div>
  );
}

function Cells({ r }: { r: Pick<Totals, "sellableMin" | "soldMin" | "netRevenue" | "directCost" | "overhead" | "profit"> }) {
  const o = occupancy(r);
  return (
    <>
      <td className="v">{hours(r.sellableMin)}</td>
      <td className="v">{hours(r.soldMin)}</td>
      <td className="v">
        <span className="inline-flex items-center gap-2">
          <span className="bar thin hidden w-14 sm:block">
            <i style={{ width: `${(o ?? 0) * 100}%` }} />
          </span>
          {pct(o)}
        </span>
      </td>
      <td className="v">{vnd(r.netRevenue)}</td>
      <td className="v">{vnd(r.directCost)}</td>
      <td className="v">{vnd(r.overhead)}</td>
      <td className={`v ${r.profit < 0 ? "text-dq-bad!" : ""}`}>{vnd(r.profit)}</td>
      <td className="v">{pct(margin(r))}</td>
    </>
  );
}

const HEAD = ["Giờ bán được", "Giờ đã bán", "Lấp đầy", "Doanh thu", "CP trực tiếp", "CP chung", "Lợi nhuận", "Biên"];

async function Reports({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  let f;
  try {
    f = await reportFilter(await searchParams);
  } catch (e) {
    if (e instanceof BookingError) return <p className="alert warn">{e.message}</p>;
    throw e;
  }
  const { allowed, branch, court, filter, params, ctx } = f;
  const rep = monthlyReport(filter);
  const c = rep.chain;
  const prevMonth = addDays(`${filter.month}-01`, -1).slice(0, 7);
  const href = (patch: Record<string, string>) => `/admin/reports${queryString(params, patch)}`;

  const courts = db()
    .prepare(
      `SELECT c.id, c.code, b.code AS branch_code FROM courts c JOIN branches b ON b.id = c.branch_id
       WHERE c.branch_id IN (${filter.branchIds.map(() => "?").join(",")}) ORDER BY b.code, c.sort_order, c.code`,
    )
    .all(...filter.branchIds) as { id: string; code: string; branch_code: string }[];

  // Thang nhiệt: chỉ các giờ có mở cửa.
  const hoursOpen = Array.from({ length: 24 }, (_, h) => h).filter((h) => rep.heat.some((d) => d[h].sellable > 0));
  const maxRate = Math.max(0.0001, ...rep.heat.flat().map((x) => (x.sellable ? x.sold / x.sellable : 0)));

  // Chi tiết khi chọn một sân: đơn và khoản chi.
  let drill: { id: string; code: string; starts_at: string; ends_at: string; total_amount: number; source: string; customer_name: string; tz: string }[] = [];
  if (court) {
    const tz = "Asia/Ho_Chi_Minh";
    const { from, to } = monthRangeUtc(filter.month, tz);
    drill = (
      db()
        .prepare(
          `SELECT b.id, b.code, b.starts_at, b.ends_at, b.total_amount, b.source, cu.name AS customer_name
           FROM bookings b JOIN customers cu ON cu.id = b.customer_id
           WHERE b.court_id = ? AND b.status = 'CONFIRMED' AND b.starts_at >= ? AND b.starts_at < ? ORDER BY b.starts_at`,
        )
        .all(court.id, from, to) as typeof drill
    ).map((d) => ({ ...d, tz }));
  }
  const expenses = listExpenses(ctx.organizationId, filter.month, filter.branchIds, ctx.isOwner && !branch).filter(
    (e) => !court || e.court_id === court.id,
  );

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="tag">
            Báo cáo · {branch ? `Chi nhánh ${branch.code}` : allowed.length > 1 ? "Toàn chuỗi" : `Chi nhánh ${allowed[0].code}`}
            {court && ` · Sân ${court.code}`}
          </p>
          <h1 className="mt-1 text-2xl font-bold">
            Tháng <span className="font-mono">{filter.month.slice(5)}/{filter.month.slice(0, 4)}</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={href({ month: prevMonth })} className="btn sm">
            ←
          </Link>
          <Link href={href({ month: ctx.today.slice(0, 7) })} className={`btn sm ${filter.month === ctx.today.slice(0, 7) ? "on" : ""}`}>
            Tháng này
          </Link>
          <Link href={href({ month: nextMonth(filter.month) })} className="btn sm">
            →
          </Link>
          <a href={`/admin/reports/export${queryString(params)}`} className="btn sm primary">
            ↓ CSV
          </a>
        </div>
      </div>

      {/* Bộ lọc */}
      <section className="panel mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <FilterSelect
          label="Chi nhánh"
          name="branch"
          value={params.branch}
          base="/admin/reports"
          params={{ ...params, court: "" }}
          options={[...(allowed.length > 1 ? [["", "Tất cả"] as [string, string]] : []), ...allowed.map((b) => [b.code, `${b.code} · ${b.name}`] as [string, string])]}
        />
        <FilterSelect
          label="Sân"
          name="court"
          value={params.court}
          base="/admin/reports"
          params={params}
          options={[["", "Tất cả sân"], ...courts.map((x) => [x.id, `${x.branch_code} · ${x.code}`] as [string, string])]}
        />
        <FilterSelect
          label="Kênh"
          name="source"
          value={params.source}
          base="/admin/reports"
          params={params}
          options={[["", "Mọi kênh"], ...Object.entries(SOURCE_LABEL)]}
        />
        <FilterSelect
          label="Thanh toán"
          name="method"
          value={params.method}
          base="/admin/reports"
          params={params}
          options={[["", "Mọi hình thức"], ...Object.entries(PAYMENT_LABEL)]}
        />
      </section>

      {c.warnings.length > 0 && (
        <div className="mt-4 space-y-2">
          {c.warnings.map((w) => (
            <p key={w} className="alert warn">
              ⚠ {w}
            </p>
          ))}
        </div>
      )}

      {/* KPI */}
      <section className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Doanh thu thuần" value={vnd(c.netRevenue)} unit="đ" sub={`${c.bookings} đơn · hoàn ${vnd(c.refunds)}đ`} />
        <Kpi
          label="Lợi nhuận"
          value={vnd(c.profit)}
          unit="đ"
          tone={c.profit < 0 ? "bad" : undefined}
          sub={`Biên ${pct(margin(c))} · chi phí ${vnd(c.directCost + c.overhead)}đ`}
        />
        <div className="panel">
          <p className="tag">Lấp đầy</p>
          <p className="big">{pct(occupancy(c))}</p>
          <div className="bar mt-2">
            <i style={{ width: `${(occupancy(c) ?? 0) * 100}%` }} />
          </div>
          <p className="mt-1 text-xs text-dq-mut">
            <span className="font-mono">{hours(c.soldMin)}</span> / <span className="font-mono">{hours(c.sellableMin)}</span> giờ
          </p>
        </div>
        <Kpi
          label="Tiền thực thu"
          value={vnd(c.netCash)}
          unit="đ"
          sub={court ? "Chỉ tính theo chi nhánh" : `Thu ${vnd(c.cashIn)} · hoàn ${vnd(c.cashRefunds)} · phí ${vnd(c.fees)}`}
        />
      </section>

      {/* Theo chi nhánh */}
      {rep.branches.length > 1 && (
        <section className="panel mt-4">
          <p className="tag">Theo chi nhánh</p>
          <div className="mt-2 overflow-x-auto">
            <table className="dq-table min-w-[52rem]">
              <thead>
                <tr>
                  <th>Chi nhánh</th>
                  {HEAD.map((h) => (
                    <th key={h} className="r">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rep.branches.map((b) => (
                  <tr key={b.branchId}>
                    <td className="t">
                      <Link href={href({ branch: b.branchCode, court: "" })} className="font-semibold hover:text-dq-cyan">
                        {b.branchCode}
                      </Link>{" "}
                      {b.warnings.length > 0 && <span className="dot warn ml-1" title={b.warnings.join("\n")} />}
                    </td>
                    <Cells r={b} />
                  </tr>
                ))}
                <tr className="total">
                  <td>Tổng</td>
                  <Cells r={c} />
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Theo sân */}
      <section className="panel mt-4">
        <p className="tag">Theo sân · bấm để xem chi tiết</p>
        <div className="mt-2 overflow-x-auto">
          <table className="dq-table min-w-[52rem]">
            <thead>
              <tr>
                <th>Sân</th>
                {HEAD.map((h) => (
                  <th key={h} className="r">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rep.courts.map((r) => (
                <tr key={r.courtId} className={court?.id === r.courtId ? "bg-dq-cyan/5" : ""}>
                  <td className="t">
                    <Link href={href({ court: court?.id === r.courtId ? "" : r.courtId })} className="font-mono font-semibold hover:text-dq-cyan">
                      {r.branchCode} · {r.courtCode}
                    </Link>
                  </td>
                  <Cells r={r} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-dq-mut">
          Giờ check-in và khách không đến: đo từ M4 (check-in QR). Chi phí chung phân bổ theo giờ bán được của từng sân.
        </p>
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {/* Heatmap */}
        <section className="panel">
          <p className="tag">Lấp đầy theo thứ × giờ</p>
          {hoursOpen.length === 0 ? (
            <p className="mt-2 text-sm text-dq-mut">Không có giờ mở cửa trong tháng.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="border-separate border-spacing-[3px] text-[10px]">
                <thead>
                  <tr>
                    <th />
                    {hoursOpen.map((h) => (
                      <th key={h} className="w-6 font-mono font-normal text-dq-mut">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {WEEK.map((wd) => (
                    <tr key={wd}>
                      <td className="pr-1 text-dq-mut">{WEEKDAY_SHORT[wd]}</td>
                      {hoursOpen.map((h) => {
                        const x = rep.heat[wd][h];
                        const rate = x.sellable ? x.sold / x.sellable : 0;
                        return (
                          <td
                            key={h}
                            title={`${WEEKDAY_SHORT[wd]} ${h}h: ${Math.round(rate * 100)}%`}
                            className="h-6 w-6 rounded-[4px] border border-dq-line/60"
                            style={{ background: rate ? `rgba(79,195,247,${0.12 + 0.78 * (rate / maxRate)})` : "transparent" }}
                          />
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-dq-mut">Đậm = kín sân. Dùng để chỉnh giá giờ thấp điểm.</p>
            </div>
          )}
        </section>

        {/* Chi phí */}
        <section className="panel">
          <div className="flex items-center justify-between">
            <p className="tag">Khoản chi trong kỳ</p>
            <Link href={`/admin/expenses?month=${filter.month}`} className="btn sm">
              Ghi chi phí →
            </Link>
          </div>
          {expenses.length === 0 ? (
            <p className="mt-2 text-sm text-dq-mut">Chưa có khoản chi nào.</p>
          ) : (
            <ul className="mt-2">
              {expenses.slice(0, 12).map((e) => (
                <li key={e.id} className="row">
                  <span className="min-w-0 truncate">
                    {CATEGORY_LABEL[e.category]} · {e.court_code ? `sân ${e.court_code}` : e.branch_code ? `chung ${e.branch_code}` : "toàn chuỗi"}
                    {e.is_estimate ? <span className="chip warn ml-2">ước tính</span> : null}
                  </span>
                  <b>
                    {vnd(e.amount)}
                    <small>đ</small>
                  </b>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {court && (
        <section className="panel accent mt-4">
          <p className="tag">Đơn đã xác nhận · sân {court.code}</p>
          {drill.length === 0 ? (
            <p className="mt-2 text-sm text-dq-mut">Không có đơn trong tháng.</p>
          ) : (
            <div className="mt-2 max-h-96 overflow-auto">
              <table className="dq-table min-w-[36rem]">
                <thead>
                  <tr>
                    <th>Ngày</th>
                    <th>Giờ</th>
                    <th>Mã</th>
                    <th>Khách</th>
                    <th>Kênh</th>
                    <th className="r">Tiền</th>
                  </tr>
                </thead>
                <tbody>
                  {drill.map((d) => {
                    const s = utcToLocal(d.starts_at, d.tz);
                    return (
                      <tr key={d.id}>
                        <td className="font-mono">{formatDateVi(s.date)}</td>
                        <td className="font-mono">
                          {s.time}–{utcToLocal(d.ends_at, d.tz).time}
                        </td>
                        <td className="font-mono">{d.code}</td>
                        <td className="t">{d.customer_name}</td>
                        <td>{SOURCE_LABEL[d.source as keyof typeof SOURCE_LABEL]}</td>
                        <td className="v">{vnd(d.total_amount)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </>
  );
}

export default function ReportsPage(props: PageProps<"/admin/reports">) {
  return (
    <Suspense fallback={<p className="py-10 text-center text-xs text-dq-mut">Đang tải …</p>}>
      <Reports searchParams={props.searchParams} />
    </Suspense>
  );
}
