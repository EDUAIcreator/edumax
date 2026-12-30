// Test cho hàm kiểm tra thuần của công cụ rà soát (tools/audit-checks.mjs).
// Chỉ test logic thuần — không khởi động máy chủ, không mở trình duyệt.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findKeyLeaks, findBadText, findHardcodedKhung, findEnLeaks,
  bellShowsZero, hasOverflow, tooSlow, tooSmall, knownWhy,
  buildFindings, countBySeverity,
} from '../tools/audit-checks.mjs';

test('tìm tên khóa dịch lộ ra UI', () => {
  assert.deepEqual(findKeyLeaks('Mở nav.dashboard và music.play'), ['nav.dashboard', 'music.play']);
  assert.deepEqual(findKeyLeaks('Trang Tổng quan bình thường'), []);
  // Tên file trong chữ hướng dẫn không phải khóa dịch lộ.
  assert.deepEqual(findKeyLeaks('chạy node scripts/make-sample-music.mjs rồi tải lên'), []);
  assert.deepEqual(findKeyLeaks('bell.unread_label bell.unread_label'), ['bell.unread_label']);
});

test('tìm chữ undefined/null/NaN', () => {
  assert.deepEqual(findBadText('Điểm: undefined'), ['undefined']);
  assert.deepEqual(findBadText('Giá trị null và NaN'), ['null', 'NaN']);
  assert.deepEqual(findBadText('Không có gì lạ'), []);
});

test('tìm "Khung Đồng/Bạc/..." viết cứng, loại trừ "Chưa có khung"', () => {
  assert.deepEqual(findHardcodedKhung('Khung Vàng · 300 điểm'), ['Khung Vàng']);
  assert.deepEqual(findHardcodedKhung('Chưa có khung'), []);
  assert.deepEqual(findHardcodedKhung('Khung Đồng và Khung Bạc'), ['Khung Đồng', 'Khung Bạc']);
});

test('tìm nhãn tiếng Anh còn sót trên trang VI', () => {
  assert.equal(findEnLeaks("Đề hôm nay — Today's exam").length, 1);
  assert.equal(findEnLeaks('Trang Tổng quan').length, 0);
});

test('chuông hiện số 0', () => {
  assert.equal(bellShowsZero('0', false), true);
  assert.equal(bellShowsZero('0', true), false); // ẩn thì không tính
  assert.equal(bellShowsZero('3', false), false);
  assert.equal(bellShowsZero('', false), false);
});

test('ngưỡng tràn ngang / tải chậm / nút nhỏ', () => {
  assert.equal(hasOverflow(368, 360), true);
  assert.equal(hasOverflow(361, 360), false); // làm tròn 1px cho phép
  assert.equal(hasOverflow(360, 360), false);
  assert.equal(tooSlow(5001), true);
  assert.equal(tooSlow(5000), false);
  assert.equal(tooSmall(43), true);
  assert.equal(tooSmall(44), false);
});

test('link đã biết không ghi thành lỗi mới', () => {
  assert.match(knownWhy('#/du-an'), /đợt 10/);
  assert.match(knownWhy('#/cho-cham'), /31d5e6c/);
  assert.equal(knownWhy('#/lop-hoc'), null);
});

test('buildFindings xếp mức đúng', () => {
  const f = buildFindings({
    route: '#/lop-hoc', blank: false, notFound: false, forbidden: false,
    jsErrors: ['TypeError: x'], failedReqs: [], loadMs: 1200,
    overflow: true, scrollW: 400, innerW: 360, wide: ['DIV.card w=400'],
    wideImgs: [], smallBtns: [], coveredBtns: [],
    keyLeaks: ['music.play'], badText: [], khung: [], enLeaks: [],
    bellZero: false, missingKeys: [], noReaction: [],
  });
  assert.equal(f.find(x => x.code === 'loi-js').sev, 1);
  assert.equal(f.find(x => x.code === 'tran-ngang').sev, 1);
  assert.equal(f.find(x => x.code === 'ten-khoa-dich').sev, 2);
  const c = countBySeverity(f);
  assert.equal(c[1], 2);
  assert.equal(c[2], 1);
});

test('trang "Không tìm thấy trang" đã biết thì mức 0', () => {
  const f = buildFindings({ route: '#/cho-cham', notFound: true, jsErrors: [], failedReqs: [] });
  assert.equal(f.length, 1);
  assert.equal(f[0].sev, 0);
  assert.equal(countBySeverity(f).known, 1);
});
