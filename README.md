# EduMax

Trang web lớp học, soạn đề, thi trực tuyến và học liệu cho giáo viên, học sinh.
Không cần cài thư viện nào: chỉ cần **Node.js từ 22.13 trở lên**.

## Chạy trên máy

1. Cài Node.js bản LTS tại https://nodejs.org
2. Giải nén thư mục này.
3. **Windows**: bấm đúp `Chay-EduMax.bat`. **macOS/Linux**: mở terminal tại thư mục, chạy `sh chay-edumax.sh`.
4. Lần chạy đầu, cửa sổ đen hiện **tên đăng nhập và mật khẩu tạm của quản trị viên**. Chép lại ngay vì chỉ hiện một lần.
5. Mở http://localhost:3000, đăng nhập, đặt mật khẩu mới, rồi vào **Người dùng** để tạo tài khoản giáo viên.

Muốn có sẵn lớp, đề và tài khoản để bấm thử: chạy `npm run demo`. Mật khẩu dùng thử hiện trên màn hình.
Không chạy lệnh này trên trang dùng thật.

Quên mật khẩu quản trị: chạy `npm run reset-admin`.

## Các bước dùng đầu tiên

1. Giáo viên tạo lớp, gửi mã lớp 5 ký tự cho học sinh.
2. Học sinh đăng ký kèm mã lớp, giáo viên duyệt trong tab Học sinh.
3. Giáo viên soạn đề hoặc nhập từ Word, chọn "Lưu để giao bài".
4. Vào "Giao bài", chọn đề và lớp.

## Đưa lên mạng

EduMax lưu dữ liệu trong một file SQLite và một thư mục tệp, nên cần nơi chạy được Node.js liên tục và có **ổ đĩa bền vững**: máy chủ riêng (VPS), Railway, Render (gói có Disk) hoặc Fly.io.
**Không chạy được trên Vercel hay Netlify**, vì các nơi đó không giữ lại file.

Có sẵn `Dockerfile`:

```
docker build -t edumax .
docker run -d --name edumax --restart unless-stopped -p 3000:3000 -v edumax-data:/app/data edumax
docker logs edumax      # xem mật khẩu quản trị lần đầu
```

Trên Railway hoặc Render: tạo dịch vụ từ Dockerfile, gắn ổ đĩa vào `/app/data`.
Đặt sau HTTPS và giữ `TRUST_PROXY=1`. Khi chạy trực tiếp không qua proxy thì bỏ biến này.
Chỉ chạy **một** bản duy nhất trên cùng một thư mục dữ liệu.

Các biến cấu hình nằm trong `.env.example`.

## Sao lưu

Toàn bộ dữ liệu ở thư mục `data/`. Dừng EduMax, chép thư mục này đi nơi khác là xong. Khôi phục bằng cách chép ngược lại.
Nên sao lưu trước mỗi kỳ thi và trước khi cập nhật code.

## Cấu trúc

- `server/index.mjs`: máy chủ và bảo mật yêu cầu
- `server/api.mjs`: nghiệp vụ và phân quyền
- `server/grading.mjs`: chấm điểm
- `server/docx.mjs`: tách câu từ Word
- `server/db.mjs`: các bảng dữ liệu
- `public/`: giao diện (`js/` theo từng nhóm trang, `style.css` cho màu và bố cục)
- `tests/`: kiểm thử, chạy bằng `npm test`

Đổi tên, khẩu hiệu ở đầu `public/js/app.js`; logo ở `public/favicon.svg`; màu ở đầu `public/style.css`.

## Giới hạn hiện tại

- Công thức MathType trong Word không đọc được, cần gõ lại bằng LaTeX. Công thức Word thường được chuyển ở mức cơ bản.
- Mỗi câu giữ được một hình. Ảnh dạng EMF/WMF trong Word cần chèn lại.
- Giám sát chỉ ghi nhận rời trang, không ngăn được gian lận bằng thiết bị khác.
- Chưa có gửi email hay thông báo đẩy.

Phần hiển thị công thức dùng KaTeX (giấy phép MIT, xem `public/vendor/katex/LICENSE`).
