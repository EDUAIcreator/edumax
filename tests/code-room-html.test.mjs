/* Phòng code v2 (phần 4): tab HTML & CSS — xem trước trong iframe sandbox,
   tải lại khung mỗi lần chạy, lỗi JS tiếng Việt, script trong phần HTML cũng
   chạy. Chạy từng file một (tránh đụng cổng). */
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import vm from 'node:vm';
const PORT = 4600 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-codehtml-')); let srv;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(B + p, { headers: { cookie: c } }); return f; };
const P = 'matkhau-kiem-thu', admin = client(), s1 = client(), s2 = client();
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); });
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const csp = r => r.headers.get('content-security-policy') || '';
const hasUnsafeEval = s => /(?:^|[\s;])'unsafe-eval'(?:[\s;]|$)/.test(s);
const jsExplain = () => { const src = readFileSync('public/code/preview.js', 'utf8').match(/function jsExplain\(msg\) \{[\s\S]*?\n\}/)?.[0]; assert.ok(src, 'preview.js phải có hàm jsExplain thuần để test được'); return vm.runInNewContext(src + '; jsExplain;'); };
async function mkStudent(c, username, name) {
  const { pass } = await admin('createUser', { username, name, role: 'student' });
  await c('login', { username, pass });
  await c('changePassword', { old: pass, pass: P });
}

test('Khung xem trước: CSP_PREVIEW chặn mạng, iframe sandbox chặt', async () => {
  const pv = await fetch(B + '/code/preview.html');
  assert.equal(pv.status, 200);
  const c = csp(pv);
  assert.match(c, /connect-src 'none'/, 'preview chặn mọi gọi mạng');
  assert.match(c, /img-src data:/, 'preview chỉ cho ảnh data:');
  assert.ok(!hasUnsafeEval(c), 'CSP preview không được chứa unsafe-eval');
  assert.ok(!/'wasm-unsafe-eval'/.test(c), 'preview không cần wasm');
  // Trang /code/ giữ CSP riêng (wasm cho Pyodide, không unsafe-eval).
  const code = await fetch(B + '/code/');
  assert.equal(code.status, 200);
  assert.match(csp(code), /'wasm-unsafe-eval'/);
  assert.ok(!hasUnsafeEval(csp(code)), 'trang /code/ không được chứa unsafe-eval');
  const js = await (await fetch(B + '/code/preview.js')).text();
  assert.equal(js.length > 0, true);
  const html = await (await fetch(B + '/code/index.html')).text();
  const m = /<iframe id="preview" sandbox="([^"]*)"/.exec(html);
  assert.ok(m, 'trang /code/ phải có iframe #preview với sandbox');
  assert.equal(m[1], 'allow-scripts', 'sandbox chỉ allow-scripts — không allow-same-origin, không allow-top-navigation');
  assert.ok(html.includes('id="viewSel"') && html.includes('id="consoleBox"') && html.includes('id="htmlTabs"'), 'phải có chọn khổ xem trước, bảng console và 3 tab con HTML/CSS/JS');
  assert.ok(!/<script(?!\s+src)/.test(html), 'không có thẻ script inline trong trang /code/');
});

test('preview.js: chỉ nhận mã từ trang cha, chạy script trong phần HTML', async () => {
  const js = await (await fetch(B + '/code/preview.js')).text();
  assert.ok(js.includes("e.source !== window.parent"), 'chỉ nhận postMessage từ trang cha');
  assert.ok(js.includes("e.data.type !== 'preview'"), 'chỉ nhận đúng loại thông điệp preview');
  assert.ok(js.includes("document.querySelectorAll('body script')"), 'phải xử lý script viết thẳng trong phần HTML');
  assert.ok(js.includes('old.replaceWith(sc)'), 'script trong HTML phải được tạo lại để chạy (innerHTML không chạy script)');
  assert.ok(js.includes("sc.setAttribute('data-user', '1')"), 'script do người dùng tạo phải được đánh dấu để dọn ở lần sau');
  assert.ok(js.includes('function jsExplain'), 'preview.js phải có jsExplain để dịch lỗi sang tiếng Việt');
  assert.ok(js.includes("post('error'"), 'lỗi trong khung phải được chuyển ra ngoài qua postMessage');
  assert.ok(!/parent\.document|parent\.localStorage|document\.cookie/.test(js), 'preview.js không được chạm cookie/DOM của trang cha');
});

