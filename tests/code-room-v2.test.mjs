/* Phòng code v2 (phần 1+2): CodeMirror 6, bài lưu theo tài khoản, Python
   Pyodide (giới hạn 10 giây / 1 MB do client xử lý — test trình duyệt
   kiểm chứng), hook chuỗi học tập. Chạy từng file một (tránh đụng cổng). */
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4600 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-codev2-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(B + p, { headers: { cookie: c } }); return f; };
const P = 'matkhau-kiem-thu', admin = client(), s1 = client(), s2 = client(); let u1, u2;
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const csp = r => r.headers.get('content-security-policy') || '';
const hasUnsafeEval = s => /(?:^|[\s;])'unsafe-eval'(?:[\s;]|$)/.test(s);
async function mkStudent(c, username, name) {
  const { pass } = await admin('createUser', { username, name, role: 'student' });
  await c('login', { username, pass });
  await c('changePassword', { old: pass, pass: P });
  return (await c('me')).id;
}
test('Phòng code v2: CSP riêng, CodeMirror 6 vendored, không script inline', async () => {
  const r = await fetch(B + '/code/');
  assert.equal(r.status, 200);
  assert.match(csp(r), /'wasm-unsafe-eval'/);
  assert.ok(!hasUnsafeEval(csp(r)), 'CSP Phòng code không được chứa unsafe-eval');
  assert.ok(!/(?:^|[\s;])script-src[^;]*'unsafe-inline'/.test(csp(r)), 'trang /code/ không nới unsafe-inline cho script');
  const home = await fetch(B + '/');
  assert.ok(!/'wasm-unsafe-eval'/.test(csp(home)), 'trang chính không được nới wasm');
  const pv = await fetch(B + '/code/preview.html');
  assert.equal(pv.status, 200);
  assert.match(csp(pv), /connect-src 'none'/, 'preview chặn mọi gọi mạng');
  for (const p of ['/vendor/codemirror6/codemirror6.js', '/vendor/pyodide/pyodide.js', '/vendor/sql.js/sql-wasm.js', '/code/index.html', '/code/code.css', '/code/code.js', '/code/examples.js', '/code/samples.js', '/code/py-worker.js', '/code/sql-worker.js', '/code/preview.html', '/code/preview.js']) assert.equal((await fetch(B + p)).status, 200, p);
  const t = await (await fetch(B + '/code/index.html')).text();
  assert.ok(!/<script(?!\s+src)/.test(t), 'không có thẻ script inline');
  assert.ok(!/\son\w+\s*=/.test(t), 'không có thuộc tính sự kiện inline');
  assert.ok(!/https?:\/\/(cdn|unpkg|cdnjs)/.test(t), 'không tải thư viện từ CDN lúc chạy');
  assert.ok(!/\/vendor\/codemirror\//.test(t), 'trang v2 không tải CodeMirror 5 nữa');
  const js = await (await fetch(B + '/code/code.js')).text();
  assert.ok(!/cdn\.jsdelivr|unpkg\.com|cdnjs/.test(js), 'code.js không gọi CDN');
  assert.ok(!/CodeMirror\.fromTextArea/.test(js), 'code.js không dùng CodeMirror 5');
  assert.match(js, /createCodeEditor/, 'code.js dùng CodeMirror 6');
  const cm6 = await (await fetch(B + '/vendor/codemirror6/codemirror6.js')).text();
  assert.ok(cm6.length > 500000, 'gói CodeMirror 6 phải đủ lớn (đã đóng gói)');
  assert.ok(!/cdn\.jsdelivr|unpkg\.com|cdnjs/.test(cm6), 'gói CM6 không gọi CDN');
});
test('Bài lưu theo tài khoản: tạo, xem, sửa, xóa', async () => {
  await admin('login', { username: 'admin', pass: P });
  await admin('changePassword', { old: P, pass: P + '1' });
  u1 = await mkStudent(s1, 'hs.code1', 'Học Sinh Code Một');
  u2 = await mkStudent(s2, 'hs.code2', 'Học Sinh Code Hai');
  assert.deepEqual(await s1('codeList'), []);
  const { id } = await s1('codeSave', { lang: 'python', name: 'Bài thử', code: { py: 'print("Xin chào")' }, stdin: 'An\n15' });
  assert.ok(id);
  let list = await s1('codeList');
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Bài thử');
  assert.equal(list[0].lang, 'python');
  const got = await s1('codeGet', { id });
  assert.equal(got.code.py, 'print("Xin chào")');
  assert.equal(got.stdin, 'An\n15');
  await s1('codeSave', { id, lang: 'python', name: 'Bài thử đổi tên', code: { py: 'print(1)' }, stdin: '' });
  assert.equal((await s1('codeGet', { id })).name, 'Bài thử đổi tên');
  // Học sinh khác không đọc/xóa được bài của nhau.
  await s2.no('codeGet', { id });
  await s2.no('codeDelete', { id });
  await s1('codeDelete', { id });
  assert.deepEqual(await s1('codeList'), []);
});
test('codeSave: kiểm tra đầu vào, giới hạn 200 KB', async () => {
  await s1.no('codeSave', { lang: 'ruby', name: 'x', code: {} });
  const long = 'x'.repeat(81);
  const { id } = await s1('codeSave', { lang: 'python', name: long, code: { py: 'print(1)' } });
  assert.equal((await s1('codeGet', { id })).name.length, 80, 'tên dài quá 80 ký tự thì cắt ngắn');
  const big = 'y'.repeat(210 * 1024);
  await s1.no('codeSave', { lang: 'python', name: 'quá lớn', code: { py: big } });
  const { id: id2 } = await s1('codeSave', { lang: 'python', name: 'stdin dài', code: { py: 'print(1)' }, stdin: 'z'.repeat(30000) });
  assert.equal((await s1('codeGet', { id: id2 })).stdin.length, 20000, 'stdin dài quá 20000 ký tự thì cắt ngắn');
  await s1('codeDelete', { id });
  await s1('codeDelete', { id: id2 });
});
test('Giới hạn 100 bài mỗi người', async () => {
  const ids = [];
  for (let i = 0; i < 100; i++) ids.push((await s2('codeSave', { lang: 'python', name: 'Bài ' + i, code: { py: 'print(' + i + ')' } })).id);
  assert.equal((await s2('codeList')).length, 100);
  await s2.no('codeSave', { lang: 'python', name: 'Bài 101', code: { py: 'print(101)' } });
  for (const id of ids) await s2('codeDelete', { id });
  assert.deepEqual(await s2('codeList'), []);
});
test('Lựa chọn riêng: codePrefs lưu, đọc lại, kiểm tra biên', async () => {
  assert.deepEqual(await s1('codePrefs'), {});
  await s1('codeSavePrefs', { tab: 'sql', splitL: 300, splitR: 500, font: 17 });
  assert.deepEqual(await s1('codePrefs'), { tab: 'sql', splitL: 300, splitR: 500, font: 17 });
  await s1.no('codeSavePrefs', { font: 25 });
  await s1.no('codeSavePrefs', { splitL: 100 });
  await s1('codeSavePrefs', { tab: 'cpp' });
  assert.equal((await s1('codePrefs')).tab, null, 'tab không hợp lệ thì bỏ qua, không lưu');
});
test('codeSolved ghi ngày học chuỗi (tối đa 1 dòng mỗi ngày)', async () => {
  const before = (await s1('streak')).studied;
  assert.equal(before, false);
  const r = await s1('codeSolved', { ref: 'python' });
  assert.match(r.day, /^\d{4}-\d{2}-\d{2}$/);
  const after = await s1('streak');
  assert.equal(after.studied, true);
  assert.ok(after.current >= 1);
  await s1('codeSolved', { ref: 'python' });
  await s1('codeSolved', { ref: 'khac' });
  assert.equal(db.prepare("SELECT count(*) n FROM streak_days WHERE user_id=? AND source='code'").get(u1).n, 1, 'chạy nhiều lần trong ngày vẫn chỉ 1 dòng chuỗi');
  assert.equal(db.prepare("SELECT count(*) n FROM streak_days WHERE user_id=?").get(u2).n, 0, 'học sinh khác không bị ghi chuỗi theo');
});
