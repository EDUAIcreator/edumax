# EduMax — Hướng dẫn cài đặt GitHub + Vercel + Firebase Spark

EduMax chạy hoàn toàn miễn phí trên GitHub (lưu mã nguồn), Vercel (chạy trang
web) và Firebase gói Spark (đăng nhập và lưu dữ liệu). Không dùng Cloud
Functions, Admin SDK hay Firebase Storage nên không cần gói Blaze.

Bản quyền thuộc về Thầy giáo Đỗ Duy Bình, 0387463252, Địa chỉ: Trường Đại học Sư phạm Hà Nội 2

## Cấu trúc thư mục

```text
index.html                         Giao diện EduMax (đã gắn adapter ở Giai đoạn 4)
js/firebase-adapter.js             Lớp kết nối Firebase (Giai đoạn 3)
js/embedded-browser-banner.js      Cảnh báo trình duyệt nhúng (Giai đoạn 5)
assets/music/giang-sinh.mp3        Nhạc Giáng sinh (tách từ file một trang)
assets/music/tet.mp3               Nhạc Tết (tách từ file một trang)
firestore.rules                    Dán vào Firebase Console (Giai đoạn 2, bản đã vá ở Giai đoạn 3)
vercel.json                        Tiêu đề bảo mật cho Vercel
README.md                          File hướng dẫn này
```

## Bước 1. Tạo Firebase project

