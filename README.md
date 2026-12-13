# SmartCourt

Hệ thống đặt sân Pickleball cho chuỗi SmartCourt. Kế hoạch chi tiết: [SmartCourt_Plan.md](SmartCourt_Plan.md).

## Technology stack đã chốt (13/12/2026)

| Lớp | Lựa chọn |
|---|---|
| Ứng dụng | Next.js 16 (App Router, Cache Components) + TypeScript, Tailwind CSS 4 |
| Cơ sở dữ liệu | **SQLite** qua `node:sqlite` có sẵn trong Node, file `data/smartcourt.db` nằm trong thư mục mã nguồn |
| Truy vấn | SQL thuần + migration trong `db/migrations/` (tự chạy khi mở DB) |
| Đăng nhập | Phiên tự quản: cookie httpOnly, chỉ lưu SHA-256 của token, mật khẩu băm scrypt |
| Thanh toán | payOS (mốc M3) |
| Thiết bị | Home Assistant tại từng sân + tiến trình cầu nối gọi ra cloud (mốc M4) |
| AI | **Hermes Agent** (mốc M5) |

Khác với bản kế hoạch: dùng SQLite thay cho PostgreSQL/Supabase, và Hermes Agent thay cho OpenAI Conversation.

Lưu ý khi dùng SQLite: ứng dụng cần chạy trên một máy chủ có ổ đĩa bền vững (máy chủ riêng hoặc VPS), không chạy trên nền tảng serverless. Mỗi lần ghi chỉ có một người ghi (`BEGIN IMMEDIATE`), kết hợp với khóa chính `(court_id, slot_start)` của bảng `court_slots` để chặn đặt trùng.

## Chạy thử

```powershell
npm install
npm run db:seed
npm run dev
```

- Trang khách: http://localhost:3000, chi nhánh A ở `/a`. B và C đang ẩn.
- Quản trị: http://localhost:3000/admin. Tài khoản thử được ghi trong `data/seed-credentials.txt`.
- Nạp lại dữ liệu từ đầu: `npm run db:reset`. Lệnh này xóa toàn bộ dữ liệu trong DB.
- Đổi vị trí DB: đặt biến môi trường `SMARTCOURT_DB`.
- Kiểm thử nghiệm thu: `npm test`. Bộ test dùng DB tạm, không đụng vào dữ liệu thật.

Thư mục `data/` không được đưa lên git. Cần sao lưu file DB riêng.

## Chat đặt sân

Trang chủ dẫn thẳng tới lịch hoặc chat của cơ sở công khai đầu tiên theo mã. Với dữ liệu mẫu, mở `/a/chat` và thử “Mai 18h trong 90 phút”, sau đó “sân 3”. Khách chọn một gợi ý, nhập thông tin riêng và bấm giữ sân. Giữ tab chat mở để nhận kết quả thanh toán. Trang đơn mở ở tab riêng và có nút giả lập khi chạy dev chưa cấu hình payOS.

Nếu chưa có khóa, chat hỗ trợ từ khóa, giờ, ngày và thời lượng. Để hiểu câu tự nhiên bằng AI, tạo `.env.local` ở thư mục dự án và khởi động lại máy chủ.

```dotenv
OPENAI_API_KEY=
CHAT_MODEL=gpt-4o-mini
CHAT_BASE_URL=https://api.openai.com/v1
```

Có thể thay cả ba biến bằng khóa, model và URL cơ sở của dịch vụ tương thích Chat Completions hỗ trợ JSON. Tin nhắn và lựa chọn tìm sân trước đó được gửi tới dịch vụ này. Biểu mẫu liên hệ và dữ liệu giao dịch được xử lý riêng tại SmartCourt. Chỉ máy chủ tra lịch, báo giá, giữ chỗ và kiểm tra trạng thái giao dịch. Khi API lỗi hoặc vượt 40 lượt/phút trên mỗi tiến trình, chat chuyển sang tra cứu theo từ khóa.

Để nhận chuyển khoản thật, cấu hình payOS và webhook theo phần bên dưới.

## Cấu trúc

```
db/migrations/      Lược đồ SQL theo phiên bản
scripts/seed.ts     Dữ liệu mẫu: chi nhánh A (4 sân), B (5), C (6), bảng giá, tài khoản
src/lib/db.ts       Kết nối SQLite, migration, transaction()
src/lib/auth.ts     Đăng nhập, phiên, phân quyền theo chi nhánh
src/lib/schedule.ts Giờ mở cửa, tính giá, lịch trống theo ngày
src/lib/booking.ts  Giữ chỗ, xác nhận, hủy, hết hạn (mọi thay đổi lịch đi qua court_slots)
src/lib/jobs.ts     Tác vụ nền: giải phóng giữ chỗ hết hạn mỗi 30 giây
src/lib/queries.ts  Truy vấn dữ liệu công khai
tests/              Kiểm thử nghiệm thu (node:test)
src/app/            Trang: /, /[branch], /[branch]/book, /booking/[id], /login, /admin/*, /kiosk
src/proxy.ts        Chặn nhanh /admin khi chưa đăng nhập
```

## Tiến độ

