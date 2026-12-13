import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getPublicBranch } from "@/lib/queries";
import { formatVnd, WEEKDAY_LABEL } from "@/lib/time";

async function Branch({ params }: { params: Promise<{ branch: string }> }) {
  const { branch: slug } = await params;
  const data = await getPublicBranch(slug);
  if (!data) notFound();
  const { branch, courts, hours, prices } = data;

  // Gộp các ngày có cùng giờ mở cửa.
  const sameHours = hours.every((h) => h.open_time === hours[0]?.open_time && h.close_time === hours[0]?.close_time);

  return (
    <>
      <h1 className="text-3xl font-bold">{branch.name}</h1>
      <p className="mt-1 text-zinc-600">{branch.address}</p>

      <Link
        href={`/${branch.slug}/book`}
        className="mt-6 inline-block rounded-xl bg-emerald-700 px-6 py-3 text-lg font-semibold text-white hover:bg-emerald-800"
      >
        Đặt sân
      </Link>

      <section className="mt-8 grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-zinc-200 bg-white p-5">
          <h2 className="font-semibold">Giờ mở cửa</h2>
          {sameHours && hours[0] ? (
            <p className="mt-2 text-zinc-700">
              Mỗi ngày {hours[0].open_time} – {hours[0].close_time}
            </p>
          ) : (
            <ul className="mt-2 space-y-1 text-sm text-zinc-700">
              {hours.map((h) => (
                <li key={h.weekday}>
                  {WEEKDAY_LABEL[h.weekday]}: {h.open_time} – {h.close_time}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-sm text-zinc-500">
            {courts.length} sân · đặt tối thiểu {branch.min_booking_minutes} phút, bước {branch.slot_minutes} phút
          </p>
        </div>
        <div className="rounded-2xl border border-zinc-200 bg-white p-5">
          <h2 className="font-semibold">Bảng giá</h2>
          <ul className="mt-2 space-y-1 text-zinc-700">
            {prices
              .filter((p) => p.court_id === null && p.weekday === null)
              .map((p) => (
                <li key={p.start_time} className="flex justify-between gap-4">
                  <span>
                    {p.start_time} – {p.end_time}
                  </span>
                  <span className="font-medium">{formatVnd(p.price_per_hour)}/giờ</span>
                </li>
              ))}
          </ul>
        </div>
      </section>
    </>
  );
}

export default function BranchPage(props: PageProps<"/[branch]">) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
      <Link href="/" className="text-sm text-emerald-700 hover:underline">
        ← Tất cả chi nhánh
      </Link>
      <div className="mt-4">
        <Suspense fallback={<p className="text-zinc-500">Đang tải…</p>}>
          <Branch params={props.params} />
        </Suspense>
      </div>
    </main>
  );
}
