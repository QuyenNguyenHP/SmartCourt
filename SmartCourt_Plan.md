# SmartCourt \| Kế hoạch triển khai chuỗi sân Pickleball

Phiên bản 1.0 • 13/12/2026 • Chi nhánh thử nghiệm A, 4 sân  
Mục tiêu đầu tiên là bán được một ca sân từ điện thoại, ghi nhận đúng tiền và hiển thị giao dịch trên báo cáo tháng. Sau đó mới kết nối thiết bị thật. Khách vẫn có thể đặt sân và check-in khi dịch vụ AI tạm ngừng.

## 01\. Bắt đầu từ đâu?

Trong buổi đầu, tạo chi nhánh A, thêm bốn sân và làm màn hình chọn ngày. Khi khách chọn sân 02 từ 19h đến 21h, hệ thống phải báo đúng giá, giữ chỗ và chặn người khác đặt trùng. Dùng hai điện thoại để thử trước khi làm giao diện đẹp.

### Lộ trình theo ngày công

Mốc dưới đây là ước tính cho một người phát triển quen web và Home Assistant. Chưa tính thời gian chờ duyệt cổng thanh toán, lắp thiết bị hoặc kiểm thử với khách thật. Nếu chỉ làm buổi tối, chia mỗi ngày công thành nhiều buổi.  
M0 • Ngày 1\. Chốt quy tắc, khởi tạo ứng dụng, dữ liệu mẫu và đăng nhập quản trị.  
M1 • Ngày 2–4. Website trên điện thoại, bảng giá, lịch trống, giữ sân và nhân viên xác nhận thủ công. Cuối mốc có thể nhận đặt thử nội bộ.  
M2 • Ngày 5–7. Dashboard hôm nay, lịch tháng, nhập chi phí, xem hiệu quả từng sân và xuất CSV.  
M3 • Ngày 8–10. Tích hợp một cổng thanh toán, đối soát và phát vé QR. Có thể mở bán giới hạn khi nhân viên trực quầy và đã thử giao dịch thật.  
M4 • Ngày 11–14. Kiosk quét QR, kết nối Home Assistant, thử trên thiết bị giả lập rồi sân A02. Mở lần lượt ba sân còn lại sau khi pilot đạt yêu cầu.  
M5 • Ngày 15–17. Assist dùng AI cloud, trả lời câu hỏi, tra lịch và chuyển khách sang bước xác nhận đặt sân.  
M6 • Ngày 18–20. Thử nhân bản B có 5 sân và C có 6 sân, kiểm tra phân quyền, sao lưu và xử lý sự cố. Dành thêm ít nhất một tuần chạy có người giám sát trước khi cân nhắc vận hành tự phục vụ.

### Giả định để có thể bắt tay làm ngay

Thử nghiệm tại Việt Nam, VND, múi giờ Asia/Ho\_Chi\_Minh. Mỗi chi nhánh tự cấu hình giờ mở cửa, ngày nghỉ, giá, thời lượng và cửa vào. Dữ liệu mẫu dùng 06h–22h, bước 30 phút, thuê tối thiểu 60 phút, giữ chỗ 10 phút, thanh toán đủ trước khi cấp vé. Đây là thông số thử nghiệm.  
Chỉ bán một sân trên mỗi booking ở V1. Khách có thể đặt không cần tài khoản. Nhân viên có thể nhập booking tại quầy. Chưa cần app riêng, nhận diện khuôn mặt, GPU, PLC mới, tích điểm hoặc đồng bộ nhiều kênh chat.

## 02\. Kiến trúc tối giản

