/* Phòng code v2 (phần 3): tab SQL — sql.js trong Worker, dữ liệu mẫu,
   lỗi tiếng Việt, giới hạn 1000 dòng, lưu bài theo tài khoản, không có
   API chạy SQL phía máy chủ. Chạy từng file một (tránh đụng cổng). */
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite'; import vm from 'node:vm';
const PORT = 4600 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-codesql-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(B + p, { headers: { cookie: c } }); return f; };
const P = 'matkhau-kiem-thu', admin = client(), s1 = client(), s2 = client(); let u1, u2;
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
async function mkStudent(c, username, name) {
  const { pass } = await admin('createUser', { username, name, role: 'student' });
  await c('login', { username, pass });
  await c('changePassword', { old: pass, pass: P });
  return (await c('me')).id;
}
const samples = () => vm.runInNewContext(readFileSync('public/code/samples.js', 'utf8') + '; CODE_SAMPLES;');
const sqlExplain = () => { const src = readFileSync('public/code/code.js', 'utf8').match(/function sqlExplain\(err\) \{[\s\S]*?\n\}/)?.[0]; assert.ok(src, 'code.js phải có hàm sqlExplain thuần để test được'); return vm.runInNewContext(src + '; sqlExplain;'); };

test('Tab SQL: worker, dữ liệu mẫu, thư viện sql.js đều phục vụ được', async () => {
  for (const p of ['/code/sql-worker.js', '/code/samples.js', '/vendor/sql.js/sql-wasm.js', '/vendor/sql.js/sql-wasm.wasm', '/code/index.html', '/code/code.js', '/code/code.css']) assert.equal((await fetch(B + p)).status, 200, p);
  const js = await (await fetch(B + '/code/code.js')).text();
  assert.ok(js.includes('SQL_MAX_ROWS = 1000'), 'giới hạn hiển thị phải là 1000 dòng');
  assert.ok(js.includes('function sqlExplain'), 'code.js phải có sqlExplain');
  assert.ok(js.includes("codeSolved', { ref: project ? project.id : 'sql' }"), 'chạy SQL thành công phải ghi ngày học chuỗi như Python');
  assert.ok(js.includes("sqlDirty = true") && js.includes('d.changed > 0'), 'chỉ đánh dấu "đã sửa dữ liệu mẫu" khi có dòng thay đổi');
  assert.ok(js.includes('sample: sqlSample'), 'mở worker phải gửi kèm tên mẫu đang chọn (không thì đổi mẫu vẫn chạy dữ liệu cũ)');
  const worker = await (await fetch(B + '/code/sql-worker.js')).text();
  assert.ok(worker.includes('ensure(d.bytes, d.sample)'), 'worker phải nhận tên mẫu khi khởi động');
  const html = await (await fetch(B + '/code/index.html')).text();
  assert.ok(html.includes('id="sqlBox"') && html.includes('id="sqlOut"') && html.includes('id="schema"'), 'trang /code/ phải có hộp SQL, khung kết quả và sơ đồ bảng');
  assert.ok(html.includes('id="btnResetDb"') && html.includes('id="sampleSel"'), 'phải có chọn mẫu + nút khôi phục dữ liệu mẫu');
  assert.ok(!/cdn\.jsdelivr|unpkg\.com|cdnjs/.test(js), 'code.js không gọi CDN');
});

