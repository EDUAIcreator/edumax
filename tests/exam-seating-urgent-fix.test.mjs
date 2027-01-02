// Kiểm thử SỬA GẤP: Thi > Sơ đồ chỗ ngồi (DATA_DIR tạm, không chạm dữ liệu thật):
// - 3 lớp 3 buổi riêng (11D2: 46 em, 11D3: 48 em, 11D7: 43 em = 137 em)
// - Nối phòng <-> buổi, chặn mismatch, Bước 5 tách Chỗ ngồi & Mã đề, Chỉ gán mã đề giữ nguyên chỗ
// - Khóa chỗ, Xem trước, Hoàn tác, Đổi chỗ -> "Đã chỉnh tay"
// - Phòng 50 em > 48 ghế báo lý do cụ thể; Đợt thi chung & 1 phòng nhiều buổi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

test('Giao diện 1024px, 2 dòng họ tên, bỏ đuôi - Tin học & định dạng buổi thi', () => {
  const js = readFileSync(new URL('../public/js/thi.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.ok(js.includes('shortClassName'), 'có hàm rút gọn tên lớp bỏ đuôi môn học');
  assert.ok(js.includes('formatSessionOption'), 'có hàm định dạng buổi thi đầy đủ lớp · môn · ngày giờ');
  assert.ok(js.includes('Phòng này không thi buổi này') && js.includes('Mở đúng buổi'), 'có cảnh báo lệch phòng/buổi và nút Mở đúng buổi');
  assert.ok(js.includes('Chỉ gán mã đề') && js.includes('assignExamVariantsOnly'), 'có nút Chỉ gán mã đề');
  assert.ok(js.includes('Đã chỉnh tay'), 'có trạng thái Đã chỉnh tay');
  assert.ok(js.includes("minmax(${isCompact ? '0' : '150px'},1fr)"), 'đủ 4 dãy từ 1024px');
  assert.ok(css.includes('-webkit-line-clamp:2') && css.includes('.thi-scroll-hint'), 'họ tên xuống 2 dòng và có dấu hiệu cuộn ngang');
});

const PORT = 47100 + Math.floor(Math.random() * 200);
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

function makeRows(clsName, count, fam = 'Nguyễn') {
  const fn = ['An', 'Bình', 'Chi', 'Dũng', 'Giang', 'Hà', 'Khánh', 'Lan', 'Minh', 'Nam', 'Oanh', 'Phúc', 'Quân', 'Sơn', 'Thảo', 'Vy'];
  const mn = ['Văn', 'Thị', 'Minh', 'Hoàng'];
  return Array.from({ length: count }, (_, i) => [
    `${fam} ${mn[Math.floor(i / 16) % mn.length]} ${fn[i % fn.length]}`,
    `${String((i % 28) + 1).padStart(2, '0')}/${String((Math.floor(i / 28) % 12) + 1).padStart(2, '0')}/2010`,
    i % 2 === 0 ? 'Nam' : 'Nữ', clsName, 'THPT', '', ''
  ]);
}

test('Tích hợp Sửa gấp Sơ đồ chỗ ngồi: 3 lớp 3 buổi riêng (137 em), Bước 5, Chỉ gán mã đề, Khóa/Hoàn tác & phòng 50 em', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-seatfix-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-seatfix-1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-seatfix-1' });
  const ck = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-seatfix-1', pass: 'MatKhauAdmin1!', pass2: 'MatKhauAdmin1!' }, ck);

  // 1. Tạo 3 lớp mô phỏng đợt thi thật: 11D2 (46 em), 11D3 (48 em), 11D7 (43 em) = 137 em
  const cD2 = (await call('saveClass', { name: '11D2 - Tin học', grade: 11, year: '2026-2027' }, ck)).data.id;
  const cD3 = (await call('saveClass', { name: '11D3 - Tin học', grade: 11, year: '2026-2027' }, ck)).data.id;
  const cD7 = (await call('saveClass', { name: '11D7 - Tin học', grade: 11, year: '2026-2027' }, ck)).data.id;
  assert.equal((await call('bulkStudents', { class_id: cD2, rows: makeRows('11D2 - Tin học', 46, 'Nguyễn'), mode: 'dob', confirm: true }, ck)).status, 200);
  assert.equal((await call('bulkStudents', { class_id: cD3, rows: makeRows('11D3 - Tin học', 48, 'Trần'), mode: 'dob', confirm: true }, ck)).status, 200);
  assert.equal((await call('bulkStudents', { class_id: cD7, rows: makeRows('11D7 - Tin học', 43, 'Lê'), mode: 'dob', confirm: true }, ck)).status, 200);

  // Tạo đợt thi riêng theo lớp & bật per_session
  const tm = (await call('saveExamTerm', {
    title: 'Kiểm tra đánh giá cuối học kỳ I - Tin học 11', school_year: '2026-2027',
    grades: [11], class_ids: [cD2, cD3, cD7], start_date: '2027-01-04', end_date: '2027-01-05',
  }, ck)).data;
  await call('setExamSeatingMode', { term_id: tm.id, seating_mode: 'per_session' }, ck);

  // 3 buổi thi riêng
  const sD2 = (await call('saveExamTermSession', { term_id: tm.id, subject_name: 'Tin học', grade: 11, scope: 'class', class_ids: [cD2], exam_date: '2027-01-04', arrive_time: '09:45', start_time: '10:00', duration_min: 45, mode: 'lab' }, ck)).data.id;
  const sD3 = (await call('saveExamTermSession', { term_id: tm.id, subject_name: 'Tin học', grade: 11, scope: 'class', class_ids: [cD3], exam_date: '2027-01-04', arrive_time: '10:40', start_time: '10:55', duration_min: 45, mode: 'lab' }, ck)).data.id;
  const sD7 = (await call('saveExamTermSession', { term_id: tm.id, subject_name: 'Tin học', grade: 11, scope: 'class', class_ids: [cD7], exam_date: '2027-01-05', arrive_time: '15:15', start_time: '15:30', duration_min: 45, mode: 'lab' }, ck)).data.id;

  // Cấp SBD & chia phòng theo lớp (mỗi phòng 48 ghế chuẩn 4x6x2)
  await call('generateExamSbd', { term_id: tm.id, prefix: '11', start: 1, digits: 4 }, ck);
  const autoRm = await call('autoAssignExamRooms', { term_id: tm.id, max_per_room: 48, mode: 'by_class' }, ck);
  assert.equal(autoRm.status, 200);
  const rooms = (await call('examTermRooms', { term_id: tm.id }, ck)).data;
  assert.equal(rooms.rooms.length, 3);
  const rD2 = rooms.rooms.find(r => r.students.length === 46);
  const rD3 = rooms.rooms.find(r => r.students.length === 48);
  const rD7 = rooms.rooms.find(r => r.students.length === 43);
  assert.ok(rD2 && rD3 && rD7, 'phải có đủ 3 phòng 46, 48, 43 em');

  // Nối phòng <-> buổi chính xác
  assert.deepEqual(rooms.room_sessions[rD7.id], [sD7]);
  assert.deepEqual(rooms.session_rooms[sD7], [rD7.id]);

  // Mở phòng 11D7 với buổi 11D2 -> phải báo sessionMismatch=true & gợi ý sD7, KHÔNG tạo sơ đồ trống!
  const mis = (await call('examSeating', { term_id: tm.id, room_id: rD7.id, session_id: sD2 }, ck)).data;
  assert.equal(mis.sessionMismatch, true);
  assert.equal(mis.suggestedSessionId, sD7);
  assert.equal(mis.seats.length, 0);
  assert.equal((await call('autoArrangeExamSeats', { term_id: tm.id, room_id: rD7.id, session_id: sD2, pattern: 'snake', variants: '101,102,103,104' }, ck)).status, 400);

  // Mở phòng 11D7 đúng buổi sD7 -> thấy đủ 43 em!
  const okD7 = (await call('examSeating', { term_id: tm.id, room_id: rD7.id, session_id: sD7 }, ck)).data;
  assert.equal(okD7.sessionMismatch, false);
  assert.equal(okD7.seats.length, 43);

  // Xếp chỗ + mã đề cho 11D2 (46 em); xếp chỗ KHÔNG mã đề cho 11D3 (48) & 11D7 (43)
  await call('autoArrangeExamSeats', { term_id: tm.id, room_id: rD2.id, session_id: sD2, pattern: 'snake', variants: '101, 102, 103, 104' }, ck);
  await call('autoArrangeExamSeats', { term_id: tm.id, room_id: rD3.id, session_id: sD3, pattern: 'snake', variants: '' }, ck);
  await call('autoArrangeExamSeats', { term_id: tm.id, room_id: rD7.id, session_id: sD7, pattern: 'snake', variants: '' }, ck);

  // Kiểm tra Bước 5: Chỗ ngồi 137/137 · Mã đề 46/137 -> ok=false, chỉ tới phòng thiếu mã đề!
  const sD7After = (await call('examSeating', { term_id: tm.id, room_id: rD7.id, session_id: sD7 }, ck)).data;
  const step5 = sD7After.term.steps.find(x => x.key === 'seating');
  assert.equal(step5.count, 137);
  assert.equal(step5.total, 137);
  assert.equal(step5.coded, 46);
  assert.equal(step5.ok, false);
  assert.ok([rD3.id, rD7.id].includes(step5.firstMissingRoomId));

  // Dùng "Chỉ gán mã đề" cho 11D3 & 11D7 -> giữ nguyên 100% chỗ ngồi, 0 xung đột mã đề!
  const beforeD7Seats = new Map(sD7After.seats.map(s => [s.user_id, s.seat_no]));
  const pvCodes = (await call('assignExamVariantsOnly', { term_id: tm.id, room_id: rD7.id, session_id: sD7, variants: '101, 102, 103, 104', preview: true }, ck)).data;
  assert.equal(pvCodes.preview, true);
  assert.equal(pvCodes.totalSeated, 43);
  assert.equal(pvCodes.conflictCount, 0);

  const runD7Codes = (await call('assignExamVariantsOnly', { term_id: tm.id, room_id: rD7.id, session_id: sD7, variants: '101, 102, 103, 104' }, ck)).data;
  assert.equal(runD7Codes.variantConflictSeats.length, 0);
  for (const s of runD7Codes.seats) assert.equal(s.seat_no, beforeD7Seats.get(s.user_id), 'Chỉ gán mã đề không được đổi chỗ ngồi');

  const runD3Codes = (await call('assignExamVariantsOnly', { term_id: tm.id, room_id: rD3.id, session_id: sD3, variants: '101, 102, 103, 104' }, ck)).data;
  assert.equal(runD3Codes.variantConflictSeats.length, 0);
  // Kiểm tra xuất Excel SBD & Phòng thi (tất cả phòng + riêng phòng 11D7 theo đúng buổi)
  const expAll = await call('exportExamTermRooms', { term_id: tm.id }, ck);
  assert.equal(expAll.status, 200);
  assert.equal(Buffer.from(expAll.data.xlsx, 'base64')[0], 0x50);
  const expOne = await call('exportExamTermRooms', { term_id: tm.id, room_id: rD7.id, session_id: sD7 }, ck);
  assert.equal(expOne.status, 200);
  assert.equal(Buffer.from(expOne.data.xlsx, 'base64')[0], 0x50);
  const step5Done = runD3Codes.term.steps.find(x => x.key === 'seating');
  assert.equal(step5Done.count, 137);
  assert.equal(step5Done.coded, 137);
  assert.equal(step5Done.ok, true);

  // Khóa 1 em ở 11D7 -> Xếp ngẫu nhiên vẫn giữ nguyên em khóa -> Hoàn tác khôi phục chỗ cũ
  const lockStu = runD7Codes.seats[0];
  await call('toggleExamSeatLock', { term_id: tm.id, room_id: rD7.id, session_id: sD7, user_id: lockStu.user_id, locked: true }, ck);
  const randRes = (await call('autoArrangeExamSeats', { term_id: tm.id, room_id: rD7.id, session_id: sD7, pattern: 'random', variants: '101, 102, 103, 104' }, ck)).data;
  assert.equal(randRes.patternUsed, 'random');
  assert.equal(randRes.seats.find(s => s.user_id === lockStu.user_id).seat_no, lockStu.seat_no, 'Em đã khóa phải giữ nguyên chỗ');
  const undone = (await call('restoreExamSeatingSnapshot', { term_id: tm.id, room_id: rD7.id, session_id: sD7, snapshot: randRes.beforeSnapshot }, ck)).data;
  for (const s of undone.seats) assert.equal(s.seat_no, beforeD7Seats.get(s.user_id), 'Hoàn tác phải khôi phục đúng chỗ cũ');

  // Đổi chỗ tay -> patternUsed phải thành 'manual' ("Đã chỉnh tay")
  const sw = (await call('swapExamSeats', { term_id: tm.id, room_id: rD2.id, session_id: sD2, seat_a: 1, seat_b: 2, ver: (await call('examSeating', { term_id: tm.id, room_id: rD2.id, session_id: sD2 }, ck)).data.room.ver }, ck)).data;
  assert.equal(sw.patternUsed, 'manual');

  // 1 phòng dùng cho 2 buổi: thêm buổi thứ 2 cho 11D7 -> room_sessions[rD7.id] có đủ 2 buổi!
  const sD7_2 = (await call('saveExamTermSession', { term_id: tm.id, subject_name: 'Toán', grade: 11, scope: 'class', class_ids: [cD7], exam_date: '2027-01-06', arrive_time: '07:15', start_time: '07:30', duration_min: 90, mode: 'paper' }, ck)).data.id;
  const rooms2 = (await call('examTermRooms', { term_id: tm.id }, ck)).data;
  assert.deepEqual(rooms2.room_sessions[rD7.id], [sD7, sD7_2]);

  // Phòng 50 em > 48 ghế khả dụng -> báo lý do cụ thể!
  const c50 = (await call('saveClass', { name: '11D9 - Tin học', grade: 11, year: '2026-2027' }, ck)).data.id;
  assert.equal((await call('bulkStudents', { class_id: c50, rows: makeRows('11D9 - Tin học', 50, 'Phạm'), mode: 'dob', confirm: true }, ck)).status, 200);
  const tm50 = (await call('saveExamTerm', { title: 'Đợt thi 50 em', school_year: '2026-2027', grades: [11], class_ids: [c50], start_date: '2027-01-08', end_date: '2027-01-08' }, ck)).data;
  await call('generateExamSbd', { term_id: tm50.id, prefix: '50', start: 1, digits: 3 }, ck);
  await call('autoAssignExamRooms', { term_id: tm50.id, max_per_room: 48, mode: 'by_class' }, ck);
  const rms50 = (await call('examTermRooms', { term_id: tm50.id }, ck)).data.rooms;
  const rm50 = rms50[0];
  if (rms50[1]) {
    for (const st of rms50[1].students) await call('moveExamStudentRoom', { term_id: tm50.id, user_id: st.user_id, to_room_id: rm50.id }, ck);
  }
  const overRes = await call('autoArrangeExamSeats', { term_id: tm50.id, room_id: rm50.id, pattern: 'snake', variants: '101,102,103,104' }, ck);
  assert.equal(overRes.status, 400);
  assert.ok(overRes.data.error.includes('48') && overRes.data.error.includes('50'), `Phải nêu rõ 48 ghế / 50 em: ${overRes.data.error}`);
});
