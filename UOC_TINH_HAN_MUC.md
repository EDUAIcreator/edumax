# Giai đoạn 7 — Ước tính lượt đọc/ghi/xoá mỗi ngày trên Firebase Spark

Hạn mức Spark: 50.000 lượt đọc, 20.000 lượt ghi, 20.000 lượt xoá mỗi ngày,
lưu trữ 1 GiB. Hạn mức ngày tính theo giờ Thái Bình Dương của Firebase.

## Cách tính

- Một lần `getDoc` tính 1 lượt đọc; truy vấn trả về bao nhiêu document tính
  bấy nhiêu lượt đọc. Đọc document không tồn tại vẫn tính 1 lượt.
- Mỗi lần Rules gọi `get()`, `exists()`, `getAfter()` tới một document tính
  thêm 1 lượt đọc. Cùng một document được chạm nhiều lần trong cùng một yêu
  cầu tính 1 lần. Ước tính dưới đây tính riêng từng document ghi trong một
  batch, nên là con số thận trọng; thực tế có thể thấp hơn nhờ bộ nhớ đệm
  của Rules và của Firestore trên máy người dùng.
- Dữ liệu danh mục lấy từ cache localStorage khi phiên bản chưa đổi tính 0
  lượt đọc, trừ 1 lượt đọc `config/meta` mỗi lần mở app.

## Chi phí từng thao tác của học sinh

| Thao tác | Đọc document | Đọc từ Rules | Tổng đọc | Ghi |
|---|---:|---:|---:|---:|
| Mở app / làm mới bảng điều khiển | 8 | 2 | 10 | 0 |
| Mở một đề (đề + mốc lượt làm) | 2 | 1 | 3 | 0 |
| Nạp đáp án luyện tập lúc nộp | 1 | 1 | 2 | 0 |
| Nộp bài (batch results, submissions, userStats, streaks) | 0 | 9 | 9 | 4 |
| Một vòng luyện tập trọn vẹn | 3 | 11 | 14 | 4 |
| Đối soát điểm thi thử sau khi đáp án mở | 4 | 9 | 13 | 2 |
| Xem lại bài và lời giải | 2 | 3 | 5 | 0 |
| Xem xếp hạng | 1 | 1 | 2 | 0 |
| Mở Trợ lý EduMax, kho chưa đổi phiên bản | 3 | 2 | 5 | 0 |
| Hỏi chatbot sau khi kho đã nạp trong phiên | 1 | 1 | 2 | 0 |
| Hỏi chatbot khi kho vừa đổi phiên bản, kho có 10 tài liệu | 12 | 4 | 16 | 0 |
| Gửi câu hỏi cho giáo viên | 1 | 4 | 5 | 2 |
| Giáo viên trả lời một tin nhắn | 1 | 3 | 4 | 2 |
| Mở trang lịch của học sinh 1 lớp, lớp có 10 sự kiện | 13 | 3 | 16 | 0 |
| Mở trang lịch của giáo viên 2 lớp, có lịch công tác | 24 | 6 | 30 | 0 |
| Mở Tài liệu miễn phí, có 10 tài liệu hiển thị | 10 | 3 | 13 | 0 |
| Vào phòng chờ kỳ thi trước giờ mở | 1 | 1 | 2 | 0 |
| Lưu thời khóa biểu một lớp | 1 | 1 | 2 | 1 |
| Giáo viên gửi một tài liệu miễn phí chờ duyệt | 1 | 2 | 3 | 1 |

Chi tiết 9 lượt đọc Rules khi nộp bài: kiểm tra hồ sơ học sinh đã duyệt,
đọc document đề để kiểm tra khung giờ và thang điểm, và các `getAfter()`
buộc `submissions`, `userStats`, `streaks` phải ghi cùng batch với
`results`. Đây là chi phí của việc chống giả mạo kết quả và chuỗi học.

Ngày danh mục thay đổi: học sinh tải lại phần thay đổi. Chỉ mục đề đổi tốn
thêm 1 lượt đọc mỗi học sinh; danh mục chương trình đổi tốn thêm khoảng 11
lượt đọc mỗi học sinh trong ngày đó.

## Kịch bản 1. Ngày bình thường, 500 học sinh

Giả định mỗi học sinh mở app 2 lần, làm 2 bài luyện tập, xem lại bài 1 lần.
Giáo viên 20 người mở app 3 lần và xem báo cáo hoặc chấm bài tương đương 80
lượt đọc mỗi người mỗi ngày. Phụ huynh 100 lượt xem cổng phụ huynh, mỗi lượt
khoảng 39 lượt đọc gồm hồ sơ con, thống kê, chuỗi học và lịch sử kết quả.

