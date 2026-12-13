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
- [ ] M3 → M6: theo kế hoạch

Báo cáo: giờ check-in và khách không đến hiện N/A cho tới M4 (check-in QR).
