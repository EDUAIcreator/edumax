/* Lớp học — phần (a): danh sách + đầu trang + tab Tổng quan.
 * Chạy một file một lúc (không chạy song song với file test khác vì kẹt cổng). */
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { qrMatrix, qrSvg } from '../public/js/qr.js';
import { initLang } from '../public/js/i18n.js';
const PORT = 4400 + Math.floor(Math.random() * 50), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-lophoc-a-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối, được ' + f.status); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), B2 = client(), S = client();
let cls, clsEmpty, clsArch, stu1, stu2, examId;
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const R8 = (name, dob = '11/10/2011', c = '10A1 – Toán') => [name, dob, 'Nam', c, 'Trường THPT Xuân Giang', '', '', ''];
async function setup() {
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' });
  await A('login', { username: 'gv.a', pass }); await A('changePassword', { old: pass, pass: P }); await A('login', { username: 'gv.a', pass: P });
  cls = (await A('saveClass', { name: '10A1 – Toán', school: 'Trường THPT Xuân Giang', grade: 10 })).id;
  clsEmpty = (await A('saveClass', { name: '10A2 – Tin học', school: 'Trường THPT Xuân Giang', grade: 10 })).id;
  clsArch = (await A('saveClass', { name: '11D3 – Văn', school: 'Trường THPT Xuân Giang', grade: 11 })).id;
  await A('archiveClass', { id: clsArch });
  const b = await A('bulkStudents', { class_id: cls, rows: [R8('Nguyễn Đức An'), R8('Lã Ngọc Ánh', '07/08/2010')], confirm: true });
  stu1 = b.rows[0]; stu2 = b.rows[1];
  await S('login', { username: stu1.username, pass: stu1.pass }); await S('changePassword', { old: stu1.pass, pass: P }); await S('login', { username: stu1.username, pass: P });
  const sid = (await A('subjects')).find(x => x.name === 'Toán').id;
  const Q = [1, 2, 3, 4, 5].map(i => ({ type: 'mc', text: 'Câu ' + i + ': 2 + ' + i + ' = ?', options: ['1', '2', '3', '4'], answer: 1, explain: 'x', points: 2 }));
  examId = (await A('saveExam', { title: 'Kiểm tra 15 phút', subject_id: sid, grade: 10, duration: 15, questions: Q, groups: { mc: 10 }, status: 'ready' })).id;
}

