// Xuất danh sách tài khoản theo lớp (tính năng 4): xlsx nhiều sheet +
// API exportAccounts / exportAccountsReissue — chỉ dữ liệu tự tạo.
// Chạy một file một mình: node --test tests/xuat-tai-khoan.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { randomUUID } from 'node:crypto'; import { DatabaseSync } from 'node:sqlite';
import { xlsx, xlsxSheets, sheetNames } from '../public/js/xlsx.js';
import { unzip } from '../server/docx.mjs';
import { hash } from '../server/auth.mjs';

/* ---------- Bộ tạo xlsx nhiều sheet (không cần máy chủ) ---------- */
const xml = (b, n) => unzip(Buffer.from(b)).get(n)().toString();
const COLS = [
  { title: 'Họ tên', width: 30 }, { title: 'Ngày sinh', width: 14, type: 'date', center: true },
  { title: 'Giới tính', width: 10, center: true }, { title: 'Lớp', width: 14 },
  { title: 'Trường học', width: 28 }, { title: 'Email / tên đăng nhập', width: 20, type: 'mono' },
  { title: 'SĐT hoặc Email phụ huynh', width: 22 }, { title: 'Mật khẩu tạm', width: 18, type: 'mono' },
];
const ROW = (n, cls, pass = '') => [`Học Sinh ${n}`, '11/10/2011', '', cls, 'THPT Xuân Giang', `hs.${n}`, '', pass];
test('xlsx nhiều sheet: tên sheet duy nhất, dưới 31 ký tự, tên lớp dài cắt gọn', () => {
  const names = sheetNames(['10A1', '10A1', 'Lớp học rất dài vượt quá ba mươi mốt ký tự cho phép', 'Lớp học rất dài vượt quá ba mươi mốt ký tự cho phép', '', '10/A*1?']);
  assert.deepEqual(names, ['10A1', '10A1 (2)', 'Lớp học rất dài vượt quá ba mươ', 'Lớp học rất dài vượt quá ba (2)', 'Danh sách', '10 A 1']);
  assert.ok(names.every(n => n.length <= 31 && n.length > 0), 'mọi tên sheet đều 1..31 ký tự');
  assert.equal(new Set(names).size, names.length, 'không trùng tên sheet');
});
test('xlsx nhiều sheet: 3 sheet (1 sheet trống chỉ có tiêu đề), đọc lại được từng sheet', () => {
  const b = xlsxSheets({ sheets: [
    { sheet: '10A1', columns: COLS, rows: [ROW(1, '10A1'), ROW(2, '10A1')] },
    { sheet: '10A2', columns: COLS, rows: [] },
    { sheet: '10A1', columns: COLS, rows: [ROW(3, '10A1')] },
  ] });
  const z = unzip(Buffer.from(b));
  assert.deepEqual([...z.keys()].filter(k => k.startsWith('xl/worksheets/')).sort(), ['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/worksheets/sheet3.xml']);
  const wb = xml(b, 'xl/workbook.xml');
  assert.deepEqual([...wb.matchAll(/<sheet name="([^"]+)"/g)].map(m => m[1]), ['10A1', '10A2', '10A1 (2)']);
  const s1 = xml(b, 'xl/worksheets/sheet1.xml'), s2 = xml(b, 'xl/worksheets/sheet2.xml');
  assert.equal((s1.match(/<row /g) || []).length, 3, 'sheet 10A1: tiêu đề + 2 em');
  assert.equal((s2.match(/<row /g) || []).length, 1, 'sheet trống: chỉ tiêu đề');
  assert.match(s1, /Họ tên/); assert.match(s1, /Mật khẩu tạm/);
  assert.match(wb, /localSheetId="1"/, 'mỗi sheet có FilterDatabase + Print_Titles riêng');
});
test('xlsx một sheet: vẫn đúng 6 thành phần như trước (không vỡ xuất cũ)', () => {
  const b = xlsx({ sheet: 'Danh sách', columns: COLS, rows: [ROW(1, '10A1')] });
  assert.deepEqual([...unzip(Buffer.from(b)).keys()].sort(), ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml'].sort());
});

/* ---------- Máy chủ thử (dữ liệu tự tạo) ---------- */
const PORT = 4400 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-xuattk-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Btea = client();
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
const S = {};
let clsA1, clsA2, clsA3, clsA4, clsA5, clsA6, clsBig, clsB1;
let hsA1 = [], hsA2 = [];
const b64 = r => Buffer.from(r.xlsx, 'base64');
const namesOf = r => [...xml(b64(r), 'xl/workbook.xml').matchAll(/<sheet name="([^"]+)"/g)].map(m => m[1]);
const rowsOf = (r, n) => (xml(b64(r), `xl/worksheets/sheet${n}.xml`).match(/<row /g) || []).length;
const sheetText = (r, n) => xml(b64(r), `xl/worksheets/sheet${n}.xml`);
/* Ô dạng chuỗi trong sheet: { hàng: { cột: giá trị } } (ô trống không có <t>). */
const cellsOf = (r, n) => {
  const s = sheetText(r, n), out = {};
  for (const m of s.matchAll(/<c r="([A-Z]+)(\d+)"[^>]*?(?:\/>|><is><t[^>]*>([^<]*)<\/t><\/is><\/c>)/g)) {
    const [, col, row, val] = m;
    (out[+row] ||= {})[col] = val ?? '';
  }
  return out;
};
const passOf = (r, n) => Object.entries(cellsOf(r, n)).filter(([row, c]) => +row > 1 && c.H).map(([row, c]) => [+row, c.H]);
const mk8 = (name, dob, cls) => [name, dob, 'Nữ', cls, 'THPT Xuân Giang', '', '', ''];
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  for (const [c, u, name] of [[A, 'gv.a', 'GV A'], [Btea, 'gv.b', 'GV B']]) { const { pass } = await admin('createUser', { username: u, name, role: 'teacher' }); await loginAs(c, u, pass); }
  clsA1 = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  clsA2 = (await A('saveClass', { name: '10A2', grade: 10 })).id;
  clsA3 = (await A('saveClass', { name: '10A3', grade: 10 })).id;
  clsA4 = (await A('saveClass', { name: '10A4', grade: 10 })).id;
  clsA5 = (await A('saveClass', { name: '10A5', grade: 10 })).id;
  clsA6 = (await A('saveClass', { name: '10A6', grade: 10 })).id;
  clsBig = (await A('saveClass', { name: '10A7', grade: 10 })).id;
  clsB1 = (await Btea('saveClass', { name: '11B1', grade: 11 })).id;
  const mk = async (rows, classId) => { const r = await A('bulkStudents', { class_id: classId, rows, confirm: true }); return r.rows; };
  hsA1 = await mk([mk8('Nguyễn Văn An', '11/10/2011', '10A1'), mk8('Trần Thị Bình', '12/10/2011', '10A1'), mk8('Lê Văn Cường', '13/10/2011', '10A1')], clsA1);
  hsA2 = await mk([mk8('Phạm Thị Dung', '14/10/2011', '10A2'), mk8('Hoàng Văn Em', '15/10/2011', '10A2')], clsA2);
  await mk([mk8('Vũ Thị Gái', '16/10/2011', '10A4')], clsA4);
  await mk([mk8('Đỗ Văn Hậu', '17/10/2011', '10A5')], clsA5);
  await mk([mk8('Bùi Thị Ích', '18/10/2011', '10A6')], clsA6);
  await Btea('bulkStudents', { class_id: clsB1, rows: [mk8('Ngô Văn Khoa', '19/10/2011', '11B1'), mk8('Lý Thị Lan', '20/10/2011', '11B1')], confirm: true });
  // 1 em lớp 10A1 đã từng đăng nhập (đổi mật khẩu tạm xong); còn lại chưa từng đăng nhập.
  S.hs1 = client(); await loginAs(S.hs1, hsA1[0].username, hsA1[0].pass);
  // Lớp 236 em: chèn trực tiếp (nhanh) — vẫn qua đúng bảng users/members.
  // Băm một lần rồi dùng chung cho cả lớp (chỉ để kiểm thử tốc độ xuất;
  // mật khẩu thật của từng em vẫn do máy chủ tạo riêng khi cấp lại).
  const H = hash('mat-khau-tam-xyz');
  const insU = db.prepare(`INSERT INTO users(id,username,name,role,status,pass,must_change,dob,created) VALUES(?,?,?,?,?,?,?,?,?)`);
  const insM = db.prepare(`INSERT INTO members VALUES(?,?,'active',?)`);
  for (let i = 1; i <= 236; i++) {
    const id = randomUUID();
    insU.run(id, `hs.big${String(i).padStart(3, '0')}`, `Học Sinh Lớn ${i}`, 'student', 'active', H, 1, '2009-05-06', Date.now());
    insM.run(clsBig, id, Date.now());
  }
  // 1 tài khoản chờ duyệt, chưa vào lớp nào (để lọc theo trạng thái).
  db.prepare(`INSERT INTO users(id,username,name,role,status,pass,must_change,created) VALUES(?,?,?,?,?,?,?,?)`)
    .run(randomUUID(), 'hs.cho-duyet', 'Học Sinh Chờ Duyệt', 'student', 'pending', hash('mat-khau-tam-xyz'), 0, Date.now());
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('xuất 1 lớp: đúng mẫu 8 cột, cột Mật khẩu tạm trống, đủ học sinh + giáo viên lớp', async () => {
  const r = await admin('exportAccounts', { class_ids: [clsA1] });
  assert.equal(r.total, 4, '3 học sinh + giáo viên lớp');
  assert.deepEqual(namesOf(r), ['10A1']);
  assert.equal(rowsOf(r, 1), 5, 'tiêu đề + 4 tài khoản');
  const s = sheetText(r, 1);
  for (const h of ['Họ tên', 'Ngày sinh', 'Giới tính', 'Lớp', 'Trường học', 'Email / tên đăng nhập', 'SĐT hoặc Email phụ huynh', 'Mật khẩu tạm']) assert.ok(s.includes(h), 'thiếu cột ' + h);
  assert.deepEqual(passOf(r, 1), [], 'xuất thường: cột Mật khẩu tạm phải trống');
  assert.ok(s.includes('Nguyễn Văn An') && s.includes('GV A'), 'thiếu học sinh hoặc giáo viên lớp');
  assert.match(s, /<c r="B\d+" s="6"><v>\d+<\/v><\/c>/, 'ngày sinh phải lưu dạng ngày Excel (cột B)');
});
test('xuất 6 lớp: mỗi lớp một sheet; gộp thì một sheet; lớp trống chỉ có tiêu đề', async () => {
  const ids = [clsA1, clsA2, clsA3, clsA4, clsA5, clsA6];
  const split = await admin('exportAccounts', { class_ids: ids, split: true });
  assert.deepEqual(namesOf(split), ['10A1', '10A2', '10A3', '10A4', '10A5', '10A6']);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(n => rowsOf(split, n)), [5, 4, 2, 3, 3, 3], 'mỗi sheet: tiêu đề + học sinh + giáo viên lớp');
  const merged = await admin('exportAccounts', { class_ids: ids, split: false });
  assert.deepEqual(namesOf(merged), ['Danh sách tài khoản']);
  assert.equal(merged.total, 9, '8 học sinh + 1 giáo viên (gộp không đếm trùng)');
  assert.equal(rowsOf(merged, 1), 10, 'tiêu đề + 9 tài khoản');
  assert.deepEqual(merged.per_class.map(c => [c.name, c.count]), [['10A1', 4], ['10A2', 3], ['10A3', 1], ['10A4', 2], ['10A5', 2], ['10A6', 2]]);
});
test('xuất 236 em: đủ hàng, mở lại được, tên sheet đúng', async () => {
  const r = await admin('exportAccounts', { class_ids: [clsBig] });
  assert.equal(r.total, 237, '236 học sinh + giáo viên lớp');
  assert.deepEqual(namesOf(r), ['10A7']);
  assert.equal(rowsOf(r, 1), 238, 'tiêu đề + 237 tài khoản');
  assert.ok(sheetText(r, 1).includes('Học Sinh Lớn 236'));
});
test('lọc: khối, vai trò, trạng thái, chưa từng đăng nhập', async () => {
  const g10 = await admin('exportAccounts', { grade: 10 });
  assert.equal(g10.total, 245, 'khối 10: 244 học sinh + giáo viên A (không có lớp 11B1)');
  assert.ok(!sheetText(g10, 1).includes('Ngô Văn Khoa'), 'lọc khối phải loại lớp 11');
  const stu = await admin('exportAccounts', { grade: 10, role: 'student' });
  assert.equal(stu.total, 244, 'chỉ học sinh khối 10');
  const never = await admin('exportAccounts', { class_ids: [clsA1], never: true });
  assert.equal(never.total, 2, 'lớp 10A1 chỉ còn 2 em chưa từng đăng nhập (1 em đã đăng nhập)');
  const pend = await admin('exportAccounts', { status: 'pending' });
  assert.equal(pend.total, 1, 'chỉ tài khoản chờ duyệt');
  assert.ok(sheetText(pend, 1).includes('Học Sinh Chờ Duyệt'));
});
test('phân quyền: giáo viên khác bị 403, giáo viên chỉ xuất được lớp mình, học sinh bị 403', async () => {
  await Btea('exportAccounts', { class_ids: [clsA1] }, { err: 1 });
  assert.equal(Btea.status, 403, 'giáo viên B xuất lớp của giáo viên A phải bị 403');
  const mine = await Btea('exportAccounts', { class_ids: [clsB1] });
  assert.equal(mine.total, 3, 'giáo viên B xuất được lớp mình (2 học sinh + chính mình)');
  await Btea('exportAccounts', { class_ids: ['khong-co-lop-nay'] }, { err: 1 });
  assert.equal(Btea.status, 404, 'lớp không tồn tại → 404');
  await S.hs1('exportAccounts', { class_ids: [clsA1] }, { err: 1 });
  assert.equal(S.hs1.status, 403, 'học sinh không được xuất');
  await Btea('exportAccountsReissue', { class_ids: [clsA1], confirm: true }, { err: 1 });
  assert.equal(Btea.status, 403, 'giáo viên B cũng không được cấp lại mật khẩu lớp của A');
});
test('cấp lại mật khẩu: thiếu xác nhận bị từ chối; mặc định chỉ em chưa từng đăng nhập; mật khẩu cũ mất tác dụng', async () => {
  await admin('exportAccountsReissue', { class_ids: [clsA2] }, { err: 1 });
  assert.ok(admin.status >= 400, 'thiếu confirm:true phải bị từ chối');
  const prev = await admin('exportAccountsReissuePreview', { class_ids: [clsA2] });
  assert.deepEqual([prev.total, prev.reissue, prev.kept], [2, 2, 0], 'lớp 10A2: 2 em đều chưa từng đăng nhập');
  const r = await admin('exportAccountsReissue', { class_ids: [clsA2], confirm: true });
  assert.equal(r.reissued, 2);
  const pw = passOf(r, 1);
  assert.equal(pw.length, 2, 'file cấp lại phải điền mật khẩu tạm cho cả 2 em');
  assert.ok(pw.every(([, p]) => p && p.length >= 6), 'mật khẩu tạm phải có nội dung');
  // Mật khẩu cũ mất tác dụng; mật khẩu mới đăng nhập được rồi bắt đổi.
  const c = client();
  await c('login', { username: hsA2[0].username, pass: hsA2[0].pass }, { err: 1 });
  assert.equal(c.status, 401, 'mật khẩu tạm cũ phải mất tác dụng sau khi cấp lại');
  const newPass = Object.entries(cellsOf(r, 1)).find(([, c]) => c.F === hsA2[0].username)?.[1].H;
  assert.ok(newPass, 'file cấp lại phải có mật khẩu mới của em thứ nhất');
  const me = await c('login', { username: hsA2[0].username, pass: newPass });
  assert.equal(me.must, true, 'đăng nhập bằng mật khẩu mới phải bắt đổi mật khẩu');
  await c('changePassword', { old: newPass, pass: P });
  await c('login', { username: hsA2[0].username, pass: P });
  // Em đã đăng nhập rồi thì mặc định không bị cấp lại nữa.
  const prev2 = await admin('exportAccountsReissuePreview', { class_ids: [clsA2] });
  assert.deepEqual([prev2.total, prev2.reissue, prev2.kept], [2, 1, 1], 'chỉ còn 1 em chưa từng đăng nhập');
  const all = await admin('exportAccountsReissue', { class_ids: [clsA2], confirm: true, only_never: false });
  assert.equal(all.reissued, 2, 'bỏ chọn "chỉ em chưa từng đăng nhập" thì cấp lại cho cả 2 em');
});
test('nhật ký audit ghi lại lần xuất và lần cấp lại', async () => {
  const n = db.prepare(`SELECT count(*) n FROM audit WHERE action LIKE 'xuất danh sách%'`).get().n;
  assert.ok(n >= 5, 'phải có nhật ký xuất, hiện có ' + n);
  const m = db.prepare(`SELECT count(*) n FROM audit WHERE action LIKE '%cấp lại mật khẩu và xuất%'`).get().n;
  assert.ok(m >= 2, 'phải có nhật ký cấp lại, hiện có ' + m);
  const last = db.prepare(`SELECT * FROM audit WHERE action='xuất danh sách tài khoản' AND target LIKE '%10A1%' ORDER BY id DESC LIMIT 1`).get();
  assert.ok(last, 'nhật ký phải có lần xuất lớp 10A1');
  assert.ok(last.target.includes('10A1'), 'nhật ký phải ghi tên lớp');
});