test('Dữ liệu mẫu: seed chạy được, đủ bảng và số dòng (toàn dữ liệu giả)', () => {
  const S = samples();
  assert.deepEqual(Object.keys(S).sort(), ['library', 'scores', 'shop']);
  const counts = {};
  for (const [key, s] of Object.entries(S)) {
    const d = new DatabaseSync(':memory:');
    d.exec('PRAGMA foreign_keys=ON');
    d.exec(s.seed);
    counts[key] = d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(r => r.name).sort();
    const n = t => d.prepare(`SELECT count(*) n FROM "${t}"`).get().n;
    counts[key + ':rows'] = Object.fromEntries(counts[key].map(t => [t, n(t)]));
    d.close();
  }
  assert.deepEqual(counts.library, ['DocGia', 'Muon', 'Sach']);
  assert.deepEqual(counts['library:rows'], { DocGia: 3, Muon: 4, Sach: 6 });
  assert.deepEqual(counts.shop, ['ChiTietDH', 'DonHang', 'KhachHang', 'SanPham']);
  assert.deepEqual(counts['shop:rows'], { ChiTietDH: 4, DonHang: 2, KhachHang: 2, SanPham: 5 });
  assert.deepEqual(counts.scores, ['Diem', 'HocSinh', 'MonHoc']);
  assert.deepEqual(counts['scores:rows'], { Diem: 72, HocSinh: 24, MonHoc: 3 });
  // Truy vấn mẫu kiểu bài học: JOIN + GROUP BY trên dữ liệu điểm.
  const d = new DatabaseSync(':memory:');
  d.exec(S.scores.seed);
  const avg = d.prepare('SELECT Lop, round(avg(Diem), 1) tb FROM Diem JOIN HocSinh USING (MaHS) GROUP BY Lop ORDER BY Lop').all();
  assert.equal(avg.length, 2);
  assert.ok(avg.every(r => r.tb >= 5 && r.tb <= 10), 'điểm trung bình mỗi lớp phải trong 5–10');
  const top = d.prepare('SELECT HoTen FROM HocSinh JOIN Diem USING (MaHS) WHERE MaMH=? ORDER BY Diem DESC LIMIT 1').get('MH01');
  assert.ok(top.HoTen.length > 0);
  d.close();
});

test('sqlExplain: lỗi SQLite thành tiếng Việt, giữ nguyên thông báo gốc', () => {
  const ex = sqlExplain();
  const cases = [
    ['near "SELEC": syntax error', /Lỗi cú pháp gần "SELEC"/, /chính tả/],
    ['near "FROM": syntax error', /Lỗi cú pháp gần "FROM"/, /SELECT/],
    ['syntax error', /Lỗi cú pháp SQL/, /dấu phẩy/],
    ['no such table: Sachh', /Không có bảng "Sachh"/, /Sơ đồ bảng/],
    ['no such column: Giaa', /Không có cột "Giaa"/, /Sơ đồ bảng/],
    ['no such function: SUMM', /Không có hàm "SUMM"/, /SQLite không có hàm này/],
    ['UNIQUE constraint failed: Sach.MaSach', /Trùng giá trị duy nhất ở Sach\.MaSach/, /không thêm trùng/],
    ['NOT NULL constraint failed: Sach.TenSach', /Thiếu giá trị ở cột Sach\.TenSach/, /bắt buộc phải có giá trị/],
    ['FOREIGN KEY constraint failed', /Vi phạm khóa ngoại/, /bảng cha/],
    ['ambiguous column name: MaHS', /mơ hồ/, /ghi rõ tên bảng|TenBang\.MaHS/],
    ['attempt to write a readonly database', /chỉ đọc/, /Khôi phục dữ liệu mẫu/],
    ['cannot start a transaction within a transaction', /giao dịch/, /BEGIN/],
  ];
  for (const [raw, main, hint] of cases) {
    const r = ex(raw);
    assert.match(r.main, main, raw);
    assert.match(r.hint, hint, raw);
  }
  const unknown = ex('database disk image is malformed');
  assert.equal(unknown.main, '');
  assert.equal(unknown.hint, '');
});

