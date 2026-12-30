// Khối thương hiệu đầu menu trái — test tĩnh + tương phản WCAG AA.
// Chỉ đọc file dưới dạng text (không import module trình duyệt).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const appJs = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf-8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf-8');
const vi = readFileSync(new URL('../public/i18n/vi.js', import.meta.url), 'utf-8');
const en = readFileSync(new URL('../public/i18n/en.js', import.meta.url), 'utf-8');

// ---- Tương phản WCAG ----
const hex = h => { h = h.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255); };
const lum = rgb => { const f = c => c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); const [r, g, b] = rgb.map(f); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [l1, l2] = [lum(hex(a)), lum(hex(b))].sort((x, y) => y - x); return (l1 + 0.05) / (l2 + 0.05); };
const mix = (a, b, fa) => { // fa phần màu a (0..1), còn lại màu b; trả hex
  const A = hex(a), B = hex(b);
  return '#' + A.map((v, i) => Math.round((v * fa + B[i] * (1 - fa)) * 255).toString(16).padStart(2, '0')).join('');
};
const WHITE = '#ffffff';

// Màu nền tối của khung theo từng bảng (khớp CSS: t0 đúng mã Chloe đưa).
const DARK_BG = { 0: ['#0c2a4d', '#0f3d6b'], 1: ['#0e3024', '#164d39'], 2: ['#062f36', '#094c56'], 3: ['#491629', '#752342'], 4: ['#281f48', '#413273'], 5: ['#402105', '#673509'] };