Dùng một ứng dụng Next.js với TypeScript cho cả trang khách, quản trị và API. Dùng PostgreSQL quản lý sẵn, chẳng hạn Supabase, kèm đăng nhập nhân viên. Một tác vụ nền xử lý giữ chỗ hết hạn, nhắc giờ, đối soát và gửi lại thông báo. Dùng cùng kho mã, tách cấu hình thử nghiệm và chính thức.  
Cloud quản lý lịch, giá, tiền, vé, quyền truy cập và báo cáo. Đây là nguồn dữ liệu chuẩn cho cả chuỗi. Website và dashboard cùng gọi một lớp nghiệp vụ. Lúc đầu cập nhật lịch mỗi 15 giây và tải lại ngay sau khi đặt. Chỉ bổ sung realtime khi có nhu cầu.  
Tại từng cơ sở, dùng Home Assistant đang có cùng thiết bị thông minh tương thích. Một tiến trình nhỏ tại sân gọi ra cloud qua HTTPS, nhận việc của đúng chi nhánh rồi gọi script nội bộ của Home Assistant. Có thể chạy tiến trình này trên máy kiosk hoặc thiết bị sẵn có hỗ trợ chạy dịch vụ nền. Không cần mở cổng Home Assistant trực tiếp ra Internet.  
Home Assistant Assist là giao diện hội thoại. Chọn Conversation Agent dùng API cloud, ví dụ OpenAI Conversation. Nhà cung cấp xử lý mô hình và có thể tính phí theo lượt dùng. Phần cứng tại sân chỉ cần đảm nhiệm điều khiển, kiosk và kết nối. Kiểm tra tương thích của thiết bị hiện có trước khi chọn nơi chạy tiến trình.

### Đầu việc ngày 1

01 • Tạo môi trường test, cơ sở dữ liệu, tài khoản chủ chuỗi và quản lý A. Tạo nhánh A với bốn sân bằng dữ liệu mẫu. Tạo thêm B và C ở chế độ ẩn để thử phân quyền.  
02 • Tạo trang /a, /a/book, /booking/{id}, /admin/today, /admin/reports và /kiosk. Trang khách chỉ hiện giờ trống. Trang xem vé cần liên kết bí mật hoặc xác thực bổ sung, không chỉ dựa vào mã đơn.  
03 • Đăng ký cổng thanh toán song song từ ngày đầu. Chuẩn bị tên miền, ảnh thật, vị trí bản đồ, hotline, giá, nội quy, chính sách mưa và hoàn tiền. Chọn kênh gửi vé dự phòng.  
04 • Lập danh sách gồm mã chi nhánh, mã sân, cửa chung, nhóm đèn, cảm biến cửa, phương thức điều khiển tay và người xử lý sự cố.

## 03\. Website và đặt sân

### Màn hình khách

Trang chủ có nút Đặt sân nổi bật, danh sách chi nhánh, ảnh, bản đồ, giá theo giờ, tiện ích và chính sách đổi lịch. Mỗi chi nhánh có URL riêng để chia sẻ lên Facebook và Google Maps. Ghi nguồn truy cập UTM vào booking nếu có.  
Trang lịch hiển thị ngày và từng sân dưới dạng cột trên máy tính. Trên điện thoại, chọn ngày và giờ rồi liệt kê các sân còn trống. Dùng chữ kèm màu cho các trạng thái Trống, Đang giữ, Đã đặt, Bảo trì. Không công khai tên hoặc số điện thoại người khác.  
Trang xác nhận hiển thị chi nhánh, địa chỉ, sân, ngày, giờ bắt đầu và kết thúc, giá từng khung giờ, tổng tiền, thời hạn giữ chỗ, chính sách hủy và số liên lạc. Có nút đổi giờ trước khi trả tiền.

### Quy tắc tránh đặt trùng

Máy chủ tự tính giá và lưu bảng giá tại thời điểm đặt. Ví dụ 17h30–19h với giá trước 18h là 100.000đ/giờ và sau 18h là 150.000đ/giờ thì khách trả 200.000đ. Đổi bảng giá ngày mai không làm thay đổi đơn cũ.  
Với bước 30 phút, tạo một dòng court\_slots cho mỗi nửa giờ giữ sân. Khóa duy nhất trên court\_id và slot\_start. Ghi toàn bộ các dòng trong một giao dịch. Nếu một dòng bị trùng, hủy cả giao dịch và đề nghị giờ khác. Ca 19h–21h không chiếm ô 21h.  
Dùng cùng cơ chế cho đặt tại quầy, bảo trì và gia hạn. Khi hết hạn giữ, khóa đơn, kiểm tra trạng thái rồi giải phóng ô trong cùng giao dịch. Giữ lịch sử booking để đối soát. Chạy dọn định kỳ và kiểm tra lại khi có lượt đặt mới.  
Nghiệm thu M1 • Hai người cùng giữ A02 lúc 19h, chỉ một người thành công. A01 và B02 cùng giờ vẫn đặt được. Đặt 19h–21h và 21h–22h được phép. Khi mất mạng giữa bước tạo đơn, gửi lại cùng mã yêu cầu không tạo đơn thứ hai.

