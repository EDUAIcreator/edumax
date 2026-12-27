// Khung điện thoại EduMax — thanh dưới, thanh trên gọn, bảng trượt, giữ vị trí cuộn + bộ lọc.
// Chỉ kích hoạt dưới 900px; không đổi API, phân quyền hay cách tính điểm.
// Nạp qua <script type="module" src="/js/mobile.js"> (xem .preview/mobile/WIRING.md).
import { $, $$, api, html, put, raw, st, ic, PATHS } from './core.js';
import { tStr } from './i18n.js'; /* --- Sửa iPhone 27/12 (R-024): nhãn "Hôm nay" qua tStr() — t() trả Raw object, gán vào template literal thường sẽ thành "[object Object]". --- */
import { BELL, notifPageHtml, createPager } from './bell.js'; /* --- Sửa thông báo 27/12: dòng thông báo + chia trang dùng chung với bản desktop; icon chuông dùng chung với sidebar từ lần sửa iPhone (R-024). --- */

const MQ = matchMedia('(max-width: 900px)');
/* --- Sửa iPhone 27/12 (R-024): số phiên bản hiện ở cuối mục "Thêm" để Chloe
   đối chiếu bản trên điện thoại với bản mới; trùng ?v= trong index.html. --- */
const APP_VERSION = '2026.12.27-notif.1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const key = () => location.hash.slice(1) || '/';
const pathOf = (h = key()) => h.split('?')[0] || '/';
const isTake = () => pathOf().startsWith('/lam-bai/');
const sleep0 = () => new Promise(r => requestAnimationFrame(r));

/* ---------- Thanh dưới ---------- */
const NAV_S = [
  { h: PATHS.today, icon: 'home', label: 'Hôm nay', i18n: 'mobile.today', match: p => p === '/' || p === '/hom-nay' },
  { h: '/ky-thi', icon: 'cal', label: 'Bài tập', match: p => p === '/ky-thi' || p.startsWith('/ky-thi/') || p.startsWith('/vao-thi') },
  { h: '/luyen-de', icon: 'bank', label: 'Luyện tập', match: p => p === '/luyen-de' || p.startsWith('/luyen/') || p.startsWith('/ngan-hang/') },
  { h: '/tai-lieu', icon: 'book', label: 'Học liệu', match: p => p === '/tai-lieu' || p.startsWith('/tai-lieu/') },
];
const NAV_T = [
  { h: PATHS.today, icon: 'home', label: 'Hôm nay', i18n: 'mobile.today', match: p => p === '/' || p === '/hom-nay' },
  { h: '/lop-hoc', icon: 'cls', label: 'Lớp', match: p => p === '/lop-hoc' || p.startsWith('/lop-hoc/') },
  { plus: true },
  { h: '/ky-thi', icon: 'cal', label: 'Kỳ thi', match: p => p === '/ky-thi' || p.startsWith('/ky-thi/') },
];
const MORE_S = [
  ['/lop-hoc', 'cls', 'Lớp của tôi', 'Mã lớp và bài được giao'], ['/vao-thi', 'key', 'Vào thi bằng mã', 'Nhập mã 6 ký tự giáo viên gửi'],
  ['/so-cau-sai', 'redo', 'Sổ câu sai', 'Ôn lại câu đã làm sai'], ['/tu-luan', 'pen', 'Tự luận', 'Bài tự luận cần nộp'],
  ['/ket-qua', 'check', 'Kết quả', 'Điểm và lời giải các bài đã nộp'], ['/gop-y', 'chat', 'Góp ý phần mềm', 'Gửi góp ý cho EduMax'],
];
const MORE_T = [
  ['/thu-vien', 'folder', 'Đề của tôi', 'Đề thi và file Word'], ['/tu-luan', 'pen', 'Tự luận', 'Bài tự luận của lớp'],
  ['/tai-lieu', 'book', 'Học liệu', 'Tài liệu cho học sinh'], ['/luyen-de', 'bank', 'Ngân hàng đề chung', 'Đề chia sẻ đã duyệt'],
  ['/gop-y', 'chat', 'Góp ý phần mềm', 'Gửi góp ý cho EduMax'],
  ['/mon-hoc', 'tag', 'Môn học', 'Môn, cây kiến thức, bảng tiêu chí'], ['/thung-rac', 'trash', 'Thùng rác', 'Khôi phục mục đã xóa'],
];
const MORE_A = [...MORE_T, ['/nguoi-dung', 'users', 'Người dùng', 'Tài khoản giáo viên, học sinh'], ['/duyet-de', 'check', 'Duyệt đề & báo lỗi', 'Đề chia sẻ chờ duyệt']];
const CREATE = [
  ['/ky-thi/moi', 'cal', 'Giao bài', 'Tổ chức thi hoặc giao bài tập'], ['/de/moi', 'pen', 'Soạn đề', 'Soạn đề mới từ đầu'],
  ['/nhap-word', 'img', 'Nhập Word', 'Tải file Word để tách câu hỏi'], ['/lop-hoc?tao=1', 'cls', 'Tạo lớp', 'Tạo lớp rồi gửi mã cho học sinh'],
];
let builtRole = null;

