/* Song ngữ VI/EN — khung dùng chung (phần a).
 * - Hai từ điển public/i18n/vi.js và en.js; chỉ tải ngôn ngữ đang dùng (từ
 *   điển tiếng Việt chỉ tải thêm khi cần làm dự phòng cho khóa thiếu).
 * - Ba hàm, ba ngữ cảnh (KHÔNG lẫn): t() CHỈ trong template html`` — trả
 *   Raw, KHÔNG escape biến (nội dung người dùng phải esc() trước, hoặc
 *   rawHtml() cho HTML đã làm sạch); tStr() trả chuỗi thường, biến thô
 *   (toast/textContent/setAttribute/document.title); tHtml() trả chuỗi
 *   thường, biến ĐÃ escape (template thường rồi gán innerHTML). Đưa biến
 *   thô vào t() là lỗ hổng XSS. Thiếu bản dịch EN thì hiện tiếng Việt,
 *   KHÔNG BAO GIỜ hiện tên khóa. Số ít/số nhiều tiếng Anh: khóa _one/_other
 *   + {count}.
 * - Ngôn ngữ mặc định tiếng Việt; không tự đổi theo ngôn ngữ trình duyệt.
 *   Chưa đăng nhập lưu trên máy (localStorage 'edumax-lang'); đã đăng nhập
 *   lưu theo tài khoản (cột users.lang, API setLang) để máy khác cũng đúng.
 * - Đổi ngôn ngữ không tải lại trang: chỉ vẽ lại trang hiện tại, giữ nguyên
 *   nội dung đang nhập và vị trí cuộn (xem preserveFormState). Đang làm bài
 *   thi vẫn đổi được: không reload, không gửi logEvent, đồng hồ dùng giờ máy
 *   chủ nên không ảnh hưởng. */
const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/* rawHtml(): đánh dấu một đoạn HTML mà chính code đã làm sạch (ví dụ bôi đậm
 * tên đăng nhập đã escape) để t() chèn nguyên, không escape lại. KHÔNG bao
 * giờ truyền dữ liệu thô của người dùng qua rawHtml(). Không import core.js
 * để file này chạy được cả trong test Node (core.js cần document). */
export const rawHtml = s => ({ __edumax_raw: true, s: String(s) });
export const LANGS = ['vi', 'en'];
/* Tạm ẩn nút VI|EN (giai đoạn A, 27/12): giao diện ép tiếng Việt cho mọi
 * người cho đến khi dịch xong 100%. Bật lại chỉ bằng cách lật cờ này
 * thành true — không xóa component, không xóa setLang/initLang. Lựa chọn
 * EN đã lưu (users.lang, localStorage 'edumax-lang') KHÔNG bị xóa hay
 * ghi đè; khi bật lại cờ, lựa chọn đó áp dụng trở lại. */
export const I18N_UI_ENABLED = false;
let lang = 'vi', dict = null, dictVi = null, loading = null, inited = false;

export const getLang = () => lang;
export function storedLang() {
  try { const l = localStorage.getItem('edumax-lang'); if (LANGS.includes(l)) return l; } catch { }
  return 'vi';
}
async function loadDict(l) {
  if (l === 'vi' && dictVi) return dictVi;
  /* Đường dẫn tương đối theo import.meta.url: chạy được cả trình duyệt
   * (/i18n/vi.js) lẫn test Node (file://.../public/i18n/vi.js). Không thêm
   * ?v=… vì file tĩnh đã có Cache-Control: no-cache; thêm query sẽ tạo
   * module khác và test không chạm được vào đúng từ điển đang dùng. */
  const m = await import(new URL(`../i18n/${l}.js`, import.meta.url));
  const d = m.default || {};
  if (l === 'vi') dictVi = d;
  return d;
}
/** Lối thoát chỉ cho test tự động: ?lang=en trên URL (query hoặc sau '#')
 *  bỏ qua ép tiếng Việt. Không quảng bá trong giao diện, không ghi vào
 *  tài liệu người dùng. */
