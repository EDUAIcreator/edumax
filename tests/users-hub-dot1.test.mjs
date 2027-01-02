// Kiểm thử Nâng cấp "Người dùng" & Bỏ "Duyệt đề & Báo lỗi" — Đợt 1 (DATA_DIR tạm):
// - Phần 1: Xóa /duyet-de khỏi menu/tìm nhanh, chuyển hướng về Đề của tôi; đăng thẳng Ngân hàng đề chung;
//   cảnh báo đề đang thi; báo lỗi câu hỏi gửi thẳng giáo viên ("Câu 5 có 2 báo lỗi").
// - Phần 3: Bảng Người dùng mới + hiệu năng tìm kiếm 5.000 tài khoản giả < 1 giây, phân trang 25/50/100,
//   KPI đầu trang, Chờ duyệt phát hiện trùng, chốt an toàn không tự khóa/xóa admin, gợi ý username, Nhật ký.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

test('Phần 1 tĩnh: bỏ mục Duyệt đề & Báo lỗi khỏi menu, mobile, routes và chuyển hướng /duyet-de', () => {
  const appJs = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  const mobJs = readFileSync(new URL('../public/js/mobile.js', import.meta.url), 'utf8');
  const routesJs = readFileSync(new URL('../public/js/routes.js', import.meta.url), 'utf8');
  const uhJs = readFileSync(new URL('../public/js/users-hub.js', import.meta.url), 'utf8');

  assert.ok(!appJs.includes("['/duyet-de', 'check', 'nav.review']"), 'đã xóa /duyet-de khỏi NAV.a');
  assert.ok(appJs.includes("'/duyet-de'") || appJs.includes('\\/duyet-de'), 'giữ chuyển hướng /duyet-de về Đề của tôi');
  assert.ok(!mobJs.includes('Duyệt đề & báo lỗi'), 'đã xóa khỏi menu Thêm điện thoại');
  assert.ok(!routesJs.includes("path: '/duyet-de'"), 'đã xóa khỏi routes/tìm nhanh');
  assert.ok(uhJs.includes('aria-label="Chọn ${u.name}"'), 'sửa nhãn đọc màn hình ô chọn');
  assert.ok(!uhJs.includes('Xóa tài khoản:'), 'không dùng nhãn Xóa tài khoản cho ô chọn');
});

const PORT = 47400 + Math.floor(Math.random() * 200);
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

