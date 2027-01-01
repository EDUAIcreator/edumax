// Kiểm thử Danh mục "Hôm nay" — Đợt 1: Phông chữ cách điệu < 20KB, Tin tức, Sự kiện,
// hẹn giờ đăng, kiểm quyền lớp trên máy chủ, Em đã đọc, bình luận duyệt, xuất Excel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const TMP = mkdtempSync(join(tmpdir(), 'edumax-hub1-'));
process.env.DATA_DIR = TMP;
const { sanitizePlain, safeLink } = await import('../server/today-hub.mjs');

test('Phông chữ cách điệu Hôm nay lưu cục bộ, chuẩn WOFF2 và dưới 20 KB', () => {
  const p = join(process.cwd(), 'public/fonts/homnay-script.woff2');
  const st = statSync(p);
  assert.ok(st.size > 500 && st.size < 20 * 1024, `size=${st.size}`);
  const buf = readFileSync(p);
  assert.equal(buf.subarray(0, 4).toString('ascii'), 'wOF2');
});

test('Lọc nội dung chặn script/HTML lạ và liên kết javascript:', () => {
  assert.equal(sanitizePlain('Xin chào <script>alert(1)</script><b>bạn</b>'), 'Xin chào bạn');
  assert.equal(safeLink('javascript:alert(1)'), '');
  assert.equal(safeLink('#/thi'), '#/thi');
  assert.equal(safeLink('https://edumax.id.vn'), 'https://edumax.id.vn');
});

const PORT = 43800 + Math.floor(Math.random() * 400);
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

test('Tích hợp máy chủ: Tin tức hẹn giờ, chặn HS lớp khác, Em đã đọc, bình luận duyệt, Sự kiện & Excel', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-hub1-srv-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-hub1-test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
    try { rmSync(TMP, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-hub1-test' });
  assert.equal(lg.status, 200);
  const admCk = lg.cookie;
  if (lg.data.must) {
    await call('changePassword', { old: 'matkhau-hub1-test', pass: 'MatKhauAdmin1!', pass2: 'MatKhauAdmin1!' }, admCk);
  }

  // Tạo 2 lớp: 10A1 và 10A2
  const c1 = (await call('saveClass', { name: '10A1', grade: 10, year: '2026-2027' }, admCk)).data.id;
  const c2 = (await call('saveClass', { name: '10A2', grade: 10, year: '2026-2027' }, admCk)).data.id;

  const b1 = await call('bulkStudents', { class_id: c1, rows: [['Nguyễn Minh An', '05/05/2011', 'Nam', '10A1', 'THPT', '', '']], mode: 'dob', confirm: true }, admCk);
  const b2 = await call('bulkStudents', { class_id: c2, rows: [['Trần Thị Bình', '06/06/2011', 'Nữ', '10A2', 'THPT', '', '']], mode: 'dob', confirm: true }, admCk);
  const u1 = b1.data.rows[0], u2 = b2.data.rows[0];

  const l1 = await call('login', { username: u1.username, pass: u1.pass });
  if (l1.data.must) await call('changePassword', { old: u1.pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, l1.cookie);
  const l2 = await call('login', { username: u2.username, pass: u2.pass });
  if (l2.data.must) await call('changePassword', { old: u2.pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, l2.cookie);
  const ck1 = l1.cookie, ck2 = l2.cookie;

  // 1. Đăng tin quan trọng cho RIÊNG lớp 10A1 (có bật bình luận duyệt trước)
  const n1 = await call('newsSave', {
    title: 'Thông báo họp lớp 10A1', category: 'notice', body: 'Nội dung <script>bad()</script> quan trọng',
    scope: 'class', class_ids: [c1], status: 'published', important: true, comments_on: true,
  }, admCk);
  assert.equal(n1.status, 200);

  // 2. Đăng tin hẹn giờ tương lai cho 10A1 -> HS chưa được thấy
  const nSched = await call('newsSave', {
    title: 'Tin hẹn giờ tuần sau', category: 'article', body: 'Chưa đến giờ',
    scope: 'class', class_ids: [c1], status: 'scheduled', publish_at: Date.now() + 86400000,
  }, admCk);
  assert.equal(nSched.status, 200);

  // HS lớp 10A1 thấy đúng 1 tin (không thấy tin hẹn giờ), nội dung đã lọc script
  const list1 = await call('newsList', {}, ck1);
  assert.equal(list1.data.items.length, 1);
  assert.ok(!list1.data.items[0].body.includes('<script>'));

  // HS lớp 10A2 KHÔNG thấy tin của 10A1, gọi thẳng API newsGet bị chặn 403!
  const list2 = await call('newsList', {}, ck2);
  assert.equal(list2.data.items.length, 0);
  const leak = await call('newsGet', { id: n1.data.id }, ck2);
  assert.equal(leak.status, 403, 'HS lớp khác phải bị chặn 403');

  // 3. Em đã đọc + thống kê đã đọc/chưa đọc
  const rdBefore = await call('newsReadStatus', { id: n1.data.id }, admCk);
  assert.equal(rdBefore.data.unread.length, 1);
  assert.equal((await call('newsMarkRead', { id: n1.data.id }, ck1)).status, 200);
  const rdAfter = await call('newsReadStatus', { id: n1.data.id }, admCk);
  assert.equal(rdAfter.data.read.length, 1);
  assert.equal(rdAfter.data.unread.length, 0);

  // 4. Cảm xúc & bình luận chờ duyệt
  assert.equal((await call('newsReact', { id: n1.data.id, kind: 'heart' }, ck1)).data.toggled, true);
  const cmt = await call('newsCommentAdd', { id: n1.data.id, body: 'Em đã rõ ạ!' }, ck1);
  assert.equal(cmt.data.approved, false, 'bình luận HS mặc định chờ duyệt');
  assert.equal((await call('newsGet', { id: n1.data.id }, ck1)).data.comments.length, 0);
  await call('newsCommentModerate', { comment_id: cmt.data.id, action: 'approve' }, admCk);
  assert.equal((await call('newsGet', { id: n1.data.id }, ck1)).data.comments.length, 1);

  // 5. Sự kiện cho 10A1: HS 10A2 bị chặn 403, HS 10A1 tham gia, xuất Excel chuẩn PK zip
  const ev = await call('eventSave', {
    title: 'Hội xuân 10A1', start_at: Date.now() - 60000, end_at: Date.now() + 3600000,
    location: 'Sân trường', scope: 'class', class_ids: [c1], linked_type: 'arena', linked_ref: 'AB12CD',
  }, admCk);
  assert.equal(ev.status, 200);
  assert.equal((await call('eventJoin', { id: ev.data.id }, ck2)).status, 403, 'HS lớp khác không được tham gia');
  assert.equal((await call('eventJoin', { id: ev.data.id }, ck1)).data.joined, true);
  const xlsx = await call('eventExportXlsx', { id: ev.data.id }, admCk);
  assert.equal(xlsx.status, 200);
  assert.equal(Buffer.from(xlsx.data.b64, 'base64').subarray(0, 2).toString('ascii'), 'PK', 'file Excel hợp lệ');

  // 6. Tóm tắt Việc hôm nay trả đủ 2 tin mới + 1 sự kiện đang mở
  const sum = await call('todayHubSummary', {}, ck1);
  assert.equal(sum.data.latestNews.length, 1);
  assert.equal(sum.data.activeEvent.id, ev.data.id);
  assert.equal(sum.data.openEvents, 1);
});
