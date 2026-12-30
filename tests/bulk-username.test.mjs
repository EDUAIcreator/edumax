/* Tên đăng nhập hàng loạt — quy tắc mới (họ tên + ngày/tháng sinh).
 * Chạy một file một lúc (không chạy song song với file test khác vì kẹt cổng). */
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { slugName, parseDob, dobText, baseFromName, allocateUsername, dobFromStored, computeRenameAll } from '../server/username.mjs';
const SO = ['Một','Hai','Ba','Bốn','Năm','Sáu','Bảy','Tám','Chín','Mười','Mười Một','Mười Hai','Mười Ba','Mười Bốn','Mười Lăm','Mười Sáu','Mười Bảy','Mười Tám','Mười Chín','Hai Mươi','Hai Mươi Một','Hai Mươi Hai','Hai Mươi Ba','Hai Mươi Bốn','Hai Mươi Lăm','Hai Mươi Sáu','Hai Mươi Bảy','Hai Mươi Tám','Hai Mươi Chín','Ba Mươi','Ba Mươi Một','Ba Mươi Hai','Ba Mươi Ba','Ba Mươi Bốn','Ba Mươi Lăm','Ba Mươi Sáu','Ba Mươi Bảy','Ba Mươi Tám','Ba Mươi Chín','Bốn Mươi','Bốn Mươi Một','Bốn Mươi Hai','Bốn Mươi Ba','Bốn Mươi Bốn','Bốn Mươi Lăm','Bốn Mươi Sáu','Bốn Mươi Bảy','Bốn Mươi Tám','Bốn Mươi Chín','Năm Mươi']; // so bang chu (muc 4: ten hien thi khong duoc chua chu so)

/* ---------- Phần 1: quy tắc tạo tên (không cần máy chủ) ---------- */
test('slugName: Đ/đ, dấu tổ hợp, nhiều dấu cách', () => {
  assert.equal(slugName('Đỗ Duy Bình'), 'doduybinh');
  assert.equal(slugName('Đỗ  Duy   Bình'), 'doduybinh'); // dấu tổ hợp + nhiều khoảng trắng
  assert.equal(slugName('Nguyễn Trung Anh'), 'nguyentrunganh');
  assert.equal(slugName('Đặng Văn Đạt'), 'dangvandat');
  assert.equal(slugName('Trần Thị Mai-Hoa'), 'tranthimaihoa');
});
test('parseDob: dd/mm, d/m, ô ngày Excel; 01/02 không thành 02/01; 31/02 báo lỗi', () => {
  assert.deepEqual(parseDob('11/04/2011').dob, { d: 11, m: 4, y: 2011 });
  assert.deepEqual(parseDob('1/2/2011').dob, { d: 1, m: 2, y: 2011 });
  assert.deepEqual(parseDob('01/02/2011').dob, { d: 1, m: 2, y: 2011 });
  assert.deepEqual(parseDob(44914).dob, { d: 19, m: 12, y: 2022 }); // ô ngày Excel
  assert.deepEqual(parseDob('44914').dob, { d: 19, m: 12, y: 2022 });
  assert.deepEqual(parseDob('29/02/2024').dob, { d: 29, m: 2, y: 2024 });
  assert.ok(parseDob('31/02/2011').error);
  assert.ok(parseDob('29/02/2023').error);
  assert.ok(parseDob('11-13-2011').error); // tháng 13 không tồn tại
  assert.ok(parseDob('11/04/11').error); // năm phải đủ 4 chữ số
  assert.equal(parseDob('').dob, null);
  assert.equal(dobText({ d: 7, m: 8, y: 2010 }), '07/08/2010');
});
test('baseFromName: họ tên + ddmm; tên rất dài rút chữ đệm, giữ họ tên + ngày sinh, tối đa 40', () => {
  assert.equal(baseFromName('Đỗ Duy Bình', { d: 11, m: 4, y: 2011 }), 'doduybinh1104');
  assert.equal(baseFromName('Nguyễn Trung Anh', { d: 7, m: 8, y: 2010 }), 'nguyentrunganh0708');
  const long = baseFromName('Nguyễn Thị Thu Hằng Thanh Hương Lan Phương Thảo', { d: 1, m: 1, y: 2011 });
  assert.ok(long.length <= 40, long);
  assert.ok(long.endsWith('thao0101'), long); // giữ tên + ngày sinh
  assert.ok(long.startsWith('nguyen'), long); // giữ họ
  const veryLong = baseFromName('Nguyễn Thị Thu Hằng Thanh Hương Lan Phương Thảo Mai Đào Hồng Nhung', { d: 1, m: 1, y: 2011 });
  assert.ok(veryLong.length <= 40 && veryLong.endsWith('0101'), veryLong);
});
test('allocateUsername: trùng thì thêm năm, rồi -2; thiếu ngày sinh thì lỗi, không tạo', () => {
  const free = () => false;
  assert.deepEqual(allocateUsername({ base: 'doduybinh1104', dob: { d: 11, m: 4, y: 2011 }, isTaken: free }), { username: 'doduybinh1104', notes: [] });
  const taken = new Set(['doduybinh1104']);
  assert.deepEqual(allocateUsername({ base: 'doduybinh1104', dob: { d: 11, m: 4, y: 2011 }, isTaken: u => taken.has(u) }).username, 'doduybinh110411');
  taken.add('doduybinh110411');
  assert.deepEqual(allocateUsername({ base: 'doduybinh1104', dob: { d: 11, m: 4, y: 2011 }, isTaken: u => taken.has(u) }).username, 'doduybinh110411-2');
  assert.equal(allocateUsername({ base: 'nguyenvanan', dob: null, isTaken: free }).error, 'Thiếu ngày sinh — tên đăng nhập phải kèm ngày tháng sinh');
  assert.equal(allocateUsername({ base: 'an', dob: null, isTaken: free }).error, 'Thiếu ngày sinh — tên đăng nhập phải kèm ngày tháng sinh');
});
test('dobFromStored: object, dd/mm/yyyy, ISO, số Excel; rác thì null', () => {
  assert.deepEqual(dobFromStored({ d: 11, m: 4, y: 2011 }), { d: 11, m: 4, y: 2011 });
  assert.deepEqual(dobFromStored('11/04/2011'), { d: 11, m: 4, y: 2011 });
  assert.deepEqual(dobFromStored('2011-04-11'), { d: 11, m: 4, y: 2011 });
  assert.deepEqual(dobFromStored(44914), { d: 19, m: 12, y: 2022 });
  assert.equal(dobFromStored(null), null);
  assert.equal(dobFromStored(''), null);
  assert.equal(dobFromStored('31/02/2011'), null);
  assert.equal(dobFromStored('không phải ngày'), null);
});

