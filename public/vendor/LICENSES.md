# Thư viện vendored cho Phòng code (lưu sẵn trong dự án, không gọi CDN)

## CodeMirror 6 — trình soạn mã (`public/vendor/codemirror6/codemirror6.js`)

Một file ESM duy nhất, đóng gói bằng esbuild 0.25.5 từ các gói npm dưới đây
(gói vào 26/12/2026, script đóng gói: `/tmp/cm6-build/src/cm6.js` — KHÔNG
đưa script đó vào repo, chỉ giữ file gói sẵn này). Tất cả đều giấy phép **MIT**.

| Gói | Phiên bản | Giấy phép |
| --- | --- | --- |
| @codemirror/state | 6.5.2 | MIT |
| @codemirror/view | 6.36.4 | MIT |
| @codemirror/commands | 6.8.0 | MIT |
| @codemirror/language | 6.11.0 | MIT |
| @codemirror/search | 6.5.9 | MIT |
| @codemirror/autocomplete | 6.18.6 | MIT |
| @codemirror/lang-python | 6.2.0 | MIT |
| @codemirror/lang-sql | 6.8.0 | MIT |
| @codemirror/lang-html | 6.4.9 | MIT |
| @codemirror/lang-css | 6.3.1 | MIT |
| @codemirror/lang-javascript | 6.2.3 | MIT |
| @codemirror/lang-cpp | 6.0.2 | MIT |
| @codemirror/theme-one-dark | 6.1.2 | MIT |
| @lezer/common | 1.5.7 | MIT |
| @lezer/python | 1.1.22 | MIT |
| @lezer/html | 1.3.14 | MIT |
| @lezer/css | 1.3.9 | MIT |
| @lezer/javascript | 1.5.8 | MIT |
| @lezer/cpp | 1.1.6 | MIT |
| @lezer/highlight | 1.2.5 | MIT |
| @lezer/lr | 1.4.14 | MIT |
| style-mod | 4.1.5 | MIT |
| w3c-keyname | 2.2.8 | MIT |

Bộ phân tích SQL của @codemirror/lang-sql được gói sẵn bên trong gói đó
(không có gói @lezer/sql riêng). Nâng cấp: cài lại các gói trên bằng npm,
chạy lại esbuild, ghi phiên bản mới vào bảng này.

## Pyodide 0.26.4 — chạy Python trong trình duyệt (`public/vendor/pyodide/`)

Python 3.12.1, giấy phép **MPL-2.0** (xem `pyodide-lock.json`). Chỉ tải khi
mở tab Python; trình duyệt lưu đệm cho lần sau.

## sql.js 1.13 — chạy SQLite trong trình duyệt (`public/vendor/sql.js/`)

Giấy phép **MIT**. Dùng cho tab SQL (phần 3).

## CodeMirror 5.65.18 — bản cũ (`public/vendor/codemirror/`)

GIỮ LẠI trên đĩa nhưng Phòng code v2 KHÔNG tải nữa (đã thay bằng
CodeMirror 6). Giữ vì test cũ `tests/code-room.test.mjs` còn kiểm tra các
file này tồn tại. Khi nào test cũ được cập nhật sang CodeMirror 6 thì xóa
thư mục này.

## KaTeX 0.16.47 + mhchem — hiển thị công thức (`public/vendor/katex/`)

Giấy phép **MIT** (Khan Academy và cộng tác viên). Dùng để hiển thị công
thức Toán/Lý/Hóa/Sinh/Tin trong đề, phương án, lời giải, bài làm, nhận xét
(`public/js/core.js` — `rich()`). `katex.min.js` + `katex.min.css` + font
đã có từ trước; phần mở rộng **mhchem** (`contrib/mhchem.min.js`, cùng
phiên bản 0.16.47, tải từ jsdelivr) thêm năm 2026-12-27 để hiển thị phương
trình hóa học `\ce{...}`. Không dùng CDN lúc chạy — mọi file đều lưu sẵn
trong dự án, chỉ tải từ jsdelivr một lần khi lấy file về.

## Dancing Script (subset "Hôm nay" / "Today")
- File: `public/fonts/homnay-script.woff2`
- Source: Google Fonts (`Dancing Script` Bold 700, subsetted to glyphs for "Hôm nay" and "Today")
- License: SIL Open Font License 1.1 (OFL-1.1)
