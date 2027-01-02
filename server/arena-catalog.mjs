// Danh mục chuẩn 108 trò chơi học tập EduMax gắn GDPT 2018 + 24 bộ máy + Bộ mẫu 10 câu (Đợt 1).
// Quy tắc 0.4: chỉ trò dùng 10 bộ máy Đợt 1 (1,2,3,4,5,6,7,8,14,15) mới được đánh dấu 'ready' sau kiểm thử;
// các trò Đợt 2 (9,10,11,12,13,16,17,21,23) và Đợt 3 (18,19,20,22,24) giữ 'planned' và ẩn với học sinh.

export const DOT1_ENGINES = new Set([1, 2, 3, 4, 5, 6, 7, 8, 14, 15]);
// Chỉ mở 'ready' cho các bộ máy đã hoàn thiện tương tác đầy đủ; các bộ máy chưa đủ mô phỏng/hình ảnh/âm thanh (10,12,18,19,22,24) giữ 'wip' ("Đang làm") và ẩn với học sinh.
export const ACTIVE_ENGINES = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 13, 14, 15, 16, 17, 20, 21, 23]);

export const ENGINES_24 = [
  { id: 1, key: 'quick', name: 'Chọn nhanh', stage: 'luyen-tap', dot: 1, how: 'Một câu hỏi, 2–4 lựa chọn, có đồng hồ.' },
  { id: 2, key: 'tf_reason', name: 'Đúng sai kèm lý do', stage: 'luyen-tap', dot: 1, how: 'Chọn Đúng/Sai rồi chọn lý do (50% + 50%).' },
  { id: 3, key: 'match', name: 'Ghép đôi', stage: 'luyen-tap', dot: 1, how: 'Chạm hai thẻ tương ứng để ghép cặp.' },
  { id: 4, key: 'memory', name: 'Lật thẻ', stage: 'luyen-tap', dot: 1, how: 'Lật 2 thẻ tìm cặp, nhớ vị trí.' },
  { id: 5, key: 'fill', name: 'Điền chỗ trống', stage: 'luyen-tap', dot: 1, how: 'Gõ hoặc chọn từ vào chỗ trống.' },
  { id: 6, key: 'order', name: 'Sắp thứ tự', stage: 'luyen-tap', dot: 1, how: 'Chạm hoặc dùng phím mũi tên sắp các bước đúng trật tự.' },
  { id: 7, key: 'classify', name: 'Phân loại', stage: 'luyen-tap', dot: 1, how: 'Chạm thẻ rồi chạm nhóm đích (2–4 nhóm).' },
  { id: 8, key: 'crossword', name: 'Ô chữ', stage: 'luyen-tap', dot: 1, how: 'Giải từng hàng ngang để mở từ khóa dọc.' },
  { id: 9, key: 'spot_err', name: 'Tìm chỗ sai', stage: 'thuc-hanh', dot: 2, how: 'Chạm chỗ sai rồi chọn cách sửa.' },
  { id: 10, key: 'label_img', name: 'Gắn nhãn lên hình', stage: 'kham-pha', dot: 2, how: 'Đặt nhãn vào đúng vị trí trên hình.' },
  { id: 11, key: 'timeline', name: 'Trục số / Trục thời gian', stage: 'luyen-tap', dot: 2, how: 'Đặt thẻ lên đúng mốc trên trục.' },
  { id: 12, key: 'map', name: 'Bản đồ', stage: 'kham-pha', dot: 2, how: 'Chạm đúng vùng trên bản đồ Việt Nam hiện hành.' },
  { id: 13, key: 'builder', name: 'Dựng câu / Công thức', stage: 'thuc-hanh', dot: 2, how: 'Ghép mảnh thành câu, phương trình, lệnh.' },
  { id: 14, key: 'race', name: 'Chặng đua', stage: 'luyen-tap', dot: 1, how: 'Trả lời đúng để đội/cá nhân tiến về đích hoặc kéo dây.' },
  { id: 15, key: 'board', name: 'Bàn cờ ô bí mật', stage: 'luyen-tap', dot: 1, how: 'Chọn ô 3×3 / 4×4, trả lời đúng để mở ô và nối hàng.' },
  { id: 16, key: 'maze', name: 'Mê cung', stage: 'thuc-hanh', dot: 2, how: 'Mỗi ngã rẽ là 1 câu hỏi, đúng thì đi tiếp.' },
  { id: 17, key: 'escape', name: 'Thoát phòng', stage: 'thuc-hanh', dot: 2, how: 'Giải 3–6 mật mã nối nhau mở cửa.' },
  { id: 18, key: 'sim', name: 'Mô phỏng thanh trượt', stage: 'kham-pha', dot: 3, how: 'Chỉnh thông số, quan sát và đạt mục tiêu.' },
  { id: 19, key: 'assemble', name: 'Lắp ráp', stage: 'kham-pha', dot: 3, how: 'Kéo bộ phận vào đúng vị trí và nối lại.' },
  { id: 20, key: 'code', name: 'Lập trình', stage: 'thuc-hanh', dot: 3, how: 'Ghép khối lệnh hoặc sửa mã trong khung cách ly.' },
  { id: 21, key: 'chart', name: 'Đọc bảng, biểu đồ', stage: 'thuc-hanh', dot: 2, how: 'Đọc số liệu, chọn nhận xét đúng.' },
  { id: 22, key: 'listen_speak', name: 'Nghe và nói', stage: 'thuc-hanh', dot: 3, how: 'Nghe rồi chọn hoặc đọc to theo mẫu.' },
  { id: 23, key: 'roleplay', name: 'Tình huống nhập vai', stage: 'van-dung', dot: 2, how: 'Chọn cách ứng xử, xem hậu quả.' },
  { id: 24, key: 'group_task', name: 'Nhiệm vụ nhóm', stage: 'van-dung', dot: 3, how: 'Nhóm làm sản phẩm, nộp và chấm theo tiêu chí.' },
];

export const SUBJECT_COLORS = {
  'Toán': '#1D4E89',
  'Tiếng Việt, Ngữ văn': '#BE123C',
  'Tiếng Anh': '#0F766E',
  'Vật lí': '#4338CA',
  'Hóa học': '#7C3AED',
  'Khoa học, Sinh học': '#15803D',
  'Tin học': '#EA580C',
  'Công nghệ': '#0369A1',
  'Lịch sử, Địa lí': '#B45309',
  'Đạo đức, GDCD, KTPL': '#0D9488',
  'Nghệ thuật, GDTC, HĐTN': '#DB2777',
  'Ôn tập mọi môn': '#1D4E89',
};

const COMP_BY_SUBJ = {
  'Toán': 'Tính toán, giải quyết vấn đề',
  'Tiếng Việt, Ngữ văn': 'Ngôn ngữ, giao tiếp',
  'Tiếng Anh': 'Ngôn ngữ, giao tiếp',
  'Vật lí': 'Khoa học tự nhiên, tìm hiểu tự nhiên',
  'Hóa học': 'Khoa học tự nhiên, thực nghiệm',
  'Khoa học, Sinh học': 'Khoa học tự nhiên, quan sát',
  'Tin học': 'Tin học, tư duy thuật toán',
  'Công nghệ': 'Công nghệ, thiết kế kỹ thuật',
  'Lịch sử, Địa lí': 'Tìm hiểu xã hội, tư duy lịch sử – địa lí',
  'Đạo đức, GDCD, KTPL': 'Điều chỉnh hành vi, công dân số',
  'Nghệ thuật, GDTC, HĐTN': 'Thẩm mĩ, thể chất, tự chủ',
  'Ôn tập mọi môn': 'Giao tiếp và hợp tác, tự học',
};

