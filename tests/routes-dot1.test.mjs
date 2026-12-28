// Đợt 1 mục 4 — chuyển hướng khi chưa đăng nhập + địa chỉ sai báo không
// tìm thấy (public/js/redirect.js, go() trong public/js/app.js, 401 trong
// public/js/core.js, 302 ở server/index.mjs).
// Ba trường hợp: (a) khách mở link trong hợp lệ -> lưu đích, tới Đăng nhập,
// đăng nhập xong về đúng link; (b) đã đăng nhập nhưng không đủ quyền -> báo
// rõ vai trò; (c) địa chỉ sai -> "Không tìm thấy trang", không âm thầm hiện
// trang chủ công khai. Cộng: chống open-redirect (chỉ nhận đường hash nội
// bộ) + trang gốc '/' vẫn là trang chủ công khai + đường không # chuyển 302.
// Chạy một mình: node --test tests/routes-dot1.test.mjs (không chạy song song).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { isSafeNext, saveNext, takeNext, clearNext } from '../public/js/redirect.js';
import vi from '../public/i18n/vi.js'; import en from '../public/i18n/en.js';

const src = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const store = new Map();
globalThis.sessionStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };

/* ---------- (a) + chống open-redirect: em-next ---------- */
test('em-next: chỉ nhận đường hash nội bộ, lưu/quay lại đúng link, không ghi đè', () => {
  for (const h of ['#/lam-bai/abc', '#/lop-hoc/abc', '#/lop-hoc/abc?tab=hs', '#/ky-thi/abc', '#/hom-nay']) assert.ok(isSafeNext(h), h + ' phải an toàn');
  for (const h of ['#/', '#/dang-nhap', '#/dang-ky', '#/dang-nhap?next=x', 'https://evil.example/x', 'http://evil.example/', '//evil.example/x', '#//evil.example/x', '#/lop-hoc/abc\\..', 'javascript:alert(1)', '#/lop-hoc/a b', '#/x"onmouseover="1', '', null, undefined, '/lop-hoc/abc', '#/a://b']) assert.ok(!isSafeNext(h), JSON.stringify(h) + ' phải bị loại');
  saveNext('#/lam-bai/abc'); saveNext('#/lop-hoc'); // không ghi đè đích đã lưu
  assert.equal(takeNext(), '#/lam-bai/abc');
  assert.equal(takeNext(), null, 'takeNext lấy ra rồi xóa');
  saveNext('#/dang-nhap'); assert.equal(takeNext(), null, 'không lưu đích là trang đăng nhập');
  saveNext('https://evil.example/x'); assert.equal(takeNext(), null, 'không lưu URL ngoài (chống open-redirect)');
  saveNext('#/ky-thi/abc'); clearNext(); assert.equal(takeNext(), null, 'clearNext xóa đích (đăng xuất)');
});

/* ---------- Chữ mới VI+EN ---------- */
test('i18n: khóa mới của trang cấm + trang không tìm thấy (khách) đủ cả VI+EN', () => {
  for (const k of ['app.forbidden', 'app.forbidden_sub', 'app.back_home', 'app.not_found', 'app.not_found_sub', 'app.not_found_path', 'app.back_today']) {
    assert.ok(vi[k] && en[k], 'thiếu khóa ' + k);
  }
  assert.equal(vi['app.forbidden'], 'Tài khoản này không xem được trang này');
  assert.equal(en['app.forbidden'], "This account can't view this page");
  assert.match(vi['app.forbidden_sub'], /\{role\}/, 'forbidden_sub phải chèn vai trò');
  assert.match(en['app.forbidden_sub'], /\{role\}/);
  assert.equal(vi['app.back_home'], 'Về trang chủ');
  assert.equal(en['app.back_home'], 'Back to homepage');
  assert.equal(vi['app.not_found'], 'Không tìm thấy trang');
  assert.equal(en['app.not_found'], 'Page not found');
});

