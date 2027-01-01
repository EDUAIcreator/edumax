// Kiểm thử Sơ đồ chỗ ngồi v2 (Phòng chuẩn 4 x 5 x 2, 1/19/20/21/24/39/40/41 em, bàn hỏng, 2 & 4 mã đề gắn chỗ, đổi chỗ + hoàn tác + ver conflict, tên rất dài, bảo mật HS).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PORT = 4960 + Math.floor(Math.random() * 25), B = `http://localhost:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'edumax-seatv2-'));
const P = 'MatKhauSeatV2!';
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

function seatCoord(no, rowsN = 5, spd = 2) {
  const d = Math.floor((no - 1) / (rowsN * spd));
  const rem = (no - 1) % (rowsN * spd);
  return { d, r: Math.floor(rem / spd), k: rem % spd, c: d * spd + (rem % spd) };
}

test('Phòng chuẩn 4x5x2: kiểm thử 1, 19, 20, 21, 24, 39, 40, 41 em + mã đề gắn chỗ + bàn hỏng + xung đột sửa đồng thời + tên dài + bảo mật', async () => {
  // 1. Mẫu "Phòng chuẩn 4 x 5 x 2" có sẵn
  const cat = await admin('examCatalogRooms');
  const tpl = cat.find(r => r.id === 'tpl-4x5x2');
  assert.ok(tpl, 'phải có sẵn mẫu Phòng chuẩn 4 x 5 x 2');
  assert.equal(tpl.cols_n, 4);
  assert.equal(tpl.rows_n, 5);
  assert.equal(tpl.seats_per_desk, 2);
  assert.equal(tpl.capacity, 40);

  // Tạo lớp và 41 học sinh (có 1 em tên rất dài)
  const cls = await admin('saveClass', { name: '11A1', grade: 11 });
  const dummyPass = db.prepare("SELECT pass FROM users WHERE username='admin'").get().pass;
  const nowMs = Date.now();
  const insU = db.prepare("INSERT INTO users(id,username,name,role,status,pass,must_change,dob,created) VALUES(?,?,?,'student','active',?,0,'2010-03-15',?)");
  const insM = db.prepare("INSERT OR IGNORE INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)");
  db.exec('BEGIN');
  for (let i = 1; i <= 41; i++) {
    const nm = i === 1
      ? 'Nguyễn Hoàng Tôn Nữ Công Tằng Tôn Nữ Ngọc Huyền Trân Châu Long'
      : `Trần Văn Học Sinh ${String(i).padStart(2, '0')}`;
    insU.run(`sv2_${i}`, `hs_sv2_${i}`, nm, dummyPass, nowMs);
    insM.run(cls.id, `sv2_${i}`, nowMs);
  }
  db.exec('COMMIT');

  // 2. Kiểm thử từng mốc số lượng: 1, 19, 20, 21, 24, 39, 40 em
  const countsToTest = [1, 19, 20, 21, 24, 39, 40];
  for (const n of countsToTest) {
    const term = await admin('saveExamTerm', { title: `Đợt ${n} em`, school_year: '2026-2027', grades: [11], class_ids: [cls.id] });
    // Giữ đúng n học sinh
    for (let i = n + 1; i <= 41; i++) {
      await admin('toggleExamTermStudent', { term_id: term.id, user_id: `sv2_${i}`, remove: true });
    }
    await admin('generateExamSbd', { term_id: term.id, prefix: '11', start: 1, digits: 4 });
    const rm = await admin('saveExamTermRoom', { term_id: term.id, room_id: 'tpl-4x5x2', name: 'Phòng 01' });
    const asg = await admin('autoAssignExamRooms', { term_id: term.id, max_per_room: 40, mode: 'sbd', use_existing: true });
    assert.equal(asg.shortSeats, 0, `${n} em không được thiếu chỗ`);

    const seat = await admin('autoArrangeExamSeats', { term_id: term.id, room_id: rm.id, pattern: 'snake', variants: ['101', '102', '103', '104'] });
    const placed = seat.seats.filter(s => s.seat_no != null);
    assert.equal(placed.length, n, `phải xếp đủ ${n} em`);
    assert.equal(seat.overCapacity, 0);
    assert.deepEqual(seat.variantConflictSeats, [], `4 mã đề cho ${n} em không được trùng bất kỳ cặp nào`);
    assert.equal(seat.variantWarning, '');

    // Đếm số em trên từng bàn (20 bàn)
    const deskCount = new Map();
    for (const s of placed) {
      const { d, r } = seatCoord(s.seat_no);
      const k = `${d}:${r}`;
      deskCount.set(k, (deskCount.get(k) || 0) + 1);
    }
    const doubles = [...deskCount.entries()].filter(([, c]) => c === 2);
    const singles = [...deskCount.entries()].filter(([, c]) => c === 1);
    if (n <= 20) {
      assert.equal(doubles.length, 0, `${n} em: mọi bàn tối đa 1 em`);
      assert.equal(singles.length, n);
    } else {
      assert.equal(doubles.length, n - 20, `${n} em: phải có đúng ${n - 20} bàn đôi`);
      assert.equal(singles.length, 40 - n, `${n} em: phải có đúng ${40 - n} bàn đơn`);
      if (n === 24) {
        // Đúng 4 bàn đầu (r=0 của 4 dãy) ngồi đôi
        const doubleRows = new Set(doubles.map(([k]) => Number(k.split(':')[1])));
        assert.deepEqual([...doubleRows], [0], '24 em: đúng 4 bàn đầu (r=0) ngồi 2 em');
      }
    }

    // Tự kiểm mọi cặp cùng bàn, qua lối đi, và trước/sau đều khác mã đề
    const grid = new Map();
    for (const s of placed) {
      const { r, c } = seatCoord(s.seat_no);
      grid.set(`${r}:${c}`, s.variant_code);
    }
    for (const [k, v] of grid) {
      const [r, c] = k.split(':').map(Number);
      for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const nb = grid.get(`${r + dr}:${c + dc}`);
        if (nb) assert.notEqual(v, nb, `cặp (${r},${c}) và (${r + dr},${c + dc}) phải khác mã đề`);
      }
    }
  }

  // 3. 41 em vào 1 phòng chuẩn 40 chỗ -> báo quá sức chứa (shortSeats = 1)
  const term41 = await admin('saveExamTerm', { title: 'Đợt 41 em', school_year: '2026-2027', grades: [11], class_ids: [cls.id] });
  await admin('generateExamSbd', { term_id: term41.id, prefix: '11', start: 1, digits: 4 });
  const rm41 = await admin('saveExamTermRoom', { term_id: term41.id, room_id: 'tpl-4x5x2', name: 'Phòng 40 chỗ' });
  const asg41 = await admin('autoAssignExamRooms', { term_id: term41.id, max_per_room: 40, mode: 'sbd', use_existing: true });
  assert.equal(asg41.shortSeats, 1, '41 em vào phòng 40 chỗ phải báo thiếu/quá sức chứa 1 chỗ');

  // 4. Bàn hỏng (broken_desks: [1] -> khóa ghế 1 & 2), đổi chỗ + mã đề GẮN VỚI CHỖ + xung đột ver + tên dài + 2 mã đề
  const termFx = await admin('saveExamTerm', { title: 'Đợt kiểm nâng cao', school_year: '2026-2027', grades: [11], class_ids: [cls.id] });
  for (let i = 21; i <= 41; i++) await admin('toggleExamTermStudent', { term_id: termFx.id, user_id: `sv2_${i}`, remove: true });
  await admin('generateExamSbd', { term_id: termFx.id, prefix: '11', start: 1, digits: 4 });
  const rmFx = await admin('saveExamTermRoom', { term_id: termFx.id, name: 'Phòng Hỏng Bàn 1', capacity: 40, rows_n: 5, cols_n: 4, seats_per_desk: 2, door_pos: 'right', desk_pos: 'left', broken_desks: [1] });
  await admin('autoAssignExamRooms', { term_id: termFx.id, max_per_room: 40, mode: 'sbd', use_existing: true });
  const sFx = await admin('autoArrangeExamSeats', { term_id: termFx.id, room_id: rmFx.id, pattern: 'row', variants: ['101', '102', '103', '104'] });
  assert.equal(sFx.room.usable_capacity, 38, 'bàn 1 hỏng mất 2 chỗ -> còn 38');
  assert.ok(!sFx.seats.some(s => s.seat_no === 1 || s.seat_no === 2), 'không được xếp học sinh vào bàn hỏng (ghế 1, 2)');
  assert.ok(sFx.seats.some(s => s.name.includes('Công Tằng Tôn Nữ')), 'lưu và trả đúng tên rất dài');

  // Đổi chỗ vào bàn hỏng bị chặn
  const firstOcc = sFx.seats.find(s => s.seat_no != null);
  await admin('swapExamSeats', { term_id: termFx.id, room_id: rmFx.id, seat_a: firstOcc.seat_no, seat_b: 1 }, true);
  assert.equal(admin.status, 400, 'không được đổi chỗ vào bàn hỏng');

  // Đổi chỗ 2 em: MÃ ĐỀ GẮN VỚI CHỖ (giữ nguyên mã đề tại ghế, không đi theo học sinh)
  const occList = sFx.seats.filter(s => s.seat_no != null);
  const sA = occList[0], sB = occList[1];
  const oldVer = sFx.room.ver;
  const sw = await admin('swapExamSeats', { term_id: termFx.id, room_id: rmFx.id, seat_a: sA.seat_no, seat_b: sB.seat_no, ver: oldVer });
  const newAtA = sw.seats.find(s => s.seat_no === sA.seat_no);
  const newAtB = sw.seats.find(s => s.seat_no === sB.seat_no);
  assert.equal(newAtA.user_id, sB.user_id);
  assert.equal(newAtB.user_id, sA.user_id);
  assert.equal(newAtA.variant_code, sA.variant_code, 'mã đề tại ghế A phải gắn với chỗ A');
  assert.equal(newAtB.variant_code, sB.variant_code, 'mã đề tại ghế B phải gắn với chỗ B');

  // Hai người cùng sửa -> gửi ver cũ phải báo 409 seat_conflict
  await admin('swapExamSeats', { term_id: termFx.id, room_id: rmFx.id, seat_a: sA.seat_no, seat_b: sB.seat_no, ver: oldVer }, true);
  assert.equal(admin.status, 409, 'gửi ver cũ phải bị chặn 409 khi hai người cùng sửa');

  // 2 mã đề -> có cảnh báo khuyên dùng 4 mã đề
  const s2v = await admin('autoArrangeExamSeats', { term_id: termFx.id, room_id: rmFx.id, pattern: 'snake', variants: ['201', '202'] });
  assert.ok(s2v.variantWarning.length > 0, '2 mã đề phải hiện cảnh báo khuyên dùng 4 mã');

  // Áp mẫu Phòng chuẩn 4x5x2 cho phòng
  const ap = await admin('applyExamRoomTemplate', { term_id: termFx.id, template_id: 'tpl-4x5x2', room_ids: [rmFx.id] });
  assert.equal(ap.applied, 1);

  // 5. Công bố đợt thi -> chặn đổi sơ đồ khi chưa confirm_published, và học sinh chỉ thấy chỗ của mình
  await admin('publishExamTerm', { term_id: termFx.id, send_notify: false });
  await admin('autoArrangeExamSeats', { term_id: termFx.id, room_id: rmFx.id, pattern: 'snake', variants: ['101', '102', '103', '104'] }, true);
  assert.equal(admin.status, 400, 'đợt đã công bố không được tự đổi sơ đồ nếu chưa xác nhận');

  const rs = await admin('resetPassword', { id: 'sv2_1' });
  await stuClient('login', { username: rs.username, pass: rs.pass });
  await stuClient('changePassword', { old: rs.pass, pass: 'HocSinhSeatV2!' });
  await stuClient('login', { username: rs.username, pass: 'HocSinhSeatV2!' });
  const mine = await stuClient('myExamSchedule');
  assert.equal(mine.terms.length, 1);
  assert.ok(mine.terms[0].seat_no >= 1);
  assert.ok(!JSON.stringify(mine).includes('Trần Văn Học Sinh 02'), 'API học sinh tuyệt đối không lộ tên bạn khác');
  await stuClient('examSeating', { term_id: termFx.id, room_id: rmFx.id }, true);
  assert.equal(stuClient.status, 403);
});