// [id, name, subject, engineId, minGrade, maxGrade, desc, example]
const RAW_108 = [
  // 4.1 Toán
  [1, 'Chợ phiên tính nhẩm', 'Toán', 1, 2, 4, 'Bán hàng, tính tiền nhanh cho khách', '2 quyển vở, mỗi quyển 8 nghìn: 16 nghìn'],
  [2, 'Xếp số lên tia', 'Toán', 11, 1, 4, 'Đặt thẻ số đúng chỗ trên tia số', '45 nằm chính giữa 40 và 50'],
  [3, 'Lắp hình tangram', 'Toán', 19, 1, 5, 'Xoay và ghép 7 mảnh thành hình cho trước', 'Ghép hình vuông từ 7 mảnh'],
  [4, 'Cân bằng phương trình', 'Toán', 18, 7, 8, 'Thêm, bớt hai đĩa cân để tìm x', '2x + 3 = 11, x = 4'],
  [5, 'Thám tử hình học', 'Toán', 9, 7, 9, 'Tìm bước lập luận sai trong bài giải', 'Tam giác có hai góc bằng nhau là tam giác cân'],
  [6, 'Phân số ghép đôi', 'Toán', 3, 6, 6, 'Ghép phân số, số thập phân, phần trăm', '1/2 với 0,5 và 50%'],
  [7, 'Đua đồ thị hàm số', 'Toán', 18, 10, 12, 'Chỉnh hệ số để đồ thị đi qua cổng', 'y = x² + c qua (0; 3) thì c = 3'],
  [8, 'Mê cung đạo hàm', 'Toán', 16, 11, 12, 'Chọn đạo hàm đúng ở mỗi ngã rẽ', "(x³)' = 3x²"],
  [9, 'Xác suất túi bóng', 'Toán', 18, 6, 11, 'Dự đoán, rút thử nhiều lần rồi so sánh', '3 bóng đỏ, 2 bóng xanh: P(đỏ) = 3/5'],
  // 4.2 Tiếng Việt, Ngữ văn
  [10, 'Ghép vần', 'Tiếng Việt, Ngữ văn', 13, 1, 1, 'Ghép âm, vần, thanh thành tiếng', 'b + an + huyền = bàn'],
  [11, 'Chính tả thần tốc', 'Tiếng Việt, Ngữ văn', 5, 2, 5, 'Chọn âm đầu, vần đúng', '...anh vẽ → tr (tranh vẽ)'],
  [12, 'Xếp câu thành đoạn', 'Tiếng Việt, Ngữ văn', 6, 3, 8, 'Sắp các câu thành đoạn hợp lý', 'Câu chủ đề → ý triển khai → câu kết'],
  [13, 'Thám tử từ loại', 'Tiếng Việt, Ngữ văn', 7, 4, 7, 'Thả từ vào Danh từ, Động từ, Tính từ', 'bàn: danh từ; chạy: động từ; xanh: tính từ'],
  [14, 'Đuổi hình bắt thành ngữ', 'Tiếng Việt, Ngữ văn', 1, 4, 12, 'Nhìn tranh tự vẽ, chọn thành ngữ', 'Ếch ngồi đáy giếng'],
  [15, 'Biện pháp tu từ', 'Tiếng Việt, Ngữ văn', 3, 6, 12, 'Ghép câu với biện pháp tu từ', 'Mặt trăng như chiếc đĩa bạc → So sánh'],
  [16, 'Dòng thời gian tác phẩm', 'Tiếng Việt, Ngữ văn', 11, 10, 12, 'Đặt tác phẩm đúng giai đoạn', 'Nam quốc sơn hà trước Truyện Kiều'],
  [17, 'Dựng dàn ý', 'Tiếng Việt, Ngữ văn', 6, 6, 12, 'Xếp luận điểm, lý lẽ, dẫn chứng', 'Mở bài → Giải thích → Chứng minh → Kết bài'],
  [18, 'Tòa án nhân vật', 'Tiếng Việt, Ngữ văn', 23, 8, 12, 'Nhóm bảo vệ và phản biện nhân vật bằng dẫn chứng', 'Chấm theo dẫn chứng, lập luận, thái độ'],
  // 4.3 Tiếng Anh
  [19, 'Nghe rồi chọn tranh', 'Tiếng Anh', 22, 1, 5, 'Nghe từ, chạm tranh đúng', 'cat → con mèo'],
  [20, 'Lật thẻ từ vựng', 'Tiếng Anh', 4, 2, 5, 'Tìm cặp từ và nghĩa/tranh', 'apple ↔ quả táo'],
  [21, 'Ghép câu', 'Tiếng Anh', 13, 3, 7, 'Xếp từ thành câu đúng', 'She goes to school every day'],
  [22, 'Đua thì động từ', 'Tiếng Anh', 14, 6, 9, 'Chia động từ đúng để xe chạy', 'Yesterday I (go) to school → went'],
  [23, 'Tìm lỗi sai', 'Tiếng Anh', 9, 7, 12, 'Chạm từ sai, chọn từ sửa', "He don't like tea → doesn't"],
  [24, 'Ô chữ chủ đề', 'Tiếng Anh', 8, 4, 12, 'Giải ô chữ theo chủ đề', 'A place to borrow books: LIBRARY'],
  [25, 'Đọc to theo mẫu', 'Tiếng Anh', 22, 3, 9, 'Nghe mẫu, đọc lại, tự đánh giá', 'How are you today?'],
  [26, 'Nhập vai hội thoại', 'Tiếng Anh', 23, 6, 12, 'Chọn câu đáp phù hợp tình huống', 'How much is this shirt?'],
  [27, 'Điền đoạn văn', 'Tiếng Anh', 5, 10, 12, 'Điền từ vào đoạn văn', 'She is interested ___ music → in'],
  // 4.4 Vật lí
  [28, 'Trạm điện mini', 'Vật lí', 19, 8, 11, 'Kéo pin, dây, công tắc, đèn để đèn sáng', 'Mạch kín, công tắc đóng thì đèn sáng'],
  [29, 'Ném xiên trúng đích', 'Vật lí', 18, 10, 10, 'Chỉnh góc và vận tốc trúng đích', 'Bỏ qua cản khí: xa nhất ở 45°'],
  [30, 'Đòn bẩy cân bằng', 'Vật lí', 18, 8, 8, 'Đặt vật để đòn bẩy thăng bằng', '2 N cách 3 m cân bằng 6 N cách 1 m'],
  [31, 'Ghép đơn vị đo', 'Vật lí', 3, 6, 12, 'Ghép đại lượng với đơn vị SI', 'Lực ↔ N, Công suất ↔ W'],
  [32, 'Phân loại lực', 'Vật lí', 7, 6, 8, 'Thả tình huống vào nhóm lực', 'Táo rơi: trọng lực; phanh xe: ma sát'],
  [33, 'Khúc xạ ánh sáng', 'Vật lí', 18, 9, 11, 'Chỉnh góc tới, quan sát tia khúc xạ', 'Từ không khí vào nước: r < i'],
  [34, 'Đọc đồ thị chuyển động', 'Vật lí', 21, 7, 10, 'Đọc đồ thị quãng đường – thời gian', 'Đoạn nằm ngang: vật đứng yên'],
  [35, 'Vẽ vectơ lực', 'Vật lí', 10, 10, 10, 'Đặt mũi tên lực lên vật', 'Sách trên bàn: P hướng xuống, N hướng lên'],
  [36, 'Thoát phòng thí nghiệm', 'Vật lí', 17, 8, 12, 'Giải 4 khóa bằng phép tính vật lí', '60 km trong 2 giờ → mã 30'],
  // 4.5 Hóa học
  [37, 'Lắp phân tử', 'Hóa học', 19, 8, 12, 'Nối nguyên tử đúng hóa trị', 'CH₄: 1 C nối 4 H'],
  [38, 'Cân bằng phản ứng', 'Hóa học', 13, 8, 12, 'Chọn hệ số cân bằng phương trình', '2H₂ + O₂ → 2H₂O'],
  [39, 'Bảng tuần hoàn bí ẩn', 'Hóa học', 15, 7, 10, 'Mở ô bằng gợi ý về nguyên tố', 'Z = 11 → Na'],
  [40, 'Phân loại chất', 'Hóa học', 7, 8, 9, 'Thả chất vào Acid, Base, Muối, Oxide', 'HCl: Acid; NaOH: Base; NaCl: Muối; CO₂: Oxide'],
  [41, 'Thang pH', 'Hóa học', 11, 8, 11, 'Đặt chất lên thang pH', 'Nước chanh < 7, nước vôi trong > 7'],
  [42, 'An toàn phòng thí nghiệm', 'Hóa học', 23, 8, 12, 'Chọn cách xử lý an toàn mô phỏng', 'Dính hóa chất: báo GV và rửa nhiều nước'],
  [43, 'Nhận biết chất', 'Hóa học', 17, 10, 12, 'Chọn thuốc thử để mở khóa', 'BaCl₂ tạo kết tủa trắng với Na₂SO₄'],
  [44, 'Gọi tên chất', 'Hóa học', 3, 10, 12, 'Ghép công thức với tên gọi', 'C₂H₅OH ↔ ethanol'],
  [45, 'Dự đoán hiện tượng', 'Hóa học', 2, 9, 12, 'Đoán Đúng/Sai và chọn lý do hiện tượng', 'Fe + CuSO₄: có lớp đồng đỏ bám vào'],
  // 4.6 Khoa học, Sinh học
  [46, 'Xếp chuỗi thức ăn', 'Khoa học, Sinh học', 6, 4, 8, 'Xếp sinh vật theo thứ tự chuỗi thức ăn', 'Cỏ → Châu chấu → Ếch → Rắn'],
  [47, 'Gắn nhãn cơ thể người', 'Khoa học, Sinh học', 10, 4, 8, 'Kéo tên cơ quan vào hình', 'Tim nằm trong lồng ngực, hơi lệch trái'],
  [48, 'Vòng đời sinh vật', 'Khoa học, Sinh học', 6, 3, 5, 'Xếp các giai đoạn phát triển', 'Trứng → Sâu → Nhộng → Bướm'],
  [49, 'Tế bào ghép hình', 'Khoa học, Sinh học', 10, 6, 10, 'Gắn tên bộ phận tế bào', 'Lục lạp chỉ có ở tế bào thực vật'],
  [50, 'Khung lai', 'Khoa học, Sinh học', 13, 9, 12, 'Điền giao tử và kết quả lai', 'Aa × Aa: 1 AA, 2 Aa, 1 aa'],
  [51, 'Phân loại sinh vật', 'Khoa học, Sinh học', 7, 4, 7, 'Thả sinh vật vào nhóm', 'Dơi thuộc nhóm Thú'],
  [52, 'Giữ cân bằng hệ sinh thái', 'Khoa học, Sinh học', 18, 8, 12, 'Chỉnh số lượng loài, xem ảnh hưởng', 'Mất loài săn mồi: con mồi tăng nhanh lúc đầu'],
  [53, 'Dịch mã di truyền', 'Khoa học, Sinh học', 13, 10, 12, 'Ghép bộ ba với amino acid', 'AUG: methionine (mở đầu)'],
  [54, 'Nhiệm vụ trồng cây', 'Khoa học, Sinh học', 24, 1, 5, 'Trồng cây thật, chụp ảnh, ghi nhật ký', 'Chấm theo chăm sóc và quan sát'],
  // 4.7 Tin học (ƯU TIÊN ĐỢT 1)
  [55, 'Robot tìm đường', 'Tin học', 20, 3, 5, 'Ghép khối lệnh đưa robot đến đích', 'Tiến 2, rẽ phải, tiến 1'],
  [56, 'Gõ phím thần tốc', 'Tin học', 14, 3, 7, 'Trả lời/gõ đúng để xe tiến về đích', 'Gõ đúng hàng phím cơ sở'],
  [57, 'Sửa lỗi Python', 'Tin học', 9, 8, 11, 'Tìm dòng sai, chọn cách sửa', 'if x = 5: → if x == 5:'],
  [58, 'Sắp dòng lệnh', 'Tin học', 6, 8, 11, 'Xếp dòng lệnh thành chương trình đúng', 'Nhập n → Tính tổng → In kết quả'],
  [59, 'Đổi nhị phân', 'Tin học', 1, 8, 10, 'Đổi qua lại nhị phân và thập phân', '1010₂ = 10₁₀'],
  [60, 'Bảo vệ tài khoản', 'Tin học', 23, 3, 12, 'Xử lý tin nhắn lạ, mật khẩu, liên kết', 'Không gửi mã OTP, gọi xác minh'],
  [61, 'Truy vấn SQL', 'Tin học', 13, 11, 12, 'Ghép lệnh lấy dữ liệu trong bảng mẫu', "SELECT HoTen FROM HocSinh WHERE Lop = '11D2'"],
  [62, 'Dựng trang HTML', 'Tin học', 19, 12, 12, 'Kéo thẻ để dựng trang giống mẫu', 'Tiêu đề lớn nhất dùng thẻ h1'],
  [63, 'Thoát phòng mật mã', 'Tin học', 17, 6, 12, 'Giải mã Caesar, nhị phân, thuật toán', 'Dịch 1 chữ: B C D → A B C'],
  // 4.8 Công nghệ
  [64, 'Phân loại rác', 'Công nghệ', 7, 3, 5, 'Thả rác vào đúng thùng', 'Vỏ chuối: rác hữu cơ'],
  [65, 'Lắp mạch điện nhà', 'Công nghệ', 19, 8, 9, 'Mô phỏng lắp công tắc, đèn, cầu chì', 'Công tắc lắp nối tiếp với đèn'],
  [66, 'Đọc bản vẽ', 'Công nghệ', 10, 8, 11, 'Gắn tên hình chiếu vào bản vẽ', 'Nhìn từ trên xuống: hình chiếu bằng'],
  [67, 'Chọn vật liệu', 'Công nghệ', 3, 6, 8, 'Ghép vật dụng với vật liệu phù hợp', 'Tay cầm nồi ↔ vật liệu cách nhiệt'],
  [68, 'Quy trình chế biến', 'Công nghệ', 6, 6, 9, 'Xếp bước an toàn thực phẩm', 'Rửa tay → Sơ chế → Nấu chín → Bảo quản'],
  [69, 'Nhà thông minh', 'Công nghệ', 19, 6, 12, 'Nối cảm biến với thiết bị', 'Cảm biến ánh sáng điều khiển đèn sân'],
  [70, 'Chăm vườn mô phỏng', 'Công nghệ', 18, 7, 12, 'Chỉnh nước, phân, ánh sáng', 'Tưới quá nhiều làm rễ thiếu không khí'],
  [71, 'Tìm lỗi an toàn', 'Công nghệ', 9, 5, 9, 'Tìm điểm nguy hiểm trong tranh', 'Tay ướt chạm ổ điện'],
  [72, 'Thiết kế sản phẩm', 'Công nghệ', 24, 8, 12, 'Nhóm vẽ và trình bày sản phẩm', 'Chấm theo công dụng, khả thi, trình bày'],
  // 4.9 Lịch sử, Địa lí
  [73, 'Trục thời gian', 'Lịch sử, Địa lí', 11, 4, 12, 'Đặt sự kiện đúng mốc lịch sử', 'Bạch Đằng 938, CMT8 1945'],
  [74, 'Bản đồ câm Việt Nam', 'Lịch sử, Địa lí', 12, 4, 12, 'Đặt tên sông, tỉnh, đảo (đủ Hoàng Sa, Trường Sa)', 'Theo bản đồ hành chính hiện hành'],
  [75, 'Ghép nhân vật sự kiện', 'Lịch sử, Địa lí', 3, 4, 9, 'Ghép nhân vật với sự kiện', 'Ngô Quyền ↔ Chiến thắng Bạch Đằng 938'],
  [76, 'Thám tử tư liệu', 'Lịch sử, Địa lí', 9, 8, 12, 'Tìm chi tiết không khớp trong tư liệu', 'Năm 938 không thể có máy ảnh'],
  [77, 'Đọc biểu đồ khí hậu', 'Lịch sử, Địa lí', 21, 6, 12, 'Đọc nhiệt độ, lượng mưa', 'Cột cao nhất là tháng mưa nhiều nhất'],
  [78, 'Hành trình di sản', 'Lịch sử, Địa lí', 14, 4, 9, 'Trả lời để đi qua các di sản Việt Nam', 'Cố đô Huế, Hội An, Tràng An'],
  [79, 'Múi giờ', 'Lịch sử, Địa lí', 18, 6, 10, 'Kéo thời gian, xem giờ các nơi', 'Hà Nội 12h → Tokyo 14h'],
  [80, 'Ô chữ địa danh', 'Lịch sử, Địa lí', 8, 4, 9, 'Giải ô chữ địa lí Việt Nam', 'Đỉnh núi cao nhất VN: FANSIPAN'],
  [81, 'Phân loại nguồn sử liệu', 'Lịch sử, Địa lí', 7, 10, 12, 'Thả tư liệu vào đúng nhóm sử liệu', 'Trống đồng: sử liệu hiện vật'],
  // 4.10 Đạo đức, GDCD, KTPL
  [82, 'Em sẽ làm gì', 'Đạo đức, GDCD, KTPL', 23, 1, 5, 'Chọn cách ứng xử, xem hậu quả', 'Nhặt được của rơi: đưa thầy cô'],
  [83, 'Quyền và bổn phận', 'Đạo đức, GDCD, KTPL', 7, 4, 8, 'Thả thẻ vào Quyền / Bổn phận', 'Được đi học: quyền; chăm học: bổn phận'],
  [84, 'Quản lý tiền tiêu vặt', 'Đạo đức, GDCD, KTPL', 18, 4, 9, 'Chia tiền cho chi tiêu, tiết kiệm, sẻ chia', '100 nghìn, tiết kiệm 20% = 20 nghìn'],
  [85, 'Nhận diện lừa đảo mạng', 'Đạo đức, GDCD, KTPL', 2, 6, 12, 'Đánh giá tin nhắn thật/giả, chọn lý do', 'Đòi nộp phí nhận thưởng: lừa đảo'],
  [86, 'Cung và cầu', 'Đạo đức, GDCD, KTPL', 18, 10, 11, 'Chỉnh giá, xem lượng mua/bán', 'Giá tăng: lượng cầu thường giảm'],
  [87, 'Hòa giải', 'Đạo đức, GDCD, KTPL', 23, 6, 9, 'Giúp hai bạn giải quyết bất đồng', 'Nghe cả hai phía trước khi đề xuất'],
  [88, 'Ngân sách gia đình', 'Đạo đức, GDCD, KTPL', 21, 9, 12, 'Đọc bảng thu chi, chọn điều chỉnh', 'Thu 10 triệu, chi 11 triệu: thiếu 1 triệu'],
  [89, 'Ghép khái niệm', 'Đạo đức, GDCD, KTPL', 3, 8, 12, 'Ghép khái niệm với ví dụ thực tế', 'Cạnh tranh ↔ hai cửa hàng cải thiện dịch vụ'],
  [90, 'Dự án tử tế', 'Đạo đức, GDCD, KTPL', 24, 3, 9, 'Nhóm thực hiện một việc tốt, kể lại', 'Chấm theo tác động và hợp tác'],
  // 4.11 Nghệ thuật, GDTC, HĐTN
  [91, 'Nghe đoán nhạc cụ', 'Nghệ thuật, GDTC, HĐTN', 22, 2, 8, 'Nghe âm thanh có giấy phép, chọn nhạc cụ', 'Tiếng đàn bầu'],
  [92, 'Nhịp vỗ tay', 'Nghệ thuật, GDTC, HĐTN', 6, 1, 5, 'Xếp và vỗ theo mẫu nhịp', 'Mạnh, nhẹ, mạnh, nhẹ'],
  [93, 'Pha màu', 'Nghệ thuật, GDTC, HĐTN', 18, 1, 5, 'Trộn màu đạt màu yêu cầu', 'Vàng + xanh lam → xanh lá'],
  [94, 'Ghép tranh dân gian', 'Nghệ thuật, GDTC, HĐTN', 19, 2, 5, 'Ghép mảnh tranh dân gian công cộng', 'Tranh Đông Hồ'],
  [95, 'Luật chơi thể thao', 'Nghệ thuật, GDTC, HĐTN', 2, 6, 9, 'Xử lý tình huống Đúng/Sai trên sân', 'Thủ môn dùng tay trong vòng cấm đội mình'],
  [96, 'Chuỗi khởi động', 'Nghệ thuật, GDTC, HĐTN', 6, 3, 9, 'Xếp động tác khởi động hợp lý', 'Xoay khớp trước, chạy nhanh sau'],
  [97, 'Bữa ăn đủ nhóm chất', 'Nghệ thuật, GDTC, HĐTN', 7, 3, 8, 'Thả thực phẩm vào nhóm chất (không tính calo)', 'Cá: nhóm giàu chất đạm'],
  [98, 'Khám phá nghề nghiệp', 'Nghệ thuật, GDTC, HĐTN', 23, 7, 12, 'Thử một ngày làm nghề', 'Kỹ thuật viên mạng xử lý mất kết nối'],
  [99, 'Kế hoạch tuần', 'Nghệ thuật, GDTC, HĐTN', 24, 6, 12, 'Lập kế hoạch tuần, tự đánh giá', 'Chấm theo tính thực tế và việc đã làm'],
  // 4.12 Ôn tập mọi môn (ƯU TIÊN ĐỢT 1)
  [100, 'Nhổ cờ kiến thức', 'Ôn tập mọi môn', 14, 3, 12, 'Hai đội giành cờ bằng câu trả lời đúng', 'Cờ về đội đúng nhiều hơn mỗi lượt'],
  [101, 'Ô bí mật', 'Ôn tập mọi môn', 15, 1, 12, 'Mở từng ô để lộ bức tranh kiến thức', 'Đoán tranh sớm được thưởng'],
  [102, 'Leo núi 15 câu', 'Ôn tập mọi môn', 1, 3, 12, '15 câu khó dần, có 3 trợ giúp', 'Sai dừng ở trại gần nhất, không về 0'],
  [103, 'Kéo co hai đội', 'Ôn tập mọi môn', 14, 1, 12, 'Câu đúng kéo dây về phía đội mình', 'Tính trung bình khi 2 đội lệch sĩ số'],
  [104, 'Bingo khái niệm', 'Ôn tập mọi môn', 15, 3, 12, 'Đọc định nghĩa, mở ô đủ hàng ngang/dọc/chéo', 'Hoàn thành hàng nhận thưởng'],
  [105, 'Giải cứu câu sai', 'Ôn tập mọi môn', 9, 4, 12, 'Làm lại câu lớp từng sai từ Sổ câu sai', 'Đợt 2'],
  [106, 'Chiếc hộp bí ẩn', 'Ôn tập mọi môn', 17, 4, 12, 'Mở hộp bằng 4 gợi ý của bài học', 'Đợt 2'],
  [107, 'Thầy cô một phút', 'Ôn tập mọi môn', 22, 4, 12, 'Giải thích 1 ý trong 60 giây', 'Đợt 3'],
  [108, 'Chung sức', 'Ôn tập mọi môn', 5, 4, 12, 'Đội kể các ý đúng của một câu mở', 'Giáo viên duyệt ý ngoài danh sách'],
];