/* ---------- Phần 1: API xem trước + tạo (máy chủ thật, DATA_DIR tạm) ---------- */
const PORT = 4300 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-bulkuser-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), C = client(); let clsA, clsB;
const R8 = (name, dob = '11/10/2011', u = '', p = '', c = '10A1') => [name, dob, 'Nam', c, 'Trường THPT Xuân Giang', u, '', p];
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
test('chuẩn bị: quản trị + 2 giáo viên + 2 lớp', async () => {
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  for (const [c, name] of [[A, 'GV A'], [C, 'GV C']]) {
    const { pass } = await admin('createUser', { username: 'gv.' + name.slice(-1).toLowerCase(), name, role: 'teacher' });
    await c('login', { username: 'gv.' + name.slice(-1).toLowerCase(), pass }); await c('changePassword', { old: pass, pass: P }); await c('login', { username: 'gv.' + name.slice(-1).toLowerCase(), pass: P });
  }
  clsA = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  clsB = (await C('saveClass', { name: '10A2', grade: 10 })).id;
});
test('xem trước: cùng tên khác ngày sinh; cùng ngày tháng khác năm; trùng hoàn toàn', async () => {
  const pv = await A('bulkStudents', { class_id: clsA, rows: [R8('Đỗ Duy Bình', '11/04/2011'), R8('Đỗ Duy Bình', '11/04/2012'), R8('Đỗ Duy Bình', '11/04/2011'), R8('Đỗ Duy Bình', '11/04/2011')] });
  assert.deepEqual(pv.rows.map(r => r.username), ['doduybinh1104', 'doduybinh110412', 'doduybinh110411', 'doduybinh110411-2']);
  assert.deepEqual(pv.rows.map(r => r.err || ''), ['', '', '', '']);
  assert.ok(pv.rows[1].notes.join(' ').includes('năm sinh'), 'dòng 2 ghi lý do thêm năm');
  assert.ok(pv.rows[3].notes.join(' ').includes('-2'), 'dòng 4 ghi lý do thêm số');
});
test('thiếu ngày sinh: dòng lỗi, không tạo; ngày 31/02 báo lỗi, không tự đoán', async () => {
  const pv = await A('bulkStudents', { class_id: clsA, rows: [R8('Nguyễn Văn An', ''), R8('Lê Thị Bình', '31/02/2011'), R8('Phạm Quốc Cường', '01/02/2011')] });
  assert.equal(pv.rows[0].username, '');
  assert.equal(pv.rows[0].err, 'Thiếu ngày sinh — tên đăng nhập phải kèm ngày tháng sinh');
  assert.ok(pv.rows[1].err, '31/02 phải lỗi');
  assert.equal(pv.rows[2].username, 'phamquoccuong0102'); // 01/02 = 1 tháng 2, không phải 2 tháng 1
  assert.equal(pv.rows[2].dob, '01/02/2011');
  await A.no('bulkStudents', { class_id: clsA, rows: [R8('Nguyễn Văn An', '')], confirm: true }); // còn dòng lỗi thì không tạo tài khoản nào
});
test('kiểu tên "chỉ họ tên" đã bỏ: gửi mode name thì tính như họ tên + ngày sinh; "lấy từ file" ưu tiên ô đã điền', async () => {
  const pvName = await A('bulkStudents', { class_id: clsA, mode: 'name', rows: [R8('Đỗ Duy Bình', '11/04/2011')] });
  assert.equal(pvName.rows[0].username, 'doduybinh1104'); // mode name không còn, mọi tên đều kèm ngày sinh
  const pvFile = await A('bulkStudents', { class_id: clsA, mode: 'file', rows: [R8('Đỗ Duy Bình', '11/04/2011', 'binh.cu'), R8('Trần Văn Dũng', '05/05/2011')] });
  assert.equal(pvFile.rows[0].username, 'binh.cu');
  assert.equal(pvFile.rows[1].username, 'tranvandung0505'); // trống thì tính theo quy tắc mặc định
});
test('tạo thật + hai giáo viên bấm cùng lúc không trùng', async () => {
  const b = await A('bulkStudents', { class_id: clsA, rows: [R8('Đỗ Duy Bình', '11/04/2011'), R8('Nguyễn Trung Anh', '07/08/2010')], confirm: true });
  assert.deepEqual(b.rows.map(r => r.username), ['doduybinh1104', 'nguyentrunganh0708']);
  assert.ok(b.rows.every(r => r.pass && r.pass.length === 12));
  assert.equal(db.prepare("SELECT must_change FROM users WHERE username='doduybinh1104'").get().must_change, 1);
test('hai giáo viên bấm cùng lúc: không trùng tên; người sau được hỏi "cùng một em?" rồi tạo mới', async () => {
  const rows = [R8('Lê Minh Quân', '03/03/2011')];
  const rowsC = [R8('Lê Minh Quân', '03/03/2011', '', '', '10A2')];
  const [rA, rC] = await Promise.allSettled([
    A('bulkStudents', { class_id: clsA, rows, confirm: true }),
    C('bulkStudents', { class_id: clsB, rows: rowsC, confirm: true }),
  ]);
  const created = [];
  for (const r of [rA, rC]) if (r.status === 'fulfilled') created.push(r.value.rows[0].username);
  const pending = [rA, rC].findIndex(r => r.status === 'rejected');
  if (pending >= 0) { // Người sau thấy tài khoản vừa tạo → bị hỏi "cùng một em?", chọn tạo mới
    assert.match(String([rA, rC][pending].reason), /chưa chọn/);
    const retry = pending === 0
      ? await A('bulkStudents', { class_id: clsA, rows, createNew: [0], confirm: true })
      : await C('bulkStudents', { class_id: clsB, rows: rowsC, createNew: [0], confirm: true });
    created.push(retry.rows[0].username);
  }
  assert.deepEqual(created.sort(), ['leminhquan0303', 'leminhquan030311']);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE username LIKE 'leminhquan0303%'").get().n, 2);
});
});
test('cùng họ tên + ngày sinh với học sinh đã có: hỏi "cùng một em?", thêm vào lớp hoặc tạo mới', async () => {
  // Đỗ Duy Bình đã có ở 10A1 (lớp của GV A). GV A xem trước ở lớp 10A2 của mình? 10A2 là lớp của GV C — dùng lớp mới của GV A.
  const clsA2 = (await A('saveClass', { name: '10A3', grade: 10 })).id;
  const pv = await A('bulkStudents', { class_id: clsA2, rows: [R8('Đỗ Duy Bình', '11/04/2011', '', '', '10A3')] });
  assert.equal(pv.rows[0].username, 'doduybinh110411'); // tên mới gợi ý (đã thêm năm)
  assert.ok(pv.rows[0].same, 'phải hỏi cùng một em');
  assert.equal(pv.rows[0].same.username, 'doduybinh1104');
  assert.equal(pv.rows[0].same.name, 'Đỗ Duy Bình'); // GV lớp mình thấy chi tiết
  assert.deepEqual(pv.rows[0].same.classes, ['10A1']);
  // GV C (không dạy lớp 10A1) chỉ thấy tên đăng nhập đã được dùng, không thấy tên/lớp
  const pvC = await C('bulkStudents', { class_id: clsB, rows: [R8('Đỗ Duy Bình', '11/04/2011', '', '', '10A2')] });
  assert.ok(pvC.rows[0].same && pvC.rows[0].same.detail === false);
  assert.equal(pvC.rows[0].same.name, null);
  assert.deepEqual(pvC.rows[0].same.classes, []);
  // GV A chọn "thêm vào lớp": không tạo tài khoản mới, học sinh cũ vào 10A3
  const nBefore = db.prepare("SELECT COUNT(*) n FROM users WHERE role='student'").get().n;
  const linked = await A('bulkStudents', { class_id: clsA2, rows: [R8('Đỗ Duy Bình', '11/04/2011', '', '', '10A3')], link: [{ i: 0, id: pv.rows[0].same.id }], confirm: true });
  assert.equal(linked.rows[0].linked, true);
  assert.equal(linked.rows[0].username, 'doduybinh1104');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE role='student'").get().n, nBefore);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM members WHERE class_id=? AND user_id=?").get(clsA2, pv.rows[0].same.id).n, 1);
  // GV A chọn "tạo mới" cho em trùng tên khác: tạo tài khoản mới với tên đã thêm năm
  const created = await A('bulkStudents', { class_id: clsA2, rows: [R8('Đỗ Duy Bình', '11/04/2011', '', '', '10A3')], createNew: [0], confirm: true });
  assert.equal(created.rows[0].username, 'doduybinh110411');
  assert.equal(created.rows[0].linked, undefined);
});
test('mẫu 2 cột cũ vẫn dùng được (tên do giáo viên gõ, không có cột ngày sinh nên không cần ngày sinh)', async () => {
  const b = await A('bulkStudents', { class_id: clsA, rows: [['hs.cu', 'Học Sinh Cũ'], ['hs.moi', 'Học Sinh Mới']], confirm: true });
  assert.deepEqual(b.rows.map(r => r.username), ['hs.cu', 'hs.moi']);
});

