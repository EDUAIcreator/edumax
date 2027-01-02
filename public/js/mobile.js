// Khung điện thoại EduMax — thanh dưới, thanh trên gọn, bảng trượt, giữ vị trí cuộn + bộ lọc.
// Chỉ kích hoạt dưới 900px; không đổi API, phân quyền hay cách tính điểm.
// Nạp qua <script type="module" src="/js/mobile.js"> (xem .preview/mobile/WIRING.md).
import { $, $$, api, html, put, raw, st, ic, PATHS } from './core.js';
import { t, tHtml, tStr } from './i18n.js';
import { BELL, notifPageHtml, createPager } from './bell.js'; /* --- Sửa thông báo 27/12: dòng thông báo + chia trang dùng chung với bản desktop; icon chuông dùng chung với sidebar từ lần sửa iPhone (R-024). --- */

const MQ = matchMedia('(max-width: 900px)');
/* --- Sửa iPhone 27/12 (R-024): số phiên bản hiện ở cuối mục "Thêm" để Chloe
   đối chiếu bản trên điện thoại với bản mới; trùng ?v= trong index.html. --- */
export const APP_VERSION = '2027.01.02-usrfix1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const key = () => location.hash.slice(1) || '/';
const pathOf = (h = key()) => h.split('?')[0] || '/';
const isTake = () => pathOf().startsWith('/lam-bai/');
const sleep0 = () => new Promise(r => requestAnimationFrame(r));

/* ---------- Thanh dưới (5 mục chuẩn cho HS & GV) ---------- */
const NAV_S = () => [
  { h: PATHS.today, icon: 'home', label: tStr('mobile.today'), match: p => p === '/' || p === '/hom-nay' },
  { h: '/ky-thi', icon: 'cal', label: 'Bài', match: p => p === '/ky-thi' || p.startsWith('/ky-thi/') || p.startsWith('/vao-thi') },
  { h: '/luyen-de', icon: 'bank', label: 'Luyện', match: p => p === '/luyen-de' || p.startsWith('/luyen/') || p.startsWith('/ngan-hang/') },
  { h: '/thi', icon: 'flag', label: 'Lịch thi', match: p => p === '/thi' || p.startsWith('/lich-thi') },
];
const NAV_T = () => [
  { h: PATHS.today, icon: 'home', label: tStr('mobile.today'), match: p => p === '/' || p === '/hom-nay' },
  { h: '/lop-hoc', icon: 'cls', label: tStr('mobile.lop'), match: p => p === '/lop-hoc' || p.startsWith('/lop-hoc/') },
  { plus: true },
  { h: '/cho-cham', icon: 'check', label: 'Chấm', match: p => p === '/cho-cham' || p.startsWith('/cho-cham/') },
];
const MORE_S = () => [
  ['/tai-lieu', 'book', tStr('material.hoc_lieu'), 'Tài liệu học tập của các lớp'],
  ['/lop-hoc', 'cls', tStr('mobile.lop_cua_toi'), tStr('mobile.ma_lop_va_bai_duoc_giao')], ['/vao-thi', 'key', tStr('mobile.vao_thi_bang_ma'), tStr('mobile.nhap_ma_6_ky_tu_giao_vien_gui')],
  ['/so-cau-sai', 'redo', tStr('mobile.so_cau_sai'), tStr('mobile.on_lai_cau_da_lam_sai')], ['/tu-luan', 'pen', tStr('mobile.tu_luan'), tStr('mobile.bai_tu_luan_can_nop')],
  ['/du-an', 'users', tStr('collab.du_an_nhom'), tStr('collab.du_an_sub')],
  ['/bang-vang', 'star', tStr('nav.golden'), 'Bảng vàng & chuỗi chăm học'],
  ['/ket-qua', 'check', tStr('mobile.ket_qua'), tStr('mobile.diem_va_loi_giai_cac_bai_da_nop')], ['/gop-y', 'chat', tStr('mobile.gop_y_phan_mem'), tStr('mobile.gui_gop_y_cho_edumax')],
];
const MORE_T = () => [
  ['/ky-thi', 'cal', tStr('mobile.ky_thi'), 'Danh sách kỳ thi & bài tập đã giao'],
  ['/thi', 'flag', tStr('nav.thi'), tStr('thi.mobile_sub')],
  ['/thu-vien', 'folder', tStr('mobile.de_cua_toi'), tStr('mobile.de_thi_va_file_word')], ['/tu-luan', 'pen', tStr('mobile.tu_luan'), tStr('mobile.bai_tu_luan_cua_lop')],
  ['/du-an', 'users', tStr('collab.du_an_nhom'), tStr('collab.du_an_sub')],
  ['/tai-lieu', 'book', tStr('material.hoc_lieu'), tStr('mobile.tai_lieu_cho_hoc_sinh')], ['/luyen-de', 'bank', tStr('material.ngan_hang_de_chung'), tStr('mobile.de_chia_se_da_duyet')],
  ['/gop-y', 'chat', tStr('mobile.gop_y_phan_mem'), tStr('mobile.gui_gop_y_cho_edumax')],
  ['/mon-hoc', 'tag', tStr('material.mon_hoc'), tStr('mobile.mon_cay_kien_thuc_bang_tieu_chi')], ['/thung-rac', 'trash', tStr('mobile.thung_rac'), tStr('mobile.khoi_phuc_muc_da_xoa')],
];
const MORE_A = () => [...MORE_T(), ['/nguoi-dung', 'users', 'Người dùng', 'Tài khoản giáo viên, học sinh']];
const CREATE = () => [
  ['/ky-thi/moi', 'cal', tStr('mobile.giao_bai'), tStr('mobile.to_chuc_thi_hoac_giao_bai_tap')], ['/de/moi', 'pen', tStr('mobile.soan_de'), tStr('mobile.soan_de_moi_tu_dau')],
  ['/nhap-word', 'img', tStr('mobile.nhap_word'), tStr('mobile.tai_file_word_de_tach_cau_hoi')], ['/lop-hoc?tao=1', 'cls', tStr('class.create'), tStr('mobile.tao_lop_roi_gui_ma_cho_hoc_sinh')],
];
let builtRole = null;

