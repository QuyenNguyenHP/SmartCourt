"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** Đồng hồ đếm ngược thời hạn giữ chỗ. Hết giờ thì tải lại để đọc trạng thái từ máy chủ. */
export function Countdown({ until }: { until: string }) {
  const router = useRouter();
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => {
      const ms = new Date(until).getTime() - Date.now();
      setLeft(Math.max(0, ms));
      if (ms <= 0) router.refresh();
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [until, router]);
  if (left === null) return <span>--:--</span>;
  const s = Math.ceil(left / 1000);
  return (
    <span className="font-mono tabular-nums">
      {String(Math.floor(s / 60)).padStart(2, "0")}:{String(s % 60).padStart(2, "0")}
    </span>
  );
}

/** Tải lại trạng thái đơn định kỳ (ví dụ khi nhân viên vừa xác nhận). */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}

/** Nút sao chép (số tài khoản, nội dung chuyển khoản). */
export function CopyButton({ text, label = "Sao chép" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn sm"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? "Đã chép ✓" : label}
    </button>
  );
}

/** Đồng hồ đếm thời gian đã ghi (00:12:34). */
export function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  if (now === null) return <span className="font-mono tabular-nums">--:--</span>;
  const s = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    <span className="font-mono tabular-nums">
      {s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}
      {p(Math.floor((s % 3600) / 60))}:{p(s % 60)}
    </span>
  );
}