## 04\. Dashboard chủ sân

### Hôm nay

Hiện giờ địa phương, số sân đã check-in trên tổng sân, tiền nhận hôm nay, đơn chờ tiền, đơn đã trả chưa tới, cảnh báo thiết bị và lịch sắp tới. Mỗi thẻ sân hiển thị booking hiện tại, thời gian còn lại, ca kế tiếp, đèn thực tế và lần cập nhật cuối.  
Thao tác nhanh gồm tạo đơn tại quầy, đổi sân, gia hạn, khóa sân bảo trì, xác nhận khách đến, ghi chi phí và báo sự cố. Đổi sân cần giữ được sân mới trước khi giải phóng sân cũ, thu hồi vé cũ và cập nhật lệnh thiết bị đang chờ.

### Báo cáo tháng

Bộ lọc gồm tháng, chi nhánh, sân, kênh đặt và phương thức thanh toán. Có dòng tổng toàn chuỗi, tổng từng cơ sở và chi tiết từng sân. Cho phép bấm vào số liệu để mở danh sách booking hoặc chi phí nguồn. Xuất CSV đúng bộ lọc.  
Các cột chính gồm giờ có thể bán, giờ đã bán, giờ có check-in, giờ thực chơi nếu đo được, tỷ lệ lấp đầy, lượt vắng, doanh thu thuần, chi phí trực tiếp, chi phí chung phân bổ, lợi nhuận vận hành ước tính và biên lợi nhuận.  
Giờ có thể bán \= giờ mở cửa theo lịch từng ngày trừ thời gian bảo trì hoặc đóng sân. Chỉ trừ phần giao với giờ mở, không trừ hai lần khi các khoảng đóng bị trùng.  
Giờ đã bán \= tổng giờ của các ca hợp lệ đã xác nhận, loại đơn hủy và giữ tạm. Giờ có check-in \= thời lượng đặt của các ca đã check-in. Nếu có cả thời điểm vào và rời sân, tính riêng thời gian hiện diện trong ca. Nếu thiếu thời điểm ra, ghi chưa đo được. Đèn bật không chứng minh có người chơi.  
Lấp đầy thương mại \= giờ đã bán / giờ có thể bán. Toàn chuỗi dùng tổng giờ đã bán chia tổng giờ có thể bán. Nếu mẫu số bằng 0, hiển thị N/A. Biểu đồ nhiệt theo thứ và giờ giúp tìm khoảng trống cần khuyến mãi.  
Tiền thực thu trong tháng \= tiền nhận thành công trừ tiền hoàn thực tế theo ngày giao dịch. Doanh thu sân thuần theo tháng phục vụ \= giá dịch vụ được ghi nhận sau giảm giá và hoàn liên quan. Khoản trả trước cho tháng sau chỉ vào dòng tiền tháng này. Phân bổ ca qua tháng theo từng ô giá. Ghi riêng phí hủy và khoản giữ lại do khách vắng.  
Lợi nhuận vận hành ước tính \= doanh thu thuần trừ chi phí trực tiếp trừ chi phí chung phân bổ. Trực tiếp gồm phí giao dịch, điện theo công tơ hoặc ước tính có nhãn, sửa chữa riêng. Chi phí chung gồm tiền thuê, nhân sự, mạng, AI, marketing và bảo trì chung. Mặc định phân bổ theo giờ có thể bán của từng sân. Không tính lại khoản đã phân bổ khi cộng toàn chuỗi.  
Biên lợi nhuận \= lợi nhuận vận hành / doanh thu thuần. Nếu thiếu chi phí, hiện cảnh báo “Chưa đủ chi phí” và số tạm tính. Đây là báo cáo quản trị, chưa bao gồm các khoản như thuế, lãi vay hoặc khấu hao nếu chưa nhập.