function ensureNav() {
  const nav = $('.mnav');
  if (!MQ.matches || !st.me || !$('.shell')) { nav?.remove(); builtRole = null; return; }
  const role = st.me.role;
  if (nav && builtRole === role) { updateActive(); return; }
  nav?.remove();
  const items = role === 'student' ? NAV_S : NAV_T;
  const el = document.createElement('nav');
  el.className = 'mnav'; el.setAttribute('aria-label', 'Điều hướng chính trên điện thoại');
  el.innerHTML = items.map(it => it.plus
    ? `<span class="mnav-plus"><button type="button" data-m="plus" aria-label="Tạo mới: giao bài, soạn đề, nhập Word, tạo lớp">${ic('plus')}</button></span>`
    : `<a href="#${it.h}" data-mnav="${it.h}">${ic(it.icon)}<span>${it.i18n ? tStr(it.i18n) : it.label}</span></a>`).join('')
    + `<button type="button" class="mnav-it" data-m="more" aria-label="Thêm">${ic('dots')}<span>Thêm</span></button>`;
  document.body.append(el);
  builtRole = role;
  updateActive();
}
function updateActive() {
  const p = pathOf(); let any = false;
  $$('.mnav a[data-mnav]').forEach(a => {
    const it = (st.me?.role === 'student' ? NAV_S : NAV_T).find(x => x.h === a.dataset.mnav);
    const on = !!it && !it.plus && it.match(p); a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); any = any || on;
  });
  const more = $('.mnav [data-m="more"]');
  if (more) { const moreItems = st.me?.role === 'student' ? MORE_S : st.me?.role === 'admin' ? MORE_A : MORE_T; const on = !any && moreItems.some(([h]) => p === h || p.startsWith(h + '/') || (h === '/thu-vien' && /^\/(de|nhap-word)/.test(p)) || (h === '/luyen-de' && /^\/(luyen|ngan-hang)\//.test(p))); more.classList.toggle('on', on); }
  document.body.classList.toggle('m-home', p === '/');
  document.body.classList.toggle('mnav-off', isTake());
}

/* ---------- Bảng trượt ---------- */
let sheet = null;
let prevOverflow = null; /* khóa cuộn trang nền khi bảng mở (27/12). */
function openSheet({ title, body, foot, actions }) {
  closeSheet(true);
  const opener = document.activeElement;
  const back = document.createElement('div'); back.className = 'msheet-back';
  const el = document.createElement('div'); el.className = 'msheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title);
  put(el, html`<div class="grab" aria-hidden="true"></div><div class="sh-hd"><h2>${title}</h2><span class="sh-hd-act">${actions || ''}<button type="button" class="ic" data-sh-close aria-label="Đóng">${ic('x')}</button></span></div><div class="sh-bd">${body}</div>${foot ? html`<div class="sh-foot">${foot}</div>` : ''}`);
  document.body.append(back, el);
  if (prevOverflow === null) { prevOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
  const keyH = e => {
    if (e.key === 'Escape') { e.stopPropagation(); closeSheet(); }
    else if (e.key === 'Tab') {
      const f = $$('a[href],button:not([disabled]),input,select,textarea,[tabindex]', el).filter(x => x.offsetParent !== null);
      if (!f.length) return; const i = f.indexOf(document.activeElement);
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  };
  document.addEventListener('keydown', keyH, true);
  back.addEventListener('click', () => closeSheet());
  el.addEventListener('click', e => {
    if (e.target.closest('[data-sh-close]')) return closeSheet();
    if (e.target.closest('a[href^="#"],[data-g]')) closeSheet(true);
  });
  /* Vuốt xuống từ tay cầm / tiêu đề để đóng (chỉ khi bảng đang ở đầu).
     Kéo lên thì để bảng cuộn như thường. */
  let sy = null, swipeDy = 0;
  const onTouchStart = e => { sy = e.touches[0].clientY; swipeDy = 0; };
  const onTouchMove = e => {
    if (sy === null || el.scrollTop > 0) return;
    const dy = e.touches[0].clientY - sy;
    if (dy > 0) { e.preventDefault(); el.style.transition = 'none'; el.style.transform = `translateY(${dy}px)`; swipeDy = dy; }
  };
  const onTouchEnd = () => {
    if (sy === null) return;
    el.style.transition = ''; el.style.transform = ''; sy = null;
    if (swipeDy > 80) closeSheet();
    swipeDy = 0;
  };
  [$('.grab', el), $('.sh-hd', el)].forEach(h => {
    if (!h) return;
    h.addEventListener('touchstart', onTouchStart, { passive: true });
    h.addEventListener('touchmove', onTouchMove, { passive: false });
    h.addEventListener('touchend', onTouchEnd);
  });
  sheet = { back, el, opener, keyH };
  requestAnimationFrame(() => { back.classList.add('open'); el.classList.add('open'); });
  ($('.mi,button', el) || $('[data-sh-close]', el))?.focus();
}
function closeSheet(keepFocus) {
  if (!sheet) return;
  const { back, el, opener, keyH } = sheet; sheet = null;
  document.removeEventListener('keydown', keyH, true);
  if (prevOverflow !== null) { document.body.style.overflow = prevOverflow; prevOverflow = null; }
  back.classList.remove('open'); el.classList.remove('open');
  setTimeout(() => { back.remove(); el.remove(); }, 200);
  if (!keepFocus && opener?.focus) opener.focus({ preventScroll: true });
}
const sheetItems = list => html`${list.map(([h, icon, t, s, extra]) => html`<a class="mi" href="#${h}"><span class="mi-ic">${ic(icon)}</span><span class="grow"><b>${t}</b>${s ? html`<small>${s}</small>` : ''}</span>${extra || ''}</a>`)}`;

/* ---------- Thanh trên ---------- */
let topOrig = null;
function ensureTop() {
  const top = $('.top');
  if (!MQ.matches || !st.me || !top) return;
  if (topOrig === null) topOrig = top.innerHTML;
  if (top.dataset.mob) { updateTitle(); return; }
  top.dataset.mob = '1';
  put(top, html`<button type="button" class="ic mt-back" data-m="back" aria-label="Quay lại"><span style="display:inline-flex;transform:rotate(-90deg)">${ic('up')}</span></button><div class="mt-title"><b></b><small></small></div><button type="button" class="ic" data-g="find" aria-label="Tìm kiếm">${ic('find')}</button><button type="button" class="ic mbell" data-m="bell" aria-label="Thông báo"><span class="bell-ic">${raw(BELL)}</span><span class="bdg" hidden></span></button>`);
  updateTitle(); updateBadge();
}
function updateTitle() {
  const t = $('.top .mt-title'); if (!t) return;
  // Chỉ ghi khi khác — ghi cùng một chuỗi vẫn sinh mutation và lặp vô hạn với MutationObserver.
  const b = $('b', t), s = $('small', t);
  const bt = (document.title || 'EduMax').replace(/ · EduMax$/, '');
  if (b.textContent !== bt) b.textContent = bt;
  const roleLabel = st.me ? { s: 'Học sinh', t: 'Giáo viên', a: 'Quản trị viên' }[st.me.role[0]] || '' : '';
  if (s.textContent !== roleLabel) s.textContent = roleLabel;
}
async function updateBadge() {
  const b = $('.mbell .bdg'); if (!b || !st.me) return;
  try { const n = await api('notices'); b.hidden = !n.unread; b.textContent = n.unread > 99 ? '99+' : n.unread; } catch { b.hidden = true; }
}
async function openNotices() {
  let n; try { n = await api('notices'); } catch { openSheet({ title: tStr('bell.title'), body: html`<p class="mut">${tStr('bell.load_failed')}</p>` }); return; }
  const list = n.list || [];
  const pager = createPager(list);
  const first = pager.next();
  openSheet({
    title: tStr('bell.title'),
    body: list.length ? first : html`<p class="mut">${tStr('notif.empty')}</p>`,
    /* Nút "Đọc tất cả" nằm trên tiêu đề (đứng yên khi cuộn), chỉ hiện
       khi còn thông báo chưa đọc. */
    actions: list.some(x => !x.read) ? html`<button type="button" class="btn sm" data-m="notifReadAll">${tStr('notif.read_all')}</button>` : '',
  });
  const el = $('.msheet'); if (!el) return;
  el._pager = pager;
  /* Tải thêm khi cuộn tới cuối (10 dòng mỗi lần). */
  el.addEventListener('scroll', () => {
    if (pager.done) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 120) {
      const h = pager.next();
      if (h) $('.sh-bd', el)?.insertAdjacentHTML('beforeend', String(h));
    }
  });
  el.addEventListener('click', async e => {
    const row = e.target.closest('.notif');
    if (row) {
      const href = row.dataset.href;
      if (row.classList.contains('unread')) {
        try { await api('markNotices', { ids: [row.dataset.id] }); } catch { /* vẫn mở đích dù đánh dấu lỗi */ }
        const it = list.find(x => String(x.id) === row.dataset.id); if (it) it.read = true;
        row.classList.remove('unread'); row.querySelector('.unread-dot')?.remove();
        updateBadge();
        document.dispatchEvent(new CustomEvent('edumax-bell'));
      }
      if (href) { closeSheet(true); location.hash = href.slice(1); }
      return;
    }
    const ra = e.target.closest('[data-m="notifReadAll"]');
    if (ra) {
      try { await api('markNotices', { all: true }); } catch { /* nút vẫn ở đó để bấm lại */ }
      list.forEach(x => { x.read = true; });
      $$('.notif.unread', el).forEach(r => { r.classList.remove('unread'); r.querySelector('.unread-dot')?.remove(); });
      ra.remove();
      updateBadge();
      document.dispatchEvent(new CustomEvent('edumax-bell'));
    }
  });
}

/* ---------- Giữ vị trí cuộn + bộ lọc ---------- */
const FILTER_SEL = '#main select[data-change], #main input[data-input], #main select[data-input]';
let lastUserScroll = 0, navAt = 0;
function saveScroll() { try { sessionStorage.setItem('em-scroll:' + key(), String(Math.round(window.scrollY))); } catch { } }
function snapFilters() {
  try {
    const els = $$(FILTER_SEL);
    sessionStorage.setItem('em-filters:' + key(), JSON.stringify(els.map((el, i) => ({ i, value: el.value, checked: el.checked }))));
  } catch { }
}
let scrollTick = false;
addEventListener('scroll', () => {
  lastUserScroll = Date.now();
  // app.js cuộn về 0 ngay khi chuyển trang — không ghi đè vị trí đã lưu của trang mới bằng 0.
  if (Date.now() - lastNavAt < 800 && window.scrollY === 0) return;
  if (!scrollTick) { scrollTick = true; requestAnimationFrame(() => { scrollTick = false; saveScroll(); }); }
}, { passive: true });
document.addEventListener('change', () => snapFilters(), true);
document.addEventListener('input', () => snapFilters(), true);
addEventListener('pagehide', saveScroll);
async function restoreFor(k) {
  navAt = Date.now();
  for (let i = 0; i < 30; i++) { if (!document.querySelector('#main .sk')) break; await sleep(100); }
  await sleep(60);
  if (Date.now() - navAt > 4000 || isTake()) return;
  // app.js cuộn về 0 sau mỗi lần chuyển trang (scrollTo(0,0)) — đó không phải người dùng cuộn,
  // nên chỉ bỏ qua khôi phục khi trang đang ở vị trí cuộn khác 0 do người dùng tạo ra.
  if (lastUserScroll > navAt && window.scrollY > 0) return;
  const y = +(sessionStorage.getItem('em-scroll:' + k) || 0);
  if (y > 0) window.scrollTo(0, y);
  try {
    const saved = JSON.parse(sessionStorage.getItem('em-filters:' + k) || '[]');
    if (!saved.length) return;
    const els = $$(FILTER_SEL);
    for (const s of saved) {
      const el = els[s.i]; if (!el) continue;
      if (el.type === 'checkbox' || el.type === 'radio') { if (el.checked !== !!s.checked) { el.checked = !!s.checked; el.dispatchEvent(new Event('change', { bubbles: true })); } }
      else if (el.value !== s.value) { el.value = s.value; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }
    }
  } catch { }
}

/* ---------- Gắn kết ---------- */
let prevKey = key(), lastNavAt = 0;
function onNav() {
  lastNavAt = Date.now();
  const k = key();
  updateActive(); ensureNav(); ensureTop(); updateTitle();
  if (k !== prevKey) { prevKey = k; restoreFor(k); }
}
function observeShell() {
  const app = $('#app'); if (!app) return;
  new MutationObserver(() => { ensureNav(); ensureTop(); }).observe(app, { childList: true, subtree: true });
}
function init() {
  if (!MQ.matches) { MQ.addEventListener('change', init); return; }
  MQ.addEventListener('change', () => { if (MQ.matches) { ensureNav(); ensureTop(); } else { $('.mnav')?.remove(); builtRole = null; const top = $('.top'); if (top && topOrig !== null) { top.innerHTML = topOrig; top.removeAttribute('data-mob'); topOrig = null; } document.body.classList.remove('m-home', 'mnav-off'); } });
  observeShell();
  new MutationObserver(updateTitle).observe(document.querySelector('title'), { childList: true, characterData: true, subtree: true });
  addEventListener('hashchange', onNav);
  addEventListener('edumax-reload', () => restoreFor(key()));
  let lastScrollY = 0;
  addEventListener('scroll', () => { const top = $('.top'); if (top) top.classList.toggle('compact', window.scrollY > 48); lastScrollY = window.scrollY; }, { passive: true });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    b.focus({ preventScroll: true });
    const m = b.dataset.m;
    if (m === 'back') { if (history.length > 1) history.back(); else location.hash = '#/'; }
    else if (m === 'bell') openNotices();
    else if (m === 'plus') openSheet({ title: 'Tạo mới', body: sheetItems(CREATE) });
    else if (m === 'more') {
      const items = st.me?.role === 'student' ? MORE_S : st.me?.role === 'admin' ? MORE_A : MORE_T;
      openSheet({
        title: 'Thêm', body: html`${sheetItems(items)}
        <button type="button" class="mi" data-g="nav"><span class="mi-ic">${ic('menu')}</span><span class="grow"><b>Menu bên</b><small>Toàn bộ mục và tài khoản</small></span></button>
        <button type="button" class="mi" data-g="account"><span class="mi-ic">${ic('user')}</span><span class="grow"><b>Tài khoản của tôi</b><small>Đổi mật khẩu, bảng màu</small></span></button>
        <button type="button" class="mi" data-g="dark"><span class="mi-ic">${ic('moon')}</span><span class="grow"><b>Sáng / tối</b><small>Đổi giao diện</small></span></button>
        <button type="button" class="mi dan" data-g="logout"><span class="mi-ic">${ic('out')}</span><span class="grow"><b>Đăng xuất</b></span></button>
        <p class="mut sm" style="text-align:center;padding:12px 0 2px">EduMax · phiên bản ${APP_VERSION}</p>` });
    }
  });
  // Badge chuông: làm mới khi chuyển trang (giới hạn 1 lần/giây).
  let badgeAt = 0;
  addEventListener('hashchange', () => { const t = Date.now(); if (t - badgeAt > 1000) { badgeAt = t; updateBadge(); } });
  ensureNav(); ensureTop(); updateActive();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
