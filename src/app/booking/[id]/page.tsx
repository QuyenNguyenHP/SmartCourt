import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import type { Metadata } from "next";
import { getBooking, verifyBookingToken, type BookingStatus } from "@/lib/booking";
import {
  formatDateVi,
  formatDuration,
  formatVnd,
  minutesToTime,
  timeToMinutes,
  utcToLocal,
  WEEKDAY_LABEL,
} from "@/lib/time";
import { changeTimeAction } from "./actions";
import { PublicShell } from "@/components/brand";
import { AutoRefresh, Countdown } from "./Live";
import { PaymentPanel } from "./PaymentPanel";
import { CameraPanel } from "./CameraPanel";
import { LookupPass } from "@/components/LookupPass";
import { lookupQR } from "@/lib/lookup-qr";
import { currentRecording } from "@/lib/camera";

export const metadata: Metadata = { title: "Đơn đặt sân", robots: { index: false, follow: false } };

const STATUS: Record<BookingStatus, { label: string; dot: string }> = {
  HELD: { label: "Đang giữ chỗ · chờ thanh toán", dot: "warn pulse" },
  CONFIRMED: { label: "Đã xác nhận", dot: "" },
  CANCELLED: { label: "Đã hủy", dot: "off" },
  EXPIRED: { label: "Hết hạn giữ chỗ", dot: "off" },
};

