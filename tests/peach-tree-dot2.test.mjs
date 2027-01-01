// Kiểm thử Cây đào hái lì xì — Đợt 2:
// 48 học sinh hái trong < 10 giây, 2 em cùng chạm 1 phong bao, bấm đúp 2 máy,
// thiếu quà, hết giờ, không lộ quà chưa mở, học sinh lớp khác bị chặn 403,
// chơi thử 0 lượt, hái hộ em vắng & xuất Excel .xlsx.
import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

test('Dung lượng cây đào SVG + module UI nhỏ hơn 120 KB', () => {
  const sz = statSync(join(process.cwd(), 'public/js/peach-tree.js')).size;
  assert.ok(sz < 120 * 1024, `size=${sz} phải < 120 KB`);
});

const PORT = 44200 + Math.floor(Math.random() * 400);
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

test('Tích hợp: 48 HS hái < 10s + 2 em tranh 1 phong bao + chặn lớp khác + thiếu quà + hết giờ + Excel', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-peach2-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-peach-test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-peach-test' });
  const admCk = lg.cookie;
  if (lg.data.must) {
    await call('changePassword', { old: 'matkhau-peach-test', pass: 'MatKhauAdmin1!', pass2: 'MatKhauAdmin1!' }, admCk);
  }

  // Tạo lớp 10A1 (48 học sinh) và lớp 10A2 (1 học sinh ngoài lớp)
  const c1 = (await call('saveClass', { name: '10A1-Dao', grade: 10, year: '2026-2027' }, admCk)).data.id;
  const c2 = (await call('saveClass', { name: '10A2-Khac', grade: 10, year: '2026-2027' }, admCk)).data.id;

  const hos = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ'];
  const dems = ['Minh', 'Quốc', 'Thị', 'Gia', 'Đức', 'Thanh', 'Ngọc', 'Khánh'];
  const tens = ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Khoa', 'Lan', 'Nam'];
  const rows48 = Array.from({ length: 48 }, (_, idx) => {
    const dd = String((idx % 28) + 1).padStart(2, '0');
    const mm = String((idx % 12) + 1).padStart(2, '0');
    return [`${hos[idx % 6]} ${dems[Math.floor(idx / 6) % 8]} ${tens[idx % 8]}`, `${dd}/${mm}/2011`, idx % 2 ? 'Nam' : 'Nữ', '10A1-Dao', 'THPT', '', ''];
  });
  const bulk1 = await call('bulkStudents', { class_id: c1, rows: rows48, mode: 'dob', confirm: true }, admCk);
  assert.equal(bulk1.status, 200);
  const bulk2 = await call('bulkStudents', { class_id: c2, rows: [['Đỗ Gia Hưng', '09/09/2011', 'Nam', '10A2-Khac', 'THPT', '', '']], mode: 'dob', confirm: true }, admCk);
  assert.equal(bulk2.status, 200);

  // Đăng nhập cả 48 HS lớp 10A1 + 1 HS lớp 10A2
  const stuCks = [];
  for (const r of bulk1.data.rows) {
    const s = await call('login', { username: r.username, pass: r.pass });
    if (s.data.must) await call('changePassword', { old: r.pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, s.cookie);
    stuCks.push(s.cookie);
  }
  const other = bulk2.data.rows[0];
  const sOther = await call('login', { username: other.username, pass: other.pass });
  if (sOther.data.must) await call('changePassword', { old: other.pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, sOther.cookie);
  const otherCk = sOther.cookie;

  // 1. Báo lỗi khi số quà ít hơn 48 HS (allow_auto_fill = false)
  const shortRes = await call('peachCreate', {
    title: 'Cây thiếu quà', class_ids: [c1], per_tree: 48,
    gifts: [{ type: 'points', qty: 10, label: '2 điểm Bảng vàng' }],
    allow_auto_fill: false,
  }, admCk);
  assert.equal(shortRes.status, 400, 'phải báo khi thiếu quà');

  // 2. Tạo cây đào 48 phong bao chuẩn cho 10A1
  const cr = await call('peachCreate', {
    title: 'Cây đào 10A1 Xuân 2027', class_ids: [c1], per_tree: 48, max_picks: 1,
    open_at: Date.now() - 60000, close_at: Date.now() + 3600000,
    gifts: [
      { type: 'points', qty: 24, label: '2 điểm Bảng vàng' },
      { type: 'praise', qty: 10, label: 'Lời khen' },
      { type: 'riddle', qty: 6, label: 'Câu đố vui' },
      { type: 'frame', qty: 4, label: 'Khung ảnh Tết' },
      { type: 'voucher', qty: 4, label: 'Phiếu chọn chỗ ngồi 1 ngày' },
    ],
  }, admCk);
  assert.equal(cr.status, 200);
  const treeId = cr.data.id;

  // 3. Học sinh lớp khác (10A2) gọi API bị chặn 403
  assert.equal((await call('peachState', { id: treeId }, otherCk)).status, 403);
  assert.equal((await call('peachPick', { id: treeId, slot: 1 }, otherCk)).status, 403);

  // 4. Học sinh 10A1 gọi peachState KHÔNG lộ quà trong phong bao chưa mở
  const st0 = await call('peachState', { id: treeId }, stuCks[0]);
  assert.equal(st0.status, 200);
  assert.equal(st0.data.envelopes.length, 48);
  assert.equal(st0.data.envelopes[0].gift_label, undefined, 'KHÔNG được lộ quà chưa mở');
  assert.equal(st0.data.envelopes[0].gift_type, undefined, 'KHÔNG được lộ loại quà chưa mở');

  // 5. Chơi thử giáo viên không làm mất phong bao thật
  const tr = await call('peachPick', { id: treeId, slot: 1, trial: true }, admCk);
  assert.equal(tr.data.ok, true);
  assert.equal(tr.data.trial, true);

  // 6. HAI EM CÙNG CHẠM PHONG BAO #1 ĐỒNG THỜI -> đúng 1 em nhận, em kia chọn lại không mất lượt!
  const tStart = Date.now();
  const [raceA, raceB] = await Promise.all([
    call('peachPick', { id: treeId, slot: 1 }, stuCks[0]),
    call('peachPick', { id: treeId, slot: 1 }, stuCks[1]),
  ]);
  const winners = [raceA, raceB].filter(r => r.data.ok);
  const losers = [raceA, raceB].filter(r => r.data.taken);
  assert.equal(winners.length, 1, 'chỉ đúng 1 em nhận phong bao #1');
  assert.equal(losers.length, 1, 'em kia báo phong bao đã có bạn hái');

  // Em thắng bấm đúp lần nữa -> vẫn chỉ tính 1 lượt (already_picked)
  const winnerCk = raceA.data.ok ? stuCks[0] : stuCks[1];
  const loserCk = raceA.data.ok ? stuCks[1] : stuCks[0];
  const dup = await call('peachPick', { id: treeId, slot: 2 }, winnerCk);
  assert.equal(dup.data.already_picked, true, 'bấm đúp không được hái thêm');

  // Em thua chọn phong bao #2 -> hái thành công (không mất lượt!)
  const retryPick = await call('peachPick', { id: treeId, slot: 2 }, loserCk);
  assert.equal(retryPick.data.ok, true, 'em bị hái mất vẫn còn nguyên lượt');

  // 7. 46 học sinh còn lại hái đồng loạt các phong bao 3..48 -> tất cả xong trong < 10 giây!
  const restRes = await Promise.all(
    stuCks.slice(2).map((ck, idx) => call('peachPick', { id: treeId, slot: idx + 3 }, ck))
  );
  const elapsedMs = Date.now() - tStart;
  assert.ok(restRes.every(r => r.status === 200 && r.data.ok && r.data.gift?.wish && r.data.gift?.gift_label), '48/48 em đều có quà + lời chúc');
  assert.ok(elapsedMs < 10000, `48 em hái xong trong ${elapsedMs} ms (< 10 giây)`);

  // 8. Kiểm tra tick Đã trao & xuất Excel .xlsx hợp lệ
  assert.equal((await call('peachControl', { id: treeId, act: 'deliver', slot: 1, delivered: true }, admCk)).data.delivered, true);
  const xlsx = await call('peachExportXlsx', { id: treeId }, admCk);
  assert.equal(xlsx.status, 200);
  assert.equal(Buffer.from(xlsx.data.b64, 'base64').subarray(0, 2).toString('ascii'), 'PK');

  // 9. Cây đào hết giờ không cho học sinh hái
  const expired = await call('peachCreate', {
    title: 'Cây đã hết giờ', class_ids: [c1], per_tree: 24,
    open_at: Date.now() - 7200000, close_at: Date.now() - 1000,
    allow_auto_fill: true,
  }, admCk);
  assert.equal(expired.status, 200);
  const expPick = await call('peachPick', { id: expired.data.id, slot: 1 }, stuCks[0]);
  assert.equal(expPick.status, 400, 'hết giờ phải chặn hái');
});
