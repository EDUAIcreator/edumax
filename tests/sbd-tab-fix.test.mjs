// Kiểm thử sửa lỗi trang Thi > Số báo danh trên DATA_DIR tạm (đợt thi giả, KHÔNG chạm đợt thật).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const PORT = 49800 + Math.floor(Math.random() * 100);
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

test('Sửa trang Thi > Số báo danh: đủ 7 kiểu, giữ mã đề & chỗ ngồi, khôi phục đủ dữ liệu, lịch sử tiếng Việt, không tự gửi thông báo', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-sbd1-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-sbd1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-sbd1' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-sbd1', pass: 'AdminPass123!', pass2: 'AdminPass123!' }, admCk);

  // Tạo 2 lớp giả + 12 học sinh giả
  const c1 = await call('saveClass', { name: '10A1', grade: 10, school: 'THPT Mẫu', school_year: '2026-2027' }, admCk);
  const c2 = await call('saveClass', { name: '10A2', grade: 10, school: 'THPT Mẫu', school_year: '2026-2027' }, admCk);
  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const nowMs = Date.now();
  db.exec('BEGIN');
  for (let i = 1; i <= 12; i++) {
    const uid = `sbd-stu-${i}`;
    db.prepare("INSERT INTO users(id,username,name,role,status,pass,dob,must_change,created) VALUES(?,?,?,'student','active','x','2011-05-01',0,?)")
      .run(uid, `hssbd_${i}`, `Nguyễn Thị Mẫu ${String.fromCharCode(64 + i)}`, nowMs);
    db.prepare("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)")
      .run(i <= 6 ? c1.data.id : c2.data.id, uid, nowMs);
  }
  db.exec('COMMIT');

  const term = await call('saveExamTerm', { title: 'Đợt thi giả SBD', school_year: '2026-2027', grade: 10, class_ids: [c1.data.id, c2.data.id] }, admCk);
  const termId = term.data.id || term.data.term?.id;

  // 1. Thử xem trước đủ 7 kiểu thứ tự
  for (const mode of ['name_az', 'by_class', 'shuffle_in_class', 'shuffle_all', 'interleave', 'reverse', 'custom']) {
    const pv = await call('previewExamSbdV2', { term_id: termId, order_mode: mode, format_mode: 'seq', start: 1001, digits: 4 }, admCk);
    assert.equal(pv.status, 200, `Kiểu ${mode} phải xem trước thành công`);
    assert.equal(pv.data.rows.length, 12);
  }

  // 2. Lưu Lần 1 (by_class) -> chia phòng, xếp chỗ & gán mã đề
  const pv1 = await call('previewExamSbdV2', { term_id: termId, order_mode: 'by_class', format_mode: 'seq', start: 1001, digits: 4 }, admCk);
  const ap1 = await call('applyExamSbdV2', { term_id: termId, rows: pv1.data.rows, order_mode: 'by_class', format_mode: 'seq', start: 1001, digits: 4, sbd_ver: pv1.data.sbd_ver }, admCk);
  assert.equal(ap1.status, 200);
  await call('autoAssignExamRooms', { term_id: termId, max_per_room: 24, mode: 'sbd' }, admCk);
  const rms = await call('examTermRooms', { term_id: termId }, admCk);
  const rmId = rms.data.rooms[0].id;
  await call('autoArrangeExamSeats', { term_id: termId, room_id: rmId, mode: 'snake', variants: ['101', '102', '103', '104'] }, admCk);

  // Kiểm tra 12/12 đã có chỗ ngồi và mã đề
  const beforeCoded = db.prepare("SELECT count(*) n FROM exam_term_room_students WHERE term_id=? AND seat_no IS NOT NULL AND variant_code IS NOT NULL AND variant_code<>''").get(termId).n;
  assert.equal(beforeCoded, 12, 'Phải có 12/12 em có mã đề trước khi đổi SBD');

  // 3. Lưu Lần 2 (shuffle_in_class) với room_action='keep' -> KHÔNG được mất mã đề hay chỗ ngồi!
  const pv2 = await call('previewExamSbdV2', { term_id: termId, order_mode: 'shuffle_in_class', format_mode: 'seq', start: 2001, digits: 4, reshuffle: true }, admCk);
  const ap2 = await call('applyExamSbdV2', { term_id: termId, rows: pv2.data.rows, order_mode: 'shuffle_in_class', format_mode: 'seq', start: 2001, digits: 4, sbd_ver: pv2.data.sbd_ver, room_action: 'keep' }, admCk);
  assert.equal(ap2.status, 200);
  assert.equal(ap2.data.coded_total, 12, 'Đổi SBD (giữ phòng) KHÔNG được xóa mã đề (vẫn phải 12/12)');
  assert.equal(ap2.data.seated_total, 12, 'Đổi SBD (giữ phòng) KHÔNG được xóa chỗ ngồi');

  // Kiểm tra prev_sbd != sbd (cột Số cũ khác Số mới)
  const stus = await call('examTermStudents', { term_id: termId }, admCk);
  assert.ok(stus.data.students.every(s => s.prev_sbd && s.sbd && s.prev_sbd !== s.sbd), 'Cột Số cũ phải lưu đúng số của lần trước, không giống hệt Số mới');

  // Kiểm tra lịch sử dùng tiếng Việt, không có từ kỹ thuật shuffle_in_class / seq, đánh dấu Đang dùng
  const vers = await call('examSbdVersions', { term_id: termId }, admCk);
  assert.equal(vers.status, 200);
  assert.equal(vers.data[0].is_active, true);
  assert.equal(vers.data[0].order_mode, 'shuffle_in_class');
  assert.equal(vers.data[0].order_label, 'Đảo trong từng lớp');
  assert.ok(!/shuffle_in_class|\bseq\b/.test(vers.data[0].summary), `Tóm tắt lịch sử phải bằng tiếng Việt, thực tế: ${vers.data[0].summary}`);

  // 4. Khôi phục về Lần 1 (trước khi có chỗ ngồi) & khôi phục về Lần 2 (có đủ chỗ ngồi & mã đề)
  const v2Id = vers.data[0].id;
  // Xóa tạm mã đề ở DB rồi khôi phục lại Lần 2 -> phải trả lại đủ 12/12 mã đề!
  db.prepare('UPDATE exam_term_room_students SET variant_code=NULL WHERE term_id=?').run(termId);
  assert.equal(db.prepare("SELECT count(*) n FROM exam_term_room_students WHERE term_id=? AND variant_code IS NOT NULL").get(termId).n, 0);
  const res2 = await call('restoreExamSbdVersion', { term_id: termId, version_id: v2Id }, admCk);
  assert.equal(res2.status, 200);
  assert.equal(res2.data.restored_seats, 12);
  const afterRestoreCoded = db.prepare("SELECT count(*) n FROM exam_term_room_students WHERE term_id=? AND variant_code IS NOT NULL AND variant_code<>''").get(termId).n;
  assert.equal(afterRestoreCoded, 12, 'Khôi phục phải trả lại đầy đủ cả chỗ ngồi và mã đề của phiên bản đó');

  // 5. Không tự gửi thông báo cho học sinh khi đổi SBD
  const notifCount = db.prepare("SELECT count(*) n FROM notices WHERE user_id LIKE 'sbd-stu-%'").get().n;
  assert.equal(notifCount, 0, 'Đổi SBD KHÔNG được tự gửi thông báo cho học sinh');
  db.close();
});