test('migration: classes có cột color/icon, bảng class_pins tồn tại', async () => {
  await setup();
  assert.ok(db.prepare("SELECT name FROM pragma_table_info('classes') WHERE name='color'").get());
  assert.ok(db.prepare("SELECT name FROM pragma_table_info('classes') WHERE name='icon'").get());
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='class_pins'").get());
  assert.equal(db.prepare('SELECT color FROM classes WHERE id=?').get(cls).color, null);
});
test('saveClass: lưu màu + biểu tượng hợp lệ; màu/biểu tượng sai bị từ chối', async () => {
  const r = await A('saveClass', { id: cls, name: '10A1 – Toán', school: 'Trường THPT Xuân Giang', grade: 10, color: 3, icon: 'book' });
  assert.equal(r.id, cls);
  const row = db.prepare('SELECT color,icon FROM classes WHERE id=?').get(cls);
  assert.equal(row.color, 3); assert.equal(row.icon, 'book');
  await A.no('saveClass', { id: cls, name: '10A1 – Toán', color: 8 });
  await A.no('saveClass', { id: cls, name: '10A1 – Toán', color: -1 });
  await A.no('saveClass', { id: cls, name: '10A1 – Toán', icon: 'rocket' });
  assert.equal(db.prepare('SELECT color,icon FROM classes WHERE id=?').get(cls).color, 3); // giá trị sai không ghi đè
  await A('saveClass', { id: cls, name: '10A1 – Toán', school: 'Trường THPT Xuân Giang', grade: 10, color: null, icon: null });
  assert.equal(db.prepare('SELECT color FROM classes WHERE id=?').get(cls).color, null);
});
test('classes: thẻ lớp có avg/open/avatars/pinned; học sinh có nextDue, giáo viên có pendingGrade', async () => {
  const now = Date.now(), H = 36e5;
  await A('createContest', { title: 'Bài sắp hết hạn', class_id: cls, sets: [{ exam_id: examId }], max_attempts: 1, monitor: 'none', reveal: 'after', close_at: now + 2 * 24 * H });
  const t = (await A('classes')).find(c => c.id === cls);
  assert.equal(t.students, 2); assert.equal(t.open, 1); assert.equal(t.avg, null); // chưa ai nộp → chưa có điểm TB
  assert.equal(t.avatars.length, 2); assert.equal(t.pinned, false); assert.equal(t.pendingGrade, 0);
  const s = (await S('classes')).find(c => c.id === cls);
  assert.equal(s.code, undefined); // học sinh không thấy mã lớp ở danh sách
  assert.equal(s.nextDue.title, 'Bài sắp hết hạn');
  assert.equal(s.avatars.length, 2);
  const e = (await A('classes')).find(c => c.id === clsEmpty);
  assert.equal(e.students, 0); assert.equal(e.open, 0); assert.equal(e.avg, null); assert.equal(e.avatars.length, 0);
});
test('pinClass: ghim/bỏ ghim theo từng tài khoản; học sinh không ghim được lớp chưa vào', async () => {
  const r1 = await A('pinClass', { class_id: cls }); assert.equal(r1.pinned, true);
  assert.equal(db.prepare('SELECT count(*) n FROM class_pins WHERE user_id=(SELECT id FROM users WHERE username=?) AND class_id=?').get('gv.a', cls).n, 1);
  const r2 = await A('pinClass', { class_id: cls }); assert.equal(r2.pinned, false);
  await S.no('pinClass', { class_id: clsEmpty }); // học sinh chưa vào lớp 10A2
  assert.equal(db.prepare('SELECT count(*) n FROM class_pins').get().n, 0);
});
test('classOverview giáo viên: todo/stats/week/attention/notices; học sinh: chỉ thấy dữ liệu của mình', async () => {
  const o = await A('classOverview', { id: cls });
  assert.equal(o.role, 'teacher');
  assert.equal(o.todo.pending, 0); assert.equal(o.todo.pendingGrade, 0); assert.equal(o.todo.expiringToday, 0);
  assert.equal(o.open.length, 1); assert.equal(o.open[0].done, 0); assert.equal(o.open[0].members, 2);
  assert.equal(o.stats.today, 1); assert.equal(o.stats.submitRate, 0); assert.equal(o.stats.avg, null); // stu1 đã đăng nhập lúc setup nên "Đã vào hôm nay" = 1
  assert.deepEqual(o.week, []); assert.equal(o.attention.length, 1); assert.equal(o.attention[0].name, 'Lã Ngọc Ánh'); // em này chưa từng đăng nhập → cần quan tâm
  assert.deepEqual(o.notices, []);
  const os = await S('classOverview', { id: cls });
  assert.equal(os.role, 'student');
  assert.equal(os.next.title, 'Bài sắp hết hạn'); assert.equal(os.due.length, 1);
  assert.equal(os.mine.done, 0); assert.equal(os.mine.sets, 1); assert.equal(os.mine.avg, null);
  assert.equal(os.streak.current, 0); assert.equal(os.streak.total, 0);
  assert.equal(os.students, undefined); assert.equal(os.presence, undefined); // không lộ danh sách/trạng thái bạn khác
});
test('quyền: học sinh gọi API giáo viên bị từ chối; lớp lưu trữ không hiện với học sinh', async () => {
  await S.no('classOverview', { id: clsEmpty }); // chưa vào lớp
  assert.ok(S.status >= 400);
  const list = await S('classes');
  assert.ok(!list.some(c => c.id === clsArch), 'lớp lưu trữ không hiện với học sinh');
  const tl = await A('classes');
  assert.ok(tl.some(c => c.id === clsArch && c.archived), 'giáo viên vẫn thấy lớp lưu trữ của mình');
  await S.no('saveClass', { name: 'Lớp lậu', grade: 10 });
});
test('học sinh hai lớp: mỗi lớp có Tổng quan riêng; điểm trước/sau trùng hoàn toàn', async () => {
  await A('addMembers', { class_id: clsEmpty, names: [stu1.username] });
  const o1 = await S('classOverview', { id: cls });
  const o2 = await S('classOverview', { id: clsEmpty });
  assert.equal(o1.class.id, cls); assert.equal(o2.class.id, clsEmpty);
  assert.equal(o2.next, null); assert.equal(o2.mine.sets, 0); // lớp trống chưa có bài
  const before = (await A('classDetail', { id: cls })).students.map(x => [x.username, x.avg, x.done]);
  await A('classOverview', { id: cls }); await S('classOverview', { id: cls });
  const after = (await A('classDetail', { id: cls })).students.map(x => [x.username, x.avg, x.done]);
  assert.deepEqual(after, before, 'Tổng quan chỉ đọc, không đổi điểm');
});
test('tên rất dài: tên lớp 80 ký tự + tên bài 200 ký tự vẫn trả về đủ', async () => {
  const longName = 'Lớp ' + 'A'.repeat(75); // 80 ký tự
  const id = (await A('saveClass', { name: longName, grade: 10 })).id;
  const longTitle = 'Bài ' + 'K'.repeat(196);
  await A('createContest', { title: longTitle, class_id: id, sets: [{ exam_id: examId }], max_attempts: 1, monitor: 'none', reveal: 'after' });
  const o = await A('classOverview', { id });
  assert.equal(o.class.name, longName); assert.equal(o.open[0].title, longTitle);
});
test('hiệu năng: lớp 60 em + 40 bài mở — classOverview dưới 1 giây', async () => {
  const big = (await A('saveClass', { name: '12A9 – Lớn', school: 'Trường THPT Xuân Giang', grade: 12 })).id;
  // Tên khác nhau để khỏi trùng tên đăng nhập (họ tên + ngày sinh giống nhau sẽ trùng).
  const names = ['An', 'Bình', 'Cường', 'Dung', 'Đức', 'Hà', 'Khánh', 'Lan', 'Minh', 'Nam', 'Oanh', 'Phúc', 'Quân', 'Sơn', 'Trang', 'Uyên', 'Vinh', 'Xuân', 'Yến', 'Bảo', 'Chi', 'Dũng', 'Giang', 'Hùng', 'Khoa', 'Linh', 'Mai', 'Ngọc', 'Phong', 'Quỳnh', 'Thảo', 'Tùng', 'Vân', 'Anh', 'Bích', 'Công', 'Diệp', 'Hiếu', 'Kiên', 'Long', 'Nga', 'Phước', 'Quang', 'Thắng', 'Tuyết', 'Văn', 'Ánh', 'Bảo An', 'Châu', 'Đạt', 'Hạnh', 'Khang', 'Lâm', 'Nhung', 'Phương', 'Quốc', 'Thanh', 'Trâm', 'Việt', 'Yên'];
  // Mỗi đợt tối đa 50 học sinh — chia 60 em thành 2 đợt. Đợt 2 dùng họ
  // Trần + ngày sinh khác để khỏi bị nhận nhầm là trùng với đợt 1.
  const rowsAll = names.map(n => R8('Nguyễn ' + n, '11/10/2011', '12A9 – Lớn'));
  const rows2 = names.map(n => R8('Trần ' + n, '05/06/2011', '12A9 – Lớn'));
  const b1 = await A('bulkStudents', { class_id: big, rows: rowsAll.slice(0, 30), confirm: true });
  const b2 = await A('bulkStudents', { class_id: big, rows: rows2.slice(30), confirm: true });
  assert.equal(b1.rows.filter(r => !r.err).length + b2.rows.filter(r => !r.err).length, 60);
  for (let i = 0; i < 40; i++) await A('createContest', { title: 'Bài ' + (i + 1), class_id: big, sets: [{ exam_id: examId }], max_attempts: 1, monitor: 'none', reveal: 'after', close_at: Date.now() + (i + 1) * 36e5 });
  const t0 = Date.now(); const o = await A('classOverview', { id: big }); const ms = Date.now() - t0;
  console.log('classOverview 60 em + 40 bài:', ms, 'ms');
  assert.equal(o.open.length, 5); // Tổng quan chỉ trả 5 bài đang mở gần nhất
  assert.ok(ms < 1000, 'classOverview phải dưới 1 giây, thực tế ' + ms + ' ms');
  const t1 = Date.now(); await A('classes'); const ms2 = Date.now() - t1;
  console.log('classes (danh sách) sau khi có 60 em + 40 bài:', ms2, 'ms');
  assert.ok(ms2 < 1000, 'classes phải dưới 1 giây, thực tế ' + ms2 + ' ms');
});
test('QR: mã vào lớp là phiên bản 3, 29×29; qrSvg trả về SVG hợp lệ', async () => {
  await initLang('vi'); // nạp từ điển trước khi kiểm tra thông báo lỗi đã dịch
  const m = qrMatrix('https://edumax.id.vn/#/lop-hoc?code=ULQWL');
  assert.equal(m.version, 3); assert.equal(m.size, 29);
  assert.equal(m.modules.length, 29); assert.equal(m.modules[0].length, 29);
  const svg = qrSvg('https://edumax.id.vn/#/lop-hoc?code=ULQWL', 200);
  assert.match(svg, /^<svg /); assert.ok(svg.includes('</svg>'));
  assert.throws(() => qrMatrix(''), /trống/);
});
