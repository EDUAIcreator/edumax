/* Cơ sở dữ liệu mẫu cho Phòng code (SQL). Toàn bộ dữ liệu là hư cấu,
   chỉ dùng để học truy vấn, không phải dữ liệu thật của nhà trường. */
const CODE_SAMPLES = {
library: {
  name: 'Thư viện',
  seed: `
CREATE TABLE Sach (
  MaSach TEXT PRIMARY KEY,
  TenSach TEXT NOT NULL,
  TacGia TEXT NOT NULL,
  NamXB INTEGER,
  Gia INTEGER
);
CREATE TABLE DocGia (
  MaDG TEXT PRIMARY KEY,
  HoTen TEXT NOT NULL,
  Lop TEXT
);
CREATE TABLE Muon (
  MaMuon INTEGER PRIMARY KEY,
  MaDG TEXT REFERENCES DocGia(MaDG),
  MaSach TEXT REFERENCES Sach(MaSach),
  NgayMuon TEXT,
  NgayTra TEXT
);
INSERT INTO Sach VALUES
  ('S001', 'Cho tôi xin một vé đi tuổi thơ', 'Nguyễn Nhật Ánh', 2018, 89000),
  ('S002', 'Tôi thấy hoa vàng trên cỏ xanh', 'Nguyễn Nhật Ánh', 2020, 95000),
  ('S003', 'Dế Mèn phiêu lưu ký', 'Tô Hoài', 2019, 68000),
  ('S004', 'Số đỏ', 'Vũ Trọng Phụng', 2014, 72000),
  ('S005', 'Tắt đèn', 'Ngô Tất Tố', 2012, 54000),
  ('S006', 'Lão Hạc', 'Nam Cao', 2016, 45000);
INSERT INTO DocGia VALUES
  ('DG01', 'Trần Minh Anh', '11A1'),
  ('DG02', 'Lê Quốc Bảo', '11A2'),
  ('DG03', 'Phạm Thu Hà', '10A3');
INSERT INTO Muon VALUES
  (1, 'DG01', 'S001', '2026-12-01', '2026-12-08'),
  (2, 'DG01', 'S003', '2026-12-10', NULL),
  (3, 'DG02', 'S002', '2026-12-12', NULL),
  (4, 'DG03', 'S004', '2026-12-15', '2026-12-20');`
},
shop: {
  name: 'Bán hàng',
  seed: `
CREATE TABLE SanPham (
  MaSP TEXT PRIMARY KEY,
  TenSP TEXT NOT NULL,
  DonGia INTEGER
);
CREATE TABLE KhachHang (
  MaKH TEXT PRIMARY KEY,
  HoTen TEXT NOT NULL,
  SDT TEXT
);
CREATE TABLE DonHang (
  MaDH INTEGER PRIMARY KEY,
  MaKH TEXT REFERENCES KhachHang(MaKH),
  NgayDat TEXT
);
CREATE TABLE ChiTietDH (
  MaDH INTEGER REFERENCES DonHang(MaDH),
  MaSP TEXT REFERENCES SanPham(MaSP),
  SoLuong INTEGER,
  PRIMARY KEY (MaDH, MaSP)
);
INSERT INTO SanPham VALUES
  ('SP01', 'Vở kẻ ngang 200 trang', 18000),
  ('SP02', 'Bút bi xanh', 5000),
  ('SP03', 'Thước kẻ 30cm', 12000),
  ('SP04', 'Hộp bút chì màu 12 cây', 45000),
  ('SP05', 'Cặp sách', 250000);
INSERT INTO KhachHang VALUES
  ('KH01', 'Nguyễn Thị Lan', '0901112222'),
  ('KH02', 'Trần Văn Hùng', '0903334444');
INSERT INTO DonHang VALUES
  (101, 'KH01', '2026-12-05'),
  (102, 'KH02', '2026-12-06');
INSERT INTO ChiTietDH VALUES
  (101, 'SP01', 5),
  (101, 'SP02', 10),
  (102, 'SP04', 2),
  (102, 'SP05', 1);`
},
scores: {
  name: 'Điểm học sinh',
  seed: `
CREATE TABLE HocSinh (
  MaHS TEXT PRIMARY KEY,
  HoTen TEXT NOT NULL,
  Lop TEXT
);
CREATE TABLE MonHoc (
  MaMH TEXT PRIMARY KEY,
  TenMH TEXT NOT NULL
);
CREATE TABLE Diem (
  MaHS TEXT REFERENCES HocSinh(MaHS),
  MaMH TEXT REFERENCES MonHoc(MaMH),
  Diem REAL,
  PRIMARY KEY (MaHS, MaMH)
);
INSERT INTO HocSinh VALUES
  ('HS01', 'Trần Minh Anh', '11A1'),
  ('HS02', 'Lê Quốc Bảo', '11A1'),
  ('HS03', 'Phạm Thu Hà', '11A2'),
  ('HS04', 'Đỗ Duy Khánh', '11A2'),
  ('HS05', 'Nguyễn Ngọc Trâm', '11A1'),
  ('HS06', 'Hoàng Văn Đức', '11A2'),
  ('HS07', 'Vũ Thị Lan', '11A1'),
  ('HS08', 'Bùi Thanh Sơn', '11A2'),
  ('HS09', 'Đặng Thu Thảo', '11A1'),
  ('HS10', 'Ngô Minh Quân', '11A2'),
  ('HS11', 'Lý Hồng Nhung', '11A1'),
  ('HS12', 'Trịnh Quốc Việt', '11A2'),
  ('HS13', 'Phan Thị Mai', '11A1'),
  ('HS14', 'Cao Văn Tùng', '11A2'),
  ('HS15', 'Đinh Thu Trang', '11A1'),
  ('HS16', 'Mai Xuân Trường', '11A2'),
  ('HS17', 'Lưu Ngọc Ánh', '11A1'),
  ('HS18', 'Hà Minh Tuấn', '11A2'),
  ('HS19', 'Dương Thanh Huyền', '11A1'),
  ('HS20', 'Tô Văn Hải', '11A2'),
  ('HS21', 'Nguyễn Thị Yến', '11A1'),
  ('HS22', 'Phạm Đức Long', '11A2'),
  ('HS23', 'Lê Thị Kim Oanh', '11A1'),
  ('HS24', 'Võ Hoàng Nam', '11A2');
INSERT INTO MonHoc VALUES
  ('MH01', 'Toán'),
  ('MH02', 'Tin học'),
  ('MH03', 'Ngữ văn');
INSERT INTO Diem VALUES
  ('HS01', 'MH01', 8.5), ('HS01', 'MH02', 9.0), ('HS01', 'MH03', 7.5),
  ('HS02', 'MH01', 6.5), ('HS02', 'MH02', 8.0), ('HS02', 'MH03', 7.0),
  ('HS03', 'MH01', 9.5), ('HS03', 'MH02', 9.5), ('HS03', 'MH03', 8.5),
  ('HS04', 'MH01', 5.5), ('HS04', 'MH02', 7.0), ('HS04', 'MH03', 6.0),
  ('HS05', 'MH01', 7.5), ('HS05', 'MH02', 8.5), ('HS05', 'MH03', 8.0),
  ('HS06', 'MH01', 6.0), ('HS06', 'MH02', 7.5), ('HS06', 'MH03', 6.5),
  ('HS07', 'MH01', 9.0), ('HS07', 'MH02', 8.0), ('HS07', 'MH03', 9.0),
  ('HS08', 'MH01', 7.0), ('HS08', 'MH02', 6.5), ('HS08', 'MH03', 7.5),
  ('HS09', 'MH01', 8.0), ('HS09', 'MH02', 9.0), ('HS09', 'MH03', 8.5),
  ('HS10', 'MH01', 5.0), ('HS10', 'MH02', 6.0), ('HS10', 'MH03', 5.5),
  ('HS11', 'MH01', 9.5), ('HS11', 'MH02', 9.0), ('HS11', 'MH03', 9.5),
  ('HS12', 'MH01', 7.5), ('HS12', 'MH02', 7.0), ('HS12', 'MH03', 8.0),
  ('HS13', 'MH01', 8.5), ('HS13', 'MH02', 7.5), ('HS13', 'MH03', 7.0),
  ('HS14', 'MH01', 6.5), ('HS14', 'MH02', 8.5), ('HS14', 'MH03', 7.5),
  ('HS15', 'MH01', 9.0), ('HS15', 'MH02', 9.5), ('HS15', 'MH03', 8.0),
  ('HS16', 'MH01', 5.5), ('HS16', 'MH02', 6.5), ('HS16', 'MH03', 6.0),
  ('HS17', 'MH01', 8.0), ('HS17', 'MH02', 8.0), ('HS17', 'MH03', 9.0),
  ('HS18', 'MH01', 7.0), ('HS18', 'MH02', 7.5), ('HS18', 'MH03', 6.5),
  ('HS19', 'MH01', 9.0), ('HS19', 'MH02', 8.5), ('HS19', 'MH03', 9.5),
  ('HS20', 'MH01', 6.0), ('HS20', 'MH02', 5.5), ('HS20', 'MH03', 6.5),
  ('HS21', 'MH01', 8.5), ('HS21', 'MH02', 9.0), ('HS21', 'MH03', 8.0),
  ('HS22', 'MH01', 7.5), ('HS22', 'MH02', 6.0), ('HS22', 'MH03', 7.0),
  ('HS23', 'MH01', 9.5), ('HS23', 'MH02', 8.5), ('HS23', 'MH03', 9.0),
  ('HS24', 'MH01', 6.5), ('HS24', 'MH02', 7.0), ('HS24', 'MH03', 6.0);`
}
};
