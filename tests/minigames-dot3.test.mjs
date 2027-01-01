// Kiểm thử 4 Minigame (Đợt 3): Lật thẻ, Ô chữ, Đuổi hình bắt chữ (ảnh tải lên), Đố vui Tết.
// Kiểm tra: không lộ đáp án khi lấy đề, chặn học sinh lớp khác (403), chấm điểm đúng trên máy chủ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const PORT = 44700 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const PNG_1X1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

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

test('Tích hợp 4 Minigame: tạo 4 trò + ảnh tải lên + không lộ đáp án + chặn lớp khác 403 + chấm điểm', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-mini3-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-mini3-test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-mini3-test' });
  const admCk = lg.cookie;
  if (lg.data.must) {
    await call('changePassword', { old: 'matkhau-mini3-test', pass: 'MatKhauAdmin1!', pass2: 'MatKhauAdmin1!' }, admCk);
  }

  const c1 = (await call('saveClass', { name: '10A1-MG', grade: 10, year: '2026-2027' }, admCk)).data.id;
  const c2 = (await call('saveClass', { name: '10A2-MG', grade: 10, year: '2026-2027' }, admCk)).data.id;
  const b1 = await call('bulkStudents', { class_id: c1, rows: [['Lê Minh Anh', '03/03/2011', 'Nữ', '10A1-MG', 'THPT', '', '']], mode: 'dob', confirm: true }, admCk);
  const b2 = await call('bulkStudents', { class_id: c2, rows: [['Phạm Quốc Bảo', '04/04/2011', 'Nam', '10A2-MG', 'THPT', '', '']], mode: 'dob', confirm: true }, admCk);

  const l1 = await call('login', { username: b1.data.rows[0].username, pass: b1.data.rows[0].pass });
  if (l1.data.must) await call('changePassword', { old: b1.data.rows[0].pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, l1.cookie);
  const l2 = await call('login', { username: b2.data.rows[0].username, pass: b2.data.rows[0].pass });
  if (l2.data.must) await call('changePassword', { old: b2.data.rows[0].pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, l2.cookie);
  const ck1 = l1.cookie, ck2 = l2.cookie;

  // 1. Tạo đủ 4 trò (memory, crossword, tetquiz bằng bộ mẫu; picword bằng ảnh PNG tải lên)
  const gMem = await call('minigameCreate', { kind: 'memory', class_ids: [c1], use_preset: true }, admCk);
  const gCw = await call('minigameCreate', { kind: 'crossword', class_ids: [c1], use_preset: true }, admCk);
  const gTq = await call('minigameCreate', { kind: 'tetquiz', class_ids: [c1], use_preset: true }, admCk);
  const gPw = await call('minigameCreate', {
    kind: 'picword', title: 'Đuổi hình ảnh tải lên', class_ids: [c1], use_preset: false,
    content: { items: [{ image_b64: PNG_1X1, image_name: 'hoa.png', hint: '2 từ', answer: 'hoa dao' }] },
  }, admCk);
  assert.ok([gMem, gCw, gTq, gPw].every(r => r.status === 200), 'tạo cả 4 minigame thành công');

  // 2. Học sinh lớp khác (10A2) bị chặn 403
  assert.equal((await call('minigameGet', { id: gTq.data.id }, ck2)).status, 403);

  // 3. Kiểm tra không lộ đáp án khi học sinh 10A1 lấy đề
  const getCw = await call('minigameGet', { id: gCw.data.id }, ck1);
  assert.equal(getCw.data.data.rows[0].answer, undefined, 'Ô chữ không lộ đáp án');
  const getPw = await call('minigameGet', { id: gPw.data.id }, ck1);
  assert.ok(getPw.data.data.items[0].image_url.startsWith('/file/'), 'Ảnh tải lên đã lưu vào /file/');
  assert.equal(getPw.data.data.items[0].answer, undefined, 'Đuổi hình không lộ đáp án');
  const getTq = await call('minigameGet', { id: gTq.data.id }, ck1);
  assert.equal(getTq.data.data.questions[0].answer, undefined, 'Đố vui không lộ đáp án');

  // 4. Chơi & nộp cả 4 trò
  assert.equal((await call('minigameSubmit', { id: gMem.data.id, matched: 6, duration_sec: 45 }, ck1)).data.score, 6);
  const subCw = await call('minigameSubmit', { id: gCw.data.id, answers: ['xuân', 'bánh chưng', 'lì xì', 'tết'], duration_sec: 60 }, ck1);
  assert.equal(subCw.data.score, 4);
  assert.equal(subCw.data.keyword, 'XUAN');
  const subPw = await call('minigameSubmit', { id: gPw.data.id, answers: ['Hoa Đào'], duration_sec: 20 }, ck1);
  assert.equal(subPw.data.score, 1);
  const subTq = await call('minigameSubmit', { id: gTq.data.id, answers: [1, 1, 1, 1, 0], duration_sec: 50 }, ck1);
  assert.equal(subTq.data.score, 5);
});
