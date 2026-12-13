import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "600", "800"],
});

const mono = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "600"],
});

export const metadata: Metadata = {
  title: { default: "SmartCourt · Đặt sân Pickleball", template: "%s · SmartCourt" },
  description: "Đặt sân Pickleball trực tuyến tại chuỗi SmartCourt. Xem giờ trống, giữ sân trong 10 giây.",
};

export const viewport: Viewport = { themeColor: "#070d17" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" className={`${inter.variable} ${mono.variable} h-full antialiased`}>
      <body className="relative flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
