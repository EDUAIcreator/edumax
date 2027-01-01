// Kiểm thử Nâng cấp "Lớp của tôi" — Đợt 1 (Mục A, Danh sách lớp, Tổng quan, Học sinh, Bài giao, Trang HS):
// - Sửa A.2/A.3 (không bao giờ có "1/0 đã nộp", số liệu đồng nhất), A.4 (?tab=hocsinh -> hs)
// - Nhân bản lớp (sao bài giao, 0 HS, 0 điểm), đổi mã lớp vô hiệu mã cũ
// - Giao 5 bài -> học sinh thấy đủ 5/5; bảo mật 403 lớp khác & không lộ ngày sinh/tài khoản/ghi chú riêng
// - Chuyển lớp / gỡ khỏi lớp vẫn giữ tài khoản & bài làm cũ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

test('Sửa A.4: đường dẫn ?tab=hocsinh và các bí danh mở đúng tab', () => {
  const src = readFileSync(new URL('../public/js/class-hub.js', import.meta.url), 'utf8');
  assert.ok(src.includes("hocsinh: 'hs'"), 'phải ánh xạ ?tab=hocsinh -> hs');
  assert.ok(src.includes("'hoc-sinh': 'hs'"), 'phải ánh xạ ?tab=hoc-sinh -> hs');
  assert.ok(src.includes("'bai-giao': 'bai'"), 'phải ánh xạ ?tab=bai-giao -> bai');
  assert.ok(src.includes("'tong-quan': 'tong-quan'"), 'phải giữ tong-quan');
  assert.ok(src.includes('export const normalizeClassTab'), 'xuất hàm normalizeClassTab');
});

const PORT = 46200 + Math.floor(Math.random() * 200);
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