1. Vào [Firebase Console](https://console.firebase.google.com), bấm **Add project**.
2. Đặt tên project, ví dụ `edumax`. Google Analytics có thể tắt để gọn.
3. Kiểm tra project đang ở gói **Spark** (miễn phí). Không nâng cấp Blaze.

## Bước 2. Bật đăng nhập Email/Mật khẩu và Google

1. Menu trái: **Build > Authentication > Get started**.
2. Tab **Sign-in method**: bật **Email/Password**.
3. Bật **Google**, chọn email hỗ trợ của dự án rồi lưu.
4. Tab **Settings**: bật **Email enumeration protection** để thông báo lỗi
   đăng nhập không lộ việc email có tồn tại hay không.

## Bước 3. Thêm Authorized domains

1. Trong **Authentication > Settings > Authorized domains**, `localhost` đã
   có sẵn cho máy phát triển.
2. Sau khi Vercel cấp domain ở Bước 7, quay lại đây thêm domain đó, ví dụ
   `edumax.vercel.app`, và domain riêng nếu có.
3. Lưu ý: domain xem trước (preview) của Vercel thay đổi theo từng lần đẩy
   mã; đăng nhập Google trên bản xem trước sẽ lỗi `auth/unauthorized-domain`
   nếu domain xem trước chưa được thêm. Hãy kiểm thử đăng nhập Google trên
   domain chính.

## Bước 4. Tạo Firestore và dán Rules

1. Menu trái: **Build > Firestore Database > Create database**.
2. Chọn chế độ **Production mode**. Chọn vị trí `asia-southeast1` (Singapore)
   cho gần Việt Nam. Vị trí không đổi được sau khi tạo.
3. Mở file `firestore.rules`, sửa email trong hàm `adminEmails()` thành email
   admin thật (tài khoản Google hoặc email/mật khẩu đã xác minh email).
4. Tab **Rules** trong Firestore: xoá nội dung mẫu, dán toàn bộ file
   `firestore.rules`, bấm **Publish**.
5. Không nới lỏng Rules để "cho chạy trước". Nếu gặp `permission-denied`,
   kiểm tra theo mục Xử lý sự cố ở cuối file này.

## Bước 5. Lấy firebaseConfig và gắn vào adapter

1. **Project settings** (bánh răng) **> General > Your apps**: bấm biểu tượng
   Web `</>`, đăng ký ứng dụng tên `edumax-web`. Không cần Firebase Hosting.
2. Sao chép đối tượng `firebaseConfig` Firebase hiển thị.
3. Dán vào `FIREBASE_CONFIG` ở đầu `js/firebase-adapter.js`.
4. Sửa `ADMIN_EMAILS` trong adapter cho khớp `adminEmails()` trong Rules.
   Hai nơi lệch nhau là nguyên nhân lỗi quyền phổ biến nhất.

`firebaseConfig` và API key trong đó không phải bí mật; dữ liệu được bảo vệ
bởi Firestore Security Rules và đăng nhập. Vẫn nên hạn chế API key:

1. Vào [Google Cloud Console](https://console.cloud.google.com) đúng project.
2. **APIs & Services > Credentials**: mở khoá trình duyệt tự tạo cho Firebase.
3. **Application restrictions > HTTP referrers**: thêm các mẫu sau rồi lưu:
   `localhost/*`, `edumax.vercel.app/*` (thay bằng domain thật) và domain
   riêng nếu có.
4. Sau khi thêm domain Vercel ở Bước 7, quay lại bổ sung referrer tương ứng.

## Bước 6. Bật App Check (chống lạm dụng hạn mức)

App Check giúp chặn chương trình lạ gọi thẳng vào Firestore làm cạn hạn mức
miễn phí. Làm theo thứ tự để không tự khoá người dùng thật:

1. Vào [reCAPTCHA Admin Console](https://www.google.com/recaptcha/admin),
   tạo khoá **reCAPTCHA v3**, thêm domain Vercel và `localhost`.
2. Firebase Console: **Build > App Check > Apps**: đăng ký ứng dụng web với
   nhà cung cấp reCAPTCHA v3 và khoá trang (site key) vừa tạo.
3. Thêm đoạn khởi tạo sau vào `js/firebase-adapter.js`, ngay sau khi tạo
   `app` và trước khi dùng Firestore:

```js
import { initializeAppCheck, ReCaptchaV3Provider } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app-check.js';

initializeAppCheck(app, {
  provider: new ReCaptchaV3Provider('DAN_RECAPTCHA_SITE_KEY_TAI_DAY'),
  isTokenAutoRefreshEnabled: true,
});
```

4. Đẩy bản mới lên Vercel, mở App Check xem chỉ số yêu cầu hợp lệ trong
   1–2 ngày. Khi gần như toàn bộ yêu cầu thật đã có mã App Check, mới bấm
   **Enforce** cho Cloud Firestore. Bật Enforce quá sớm sẽ chặn cả người
   dùng đang mở bản cũ.

## Bước 7. Đẩy mã lên GitHub và nhập vào Vercel

1. Tạo kho lưu trữ GitHub mới, ví dụ `edumax`. Đẩy mã:

```bash
git init
git add .
git commit -m "EduMax Firebase Spark"
git branch -M main
git remote add origin https://github.com/TEN_CUA_BAN/edumax.git
git push -u origin main
```

2. Vào [Vercel](https://vercel.com): **Add New > Project**, chọn kho `edumax`.
3. Framework Preset chọn **Other**. Không đặt Build Command; thư mục gốc là
   thư mục chứa `index.html`.
4. Bấm **Deploy**. Vercel cấp domain dạng `edumax.vercel.app`.
5. Quay lại Bước 3 thêm domain này vào Authorized domains, Bước 5 bổ sung
   HTTP referrer cho API key, và Bước 6 bổ sung domain cho reCAPTCHA.

File `vercel.json` đã kèm sẵn tiêu đề bảo mật cơ bản và chính sách nội dung
cho phép đúng các CDN EduMax đang dùng (Tailwind, React, htm, KaTeX,
SheetJS, Firebase và Google Fonts). Nếu sau này thêm CDN mới, bổ sung tên
miền vào `Content-Security-Policy` trong `vercel.json`.

### Bật AI tạo câu nháp bằng Gemini

Tính năng AI dùng Vercel Function `api/ai-generate.js`. Khóa Gemini chỉ đặt
trong Vercel Environment Variables, không dán vào chat, GitHub, Firestore
hoặc mã trình duyệt. Trong Vercel project `edumax`, vào **Settings >
Environment Variables** và thêm cho môi trường Production:

```text
AI_PROVIDER=gemini
AI_API_KEY=<khóa Gemini của quản trị viên>
AI_MODEL=gemini-2.5-flash-lite
FIREBASE_PROJECT_ID=edumax-44cf9
AI_DAILY_LIMIT=20
AI_MAX_QUESTIONS=20
AI_ALLOWED_ORIGINS=https://edumax-ebon.vercel.app,https://edumax.id.vn,https://www.edumax.id.vn
```

Sau khi thêm biến môi trường, bấm **Redeploy** bản production mới nhất.
Đồng thời phải xuất bản `firestore.rules` mới có `aiQuestionDrafts` và
`aiUsage`. AI chỉ tạo câu nháp; giáo viên phải sửa/duyệt trước khi đưa vào
ngân hàng, bài tập hoặc đề thi.

## Bước 8. Admin đăng nhập lần đầu và tạo cấu hình mặc định

1. Mở domain Vercel, đăng nhập bằng Google với đúng email admin đã khai báo.
   Lần đầu, adapter tự tạo hồ sơ admin.
2. Vào khu quản trị, bấm **Tạo cấu hình mặc định**. Thao tác này tạo
   `config/app`, `config/meta`, tin tức, vinh danh, chỉ mục đề và thông báo
   toàn trường ở trạng thái rỗng.
3. Tạo đơn vị/trường đầu tiên, chương trình thi và môn học.
4. Tạo tài khoản giáo viên và học sinh bằng chức năng nhập hàng loạt; tải
   file mật khẩu tạm ngay khi tạo xong. File mẫu có cột **Mật khẩu tạm**;
   nếu để trống cột này, có thể đặt **Mật khẩu cố định** cho lần nhập đó
   hoặc để hệ thống tự tạo mật khẩu riêng. Mật khẩu cố định/mật khẩu trong
   file chỉ dùng lúc tạo tài khoản, không lưu vào Firestore và tài khoản
   vẫn phải đổi mật khẩu ở lần đăng nhập đầu. Tài khoản email nội bộ
   `{username}@edumax.local` không nhận được thư đặt lại mật khẩu, nên ưu
   tiên email thật khi có thể. Nút **Xóa tài khoản** trong Nhập tài khoản
   sẽ chuyển tài khoản sang trạng thái đã xóa, gỡ khỏi lớp và chặn truy
   cập EduMax; nhập lại cùng tên đăng nhập ở chế độ cập nhật sẽ khôi phục
   tài khoản nhưng không đổi mật khẩu đăng nhập cũ. Trang **Người dùng**
   có nút **Thêm mới**, **Sửa** và **Xóa** cho từng tài khoản: thêm mới
   hiển thị mật khẩu tạm một lần sau khi tạo; sửa tài khoản cũ đổi được họ
   tên, vai trò/trạng thái theo quyền quản trị, nhưng không đổi tên đăng
   nhập/email và không đổi mật khẩu hộ trên Firebase Spark. Học sinh có
   thể đăng nhập bằng tên đăng nhập hoặc email đã cấp kèm mật khẩu tạm;
   lần đầu đăng nhập hệ thống yêu cầu đổi mật khẩu.
5. Tạo lớp, gán học sinh và giáo viên, liên kết phụ huynh với học sinh.

## Bước 9. Kiểm tra nhanh sau cài đặt

- Khách chưa đăng nhập xem được trang chủ, tin tức và vinh danh; bấm Luyện
  đề thì chuyển tới đăng nhập.
- Học sinh chờ duyệt không vào được hoạt động học tập.
- Học sinh đổi mật khẩu tạm ở lần đăng nhập đầu.
- Luyện tập nộp bài có điểm ngay và xem được lời giải.
- Thi thử nộp lần hai bị chặn; đáp án chưa mở trước giờ đóng đề.
- Giáo viên chấm điểm chính thức; phụ huynh chỉ thấy con đã liên kết.
- Mở liên kết từ Zalo hoặc Messenger thấy banner trình duyệt nhúng và nút
  Google bị khoá.

Kiểm thử bảo mật đầy đủ nằm ở Giai đoạn 8.

## Chatbot nội sinh và chat học sinh–giáo viên

EduMax có Trợ lý EduMax nội sinh, không gọi API AI bên ngoài và không chứa
khóa API trong trình duyệt:

1. **Quản trị viên** vào **Trợ lý EduMax > Quản trị kho**, chọn lớp và môn,
   tạo kho tri thức theo lớp/môn/chủ đề rồi để trạng thái **Đang hoạt động**.
2. **Giáo viên phụ trách lớp** vào **Trợ lý EduMax > Tài liệu**, dán văn bản
   hoặc chọn file TXT, MD, CSV, JSON, DOCX hay PDF có chữ. Hệ thống trích
   xuất chữ ngay trên trình duyệt, chia thành tối đa 40 đoạn và lưu vào
   Firestore. PDF quét ảnh không có lớp chữ sẽ bị từ chối; hãy dùng PDF có
   chữ hoặc dán nội dung văn bản.
3. Giáo viên phải xác nhận tài liệu **không chứa đáp án đề thi đang khóa**
   trước khi nạp. Chỉ tài liệu trạng thái **Đã duyệt** mới được chatbot dùng.
   Chatbot không đọc `examKeys`, `bankKeys` hay đáp án thi thử đang khóa.
4. **Học sinh** chỉ thấy kho của lớp mình. Khi hỏi, chatbot chuẩn hóa tiếng
   Việt, tìm đoạn liên quan trong kho đã chọn và trả lời trích xuất kèm nguồn
   tài liệu. Nếu tài liệu chưa đủ căn cứ, chatbot nói rõ thay vì bịa câu trả
   lời; học sinh bấm **Chưa hiểu — gửi giáo viên** để tạo cuộc trò chuyện với
   giáo viên phụ trách lớp.
5. **Giáo viên** cũng hỏi chatbot để tra cứu tài liệu và dùng hộp thư học
   sinh để trả lời các phiếu hỏi. Chat tải theo từng cuộc trò chuyện khi mở,
   không dùng `onSnapshot` trên dữ liệu lớn. Kho tri thức dùng số phiên bản
   để client biết khi cần tải lại tài liệu; nút Làm mới có cooldown 10 giây.

Sau khi cập nhật tính năng này, phải dán lại `firestore.rules` mới vào
Firebase Console và Publish, rồi chạy lại checklist bảo mật phần chatbot
trước khi mở cho học sinh thật.

## Lịch học, lịch thi, thời khóa biểu và lịch công tác

Trang **Lịch học & lịch thi** yêu cầu đăng nhập. Thời khóa biểu lưu ở
`timetables/{classId}`, mỗi lớp một document; sự kiện một lần lưu ở
`scheduleEvents/{eventId}`. Lịch thi tự lấy từ `catalog/examsIndex`
(`openAt`/`closeAt`) nên không sao chép câu hỏi hay đáp án vào lịch.

- Học sinh chỉ xem lịch của lớp mình; phụ huynh chỉ xem lịch của lớp con đã
  liên kết; giáo viên chỉ sửa lịch của lớp mình phụ trách; đơn vị và quản
  trị quản lý trong phạm vi của mình.
- Tab **Lịch công tác** chỉ dành cho quản trị, đơn vị và giáo viên. Sự kiện
  `work`, `meeting`, `duty`, `supervision` là lịch nội bộ; học sinh và phụ
  huynh không đọc được ghi chú công tác nội bộ.
- Nhắc lịch hôm nay, trong 24 giờ và trong 7 ngày được suy ra ngay trên
  trình duyệt khi người dùng mở ứng dụng hoặc trang lịch. Bản Spark thuần
  không gửi email nhắc lịch; email nhắc cần email thật của người dùng cùng
  Vercel Function/dịch vụ email và lịch chạy nền.

## Tài liệu miễn phí

Trang **Tài liệu miễn phí** lưu siêu dữ liệu ở `freeMaterials`: tiêu đề, mô
tả, chương trình, môn, lớp tùy chọn, chủ đề, liên kết HTTPS tới file, tên
file, loại file, dung lượng hiển thị, giáo viên cung cấp và trạng thái
`pending`/`approved`/`hidden`. Firestore không lưu file nhị phân và EduMax
không dùng Firebase Storage.

Giáo viên tạo/sửa tài liệu của mình trong lớp/môn được giao; tài liệu mới ở
trạng thái chờ duyệt. Quản trị viên hoặc đơn vị duyệt/ẩn tài liệu. Học sinh
đã đăng nhập chỉ xem/tải tài liệu đã duyệt thuộc phạm vi của mình hoặc tài
liệu miễn phí toàn hệ thống đã duyệt; phụ huynh chỉ xem tài liệu đã duyệt
liên quan lớp của con. Nút mở/tải file chỉ dùng liên kết `https://` đã qua
kiểm tra định dạng.

## Phòng chờ kỳ thi và giám sát mức trình duyệt

Mỗi kỳ thi có `openAt`, `closeAt`, thời lượng, `waitingRoomMinutes` (mở
phòng chờ trước giờ thi), `lateEntryMinutes` (hạn vào muộn sau giờ mở; `0`
nghĩa là đến giờ đóng đề), quy định/quy chế thi, mức giám sát, trộn câu/đáp
án, mã đề và thời điểm mở đáp án. `catalog/examsIndex` chỉ chứa siêu dữ
liệu an toàn cho phòng chờ, không chứa câu hỏi hay đáp án.

Học sinh đủ điều kiện vào phòng chờ để xem thông tin kỳ thi, đếm ngược, quy
định/quy chế, checklist thiết bị/mạng và xác nhận đã đọc quy chế. Trước
`openAt`, giao diện không nạp và không hiển thị câu hỏi/đáp án; nút bắt đầu
chỉ bật từ `openAt` và bị chặn khi quá hạn vào muộn. Trong lúc thi, EduMax
ghi nhận ở mức trình duyệt các sự kiện chuyển tab, mất tiêu điểm, thoát
toàn màn hình và sao chép bị chặn; tóm tắt giám sát lưu cùng kết quả chỉ là
dữ liệu tham khảo do client ghi, không phải giám sát tuyệt đối.

## Vận hành hằng ngày

- Xem hạn mức tại Firebase Console: **Firestore Database > Usage** và
  **Authentication > Usage**. Gói Spark cho 50.000 lượt đọc, 20.000 lượt ghi
  và 20.000 lượt xoá mỗi ngày.
- Mỗi lần sửa Rules hoặc adapter, đẩy mã lên GitHub để Vercel tự triển khai;
  sửa Rules thì dán lại trong Firebase Console và Publish.
- Gói Spark không có sao lưu tự động theo lịch. Định kỳ xuất danh sách tài
  khoản, báo cáo lớp và đề thi quan trọng ra file để lưu riêng.
- Không xoá project Firebase khi còn dữ liệu thật; xoá project là mất toàn
  bộ tài khoản và kết quả.

## Xử lý sự cố thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| `permission-denied` khi admin thao tác | Kiểm tra email admin trong Rules và adapter khớp nhau, email đã xác minh, và đã bấm Tạo cấu hình mặc định |
| `auth/unauthorized-domain` | Thêm domain đang mở vào Authentication > Settings > Authorized domains |
| Đăng nhập Google không mở được trong Zalo/Messenger | Đây là hành vi đúng; mở bằng Chrome/Safari theo banner trình duyệt nhúng |
| Học sinh đăng nhập được nhưng không thấy đề | Kiểm tra trạng thái `approved`, đề đã `published`, đã qua `openAt`, và chỉ mục đề đã cập nhật |
| `resource-exhausted` | Đã chạm hạn mức ngày; xem Usage để tìm thao tác đọc/ghi bất thường, chờ sang ngày mới theo giờ Thái Bình Dương của Firebase |
| Trang trắng sau khi sửa `vercel.json` | Kiểm tra Console trình duyệt; thường do CSP chặn một CDN mới chưa khai báo |


## Nâng cấp chuyên nghiệp: điều hành, phân tích và chấm bài

- **Trung tâm điều hành** dành cho quản trị, đơn vị và giáo viên tổng hợp tài
  liệu chờ duyệt, câu hỏi chưa trả lời, bài chờ chấm chính thức, kỳ thi sắp
  diễn ra, lớp chưa có thời khóa biểu, tài khoản chờ duyệt và câu hỏi cần
  kiểm tra. Hàng đợi chỉ nạp khi mở trang: tối đa 8 đề liên quan cho chấm
  bài, tối đa 8 lớp đầu cho chat của quản trị và tối đa 20 lớp đầu cho kiểm
  tra thời khóa biểu.
- **Báo cáo học tập** lọc theo lớp/đề, hiển thị phân phối điểm, tỉ lệ hoàn
  thành, chủ đề hay sai từ dữ liệu câu sai đã nạp, học sinh cần hỗ trợ và
  xuất Excel/CSV. Báo cáo nạp kết quả của tối đa 8 đề liên quan trong một
  lần mở lớp.
- **Chấm bài & phản hồi** liệt kê bài nộp theo đề/trạng thái/lớp, xem bài
  làm an toàn, nhập điểm tự luận và nhận xét tối đa 1.000 ký tự. Điểm chính
  thức vẫn do giáo viên tính lại từ `answers` + `examKeys`; nhận xét lưu ở
  `results.teacherFeedback` và chỉ nhân sự cùng đơn vị ghi được qua Rules.
- **Tìm kiếm nhanh** dùng Ctrl/Cmd+K, chỉ tìm trong dữ liệu đã nạp. **Trung
  tâm thông báo** suy ra nhắc lịch thi và việc chờ xử lý ở client, không tạo
  collection thông báo mới.
- **Kiểm tra chất lượng câu hỏi** cảnh báo thiếu chủ đề, lời giải/thang
  chấm hoặc mức điểm và phát hiện trùng gần đúng bằng chuẩn hóa tiếng Việt.
- **Kiểm tra hệ thống** chỉ dành cho quản trị, hiển thị số lượng dữ liệu và
  `catalogVersion`/`examsVersion`, không hiển thị khóa API.

## Đấu trường tri thức

Đấu trường tri thức là trò chơi bất đồng bộ cho học sinh đã đăng nhập, không
dùng phòng live hay `onSnapshot`. Giáo viên, đơn vị hoặc quản trị tạo bộ đấu
trường từ câu hỏi trắc nghiệm, đúng/sai hoặc trả lời ngắn trong ngân hàng;
không dùng câu hỏi/đáp án của kỳ thi thật đang khóa.

- `arenaSets/{setId}` chứa câu hỏi công khai không đáp án.
- `arenaKeys/{setId}` chứa đáp án tách riêng; học sinh chỉ đọc được sau khi
  đã có `arenaPlays/{uid}_{setId}` của chính mình.
- `arenaResults/{uid}_{setId}_1` bất biến với học sinh sau khi chấm điểm trò
  chơi một lần. Điểm gồm điểm đúng, thưởng tốc độ, thưởng combo và XP; đây
  là điểm trò chơi, không thay điểm chính thức của kỳ thi.
- `catalog/arenaIndex` chứa siêu dữ liệu bộ đấu trường để tránh đọc toàn bộ
  câu hỏi khi liệt kê. Mã thách đấu giúp bạn cùng lớp chơi cùng một bộ và
  so điểm/thời gian trên bảng xếp hạng.
- Phụ huynh chỉ xem kết quả đấu trường của con đã liên kết, không chơi thay
  học sinh và không đọc đáp án.


## Gói tích hợp EduMax Firebase

Gói này đã tích hợp sẵn `firebase-adapter.js` và banner trình duyệt nhúng vào
giao diện EduMax, tách hai file nhạc thành `assets/music/`, và thay backend
localStorage bằng Firebase Auth + Firestore. Trước khi triển khai:

1. Dán `firebaseConfig` thật và email admin vào `js/firebase-adapter.js`.
2. Sửa email admin trong `firestore.rules` cho khớp, rồi dán Rules vào
   Firebase Console.
3. Làm theo các bước cài đặt ở phần trên của README này.
4. Chạy checklist kiểm thử bảo mật trước khi mở cho học sinh thật.

Giới hạn của bản tích hợp: góp ý trực tuyến tạm đóng; mã liên kết phụ huynh
thay bằng liên kết trực tiếp bởi quản trị/đơn vị; báo cáo lớp của giáo viên
dựa trên bài theo lớp đã giao và thi thử; bảng xếp hạng là ảnh chụp do giáo
viên cập nhật; xoá câu hỏi cuối cùng của một môn cần quản trị xoá gói ngân
hàng trong Firebase Console; không xoá lớp, hãy gỡ học sinh khỏi lớp.
