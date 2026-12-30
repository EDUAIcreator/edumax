// R-016 (mức 1): nút "Giao bài" trang lớp (.lh-fab) bị thanh dưới .mnav
// che trên điện thoại — không bấm được, mà link "Giao bài" đầu trang lại
// bị ẩn ở mobile nên không có đường vòng. Test tĩnh: đọc CSS + JS, kiểm
// hình học của luật (thanh fab phải nằm trên .mnav, nút vẫn trỏ đúng
// đường giao bài). Kiểm trình duyệt thật xem /tmp/d1-count.mjs + sweep.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf-8');
const mobile = readFileSync(new URL('../public/mobile.css', import.meta.url), 'utf-8');
const teacher = readFileSync(new URL('../public/js/teacher.js', import.meta.url), 'utf-8');

// Chiều cao .mnav ở điện thoại, đo thực tế bằng trình duyệt thật:
// 54px ở cả 360x640 và 390x844 (mục tối thiểu 48px + đệm 15px, nội dung
// icon 22px + nhãn). Thanh fab phải bắt đầu ở đúng mép trên của .mnav.
const MNAV_H = 54;

test('R-016: .lh-fab nằm trên .mnav (bottom = chiều cao .mnav + vùng an toàn), không còn bottom:0', () => {
  const m = css.match(/\.lh-fab\{display:block;position:fixed;left:0;right:0;bottom:([^;]+);z-index:(\d+);/);
  assert.ok(m, 'không tìm thấy luật .lh-fab trong style.css');
  const bottom = m[1];
  assert.ok(!/^0(px)?$/.test(bottom.trim()), '.lh-fab vẫn bottom:0 — nút sẽ bị .mnav che lại');
  const off = bottom.match(/calc\((\d+)px \+ env\(safe-area-inset-bottom/);
  assert.ok(off, '.lh-fab phải dùng bottom:calc(Npx + env(safe-area-inset-bottom,...)) để theo vùng an toàn iPhone, được: ' + bottom);
  assert.ok(Number(off[1]) >= MNAV_H, `.lh-fab nâng lên ${off[1]}px, thấp hơn chiều cao .mnav ${MNAV_H}px — nút vẫn bị che`);
  assert.ok(Number(off[1]) <= MNAV_H + 10, `.lh-fab nâng lên ${off[1]}px, cao hơn .mnav ${MNAV_H}px quá 10px — thanh nổi lơ lửng, xem lại`);
  // z-index fab (30) < .mnav (40) là đúng khi hai thanh không còn chồng:
  // fab không được đè lên thanh dưới.
  const mz = mobile.match(/\.mnav\s*\{[^}]*z-index:\s*(\d+)/);
  assert.ok(mz, 'không tìm thấy z-index .mnav trong mobile.css');
  assert.ok(Number(m[2]) < Number(mz[1]), '.lh-fab không được cao hơn .mnav (sẽ che thanh dưới)');
});

test('R-016: nội dung trang lớp còn đủ chỗ dưới thanh fab đã nâng', () => {
  // Thanh fab sau khi nâng chiếm tới 54 + (12 + 48 + 12) = 126px từ đáy;
  // lề dưới = main 92px (mobile.css) + .lh-page 76px (style.css) = 168px.
  assert.ok(/main\s*\{\s*padding-bottom:\s*calc\(92px/.test(mobile), 'mobile.css phải giữ main padding-bottom 92px');
  assert.ok(/\.lh-page\{padding-bottom:76px\}/.test(css), 'style.css phải giữ .lh-page padding-bottom 76px');
  const fabH = 12 + 48 + 12;
  assert.ok(92 + 76 > MNAV_H + fabH, 'lề dưới không đủ cho thanh fab đã nâng — nội dung cuối sẽ bị che');
});

test('R-016: nút fab vẫn là đường tới giao bài (link #/ky-thi/moi?class=)', () => {
  assert.ok(teacher.includes('class="lh-fab"'), 'teacher.js mất khối .lh-fab');
  assert.ok(teacher.includes('href="#/ky-thi/moi?class=${id}"'), 'nút fab phải link tới #/ky-thi/moi?class=<id lớp>');
  assert.ok(teacher.includes("t('class.assign')"), 'nhãn nút fab phải dùng khóa dịch class.assign (đủ VI+EN)');
});

test('R-016: nút fab giữ 48px như thiết kế gốc (luật 44px của R-019 không được thu nhỏ nó)', () => {
  assert.ok(css.includes('.lh-fab .btn{width:100%;min-height:48px;font-size:16px}'), 'style.css: .lh-fab .btn phải giữ min-height:48px');
  assert.ok(/#main \.lh-fab \.btn \{ min-height: 48px; \}/.test(mobile), 'mobile.css phải giữ #main .lh-fab .btn 48px (ghi đè luật 44px chung)');
});
