// Kiểm thử Đấu trường 108 trò — Đợt 3 (5 bộ máy cuối: 18, 19, 20, 22, 24) -> hoàn thiện 24/24 bộ máy, 108/108 trò!
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const TMP = mkdtempSync(join(tmpdir(), 'edumax-a108-d3u-'));
process.env.DATA_DIR = TMP;
const { GAMES_108, ENGINES_24, SAMPLE_PACKS_BY_ENGINE } = await import('../server/arena-catalog.mjs');
const { scoreEngineQ } = await import('../server/arena-108.mjs');

test('Hoàn thiện 108/108 trò sẵn sàng và đủ 24/24 bộ máy có bộ mẫu', () => {
  assert.equal(GAMES_108.length, 108);
  assert.equal(ENGINES_24.length, 24);
  assert.equal(GAMES_108.filter(g => g.status === 'ready').length, 108);
  for (let eid = 1; eid <= 24; eid++) {
    assert.ok(SAMPLE_PACKS_BY_ENGINE[eid]?.cau?.length > 0, `Bộ máy #${eid} có bộ mẫu`);
  }
});

test('An toàn Đợt 3: Bộ máy 18 ghi rõ điều bỏ qua; Bộ máy 20 không dùng eval; Bộ máy 22 không lưu ghi âm', () => {
  const pack18 = SAMPLE_PACKS_BY_ENGINE[18].cau[0];
  assert.ok(pack18.congThuc && pack18.boQua.includes('Bỏ qua sức cản không khí'));
  const ui3 = readFileSync(join(process.cwd(), 'public/js/arena-108-dot3.js'), 'utf8');
  assert.ok(!ui3.includes('eval(') && !ui3.includes('new Function('), 'Bộ máy 20 tuyệt đối không dùng eval/Function');
  assert.ok(ui3.includes('không lưu ghi âm') && ui3.includes('không chấm giọng vùng miền'));
});

test('Chấm điểm chuẩn ví dụ Mục 4 cho đủ 5 bộ máy Đợt 3 (18, 19, 20, 22, 24)', () => {
  // 18. Ném xiên 45 độ + phương trình 2x+3=11 (x=4)
  assert.equal(scoreEngineQ(18, {}, { dung: 45, saiSo: 5 }, 45, 5000, 30000, { speedBonus: false }).pct, 100);
  assert.equal(scoreEngineQ(18, {}, { dung: 4, saiSo: 0 }, 4, 5000, 25000, { speedBonus: false }).pct, 100);
  // 19. Lắp ráp mạch điện / CH4
  assert.equal(scoreEngineQ(19, {}, { dapAn: [0, 1, 2, 3] }, [0, 1, 2, 3], 8000, 35000, { speedBonus: false }).pct, 100);
  // 20. Robot tìm đường: Tiến 2, Rẽ phải, Tiến 1 -> từ (0,0,E) đến (2,1)
  assert.equal(scoreEngineQ(20, {}, { luoi: 4, start: [0, 0, 'E'], dich: [2, 1] }, ['Tiến', 'Tiến', 'Rẽ phải', 'Tiến'], 10000, 45000, { speedBonus: false }).pct, 100);
  assert.equal(scoreEngineQ(20, {}, { luoi: 4, start: [0, 0, 'E'], dich: [2, 1] }, ['Tiến'], 10000, 45000, { speedBonus: false }).pct, 0);
  // 22. Nghe & nói
  assert.equal(scoreEngineQ(22, {}, { cheDo: 'nghe', dapAn: 1 }, 1, 4000, 25000, { speedBonus: false }).pct, 100);
  assert.equal(scoreEngineQ(22, {}, { cheDo: 'noi', dapAn: 0 }, 0, 4000, 25000, { speedBonus: false }).pct, 100);
  // 24. Nhiệm vụ nhóm
  assert.equal(scoreEngineQ(24, {}, {}, 'Kế hoạch nhóm: phân công An trồng cây, Bình tưới nước mỗi ngày.', 15000, 180000, { speedBonus: false }).pct, 100);
});

const PORT = 45900 + Math.floor(Math.random() * 200);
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

test('Tích hợp máy chủ: chơi trọn 5 trò đại diện Đợt 3 (#29, #28, #55, #19, #90) không lộ đáp án', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-a108-d3s-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-d3-test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
    try { rmSync(TMP, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-d3-test' });
  const ck = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-d3-test', pass: 'MatKhauAdmin1!', pass2: 'MatKhauAdmin1!' }, ck);

  const samples = [
    [29, 45],
    [28, [0, 1, 2, 3]],
    [55, ['Tiến', 'Tiến', 'Rẽ phải', 'Tiến']],
    [19, 1],
    [90, 'Nhóm em lập kế hoạch dọn sạch hành lang lớp và ghi nhật ký hằng tuần.'],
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
