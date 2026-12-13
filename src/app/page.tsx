import Link from "next/link";
import { Suspense } from "react";
import { CourtArt, PublicShell } from "@/components/brand";
import { branchDetails, getPublicBranches } from "@/lib/queries";

const vnd = (n: number) => n.toLocaleString("vi-VN");

async function Branches() {
  const branches = await getPublicBranches();
  const data = branches.map((b) => {
    const d = branchDetails(b.id, b.timezone);
    const prices = d.prices.map((p) => p.price_per_hour);
    return {
      ...b,
      minPrice: prices.length ? Math.min(...prices) : null,
      maxPrice: prices.length ? Math.max(...prices) : null,
      hours: d.hours[0] ? `${d.hours[0].open_time}–${d.hours[0].close_time}` : null,
    };
  });
  const totalCourts = data.reduce((s, b) => s + b.court_count, 0);
  const minPrice = Math.min(...data.map((b) => b.minPrice ?? Infinity));

  return (
    <>
      {/* Số liệu nhanh */}
      <section className="mt-10 grid grid-cols-3 gap-3 sm:gap-4">
        <div className="panel">
          <p className="tag">Chi nhánh</p>
          <p className="big">{data.length}</p>
        </div>
        <div className="panel">
          <p className="tag">Sân sẵn sàng</p>
          <p className="big">{totalCourts}</p>
        </div>
        <div className="panel">
          <p className="tag">Giá từ</p>
          <p className="big text-[26px] sm:text-[34px]">
            {Number.isFinite(minPrice) ? vnd(minPrice / 1000) : "—"}
            <small>k/giờ</small>
          </p>
        </div>
      </section>

      {/* Chi nhánh */}
      <section className="mt-12" id="chi-nhanh">
        <p className="tag">Chọn chi nhánh</p>
        <h2 className="mt-1 text-2xl font-extrabold tracking-tight">Ra sân ở đâu hôm nay?</h2>
        {data.length === 0 ? (
          <p className="mt-4 text-dq-mut">Chưa có chi nhánh nào mở bán.</p>
        ) : (
          <ul className="mt-5 grid gap-4 md:grid-cols-2">
            {data.map((b) => (
              <li key={b.id} className="panel accent rise flex flex-col gap-4 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="tag">Chi nhánh {b.code}</p>
                    <h3 className="mt-1 text-xl font-bold">{b.name}</h3>
                    <p className="mt-1 text-sm text-dq-mut">{b.address}</p>
                  </div>
                  <span className="status">
                    <span className="dot pulse" /> Đang mở bán
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <Mini label="Sân" value={String(b.court_count)} />
                  <Mini label="Mở cửa" value={b.hours ?? "—"} />
                  <Mini
                    label="Giá/giờ"
                    value={b.minPrice ? `${vnd(b.minPrice / 1000)}–${vnd((b.maxPrice ?? b.minPrice) / 1000)}k` : "—"}
                  />
                </div>
                <div className="flex gap-2">
                  <Link href={`/${b.slug}/book`} className="btn primary flex-1">
                    Đặt sân ngay →
                  </Link>
                  <Link href={`/${b.slug}`} className="btn">
                    Chi tiết
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[10px] border border-dq-line/80 bg-dq-bg/40 px-2 py-2">
      <p className="text-[10px] text-dq-mut">{label}</p>
      <p className="font-mono text-[15px] font-semibold">{value}</p>
    </div>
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
      <section className="grid items-center gap-8 pt-4 md:grid-cols-[1.25fr_1fr] md:pt-10">
        <div className="rise">
          <p className="tag">Pickleball · Đặt sân online</p>
          <h1 className="mt-3 text-[44px] leading-[0.95] font-extrabold tracking-tight italic sm:text-[64px]">
            VÀO SÂN
            <br />
            <span className="text-dq-cyan glow-text">TRONG 60 GIÂY.</span>
          </h1>
          <p className="mt-5 max-w-md text-[15px] text-dq-mut">
            Xem giờ trống của từng sân, biết trước giá từng khung giờ và giữ chỗ ngay trên điện thoại. Không cần tài
            khoản, không cần gọi điện.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="#chi-nhanh" className="btn primary lg">
              Đặt sân ngay
            </Link>
            <Link href="#cach-dat" className="btn lg">
              Cách đặt sân
            </Link>
          </div>
        </div>
        <div className="relative mx-auto hidden w-full max-w-[300px] md:block">
          <div className="absolute inset-0 -z-10 rounded-full bg-dq-cyan/10 blur-3xl" />
          <CourtArt className="w-full [transform:perspective(900px)_rotateX(28deg)_rotateZ(-8deg)]" />
        </div>
      </section>

      <Suspense fallback={<p className="mt-10 text-center text-xs text-dq-mut">Đang tải …</p>}>
        <Branches />
      </Suspense>

      {/* Cách đặt */}
      <section className="mt-14 mb-6" id="cach-dat">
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
    </PublicShell>
  );
}