### Dữ liệu kiểm thử báo cáo A02

Tháng 30 ngày, mở 16 giờ/ngày, bảo trì 10 giờ. Công suất là 470 giờ. Bán được 282 giờ, trong đó 270 giờ thuộc đơn có check-in. Lấp đầy 60%, tỷ lệ giờ có check-in trên công suất 57,45%.  
Giả sử giá bình quân 150.000đ/giờ, không giảm hay hoàn. Doanh thu 42.300.000đ. Trừ 3.300.000đ chi phí trực tiếp và 12.000.000đ chi phí chung đã phân bổ, còn 27.000.000đ, biên 63,83%. Đây là số mẫu để kiểm thử.  
Nghiệm thu M2 • Tổng chi phí phân bổ khớp số đã nhập. Một đơn trả ngày 30/6 cho ca 1/7 xuất hiện trong dòng tiền tháng 6 và doanh thu tháng 7\. Thử thêm sân giữa tháng, chỉ tính công suất từ ngày mở thật.

## 05\. Thanh toán và phát vé

Chọn một nhà cung cấp trước. Nếu triển khai tại Việt Nam, có thể thử payOS sau khi xác nhận điều kiện mở kênh. Khi chưa có tài khoản, dùng môi trường mô phỏng và cho nhân viên có quyền đối chiếu thủ công với giao dịch thực tế.  
01 • Tạo booking HELD. Máy chủ tạo yêu cầu thanh toán với mã đơn duy nhất, số tiền nguyên VND, hạn thanh toán và liên kết quay lại. Hiện QR thanh toán cùng đồng hồ đếm ngược.  
02 • Khi khách quay lại, trang đơn đọc trạng thái từ máy chủ. Chỉ xác nhận khi nhận webhook đã kiểm tra chữ ký hoặc tra cứu giao dịch hợp lệ qua API nhà cung cấp. Đối chiếu mã đơn, số tiền, tài khoản nhận và trạng thái thành công.  
03 • Khóa đơn khi xử lý. Lưu mã giao dịch duy nhất, cập nhật PAID và CONFIRMED, chuyển ô giữ sang đã bán và tạo nhiệm vụ phát vé trong một giao dịch. Webhook trùng trả kết quả cũ. Gửi vé lỗi thì thử lại, không thu tiền lần nữa.  
04 • Nếu chuyển thiếu, chuyển thừa, trả hai lần hoặc trả sau hạn, đưa vào danh sách cần đối soát. Không tự ghi đè lịch đã bán. Nhân viên xác minh, đưa ra khung giờ khác hoặc hoàn theo chính sách. Lưu người duyệt và mã hoàn.  
05 • Hiện QR vào sân riêng trên trang vé, kèm địa chỉ và hướng dẫn. Gửi liên kết qua email hoặc kênh đã cấu hình. Mã QR thanh toán không có quyền mở cửa.  
06 • Cuối ngày so tổng số đơn, tiền nhận, hoàn, phí và khoản lệch với sao kê cổng thanh toán. Lập hàng chờ nếu webhook không tới. Trước khi chốt báo cáo tháng, kiểm tra đơn còn treo và đối chiếu các khoản điều chỉnh.  
Nghiệm thu M3 • Thử trả đúng, sai tiền, webhook lặp, trang báo thành công giả, hủy trước khi thanh toán, hết hạn rồi mới nhận tiền, mất webhook và gửi vé thất bại. Chỉ đơn đủ điều kiện nhận vé. Thực hiện một giao dịch nhỏ có kiểm soát và kiểm tra quy trình hoàn trước mở bán.

## 06\. QR tại cửa và Home Assistant

### Luồng khách đến sân

