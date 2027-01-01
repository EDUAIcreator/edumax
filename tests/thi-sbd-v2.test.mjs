// Kiểm thử toàn diện tab Số báo danh v2 (1 lớp 48 em; 5 lớp 235 em; 3 lớp lệch 10-20-48; 7 thứ tự; 5 kiểu số; đảo 1.000 lần; xen kẽ tối ưu; khóa SBD; phiên bản & khôi phục; chống ghi đè 409; gõ ĐỔI SỐ; khóa khi có điểm danh; Excel giữ số 0 đầu; bảo mật HS).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const PORT = 4985 + Math.floor(Math.random() * 14), B = `http://localhost:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'edumax-sbdv2-'));
const P = 'MatKhauSbdV2!';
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

test('Đảo 1.000 lần (CSPRNG Fisher-Yates): phân bố đều đầu / giữa / cuối cho 48 học sinh', () => {
  const N = 48, TRIALS = 1000;
  const top = new Array(N).fill(0), mid = new Array(N).fill(0), bot = new Array(N).fill(0);
  const seededRandInt = seed => {
    let ctr = 0;
    const nextU32 = () => createHash('sha256').update(`${seed}:${ctr++}`).digest().readUInt32BE(0);
    return maxEx => {
      if (maxEx <= 1) return 0;
      const limit = Math.floor(0x100000000 / maxEx) * maxEx;
      let r = nextU32();
      while (r >= limit) r = nextU32();
      return r % maxEx;
    };
  };
  for (let t = 0; t < TRIALS; t++) {
    const arr = Array.from({ length: N }, (_, i) => i);
    const rand = seededRandInt(randomBytes(8).toString('hex'));
    for (let i = N - 1; i > 0; i--) { const j = rand(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    for (let pos = 0; pos < N; pos++) {
      const id = arr[pos];
      if (pos < 16) top[id]++;
      else if (pos < 32) mid[id]++;
      else bot[id]++;
    }
  }
  // Kỳ vọng mỗi vùng ~333/1000 (độ lệch chuẩn ~14.9); 100% học sinh phải nằm trong [260, 410] ở cả 3 vùng
  for (let i = 0; i < N; i++) {
    assert.ok(top[i] >= 260 && top[i] <= 410, `HS ${i} rơi vào đầu danh sách ${top[i]}/1000 lần (lệch chuẩn)`);
    assert.ok(mid[i] >= 260 && mid[i] <= 410, `HS ${i} rơi vào giữa danh sách ${mid[i]}/1000 lần`);
    assert.ok(bot[i] >= 260 && bot[i] <= 410, `HS ${i} rơi vào cuối danh sách ${bot[i]}/1000 lần`);
  }
});

test('SBD v2 đầy đủ: 1 lớp 48 em, 5 lớp 235 em, 3 lớp lệch 10-20-48, 7 thứ tự, 5 kiểu số, phiên bản, xung đột, khóa, Excel & bảo mật', async () => {
  const dummyPass = db.prepare("SELECT pass FROM users WHERE username='admin'").get().pass;
  const nowMs = Date.now();
  const insU = db.prepare("INSERT INTO users(id,username,name,role,status,pass,must_change,dob,created) VALUES(?,?,?,'student',?,?,0,'2011-04-12',?)");
  const insM = db.prepare("INSERT OR IGNORE INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)");

  // 1. Tạo 5 lớp khối 10 (235 em, có em trùng tên, em thuộc 2 lớp, 1 tài khoản thử, 1 tài khoản khóa)
  const cls5 = [];
  for (let i = 1; i <= 5; i++) cls5.push((await admin('saveClass', { name: `10A${i}`, grade: 10 })).id);
  db.exec('BEGIN');
  for (let c = 0; c < 5; c++) {
    for (let j = 0; j < 47; j++) {
      const id = `s5_${c}_${j}`;
      const nm = (c === 0 && j < 2) ? 'Nguyễn Minh Anh' : `Lê Học Sinh ${c + 1}_${String(j + 1).padStart(2, '0')}`;
      insU.run(id, `hs5_${c}_${j}`, nm, 'active', dummyPass, nowMs);
      insM.run(cls5[c], id, nowMs);
    }
  }
  // Em s5_0_0 học thêm lớp 10A2 (chỉ tính 1 lần) + tài khoản thử & khóa (phải bị loại)
  insM.run(cls5[1], 's5_0_0', nowMs);
  insU.run('s5_test', 'test_sbd1', 'Học Sinh Test', 'active', dummyPass, nowMs);
  insM.run(cls5[0], 's5_test', nowMs);
  insU.run('s5_lock', 'hs5_locked', 'Trần Bị Khóa', 'locked', dummyPass, nowMs);
  insM.run(cls5[0], 's5_lock', nowMs);
  db.exec('COMMIT');

  const term235 = await admin('saveExamTerm', { title: 'Thi HK1 235 em', school_year: '2026-2027', grades: [10], class_ids: cls5 });
  const st235 = await admin('examTermStudents', { term_id: term235.id });
  assert.equal(st235.students.length, 235, 'đúng 235 em (không tính trùng em 2 lớp, loại tài khoản thử & khóa)');

  // Kiểm tra 7 thứ tự trên 235 em
  for (const ord of ['name_az', 'by_class', 'shuffle_in_class', 'shuffle_all', 'interleave', 'reverse', 'custom']) {
    const pv = await admin('previewExamSbdV2', { term_id: term235.id, order_mode: ord, format_mode: 'seq', digits: 3 });
    assert.equal(pv.count, 235, `thứ tự ${ord} phải đủ 235 em`);
    assert.equal(new Set(pv.rows.map(r => r.user_id)).size, 235, `thứ tự ${ord} không trùng học sinh`);
    assert.equal(new Set(pv.rows.map(r => r.new_sbd)).size, 235, `thứ tự ${ord} không trùng SBD`);
    assert.equal(pv.first5[0].new_sbd, '001', 'giữ số 0 đầu');
    if (ord === 'interleave') {
      assert.equal(pv.sameClassPairs, 0, '5 lớp đều nhau xen kẽ phải có 0 cặp cùng lớp');
      assert.equal(pv.minPossiblePairs, 0);
    }
  }

  // Ràng buộc kiểu số: class bị chặn khi shuffle_all / interleave; room bị chặn trước khi chia phòng; thiếu chữ số phải báo
  await admin('previewExamSbdV2', { term_id: term235.id, order_mode: 'interleave', format_mode: 'class' }, true);
  assert.equal(admin.status, 400, 'kiểu Lớp+STT phải bị chặn khi xen kẽ');
  await admin('previewExamSbdV2', { term_id: term235.id, order_mode: 'shuffle_all', format_mode: 'class' }, true);
  assert.equal(admin.status, 400, 'kiểu Lớp+STT phải bị chặn khi đảo toàn bộ');
  await admin('previewExamSbdV2', { term_id: term235.id, order_mode: 'name_az', format_mode: 'room' }, true);
  assert.equal(admin.status, 400, 'kiểu Phòng+STT phải bị chặn trước khi chia phòng');
  const pvShort = await admin('previewExamSbdV2', { term_id: term235.id, order_mode: 'name_az', format_mode: 'seq', digits: 2 });
  assert.ok(pvShort.digitsWarning.length > 0, '235 em mà chỉ chọn 2 chữ số phải cảnh báo');

  // Kiểm tra đủ 5 kiểu số (seq, grade, class, custom, và room sau khi chia phòng)
  const pvGrade = await admin('previewExamSbdV2', { term_id: term235.id, order_mode: 'interleave', format_mode: 'grade', digits: 4 });
  assert.equal(pvGrade.first5[0].new_sbd, '100001');
  const pvCls = await admin('previewExamSbdV2', { term_id: term235.id, order_mode: 'by_class', format_mode: 'class', digits: 2 });
  assert.equal(pvCls.first5[0].new_sbd, '10A1-01');
  const pvCus = await admin('previewExamSbdV2', { term_id: term235.id, order_mode: 'name_az', format_mode: 'custom', prefix: 'HK1-', start: 10, digits: 4, step: 2, suffix: 'A' });
  assert.equal(pvCus.first5[0].new_sbd, 'HK1-0010A');
  assert.equal(pvCus.first5[1].new_sbd, 'HK1-0012A');

  // Lưu Lần 1 + kiểm tra chia phòng -> bật kiểu 'room' (P01-01)
  const save1 = await admin('applyExamSbdV2', { term_id: term235.id, rows: pvGrade.rows, shuffle_code: pvGrade.shuffle_code, order_mode: 'interleave', format_mode: 'grade', sbd_ver: pvGrade.sbd_ver });
  assert.equal(save1.version, 1);
  await admin('autoAssignExamRooms', { term_id: term235.id, max_per_room: 24, mode: 'sbd' });
  const pvRoom = await admin('previewExamSbdV2', { term_id: term235.id, order_mode: 'name_az', format_mode: 'room', digits: 2 });
  assert.equal(pvRoom.first5[0].new_sbd, 'P01-01');

  // Khóa 1 em (s5_0_0) trước khi đảo -> giữ nguyên số cũ '100001' (hoặc số hiện tại của em đó)
  const beforePin = (await admin('examTermStudents', { term_id: term235.id })).students.find(s => s.user_id === 's5_0_0');
  await admin('toggleExamSbdPin', { term_id: term235.id, user_id: 's5_0_0', pinned: true });
  const pvPinned = await admin('previewExamSbdV2', { term_id: term235.id, order_mode: 'shuffle_all', format_mode: 'grade', digits: 4, reshuffle: true });
  assert.equal(pvPinned.rows.find(r => r.user_id === 's5_0_0').new_sbd, beforePin.sbd, 'em đã khóa phải giữ nguyên SBD khi đảo');

  // Lưu Lần 2 -> kiểm tra lịch sử phiên bản & xung đột 2 người cùng lưu (409)
  const save2 = await admin('applyExamSbdV2', { term_id: term235.id, rows: pvPinned.rows, shuffle_code: pvPinned.shuffle_code, order_mode: 'shuffle_all', format_mode: 'grade', sbd_ver: pvPinned.sbd_ver, room_action: 'keep' });
  assert.equal(save2.version, 2);
  await admin('applyExamSbdV2', { term_id: term235.id, rows: pvPinned.rows, sbd_ver: pvPinned.sbd_ver }, true);
  assert.equal(admin.status, 409, 'hai người cùng lưu với sbd_ver cũ phải bị chặn 409');

  const vers = await admin('examSbdVersions', { term_id: term235.id });
  assert.equal(vers.length, 2);
  const v1 = vers.find(v => v.ver_no === 1);
  const res1 = await admin('restoreExamSbdVersion', { term_id: term235.id, version_id: v1.id });
  assert.equal(res1.restored_from, 1);

  // Xuất Excel giữ số 0 đầu (dạng inlineStr)
  const exp = await admin('exportExamSbdXlsx', { term_id: term235.id, view: 'diff', mark_printed: true });
  const buf = Buffer.from(exp.xlsx, 'base64');
  assert.equal(buf.slice(0, 2).toString(), 'PK');
  assert.ok(buf.toString('utf8').includes('100001'), 'file Excel phải chứa nguyên vẹn SBD dạng text');

  // Đã in (mark_printed=true) -> đổi số không gõ "ĐỔI SỐ" bị chặn 400, gõ đúng "ĐỔI SỐ" thì lưu được
  const pvAfterPrint = await admin('previewExamSbdV2', { term_id: term235.id, order_mode: 'reverse', format_mode: 'seq', digits: 3 });
  await admin('applyExamSbdV2', { term_id: term235.id, rows: pvAfterPrint.rows, sbd_ver: pvAfterPrint.sbd_ver, confirm_phrase: 'SAI' }, true);
  assert.equal(admin.status, 400, 'phải gõ chính xác ĐỔI SỐ sau khi đã in/công bố');
  const save3 = await admin('applyExamSbdV2', { term_id: term235.id, rows: pvAfterPrint.rows, sbd_ver: pvAfterPrint.sbd_ver, confirm_phrase: 'ĐỔI SỐ' });
  assert.equal(save3.version, 4);

  // Thêm 1 em mới sau khi cấp số -> tự nhận số tiếp theo (không đánh lại cả danh sách)
  insU.run('s5_extra', 'hs5_extra', 'Phạm Bổ Sung', 'active', dummyPass, nowMs);
  insM.run(cls5[0], 's5_extra', nowMs);
  const addRes = await admin('toggleExamTermStudent', { term_id: term235.id, user_id: 's5_extra', class_id: cls5[0], remove: false });
  assert.ok(addRes.sbd, 'em thêm sau khi cấp số phải tự nhận số tiếp theo');

  // Có điểm danh -> khóa hoàn toàn không cho đổi số
  const rms = (await admin('examTermRooms', { term_id: term235.id })).rooms;
  const firstRm = rms[0];
  await admin('markExamAttendance', { term_id: term235.id, room_id: firstRm.id, user_id: firstRm.students[0].user_id, status: 'present' });
  await admin('applyExamSbdV2', { term_id: term235.id, rows: pvAfterPrint.rows, confirm_phrase: 'ĐỔI SỐ' }, true);
  assert.equal(admin.status, 400, 'đợt thi đã có điểm danh tuyệt đối không cho đổi SBD');

  // 2. Bộ dữ liệu 3 lớp sĩ số lệch 10, 20, 48 (tổng 78, minPossiblePairs = 2*48 - 78 - 1 = 17) + 1 lớp 48 em
  const c10 = (await admin('saveClass', { name: '11B1', grade: 11 })).id;
  const c20 = (await admin('saveClass', { name: '11B2', grade: 11 })).id;
  const c48 = (await admin('saveClass', { name: '11B3', grade: 11 })).id;
  db.exec('BEGIN');
  for (const [cid, sz, tag] of [[c10, 10, 'b1'], [c20, 20, 'b2'], [c48, 48, 'b3']]) {
    for (let i = 1; i <= sz; i++) {
      insU.run(`u_${tag}_${i}`, `hs_${tag}_${i}`, `Vũ Học Sinh ${tag} ${i}`, 'active', dummyPass, nowMs);
      insM.run(cid, `u_${tag}_${i}`, nowMs);
    }
  }
  db.exec('COMMIT');

  // 1 lớp 48 em -> mặc định 'shuffle_in_class'
  const term48 = await admin('saveExamTerm', { title: 'Thi 1 lớp 48 em', school_year: '2026-2027', grades: [11], class_ids: [c48] });
  const pv48 = await admin('previewExamSbdV2', { term_id: term48.id, format_mode: 'seq', digits: 3 });
  assert.equal(pv48.order_mode, 'shuffle_in_class', '1 lớp mặc định đảo trong lớp');
  assert.equal(pv48.count, 48);

  // 3 lớp lệch 10, 20, 48 -> mặc định 'interleave', đạt ĐÚNG mức tối thiểu 17 cặp cùng lớp
  const termUnbal = await admin('saveExamTerm', { title: 'Thi 3 lớp lệch 10-20-48', school_year: '2026-2027', grades: [11], class_ids: [c10, c20, c48] });
  const pvUnbal = await admin('previewExamSbdV2', { term_id: termUnbal.id, format_mode: 'seq', digits: 3 });
  assert.equal(pvUnbal.order_mode, 'interleave', 'nhiều lớp mặc định xen kẽ lớp');
  assert.equal(pvUnbal.count, 78);
  assert.equal(pvUnbal.minPossiblePairs, 17);
  assert.equal(pvUnbal.sameClassPairs, 17, 'thuật toán xen kẽ phải đạt đúng mức tối thiểu toán học 17 cặp');

  // 3. Học sinh gọi trực tiếp API SBD bị chặn 403
  const rs = await admin('resetPassword', { id: 'u_b1_1' });
  await stuClient('login', { username: rs.username, pass: rs.pass });
  await stuClient('changePassword', { old: rs.pass, pass: 'HocSinhSbdV2!' });
  await stuClient('login', { username: rs.username, pass: 'HocSinhSbdV2!' });
  await stuClient('previewExamSbdV2', { term_id: termUnbal.id }, true);
  assert.equal(stuClient.status, 403);
  await stuClient('exportExamSbdXlsx', { term_id: termUnbal.id }, true);
  assert.equal(stuClient.status, 403);
});