test('Tích hợp Đợt 1 + hiệu năng 5.000 tài khoản giả (< 1 giây)', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-usr1-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-usr1-test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-usr1-test' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-usr1-test', pass: 'MatKhauAdmin1!', pass2: 'MatKhauAdmin1!' }, admCk);
  const admId = (await call('me', {}, admCk)).data.id;

  // --- 1. PHẦN 1: Đăng thẳng Ngân hàng đề chung + cảnh báo đang thi + báo lỗi câu 5 ---
  const subs = await call('subjects', {}, admCk);
  const subId = subs.data[0].id;
  const clsId = (await call('saveClass', { name: '10A1-Test', grade: 10, year: '2026-2027' }, admCk)).data.id;
  const exId = (await call('saveExam', {
    title: 'Đề Tin học HK1', subject_id: subId, grade: 10, duration: 45, status: 'ready', groups: { mc: 10 },
    questions: [{ id: 'q1', type: 'mc', text: '1+1=?', options: ['1', '2', '3', '4'], answer: 1, branch: 'common' }],
  }, admCk)).data.id;
  await call('createContest', { title: 'Thi giữa kỳ', class_ids: [clsId], sets: [{ exam_id: exId, duration: 45 }], max_attempts: 1, monitor: 'full', reveal: 'after' }, admCk);

  // Kiểm tra cảnh báo đề đang mở thi trước khi đăng
  const chk = (await call('shareExam', { id: exId, check: true }, admCk)).data;
  assert.equal(chk.activeContests.length, 1, 'Phải cảnh báo đề đang dùng cho kỳ thi mở');

  // Đăng thẳng không qua pending!
  const pub = await call('shareExam', { id: exId, topic: 'Chương 1', kind: 'Giữa kỳ', book: 'KNTT', scope: 'student' }, admCk);
  assert.equal(pub.status, 200);
  assert.equal(pub.data.share, 'approved', 'Phải đăng ngay (approved), không chờ duyệt');

  // Học sinh gửi 2 báo lỗi cho Câu 5 -> gom thành "Câu 5 có 2 báo lỗi" gửi thẳng cho giáo viên
  const bStu = await call('bulkStudents', { class_id: clsId, rows: [['Nguyễn Minh An', '05/04/2011', 'Nam', '10A1-Test', 'THPT', '', '']], mode: 'dob', confirm: true }, admCk);
  const lStu = await call('login', { username: bStu.data.rows[0].username, pass: bStu.data.rows[0].pass });
  if (lStu.data.must) await call('changePassword', { old: bStu.data.rows[0].pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, lStu.cookie);
  const stuCk = lStu.cookie;

  assert.equal((await call('reportExam', { id: exId, q_no: 5, body: 'Đáp án A bị mờ' }, stuCk)).status, 200);
  assert.equal((await call('reportExam', { id: exId, q_no: 5, body: 'Thiếu đơn vị' }, stuCk)).status, 200);
  const reps = (await call('myExamReports', { exam_id: exId }, admCk)).data;
  assert.equal(reps.total, 2);
  assert.equal(reps.groups[0].q_no, 5);
  assert.equal(reps.groups[0].count, 2);
  assert.equal((await call('resolveExamReport', { id: reps.groups[0].items[0].id, action: 'resolved' }, admCk)).status, 200);

  // --- 2. PHẦN 3: Gợi ý tên đăng nhập, chốt an toàn admin, Hồ sơ & Nhật ký ---
  const sug = (await call('suggestUsername', { name: 'Trần Hoàng Bảo', dob: '12/09/2011' }, admCk)).data;
  assert.equal(sug.suggestion, 'tranhoangbao1209');

  // Chốt an toàn: không tự khóa hay xóa chính mình
  assert.equal((await call('usersBulkAction', { action: 'lock', user_ids: [admId] }, admCk)).status, 400);
  assert.equal((await call('usersBulkAction', { action: 'delete', user_ids: [admId] }, admCk)).status, 400);

  // --- 3. HIỆU NĂNG 5.000 TÀI KHOẢN GIẢ: TÌM KIẾM & PHÂN TRANG DƯỚI 1 GIÂY ---
  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const ins = db.prepare("INSERT INTO users(id,username,name,role,status,pass,dob,must_change,created) VALUES(?,?,?,'student','active','x','2011-05-01',0,?)");
  const nowTs = Date.now();
  db.exec('BEGIN');
  for (let i = 1; i <= 5000; i++) {
    ins.run(`fake_${i}`, `hs_gia_${i}`, i === 4321 ? 'Phạm Ngọc Ánh Đặc Biệt' : `Nguyễn Văn Học Sinh ${i}`, nowTs - i * 1000);
  }
  db.exec('COMMIT');
  db.close();

  const t0 = Date.now();
  const qRes = (await call('usersQuery', { tab: 'students', q: 'ngoc anh dac biet', page: 1, page_size: 50 }, admCk)).data;
  const elapsed = Date.now() - t0;
  assert.equal(qRes.total, 1, 'Tìm không dấu trong 5.000 tài khoản phải khớp đúng 1 em');
  assert.equal(qRes.rows[0].username, 'hs_gia_4321');
  assert.ok(elapsed < 1000, `Tìm kiếm 5.000 tài khoản phải < 1000ms (thực tế: ${elapsed}ms)`);

  const pRes = (await call('usersQuery', { tab: 'students', page: 2, page_size: 50 }, admCk)).data;
  assert.equal(pRes.from, 51);
  assert.equal(pRes.to, 100);
  assert.ok(pRes.counts.students >= 5001);

  const prof = (await call('userProfileDrawer', { user_id: 'fake_4321' }, admCk)).data;
  assert.equal(prof.user.username, 'hs_gia_4321');

  const aud = (await call('auditLogList', { limit: 20 }, admCk)).data;
  assert.ok(aud.rows.length > 0);
});
