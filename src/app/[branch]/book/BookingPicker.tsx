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

// Màu chỉ mang trạng thái: xanh lá = trống, vàng = đang giữ, đỏ = bảo trì, nền tối = đã đặt.
const STATE_CLASS: Record<CellState, string> = {
  free: "bg-dq-ok/10 text-dq-ok border-dq-ok/25 hover:bg-dq-ok/20 hover:border-dq-ok/60 cursor-pointer",
  held: "bg-dq-warn/10 text-dq-warn border-dq-warn/30",
  sold: "bg-dq-line/70 text-dq-mut border-dq-line",
  maintenance: "bg-dq-bad/10 text-dq-bad border-dq-bad/30",
  past: "bg-transparent text-dq-mut/40 border-dq-line/40",
};

const vnd = (n: number) => n.toLocaleString("vi-VN");
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const durLabel = (m: number) => (m % 60 ? `${Math.floor(m / 60)}h${m % 60}` : `${m / 60}h`);

const PERIODS = [
  { label: "Sáng", from: 0, to: 12 * 60 },
  { label: "Chiều", from: 12 * 60, to: 17 * 60 },
  { label: "Tối", from: 17 * 60, to: 24 * 60 },
];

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

  const freeCount = (t: string) => courts.filter((c) => priceFor(c.id, t) !== null).length;
  const durations: number[] = [];
  for (let d = branch.minMinutes; d <= 240; d += step) durations.push(d);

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
    <div className="mt-6 space-y-5">
      {/* 1. Ngày */}
      <section>
        <Step n="01" title="Ngày" />
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2">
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
                className={`btn shrink-0 flex-col gap-0 px-3 py-2 ${active ? "on" : ""}`}
              >
                <span className="text-[13px] font-semibold">{d.label}</span>
                <span className={`font-mono text-[11px] font-normal ${active ? "text-dq-cyan" : "text-dq-mut"}`}>
                  {d.day}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {!schedule.open ? (
        <p className="alert warn">Chi nhánh nghỉ ngày này. Vui lòng chọn ngày khác.</p>
      ) : (
        <>
          {/* 2. Thời lượng */}
          <section>
            <Step n="02" title="Thời lượng" />
            <div className="flex flex-wrap gap-2">
              {durations.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDuration(d)}
                  className={`btn font-mono ${d === duration ? "on" : ""}`}
                >
                  {durLabel(d)}
                </button>
              ))}
            </div>
          </section>

          {/* 3. Giờ bắt đầu */}
          <section>
            <Step n="03" title="Giờ bắt đầu" hint="Số nhỏ = số sân còn trống" />
            <div className="space-y-3">
              {PERIODS.map((p) => {
                const list = times.filter((t) => toMin(t) >= p.from && toMin(t) < p.to);
                if (list.length === 0) return null;
                return (
                  <div key={p.label} className="grid grid-cols-[52px_1fr] items-start gap-2">
                    <span className="tag mut pt-2.5">{p.label}</span>
                    <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8 lg:grid-cols-10">
                      {list.map((t) => {
                        const n = freeCount(t);
                        const active = t === start;
                        return (
                          <button
                            key={t}
                            type="button"
                            disabled={n === 0}
                            onClick={() => setStart(t)}
                            className={`relative rounded-[10px] border px-1 py-2 font-mono text-[13px] font-semibold transition ${
                              active
                                ? "border-dq-cyan bg-dq-cyan text-dq-bg shadow-[0_0_16px_rgba(79,195,247,0.45)]"
                                : n === 0
                                  ? "border-dq-line/40 text-dq-mut/35 line-through"
                                  : "border-dq-line bg-dq-bg/40 hover:border-dq-cyan/60"
                            }`}
                          >
                            {t}
                            {n > 0 && (
                              <span
                                className={`absolute -top-1.5 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[9px] ${
                                  active ? "bg-dq-bg text-dq-cyan" : "bg-dq-ok text-dq-bg"
                                }`}
                              >
                                {n}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 4. Chọn sân */}
          {start && (
            <section className="rise">
              <Step n="04" title={`Chọn sân · ${start}–${end}`} />
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {courts.map((c) => {
                  const price = priceFor(c.id, start);
                  const active = c.id === courtId && price !== null;
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        disabled={price === null}
                        onClick={() => setCourtId(c.id)}
                        className={`panel flex w-full items-center justify-between gap-3 text-left transition ${
                          active
                            ? "accent shadow-[0_0_0_1px_rgba(79,195,247,0.6),0_0_24px_rgba(79,195,247,0.25)]"
                            : price === null
                              ? "opacity-40"
                              : "hover:border-dq-cyan/50"
                        }`}
                      >
                        <span>
                          <span className="tag mut block">{c.code}</span>
                          <span className="text-lg font-bold">{c.name}</span>
                          {c.has_camera ? (
                            <span className="mt-1 block text-xs text-dq-cyan">
                              🎥 Có camera ghi hình · +{vnd(c.camera_fee_per_hour)}đ/giờ
                            </span>
                          ) : (
                            <span className="mt-1 block text-xs text-dq-mut">Không camera</span>
                          )}
                        </span>
                        <span className="text-right">
                          {price === null ? (
                            <span className="chip">Hết chỗ</span>
                          ) : (
                            <span className="font-mono text-lg font-semibold">
                              {vnd(price)}
                              <small className="ml-0.5 text-[11px] text-dq-mut">đ</small>
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Lịch tổng quan theo cột sân (máy tính) */}
          <section className="panel hidden md:block">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <p className="tag">Bảng sân · {currentDate?.day}</p>
                <p className="text-xs text-dq-mut">Bấm một ô trống để chọn nhanh sân và giờ</p>
              </div>
              <Legend />
            </div>
            <div className="max-h-[30rem] overflow-auto">
              <table className="w-full border-separate border-spacing-1 text-xs">
                <thead className="sticky top-0 z-10 bg-[#0c1626]">
                  <tr>
                    <th className="w-14 text-left font-mono font-normal text-dq-mut">GIỜ</th>
                    {courts.map((c) => (
                      <th key={c.id} className="py-1 font-mono font-semibold text-dq-cyan">
                        {c.code}
                        {c.has_camera ? <span title="Sân có camera"> 🎥</span> : null}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {times.map((t, i) => (
                    <tr key={t}>
                      <td className="font-mono text-dq-mut">{t}</td>
                      {courts.map((c) => {
                        const cell = c.cells[i];
                        const st: CellState = cell.state === "free" && cell.price === null ? "past" : cell.state;
                        const inSel =
                          c.id === courtId && start && toMin(t) >= toMin(start) && toMin(t) < toMin(start) + duration;
                        return (
                          <td key={c.id} className="p-0">
                            <button
                              type="button"
                              disabled={st !== "free"}
                              onClick={() => pickCell(c.id, t)}
                              className={`w-full rounded-md border px-1 py-1 transition ${
                                inSel
                                  ? "border-dq-cyan bg-dq-cyan font-semibold text-dq-bg"
                                  : STATE_CLASS[st]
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
            <form action={action} className="panel accent rise space-y-4">
              <Step n="05" title="Thông tin người đặt" />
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
              {selectedCourt.has_camera ? (
                <label className="flex items-start gap-2 rounded-xl border border-dq-cyan/40 bg-dq-cyan/5 p-3 text-sm">
                  <input type="checkbox" name="recordingConsent" required className="mt-0.5 accent-dq-cyan" />
                  <span>
                    <b className="text-dq-cyan">🎥 Sân có camera.</b> Tôi đồng ý được ghi hình trên sân này. Camera không tự ghi: tôi
                    nhận một mã điều khiển, chỉ dùng được trong giờ đã đặt, để tự bắt đầu ghi, dừng ghi và chụp ảnh. Video, ảnh chỉ người đặt
                    tải được trên trang vé và tự xóa sau 48 giờ.
                  </span>
                </label>
              ) : null}
              {state.error && (
                <p role="alert" className="alert bad">
                  {state.error}
                </p>
              )}

              {/* Thanh xác nhận: cố định ở đáy màn hình điện thoại */}
              <div className="fixed inset-x-0 bottom-0 z-20 border-t border-dq-line bg-dq-bg/95 p-3 backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:p-0">
                <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {selectedCourt.code} · {currentDate?.day} ·{" "}
                      <span className="font-mono">
                        {start}–{end}
                      </span>
                    </p>
                    {selectedPrice === null ? (
                      <p className="text-sm text-dq-bad">Khung giờ vừa hết trống, chọn lại.</p>
                    ) : (
                      <p className="font-mono text-xl font-semibold text-dq-cyan glow-text">
                        {vnd(selectedPrice)}
                        <small className="ml-0.5 text-xs text-dq-mut">đ</small>
                      </p>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={pending || !requestId || selectedPrice === null}
                    className="btn primary lg shrink-0"
                  >
                    {pending ? "Đang giữ…" : `Giữ sân ${branch.holdMinutes}′`}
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

function Step({ n, title, hint }: { n: string; title: string; hint?: string }) {
  return (
    <div className="mb-2.5 flex items-baseline gap-2">
      <span className="font-mono text-sm font-semibold text-dq-cyan glow-text">{n}</span>
      <h2 className="text-[15px] font-bold">{title}</h2>
      {hint && <span className="text-xs text-dq-mut">· {hint}</span>}
    </div>
  );
}

function Field(props: React.InputHTMLAttributes<HTMLInputElement> & { label: string; name: string }) {
  const { label, ...rest } = props;
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input {...rest} className="field" />
    </label>
  );
}

function Legend() {
  return (
    <div className="flex gap-1.5 text-[11px]">
      {(["free", "held", "sold", "maintenance"] as CellState[]).map((s) => (
        <span
          key={s}
          className={`rounded-md border px-1.5 py-0.5 ${STATE_CLASS[s].replace(/hover:\S+|cursor-pointer/g, "")}`}
        >
          {STATE_LABEL[s]}
        </span>
      ))}
    </div>
  );
}
