import Link from "next/link";

/** Logo chữ SmartCourt: biểu tượng sân thu nhỏ + chữ in hoa. */
export function Logo({ href = "/", size = "md" }: { href?: string; size?: "md" | "lg" }) {
  const lg = size === "lg";
  return (
    <Link href={href} className="group inline-flex items-center gap-2.5" aria-label="SmartCourt">
      <svg
        viewBox="0 0 28 40"
        className={`${lg ? "h-9" : "h-7"} w-auto text-dq-cyan drop-shadow-[0_0_6px_rgba(79,195,247,0.6)]`}
        aria-hidden
      >
        <rect x="1" y="1" width="26" height="38" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
        <line x1="1" y1="20" x2="27" y2="20" stroke="currentColor" strokeWidth="2.5" />
        <line x1="1" y1="14" x2="27" y2="14" stroke="currentColor" strokeWidth="1" opacity=".7" />
        <line x1="1" y1="26" x2="27" y2="26" stroke="currentColor" strokeWidth="1" opacity=".7" />
        <line x1="14" y1="1" x2="14" y2="14" stroke="currentColor" strokeWidth="1" opacity=".7" />
        <line x1="14" y1="26" x2="14" y2="39" stroke="currentColor" strokeWidth="1" opacity=".7" />
        <circle cx="20" cy="8" r="2.6" className="fill-dq-ok" />
      </svg>
      <span className={`${lg ? "text-xl" : "text-base"} font-extrabold tracking-tight italic`}>
        SMART<span className="text-dq-cyan">COURT</span>
      </span>
    </Link>
  );
}

/**
 * Sân pickleball nhìn từ trên (tỉ lệ 20 × 44 ft, vạch kitchen 7 ft), nét cyan phát sáng,
 * có bóng di chuyển qua lại.
 */
export function CourtArt({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 440" className={className} aria-hidden>
      <defs>
        <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="2.5" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <linearGradient id="surface" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4fc3f7" stopOpacity=".10" />
          <stop offset="1" stopColor="#4fc3f7" stopOpacity=".02" />
        </linearGradient>
      </defs>
      <g stroke="#4fc3f7" fill="none" filter="url(#glow)">
        <rect x="10" y="10" width="220" height="420" fill="url(#surface)" strokeWidth="2" />
        {/* kitchen (non-volley zone) */}
        <rect x="10" y="143" width="220" height="154" fill="#4fc3f7" fillOpacity=".06" strokeWidth="1.5" />
        <line x1="120" y1="10" x2="120" y2="143" strokeWidth="1.5" />
        <line x1="120" y1="297" x2="120" y2="430" strokeWidth="1.5" />
        {/* lưới */}
        <line x1="2" y1="220" x2="238" y2="220" strokeWidth="3" />
      </g>
      <line x1="2" y1="220" x2="238" y2="220" stroke="#e6f1ff" strokeOpacity=".5" strokeDasharray="2 4" />
      {/* bóng */}
      <g style={{ animation: "dq-ball 3.2s ease-in-out infinite", ["--dx" as string]: "-70px", ["--dy" as string]: "250px" }}>
        <circle cx="160" cy="80" r="7" fill="#3ddc97" filter="url(#glow)" />
      </g>
      <text x="120" y="182" textAnchor="middle" className="fill-dq-cyan font-mono" fontSize="9" letterSpacing="2" opacity=".7">
        KITCHEN
      </text>
      <text x="120" y="268" textAnchor="middle" className="fill-dq-cyan font-mono" fontSize="9" letterSpacing="2" opacity=".7">
        KITCHEN
      </text>
    </svg>
  );
}

export function SiteHeader({ right }: { right?: React.ReactNode }) {
  return (
    <header className="relative z-10 border-b border-dq-line/70 bg-dq-bg/60 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
        <Logo />
        <div className="flex items-center gap-2">
          {right ?? (
            <>
              <Link href="/" className="btn sm">
                Chi nhánh
              </Link>
              <Link href="/admin" className="btn sm primary" title="Trang quản trị (cần đăng nhập)">
                Quản trị
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="relative z-10 mt-auto border-t border-dq-line/70">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-xs text-dq-mut">
        <span>© SmartCourt · Chuỗi sân Pickleball</span>
        <span className="font-mono">GMT+7 · VND</span>
      </div>
    </footer>
  );
}

/** Khung trang khách: nền lưới sân + header + footer. */
export function PublicShell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <>
      <div className="dq-floor" aria-hidden />
      <SiteHeader />
      <main className={`relative z-10 mx-auto w-full flex-1 px-4 py-6 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>{children}</main>
      <SiteFooter />
    </>
  );
}
