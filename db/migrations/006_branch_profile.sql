-- Phần giới thiệu chi nhánh trên trang chủ: mô tả, tiện ích và ảnh sân.
ALTER TABLE branches ADD COLUMN description TEXT;
ALTER TABLE branches ADD COLUMN amenities TEXT;   -- mỗi dòng một tiện ích

CREATE TABLE branch_photos (
  id           TEXT PRIMARY KEY,
  branch_id    TEXT NOT NULL REFERENCES branches(id),
  storage_key  TEXT NOT NULL UNIQUE,              -- tên tệp trong thư mục ảnh
  mime         TEXT NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes   INTEGER NOT NULL,
  caption      TEXT,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL
);
CREATE INDEX branch_photos_branch ON branch_photos (branch_id, sort_order, created_at);
