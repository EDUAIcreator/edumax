// Kiểm thử tính năng "Nộp bài mới được thoát" & "Thời gian tối thiểu mới được nộp".
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeMinSubmitMs, normalizeConfig } from '../server/exam-config.mjs';

test('computeMinSubmitMs: 1/5 của 15, 45, 50, 90 phút và các mốc khác', () => {
  const m = min => min * 60000;
  assert.equal(computeMinSubmitMs({ min_submit_mode: '1/5' }, m(15)), m(3));
  assert.equal(computeMinSubmitMs({ min_submit_mode: '1/5' }, m(45)), m(9));
  assert.equal(computeMinSubmitMs({ min_submit_mode: '1/5' }, m(50)), m(10));
  assert.equal(computeMinSubmitMs({ min_submit_mode: '1/5' }, m(90)), m(18));
  assert.equal(computeMinSubmitMs({ min_submit_mode: '1/3' }, m(45)), m(15));
  assert.equal(computeMinSubmitMs({ min_submit_mode: '1/2' }, m(50)), m(25));
  assert.equal(computeMinSubmitMs({ min_submit_mode: '2/3' }, m(45)), m(30));
  assert.equal(computeMinSubmitMs({ min_submit_mode: 'min', min_submit_min: 12 }, m(45)), m(12));
  assert.equal(computeMinSubmitMs({ min_submit_mode: 'min', min_submit_min: 60 }, m(45)), m(45)); // không vượt quá thời lượng
  assert.equal(computeMinSubmitMs({ min_submit_mode: 'none' }, m(45)), 0);
  // Vào muộn còn 10 phút trên đề 45 phút -> 1/5 của 10 phút = 2 phút
  assert.equal(computeMinSubmitMs({ min_submit_mode: '1/5' }, m(10)), m(2));
});

test('normalizeConfig: giữ mặc định an toàn cho kỳ thi cũ', () => {
  const legacy = normalizeConfig({});
  assert.equal(legacy.min_submit_mode, 'none');
  assert.equal(legacy.lock_exit, false);
  assert.equal(legacy.max_leaves, 3);
  assert.equal(legacy.auto_submit_leaves, false);
});

const PORT = 4960 + Math.floor(Math.random() * 35), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-lock-'));
let srv, adminCk, s1Ck, s2Ck, examId, clsId;

