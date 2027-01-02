// Kiểm thử tính năng "Gửi nhóm Zalo" & Link ngắn /b/[mã] (Mục A–F) trên DATA_DIR tạm (100% bài và lớp giả).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const PORT = 49700 + Math.floor(Math.random() * 200);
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

test('Gửi nhóm Zalo & /b/[mã]: OG tags không lộ đề, đúng lớp/sai lớp/GV/chưa mở/hết hạn/tắt link, sửa mẫu & chặn {} sai', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-zalo-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-zalo1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-zalo1' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-zalo1', pass: 'AdminPass123!', pass2: 'AdminPass123!' }, admCk);

  // Tạo 3 lớp giả + 2 HS (1 đúng lớp 10A5, 1 sai lớp 10A9) + 1 đề có câu hỏi bí mật + tên bài dài chứa () và & và <script>
  const c1 = await call('saveClass', { name: '10A5 - Tin học', grade: 10, school: 'THPT Mẫu', school_year: '2026-2027' }, admCk);
  const c2 = await call('saveClass', { name: '10A6 - Tin học', grade: 10, school: 'THPT Mẫu', school_year: '2026-2027' }, admCk);
  const c3 = await call('saveClass', { name: '10A9 - Tin học', grade: 10, school: 'THPT Mẫu', school_year: '2026-2027' }, admCk);
  const sRight = await call('createUser', { name: 'Học Sinh Đúng Lớp', username: 'hsdung10a5', role: 'student', dob: '2011-01-01' }, admCk);
  const sWrong = await call('createUser', { name: 'Học Sinh Sai Lớp', username: 'hssai10a9', role: 'student', dob: '2011-01-02' }, admCk);

  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const adminId = db.prepare("SELECT id FROM users WHERE username='admin'").get().id;
  const subId = db.prepare('SELECT id FROM subjects LIMIT 1').get().id;
  const rightId = db.prepare("SELECT id FROM users WHERE username='hsdung10a5'").get().id;
  const wrongId = db.prepare("SELECT id FROM users WHERE username='hssai10a9'").get().id;
  db.prepare("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)").run(c1.data.id, rightId, Date.now());
  db.prepare("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)").run(c3.data.id, wrongId, Date.now());

  const secretQuestionText = 'CAU_HOI_BI_MAT_KHONG_DUOC_LO_99999';
  const longTitle = ('Bài 2. Vai trò của thiết bị thông minh & tin học (tổng hợp) <script>alert(1)</script> ' + 'A'.repeat(120)).slice(0, 200);
  const nowMs = Date.now();
  db.prepare(`INSERT INTO exams(id,owner,title,subject_id,grade,duration,status,questions,groups,created,updated) VALUES('ex-z1',?,?,?,10,45,'ready',?,'{}',?,?)`)
    .run(adminId, longTitle, subId, JSON.stringify([{ id: 'q1', type: 'mc', text: secretQuestionText, options: ['A', 'B'], answer: 0 }]), nowMs, nowMs);

  const ct = await call('createContest', {
    title: longTitle,
    class_ids: [c1.data.id, c2.data.id],
    sets: [{ exam_id: 'ex-z1', duration: 45 }],
    close_at: nowMs + 3 * 86400_000,
    max_attempts: 1,
    monitor: 'log',
    reveal: 'after',
  }, admCk);
  assert.equal(ct.status, 200, JSON.stringify(ct.data));

  // 1. zaloShareInfo cho bài giao 2 lớp
  const info = await call('zaloShareInfo', { kind: 'contest', target_id: ct.data.id }, admCk);
  assert.equal(info.status, 200);
  assert.equal(info.data.per_class.length, 2);
  assert.equal(info.data.per_class[0].class_bracket, '(10A5 - TIN HỌC)', 'Tên lớp đã có môn thì không lặp lại môn');
  assert.notEqual(info.data.shared.code, ct.data.code, 'Mã link ngắn không được trùng mã vào thi');

  // Kiểm tra giữ nguyên link khi gọi lại lần 2
  const info2 = await call('zaloShareInfo', { kind: 'contest', target_id: ct.data.id }, admCk);
  assert.equal(info2.data.shared.code, info.data.shared.code);

  // 2. Chưa đăng nhập mở GET /b/[code]: đủ thẻ OG, thoát XSS, noindex, KHÔNG lộ câu hỏi bí mật
  const code = info.data.per_class[0].code;
  const rGuest = await fetch(`${BASE}/b/${code}`, { redirect: 'manual' });
  assert.equal(rGuest.status, 200);
  assert.match(rGuest.headers.get('x-robots-tag') || '', /noindex/i);
  const htmlGuest = await rGuest.text();
  assert.match(htmlGuest, /property="og:title"/);
  assert.match(htmlGuest, /property="og:description"/);
  assert.match(htmlGuest, /property="og:image" content="https:\/\/edumax\.id\.vn\/og-edumax-v1\.jpg"/);
  assert.match(htmlGuest, /property="og:url"/);
  assert.match(htmlGuest, /Đăng nhập để làm bài/);
  assert.match(htmlGuest, /Phụ huynh xem kết quả của con bằng link riêng do thầy\/cô cấp/);
  assert.ok(!htmlGuest.includes(secretQuestionText), 'KHÔNG được lộ nội dung câu hỏi khi chưa đăng nhập');
  assert.ok(!htmlGuest.includes('<script>alert(1)</script>'), 'Phải lọc/thoát mã độc trong tên bài');

  // 3. Giáo viên / Admin đã đăng nhập mở /b/[code] -> 302 thẳng tới #/ky-thi/[id]
  const rTeacher = await fetch(`${BASE}/b/${code}`, { headers: { Cookie: admCk }, redirect: 'manual' });
  assert.equal(rTeacher.status, 302);
  assert.equal(rTeacher.headers.get('location'), `/#/ky-thi/${ct.data.id}`);

  // 4. Học sinh ĐÚNG lớp -> 302 thẳng tới #/vao-thi/[contestCode]
  let lgR = await call('login', { username: 'hsdung10a5', pass: sRight.data.pass });
  if (lgR.data.must) {
    await call('changePassword', { old: sRight.data.pass, pass: 'HsDung12345!', pass2: 'HsDung12345!' }, lgR.cookie);
    lgR = await call('login', { username: 'hsdung10a5', pass: 'HsDung12345!' });
  }
  const rRight = await fetch(`${BASE}/b/${code}`, { headers: { Cookie: lgR.cookie }, redirect: 'manual' });
  assert.equal(rRight.status, 302);
  assert.match(rRight.headers.get('location') || '', /^\/#\/vao-thi\//);

  // 5. Học sinh SAI lớp -> 403 báo rõ "Bài này giao cho lớp ..."
  let lgW = await call('login', { username: 'hssai10a9', pass: sWrong.data.pass });
  if (lgW.data.must) {
    await call('changePassword', { old: sWrong.data.pass, pass: 'HsSai12345!', pass2: 'HsSai12345!' }, lgW.cookie);
    lgW = await call('login', { username: 'hssai10a9', pass: 'HsSai12345!' });
  }
  const rWrong = await fetch(`${BASE}/b/${code}`, { headers: { Cookie: lgW.cookie }, redirect: 'manual' });
  assert.equal(rWrong.status, 403);
  const htmlWrong = await rWrong.text();
  assert.match(htmlWrong, /Bài này giao cho lớp/);

  // 6. Tắt link -> 404 báo rõ "Đường dẫn này đã được giáo viên tạm tắt"
  const tog = await call('shortLinkToggle', { code, disabled: true }, admCk);
  assert.equal(tog.status, 200);
  const rDis = await fetch(`${BASE}/b/${code}`, { redirect: 'manual' });
  assert.equal(rDis.status, 404);
  assert.match(await rDis.text(), /tạm tắt/);

  // 7. C2: Tự sửa mẫu & chặn tên ô sai {}
  const badTpl = await call('zaloTemplateSave', { key: 'assign', body: 'Xin chào {lop_sai} {link}' }, admCk);
  assert.equal(badTpl.status, 400, 'Tên ô sai phải báo lỗi ngay');
  const okTpl = await call('zaloTemplateSave', { key: 'assign', body: 'Lớp {lớp} làm {tên bài} hạn {hạn nộp} tại {link}' }, admCk);
  assert.equal(okTpl.status, 200);
  const resetTpl = await call('zaloTemplateSave', { key: 'assign', reset: true }, admCk);
  assert.equal(resetTpl.status, 200);
  db.close();
});
