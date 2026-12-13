import type { Metadata } from "next";

export const metadata: Metadata = { title: "Kiosk", robots: { index: false } };

// Màn hình kiosk tại cửa chi nhánh (M4): đầu đọc QR USB giả lập bàn phím,
// danh tính kiosk đã đăng ký quyết định chi nhánh.
export default function KioskPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center bg-zinc-900 px-4 text-center text-white">
      <p className="text-sm font-semibold tracking-wide text-emerald-400">SmartCourt</p>
      <h1 className="mt-2 text-4xl font-bold">Quét vé để vào sân</h1>
      <p className="mt-3 text-zinc-400">Kiosk chưa được kích hoạt (mốc M4).</p>
    </main>
  );
}
