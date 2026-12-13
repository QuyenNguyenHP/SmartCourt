"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { LookupPass } from "@/components/LookupPass";
import { ask, checkTicket, reserve } from "./actions";
import type { Offer } from "@/lib/chat";
import { formatDateVi } from "@/lib/time";

type Answer = Awaited<ReturnType<typeof ask>>;
type Receipt = Extract<Awaited<ReturnType<typeof reserve>>, { ticket: object }>;

function Confirmation({ receipt }: { receipt: Receipt }) {
  const { ticket, mock, qr } = receipt;
  const [status, setStatus] = useState<Awaited<ReturnType<typeof checkTicket>>>();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const current = await checkTicket(ticket.bookingId, ticket.token);
        if (stopped) return;
        setStatus(current);
        setOffline(false);
        if (current?.status === "EXPIRED") {
          timer = setTimeout(refresh, 30000);
          return;
        }
        if (current?.status !== "HELD") return;
      } catch { setOffline(true); }
      if (!stopped) timer = setTimeout(refresh, 5000);
    }
    void refresh();
    return () => { stopped = true; clearTimeout(timer); };
  }, [ticket]);
  const waiting = status === undefined || status?.status === "HELD";
  return (
    <section className="panel accent space-y-3" aria-live="polite">
      <p className="tag">Đơn {ticket.code}</p>
      {offline ? <p>Đang kết nối lại để kiểm tra thanh toán…</p> :
       waiting ? <>
        <p>Mình đã giữ sân cho bạn. {mock ? "Đang ở chế độ thử, vui lòng không chuyển tiền." :
          qr ? "Bạn quét mã để thanh toán nhé." : "Mở đơn để lấy mã chuyển khoản nhé."} Mình sẽ cập nhật kết quả tại đây.</p>
        {qr && <Image unoptimized src={qr} alt="Mã VietQR thanh toán" width={240} height={240} className="mx-auto rounded-xl" />}
      </> : status?.status === "CONFIRMED" ?
        <p className="font-bold text-dq-cyan">{status.paid && (status.mock ? "Đã ghi nhận thanh toán giả lập. " : "Đã nhận đủ tiền. ")}Lịch đặt sân của bạn đã được xác nhận!</p> :
        <p>{status?.status === "EXPIRED" ? "Đã hết thời gian giữ sân." : status?.status === "CANCELLED" ? "Đơn đã hủy." : "Chưa thể kiểm tra đơn."} Nếu đã chuyển tiền, hãy liên hệ nhân viên để đối soát.</p>}
      {status?.lookup && <LookupPass code={ticket.code} qr={status.lookup} />}
      <a className="btn primary" target="_blank" rel="noopener noreferrer" href={ticket.href}>{waiting ? "Mở đơn và thanh toán ↗" : "Xem đơn ↗"}</a>
    </section>
  );
}

export function Chat({ slug, requestId, ai }: { slug: string; requestId: string; ai: boolean }) {
  const [messages,setMessages] = useState<string[]>([]);
  const [answer,setAnswer] = useState<Answer>();
  const [selected,setSelected] = useState<Offer>();
  const [receipt,setReceipt] = useState<Receipt>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [input,setInput] = useState("");
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages,selected,receipt]);

  async function send(text: string) {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError("");
    setSelected(undefined);
    try {
      const next = await ask(slug,text.trim(),answer?.state);
      setMessages(old => [...old,text,next.message]);
      setAnswer(next);
      setInput("");
    } catch { setError("Chưa tra được lịch. Bạn thử lại nhé."); }
    finally { setBusy(false); }
  }

  return (
    <div className="panel space-y-4">
      <div ref={log} role="log" className="max-h-[42dvh] space-y-3 overflow-y-auto pr-1 text-sm leading-relaxed">
        <p>Chào bạn! Bạn muốn chơi ngày nào, lúc mấy giờ và trong bao lâu?</p>
        {messages.map((m,i) => <p key={i} className={i%2 ? "" : "ml-auto w-fit max-w-[90%] rounded-2xl rounded-br-sm bg-dq-cyan/15 px-4 py-2 break-words"}>{m}</p>)}
        {selected && <p className="font-bold text-dq-cyan">{formatDateVi(selected.date)} · {selected.label}</p>}
      </div>
      {!messages.length && <div className="flex flex-wrap gap-2">
        {["Mai 18h trong 90 phút","Giá sân hôm nay","Giờ mở cửa"].map(s =>
          <button key={s} className="btn sm" disabled={busy} onClick={() => send(s)}>{s}</button>)}
      </div>}
      {receipt ? <Confirmation receipt={receipt} /> : selected ?
        <form className="space-y-3" onSubmit={async e => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            const result = await reserve(slug,selected,new FormData(e.currentTarget),requestId);
            if (result.ticket) setReceipt(result);
            else setError(result.error);
          } catch { setError("Mất kết nối. Bấm giữ sân lại để kiểm tra đơn."); }
          finally { setBusy(false); }
        }}>
          <input className="field" name="name" aria-label="Họ tên" autoComplete="name" placeholder="Họ tên" required maxLength={80} />
          <input className="field" name="phone" aria-label="Số điện thoại" type="tel" autoComplete="tel" placeholder="Số điện thoại" required />
          {selected.camera && <label className="block text-sm"><input required type="checkbox" name="consent" /> Tôi đồng ý được ghi hình trên sân này. Camera chỉ ghi khi khách bật.</label>}
          <div className="flex flex-wrap gap-2">
            <button className="btn primary" disabled={busy}>{busy ? "Đang giữ sân…" : "Giữ sân và thanh toán"}</button>
            <button className="btn" type="button" disabled={busy} onClick={() => {setSelected(undefined); setError("");}}>Chọn lại</button>
          </div>
        </form> :
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            {answer?.offers.map(o => <button key={o.id+o.start} disabled={busy} className="rounded-xl border border-dq-line p-3 text-left text-sm hover:border-dq-cyan" onClick={() => setSelected(o)}>{o.label}</button>)}
          </div>
          <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void send(input); }}>
            <input className="field min-w-0 flex-1" aria-label="Tin nhắn" placeholder="Ví dụ, mai 19h chơi 1 tiếng" value={input} onChange={e => setInput(e.target.value)} maxLength={500} disabled={busy} />
            <button className="btn primary" disabled={busy || !input.trim()}>{busy ? "Đang tra…" : "Gửi"}</button>
          </form>
          <p className="text-xs text-dq-mut">{ai ? "Tin nhắn được xử lý bằng AI. " : "Tra cứu theo từ khóa. "}Chỉ nhập thông tin cá nhân ở bước giữ sân.</p>
        </>}
      {error && <p className="alert warn" role="alert">{error}</p>}
    </div>
  );
}
