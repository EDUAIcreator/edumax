// Kiểm thử Đợt 1 nâng cấp Thông báo (A1–A5, B1–B6, H, I) trên DATA_DIR tạm (100% tài khoản giả).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const PORT = 49300 + Math.floor(Math.random() * 200);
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

test('Đợt 1 Thông báo: A1–A5, B1–B6, kiểm quyền H, nhóm thời gian không lặp, 500 thông báo', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-ntf1-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-ntf1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-ntf1' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-ntf1', pass: 'AdminPass123!', pass2: 'AdminPass123!' }, admCk);

  // Tạo lớp giả + đăng ký 1 học sinh mới chờ duyệt (sinh thông báo "Tài khoản mới chờ duyệt")
  const cls = await call('saveClass', { name: '11D2', grade: 11, school: 'THPT Mẫu', school_year: '2026-2027' }, admCk);
  assert.equal(cls.status, 200);
  const reg = await call('register', { name: 'Nguyễn Văn Chờ', dob: '10/05/2010', username: 'nguyenvancho1005', pass: 'HocSinh123!', pass2: 'HocSinh123!' });
  assert.equal(reg.status, 200);

  // A1 & A4: Lấy danh sách thông báo của admin -> thấy thông báo chờ duyệt kèm status_badge = "Chờ duyệt"
  const n1 = await call('notices', {}, admCk);
  assert.equal(n1.status, 200);
  const pendingNotice = n1.data.list.find(x => x.title.includes('Tài khoản mới chờ duyệt'));
  assert.ok(pendingNotice, 'Admin phải nhận được thông báo Tài khoản mới chờ duyệt');
  assert.equal(pendingNotice.status_badge, 'Chờ duyệt');

  // B1 & B2: Mở chi tiết thông báo -> có thông tin học sinh + quick_approve + tự đánh dấu đã đọc
  const det1 = await call('noticeDetail', { id: pendingNotice.id }, admCk);
  assert.equal(det1.status, 200);
  assert.equal(det1.data.notice.read, true);
  assert.equal(det1.data.ctx.quick_approve?.type, 'user');
  assert.equal(det1.data.ctx.quick_approve?.username, 'nguyenvancho1005');

  // B5: Đánh dấu chưa đọc -> unread tăng lại
  const unr = await call('noticeState', { id: pendingNotice.id, op: 'unread' }, admCk);
  assert.equal(unr.status, 200);
  assert.ok(unr.data.unread >= 1);

  // B2: Duyệt và xếp lớp ngay từ khung chi tiết thông báo
  const appRes = await call('noticeQuickApprove', { notice_id: pendingNotice.id, action: 'approve_class', class_id: cls.data.id }, admCk);
  assert.equal(appRes.status, 200);
  assert.equal(appRes.data.ctx.resolution?.status, 'approved');
  assert.match(appRes.data.ctx.resolution?.text || '', /Đã duyệt bởi/i);

  // A4: Danh sách thông báo giờ cập nhật nhãn thành "Đã duyệt"
  const n2 = await call('notices', {}, admCk);
  const afterNotice = n2.data.list.find(x => x.id === pendingNotice.id);
  assert.equal(afterNotice.status_badge, 'Đã duyệt');

  // H (Bảo mật): Học sinh đăng nhập và thử đọc trộm thông báo của admin -> 404, thử duyệt -> 403
  const stuLg = await call('login', { username: 'nguyenvancho1005', pass: 'HocSinh123!' });
  assert.equal(stuLg.status, 200);
  const stuCk = stuLg.cookie;
  const steal = await call('noticeDetail', { id: pendingNotice.id }, stuCk);
  assert.equal(steal.status, 404, 'Đổi mã thông báo của người khác phải bị từ chối');
  const illegalApprove = await call('noticeQuickApprove', { notice_id: pendingNotice.id, action: 'approve' }, stuCk);
  assert.equal(illegalApprove.status, 403, 'Học sinh không được gọi noticeQuickApprove');

  // B3 & B4: Thông báo có mục gốc đã xóa -> ctx.missing = true; thông báo cũ không ref -> action_url = null
  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const adminRow = db.prepare("SELECT id FROM users WHERE username='admin'").get();
  const nowMs = Date.now();
  db.prepare("INSERT INTO notices(id,user_id,kind,title,body,ref,created,read) VALUES('ntf-deleted',?,'contest','Bài đã xóa','Nội dung gốc vẫn phải hiện','contest-khong-ton-tai',?,0)").run(adminRow.id, nowMs);
  db.prepare("INSERT INTO notices(id,user_id,kind,title,body,ref,created,read) VALUES('ntf-legacy',?,'info','Thông báo cũ','Không có ref thì không đoán đường dẫn',NULL,?,0)").run(adminRow.id, nowMs - 1000);

  const detDel = await call('noticeDetail', { id: 'ntf-deleted' }, admCk);
  assert.equal(detDel.status, 200);
  assert.equal(detDel.data.ctx.missing, true, 'Bài đã xóa phải báo missing=true');
  assert.equal(detDel.data.notice.body, 'Nội dung gốc vẫn phải hiện');

  const detLeg = await call('noticeDetail', { id: 'ntf-legacy' }, admCk);
  assert.equal(detLeg.status, 200);
  assert.equal(detLeg.data.ctx.action_url, null, 'Thông báo cũ không có ref không được đoán đường dẫn');

  // C6: Xóa + Hoàn tác (restore)
  const delOp = await call('noticeState', { id: 'ntf-legacy', op: 'delete' }, admCk);
  assert.equal(delOp.status, 200);
  assert.equal((await call('noticeDetail', { id: 'ntf-legacy' }, admCk)).status, 404);
  const resOp = await call('noticeState', { id: 'ntf-legacy', op: 'restore' }, admCk);
  assert.equal(resOp.status, 200);
  assert.equal((await call('noticeDetail', { id: 'ntf-legacy' }, admCk)).status, 200);

  // A5: Kiểm tra đồng bộ số "Chờ chấm" giữa pendingGrading (menu) và teacherToday (trang Hôm nay)
  const pg = await call('pendingGrading', {}, admCk);
  const tt = await call('teacherToday', {}, admCk);
  assert.equal(pg.status, 200);
  assert.equal(tt.status, 200);
  assert.equal(tt.data.pendingGradeTotal, pg.data.total, 'Số Bài chờ chấm ở Hôm nay phải khớp tuyệt đối với menu Chờ chấm');

  // I: 500 thông báo giả -> phân trang nhanh & đầy đủ
  const insN = db.prepare("INSERT INTO notices(id,user_id,kind,title,body,ref,created,read) VALUES(?,?,'info',?,?,?, ?,0)");
  db.exec('BEGIN');
  for (let i = 1; i <= 500; i++) {
    insN.run(`bulk-ntf-${i}`, adminRow.id, `Tin thử số ${i}`, `Nội dung thử ${i}`, `ref-${i}`, nowMs - i * 86400_000 / 2);
  }
  db.exec('COMMIT');
  db.close();

  const p1 = await call('notices', { limit: 30, offset: 0 }, admCk);
  assert.equal(p1.status, 200);
  assert.equal(p1.data.list.length, 30);
  assert.equal(p1.data.has_more, true);
  assert.ok(p1.data.total >= 500);

  // A2 & A3: Kiểm tra mã nguồn bell.js có "Xem tất cả" -> #/thong-bao và dùng notifBucket (không lặp "Trước đó")
  const bellSrc = readFileSync('public/js/bell.js', 'utf8');
  assert.match(bellSrc, /href="#\/thong-bao">Xem tất cả/);
  assert.match(bellSrc, /notifBucket/);
});
