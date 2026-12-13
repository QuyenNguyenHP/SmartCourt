"use server";

import { baseUrl } from "@/lib/base-url";
import { createHold, expireHolds, getBooking, verifyBookingToken } from "@/lib/booking";
import { searchChat, type Search, type Offer } from "@/lib/chat";
import { createPaymentRequest, getPaymentRequest } from "@/lib/payments";
import { BookingError, getBranchBySlug, quote } from "@/lib/schedule";
import QRCode from "qrcode";
import { lookupQR } from "@/lib/lookup-qr";

function publicBranch(slug: string) {
  const branch = getBranchBySlug(slug, { publicOnly: true });
  if (!branch) throw new Error("Sân chưa mở bán.");
  return branch;
}

export async function ask(slug: string, text: string, previous?: Search) {
  if (!text.trim() || text.length > 500 || JSON.stringify(previous ?? {}).length > 300) throw new Error("Tin nhắn không hợp lệ.");
  expireHolds();
  return searchChat(publicBranch(slug), text, previous);
}

export async function reserve(slug: string, offer: Offer, form: FormData, requestId: string) {
  const branch = publicBranch(slug);
  let result;
  try {
    const { id: courtId, date, start, end } = offer;
    const checked = quote(branch,courtId,date,start,end);
    if (checked.total !== offer.total) return { error: "Giá vừa thay đổi. Bạn tra lại lịch nhé." };
    result = createHold({
      branch, courtId, date, start, end, requestId, source: "assistant",
      customer: { name: String(form.get("name") ?? ""), phone: String(form.get("phone") ?? "") },
      recordingConsent: form.get("consent") === "on",
    });
  } catch (err) {
    return { error: err instanceof BookingError ? err.message : "Chưa giữ được sân. Bạn thử lại nhé." };
  }
  const { bookingId, token, code } = result;
  const href = `/booking/${bookingId}?t=${token}`;
  const ticket = { bookingId, token, code, href };
  try {
    const req = await createPaymentRequest(bookingId, (await baseUrl()) + href);
    const qr = req.provider === "payos" && req.status === "PENDING" && req.qr_code
      ? await QRCode.toDataURL(req.qr_code, { width: 280 }) : null;
    return { ticket, qr, mock: req.provider === "mock" };
  } catch {
    return { ticket, qr: null, mock: false };
  }
}

export async function checkTicket(id: string, token: string) {
  if (!verifyBookingToken(id,token)) return null;
  expireHolds();
  const booking = getBooking(id);
  if (!booking) return null;
  const payment = getPaymentRequest(id);
  return {
    status: booking.status, paid: payment?.status === "PAID", mock: payment?.provider === "mock",
    lookup: booking.status === "CONFIRMED" ? await lookupQR(booking.code) : null,
  };
}
