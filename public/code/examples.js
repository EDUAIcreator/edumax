/* Ví dụ tự viết cho Phòng code, bám chương trình Tin học phổ thông (KNTT).
   Mỗi ví dụ có phần "Thử sửa" để học sinh tự thay đổi mã và xem kết quả. */
const CODE_EXAMPLES = {
python: [
{ id: 'py1', title: 'In ra màn hình', desc: 'Lệnh print() và chuỗi ký tự.',
  code: `print("Xin chào các bạn!")
print("Mình đang học Python ở Phòng code.")
print("2 + 3 =", 2 + 3)`,
  try: 'Đổi "Xin chào các bạn!" thành tên của bạn rồi bấm Chạy.' },
{ id: 'py2', title: 'Nhập họ tên và tuổi', desc: 'Hàm input() lấy dữ liệu từ ô "Dữ liệu vào".',
  code: `ten = input("Họ tên: ")
tuoi = int(input("Tuổi: "))
print("Chào", ten, ", bạn", tuoi, "tuổi.")
print("Năm sau bạn", tuoi + 1, "tuổi.")`,
  try: 'Gõ tên và tuổi vào ô "Dữ liệu vào" (mỗi dòng một lần nhập), rồi thử nhập tuổi là chữ xem lỗi gì.' },
{ id: 'py3', title: 'Xếp loại điểm', desc: 'Câu lệnh rẽ nhánh if - elif - else.',
  code: `diem = float(input("Nhập điểm (0-10): "))
if diem >= 8:
    print("Giỏi")
elif diem >= 6.5:
    print("Khá")
elif diem >= 5:
    print("Trung bình")
else:
    print("Chưa đạt")`,
  try: 'Nhập thử các điểm 9, 7, 4.5 rồi xem kết quả. Thử sửa mốc 8 thành 9.' },
{ id: 'py4', title: 'Bảng cửu chương', desc: 'Vòng lặp for và hàm range().',
  code: `n = int(input("Bảng nhân mấy? "))
for i in range(1, 11):
    print(n, "x", i, "=", n * i)`,
  try: 'Nhập 7 rồi nhập 12. Thử đổi range(1, 11) thành range(1, 6).' },
{ id: 'py5', title: 'Trò chơi đoán số', desc: 'Vòng lặp while và rẽ nhánh.',
  code: `so_bi_mat = 7
doan = int(input("Đoán một số từ 1 đến 10: "))
while doan != so_bi_mat:
    if doan < so_bi_mat:
        print("Số bạn đoán nhỏ quá!")
    else:
        print("Số bạn đoán lớn quá!")
    doan = int(input("Đoán lại: "))
print("Đúng rồi!")`,
  try: 'Đổi số bí mật thành số khác. Thử đoán đúng ngay lần đầu.' },
{ id: 'py6', title: 'Điểm trung bình của lớp', desc: 'Danh sách (list) và hàm sum(), len().',
  code: `diem = [8.5, 7.0, 9.0, 6.5, 8.0]
tong = sum(diem)
trung_binh = tong / len(diem)
print("Số bài:", len(diem))
print("Tổng điểm:", tong)
print("Điểm trung bình:", round(trung_binh, 2))`,
  try: 'Thêm một điểm 10 vào danh sách. Thử đổi round(trung_binh, 2) thành round(trung_binh, 1).' },
{ id: 'py7', title: 'Hàm tính giai thừa', desc: 'Định nghĩa hàm bằng def và lệnh return.',
  code: `def giai_thua(n):
    ket_qua = 1
    for i in range(1, n + 1):
        ket_qua = ket_qua * i
    return ket_qua

print("5! =", giai_thua(5))
print("0! =", giai_thua(0))
print("7! =", giai_thua(7))`,
  try: 'Gọi thêm giai_thua(10). Thử viết hàm tính tổng 1 + 2 + ... + n.' },
{ id: 'py8', title: 'Đảo ngược chuỗi', desc: 'Chuỗi là dãy ký tự, cắt chuỗi bằng [::-1].',
  code: `cau = input("Nhập một câu: ")
print("Câu đảo ngược:", cau[::-1])
print("Số ký tự:", len(cau))
print("Chữ đầu tiên:", cau[0])
print("Chữ cuối cùng:", cau[-1])`,
  try: 'Nhập "EduMax" rồi nhập một câu dài. Thử in cau[1:4] xem được gì.' },
{ id: 'py9', title: 'Đếm từ trong câu', desc: 'Từ điển (dict) đếm số lần xuất hiện.',
  code: `cau = "học học nữa học mãi"
dem = {}
for tu in cau.split():
    if tu in dem:
        dem[tu] = dem[tu] + 1
    else:
        dem[tu] = 1
print(dem)
print("Từ 'học' xuất hiện", dem["học"], "lần.")`,
  try: 'Đổi câu thành một câu của bạn. Thử đếm chữ cái thay vì đếm từ.' },
{ id: 'py10', title: 'Số lớn nhất và vị trí', desc: 'Duyệt danh sách để tìm giá trị lớn nhất.',
  code: `so = [12, 45, 7, 45, 23, 89, 34]
lon_nhat = so[0]
vi_tri = 0
for i in range(len(so)):
    if so[i] > lon_nhat:
        lon_nhat = so[i]
        vi_tri = i
print("Số lớn nhất:", lon_nhat)
print("Ở vị trí:", vi_tri, "(đếm từ 0)")`,
  try: 'Thêm số 100 vào danh sách. Thử sửa thành tìm số NHỎ nhất.' }
],
cpp: [
{ id: 'cpp1', title: 'In ra màn hình', desc: 'Lệnh cout và dòng mới endl.',
  code: `#include <iostream>
using namespace std;

int main() {
    cout << "Xin chao cac ban!" << endl;
    cout << "Minh dang hoc C++." << endl;
    cout << "2 + 3 = " << 2 + 3 << endl;
    return 0;
}`,
  try: 'Đổi câu chào thành tên của bạn. Thử thêm một dòng cout nữa.' },
{ id: 'cpp2', title: 'Nhập hai số, tính tổng', desc: 'Lệnh cin nhập dữ liệu từ bàn phím.',
  code: `#include <iostream>
using namespace std;

int main() {
    int a, b;
    cout << "Nhap a: ";
    cin >> a;
    cout << "Nhap b: ";
    cin >> b;
    cout << "Tong = " << a + b << endl;
    cout << "Hieu = " << a - b << endl;
    return 0;
}`,
  try: 'Nhập thử a = 10, b = 3. Thử tính thêm tích và thương.' },
{ id: 'cpp3', title: 'Số chẵn hay lẻ', desc: 'Câu lệnh if - else và phép chia lấy dư %.',
  code: `#include <iostream>
using namespace std;

int main() {
    int n;
    cout << "Nhap n: ";
    cin >> n;
    if (n % 2 == 0) {
        cout << n << " la so chan" << endl;
    } else {
        cout << n << " la so le" << endl;
    }
    return 0;
}`,
  try: 'Nhập thử 8 rồi 13. Thử kiểm tra số có chia hết cho 3 không.' },
{ id: 'cpp4', title: 'Bảng cửu chương', desc: 'Vòng lặp for.',
  code: `#include <iostream>
using namespace std;

int main() {
    int n;
    cout << "Bang nhan may? ";
    cin >> n;
    for (int i = 1; i <= 10; i++) {
        cout << n << " x " << i << " = " << n * i << endl;
    }
    return 0;
}`,
  try: 'Nhập 7. Thử đổi i <= 10 thành i <= 5.' },
{ id: 'cpp5', title: 'Tổng từ 1 đến n', desc: 'Vòng lặp while.',
  code: `#include <iostream>
using namespace std;

int main() {
    int n, tong = 0, i = 1;
    cout << "Nhap n: ";
    cin >> n;
    while (i <= n) {
        tong = tong + i;
        i++;
    }
    cout << "Tong 1.." << n << " = " << tong << endl;
    return 0;
}`,
  try: 'Nhập 100. Thử tính tổng các số chẵn từ 1 đến n.' },
{ id: 'cpp6', title: 'Điểm trung bình của lớp', desc: 'Mảng một chiều và vòng lặp.',
  code: `#include <iostream>
using namespace std;

int main() {
    double diem[5] = {8.5, 7.0, 9.0, 6.5, 8.0};
    double tong = 0;
    for (int i = 0; i < 5; i++) {
        tong = tong + diem[i];
    }
    cout << "Diem trung binh = " << tong / 5 << endl;
    return 0;
}`,
  try: 'Thêm một điểm 10 vào mảng (nhớ đổi 5 thành 6). Thử in điểm cao nhất.' },
{ id: 'cpp7', title: 'Hàm tính giai thừa', desc: 'Định nghĩa hàm, tham số và giá trị trả về.',
  code: `#include <iostream>
using namespace std;

long long giaiThua(int n) {
    long long kq = 1;
    for (int i = 1; i <= n; i++) kq = kq * i;
    return kq;
}

int main() {
    cout << "5! = " << giaiThua(5) << endl;
    cout << "10! = " << giaiThua(10) << endl;
    return 0;
}`,
  try: 'Gọi thêm giaiThua(12). Thử viết hàm tính tổng 1 + ... + n.' },
{ id: 'cpp8', title: 'Đếm nguyên âm trong chuỗi', desc: 'Chuỗi string và vòng lặp theo ký tự.',
  code: `#include <iostream>
#include <string>
using namespace std;

int main() {
    string s = "EduMax";
    int dem = 0;
    for (char c : s) {
        if (c=='a'||c=='e'||c=='i'||c=='o'||c=='u'||
            c=='A'||c=='E'||c=='I'||c=='O'||c=='U') dem++;
    }
    cout << "Chuoi: " << s << endl;
    cout << "So nguyen am: " << dem << endl;
    return 0;
}`,
  try: 'Đổi chuỗi thành tên của bạn. Thử đếm thêm phụ âm.' },
{ id: 'cpp9', title: 'Học sinh và điểm số', desc: 'Kiểu struct gom nhiều trường dữ liệu.',
  code: `#include <iostream>
#include <string>
using namespace std;

struct HocSinh {
    string hoTen;
    int lop;
    double diemToan;
};

int main() {
    HocSinh hs;
    hs.hoTen = "Nguyen Van An";
    hs.lop = 11;
    hs.diemToan = 8.5;
    cout << hs.hoTen << " - Lop " << hs.lop
         << " - Diem Toan: " << hs.diemToan << endl;
    return 0;
}`,
  try: 'Đổi thành thông tin của bạn. Thử thêm trường diemVan rồi in ra.' },
{ id: 'cpp10', title: 'Số lớn nhất trong mảng', desc: 'Duyệt mảng để tìm giá trị lớn nhất.',
  code: `#include <iostream>
using namespace std;

int main() {
    int a[6] = {12, 45, 7, 89, 23, 34};
    int lonNhat = a[0];
    for (int i = 1; i < 6; i++) {
        if (a[i] > lonNhat) lonNhat = a[i];
    }
    cout << "So lon nhat = " << lonNhat << endl;
    return 0;
}`,
  try: 'Thêm số 100 vào mảng. Thử sửa thành tìm số nhỏ nhất.' }
],
sql: [
{ id: 'sql1', title: 'Xem tất cả sách', desc: 'Câu lệnh SELECT lấy toàn bộ bảng Sach.',
  code: `SELECT * FROM Sach;`,
  try: 'Thử SELECT chỉ cột TenSach và TacGia: SELECT TenSach, TacGia FROM Sach;' },
{ id: 'sql2', title: 'Tìm sách theo tác giả', desc: 'Mệnh đề WHERE lọc theo điều kiện.',
  code: `SELECT TenSach, NamXB, Gia
FROM Sach
WHERE TacGia = 'Nguyễn Nhật Ánh';`,
  try: 'Đổi tên tác giả khác, hoặc tìm sách xuất bản sau năm 2020: WHERE NamXB > 2020.' },
{ id: 'sql3', title: 'Sắp xếp theo giá', desc: 'ORDER BY xếp tăng dần (ASC) hoặc giảm dần (DESC).',
  code: `SELECT TenSach, Gia
FROM Sach
ORDER BY Gia DESC;`,
  try: 'Đổi DESC thành ASC. Thử sắp xếp theo tên: ORDER BY TenSach.' },
{ id: 'sql4', title: 'Đếm số sách', desc: 'Hàm tổng hợp COUNT() đếm số dòng.',
  code: `SELECT COUNT(*) AS SoSach FROM Sach;
SELECT COUNT(*) AS SoBanDoc FROM DocGia;`,
  try: 'Đếm số sách có giá trên 100000: SELECT COUNT(*) FROM Sach WHERE Gia > 100000;' },
{ id: 'sql5', title: 'Số sách mỗi tác giả', desc: 'GROUP BY gom nhóm, HAVING lọc nhóm.',
  code: `SELECT TacGia, COUNT(*) AS SoSach
FROM Sach
GROUP BY TacGia
ORDER BY SoSach DESC;`,
  try: 'Chỉ hiện tác giả có từ 2 cuốn trở lên: thêm HAVING COUNT(*) >= 2.' },
{ id: 'sql6', title: 'Ai mượn sách nào', desc: 'JOIN nối ba bảng qua khóa ngoại.',
  code: `SELECT DocGia.HoTen, Sach.TenSach, Muon.NgayMuon
FROM Muon
JOIN DocGia ON Muon.MaDG = DocGia.MaDG
JOIN Sach ON Muon.MaSach = Sach.MaSach;`,
  try: 'Thêm cột NgayTra vào kết quả. Thử chỉ xem lượt mượn chưa trả: WHERE NgayTra IS NULL.' },
{ id: 'sql7', title: 'Thêm một cuốn sách', desc: 'INSERT thêm dòng mới vào bảng.',
  code: `INSERT INTO Sach (MaSach, TenSach, TacGia, NamXB, Gia)
VALUES ('S007', 'Dế Mèn phiêu lưu ký', 'Tô Hoài', 2019, 68000);

SELECT * FROM Sach WHERE MaSach = 'S007';`,
  try: 'Thêm một cuốn sách bạn thích. Nhớ bấm "Khôi phục dữ liệu mẫu" để quay lại như cũ.' },
{ id: 'sql8', title: 'Giảm giá sách cũ', desc: 'UPDATE sửa dữ liệu đã có.',
  code: `UPDATE Sach SET Gia = Gia * 0.9
WHERE NamXB < 2015;

SELECT TenSach, NamXB, Gia FROM Sach WHERE NamXB < 2015;`,
  try: 'Đổi 0.9 thành 0.8 (giảm 20%). Thử tăng giá sách mới: WHERE NamXB >= 2020.' },
{ id: 'sql9', title: 'Xóa lượt mượn đã trả', desc: 'DELETE xóa dòng thỏa điều kiện.',
  code: `DELETE FROM Muon WHERE NgayTra IS NOT NULL;

SELECT COUNT(*) AS SoLuotMuonConLai FROM Muon;`,
  try: 'Chạy xong hãy bấm "Khôi phục dữ liệu mẫu". Thử xóa một lượt mượn theo mã: WHERE MaMuon = 1.' },
{ id: 'sql10', title: 'Tạo bảng mới', desc: 'CREATE TABLE tạo bảng, khóa chính và khóa ngoại.',
  code: `CREATE TABLE TheLoai (
  MaTL TEXT PRIMARY KEY,
  TenTL TEXT NOT NULL
);

INSERT INTO TheLoai VALUES ('TL1', 'Truyện thiếu nhi');
SELECT * FROM TheLoai;`,
  try: 'Thêm một thể loại nữa. Thử tạo bảng NhaXuatBan(MaNXB, TenNXB).' }
],
html: [
{ id: 'html1', title: 'Tiêu đề và đoạn văn', desc: 'Thẻ h1, h2, p và định dạng chữ.',
  html: `<h1>Chào mừng đến lớp 11A1</h1>
<p>Đây là trang web đầu tiên của mình.</p>
<p>Mình thích môn <strong>Tin học</strong> và <em>Toán</em>.</p>`,
  css: `body { font-family: sans-serif; padding: 16px; }
h1 { color: #1d4e89; }
p { line-height: 1.6; }`,
  js: ``,
  try: 'Đổi tiêu đề thành tên của bạn. Thử thêm một đoạn văn nữa.' },
{ id: 'html2', title: 'Danh sách', desc: 'Danh sách không thứ tự ul và có thứ tự ol.',
  html: `<h2>Việc cần làm hôm nay</h2>
<ul>
  <li>Làm bài tập Toán</li>
  <li>Ôn từ vựng tiếng Anh</li>
  <li>Đọc sách 30 phút</li>
</ul>
<h2>Ba môn mình thích nhất</h2>
<ol>
  <li>Tin học</li>
  <li>Toán</li>
  <li>Vật lí</li>
</ol>`,
  css: `body { font-family: sans-serif; padding: 16px; }
li { margin: 4px 0; }`,
  js: ``,
  try: 'Thêm việc của bạn vào danh sách. Thử đổi ol thành ul xem khác gì.' },
{ id: 'html3', title: 'Bảng thời khóa biểu', desc: 'Thẻ table, tr, th, td.',
  html: `<h2>Thời khóa biểu thứ Hai</h2>
<table>
  <tr><th>Tiết</th><th>Môn</th><th>Phòng</th></tr>
  <tr><td>1</td><td>Toán</td><td>A101</td></tr>
  <tr><td>2</td><td>Tin học</td><td>B201</td></tr>
  <tr><td>3</td><td>Ngữ văn</td><td>A101</td></tr>
</table>`,
  css: `body { font-family: sans-serif; padding: 16px; }
table { border-collapse: collapse; }
th, td { border: 1px solid #999; padding: 8px 14px; }
th { background: #e6eef8; }`,
  js: ``,
  try: 'Thêm tiết 4 và 5. Thử đổi màu nền của th.' },
{ id: 'html4', title: 'Biểu mẫu đăng ký', desc: 'Thẻ form, input, label và nút bấm.',
  html: `<h2>Đăng ký câu lạc bộ Tin học</h2>
<form>
  <label>Họ tên: <input type="text" placeholder="Nguyễn Văn An"></label><br><br>
  <label>Lớp:
    <select>
      <option>10A1</option><option>11A1</option><option>12A1</option>
    </select>
  </label><br><br>
  <button type="button">Gửi đăng ký</button>
</form>`,
  css: `body { font-family: sans-serif; padding: 16px; }
input, select { padding: 6px; border-radius: 6px; border: 1px solid #999; }
button { padding: 8px 16px; background: #1d4e89; color: #fff; border: 0; border-radius: 8px; }`,
  js: ``,
  try: 'Thêm ô nhập email (type="email"). Thử đổi màu nút bấm.' },
{ id: 'html5', title: 'Màu nền và chữ', desc: 'CSS đổi màu nền, màu chữ, căn giữa.',
  html: `<div class="hop">
  <h1>EduMax</h1>
  <p>Học vui mỗi ngày, tiến xa mỗi tuần.</p>
</div>`,
  css: `body { font-family: sans-serif; padding: 16px; }
.hop { background: #1d4e89; color: #fff;
  padding: 24px; border-radius: 16px; text-align: center; }
.hop p { color: #ffe9a8; }`,
  js: ``,
  try: 'Đổi màu nền thành màu bạn thích. Thử tăng border-radius lên 32px.' },
{ id: 'html6', title: 'Xếp ngang bằng Flexbox', desc: 'display: flex xếp các thẻ thành hàng.',
  html: `<div class="hang">
  <div class="the">Toán</div>
  <div class="the">Lí</div>
  <div class="the">Hóa</div>
  <div class="the">Tin</div>
</div>`,
  css: `body { font-family: sans-serif; padding: 16px; }
.hang { display: flex; gap: 12px; }
.the { background: #e6eef8; border: 1px solid #1d4e89;
  border-radius: 12px; padding: 20px; flex: 1; text-align: center; }`,
  js: ``,
  try: 'Thêm một thẻ nữa. Thử đổi gap thành 24px, hoặc flex-direction thành column.' },
{ id: 'html7', title: 'Nút bấm đổi chữ', desc: 'JavaScript bắt sự kiện click và đổi nội dung.',
  html: `<h2 id="loiChao">Xin chào!</h2>
<button id="nut">Bấm vào mình</button>
<p id="dem">Đã bấm 0 lần.</p>`,
  css: `body { font-family: sans-serif; padding: 16px; }
button { padding: 10px 18px; background: #1d4e89; color: #fff;
  border: 0; border-radius: 8px; cursor: pointer; }`,
  js: `let soLan = 0;
document.getElementById("nut").addEventListener("click", function() {
  soLan = soLan + 1;
  document.getElementById("loiChao").textContent = "Bạn vừa bấm nút!";
  document.getElementById("dem").textContent = "Đã bấm " + soLan + " lần.";
});`,
  try: 'Đổi câu chào thành câu khác. Thử để nút đổi màu sau mỗi lần bấm.' },
{ id: 'html8', title: 'Tạo danh sách bằng vòng lặp', desc: 'JavaScript tạo phần tử li từ một mảng.',
  html: `<h2>Danh sách bạn bè</h2>
<ul id="ds"></ul>`,
  css: `body { font-family: sans-serif; padding: 16px; }
li { margin: 4px 0; }`,
  js: `let ban = ["An", "Bình", "Chi", "Dũng"];
let ds = document.getElementById("ds");
for (let i = 0; i < ban.length; i++) {
  let li = document.createElement("li");
  li.textContent = (i + 1) + ". " + ban[i];
  ds.appendChild(li);
}`,
  try: 'Thêm tên bạn vào mảng. Thử in đậm tên đầu tiên.' },
{ id: 'html9', title: 'Kiểm tra biểu mẫu', desc: 'JavaScript kiểm tra dữ liệu trước khi gửi.',
  html: `<label>Tên: <input id="ten" type="text"></label><br><br>
<label>Tuổi: <input id="tuoi" type="number"></label><br><br>
<button id="gui">Gửi</button>
<p id="bao"></p>`,
  css: `body { font-family: sans-serif; padding: 16px; }
input { padding: 6px; border-radius: 6px; border: 1px solid #999; }
button { padding: 8px 16px; background: #1d4e89; color: #fff; border: 0; border-radius: 8px; }
#bao { color: #b3261e; font-weight: bold; }`,
  js: `document.getElementById("gui").addEventListener("click", function() {
  let ten = document.getElementById("ten").value.trim();
  let tuoi = Number(document.getElementById("tuoi").value);
  let bao = document.getElementById("bao");
  if (ten === "") {
    bao.textContent = "Bạn chưa nhập tên!";
  } else if (tuoi < 6 || tuoi > 100) {
    bao.textContent = "Tuổi chưa hợp lệ!";
  } else {
    bao.textContent = "Chào " + ten + ", bạn " + tuoi + " tuổi.";
    bao.style.color = "green";
  }
});`,
  try: 'Thử gửi khi để trống tên, rồi nhập tuổi 200. Đổi mốc tuổi thành 10–60.' },
{ id: 'html10', title: 'Hiệu ứng khi di chuột', desc: 'CSS :hover và transition tạo chuyển động nhẹ.',
  html: `<div class="the">Di chuột vào mình nhé!</div>
<div class="the">Mình cũng đổi màu đấy!</div>`,
  css: `body { font-family: sans-serif; padding: 16px; }
.the { background: #e6eef8; border-radius: 12px; padding: 24px;
  margin-bottom: 12px; text-align: center; font-weight: bold;
  transition: background 0.3s, transform 0.3s; }
.the:hover { background: #ffb52e; transform: scale(1.03); }`,
  js: ``,
  try: 'Đổi màu khi di chuột thành màu khác. Thử tăng thời gian transition lên 1s.' }
]
};