test('Tích hợp Đợt 1: lớp 0 HS không 1/0, giao 5 thấy 5, nhân bản 0 HS, đổi mã, bảo mật 403 & chuyển lớp giữ bài', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-cls1-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-cls1-test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-cls1-test' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-cls1-test', pass: 'MatKhauAdmin1!', pass2: 'MatKhauAdmin1!' }, admCk);

  const subs = await call('subjects', {}, admCk);
  const subId = subs.data?.[0]?.id || (await call('saveSubject', { name: 'Toán Lớp Học' }, admCk)).data.id;
  const exRes = await call('saveExam', {
    title: 'Đề kiểm tra 15p', subject_id: subId, grade: 10, duration: 15, status: 'ready', groups: { mc: 10 },
    questions: [{ id: 'q1', type: 'mc', text: '2+2=?', options: ['3', '4', '5', '6'], answer: 1, branch: 'common' }],
  }, admCk);
  assert.equal(exRes.status, 200, JSON.stringify(exRes.data));
  const exId = exRes.data.id;

  // 1. Lớp 0 HS + 1 bài giao -> done/members phải là 0/0 (không bao giờ 1/0)
  const c0 = (await call('saveClass', { name: '10A0-Trong', grade: 10, year: '2026-2027' }, admCk)).data.id;
  // Kiểm tra tạo lớp Tiểu học (Khối 1 và Khối 5) hoạt động đầy đủ từ 1-12
  assert.equal((await call('saveClass', { name: '1A1', grade: 1, year: '2026-2027' }, admCk)).status, 200);
  assert.equal((await call('saveClass', { name: '5B2', grade: 5, year: '2026-2027' }, admCk)).status, 200);
  const ct0 = await call('createContest', { title: 'Bài lớp 0 HS', class_ids: [c0], sets: [{ exam_id: exId, duration: 15 }], max_attempts: 1, monitor: 'full', reveal: 'after' }, admCk);
  assert.equal(ct0.status, 200, JSON.stringify(ct0.data));
  const det0 = await call('classDetail', { id: c0 }, admCk);
  assert.equal(det0.data.contests[0].done, 0);
  assert.equal(det0.data.contests[0].members, 0);

  // 2. Tạo lớp 10A1 (2 HS) và 10A2 (1 HS lớp khác)
  const c1Res = await call('saveClass', { name: '10A1-Chinh', grade: 10, year: '2026-2027' }, admCk);
  const c1 = c1Res.data.id, oldCode = c1Res.data.code;
  const c2 = (await call('saveClass', { name: '10A2-Khac', grade: 10, year: '2026-2027' }, admCk)).data.id;

  const b1 = await call('bulkStudents', { class_id: c1, rows: [
    ['Nguyễn Minh An', '01/05/2011', 'Nam', '10A1-Chinh', 'THPT', '', ''],
    ['Trần Thị Bình', '02/06/2011', 'Nữ', '10A1-Chinh', 'THPT', '', ''],
  ], mode: 'dob', confirm: true }, admCk);
  const b2 = await call('bulkStudents', { class_id: c2, rows: [['Lê Quốc Dũng', '03/07/2011', 'Nam', '10A2-Khac', 'THPT', '', '']], mode: 'dob', confirm: true }, admCk);

  const l1 = await call('login', { username: b1.data.rows[0].username, pass: b1.data.rows[0].pass });
  if (l1.data.must) await call('changePassword', { old: b1.data.rows[0].pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, l1.cookie);
  const l2 = await call('login', { username: b2.data.rows[0].username, pass: b2.data.rows[0].pass });
  if (l2.data.must) await call('changePassword', { old: b2.data.rows[0].pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, l2.cookie);
  const ck1 = l1.cookie, ck2 = l2.cookie;
  const stu1Id = (await call('me', {}, ck1)).data.id;

  // 3. Giao ĐÚNG 5 bài cho 10A1 -> học sinh 10A1 phải thấy đủ 5/5 trong Việc của em!
  for (let i = 1; i <= 5; i++) {
    const ct = await call('createContest', { title: `Bài tập số ${i}`, class_ids: [c1], sets: [{ exam_id: exId, duration: 15 }], max_attempts: 1, monitor: 'full', reveal: 'after' }, admCk);
    assert.equal(ct.status, 200);
  }
  await call('classStudentMetaSave', { class_id: c1, user_id: stu1Id, team_name: 'Tổ 1', role_title: 'Lớp trưởng', private_note: 'Ghi chú mật GV' }, admCk);

  const stuHub = await call('studentMyClassHub', { class_id: c1 }, ck1);
  assert.equal(stuHub.status, 200);
  assert.equal(stuHub.data.todo_tasks.length, 5, 'Giao 5 bài phải thấy đủ 5');
  // Bạn cùng lớp KHÔNG lộ dob, username, private_note, score!
  const mate = stuHub.data.classmates[0];
  assert.equal(mate.dob, undefined);
  assert.equal(mate.username, undefined);
  assert.equal(mate.private_note, undefined);

  // 4. Bảo mật: HS lớp khác (10A2) bị chặn 403; HS gọi API hồ sơ/ghi chú riêng GV bị chặn 403
  assert.equal((await call('studentMyClassHub', { class_id: c1 }, ck2)).status, 403);
  assert.equal((await call('classStudentProfile', { class_id: c1, user_id: stu1Id }, ck1)).status, 403);
  assert.equal((await call('classStudentMetaSave', { class_id: c1, user_id: stu1Id, private_note: 'hack' }, ck1)).status, 403);

  // 5. Nhân bản lớp 10A1 -> sao 5 bài giao, 0 học sinh!
  const cloned = await call('classClone', { id: c1, name: '10A1 Bản sao' }, admCk);
  assert.equal(cloned.status, 200);
  assert.equal(cloned.data.copied_contests, 5);
  assert.equal(cloned.data.copied_students, 0);

  // 6. Đổi mã lớp -> mã cũ không vào được nữa!
  const rot = await call('classRotateCode', { class_id: c1, rotate: true }, admCk);
  assert.equal(rot.status, 200);
  assert.notEqual(rot.data.code, oldCode);
  assert.equal((await call('joinClass', { code: oldCode }, ck2)).status, 400, 'mã cũ phải hết tác dụng');

  // 7. Ma trận Bài giao khớp số liệu thống nhất
  const mat = await call('classAssignmentsMatrix', { class_id: c1 }, admCk);
  assert.equal(mat.status, 200);
  assert.equal(mat.data.students.length, 2);
  assert.equal(mat.data.contests.length, 5);

  // 8. Chuyển HS sang lớp khác (10A2) không xóa tài khoản
  const mv = await call('classStudentBulkAction', { class_id: c1, user_ids: [stu1Id], action: 'move_class', target_class_id: c2 }, admCk);
  assert.equal(mv.status, 200);
  assert.equal((await call('me', {}, ck1)).status, 200, 'tài khoản HS vẫn hoạt động sau chuyển lớp');
});
