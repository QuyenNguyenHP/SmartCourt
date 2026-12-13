-- SmartCourt V1 • Lược đồ nền (M0)
-- Quy ước:
--   * Thời điểm lưu dạng TEXT ISO-8601 UTC, ví dụ '2026-12-13T12:00:00.000Z'.
--   * Ngày theo lịch địa phương lưu dạng 'YYYY-MM-DD', giờ trong ngày dạng 'HH:MM'.
--   * Tiền là số nguyên VND.
--   * ID là chuỗi ngẫu nhiên do ứng dụng sinh ra.

CREATE TABLE organizations (
  id          TEXT PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE branches (
  id                   TEXT PRIMARY KEY,
  organization_id      TEXT NOT NULL REFERENCES organizations(id),
  code                 TEXT NOT NULL,            -- 'A', 'B', 'C'
  slug                 TEXT NOT NULL UNIQUE,     -- dùng trong URL: /a
  name                 TEXT NOT NULL,
  address              TEXT,
  hotline              TEXT,
  map_url              TEXT,
  timezone             TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  currency             TEXT NOT NULL DEFAULT 'VND',
  slot_minutes         INTEGER NOT NULL DEFAULT 30 CHECK (slot_minutes IN (15, 30, 60)),
  min_booking_minutes  INTEGER NOT NULL DEFAULT 60,
  hold_minutes         INTEGER NOT NULL DEFAULT 10,
  is_public            INTEGER NOT NULL DEFAULT 0 CHECK (is_public IN (0, 1)),
  opened_on            TEXT NOT NULL,
  closed_on            TEXT,
  created_at           TEXT NOT NULL,
  UNIQUE (organization_id, code)
);

CREATE TABLE courts (
  id          TEXT PRIMARY KEY,
  branch_id   TEXT NOT NULL REFERENCES branches(id),
  code        TEXT NOT NULL,                     -- 'A02'
  name        TEXT NOT NULL,                     -- 'Sân 02'
  sort_order  INTEGER NOT NULL DEFAULT 0,
  opened_on   TEXT NOT NULL,
  closed_on   TEXT,
  created_at  TEXT NOT NULL,
  UNIQUE (branch_id, code),
  UNIQUE (id, branch_id)                         -- cho khóa ngoại ghép: sân phải thuộc đúng chi nhánh
);

CREATE TABLE opening_hours (
  branch_id   TEXT NOT NULL REFERENCES branches(id),
  weekday     INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),   -- 0 = Chủ nhật
  open_time   TEXT NOT NULL,
  close_time  TEXT NOT NULL,
  PRIMARY KEY (branch_id, weekday),
  CHECK (open_time < close_time)
);

-- Ngoại lệ theo ngày (lễ, nghỉ, giờ đặc biệt). is_closed = 1 thì đóng cả ngày.
CREATE TABLE opening_exceptions (
  branch_id   TEXT NOT NULL REFERENCES branches(id),
  date        TEXT NOT NULL,
  is_closed   INTEGER NOT NULL DEFAULT 1 CHECK (is_closed IN (0, 1)),
  open_time   TEXT,
  close_time  TEXT,
  note        TEXT,
  PRIMARY KEY (branch_id, date)
);

-- Bảo trì / đóng sân. court_id NULL = toàn chi nhánh.
CREATE TABLE closures (
  id          TEXT PRIMARY KEY,
  branch_id   TEXT NOT NULL REFERENCES branches(id),
  court_id    TEXT,
  starts_at   TEXT NOT NULL,
  ends_at     TEXT NOT NULL,
  reason      TEXT NOT NULL,
  created_by  TEXT REFERENCES users(id),
  created_at  TEXT NOT NULL,
  FOREIGN KEY (court_id, branch_id) REFERENCES courts(id, branch_id),
  CHECK (starts_at < ends_at)
);

