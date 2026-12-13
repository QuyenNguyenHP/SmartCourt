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