function ensureNav() {
  const nav = $('.mnav');
  if (!MQ.matches || !st.me || !$('.shell')) { nav?.remove(); builtRole = null; return; }
  const role = st.me.role;
  if (nav && builtRole === role) { updateActive(); return; }
  nav?.remove();
  const items = role === 'student' ? NAV_S() : NAV_T();
  const el = document.createElement('nav');
  el.className = 'mnav'; el.setAttribute('aria-label', tStr('mobile.dieu_huong_chinh_tren_dien_thoai'));
  el.innerHTML = items.map(it => it.plus
    ? `<span class="mnav-plus"><button type="button" data-m="plus" aria-label="${tHtml('mobile.tao_moi_aria')}">${ic('plus')}</button></span>`
    : `<a href="#${it.h}" data-mnav="${it.h}">${ic(it.icon)}<span>${it.label}</span></a>`).join('')
    + `<button type="button" class="mnav-it" data-m="more" aria-label="${tHtml('mobile.them')}">${ic('dots')}<span>${tHtml('mobile.them')}</span></button>`;
  document.body.append(el);
  builtRole = role;
  updateActive();
}
function updateActive() {
  const p = pathOf(); let any = false;
  $$('.mnav a[data-mnav]').forEach(a => {
    const it = (st.me?.role === 'student' ? NAV_S() : NAV_T()).find(x => x.h === a.dataset.mnav);
    const on = !!it && !it.plus && it.match(p); a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); any = any || on;
  });
  const more = $('.mnav [data-m="more"]');
  if (more) { const moreItems = st.me?.role === 'student' ? MORE_S() : st.me?.role === 'admin' ? MORE_A() : MORE_T(); const on = !any && moreItems.some(([h]) => p === h || p.startsWith(h + '/') || (h === '/thu-vien' && /^\/(de|nhap-word)/.test(p)) || (h === '/luyen-de' && /^\/(luyen|ngan-hang)\//.test(p))); more.classList.toggle('on', on); }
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
  put(el, html`<div class="grab" aria-hidden="true"></div><div class="sh-hd"><h2>${title}</h2><span class="sh-hd-act">${actions || ''}<button type="button" class="ic" data-sh-close aria-label="${t('common.close')}">${ic('x')}</button></span></div><div class="sh-bd">${body}</div>${foot ? html`<div class="sh-foot">${foot}</div>` : ''}`);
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
put(top, html`<button type="button" class="ic mt-back" data-m="back" aria-label="${t('mobile.quay_lai')}"><span style="display:inline-flex;transform:rotate(-90deg)">${ic('up')}</span></button><div class="mt-title"><b></b><small></small></div><button type="button" class="ic" data-g="find" aria-label="${t('mobile.tim_kiem')}">${ic('find')}</button><button type="button" class="ic mbell" data-m="bell" aria-label="${t('mobile.thong_bao')}"><span class="bell-ic">${raw(BELL)}</span><span class="bdg" hidden></span></button>`);
  updateTitle(); updateBadge();
}
function updateTitle() {
  const t = $('.top .mt-title'); if (!t) return;
  // Chỉ ghi khi khác — ghi cùng một chuỗi vẫn sinh mutation và lặp vô hạn với MutationObserver.
  const b = $('b', t), s = $('small', t);
  const bt = (document.title || 'EduMax').replace(/ · EduMax$/, '');
  if (b.textContent !== bt) b.textContent = bt;
  const roleLabel = st.me ? { s: tStr('mobile.hoc_sinh'), t: tStr('mobile.giao_vien'), a: tStr('mobile.quan_tri_vien') }[st.me.role[0]] || '' : '';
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
    body: html`${list.length ? first : html`<p class="mut">${tStr('notif.empty')}</p>`}<div style="padding:12px 0 4px;text-align:center"><a class="btn min" href="#/thong-bao" data-m="notifAll">Xem tất cả</a></div>`,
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
      const nid = row.dataset.id;
      closeSheet(true);
      try {
        const { openNoticeDrawer } = await import('./notices-hub.js');
        await openNoticeDrawer(nid, {
          onChanged: () => { updateBadge(); document.dispatchEvent(new CustomEvent('edumax-bell')); },
          syncHash: true,
        });
      } catch {
        location.hash = `#/thong-bao/${encodeURIComponent(nid)}`;
      }
      return;
    }
    if (e.target.closest('[data-m="notifAll"]')) { closeSheet(true); return; }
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
    else if (m === 'plus') openSheet({ title: tStr('mobile.tao_moi'), body: sheetItems(CREATE()) });
    else if (m === 'more') {
      const items = st.me?.role === 'student' ? MORE_S() : st.me?.role === 'admin' ? MORE_A() : MORE_T();
      openSheet({
title: tStr('mobile.them'), body: html`${sheetItems(items)}
        <button type="button" class="mi" data-g="nav"><span class="mi-ic">${ic('menu')}</span><span class="grow"><b>${t('mobile.menu_ben')}</b><small>${t('mobile.toan_bo_muc_va_tai_khoan')}</small></span></button>
        <button type="button" class="mi" data-g="account"><span class="mi-ic">${ic('user')}</span><span class="grow"><b>${t('mobile.tai_khoan_cua_toi')}</b><small>${t('mobile.doi_mat_khau_bang_mau')}</small></span></button>
        <button type="button" class="mi" data-g="dark"><span class="mi-ic">${ic('moon')}</span><span class="grow"><b>${t('mobile.sang_toi')}</b><small>${t('mobile.doi_giao_dien')}</small></span></button>
        <button type="button" class="mi dan" data-g="logout"><span class="mi-ic">${ic('out')}</span><span class="grow"><b>${t('auth.wait.logout')}</b></span></button>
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
