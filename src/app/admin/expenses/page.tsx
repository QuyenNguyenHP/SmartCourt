import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { adminContext, branchesWith, CAN, isMonth, sp1, vnd } from "@/lib/admin";
import { db } from "@/lib/db";
import { CATEGORY_LABEL, EXPENSE_CATEGORIES, listExpenses } from "@/lib/expenses";
import { nextMonth } from "@/lib/reports";
import { addDays, formatDateVi } from "@/lib/time";
import { addExpenseAction, deleteExpenseAction } from "../actions";
import { ActionForm } from "../ui";
import { ScopePicker } from "./ScopePicker";

export const metadata: Metadata = { title: "Chi phí" };

async function Expenses({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ctx = await adminContext();
  const allowed = branchesWith(ctx, CAN.expenses);
  if (allowed.length === 0) return <p className="alert warn">Tài khoản của bạn không quản lý chi phí.</p>;
  const month = isMonth(sp1(sp, "month")) ? sp1(sp, "month") : ctx.today.slice(0, 7);
  const ids = allowed.map((b) => b.id);
  const rows = listExpenses(ctx.organizationId, month, ids, ctx.isOwner);
  const courts = db()
    .prepare(`SELECT id, code, branch_id FROM courts WHERE branch_id IN (${ids.map(() => "?").join(",")}) ORDER BY sort_order, code`)
    .all(...ids) as { id: string; code: string; branch_id: string }[];
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const byCat = EXPENSE_CATEGORIES.map((c) => ({ c, v: rows.filter((r) => r.category === c).reduce((s, r) => s + r.amount, 0) })).filter(
    (x) => x.v > 0,
  );
  const max = Math.max(1, ...byCat.map((x) => x.v));
  const estimates = rows.filter((r) => r.is_estimate).length;
  const prev = addDays(`${month}-01`, -1).slice(0, 7);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="tag">Chi phí · {allowed.map((b) => b.code).join(" · ")}</p>
          <h1 className="mt-1 text-2xl font-bold">
            Kỳ <span className="font-mono">{month.slice(5)}/{month.slice(0, 4)}</span>
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`/admin/expenses?month=${prev}`} className="btn sm">
            ←
          </Link>
          <Link href={`/admin/expenses?month=${ctx.today.slice(0, 7)}`} className={`btn sm ${month === ctx.today.slice(0, 7) ? "on" : ""}`}>
            Kỳ này
          </Link>
          <Link href={`/admin/expenses?month=${nextMonth(month)}`} className="btn sm">
            →
          </Link>
          <Link href={`/admin/reports?month=${month}`} className="btn sm">
            Báo cáo →
          </Link>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[360px_1fr]">
        <aside className="space-y-4">
          <section className="panel accent">
            <p className="tag">Ghi khoản chi</p>
            <ActionForm action={addExpenseAction} className="mt-3 grid grid-cols-2 gap-2" resetOnOk>
              <ScopePicker
                branches={allowed.map((b) => ({ id: b.id, code: b.code }))}
                courts={courts.map((c) => ({ id: c.id, code: c.code, branch_id: c.branch_id }))}
                chain={ctx.isOwner}
              />
              <label className="col-span-2">
                <span className="label">Loại</span>
                <select name="category" required className="field py-1.5 text-sm">
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_LABEL[c]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="col-span-2">
                <span className="label">Số tiền (đ)</span>
                <input name="amount" required inputMode="numeric" placeholder="12000000" className="field py-1.5 font-mono text-sm" />
              </label>
              <label>
                <span className="label">Kỳ phân bổ</span>
                <input name="period" type="month" required defaultValue={month} className="field py-1.5 font-mono text-sm" />
              </label>
              <label>
                <span className="label">Ngày chứng từ</span>
                <input name="spentOn" type="date" required defaultValue={ctx.today} className="field py-1.5 font-mono text-sm" />
              </label>
              <label className="col-span-2">
                <span className="label">Ghi chú</span>
                <input name="note" className="field py-1.5 text-sm" />
              </label>
              <label className="col-span-2">
                <span className="label">Số chứng từ (không bắt buộc)</span>
                <input name="documentRef" className="field py-1.5 font-mono text-sm" />
              </label>
              <label className="col-span-2 flex items-center gap-2 text-sm text-dq-mut">
                <input type="checkbox" name="isEstimate" className="accent-dq-cyan" /> Số ước tính, sẽ chốt sau
              </label>
              <button className="btn primary col-span-2 mt-1">Lưu khoản chi</button>
            </ActionForm>
          </section>
          <p className="text-xs text-dq-mut">
            Chi phí gắn sân là chi phí trực tiếp. Chi phí chung của chi nhánh hoặc toàn chuỗi được phân bổ cho từng sân theo giờ bán
            được. Chỉ chủ chuỗi ghi được chi phí toàn chuỗi.
          </p>
        </aside>

        <div className="space-y-4">
          <section className="grid grid-cols-2 gap-3">
            <div className="panel">
              <p className="tag">Tổng chi kỳ</p>
              <p className="big">
                {vnd(total)}
                <small>đ</small>
              </p>
              <p className="mt-1 text-xs text-dq-mut">{rows.length} khoản</p>
            </div>
            <div className={`panel ${estimates ? "warn" : ""}`}>
              <p className={`tag ${estimates ? "text-dq-warn" : ""}`}>Số ước tính</p>
              <p className={`big ${estimates ? "text-dq-warn" : ""}`}>
                {estimates}
                <small>khoản</small>
              </p>
              <p className="mt-1 text-xs text-dq-mut">Cần chốt số thật trước khi khóa sổ</p>
            </div>
          </section>

          {byCat.length > 0 && (
            <section className="panel">
              <p className="tag">Theo loại</p>
              <ul className="mt-2 space-y-2">
                {byCat.map(({ c, v }) => (
                  <li key={c} className="grid grid-cols-[110px_1fr_auto] items-center gap-3 text-xs">
                    <span className="text-dq-mut">{CATEGORY_LABEL[c]}</span>
                    <span className="bar thin">
                      <i style={{ width: `${(v / max) * 100}%` }} />
                    </span>
                    <span className="font-mono text-sm">{vnd(v)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="panel">
            <p className="tag">Danh sách</p>
            {rows.length === 0 ? (
              <p className="mt-2 text-sm text-dq-mut">Chưa có khoản chi nào trong kỳ.</p>
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table className="dq-table min-w-[40rem]">
                  <thead>
                    <tr>
                      <th>Ngày</th>
                      <th>Phạm vi</th>
                      <th>Loại</th>
                      <th>Ghi chú</th>
                      <th className="r">Số tiền</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const canDelete = r.branch_id ? allowed.some((b) => b.id === r.branch_id) : ctx.isOwner;
                      return (
                        <tr key={r.id}>
                          <td className="font-mono">{formatDateVi(r.spent_on)}</td>
                          <td>
                            <span className={`chip ${r.court_id ? "cyan" : ""}`}>
                              {r.court_code ? `${r.branch_code} · ${r.court_code}` : r.branch_code ? `Chung ${r.branch_code}` : "Toàn chuỗi"}
                            </span>
                          </td>
                          <td className="t">
                            {CATEGORY_LABEL[r.category]}
                            {r.is_estimate ? <span className="chip warn ml-2">ước tính</span> : null}
                          </td>
                          <td className="max-w-48 truncate">{r.note ?? ""}</td>
                          <td className="v">{vnd(r.amount)}</td>
                          <td className="w-px">
                            {canDelete && (
                              <ActionForm action={deleteExpenseAction}>
                                <input type="hidden" name="id" value={r.id} />
                                <button className="btn sm danger" title="Xóa (giữ lại lịch sử)">
                                  Xóa
                                </button>
                              </ActionForm>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

export default function ExpensesPage(props: PageProps<"/admin/expenses">) {
  return (
    <Suspense fallback={<p className="py-10 text-center text-xs text-dq-mut">Đang tải …</p>}>
      <Expenses searchParams={props.searchParams} />
    </Suspense>
  );
}
