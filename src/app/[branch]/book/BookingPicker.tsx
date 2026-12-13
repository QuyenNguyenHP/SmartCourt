"use client";

import Link from "next/link";
import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { CellState, DaySchedule } from "@/lib/schedule";
import { holdAction, type HoldState } from "./actions";

type Props = {
  branch: { slug: string; slotMinutes: number; minMinutes: number; holdMinutes: number; hotline: string | null };
  dates: { date: string; label: string; day: string }[];
  schedule: DaySchedule;
  initial: { start: string; duration: number; court: string };
  utm: Record<string, string>;
  requestId: string;
};

const STATE_LABEL: Record<CellState, string> = {
  free: "Trống",
  held: "Đang giữ",
  sold: "Đã đặt",
  maintenance: "Bảo trì",
  past: "Đã qua",
};

const STATE_CLASS: Record<CellState, string> = {
  free: "bg-emerald-50 text-emerald-800 hover:bg-emerald-100 cursor-pointer",
  held: "bg-amber-100 text-amber-900",
  sold: "bg-zinc-700 text-white",
  maintenance: "bg-red-100 text-red-800",
  past: "bg-zinc-100 text-zinc-400",
};

const vnd = (n: number) => `${n.toLocaleString("vi-VN")}đ`;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const durLabel = (m: number) => (m % 60 ? `${Math.floor(m / 60)}h${m % 60}` : `${m / 60} giờ`);