/* ---------- Phần 3: mật khẩu ---------- */
test('mật khẩu tạm không được là ngày sinh, tên đăng nhập, họ tên; mật khẩu chung từ file được phép (Chloe 22:55)', async () => {
  const pv = await A('bulkStudents', { class_id: clsA, rows: [
    R8('Hoàng Văn Nam', '11/10/2011', '', '11102011'),
    R8('Hoàng Văn Nam', '11/10/2011', 'nam.hoang', 'nam.hoang'),
    R8('Hoàng Văn Nam', '11/10/2011', '', 'hoangvannam'),
    R8('Trần Thị Lan', '02/02/2011', '', 'matkhau-chung-1'),
    R8('Trần Thị Hoa', '03/03/2011', '', 'matkhau-chung-1'),
  ] });
  assert.deepEqual(pv.rows.map(r => r.err || ''), [
    'Mật khẩu tạm không được là ngày sinh',
    'Mật khẩu tạm không được trùng tên đăng nhập',
    'Mật khẩu tạm không được là họ tên',
    '',
    '',
  ]);
  await A.no('bulkStudents', { class_id: clsA, rows: [R8('Hoàng Văn Nam', '11/10/2011', '', '11102011')], confirm: true });
  // 3 em cùng một mật khẩu trong file → cả 3 tạo được với đúng mật khẩu đó
  const b3 = await A('bulkStudents', { class_id: clsA, rows: [
    R8('Trần Thị Lan', '02/02/2011', '', 'matkhau-chung-1'),
    R8('Trần Thị Hoa', '03/03/2011', '', 'matkhau-chung-1'),
    R8('Phạm Văn Chung', '04/04/2011', '', 'matkhau-chung-1'),
  ], confirm: true });
  assert.deepEqual(b3.rows.map(r => r.pass), ['matkhau-chung-1', 'matkhau-chung-1', 'matkhau-chung-1']);
  assert.deepEqual(b3.rows.map(r => r.username), ['tranthilan0202', 'tranthihoa0303', 'phamvanchung0404']);
  // Mật khẩu chung nhưng trùng ngày sinh của một em → chỉ em đó lỗi, em kia vẫn qua (lệnh cấm kia vẫn giữ)
  const pv2 = await A('bulkStudents', { class_id: clsA, rows: [
    R8('Hoàng Văn Nam', '11/10/2011', '', '11102011'),
    R8('Ngô Văn Khác', '05/05/2011', '', '11102011'),
  ] });
  assert.deepEqual(pv2.rows.map(r => r.err || ''), ['Mật khẩu tạm không được là ngày sinh', '']);
  // Trống mật khẩu → hệ thống tạo ngẫu nhiên riêng từng em, không trùng nhau
  const b = await A('bulkStudents', { class_id: clsA, rows: [R8('Bùi Quốc Anh', '04/04/2011'), R8('Bùi Quốc Bảo', '05/05/2011')], confirm: true });
  assert.equal(b.rows[0].pass.length, 12);
  assert.equal(b.rows[1].pass.length, 12);
  assert.notEqual(b.rows[0].pass, b.rows[1].pass);
});
test('mật khẩu tạm bắt buộc đổi khi đăng nhập lần đầu', async () => {
  const mk = await A('bulkStudents', { class_id: clsA, rows: [R8('Đinh Thị Hà', '20/09/2011')], confirm: true });
  const s = client();
  await s('login', { username: mk.rows[0].username, pass: mk.rows[0].pass });
  assert.equal((await s('me')).must, true);
  assert.match(await s.no('classes', {}), /đổi mật khẩu/);
  await s('changePassword', { old: mk.rows[0].pass, pass: 'mat-khau-moi-123' });
  assert.equal((await s('me')).must, false);
  assert.ok(await s('classes', {}));
});
test('chặn dò mật khẩu theo từng tài khoản, không khóa cả trường (chung IP)', async () => {
  const mk = await A('bulkStudents', { class_id: clsA, rows: [R8('Vũ Đức Khoa', '15/06/2011')], confirm: true });
  const bad = client();
  for (let i = 0; i < 10; i++) { await bad.no('login', { username: mk.rows[0].username, pass: 'sai-mat-khau' }); assert.equal(bad.status, 401); }
  await bad.no('login', { username: mk.rows[0].username, pass: 'sai-mat-khau' });
  assert.equal(bad.status, 429); // lần thứ 11: khóa tài khoản này
  const ok = client(); // tài khoản khác, cùng IP (localhost) vẫn đăng nhập được
  await ok('login', { username: 'gv.a', pass: P });
  assert.equal((await ok('me')).username, 'gv.a');
});
test('50 em một đợt: tạo đủ 50, tên duy nhất', async () => {
  const rows = Array.from({ length: 50 }, (_, i) => R8(`Học Sinh ${SO[i]}`, `${String((i % 28) + 1).padStart(2, '0')}/0${(i % 9) + 1}/2011`, '', '', '10A2'));
  const b = await C('bulkStudents', { class_id: clsB, rows, confirm: true });
  assert.equal(b.rows.length, 50);
  assert.equal(new Set(b.rows.map(r => r.username)).size, 50);
  assert.ok(b.rows.every(r => !r.err));
});

