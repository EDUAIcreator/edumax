// Kiểm thử Đợt 1: Khung chung, menu, Hôm nay, Làm bài thi và các lỗi 30/12 (Mục 5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('PWA: có manifest.json hợp lệ và thẻ meta/link trong index.html', () => {
  assert.ok(existsSync(new URL('../public/manifest.json', import.meta.url)));
  const mf = JSON.parse(read('public/manifest.json'));
  assert.equal(mf.theme_color, '#1D4E89');
  assert.equal(mf.display, 'standalone');
  assert.ok(mf.icons?.length >= 2);
  const idx = read('public/index.html');
  assert.ok(idx.includes('rel="manifest" href="/manifest.json"'));
  assert.ok(idx.includes('viewport-fit=cover'));
  assert.ok(idx.includes('name="theme-color" content="#1D4E89"'));
});

test('Menu: máy tính thu gọn được; điện thoại đủ 5 mục chuẩn HS & GV', () => {
  const app = read('public/js/app.js');
  assert.ok(app.includes('edumax-side-mini'), 'lưu trạng thái thu gọn menu trái');
  assert.ok(app.includes('data-g="sideToggle"'), 'có nút thu gọn menu trái');
  const mob = read('public/js/mobile.js');
  // Học sinh: Hôm nay, Bài, Luyện, Lịch thi, (+ Thêm = 5 mục)
  assert.ok(mob.includes("h: '/ky-thi', icon: 'cal', label: 'Bài'"));
  assert.ok(mob.includes("h: '/luyen-de', icon: 'bank', label: 'Luyện'"));
  assert.ok(mob.includes("h: '/thi', icon: 'flag', label: 'Lịch thi'"));
  // Giáo viên: Hôm nay, Lớp, nút Tạo (+), Chấm, (+ Thêm = 5 mục)
  assert.ok(mob.includes("{ plus: true }"));
  assert.ok(mob.includes("h: '/cho-cham', icon: 'check', label: 'Chấm'"));
});

test('Mục 5 (30/12): sửa tiêu đề dọc/bóp dòng, nút Giao bài, nút Danh sách phòng chấm, ô xám trang kết quả, lịch đều cột, QR hình', () => {
  const css = read('public/style.css');
  // Không cuộn ngang cả trang
  assert.ok(css.includes('overflow-x:clip'));
  // Tiêu đề không bị bóp 4-5 dòng trên máy tính & không xếp dọc từng chữ trên điện thoại
  assert.ok(css.includes('.hd>.grow{flex:1 1 320px;min-width:min(260px,100%)}'));
  assert.ok(css.includes('@media(max-width:639px)') && css.includes('.hd{flex-direction:column;align-items:stretch'));
  // Nút Giao bài trên trang lớp nâng trên thanh dưới 64px + safe-area
  assert.ok(css.includes('bottom:calc(64px + env(safe-area-inset-bottom,0px))'));
  // Nút Danh sách trong phòng chấm không còn position:fixed đè chữ
  assert.ok(!css.includes('.gr-openleft{position:fixed;left:10px;bottom:76px'));
  const gr = read('public/js/grade-room.js');
  assert.ok(gr.includes('class="btn min gr-openleft"'), 'nút Danh sách nằm trong thanh đầu phòng chấm');
  // Trang kết quả: không đặt <details class="card"> bên trong <div class="stats">
  const ex = read('public/js/exam.js');
  const statsIdx = ex.indexOf('<div class="stats">');
  const detIdx = ex.indexOf('exam.sessions_title', statsIdx);
  const statsCloseIdx = ex.indexOf('</div>', ex.indexOf('exam.branch_label', statsIdx));
  assert.ok(detIdx > statsCloseIdx, '<details> phiên làm bài phải nằm ngoài .stats để không tạo ô xám trống');
  // Lịch 7 cột đều nhau
  assert.ok(css.includes('.thi-cal-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}'));
  // Mã QR lớp dùng raw(qrSvg(...))
  const lh = read('public/js/lop-hoc.js');
  assert.ok(lh.includes('raw(qrSvg(joinUrl(c.code), 220))'));
});

test('Hôm nay & Làm bài thi điện thoại: bài được giao ở đầu trang; mỗi lần 1 câu + nút Trước/Sau ghim đáy + hộp thoại nút Lưu dính đáy', () => {
  const daily = read('public/js/daily.js');
  const posAssigned = daily.indexOf('${renderAssignedVibrant(d.assigned)}');
  const posCheck = daily.indexOf('${checkCard(d.checklist)}');
  assert.ok(posAssigned > 0 && posAssigned < posCheck, 'Bài được giao phải hiện trước checklist ở đầu trang Hôm nay');

  const ex = read('public/js/exam.js');
  assert.ok(ex.includes('class="take mob-one'), 'màn hình làm bài hỗ trợ 1 câu/lần trên điện thoại');
  const css = read('public/style.css');
  assert.ok(css.includes('.take.mob-one .qc:not(.cur)'));
  assert.ok(css.includes('.take.mob-one .qnav{position:fixed'));
  assert.ok(css.includes('dialog footer{position:sticky;bottom:0'));
});