export function langQueryOverride() {
  try {
    if (typeof location === 'undefined') return null;
    const q = new URLSearchParams(location.search || '');
    let l = q.get('lang');
    if (!l && typeof location.hash === 'string' && location.hash.includes('?'))
      l = new URLSearchParams(location.hash.split('?')[1]).get('lang');
    return l === 'en' ? 'en' : null;
  } catch { return null; }
}
/** Đặt ngôn ngữ hiện tại + tải từ điển (chỉ tải ngôn ngữ đang dùng).
 *  opts.persist === false: đổi giao diện mà KHÔNG ghi localStorage
 *  (dùng khi ép tiếng Việt tạm thời — lựa chọn đã lưu phải còn nguyên). */
export async function setLang(l, opts = {}) {
  if (!LANGS.includes(l)) l = 'vi';
  if (dict && lang === l) { if (typeof document !== 'undefined') document.documentElement.lang = l; return; }
  if (loading) await loading.catch(() => {});
  loading = loadDict(l);
  dict = await loading; loading = null; lang = l;
  if (typeof document !== 'undefined') document.documentElement.lang = l;
  if (opts.persist !== false) { try { localStorage.setItem('edumax-lang', l); } catch { } }
}
/** Khởi tạo ngôn ngữ lúc mở trang: tài khoản (nếu đã đăng nhập) thắng
 *  lựa chọn lưu trên máy; chưa đăng nhập thì dùng lựa chọn trên máy.
 *  Chỉ chạy một lần mỗi lần mở trang — đổi ngôn ngữ sau đó đi qua setLang
 *  (kẻo go() chạy lại hoàn tác lựa chọn của người dùng).
 *  Giai đoạn A (cờ I18N_UI_ENABLED=false): ép tiếng Việt, bỏ qua
 *  users.lang đã lưu và lựa chọn trên máy — nhưng KHÔNG ghi đè chúng
 *  (persist: false) để khi bật lại cờ, lựa chọn EN đã lưu áp dụng trở
 *  lại. Ngoại lệ duy nhất: ?lang=en cho test tự động. */
export async function initLang(accountLang) {
  if (inited) return lang;
  inited = true;
  const q = langQueryOverride();
  if (q) { await setLang(q); return q; }
  if (!I18N_UI_ENABLED) { await setLang('vi', { persist: false }); return 'vi'; }
  const l = LANGS.includes(accountLang) ? accountLang : storedLang();
  await setLang(l);
  return l;
}
/** Dịch một khóa thành CHUỖI THƯỜNG, biến KHÔNG escape (dùng cho toast,
 *  textContent, setAttribute, document.title, gán thuộc tính DOM... — những
 *  nơi nhận văn bản thô, không phải HTML). Thiếu ở ngôn ngữ hiện tại → tiếng
 *  Việt; thiếu cả hai → chuỗi rỗng (không bao giờ hiện tên khóa). */
export function tStr(key, vars = {}) {
  let s;
  const count = vars.count;
  const pick = d => {
    if (!d) return undefined;
    if (count !== undefined) {
      const k1 = count === 1 ? key + '_one' : key + '_other';
      if (d[k1] !== undefined) return d[k1];
    }
    return d[key];
  };
  s = pick(dict) ?? pick(dictVi);
  if (s === undefined) {
    // Tải dự phòng tiếng Việt khi khóa thiếu (chỉ một lần, có cache).
    if (!dictVi && !loading) loadDict('vi').then(d => { dictVi = d; }).catch(() => {});
    console.error('[i18n] missing key:', key);
    return '';
  }
  return String(s).replace(/\{(\w+)\}/g, (m, k) => {
    const v = vars[k];
    if (v === undefined) return m;
    if (v && v.__edumax_raw === true) return v.s;
    return String(v);
  });
}
/** Dịch một khóa thành CHUỖI THƯỜNG, biến ĐÃ escape (dùng khi tự xây HTML
 *  bằng template literal thường — vd phiếu in slips.mjs — rồi gán innerHTML).
 *  Khác tStr(): tStr() để biến thô vì toast/textContent không giải entity. */
