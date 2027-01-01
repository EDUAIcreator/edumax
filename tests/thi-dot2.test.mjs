// Kiểm thử Đợt 2 — Phòng thi, Sơ đồ chỗ ngồi, Mã đề không trùng kề, Xuất Excel (DATA_DIR tạm).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PORT = 4920 + Math.floor(Math.random() * 35), B = `http://localhost:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'edumax-thi2-'));
const P = 'MatKhauThiDot2!';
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

const admin = client(), stuClient = client();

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

test('235 em khối 10 (5 lớp), phòng 24 chỗ -> 10 phòng không thiếu/trùng, chia đều, chỗ hỏng, mã đề không trùng kề, đổi chỗ + khóa + hoàn tác, cảnh báo giám thị, bảo mật', async () => {
  const gv1 = await admin('createUser', { username: 'gvthi1', name: 'Nguyễn Giáo Viên Một', role: 'teacher' });
  const gv1Id = db.prepare("SELECT id FROM users WHERE username='gvthi1'").get().id;
  const clsIds = [];
  for (let i = 1; i <= 5; i++) {
    const c = await admin('saveClass', { name: `10A${i}`, grade: 10 });
    clsIds.push(c.id);
  }
  // Gán gvthi1 dạy lớp 10A1 để kiểm cảnh báo giám thị coi lớp mình dạy
  db.prepare('UPDATE classes SET teacher_id=? WHERE id=?').run(gv1Id, clsIds[0]);

  const nowMs = Date.now();
  const insU = db.prepare("INSERT INTO users(id,username,name,role,status,pass,must_change,dob,created) VALUES(?,?,?,'student','active',?,0,'2011-05-10',?)");
  const insM = db.prepare("INSERT OR IGNORE INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)");
  const dummyPass = db.prepare("SELECT pass FROM users WHERE username='admin'").get().pass;
  let firstStuId = null;
  db.exec('BEGIN');
  for (let cIdx = 0; cIdx < 5; cIdx++) {
    for (let j = 0; j < 47; j++) {
      const uid = `u2_${cIdx}_${j}`;
      insU.run(uid, `hs2_${cIdx}_${j}`, `Nguyễn Học Sinh ${String.fromCharCode(65 + (j % 26))}${j}`, dummyPass, nowMs);
      insM.run(clsIds[cIdx], uid, nowMs);
      if (!firstStuId) firstStuId = uid;
    }
  }
  db.exec('COMMIT');

  const term = await admin('saveExamTerm', { title: 'Thi HK1 Khối 10', school_year: '2026-2027', grades: [10], class_ids: clsIds, start_date: '2027-01-15', end_date: '2027-01-20' });
  assert.equal(term.steps[0].count, 235);
  await admin('generateExamSbd', { term_id: term.id, prefix: '', start: 100001, digits: 6 });

  // 1. Chia phòng tự động 24 chỗ/phòng -> đúng 10 phòng, đủ 235 em không trùng
  const r1 = await admin('autoAssignExamRooms', { term_id: term.id, max_per_room: 24, mode: 'sbd', balance: false });
  assert.equal(r1.rooms.length, 10, '235 em / 24 chỗ phải ra đúng 10 phòng');
  const allAssigned = r1.rooms.flatMap(r => r.students.map(s => s.user_id));
  assert.equal(allAssigned.length, 235);
  assert.equal(new Set(allAssigned).size, 235, 'không em nào bị trùng phòng');
  assert.equal(r1.shortSeats, 0);

  // 2. Chia đều -> 5 phòng 24 em + 5 phòng 23 em
  const rBal = await admin('autoAssignExamRooms', { term_id: term.id, max_per_room: 24, mode: 'mix', balance: true });
  const counts = rBal.rooms.map(r => r.students.length).sort((a, b) => b - a);
  assert.deepEqual(counts, [24, 24, 24, 24, 24, 23, 23, 23, 23, 23]);

  // 3. Phòng có chỗ hỏng -> báo thiếu chỗ khi giữ nguyên 10 phòng (use_existing: true) & không xếp vào chỗ hỏng
  const p01 = rBal.rooms[0];
  await admin('saveExamTermRoom', { id: p01.id, term_id: term.id, name: p01.name, capacity: 24, rows_n: 4, cols_n: 3, seats_per_desk: 2, broken_seats: [3, 12], proctor1_id: gv1Id });
  const rBroken = await admin('autoAssignExamRooms', { term_id: term.id, max_per_room: 24, mode: 'sbd', use_existing: true });
  // Tổng khả dụng = 22 + 9*24 = 238 >= 235 -> đủ, nhưng nếu giảm capacity phòng 1 xuống 10 -> thiếu 9 chỗ
  await admin('saveExamTermRoom', { id: p01.id, term_id: term.id, name: p01.name, capacity: 12, rows_n: 4, cols_n: 3, seats_per_desk: 2, broken_seats: [3, 12], proctor1_id: gv1Id });
  const rShort = await admin('autoAssignExamRooms', { term_id: term.id, max_per_room: 24, mode: 'sbd', use_existing: true });
  assert.equal(rShort.shortSeats, 9, 'phải báo thiếu đúng 9 chỗ');
  assert.ok(rShort.warnings.some(w => w.kind === 'proctor_own_class'), 'phải cảnh báo giám thị coi lớp mình dạy');

  // Khôi phục capacity 24 (chỗ hỏng 3, 12 -> 22 chỗ khả dụng) và xếp chỗ tự động
  await admin('saveExamTermRoom', { id: p01.id, term_id: term.id, name: p01.name, capacity: 24, rows_n: 4, cols_n: 3, seats_per_desk: 2, broken_seats: [3, 12], proctor1_id: gv1Id });
  await admin('autoAssignExamRooms', { term_id: term.id, max_per_room: 24, mode: 'mix', balance: true, use_existing: true });

  // 4. Xếp chỗ tự động (chữ S) với 4 mã đề -> không có chỗ hỏng bị xếp, không có 2 em cạnh/trước/sau trùng mã đề
  const seat4 = await admin('autoArrangeExamSeats', { term_id: term.id, room_id: p01.id, pattern: 'snake', variants: ['101', '102', '103', '104'] });
  assert.equal(seat4.variantWarning, '');
  assert.deepEqual(seat4.variantConflictSeats, []);
  const bySeat = new Map(seat4.seats.filter(s => s.seat_no).map(s => [Number(s.seat_no), s]));
  assert.ok(!bySeat.has(3) && !bySeat.has(12), 'không được xếp học sinh vào chỗ hỏng 3 hoặc 12');
  // Số chỗ cố định theo dãy: seatNo = d * (rowsN * spd) + r * spd + k + 1
  const seatAt = (r, c) => bySeat.get(Math.floor(c / 2) * (4 * 2) + r * 2 + (c % 2) + 1);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 6; c++) {
      const cur = seatAt(r, c);
      if (!cur) continue;
      if (c > 0) { const left = seatAt(r, c - 1); if (left) assert.notEqual(cur.variant_code, left.variant_code, 'ngồi cạnh không được trùng mã đề'); }
      if (r > 0) { const up = seatAt(r - 1, c); if (up) assert.notEqual(cur.variant_code, up.variant_code, 'ngồi trước/sau không được trùng mã đề'); }
    }
  }
  // 1 mã đề -> phải có cảnh báo
  const seat1 = await admin('autoArrangeExamSeats', { term_id: term.id, room_id: p01.id, pattern: 'interleave', variants: ['101'] });
  assert.ok(seat1.variantWarning.length > 0, 'chỉ có 1 mã đề phải báo cảnh báo');

  // 5. Đổi chỗ rồi hoàn tác + khóa chỗ
  const uSeat1 = seat1.seats.find(s => s.seat_no === 1)?.user_id;
  const uSeat2 = seat1.seats.find(s => s.seat_no === 2)?.user_id;
  assert.ok(uSeat1 && uSeat2);
  const sw1 = await admin('swapExamSeats', { term_id: term.id, room_id: p01.id, seat_a: 1, seat_b: 2 });
  assert.equal(sw1.seats.find(s => s.seat_no === 1)?.user_id, uSeat2);
  const swUndo = await admin('swapExamSeats', { term_id: term.id, room_id: p01.id, seat_a: 1, seat_b: 2 });
  assert.equal(swUndo.seats.find(s => s.seat_no === 1)?.user_id, uSeat1);

  await admin('toggleExamSeatLock', { term_id: term.id, room_id: p01.id, user_id: uSeat1, locked: true });
  await admin('swapExamSeats', { term_id: term.id, room_id: p01.id, seat_a: 1, seat_b: 2 }, true);
  assert.equal(admin.status, 400, 'không được đổi chỗ đã khóa');

  // 6. Xuất Excel phòng thi hợp lệ
  const exp = await admin('exportExamTermRooms', { term_id: term.id });
  assert.equal(Buffer.from(exp.xlsx, 'base64').slice(0, 2).toString(), 'PK');

  // 7. Học sinh gọi thẳng API phòng thi / sơ đồ bị 403
  const rs = await admin('resetPassword', { id: firstStuId });
  await stuClient('login', { username: rs.username, pass: rs.pass });
  await stuClient('changePassword', { old: rs.pass, pass: 'HocSinhThi2!' });
  await stuClient('login', { username: rs.username, pass: 'HocSinhThi2!' });
  await stuClient('examTermRooms', { term_id: term.id }, true);
  assert.equal(stuClient.status, 403);
  await stuClient('examSeating', { term_id: term.id, room_id: p01.id }, true);
  assert.equal(stuClient.status, 403);

  // 8. Phòng tối đa 48 học sinh ngồi: 235 em / 48 chỗ -> 5 phòng (48x4 + 43), xếp đủ 48 chỗ không trùng mã đề kề
  const term48 = await admin('saveExamTerm', { title: 'Thi HK1 Phòng 48', school_year: '2026-2027', grades: [10], class_ids: clsIds, start_date: '2027-01-15', end_date: '2027-01-20' });
  await admin('generateExamSbd', { term_id: term48.id, prefix: '', start: 200001, digits: 6 });
  const r48 = await admin('autoAssignExamRooms', { term_id: term48.id, max_per_room: 48, mode: 'sbd' });
  assert.equal(r48.rooms.length, 5, '235 em / 48 chỗ phải ra đúng 5 phòng');
  assert.equal(r48.rooms[0].students.length, 48);
  assert.equal(r48.rooms[0].rows_n * r48.rooms[0].cols_n * r48.rooms[0].seats_per_desk, 48, 'lưới phòng 48 phải đủ 48 chỗ (6x4x2)');
  const s48 = await admin('autoArrangeExamSeats', { term_id: term48.id, room_id: r48.rooms[0].id, pattern: 'snake', variants: ['101', '102', '103', '104'] });
  assert.equal(s48.seats.filter(x => x.seat_no).length, 48, 'phải xếp đủ cả 48 em vào sơ đồ');
  assert.equal(s48.variantWarning, '');
});