| Nhóm | Đọc/ngày | Ghi/ngày | Xoá/ngày |
|---|---:|---:|---:|
| 500 học sinh (53 đọc, 8 ghi mỗi em) | 26.500 | 4.000 | 0 |
| 20 giáo viên | 2.200 | 400 | 0 |
| 100 lượt xem của phụ huynh | 3.900 | 0 | 0 |
| Quản trị và vận hành | 200 | 50 | 0 |
| Danh mục thay đổi, tính bình quân ngày | 1.300 | 0 | 0 |
| **Tổng** | **34.100** | **4.450** | **~0** |

Kết luận: ngày bình thường dùng khoảng 68% hạn mức đọc và 22% hạn mức ghi.

## Kịch bản 2. Giờ vàng, cả trường cùng thi thử

Giả định 500 học sinh cùng mở app, nộp một kỳ thi thử, làm thêm một bài
luyện tập, xem lại bài, và giáo viên chấm toàn bộ 500 bài trong ngày.

| Nhóm | Đọc/ngày | Ghi/ngày | Xoá/ngày |
|---|---:|---:|---:|
| 500 học sinh (64 đọc, 10 ghi mỗi em) | 32.000 | 5.000 | 0 |
| Giáo viên chấm 500 bài (đọc kết quả + ghi điểm chính thức) | 502 | 500 | 0 |
| Giáo viên, phụ huynh, quản trị, danh mục như ngày thường | 7.600 | 450 | 0 |
| **Tổng** | **40.102** | **5.950** | **~0** |

Kết luận: ngày giờ vàng dùng khoảng 80% hạn mức đọc và 30% hạn mức ghi.
Việc 500 học sinh nộp bài cùng lúc không gây tranh chấp vì mỗi học sinh ghi
vào document riêng của mình; các document dùng chung như chỉ mục đề và thông
báo chỉ bị đọc. Tránh cập nhật bảng xếp hạng toàn trường đúng giờ cao điểm
vì thao tác đó đọc khoảng 1.000 document.

## Số học sinh tối đa còn trong 50.000 lượt đọc/ngày

Chi phí biên mỗi học sinh gồm hoạt động của học sinh cộng phần phụ huynh
tương ứng (0,2 lượt xem phụ huynh cho mỗi học sinh, khoảng 7,8 lượt đọc).

| Kịch bản | Đọc biên mỗi học sinh/ngày | Học sinh tối đa |
|---|---:|---:|
| Ngày bình thường | 60,8 | khoảng 760 |
| Ngày giờ vàng | 72,8 | khoảng 635 |
| Ngày bình thường, sau tối ưu ở mục dưới | 56,8 | khoảng 815 |
| Ngày giờ vàng, sau tối ưu ở mục dưới | 68,8 | khoảng 670 |

Hạn mức ghi không phải nút thắt: 20.000 lượt ghi/ngày tương ứng hơn 2.000
học sinh ở cường độ trên. Xoá gần như bằng 0 trong vận hành thường ngày.

## Ba tối ưu bắt buộc để giữ các con số trên

1. **Không nạp toàn bộ lịch sử kết quả khi mở bảng điều khiển.** Bảng điều
   khiển dùng `userStats.recent`. Trang lịch sử mới gọi `loadMyResults`.
   Nếu nạp toàn bộ lịch sử mỗi lần mở app, học sinh đã làm trung bình 40 bài
   sẽ tốn thêm 40.000 lượt đọc/ngày cho 500 học sinh và vượt hạn mức.
2. **Tránh nạp trùng lớp và thống kê.** `loadAnnouncementsForMe` hiện tự nạp
   lại lớp và thống kê; hãy truyền hai dữ liệu đã nạp từ `refresh()` vào để
   giảm khoảng 2.000 lượt đọc/ngày.
3. **Khách chưa đăng nhập không nạp chỉ mục đề.** `loadCatalog` chỉ tải
   `catalog/examsIndex` khi đã đăng nhập; khách chỉ cần chương trình, tin
   tức và vinh danh.

Sau ba tối ưu trên, ngày bình thường còn khoảng 32.100 lượt đọc và ngày giờ
vàng còn khoảng 38.100 lượt đọc cho 500 học sinh.