export function tHtml(key, vars = {}) {
  let s;
  const count = vars.count;
  const pick = d => {
    if (!d) return undefined;
    if (count !== undefined) {
      const k1 = count === 1 ? key + '_one' : key + '_other';
      if (d[k1] !== undefined) return d[k1];
    }
    return d[key];
  };
  s = pick(dict) ?? pick(dictVi);
  if (s === undefined) {
    if (!dictVi && !loading) loadDict('vi').then(d => { dictVi = d; }).catch(() => {});
    console.error('[i18n] missing key:', key);
    return '';
  }
  return String(s).replace(/\{(\w+)\}/g, (m, k) => {
    const v = vars[k];
    if (v === undefined) return m;
    if (v && v.__edumax_raw === true) return v.s;
    return escHtml(v);
  });
}
/** Dịch một khóa để chèn vào template html`` (trả Raw — không bị escape lần
 *  hai; biến đã được làm sạch một lần trong tStr). */
export function t(key, vars = {}) { return rawHtml(tStr(key, vars)); }
/** Câu lỗi cho người dùng từ lỗi API: có mã lỗi thì dịch theo mã (tiếng
 *  Việt giữ nguyên câu cụ thể máy chủ gửi), không mã thì dùng câu gốc. */
export function errText(e) {
  if (!e) return tStr('common.error');
  if (e.errCode) {
    if (lang === 'vi') return e.message || tStr('common.error');
    const s = tStr('err.' + e.errCode, e.vars || {});
    return s || e.message || tStr('common.error');
  }
  return e.message || tStr('common.error');
}

/* ---------- Ngày, giờ, số: luôn giờ Việt Nam ---------- */
const TZ = 'Asia/Ho_Chi_Minh';
const locale = () => (lang === 'en' ? 'en-GB' : 'vi-VN');
export const fmtDate = ts => ts ? new Date(ts).toLocaleDateString(locale(), { timeZone: TZ, day: '2-digit', month: lang === 'en' ? 'short' : '2-digit', year: 'numeric' }) : '';
export const fmtTime = ts => ts ? new Date(ts).toLocaleTimeString(locale(), { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }) : '';
/** Điểm: VI "8,5 điểm", EN "8.5 points" (1 → "1 point"). Đơn vị qua từ điển
 *  (common.points_one/other) — không viết cứng "điểm" trong helper. */
export const fmtScore = n => {
  if (n === null || n === undefined) return '—';
  const num = Number(n).toLocaleString(locale(), { maximumFractionDigits: 2 });
  return `${num} ${tStr('common.points', { count: Number(n) })}`;
};
/** Số thập phân theo ngôn ngữ hiện tại (8,5 / 8.5). */
export const fmtNum = (n, d = 2) => n === null || n === undefined ? '—' : Number(n).toLocaleString(locale(), { maximumFractionDigits: d });
/** Ô nhập điểm nhận cả 8,5 và 8.5 (dữ liệu lưu trên máy chủ không đổi). */
export function parseScore(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const s = String(v).trim().replace(/\s/g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Giữ nội dung đang nhập + vị trí cuộn khi vẽ lại trang (đổi ngôn ngữ).
 *  Trả về hàm khôi phục: gọi sau khi vẽ lại xong. */
export function preserveFormState(root = document) {
  const vals = new Map();
  root.querySelectorAll('input, textarea, select').forEach(el => {
    if (!el.name && !el.id) return;
    const k = el.name || el.id;
    vals.set(k, el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value);
  });
  const x = scrollX, y = scrollY, active = document.activeElement?.name || document.activeElement?.id || null;
  return () => {
    root.querySelectorAll('input, textarea, select').forEach(el => {
      const k = el.name || el.id;
      if (!vals.has(k)) return;
      if (el.type === 'checkbox' || el.type === 'radio') el.checked = vals.get(k); else el.value = vals.get(k);
    });
    scrollTo(x, y);
    if (active) { const el = root.querySelector(`[name="${active}"], #${active}`); el?.focus?.({ preventScroll: true }); }
  };
}
