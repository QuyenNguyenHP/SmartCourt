import { expireHolds } from "./booking";

const g = globalThis as unknown as { __smartcourtJobs?: NodeJS.Timeout };

/** Tác vụ nền chạy trong tiến trình máy chủ. Hiện có: giải phóng giữ chỗ hết hạn mỗi 30 giây. */
export function startJobs() {
  if (g.__smartcourtJobs) return;
  const tick = () => {
    try {
      const n = expireHolds();
      if (n > 0) console.log(`[jobs] Đã giải phóng ${n} đơn giữ chỗ hết hạn`);
    } catch (err) {
      console.error("[jobs] expireHolds lỗi:", err);
    }
  };
  tick();
  g.__smartcourtJobs = setInterval(tick, 30_000);
  g.__smartcourtJobs.unref?.();
}