test('code.js: tải lại khung mỗi lần xem trước, gửi đúng bản mã mới nhất', async () => {
  const js = await (await fetch(B + '/code/code.js')).text();
  assert.ok(js.includes("frame.src = '/code/preview.html'"), 'mỗi lần xem trước phải tải lại khung (tài liệu mới)');
  assert.ok(!/addEventListener\('load', \(\) => \{ previewReady = true; send\(\); \}, \{ once: true \}\)/.test(js), 'không được dùng trình nghe load một lần với send cũ (gây chạy trùng mã)');
  assert.ok(js.includes('previewPayload'), 'phải nhớ bản mã mới nhất để gửi khi khung tải xong');
  assert.ok(js.includes("e.source !== $('#preview').contentWindow"), 'chỉ nhận console từ đúng iframe xem trước');
  assert.ok(js.includes("e.data.edumaxConsole"), 'chỉ nhận đúng loại thông điệp console từ khung');
  assert.ok(js.includes("project.code.html = TEMPLATES.html || ''") && js.includes("project.code.css = TEMPLATES.css || ''") && js.includes("project.code.js = TEMPLATES.js || ''"), 'Khôi phục mẫu ở tab HTML phải khôi phục cả ba phần (không thì JS cũ tham chiếu phần tử đã mất)');
  const ex = readFileSync('public/code/examples.js', 'utf8');
  assert.ok(/html7/.test(ex) && /addEventListener\("click"/.test(ex), 'ví dụ HTML phải có bài nút bấm đổi chữ bằng JavaScript');
});

test('jsExplain: lỗi JavaScript thành tiếng Việt, giữ đúng tên lỗi', () => {
  const ex = jsExplain();
  // So sánh từng trường bằng equal (đối tượng trả về từ vm context khác
  // nên deepStrictEqual sẽ so cả prototype và báo sai dù nội dung giống).
  const eq = (msg, main, hint) => { const r = ex(msg); assert.equal(r.main, main, msg); assert.equal(r.hint, hint, msg); };
  eq('Uncaught ReferenceError: khongCoHamNay is not defined', 'Chưa định nghĩa "khongCoHamNay".', 'Kiểm tra chính tả, hoặc biến/hàm chưa được tạo.');
  eq("Uncaught TypeError: Cannot read properties of null (reading 'textContent')", 'Đang đọc thuộc tính "textContent" của một giá trị trống.', 'Có thể getElementById không tìm thấy phần tử — kiểm tra id trong phần HTML.');
  eq('Uncaught TypeError: demLaHam is not a function', '"demLaHam" không phải là hàm.', 'Kiểm tra tên hàm và dấu ngoặc — có thể bạn gọi nhầm một biến thành hàm.');
  eq("Uncaught SyntaxError: Identifier 'n' has already been declared", '"n" đã được khai báo rồi.', 'Đổi tên biến hoặc xóa dòng khai báo trùng.');
  eq("Uncaught SyntaxError: Unexpected token '}'", 'Lỗi cú pháp.', 'Kiểm tra dấu ngoặc, dấu phẩy và dấu ngoặc nhọn — có thể thừa hoặc thiếu một dấu.');
  eq("Uncaught ReferenceError: Cannot access 'x' before initialization", '"x" được dùng trước khi khai báo.', 'Chuyển dòng khai báo bằng let/const lên trước chỗ dùng.');
  eq('lỗi lạ không rõ dạng', '', '', 'lỗi không nhận dạng được thì trả rỗng (giữ nguyên thông báo gốc)');
});

test('Bài HTML lưu theo tài khoản: đủ 3 phần html/css/js, học sinh khác không đọc được', async () => {
  await admin('login', { username: 'admin', pass: P });
  await admin('changePassword', { old: P, pass: P + '1' });
  await mkStudent(s1, 'hs.html1', 'Học Sinh HTML Một');
  await mkStudent(s2, 'hs.html2', 'Học Sinh HTML Hai');
  const code = { html: '<h1 id="t">Xin chào</h1>', css: 'h1 { color: #1d4e89; }', js: 'console.log("chào");' };
  const { id } = await s1('codeSave', { lang: 'html', name: 'Trang đầu tay', code, stdin: '' });
  assert.ok(id);
  const got = await s1('codeGet', { id });
  assert.equal(got.lang, 'html');
  assert.equal(got.code.html, code.html);
  assert.equal(got.code.css, code.css);
  assert.equal(got.code.js, code.js);
  await s2.no('codeGet', { id });
  await s2.no('codeDelete', { id });
  // Giới hạn 200 KB áp dụng cho bài HTML như các ngôn ngữ khác.
  await s1.no('codeSave', { lang: 'html', name: 'quá lớn', code: { html: 'x'.repeat(210 * 1024), css: '', js: '' } });
  // Tab HTML nhớ được trong lựa chọn riêng.
  await s1('codeSavePrefs', { tab: 'html' });
  assert.equal((await s1('codePrefs')).tab, 'html');
  await s1('codeDelete', { id });
  assert.deepEqual(await s1('codeList'), []);
});
