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
import { AutoRefresh, Countdown } from "./Live";

export const metadata: Metadata = { title: "Đơn đặt sân", robots: { index: false, follow: false } };

const STATUS: Record<BookingStatus, { label: string; cls: string }> = {
  HELD: { label: "Đang giữ chỗ, chờ xác nhận", cls: "bg-amber-100 text-amber-900" },
  CONFIRMED: { label: "Đã xác nhận", cls: "bg-emerald-100 text-emerald-900" },
  CANCELLED: { label: "Đã hủy", cls: "bg-zinc-200 text-zinc-700" },
  EXPIRED: { label: "Hết hạn giữ chỗ", cls: "bg-zinc-200 text-zinc-700" },
};

async function BookingDetail({ params, searchParams }: PageProps<"/booking/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  await connection();
  const token = typeof sp.t === "string" ? sp.t : null;

  // Không phân biệt "không có đơn" và "sai liên kết" để tránh dò mã đơn.
  const booking = verifyBookingToken(id, token) ? getBooking(id) : null;
  if (!booking) {
    return (
      <div className="rounded-2xl border border-zinc-200 bg-white p-6">
        <h1 className="text-xl font-bold">Không mở được đơn</h1>
        <p className="mt-2 text-zinc-600">
          Liên kết không đúng hoặc đã hết hiệu lực. Hãy dùng đúng liên kết được gửi khi đặt sân, hoặc liên hệ chi nhánh.
        </p>
        <Link href="/" className="mt-4 inline-block text-emerald-700 hover:underline">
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
      {held && <AutoRefresh seconds={15} />}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-zinc-500">
            Mã đơn <span className="font-mono font-semibold text-zinc-900">{booking.code}</span>
          </p>
          <span className={`rounded-full px-3 py-1 text-sm font-medium ${status.cls}`}>{status.label}</span>
        </div>

        {held && (
          <div className="mt-4 rounded-xl bg-amber-50 p-4 text-amber-900">
            <p>
              Sân được giữ cho bạn trong <Countdown until={booking.hold_expires_at!} />.
            </p>
            <p className="mt-1 text-sm">
              Nhân viên chi nhánh sẽ liên hệ để xác nhận và hướng dẫn thanh toán. Quá thời hạn, sân sẽ được mở lại cho người khác.
            </p>
          </div>
        )}

        <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-zinc-500">Chi nhánh</dt>
          <dd className="font-medium">{branch.name}</dd>
          <dt className="text-zinc-500">Địa chỉ</dt>
          <dd>{branch.address}</dd>
          <dt className="text-zinc-500">Sân</dt>
          <dd className="font-medium">
            {booking.court_name} ({booking.court_code})
          </dd>
          <dt className="text-zinc-500">Ngày</dt>
          <dd className="font-medium">
            {WEEKDAY_LABEL[start.weekday]}, {formatDateVi(start.date)}
          </dd>
          <dt className="text-zinc-500">Giờ</dt>
          <dd className="font-medium">
            {start.time} – {end.time} ({formatDuration(minutes)})
          </dd>
        </dl>

        <table className="mt-5 w-full text-sm">
          <tbody>
            {groups.map((g) => (
              <tr key={g.from} className="border-t border-zinc-100">
                <td className="py-2">
                  {g.from}–{g.to}
                  <span className="ml-2 text-zinc-500">{formatVnd(g.pph)}/giờ</span>
                </td>
                <td className="py-2 text-right">{formatVnd(g.amount)}</td>
              </tr>
            ))}
            <tr className="border-t border-zinc-300 font-semibold">
              <td className="py-2">Tổng tiền</td>
              <td className="py-2 text-right text-lg">{formatVnd(booking.total_amount)}</td>
            </tr>
          </tbody>
        </table>

        {booking.status === "HELD" && (
          <form action={changeTimeAction} className="mt-4">
            <input type="hidden" name="id" value={booking.id} />
            <input type="hidden" name="t" value={token ?? ""} />
            <button className="rounded-lg border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-50">
              Đổi giờ hoặc sân
            </button>
          </form>
        )}
        {(booking.status === "EXPIRED" || booking.status === "CANCELLED") && (
          <Link
            href={`/${branch.slug}/book?date=${start.date}`}
            className="mt-4 inline-block rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white"
          >
            Đặt lại
          </Link>
        )}
      </div>

      <div className="rounded-2xl border border-zinc-200 bg-white p-5 text-sm text-zinc-600">
        <h2 className="font-semibold text-zinc-900">Chính sách</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Đơn chỉ có hiệu lực sau khi chi nhánh xác nhận.</li>
          <li>Đổi giờ miễn phí trước khi xác nhận. Sau xác nhận, liên hệ chi nhánh để đổi hoặc hủy.</li>
          <li>Chính sách hủy, hoàn tiền và trời mưa: chi nhánh sẽ cập nhật.</li>
        </ul>
        {branch.hotline && (
          <p className="mt-3">
            Hotline:{" "}
            <a href={`tel:${branch.hotline}`} className="font-semibold text-emerald-700">
              {branch.hotline}
            </a>
          </p>
        )}
        <p className="mt-3 text-xs text-zinc-500">Lưu lại liên kết của trang này để xem đơn sau.</p>
      </div>
    </div>
  );
}

export default function BookingPage(props: PageProps<"/booking/[id]">) {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-4 py-8">
      <p className="mb-3 text-sm font-semibold tracking-wide text-emerald-700">SmartCourt</p>
      <Suspense fallback={<p className="text-zinc-500">Đang tải đơn…</p>}>
        <BookingDetail {...props} />
      </Suspense>
    </main>
  );
}