async function BookingDetail({ params, searchParams }: PageProps<"/booking/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  await connection();
  const token = typeof sp.t === "string" ? sp.t : null;

  // Không phân biệt "không có đơn" và "sai liên kết" để tránh dò mã đơn.
  const booking = verifyBookingToken(id, token) ? getBooking(id) : null;
  if (!booking) {
    return (
      <div className="panel p-6">
        <p className="tag text-dq-bad">Lỗi liên kết</p>
        <h1 className="mt-1 text-xl font-bold">Không mở được đơn</h1>
        <p className="mt-2 text-dq-mut">
          Liên kết không đúng hoặc đã hết hiệu lực. Hãy dùng đúng liên kết được gửi khi đặt sân, hoặc liên hệ chi nhánh.
        </p>
        <Link href="/" className="btn mt-4">
          Về trang chủ
        </Link>
      </div>
    );
  }

  const { branch } = booking;
  const start = utcToLocal(booking.starts_at, branch.timezone);
  const end = utcToLocal(booking.ends_at, branch.timezone);
  const minutes = (new Date(booking.ends_at).getTime() - new Date(booking.starts_at).getTime()) / 60000;
  const status = STATUS[booking.status];
  const held = booking.status === "HELD" && booking.hold_expires_at;
  const cameraLive = booking.status === "CONFIRMED" && !!currentRecording(booking.id);

  // Gộp các ô liền nhau cùng đơn giá để hiển thị gọn.
  const step = branch.slot_minutes;
  const groups: { from: string; to: string; pph: number; amount: number }[] = [];
  for (const s of booking.snapshot.slots) {
    const last = groups.at(-1);
    const to = minutesToTime(timeToMinutes(s.local) + step);
    if (last && last.pph === s.price_per_hour && last.to === s.local) {
      last.to = to;
      last.amount += s.price;
    } else groups.push({ from: s.local, to, pph: s.price_per_hour, amount: s.price });
  }

  return (
    <div className="space-y-4">
      {held && <AutoRefresh seconds={5} />}
      {cameraLive && <AutoRefresh seconds={30} />}

      {/* Vé */}
      <article className="panel accent rise overflow-hidden p-0">
        <header className="flex items-center justify-between gap-3 border-b border-dq-line px-5 py-4">
          <div>
            <p className="tag">Vé đặt sân · {branch.name}</p>
            <p className="mt-0.5 font-mono text-lg font-semibold tracking-wider">{booking.code}</p>
          </div>
          <span className="status">
            <span className={`dot ${status.dot}`} /> {status.label}
          </span>
        </header>

        <div className="grid grid-cols-[1fr_auto] items-end gap-4 px-5 py-5">
          <div>
            <p className="tag mut">{WEEKDAY_LABEL[start.weekday]} · {formatDateVi(start.date)}</p>
            <p className="mt-1 font-mono text-[40px] leading-none font-semibold sm:text-5xl">
              {start.time}
              <span className="text-dq-mut">→</span>
              {end.time}
            </p>
            <p className="mt-2 text-sm text-dq-mut">{formatDuration(minutes)}</p>
          </div>
          <div className="rounded-xl border border-dq-cyan/50 px-4 py-3 text-center shadow-[0_0_20px_rgba(79,195,247,0.2)]">
            <p className="tag">Sân</p>
            <p className="font-mono text-3xl font-semibold text-dq-cyan glow-text">{booking.court_code}</p>
          </div>
        </div>

        {held && (
          <div className="mx-5 mb-5 rounded-xl border border-dq-warn/40 bg-dq-warn/5 p-4">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm text-dq-warn">Sân đang được giữ cho bạn</p>
              <p className="font-mono text-3xl font-semibold text-dq-warn">
                <Countdown until={booking.hold_expires_at!} />
              </p>
            </div>
            <p className="mt-1 text-xs text-dq-mut">
              Chuyển khoản trước khi hết giờ để giữ sân. Hết giờ, sân sẽ mở lại cho người khác.
            </p>
          </div>
        )}
        {held && <PaymentPanel bookingId={booking.id} token={token ?? ""} failed={sp.pay_error === "1"} />}
        {booking.status === "CONFIRMED" && (
          <div className="mx-5 mb-5">
            <LookupPass code={booking.code} qr={await lookupQR(booking.code)} />
          </div>
        )}
        {booking.status === "CONFIRMED" && (
          <CameraPanel bookingId={booking.id} token={token ?? ""} startsAt={booking.starts_at} endsAt={booking.ends_at} />
        )}

        {/* đường xé vé */}
        <div className="relative border-t border-dashed border-dq-line">
          <span className="absolute -top-3 -left-3 h-6 w-6 rounded-full bg-dq-bg" />
          <span className="absolute -top-3 -right-3 h-6 w-6 rounded-full bg-dq-bg" />
        </div>

        <div className="px-5 py-4">
          <table className="dq-table">
            <tbody>
              {groups.map((g) => (
                <tr key={g.from}>
                  <td className="font-mono">
                    {g.from}–{g.to}
                  </td>
                  <td>{formatVnd(g.pph)}/giờ</td>
                  <td className="v">{formatVnd(g.amount)}</td>
                </tr>
              ))}
              <tr className="total">
                <td colSpan={2}>Tổng tiền</td>
                <td className="v text-lg text-dq-cyan">{formatVnd(booking.total_amount)}</td>
              </tr>
            </tbody>
          </table>

          <div className="mt-4 space-y-0">
            <div className="row">
              Địa chỉ <span className="text-right text-dq-txt">{branch.address}</span>
            </div>
            <div className="row">
              Sân <span className="text-dq-txt">{booking.court_name} ({booking.court_code})</span>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {booking.status === "HELD" && (
              <form action={changeTimeAction}>
                <input type="hidden" name="id" value={booking.id} />
                <input type="hidden" name="t" value={token ?? ""} />
                <button className="btn">Đổi giờ hoặc sân</button>
              </form>
            )}
            {(booking.status === "EXPIRED" || booking.status === "CANCELLED") && (
              <Link href={`/${branch.slug}/book?date=${start.date}`} className="btn primary">
                Đặt lại
              </Link>
            )}
            {branch.hotline && (
              <a href={`tel:${branch.hotline}`} className="btn">
                Gọi {branch.hotline}
              </a>
            )}
          </div>
        </div>
      </article>

      <section className="panel text-sm">
        <p className="tag">Chính sách</p>
        <ul className="mt-2 space-y-1.5 text-dq-mut">
          <li>· Đơn có hiệu lực khi đã chuyển khoản thành công hoặc chi nhánh xác nhận.</li>
          <li>· Đổi giờ miễn phí trước khi xác nhận. Sau xác nhận, liên hệ chi nhánh để đổi hoặc hủy.</li>
          <li>· Chính sách hủy, hoàn tiền và trời mưa: chi nhánh sẽ cập nhật.</li>
        </ul>
        <p className="mt-3 text-xs text-dq-mut">Lưu lại liên kết của trang này để xem đơn sau.</p>
      </section>
    </div>
  );
}

export default function BookingPage(props: PageProps<"/booking/[id]">) {
  return (
    <PublicShell>
      <div className="mx-auto max-w-xl">
        <Suspense fallback={<p className="text-center text-xs text-dq-mut">Đang tải …</p>}>
          <BookingDetail {...props} />
        </Suspense>
      </div>
    </PublicShell>
  );
}