/* ---------- Phần 4: đổi tên hàng loạt (chỉ đổi em đã có ngày sinh lưu) ---------- */
test('đổi tên hàng loạt: thiếu ngày sinh thì không đổi, liệt kê riêng; có ngày sinh lưu thì đổi + hoàn tác', async () => {
  // Đơn vị: computeRenameAll dùng ngày sinh ĐÃ LƯU (khi phần lưu ngày sinh xong, renamePreview truyền dob vào đây)
  const unit = computeRenameAll([
    { id: 'u1', name: 'Đỗ Duy Bình', username: 'hs.binh', dob: { d: 11, m: 4, y: 2011 } },
    { id: 'u2', name: 'Đỗ Duy Bình', username: 'hs.binh2', dob: { d: 11, m: 4, y: 2011 } },
    { id: 'u3', name: 'Đỗ Duy Bình', username: 'doduybinh1104', dob: { d: 11, m: 4, y: 2011 } },
    { id: 'u4', name: 'Nguyễn Văn An', username: 'hs.an' }, // thiếu ngày sinh
    { id: 'u5', name: 'Trần Thị Lan', username: 'hs.lan', dob: '2011-03-05' }, // ISO
  ], () => false);
  assert.deepEqual(unit.map(r => r.newUsername), ['doduybinh1104', 'doduybinh110411', 'doduybinh110411-2', 'hs.an', 'tranthilan0503']);
  assert.deepEqual(unit.map(r => r.changed), [true, true, true, false, true]);
  assert.equal(unit[3].needsDob, true);
  assert.equal(unit[3].missingDob, true);
  assert.equal(unit[4].needsDob, false);
  // API: học sinh tạo qua bulkStudents đã có ngày sinh LƯU (từ commit
  // 06e4444) nên được tính tên mới và giữ nguyên tên hiện tại; chỉ 6 em
  // không có ngày sinh lưu — 2 em từ định dạng 2 cột + 4 em tạo bằng
  // createUser — rơi vào nhóm cần bổ sung. (Trước khi có cột dob lưu thì
  // mọi em đều thiếu.)
  const mk = async (username, name) => { await admin('createUser', { username, name, role: 'student' }); };
  await mk('hs.lananh', 'Vũ Thị Lan Anh');
  await mk('lananh.cu', 'Vũ Thị Lan Anh');
  await mk('hs.ducanh', 'Phạm Đức Anh');
  await mk('lythuthao', 'Lý Thu Thảo');
  await A('addMembers', { class_id: clsA, names: ['hs.lananh'] }); // kiểm tra giữ nguyên lớp
  const pv = await admin('renamePreview', {});
  assert.ok(pv.total > 0);
  assert.equal(pv.changed, 0);
  assert.equal(pv.needsDob, 6);
  assert.deepEqual(pv.rows.filter(r => r.needsDob).map(r => r.oldUsername).sort(), ['hs.cu', 'hs.ducanh', 'hs.lananh', 'hs.moi', 'lananh.cu', 'lythuthao']);
  const lan = pv.rows.filter(r => r.name === 'Vũ Thị Lan Anh');
  assert.equal(lan.length, 2);
  assert.ok(lan.every(r => r.needsDob && r.newUsername === r.oldUsername && r.changed === false));
  assert.ok(lan.some(r => r.classes.includes('10A1')));
  assert.ok(!pv.rows.some(r => r.oldUsername === 'gv.a'), 'giáo viên không có trong danh sách');
  await A.no('renamePreview', {}); // giáo viên không được xem trước
  // Cơ chế áp dụng + hoàn tác (gửi tên mới như bản xem trước sẽ trả khi đã có ngày sinh lưu)
  const passBefore = db.prepare("SELECT pass FROM users WHERE username='hs.lananh'").get().pass;
  const lanIds = lan.map(r => r.id);
  const ap = await admin('renameApply', { rows: [{ id: lanIds[0], newUsername: 'vuthilananh' }, { id: lanIds[1], newUsername: 'vuthilananh-2' }], confirm: true });
  assert.equal(ap.applied.length, 2);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE username='vuthilananh'").get().n, 1);
  assert.equal(db.prepare("SELECT pass FROM users WHERE username='vuthilananh'").get().pass, passBefore); // mật khẩu giữ nguyên
  assert.equal(db.prepare("SELECT COUNT(*) n FROM members WHERE user_id=(SELECT id FROM users WHERE username='vuthilananh') AND class_id=?").get(clsA).n, 1); // lớp giữ nguyên
  assert.ok(db.prepare("SELECT COUNT(*) n FROM notices WHERE user_id=(SELECT id FROM users WHERE username='vuthilananh') AND kind='account'").get().n >= 1); // học sinh nhận thông báo
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE username='hs.lananh'").get().n, 0); // tên cũ được giải phóng
  const hist = await admin('renameHistory', {});
  assert.ok(hist.some(h => h.batch_id === ap.batch_id && h.count === ap.applied.length));
  const un = await admin('renameUndo', { batch_id: ap.batch_id });
  assert.equal(un.restored.length, 2);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE username='hs.lananh'").get().n, 1);
  assert.equal((await admin('renameUndo', { batch_id: ap.batch_id })).restored.length, 0); // hoàn tác lần 2 không còn gì
});
