# EduMax — Hướng dẫn cài đặt GitHub + Vercel + Firebase Spark

EduMax chạy hoàn toàn miễn phí trên GitHub (lưu mã nguồn), Vercel (chạy trang
web) và Firebase gói Spark (đăng nhập và lưu dữ liệu). Không dùng Cloud
Functions, Admin SDK hay Firebase Storage nên không cần gói Blaze.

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

## Bước 8. Admin đăng nhập lần đầu và tạo cấu hình mặc định

1. Mở domain Vercel, đăng nhập bằng Google với đúng email admin đã khai báo.
   Lần đầu, adapter tự tạo hồ sơ admin.
2. Vào khu quản trị, bấm **Tạo cấu hình mặc định**. Thao tác này tạo
   `config/app`, `config/meta`, tin tức, vinh danh, chỉ mục đề và thông báo
   toàn trường ở trạng thái rỗng.
3. Tạo đơn vị/trường đầu tiên, chương trình thi và môn học.
4. Tạo tài khoản giáo viên và học sinh bằng chức năng nhập hàng loạt; tải
   file mật khẩu tạm ngay khi tạo xong. Tài khoản email nội bộ
   `{username}@edumax.local` không nhận được thư đặt lại mật khẩu, nên ưu
   tiên email thật khi có thể.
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
