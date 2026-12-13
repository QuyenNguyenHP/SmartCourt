import Link from "next/link";
import { Suspense } from "react";
import { CourtArt, PublicShell } from "@/components/brand";
import { branchDetails, getPublicBranches } from "@/lib/queries";
import { BranchIntro } from "./BranchIntro";
import { Lookup } from "./Lookup";

async function Choices() {
  const [branch] = await getPublicBranches();
  if (!branch) return <p className="mt-6">Hiện chưa có sân mở bán.</p>;
  const prices = branchDetails(branch.id, branch.timezone).prices.map(p => p.price_per_hour);
  return (
    <>
      <div className="mt-7 flex flex-wrap gap-3">
        <Link href={`/${branch.slug}/book`} className="btn primary lg">Đặt sân</Link>
        <Link href={`/${branch.slug}/chat`} className="btn lg">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <path d="M7 18l-4 3V7a4 4 0 014-4h10a4 4 0 014 4v7a4 4 0 01-4 4H7Z"/><path d="M7 9h10M7 13h6"/>
          </svg>
          Chat đặt sân
        </Link>
      </div>
      <p className="mt-5 text-sm text-dq-mut">{branch.court_count} sân
        {prices.length > 0 && ` · Giá từ ${Math.min(...prices).toLocaleString("vi-VN")} ₫/giờ`}
      </p>
    </>
  );
}

const STEPS = [
  { n: "01", t: "Chọn giờ", d: "Xem lịch trống từng sân theo thời gian thực." },
  { n: "02", t: "Giữ sân", d: "Sân được giữ riêng cho bạn trong 10 phút." },
  { n: "03", t: "Ra sân", d: "Nhận xác nhận, đến sân và bắt đầu trận đấu." },
];

export default function Home() {
  return (
    <PublicShell wide>
      {/* Hero */}
      <section className="grid items-center gap-8 overflow-x-clip pt-4 md:grid-cols-[1.25fr_1fr] md:pt-10">
        <div className="rise">
          <p className="tag">Pickleball · Đặt sân online</p>
          <h1 className="mt-3 text-[44px] leading-[0.95] font-extrabold tracking-tight italic sm:text-[64px]">
            VÀO SÂN
            <br />
            <span className="text-dq-cyan glow-text">TRONG 60 GIÂY.</span>
          </h1>
          <p className="mt-5 max-w-md text-[15px] text-dq-mut">
            Tự chọn giờ trên lịch hoặc nhắn cho trợ lý để tìm sân trống và nhận báo giá.
          </p>
          <Suspense fallback={<p>Đang tải lịch…</p>}><Choices /></Suspense>
        </div>
        <div className="relative mx-auto hidden w-full max-w-[300px] md:block">
          <div className="absolute inset-0 -z-10 rounded-full bg-dq-cyan/10 blur-3xl" />
          <CourtArt className="w-full [transform:perspective(900px)_rotateX(28deg)_rotateZ(-8deg)]" />
        </div>
      </section>

      <Lookup />

      {/* Cách đặt */}
      <section className="mt-14" id="cach-dat">
        <p className="tag">3 bước</p>
        <h2 className="mt-1 text-2xl font-extrabold tracking-tight">Đặt sân nhanh như một cú dink</h2>
        <ol className="mt-5 grid gap-4 sm:grid-cols-3">
          {STEPS.map((s) => (
            <li key={s.n} className="panel">
              <p className="font-mono text-3xl font-semibold text-dq-cyan glow-text">{s.n}</p>
              <p className="mt-2 font-bold">{s.t}</p>
              <p className="mt-1 text-sm text-dq-mut">{s.d}</p>
            </li>
          ))}
        </ol>
      </section>

      <Suspense fallback={<p className="py-10 text-center text-xs text-dq-mut">Đang tải …</p>}>
        <BranchIntro />
      </Suspense>
    </PublicShell>
  );
}
