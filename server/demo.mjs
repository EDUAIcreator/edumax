// Tạo dữ liệu dùng thử: 1 giáo viên, 1 học sinh, 1 lớp, 1 đề, 1 kỳ thi.
import { one, all, run, uid, now } from './db.mjs'; import { makeUser, tempPass } from './auth.mjs'; import { API } from './api.mjs';
if (one("SELECT 1 FROM users WHERE username='gv.demo'")) { console.log('Dữ liệu dùng thử đã có.'); process.exit(); }
const p1 = tempPass(), p2 = tempPass(), t = one('SELECT * FROM users WHERE id=?', makeUser({ username: 'gv.demo', name: 'Nguyễn Thu Hà', role: 'teacher', pass: p1 })), s = makeUser({ username: 'hs.demo', name: 'Trần Minh Khôi', role: 'student', pass: p2 });
const c = API.saveClass.fn(t, { name: '12A1 – Tin học', school: 'Trường dùng thử', grade: 12 }).id; run("INSERT INTO members VALUES(?,?,'active',?)", c, s, now());
const mc = (text, options, answer, explain) => ({ type: 'mc', text, options, answer, explain }); const sid = one("SELECT id FROM subjects WHERE name='Tin học'").id;
const questions = [mc('Trong HTML, thẻ nào tạo tiêu đề có cỡ chữ lớn nhất?', ['`<h1>`', '`<h6>`', '`<title>`', '`<header>`'], 0, 'HTML có 6 mức tiêu đề, từ h1 lớn nhất đến h6 nhỏ nhất.'), mc('Biểu thức Python `7 // 2` cho kết quả nào?', ['3,5', '3', '4', '1'], 1, 'Toán tử // lấy phần nguyên của phép chia.'),
  { type: 'tf', text: 'Xét đoạn chương trình Python:\n```\ns = 0\nfor i in range(1, 5):\n    s = s + i\nprint(s)\n```', options: ['Vòng lặp chạy 4 lần.', 'Biến `i` nhận giá trị 5 ở lần cuối.', 'Chương trình in ra 10.', '`range(1, 5)` gồm cả số 5.'], answer: [true, false, true, false], explain: 'range(1, 5) sinh các số 1, 2, 3, 4 nên tổng là 10.' }, { type: 'short', text: 'Đổi số nhị phân $1101_2$ sang hệ thập phân.', answer: '13', explain: '$8 + 4 + 0 + 1 = 13$' }];
const e = API.saveExam.fn(t, { title: 'Kiểm tra 15 phút – Ôn tập Tin học 12', subject_id: sid, grade: 12, duration: 15, status: 'ready', questions, groups: { mc: 5, tf: 3, short: 2 } }).id;
API.createContest.fn(t, { title: 'Kiểm tra 15 phút – Ôn tập', class_id: c, sets: [{ exam_id: e }], max_attempts: 3, monitor: 'log', reveal: 'after', shuffle: true });
console.log(`\nTÀI KHOẢN DÙNG THỬ\n  Giáo viên: gv.demo / ${p1}\n  Học sinh : hs.demo / ${p2}\n`);
