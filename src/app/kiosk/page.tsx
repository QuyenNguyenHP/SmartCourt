import type { Metadata } from "next";
import { Logo } from "@/components/brand";

export const metadata: Metadata = { title: "Kiosk", robots: { index: false } };

// Màn hình kiosk tại cửa chi nhánh (M4): đầu đọc QR USB giả lập bàn phím,
// danh tính kiosk đã đăng ký quyết định chi nhánh.
export default function KioskPage() {
  return (
    <>
      <div className="dq-floor" aria-hidden />
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 text-center">
        <Logo size="lg" />
        <div className="relative mt-10 grid h-56 w-56 place-items-center rounded-3xl border border-dq-cyan/50 shadow-[0_0_40px_rgba(79,195,247,0.25)]">
          <span className="absolute inset-x-6 top-1/2 h-px bg-dq-cyan shadow-[0_0_12px_#4fc3f7]" />
          <span className="font-mono text-sm tracking-[0.4em] text-dq-cyan glow-text">QR</span>
        </div>
        <h1 className="mt-8 text-4xl font-extrabold tracking-tight italic">QUÉT VÉ ĐỂ VÀO SÂN</h1>
        <p className="mt-3 inline-flex items-center gap-2 text-dq-mut">
          <span className="dot off" /> Kiosk chưa được kích hoạt (mốc M4)
        </p>
      </main>
    </>
  );
}
