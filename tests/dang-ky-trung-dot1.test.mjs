// Đăng ký trùng (đợt 1, lỗi 6, 28/12): bấm đúp / đăng ký lại / song song chỉ
// tạo tối đa 1 tài khoản; họ tên 1 từ hoặc có chữ số bị chặn; danh sách nghi
// trùng chỉ liệt kê cho quản trị viên quyết.
// Chạy trên máy chủ thật với DATA_DIR tạm; không chạm dữ liệu thật.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite'; import { randomUUID } from 'node:crypto';

const PORT = 4720 + Math.floor(Math.random() * 60), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-dangkytrung-')); let srv, db;
const P = 'matkhau-kiem-thu';
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c }, body: JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json().catch(() => ({})); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); return { status: f.status, ...j }; }; return f; };
const admin = client(), gv = client();
let code1, code2, cls1, cls2;
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.a', name: 'Giao Vien A', role: 'teacher' });
  await gv('login', { username: 'gv.a', pass }); await gv('changePassword', { old: pass, pass: P });
  cls1 = (await gv('saveClass', { name: '10A1', grade: 10 })).id;
  code1 = (await gv('classDetail', { id: cls1 })).code;
  cls2 = (await gv('saveClass', { name: '10A2', grade: 10 })).id;
  code2 = (await gv('classDetail', { id: cls2 })).code;
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const countNamed = async nm => (await admin('users')).filter(u => u.name === nm).length;
const MSG = 'Có thể em đã có tài khoản, hãy hỏi thầy cô.';

test('gửi lại ngay sau khi thành công chỉ tạo 1 tài khoản, báo chung', async () => {
  const body = { name: 'Nguyen Van An', dob: '11/10/2011', pass: 'matkhau-dai-123', code: code1 };
  const r1 = await client()('register', body);
  assert.match(r1.username, /^nguyenvanan1110/);
  const r2 = await client().no('register', body);
  assert.equal(r2.status, 400);
  assert.equal(r2.error, MSG);
  assert.ok(!r2.error.includes(r1.username), 'không được lộ tên đăng nhập của tài khoản trùng');
  assert.equal(await countNamed('Nguyen Van An'), 1);
});

test('đăng ký lại cùng họ tên + ngày sinh + lớp (viết khác hoa/thường/khoảng trắng) không tạo mới', async () => {
  const r = await client().no('register', { name: '  nguyen   VAN an ', dob: '11/10/2011', pass: 'matkhau-khac-456', code: code1 });
  assert.equal(r.status, 400);
  assert.equal(r.error, MSG);
  assert.equal(await countNamed('Nguyen Van An'), 1);
});

test('cùng họ tên + ngày sinh nhưng khác lớp thì được tạo (hai em khác nhau)', async () => {
  const r = await client()('register', { name: 'Nguyen Van An', dob: '11/10/2011', pass: 'matkhau-dai-123', code: code2 });
  assert.match(r.username, /^nguyenvanan1110/);
  assert.equal(await countNamed('Nguyen Van An'), 2);
});

test('hai yêu cầu giống hệt song song chỉ tạo 1 tài khoản', async () => {
  const body = { name: 'Tran Thi Binh', dob: '05/03/2012', pass: 'matkhau-dai-123', code: code1 };
  const [a, b] = await Promise.allSettled([client()('register', body), client()('register', body)]);
  const ok = [a, b].filter(x => x.status === 'fulfilled'), bad = [a, b].filter(x => x.status === 'rejected');
  assert.equal(ok.length, 1);
  assert.equal(bad.length, 1);
  assert.match(bad[0].reason.message, /Có thể em đã có tài khoản/);
  assert.equal(await countNamed('Tran Thi Binh'), 1);
});

test('họ tên 1 từ hoặc có chữ số bị chặn cả ở đăng ký lẫn xem trước', async () => {
  for (const nm of ['An', 'Nguyen Van An2', 'An123', 'A', 'Nguyen 123']) {
    const r = await client().no('register', { name: nm, dob: '01/01/2012', pass: 'matkhau-dai-123' });
    assert.equal(r.status, 400, nm);
    assert.match(r.error, /Họ tên cần ít nhất 2 từ|Họ tên không được chứa chữ số/);
    const pv = await client().no('registerPreview', { name: nm, dob: '01/01/2012' });
    assert.equal(pv.status, 400, 'xem trước: ' + nm);
  }
  assert.equal(await countNamed('An'), 0);
  const ok = await client()('register', { name: 'Le Thi Cam', dob: '02/02/2012', pass: 'matkhau-dai-123' });
  assert.match(ok.username, /^lethicam0202/);
});

test('danh sách nghi trùng: chỉ quản trị xem, liệt kê đúng, không có hành động xóa/gộp', async () => {
  // Tài khoản trùng đã có từ trước (chặn đăng ký mới không xóa được chúng):
  // chèn trực tiếp vào DB để mô phỏng dữ liệu cũ.
  const ins = db.prepare("INSERT INTO users(id,username,name,role,status,pass,dob,created) VALUES(?,?,?,?,?,?,?,?)");
  const now = Date.now();
  const mk = (username, name, dob) => { const id = randomUUID(); ins.run(id, username, name, 'student', 'active', 'x', dob, now); return id; };
  const a1 = mk('dup.a1', 'Pham Van Duc', '2011-06-15'), a2 = mk('dup.a2', '  PHAM   van duc ', '2011-06-15');
  const b1 = mk('dup.b1', 'Nguyen Van An', '2011-06-15'), b2 = mk('dup.b2', 'Nguyen Minh An', '2011-06-15');
  const c1 = mk('dup.c1', 'Pham Van Duc', '2010-01-01'); // cùng tên, khác ngày sinh → không nghi trùng
  const mem = db.prepare("INSERT INTO members VALUES(?,?,'active',?)");
  for (const id of [a1, a2, b1, b2]) mem.run(cls1, id, now);
  mem.run(cls2, c1, now);
  const r = await admin('listSuspectedDuplicates');
  assert.ok(Array.isArray(r.groups));
  const same = r.groups.find(g => g.reason === 'same' && g.members.some(m => m.username === 'dup.a1'));
  assert.ok(same, 'nhóm cùng họ tên + ngày sinh phải hiện');
  assert.deepEqual(same.members.map(m => m.username).sort(), ['dup.a1', 'dup.a2']);
  const sim = r.groups.find(g => g.reason === 'similar' && g.members.some(m => m.username === 'dup.b1'));
  assert.ok(sim, 'nhóm tên gần giống cùng ngày sinh + lớp phải hiện');
  assert.deepEqual(sim.members.map(m => m.username).sort(), ['dup.b1', 'dup.b2']);
  assert.ok(!r.groups.some(g => g.members.some(m => m.username === 'dup.c1')), 'khác ngày sinh thì không nghi trùng');
  assert.ok(!/delete|merge|purge|remove/i.test(JSON.stringify(r)), 'chỉ liệt kê, không có hành động xóa/gộp');
  assert.equal((await gv.no('listSuspectedDuplicates')).status, 403);
  assert.equal((await client().no('listSuspectedDuplicates')).status, 401);
});