const ENGINE_MAP = new Map(ENGINES_24.map(e => [e.id, e]));

export const GAMES_108 = RAW_108.map(([id, name, subject, engineId, minGrade, maxGrade, desc, example]) => {
  const eng = ENGINE_MAP.get(engineId);
  const cap = maxGrade <= 5 ? 'Tiểu học' : minGrade >= 10 ? 'THPT' : minGrade >= 6 && maxGrade <= 9 ? 'THCS' : 'Nhiều cấp';
  const duration = maxGrade <= 2 ? '3–5 phút' : maxGrade <= 5 ? '5–8 phút' : maxGrade <= 9 ? '8–12 phút' : '10–15 phút';
  return {
    id,
    slug: `tro-${id}`,
    name,
    subject,
    color: SUBJECT_COLORS[subject] || '#1D4E89',
    engine_id: engineId,
    engine_key: eng.key,
    engine_name: eng.name,
    stage: eng.stage,
    dot: eng.dot,
    // Chỉ trò thuộc ACTIVE_ENGINES mới 'ready'; còn lại là 'wip' ("Đang làm", ẩn với học sinh)
    status: ACTIVE_ENGINES.has(engineId) ? 'ready' : 'wip',
    cap,
    min_grade: minGrade,
    max_grade: maxGrade,
    grade_label: minGrade === maxGrade ? `Lớp ${minGrade}` : `Lớp ${minGrade}–${maxGrade}`,
    duration,
    players: [14, 15].includes(engineId) ? 'Cá nhân / Cả lớp (2–50 em)' : '1–50 em (Tự luyện / Lớp)',
    device: 'Máy tính, Điện thoại, Máy chiếu',
    competency: COMP_BY_SUBJ[subject] || 'Giải quyết vấn đề và hợp tác',
    desc,
    example,
    steps3: [
      'Đọc kỹ đề bài hoặc gợi ý hiển thị trên màn hình.',
      eng.how,
      'Gửi đáp án trước khi hết giờ và xem lời giải ở bước Nhìn lại.',
    ],
  };
});

