// Kiểm thử tự động Phần 1 (Bỏ Ảnh chờ duyệt), Phần 2 (Hồ sơ của tôi) và Phần 3 (Cổng Phụ huynh /ph/[token])
// trên DATA_DIR tạm với 100% tài khoản & lớp giả.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { inspectAvatar } from '../server/avatar.mjs';

test('Phần 1: Kiểm tra tệp ảnh giả / SVG / quá 5 MB bị từ chối ở máy chủ', () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  assert.equal(inspectAvatar(svg).ok, false, 'Phải từ chối SVG');
  const fake = Buffer.from('not an image file');
  assert.equal(inspectAvatar(fake).ok, false, 'Phải từ chối tệp giả ảnh');
  const huge = Buffer.alloc(6 * 1024 * 1024);
  huge[0] = 0x89; huge.write('PNG', 1);
  assert.equal(inspectAvatar(huge).ok, false, 'Phải từ chối tệp quá 5 MB');
  const appSrc = readFileSync(join(process.cwd(), 'public/js/app.js'), 'utf8');
  assert.ok(!appSrc.includes("'/anh-cho-duyet', 'users'"), 'Đã xóa Ảnh chờ duyệt khỏi menu');
});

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
async function callPh(ep, body = {}) {
  const res = await fetch(`${BASE}/api/ph/${ep}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers };
}

test('Tích hợp Phần 1–3: Hồ sơ của tôi, chặn nâng quyền, riêng tư bạn cùng lớp, Link phụ huynh & thu hồi tức thì', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-p123-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-p123-test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-p123-test' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-p123-test', pass: 'AdminPass123!', pass2: 'AdminPass123!' }, admCk);

  // Tạo lớp giả & 2 học sinh giả
  const clsId = (await call('saveClass', { name: '10P1', grade: 10, school: 'THPT Mẫu', school_year: '2026-2027' }, admCk)).data.id;
  const bk = await call('bulkStudents', { class_id: clsId, rows: [
    ['Nguyễn Văn A', '05/04/2011', 'Nam', '10P1', 'THPT Mẫu', 'hsp1a', ''],
    ['Trần Thị B', '06/05/2011', 'Nữ', '10P1', 'THPT Mẫu', 'hsp1b', ''],
  ], mode: 'dob', confirm: true }, admCk);
  const s1Row = bk.data.rows[0], s2Row = bk.data.rows[1];
  const l1 = await call('login', { username: s1Row.username, pass: s1Row.pass });
  if (l1.data.must) await call('changePassword', { old: s1Row.pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, l1.cookie);
  const s1Ck = l1.cookie;
  const l2 = await call('login', { username: s2Row.username, pass: s2Row.pass });
  if (l2.data.must) await call('changePassword', { old: s2Row.pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, l2.cookie);
  const s2Ck = l2.cookie;

  // --- PHẦN 2: Học sinh tự sửa hồ sơ + chặn giả mạo role/username + riêng tư bạn cùng lớp ---
  const pBefore = (await call('myProfile', {}, s1Ck)).data;
  assert.ok(pBefore.parent_privacy_notice.includes('Phụ huynh có thể xem'), 'HS thấy rõ thông báo phụ huynh xem được gì');

  const pUpd = await call('updateMyProfile', {
    name: 'Nguyễn Văn An Mới',
    email: 'anmoi@example.com',
    phone: '0912345678',
    bio: 'Thích học Tin học',
    role: 'admin',          // phải bị bỏ qua!
    username: 'hack_admin', // phải bị bỏ qua!
  }, s1Ck);
  assert.equal(pUpd.status, 200);
  assert.equal(pUpd.data.name, 'Nguyễn Văn An Mới');
  assert.equal(pUpd.data.role, 'student', 'Máy chủ phải bỏ qua trường role');
  assert.equal(pUpd.data.username, s1Row.username, 'Máy chủ phải bỏ qua trường username');

  // Bạn cùng lớp chỉ thấy họ tên, ảnh và giới thiệu ngắn — KHÔNG thấy email, SĐT, ngày sinh!
  const pubP = (await call('publicUserProfile', { user_id: pBefore.id }, s2Ck)).data;
  assert.equal(pubP.name, 'Nguyễn Văn An Mới');
  assert.equal(pubP.bio, 'Thích học Tin học');
  assert.equal(pubP.email, undefined, 'Bạn cùng lớp không được thấy email');
  assert.equal(pubP.phone, undefined, 'Bạn cùng lớp không được thấy SĐT');
  assert.equal(pubP.dob, undefined, 'Bạn cùng lớp không được thấy ngày sinh');

  // Giáo viên khôi phục tên cũ cho học sinh
  const rest = await call('restoreStudentPrevName', { user_id: pBefore.id }, admCk);
  assert.equal(rest.status, 200);
  assert.equal(rest.data.name, 'Nguyễn Văn A');

  // --- PHẦN 3: Cổng Phụ huynh /ph/[token] ---
  // Học sinh gọi parentLinkCreate phải bị chặn 403
  assert.equal((await call('parentLinkCreate', { student_id: pBefore.id }, s1Ck)).status, 403);

  // Tạo tối đa 3 link cho 1 học sinh; link thứ 4 phải bị từ chối
  const lk1 = (await call('parentLinkCreate', { student_id: pBefore.id, label: 'Mẹ' }, admCk)).data.created[0];
  assert.ok(lk1.token.length >= 22, 'Mã link >= 128 bit');
  assert.ok(/^\d{6}$/.test(lk1.pin), 'Mã xác nhận đúng 6 số');
  await call('parentLinkCreate', { student_id: pBefore.id, label: 'Bố' }, admCk);
  await call('parentLinkCreate', { student_id: pBefore.id, label: 'Giám hộ' }, admCk);
  const lk4 = await call('parentLinkCreate', { student_id: pBefore.id, label: 'Thứ 4' }, admCk);
  assert.equal(lk4.status, 400, 'Tối đa 3 link đang hoạt động mỗi học sinh');

  // Kiểm tra DB không lưu plaintext token/PIN
  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const rawRow = db.prepare('SELECT token_hash, pin_hash FROM parent_links WHERE id=?').get(lk1.id);
  assert.notEqual(rawRow.token_hash, lk1.token, 'Token phải lưu dạng băm');
  assert.notEqual(rawRow.pin_hash, lk1.pin, 'PIN 6 số phải lưu dạng băm');
  db.close();

  // Mở GET /ph/[token] -> kiểm headers riêng tư & KHÔNG lộ tên học sinh trước khi nhập mã!
  const htmlRes = await fetch(`${BASE}/ph/${lk1.token}`);
  assert.equal(htmlRes.status, 200);
  assert.ok((htmlRes.headers.get('x-robots-tag') || '').includes('noindex'));
  assert.ok((htmlRes.headers.get('cache-control') || '').includes('no-store'));
  assert.equal(htmlRes.headers.get('referrer-policy'), 'no-referrer');
  const htmlTxt = await htmlRes.text();
  assert.ok(!htmlTxt.includes('Nguyễn Văn A'), 'Trang /ph/ chưa nhập mã không được lộ tên học sinh');

  // Token sai -> 403 chung chung
  assert.equal((await callPh('verify', { token: 'khong-ton-tai-1234567890', pin: '123456' })).status, 403);

  // Sai mã 5 lần -> khóa 15 phút (429)
  const lk2 = (await call('parentLinksList', { class_id: clsId }, admCk)).data.students.find(s => s.id === pBefore.id).links;
  assert.equal(lk2.filter(x => x.active).length, 3);
  for (let i = 0; i < 4; i++) assert.equal((await callPh('verify', { token: lk1.token, pin: '000000' })).status, 403);
  assert.equal((await callPh('verify', { token: lk1.token, pin: '000000' })).status, 429, 'Sai 5 lần phải khóa 15 phút');

  // Tạo link mới (cấp lại) và xác thực đúng -> xem được tổng quan + gửi tin nhắn + xác nhận tháng
  const reissued = (await call('parentLinkAction', { link_id: lk1.id, action: 'reissue' }, admCk)).data.created;
  const ver = await callPh('verify', { token: reissued.token, pin: reissued.pin });
  assert.equal(ver.status, 200);
  assert.ok(ver.data.device_token);

  const ov = await callPh('overview', { token: reissued.token, device_token: ver.data.device_token });
  assert.equal(ov.status, 200);
  assert.equal(ov.data.student.name, 'Nguyễn Văn A');
  assert.equal(ov.data.strengths, 'Chưa đủ bài để nhận xét.');
  assert.equal(ov.data.student.rank, undefined, 'Không lộ thứ hạng lớp');

  // Nhắn giáo viên & xác nhận đã xem tháng
  assert.equal((await callPh('message', { token: reissued.token, device_token: ver.data.device_token, kind: 'xin-nghi', body: 'Con bị sốt nhẹ xin nghỉ hôm nay.' })).status, 200);
  assert.equal((await callPh('ack', { token: reissued.token, device_token: ver.data.device_token })).status, 200);
  const inbox = (await call('parentTeacherMessages', {}, admCk)).data;
  assert.equal(inbox.messages.length, 1);

  // Thu hồi link -> thiết bị đã nhớ mất quyền NGAY LẬP TỨC (403)!
  await call('parentLinkAction', { link_id: reissued.id, action: 'revoke' }, admCk);
  assert.equal((await callPh('overview', { token: reissued.token, device_token: ver.data.device_token })).status, 403, 'Thu hồi link phải mất quyền ngay');
});
