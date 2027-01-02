// Kiểm thử Phân quyền công tắc máy chủ (Đợt 2) & Dọn dữ liệu / Gộp trùng 30 ngày (Đợt 3) — DATA_DIR tạm:
// - GV A chưa có quyền gọi API không xem/khóa được HS lớp B; có quyền Khối 10 chỉ trong Khối 10 (Khối 11 -> 403).
// - GV (kể cả Toàn quyền) thử tự cấp quyền, khóa quản trị viên -> 403 + ghi nhật ký.
// - Tắt quyền khi GV đang đăng nhập -> thao tác tiếp theo bị từ chối ngay (không cần đăng nhập lại).
// - Cấp quyền bắt buộc nhập đúng mật khẩu của người thao tác.
// - Dọn dữ liệu (nghi trùng, tên HOA/thường) + Gộp trùng giữ lớp/bài làm + Hoàn tác trong 30 ngày.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const PORT = 47700 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
const ADM_PASS = 'MatKhauAdminRbac1!';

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

test('Tích hợp Đợt 2 & 3: Phân quyền công tắc, phạm vi Khối, chốt an toàn admin, tắt quyền tức thì & Gộp trùng 30 ngày', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-rbac23-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-rbac-init' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-rbac-init' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-rbac-init', pass: ADM_PASS, pass2: ADM_PASS }, admCk);
  const admId = (await call('me', {}, admCk)).data.id;

  // Tạo GV A và GV B
  const mkA = await call('createUser', { name: 'Giáo viên A', username: 'gv_a_rbac', role: 'teacher' }, admCk);
  const lgA = await call('login', { username: 'gv_a_rbac', pass: mkA.data.pass });
  if (lgA.data.must) await call('changePassword', { old: mkA.data.pass, pass: 'GiaoVienA1!', pass2: 'GiaoVienA1!' }, lgA.cookie);
  const ckA = lgA.cookie;
  const gvAId = (await call('me', {}, ckA)).data.id;

  // Tạo lớp 10A (GV A), lớp 10B (Admin - cùng khối 10), lớp 11C (Admin - khác khối)
  const c10A = (await call('saveClass', { name: '10A-GVA', grade: 10, year: '2026-2027' }, ckA)).data.id;
  const c10B = (await call('saveClass', { name: '10B-Admin', grade: 10, year: '2026-2027' }, admCk)).data.id;
  const c11C = (await call('saveClass', { name: '11C-Admin', grade: 11, year: '2026-2027' }, admCk)).data.id;

  const b10A = await call('bulkStudents', { class_id: c10A, rows: [['Nguyễn Văn An', '01/05/2011', 'Nam', '10A-GVA', 'THPT', '', '']], mode: 'dob', confirm: true }, ckA);
  const b10B = await call('bulkStudents', { class_id: c10B, rows: [['Trần Thị Bình', '02/06/2011', 'Nữ', '10B-Admin', 'THPT', '', '']], mode: 'dob', confirm: true }, admCk);
  const b11C = await call('bulkStudents', { class_id: c11C, rows: [['Lê Quốc Cường', '03/07/2010', 'Nam', '11C-Admin', 'THPT', '', '']], mode: 'dob', confirm: true }, admCk);

  const qAll = (await call('usersQuery', { tab: 'students' }, admCk)).data.rows;
  const stu10A = qAll.find(r => r.username === b10A.data.rows[0].username).id;
  const stu10B = qAll.find(r => r.username === b10B.data.rows[0].username).id;
  const stu11C = qAll.find(r => r.username === b11C.data.rows[0].username).id;

  // 1. Mặc định GV A (mẫu Giáo viên - Lớp mình dạy): xem/khóa được 10A, BỊ CHẶN 403 ở 10B và 11C!
  assert.equal((await call('userProfileDrawer', { user_id: stu10A }, ckA)).status, 200);
  assert.equal((await call('userProfileDrawer', { user_id: stu10B }, ckA)).status, 403);
  assert.equal((await call('userProfileDrawer', { user_id: stu11C }, ckA)).status, 403);

  // 2. Cấp quyền thiếu mật khẩu xác nhận -> 400 (need_password)
  const cat = (await call('permCatalog', {}, admCk)).data;
  assert.equal((await call('saveTeacherPerms', { user_id: gvAId, template: 'head', perms: cat.templates.head.perms, grades: [10], confirm_pass: 'sai-mat-khau' }, admCk)).status, 400);

  // 3. Cấp mẫu Tổ trưởng Khối 10 cho GV A -> xem/khóa được 10B (Khối 10), VẪN BỊ CHẶN 403 ở 11C (Khối 11)!
  const saveHead = await call('saveTeacherPerms', { user_id: gvAId, template: 'head', perms: cat.templates.head.perms, grades: [10], confirm_pass: ADM_PASS }, admCk);
  assert.equal(saveHead.status, 200);
  assert.equal((await call('userProfileDrawer', { user_id: stu10B }, ckA)).status, 200);
  assert.equal((await call('userProfileDrawer', { user_id: stu11C }, ckA)).status, 403);

  // 4. Cấp mẫu Toàn quyền cho GV A -> GV A VẪN KHÔNG ĐƯỢC tự cấp quyền hay khóa quản trị viên (403 + ghi nhật ký)!
  assert.equal((await call('saveTeacherPerms', { user_id: gvAId, template: 'full', perms: cat.templates.full.perms, grades: [], confirm_pass: ADM_PASS }, admCk)).status, 200);
  assert.equal((await call('saveTeacherPerms', { user_id: gvAId, template: 'full', perms: cat.templates.full.perms, confirm_pass: 'GiaoVienA1!' }, ckA)).status, 403);
  assert.equal((await call('usersBulkAction', { action: 'lock', user_ids: [admId] }, ckA)).status, 403);

  // 5. Tắt quyền stu_lock khi GV A đang mở phiên -> thao tác tiếp theo bị từ chối NGAY (không cần đăng nhập lại)!
  const customP = JSON.parse(JSON.stringify(cat.templates.full.perms));
  customP.stu_lock = { on: false, scope: 'own' };
  assert.equal((await call('saveTeacherPerms', { user_id: gvAId, template: 'custom', perms: customP, confirm_pass: ADM_PASS }, admCk)).status, 200);
  assert.equal((await call('usersBulkAction', { action: 'lock', user_ids: [stu10A] }, ckA)).status, 403);

  // 6. Xem thử quyền GV (chỉ đọc)
  const prev = await call('previewTeacherPerms', { user_id: gvAId }, admCk);
  assert.equal(prev.status, 200);
  assert.equal(prev.data.read_only, true);
  assert.ok(prev.data.visible_menus.length >= 8);

  // 7. Đợt 3: Dọn dữ liệu (tên HOA/thường + nghi trùng) & Gộp trùng hoàn tác 30 ngày!
  const dupRes = await call('createUser', { name: 'Nguyễn Văn An', username: 'nguyenvanan_trung', role: 'student', dob: '01/05/2011' }, admCk);
  assert.equal(dupRes.status, 200);
  const badCaseRes = await call('createUser', { name: 'PHẠM VĂN HOA', username: 'phamvanhoa', role: 'student', dob: '09/09/2011' }, admCk);
  assert.equal(badCaseRes.status, 200);

  const qAll2 = (await call('usersQuery', { tab: 'students' }, admCk)).data.rows;
  const dupId = qAll2.find(r => r.username === 'nguyenvanan_trung').id;
  const hoaId = qAll2.find(r => r.username === 'phamvanhoa').id;
  // Xếp dupId vào lớp 10B để kiểm tra gộp giữ lớp của cả 2!
  await call('usersBulkAction', { action: 'assign_class', user_ids: [dupId], class_id: c10B }, admCk);

  const scan = (await call('usersCleanupScan', {}, admCk)).data;
  assert.ok(scan.duplicates.some(g => g.members.some(m => m.id === dupId)), 'Phải phát hiện cặp tài khoản trùng');
  assert.ok(scan.bad_case.some(b => b.id === hoaId), 'Phải phát hiện tên viết HOA');

  // Chuẩn hóa tên
  const fixed = await call('usersFixNameCase', { user_id: hoaId }, admCk);
  assert.equal(fixed.status, 200);
  assert.equal(fixed.data.name, 'Phạm Văn Hoa');

  // Gộp dupId vào stu10A -> stu10A phải có cả lớp 10A và 10B!
  const mg = await call('usersMergeAccounts', { keep_id: stu10A, merge_id: dupId }, admCk);
  assert.equal(mg.status, 200);
  assert.equal(mg.data.added_classes, 1);
  const profKeep = (await call('userProfileDrawer', { user_id: stu10A }, admCk)).data;
  assert.equal(profKeep.classes.length, 2, 'Sau gộp phải giữ đủ lớp của cả hai tài khoản');

  // Hoàn tác gộp trong 30 ngày -> khôi phục dupId & trả lại lớp!
  assert.equal((await call('usersUndoMerge', { id: mg.data.id }, admCk)).status, 200);
  const profKeepAfter = (await call('userProfileDrawer', { user_id: stu10A }, admCk)).data;
  assert.equal(profKeepAfter.classes.length, 1, 'Hoàn tác gộp phải trả về trạng thái cũ');
  assert.equal((await call('userProfileDrawer', { user_id: dupId }, admCk)).status, 200);

  // Kiểm tra nhật ký ghi nhận các lần bị chặn
  const aud = (await call('auditLogList', { q: 'bị chặn' }, admCk)).data;
  assert.ok(aud.rows.length >= 2, 'Nhật ký phải ghi nhận các thao tác trái phép bị chặn');
});