test('Không có API chạy SQL phía máy chủ', () => {
  const api = readFileSync('server/api.mjs', 'utf8');
  const defs = [...api.matchAll(/def\('([^']+)'/g)].map(m => m[1]);
  assert.deepEqual(defs.filter(n => /sql/i.test(n)), [], 'không được có action nào tên chứa sql');
  assert.ok(!/execSql|runSql|querySql|runQuery/.test(api), 'không được có tên hàm chạy SQL tùy ý');
  // Máy chủ chỉ chạy SQL cố định của chính nó (qua run/all/one), không bao
  // giờ đưa câu lệnh của học sinh vào db.exec.
  assert.ok(!/db\.exec\(d\.|exec\(d\.sql|exec\(.*sql\)/.test(api), 'không đưa SQL của client vào máy chủ');
});

test('Bài SQL lưu theo tài khoản: tạo, xem, sửa, xóa; học sinh khác không đọc được', async () => {
  await admin('login', { username: 'admin', pass: P });
  await admin('changePassword', { old: P, pass: P + '1' });
  u1 = await mkStudent(s1, 'hs.sql1', 'Học Sinh SQL Một');
  u2 = await mkStudent(s2, 'hs.sql2', 'Học Sinh SQL Hai');
  assert.deepEqual((await s1('codeList')).filter(p => p.lang === 'sql'), []);
  const { id } = await s1('codeSave', { lang: 'sql', name: 'Truy vấn sách', code: { sql: 'SELECT * FROM Sach;' } });
  assert.ok(id);
  const list = (await s1('codeList')).filter(p => p.lang === 'sql');
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Truy vấn sách');
  assert.equal((await s1('codeGet', { id })).code.sql, 'SELECT * FROM Sach;');
  await s1('codeSave', { id, lang: 'sql', name: 'Truy vấn sách (sửa)', code: { sql: 'SELECT TenSach FROM Sach;' } });
  assert.equal((await s1('codeGet', { id })).name, 'Truy vấn sách (sửa)');
  await s2.no('codeGet', { id });
  await s2.no('codeDelete', { id });
  await s1('codeDelete', { id });
  assert.deepEqual((await s1('codeList')).filter(p => p.lang === 'sql'), []);
});

test('codeSave SQL: kiểm tra đầu vào, giới hạn 200 KB, tên cắt 80 ký tự', async () => {
  await s1.no('codeSave', { lang: 'mysql', name: 'x', code: { sql: 'SELECT 1;' } });
  const nonObj = await s1('codeSave', { lang: 'sql', name: '', code: 'SELECT 1;' });
  assert.equal((await s1('codeGet', { id: nonObj.id })).name, 'Bài sql', 'tên trống thì đặt tên mặc định');
  assert.deepEqual((await s1('codeGet', { id: nonObj.id })).code, {}, 'code không phải object thì lưu thành {}');
  await s1('codeDelete', { id: nonObj.id });
  const long = 'x'.repeat(81);
  const { id } = await s1('codeSave', { lang: 'sql', name: long, code: { sql: 'SELECT 1;' } });
  assert.equal((await s1('codeGet', { id })).name.length, 80, 'tên dài quá 80 ký tự thì cắt ngắn');
  const big = 'SELECT ' + 'y'.repeat(210 * 1024);
  await s1.no('codeSave', { lang: 'sql', name: 'quá lớn', code: { sql: big } });
  await s1('codeDelete', { id });
});

test('codePrefs nhớ tab SQL + tỉ lệ chia khung', async () => {
  await s1('codeSavePrefs', { tab: 'sql', splitL: 300, splitR: 500, font: 17 });
  assert.deepEqual(await s1('codePrefs'), { tab: 'sql', splitL: 300, splitR: 500, font: 17 });
});

test('codeSolved với ref SQL ghi ngày học chuỗi (tối đa 1 dòng mỗi ngày)', async () => {
  assert.equal((await s1('streak')).studied, false);
  const r = await s1('codeSolved', { ref: 'sql' });
  assert.match(r.day, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((await s1('streak')).studied, true);
  await s1('codeSolved', { ref: 'sql' });
  await s1('codeSolved', { ref: 'python' });
  assert.equal(db.prepare("SELECT count(*) n FROM streak_days WHERE user_id=? AND source='code'").get(u1).n, 1, 'chạy nhiều lần trong ngày vẫn chỉ 1 dòng chuỗi');
  assert.equal(db.prepare("SELECT count(*) n FROM streak_days WHERE user_id=?").get(u2).n, 0, 'học sinh khác không bị ghi chuỗi theo');
});
