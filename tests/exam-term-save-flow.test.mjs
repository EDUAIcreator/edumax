// Kiểm thử toàn bộ quy trình Đợt thi trên DATA_DIR tạm:
// tạo, sửa, sửa không đổi (không ghi thêm nhật ký), đổi trạng thái, sửa đợt đã công bố (không gửi thông báo/không đổi SBD-chỗ-mã đề),
// nhân bản đợt thi, thêm/sửa buổi thi, cấp SBD, xếp chỗ, gán mã đề.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const PORT = 49910 + Math.floor(Math.random() * 80);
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

test('Quy trình Đợt thi: tạo, sửa, no-op không ghi log, đổi trạng thái, nhân bản, buổi thi, SBD, xếp chỗ, gán mã đề', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-fixs-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-fixs' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-fixs' });
  const ck = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-fixs', pass: 'AdminPass123!', pass2: 'AdminPass123!' }, ck);

  const cls = await call('saveClass', { name: '10A9', grade: 10, school: 'THPT Thử', school_year: '2026-2027' }, ck);
  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const nowMs = Date.now();
  db.exec('BEGIN');
  for (let i = 1; i <= 12; i++) {
    const id = `fx-stu-${i}`;
    db.prepare("INSERT INTO users(id,username,name,role,status,pass,dob,must_change,created) VALUES(?,?,?,'student','active','x','2011-01-01',0,?)").run(id, `fx10a9_${i}`, `Lê Thử Nghiệm ${String(i).padStart(2, '0')}`, nowMs);
    db.prepare("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)").run(cls.data.id, id, nowMs);
  }
  db.exec('COMMIT');

  // 1. Tạo đợt thi
  const t1 = await call('saveExamTerm', { title: 'Đợt thử nghiệm', school_year: '2026-2027', start_date: '2027-01-04', end_date: '2027-01-05', grades: [10], class_ids: [cls.data.id] }, ck);
  assert.equal(t1.status, 200);
  const termId = t1.data.id;
  assert.equal(t1.data.unchanged, false);

  const countAudit = () => db.prepare("SELECT count(*) n FROM audit WHERE action LIKE 'thi: %'").get().n;
  const countNotices = () => db.prepare('SELECT count(*) n FROM notices').get().n;
  const a1 = countAudit();
  const n0 = countNotices();

  // 2. Sửa ngày kết thúc -> thành công, ghi thêm đúng 1 dòng nhật ký
  const t2 = await call('saveExamTerm', { id: termId, title: 'Đợt thử nghiệm', school_year: '2026-2027', start_date: '2027-01-04', end_date: '2027-01-06', status: 'draft', grades: [10], class_ids: [cls.data.id] }, ck);
  assert.equal(t2.status, 200);
  assert.equal(t2.data.end_date, '2027-01-06');
  assert.equal(t2.data.unchanged, false);
  assert.equal(countAudit(), a1 + 1, 'Sửa có thay đổi phải ghi thêm 1 dòng nhật ký');

  // 3. Bấm Lưu lại nhưng KHÔNG đổi gì -> KHÔNG ghi thêm nhật ký
  const t3 = await call('saveExamTerm', { id: termId, title: 'Đợt thử nghiệm', school_year: '2026-2027', start_date: '2027-01-04', end_date: '2027-01-06', status: 'draft', grades: [10], class_ids: [cls.data.id] }, ck);
  assert.equal(t3.status, 200);
  assert.equal(t3.data.unchanged, true);
  assert.equal(countAudit(), a1 + 1, 'Không đổi gì thì KHÔNG được ghi thêm nhật ký');

  // 4. Thêm & sửa buổi thi
  const s1 = await call('saveExamTermSession', { term_id: termId, subject_name: 'Tin học 10', scope: 'class', class_ids: [cls.data.id], exam_date: '2027-01-04', arrive_time: '09:45', start_time: '10:00', duration_min: 45, mode: 'lab' }, ck);
  assert.equal(s1.status, 200);
  const s2 = await call('saveExamTermSession', { id: s1.data.id, term_id: termId, subject_name: 'Tin học 10', scope: 'class', class_ids: [cls.data.id], exam_date: '2027-01-04', arrive_time: '12:45', start_time: '13:00', duration_min: 45, mode: 'lab' }, ck);
  assert.equal(s2.status, 200);

  // 5. Cấp SBD, chia phòng, xếp chỗ, gán mã đề
  const pv = await call('previewExamSbdV2', { term_id: termId, order_mode: 'by_class', format_mode: 'seq', start: 1001, digits: 4 }, ck);
  assert.equal(pv.status, 200);
  const ap = await call('applyExamSbdV2', { term_id: termId, rows: pv.data.rows, order_mode: 'by_class', format_mode: 'seq', start: 1001, digits: 4, sbd_ver: pv.data.sbd_ver }, ck);
  assert.equal(ap.status, 200);
  const ar = await call('autoAssignExamRooms', { term_id: termId, max_per_room: 24, mode: 'class' }, ck);
  assert.equal(ar.status, 200);
  const rms = await call('examTermRooms', { term_id: termId }, ck);
  const rmId = rms.data.rooms[0].id;
  const as = await call('autoArrangeExamSeats', { term_id: termId, room_id: rmId, pattern: 'snake', variants: ['101', '102', '103', '104'] }, ck);
  assert.equal(as.status, 200);
  const av = await call('assignExamVariantsOnly', { term_id: termId, room_id: rmId, variants: ['201', '202', '203', '204'], confirm_published: true }, ck);
  assert.equal(av.status, 200);

  const beforeSnap = db.prepare('SELECT user_id, seat_no, variant_code FROM exam_term_room_students WHERE term_id=? ORDER BY user_id').all(termId);
  const beforeSbd = db.prepare('SELECT user_id, sbd FROM exam_term_students WHERE term_id=? ORDER BY user_id').all(termId);

  // 6. Đổi trạng thái sang Đã công bố, rồi sửa lại đợt đã công bố -> không tự gửi thông báo, không đổi SBD/chỗ/mã đề
  const pub = await call('saveExamTerm', { id: termId, title: 'Đợt thử nghiệm', school_year: '2026-2027', start_date: '2027-01-04', end_date: '2027-01-06', status: 'published', grades: [10], class_ids: [cls.data.id] }, ck);
  assert.equal(pub.status, 200);
  assert.equal(pub.data.status, 'published');
  const editPub = await call('saveExamTerm', { id: termId, title: 'Đợt thử nghiệm (đã sửa)', school_year: '2026-2027', start_date: '2027-01-04', end_date: '2027-01-07', status: 'published', grades: [10], class_ids: [cls.data.id] }, ck);
  assert.equal(editPub.status, 200);
  assert.equal(countNotices(), n0, 'Sửa đợt đã công bố KHÔNG được tự gửi thông báo');
  assert.deepEqual(db.prepare('SELECT user_id, seat_no, variant_code FROM exam_term_room_students WHERE term_id=? ORDER BY user_id').all(termId), beforeSnap, 'Sửa đợt thi không làm đổi chỗ ngồi hay mã đề');
  assert.deepEqual(db.prepare('SELECT user_id, sbd FROM exam_term_students WHERE term_id=? ORDER BY user_id').all(termId), beforeSbd, 'Sửa đợt thi không làm đổi SBD');

  // 7. Nhân bản đợt thi -> thành công, tải lại danh sách vẫn thấy đủ
  const cl = await call('cloneExamTerm', { id: termId }, ck);
  assert.equal(cl.status, 200);
  assert.ok(cl.data.id && cl.data.id !== termId);
  const list = await call('examTerms', {}, ck);
  assert.equal(list.status, 200);
  assert.equal(list.data.length, 2);
  const reloaded = list.data.find(x => x.id === termId);
  assert.equal(reloaded.end_date, '2027-01-07');
  assert.equal(reloaded.status, 'published');
  db.close();
});
