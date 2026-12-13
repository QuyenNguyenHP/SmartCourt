import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { adminContext, CAN, TZ, vnd } from "@/lib/admin";
import { ROLE_LABEL } from "@/lib/auth";
import { expireHolds, listBookings, listPendingHolds, PAYMENT_LABEL, type BookingView } from "@/lib/booking";
import { db } from "@/lib/db";
import { listCourts } from "@/lib/schedule";
import { addDays, formatDateVi, localNow, utcToLocal, WEEKDAY_SHORT, zonedToUtc } from "@/lib/time";
import { cancelAction, confirmAction, resolvePaymentAction, staffCheckInAction } from "../actions";
import { ActionForm, AutoRefresh, BookingActions } from "../ui";
import { checkinOpensAt, recordingCourts } from "@/lib/recording";
import { activeProvider, listReviewItems } from "@/lib/payments";

export const metadata: Metadata = { title: "Hôm nay" };

function when(b: BookingView) {
  const s = utcToLocal(b.starts_at, b.branch.timezone);
  const e = utcToLocal(b.ends_at, b.branch.timezone);
  return { date: s.date, weekday: s.weekday, range: `${s.time}–${e.time}` };
}

async function Today() {
  const ctx = await adminContext();
  expireHolds();
  const { branches } = ctx;
  const now = new Date();
  const nowIso = now.toISOString();
  const local = localNow(TZ, now);
  const roleOf = new Map(branches.map((b) => [b.id, b.role]));
  const ids = branches.map((b) => b.id);
  const marks = ids.map(() => "?").join(",") || "''";

  const pending = listPendingHolds(ids, now);
  const dayStart = zonedToUtc(local.date, "00:00", TZ).toISOString();
  const dayEnd = zonedToUtc(addDays(local.date, 1), "00:00", TZ).toISOString();
  const today = listBookings(ids, dayStart, dayEnd);
  const upcoming = listBookings(ids, dayEnd, zonedToUtc(addDays(local.date, 8), "00:00", TZ).toISOString()).filter(
    (b) => b.status === "CONFIRMED",
  );
  const confirmedToday = today.filter((b) => b.status === "CONFIRMED");
  const playing = confirmedToday.filter((b) => b.starts_at <= nowIso && nowIso < b.ends_at);
  const remaining = confirmedToday.filter((b) => b.starts_at > nowIso).length;

  const cash = db()
    .prepare(
      `SELECT method, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n FROM payments
       WHERE branch_id IN (${marks}) AND paid_at >= ? AND paid_at < ? GROUP BY method`,
    )
    .all(...ids, dayStart, dayEnd) as { method: keyof typeof PAYMENT_LABEL; total: number; n: number }[];
  const cashTotal = cash.reduce((s, c) => s + c.total, 0);
  const maintenanceNow = new Set(
    (
      db()
        .prepare(
          `SELECT s.court_id FROM court_slots s JOIN courts c ON c.id = s.court_id
           WHERE c.branch_id IN (${marks}) AND s.state = 'MAINTENANCE' AND s.slot_start <= ? AND s.slot_start > ?`,
        )
        .all(...ids, nowIso, new Date(now.getTime() - 30 * 60000).toISOString()) as { court_id: string }[]
    ).map((r) => r.court_id),
  );
  const recordingNow = recordingCourts();
  const camInfo = new Map(
    (
      db()
        .prepare(
          `SELECT b.id, b.checked_in_at, b.recording_consent, c.has_camera FROM bookings b JOIN courts c ON c.id = b.court_id
           WHERE b.branch_id IN (${marks}) AND b.starts_at >= ? AND b.starts_at < ?`,
        )
        .all(...ids, dayStart, dayEnd) as { id: string; checked_in_at: string | null; recording_consent: number; has_camera: number }[]
    ).map((r) => [r.id, { ...r }]),
  );
  const allCourts = branches.flatMap((b) => listCourts(b.id, local.date).map((c) => ({ ...c, branch: b })));
  const canBook = branches.some((b) => CAN.bookings.includes(b.role));
  const review = listReviewItems(ids, ctx.isOwner);
  const awaitingTransfer = new Set(
    (
      db()
        .prepare(`SELECT booking_id FROM payment_requests WHERE status = 'PENDING' AND expires_at > ?`)
        .all(nowIso) as { booking_id: string }[]
    ).map((r) => r.booking_id),
  );
  const provider = activeProvider();

  return (
    <>
      <AutoRefresh />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="tag">Vận hành · {branches.map((b) => b.code).join(" · ") || "—"}</p>
          <h1 className="mt-1 text-2xl font-bold">Hôm nay</h1>
        </div>
        <span className="status">
          <span className="dot pulse" />
          <span className="font-mono">
            {WEEKDAY_SHORT[local.weekday]} {formatDateVi(local.date)} · {local.time}
          </span>
          <span className="text-dq-mut">GMT+7 · tự cập nhật 15s</span>
        </span>
      </div>

      {branches.length === 0 && <p className="alert warn mt-4">Tài khoản chưa được giao chi nhánh nào. Liên hệ chủ chuỗi.</p>}

      {/* KPI */}
      <section className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="panel">
          <p className="tag">Đang chơi</p>
          <p className="big">
            {playing.length}
            <small>/ {allCourts.length} sân</small>
          </p>
          <div className="bar thin mt-2">
            <i style={{ width: `${allCourts.length ? (playing.length / allCourts.length) * 100 : 0}%` }} />
          </div>
        </div>
        <div className="panel">
          <p className="tag">Tiền nhận hôm nay</p>
          <p className="big">
            {vnd(cashTotal)}
            <small>đ</small>
          </p>
          <p className="mt-1 truncate text-xs text-dq-mut">
            {cash.length ? cash.map((c) => `${PAYMENT_LABEL[c.method]} ${vnd(c.total)}`).join(" · ") : "Chưa có giao dịch"}
          </p>
        </div>
        <div className={`panel ${pending.length ? "warn" : ""}`}>
          <p className={`tag ${pending.length ? "text-dq-warn" : ""}`}>Chờ xác nhận</p>
          <p className={`big ${pending.length ? "text-dq-warn" : ""}`}>
            {pending.length}
            <small>đơn</small>
          </p>
          <p className="mt-1 text-xs text-dq-mut">Đơn giữ chỗ tự hủy sau 10 phút</p>
        </div>
        <div className="panel">
          <p className="tag">Ca còn lại hôm nay</p>
          <p className="big">
            {remaining}
            <small>ca</small>
          </p>
          <p className="mt-1 text-xs text-dq-mut">{confirmedToday.length} ca đã xác nhận trong ngày</p>
        </div>
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          {/* Chuyển khoản cần đối soát */}
          {review.length > 0 && (
            <section className="panel" style={{ borderColor: "rgba(255,93,108,.5)" }}>
              <div className="flex items-center justify-between">
                <p className="tag text-dq-bad">Chuyển khoản cần đối soát</p>
                <span className="chip bad">{review.length}</span>
              </div>
              <ul className="mt-2 divide-y divide-dashed divide-dq-line">
                {review.map((r) => (
                  <li key={r.id} className="grid gap-2 py-3 sm:grid-cols-[1fr_280px]">
                    <div className="min-w-0 text-sm">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-dq-cyan">{vnd(r.amount ?? 0)}đ</span>
                        {r.booking_code && <span className="chip">{r.booking_code}</span>}
                        <span className="font-mono text-xs text-dq-mut">{r.reference}</span>
                      </p>
                      <p className="mt-1 text-dq-bad">{r.reason}</p>
                      <p className="text-xs text-dq-mut">
                        {r.customer_name ? `${r.customer_name} · ${r.customer_phone} · ` : ""}
                        <span className="font-mono">{utcToLocal(r.received_at, TZ).time}</span> {formatDateVi(utcToLocal(r.received_at, TZ).date)}
                      </p>
                    </div>
                    <ActionForm action={resolvePaymentAction} className="flex gap-2">
                      <input type="hidden" name="id" value={r.id} />
                      <input name="resolution" required placeholder="Đã hoàn / đổi giờ / đã đối chiếu" className="field py-1.5 text-sm" />
                      <button className="btn sm shrink-0">Xong</button>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Chờ xác nhận */}
          <section className={`panel ${pending.length ? "warn" : ""}`}>
            <div className="flex items-center justify-between">
              <p className={`tag ${pending.length ? "text-dq-warn" : ""}`}>Đơn chờ xác nhận</p>
              <span className="chip">{pending.length}</span>
            </div>
            {pending.length === 0 ? (
              <p className="mt-2 text-sm text-dq-mut">Không có đơn nào đang chờ.</p>
            ) : (
              <ul className="mt-2 divide-y divide-dashed divide-dq-line">
                {pending.map((b) => {
                  const w = when(b);
                  const expires = utcToLocal(b.hold_expires_at!, b.branch.timezone).time;
                  const canEdit = CAN.bookings.includes(roleOf.get(b.branch.id)!);
                  return (
                    <li key={b.id} className="grid gap-3 py-3 sm:grid-cols-[1fr_auto]">
                      <div className="text-sm">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="chip cyan">{b.court_code}</span>
                          <span className="font-mono font-semibold">
                            {WEEKDAY_SHORT[w.weekday]} {formatDateVi(w.date).slice(0, 5)} · {w.range}
                          </span>
                          <span className="font-mono font-semibold text-dq-cyan">{vnd(b.total_amount)}đ</span>
                          {awaitingTransfer.has(b.id) && <span className="chip warn">Chờ chuyển khoản</span>}
                        </p>
                        <p className="mt-1">
                          {b.customer_name} ·{" "}
                          <a href={`tel:${b.customer_phone}`} className="font-mono">
                            {b.customer_phone}
                          </a>
                        </p>
                        <p className="text-xs text-dq-mut">
                          <span className="font-mono">{b.code}</span> · nguồn {b.source} · giữ đến{" "}
                          <span className="font-mono text-dq-warn">{expires}</span>
                        </p>
                      </div>
                      {canEdit ? (
                        <BookingActions id={b.id} canConfirm confirmAction={confirmAction} cancelAction={cancelAction} />
                      ) : (
                        <span className="chip">Chỉ xem</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Trạng thái sân */}
          {branches.map((branch) => {
            const courts = allCourts.filter((c) => c.branch.id === branch.id);
            const list = today.filter((b) => b.branch.id === branch.id);
            return (
              <section key={branch.id} className="panel">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <p className="tag">Chi nhánh {branch.code}</p>
                    <span className={`chip ${branch.is_public ? "ok" : ""}`}>{branch.is_public ? "Mở bán" : "Ẩn"}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-dq-mut">{ROLE_LABEL[branch.role]}</span>
                    <Link href={`/admin/day?branch=${branch.code}&date=${local.date}`} className="btn sm">
                      Lịch ngày →
                    </Link>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
                  {courts.map((c) => {
                    const mine = list.filter((b) => b.court_code === c.code && b.status === "CONFIRMED");
                    const current = mine.find((b) => b.starts_at <= nowIso && nowIso < b.ends_at);
                    const next = mine.find((b) => b.starts_at > nowIso);
                    const maint = maintenanceNow.has(c.id);
                    const left = current ? Math.round((Date.parse(current.ends_at) - now.getTime()) / 60000) : 0;
                    return (
                      <div
                        key={c.id}
                        className={`rounded-xl border p-3 ${
                          maint
                            ? "border-dq-bad/40 bg-dq-bad/5"
                            : current
                              ? "border-dq-ok/50 bg-dq-ok/5 shadow-[0_0_18px_rgba(61,220,151,0.12)]"
                              : "border-dq-line bg-dq-bg/30"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-base font-semibold">
                            {c.code}
                            {c.has_camera ? <span title="Sân có camera"> 🎥</span> : null}
                          </span>
                          {recordingNow.has(c.id) ? (
                            <span className="font-mono text-[10px] font-semibold text-dq-bad">● REC</span>
                          ) : (
                            <span className={`dot ${maint ? "bad" : current ? "" : "off"}`} />
                          )}
                        </div>
                        {maint ? (
                          <p className="mt-1 text-xs text-dq-bad">Bảo trì</p>
                        ) : current ? (
                          <>
                            <p className="mt-1 truncate text-xs">{current.customer_name}</p>
                            <p className="font-mono text-xs text-dq-ok">còn {left}′</p>
                          </>
                        ) : (
                          <p className="mt-1 text-xs text-dq-mut">Trống</p>
                        )}
                        <p className="mt-1 font-mono text-[11px] text-dq-mut">{next ? `▸ ${when(next).range}` : "▸ hết ca"}</p>
                      </div>
                    );
                  })}
                </div>
                {list.length > 0 && (
                  <div className="mt-3 overflow-x-auto">
                    <table className="dq-table min-w-[40rem]">
                      <thead>
                        <tr>
                          <th>Giờ</th>
                          <th>Sân</th>
                          <th>Khách</th>
                          <th>Trạng thái</th>
                          <th>Check-in</th>
                          <th className="r">Tiền</th>
                        </tr>
                      </thead>
                      <tbody>
                        {list.map((b) => (
                          <tr key={b.id}>
                            <td className="font-mono text-dq-txt">{when(b).range}</td>
                            <td className="font-mono">{b.court_code}</td>
                            <td className="t">
                              {b.customer_name} <span className="font-mono text-dq-mut">{b.customer_phone}</span>
                            </td>
                            <td>
                              <span className={`chip ${b.status === "CONFIRMED" ? "ok" : "warn"}`}>
                                {b.status === "CONFIRMED" ? "Đã xác nhận" : "Đang giữ"}
                              </span>
                            </td>
                            <td>
                              <CheckInCell b={b} info={camInfo.get(b.id)} now={now} canBook={canBook} />
                            </td>
                            <td className="v">{vnd(b.total_amount)}</td>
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

        <aside className="space-y-4">
          <section className="panel accent">
            <p className="tag">Thao tác nhanh</p>
            <div className="mt-3 grid gap-2">
              {canBook && (
                <Link href={`/admin/day?date=${local.date}#quay`} className="btn primary justify-start">
                  ＋ Tạo đơn tại quầy
                </Link>
              )}
              {canBook && (
                <Link href={`/admin/day?date=${local.date}#bao-tri`} className="btn justify-start">
                  ⛔ Khóa sân bảo trì
                </Link>
              )}
              {canBook && (
                <Link href="/admin/series" className="btn justify-start">
                  ↻ Thêm lịch cố định
                </Link>
              )}
              <Link href="/admin/expenses" className="btn justify-start">
                ₫ Ghi chi phí
              </Link>
              <Link href="/admin/reports" className="btn justify-start">
                ▤ Báo cáo tháng
              </Link>
            </div>
            <p className="mt-3 text-xs text-dq-mut">
              Chuyển khoản tự xác nhận: {provider === "payos" ? "payOS đang bật" : "chế độ thử (chưa cấu hình payOS)"}. Đổi sân, gia hạn,
              check-in QR có ở mốc sau.
            </p>
          </section>

          <section className="panel">
            <div className="flex items-center justify-between">
              <p className="tag">7 ngày tới · đã xác nhận</p>
              <span className="chip">{upcoming.length}</span>
            </div>
            {upcoming.length === 0 ? (
              <p className="mt-2 text-sm text-dq-mut">Chưa có đơn.</p>
            ) : (
              <ul className="mt-2">
                {upcoming.slice(0, 12).map((b) => {
                  const w = when(b);
                  return (
                    <li key={b.id} className="row">
                      <span className="min-w-0 truncate">
                        <span className="font-mono text-dq-txt">
                          {WEEKDAY_SHORT[w.weekday]} {formatDateVi(w.date).slice(0, 5)}
                        </span>{" "}
                        · {b.court_code} · {b.customer_name}
                      </span>
                      <b>{w.range}</b>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}

function CheckInCell({
  b,
  info,
  now,
  canBook,
}: {
  b: BookingView;
  info?: { checked_in_at: string | null; recording_consent: number; has_camera: number };
  now: Date;
  canBook: boolean;
}) {
  if (b.status !== "CONFIRMED" || !info) return <span className="text-dq-mut">–</span>;
  if (info.checked_in_at) {
    return <span className="chip ok">{info.has_camera && info.recording_consent ? "🎥 Đã vào" : "Đã vào"}</span>;
  }
  const nowIso = now.toISOString();
  const open = nowIso >= checkinOpensAt(b.starts_at) && nowIso < b.ends_at;
  if (!open || !canBook) return <span className="text-xs text-dq-mut">{nowIso >= b.ends_at ? "Không đến" : "Chưa tới giờ"}</span>;
  return (
    <ActionForm action={staffCheckInAction} className="flex items-center gap-2">
      <input type="hidden" name="id" value={b.id} />
      {info.has_camera && !info.recording_consent ? (
        <label className="flex items-center gap-1 text-xs" title="Khách đồng ý ghi hình">
          <input type="checkbox" name="consent" className="accent-dq-cyan" /> 🎥
        </label>
      ) : null}
      <button className="btn sm">Check-in</button>
    </ActionForm>
  );
}

export default function TodayPage() {
  return (
    <Suspense fallback={<p className="py-10 text-center text-xs text-dq-mut">Đang tải …</p>}>
      <Today />
    </Suspense>
  );
}
