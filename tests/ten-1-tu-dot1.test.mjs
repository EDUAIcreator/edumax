// Mục 4 (28/12): tên 1 từ / tên có chữ số — tự đăng ký + nhập hàng loạt.
// - Tự đăng ký: tên 1 từ (và tên có số) bị chặn cứng (khóa lại quy tắc đợt 1).
// - Nhập hàng loạt: tên 1 từ vẫn nhập được nhưng xem trước tô vàng + ghi chú;
//   tên có chữ số thì lỗi dòng, dòng đó không nhập, dòng đúng khác vẫn nhập.
// Chạy trên máy chủ thật với DATA_DIR tạm; không chạm dữ liệu thật.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { setLang, tStr } from '../public/js/i18n.js';
const PORT = 4100 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-ten1tu-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), guest = client(); let cls;
const R8 = (name, u = '', p = '', c = '10A1') => [name, '11/10/2011', 'Nam', c, 'Trường THPT Xuân Giang', u, '', p];
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' });
  await A('login', { username: 'gv.a', pass }); await A('changePassword', { old: pass, pass: P }); await A('login', { username: 'gv.a', pass: P });
  cls = (await A('saveClass', { name: '10A1', grade: 10 })).id;
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('tự đăng ký: tên 1 từ bị chặn (register + registerPreview)', async () => {
  const r1 = await guest.no('register', { name: 'An', dob: '11/10/2011', pass: P });
  assert.equal(r1.code, 'auth_name_invalid'); assert.match(r1.error, /ít nhất 2 từ/);
  const r2 = await guest.no('registerPreview', { name: 'An', dob: '11/10/2011' });
  assert.equal(r2.code, 'auth_name_invalid'); assert.match(r2.error, /ít nhất 2 từ/);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE name='An'").get().n, 0);
});
test('tự đăng ký: tên có chữ số bị chặn; tên 2 từ không số đăng ký được', async () => {
  const r = await guest.no('register', { name: 'An2', dob: '12/10/2011', pass: P });
  assert.equal(r.code, 'auth_name_invalid'); assert.match(r.error, /ít nhất 2 từ|chữ số/);
  const ok = await guest('register', { name: 'Nguyễn Văn An', dob: '13/10/2011', pass: P });
  assert.equal(ok.username, 'nguyenvanan1310');
});
test('nhập hàng loạt: tên 1 từ vẫn nhập được, xem trước ghi chú vàng', async () => {
  const pv = await A('bulkStudents', { class_id: cls, rows: [R8('An')] });
  assert.equal(pv.rows[0].err, '');
  assert.ok(pv.rows[0].notes.includes('Tên chỉ có 1 từ — kiểm tra lại'), 'xem trước phải ghi chú tên 1 từ');
  assert.ok((pv.rows[0].noteKeys || []).includes('teacher.ten_mot_tu'), 'ghi chú phải mang khóa i18n để dịch');
  const b = await A('bulkStudents', { class_id: cls, rows: [R8('An')], confirm: true });
  assert.equal(b.rows[0].username, 'an1110'); assert.equal(b.rows[0].pass.length, 12);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE username='an1110'").get().n, 1);
});
test('nhập hàng loạt: tên có chữ số → lỗi dòng, dòng đó không nhập, dòng đúng khác vẫn nhập', async () => {
  const pv = await A('bulkStudents', { class_id: cls, rows: [R8('An2 Nguyễn'), R8('Nguyễn Văn An'), R8('Nguyễn Văn An2')] });
  assert.deepEqual(pv.rows.map(r => r.err), ['Họ tên "An2 Nguyễn" có chữ số — sửa lại họ tên rồi nhập lại.', '', 'Họ tên "Nguyễn Văn An2" có chữ số — sửa lại họ tên rồi nhập lại.']);
  assert.deepEqual(pv.rows.map(r => r.errKey || ''), ['teacher.ten_co_chu_so', '', 'teacher.ten_co_chu_so']);
  await A.no('bulkStudents', { class_id: cls, rows: [R8('An2 Nguyễn'), R8('Nguyễn Văn An'), R8('Nguyễn Văn An2')], confirm: true });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE username='an2nguyen1110'").get().n, 0);
  const b = await A('bulkStudents', { class_id: cls, rows: [R8('An2 Nguyễn'), R8('Nguyễn Văn An'), R8('Nguyễn Văn An2')], confirm: true, onlyValid: true });
  assert.equal(b.skipped, 2);
  assert.deepEqual(b.rows.map(r => !!r.skipped), [true, false, true]);
  assert.equal(b.rows[1].username, 'nguyenvanan1110');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE username='nguyenvanan21110'").get().n, 0);
});
test('nhập hàng loạt: tên 1 từ có số → lỗi dòng (không chỉ tô vàng)', async () => {
  const pv = await A('bulkStudents', { class_id: cls, rows: [R8('An2')] });
  assert.equal(pv.rows[0].err, 'Họ tên "An2" có chữ số — sửa lại họ tên rồi nhập lại.');
  assert.equal(pv.rows[0].errKey, 'teacher.ten_co_chu_so');
  assert.deepEqual(pv.rows[0].notes, []);
});
test('từ điển: 2 khóa mới đủ VI/EN, biến {name} khớp', async () => {
  await setLang('vi');
  assert.equal(tStr('teacher.ten_mot_tu'), 'Tên chỉ có 1 từ — kiểm tra lại');
  assert.equal(tStr('teacher.ten_co_chu_so', { name: 'An2' }), 'Họ tên "An2" có chữ số — sửa lại họ tên rồi nhập lại.');
  await setLang('en');
  assert.equal(tStr('teacher.ten_mot_tu'), 'Name has only 1 word — please check');
  assert.equal(tStr('teacher.ten_co_chu_so', { name: 'An2' }), 'Name "An2" contains a number — fix the name and try again.');
  await setLang('vi');
});
