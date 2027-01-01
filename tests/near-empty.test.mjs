// classifyNearEmpty — dùng chung với đội rà soát (mục 14).
// Chạy một file một mình: node --test tests/near-empty.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { classifyNearEmpty } from '../server/nearEmpty.mjs';

const Q = 'Câu 17: Cho bảng HOCSINH. Nêu khái niệm CSDL, khóa chính, số trường và kiểu dữ liệu.';

test('blank: rỗng / chỉ khoảng trắng / chỉ ảnh markdown', () => {
  assert.deepEqual(classifyNearEmpty(''), { nearEmpty: true, reason: 'blank' });
  assert.deepEqual(classifyNearEmpty('   \n  '), { nearEmpty: true, reason: 'blank' });
  assert.deepEqual(classifyNearEmpty('![ảnh bài làm](/file/abc)'), { nearEmpty: true, reason: 'blank' });
});

test('too-short: <12 ký tự không tính khoảng trắng hoặc <3 từ', () => {
  assert.deepEqual(classifyNearEmpty('CSDL', Q), { nearEmpty: true, reason: 'too-short' });
  assert.deepEqual(classifyNearEmpty('MaHS', Q), { nearEmpty: true, reason: 'too-short' });
  assert.deepEqual(classifyNearEmpty('Khóa chính là MaHS.', Q), { nearEmpty: false, reason: null });
});

test('code-skeleton: chỉ còn khung mã', () => {
  assert.deepEqual(classifyNearEmpty('def tinh_tong(a, b):\n    return a + b', Q), { nearEmpty: true, reason: 'code-skeleton' });
  assert.deepEqual(classifyNearEmpty('for i in range(10):\n    print(i)', Q), { nearEmpty: true, reason: 'code-skeleton' });
  assert.deepEqual(classifyNearEmpty('def tinh_tong(a, b):\n    return a + b\nHàm này tính tổng hai số đầu vào.', Q), { nearEmpty: false, reason: null });
});

test('copied-question: chép lại đề (Jaccard ≥0,8 hoặc chuỗi con)', () => {
  assert.deepEqual(classifyNearEmpty('Cho bảng HOCSINH. Nêu khái niệm CSDL, khóa chính, số trường và kiểu dữ liệu.', Q), { nearEmpty: true, reason: 'copied-question' });
  assert.deepEqual(classifyNearEmpty(Q, Q), { nearEmpty: true, reason: 'copied-question' });
  assert.deepEqual(classifyNearEmpty('Cơ sở dữ liệu là tập hợp dữ liệu có tổ chức. Khóa chính là MaHS.', Q), { nearEmpty: false, reason: null });
});

test('bài làm thật không bị gắn cờ', () => {
  assert.deepEqual(classifyNearEmpty('Cơ sở dữ liệu là tập hợp dữ liệu có tổ chức. Khóa chính của bảng HOCSINH là MaHS. Bảng có 5 trường, kiểu dữ liệu gồm text và number.', Q), { nearEmpty: false, reason: null });
});
