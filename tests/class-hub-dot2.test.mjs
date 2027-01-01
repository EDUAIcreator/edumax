// Kiểm thử Nâng cấp "Lớp của tôi" — Đợt 2 (Điểm Excel, Chuyên cần 48 HS + Đơn xin nghỉ, Tài liệu/Thông báo, Lịch lớp):
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const PORT = 46500 + Math.floor(Math.random() * 200);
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

test('Tích hợp Đợt 2: Điểm Excel (trống ≠ 0, nháp/công bố, lịch sử, XLSX), Chuyên cần 48 HS (<30s), Đơn xin nghỉ, Tài liệu/TB & Lịch lớp', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-cls2-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-cls2-test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-cls2-test' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-cls2-test', pass: 'MatKhauAdmin2!', pass2: 'MatKhauAdmin2!' }, admCk);

  // Tạo lớp 10A1 (48 học sinh giả) và lớp 10A2 (1 học sinh lớp khác)
  const c1 = (await call('saveClass', { name: '10A1-Dot2', grade: 10, year: '2026-2027' }, admCk)).data.id;
  const c2 = (await call('saveClass', { name: '10A2-Khac', grade: 10, year: '2026-2027' }, admCk)).data.id;

  const firsts = ['An', 'Bình', 'Chi', 'Dũng', 'Em', 'Giang', 'Hà', 'Khánh', 'Lan', 'Minh', 'Nam', 'Oanh', 'Phúc', 'Quân', 'Sơn', 'Thảo'];
  const mids = ['Văn', 'Thị', 'Minh'];
  const rows48 = Array.from({ length: 48 }, (_, i) => [
    `Nguyễn ${mids[Math.floor(i / 16)]} ${firsts[i % 16]}`,
    `${String((i % 28) + 1).padStart(2, '0')}/05/2011`,
    i % 2 === 0 ? 'Nam' : 'Nữ', '10A1-Dot2', 'THPT Ảo', '', ''
  ]);
  const b1 = await call('bulkStudents', { class_id: c1, rows: rows48, mode: 'dob', confirm: true }, admCk);
  assert.equal(b1.status, 200, JSON.stringify(b1.data));
  assert.equal(b1.data.rows.length, 48);

  const b2 = await call('bulkStudents', { class_id: c2, rows: [['Trần Lớp Khác', '05/06/2011', 'Nam', '10A2-Khac', 'THPT Ảo', '', '']], mode: 'dob', confirm: true }, admCk);
  const l1 = await call('login', { username: b1.data.rows[0].username, pass: b1.data.rows[0].pass });
  if (l1.data.must) await call('changePassword', { old: b1.data.rows[0].pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, l1.cookie);
  const l2 = await call('login', { username: b2.data.rows[0].username, pass: b2.data.rows[0].pass });
  if (l2.data.must) await call('changePassword', { old: b2.data.rows[0].pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, l2.cookie);
  const ck1 = l1.cookie, ck2 = l2.cookie;
  const stu1Id = (await call('me', {}, ck1)).data.id;

  // --- 1. BẢNG ĐIỂM KIỂU EXCEL (C.4) ---
  const col1 = (await call('classGradeColSave', { class_id: c1, title: 'KT 15 phút', weight: 1, round_digits: 1 }, admCk)).data.id;
  const col2 = (await call('classGradeColSave', { class_id: c1, title: 'Giữa kỳ', weight: 2, round_digits: 1 }, admCk)).data.id;

  // Nhập col1 = 8.5, để trống col2 = null -> Điểm TB phải là 8.5 (KHÔNG tính ô trống thành 0!)
  assert.equal((await call('classGradeCellsSave', {
    class_id: c1,
    updates: [{ col_id: col1, user_id: stu1Id, score: 8.5 }, { col_id: col2, user_id: stu1Id, score: null }],
  }, admCk)).status, 200);

  let gb = (await call('classGradebookGet', { class_id: c1 }, admCk)).data;
  const row1 = gb.rows.find(r => r.id === stu1Id);
  assert.equal(row1.avg, 8.5, 'Ô trống không được tính thành 0');

  // Sửa điểm 8.5 -> 9.0 -> phải có lịch sử sửa điểm!
  await call('classGradeCellsSave', { class_id: c1, updates: [{ col_id: col1, user_id: stu1Id, score: 9.0 }] }, admCk);
  gb = (await call('classGradebookGet', { class_id: c1 }, admCk)).data;
  assert.ok(gb.history.some(h => h.user_id === stu1Id && h.old_score === 8.5 && h.new_score === 9), 'Phải lưu lịch sử sửa điểm');

  // Lưu nháp vs Công bố: khi còn nháp, HS KHÔNG thấy cột điểm
  let stuHub = (await call('studentMyClassHub', { class_id: c1 }, ck1)).data;
  assert.equal(stuHub.published_grades.cols.length, 0, 'Cột điểm nháp không được hiện cho học sinh');

  await call('classGradePublish', { class_id: c1, col_id: col1, published: true }, admCk);
  stuHub = (await call('studentMyClassHub', { class_id: c1 }, ck1)).data;
  assert.equal(stuHub.published_grades.cols.length, 1);
  assert.equal(stuHub.published_grades.cols[0].score, 9);

  // Bảo mật: HS không gọi được API bảng điểm GV
  assert.equal((await call('classGradebookGet', { class_id: c1 }, ck1)).status, 403);
  assert.equal((await call('classGradeCellsSave', { class_id: c1, updates: [] }, ck1)).status, 403);

  // Xuất Excel bảng điểm trả về file .xlsx hợp lệ (chữ ký PK)
  const xGb = await fetch(`${BASE}/xlsx/gradebook/${c1}`, { headers: { Cookie: admCk } });
  assert.equal(xGb.status, 200);
  const gbBuf = Buffer.from(await xGb.arrayBuffer());
  assert.equal(gbBuf[0], 0x50);
  assert.equal(gbBuf[1], 0x4b);

  // --- 2. CHUYÊN CẦN 48 HS CÓ 3 EM VẮNG/MUỘN & ĐƠN XIN NGHỈ (C.5 & H) ---
  const t0 = Date.now();
  const attDay = (await call('classAttDayGet', { class_id: c1, date: '2027-01-05', period: 1 }, admCk)).data;
  assert.equal(attDay.rows.length, 48);
  assert.equal(attDay.summary.present, 48, 'Mặc định cả 48 em có mặt');

  await call('classAttMark', {
    class_id: c1, date: '2027-01-05', period: 1,
    marks: [
      { user_id: attDay.rows[1].id, status: 'late' },
      { user_id: attDay.rows[2].id, status: 'excused' },
      { user_id: attDay.rows[3].id, status: 'unexcused' },
    ],
  }, admCk);
  const attAfter = (await call('classAttDayGet', { class_id: c1, date: '2027-01-05', period: 1 }, admCk)).data;
  assert.equal(attAfter.summary.present, 45);
  assert.equal(attAfter.summary.late, 1);
  assert.equal(attAfter.summary.excused, 1);
  assert.equal(attAfter.summary.unexcused, 1);
  assert.ok(Date.now() - t0 < 5000, 'Điểm danh 48 em phải xong nhanh gọn');

  // Học sinh gửi đơn xin nghỉ -> GV duyệt -> tự đánh Vắng có phép!
  const lr = await call('classLeaveSubmit', { class_id: c1, att_date: '2027-01-06', period: 2, reason: 'Em bị sốt' }, ck1);
  assert.equal(lr.status, 200);
  assert.equal((await call('classLeaveReview', { class_id: c1, id: lr.data.id, status: 'approved' }, admCk)).status, 200);
  const myAtt = (await call('studentMyAttAndLeaves', { class_id: c1 }, ck1)).data;
  assert.ok(myAtt.marks.some(m => m.att_date === '2027-01-06' && m.status === 'excused'));
  assert.equal((await call('studentMyAttAndLeaves', { class_id: c1 }, ck2)).status, 403, 'HS lớp khác bị chặn 403');

  // Tổng hợp tháng & Xuất Excel chuyên cần
  const mSum = (await call('classAttMonthly', { class_id: c1, month: '2027-01' }, admCk)).data;
  assert.equal(mSum.total_sessions, 2);
  const xAtt = await fetch(`${BASE}/xlsx/attendance/${c1}?class=2027-01`, { headers: { Cookie: admCk } });
  assert.equal(xAtt.status, 200);
  const attBuf = Buffer.from(await xAtt.arrayBuffer());
  assert.equal(attBuf[0], 0x50);
  assert.equal(attBuf[1], 0x4b);

  // --- 3. TÀI LIỆU THEO CHƯƠNG/BÀI, THÔNG BÁO & LỊCH LỚP (C.6, C.7) ---
  const resNow = (await call('classResourceSave', { class_id: c1, chapter: 'Chương 1', lesson: 'Bài 1', title: 'Bài giảng Hàm số', url: 'https://example.com/bai1' }, admCk)).data.id;
  await call('classResourceSave', { class_id: c1, chapter: 'Chương 2', lesson: 'Bài 1', title: 'Bài hẹn giờ tương lai', publish_at: Date.now() + 86400000 }, admCk);
  const stuRes = (await call('classResourcesList', { class_id: c1 }, ck1)).data;
  assert.equal(stuRes.length, 1, 'Tài liệu hẹn giờ tương lai chưa hiện cho HS');

  // HS hỏi bài -> GV ẩn bình luận -> HS không thấy bình luận đã ẩn
  const cm = (await call('classResourceCommentAdd', { class_id: c1, resource_id: resNow, body: 'Thầy ơi bài 2 làm thế nào?' }, ck1)).data.id;
  await call('classResourceCommentHide', { class_id: c1, id: cm, hidden: true }, admCk);
  const stuRes2 = (await call('classResourcesList', { class_id: c1 }, ck1)).data;
  assert.equal(stuRes2[0].comments.length, 0);

  // Thông báo ghim + Em đã đọc
  const nId = (await call('classNoticeSave', { class_id: c1, title: 'Thông báo họp lớp', body: 'Mang đủ vở bài tập', pinned: true }, admCk)).data.id;
  assert.equal((await call('classNoticeMarkRead', { class_id: c1, notice_id: nId }, ck1)).status, 200);
  const nList = (await call('classNoticesList', { class_id: c1 }, admCk)).data;
  assert.equal(nList[0].read_count, 1);

  // Lịch lớp
  await call('classScheduleSave', { class_id: c1, title: 'Tiết Toán đại số', kind: 'lesson', start_at: Date.now() + 3600000, room: 'P.201' }, admCk);
  const sch = (await call('classScheduleList', { class_id: c1 }, ck1)).data;
  assert.ok(sch.items.some(it => it.title === 'Tiết Toán đại số'));
});
