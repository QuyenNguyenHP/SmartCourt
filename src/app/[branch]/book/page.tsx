import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import type { Metadata } from "next";
import { expireHolds } from "@/lib/booking";
import { newId } from "@/lib/crypto";
import { BOOKING_WINDOW_DAYS, daySchedule, getBranchBySlug } from "@/lib/schedule";
import { addDays, isValidDate, localNow, WEEKDAY_SHORT, weekdayOf } from "@/lib/time";
import { BookingPicker } from "./BookingPicker";
import { PublicShell } from "@/components/brand";

export const metadata: Metadata = { title: "Đặt sân" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

async function Book({ params, searchParams }: { params: Promise<{ branch: string }>; searchParams: Promise<SP> }) {
  const [{ branch: slug }, sp] = await Promise.all([params, searchParams]);
  await connection();
  const branch = getBranchBySlug(slug, { publicOnly: true });
  if (!branch) notFound();

  expireHolds();
  const today = localNow(branch.timezone).date;
  const lastDay = addDays(today, BOOKING_WINDOW_DAYS - 1);
  const requested = one(sp.date);
  const date = isValidDate(requested) && requested >= today && requested <= lastDay ? requested : today;

  const dates = Array.from({ length: BOOKING_WINDOW_DAYS }, (_, i) => {
    const d = addDays(today, i);
    const [, mm, dd] = d.split("-");
    return { date: d, label: i === 0 ? "Hôm nay" : i === 1 ? "Ngày mai" : WEEKDAY_SHORT[weekdayOf(d)], day: `${dd}/${mm}` };
  });

  const utm = Object.fromEntries(
    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].flatMap((k) =>
      one(sp[k]) ? [[k, one(sp[k]).slice(0, 100)]] : [],
    ),
  );

  return (
    <>
      <Link href={`/${branch.slug}`} className="text-sm text-dq-mut hover:text-dq-cyan">
        ← {branch.name}
      </Link>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="tag">Chi nhánh {branch.code} · Đặt sân</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight italic sm:text-4xl">CHỌN GIỜ ĐÁNH</h1>
        </div>
        <span className="status">
          <span className="dot pulse" /> Lịch cập nhật mỗi 15 giây
        </span>
      </div>
      <BookingPicker
        branch={{
          slug: branch.slug,
          slotMinutes: branch.slot_minutes,
          minMinutes: branch.min_booking_minutes,
          holdMinutes: branch.hold_minutes,
          hotline: branch.hotline,
        }}
        dates={dates}
        schedule={daySchedule(branch, date)}
        initial={{ start: one(sp.start), duration: Number(one(sp.dur)) || 0, court: one(sp.court) }}
        utm={utm}
        requestId={newId(16)}
      />
    </>
  );
}

export default function BookPage(props: PageProps<"/[branch]/book">) {
  return (
    <PublicShell wide>
      <div className="pb-32 sm:pb-0">
        <Suspense fallback={<p className="text-center text-xs text-dq-mut">Đang tải lịch …</p>}>
          <Book params={props.params} searchParams={props.searchParams} />
        </Suspense>
      </div>
    </PublicShell>
  );
}
