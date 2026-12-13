-- SmartCourt • Camera do khách tự điều khiển bằng mã (thay cho tự ghi khi check-in)
--
-- Mỗi đơn trên sân camera có một mã điều khiển, chỉ hiệu lực trong giờ đã đặt. Với mã, khách tự
-- bắt đầu ghi, dừng ghi, chụp ảnh (qua Home Assistant). Mỗi đơn có thể có nhiều video và ảnh;
-- tất cả tải được tới 48 giờ sau khi hết giờ chơi, rồi tự xóa.

-- Camera của sân trong Home Assistant (vd. camera.san_a01). Thay cho địa chỉ RTSP trực tiếp.
ALTER TABLE courts ADD COLUMN camera_entity TEXT;
ALTER TABLE courts DROP COLUMN camera_source;

-- Chỉ lưu bản băm của mã điều khiển; mã hiển thị được tính lại từ khóa bí mật của máy chủ.
ALTER TABLE bookings ADD COLUMN camera_code_hash TEXT;
CREATE UNIQUE INDEX bookings_camera_code ON bookings (camera_code_hash) WHERE camera_code_hash IS NOT NULL;

-- Video và ảnh của khách. RECORDING -> PROCESSING (đang hoàn tất tệp) -> READY -> DELETED. FAILED khi lỗi.
CREATE TABLE camera_media (
  id            TEXT PRIMARY KEY,
  booking_id    TEXT NOT NULL REFERENCES bookings(id),
  court_id      TEXT NOT NULL REFERENCES courts(id),
  kind          TEXT NOT NULL CHECK (kind IN ('video', 'photo')),
  driver        TEXT NOT NULL,                  -- mock | homeassistant
  status        TEXT NOT NULL CHECK (status IN ('RECORDING', 'PROCESSING', 'READY', 'FAILED', 'DELETED')),
  started_at    TEXT NOT NULL,
  ended_at      TEXT,
  storage_key   TEXT NOT NULL,                  -- tên tệp trong thư mục video
  size_bytes    INTEGER,
  duration_s    INTEGER,
  expires_at    TEXT NOT NULL,                  -- hết giờ chơi + 48 giờ
  error         TEXT,
  downloads     INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  deleted_at    TEXT
);
CREATE INDEX camera_media_booking ON camera_media (booking_id, created_at);
CREATE INDEX camera_media_status ON camera_media (status, expires_at);
-- Mỗi đơn chỉ ghi một video tại một thời điểm.
CREATE UNIQUE INDEX camera_media_one_recording ON camera_media (booking_id) WHERE status = 'RECORDING';

-- Giữ lại các video đã ghi theo cách cũ.
INSERT INTO camera_media (id, booking_id, court_id, kind, driver, status, started_at, ended_at, storage_key,
                          size_bytes, duration_s, expires_at, error, downloads, created_at, deleted_at)
SELECT id, booking_id, court_id, 'video', driver,
       CASE status WHEN 'RECORDING' THEN 'FAILED' ELSE status END,
       started_at, ended_at, COALESCE(storage_key, id || '.mp4'), size_bytes, duration_s,
       COALESCE(expires_at, planned_end), error, downloads, created_at, deleted_at
FROM recordings;
DROP TABLE recordings;