Khách mở vé trên điện thoại, đưa QR vào đầu đọc ở cửa chi nhánh. Dùng một kiosk chung cho mọi sân. Đầu đọc USB giả lập bàn phím giúp đơn giản hóa giao diện. Máy chủ lấy chi nhánh từ danh tính kiosk đã đăng ký và tra sân theo booking.  
Mã vé là chuỗi ngẫu nhiên khó đoán, chỉ lưu bản băm ở máy chủ, không chứa tên, điện thoại hoặc mã điều khiển. Đề xuất cho check-in từ 10 phút trước giờ bắt đầu đến trước lúc hết ca. Khi hủy, đổi sân hoặc cấp lại, thu hồi mã trước đó. Mã có thể bị chia sẻ nên bổ sung OTP nếu cần xác thực người đặt.  
Khi quét, kiểm tra chi nhánh, thời gian, trạng thái thanh toán, vé, booking và sân có bị khóa bảo trì hay không. Trong cùng giao dịch, ghi nhận check-in một lần và tạo hai công việc độc lập cho cửa và đèn. Kiosk hiển thị “Đang mở cửa” rồi chỉ báo thành công khi có phản hồi tương ứng.  
Nếu đến sớm, cho vào khu chờ theo quy định và chỉ bật đèn khi ca được phép bắt đầu. Nếu sân trước còn khách, không giành quyền điều khiển. QR đã dùng chỉ trả lại trạng thái lần trước. Khách ra vào lại hoặc đồng đội đến trễ dùng quy trình hỗ trợ riêng, không tái sử dụng vé vô hạn.

### Cấu hình tối thiểu mỗi chi nhánh

Tạo script nội bộ cho phép vào cửa trong khoảng ngắn theo tính năng khóa, script đặt trạng thái đèn ON/OFF từng sân và cảm biến phản hồi. Ví dụ A có lock.main\_entrance, binary\_sensor.main\_door, light.court\_01 đến light.court\_04. Tên thật được ánh xạ trong cấu hình tại A.  
Mỗi lệnh gồm command\_id, branch\_id, booking\_id, court\_id, action, expires\_at và trạng thái. Chỉ chấp nhận danh sách hành động cố định. Khách và AI không được truyền entity\_id tùy ý. Dùng lệnh đặt ON hoặc OFF, tránh toggle vì gửi lại có thể đảo trạng thái.  
Tiến trình tại A lấy lệnh của A qua kết nối đi ra, kiểm tra hạn và mã đã xử lý, gọi script HA, gửi lại kết quả. Lệnh mở cửa hết hạn nhanh và không tự phát lại sau khi mạng phục hồi. Khi kết quả mở khóa không rõ, yêu cầu hỗ trợ thay vì tự mở thêm lần nữa.  
Theo dõi riêng khóa đã nhả, cửa đã mở và cửa đã đóng nếu cảm biến cho phép. Nếu thiếu cảm biến, chỉ báo đã gửi lệnh hoặc khóa đã nhả theo phản hồi nhận được. Khi đèn không phản hồi, thử lại một lần nếu còn hiệu lực rồi cảnh báo nhân viên.

### Quy tắc kết thúc ca

Trước 10 phút, gửi nhắc giờ và hiển thị nút gia hạn nếu còn chỗ. Khi gia hạn, giữ ô mới, thu tiền rồi cập nhật giờ kết thúc. Trước mọi lệnh tắt, đọc lại lịch mới nhất, trạng thái gia hạn, chế độ thủ công và ca tiếp theo.  
Nếu ca kế tiếp nối liền và khách đã check-in, giữ đèn liên tục. Nếu không, thông báo hết giờ và áp dụng thời gian thu dọn, ví dụ 5 phút. Khi còn người hoặc không xác định được điều kiện tắt an toàn, giữ chiếu sáng cần thiết và báo người trực. Không dùng tình trạng đèn để quyết định khóa lối ra.  
Duy trì chiếu sáng lối đi, khả năng thoát ra và quyền can thiệp thủ công độc lập với ứng dụng. Trước khi cho khách tự phục vụ, thử thực tế với đơn vị phụ trách cửa và điện. Nút điều khiển tay có lý do, người thao tác, hạn ghi đè và nhật ký.

### Kịch bản chạy thử A02

