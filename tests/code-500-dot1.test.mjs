// Mục 11 (28/12): /code/ 500 vì server/index.mjs dùng CSP_CODE/CSP_PREVIEW
// trong statics() nhưng không định nghĩa chúng (ReferenceError).
// Test này FAIL trên base (chưa có định nghĩa: /code/ và /code/preview.html
// trả 500) và PASS sau khi thêm đúng 2 định nghĩa CSP (nguyên văn bản audit).
// Chỉ kiểm header + mã trạng thái của file tĩnh; KHÔNG chạy mã học sinh.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, readFileSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const PORT = 4200 + Math.floor(Math.random() * 80), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-code500-')); let srv;
const csp = r => r.headers.get('content-security-policy') || '';
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: 'matkhau-kiem-thu' }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); });
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
test('mục 11: server/index.mjs định nghĩa CSP_CODE và CSP_PREVIEW', () => {
  const src = readFileSync(new URL('../server/index.mjs', import.meta.url), 'utf-8');
  assert.match(src, /const CSP_CODE = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'/);
  assert.match(src, /const CSP_PREVIEW = "default-src 'none'; script-src 'self' 'unsafe-inline'/);
});
test('mục 11: /code/ trả 200 với CSP Phòng code (wasm-unsafe-eval, không unsafe-eval)', async () => {
  const r = await fetch(B + '/code/');
  assert.equal(r.status, 200);
  assert.match(csp(r), /'wasm-unsafe-eval'/);
  assert.ok(!/(?:^|[\s;])'unsafe-eval'(?:[\s;]|$)/.test(csp(r)), 'CSP /code/ không được chứa unsafe-eval');
});
test('mục 11: /code/preview.html trả 200 với CSP khung xem trước (chặn gọi mạng)', async () => {
  const r = await fetch(B + '/code/preview.html');
  assert.equal(r.status, 200);
  assert.match(csp(r), /connect-src 'none'/);
  assert.match(csp(r), /script-src 'self' 'unsafe-inline'/);
  const body = await r.text();
  assert.match(body, /Xem trước — Phòng code EduMax/);
});
test('mục 11: trang chủ / vẫn 200 và không bị nới CSP theo', async () => {
  const r = await fetch(B + '/');
  assert.equal(r.status, 200);
  assert.ok(!/'wasm-unsafe-eval'/.test(csp(r)), 'trang chính không được nới wasm');
});