// Đọc biến --p/--pd/--ps từng bảng từ style.css.
function themeVars() {
  const out = {};
  const grab = (re, i) => { const m = css.match(re); assert.ok(m, 'thiếu biến theme: ' + re); return { p: m[1], pd: m[2], ps: m[3] }; };
  out.light = [grab(/:root\{--p:(#[0-9a-f]+);--pd:(#[0-9a-f]+);--ps:(#[0-9a-f]+);/, 0)];
  for (let i = 1; i <= 5; i++) out.light.push(grab(new RegExp(`\\[data-theme="${i}"\\]\\{--p:(#[0-9a-f]+);--pd:(#[0-9a-f]+);--ps:(#[0-9a-f]+);`)));
  const darkBlock = (css.match(/\[data-dark="1"\]\{[^}]*\}/) || [])[0];
  assert.ok(darkBlock, 'thiếu biến dark gốc');
  const varOf = (block, name) => (block.match(new RegExp(name + ':(#[0-9a-f]+);')) || [])[1];
  const darkRoot = { p: varOf(darkBlock, '--p'), pd: varOf(darkBlock, '--pd'), ink: varOf(darkBlock, '--ink') };
  assert.ok(darkRoot.p && darkRoot.pd && darkRoot.ink, 'thiếu biến dark gốc');
  out.dark = [{ p: darkRoot.p, pd: darkRoot.pd, ink: darkRoot.ink }];
  for (let i = 1; i <= 5; i++) {
    const m = css.match(new RegExp(`\\[data-dark="1"\\]\\[data-theme="${i}"\\]\\{--p:(#[0-9a-f]+);--pd:(#[0-9a-f]+);`));
    assert.ok(m, 'thiếu biến dark bảng ' + i);
    out.dark.push({ p: m[1], pd: m[2], ink: darkRoot.ink });
  }
  return out;
}

test('khung thương hiệu: link về trang đầu, aria-label đúng một lần, trang trí ẩn với trình đọc màn hình', () => {
  const m = appJs.match(/const logo = \(\) => html`([\s\S]*?)`;/);
  assert.ok(m, 'không tìm thấy logo() trong app.js');
  const logo = m[1];
  assert.ok(logo.includes('class="brand"'), 'thiếu class brand');
  // Giai đoạn A: href đi qua bảng đường dẫn — url('dashboard') === '#/'
  // (khẳng định trong tests/routes.test.mjs), không viết cứng '#/' nữa.
  assert.ok(logo.includes('href="${url(\'dashboard\')}"'), 'khung phải link về trang đầu');
  assert.equal((logo.match(/aria-label="\$\{t\('app\.brand_home'\)\}"/g) || []).length, 1, 'aria-label brand_home phải đúng 1 lần');
  assert.ok(logo.includes('src="/logo.png"'), 'giữ logo cá heo hiện có /logo.png');
  assert.ok(logo.includes('alt=""'), 'ảnh logo alt rỗng (không đọc 2 lần)');
  assert.ok(logo.includes('class="brand-wave"') && logo.includes('aria-hidden="true"'), 'sóng phải aria-hidden');
  assert.ok(logo.includes('class="brand-bubbles"') && logo.includes('aria-hidden="true"'), 'bọt nước phải aria-hidden');
  assert.ok(logo.includes('class="brand-dot"') && logo.includes('aria-hidden="true"'), 'chấm vàng phải aria-hidden');
  assert.ok(logo.includes("${t('app.tagline')}"), 'dòng phụ dùng khóa dịch app.tagline');
  assert.ok(!logo.includes('Học chắc từng bước'), 'không ghi cứng tiếng Việt trong app.js');
  assert.equal((appJs.match(/\$\{logo\(\)\}/g) || []).length, 2, 'logo() dùng đúng 2 chỗ: sidebar + thanh trên');
});

test('song ngữ: đủ khóa tagline + brand_home, VI/EN khớp nhau', () => {
  for (const [name, d] of [['vi', vi], ['en', en]]) {
    assert.ok(d.includes("'app.tagline'"), name + ' thiếu app.tagline');
    assert.ok(d.includes("'app.brand_home'"), name + ' thiếu app.brand_home');
  }
  assert.ok(vi.includes("'app.tagline': 'Học chắc từng bước'"));
  assert.ok(en.includes("'app.tagline': 'Learn step by step'"));
  assert.ok(vi.includes("'app.brand_home': 'EduMax, về trang đầu'"));
  assert.ok(en.includes("'app.brand_home': 'EduMax, back to home'"));
});

test('CSS: đủ 6 bảng màu, có khung + nền tối + thu gọn + bản mobile 48px + giảm chuyển động', () => {
  assert.ok(css.includes(':root{--p:'), 'thiếu bảng màu 0 (:root)');
  for (let i = 1; i <= 5; i++) assert.ok(css.includes(`[data-theme="${i}"]`), 'thiếu bảng màu ' + i);
  for (const sel of ['.brand{', '.brand-logo{', '.brand-name{', '.brand-sub{', '.brand-wave{', '.brand-bubbles{', '.brand-dot{', '.brand:hover .brand-logo{', '.brand:focus-visible{']) assert.ok(css.includes(sel), 'thiếu ' + sel);
  assert.ok(css.includes('[data-dark="1"] .brand{'), 'thiếu nền tối cho khung');
  assert.ok(css.includes('[data-dark="1"] .brand-name{'), 'thiếu chữ tối cho tên');
  assert.ok(css.includes('.side.mini .brand{'), 'thiếu dạng menu thu gọn');
  assert.ok(css.includes('.top .brand{'), 'thiếu bản nhỏ trên thanh trên');
  assert.ok(/\.top \.brand\{[^}]*min-height:48px/.test(css), 'bản mobile phải cao 48px');
  assert.ok(css.includes('@media(prefers-reduced-motion:reduce)'), 'thiếu luật giảm chuyển động');
  assert.ok(css.includes('@media (prefers-reduced-motion:reduce){.brand:hover .brand-logo{transform:none}'), 'giảm chuyển động phải tắt hẳn hiệu ứng rê chuột, không chỉ transition');
  assert.ok(/\.top \.brand\{[^}]*border:0/.test(css), 'bản mobile phải bỏ viền để đúng 48px');
  assert.ok(!/^\.logo\{/m.test(css), 'không còn luật .logo toàn cục cũ (chỉ còn .guest-top .logo có phạm vi, xem test trang chủ khách)');
});

test('tương phản AA (≥4.5:1): chữ tên + dòng phụ trên nền khung, 6 bảng × sáng/tối', () => {
  const T = themeVars();
  const worst = [];
  for (let i = 0; i <= 5; i++) {
    // Sáng: nền sáng nhất = stop đầu (55% --ps + 45% trắng); chữ tên tối nhất = --pd; dòng phụ = mix(--p 60%, --ink sáng).
    const L = T.light[i];
    const bgLight = mix(L.ps, WHITE, 0.55);
    const nameLight = Math.min(ratio(L.pd, bgLight), ratio(L.p, bgLight));
    const subLight = ratio(mix(L.p, '#17212e', 0.6), bgLight);
    worst.push([`sáng bảng ${i} tên`, nameLight], [`sáng bảng ${i} phụ`, subLight]);
    // Tối: nền sáng nhất = stop 2; chữ tên tối nhất = --p tối; dòng phụ = mix(--p tối 45%, trắng).
    const D = T.dark[i];
    const bgDark = DARK_BG[i][1];
    const nameDark = Math.min(ratio(WHITE, bgDark), ratio(D.p, bgDark));
    const subDark = ratio(mix(D.p, WHITE, 0.45), bgDark);
    worst.push([`tối bảng ${i} tên`, nameDark], [`tối bảng ${i} phụ`, subDark]);
  }
  for (const [label, r] of worst) assert.ok(r >= 4.5, `${label}: tương phản ${r.toFixed(2)} < 4.5 (AA)`);
  console.log('tương phản thấp nhất: ' + worst.map(([l, r]) => `${l} ${r.toFixed(2)}`).sort((a, b) => a[1] - b[1])[0]);
});

/* ---------- Trang chủ khách: logo 44px + một hàng + không kéo ngang (27/12) ----------
   Nguyên nhân: commit khối thương hiệu đổi .logo -> .brand và xóa luật .logo,
   nhưng trang chủ khách (guestHome trong golden.js) vẫn dùng <a class="logo">
   với <img> không kích thước -> logo hiện 512px, tên + slogan dính liền có
   gạch chân, .guest không có lề ngang. */
test('trang chủ khách: logo 44px có width/height trong thẻ img; thanh trên một hàng', () => {
  const golden = readFileSync(new URL('../public/js/golden.js', import.meta.url), 'utf-8');
  const m = golden.match(/<header class="guest-top">([\s\S]*?)<\/header>/);
  assert.ok(m, 'không tìm thấy header guest-top trong golden.js');
  const top = m[1];
  assert.ok(top.includes('<img src="/logo.png" alt="" width="44" height="44">'), 'logo trang chủ khách phải có width="44" height="44" ngay trong thẻ img');
  assert.ok(top.includes('href="#/dang-nhap"'), 'thanh trên phải có nút Đăng nhập');
  assert.ok(top.includes('href="#/dang-ky"'), 'thanh trên phải có nút Đăng ký');
  assert.ok(/\.guest-top \.logo img\{[^}]*width:44px;height:44px/.test(css), 'thiếu CSS logo khách 44px');
  assert.ok(/\.guest-top \.logo\{[^}]*text-decoration:none/.test(css), 'logo khách phải bỏ gạch chân');
  assert.ok(/\.guest\{[^}]*padding:0 16px/.test(css), 'trang chủ khách phải có lề ngang 16px');
  assert.ok(/\.guest-top\{[^}]*flex-wrap:nowrap/.test(css), 'thanh trên khách phải một hàng (không wrap)');
  assert.ok(/\.guest-nav\{[^}]*flex:none/.test(css), 'cụm nút Đăng nhập/Đăng ký không được co hay xuống dòng');
});

test('mọi logo đều có width/height trong thẻ img (thiếu CSS cũng không phóng to)', () => {
  const m = appJs.match(/const logo = \(\) => html`([\s\S]*?)`;/);
  assert.ok(m && m[1].includes('<img class="brand-logo" src="/logo.png" alt="" width="52" height="52">'), 'logo() phải có width/height trong thẻ img');
  assert.ok(appJs.includes('<img class="sea-logo" src="/logo-cut.webp" alt="EduMax" width="768" height="512">'), 'sea-logo phải có width/height trong thẻ img');
  const exam = readFileSync(new URL('../public/js/exam.js', import.meta.url), 'utf-8');
  assert.ok(exam.includes('<img src="/logo.png" width="38" height="38"'), 'logo phòng thi phải giữ width/height');
});

test('khách chưa đăng nhập thấy trang chủ công khai (guestHome đã nối trong go())', () => {
  assert.ok(/import \{[^}]*guestHome[^}]*\} from '\.\/golden\.js';/.test(appJs), 'thiếu import guestHome (chấp nhận cả dạng gộp chung dòng goldenBoard lẫn dòng import riêng trên render)');
  assert.ok(appJs.includes('return guestHome(app);'), 'go() phải gọi guestHome(app) cho khách');
});