19h–21h, khách trả tiền đủ. Quét 18h45 bị từ chối vì quá sớm. Quét 18h55 tại A hợp lệ, cửa được cấp quyền một lần. Đèn A02 bật lúc 19h. A01, A03, A04 không thay đổi. Quét lại không mở lần nữa. Lúc 20h50 gửi nhắc. Nếu mua thêm 30 phút, lệnh tắt cũ lúc 21h bị vô hiệu.  
Nghiệm thu M4 • Chạy trước với công tắc ảo, sau đó với sân A02 khi có nhân viên. Thử sai cơ sở, vé hủy, mất mạng giữa lần quét, khóa kẹt, đèn không báo trạng thái, ca liền nhau và khởi động lại HA. Chỉ nhân rộng khi không có lần mở sai cửa, bật sai sân hoặc tắt nhầm ca.

## 07\. AI qua Home Assistant Assist

Giai đoạn đầu dùng Assist cho quản lý. Cấu hình một Conversation Agent dùng API cloud. Bật giới hạn chi tiêu và theo dõi chi phí theo tháng. Bắt đầu bằng văn bản, thử giọng nói tiếng Việt sau khi đo độ trễ trong môi trường sân ồn.  
Cấp dữ liệu đọc qua cảm biến tổng hợp hoặc intent tùy chỉnh kết nối API nội bộ. Không tự động cấp quyền truy cập database khi cài agent. Với câu hỏi theo ngày giờ linh hoạt, cần viết công cụ gọi API tra lịch và kiểm tra tham số. Không đưa khóa cửa, công tắc đèn hoặc dữ liệu tài chính vào trợ lý khách.  
Khách hỏi “Tối nay chi nhánh B còn sân từ 19h đến 21h không?” → hỏi lại khi thiếu chi nhánh hoặc ngày, lấy giờ trống và giá từ API, trả liên kết đặt có sẵn lựa chọn. Khách bấm xác nhận trên web, máy chủ kiểm tra lại và tạo giữ chỗ. Nếu API lỗi, cung cấp đường dẫn lịch và hotline.  
Chủ chuỗi hỏi “Tháng này sân nào có lãi thấp nhất?” → xác thực tài khoản quản trị, gọi báo cáo đã tính sẵn, nêu kỳ, chi nhánh và các khoản chi còn thiếu. Không gửi dữ liệu nhận dạng khách cho mô hình khi không cần.  
Chat website và Messenger cần kết nối riêng với backend. Giai đoạn đầu ưu tiên nút Đặt sân trên fanpage. Sau đó thêm chatbot, câu hỏi thường gặp, chuyển người trực khi có tranh chấp và báo cáo hiệu quả từng nguồn. Chỉ gửi ưu đãi cho khách đồng ý nhận.  
Nghiệm thu M5 • Thử 20 câu hỏi mẫu, đối chiếu giá với web. Thử yêu cầu mở cửa qua chat, xem doanh thu bằng tài khoản khách và truy cập cơ sở khác. Tắt dịch vụ AI rồi chạy lại đặt, thanh toán, quét QR và điều khiển đèn.

## 08\. Cấu trúc dữ liệu và phân quyền chuỗi

Một tổ chức có nhiều chi nhánh. Một chi nhánh có nhiều sân và có thể dùng chung một cửa. Số sân được lấy từ danh sách sân đang hoạt động. Không viết cố định bốn sân trong giao diện, báo cáo hoặc automation.

### Nhóm bảng tối thiểu

organizations, branches, courts • ID, mã, tên, múi giờ, tiền tệ, ngày bắt đầu và ngừng hoạt động. Mã sân duy nhất trong chi nhánh. A02 và B02 dùng hai ID khác nhau.  
opening\_hours, closures, price\_rules • Giờ mở theo thứ, ngoại lệ ngày lễ, thời gian bảo trì, giá riêng từng sân, ngày hiệu lực và độ ưu tiên. Lưu thời điểm chuẩn UTC, hiển thị và tính kỳ theo giờ địa phương.  
customers, bookings, court\_slots • Khách, chi nhánh, sân, thời gian, giá đã chốt, nguồn đặt, trạng thái, hạn giữ và lý do hủy. Khóa ngoại bảo đảm sân thuộc đúng chi nhánh.  
payments, refunds, expenses • Mã nhà cung cấp, giao dịch ngoài, số tiền, thời điểm, loại chi phí, sân nếu có, kỳ phân bổ và chứng từ. Không xóa lịch sử thanh toán khi hủy lịch.  
passes, checkins, devices, commands • Bản băm vé, hiệu lực, thời điểm dùng, kiosk, ánh xạ thiết bị, trạng thái phản hồi và lỗi.  
memberships, audit\_logs • Vai trò theo cơ sở, người thao tác, thời gian, thay đổi và lý do. Mọi API đều lọc theo quyền phía máy chủ.

