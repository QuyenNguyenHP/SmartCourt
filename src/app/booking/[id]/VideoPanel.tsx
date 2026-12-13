import { formatDateVi, utcToLocal } from "@/lib/time";
import { RETENTION_HOURS, videoState } from "@/lib/recording";
import { checkInAction } from "./actions";

const hm = (iso: string) => utcToLocal(iso, "Asia/Ho_Chi_Minh");
const at = (iso: string) => {
  const l = hm(iso);
  return `${l.time} ${formatDateVi(l.date)}`;
};

const CHECKIN_ERRORS: Record<string, string> = {
  INVALID_STATE: "Chưa tới giờ check-in hoặc đã hết giờ chơi.",
};

/** Khối "Video trận đấu" trên vé của sân có camera. */
export function VideoPanel({ bookingId, token, error }: { bookingId: string; token: string; error?: string }) {
  const v = videoState(bookingId);
  if (!v) return null;

  const checkInForm = (
    <form action={checkInAction}>
      <input type="hidden" name="id" value={bookingId} />
      <input type="hidden" name="t" value={token} />
      <button className="btn primary w-full sm:w-auto">Check-in · bắt đầu ghi hình</button>
    </form>
  );

  let body: React.ReactNode;
  switch (v.kind) {
    case "no_consent":
      body = <p className="text-sm text-dq-mut">Đơn này không bật ghi hình. Báo nhân viên khi check-in nếu muốn ghi.</p>;
      break;
    case "before_checkin":
      body = (
        <p className="text-sm text-dq-mut">
          Mở check-in lúc <b className="font-mono text-dq-txt">{at(v.opensAt)}</b>. Check-in xong, camera tự ghi đúng giờ chơi.
        </p>
      );
      break;
    case "checkin_open":
      body = (
        <div className="space-y-2">
          <p className="text-sm">Bạn đã tới sân? Check-in để camera ghi lại trận đấu, tự dừng khi hết giờ.</p>
          {checkInForm}
        </div>
      );
      break;
    case "waiting":
      body = (
        <p className="text-sm">
          <span className="chip ok mr-2">Đã check-in</span> Camera bắt đầu ghi lúc <b className="font-mono">{hm(v.startsAt).time}</b>.
        </p>
      );
      break;
    case "recording":
      body = (
        <p className="flex items-center gap-2 text-sm">
          <span className="dot pulse" style={{ background: "var(--color-dq-bad)", boxShadow: "0 0 10px var(--color-dq-bad)" }} />
          <b className="text-dq-bad">Đang ghi hình</b> · tự dừng lúc <b className="font-mono">{hm(v.until).time}</b>
        </p>
      );
      break;
    case "processing":
      body = <p className="text-sm text-dq-mut">Đang xử lý video, vài phút nữa sẽ tải được. Trang tự cập nhật.</p>;
      break;
    case "ready":
      body = (
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm">
              Video sẵn sàng · <span className="font-mono">{Math.round(v.durationS / 60)} phút</span> ·{" "}
              <span className="font-mono">{(v.sizeBytes / 1024 / 1024).toFixed(1)} MB</span>
            </p>
            <p className="text-xs text-dq-warn">Tự xóa lúc {at(v.expiresAt)}</p>
          </div>
          <a href={`/api/recordings/${bookingId}?t=${encodeURIComponent(token)}`} className="btn primary w-full sm:w-auto" download>
            ⬇ Tải video
          </a>
        </div>
      );
      break;
    case "missed":
      body = <p className="text-sm text-dq-mut">Không có video: đơn chưa check-in trong giờ chơi.</p>;
      break;
    case "failed":
      body = <p className="text-sm text-dq-bad">Ghi hình gặp lỗi. Vui lòng liên hệ chi nhánh.</p>;
      break;
    case "deleted":
      body = <p className="text-sm text-dq-mut">Video đã hết hạn {RETENTION_HOURS} giờ và đã được xóa.</p>;
      break;
  }

  return (
    <section className="mx-5 mb-5 rounded-xl border border-dq-cyan/40 bg-dq-cyan/5 p-4">
      <p className="tag mb-2">🎥 Video trận đấu</p>
      {body}
      {error && (
        <p role="alert" className="alert bad mt-2">
          {CHECKIN_ERRORS[error] ?? "Không check-in được."}
        </p>
      )}
    </section>
  );
}
