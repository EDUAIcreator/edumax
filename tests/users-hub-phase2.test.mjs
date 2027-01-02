// Kiểm thử Đợt 2 trang Người dùng (A5–A11, giao diện mới B, nhập Excel 4 bước C, hiệu năng 5.000 tài khoản giả)
// trên DATA_DIR tạm (100% dữ liệu giả, không chạm dữ liệu thật).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const PORT = 49100 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
async function call(action, body = {}, cookie = '') {
  const res = await fetch(`${BASE}/api/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EduMax': '1', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
  const setCookie = res.headers.get('set-cookie')?.split(';')[0] || cookie;
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: setCookie };
}

test('Đợt 2 trang Người dùng: Nhập Excel 4 bước (3 nhóm, không ghi đè), Nhật ký tiếng Việt phân trang & gộp, Tên lớp ngắn + trường, Sửa nhanh, Hiệu năng 5.000 TK < 1s', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-usrfix2-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-usrfix2' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-usrfix2' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-usrfix2', pass: 'AdminPass123!', pass2: 'AdminPass123!' }, admCk);

  // 1. Tạo 2 lớp cùng mã ngắn ở 2 trường khác nhau (A10)
  const c1 = await call('saveClass', { name: '11D2 - Tin học', grade: 11, school: 'THPT Nguyễn Trãi', school_year: '2026-2027' }, admCk);
  const c2 = await call('saveClass', { name: '11D2 - Toán', grade: 11, school: 'THPT Lê Quý Đôn', school_year: '2026-2027' }, admCk);
  assert.equal(c1.status, 200);
  assert.equal(c2.status, 200);

  // Tạo 1 học sinh có sẵn để test trùng & không ghi đè
  const ex = await call('createUser', { name: 'Trần Minh Khôi', username: 'tranminhkhoi0101', role: 'student', dob: '2010-01-01' }, admCk);
  assert.equal(ex.status, 200);
  const existId = ex.data.id;

  // 2. A5 & C: usersImportPreview phân 3 nhóm: valid / fix / duplicate
  const sampleRows = [
    ['Nguyễn Lan Anh', '15/03/2010', 'Nữ', '11D2 - Tin học', 'THPT Nguyễn Trãi', 'nguyenlananh1503', '0912000001', ''],
    ['Lê Hoàng Nam', '20/05/2010', 'Nam', '11D2 - Tin học', 'THPT Nguyễn Trãi', '', '0912000002', 'MatKhau99'],
    ['', '10/10/2010', 'Nam', '11D2 - Tin học', '', '', '', ''], // fix: thiếu tên
    ['Phạm Văn B', 'khong-hop-le', 'Nam', '11D2 - Tin học', '', 'phamvanb', '', ''], // fix: ngày sinh sai
    ['Trần Minh Khôi', '01/01/2010', 'Nam', '11D2 - Tin học', '', 'tranminhkhoi0101', '', ''], // duplicate: trùng username
    ['Trần Minh Khôi', '01/01/2010', 'Nam', '11D2 - Tin học', '', 'tranminhkhoi_khac', '', ''], // duplicate: cùng tên + ngày sinh
  ];
  const pv = await call('usersImportPreview', { rows: sampleRows }, admCk);
  assert.equal(pv.status, 200);
  assert.equal(pv.data.counts.valid, 2, 'Phải có đúng 2 dòng hợp lệ');
  assert.equal(pv.data.counts.fix, 2, 'Phải có đúng 2 dòng cần sửa');
  assert.equal(pv.data.counts.duplicate, 2, 'Phải có đúng 2 dòng trùng');

  // Commit: chỉ tạo 2 dòng hợp lệ, KHÔNG ghi đè tài khoản đã có
  const cm = await call('usersImportCommit', { rows: sampleRows, default_class_id: c1.data.id }, admCk);
  assert.equal(cm.status, 200);
  assert.equal(cm.data.created, 2);
  assert.equal(cm.data.skipped, 4);
  assert.equal(cm.data.slips.length, 2);
  assert.ok(cm.data.slips[0].pass.length >= 6, 'Phải sinh mật khẩu tạm');
  assert.equal(cm.data.slips[1].pass, 'MatKhau99', 'Phải giữ mật khẩu tạm từ Excel nếu >= 6 ký tự');

  // Kiểm tra A10: tên lớp ngắn + tên trường trong usersQuery
  const q1 = await call('usersQuery', { tab: 'students', q: 'nguyenlananh1503' }, admCk);
  assert.equal(q1.status, 200);
  assert.equal(q1.data.rows.length, 1);
  assert.equal(q1.data.rows[0].classes[0].short_name, '11D2', 'Tên lớp ngắn phải rút gọn bỏ "- Tin học"');
  assert.equal(q1.data.rows[0].classes[0].school, 'THPT Nguyễn Trãi', 'Phải kèm tên trường để phân biệt');

  // 3. B5: Sửa nhanh ngày sinh & họ tên (userQuickUpdate)
  const stuId = q1.data.rows[0].id;
  const qu = await call('userQuickUpdate', { user_id: stuId, name: 'Nguyễn Lan Anh Thư', dob: '16/03/2010' }, admCk);
  assert.equal(qu.status, 200);
  assert.equal(qu.data.name, 'Nguyễn Lan Anh Thư');
  assert.equal(qu.data.dob, '2010-03-16');

  // 4. A8 & A9: Nhật ký tiếng Việt, thay UUID bằng tên thật, gộp sự kiện giống nhau trong 5 giây, phân trang 50 dòng
  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const baseT = Date.now() - 120_000;
  const adminRow = db.prepare("SELECT id FROM users WHERE username='admin'").get();
  const existRow = db.prepare("SELECT id FROM users WHERE username='tranminhkhoi0101'").get();
  const realExistId = existRow.id;
  const insAud = db.prepare('INSERT INTO audit(user_id, action, target, at) VALUES(?, ?, ?, ?)');
  // 3 lần reset_pass liên tiếp trong 2 giây -> phải gộp thành 1 dòng group_count = 3
  insAud.run(adminRow.id, 'reset_pass', realExistId, baseT);
  insAud.run(adminRow.id, 'reset_pass', stuId, baseT + 1000);
  insAud.run(adminRow.id, 'reset_pass', realExistId, baseT + 2000);
  // 55 dòng cách nhau 10 giây -> kiểm tra phân trang 50 dòng
  for (let i = 0; i < 55; i++) {
    insAud.run(adminRow.id, 'delete', realExistId, baseT - 20_000 - i * 10_000);
  }

  const aud1 = await call('auditLogList', { page: 1, page_size: 50 }, admCk);
  assert.equal(aud1.status, 200);
  assert.equal(aud1.data.page_size, 50);
  assert.equal(aud1.data.rows.length, 50, 'Trang 1 nhật ký phải trả đúng 50 dòng');
  assert.ok(aud1.data.pages >= 2, 'Phải có ít nhất 2 trang nhật ký');
  const groupedRow = aud1.data.rows.find(r => r.group_count === 3);
  assert.ok(groupedRow, '3 lần reset_pass trong 2 giây phải được gộp lại thành 1 dòng');
  assert.match(groupedRow.action_label, /Đặt lại mật khẩu/i, 'Phải dịch hành động reset_pass sang tiếng Việt');
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(groupedRow.target_label), 'Không được lộ mã UUID thô ở cột Đối tượng');
  assert.match(groupedRow.target_label, /Trần Minh Khôi/, 'Phải thay UUID bằng tên thật');

  const audKind = await call('auditLogList', { kind: 'user', page: 1, page_size: 50 }, admCk);
  assert.equal(audKind.status, 200);
  assert.ok(audKind.data.rows.every(r => r.kind === 'user'), 'Lọc theo loại việc phải chính xác');

  // 5. Hiệu năng với 5.000 tài khoản giả: tìm kiếm & lọc dưới 1 giây (< 1000 ms)
  const insU = db.prepare("INSERT INTO users(id,username,name,role,status,pass,dob,created) VALUES(?,?,?,'student','active','x','2010-05-05',?)");
  db.exec('BEGIN');
  for (let i = 1; i <= 5000; i++) {
    insU.run(`perf-stu-${i}`, `hocsinh_perf_${i}`, `Nguyễn Văn Thử ${i}`, baseT - i * 1000);
  }
  db.exec('COMMIT');
  db.close();

  const t0 = performance.now();
  const perfRes = await call('usersQuery', { tab: 'students', q: 'thu 499', page: 1, page_size: 50, sort: 'name' }, admCk);
  const elapsedMs = Math.round(performance.now() - t0);
  assert.equal(perfRes.status, 200);
  assert.ok(perfRes.data.total >= 11, `Phải tìm thấy >= 11 tài khoản khớp "thu 499", thực tế ${perfRes.data.total}`);
  assert.ok(elapsedMs < 1000, `Tìm kiếm 5.000 tài khoản phải dưới 1.000 ms, thực tế ${elapsedMs} ms`);
  console.log(`[PERF] usersQuery trên 5.000 tài khoản giả: ${elapsedMs} ms (khớp ${perfRes.data.total} dòng)`);
});
