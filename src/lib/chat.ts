import { BOOKING_WINDOW_DAYS, daySchedule, type Branch } from "./schedule";
import { addDays, formatDateVi, formatVnd, isValidDate, isValidTime, localNow, minutesToTime, timeToMinutes } from "./time";

export type Search = { date: string; start: string; minutes: number; court: number; camera?: boolean };
type Intent = Partial<Search> & { topic?: string };
export type Offer = { id: string; label: string; date: string; start: string; end: string; total: number; camera: boolean };

export function parseLocal(text: string, today: string): Intent {
  const s = text.toLowerCase();
  const result: Intent = {};
  const date = s.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/);
  if (date) result.date = [date[3] || today.slice(0,4),date[2].padStart(2,"0"),date[1].padStart(2,"0")].join("-");
  else if (s.includes("mai")) result.date = addDays(today,1);
  else if (/nay|hôm nay/.test(s)) result.date = today;
  const duration = s.match(/(?:trong|kéo dài)\s*(\d+)\s*(giờ|tiếng|h|phút)|(\d+)\s*(tiếng|phút)/);
  if (duration) result.minutes = Number(duration[1] || duration[3]) * (duration[0].includes("phút") ? 1 : 60);
  const times = [...s.replace(duration?.[0] ?? "", "").matchAll(/\b(\d{1,2})\s*(?:h|:|giờ)\s*(\d{2})?/g)];
  const clock = (m: RegExpMatchArray) => minutesToTime((Number(m[1]) + (Number(m[1]) < 12 && /tối|chiều/.test(s) ? 12 : 0)) * 60 + Number(m[2] || 0));
  if (times[0]) result.start = clock(times[0]);
  if (times[1]) result.minutes = timeToMinutes(clock(times[1])) - timeToMinutes(clock(times[0]));
  const court = s.match(/sân\s*(?:số\s*)?(\d+)(?!\d|\s*(?:h|:|giờ|\/|tiếng|phút))/);
  if (court) result.court = Number(court[1]);
  if (/sân bất kỳ|sân nào cũng/.test(s)) result.court = 0;
  if (/giờ khác|giờ bất kỳ/.test(s)) result.start = "";
  if (s.includes("camera")) result.camera = !s.includes("không");
  if (/địa chỉ|ở đâu|liên hệ|hotline/.test(s)) result.topic = "contact";
  else if (/thanh toán|chuyển khoản|trả tiền/.test(s)) result.topic = "payment";
  else if (/mở cửa|đóng cửa/.test(s)) result.topic = "hours";
  else if (/giá|bao nhiêu/.test(s)) result.topic = "price";
  else if (!Object.keys(result).length && !/đặt|trống|tìm sân/.test(s)) result.topic = "help";
  return result;
}

// Only a structured search is accepted. The model never supplies prices, links or payment status.
let budget = 0;
let resetAt = 0;
async function interpret(text: string, today: string, previous?: Search): Promise<Intent> {
  const key = process.env.OPENAI_API_KEY;
  if (Date.now() >= resetAt) { budget = 40; resetAt = Date.now() + 60000; }
  if (key && budget-- > 0) {
    try {
      const response = await fetch((process.env.CHAT_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "") + "/chat/completions", {
        method: "POST", signal: AbortSignal.timeout(10000),
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: process.env.CHAT_MODEL || "gpt-4o-mini", response_format: { type: "json_object" },
          messages: [
            { role: "system", content: "Trích xuất yêu cầu đặt sân pickleball thành JSON. Chỉ trả trường thay đổi. date YYYY-MM-DD, start HH:mm (chuỗi rỗng nếu giờ bất kỳ), minutes số phút, court số sân (0 nếu bất kỳ), camera boolean, topic một trong search, price, hours, contact, payment, help. Hôm nay " + today + ". Tìm kiếm trước " + JSON.stringify(previous) },
            { role: "user", content: text.replace(/(?:\+?84|0)(?:[ .-]?\d){9,10}/g, "[SĐT]") },
          ],
        }),
      });
      if (response.ok) {
        const data = JSON.parse((await response.json()).choices[0].message.content);
        if (data && typeof data === "object" && !Array.isArray(data)) return data;
      }
    } catch { /* Fall back to Vietnamese patterns. */ }
  }
  return parseLocal(text, today);
}

