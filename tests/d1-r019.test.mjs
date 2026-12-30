// R-019 (mức 2): 466 nút/liên kết dưới 44px trên điện thoại (đếm bằng
// công cụ B, 128 lượt trang). Sửa hệ thống ở tầng CSS trong mobile.css
// (≤900px), không sửa từng nút. Test tĩnh: các luật tối thiểu 44px phải
// có mặt, đúng phạm vi #main/dialog (không chạm .login đóng băng, không
// chạm máy tính), và .btn trên máy tính vẫn min-height 40px.
// Đếm lại bằng trình duyệt thật: /tmp/d1-count.mjs + npm run audit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const mobile = readFileSync(new URL('../public/mobile.css', import.meta.url), 'utf-8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf-8');
// Bỏ chú thích trước khi quét luật — tránh match nhầm chữ ".login"/".lnk" trong chú thích.
const mobileCss = mobile.replace(/\/\*[\s\S]*?\*\//g, '');

// mobile.css là MỘT media query duy nhất ≤900px — mọi luật trong file đều
// chỉ áp dụng trên điện thoại, máy tính không đổi.
test('R-019: mobile.css nằm trọn trong @media (max-width: 900px)', () => {
  assert.ok(mobile.startsWith('/* Khung điện thoại EduMax — CHỈ dưới 900px.'), 'mobile.css phải bắt đầu bằng chú thích phạm vi ≤900px');
  assert.ok(mobile.trimStart().startsWith('/*') && mobile.includes('@media (max-width: 900px) {'), 'mobile.css phải là một media query ≤900px duy nhất');
  assert.equal((mobile.match(/@media/g) || []).length, 1, 'mobile.css chỉ được có 1 @media (≤900px)');
});

test('R-019: nút chuẩn + nút nhỏ + lọc/phím trong #main và hộp thoại đều ≥44px', () => {
  const m = mobile.match(/#main \.btn, dialog \.btn, #main \.seg button, #main \.tfb button,\s*\n\s*#main \.lg-chip, #main \.kb, #main \.stk-pick-opt, dialog \.qjump \{ min-height: 44px; \}/);
  assert.ok(m, 'thiếu luật min-height:44px cho #main .btn, dialog .btn, .seg button, .tfb button, .lg-chip, .kb, .stk-pick-opt, dialog .qjump trong mobile.css');
  // .btn chuẩn 42.8px (thiếu 1.2px), .btn.min 33px, .seg/.tfb ~34px,
  // .lg-chip ~34px, .kb 36.8px, .stk-pick-opt 42.8px — tất cả về 44px.
  assert.ok(/#main \.eo \.k \{ width: 44px; height: 44px; \}/.test(mobile), 'thiếu #main .eo .k 44x44 (phím đáp án A/B/C 36px)');
  assert.ok(/#main \.ic \{ width: 44px; height: 44px; \}/.test(mobile), 'thiếu #main .ic 44x44 (nút icon ✕/xóa 36px trong trang)');
});

test('R-019: luật 44px không chạm trang đăng nhập và không đổi máy tính', () => {
  // Không có luật 44px nào áp cho .login (trang đăng nhập đóng băng;
  // nút Đăng nhập vốn đã 50px, nút Đăng ký 42.8px phải giữ nguyên).
  assert.ok(!/\.login[^{]*\{[^}]*44px/.test(mobileCss), 'luật 44px chạm .login — vi phạm đóng băng đăng nhập');
  assert.ok(!/^\.btn\{[^}]*min-height:44px/m.test(mobileCss), 'không được đặt .btn 44px toàn cục trong mobile.css (sẽ chạm .login)');
  // Máy tính: .btn gốc vẫn min-height 40px trong style.css.
  assert.ok(css.includes('.btn{display:inline-flex;gap:8px;align-items:center;justify-content:center;min-height:40px;'),
    'style.css: .btn máy tính phải giữ min-height:40px');
  assert.ok(css.includes('.btn.min{min-height:33px;'), 'style.css: .btn.min máy tính phải giữ min-height:33px');
});

test('R-019: nhóm miễn có chủ ý — .lnk (liên kết chữ nội tuyến) không bị ép 44px', () => {
  // "Thêm phương án", "Bỏ gắn ✕" trong thẻ/tag, "Bỏ hình": ép 44px sẽ
  // vỡ thẻ/tag và hàng soạn đề. Miễn trừ này được ghi trong báo cáo D1.
  assert.ok(!mobileCss.includes('.lnk'), 'mobile.css không được có luật .lnk — nhóm này miễn trừ có chủ ý, xem báo cáo D1');
});
