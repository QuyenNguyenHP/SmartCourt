import { handlePayosWebhook } from "@/lib/payments";

/**
 * Webhook payOS. Đăng ký địa chỉ https://<tên miền>/api/payments/payos trong my.payos.vn
 * (Kênh thanh toán → Webhook). Chữ ký sai → 401; mọi trường hợp đã kiểm tra chữ ký → 200
 * để payOS không gửi lại (kết quả đã lưu, cần đối soát thì hiện cho nhân viên).
 */
export async function POST(request: Request) {
  const text = await request.text();
  if (text.length > 20_000) return Response.json({ success: false }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ success: false, error: "invalid json" }, { status: 400 });
  }
  const r = handlePayosWebhook(body);
  if (r === null) return Response.json({ success: false, error: "invalid signature" }, { status: 401 });
  return Response.json({ success: true, result: r === "ignored" ? "ignored" : r.outcome });
}
