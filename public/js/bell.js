// Chuông thông báo ở sidebar — nút chuông + bảng danh sách thông báo.
// Dùng chung nguồn `notices` với thẻ "Thông báo" trên trang Tổng quan
// (action `notices` / `markNotices` trong server/api.mjs), không tự đặt số.
// KHÔNG polling: gọi 1 lần khi vẽ shell (installBell), làm mới khi chuyển
// trang (refreshBell, giới hạn 1 lần/10 giây) hoặc khi có sự kiện
// `edumax-bell` (mô-đun khác dispatch sau khi tạo thông báo mới).
// Không sửa public/js/app.js: file này chỉ export installBell/refreshBell;
// cách nối dây nằm trong .preview/sidebar-bell/WIRING.md.
import { $, $$, api, html, put, raw, st, dt, ic } from './core.js';

/* Icon chuông tự vẽ trong file này (core.js chưa có icon chuông) để không
   phải sửa file dùng chung. */
export const BELL = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"/></svg>'; /* --- Sửa iPhone 27/12 (R-024): export để mobile.js dùng chung icon chuông thay cho ic('chat'). --- */

/* Nhãn loại thông báo — đầy đủ hơn NOTI ở student.js/teacher.js (thêm
   account / streak / daily_shortage) để chuông hiện đúng nhãn mọi loại. */
export const NOTI = { contest: 'Bài mới', deadline: 'Sắp hết hạn', score: 'Có điểm', pending: 'Chờ duyệt', account: 'Tài khoản', streak: 'Chuỗi học tập', daily_shortage: 'Đề hôm nay', sched_new: 'Lịch thi mới', sched_change: 'Đổi lịch thi', sched_cancel: 'Hủy lịch thi', sched_remind: 'Nhắc lịch thi', sched_open: 'Kỳ thi vừa mở' };

/* Đích khi bấm vào một thông báo. Lịch thi mở đúng buổi (giống thẻ Tổng
   quan); các loại khác mở đúng trang của chúng; loại nào không có đích chắc
   chắn thì trả về null để hiện tiêu đề dạng text thường (như thẻ Tổng quan). */
const schedHref = x => { const m = /^sched(?:rem)?:(school|contest):([\w-]+):/.exec(x.ref || ''); return m ? `#/lich-thi/${m[1]}:${m[2]}?n=${x.id}` : null; };
export function bellHref(x, role) {
  const s = schedHref(x); if (s) return s;
  const ref = x.ref || '';
  if (x.kind === 'score') { const m = /^essay:([\w-]+):/.exec(ref); return m ? `#/tu-luan/${m[1]}` : ref ? `#/ket-qua/${ref}` : null; }
  if (x.kind === 'contest') return role === 'student' ? '#/ky-thi' : (ref ? `#/ky-thi/${ref}` : '#/ky-thi');
  if (x.kind === 'deadline') return '#/ky-thi';
  if (x.kind === 'pending') {
    let m = /^join:([\w-]+):/.exec(ref); if (m) return role === 'student' ? `#/lop-hoc/${m[1]}` : `#/lop-hoc/${m[1]}?tab=hs`;
    m = /^esub:([\w-]+):/.exec(ref); if (m) return `#/tu-luan/${m[1]}`;
    return null;
  }
  return null;
}

let fetching = null, lastFetch = 0, cache = null;

function setBadge(n) {
  const b = $('#bellBtn'); if (!b) return;
  const s = $('.bell-n', b); if (!s) return;
  s.hidden = !n; s.textContent = n > 99 ? '99+' : String(n);
  b.setAttribute('aria-label', n ? `Thông báo, ${n} chưa đọc` : 'Thông báo');
}

/* Gắn nút chuông vào #bellSlot trong sidebar (xem WIRING.md). Gọi lại được:
   nếu nút đã có thì chỉ làm mới số chưa đọc; nếu chưa đăng nhập hoặc chưa có
   shell (trang đăng nhập, phòng thi) thì không làm gì. */
export function installBell() {
  if (!st.me) return;
  const slot = $('#bellSlot'); if (!slot) return;
  if ($('#bellBtn')) { refreshBell(); return; }
  cache = null; lastFetch = 0;
  put(slot, html`<button type="button" class="ic bell" id="bellBtn" aria-label="Thông báo" aria-haspopup="true" aria-expanded="false" aria-controls="bellPop">${raw(BELL)}<span class="bell-n" hidden></span></button>`);
  $('#bellBtn').addEventListener('click', () => { $('#bellPop') ? closeBell(true) : openBell(); });
  refreshBell();
}

/* Làm mới số chưa đọc. Không gọi dồn: đang tải thì dùng chung promise đang
   chạy; mới tải dưới 10 giây trước thì thôi (trừ khi ép buộc). Lỗi mạng thì
   giữ số cũ, không làm hỏng trang. */
export function refreshBell(force = false) {
  if (!st.me || !$('#bellBtn')) return Promise.resolve();
  if (fetching) return fetching;
  if (!force && cache && Date.now() - lastFetch < 10e3) return Promise.resolve();
  fetching = (async () => {
    try { const n = await api('notices'); lastFetch = Date.now(); cache = n; setBadge(n.unread); }
    catch { /* giữ số cũ */ }
    finally { fetching = null; }
  })();
  return fetching;
}

/* Mô-đun khác tạo thông báo mới xong thì báo cho chuông làm mới:
   dispatchEvent(new Event('edumax-bell')). */
addEventListener('edumax-bell', () => refreshBell(true));

