import { Suspense } from "react";
import type { Metadata } from "next";
import { accessibleBranches, requireUser, ROLE_LABEL, type Role } from "@/lib/auth";
import { expireHolds, listBookings, listPendingHolds, type BookingView } from "@/lib/booking";
import { listCourts } from "@/lib/schedule";
import { addDays, formatDateVi, formatVnd, localNow, utcToLocal, zonedToUtc } from "@/lib/time";
import { AutoRefresh, BookingActions } from "./BookingActions";

export const metadata: Metadata = { title: "Hôm nay" };

const TZ = "Asia/Ho_Chi_Minh";
const EDITORS: Role[] = ["owner", "manager", "reception"];

function when(b: BookingView) {
  const s = utcToLocal(b.starts_at, b.branch.timezone);
  const e = utcToLocal(b.ends_at, b.branch.timezone);
  return { date: s.date, range: `${s.time}–${e.time}` };
}

async function Today() {
  const user = await requireUser();
  expireHolds();
  const branches = accessibleBranches(user);
  const now = new Date();
  const local = localNow(TZ, now);
  const roleOf = new Map(branches.map((b) => [b.id, b.role]));
  const branchIds = branches.map((b) => b.id);

  const pending = listPendingHolds(branchIds, now);
  const dayStart = zonedToUtc(local.date, "00:00", TZ).toISOString();
  const dayEnd = zonedToUtc(addDays(local.date, 1), "00:00", TZ).toISOString();
  const today = listBookings(branchIds, dayStart, dayEnd);
  const upcoming = listBookings(
    branchIds,
    dayEnd,
    zonedToUtc(addDays(local.date, 8), "00:00", TZ).toISOString(),
  ).filter((b) => b.status === "CONFIRMED");
  const nowIso = now.toISOString();
  const confirmedToday = today.filter((b) => b.status === "CONFIRMED");
  const revenue = confirmedToday.reduce((s, b) => s + b.total_amount, 0);

  return (
    <>
      <AutoRefresh />
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Hôm nay</h1>
          <p className="text-sm text-zinc-500">
            {formatDateVi(local.date)} · {local.time} (giờ Việt Nam) · tự cập nhật mỗi 15 giây
          </p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Chờ xác nhận" value={String(pending.length)} highlight={pending.length > 0} />
        <Stat label="Ca đã xác nhận hôm nay" value={String(confirmedToday.length)} />
        <Stat label="Giá trị ca hôm nay" value={formatVnd(revenue)} />
        <Stat label="Chi nhánh trong phạm vi" value={String(branches.length)} />
      </div>

      {branches.length === 0 && (
        <p className="mt-6 rounded-lg bg-amber-50 p-4 text-amber-800">
          Tài khoản chưa được giao chi nhánh nào. Liên hệ chủ chuỗi.
        </p>
      )}

      {/* Đơn chờ xác nhận */}
      <section className="mt-6">
        <h2 className="text-lg font-semibold">Đơn chờ xác nhận</h2>
        {pending.length === 0 ? (
          <p className="mt-2 text-sm text-zinc-500">Không có đơn nào đang chờ.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {pending.map((b) => {
              const w = when(b);
              const expires = utcToLocal(b.hold_expires_at!, b.branch.timezone).time;
              const canEdit = EDITORS.includes(roleOf.get(b.branch.id)!);
              return (
                <li
                  key={b.id}
                  className="grid gap-3 rounded-2xl border border-amber-200 bg-amber-50/50 p-4 sm:grid-cols-[1fr_auto]"
                >
                  <div className="text-sm">
                    <p className="font-semibold">
                      {b.court_code} · {formatDateVi(w.date)} · {w.range} · {formatVnd(b.total_amount)}
                    </p>
                    <p className="text-zinc-700">
                      {b.customer_name} ·{" "}
                      <a href={`tel:${b.customer_phone}`} className="text-emerald-700">
                        {b.customer_phone}
                      </a>
                    </p>
                    <p className="text-zinc-500">
                      Mã {b.code} · nguồn {b.source} · giữ đến {expires}
                    </p>
                  </div>
                  {canEdit ? (
                    <BookingActions id={b.id} canConfirm />
                  ) : (
                    <p className="text-sm text-zinc-500">Chỉ xem</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Từng chi nhánh */}
      <div className="mt-8 space-y-6">
        {branches.map((branch) => {
          const courts = listCourts(branch.id, local.date);
          const list = today.filter((b) => b.branch.id === branch.id);
          return (
            <section key={branch.id} className="rounded-2xl border border-zinc-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">
                  {branch.name}{" "}
                  <span className="ml-1 rounded bg-zinc-100 px-1.5 py-0.5 text-xs font-medium text-zinc-600">
                    {branch.is_public ? "Đang mở bán" : "Ẩn"}
                  </span>
                </h2>
                <span className="text-sm text-zinc-500">Vai trò: {ROLE_LABEL[branch.role]}</span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {courts.map((c) => {
                  const mine = list.filter((b) => b.court_code === c.code && b.status === "CONFIRMED");
                  const current = mine.find((b) => b.starts_at <= nowIso && nowIso < b.ends_at);
                  const next = mine.find((b) => b.starts_at > nowIso);
                  return (
                    <div
                      key={c.id}
                      className={`rounded-xl border p-3 text-sm ${current ? "border-emerald-600 bg-emerald-50" : "border-zinc-200"}`}
                    >
                      <p className="font-semibold">{c.code}</p>
                      {current ? (
                        <p className="text-emerald-800">
                          Đang chơi · hết {utcToLocal(current.ends_at, branch.timezone).time}
                        </p>
                      ) : (
                        <p className="text-zinc-500">Trống</p>
                      )}
                      <p className="text-xs text-zinc-500">{next ? `Ca kế: ${when(next).range}` : "Không còn ca"}</p>
                    </div>
                  );
                })}
              </div>

              <h3 className="mt-5 text-sm font-semibold text-zinc-600">Lịch hôm nay</h3>
              {list.length === 0 ? (
                <p className="mt-1 text-sm text-zinc-500">Chưa có đơn.</p>
              ) : (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[36rem] text-sm">
                    <thead className="text-left text-zinc-500">
                      <tr>
                        <th className="py-1 font-medium">Giờ</th>
                        <th className="py-1 font-medium">Sân</th>
                        <th className="py-1 font-medium">Khách</th>
                        <th className="py-1 font-medium">Tiền</th>
                        <th className="py-1 font-medium">Trạng thái</th>
                        <th className="py-1 font-medium">Mã</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((b) => (
                        <tr key={b.id} className="border-t border-zinc-100">
                          <td className="py-1.5">{when(b).range}</td>
                          <td>{b.court_code}</td>
                          <td>
                            {b.customer_name} <span className="text-zinc-500">{b.customer_phone}</span>
                          </td>
                          <td>{formatVnd(b.total_amount)}</td>
                          <td>{b.status === "CONFIRMED" ? "Đã xác nhận" : "Đang giữ"}</td>
                          <td className="font-mono text-xs">{b.code}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Sắp tới */}
      <section className="mt-8">
        <h2 className="text-lg font-semibold">Đã xác nhận · 7 ngày tới</h2>
        {upcoming.length === 0 ? (
          <p className="mt-2 text-sm text-zinc-500">Chưa có đơn.</p>
        ) : (
          <ul className="mt-3 divide-y divide-zinc-100 rounded-2xl border border-zinc-200 bg-white">
            {upcoming.map((b) => {
              const w = when(b);
              const canEdit = EDITORS.includes(roleOf.get(b.branch.id)!);
              return (
                <li key={b.id} className="grid gap-2 p-4 text-sm sm:grid-cols-[1fr_auto]">
                  <div>
                    <p className="font-semibold">
                      {formatDateVi(w.date)} · {w.range} · {b.court_code} · {formatVnd(b.total_amount)}
                    </p>
                    <p className="text-zinc-600">
                      {b.customer_name} · {b.customer_phone} · <span className="font-mono text-xs">{b.code}</span>
                    </p>
                  </div>
                  {canEdit && <BookingActions id={b.id} canConfirm={false} />}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${highlight ? "border-amber-300 bg-amber-50" : "border-zinc-200 bg-white"}`}>
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-1 text-xl font-bold">{value}</p>
    </div>
  );
}

export default function TodayPage() {
  return (
    <Suspense fallback={<p className="text-zinc-500">Đang tải…</p>}>
      <Today />
    </Suspense>
  );
}