- [x] M0: khởi tạo ứng dụng, lược đồ, dữ liệu mẫu, đăng nhập quản trị, phân quyền theo chi nhánh
- [x] M1: lịch trống, tính giá, giữ sân 10 phút chống trùng, trang đơn bằng liên kết bí mật, nhân viên xác nhận / hủy
- [x] M2: giao diện DQ Tech; trang Hôm nay, lịch tháng, lịch ngày có tên khách; đơn tại quầy; khóa / mở khóa bảo trì; xác nhận đơn ghi nhận tiền (tiền mặt / chuyển khoản / thẻ); nhập chi phí (xóa mềm); báo cáo tháng theo chuỗi, chi nhánh, sân (giờ bán được, lấp đầy, doanh thu, chi phí trực tiếp, chi phí chung phân bổ theo giờ bán được, lợi nhuận, biên, tiền thực thu); bản đồ nhiệt thứ × giờ; xuất CSV
- [x] Lịch cố định: khách thuê theo tháng / năm (chọn thứ, giờ, khoảng ngày; giá theo bảng hoặc trọn gói; đã thu / chưa thu). Mỗi buổi là đơn đã xác nhận, coi như khách đã đến chơi; dừng lịch từ một ngày bất kỳ.
- [x] M3 (phần thanh toán): chuyển khoản VietQR qua payOS, webhook có kiểm tra chữ ký tự xác nhận đơn, tra cứu dự phòng khi mất webhook, danh sách cần đối soát (sai tiền, trả trễ, trả hai lần, đơn đã hủy)
- [x] Sân có camera: cấu hình sân camera và phụ phí (Quản trị → Sân & giới thiệu), khách thấy 🎥 và giá khi chọn sân, đồng ý ghi hình khi đặt. Vé có **mã camera** chỉ hiệu lực trong giờ đã đặt; khách mở `/cam`, nhập mã để tự bắt đầu ghi, dừng ghi, chụp ảnh (camera không bao giờ tự ghi); tải video, ảnh trên trang vé trong 48 giờ rồi tự xóa. Điều khiển camera qua Home Assistant, chưa cấu hình thì chạy máy ghi giả lập
- [x] Giới thiệu sân ở cuối trang chủ: mô tả, địa chỉ, hotline, giờ mở cửa, tiện ích, nút chỉ đường và bộ ảnh sân (bấm để xem lớn). Sửa và tải ảnh tại Quản trị → Sân & giới thiệu; ảnh lưu trong `data/branch-photos/`
- [ ] Sân camera tiếp theo: thử với Home Assistant và camera thật, quay góc (PTZ) bằng mã, xem trực tiếp, kho video S3
- [ ] M3 (phát vé QR vào sân) → M6: theo kế hoạch

Báo cáo: giờ check-in và khách không đến hiện N/A cho tới M4 (check-in QR).

## Bật chuyển khoản tự xác nhận (payOS)

Chưa cấu hình thì hệ thống chạy **chế độ thử**: trang đơn hiện mã minh họa và nút "Giả lập: khách đã chuyển khoản" (chỉ trên máy dev).

1. Đăng ký và tạo kênh thanh toán tại my.payos.vn, gắn tài khoản ngân hàng nhận tiền.
2. Đặt biến môi trường cho máy chủ (không đưa vào git):
   ```
   PAYOS_CLIENT_ID=...
   PAYOS_API_KEY=...
   PAYOS_CHECKSUM_KEY=...
   PUBLIC_BASE_URL=https://ten-mien-cua-ban
   ```
3. Trong kênh thanh toán, đặt webhook là `https://ten-mien-cua-ban/api/payments/payos`.
4. Thử một giao dịch nhỏ thật (đúng tiền, sai tiền) trước khi mở bán, theo nghiệm thu M3.

Đơn chỉ được xác nhận khi webhook có chữ ký đúng (hoặc tra cứu API payOS) và đúng số tiền. Các trường hợp lệch hiện ở trang **Hôm nay → Chuyển khoản cần đối soát**.

## Sân có camera

- Bật camera, phụ phí và tên camera trong Home Assistant cho từng sân tại **Quản trị → Sân & giới thiệu** (chủ chuỗi, quản lý).
- Mỗi đơn đã xác nhận trên sân camera có **mã camera** (dạng `XXXX-XXXX`) trên vé, chỉ dùng được từ giờ bắt đầu tới giờ kết thúc. Khách đặt tại quầy thì nhân viên đọc mã ở cột "Mã camera" trên trang **Hôm nay**.
- Khách mở `/cam`, nhập mã: **Bắt đầu ghi / Dừng ghi / Chụp ảnh**, bao nhiêu lần cũng được. Camera không tự ghi; hết giờ mà chưa dừng thì tự dừng. Nhập sai mã 10 lần trong 10 phút thì bị tạm khóa.
- Video, ảnh tải trên trang vé (hoặc trên /cam khi mã còn hiệu lực) tới 48 giờ sau giờ chơi, rồi tự xóa. Lưu ở `data/recordings/` (đổi bằng `SMARTCOURT_VIDEO_DIR`), không đưa vào git.
- Nối Home Assistant: đặt `HA_URL`, `HA_TOKEN`, `HA_MEDIA_DIR` và cấu hình script trong HA theo [docs/home-assistant.md](docs/home-assistant.md).
- Chưa cấu hình HA thì chạy **máy ghi giả lập**: cần `ffmpeg` trong PATH để tạo video mẫu (tối đa 20 giây) và ảnh mẫu; đặt `RECORDER_MOCK_VIDEO=0` để chỉ tạo tệp giả.
