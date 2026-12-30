// Bảng đường dẫn duy nhất của EduMax — giai đoạn A, RÀ SOÁT 10:19 ngày 27/12.
// Bảng này là nguồn cho: kiểm tra tính toàn vẹn route (tests/routes.test.mjs,
// tests/nav-active.test.mjs, tests/anh-cho-duyet.test.mjs), url()/goTo() mà
// app.js (logo, trang đăng nhập, Tìm nhanh) và streak-ui.js (chip chuỗi)
// đang dùng, và tài liệu docs/bang-duong-dan.md.
// KHÔNG phải nguồn cho chuyển hướng nữa (đợt 1 mục 4, 28/12): lưu đích sau
// đăng nhập do public/js/redirect.js (saveNext/takeNext/clearNext) giữ,
// alias /tong-quan, /trang-chu, /home, /de-hom-nay, /xep-hang do app.js
// (ALIASES) + server/index.mjs (serverTarget cục bộ, HASH_ALIAS) giữ.
// /xep-hang KHÔNG còn là route: đợt 1 đã gộp Xếp hạng vào Bảng vàng, tab
// Chăm học (#/bang-vang?tab=cham-hoc); bảng này không có route 'rank' nữa.
// Dữ liệu thuần + hàm thuần: không DOM, không import i18n — import được cả
// ở trình duyệt, máy chủ Node (server/index.mjs) lẫn node:test.
//   - label: KHÓA dịch (nav.* / app.* / mobile.* / auth.*), dịch lúc vẽ
//     bằng t()/tStr(); chuỗi là khóa hoặc bản đồ theo vai trò {s,t,a}.
//   - roles: ai được XEM trang ('s' học sinh, 't' giáo viên, 'a' quản trị).
//   - nav/bottom/more/create: mục hiện ở từng mặt (theo vai trò); thứ tự
//     trong bảng = thứ tự hiển thị. Trang không ở mặt nào vẫn có trong
//     bảng (để kiểm tra + chuyển hướng) nhưng không hiện trong menu.
//   - matchAlso: tiền tố phụ để tô mục đang mở (vd /thu-vien sáng ở /de/...).
//     matchAlso ở bottom chỉ áp cho thanh dưới (vd Bài tập sáng ở /vao-thi).
//   - aliases: địa chỉ cũ (sau #) tự chuyển về trang này.
//   - bare: phòng thi — BARE ROUTE, không shell/menu (R-003): vì vậy không
//     có nút đổi ngôn ngữ trên giao diện, học sinh không tự đổi ngôn ngữ
//     giữa bài thi bằng UI. Ghi nhận ở bảng cần quyết định
//     (docs/bang-duong-dan.md); KHÔNG tự thêm nút khi chưa có quyết định.
//   - external: link tuyệt đối, không #.
//   - badge: tên huy hiệu số trên mục menu (vd 'choCham'): số lượng do
//     hàm làm mới riêng gắn vào (refreshChoChamBadge(), commit 31d5e6c),
//     ẩn khi bằng 0, hiện 99+ khi trên 99. Bảng chỉ ghi NHU CẦU huy hiệu;
//     việc gọi hàm làm mới là wiring khi gộp (xem docs/bang-duong-dan.md).
// "Trang chủ" CHỈ là trang công khai khi chưa đăng nhập (guestHome); sau
// đăng nhập trang đầu luôn là "Hôm nay" ('/hom-nay', nav.today) — quyết
// định 18:15 ngày 27/12, thay quyết định "Tổng quan" trước đó của giai
// đoạn A. Đường '/' (dashboard) vẽ cùng nội dung Hôm nay (học sinh:
// D.today, giáo viên: D.teacherToday, quản trị: T.home) nhưng KHÔNG có
// mục riêng trong menu; địa chỉ cũ /tong-quan, /trang-chu, /home là alias
// về '/'. "Đề hôm nay" đã bỏ hẳn 28/12 (không còn route /de-hom-nay);
// địa chỉ cũ đó là alias về '/hom-nay'. R-002: /hom-nay và /chuoi là
// route thật; /xep-hang đã gộp vào Bảng vàng (đợt 1, 28/12), không còn route.
const seg = p => p.split('/').filter(Boolean);
function matchPattern(pattern, path) {
  const pp = seg(pattern), ap = seg(path);
  if (ap.length > pp.length) return null;
  const params = {};
  for (let i = 0; i < pp.length; i++) {
    const p = pp[i], a = ap[i];
    if (p.startsWith(':')) {
      const opt = p.endsWith('?'), name = p.slice(1, opt ? -1 : undefined);
      if (a === undefined) { if (!opt) return null; }
      else params[name] = a;
    } else if (p !== a) return null;
  }
  if (ap.length < pp.length && !pp.slice(ap.length).every(x => x.startsWith(':') && x.endsWith('?'))) return null;
  return params;
}
function buildPath(pattern, params = {}) {
  const out = [];
  for (const p of seg(pattern)) {
    if (p.startsWith(':')) {
      const opt = p.endsWith('?'), name = p.slice(1, opt ? -1 : undefined), v = params[name];
      if (v === undefined || v === null || v === '') { if (!opt) throw new Error('[routes] thiếu tham số ' + name + ' cho ' + pattern); continue; }
      out.push(String(v));
    } else out.push(p);
  }
  return '/' + out.join('/');
}
export const ROUTES = [
  { key: 'dashboard', path: '/', label: 'nav.dashboard', icon: 'home', roles: 'sta', aliases: ['/tong-quan', '/trang-chu', '/home'] },
  { key: 'today', path: '/hom-nay', label: 'nav.today', icon: 'sun', roles: 'sta', nav: ['s', 't', 'a'], bottom: { roles: ['s', 't', 'a'], label: 'mobile.today' }, aliases: ['/de-hom-nay'], navMatchAlso: ['/'] },
  { key: 'classes', path: '/lop-hoc', label: { s: 'nav.my_classes', t: 'nav.classes', a: 'nav.classes' }, icon: 'cls', roles: 'sta', nav: ['s', 't', 'a'], bottom: { roles: ['t', 'a'], label: 'mobile.lop' }, more: { roles: ['s'], label: 'nav.my_classes', sub: 'mobile.ma_lop_va_bai_duoc_giao' }, create: { roles: ['t', 'a'], label: 'mobile.tao_lop', sub: 'mobile.tao_lop_roi_gui_ma_cho_hoc_sinh', query: { tao: '1' } } },
  { key: 'klass', path: '/lop-hoc/:id', label: { s: 'nav.my_classes', t: 'nav.classes', a: 'nav.classes' }, icon: 'cls', roles: 'sta' },
  { key: 'library', path: '/thu-vien', label: 'nav.my_exams', icon: 'folder', roles: 'ta', nav: ['t', 'a'], more: { roles: ['t', 'a'], sub: 'mobile.de_thi_va_file_word' }, navMatchAlso: ['/de', '/nhap-word'] },
  { key: 'examNew', path: '/de/moi', label: 'app.act_new_exam', icon: 'pen', roles: 'ta', create: { roles: ['t', 'a'], label: 'mobile.soan_de', sub: 'mobile.soan_de_moi_tu_dau' } },
  { key: 'examEdit', path: '/de/:id/sua', label: 'app.act_new_exam', icon: 'pen', roles: 'ta' },
  { key: 'examView', path: '/de/:id', label: 'nav.my_exams', icon: 'folder', roles: 'ta' },
  { key: 'wordImport', path: '/nhap-word/:id?', label: 'app.act_import_word', icon: 'img', roles: 'ta', create: { roles: ['t', 'a'], label: 'mobile.nhap_word', sub: 'mobile.tai_file_word_de_tach_cau_hoi' } },
  { key: 'contests', path: '/ky-thi', label: { s: 'nav.assigned', t: 'nav.exams', a: 'nav.exams' }, icon: 'cal', roles: 'sta', nav: ['s', 't', 'a'], bottom: { roles: ['s', 't', 'a'], label: { s: 'mobile.bai_tap', t: 'mobile.ky_thi', a: 'mobile.ky_thi' }, matchAlso: ['/vao-thi'] } },
  { key: 'contestNew', path: '/ky-thi/moi', label: 'app.act_assign', icon: 'cal', roles: 'ta', create: { roles: ['t', 'a'], label: 'mobile.giao_bai', sub: 'mobile.to_chuc_thi_hoac_giao_bai_tap' } },
  { key: 'contest', path: '/ky-thi/:id', label: { s: 'nav.assigned', t: 'nav.exams', a: 'nav.exams' }, icon: 'cal', roles: 'sta' },
  { key: 'enter', path: '/vao-thi/:code?', label: 'nav.enter_code', icon: 'key', roles: 'sta', nav: ['s'], more: { roles: ['s'], sub: 'mobile.nhap_ma_6_ky_tu_giao_vien_gui' } },
  { key: 'practice', path: '/luyen/:id', label: 'nav.practice', icon: 'bank', roles: 'sta' },
  { key: 'take', path: '/lam-bai/:id', label: 'nav.take', icon: 'pen', roles: 'sta', bare: true },
  { key: 'results', path: '/ket-qua', label: 'nav.results', icon: 'check', roles: 's', nav: ['s'], more: { roles: ['s'], sub: 'mobile.diem_va_loi_giai_cac_bai_da_nop' } },
  { key: 'result', path: '/ket-qua/:id', label: 'nav.results', icon: 'check', roles: 'sta' },
  { key: 'bank', path: '/luyen-de', label: { s: 'nav.practice', t: 'nav.bank', a: 'nav.bank' }, icon: 'bank', roles: 'sta', nav: ['s', 't', 'a'], bottom: { roles: ['s'], label: 'mobile.luyen_tap' }, more: { roles: ['t', 'a'], sub: 'mobile.de_chia_se_da_duyet' }, navMatchAlso: ['/luyen', '/ngan-hang'] },
  { key: 'bankExam', path: '/ngan-hang/:id', label: 'nav.bank', icon: 'bank', roles: 'ta' },
  { key: 'materials', path: '/tai-lieu', label: 'nav.materials', icon: 'book', roles: 'sta', nav: ['s', 't', 'a'], bottom: { roles: ['s'] }, more: { roles: ['t', 'a'], sub: 'mobile.tai_lieu_cho_hoc_sinh' } },
  { key: 'materialNew', path: '/tai-lieu/moi', label: 'nav.materials', icon: 'book', roles: 'ta' },
  { key: 'materialEdit', path: '/tai-lieu/:id/sua', label: 'nav.materials', icon: 'book', roles: 'ta' },
  { key: 'material', path: '/tai-lieu/:id', label: 'nav.materials', icon: 'book', roles: 'sta' },
  { key: 'mistakes', path: '/so-cau-sai', label: 'nav.mistakes', icon: 'redo', roles: 's', nav: ['s'], more: { roles: ['s'], sub: 'mobile.on_lai_cau_da_lam_sai' } },
  { key: 'golden', path: '/bang-vang', label: 'nav.golden', icon: 'star', roles: 'sta', nav: ['s', 't', 'a'] },
  { key: 'streak', path: '/chuoi', label: 'nav.streak', icon: 'flame', roles: 's' },
  { key: 'arena', path: '/dau-truong', label: 'nav.arena', icon: 'swords', roles: 's', nav: ['s'] },
  { key: 'essays', path: '/tu-luan', label: 'nav.essays', icon: 'pen', roles: 'sta', nav: ['s', 't', 'a'], more: { roles: ['s', 't', 'a'], sub: { s: 'mobile.bai_tu_luan_can_nop', t: 'mobile.bai_tu_luan_cua_lop', a: 'mobile.bai_tu_luan_cua_lop' } } },
  /* Chờ chấm (commit 31d5e6c): handler CC.choCham + huy hiệu .nav-count là
     wiring của điều phối viên khi gộp — nhánh này chỉ có bảng + mục menu,
     chưa có handler (bấm vào trong nhánh này sẽ thấy "Không tìm thấy
     trang" cho tới khi gộp). Query: ?class=<id> lọc theo lớp,
     ?from=cho-cham luồng chấm tiếp theo, ?left=1 cuộn tới mục học sinh
     đã rời lớp. */
  { key: 'pendingGrading', path: '/cho-cham', label: 'nav.pending_grading', icon: 'check', roles: 'ta', nav: ['t', 'a'], badge: 'choCham' },
  { key: 'gradeRoom', path: '/cho-cham/cham/:kind/:ref', label: 'nav.pending_grading', icon: 'check', roles: 'ta', bare: true },
  { key: 'essayNew', path: '/tu-luan/moi', label: 'nav.essays', icon: 'pen', roles: 'ta' },
  { key: 'essayEdit', path: '/tu-luan/:id/sua', label: 'nav.essays', icon: 'pen', roles: 'ta' },
  { key: 'essay', path: '/tu-luan/:id', label: 'nav.essays', icon: 'pen', roles: 'sta' },
  { key: 'subjects', path: '/mon-hoc', label: 'nav.subjects', icon: 'tag', roles: 'ta', nav: ['t', 'a'], more: { roles: ['t', 'a'], sub: 'mobile.mon_cay_kien_thuc_bang_tieu_chi' }, navSection: { label: 'nav.manage', roles: 'ta' } },
  { key: 'trash', path: '/thung-rac', label: 'nav.trash', icon: 'trash', roles: 'ta', nav: ['t', 'a'], more: { roles: ['t', 'a'], sub: 'mobile.khoi_phuc_muc_da_xoa' } },
  { key: 'feedback', path: '/gop-y', label: 'nav.feedback', icon: 'chat', roles: 'sta', nav: ['s', 't', 'a'], more: { roles: ['s', 't', 'a'], sub: 'mobile.gui_gop_y_cho_edumax' } },
  { key: 'users', path: '/nguoi-dung', label: 'nav.users', icon: 'users', roles: 'a', nav: ['a'], more: { roles: ['a'], sub: 'mobile.tai_khoan_giao_vien_hoc_sinh' } },
  { key: 'review', path: '/duyet-de', label: 'nav.review', icon: 'check', roles: 'a', nav: ['a'], more: { roles: ['a'], sub: 'mobile.de_chia_se_cho_duyet' } },
  /* Ảnh chờ duyệt (R-017): handler T.avatarPending (teacher.js:459) đã có
     từ phần avatar, link ở trang Người dùng (#/anh-cho-duyet) trước đây
     rơi vào "Không tìm thấy trang" vì thiếu route. Không có mục menu
     riêng — vào từ link ở trang Người dùng (quản trị) hoặc đường dẫn
     trực tiếp (giáo viên); học sinh không có quyền xem (roles 'ta'). */
  { key: 'avatarPending', path: '/anh-cho-duyet', label: 'teacher.anh_cho_duyet_2', icon: 'users', roles: 'ta', nav: ['t', 'a'] },
  { key: 'examSet', path: '/bo-de/:id', label: 'nav.my_exams', icon: 'folder', roles: 'sta' },
  { key: 'streakPreview', path: '/xem-thu-chuoi', label: 'nav.streak', icon: 'flame', roles: 'a' },
  { key: 'schedule', path: '/lich-thi/:code?', label: 'nav.schedule', icon: 'cal', roles: 'sta' },
  { key: 'rubrics', path: '/tieu-chi', label: 'nav.rubrics', icon: 'tag', roles: 'ta' },
  { key: 'rubricsGrade', path: '/cham/:id/:id2', label: 'nav.rubrics', icon: 'tag', roles: 'ta' },
  { key: 'rubricsEssayGrade', path: '/tu-luan/:id/cham/:id2', label: 'nav.essays', icon: 'pen', roles: 'ta' },
  { key: 'reviews', path: '/danh-gia', label: 'nav.peer', icon: 'chat', roles: 's' },
  { key: 'portfolio', path: '/ho-so', label: 'nav.portfolio', icon: 'user', roles: 's' },
  { key: 'portfolioOf', path: '/ho-so/:id', label: 'nav.portfolio', icon: 'user', roles: 'ta' },
  { key: 'resub', path: '/nop-lai/:id', label: 'nav.results', icon: 'check', roles: 's' },
  { key: 'resubCompare', path: '/nop-lai-xem/:id', label: 'nav.results', icon: 'check', roles: 'ta' },
  { key: 'login', path: '/dang-nhap', label: 'auth.login.title', icon: 'user', roles: '' },
  { key: 'register', path: '/dang-ky', label: 'auth.register.title', icon: 'user', roles: '' },
  { key: 'code', path: '/code/', label: 'nav.code', icon: null, roles: 'sta', external: true },
];
const byKey = new Map(ROUTES.map(r => [r.key, r]));
export const routeByKey = k => byKey.get(k) || null;
/* Thứ tự hiển thị theo vai trò (giữ đúng thứ tự menu đang live; một mảng
 * duy nhất không xếp được cả hai vai trò vì thứ tự khác nhau). Mục mới
 * (arena) đặt ở vị trí menu đang live; 'rank' đã bỏ (gộp vào Bảng vàng). */
