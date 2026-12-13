-- SmartCourt M2 • Tiền thu, hoàn tiền, chi phí

-- Tiền nhận cho một đơn. M2: nhân viên ghi nhận khi xác nhận (tiền mặt / chuyển khoản).
-- M3: cổng thanh toán ghi vào cùng bảng (provider + external_ref duy nhất).
CREATE TABLE payments (
  id            TEXT PRIMARY KEY,
  booking_id    TEXT NOT NULL REFERENCES bookings(id),
  branch_id     TEXT NOT NULL REFERENCES branches(id),
  method        TEXT NOT NULL CHECK (method IN ('cash', 'transfer', 'card', 'gateway', 'other')),
  provider      TEXT,
  external_ref  TEXT,
  amount        INTEGER NOT NULL CHECK (amount > 0),
  fee           INTEGER NOT NULL DEFAULT 0 CHECK (fee >= 0),   -- phí giao dịch (chi phí trực tiếp)
  paid_at       TEXT NOT NULL,
  recorded_by   TEXT REFERENCES users(id),
  note          TEXT,
  created_at    TEXT NOT NULL
);
CREATE UNIQUE INDEX payments_provider_ref ON payments (provider, external_ref) WHERE external_ref IS NOT NULL;
CREATE INDEX payments_branch_time ON payments (branch_id, paid_at);
CREATE INDEX payments_booking ON payments (booking_id);

CREATE TABLE refunds (
  id            TEXT PRIMARY KEY,
  payment_id    TEXT NOT NULL REFERENCES payments(id),
  booking_id    TEXT NOT NULL REFERENCES bookings(id),
  branch_id     TEXT NOT NULL REFERENCES branches(id),
  amount        INTEGER NOT NULL CHECK (amount > 0),
  refunded_at   TEXT NOT NULL,
  reason        TEXT NOT NULL,
  approved_by   TEXT REFERENCES users(id),
  external_ref  TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX refunds_branch_time ON refunds (branch_id, refunded_at);

-- Chi phí. court_id có giá trị = chi phí trực tiếp của sân đó.
-- court_id NULL = chi phí chung: branch_id có giá trị thì phân bổ cho các sân của chi nhánh,
-- branch_id NULL thì phân bổ cho mọi sân trong chuỗi. Phân bổ theo giờ có thể bán.
CREATE TABLE expenses (
  id               TEXT PRIMARY KEY,
  organization_id  TEXT NOT NULL REFERENCES organizations(id),
  branch_id        TEXT REFERENCES branches(id),
  court_id         TEXT,
  category         TEXT NOT NULL CHECK (category IN (
                     'rent', 'staff', 'electricity', 'network', 'ai', 'marketing',
                     'maintenance', 'repair', 'transaction_fee', 'other')),
  amount           INTEGER NOT NULL CHECK (amount > 0),
  period           TEXT NOT NULL,                -- tháng phân bổ 'YYYY-MM'
  spent_on         TEXT NOT NULL,                -- ngày chứng từ 'YYYY-MM-DD'
  is_estimate      INTEGER NOT NULL DEFAULT 0 CHECK (is_estimate IN (0, 1)),
  note             TEXT,
  document_ref     TEXT,
  created_by       TEXT REFERENCES users(id),
  created_at       TEXT NOT NULL,
  deleted_at       TEXT,
  deleted_by       TEXT REFERENCES users(id),
  FOREIGN KEY (court_id, branch_id) REFERENCES courts(id, branch_id),
  CHECK (court_id IS NULL OR branch_id IS NOT NULL)
);
CREATE INDEX expenses_period ON expenses (organization_id, period);
