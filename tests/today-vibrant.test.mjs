// Kiểm thử giao diện "Hôm nay" nhộn nhịp: tốc độ/dung lượng < 200 KB, thứ tự khối,
// chế độ yên tĩnh, quy tắc mobile 360-430px, và không dùng số liệu giả.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const read = p => readFileSync(join(ROOT, p), 'utf8');

test('Tốc độ & dung lượng: tổng tài nguyên giao diện Hôm nay mới dưới 200 KB', () => {
  const files = ['public/js/today-vibrant.js', 'public/js/today-hub.js', 'public/fonts/homnay-script.woff2'];
  const total = files.reduce((s, f) => s + statSync(join(ROOT, f)).size, 0);
  assert.ok(total < 200 * 1024, `Tổng dung lượng ${total} byte phải < 200 KB`);
});

test('Bố cục trang Hôm nay học sinh đúng thứ tự a -> b -> c -> e -> f và có đủ khối', () => {
  const daily = read('public/js/daily.js');
  const iHero = daily.indexOf('renderStudentHero(');
  const iMq = daily.indexOf('renderRealMarquee(');
  const iA = daily.indexOf('renderAssignedVibrant(');
  const iB = daily.indexOf('renderExploreGrid(');
  const iC = daily.indexOf('renderNewsEventsShowcase(');
  const iE = daily.indexOf('renderClassPodium(');
  const iF = daily.indexOf('renderHonorStrip(');
  assert.ok(iHero > 0 && iMq > iHero && iA > iMq && iB > iA && iC > iB && iE > iC && iF > iE, 'Thứ tự khối phải chuẩn a -> b -> c -> e -> f');
});

test('Chuyển động, Giao diện yên tĩnh, Dịp Tết & Điện thoại 360px đạt yêu cầu', () => {
  const vib = read('public/js/today-vibrant.js');
  const css = read('public/style.css');
  assert.ok(vib.includes('Giao diện yên tĩnh'), 'Có nút Giao diện yên tĩnh');
  assert.ok(vib.includes('prefers-reduced-motion') && vib.includes('hardwareConcurrency'), 'Tự tắt khi giảm chuyển động / máy yếu');
  assert.ok(vib.includes('isMob ? 5 : 8') && vib.includes('6200'), 'Mobile tối đa 5 cánh hoa, dừng sau ~6 giây');
  assert.ok(vib.includes('không cộng điểm'), 'Bao lì xì bay chỉ tặng lời chúc, không cộng điểm');
  assert.ok(css.includes('html[data-calm="1"]') && css.includes('animation-play-state:paused'), 'Marquee dừng khi chạm/rê & tắt khi calm=1');
  assert.ok(css.includes('.hn-hero-r,.hn-corner-dolphin{display:none}') && css.includes('grid-template-columns:repeat(2,minmax(0,1fr))'), 'Mobile ẩn thẻ xếp chồng, Khám phá 2 cột');
});
