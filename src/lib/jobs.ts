import { expireHolds } from "./booking";
import { pollPendingPayments } from "./payments";
import { recordingTick } from "./recording";

const g = globalThis as unknown as { __smartcourtJobs?: NodeJS.Timeout; __smartcourtPolling?: boolean };

/**
 * Tác vụ nền chạy trong tiến trình máy chủ, mỗi 30 giây:
 *  - giải phóng giữ chỗ hết hạn;
 *  - tra cứu các khoản chuyển khoản còn chờ qua API payOS (dự phòng khi mất webhook);
 *  - bắt đầu / dừng ghi hình sân camera, xóa video hết hạn 48 giờ.
 */
export function startJobs() {
  if (g.__smartcourtJobs) return;
  const tick = () => {
    try {
      const n = expireHolds();
      if (n > 0) console.log(`[jobs] Đã giải phóng ${n} đơn giữ chỗ hết hạn`);
    } catch (err) {
      console.error("[jobs] expireHolds lỗi:", err);
    }
    if (g.__smartcourtPolling) return;
    g.__smartcourtPolling = true;
    Promise.all([
      pollPendingPayments().then((n) => n > 0 && console.log(`[jobs] Đã xử lý ${n} giao dịch tra cứu từ payOS`)),
      recordingTick().then((r) => {
        if (r.started || r.finished || r.deleted) console.log(`[jobs] Ghi hình: bắt đầu ${r.started}, xong ${r.finished}, xóa ${r.deleted}`);
      }),
    ])
      .catch((err) => console.error("[jobs] pollPendingPayments lỗi:", err))
      .finally(() => (g.__smartcourtPolling = false));
  };
  tick();
  g.__smartcourtJobs = setInterval(tick, 30_000);
  g.__smartcourtJobs.unref?.();
}