/* ---------- Mã nguồn: ba trường hợp tách rõ trong go() ---------- */
test('mã nguồn: go() tách ba trường hợp (a)(b)(c), không gộp thiếu quyền vào không-tìm-thấy', () => {
  const app = src('public/js/app.js');
  assert.ok(app.includes("import { saveNext, takeNext, clearNext } from './redirect.js'"), 'app.js phải dùng redirect.js');
  assert.ok(app.includes('knownRoute(path)'), 'khách chỉ lưu đích khi route có thật');
  assert.ok(app.includes('saveNext(location.hash)'), '(a) khách mở link trong phải saveNext rồi mới tới Đăng nhập');
  assert.ok(app.includes('takeNext()'), '(a) phải takeNext sau đăng nhập / khi mở lại trang auth');
  assert.ok(app.includes("t('app.forbidden')") && app.includes("t('app.forbidden_sub'"), '(b) phải có trang không-đủ-quyền riêng');
  assert.ok(app.includes("t('app.not_found')"), '(c) phải có trang không-tìm-thấy');
  assert.ok(!/if \(!hit \|\| !hit\.roles/.test(app), 'không được gộp !hit và sai vai trò vào một nhánh');
  assert.ok(app.includes("t('app.back_home')"), '(c, khách) nút về trang chủ');
  assert.ok(app.includes("href=\"#/dang-nhap\""), '(c, khách) nút Đăng nhập');
  assert.ok(app.includes("data-g=\"find\""), '(c, đã đăng nhập) trang lỗi có nút Tìm nhanh');
  assert.ok(app.includes('clearNext()'), 'đăng xuất phải xóa đích đã lưu');
  assert.ok(app.includes("'/tong-quan'") && app.includes("'/trang-chu'") && app.includes("'/home'") && app.includes("'/de-hom-nay'"), 'alias địa chỉ cũ phải đủ 4 mục');
  assert.ok(app.includes('history.replaceState'), 'alias phải replaceState (không kẹt nút Quay lại)');
  assert.ok(app.includes("if (path === '/') return guestHome(app)"), "trang gốc '/' vẫn là trang chủ công khai cho khách");
});

test('mã nguồn: 401 lưu đích trước khi về Đăng nhập; máy chủ dùng serverTarget', () => {
  assert.ok(src('public/js/core.js').includes('saveNext(location.hash)'), 'core.js: 401 phải saveNext trước khi về đăng nhập');
  assert.ok(src('server/index.mjs').includes('serverTarget(path)'), 'server dùng serverTarget cho đường không #');
  assert.ok(src('server/index.mjs').includes("302"), 'server phải trả 302 cho đường hợp lệ');
});

/* ---------- Máy chủ thật: 302 / 404 ---------- */
const PORT = 4700 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-dot1-4-')); let srv;
const get = p => fetch(B + p, { redirect: 'manual' });
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: 'matkhau-kiem-thu' }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); });
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('máy chủ: đường không # chuyển 302 đúng trang, giữ query', async () => {
  const cases = [['/tong-quan', '/#/'], ['/trang-chu', '/#/'], ['/home', '/#/'], ['/de-hom-nay', '/#/hom-nay'], ['/dang-nhap', '/#/dang-nhap'], ['/dang-ky', '/#/dang-ky'], ['/hom-nay', '/#/hom-nay'], ['/lop-hoc', '/#/lop-hoc'], ['/lop-hoc/abc', '/#/lop-hoc/abc'], ['/lam-bai/abc', '/#/lam-bai/abc'], ['/de/moi', '/#/de/moi'], ['/de/abc', '/#/de/abc'], ['/cho-cham?class=abc', '/#/cho-cham?class=abc'], ['/xep-hang', '/#/bang-vang?tab=cham-hoc']];
  for (const [path, loc] of cases) {
    const r = await get(path);
    assert.equal(r.status, 302, path + ' phải 302');
    assert.equal(r.headers.get('location'), loc, path + ' sai Location');
  }
});

test('máy chủ: địa chỉ sai vẫn 404 thật; /api/ sai không chuyển hướng; / và file js vẫn 200', async () => {
  for (const p of ['/xyz', '/logo-thieu.png', '/de', '/luyen', '/tong-quan/x', '/abc-xyz']) {
    const r = await get(p);
    assert.equal(r.status, 404, p + ' phải 404, nhận ' + r.status);
  }
  assert.equal((await get('/api/xyz')).status, 405);
  const r = await fetch(B + '/api/xyz', { method: 'POST', headers: { 'X-EduMax': '1' }, body: '{}' });
  assert.equal(r.status, 404, 'POST /api/xyz phải 404');
  assert.equal((await get('/')).status, 200);
  assert.equal((await get('/js/redirect.js')).status, 200);
  // Lưu ý: /code/ trên render 444d1519 trả 500 do thiếu CSP_CODE/CSP_PREVIEW
  // (lỗi có sẵn, nhóm rà soát đã sửa trong cây của họ) — không thuộc mục 4,
  // không khẳng định ở đây.
});
