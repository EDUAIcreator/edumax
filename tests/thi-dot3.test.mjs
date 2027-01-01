// Kiểm thử Đợt 3 — Kiểm tra trước công bố, thông báo có kiểm soát, phân quyền giám thị, điểm danh, màn hình học sinh riêng tư (DATA_DIR tạm).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PORT = 4930 + Math.floor(Math.random() * 25), B = `http://localhost:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'edumax-thi3-'));
const P = 'MatKhauThiDot3!';
let srv, db;

const client = () => {
  let ck = '';
  const f = async (name, d = {}, expectErr = false) => {
    const r = await fetch(`${B}/api/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-EduMax': '1', ...(ck ? { Cookie: ck } : {}) },
      body: JSON.stringify(d),
    });
    const sc = r.headers.get('set-cookie');
    if (sc) ck = sc.split(';')[0];
    const j = await r.json();
    f.status = r.status;
    if (!r.ok && !expectErr) throw new Error(`${name} (${r.status}): ${JSON.stringify(j)}`);
    return j;
  };
  return f;
};

const admin = client(), proctor1 = client(), stu1 = client();

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db'));
  db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P });
  await admin('changePassword', { old: P, pass: P + '9' });
  await admin('login', { username: 'admin', pass: P + '9' });
});

after(async () => {
  try { db?.close(); } catch {}
  if (srv) {
    const done = new Promise(r => srv.once('exit', r));
    srv.kill();
    await done;
  }
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
});

test('kiểm tra trước công bố, công bố có kiểm soát thông báo, giám thị chỉ xem/điểm danh phòng được phân, học sinh chỉ thấy chỗ của mình', async () => {
  const g1 = await admin('createUser', { username: 'giamthi1', name: 'Trần Giám Thị Một', role: 'teacher' });
  await proctor1('login', { username: 'giamthi1', pass: g1.pass });
  await proctor1('changePassword', { old: g1.pass, pass: 'GiamThiMot1!' });
  await proctor1('login', { username: 'giamthi1', pass: 'GiamThiMot1!' });
  const g1Id = db.prepare("SELECT id FROM users WHERE username='giamthi1'").get().id;

  const cls = await admin('saveClass', { name: '10A1', grade: 10 });
  const bs = await admin('bulkStudents', { class_id: cls.id, rows: [['hs3a', 'Nguyễn Minh An'], ['hs3b', 'Lê Hoàng Bình'], ['hs3c', 'Phạm Thu Cúc']], confirm: true });
  const r0 = bs.rows[0];
  await stu1('login', { username: r0.username, pass: r0.pass });
  await stu1('changePassword', { old: r0.pass, pass: 'HocSinhBa1!' });
  await stu1('login', { username: r0.username, pass: 'HocSinhBa1!' });

  const term = await admin('saveExamTerm', { title: 'Thi HK1 2026-2027', school_year: '2026-2027', grades: [10], class_ids: [cls.id], start_date: '2027-01-20', end_date: '2027-01-22' });
  // 1. Pre-publish check phát hiện thiếu buổi thi, thiếu SBD, thiếu phòng
  const chk0 = await admin('examPrePublishCheck', { term_id: term.id });
  assert.equal(chk0.ok, false);
  assert.equal(chk0.missingSbd, 3);
  assert.equal(chk0.missingRoom, 3);

  await admin('saveExamTermSession', { term_id: term.id, subject_name: 'Toán', grade: 10, exam_date: '2027-01-20', arrive_time: '07:15', start_time: '07:30', duration_min: 90, mode: 'paper', notes: 'Mang thước và máy tính' });
  await admin('generateExamSbd', { term_id: term.id, prefix: '', start: 100001, digits: 6 });
  const rm1 = await admin('saveExamTermRoom', { term_id: term.id, name: 'Phòng 01', capacity: 2, rows_n: 2, cols_n: 1, seats_per_desk: 2, proctor1_id: g1Id });
  const rm2 = await admin('saveExamTermRoom', { term_id: term.id, name: 'Phòng 02', capacity: 2, rows_n: 2, cols_n: 1, seats_per_desk: 2 });
  await admin('autoAssignExamRooms', { term_id: term.id, max_per_room: 2, mode: 'sbd', use_existing: true });
  await admin('autoArrangeExamSeats', { term_id: term.id, room_id: rm1.id, pattern: 'snake', variants: ['101', '102'] });

  // Phòng 2 chưa có giám thị -> prePublishCheck báo thiếu giám thị
  const chk1 = await admin('examPrePublishCheck', { term_id: term.id });
  assert.deepEqual(chk1.missingProctors, ['Phòng 02']);

  // 2. Công bố KHÔNG gửi thông báo -> 0 thông báo
  const pub0 = await admin('publishExamTerm', { term_id: term.id, send_notify: false });
  assert.equal(pub0.notified, 0);
  const pub1 = await admin('publishExamTerm', { term_id: term.id, send_notify: true });
  assert.equal(pub1.notified, 3, 'chỉ gửi thông báo khi giáo viên xác nhận send_notify=true');

  // 3. Phân quyền giám thị: giamthi1 chỉ xem & điểm danh được Phòng 01, bị chặn ở Phòng 02
  const myRooms = await proctor1('myProctorRooms');
  assert.equal(myRooms.length, 1);
  assert.equal(myRooms[0].id, rm1.id);

  const p1Seat = await proctor1('proctorRoomSeating', { term_id: term.id, room_id: rm1.id });
  assert.equal(p1Seat.seats.length, 2);
  const att = await proctor1('markExamAttendance', { term_id: term.id, room_id: rm1.id, user_id: p1Seat.seats[0].user_id, status: 'late', note: 'Đến muộn 5 phút' });
  assert.equal(att.attendance, 'late');

  await proctor1('proctorRoomSeating', { term_id: term.id, room_id: rm2.id }, true);
  assert.equal(proctor1.status, 404, 'giám thị không được xem phòng không được phân');

  // 4. Màn hình học sinh: nhận được room_grid + seat_no của chính mình, KHÔNG lộ tên/SBD bạn khác
  const mine = await stu1('myExamSchedule');
  assert.equal(mine.terms.length, 1);
  assert.ok(mine.terms[0].seat_no >= 1);
  assert.ok(mine.terms[0].room_grid?.rows_n === 2);
  const rawJson = JSON.stringify(mine);
  assert.ok(!rawJson.includes('Lê Hoàng Bình') && !rawJson.includes('Phạm Thu Cúc'), 'không được lộ tên học sinh khác trên sơ đồ học sinh');
});
