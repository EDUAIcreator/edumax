// Kiểm thử Đấu trường 108 trò (Đợt 1: 10 bộ máy 1,2,3,4,5,6,7,8,14,15):
// - Đủ 108 trò & 24 bộ máy, học sinh chỉ thấy trò 'ready'
// - Chấm đúng ví dụ Mục 4 cho cả 10 bộ máy + thưởng tốc độ <=20 + gợi ý <=75 + chống bấm bừa <1,5s x3
// - Chia đội 2, 7, 23, 48, 50 em
// - 50 học sinh vào 1 trận, 5 trận song song, chặn lộ đáp án, chặn trận lớp khác 403,
//   kiểm duyệt AI (chờ duyệt) + 3 báo lỗi tự ẩn + xuất Excel .xlsx + nhập YCCĐ GDPT 2018.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const TMP = mkdtempSync(join(tmpdir(), 'edumax-a108-u-'));
process.env.DATA_DIR = TMP;
const { GAMES_108, ENGINES_24, SAMPLE_PACKS_BY_ENGINE } = await import('../server/arena-catalog.mjs');
const { scoreEngineQ, buildTeamSizes108 } = await import('../server/arena-108.mjs');

test('Danh mục chuẩn đủ 108 trò, 24 bộ máy, và 10 bộ mẫu Đợt 1', () => {
  assert.equal(GAMES_108.length, 108);
  assert.equal(ENGINES_24.length, 24);
  for (const eid of [1, 2, 3, 4, 5, 6, 7, 8, 14, 15]) {
    assert.ok(SAMPLE_PACKS_BY_ENGINE[eid]?.cau?.length > 0, `Có bộ mẫu cho bộ máy ${eid}`);
  }
});

test('Chia đội cho 2, 7, 23, 48, 50 em cân bằng, không sót em nào', () => {
  for (const n of [2, 7, 23, 48, 50]) {
    const sz = buildTeamSizes108(n);
    assert.equal(sz.reduce((a, b) => a + b, 0), n);
    if (n >= 7) for (const s of sz) assert.ok(s >= 3 && s <= 5, `n=${n}, team=${s}`);
  }
});

test('Chấm điểm chuẩn cho cả 10 bộ máy Đợt 1 (ví dụ Mục 4) + tốc độ + gợi ý + chống bấm bừa', () => {
  // Engine 1: 1010 -> 10 (index 1)
  const r1 = scoreEngineQ(1, {}, { dapAn: 1 }, 1, 4000, 20000, { speedBonus: true });
  assert.equal(r1.pct, 100);
  assert.ok(r1.points > 100 && r1.points <= 120);
  // Dùng gợi ý -> tối đa 75đ
  assert.equal(scoreEngineQ(1, {}, { dapAn: 1 }, 1, 4000, 20000, { usedHint: true }).points, 75);
  // Bấm bừa < 1,5s 3 lần liên tiếp -> slowDownWarn + 0 điểm nhanh
  const rSpam = scoreEngineQ(1, {}, { dapAn: 1 }, 1, 500, 20000, { speedBonus: true, fastStreak: 2 });
  assert.equal(rSpam.slowDownWarn, true);
  assert.equal(rSpam.speedPts, 0);
  // Engine 2: Đúng sai + lý do (50% + 50%)
  assert.equal(scoreEngineQ(2, {}, { dapAn: { tf: false, reason: 0 } }, { tf: false, reason: 1 }, 5000, 20000, { speedBonus: false }).pct, 50);
  assert.equal(scoreEngineQ(2, {}, { dapAn: { tf: false, reason: 0 } }, { tf: false, reason: 0 }, 5000, 20000, { speedBonus: false }).pct, 100);
  // Engine 3: Ghép đôi
  assert.equal(scoreEngineQ(3, {}, { dapAn: [0, 1, 2, 3] }, [0, 1, 2, 3], 5000, 30000, { speedBonus: false }).pct, 100);
  // Engine 4: Lật thẻ
  assert.equal(scoreEngineQ(4, {}, { pairCount: 6 }, { matched: 6 }, 20000, 60000, { speedBonus: false }).pct, 100);
  // Engine 5: Điền chỗ trống
  assert.equal(scoreEngineQ(5, {}, { dapAn: ['tr', 'tranh'] }, 'TR', 4000, 20000, { speedBonus: false }).pct, 100);
  // Engine 6: Sắp thứ tự
  const ord = ['Cỏ', 'Châu chấu', 'Ếch', 'Rắn'];
  assert.equal(scoreEngineQ(6, {}, { muc: ord }, ord, 6000, 25000, { speedBonus: false }).pct, 100);
  // Engine 7: Phân loại
  assert.equal(scoreEngineQ(7, {}, { the: [{ g: 0 }, { g: 1 }, { g: 2 }, { g: 3 }] }, [0, 1, 2, 3], 8000, 35000, { speedBonus: false }).pct, 100);
  // Engine 8: Ô chữ
  assert.equal(scoreEngineQ(8, {}, { hang: [{ dapAn: 'FANSIPAN' }, { dapAn: 'LIBRARY' }] }, ['fansipan', 'library'], 15000, 90000, { speedBonus: false }).pct, 100);
  // Engine 14: Chặng đua
  assert.equal(scoreEngineQ(14, {}, { dapAn: 1 }, 1, 4000, 15000, { speedBonus: false }).pct, 100);
  // Engine 15: Bàn cờ ô bí mật
  assert.equal(scoreEngineQ(15, {}, { o: [{ dapAn: 0 }, { dapAn: 1 }] }, [0, 1], 10000, 60000, { speedBonus: false }).pct, 100);
});

