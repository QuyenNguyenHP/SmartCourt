-- SmartCourt • Lịch cố định (khách thuê theo tháng / năm) và tự xác nhận chuyển khoản

-- Một lịch cố định sinh ra nhiều đơn CONFIRMED (một đơn mỗi buổi), cùng series_id.
CREATE TABLE booking_series (
  id              TEXT PRIMARY KEY,
  code            TEXT NOT NULL UNIQUE,
  branch_id       TEXT NOT NULL REFERENCES branches(id),
  court_id        TEXT NOT NULL,
  customer_id     TEXT NOT NULL REFERENCES customers(id),
  weekdays        TEXT NOT NULL,                  -- "1,3,5" (0 = Chủ nhật)
  start_time      TEXT NOT NULL,
  end_time        TEXT NOT NULL,
  starts_on       TEXT NOT NULL,
  ends_on         TEXT NOT NULL,
  package_amount  INTEGER CHECK (package_amount IS NULL OR package_amount >= 0), -- NULL = theo bảng giá
  status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CANCELLED')),
  note            TEXT,
  created_by      TEXT REFERENCES users(id),
  created_at      TEXT NOT NULL,
  cancelled_at    TEXT,
  FOREIGN KEY (court_id, branch_id) REFERENCES courts(id, branch_id),
  CHECK (starts_on <= ends_on),
  CHECK (start_time < end_time)
);
CREATE INDEX booking_series_branch ON booking_series (branch_id, status);

ALTER TABLE bookings ADD COLUMN series_id TEXT REFERENCES booking_series(id);
CREATE INDEX bookings_series ON bookings (series_id);

-- Yêu cầu thanh toán gửi sang cổng (payOS) hoặc chế độ mô phỏng khi chưa cấu hình.
CREATE TABLE payment_requests (
  id               TEXT PRIMARY KEY,
  booking_id       TEXT NOT NULL REFERENCES bookings(id),
  provider         TEXT NOT NULL CHECK (provider IN ('payos', 'mock')),
  order_code       INTEGER NOT NULL UNIQUE,
  amount           INTEGER NOT NULL CHECK (amount > 0),
  description      TEXT NOT NULL,                 -- nội dung chuyển khoản
  checkout_url     TEXT,
  qr_code          TEXT,                          -- chuỗi VietQR
  payment_link_id  TEXT,
  bank_bin         TEXT,
  account_number   TEXT,
  account_name     TEXT,
  status           TEXT NOT NULL CHECK (status IN ('PENDING', 'PAID', 'CANCELLED', 'EXPIRED')),
  expires_at       TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  paid_at          TEXT,
  last_checked_at  TEXT
);
CREATE INDEX payment_requests_booking ON payment_requests (booking_id);
CREATE INDEX payment_requests_status ON payment_requests (status, expires_at);

-- Mọi giao dịch nhận được (webhook hoặc tra cứu). Một mã giao dịch chỉ xử lý một lần.
-- outcome needs_review = cần nhân viên đối soát (sai tiền, trả trễ, trả hai lần, không khớp đơn).
CREATE TABLE payment_events (
  id           TEXT PRIMARY KEY,
  provider     TEXT NOT NULL,
  reference    TEXT,
  order_code   INTEGER,
  booking_id   TEXT REFERENCES bookings(id),
  branch_id    TEXT REFERENCES branches(id),
  amount       INTEGER,
  outcome      TEXT NOT NULL CHECK (outcome IN ('confirmed', 'late_confirmed', 'needs_review')),
  reason       TEXT,
  payload      TEXT NOT NULL,
  received_at  TEXT NOT NULL,
  resolved_at  TEXT,
  resolved_by  TEXT REFERENCES users(id),
  resolution   TEXT
);
CREATE UNIQUE INDEX payment_events_ref ON payment_events (provider, reference) WHERE reference IS NOT NULL;
CREATE INDEX payment_events_review ON payment_events (outcome, resolved_at);