export const ORDER = {
  nav: {
    s: ['today', 'classes', 'contests', 'enter', 'bank', 'arena', 'golden', 'mistakes', 'essays', 'materials', 'results', 'feedback'],
    t: ['today', 'classes', 'library', 'contests', 'essays', 'pendingGrading', 'materials', 'bank', 'golden', 'feedback', 'subjects', 'trash', 'avatarPending'],
    a: ['today', 'classes', 'library', 'contests', 'essays', 'pendingGrading', 'materials', 'bank', 'golden', 'feedback', 'subjects', 'trash', 'avatarPending', 'users', 'review'],
  },
  more: {
    s: ['classes', 'enter', 'mistakes', 'essays', 'results', 'feedback'],
    t: ['library', 'essays', 'materials', 'bank', 'feedback', 'subjects', 'trash'],
    a: ['library', 'essays', 'materials', 'bank', 'feedback', 'subjects', 'trash', 'users', 'review'],
  },
  create: {
    t: ['contestNew', 'examNew', 'wordImport', 'classes'],
    a: ['contestNew', 'examNew', 'wordImport', 'classes'],
  },
};
const sortBy = (list, order) => [...list].sort((x, y) => (order.indexOf(x.key) + 1 || 99) - (order.indexOf(y.key) + 1 || 99));
/** Khóa nhãn theo vai trò: label là chuỗi (mọi vai trò) hoặc {s,t,a}. */
export const labelFor = (route, role) => typeof route.label === 'string' ? route.label : (route.label[role] || route.label.t || route.label.s);
export const pickByRole = (v, role) => typeof v === 'string' ? v : (v?.[role] || v?.t || v?.s);
/** Tìm route cho một đường dẫn (đã bỏ '#', bỏ '?query'). Trả {route, params}
 *  hoặc {route, params, alias: '/hom-nay'} khi khớp địa chỉ cũ. */
