# Nối camera sân với Home Assistant

SmartCourt **không** cho khách vào Home Assistant (HA). Khách chỉ có mã camera trên vé; SmartCourt giữ khóa truy cập HA
và chỉ gọi 3 lệnh cố định, đúng camera của sân đã đặt, đúng giờ đã đặt:

| Nút trên trang /cam | SmartCourt gọi HA |
|---|---|
| Bắt đầu ghi | `script.smartcourt_record_start` với `camera`, `file` |
| Dừng ghi | `script.smartcourt_record_stop` với `camera`, `file` |
| Chụp ảnh | `camera.snapshot` với `entity_id`, `filename` |

Hết giờ chơi mà khách chưa bấm dừng, SmartCourt tự gọi lệnh dừng.

> Phần này viết theo tài liệu của Home Assistant, chưa thử với thiết bị thật. Thử kỹ trên một sân trước khi mở bán.

## 1. Biến môi trường của SmartCourt

```
HA_URL=http://homeassistant.local:8123
HA_TOKEN=...            # Long-lived access token: hồ sơ người dùng HA → Security. Không đưa vào git.
HA_MEDIA_DIR=/media/smartcourt          # thư mục HA ghi tệp (đường dẫn HA nhìn thấy)
SMARTCOURT_VIDEO_DIR=/mnt/ha-media/smartcourt   # CÙNG thư mục đó, đường dẫn SmartCourt nhìn thấy
```

Hai biến cuối phải trỏ về **cùng một thư mục** (SmartCourt chạy cùng máy với HA, hoặc thư mục `/media` của HA được
chia sẻ qua mạng SMB/NFS rồi gắn vào máy SmartCourt). SmartCourt nhận video khi tệp xuất hiện trong thư mục này và tự
xóa tệp sau 48 giờ.

Nên tạo một tài khoản HA riêng cho SmartCourt (không phải quản trị) để lấy token.

## 2. Gắn camera cho sân

Trong **Quản trị → Sân & camera**, bật camera và nhập tên camera trong HA của từng sân, ví dụ `camera.san_a01`.

## 3. Cấu hình trong Home Assistant

`configuration.yaml`:

```yaml
homeassistant:
  allowlist_external_dirs:
    - /media/smartcourt

# Ghi luồng RTSP bằng ffmpeg (có sẵn trong HA). Ghi ra tệp .part rồi đổi tên khi xong,
# để SmartCourt chỉ nhận tệp đã hoàn chỉnh. -t 10800: tối đa 3 giờ cho chắc.
shell_command:
  smartcourt_rec_start: >-
    sh -c 'ffmpeg -nostdin -loglevel error -rtsp_transport tcp -i "{{ rtsp }}" -c copy -movflags +faststart
    -t 10800 "{{ file }}.part.mp4" & echo $! > "{{ file }}.pid"'
  smartcourt_rec_stop: >-
    sh -c 'kill -INT $(cat "{{ file }}.pid"); sleep 3; mv "{{ file }}.part.mp4" "{{ file }}"; rm -f "{{ file }}.pid"'
```

`scripts.yaml`:

```yaml
smartcourt_record_start:
  alias: SmartCourt - bắt đầu ghi
  mode: parallel
  fields:
    camera: {}
    file: {}
  variables:
    rtsp_map:
      camera.san_a01: !secret rtsp_san_a01
      camera.san_a02: !secret rtsp_san_a02
  sequence:
    - action: shell_command.smartcourt_rec_start
      data:
        rtsp: "{{ rtsp_map[camera] }}"
        file: "{{ file }}"

smartcourt_record_stop:
  alias: SmartCourt - dừng ghi
  mode: parallel
  fields:
    camera: {}
    file: {}
  sequence:
    - action: shell_command.smartcourt_rec_stop
      data:
        file: "{{ file }}"
```

`secrets.yaml` (địa chỉ RTSP có mật khẩu camera, không chia sẻ):

```yaml
rtsp_san_a01: rtsp://user:pass@192.168.1.21:554/stream1
rtsp_san_a02: rtsp://user:pass@192.168.1.22:554/stream1
```

Chụp ảnh dùng sẵn dịch vụ `camera.snapshot` của HA, không cần cấu hình thêm.

## 4. Kiểm tra

1. Khởi động lại HA, thử chạy `script.smartcourt_record_start` trong Developer tools với
   `camera: camera.san_a01`, `file: /media/smartcourt/thu.mp4`, đợi 10 giây rồi chạy `smartcourt_record_stop`.
   Phải thấy tệp `thu.mp4` trong thư mục dùng chung.
2. Đặt một đơn thử trên sân camera, mở /cam, nhập mã trên vé, bấm ghi / dừng / chụp và tải về trên trang vé.
3. Trang Sân & camera hiện "Máy ghi: Home Assistant" khi đã nhận cấu hình.
