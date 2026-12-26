/* Bổ sung ngày sinh trong danh sách lớp — phần 1: lưu ngày sinh.
 * Chạy một file một lúc (không chạy song song với file test khác vì kẹt cổng). */
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4100 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-dob-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(); let cls;
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const R8 = (name, dob = '11/10/2011', u = '', p = '', c = '10A1') => [name, dob, 'Nam', c, 'Trường THPT Xuân Giang', u, '', p];
async function setup() {
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' });
  await A('login', { username: 'gv.a', pass }); await A('changePassword', { old: pass, pass: P }); await A('login', { username: 'gv.a', pass: P });
  cls = (await A('saveClass', { name: '10A1', grade: 10 })).id;
}
test('migration: bảng users có cột dob (dạng YYYY-MM-DD)', async () => {
  await setup();
  const col = db.prepare("SELECT name FROM pragma_table_info('users') WHERE name='dob'").get();
  assert.ok(col, 'users phải có cột dob sau migration');
});
test('tạo hàng loạt: lưu ngày sinh từ cột Ngày sinh trong file', async () => {
  const b = await A('bulkStudents', { class_id: cls, rows: [R8('Nguyễn Đức An'), R8('Lã Ngọc Ánh', '07/08/2010')] , confirm: true });
  assert.equal(b.rows[0].username, 'nguyenducan1110'); assert.equal(b.rows[1].username, 'langocanh0708');
  assert.equal(db.prepare("SELECT dob FROM users WHERE username='nguyenducan1110'").get().dob, '2011-10-11');
  assert.equal(db.prepare("SELECT dob FROM users WHERE username='langocanh0708'").get().dob, '2010-08-07');
  const s = client(); await s('login', { username: 'nguyenducan1110', pass: b.rows[0].pass });
  assert.equal((await s('me')).dob, '2011-10-11'); // học sinh xem được ngày sinh của mình
});
test('tạo hàng loạt: ngày sai 31/02 báo lỗi, không tạo tài khoản nào', async () => {
  const pv = await A('bulkStudents', { class_id: cls, rows: [R8('Ngày Sai', '31/02/2011')] });
  assert.ok(pv.rows[0].err, '31/02 phải báo lỗi, không tự đoán');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE name='Ngày Sai'").get().n, 0);
});
test('tạo một tài khoản: có ngày sinh thì lưu, không có thì để trống', async () => {
  await admin('createUser', { username: 'hs.co', name: 'HS Có Ngày Sinh', role: 'student', dob: '1/2/2012' });
  assert.equal(db.prepare("SELECT dob FROM users WHERE username='hs.co'").get().dob, '2012-02-01');
  await admin('createUser', { username: 'hs.khong', name: 'HS Không Ngày Sinh', role: 'student' });
  assert.equal(db.prepare("SELECT dob FROM users WHERE username='hs.khong'").get().dob, null);
  await assert.rejects(admin('createUser', { username: 'hs.sai', name: 'HS Sai', role: 'student', dob: '31/02/2011' }), /Ngày sinh/);
});

/* ---------- Phần 2: giáo viên bổ sung ngày sinh trong danh sách lớp ---------- */
const B2 = client(); let clsB, stuAn, stuKhong;
async function setup2() {
  stuAn = db.prepare("SELECT id FROM users WHERE username='nguyenducan1110'").get().id;
  stuKhong = db.prepare("SELECT id FROM users WHERE username='hs.khong'").get().id;
  await A('addMembers', { class_id: cls, names: ['hs.khong'] });
  const { pass } = await admin('createUser', { username: 'gv.b', name: 'GV B', role: 'teacher' });
  await B2('login', { username: 'gv.b', pass }); await B2('changePassword', { old: pass, pass: P }); await B2('login', { username: 'gv.b', pass: P });
  clsB = (await B2('saveClass', { name: '11A1', grade: 11 })).id;
}
test('danh sách lớp: giáo viên thấy ngày sinh đã lưu, em thiếu thì dob null', async () => {
  await setup2();
  const c = await A('classDetail', { id: cls });
  const an = c.students.find(x => x.username === 'nguyenducan1110');
  assert.equal(an.dob, '2011-10-11');
  const khong = c.students.find(x => x.username === 'hs.khong');
  assert.equal(khong.dob, null); // em này chưa đổi tên đăng nhập được
});
test('setUserDob: giáo viên lớp mình sửa được; ngày sai 31/02 bị từ chối', async () => {
  const r = await A('setUserDob', { user_id: stuKhong, dob: '5/3/2012' });
  assert.equal(r.dob, '2012-03-05');
  assert.equal(db.prepare('SELECT dob FROM users WHERE id=?').get(stuKhong).dob, '2012-03-05');
  await A.no('setUserDob', { user_id: stuKhong, dob: '31/02/2011' });
  assert.equal(db.prepare('SELECT dob FROM users WHERE id=?').get(stuKhong).dob, '2012-03-05'); // ngày sai không ghi đè
});
test('setUserDob: giáo viên lớp khác bị từ chối (404 — theo quy ước deny() của app), quản trị sửa được', async () => {
  await B2.no('setUserDob', { user_id: stuAn, dob: '1/1/2011' });
  assert.equal(B2.status, 404);
  const r = await admin('setUserDob', { user_id: stuAn, dob: '11/10/2011' });
  assert.equal(r.dob, '2011-10-11');
});
test('setUserDob: học sinh không sửa được; danh sách lớp không lộ ngày sinh bạn cùng lớp', async () => {
  const { pass } = await A('resetPassword', { id: stuAn });
  const s = client(); await s('login', { username: 'nguyenducan1110', pass });
  await s('changePassword', { old: pass, pass: P }); await s('login', { username: 'nguyenducan1110', pass: P }); // đổi mật khẩu tạm trước khi gọi các API khác
  await s.no('setUserDob', { user_id: stuKhong, dob: '1/1/2011' });
  assert.ok(s.status >= 400, 'học sinh không có quyền setUserDob');
  const c = await s('classDetail', { id: cls });
  assert.equal(c.students, undefined); // không thấy danh sách học sinh (kèm ngày sinh) của lớp
  assert.equal((await s('me')).dob, '2011-10-11'); // chỉ xem được ngày sinh của mình
});
