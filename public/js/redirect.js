// Đợt 1 mục 4 — đích quay lại sau đăng nhập ("em-next") + chống open-redirect.
// Chỉ nhận đường hash NỘI BỘ '#/...' (không phải trang đăng nhập/đăng ký hay
// trang gốc '/'); mọi URL ngoài, đường tuyệt đối, '//', backslash hay
// 'javascript:' đều bị loại. Kiểm tra ngữ nghĩa (có phải route thật không)
// do app.js làm lúc lưu (knownRoute) và lúc mở lại (go() phân giải lại);
// ở đây chỉ kiểm tra cú pháp để một giá trị cũ/lạ trong sessionStorage
// cũng không bao giờ đẩy trình duyệt ra ngoài EduMax.
// Dữ liệu thuần + hàm thuần, không DOM ngoài sessionStorage — import được
// cả ở trình duyệt (app.js, core.js) lẫn node:test.
const NEXT_KEY = 'em-next';
export function isSafeNext(h) {
  if (typeof h !== 'string') return false;
  if (!h.startsWith('#/') || h === '#/') return false;
  if (h.startsWith('#/dang-nhap') || h.startsWith('#/dang-ky')) return false;
  const rest = h.slice(2);
  if (rest.startsWith('/') || rest.includes('://') || rest.includes('\\')) return false;
  if (/[\s<>"'`]/.test(h)) return false;
  return true;
}
/** Lưu đích để đăng nhập xong quay lại đúng link (kể cả link vào thi).
 *  Không ghi đè đích đã lưu; không lưu đích không an toàn. */
export function saveNext(hash) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (sessionStorage.getItem(NEXT_KEY)) return;
    if (!isSafeNext(hash)) return;
    sessionStorage.setItem(NEXT_KEY, hash);
  } catch { /* không lưu được thì đăng nhập xong về Hôm nay */ }
}
/** Lấy đích đã lưu rồi xóa (chỉ lấy một lần). Trả null khi không có hoặc
 *  giá trị không an toàn. */
export function takeNext() {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const h = sessionStorage.getItem(NEXT_KEY);
    sessionStorage.removeItem(NEXT_KEY);
    return isSafeNext(h) ? h : null;
  } catch { return null; }
}
/** Xóa đích đã lưu (đăng xuất). */
export function clearNext() { try { sessionStorage?.removeItem(NEXT_KEY); } catch { /* bỏ qua */ } }