-- Giá theo giờ. court_id NULL = mọi sân; weekday NULL = mọi ngày.
-- Khi nhiều quy tắc cùng khớp, priority cao hơn thắng.
CREATE TABLE price_rules (
  id              TEXT PRIMARY KEY,
  branch_id       TEXT NOT NULL REFERENCES branches(id),
  court_id        TEXT,
  weekday         INTEGER CHECK (weekday BETWEEN 0 AND 6),
  start_time      TEXT NOT NULL,
  end_time        TEXT NOT NULL,
  price_per_hour  INTEGER NOT NULL CHECK (price_per_hour >= 0),
  valid_from      TEXT NOT NULL,
  valid_to        TEXT,
  priority        INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL,
  FOREIGN KEY (court_id, branch_id) REFERENCES courts(id, branch_id),
  CHECK (start_time < end_time)
);

CREATE TABLE users (
  id             TEXT PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name           TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  totp_secret    TEXT,                           -- 2FA, bật ở mốc sau
  is_active      INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at     TEXT NOT NULL
);

-- Vai trò theo cơ sở. branch_id NULL = toàn chuỗi (chỉ dùng cho owner).
CREATE TABLE memberships (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id),
  organization_id  TEXT NOT NULL REFERENCES organizations(id),
  branch_id        TEXT REFERENCES branches(id),
  role             TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'reception', 'accountant')),
  created_at       TEXT NOT NULL,
  CHECK ((role = 'owner') = (branch_id IS NULL))
);
CREATE UNIQUE INDEX memberships_user_scope ON memberships (user_id, organization_id, IFNULL(branch_id, ''));

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,                  -- SHA-256 của token trong cookie
  user_id     TEXT NOT NULL REFERENCES users(id),
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  user_agent  TEXT
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE customers (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL,
  email       TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX customers_phone ON customers (phone);

CREATE TABLE bookings (
  id                 TEXT PRIMARY KEY,
  code               TEXT NOT NULL UNIQUE,       -- mã đơn hiển thị cho khách
  request_id         TEXT NOT NULL UNIQUE,       -- chống tạo đơn trùng khi gửi lại
  branch_id          TEXT NOT NULL REFERENCES branches(id),
  court_id           TEXT NOT NULL,
  customer_id        TEXT REFERENCES customers(id),
  starts_at          TEXT NOT NULL,
  ends_at            TEXT NOT NULL,
  status             TEXT NOT NULL CHECK (status IN ('HELD', 'CONFIRMED', 'CANCELLED', 'EXPIRED')),
  hold_expires_at    TEXT,
  total_amount       INTEGER NOT NULL CHECK (total_amount >= 0),
  price_snapshot     TEXT NOT NULL,              -- JSON: giá từng ô tại thời điểm đặt
  source             TEXT NOT NULL CHECK (source IN ('web', 'counter', 'assistant')),
  utm                TEXT,                       -- JSON
  access_token_hash  TEXT NOT NULL,              -- liên kết bí mật xem đơn
  cancel_reason      TEXT,
  created_by         TEXT REFERENCES users(id),
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  FOREIGN KEY (court_id, branch_id) REFERENCES courts(id, branch_id),
  CHECK (starts_at < ends_at)
);
CREATE INDEX bookings_branch_time ON bookings (branch_id, starts_at);
CREATE INDEX bookings_hold ON bookings (status, hold_expires_at);

-- Một dòng cho mỗi ô giờ đang bị chiếm. Khóa chính chặn đặt trùng.
CREATE TABLE court_slots (
  court_id    TEXT NOT NULL REFERENCES courts(id),
  slot_start  TEXT NOT NULL,
  booking_id  TEXT REFERENCES bookings(id),
  closure_id  TEXT REFERENCES closures(id),
  state       TEXT NOT NULL CHECK (state IN ('HELD', 'SOLD', 'MAINTENANCE')),
  PRIMARY KEY (court_id, slot_start),
  CHECK ((booking_id IS NULL) <> (closure_id IS NULL))
);
CREATE INDEX court_slots_booking ON court_slots (booking_id);

CREATE TABLE audit_logs (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id),
  branch_id   TEXT REFERENCES branches(id),
  action      TEXT NOT NULL,
  entity      TEXT NOT NULL,
  entity_id   TEXT,
  data        TEXT,                              -- JSON
  reason      TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX audit_logs_branch_time ON audit_logs (branch_id, created_at);
