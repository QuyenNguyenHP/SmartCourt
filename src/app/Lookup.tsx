"use client";

import { useActionState, useEffect, useRef } from "react";
import { formatDateVi, formatVnd } from "@/lib/time";
import { findTicket } from "./lookup-action";

const labels = {
  HELD: "Đang giữ chỗ · Chờ thanh toán",
  CONFIRMED: "Đã xác nhận",
  EXPIRED: "Hết hạn giữ chỗ",
  CANCELLED: "Đã hủy",
};

export function Lookup() {
  const [result, action, pending] = useActionState(findTicket, null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function scan() {
      const match = location.hash.match(/^#tra-cuu=([A-Z0-9-]{7,32})$/i);
      const field = input.current;
      if (!match || !field?.form) return;
      field.value = match[1];
      history.replaceState(history.state, "", location.pathname + location.search + "#tra-cuu");
      field.form.requestSubmit();
      field.closest("section")?.scrollIntoView({ block: "start" });
    }
    scan();
    window.addEventListener("hashchange", scan);
    return () => window.removeEventListener("hashchange", scan);
  }, []);
  const ticket = result?.ticket;
  return (
    <section className="panel accent mt-10 scroll-mt-6" id="tra-cuu">
      <form action={action} className="grid items-center gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="booking-code" className="text-xl font-bold">Tra cứu mã đặt sân</label>
          <p className="mt-1 text-sm text-dq-mut">Nhập mã trên vé để xem lại lịch và trạng thái đặt sân.</p>
        </div>
        <div className="flex gap-2">
          <input ref={input} name="code" id="booking-code" className="field min-w-0 flex-1 font-mono uppercase"
            placeholder="VD A-K7M2PX" maxLength={32} autoCapitalize="characters" autoComplete="off" required />
          <button className="btn primary" disabled={pending}>{pending ? "Đang tìm…" : "Tra cứu"}</button>
        </div>
      </form>
      <div aria-live="polite">
        {!pending && result?.error && <p className="alert warn mt-4">{result.error}</p>}
        {!pending && ticket && (
          <div className="mt-5 border-t border-dashed border-dq-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b className="font-mono text-lg tracking-wider text-dq-cyan">{ticket.code}</b>
              <span className="status">{labels[ticket.status]}</span>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
              <div><dt className="tag">Sân</dt><dd>{ticket.venue} · {ticket.court} ({ticket.courtCode})</dd></div>
              <div><dt className="tag">Ngày chơi</dt><dd>{formatDateVi(ticket.date)}</dd></div>
              <div><dt className="tag">Giờ chơi</dt><dd>{ticket.start} – {ticket.end}</dd></div>
              <div><dt className="tag">Tổng tiền</dt><dd>{formatVnd(ticket.total)}</dd></div>
            </dl>
          </div>
        )}
      </div>
    </section>
  );
}
