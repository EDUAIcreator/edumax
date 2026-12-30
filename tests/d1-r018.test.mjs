// R-018 (mức 1 — VI PHẠM ĐÓNG BĂNG ĐĂNG NHẬP): trang đăng nhập khác ảnh
// trước ở 390px (13.958px sáng / 13.612px tối) vì mobile.css đặt
// body{font-size:16px} ở ≤900px (gốc 15.5px). Test tĩnh: mobile.css phải
// khôi phục đúng cỡ chữ gốc cho .login, KHÔNG được bỏ link mobile.css
// (thanh dưới .mnav cần nó để position:fixed) và KHÔNG được sửa mục
// .login trong style.css. Bằng chứng pixel: tools/compare-login.py
// (baseline chụp lại từ a5e394a) phải 0px khác ở 390/1440 × sáng/tối.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const mobile = readFileSync(new URL('../public/mobile.css', import.meta.url), 'utf-8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf-8');
const indexHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf-8');
// Bỏ chú thích trước khi quét luật — tránh match nhầm chữ ".login" trong chú thích.
const mobileCss = mobile.replace(/\/\*[\s\S]*?\*\//g, '');

test('R-018: mobile.css khôi phục cỡ chữ gốc cho trang đăng nhập (.login)', () => {
  // Gốc style.css: body font 15.5px/1.55, .sm 13.5px. mobile.css nâng
  // body lên 16px và .sm xuống 13px ở ≤900px — hai luật dưới đây trả
  // đúng giá trị gốc cho cây .login (kế thừa từ body + .sm).
  assert.ok(/\.login\s*\{\s*font-size:\s*15\.5px;\s*\}/.test(mobile), 'thiếu .login{font-size:15.5px} trong mobile.css');
  assert.ok(/\.login\s+\.sm\s*\{\s*font-size:\s*13\.5px;\s*\}/.test(mobile), 'thiếu .login .sm{font-size:13.5px} trong mobile.css');
});

test('R-018: các trang khác vẫn giữ cỡ chữ mobile 16px (sửa có phạm vi, không hoàn nguyên toàn bộ)', () => {
  assert.ok(/body\s*\{\s*font-size:\s*16px;\s*\}/.test(mobile), 'body 16px cho các trang khác đã mất — không được bỏ luật mobile chung');
  assert.ok(/\.sm\s*\{\s*font-size:\s*13px;\s*\}/.test(mobile), '.sm 13px cho các trang khác đã mất');
  assert.ok(/<link rel="stylesheet" href="\/mobile\.css\?v=[0-9a-z-]+">/.test(indexHtml), 'index.html phải giữ link mobile.css (.mnav cần position:fixed) — ?v= là cache-busting theo quy tắc đẩy, không phải mất link');
});

test('R-018: mục .login trong style.css không bị sửa (đóng băng 10:22)', () => {
  // Điểm neo của thiết kế "Vươn khơi tri thức": thẻ, nút, ô nhập.
  assert.ok(css.includes('.login{--sea-bg:#F3FAFF;'), 'thiếu khối .login gốc trong style.css');
  assert.ok(css.includes('.auth-card{width:100%;max-width:440px;'), 'thiếu .auth-card gốc');
  assert.ok(css.includes('.login .btn.pri{min-height:50px;font-size:16px}'), 'thiếu .login .btn.pri gốc');
  assert.ok(css.includes('.login .f input{min-height:48px;font-size:16px}'), 'thiếu .login .f input gốc');
  assert.ok(css.includes('.auth-foot{text-align:center;color:var(--mut);font-size:13px;margin:18px 0 0}'), 'thiếu .auth-foot gốc');
  // mobile.css không được đặt font-size cho phần tử con của .login ngoài
  // hai luật khôi phục trên (kẻo lại dịch thẻ).
  const loginRules = [...mobileCss.matchAll(/\.login[^{]*\{[^}]*\}/g)].map(m => m[0]);
  assert.deepEqual(loginRules, ['.login { font-size: 15.5px; }', '.login .sm { font-size: 13.5px; }'],
    'mobile.css chỉ được có đúng 2 luật chạm .login (khôi phục cỡ chữ), hiện có: ' + JSON.stringify(loginRules));
});
