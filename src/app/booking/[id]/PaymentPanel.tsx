import QRCode from "qrcode";
import { canSimulate, getPaymentRequest } from "@/lib/payments";
import { formatVnd } from "@/lib/time";
import { createPaymentAction, simulatePaymentAction } from "./actions";
import { CopyButton } from "./Live";

const BANKS: Record<string, string> = {
  "970422": "MB Bank",
  "970436": "Vietcombank",
  "970415": "VietinBank",
  "970418": "BIDV",
  "970405": "Agribank",
  "970407": "Techcombank",
  "970416": "ACB",
  "970432": "VPBank",
  "970423": "TPBank",
  "970403": "Sacombank",
  "970443": "SHB",
  "970448": "OCB",
  "970437": "HDBank",
  "970441": "VIB",
  "970426": "MSB",
  "970452": "KienlongBank",
};

/** Khối chuyển khoản trên trang đơn đang giữ: mã VietQR, thông tin tài khoản, nội dung chuyển khoản. */
export async function PaymentPanel({ bookingId, token, failed }: { bookingId: string; token: string; failed: boolean }) {
  const req = getPaymentRequest(bookingId);
  const usable = req && req.status === "PENDING" && (req.qr_code || req.checkout_url);

  if (!usable) {
    return (
      <div className="mx-5 mb-5 rounded-xl border border-dq-line p-4">
        <p className="text-sm">Chưa có mã chuyển khoản cho đơn này.</p>
        {failed && <p className="alert warn mt-2">Cổng thanh toán đang bận. Thử lại sau ít phút hoặc gọi chi nhánh.</p>}
        <form action={createPaymentAction} className="mt-3">
          <input type="hidden" name="id" value={bookingId} />
          <input type="hidden" name="t" value={token} />
          <button className="btn primary">Tạo mã chuyển khoản</button>
        </form>
      </div>
    );
  }

  const svg = req.qr_code
    ? await QRCode.toString(req.qr_code, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#070d17", light: "#ffffff" } })
    : null;
  const mock = req.provider === "mock";

  return (
    <div className="mx-5 mb-5 rounded-xl border border-dq-cyan/40 bg-dq-cyan/5 p-4">
      <p className="tag">Chuyển khoản để xác nhận ngay</p>
      {mock && (
        <p className="alert warn mt-2">
          Chế độ thử: chưa kết nối payOS, mã dưới đây chỉ để minh họa, không chuyển khoản được.
        </p>
      )}
      <div className="mt-3 grid gap-4 sm:grid-cols-[176px_1fr]">
        {svg && (
          <div
            className="mx-auto w-44 overflow-hidden rounded-lg bg-white p-1.5 sm:mx-0 [&>svg]:h-auto [&>svg]:w-full"
            role="img"
            aria-label="Mã VietQR chuyển khoản"
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        )}
        <div className="min-w-0 text-sm">
          {req.account_number && (
            <div className="row items-center">
              <span>
                {BANKS[req.bank_bin ?? ""] ?? "Ngân hàng"} · {req.account_name}
              </span>
              <span className="flex items-center gap-2">
                <b>{req.account_number}</b>
                <CopyButton text={req.account_number} label="Chép" />
              </span>
            </div>
          )}
          <div className="row items-center">
            Số tiền
            <b className="text-dq-cyan!">{formatVnd(req.amount)}</b>
          </div>
          <div className="row items-center">
            <span>Nội dung (giữ nguyên)</span>
            <span className="flex items-center gap-2">
              <b>{req.description}</b>
              <CopyButton text={req.description} label="Chép" />
            </span>
          </div>
          <p className="mt-2 text-xs text-dq-mut">
            Quét mã bằng ứng dụng ngân hàng. Hệ thống tự xác nhận trong vài giây sau khi nhận đủ tiền; trang này tự cập nhật.
            Chuyển sai số tiền hoặc sai nội dung thì nhân viên sẽ liên hệ đối soát.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {req.checkout_url && (
              <a href={req.checkout_url} className="btn primary sm" rel="noopener">
                Mở trang thanh toán
              </a>
            )}
            {mock && canSimulate() && (
              <form action={simulatePaymentAction}>
                <input type="hidden" name="id" value={bookingId} />
                <input type="hidden" name="t" value={token} />
                <button className="btn sm">Giả lập: khách đã chuyển khoản</button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
