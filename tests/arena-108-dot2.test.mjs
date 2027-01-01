// Kiểm thử Đấu trường 108 trò — Đợt 2 (9 bộ máy: 9, 10, 11, 12, 13, 16, 17, 21, 23):
// Kiểm chấm đúng ví dụ Mục 4 cho đủ 9 bộ máy, Bản đồ VN đủ Hoàng Sa & Trường Sa,
// không lộ đáp án trước khi hết giờ, và tổng số trò sẵn sàng sau Đợt 2 (82/108).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const TMP = mkdtempSync(join(tmpdir(), 'edumax-a108-d2u-'));
process.env.DATA_DIR = TMP;
const { GAMES_108, SAMPLE_PACKS_BY_ENGINE } = await import('../server/arena-catalog.mjs');
const { scoreEngineQ } = await import('../server/arena-108.mjs');

test('Danh mục Đợt 2 mở đúng 19/24 bộ máy (= 80 trò sẵn sàng), còn 28 trò Đợt 3 giữ planned', () => {
  const ready = GAMES_108.filter(g => g.status === 'ready').length;
  const planned = GAMES_108.filter(g => g.status === 'planned').length;
  assert.equal(ready, 80);
  assert.equal(planned, 28);
  for (const eid of [9, 10, 11, 12, 13, 16, 17, 21, 23]) {
    assert.ok(SAMPLE_PACKS_BY_ENGINE[eid]?.cau?.length > 0, `Có bộ mẫu Đợt 2 cho bộ máy ${eid}`);
  }
});

test('Bản đồ Việt Nam (Bộ máy 12) có đầy đủ Quần đảo Hoàng Sa và Quần đảo Trường Sa', () => {
  const ui = readFileSync(join(process.cwd(), 'public/js/arena-108-dot2.js'), 'utf8');
  assert.ok(ui.includes('Quần đảo Hoàng Sa'), 'Có Quần đảo Hoàng Sa');
  assert.ok(ui.includes('Quần đảo Trường Sa'), 'Có Quần đảo Trường Sa');
});

test('Chấm điểm chuẩn ví dụ Mục 4 cho đủ 9 bộ máy Đợt 2', () => {
  // 9. Tìm chỗ sai (50% tìm + 50% sửa)
  assert.equal(scoreEngineQ(9, {}, { viTriSai: 1, suaDung: 0 }, { pos: 1, fix: 2 }, 5000, 30000, { speedBonus: false }).pct, 50);
  assert.equal(scoreEngineQ(9, {}, { viTriSai: 1, suaDung: 0 }, { pos: 1, fix: 0 }, 5000, 30000, { speedBonus: false }).pct, 100);
  // 10. Gắn nhãn lên hình
  assert.equal(scoreEngineQ(10, {}, { diem: [{ labelIdx: 0 }, { labelIdx: 1 }] }, [0, 1], 5000, 30000, { speedBonus: false }).pct, 100);
  // 11. Trục số / Trục thời gian (chính xác 938 & gần đúng)
  assert.equal(scoreEngineQ(11, {}, { dung: 938, saiSo: 20 }, 938, 5000, 25000, { speedBonus: false }).pct, 100);
  assert.equal(scoreEngineQ(11, {}, { dung: 938, saiSo: 20 }, 965, 5000, 25000, { speedBonus: false }).pct, 60);
  // 12. Bản đồ Việt Nam
  assert.equal(scoreEngineQ(12, {}, { vungDung: [0, 1, 2, 3] }, [0, 1, 2, 3], 10000, 45000, { speedBonus: false }).pct, 100);
  // 13. Dựng câu / Công thức / SQL (khớp đáp án tương đương)
  assert.equal(scoreEngineQ(13, {}, { dapAn: ['2H₂ + O₂ → 2H₂O', 'O₂ + 2H₂ → 2H₂O'] }, ['O₂', '+', '2H₂', '→', '2H₂O'], 8000, 30000, { speedBonus: false }).pct, 100);
  // 16. Mê cung
  assert.equal(scoreEngineQ(16, {}, { buoc: [{ dung: 0 }, { dung: 1 }, { dung: 2 }] }, [0, 1, 2], 12000, 60000, { speedBonus: false }).pct, 100);
  // 17. Thoát phòng (60/2=30, ABC, BaCl2)
  assert.equal(scoreEngineQ(17, {}, { khoa: [{ dapAn: '30' }, { dapAn: 'ABC' }, { dapAn: 'BACL2' }] }, ['30', 'a b c', 'BaCl2'], 20000, 90000, { speedBonus: false }).pct, 100);
  // 21. Đọc bảng, biểu đồ
  assert.equal(scoreEngineQ(21, {}, { dapAn: 2 }, 2, 5000, 25000, { speedBonus: false }).pct, 100);
  // 23. Tình huống nhập vai (nhiều cách ứng xử đúng)
  const opts23 = [{ ok: true }, { ok: false }, { ok: true }];
  assert.equal(scoreEngineQ(23, {}, { luaChon: opts23 }, 0, 5000, 30000, { speedBonus: false }).pct, 100);
  assert.equal(scoreEngineQ(23, {}, { luaChon: opts23 }, 2, 5000, 30000, { speedBonus: false }).pct, 100);
  assert.equal(scoreEngineQ(23, {}, { luaChon: opts23 }, 1, 5000, 30000, { speedBonus: false }).pct, 0);
});

const PORT = 45500 + Math.floor(Math.random() * 300);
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

test('Tích hợp máy chủ: chơi trọn 9 trò đại diện cho 9 bộ máy Đợt 2 không lộ đáp án', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-a108-d2s-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-d2-test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
    try { rmSync(TMP, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-d2-test' });
  const ck = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-d2-test', pass: 'MatKhauAdmin1!', pass2: 'MatKhauAdmin1!' }, ck);

  // 9 trò đại diện: #57(9), #35(10), #73(11), #74(12), #61(13), #8(16), #63(17), #77(21), #60(23)
  const samples = [
    [57, { pos: 1, fix: 0 }],
    [35, [0, 1]],
    [73, 45],
    [74, [0, 1, 2, 3]],
    [61, ['She', 'goes', 'to school', 'every day']],
    [8, [0, 1, 2]],
    [63, ['30', 'ABC', 'BACL2']],
    [77, 2],
    [60, 0],
  ];
  for (const [gid, val] of samples) {
    const cr = await call('a108Create', { game_id: gid, mode: 'trial' }, ck);
    assert.equal(cr.status, 200, `tạo trò #${gid}`);
    const st0 = await call('a108State', { session_id: cr.data.id }, ck);
    assert.equal(st0.data.reveal_answer, null, `trò #${gid} không lộ đáp án`);
    const ans = await call('a108Answer', { session_id: cr.data.id, value: val }, ck);
    assert.equal(ans.status, 200, `nộp trò #${gid}`);
    const st1 = await call('a108State', { session_id: cr.data.id }, ck);
    assert.equal(st1.data.my_answer.pct, 100, `trò #${gid} chấm 100%`);
  }
});