const PORT = 45100 + Math.floor(Math.random() * 300);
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

test('Tích hợp: 50 HS + 5 trận song song + chặn lớp khác 403 + không lộ đáp án + kiểm duyệt + Excel', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-a108-srv-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-a108-test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
    try { rmSync(TMP, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-a108-test' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-a108-test', pass: 'MatKhauAdmin1!', pass2: 'MatKhauAdmin1!' }, admCk);

  // Nhập Yêu cầu cần đạt GDPT 2018
  const yccd = await call('a108YccdImport', { source: 'CT GDPT 2018 — Bộ GD-ĐT', rows: [{ cap: 'THPT', lop: 10, mon: 'Tin học', chu_de: 'Biểu diễn dữ liệu', yccd: 'Chuyển đổi được giữa hệ nhị phân và hệ thập phân.' }] }, admCk);
  assert.equal(yccd.data.added, 1);

  // Tạo lớp 10A1 (50 HS) và lớp 10A2 (1 HS ngoài lớp)
  const c1 = (await call('saveClass', { name: '10A1-A108', grade: 10, year: '2026-2027' }, admCk)).data.id;
  const c2 = (await call('saveClass', { name: '10A2-Khac', grade: 10, year: '2026-2027' }, admCk)).data.id;
  const hos = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng'];
  const dems = ['Minh', 'Quốc', 'Thị', 'Gia', 'Đức', 'Thanh', 'Ngọc', 'Khánh', 'Bảo', 'Anh'];
  const tens = ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Khoa', 'Lan', 'Nam', 'Phương', 'Tú'];
  const rows50 = Array.from({ length: 50 }, (_, idx) => [
    `${hos[idx % 5]} ${dems[Math.floor(idx / 5) % 10]} ${tens[idx % 10]}`,
    `${String((idx % 28) + 1).padStart(2, '0')}/${String((idx % 12) + 1).padStart(2, '0')}/2011`,
    idx % 2 ? 'Nam' : 'Nữ', '10A1-A108', 'THPT', '', '',
  ]);
  const b1 = await call('bulkStudents', { class_id: c1, rows: rows50, mode: 'dob', confirm: true }, admCk);
  const b2 = await call('bulkStudents', { class_id: c2, rows: [['Đỗ Hoàng Nam', '08/08/2011', 'Nam', '10A2-Khac', 'THPT', '', '']], mode: 'dob', confirm: true }, admCk);

  const stuCks = [];
  for (const r of b1.data.rows) {
    const s = await call('login', { username: r.username, pass: r.pass });
    if (s.data.must) await call('changePassword', { old: r.pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, s.cookie);
    stuCks.push(s.cookie);
  }
  const oRes = await call('login', { username: b2.data.rows[0].username, pass: b2.data.rows[0].pass });
  if (oRes.data.must) await call('changePassword', { old: b2.data.rows[0].pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, oRes.cookie);
  const otherCk = oRes.cookie;

  // Học sinh chỉ thấy trò 'ready' trong danh mục
  const stuCat = await call('a108Catalog', {}, stuCks[0]);
  assert.ok(stuCat.data.games.length > 0 && stuCat.data.games.every(g => g.status === 'ready'), 'HS chỉ thấy trò đã sẵn sàng');

  // Kiểm duyệt: bộ câu do AI gợi ý luôn ở 'cho-duyet' + 3 báo lỗi tự ẩn sang 'can-sua'
  const aiSet = await call('a108SetSave', { ten: 'Bộ AI gợi ý', engine_id: 1, ai_suggested: true, cau: [{ de: '1+1?', luaChon: ['1', '2'], dapAn: 1 }] }, admCk);
  assert.equal(aiSet.data.trang_thai, 'cho-duyet');
  for (let k = 0; k < 3; k++) {
    const rp = await call('a108ReportQuestion', { set_id: aiSet.data.id, q_idx: 0, reason: 'Sai đề' }, stuCks[k]);
    if (k === 2) assert.equal(rp.data.auto_hidden, true, '3 báo lỗi tự ẩn');
  }

  // Mở trận Tin học #59 (Đổi nhị phân) cho RIÊNG lớp 10A1 -> 50 HS vào phòng
  const cr = await call('a108Create', { game_id: 59, mode: 'class', class_id: c1, team_mode: 'random' }, admCk);
  assert.equal(cr.status, 200);
  const sid = cr.data.id, rcode = cr.data.code;

  // HS lớp khác (10A2) bị chặn 403!
  assert.equal((await call('a108Join', { code: rcode }, otherCk)).status, 403, 'HS lớp khác bị chặn 403');

  // 50 HS lớp 10A1 vào phòng & bắt đầu trận
  await Promise.all(stuCks.map(ck => call('a108Join', { code: rcode }, ck)));
  assert.equal((await call('a108Control', { session_id: sid, act: 'start' }, admCk)).status, 200);

  // Kiểm tra KHÔNG lộ đáp án khi đang ở câu hỏi!
  const stLive = await call('a108State', { session_id: sid }, stuCks[0]);
  assert.equal(stLive.data.phase, 'question');
  assert.equal(stLive.data.reveal_answer, null, 'KHÔNG được lộ đáp án');

  // 50 HS trả lời đồng thời câu 1 (1010 -> 10, đáp án index 1)
  const ansAll = await Promise.all(stuCks.map(ck => call('a108Answer', { session_id: sid, value: 1 }, ck)));
  assert.ok(ansAll.every(r => r.status === 200), '50 HS gửi đáp án thành công');

  // Kết thúc -> kiểm tra Top 3 (không chiếu em xếp cuối) & xuất Excel .xlsx
  await call('a108Control', { session_id: sid, act: 'finish' }, admCk);
  const stFin = await call('a108State', { session_id: sid }, admCk);
  assert.equal(stFin.data.top3.length, 3, 'chỉ chiếu Top 3');
  assert.ok(stFin.data.awards.best_team, 'có danh hiệu Đồng đội tốt');
  const xlsx = await call('a108ExportXlsx', { session_id: sid }, admCk);
  assert.equal(Buffer.from(xlsx.data.b64, 'base64').subarray(0, 2).toString('ascii'), 'PK');

  // 5 trận song song không xung đột
  const five = await Promise.all([59, 100, 101, 102, 103].map(gid => call('a108Create', { game_id: gid, mode: 'class' }, admCk)));
  assert.ok(five.every(r => r.status === 200));
  assert.equal(new Set(five.map(r => r.data.code)).size, 5);
});