const api = async (ck, name, d = {}) => {
  const r = await fetch(B + '/api/' + name, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EduMax': '1', ...(ck ? { Cookie: ck } : {}) },
    body: JSON.stringify(d)
  });
  return { s: r.status, j: await r.json(), ck: r.headers.get('set-cookie')?.split(';')[0] };
};

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: 'matkhau-exam-lock-1' },
    stdio: ['ignore', 'pipe', 'inherit']
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await api(null, 'login', { username: 'admin', pass: 'matkhau-exam-lock-1' });
  assert.equal(lg.s, 200);
  adminCk = lg.ck;
  if (lg.j.must) {
    const ch = await api(adminCk, 'changePassword', { old: 'matkhau-exam-lock-1', pass: 'MatKhauAdminMoi1!', pass2: 'MatKhauAdminMoi1!' });
    assert.equal(ch.s, 200);
  }

  const subs = await api(adminCk, 'subjects');
  let subId = Array.isArray(subs.j) && subs.j[0]?.id ? subs.j[0].id : null;
  if (!subId) {
    const crSub = await api(adminCk, 'saveSubject', { name: 'Tin học' });
    assert.equal(crSub.s, 200);
    subId = crSub.j.id;
  }

  const cls = await api(adminCk, 'saveClass', { name: '10A1 Ảo', grade: 10, year: '2026-2027' });
  assert.equal(cls.s, 200);
  clsId = cls.j.id;

  // Tạo 2 học sinh ảo trong lớp
  const bulk = await api(adminCk, 'bulkStudents', {
    class_id: clsId,
    rows: [
      ['Nguyễn Văn An', '10/05/2011', 'Nam', '10A1 Ảo', 'THPT Ảo', '', ''],
      ['Trần Thị Bình', '12/06/2011', 'Nữ', '10A1 Ảo', 'THPT Ảo', '', '']
    ],
    mode: 'dob',
    confirm: true
  });
  assert.equal(bulk.s, 200);
  const u1 = bulk.j.rows[0], u2 = bulk.j.rows[1];

  // Đăng nhập & đổi mật khẩu tạm cho 2 học sinh
  const l1 = await api(null, 'login', { username: u1.username, pass: u1.pass });
  assert.equal(l1.s, 200);
  s1Ck = l1.ck;
  await api(s1Ck, 'changePassword', { old: u1.pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' });

  const l2 = await api(null, 'login', { username: u2.username, pass: u2.pass });
  assert.equal(l2.s, 200);
  s2Ck = l2.ck;
  await api(s2Ck, 'changePassword', { old: u2.pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' });

  // Tạo đề 45 phút sẵn sàng
  const ex = await api(adminCk, 'saveExam', {
    title: 'Đề kiểm tra khóa thoát 45p',
    subject_id: subId,
    grade: 10,
    duration: 45,
    status: 'ready',
    groups: { mc: 10 },
    questions: [
      { id: 'q1', type: 'mc', text: '1 + 1 = ?', options: ['1', '2', '3', '4'], answer: 1, branch: 'common' },
      { id: 'q2', type: 'mc', text: '2 + 2 = ?', options: ['2', '3', '4', '5'], answer: 2, branch: 'common' }
    ]
  });
  assert.equal(ex.s, 200);
  examId = ex.j.id;
});

after(async () => {
  if (srv) {
    const done = new Promise(r => srv.once('exit', r));
    srv.kill();
    await done;
  }
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
});

test('tích hợp: chặn nộp sớm trên máy chủ, reload không reset mốc, rời trang <3s bỏ qua, thêm giờ giữ mốc cũ, cho nộp sớm & nộp lặp không trùng', async () => {
  const ct = await api(adminCk, 'createContest', {
    title: 'Thi khóa thoát chuẩn',
    class_ids: [clsId],
    sets: [{ exam_id: examId, duration: 45 }],
    max_attempts: 1,
    monitor: 'full',
    reveal: 'after',
    config: { mode: 'exam', min_submit_mode: '1/5', lock_exit: true, max_leaves: 3, auto_submit_leaves: false }
  });
  assert.equal(ct.s, 200);
  const contestId = ct.j.id;
  const code = (await api(adminCk, 'monitor', { id: contestId })).j.code;

  const info = await api(s1Ck, 'contestInfo', { code });
  assert.equal(info.s, 200);
  assert.equal(info.j.config.min_submit_mode, '1/5');
  assert.equal(info.j.config.lock_exit, true);

  const st1 = await api(s1Ck, 'startAttempt', { set_id: info.j.sets[0].id, agree: true });
  assert.equal(st1.s, 200);
  const attId = st1.j.id;

  // Mở bài làm -> máy chủ tính min_submit_at (~9 phút sau loaded_at)
  const a1 = await api(s1Ck, 'attempt', { id: attId });
  assert.equal(a1.s, 200);
  assert.equal(a1.j.lock_exit, true);
  assert.ok(a1.j.min_submit_at > a1.j.now + 8 * 60000, 'mốc 1/5 của 45p phải xấp xỉ 9 phút');
  const origMinSubmitAt = a1.j.min_submit_at;
  const origDeadline = a1.j.deadline;

  // Tải lại trang không tính lại mốc từ đầu
  const a1Reload = await api(s1Ck, 'attempt', { id: attId });
  assert.equal(a1Reload.j.min_submit_at, origMinSubmitAt);

  // myOpenAttempt trả về bài đang khóa để khôi phục khi tắt máy / đóng thẻ
  const openA = await api(s1Ck, 'myOpenAttempt');
  assert.equal(openA.s, 200);
  assert.equal(openA.j.id, attId);
  assert.equal(openA.j.lock_exit, true);

  // Gọi thẳng API nộp sớm -> máy chủ chặn 400 submit_too_early
  const earlySub = await api(s1Ck, 'submitAttempt', { id: attId, auto: false });
  assert.equal(earlySub.s, 400);
  assert.equal(earlySub.j.code, 'submit_too_early');

  // Rời trang dưới 3 giây bị bỏ qua; >= 3 giây được ghi nhận
  await api(s1Ck, 'logEvent', { id: attId, type: 'leave', dur: 2000 });
  const mon0 = await api(adminCk, 'monitor', { id: contestId });
  assert.equal(mon0.j.rows.find(r => r.id === attId).leaves, 0);

  await api(s1Ck, 'logEvent', { id: attId, type: 'leave', dur: 4500 });
  await api(s1Ck, 'logEvent', { id: attId, type: 'leave', dur: 4000 });
  const lv3 = await api(s1Ck, 'logEvent', { id: attId, type: 'leave', dur: 5000 });
  assert.ok(!lv3.j.submitted, 'mặc định không tự nộp khi quá 3 lần rời trang');

  // Học sinh bấm "Cần giúp đỡ"
  const helpRes = await api(s1Ck, 'requestAttemptHelp', { id: attId, reason: 'Mất mạng: WiFi chập chờn' });
  assert.equal(helpRes.s, 200);
  const mon1 = await api(adminCk, 'monitor', { id: contestId });
  const row1 = mon1.j.rows.find(r => r.id === attId);
  assert.equal(row1.leaves, 3);
  assert.equal(row1.help_reason, 'Mất mạng: WiFi chập chờn');
  assert.equal(row1.can_submit_now, false);

  // Giáo viên thêm 10 phút -> deadline tăng, nhưng min_submit_at GIỮ NGUYÊN
  const ext = await api(adminCk, 'teacherAttemptAction', { contest_id: contestId, attempt_id: attId, action: 'extra_time', minutes: 10 });
  assert.equal(ext.s, 200);
  const svSync = await api(s1Ck, 'saveAttempt', { id: attId, changes: [{ id: 'q1', v: 1, t: Date.now() }] });
  assert.equal(svSync.s, 200);
  assert.ok(svSync.j.deadline >= origDeadline + 9 * 60000);
  assert.equal(svSync.j.min_submit_at, origMinSubmitAt, 'thêm giờ phải giữ nguyên mốc nộp cũ');

  // Giáo viên bấm "Cho nộp sớm" -> học sinh nộp được ngay
  const allowE = await api(adminCk, 'teacherAttemptAction', { contest_id: contestId, attempt_id: attId, action: 'allow_early' });
  assert.equal(allowE.s, 200);
  const svSync2 = await api(s1Ck, 'saveAttempt', { id: attId, changes: [] });
  assert.equal(svSync2.j.allow_early, true);

  // Kiểm tra nhật ký thao tác giáo viên trong monitor
  const mon2 = await api(adminCk, 'monitor', { id: contestId });
  assert.ok(mon2.j.action_logs.some(x => /Thêm 10 phút/.test(x.action)));
  assert.ok(mon2.j.action_logs.some(x => /Cho nộp sớm/.test(x.action)));

  // Học sinh nộp bài thành công + gọi nộp lại lần 2 (mô phỏng mất mạng gửi lại) không tạo lỗi hay trùng bài
  const subOk = await api(s1Ck, 'submitAttempt', { id: attId, auto: false });
  assert.equal(subOk.s, 200);
  const subDup = await api(s1Ck, 'submitAttempt', { id: attId, auto: false });
  assert.equal(subDup.s, 200);
  const aAfter = await api(s1Ck, 'attempt', { id: attId });
  assert.ok(aAfter.j.submitted);
});

test('tích hợp: cho thoát, thu bài cả lớp, tự nộp khi vượt rời trang (khi bật), và kỳ thi cũ giữ nguyên', async () => {
  // 1. Kỳ thi bật tự nộp khi vượt 2 lần rời trang
  const ctAuto = await api(adminCk, 'createContest', {
    title: 'Thi tự nộp rời trang',
    class_ids: [clsId],
    sets: [{ exam_id: examId, duration: 30 }],
    max_attempts: 1,
    monitor: 'full',
    reveal: 'after',
    config: { mode: 'exam', min_submit_mode: '1/5', lock_exit: true, max_leaves: 2, auto_submit_leaves: true }
  });
  const autoCode = (await api(adminCk, 'monitor', { id: ctAuto.j.id })).j.code;
  const infoA = await api(s2Ck, 'contestInfo', { code: autoCode });
  const st2 = await api(s2Ck, 'startAttempt', { set_id: infoA.j.sets[0].id, agree: true });
  await api(s2Ck, 'attempt', { id: st2.j.id });

  // Cho thoát -> myOpenAttempt không còn khóa
  await api(adminCk, 'teacherAttemptAction', { contest_id: ctAuto.j.id, attempt_id: st2.j.id, action: 'allow_exit' });
  const open2 = await api(s2Ck, 'myOpenAttempt');
  assert.equal(open2.j.id, null);

  // Vượt 2 lần rời trang -> tự nộp bài
  const l1 = await api(s2Ck, 'logEvent', { id: st2.j.id, type: 'leave', dur: 4000 });
  assert.ok(!l1.j.submitted);
  const l2 = await api(s2Ck, 'logEvent', { id: st2.j.id, type: 'leave', dur: 4000 });
  assert.equal(l2.j.submitted, true, 'vượt max_leaves khi bật auto_submit_leaves phải tự nộp');

  // 2. Kỳ thi cũ (không truyền lock_exit/min_submit_mode) -> nộp ngay được bình thường
  const ctOld = await api(adminCk, 'createContest', {
    title: 'Kỳ thi cấu hình cũ',
    class_ids: [clsId],
    sets: [{ exam_id: examId, duration: 45 }],
    max_attempts: 1,
    monitor: 'log',
    reveal: 'after'
  });
  const oldCode = (await api(adminCk, 'monitor', { id: ctOld.j.id })).j.code;
  const infoOld = await api(s2Ck, 'contestInfo', { code: oldCode });
  const stOld = await api(s2Ck, 'startAttempt', { set_id: infoOld.j.sets[0].id, agree: true });
  const aOld = await api(s2Ck, 'attempt', { id: stOld.j.id });
  assert.equal(aOld.j.lock_exit, false);
  assert.equal(aOld.j.min_submit_at, null);
  const subOld = await api(s2Ck, 'submitAttempt', { id: stOld.j.id, auto: false });
  assert.equal(subOld.s, 200);

  // 3. Thu bài cả lớp (bulk action)
  const ctBulk = await api(adminCk, 'createContest', {
    title: 'Thi thu bài cả lớp',
    class_ids: [clsId],
    sets: [{ exam_id: examId, duration: 45 }],
    max_attempts: 1,
    monitor: 'full',
    reveal: 'after',
    config: { mode: 'exam', min_submit_mode: '1/2', lock_exit: true }
  });
  const bulkCode = (await api(adminCk, 'monitor', { id: ctBulk.j.id })).j.code;
  const infoB = await api(s1Ck, 'contestInfo', { code: bulkCode });
  const stB = await api(s1Ck, 'startAttempt', { set_id: infoB.j.sets[0].id, agree: true });
  await api(s1Ck, 'attempt', { id: stB.j.id });
  const forceAll = await api(adminCk, 'teacherAttemptAction', { contest_id: ctBulk.j.id, all: true, action: 'force_submit' });
  assert.equal(forceAll.s, 200);
  assert.equal(forceAll.j.affected, 1);
  const aBAfter = await api(s1Ck, 'attempt', { id: stB.j.id });
  assert.ok(aBAfter.j.submitted);
});
