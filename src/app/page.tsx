import Link from "next/link";
import { Suspense } from "react";
import { getPublicBranches } from "@/lib/queries";

async function BranchList() {
  const branches = await getPublicBranches();
  if (branches.length === 0) {
    return <p className="text-zinc-500">Chưa có chi nhánh nào mở bán.</p>;
  }
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {branches.map((b) => (
        <li key={b.id} className="rounded-2xl border border-zinc-200 bg-white p-5">
          <h2 className="text-lg font-semibold">{b.name}</h2>
          <p className="mt-1 text-sm text-zinc-500">{b.address}</p>
          <p className="mt-1 text-sm text-zinc-600">{b.court_count} sân</p>
          <div className="mt-4 flex gap-2">
            <Link
              href={`/${b.slug}/book`}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              Đặt sân
            </Link>
            <Link href={`/${b.slug}`} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-50">
              Xem chi nhánh
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
      <p className="text-sm font-semibold tracking-wide text-emerald-700">SmartCourt</p>
      <h1 className="mt-1 text-3xl font-bold">Đặt sân Pickleball</h1>
      <p className="mt-2 mb-8 text-zinc-600">Chọn chi nhánh, chọn giờ trống và giữ sân trong vài bước.</p>
      <Suspense fallback={<p className="text-zinc-500">Đang tải chi nhánh…</p>}>
        <BranchList />
      </Suspense>
    </main>
  );
}