export function findRoute(path) {
  const p = '/' + String(path || '/').replace(/^\/+/, '').split('?')[0];
  for (const r of ROUTES) { const m = matchPattern(r.path, p); if (m) return { route: r, params: m }; }
  for (const r of ROUTES) for (const a of r.aliases || []) if (a === p) return { route: r, params: {}, alias: a };
  return null;
}
/** Tách hash thành {path, query, route, params, alias}. */
export function resolveHash(hash) {
  const h = String(hash || '').replace(/^#/, '') || '/';
  const [path, qs] = h.split('?');
  const found = findRoute(path);
  return { path, query: new URLSearchParams(qs || ''), route: found?.route || null, params: found?.params || {}, alias: found?.alias || null };
}
/** Dựng địa chỉ từ bảng: url('klass', {id}) -> '#/lop-hoc/abc';
 *  url('classes', {}, {tao:'1'}) -> '#/lop-hoc?tao=1'; external -> '/code/'. */
export function url(key, params = {}, query = {}) {
  const r = byKey.get(key);
  if (!r) throw new Error('[routes] không có route ' + key);
  if (r.external) return r.path;
  const q = new URLSearchParams(query);
  const qs = [...q.entries()].map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  return '#' + buildPath(r.path, params) + (qs ? '?' + qs : '');
}
/** Tham số vị trí cho handler (m, args, qs): các hàm vẽ trang cũ nhận mảng
 *  capture theo thứ tự trong path, vd '/lop-hoc/:id' -> [id],
 *  '/nhap-word/:id?' không id -> [undefined] (như regex cũ). */
export function positionalArgs(route, params = {}) {
  return route.path.split('/').filter(s => s.startsWith(':')).map(s => params[s.slice(1).replace(/\?$/, '')]);
}
/** Chuyển trang bằng bảng (trình duyệt). */
export function goTo(key, params = {}, query = {}) {
  if (typeof location === 'undefined') return;
  const u = url(key, params, query);
  if (u.startsWith('#')) location.hash = u; else location.href = u;
}
export const canView = (route, role) => !!route && (route.roles || '').includes(role);
export const navRoutes = role => sortBy(ROUTES.filter(r => (r.nav || []).includes(role)), ORDER.nav[role] || []);
export const bottomRoutes = role => ROUTES.filter(r => (r.bottom?.roles || []).includes(role));
export const moreRoutes = role => sortBy(ROUTES.filter(r => (r.more?.roles || []).includes(role)), ORDER.more[role] || []);
export const createRoutes = role => sortBy(ROUTES.filter(r => (r.create?.roles || []).includes(role)), ORDER.create[role] || []);
/** Mục có đang mở không: khớp đúng đường, đường con, hoặc tiền tố phụ.
 *  surface 'nav' dùng navMatchAlso, 'bottom' dùng bottom.matchAlso;
 *  '/code/' (không hash) không bao giờ sáng. */
export function isActive(route, path, surface = 'nav') {
  if (!route || route.external) return false;
  const p = String(path || '/').split('?')[0];
  if (route.path === '/') return p === '/';
  if (matchPattern(route.path, p)) return true;
  if (p === route.path || p.startsWith(route.path + '/')) return true;
  const extra = surface === 'bottom' ? (route.bottom?.matchAlso || []) : (route.navMatchAlso || []);
  // Tiền tố '/' chỉ khớp đúng '/' (trước đây p.startsWith('/') đúng với
  // mọi trang nên 'Hôm nay' sáng kèm mọi mục — nav-active 28/12).
  return extra.some(x => x === '/' ? p === '/' : (p === x || p.startsWith(x + '/')));
}
