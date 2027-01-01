// Kiểm thử Đợt 2 & 3 (Phần D: Học sinh làm bài tự luận + Phần C: Soạn đề công thức trực quan & Xem như HS).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectSubParts, quickShortcut, isEmptyTemplate, chemUnicode, KEYBOARDS } from '../public/js/essay.js';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('Phần D — detectSubParts: tách ý a), b), c) trong đề tự luận', () => {
  const txt = 'Cho 5,6 g Fe tác dụng hết với HCl dư.\na) Viết phương trình hoá học.\nb) Tính thể tích khí H₂.';
  const parts = detectSubParts(txt);
  assert.equal(parts.length, 2);
  assert.equal(parts[0].key, 'a');
  assert.equal(parts[1].key, 'b');
  assert.equal(detectSubParts('Chỉ có một câu hỏi duy nhất.').length, 0);
});

test('Phần D — quickShortcut: 1/2, x^2, sqrt, H2O (chỉ ở đề Hóa), không biến m/s thành phân số', () => {
  assert.equal(quickShortcut('Giá trị 1/2 ', 12, 'math')?.to, '$\\frac{1}{2}$');
  assert.equal(quickShortcut('Ta có x^2 ', 10, 'math')?.to, '$x^{2}$');
  assert.equal(quickShortcut('Tính sqrt(x) ', 13, 'math')?.to, '$\\sqrt{x}$');
  assert.equal(quickShortcut('Vận tốc m/s ', 12, 'physics'), null);
  assert.equal(quickShortcut('Nước H2O ', 9, 'chem')?.to, 'H₂O');
  assert.equal(quickShortcut('Nước H2O ', 9, 'math'), null, 'H2O chỉ tự đổi ở đề Hóa');
  assert.equal(chemUnicode('H2SO4'), 'H₂SO₄');
  assert.equal(chemUnicode('SO42-'), 'SO₄²⁻');
});

test('Phần D — isEmptyTemplate: khung mẫu lập trình chưa điền không tính là đã làm', () => {
  assert.equal(isEmptyTemplate(''), true);
  assert.equal(isEmptyTemplate('```python\n\n```'), true);
  assert.equal(isEmptyTemplate('if :'), true);
  assert.equal(isEmptyTemplate('def ():'), true);
  assert.equal(isEmptyTemplate('print()'), true);
  assert.equal(isEmptyTemplate('n = int(input())\nprint(n)'), false);
});

test('Phần C & D — Đủ 6 bảng ký hiệu môn, khung chèn công thức không cần LaTeX và Xem như học sinh 390/1440px', () => {
  for (const k of ['math', 'physics', 'chem', 'bio', 'cs', 'general']) {
    assert.ok(Array.isArray(KEYBOARDS[k]) && KEYBOARDS[k].length >= 6, `Thiếu bảng ký hiệu cho môn ${k}`);
  }
  const ex = read('public/js/exam.js');
  assert.ok(ex.includes('Chèn công thức / bảng / mã (không cần biết LaTeX)'));
  assert.ok(ex.includes('openStudentPreview') && ex.includes('390px') && ex.includes('1440px'));
  // An toàn HTML: rich() dùng esc() cho mọi phần tử thường
  const core = read('public/js/core.js');
  assert.ok(core.includes('return esc(p);'));
});