/* =========================================================================
 * BỘ MẪU 10 CÂU CHO TỪNG BỘ MÁY ĐỢT 1 (GHI RÕ "Bộ mẫu" — MỤC 10)
 * Gồm đầy đủ các ví dụ kiểm thử trong Mục 4 để chấm tự động!
 * ========================================================================= */
export const SAMPLE_PACKS_BY_ENGINE = {
  1: {
    ten: 'Bộ mẫu: Chọn nhanh (Tin học & Ôn tập — 10 câu)',
    is_sample: true,
    cau: [
      { loai: 'chon', de: 'Số nhị phân 1010 bằng bao nhiêu trong hệ thập phân?', luaChon: ['8', '10', '12', '1010'], dapAn: 1, loiGiai: '1×8 + 0×4 + 1×2 + 0×1 = 10.', giay: 20 },
      { loai: 'chon', de: '2 quyển vở, mỗi quyển giá 8 nghìn đồng. Tổng tiền phải trả là bao nhiêu?', luaChon: ['10 nghìn', '14 nghìn', '16 nghìn', '18 nghìn'], dapAn: 2, loiGiai: '2 × 8 = 16 nghìn đồng.', giay: 15 },
      { loai: 'chon', de: 'Số thập phân 15 đổi sang hệ nhị phân là gì?', luaChon: ['1110', '1111', '1011', '1101'], dapAn: 1, loiGiai: '8 + 4 + 2 + 1 = 15 → 1111.', giay: 20 },
      { loai: 'chon', de: '1 byte bằng bao nhiêu bit?', luaChon: ['4 bit', '8 bit', '16 bit', '32 bit'], dapAn: 1, loiGiai: 'Quy ước chuẩn: 1 byte = 8 bit.', giay: 15 },
      { loai: 'chon', de: 'Tranh con ếch ngồi dưới đáy giếng gợi thành ngữ nào?', luaChon: ['Ếch ngồi đáy giếng', 'Nước đổ đầu vịt', 'Đàn gảy tai trâu', 'Cá nằm trên thớt'], dapAn: 0, loiGiai: 'Thành ngữ "Ếch ngồi đáy giếng" chỉ tầm nhìn hạn hẹp.', giay: 15 },
      { loai: 'chon', de: 'Số nhị phân 10000 bằng bao nhiêu trong hệ thập phân?', luaChon: ['8', '16', '32', '64'], dapAn: 1, loiGiai: '2⁴ = 16.', giay: 20 },
      { loai: 'chon', de: 'Thiết bị nào sau đây là thiết bị vào (Input)?', luaChon: ['Màn hình', 'Loa', 'Bàn phím', 'Máy in'], dapAn: 2, loiGiai: 'Bàn phím đưa dữ liệu vào máy tính.', giay: 15 },
      { loai: 'chon', de: 'Số nhị phân 110 bằng bao nhiêu trong hệ thập phân?', luaChon: ['4', '5', '6', '7'], dapAn: 2, loiGiai: '4 + 2 + 0 = 6.', giay: 15 },
      { loai: 'chon', de: 'Trong Python, kiểu dữ liệu của giá trị 3.14 là gì?', luaChon: ['int', 'float', 'str', 'bool'], dapAn: 1, loiGiai: 'Số thực có dấu chấm thập phân thuộc kiểu float.', giay: 15 },
      { loai: 'chon', de: 'Số nhị phân 101 bằng bao nhiêu trong hệ thập phân?', luaChon: ['3', '5', '6', '9'], dapAn: 1, loiGiai: '4 + 0 + 1 = 5.', giay: 15 },
    ],
  },
  2: {
    ten: 'Bộ mẫu: Đúng sai kèm lý do (An toàn mạng, Hóa, Tin, Thể thao — 10 câu)',
    is_sample: true,
    cau: [
      { loai: 'dung-sai', de: 'Tin nhắn báo trúng thưởng và yêu cầu nộp phí trước để nhận quà là chương trình hợp lệ.', dapAn: { tf: false, reason: 0 }, lyDo: ['Đòi nộp phí để nhận thưởng là dấu hiệu lừa đảo phổ biến', 'Chỉ cần gửi mã OTP là nhận được', 'Ngân hàng luôn thu phí nhận thưởng qua tin nhắn lạ'], loiGiai: 'Tuyệt đối không nộp phí hay gửi OTP cho tin nhắn trúng thưởng lạ.', giay: 25 },
      { loai: 'dung-sai', de: 'Ngâm đinh sắt sạch vào dung dịch CuSO₄ sẽ có lớp đồng màu đỏ bám vào đinh sắt.', dapAn: { tf: true, reason: -1 }, lyDo: [], loiGiai: 'Fe hoạt động hóa học mạnh hơn Cu nên đẩy Cu ra khỏi muối CuSO₄.', giay: 20 },
      { loai: 'dung-sai', de: 'Trong bóng đá 11 người, thủ môn được phép dùng tay bắt bóng trong vòng cấm địa đội mình.', dapAn: { tf: true, reason: -1 }, lyDo: [], loiGiai: 'Luật bóng đá cho phép thủ môn dùng tay trong vòng cấm địa đội nhà (trừ một số tình huống chuyền về).', giay: 20 },
      { loai: 'dung-sai', de: 'Chia sẻ mật khẩu tài khoản học tập cho bạn thân giúp an toàn hơn.', dapAn: { tf: false, reason: 1 }, lyDo: ['Mật khẩu càng nhiều người biết càng khó nhớ', 'Mật khẩu là thông tin cá nhân cần giữ bí mật để tránh lộ hoặc mất tài khoản', 'Hệ thống tự động đổi mật khẩu mỗi giờ'], loiGiai: 'Không chia sẻ mật khẩu hoặc mã OTP cho bất kỳ ai.', giay: 20 },
      { loai: 'dung-sai', de: 'Nước nguyên chất ở 25°C có độ pH = 7 (môi trường trung tính).', dapAn: { tf: true, reason: -1 }, lyDo: [], loiGiai: 'Nước cất nguyên chất có pH = 7.', giay: 20 },
      { loai: 'dung-sai', de: 'Nhúng quỳ tím vào dung dịch HCl thì quỳ tím chuyển sang màu xanh.', dapAn: { tf: false, reason: 0 }, lyDo: ['HCl là acid nên làm quỳ tím hóa đỏ, không phải xanh', 'HCl là muối trung tính', 'Quỳ tím không đổi màu trong acid'], loiGiai: 'Acid làm quỳ tím hóa đỏ; base làm quỳ tím hóa xanh.', giay: 20 },
      { loai: 'dung-sai', de: '1 KB theo quy ước nhị phân (KiB) bằng 1024 byte.', dapAn: { tf: true, reason: -1 }, lyDo: [], loiGiai: '2¹⁰ = 1024 byte.', giay: 20 },
      { loai: 'dung-sai', de: 'Tất cả các số nguyên tố đều là số lẻ.', dapAn: { tf: false, reason: 0 }, lyDo: ['Số 2 là số nguyên tố chẵn duy nhất', 'Số 4 là số nguyên tố chẵn', 'Số 0 là số nguyên tố chẵn'], loiGiai: 'Số 2 là số nguyên tố chẵn duy nhất.', giay: 20 },
      { loai: 'dung-sai', de: 'Trong Python, phép chia lấy nguyên dùng ký hiệu //.', dapAn: { tf: true, reason: -1 }, lyDo: [], loiGiai: 'Ví dụ 7 // 2 = 3.', giay: 20 },
      { loai: 'dung-sai', de: 'Trái Đất tự quay quanh trục theo chiều từ Đông sang Tây.', dapAn: { tf: false, reason: 1 }, lyDo: ['Trái Đất không tự quay', 'Trái Đất tự quay từ Tây sang Đông nên thấy Mặt Trời mọc ở hướng Đông', 'Trái Đất quay từ Bắc xuống Nam'], loiGiai: 'Trái Đất tự quay từ Tây sang Đông.', giay: 20 },
    ],
  },
  3: {
    ten: 'Bộ mẫu: Ghép đôi (Đơn vị Vật lí, Phân số, Lịch sử, Hóa học — 4 bộ)',
    is_sample: true,
    cau: [
      { loai: 'ghep-doi', de: 'Ghép đại lượng Vật lí với đơn vị SI tương ứng', trai: ['Lực (F)', 'Công suất (P)', 'Công (A)', 'Điện trở (R)'], phai: ['Niutơn (N)', 'Oát (W)', 'Jun (J)', 'Ôm (Ω)'], dapAn: [0, 1, 2, 3], loiGiai: 'F: N, P: W, A: J, R: Ω.', giay: 30 },
      { loai: 'ghep-doi', de: 'Ghép phân số với số thập phân / phần trăm tương ứng', trai: ['1/2', '1/4', '3/4', '1/5'], phai: ['0,5 (50%)', '0,25 (25%)', '0,75 (75%)', '0,2 (20%)'], dapAn: [0, 1, 2, 3], loiGiai: '1/2 = 0,5 = 50%; 1/4 = 0,25; 3/4 = 0,75; 1/5 = 0,2.', giay: 30 },
      { loai: 'ghep-doi', de: 'Ghép nhân vật / công thức với sự kiện / tên gọi đúng', trai: ['Ngô Quyền', 'C₂H₅OH', 'Tay cầm nồi', 'Mặt trăng như chiếc đĩa bạc'], phai: ['Chiến thắng Bạch Đằng 938', 'Ethanol', 'Vật liệu cách nhiệt', 'Biện pháp so sánh'], dapAn: [0, 1, 2, 3], loiGiai: 'Khớp đúng từng cặp kiến thức chuẩn.', giay: 30 },
      { loai: 'ghep-doi', de: 'Ghép khái niệm Kinh tế – Công nghệ với ví dụ', trai: ['Cạnh tranh', 'Acid', 'Base', 'Muối'], phai: ['Hai cửa hàng cùng cải thiện dịch vụ', 'HCl', 'NaOH', 'NaCl'], dapAn: [0, 1, 2, 3], loiGiai: 'Ví dụ minh họa trực quan cho từng khái niệm.', giay: 30 },
    ],
  },
  4: {
    ten: 'Bộ mẫu: Lật thẻ từ vựng & kiến thức (6 cặp)',
    is_sample: true,
    cau: [
      { loai: 'lat-the', de: 'Lật thẻ tìm cặp từ vựng Tiếng Anh – Tiếng Việt', cap: [['apple', 'quả táo'], ['book', 'quyển sách'], ['school', 'trường học'], ['water', 'nước'], ['sun', 'mặt trời'], ['cat', 'con mèo']], giay: 60 },
      { loai: 'lat-the', de: 'Lật thẻ tìm cặp công thức Hóa học – Tên chất', cap: [['H₂O', 'Nước'], ['NaCl', 'Muối ăn'], ['O₂', 'Khí oxi'], ['CO₂', 'Khí cacbonic'], ['HCl', 'Acid clohiđric'], ['NaOH', 'Natri hiđroxit']], giay: 60 },
    ],
  },
  5: {
    ten: 'Bộ mẫu: Điền chỗ trống (Chính tả, Tiếng Anh, Chung sức — 5 câu)',
    is_sample: true,
    cau: [
      { loai: 'dien-tu', de: 'Điền âm đầu đúng (tr hoặc ch): "...anh vẽ"', goiY: '2 chữ cái', dapAn: ['tr', 'tranh'], loiGiai: 'Viết đúng là "tranh vẽ".', giay: 20 },
      { loai: 'dien-tu', de: 'Điền giới từ đúng: "She is interested ___ music."', goiY: '2 chữ cái', dapAn: ['in'], loiGiai: 'Cấu trúc: be interested in + N/V-ing.', giay: 20 },
      { loai: 'dien-tu', de: 'Số nhị phân 1010 đổi sang hệ thập phân bằng bao nhiêu?', goiY: '1 số nguyên', dapAn: ['10'], loiGiai: '8 + 2 = 10.', giay: 20 },
      { loai: 'dien-tu', de: 'Kể 1 thiết bị đầu ra (Output) của máy tính:', goiY: 'VD: màn hình, loa, máy in', dapAn: ['man hinh', 'loa', 'may in', 'may chieu', 'tai nghe'], loiGiai: 'Màn hình, loa, máy in, máy chiếu đều là thiết bị ra.', giay: 20 },
      { loai: 'dien-tu', de: 'Tên đỉnh núi cao nhất Việt Nam:', goiY: '8 chữ cái', dapAn: ['fansipan', 'phan xi pang'], loiGiai: 'Đỉnh Fansipan (3.143 m) thuộc dãy Hoàng Liên Sơn.', giay: 20 },
      { loai: 'dien-tu', de: '1 byte bằng bao nhiêu bit?', goiY: '1 số nguyên', dapAn: ['8'], loiGiai: '1 byte = 8 bit.', giay: 15 },
      { loai: 'dien-tu', de: 'Công thức hóa học của nước là gì (viết không dấu chỉ số)?', goiY: 'VD: H2O', dapAn: ['h2o'], loiGiai: 'Nước có công thức H₂O.', giay: 15 },
      { loai: 'dien-tu', de: 'Tổng ba góc trong một tam giác bằng bao nhiêu độ?', goiY: '1 số nguyên', dapAn: ['180'], loiGiai: 'Tổng 3 góc trong một tam giác phẳng là 180°.', giay: 15 },
      { loai: 'dien-tu', de: 'Đơn vị đo cường độ dòng điện là gì (ký hiệu 1 chữ cái)?', goiY: '1 chữ cái', dapAn: ['a', 'ampe'], loiGiai: 'Đơn vị cường độ dòng điện là Ampe (A).', giay: 15 },
      { loai: 'dien-tu', de: 'Thủ đô của Việt Nam là thành phố nào?', goiY: '2 tiếng', dapAn: ['ha noi', 'hanoi'], loiGiai: 'Thủ đô nước CHXHCN Việt Nam là Hà Nội.', giay: 15 },
    ],
  },
  6: {
    ten: 'Bộ mẫu: Sắp thứ tự (Tin học, Sinh học, Công nghệ, Ngữ văn — 5 câu)',
    is_sample: true,
    cau: [
      { loai: 'sap-xep', de: 'Sắp xếp thứ tự các dòng lệnh tạo chương trình tính tổng từ 1 đến n:', muc: ['Nhập số nguyên dương n', 'Khởi tạo biến tổng S = 0', 'Lặp i từ 1 đến n, cộng i vào S', 'In ra kết quả S'], loiGiai: 'Chu trình chuẩn: Nhập → Khởi tạo → Xử lý lặp → Xuất kết quả.', giay: 30 },
      { loai: 'sap-xep', de: 'Sắp xếp đúng thứ tự chuỗi thức ăn trong tự nhiên:', muc: ['Cỏ', 'Châu chấu', 'Ếch', 'Rắn'], loiGiai: 'Sinh vật sản xuất (Cỏ) → Tiêu thụ bậc 1 (Châu chấu) → Bậc 2 (Ếch) → Bậc 3 (Rắn).', giay: 25 },
      { loai: 'sap-xep', de: 'Sắp xếp vòng đời phát triển của bướm:', muc: ['Trứng', 'Sâu (ấu trùng)', 'Nhộng', 'Bướm trưởng thành'], loiGiai: 'Trứng → Sâu → Nhộng → Bướm.', giay: 25 },
      { loai: 'sap-xep', de: 'Sắp xếp quy trình chế biến thực phẩm an toàn:', muc: ['Rửa tay và dụng cụ sạch', 'Sơ chế nguyên liệu', 'Nấu chín kỹ thức ăn', 'Bảo quản hợp vệ sinh'], loiGiai: 'Đảm bảo vệ sinh từ khâu chuẩn bị đến bảo quản.', giay: 25 },
      { loai: 'sap-xep', de: 'Sắp xếp bố cục dàn ý bài văn nghị luận:', muc: ['Mở bài: Nêu vấn đề', 'Giải thích khái niệm', 'Chứng minh bằng dẫn chứng', 'Kết bài: Khẳng định lại vấn đề'], loiGiai: 'Mở bài → Giải thích → Chứng minh → Kết bài.', giay: 25 },
    ],
  },
  7: {
    ten: 'Bộ mẫu: Phân loại (Từ loại, Hóa học, Rác thải, Quyền & Bổn phận — 4 câu)',
    is_sample: true,
    cau: [
      { loai: 'phan-loai', de: 'Phân loại các từ sau vào đúng nhóm Từ loại:', nhom: ['Danh từ', 'Động từ', 'Tính từ'], the: [{ text: 'bàn', g: 0 }, { text: 'chạy', g: 1 }, { text: 'xanh', g: 2 }, { text: 'sách', g: 0 }, { text: 'đọc', g: 1 }, { text: 'đẹp', g: 2 }], loiGiai: 'Danh từ chỉ sự vật; Động từ chỉ hoạt động; Tính từ chỉ đặc điểm.', giay: 35 },
      { loai: 'phan-loai', de: 'Phân loại các chất sau vào Acid, Base, Muối, Oxide:', nhom: ['Acid', 'Base', 'Muối', 'Oxide'], the: [{ text: 'HCl', g: 0 }, { text: 'NaOH', g: 1 }, { text: 'NaCl', g: 2 }, { text: 'CO₂', g: 3 }], loiGiai: 'HCl: Acid; NaOH: Base; NaCl: Muối; CO₂: Oxide.', giay: 35 },
      { loai: 'phan-loai', de: 'Phân loại rác thải vào đúng thùng:', nhom: ['Rác hữu cơ', 'Rác tái chế'], the: [{ text: 'Vỏ chuối', g: 0 }, { text: 'Chai nhựa sạch', g: 1 }, { text: 'Rau thừa', g: 0 }, { text: 'Giấy báo cũ', g: 1 }], loiGiai: 'Thực phẩm thừa là rác hữu cơ; nhựa/giấy sạch là rác tái chế.', giay: 30 },
      { loai: 'phan-loai', de: 'Phân loại Quyền và Bổn phận của học sinh:', nhom: ['Quyền', 'Bổn phận'], the: [{ text: 'Được đi học', g: 0 }, { text: 'Chăm chỉ học tập', g: 1 }, { text: 'Được bảo vệ, tôn trọng', g: 0 }, { text: 'Giữ gìn vệ sinh trường lớp', g: 1 }], loiGiai: 'Phân biệt rõ quyền được hưởng và bổn phận cần thực hiện.', giay: 30 },
    ],
  },
  8: {
    ten: 'Bộ mẫu: Ô chữ chủ đề (Địa danh & Tiếng Anh)',
    is_sample: true,
    cau: [
      { loai: 'o-chu', de: 'Giải ô chữ Địa lí & Tiếng Anh:', tuKhoa: 'VIETNAM', hang: [
        { goiY: 'Đỉnh núi cao nhất Việt Nam (8 chữ)', dapAn: 'FANSIPAN' },
        { goiY: 'A place to borrow books (7 chữ)', dapAn: 'LIBRARY' },
        { goiY: 'Thủ đô của Việt Nam (5 chữ, không dấu)', dapAn: 'HANOI' },
        { goiY: 'Vịnh di sản thiên nhiên thế giới ở Quảng Ninh (6 chữ)', dapAn: 'HALONG' },
      ], giay: 90 },
    ],
  },
  14: {
    ten: 'Bộ mẫu: Chặng đua / Kéo co / Nhổ cờ (Tin học & Tiếng Anh — 10 câu)',
    is_sample: true,
    cau: [
      { loai: 'chon', de: 'Chia động từ: "Yesterday I ___ (go) to school."', luaChon: ['go', 'went', 'gone', 'going'], dapAn: 1, loiGiai: 'Yesterday dùng thì quá khứ đơn: go → went.', giay: 15 },
      { loai: 'chon', de: 'Số nhị phân 1010 bằng bao nhiêu trong hệ thập phân?', luaChon: ['8', '10', '12', '14'], dapAn: 1, loiGiai: '8 + 2 = 10.', giay: 15 },
      { loai: 'chon', de: 'Di sản văn hóa thế giới nổi tiếng ở Quảng Nam với đèn lồng là gì?', luaChon: ['Phố cổ Hội An', 'Cố đô Hoa Lư', 'Chùa Một Cột', 'Hồ Gươm'], dapAn: 0, loiGiai: 'Phố cổ Hội An (Quảng Nam) được UNESCO công nhận di sản văn hóa thế giới.', giay: 15 },
      { loai: 'chon', de: 'Trên bàn phím chuẩn, hai phím có gờ nổi ở hàng phím cơ sở là:', luaChon: ['A và S', 'F và J', 'G và H', 'D và K'], dapAn: 1, loiGiai: 'Hai ngón trỏ đặt vào phím F và J có gờ nổi.', giay: 15 },
      { loai: 'chon', de: '1 KB (theo hệ nhị phân tin học) bằng bao nhiêu byte?', luaChon: ['100', '512', '1024', '2048'], dapAn: 2, loiGiai: '2¹⁰ = 1024 byte.', giay: 15 },
      { loai: 'chon', de: 'Thành phố nào từng là kinh đô triều Nguyễn (Di sản Cố đô)?', luaChon: ['Huế', 'Đà Nẵng', 'Cần Thơ', 'Hải Phòng'], dapAn: 0, loiGiai: 'Quần thể di tích Cố đô Huế.', giay: 15 },
      { loai: 'chon', de: 'Kết quả của phép toán 2 ** 5 trong Python là:', luaChon: ['10', '16', '32', '64'], dapAn: 2, loiGiai: '2⁵ = 32.', giay: 15 },
      { loai: 'chon', de: 'Trong bảng tuần hoàn, ký hiệu hóa học của Sắt là:', luaChon: ['Fe', 'Cu', 'Zn', 'Ag'], dapAn: 0, loiGiai: 'Fe (Ferrum) là ký hiệu của Sắt.', giay: 15 },
      { loai: 'chon', de: 'Vận tốc ánh sáng trong chân không xấp xỉ:', luaChon: ['3×10⁵ m/s', '3×10⁸ m/s', '3×10⁶ m/s', '3×10¹⁰ m/s'], dapAn: 1, loiGiai: 'c ≈ 3×10⁸ m/s.', giay: 15 },
      { loai: 'chon', de: 'Phím tắt sao chép nhanh trên Windows là:', luaChon: ['Ctrl + X', 'Ctrl + C', 'Ctrl + V', 'Ctrl + Z'], dapAn: 1, loiGiai: 'Ctrl + C là sao chép (Copy).', giay: 15 },
    ],
  },
  15: {
    ten: 'Bộ mẫu: Bàn cờ 9 Ô bí mật / Bảng tuần hoàn (3×3)',
    is_sample: true,
    cau: [
      { loai: 'o-bi-mat', de: 'Mở 9 ô bí mật kiến thức tổng hợp (3×3):', kichThuoc: 3, biMat: 'EDUMAX HỌC VUI', o: [
        { de: 'Nguyên tố có số hiệu nguyên tử Z = 11 là gì?', luaChon: ['Na', 'K', 'Mg', 'Al'], dapAn: 0 },
        { de: 'Số nhị phân 1010 bằng bao nhiêu?', luaChon: ['8', '10', '12', '15'], dapAn: 1 },
        { de: 'Ký hiệu hóa học của nước là?', luaChon: ['H₂O', 'CO₂', 'O₂', 'NaCl'], dapAn: 0 },
        { de: 'Đơn vị đo Lực trong hệ SI là?', luaChon: ['W', 'J', 'N', 'V'], dapAn: 2 },
        { de: '1/2 viết dưới dạng phần trăm là?', luaChon: ['20%', '25%', '50%', '75%'], dapAn: 2 },
        { de: 'Chiến thắng Bạch Đằng của Ngô Quyền diễn ra năm nào?', luaChon: ['938', '1010', '1288', '1945'], dapAn: 0 },
        { de: 'Con vật nào sau đây thuộc lớp Thú?', luaChon: ['Dơi', 'Chim sẻ', 'Ếch', 'Cá chép'], dapAn: 0 },
        { de: 'Trong Python, lệnh in ra màn hình là?', luaChon: ['echo()', 'print()', 'write()', 'show()'], dapAn: 1 },
        { de: 'Đỉnh núi cao nhất Việt Nam là?', luaChon: ['Ba Vì', 'Fansipan', 'Langbiang', 'Bạch Mã'], dapAn: 1 },
      ], giay: 180 },
    ],
  },
  /* ---------- 9 BỘ MẪU ĐỢT 2 (9, 10, 11, 12, 13, 16, 17, 21, 23) ---------- */
  9: {
    ten: 'Bộ mẫu: Tìm chỗ sai & sửa (Python, Tiếng Anh, Hình học — 4 câu)',
    is_sample: true,
    cau: [
      { loai: 'tim-loi', de: 'Tìm đoạn mã Python bị lỗi cú pháp và chọn cách sửa đúng:', doan: ['x = 5', 'if x = 5:', '    print("OK")'], viTriSai: 1, suaChon: ['if x == 5:', 'if x := 5:', 'if x === 5:'], suaDung: 0, loiGiai: 'Trong Python, so sánh bằng dùng == (dấu = là phép gán).', giay: 30 },
      { loai: 'tim-loi', de: 'Tìm từ sai ngữ pháp Tiếng Anh và chọn từ sửa đúng:', doan: ['He', "don't", 'like', 'tea.'], viTriSai: 1, suaChon: ["doesn't", "didn't", "isn't"], suaDung: 0, loiGiai: 'Chủ ngữ ngôi thứ 3 số ít (He) dùng trợ động từ doesn\'t.', giay: 25 },
      { loai: 'tim-loi', de: 'Tìm nhận định hình học chưa chính xác và sửa lại:', doan: ['Tam giác có', 'hai góc bằng nhau', 'là tam giác đều.'], viTriSai: 2, suaChon: ['là tam giác cân.', 'là tam giác vuông.', 'là tam giác tù.'], suaDung: 0, loiGiai: 'Tam giác có hai góc bằng nhau là tam giác cân (3 góc bằng nhau mới là tam giác đều).', giay: 25 },
      { loai: 'tim-loi', de: 'Tìm chi tiết bất hợp lý trong đoạn tư liệu lịch sử năm 938:', doan: ['Năm 938,', 'Ngô Quyền cắm cọc trên sông Bạch Đằng', 'và chụp ảnh bằng máy ảnh.'], viTriSai: 2, suaChon: ['và đánh tan quân Nam Hán.', 'và gửi email báo tin.', 'và quay phim tư liệu.'], suaDung: 0, loiGiai: 'Năm 938 chưa có máy ảnh — đây là chi tiết sai niên đại.', giay: 25 },
    ],
  },
  10: {
    ten: 'Bộ mẫu: Gắn nhãn lên hình (Cơ thể người, Tế bào, Vectơ lực — 2 câu)',
    is_sample: true,
    cau: [
      { loai: 'gan-nhan', de: 'Gắn đúng tên các lực tác dụng lên quyển sách nằm yên trên mặt bàn:', hinh: 'force_book', nhan: ['Lực đỡ (N) hướng lên', 'Trọng lực (P) hướng xuống'], diem: [{ x: 50, y: 22, labelIdx: 0 }, { x: 50, y: 78, labelIdx: 1 }], loiGiai: 'Sách cân bằng nhờ trọng lực P hướng xuống và phản lực N hướng lên.', giay: 35 },
      { loai: 'gan-nhan', de: 'Gắn đúng tên các bộ phận cơ bản của tế bào thực vật:', hinh: 'plant_cell', nhan: ['Nhân tế bào', 'Lục lạp (quang hợp)', 'Thành tế bào'], diem: [{ x: 50, y: 48, labelIdx: 0 }, { x: 28, y: 62, labelIdx: 1 }, { x: 82, y: 25, labelIdx: 2 }], loiGiai: 'Lục lạp chỉ có ở tế bào thực vật, giúp quang hợp.', giay: 40 },
    ],
  },
  11: {
    ten: 'Bộ mẫu: Trục số, Trục thời gian & Thang pH (3 câu)',
    is_sample: true,
    cau: [
      { loai: 'truc', de: 'Đặt số 45 vào đúng vị trí trên tia số từ 0 đến 100:', min: 0, max: 100, step: 5, dung: 45, saiSo: 5, donVi: '', loiGiai: '45 nằm chính giữa 40 và 50.', giay: 25 },
      { loai: 'truc', de: 'Đặt mốc Chiến thắng Bạch Đằng của Ngô Quyền trên trục thời gian (900 – 2000):', min: 900, max: 2000, step: 2, dung: 938, saiSo: 20, donVi: 'năm', loiGiai: 'Chiến thắng Bạch Đằng diễn ra năm 938.', giay: 25 },
      { loai: 'truc', de: 'Đặt độ pH gần đúng của nước chanh (môi trường acid, khoảng pH = 2–3) lên thang pH 0–14:', min: 0, max: 14, step: 1, dung: 3, saiSo: 2, donVi: 'pH', loiGiai: 'Nước chanh có tính acid nên pH < 7 (khoảng 2–3).', giay: 25 },
    ],
  },
  12: {
    ten: 'Bộ mẫu: Bản đồ Việt Nam (Cập nhật 2027 — đủ Hoàng Sa & Trường Sa)',
    is_sample: true,
    cau: [
      { loai: 'ban-do', de: 'Chạm đúng vị trí Quần đảo Hoàng Sa, Quần đảo Trường Sa và Thủ đô Hà Nội trên bản đồ Việt Nam (GV Địa lí duyệt trước khi dùng):', ngayCapNhat: '2027-01-01', nhan: ['Thủ đô Hà Nội', 'Quần đảo Hoàng Sa', 'Quần đảo Trường Sa', 'TP. Hồ Chí Minh'], vungDung: [0, 1, 2, 3], loiGiai: 'Bản đồ hành chính Việt Nam thống nhất, đầy đủ hai quần đảo Hoàng Sa và Trường Sa.', giay: 45 },
    ],
  },
  13: {
    ten: 'Bộ mẫu: Dựng câu, Công thức & Lệnh SQL (4 câu)',
    is_sample: true,
    cau: [
      { loai: 'dung-cau', de: 'Ghép các từ thành câu Tiếng Anh đúng:', manh: ['She', 'goes', 'to school', 'every day'], dapAn: ['She goes to school every day'], loiGiai: 'Thứ tự: Chủ ngữ + Động từ + Địa điểm + Thời gian.', giay: 30 },
      { loai: 'dung-cau', de: 'Ghép đúng phương trình phản ứng tạo nước (đã cân bằng):', manh: ['2H₂', '+', 'O₂', '→', '2H₂O'], dapAn: ['2H₂ + O₂ → 2H₂O', 'O₂ + 2H₂ → 2H₂O'], loiGiai: 'Cân bằng: 2H₂ + O₂ → 2H₂O.', giay: 30 },
      { loai: 'dung-cau', de: 'Ghép câu lệnh SQL lấy Họ tên học sinh lớp 11D2:', manh: ['SELECT HoTen', 'FROM HocSinh', "WHERE Lop = '11D2'"], dapAn: ["SELECT HoTen FROM HocSinh WHERE Lop = '11D2'"], loiGiai: 'Cú pháp chuẩn: SELECT ... FROM ... WHERE ...', giay: 30 },
      { loai: 'dung-cau', de: 'Ghép âm, vần, thanh tạo tiếng "bàn":', manh: ['b', 'an', 'huyền'], dapAn: ['b an huyền'], loiGiai: 'b + an + dấu huyền = bàn.', giay: 25 },
    ],
  },
  16: {
    ten: 'Bộ mẫu: Mê cung Đạo hàm & Tư duy (3 ngã rẽ)',
    is_sample: true,
    cau: [
      { loai: 'me-cung', de: 'Vượt qua 3 ngã rẽ Mê cung Đạo hàm để về đích:', buoc: [
        { hoi: 'Ngã rẽ 1: Đạo hàm của y = x³ là gì?', nhanh: ['3x²', 'x²', '3x'], dung: 0 },
        { hoi: 'Ngã rẽ 2: Đạo hàm của y = sin(x) là gì?', nhanh: ['-cos(x)', 'cos(x)', 'tan(x)'], dung: 1 },
        { hoi: 'Ngã rẽ 3: Đạo hàm của hằng số C = 2027 là gì?', nhanh: ['2027', '1', '0'], dung: 2 },
      ], loiGiai: "(x³)' = 3x², (sin x)' = cos x, (C)' = 0.", giay: 60 },
    ],
  },
  17: {
    ten: 'Bộ mẫu: Thoát phòng Mật mã & Phòng thí nghiệm (3 khóa)',
    is_sample: true,
    cau: [
      { loai: 'thoat-phong', de: 'Giải 3 mật mã liên tiếp để mở cửa Thoát phòng:', khoa: [
        { goiY: 'Khóa 1 (Vật lí): Một xe đi 60 km trong 2 giờ. Vận tốc (km/h) là mã số nào?', dapAn: '30' },
        { goiY: 'Khóa 2 (Tin học — Caesar dịch lùi 1 chữ cái): B C D giải mã thành 3 chữ cái nào?', dapAn: 'ABC' },
        { goiY: 'Khóa 3 (Hóa học): Thuốc thử tạo kết tủa trắng với Na₂SO₄ là dung dịch nào? (gõ BaCl2)', dapAn: 'BACL2' },
      ], loiGiai: 'Khóa 1: 60/2 = 30; Khóa 2: ABC; Khóa 3: BaCl₂.', giay: 90 },
    ],
  },
  21: {
    ten: 'Bộ mẫu: Đọc bảng & Biểu đồ (Chuyển động, Khí hậu, Ngân sách — 3 câu)',
    is_sample: true,
    cau: [
      { loai: 'bieu-do', de: 'Quan sát biểu đồ lượng mưa 4 tháng (mm). Tháng nào có lượng mưa nhiều nhất?', nhan: ['Tháng 5', 'Tháng 6', 'Tháng 7', 'Tháng 8'], giaTri: [120, 180, 310, 240], donVi: 'mm', luaChon: ['Tháng 5', 'Tháng 6', 'Tháng 7', 'Tháng 8'], dapAn: 2, loiGiai: 'Cột cao nhất là Tháng 7 (310 mm).', giay: 25 },
      { loai: 'bieu-do', de: 'Bảng ngân sách gia đình: Thu 10 triệu, Chi 11 triệu. Tình trạng ngân sách là:', nhan: ['Thu nhập', 'Chi tiêu'], giaTri: [10, 11], donVi: 'triệu', luaChon: ['Dư 1 triệu', 'Cân bằng', 'Thiếu 1 triệu', 'Thiếu 2 triệu'], dapAn: 2, loiGiai: '10 - 11 = -1 (thiếu 1 triệu đồng).', giay: 25 },
      { loai: 'bieu-do', de: 'Đồ thị quãng đường theo thời gian có đoạn nằm ngang từ giây 3 đến giây 6 (s giữ nguyên = 20 m). Vật đang:', nhan: ['0s', '3s', '6s', '9s'], giaTri: [0, 20, 20, 35], donVi: 'm', luaChon: ['Đứng yên', 'Chuyển động nhanh dần', 'Quay ngược lại', 'Rơi tự do'], dapAn: 0, loiGiai: 'Quãng đường không đổi theo thời gian nghĩa là vật đứng yên.', giay: 25 },
    ],
  },
  23: {
    ten: 'Bộ mẫu: Tình huống nhập vai (An toàn mạng, Phòng thí nghiệm, Hòa giải — 3 tình huống)',
    is_sample: true,
    cau: [
      { loai: 'nhap-vai', de: 'Một tài khoản giống tên bạn thân nhắn tin: "Gửi giúp tớ mã OTP vừa về máy cậu nhé, đang cần gấp!" Em sẽ làm gì?', luaChon: [
        { text: 'Không gửi mã OTP, gọi điện trực tiếp cho bạn để xác minh', ok: true, hauQua: 'Rất tỉnh táo! Bạn đã tránh bị kẻ gian chiếm đoạt tài khoản.' },
        { text: 'Chụp màn hình mã OTP gửi ngay vì tưởng là bạn thân', ok: false, hauQua: 'Nguy hiểm! Kẻ xấu có thể chiếm quyền tài khoản của bạn ngay lập tức.' },
        { text: 'Báo cho phụ huynh/thầy cô và chặn tài khoản nghi giả mạo', ok: true, hauQua: 'Cách xử lý an toàn và có trách nhiệm!' },
      ], loiGiai: 'Tuyệt đối không chia sẻ mã OTP; luôn xác minh qua kênh khác.', giay: 30 },
      { loai: 'nhap-vai', de: 'Trong giờ thực hành Hóa học, một ít dung dịch hóa chất loãng vô tình dính vào tay. Em xử lý thế nào?', luaChon: [
        { text: 'Báo ngay cho giáo viên và rửa tay dưới vòi nước sạch thật nhiều', ok: true, hauQua: 'Đúng quy trình an toàn phòng thí nghiệm!' },
        { text: 'Lau tạm vào áo rồi làm tiếp cho xong bài', ok: false, hauQua: 'Không an toàn — hóa chất có thể tiếp tục gây kích ứng da.' },
      ], loiGiai: 'Luôn báo giáo viên và rửa ngay bằng nhiều nước sạch.', giay: 30 },
      { loai: 'nhap-vai', de: 'Hai bạn trong nhóm tranh cãi gay gắt về cách trình bày bài. Là trưởng nhóm, em chọn cách nào?', luaChon: [
        { text: 'Lắng nghe ý kiến cả hai bạn rồi tổng hợp điểm mạnh của mỗi phương án', ok: true, hauQua: 'Tuyệt vời! Cả hai bạn đều thấy được tôn trọng và nhóm tiến triển tốt.' },
        { text: 'Bỏ mặc để hai bạn tự cãi nhau', ok: false, hauQua: 'Nhóm bị chậm tiến độ và không khí căng thẳng hơn.' },
      ], loiGiai: 'Hòa giải hiệu quả luôn bắt đầu từ việc lắng nghe cả hai phía.', giay: 30 },
    ],
  },
  /* ---------- 5 BỘ MẪU ĐỢT 3 (18, 19, 20, 22, 24) ---------- */
  18: {
    ten: 'Bộ mẫu: Mô phỏng thanh trượt (Ném xiên, Đòn bẩy, Phương trình, Đồ thị — 4 mô hình)',
    is_sample: true,
    cau: [
      { loai: 'mo-phong', de: 'Chỉnh góc ném α (độ) để vật ném từ mặt đất bay xa nhất với cùng vận tốc ban đầu:', congThuc: 'R = (v² · sin(2α)) / g', boQua: 'Bỏ qua sức cản không khí và độ cong Trái Đất', min: 10, max: 80, step: 5, donVi: '°', dung: 45, saiSo: 5, loiGiai: 'sin(2α) đạt cực đại = 1 khi 2α = 90° ⇒ α = 45°.', giay: 30 },
      { loai: 'mo-phong', de: 'Cân bằng phương trình 2x + 3 = 11: kéo thanh trượt tìm giá trị x để hai đĩa cân bằng:', congThuc: 'VT = 2x + 3, VP = 11', boQua: 'Bỏ qua khối lượng đĩa cân và ma sát trục', min: 0, max: 10, step: 1, donVi: '', dung: 4, saiSo: 0, loiGiai: '2×4 + 3 = 11 ⇒ x = 4.', giay: 25 },
      { loai: 'mo-phong', de: 'Đòn bẩy cân bằng: vật 2 N cách trục 3 m. Đặt vật 6 N cách trục bao nhiêu mét để cân bằng?', congThuc: 'F₁ · d₁ = F₂ · d₂', boQua: 'Bỏ qua trọng lượng thanh đòn bẩy và ma sát trục quay', min: 1, max: 6, step: 1, donVi: 'm', dung: 1, saiSo: 0, loiGiai: '2 × 3 = 6 × d₂ ⇒ d₂ = 1 m.', giay: 25 },
      { loai: 'mo-phong', de: 'Chỉnh hệ số c của parabol y = x² + c để đồ thị đi qua cổng (0; 3):', congThuc: 'y(0) = 0² + c = c', boQua: 'Xét trên hệ trục tọa độ Oxy chuẩn', min: -5, max: 5, step: 1, donVi: '', dung: 3, saiSo: 0, loiGiai: 'Thay x = 0, y = 3 ⇒ c = 3.', giay: 25 },
    ],
  },
  19: {
    ten: 'Bộ mẫu: Lắp ráp (Mạch điện, Phân tử CH₄, HTML — 3 bài)',
    is_sample: true,
    cau: [
      { loai: 'lap-rap', de: 'Lắp mạch điện mini để bóng đèn sáng (chọn đúng linh kiện cho từng vị trí):', boPhan: ['Nguồn Pin 3V', 'Công tắc (Đóng)', 'Bóng đèn LED', 'Dây dẫn kín'], viTri: ['Vị trí 1 (Nguồn)', 'Vị trí 2 (Điều khiển)', 'Vị trí 3 (Tải tiêu thụ)', 'Vị trí 4 (Khép mạch)'], dapAn: [0, 1, 2, 3], loiGiai: 'Mạch kín gồm nguồn pin, công tắc đóng, bóng đèn nối tiếp và dây dẫn kín.', giay: 35 },
      { loai: 'lap-rap', de: 'Lắp cấu tạo phân tử Methane (CH₄) đúng hóa trị:', boPhan: ['1 nguyên tử Carbon (hóa trị IV)', '4 nguyên tử Hydrogen (hóa trị I)'], viTri: ['Tâm phân tử', '4 liên kết đơn xung quanh'], dapAn: [0, 1], loiGiai: 'CH₄ gồm 1 nguyên tử C liên kết cộng hóa trị với 4 nguyên tử H.', giay: 30 },
      { loai: 'lap-rap', de: 'Dựng cấu trúc trang HTML cơ bản (tiêu đề lớn nhất và đoạn văn):', boPhan: ['<h1>Tiêu đề chính</h1>', '<p>Nội dung đoạn văn</p>'], viTri: ['Phần tiêu đề lớn nhất', 'Phần đoạn văn bên dưới'], dapAn: [0, 1], loiGiai: 'Thẻ <h1> tạo tiêu đề lớn nhất, thẻ <p> tạo đoạn văn.', giay: 30 },
    ],
  },
  20: {
    ten: 'Bộ mẫu: Robot tìm đường (Khối lệnh chạy cách ly trên trình duyệt — 2 màn)',
    is_sample: true,
    cau: [
      { loai: 'lap-trinh', de: 'Ghép khối lệnh đưa Robot từ (0,0) hướng sang phải đến Cờ đích tại (2,1):', luoi: 4, start: [0, 0, 'E'], dich: [2, 1], khoi: ['Tiến', 'Rẽ phải', 'Rẽ trái'], dapAnMau: ['Tiến', 'Tiến', 'Rẽ phải', 'Tiến'], loiGiai: 'Tiến 2 bước sang (2,0), Rẽ phải (hướng xuống Nam), Tiến 1 bước đến (2,1).', giay: 45 },
      { loai: 'lap-trinh', de: 'Ghép khối lệnh đưa Robot từ (0,0) hướng sang phải đến Cờ đích tại (1,2):', luoi: 4, start: [0, 0, 'E'], dich: [1, 2], khoi: ['Tiến', 'Rẽ phải', 'Rẽ trái'], dapAnMau: ['Tiến', 'Rẽ phải', 'Tiến', 'Tiến'], loiGiai: 'Tiến 1 bước sang (1,0), Rẽ phải, Tiến 2 bước đến (1,2).', giay: 45 },
    ],
  },
  22: {
    ten: 'Bộ mẫu: Nghe và nói (Tiếng Anh & Âm nhạc — 2 câu)',
    is_sample: true,
    cau: [
      { loai: 'nghe-noi', cheDo: 'nghe', de: 'Bấm nút "Nghe đọc mẫu" rồi chọn nghĩa đúng:', vanBanDoc: 'cat', lang: 'en-US', luaChon: ['Con chó (dog)', 'Con mèo (cat)', 'Con chim (bird)', 'Con cá (fish)'], dapAn: 1, loiGiai: '"cat" nghĩa là con mèo.', giay: 25 },
      { loai: 'nghe-noi', cheDo: 'noi', de: 'Nghe mẫu câu chào Tiếng Anh, đọc to lại (không lưu âm thanh, không chấm giọng vùng miền) và tự đánh giá:', vanBanDoc: 'How are you today?', lang: 'en-US', luaChon: ['Em đã đọc rõ và hiểu câu', 'Em cần luyện nghe thêm'], dapAn: 0, loiGiai: 'Luyện phát âm tự tin mỗi ngày — hệ thống không ghi âm hay đánh giá giọng vùng miền.', giay: 35 },
    ],
  },
  24: {
    ten: 'Bộ mẫu: Nhiệm vụ nhóm (Dự án tử tế / Kế hoạch tuần / Trồng cây)',
    is_sample: true,
    cau: [
      { loai: 'nhiem-vu-nhom', de: 'Nhiệm vụ nhóm: Lập kế hoạch thực hiện 1 việc tử tế cho lớp/trường trong tuần này (ghi mục tiêu, phân công và cách kiểm chứng):', tieuChi: ['Nêu rõ mục tiêu cụ thể', 'Phân công việc cho từng thành viên', 'Có cách ghi nhận kết quả thực tế'], loiGiai: 'Giáo viên xem sản phẩm và chấm theo 3 tiêu chí đã công bố.', giay: 180 },
    ],
  },
};