/* Đồng bộ với thẻ "Thông báo" trên trang Tổng quan (cùng nguồn notices):
   khi chuông đã đánh dấu hết thì gỡ nhãn "N mới" và nút "Đánh dấu đã đọc"
   của thẻ đó ngay, khỏi đợi tải lại trang. Chiều ngược lại (đánh dấu ở thẻ
   Tổng quan) tự đồng bộ vì trang tải lại sẽ gọi refreshBell(). */
function syncHomeCard() {
  if ((cache?.unread ?? 1) !== 0) return;
  const h2 = $$('#main .card h2').find(h => h.textContent.trim().startsWith('Thông báo'));
  if (!h2) return;
  h2.querySelector('.tag')?.remove();
  h2.closest('.row')?.querySelector('[data-a=readAll]')?.remove();
}

function renderList(pop, n) {
  const box = $('.bell-list', pop); if (!box) return;
  const all = $('[data-bell=readAll]', pop); if (all) all.style.display = n.unread ? '' : 'none';
  if (!n.list.length) { put(box, html`<p class="mut">Chưa có thông báo nào.</p>`); return; }
  put(box, html`<ul class="list">${n.list.map(x => {
    const href = bellHref(x, st.me?.role);
    const inner = html`<b>${x.title}</b><span class="sub">${NOTI[x.kind] || ''} · ${dt(x.created)}</span><span class="sub">${x.body}</span>`;
    return html`<li class="bell-item${x.read ? '' : ' unread'}" data-id="${x.id}">${href ? html`<a href="${href}">${inner}</a>` : html`<div>${inner}</div>`}</li>`;
  })}</ul>`);
}

function positionPop(pop, btn) {
  const r = btn.getBoundingClientRect(), w = Math.min(360, innerWidth - 16);
  pop.style.width = w + 'px';
  pop.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
  // Nút chuông ở cuối sidebar: mở xuống dưới nếu vừa, không thì mở lên trên
  // để bảng không tràn khỏi màn hình. Đo lại sau khi nội dung tải xong.
  let top = r.bottom + 8;
  if (top + pop.offsetHeight > innerHeight - 8) top = Math.max(8, r.top - pop.offsetHeight - 8);
  pop.style.top = top + 'px';
}

const onOutside = e => { if (!e.target.closest('#bellPop,#bellBtn')) closeBell(); };
const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); closeBell(true); } };
const onHash = () => closeBell();

function closeBell(refocus) {
  $('#bellPop')?.remove();
  const b = $('#bellBtn'); b?.setAttribute('aria-expanded', 'false');
  document.removeEventListener('pointerdown', onOutside, true);
  document.removeEventListener('keydown', onKey, true);
  removeEventListener('hashchange', onHash);
  if (refocus) b?.focus();
}

async function openBell() {
  const btn = $('#bellBtn'); if (!btn) return;
  closeBell();
  const pop = document.createElement('div');
  pop.className = 'bell-pop'; pop.id = 'bellPop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Thông báo');
  document.body.append(pop);
  btn.setAttribute('aria-expanded', 'true');
  put(pop, html`<div class="row sp bell-hd"><h2>Thông báo</h2><div class="row"><button type="button" class="btn min" data-bell="readAll">Đánh dấu đã đọc</button><button type="button" class="ic" data-bell="close" aria-label="Đóng thông báo">${ic('x')}</button></div></div><div class="bell-list"><p class="mut">Đang tải…</p></div><div class="bell-ft"><a class="btn min" href="#/">Về trang Tổng quan</a></div>`);
  positionPop(pop, btn);
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKey, true);
  addEventListener('hashchange', onHash);
  pop.addEventListener('click', async e => {
    const b = e.target.closest('[data-bell]');
    if (b?.dataset.bell === 'close') return closeBell(true);
    if (b?.dataset.bell === 'readAll') {
      try { await api('markNotices', { all: true }); cache = { unread: 0, list: (cache?.list || []).map(x => ({ ...x, read: true })) }; setBadge(0); renderList(pop, cache); syncHomeCard(); }
      catch { /* nút vẫn ở đó để bấm lại */ }
      return;
    }
    if (b?.dataset.bell === 'retry') { closeBell(); openBell(); return; }
    const item = e.target.closest('.bell-item'); if (!item) return;
    const a = item.querySelector('a');
    e.preventDefault(); // đánh dấu đã đọc xong mới chuyển trang
    if (item.classList.contains('unread')) {
      try { const r = await api('markNotices', { ids: [item.dataset.id] }); setBadge(r.unread); item.classList.remove('unread'); if (cache) { cache.unread = r.unread; const it = cache.list.find(x => x.id === item.dataset.id); if (it) it.read = true; } syncHomeCard(); }
      catch { /* vẫn mở đích dù đánh dấu lỗi */ }
    }
    closeBell();
    if (a) location.hash = a.getAttribute('href').slice(1);
  });
  // Đặt tiêu điểm vào mục đầu tiên để dùng bàn phím duyệt được danh sách.
  const first = $('[data-bell=readAll]', pop); first?.focus();
  try { const n = await api('notices'); lastFetch = Date.now(); cache = n; setBadge(n.unread); if (document.body.contains(pop)) { renderList(pop, n); positionPop(pop, btn); } }
  catch { if (document.body.contains(pop)) { put($('.bell-list', pop), html`<p class="mut">Không tải được thông báo.</p><button type="button" class="btn min" data-bell="retry">Thử lại</button>`); positionPop(pop, btn); } }
}
