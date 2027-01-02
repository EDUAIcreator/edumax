// Kiểm thử Đợt 1 Học sinh xem Lịch thi, SBD & Sơ đồ chỗ ngồi (Mục A, B, C, F, G2, H, I) trên DATA_DIR tạm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { aisleDeskOf } from '../server/exam-sbd-export.mjs';

const PORT = 49850 + Math.floor(Math.random() * 100);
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

test('Học sinh xem Lịch thi & Sơ đồ: so khớp 48/48 em (HS = GV = Excel), ẩn mã đề & tên bạn khác (F/H), che giờ 00:45 (G2)', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-stuexam-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-stuexam' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-stuexam' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-stuexam', pass: 'AdminPass123!', pass2: 'AdminPass123!' }, admCk);

  const cls = await call('saveClass', { name: '11D2', grade: 11, school: 'THPT Mẫu', school_year: '2026-2027' }, admCk);
  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const nowMs = Date.now();
  const students = [];
  db.exec('BEGIN');
  for (let i = 1; i <= 48; i++) {
    const id = `se-stu-${i}`;
    const uname = `hs11d2_${String(i).padStart(2, '0')}`;
    const name = `Trần Minh Học Sinh ${String(i).padStart(2, '0')}`;
    const rawTok = `se-tok-${i}`;
    const hashTok = createHash('sha256').update(rawTok).digest('hex');
    db.prepare("INSERT INTO users(id,username,name,role,status,pass,dob,must_change,created) VALUES(?,?,?,'student','active','x','2010-05-01',0,?)").run(id, uname, name, nowMs);
    db.prepare("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)").run(cls.data.id, id, nowMs);
    db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(hashTok, id, nowMs + 86400_000);
    students.push({ id, uname, name, cookie: `edumax=${rawTok}` });
  }
  db.exec('COMMIT');

  // Tạo đợt thi 48 em, 2 buổi (1 buổi bình thường 10:00, 1 buổi bất thường 00:45), phòng chuẩn 4x6x2, xếp chỗ + 4 mã đề
  const term = await call('saveExamTerm', { title: 'Kiểm tra cuối HK1 - Tin 11', school_year: '2026-2027', grade: 11, class_ids: [cls.data.id] }, admCk);
  const termId = term.data.id || term.data.term?.id;
  await call('saveExamTermSession', { term_id: termId, subject_name: 'Tin học 11', scope: 'class', class_ids: [cls.data.id], exam_date: '2027-01-04', arrive_time: '09:45', start_time: '10:00', duration_min: 45, mode: 'lab' }, admCk);
  await call('saveExamTermSession', { term_id: termId, subject_name: 'Thực hành giờ sai', scope: 'class', class_ids: [cls.data.id], exam_date: '2027-01-05', arrive_time: '00:30', start_time: '00:45', duration_min: 45, mode: 'lab', confirm_odd_time: true }, admCk);

  const pv = await call('previewExamSbdV2', { term_id: termId, order_mode: 'by_class', format_mode: 'seq', start: 1101, digits: 4 }, admCk);
  await call('applyExamSbdV2', { term_id: termId, rows: pv.data.rows, order_mode: 'by_class', format_mode: 'seq', start: 1101, digits: 4, sbd_ver: pv.data.sbd_ver }, admCk);
  await call('autoAssignExamRooms', { term_id: termId, max_per_room: 48, mode: 'class' }, admCk);
  const rms = await call('examTermRooms', { term_id: termId }, admCk);
  const rmId = rms.data.rooms[0].id;
  await call('autoArrangeExamSeats', { term_id: termId, room_id: rmId, mode: 'snake', variants: ['M101', 'M102', 'M103', 'M104'] }, admCk);
  await call('publishExamTerm', { term_id: termId, send_notify: false }, admCk);

  // Lấy sơ đồ giáo viên làm chuẩn đối chiếu
  const gvSeat = await call('examSeating', { term_id: termId, room_id: rmId }, admCk);
  assert.equal(gvSeat.status, 200);
  const gvByUid = new Map((gvSeat.data.seats || []).map(x => [x.user_id, x]));
  assert.equal(gvByUid.size, 48, 'Sơ đồ giáo viên phải có đủ 48 em');

  // 0. Trước khi học sinh nào mở xem: bảng Sẵn sàng báo 0/48 đã xem, 1 buổi giờ bất thường, không lộ mã đề
  const rd0 = await call('examReadinessSummary', { term_id: termId }, admCk);
  assert.equal(rd0.status, 200);
  assert.equal(rd0.data.total_students, 48);
  assert.equal(rd0.data.total_seen, 0, 'Ban đầu chưa em nào xem');
  assert.equal(rd0.data.total_unseen, 48);
  assert.equal(rd0.data.classes[0].odd_time_count, 1, 'Phải báo đúng 1 buổi giờ bất thường 00:45');
  assert.equal(rd0.data.slips.length, 48);
  assert.ok(!/M101|M102|M103|M104/.test(JSON.stringify(rd0.data.slips)), 'Phiếu dự thi cả lớp KHÔNG được chứa mã đề');

  // 0b. Giáo viên "Xem như học sinh" (G3): khớp dữ liệu HS #1, không lộ mã đề, KHÔNG tăng bộ đếm đã xem
  const pvStu = await call('studentExamPreviewForTeacher', { term_id: termId, user_id: 'se-stu-1' }, admCk);
  assert.equal(pvStu.status, 200);
  assert.equal(pvStu.data.term.sbd, gvByUid.get('se-stu-1').sbd);
  assert.equal(pvStu.data.term.seat_no, gvByUid.get('se-stu-1').seat_no);
  assert.ok(!/M101|M102|M103|M104/.test(JSON.stringify(pvStu.data)), 'Xem như học sinh KHÔNG được lộ mã đề');
  const rdAfterPv = await call('examReadinessSummary', { term_id: termId }, admCk);
  assert.equal(rdAfterPv.data.total_seen, 0, 'Xem như học sinh KHÔNG được ghi nhận là học sinh đã xem');

  // 1. So khớp 48/48 em giữa màn hình HS, sơ đồ GV và hàm Excel aisleDeskOf()
  let matched = 0;
  for (const s of students) {
    const r = await call('myExamSchedule', {}, s.cookie);
    assert.equal(r.status, 200);
    const tm = r.data.terms[0];
    const gv = gvByUid.get(s.id);
    assert.equal(tm.sbd, gv.sbd, `SBD phải khớp cho ${s.uname}`);
    assert.equal(tm.seat_no, gv.seat_no, `Số ghế phải khớp cho ${s.uname}`);
    const xlPos = aisleDeskOf(gv.seat_no, 6, 2);
    assert.equal(tm.day, xlPos.day, `Dãy phải khớp Excel cho ${s.uname}`);
    assert.equal(tm.ban, xlPos.ban, `Bàn phải khớp Excel cho ${s.uname}`);
    assert.ok(tm.direction.includes(`dãy ${xlPos.day}, bàn thứ ${xlPos.ban}`), 'Câu chỉ đường phải khớp Dãy & Bàn');

    // Kiểm tra bảo mật trên HS #1: không có mã đề, không có tên/SBD bạn khác
    if (s.id === 'se-stu-1') {
      const rawStr = JSON.stringify(r.data);
      assert.ok(!/M101|M102|M103|M104/.test(rawStr), 'Mục F: KHÔNG được gửi mã đề xuống trình duyệt học sinh');
      assert.ok(!rawStr.includes('Trần Minh Học Sinh 02'), 'Mục H: KHÔNG được gửi tên bạn cùng phòng');
      assert.ok(!rawStr.includes(gvByUid.get('se-stu-2').sbd), 'Mục H: KHÔNG được gửi SBD bạn cùng phòng');
      // Mục G2: Buổi 00:45 phải bị che (time_pending: true, start_time: '')
      const oddS = tm.sessions.find(x => x.subject_name === 'Thực hành giờ sai');
      assert.equal(oddS.time_pending, true, 'Buổi 00:45 phải có time_pending=true');
      assert.equal(oddS.start_time, '', 'Buổi 00:45 KHÔNG được gửi giờ sai xuống học sinh');
    }
    matched++;
  }
  assert.equal(matched, 48, 'Phải khớp đủ 48/48 học sinh');

  // 2. Sau khi cả 48 em mở xem lịch thi: bảng Sẵn sàng cập nhật 48/48 đã xem, 0 chưa xem (E3)
  const rd1 = await call('examReadinessSummary', { term_id: termId }, admCk);
  assert.equal(rd1.data.total_seen, 48, 'Sau khi 48 em xem, total_seen phải là 48');
  assert.equal(rd1.data.total_unseen, 0, 'total_unseen phải là 0');
  db.close();
});