### Quyền sử dụng

Chủ chuỗi xem toàn bộ. Quản lý chỉ xem và điều chỉnh cơ sở được giao. Lễ tân tạo đơn và check-in, không tự duyệt hoàn. Kế toán đối soát và nhập chi phí. Kiosk chỉ xác minh vé trong cơ sở. Khách chỉ xem đơn của mình. Tài khoản nhân viên có xác thực hai bước.

### Thêm chi nhánh B và C

Tạo B với 5 sân, sao chép quy tắc từ A và chỉnh lại giá. Tạo C với 6 sân. Đăng ký từng kiosk và HA bằng thông tin truy cập riêng. Ánh xạ cửa chung và đèn từng sân, thử ở chế độ giả lập, đặt thử một ca rồi mới mở công khai.  
Nghiệm thu M6 • Chủ chuỗi thấy 15 sân khi cả ba cơ sở hoạt động. Quản lý B chỉ thấy 5 sân dù thay URL. Vé A02 không mở cửa B. Mất kết nối C không ảnh hưởng A hoặc B. Báo cáo tổng bằng tổng ba cơ sở sau khi loại chi phí trùng.

## 09\. Vận hành và xử lý sự cố

Mất Internet • V1 không xác nhận vé mới khi chưa kiểm tra được máy chủ. Hiện hotline, dùng mạng dự phòng hoặc nhân viên kiểm tra lịch. Giữ khả năng ra ngoài. Nếu cần offline hoàn toàn, triển khai sau với vé ký số, danh sách thu hồi, giới hạn thời gian dữ liệu và nhật ký đồng bộ.  
HA gián đoạn • Website tiếp tục nhận đặt với cảnh báo nội bộ. Nếu không thể phục vụ, khóa bán khung giờ bị ảnh hưởng và thông báo khách đã đặt. Khi phục hồi, đối chiếu trạng thái thực tế với lịch hiện hành, bỏ lệnh cũ.  
Hằng ngày • Kiểm tra kết nối kiosk và HA, đối chiếu tiền, xem khách vắng, lệnh lỗi và ghi chú bàn giao. Có người nhận cảnh báo và số hỗ trợ tại cửa.  
Hằng tuần • Kiểm tra vé hết hạn, quyền nhân viên, thử thiết bị dự phòng, rà chi phí API và đơn chưa hoàn. Sao lưu dữ liệu mỗi ngày và định kỳ khôi phục vào môi trường thử.  
Hằng tháng • Khóa kỳ sau đối soát, lưu CSV, rà sân có tỷ lệ lấp đầy thấp, xem giá theo giờ và chọn một thử nghiệm marketing. Đo hiệu quả bằng doanh thu sau ưu đãi và chi phí chiến dịch.

### Điều kiện mở bán tự phục vụ

Chỉ bỏ trực quầy khi đã có phương án hỗ trợ từ xa, kiểm tra thoát ra khi mất điện hoặc mất mạng, thực hiện thành công luồng hoàn tiền, khôi phục dữ liệu thử và chạy có giám sát qua các ca cao điểm. Nếu chưa đạt, tiếp tục bán online với người hỗ trợ tại sân.

## 10\. Tài liệu triển khai

Home Assistant • OpenAI Conversation và quyền thiết bị  
https\://www\.home-assistant.io/integrations/openai\_conversation/  
Home Assistant • REST API cho tích hợp nội bộ  
https\://developers.home-assistant.io/docs/api/rest/  
payOS • Tạo yêu cầu, kiểm tra giao dịch và webhook  
https\://payos.vn/docs/api/  
LibreBooking • Tham khảo nghiệp vụ tra lịch và check-in nếu muốn đánh giá giải pháp có sẵn  
https\://librebooking.readthedocs.io/en/stable/API.html  