Lịch học/lịch thi dùng một document `timetables/{classId}` cho mỗi lớp và
truy vấn `scheduleEvents` theo từng lớp trong phạm vi của người dùng; nhắc
lịch được suy ra ở client nên không tốn lượt ghi cho từng học sinh. Nếu 500
học sinh mỗi em mở trang lịch một lần/ngày và mỗi lớp có khoảng 10 sự kiện
hiển thị, phần tăng thêm khoảng 8.000 lượt đọc/ngày. Tài liệu miễn phí chỉ
lưu siêu dữ liệu và liên kết HTTPS; học sinh mở trang tài liệu tốn số lượt
đọc bằng số tài liệu được trả về trong phạm vi của mình cộng lượt đọc Rules
kiểm tra lớp/liên kết. Phòng chờ kỳ thi chỉ dùng `catalog/examsIndex` đã
nạp trong danh mục và đồng hồ Giờ Việt Nam chạy hoàn toàn ở client, nên
không tạo thêm lượt đọc Firestore trước giờ mở đề.

Chatbot nội sinh dùng cache theo `knowledgeBases.version`: học sinh chỉ tải
lại tài liệu của kho khi phiên bản kho đổi, các câu hỏi tiếp theo trong cùng
phiên chủ yếu tốn lượt đọc kiểm tra kho. Nếu 500 học sinh mỗi em hỏi chatbot
2 lần/ngày và kho không đổi trong ngày, phần tăng thêm khoảng 2.000 lượt đọc
và gần như không tăng ghi, trừ các câu được gửi tiếp cho giáo viên. Nếu giáo
viên sửa tài liệu nhiều lần trong giờ cao điểm, mỗi lần đổi phiên bản khiến
học sinh đang mở kho phải tải lại tài liệu của kho đó; nên gom sửa tài liệu
vào một lần nạp thay vì sửa lẻ nhiều lần.

## Các thao tác quản trị không thường xuyên

| Thao tác | Đọc | Ghi |
|---|---:|---:|
| Tạo 500 tài khoản hàng loạt kèm gán lớp | 500 | 1.500 |
| Cập nhật xếp hạng một lớp 40 học sinh | 80 | 1 |
| Cập nhật xếp hạng toàn trường | khoảng 1.000 | 1 |
| Báo cáo tuần một lớp 40 học sinh | 80 | 0 |
| Đăng một thông báo lớp | 2 | 1 |
| Lưu một đề thi kèm chỉ mục | 4 | 4 |

## Lưu trữ

Phần nặng nhất là `results`: 500 học sinh × khoảng 100 lượt nộp mỗi năm ×
khoảng 5 KB ≈ 250 MB/năm. Cộng ngân hàng câu hỏi, đề thi và dữ liệu còn lại,
năm đầu dự kiến dưới 350 MB trong hạn mức 1 GiB. Xuất lưu trữ kết quả luyện
tập theo năm học để giữ dung lượng ổn định.


## Nâng cấp chuyên nghiệp và Đấu trường tri thức

Các trang chuyên nghiệp không chạy nền và không dùng `onSnapshot`:

- Trung tâm điều hành chỉ nạp khi mở trang: tài liệu miễn phí trong phạm vi,
  chat của giáo viên/đơn vị hoặc tối đa 8 lớp đầu với quản trị, kết quả của
  tối đa 8 đề liên quan và thời khóa biểu của tối đa 20 lớp đầu.
- Báo cáo học tập nạp kết quả của tối đa 8 đề liên quan cho lớp đang chọn;
  không nạp toàn bộ lịch sử kết quả của trường.
- Hàng đợi chấm bài nạp một đề đang chọn; chấm chính thức một đề đọc đề,
  đáp án và kết quả của đề đó rồi ghi điểm chính thức/nhận xét.
- Tìm kiếm nhanh và kiểm tra chất lượng câu hỏi dùng dữ liệu đã nạp, không
  tạo lượt đọc Firestore mới.
- Đấu trường tri thức đọc `catalog/arenaIndex` một lần khi mở trang, đọc một
  `arenaSets` khi vào chơi, ghi 2 document khi nộp lượt đấu và cập nhật điểm
  trò chơi một lần. Bảng xếp hạng đọc kết quả của một bộ đấu trường khi mở
  hoặc bấm Làm mới sau cooldown 10 giây; với bộ theo lớp khoảng 40 học sinh,
  mỗi lần xem bảng xếp hạng tốn khoảng 40 lượt đọc kết quả cộng lượt đọc
  kiểm tra quyền của Rules.
