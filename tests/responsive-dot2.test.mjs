// Kiểm thử Đợt 2: Lớp học, Kỳ thi, Chấm bài, Kết quả, Người dùng (bảng máy tính / thẻ điện thoại / phân trang 50 / vuốt chấm).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('Đợt 2 — Lớp học, Kỳ thi, Người dùng: có cả bảng máy tính (.desk-tbl) và thẻ điện thoại (.mob-cards)', () => {
  const tc = read('public/js/teacher.js');
  const ch = read('public/js/class-hub.js');
  const deskMatches = ((tc + ch).match(/desk-tbl/g) || []).length;
  const mobMatches = ((tc + ch).match(/mob-cards/g) || []).length;
  assert.ok(deskMatches >= 4, `cần >=4 bảng desk-tbl trong teacher.js/class-hub.js, hiện có ${deskMatches}`);
  assert.ok(mobMatches >= 4, `cần >=4 danh sách thẻ mob-cards trong teacher.js/class-hub.js, hiện có ${mobMatches}`);
  assert.ok(tc.includes('const U_PAGE = 50'), 'Người dùng phân trang 50 dòng');
  assert.ok(tc.includes('const PAGE = 50'), 'Kỳ thi phân trang 50 dòng');

  // Người dùng: ô tìm nằm ngay đầu trang, trước các công cụ quản trị (backupCard)
  const usersIdx = tc.indexOf('export async function users(m)');
  const putIdx = tc.indexOf("put(m, html`${head('Người dùng'", usersIdx);
  const filtersIdx = tc.indexOf('<div class="filters">', putIdx);
  const backupIdx = tc.indexOf('${backupCard(B)}', putIdx);
  assert.ok(filtersIdx > putIdx && filtersIdx < backupIdx, 'Ô tìm Người dùng phải nằm trên cùng trước công cụ quản trị');
});

test('Đợt 2 — Kết quả: bảng trên máy tính, thẻ trên điện thoại, phân trang 50 dòng', () => {
  const st = read('public/js/student.js');
  assert.ok(st.includes('desk-tbl') && st.includes('mob-cards'));
  assert.ok(st.includes('const PAGE = 50'));
});

test('Đợt 2 — Phòng chấm: điện thoại tự ẩn danh sách trái & hỗ trợ vuốt trái/phải chuyển em', () => {
  const gr = read('public/js/grade-room.js');
  assert.ok(gr.includes('leftOpen: window.innerWidth > 1100'));
  assert.ok(gr.includes('swipeBound') && gr.includes('touchstart') && gr.includes('touchend'));
});

test('Đợt 2 — CSS bộ thẻ dùng chung (.mob-cards / .desk-tbl / .pager)', () => {
  const css = read('public/style.css');
  assert.ok(css.includes('.mob-cards{display:none}'));
  assert.ok(css.includes('.desk-tbl{display:none}') && css.includes('.mob-cards{display:block}'));
  assert.ok(css.includes('.pager{display:flex'));
});
