import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4100 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-bulk-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(); let cls;
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const R8 = (name, u = '', p = '', c = '10A1') => [name, '11/10/2011', 'Nam', c, 'Trường THPT Xuân Giang', u, '', p];
test('mẫu 8 cột: tên đăng nhập và mật khẩu tạm lấy từ file', async () => {
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' }); // Admin mới tạo phải đổi mật khẩu trước khi làm việc khác
  const { pass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' });
  await A('login', { username: 'gv.a', pass }); await A('changePassword', { old: pass, pass: P }); await A('login', { username: 'gv.a', pass: P }); // Đổi mật khẩu làm mất phiên cũ nên đăng nhập lại
  cls = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  const pv = await A('bulkStudents', { class_id: cls, rows: [R8('Đàm Hữu An', 'damhuuan', 'tinhoc10')] });
  assert.deepEqual(pv.rows.map(r => !!r.err), [false]);
  const b = await A('bulkStudents', { class_id: cls, rows: [R8('Đàm Hữu An', 'damhuuan', 'tinhoc10')], confirm: true });
  assert.equal(b.rows[0].pass, 'tinhoc10');
  assert.equal(db.prepare("SELECT must_change FROM users WHERE username='damhuuan'").get().must_change, 1);
  const s = client(); await s('login', { username: 'damhuuan', pass: 'tinhoc10' });
  assert.equal((await s('me')).username, 'damhuuan');
});
test('mẫu 8 cột: trống tên đăng nhập và mật khẩu thì tự tạo', async () => {
  const b = await A('bulkStudents', { class_id: cls, rows: [R8('Nguyễn Đức An'), R8('Lã Ngọc Ánh', '', 'matkhaurieng')] , confirm: true });
  assert.equal(b.rows[0].username, 'nguyenducan1110'); assert.equal(b.rows[0].pass.length, 12);
  assert.equal(b.rows[1].username, 'langocanh1110'); assert.equal(b.rows[1].pass, 'matkhaurieng');
});
test('2 cột cũ vẫn dùng được; tiêu đề và dòng trống được bỏ qua', async () => {
  const b = await A('bulkStudents', { class_id: cls, rows: [['Tên đăng nhập', 'Họ tên'], ['hs.cu', 'Học Sinh Cũ'], ['', ''], ['hs.moi', 'Học Sinh Mới']], confirm: true });
  assert.deepEqual(b.rows.map(r => r.username), ['hs.cu', 'hs.moi']);
  assert.ok(b.rows.every(r => r.pass.length === 12));
});
test('lỗi: sai lớp, trùng tên, mật khẩu ngắn, tên đã tồn tại — không tạo tài khoản nào', async () => {
  const pv = await A('bulkStudents', { class_id: cls, rows: [R8('Nguyễn Văn Sai', 'saikhac', 'tinhoc10', '10A2'), R8('Trùng Nhau', 'trung1', 'tinhoc10'), R8('Trùng Nhau Hai', 'trung1', 'tinhoc10'), R8('Ngắn Quá', 'nganqua', '123'), R8('Đã Có', 'damhuuan', 'tinhoc10')] });
  assert.deepEqual(pv.rows.map(r => r.err || ''), ['Lớp trong file (10A2) khác lớp đang nhập (10A1)', 'Mật khẩu dùng chung cho nhiều em — hãy để trống để hệ thống tạo riêng từng em', 'Trùng trong danh sách', 'Mật khẩu tạm phải từ 6 đến 64 ký tự', 'Tên đăng nhập đã tồn tại']);
  await A.no('bulkStudents', { class_id: cls, rows: [R8('Nguyễn Văn Sai', 'saikhac', 'tinhoc10', '10A2')], confirm: true });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE username='saikhac'").get().n, 0);
});
