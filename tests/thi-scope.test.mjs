// Kiểm thử 1 đợt thi có cả buổi Thi chung và buổi Thi riêng theo từng lớp (mỗi lớp giờ khác nhau, báo trùng chính xác theo lớp, học sinh chỉ thấy lịch của lớp mình).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PORT = 4910 + Math.floor(Math.random() * 15), B = `http://localhost:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'edumax-scope-'));
const P = 'MatKhauScope1!';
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

const admin = client(), stuA1 = client(), stuA2 = client();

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

test('1 đợt thi kết hợp Thi chung + Thi riêng theo lớp: không báo trùng chéo lớp, báo trùng đúng lớp, HS chỉ thấy lịch lớp mình', async () => {
  const c1 = await admin('saveClass', { name: '10A1', grade: 10 });
  const c2 = await admin('saveClass', { name: '10A2', grade: 10 });
  const b1 = await admin('bulkStudents', { class_id: c1.id, rows: [['hs_a1_1', 'Nguyễn Văn An']], confirm: true });
  const b2 = await admin('bulkStudents', { class_id: c2.id, rows: [['hs_a2_1', 'Trần Thị Bình']], confirm: true });

  await stuA1('login', { username: b1.rows[0].username, pass: b1.rows[0].pass });
  await stuA1('changePassword', { old: b1.rows[0].pass, pass: 'HocSinhA1_123!' });
  await stuA1('login', { username: b1.rows[0].username, pass: 'HocSinhA1_123!' });

  await stuA2('login', { username: b2.rows[0].username, pass: b2.rows[0].pass });
  await stuA2('changePassword', { old: b2.rows[0].pass, pass: 'HocSinhA2_123!' });
  await stuA2('login', { username: b2.rows[0].username, pass: 'HocSinhA2_123!' });

  const term = await admin('saveExamTerm', { title: 'Thi HK1 Chung & Riêng', school_year: '2026-2027', grades: [10], class_ids: [c1.id, c2.id], start_date: '2027-01-15', end_date: '2027-01-18' });

  // 1. Buổi Thi chung cả khối 10: Toán 15/01 07:30
  await admin('saveExamTermSession', { term_id: term.id, subject_name: 'Toán', scope: 'common', grade: 10, exam_date: '2027-01-15', arrive_time: '07:15', start_time: '07:30', duration_min: 90, mode: 'paper' });

  // 2. Lập lịch thi riêng từng lớp môn Tin học: 10A1 thi 16/01 07:30, 10A2 thi 16/01 09:30
  const bat = await admin('saveExamClassSessions', {
    term_id: term.id, subject_name: 'Tin học', duration_min: 45, mode: 'lab',
    items: [
      { class_id: c1.id, exam_date: '2027-01-16', arrive_time: '07:15', start_time: '07:30', notes: 'Phòng máy 1' },
      { class_id: c2.id, exam_date: '2027-01-16', arrive_time: '09:15', start_time: '09:30', notes: 'Phòng máy 1' },
    ],
  });
  assert.equal(bat.created, 2);
  assert.equal(bat.conflicts.length, 0);

  // 3. Thêm buổi Thi riêng cho 10A2 môn Vật lý lúc 07:30 ngày 16/01 (cùng giờ với Tin học của 10A1) -> KHÔNG báo trùng!
  const lyA2 = await admin('saveExamTermSession', { term_id: term.id, subject_name: 'Vật lý', scope: 'class', class_ids: [c2.id], exam_date: '2027-01-16', arrive_time: '07:15', start_time: '07:30', duration_min: 45, mode: 'paper' });
  assert.equal(lyA2.conflicts.length, 0, '10A1 và 10A2 thi khác môn cùng giờ không được báo trùng học sinh');

  // 4. Công bố đợt thi -> kiểm tra từng học sinh chỉ thấy Thi chung + Thi riêng của ĐÚNG LỚP MÌNH
  await admin('publishExamTerm', { term_id: term.id, send_notify: false });
  const m1 = await stuA1('myExamSchedule');
  const s1Names = m1.terms[0].sessions.map(s => `${s.subject_name}@${s.start_time}`);
  assert.deepEqual(s1Names, ['Toán@07:30', 'Tin học@07:30'], 'HS 10A1 chỉ thấy Toán (chung) và Tin học 07:30 (riêng 10A1)');

  const m2 = await stuA2('myExamSchedule');
  const s2Names = m2.terms[0].sessions.map(s => `${s.subject_name}@${s.start_time}`);
  assert.deepEqual(s2Names, ['Toán@07:30', 'Vật lý@07:30', 'Tin học@09:30'], 'HS 10A2 chỉ thấy Toán (chung) + Vật lý 07:30 + Tin học 09:30');

  // 5. Thêm buổi trùng giờ cho CHÍNH lớp 10A1 (16/01 07:30) -> CÓ báo trùng
  const dupA1 = await admin('saveExamTermSession', { term_id: term.id, subject_name: 'Hóa học', scope: 'class', class_ids: [c1.id], exam_date: '2027-01-16', arrive_time: '07:15', start_time: '07:30', duration_min: 45, mode: 'paper' });
  assert.equal(dupA1.conflicts.length, 1, 'phải báo trùng khi chính lớp 10A1 có 2 môn cùng giờ');

  // 6. Chia phòng thi theo từng lớp (không trộn lớp, đặt tên theo lớp)
  const dummyPass = db.prepare("SELECT pass FROM users WHERE username='admin'").get().pass;
  const nowMs = Date.now();
  const insU = db.prepare("INSERT INTO users(id,username,name,role,status,pass,must_change,dob,created) VALUES(?,?,?,'student','active',?,0,'2011-05-05',?)");
  const insM = db.prepare("INSERT OR IGNORE INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)");
  db.exec('BEGIN');
  for (let i = 2; i <= 30; i++) { insU.run(`ca1_${i}`, `hsa1_${i}`, `Lê Lớp Một ${i}`, dummyPass, nowMs); insM.run(c1.id, `ca1_${i}`, nowMs); }
  for (let i = 2; i <= 20; i++) { insU.run(`ca2_${i}`, `hsa2_${i}`, `Lê Lớp Hai ${i}`, dummyPass, nowMs); insM.run(c2.id, `ca2_${i}`, nowMs); }
  db.exec('COMMIT');
  const termClsRm = await admin('saveExamTerm', { title: 'Thi chia phòng theo lớp', school_year: '2026-2027', grades: [10], class_ids: [c1.id, c2.id] });
  // max 48 -> mỗi lớp 1 phòng riêng: Phòng 10A1 (30 em), Phòng 10A2 (20 em)
  const r48 = await admin('autoAssignExamRooms', { term_id: termClsRm.id, max_per_room: 48, mode: 'class', balance: true });
  assert.deepEqual(r48.rooms.map(r => `${r.name}:${r.students.length}`), ['Phòng 10A1:30', 'Phòng 10A2:20']);
  // max 24 + chia đều -> 10A1 tách 2 phòng riêng (15 + 15), 10A2 1 phòng riêng (20), tuyệt đối không trộn lớp
  const r24 = await admin('autoAssignExamRooms', { term_id: termClsRm.id, max_per_room: 24, mode: 'class', balance: true });
  assert.deepEqual(r24.rooms.map(r => `${r.name}:${r.students.length}`), ['10A1 - P1:15', '10A1 - P2:15', 'Phòng 10A2:20']);
  for (const rm of r24.rooms) {
    assert.equal(new Set(rm.students.map(s => s.class_name)).size, 1, `phòng ${rm.name} chỉ được chứa đúng 1 lớp`);
  }

  // 7. Đợt chỉ có buổi Thi riêng (perClassOnly): kể cả gọi mode='mix' vẫn bắt buộc chia phòng riêng từng lớp, và chặn chuyển HS sang phòng lớp khác
  await admin('saveExamClassSessions', {
    term_id: termClsRm.id, subject_name: 'Tin học', duration_min: 45, mode: 'lab',
    items: [
      { class_id: c1.id, exam_date: '2027-01-20', start_time: '07:30' },
      { class_id: c2.id, exam_date: '2027-01-21', start_time: '09:30' },
    ],
  });
  const rForced = await admin('autoAssignExamRooms', { term_id: termClsRm.id, max_per_room: 48, mode: 'mix' });
  assert.equal(rForced.perClassOnly, true);
  assert.deepEqual(rForced.rooms.map(r => r.name), ['Phòng 10A1', 'Phòng 10A2'], 'đợt thi riêng bắt buộc mỗi lớp 1 phòng riêng, không trộn');
  await admin('moveExamStudentRoom', { term_id: termClsRm.id, user_id: rForced.rooms[0].students[0].user_id, to_room_id: rForced.rooms[1].id }, true);
  assert.equal(admin.status, 400, 'không được chuyển học sinh 10A1 sang phòng của lớp 10A2 trong đợt thi riêng');
});
