import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const PORT = 4100 + Math.floor(Math.random() * 80), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-code-')); let srv;
const csp = r => r.headers.get('content-security-policy') || '';
const hasUnsafeEval = s => /(?:^|[\s;])'unsafe-eval'(?:[\s;]|$)/.test(s);
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: 'matkhau-kiem-thu' }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); });
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
test('Phòng code: CSP riêng có wasm-unsafe-eval, không có unsafe-eval', async () => {
  const r = await fetch(B + '/code/');
  assert.equal(r.status, 200);
  assert.match(csp(r), /'wasm-unsafe-eval'/);
  assert.ok(!hasUnsafeEval(csp(r)), 'CSP Phòng code không được chứa unsafe-eval');
  assert.match(csp(r), /default-src 'self'/);
  const home = await fetch(B + '/');
  assert.ok(!/'wasm-unsafe-eval'/.test(csp(home)), 'trang chính không được nới wasm');
  assert.ok(!hasUnsafeEval(csp(home)));
});
test('Phòng code: khung xem trước có CSP riêng, chặn gọi mạng', async () => {
  const r = await fetch(B + '/code/preview.html');
  assert.equal(r.status, 200);
  const c = csp(r);
  assert.match(c, /script-src 'self' 'unsafe-inline'/, 'preview cần unsafe-inline để chạy mã người dùng');
  assert.match(c, /connect-src 'none'/, 'preview chặn mọi gọi mạng');
  assert.match(c, /frame-ancestors 'self'/);
  assert.ok(!hasUnsafeEval(c), 'preview không dùng unsafe-eval');
  assert.equal((await fetch(B + '/code/preview.js')).status, 200);
  // Trang chính của Phòng code KHÔNG được có unsafe-inline ở script-src
  // (nếu không, srcdoc/blob sẽ kế thừa và mã trong khung chạy ngoài tầm kiểm soát).
  const code = csp(await fetch(B + '/code/'));
  assert.ok(!/(?:^|[\s;])script-src[^;]*'unsafe-inline'/.test(code), 'trang /code/ không nới unsafe-inline cho script');
});
test('Phòng code: /code không có dấu / vẫn mở được', async () => {
  assert.equal((await fetch(B + '/code')).status, 200);
  assert.equal((await fetch(B + '/code/index.html')).status, 200);
});
test('Phòng code: MIME .wasm và đủ file vendor', async () => {
  for (const p of ['/vendor/pyodide/pyodide.js', '/vendor/pyodide/pyodide.asm.js', '/vendor/pyodide/python_stdlib.zip', '/vendor/pyodide/pyodide-lock.json', '/vendor/codemirror/codemirror.js', '/vendor/codemirror/codemirror.css', '/vendor/codemirror/mode/python/python.js', '/vendor/codemirror/mode/clike/clike.js', '/vendor/codemirror/mode/sql/sql.js', '/vendor/codemirror/mode/htmlmixed/htmlmixed.js', '/vendor/sql.js/sql-wasm.js']) assert.equal((await fetch(B + p)).status, 200, p);
  const w1 = await fetch(B + '/vendor/pyodide/pyodide.asm.wasm'), w2 = await fetch(B + '/vendor/sql.js/sql-wasm.wasm');
  assert.equal(w1.headers.get('content-type'), 'application/wasm');
  assert.equal(w2.headers.get('content-type'), 'application/wasm');
  for (const p of ['/code/index.html', '/code/code.css', '/code/code.js', '/code/examples.js', '/code/samples.js', '/code/py-worker.js', '/code/sql-worker.js', '/code/preview.html', '/code/preview.js']) assert.equal((await fetch(B + p)).status, 200, p);
});
test('Phòng code: trang không có script inline hay thuộc tính sự kiện inline', async () => {
  const t = await (await fetch(B + '/code/index.html')).text();
  assert.ok(!/<script(?!\s+src)/.test(t), 'không có thẻ script inline');
  assert.ok(!/\son\w+\s*=/.test(t), 'không có thuộc tính sự kiện inline');
  assert.ok(!/https?:\/\/(cdn|unpkg|cdnjs)/.test(t), 'không tải thư viện từ CDN lúc chạy');
  const js = await (await fetch(B + '/code/code.js')).text();
  assert.ok(!/cdn\.jsdelivr|unpkg\.com|cdnjs/.test(js), 'code.js không gọi CDN');
});