export async function searchChat(branch: Branch, text: string, previous?: Search, now = new Date()) {
  const today = localNow(branch.timezone, now).date;
  const intent = await interpret(text, today, previous);
  const state: Search = {
    date: intent.date ?? previous?.date ?? today,
    start: intent.start ?? previous?.start ?? "",
    minutes: intent.minutes ?? previous?.minutes ?? Math.max(60,branch.min_booking_minutes),
    court: intent.court ?? previous?.court ?? 0,
    camera: intent.camera ?? previous?.camera,
  };
  const reply = (message: string, offers: Offer[] = []) => ({ message, offers, state });
  if (intent.topic === "payment") return reply("Chọn giờ, nhập tên và số điện thoại rồi giữ sân. Quét mã trên trang đơn. Mình sẽ báo ở đây khi hệ thống xác nhận thanh toán.");
  if (intent.topic === "contact") return reply([branch.address,branch.hotline].filter(Boolean).join(" · ") || "Chưa cập nhật thông tin liên hệ.");
  if (intent.topic === "help") return reply("Mình có thể tra giá, giờ mở cửa và tìm sân. Bạn thử nhắn “Ngày mai 18h trong 90 phút” nhé.");
  const last = addDays(today, BOOKING_WINDOW_DAYS - 1);
  if (typeof state.date !== "string" || !isValidDate(state.date) || state.date < today || state.date > last)
    return reply("Bạn chọn ngày từ " + formatDateVi(today) + " đến " + formatDateVi(last) + " nhé.");
  const { start, minutes, date } = state;
  const step = branch.slot_minutes;
  if (typeof start !== "string" || (start && !isValidTime(start)) || !Number.isInteger(minutes) || minutes < branch.min_booking_minutes || minutes > 960 || minutes % step)
    return reply("Vui lòng ghi giờ dạng 18:30 và thời lượng theo bước " + step + " phút, tối thiểu " + branch.min_booking_minutes + " phút.");
  const day = daySchedule(branch,date,now);
  const when = formatDateVi(date);
  if (!day.open) return reply(when + " sân đóng cửa. Bạn chọn ngày khác nhé.");
  if (intent.topic === "hours") return reply(when + " mở cửa từ " + day.open + " đến " + day.close + ".");
  const offers: Offer[] = [];
  for (const [i,time] of day.times.entries()) {
    for (const c of day.courts) {
      const number = Number(c.code.match(/\d+$/)?.[0]);
      if ((state.court && state.court !== number) || (typeof state.camera === "boolean" && !!c.has_camera !== state.camera)) continue;
      const cells = c.cells.slice(i,i+minutes/step);
      if (cells.length !== minutes/step || cells.some(x => x.state !== "free" || x.price === null)) continue;
      const total = cells.reduce((sum,x) => sum + (x.price ?? 0),0);
      const end = minutesToTime(timeToMinutes(time)+minutes);
      offers.push({ id:c.id, date, start:time, end, total, camera:!!c.has_camera,
        label: [c.name, time+"–"+end, formatVnd(total), c.has_camera ? "Có camera" : ""].filter(Boolean).join(" · ") });
    }
  }
  if (!offers.length) return reply(when + " không còn khung phù hợp. Bạn thử đổi ngày hoặc thời lượng nhé.");
  const exact = offers.filter(o => o.start === start);
  if (start && !exact.length) offers.sort((a,b) => Math.abs(timeToMinutes(a.start)-timeToMinutes(start))-Math.abs(timeToMinutes(b.start)-timeToMinutes(start)));
  const prices = offers.map(o => o.total);
  const intro = start && !exact.length ? "Không có sân phù hợp lúc " + start + ". Đây là các giờ gần nhất." :
    !start ? "Giá sân trống từ " + formatVnd(Math.min(...prices)) + " đến " + formatVnd(Math.max(...prices)) + ". Bạn có thể nhắn giờ cụ thể." : "Chọn sân để giữ chỗ nhé.";
  return reply(when + " · " + minutes + " phút. " + intro, exact.length ? exact : offers.slice(0,6));
}
