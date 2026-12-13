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
- [x] Sân có camera, giai đoạn 1: cấu hình sân có camera và phụ phí (Quản trị → Sân & camera), khách thấy 🎥 và giá khi chọn sân, đồng ý ghi hình khi đặt; check-in trên trang vé (hoặc nhân viên check-in hộ) → tự ghi đúng giờ đặt → tải video qua liên kết riêng trong 48 giờ → tự xóa. Máy ghi hiện là **giả lập** (video mẫu bằng ffmpeg)
- [ ] Sân camera giai đoạn 2: máy ghi tại chi nhánh lấy luồng RTSP thật, kho video S3; giai đoạn 3: mã điều khiển góc quay, xem trực tiếp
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

## Sân có camera (giai đoạn 1)

- Bật camera và phụ phí cho từng sân tại **Quản trị → Sân & camera** (chủ chuỗi, quản lý). Phụ phí cộng vào giá từng giờ; đơn đã đặt giữ giá cũ.
- Khách đặt sân camera phải tích đồng ý ghi hình. Check-in mở từ 15 phút trước giờ chơi, trên trang vé hoặc tại quầy (trang **Hôm nay**, cột Check-in).
- Tác vụ nền (30 giây) bắt đầu ghi khi tới giờ, dừng khi hết giờ đặt hoặc khi đơn bị hủy, xóa video sau 48 giờ.
- Video lưu ở `data/recordings/` (đổi bằng `SMARTCOURT_VIDEO_DIR`), không đưa vào git. Tải qua `/api/recordings/<mã đơn>?t=<mã riêng>`.
- Máy ghi giả lập cần `ffmpeg` trong PATH để tạo video mẫu 20 giây; đặt `RECORDER_MOCK_VIDEO=0` để chỉ tạo tệp giả.
