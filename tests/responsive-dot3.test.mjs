// Kiểm thử Đợt 3: Thi (lịch tháng máy tính / danh sách thẻ điện thoại), Soạn đề & Nhập Word (Soạn / Xem trước), Tự luận dạng thẻ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('Đợt 3 — Thi: mặc định lịch tháng trên máy tính, danh sách dạng thẻ trên điện thoại', () => {
  const thi = read('public/js/thi.js');
  assert.ok(thi.includes("window.innerWidth < 640 ? 'list' : 'month'"));
  assert.ok(thi.includes('card flat desk-tbl') && thi.includes('<div class="mob-cards">'));
});

test('Đợt 3 — Soạn đề & Nhập Word: chuyển qua lại Soạn đề và Xem trước', () => {
  const ex = read('public/js/exam.js');
  assert.ok(ex.includes("seg([['edit', 'Soạn đề'], ['preview', 'Xem trước']]"));
  assert.ok(ex.includes('edMode: b => setEdMode(b.dataset.k)'));
  assert.ok(ex.includes('Q.map(keyed)'));
});

test('Đợt 3 — Tự luận: bảng máy tính + thẻ điện thoại', () => {
  const st = read('public/js/student.js');
  const idx = st.indexOf('export async function essays(m)');
  const snippet = st.slice(idx, idx + 2000);
  assert.ok(snippet.includes('desk-tbl') && snippet.includes('mob-cards'));
});
