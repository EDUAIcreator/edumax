// Kiểm thử Nâng cấp "Lớp của tôi" — Đợt 3 (Tổ & hoạt động, Sơ đồ lớp riêng, Bình chọn, Việc tốt, Thử thách, Phân tích & GV cùng dạy phân quyền):
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

test('An toàn đo tiếng ồn lớp học: không dùng MediaRecorder và ghi rõ không ghi âm', () => {
  const src = readFileSync(new URL('../public/js/class-hub-dot3.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('MediaRecorder'), 'Không được dùng MediaRecorder để ghi âm');
  assert.ok(src.includes('không ghi âm'), 'Phải ghi rõ không ghi âm cho người dùng');
});

const PORT = 46800 + Math.floor(Math.random() * 200);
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

test('Tích hợp Đợt 3: Chia tổ, Sơ đồ lớp, Bình chọn, Việc tốt, Thử thách, Phân tích & GV cùng dạy phân quyền 403', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-cls3-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-cls3-test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-cls3-test' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-cls3-test', pass: 'MatKhauAdmin3!', pass2: 'MatKhauAdmin3!' }, admCk);

  // Tạo lớp 10A1 với 8 HS
  const c1 = (await call('saveClass', { name: '10A1-Dot3', grade: 10, year: '2026-2027' }, admCk)).data.id;
  const names = ['Nguyễn Minh An', 'Trần Thị Bình', 'Lê Văn Chi', 'Phạm Quốc Dũng', 'Hoàng Thị Giang', 'Đỗ Minh Hà', 'Vũ Tuấn Khánh', 'Bùi Thu Lan'];
  const b1 = await call('bulkStudents', {
    class_id: c1,
    rows: names.map((nm, i) => [nm, `${String(i + 10).padStart(2, '0')}/05/2011`, i % 2 === 0 ? 'Nam' : 'Nữ', '10A1-Dot3', 'THPT Ảo', '', '']),
    mode: 'dob', confirm: true
  }, admCk);
  assert.equal(b1.status, 200);

  const l1 = await call('login', { username: b1.data.rows[0].username, pass: b1.data.rows[0].pass });
  if (l1.data.must) await call('changePassword', { old: b1.data.rows[0].pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, l1.cookie);
  const ck1 = l1.cookie;
  const stu1Id = (await call('me', {}, ck1)).data.id;

  // 1. Chia tổ ngẫu nhiên & cân bằng (4 tổ cho 8 HS -> mỗi tổ 2 em)
  const tmRand = await call('classTeamsAutoAssign', { class_id: c1, mode: 'random', num_teams: 4 }, admCk);
  assert.equal(tmRand.status, 200);
  assert.equal(tmRand.data.assigned, 8);
  const tmBal = await call('classTeamsAutoAssign', { class_id: c1, mode: 'balanced', num_teams: 4 }, admCk);
  assert.equal(tmBal.status, 200);
  assert.equal(tmBal.data.assigned, 8);

  // 2. Sơ đồ chỗ ngồi lớp học (3 dãy x 4 bàn x 2 ghế)
  assert.equal((await call('classSeatingSave', { class_id: c1, cols: 3, rows: 4, per_desk: 2, seats: { '0-0-0': stu1Id } }, admCk)).status, 200);
  const seat = (await call('classSeatingGet', { class_id: c1 }, admCk)).data;
  assert.equal(seat.cols, 3);
  assert.equal(seat.seats['0-0-0'], stu1Id);

  // 3. Bình chọn nhanh + đóng bình chọn
  const pl = await call('classPollCreate', { class_id: c1, question: 'Hiểu bài không?', options: ['Rất hiểu', 'Cần ôn thêm'] }, admCk);
  assert.equal(pl.status, 200);
  assert.equal((await call('classPollVote', { class_id: c1, poll_id: pl.data.id, option_idx: 0 }, ck1)).status, 200);
  const plist = (await call('classPollList', { class_id: c1 }, ck1)).data;
  assert.equal(plist[0].counts[0], 1);
  await call('classPollClose', { class_id: c1, poll_id: pl.data.id, closed: true }, admCk);
  assert.equal((await call('classPollVote', { class_id: c1, poll_id: pl.data.id, option_idx: 1 }, ck1)).status, 400);

  // 4. Ghi nhận việc tốt + HS cảm ơn bạn + Thử thách chung
  const mateId = seat.students.find(s => s.id !== stu1Id).id;
  assert.equal((await call('classKudosAdd', { class_id: c1, to_user_id: mateId, message: 'Cảm ơn bạn đã giảng bài!' }, ck1)).status, 200);
  assert.equal((await call('classChallengeSave', { class_id: c1, title: '100 lượt luyện tập', target: 100, current: 25, unit: 'lượt' }, admCk)).status, 200);

  // 5. Phân tích lớp: khi chưa có dữ liệu -> insufficient_data=true; HS bị chặn 403!
  assert.equal((await call('classAnalyticsGet', { class_id: c1 }, ck1)).status, 403);
  const anEmpty = (await call('classAnalyticsGet', { class_id: c1 }, admCk)).data;
  assert.equal(anEmpty.insufficient_data, true);

  // Ghi nhận 2 buổi vắng không phép -> xuất hiện trong "Cần hỗ trợ" với lý do cụ thể
  await call('classAttMark', { class_id: c1, date: '2027-01-05', period: 1, marks: [{ user_id: stu1Id, status: 'unexcused' }] }, admCk);
  await call('classAttMark', { class_id: c1, date: '2027-01-06', period: 1, marks: [{ user_id: stu1Id, status: 'unexcused' }] }, admCk);
  const anAfter = (await call('classAnalyticsGet', { class_id: c1 }, admCk)).data;
  assert.equal(anAfter.insufficient_data, false);
  assert.ok(anAfter.support_list.some(x => x.id === stu1Id && x.reasons.some(r => r.includes('vắng không phép 2 buổi'))));

  // 6. Giáo viên cùng dạy phân quyền trên máy chủ!
  const mkGv = await call('createUser', { name: 'Thầy Đồng Dạy', username: 'gv_dongday', role: 'teacher' }, admCk);
  assert.equal(mkGv.status, 200, JSON.stringify(mkGv.data));
  const lgGv = await call('login', { username: 'gv_dongday', pass: mkGv.data.pass });
  if (lgGv.data.must) await call('changePassword', { old: mkGv.data.pass, pass: 'GiaoVienMoi1!', pass2: 'GiaoVienMoi1!' }, lgGv.cookie);
  const gvCk = lgGv.cookie;

  // Chưa cấp quyền -> 403
  assert.equal((await call('classAttDayGet', { class_id: c1, date: '2027-01-05', period: 1 }, gvCk)).status, 403);

  // Cấp CHỈ quyền attendance (KHÔNG cấp grade, students)
  const addCo = await call('classCoTeacherSave', {
    class_id: c1, username: 'gv_dongday',
    perms: { attendance: true, grade: false, students: false, assign: false, analytics: false }
  }, admCk);
  assert.equal(addCo.status, 200);

  // Có quyền attendance -> 200; KHÔNG có quyền grade hay students -> 403!
  assert.equal((await call('classAttDayGet', { class_id: c1, date: '2027-01-05', period: 1 }, gvCk)).status, 200);
  assert.equal((await call('classGradebookGet', { class_id: c1 }, gvCk)).status, 403);
  assert.equal((await call('classSeatingGet', { class_id: c1 }, gvCk)).status, 403);

  // Gỡ quyền -> 403 trở lại
  await call('classCoTeacherRemove', { class_id: c1, teacher_id: addCo.data.teacher_id }, admCk);
  assert.equal((await call('classAttDayGet', { class_id: c1, date: '2027-01-05', period: 1 }, gvCk)).status, 403);
});
