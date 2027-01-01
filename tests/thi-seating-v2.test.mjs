// Kiểm thử ĐÍNH CHÍNH Sơ đồ chỗ ngồi chuẩn 4 x 6 x 2 (24 bàn · 48 chỗ; 1/23/24/25/30/36/47/48/49 em; 235 em -> 10 phòng / 5 phòng; 4 mã đề không trùng ở 24/30/36/48 em; bàn hỏng; đổi chỗ + ver 409; kiểm kê & nâng cấp phòng 4x5x2 Nháp vs giữ nguyên Đã công bố & Tùy chỉnh; bảo mật HS).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PORT = 4960 + Math.floor(Math.random() * 20), B = `http://localhost:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'edumax-seat462-'));
const P = 'MatKhauSeat462!';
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

function seatCoord(no, rowsN = 6, spd = 2) {
  const d = Math.floor((no - 1) / (rowsN * spd));
  const rem = (no - 1) % (rowsN * spd);
  return { d, r: Math.floor(rem / spd), k: rem % spd, c: d * spd + (rem % spd) };
}

test('Phòng chuẩn 4x6x2: 1, 23, 24, 25, 30, 36, 47, 48, 49 em + 4 mã đề không trùng + kiểm kê 4x5x2 + đổi chỗ & bảo mật', async () => {
  // 1. Mẫu duy nhất "Phòng chuẩn 4 x 6 x 2" (không tồn tại song song mẫu 4 x 5 x 2)
  const cat = await admin('examCatalogRooms');
  const tpl = cat.find(r => r.name === 'Phòng chuẩn 4 x 6 x 2');
  assert.ok(tpl, 'phải có mẫu Phòng chuẩn 4 x 6 x 2');
  assert.ok(!cat.some(r => r.name === 'Phòng chuẩn 4 x 5 x 2'), 'không được để mẫu 4 x 5 x 2 tồn tại song song');
  assert.equal(tpl.cols_n, 4);
  assert.equal(tpl.rows_n, 6);
  assert.equal(tpl.seats_per_desk, 2);
  assert.equal(tpl.capacity, 48);
  assert.equal(tpl.door_pos, 'right');
  assert.equal(tpl.desk_pos, 'left');

  // Tạo lớp và 49 học sinh (có 1 em tên rất dài)
  const cls = await admin('saveClass', { name: '11A1', grade: 11 });
  const dummyPass = db.prepare("SELECT pass FROM users WHERE username='admin'").get().pass;
  const nowMs = Date.now();
  const insU = db.prepare("INSERT INTO users(id,username,name,role,status,pass,must_change,dob,created) VALUES(?,?,?,'student','active',?,0,'2010-03-15',?)");
  const insM = db.prepare("INSERT OR IGNORE INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)");
  db.exec('BEGIN');
  for (let i = 1; i <= 49; i++) {
    const nm = i === 1
      ? 'Nguyễn Hoàng Tôn Nữ Công Tằng Tôn Nữ Ngọc Huyền Trân Châu Long'
      : `Trần Văn Học Sinh ${String(i).padStart(2, '0')}`;
    insU.run(`sv46_${i}`, `hs_sv46_${i}`, nm, dummyPass, nowMs);
    insM.run(cls.id, `sv46_${i}`, nowMs);
  }
  db.exec('COMMIT');

  // 2. Kiểm thử từng mốc: 1, 23, 24, 25, 30, 36, 47, 48 em
  for (const n of [1, 23, 24, 25, 30, 36, 47, 48]) {
    const term = await admin('saveExamTerm', { title: `Đợt ${n} em`, school_year: '2026-2027', grades: [11], class_ids: [cls.id] });
    for (let i = n + 1; i <= 49; i++) await admin('toggleExamTermStudent', { term_id: term.id, user_id: `sv46_${i}`, remove: true });
    await admin('generateExamSbd', { term_id: term.id, prefix: '11', start: 1, digits: 4 });
    const rm = await admin('saveExamTermRoom', { term_id: term.id, room_id: tpl.id, name: 'Phòng 01' });
    const asg = await admin('autoAssignExamRooms', { term_id: term.id, max_per_room: 48, mode: 'sbd', use_existing: true });
    assert.equal(asg.shortSeats, 0, `${n} em không được thiếu chỗ`);

    const seat = await admin('autoArrangeExamSeats', { term_id: term.id, room_id: rm.id, pattern: 'snake', variants: ['101', '102', '103', '104'] });
    const placed = seat.seats.filter(s => s.seat_no != null);
    assert.equal(placed.length, n, `phải xếp đủ ${n} em`);
    assert.equal(new Set(placed.map(s => s.seat_no)).size, n, 'không trùng chỗ');
    assert.deepEqual(seat.variantConflictSeats, [], `4 mã đề cho ${n} em phải có 0 xung đột`);
    assert.equal(seat.variantWarning, '');

    const deskCount = new Map();
    for (const s of placed) {
      const { d, r, k } = seatCoord(s.seat_no);
      const key = `${d}:${r}`;
      deskCount.set(key, (deskCount.get(key) || 0) + 1);
      if (n <= 24) assert.equal(k, 0, `${n} em: tất cả ngồi ghế phía cửa (k=0, số lẻ)`);
    }
    const doubles = [...deskCount.entries()].filter(([, c]) => c === 2);
    const singles = [...deskCount.entries()].filter(([, c]) => c === 1);
    if (n <= 24) {
      assert.equal(doubles.length, 0, `${n} em: 0 bàn ngồi đôi`);
      assert.equal(singles.length, n);
    } else {
      assert.equal(doubles.length, n - 24, `${n} em: đúng ${n - 24} bàn đôi`);
      assert.equal(singles.length, 48 - n, `${n} em: đúng ${48 - n} bàn đơn`);
    }

    // Tự kiểm mọi cặp: cùng bàn, trước/sau, qua lối đi (cả ngồi đơn và ngồi đôi) đều khác mã đề
    const byDrk = new Map();
    for (const s of placed) {
      const { d, r, k } = seatCoord(s.seat_no);
      byDrk.set(`${d}:${r}:${k}`, s.variant_code);
    }
    for (const [key, v] of byDrk) {
      const [d, r, k] = key.split(':').map(Number);
      if (k === 0 && byDrk.has(`${d}:${r}:1`)) assert.notEqual(v, byDrk.get(`${d}:${r}:1`), 'cùng bàn phải khác mã');
      if (byDrk.has(`${d}:${r + 1}:${k}`)) assert.notEqual(v, byDrk.get(`${d}:${r + 1}:${k}`), 'trước/sau phải khác mã');
      if (k === 1 && byDrk.has(`${d + 1}:${r}:0`)) assert.notEqual(v, byDrk.get(`${d + 1}:${r}:0`), 'qua lối đi (đôi) phải khác mã');
      if (k === 0 && !byDrk.has(`${d}:${r}:1`) && byDrk.has(`${d + 1}:${r}:0`)) assert.notEqual(v, byDrk.get(`${d + 1}:${r}:0`), 'qua lối đi (ngồi đơn 24 em) phải khác mã');
    }
  }

  // 3. Em thứ 49 phải báo quá sức chứa
  const term49 = await admin('saveExamTerm', { title: 'Đợt 49 em', school_year: '2026-2027', grades: [11], class_ids: [cls.id] });
  await admin('generateExamSbd', { term_id: term49.id, prefix: '11', start: 1, digits: 4 });
  await admin('saveExamTermRoom', { term_id: term49.id, room_id: tpl.id, name: 'Phòng 48 chỗ' });
  const asg49 = await admin('autoAssignExamRooms', { term_id: term49.id, max_per_room: 48, mode: 'sbd', use_existing: true });
  assert.equal(asg49.shortSeats, 1, '49 em vào phòng 48 chỗ phải báo quá sức chứa 1 em');

  // 4. Kiểm kê & nâng cấp dữ liệu cũ 4x5x2: Nháp được nâng lên 4x6x2, Đã công bố & Tùy chỉnh giữ nguyên
  const tDraft = await admin('saveExamTerm', { title: 'Đợt Nháp 4x5', school_year: '2026-2027', grades: [11], class_ids: [cls.id] });
  for (let i = 25; i <= 49; i++) await admin('toggleExamTermStudent', { term_id: tDraft.id, user_id: `sv46_${i}`, remove: true });
  const rmOldDraft = await admin('saveExamTermRoom', { term_id: tDraft.id, name: 'Phòng Cũ Nháp', capacity: 40, rows_n: 5, cols_n: 4, seats_per_desk: 2 });
  const rmOldCustom = await admin('saveExamTermRoom', { term_id: tDraft.id, name: 'Phòng Tự Chỉnh', capacity: 40, rows_n: 5, cols_n: 4, seats_per_desk: 2, broken_seats: [2] });
  await admin('autoAssignExamRooms', { term_id: tDraft.id, max_per_room: 24, mode: 'sbd', use_existing: true });

  const tPub = await admin('saveExamTerm', { title: 'Đợt Đã Công Bố 4x5', school_year: '2026-2027', grades: [11], class_ids: [cls.id] });
  for (let i = 25; i <= 49; i++) await admin('toggleExamTermStudent', { term_id: tPub.id, user_id: `sv46_${i}`, remove: true });
  const rmOldPub = await admin('saveExamTermRoom', { term_id: tPub.id, name: 'Phòng Đã Công Bố', capacity: 40, rows_n: 5, cols_n: 4, seats_per_desk: 2 });
  await admin('publishExamTerm', { term_id: tPub.id, send_notify: false });

  const aud = await admin('examAuditRooms4x5x2');
  assert.ok(aud.draftRooms.some(r => r.id === rmOldDraft.id), 'phải liệt kê phòng Nháp 4x5x2');
  assert.ok(aud.publishedRooms.some(r => r.id === rmOldPub.id), 'phải liệt kê phòng Đã công bố 4x5x2');
  assert.ok(aud.customRooms.some(r => r.id === rmOldCustom.id), 'phải nhận diện phòng tự chỉnh riêng');

  const up = await admin('upgradeDraftRooms4x6x2', { rearrange: true });
  assert.ok(up.upgraded.some(r => r.id === rmOldDraft.id));
  const afterDraft = await admin('examSeating', { term_id: tDraft.id, room_id: rmOldDraft.id });
  assert.equal(afterDraft.room.rows_n, 6, 'phòng Nháp đã nâng lên 6 bàn (48 chỗ)');
  assert.equal(afterDraft.room.capacity, 48);
  const afterPub = await admin('examSeating', { term_id: tPub.id, room_id: rmOldPub.id });
  assert.equal(afterPub.room.rows_n, 5, 'phòng Đã công bố tuyệt đối không bị tự đổi');
  const afterCus = await admin('examSeating', { term_id: tDraft.id, room_id: rmOldCustom.id });
  assert.equal(afterCus.room.rows_n, 5, 'phòng tự chỉnh riêng phải được giữ nguyên');

  // 5. Đổi chỗ giữ nguyên mã đề tại ghế + chống ghi đè đồng thời 409 + bảo mật học sinh
  const occ = afterDraft.seats.filter(s => s.seat_no != null);
  const sA = occ[0], sB = occ[1], oldVer = afterDraft.room.ver;
  const sw = await admin('swapExamSeats', { term_id: tDraft.id, room_id: rmOldDraft.id, seat_a: sA.seat_no, seat_b: sB.seat_no, ver: oldVer });
  assert.equal(sw.seats.find(s => s.seat_no === sA.seat_no).variant_code, sA.variant_code, 'mã đề gắn với ghế');
  await admin('swapExamSeats', { term_id: tDraft.id, room_id: rmOldDraft.id, seat_a: sA.seat_no, seat_b: sB.seat_no, ver: oldVer }, true);
  assert.equal(admin.status, 409, 'gửi ver cũ phải bị chặn 409');

  const rs = await admin('resetPassword', { id: 'sv46_1' });
  await stuClient('login', { username: rs.username, pass: rs.pass });
  await stuClient('changePassword', { old: rs.pass, pass: 'HocSinh462!' });
  await stuClient('login', { username: rs.username, pass: 'HocSinh462!' });
  await stuClient('examSeating', { term_id: tDraft.id, room_id: rmOldDraft.id }, true);
  assert.equal(stuClient.status, 403);
});
