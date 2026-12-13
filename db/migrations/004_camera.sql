-- SmartCourt • Sân có camera (dịch vụ ghi hình trận đấu), giai đoạn 1

-- Sân có camera và phụ phí theo giờ (cộng vào giá bảng của từng ô giờ).
ALTER TABLE courts ADD COLUMN has_camera INTEGER NOT NULL DEFAULT 0 CHECK (has_camera IN (0, 1));
ALTER TABLE courts ADD COLUMN camera_fee_per_hour INTEGER NOT NULL DEFAULT 0 CHECK (camera_fee_per_hour >= 0);
-- Địa chỉ luồng camera (RTSP) cho máy ghi ở chi nhánh, dùng từ giai đoạn 2. Không hiển thị cho khách.
ALTER TABLE courts ADD COLUMN camera_source TEXT;

-- Khách đồng ý được ghi hình khi đặt sân camera, và thời điểm check-in (kích hoạt ghi).
ALTER TABLE bookings ADD COLUMN recording_consent INTEGER NOT NULL DEFAULT 0 CHECK (recording_consent IN (0, 1));
ALTER TABLE bookings ADD COLUMN checked_in_at TEXT;

-- Một bản ghi video cho mỗi lượt chơi trên sân camera.
-- RECORDING -> READY (tải được tới expires_at) -> DELETED (đã xóa tệp). FAILED khi máy ghi lỗi.
CREATE TABLE recordings (
  id            TEXT PRIMARY KEY,
  booking_id    TEXT NOT NULL UNIQUE REFERENCES bookings(id),
  court_id      TEXT NOT NULL REFERENCES courts(id),
  driver        TEXT NOT NULL,                  -- mock | edge
  status        TEXT NOT NULL CHECK (status IN ('RECORDING', 'READY', 'FAILED', 'DELETED')),
  started_at    TEXT NOT NULL,
  planned_end   TEXT NOT NULL,                  -- hết giờ đặt: tự dừng
  ended_at      TEXT,
  storage_key   TEXT,                           -- đường dẫn tệp trong kho video
  size_bytes    INTEGER,
  duration_s    INTEGER,
  expires_at    TEXT,                           -- hết hạn tải, sau đó tự xóa
  error         TEXT,
  downloads     INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  deleted_at    TEXT
);
CREATE INDEX recordings_status ON recordings (status, planned_end);
CREATE INDEX recordings_expiry ON recordings (status, expires_at);