export function BookingPicker({ branch, dates, schedule, initial, utm, requestId: initialRequestId }: Props) {
  const router = useRouter();
  const { times, courts } = schedule;
  const step = branch.slotMinutes;

  const [duration, setDuration] = useState(
    initial.duration >= branch.minMinutes && initial.duration % step === 0 ? initial.duration : branch.minMinutes,
  );
  const [start, setStart] = useState(times.includes(initial.start) ? initial.start : "");
  const [courtId, setCourtId] = useState(initial.court);
  // Mã yêu cầu do máy chủ cấp, giữ nguyên suốt lượt đặt (kể cả khi lịch tự tải lại):
  // bấm hai lần hoặc gửi lại sau khi mất mạng không tạo đơn thứ hai.
  const [requestId] = useState(initialRequestId);
  const [state, action, pending] = useActionState<HoldState, FormData>(holdAction, {});

  // Cập nhật lịch mỗi 15 giây.
  useEffect(() => {
    const id = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(id);
  }, [router]);

  // Sau khi bị trùng giờ, tải lại lịch ngay.
  useEffect(() => {
    if (state.code === "SLOT_TAKEN") router.refresh();
  }, [state, router]);

  const slotsNeeded = duration / step;

  /** Giá nếu sân trống trọn khoảng [start, start + duration), ngược lại null. */
  const priceFor = useMemo(() => {
    return (cId: string, s: string): number | null => {
      const court = courts.find((c) => c.id === cId);
      const i = times.indexOf(s);
      if (!court || i < 0 || i + slotsNeeded > times.length) return null;
      let total = 0;
      for (let k = i; k < i + slotsNeeded; k++) {
        const cell = court.cells[k];
        if (cell.state !== "free" || cell.price === null) return null;
        total += cell.price;
      }
      return total;
    };
  }, [courts, times, slotsNeeded]);

  const startOptions = times.filter((t) => courts.some((c) => priceFor(c.id, t) !== null));
  const maxDuration = schedule.close && start ? toMin(schedule.close) - toMin(start) : 180;
  const durations: number[] = [];
  for (let d = branch.minMinutes; d <= Math.min(240, Math.max(maxDuration, branch.minMinutes)); d += step) durations.push(d);

  const selectedPrice = courtId && start ? priceFor(courtId, start) : null;
  const selectedCourt = courts.find((c) => c.id === courtId);
  const end = start ? toTime(toMin(start) + duration) : "";
  const currentDate = dates.find((d) => d.date === schedule.date);
  const utmQuery = Object.keys(utm).length ? `&${new URLSearchParams(utm)}` : "";

  function pickCell(cId: string, t: string) {
    setStart(t);
    setCourtId(cId);
  }

  return (
    <div className="mt-5 space-y-6">
      {/* 1. Ngày */}
      <section>
        <h2 className="mb-2 text-sm font-semibold text-zinc-600">1. Chọn ngày</h2>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {dates.map((d) => {
            const active = d.date === schedule.date;
            return (
              <Link
                key={d.date}
                href={`/${branch.slug}/book?date=${d.date}${utmQuery}`}
                scroll={false}
                onClick={() => {
                  setStart("");
                  setCourtId("");
                }}
                className={`shrink-0 rounded-xl border px-3 py-2 text-center text-sm ${
                  active ? "border-emerald-700 bg-emerald-700 text-white" : "border-zinc-300 bg-white hover:bg-zinc-50"
                }`}
              >
                <span className="block font-semibold">{d.label}</span>
                <span className={`block text-xs ${active ? "text-emerald-100" : "text-zinc-500"}`}>{d.day}</span>
              </Link>
            );
          })}
        </div>
      </section>

      {!schedule.open ? (
        <p className="rounded-xl bg-amber-50 p-4 text-amber-900">Chi nhánh nghỉ ngày này. Vui lòng chọn ngày khác.</p>
      ) : (
        <>
          {/* 2. Giờ và thời lượng */}
          <section className="grid gap-4 sm:grid-cols-2">
            <div>
              <h2 className="mb-2 text-sm font-semibold text-zinc-600">2. Thời lượng</h2>
              <div className="flex flex-wrap gap-2">
                {durations.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDuration(d)}
                    className={`rounded-lg border px-3 py-1.5 text-sm ${
                      d === duration ? "border-emerald-700 bg-emerald-700 text-white" : "border-zinc-300 bg-white"
                    }`}
                  >
                    {durLabel(d)}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label htmlFor="start" className="mb-2 block text-sm font-semibold text-zinc-600">
                3. Giờ bắt đầu
              </label>
              <select
                id="start"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base"
              >
                <option value="">
                  {startOptions.length ? "Chọn giờ…" : `Hết sân trống cho ${durLabel(duration)} trong ngày`}
                </option>
                {startOptions.map((t) => (
                  <option key={t} value={t}>
                    {t} – {toTime(toMin(t) + duration)}
                  </option>
                ))}
              </select>
            </div>
          </section>

          {/* 4. Sân trống tại giờ đã chọn (dạng danh sách, dùng tốt trên điện thoại) */}
          {start && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-zinc-600">
                4. Chọn sân · {start}–{end}
              </h2>
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {courts.map((c) => {
                  const price = priceFor(c.id, start);
                  const active = c.id === courtId && price !== null;
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        disabled={price === null}
                        onClick={() => setCourtId(c.id)}
                        className={`flex w-full items-center justify-between rounded-xl border p-3 text-left ${
                          active
                            ? "border-emerald-700 bg-emerald-50 ring-2 ring-emerald-700/30"
                            : price === null
                              ? "border-zinc-200 bg-zinc-50 text-zinc-400"
                              : "border-zinc-300 bg-white hover:border-emerald-600"
                        }`}
                      >
                        <span>
                          <span className="block font-semibold">{c.name}</span>
                          <span className="text-xs">{c.code}</span>
                        </span>
                        <span className="text-right text-sm font-medium">
                          {price === null ? "Không trống" : vnd(price)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Lịch tổng quan theo cột sân (máy tính) */}
          <section className="hidden md:block">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-600">
                Lịch sân {currentDate?.day} · bấm ô trống để chọn
              </h2>
              <Legend />
            </div>
            <div className="max-h-[28rem] overflow-auto rounded-xl border border-zinc-200 bg-white">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 bg-white">
                  <tr>
                    <th className="w-16 border-b border-zinc-200 p-2 text-left font-medium text-zinc-500">Giờ</th>
                    {courts.map((c) => (
                      <th key={c.id} className="border-b border-zinc-200 p-2 font-semibold">
                        {c.code}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {times.map((t, i) => (
                    <tr key={t}>
                      <td className="border-b border-zinc-100 px-2 py-1 text-zinc-500">{t}</td>
                      {courts.map((c) => {
                        const cell = c.cells[i];
                        const st: CellState = cell.state === "free" && cell.price === null ? "past" : cell.state;
                        const inSel =
                          c.id === courtId && start && toMin(t) >= toMin(start) && toMin(t) < toMin(start) + duration;
                        return (
                          <td key={c.id} className="border-b border-zinc-100 p-0.5">
                            <button
                              type="button"
                              disabled={st !== "free"}
                              onClick={() => pickCell(c.id, t)}
                              className={`w-full rounded px-1 py-1 ${
                                inSel ? "bg-emerald-700 text-white" : STATE_CLASS[st]
                              }`}
                            >
                              {inSel ? "Bạn chọn" : STATE_LABEL[st]}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 5. Thông tin người đặt */}
          {selectedCourt && start && (
            <form action={action} className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-zinc-600">5. Thông tin người đặt</h2>
              <input type="hidden" name="branch" value={branch.slug} />
              <input type="hidden" name="date" value={schedule.date} />
              <input type="hidden" name="court" value={courtId} />
              <input type="hidden" name="start" value={start} />
              <input type="hidden" name="duration" value={duration} />
              <input type="hidden" name="requestId" value={requestId} />
              {Object.entries(utm).map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
              <div className="grid gap-3 sm:grid-cols-3">
                <Field name="name" label="Họ tên" autoComplete="name" required />
                <Field name="phone" label="Số điện thoại" type="tel" autoComplete="tel" inputMode="tel" required />
                <Field name="email" label="Email (không bắt buộc)" type="email" autoComplete="email" />
              </div>
              {state.error && (
                <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                  {state.error}
                </p>
              )}

              {/* Thanh xác nhận cố định ở đáy màn hình điện thoại */}
              <div className="fixed inset-x-0 bottom-0 z-10 border-t border-zinc-200 bg-white/95 p-3 backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:p-0">
                <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
                  <div className="text-sm">
                    <p className="font-semibold">
                      {selectedCourt.name} · {currentDate?.day} · {start}–{end}
                    </p>
                    <p className="text-zinc-600">
                      {selectedPrice === null ? (
                        <span className="text-red-700">Khung giờ này vừa hết trống, chọn lại.</span>
                      ) : (
                        <>
                          Tổng <span className="font-semibold text-zinc-900">{vnd(selectedPrice)}</span>
                        </>
                      )}
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={pending || !requestId || selectedPrice === null}
                    className="shrink-0 rounded-xl bg-emerald-700 px-5 py-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {pending ? "Đang giữ…" : `Giữ sân ${branch.holdMinutes} phút`}
                  </button>
                </div>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}

function Field(props: React.InputHTMLAttributes<HTMLInputElement> & { label: string; name: string }) {
  const { label, ...rest } = props;
  return (
    <label className="block">
      <span className="text-sm">{label}</span>
      <input
        {...rest}
        className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-base outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
      />
    </label>
  );
}

function Legend() {
  return (
    <div className="flex gap-2 text-xs">
      {(["free", "held", "sold", "maintenance"] as CellState[]).map((s) => (
        <span key={s} className={`rounded px-1.5 py-0.5 ${STATE_CLASS[s].replace(/hover:\S+|cursor-pointer/g, "")}`}>
          {STATE_LABEL[s]}
        </span>
      ))}
    </div>
  );
}
