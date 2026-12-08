# EduMax document converter

Worker chuyển PowerPoint/Word/Excel/OpenDocument sang PDF bằng LibreOffice cho phòng học trực tuyến EduMax.

## Biến môi trường bắt buộc

- `FIREBASE_SERVICE_ACCOUNT_JSON`: JSON service account Firebase của project `edumax-44cf9`, chỉ đặt trong secret của nền tảng chạy worker. Không đưa vào GitHub, trình duyệt hay Firestore.
- `ALLOWED_ORIGINS`: danh sách origin được gọi worker, cách nhau bằng dấu phẩy.
- `ADMIN_EMAILS`: email quản trị được phép chuyển đổi.
- `PORT`: cổng HTTP, mặc định `8080`.

## Chạy bằng Docker

```bash
docker build -t edumax-doc-converter .
docker run --rm -p 8080:8080 \
  -e FIREBASE_SERVICE_ACCOUNT_JSON='...' \
  -e ALLOWED_ORIGINS='https://edumax.id.vn,https://edumax-ebon.vercel.app' \
  edumax-doc-converter
```

## API

- `GET /health`
- `POST /convert` với `Authorization: Bearer <Firebase ID token>` và form-data trường `file` tối đa 50MB. Worker xác thực token, kiểm tra hồ sơ giáo viên/đơn vị/quản trị trong Firestore, chuyển đổi bằng LibreOffice và trả PDF.

Sau khi triển khai worker lên một địa chỉ HTTPS, giáo viên nhập URL worker trong trang **Phòng học trực tuyến → Điều khiển trình chiếu**. File PDF sau chuyển đổi được EduMax tải lên Cloudinary bằng Cloud name và Upload preset Unsigned đã cấu hình.
