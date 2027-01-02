// Chuông thông báo ở sidebar — nút chuông + bảng danh sách thông báo.
// Dùng chung nguồn `notices` với thẻ "Thông báo" trên trang Tổng quan
// (action `notices` / `markNotices` trong server/api.mjs), không tự đặt số.
// KHÔNG polling: gọi 1 lần khi vẽ shell (installBell), làm mới khi chuyển
// trang (refreshBell, giới hạn 1 lần/10 giây) hoặc khi có sự kiện
// `edumax-bell` (mô-đun khác dispatch sau khi tạo thông báo mới).
// Không sửa public/js/app.js: file này chỉ export installBell/refreshBell;
// cách nối dây nằm trong .preview/sidebar-bell/WIRING.md.
import { $, $$, api, html, put, raw, st, ic, link } from './core.js';
import { t, tStr, fmtDate, fmtTime } from './i18n.js';

/* Icon chuông tự vẽ trong file này (core.js chưa có icon chuông) để không
   phải sửa file dùng chung. */
export const BELL = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"/></svg>'; /* --- Sửa iPhone 27/12 (R-024): export để mobile.js dùng chung icon chuông thay cho ic('chat'). --- */

/* ====== Hiển thị thông báo — dùng chung desktop + bảng trượt điện thoại ======
 * Bố cục mỗi dòng theo đặc tả 27/12: .notif (grid 40px 1fr 10px).
 * Chấm chưa đọc là phần tử html`` thật — KHÔNG phải chuỗi thường chui vào
 * html`` (lỗi đó từng làm mã <span> hiện nguyên dạng chữ). Tên đề / tên
 * học sinh luôn đi qua html`` nên được mã hóa — KHÔNG dùng raw cho nội
 * dung từ người dùng (XSS). */

/* Ngày Việt Nam (UTC+7) của một mốc ms — nhóm Hôm nay / Hôm qua / 7 ngày qua / Cũ hơn (sửa lỗi A3 lặp "Trước đó"). */
export function notifDay(ts) { return new Date((+ts || 0) + 7 * 36e5).toISOString().slice(0, 10); }
export function notifBucket(ts) {
  const nowMs = Date.now();
  const d = notifDay(ts);
  if (d === notifDay(nowMs)) return 'today';
  if (d === notifDay(nowMs - 864e5)) return 'yesterday';
  if (nowMs - (+ts || 0) <= 7 * 864e5) return 'week';
  return 'older';
}
export function notifBucketLabel(b) {
  if (b === 'today') return 'Hôm nay';
  if (b === 'yesterday') return 'Hôm qua';
  if (b === 'week') return '7 ngày qua';
  return 'Cũ hơn';
}
export function broadcastUnread(n) {
  setBadge(n);
  if (cache) cache.unread = n;
  try { localStorage.setItem('edumax-bell-unread', JSON.stringify({ n, t: Date.now() })); } catch { }
}
addEventListener('storage', e => {
  if (e.key === 'edumax-bell-unread' && e.newValue) {
    try { const v = JSON.parse(e.newValue); if (typeof v.n === 'number') setBadge(v.n); } catch { }
  }
});

/* Biểu tượng theo loại: có điểm = tích; bài mới / lịch = lịch;
 * sắp hết hạn = đồng hồ; vào lớp = nhóm người; lời nhắn = bong bóng. */
const NOTIF_ICON = { score: 'check', contest: 'cal', deadline: 'clock', pending: 'users', account: 'user', streak: 'star', daily_shortage: 'cal', sched_new: 'cal', sched_change: 'cal', sched_cancel: 'cal', sched_remind: 'cal', sched_open: 'cal' };
export const notifIcon = kind => ic(NOTIF_ICON[kind] || 'chat');

/* Tiêu đề ngắn: thông báo điểm chỉ hiện "Đã có điểm", tên đề xuống dòng
 * nội dung. Các loại khác giữ tiêu đề máy chủ đã lưu (vốn ngắn). */
const SCORE_TITLE_RE = /^Bài (?:tự luận )?(.+?) đã có điểm$/;
export function notifTitle(x) {
  if (x.kind === 'score') return tStr('notif.score_title');
  return x.title || '';
}
export function notifBody(x) {
  if (x.kind === 'score') {
    const m = (x.title || '').match(SCORE_TITLE_RE);
    if (m) return m[1];
  }
  return x.body || '';
}

/* Giờ hiển thị: hôm nay "14:15 hôm nay"; hôm qua "Hôm qua, 14:15";
 * cũ hơn "14:15, 25/12/2026" (dd/MM/yyyy theo ngôn ngữ). */
export function notifTime(ts) {
  const today = notifDay(Date.now());
  const d = notifDay(ts);
  if (d === today) return tStr('notif.time_today', { time: fmtTime(ts) });
  const y = new Date(Date.now() - 864e5 + 7 * 36e5).toISOString().slice(0, 10);
  if (d === y) return tStr('notif.time_yesterday', { time: fmtTime(ts) });
  return tStr('notif.time_older', { time: fmtTime(ts), date: fmtDate(ts) });
}

/* Một dòng thông báo: hiển thị thêm trạng thái duyệt (A4) và luôn mở khung chi tiết khi bấm (A1, B1). */
export function notifRow(x) {
  const href = bellHref(x, st.me?.role);
  const stBadge = x.status_badge ? html` <span class="tag ${x.status_badge === 'Đã duyệt' ? 'ok' : x.status_badge === 'Chờ duyệt' ? 'warn' : 'bad'}" style="font-size:11px;padding:1px 6px">${x.status_badge}</span>` : '';
  return html`<button type="button" class="notif${x.read ? '' : ' unread'}" data-id="${x.id}"${href ? html` data-href="${href}"` : ''}><span class="notif-ic">${notifIcon(x.kind)}</span><span class="notif-body"><span class="notif-title">${notifTitle(x)}${stBadge}</span><span class="notif-text">${notifBody(x)}</span><span class="notif-time">${notifTime(x.created)}</span></span>${x.read ? '' : html`<span class="unread-dot" role="img" aria-label="${tStr('notif.unread')}"></span>`}</button>`;
}

/* Một trang thông báo (mặc định 10 dòng), nhóm theo Hôm nay / Hôm qua / 7 ngày qua / Cũ hơn — mỗi tiêu đề chỉ hiện 1 lần (sửa lỗi A3). */
export function notifPageHtml(list, start, count = 10) {
  const end = Math.min(list.length, start + count);
  const parts = [];
  for (let i = start; i < end; i++) {
    const b = notifBucket(list[i].created);
    if (i === 0 || b !== notifBucket(list[i - 1].created))
      parts.push(html`<div class="notif-grp">${notifBucketLabel(b)}</div>`);
    parts.push(notifRow(list[i]));
  }
  return html`${parts}`;
}

/* Bộ chia trang cho một panel: mỗi panel giữ một bộ riêng (desktop /
 * điện thoại cuộn độc lập). */
export function createPager(list, pageSize = 10) {
  let shown = 0;
  return {
    get shown() { return shown; },
    get total() { return list.length; },
    get done() { return shown >= list.length; },
    next() {
      if (shown >= list.length) return null;
      const h = notifPageHtml(list, shown, pageSize);
      shown = Math.min(list.length, shown + pageSize);
      return h;
    },
  };
}

/* Đích khi bấm vào một thông báo. Lịch thi mở đúng buổi (giống thẻ Tổng
   quan); các loại khác mở đúng trang của chúng; loại nào không có đích chắc
   chắn thì trả về null để dòng không dẫn đi đâu (như thẻ Tổng quan). */
const schedHref = x => { const m = /^sched(?:rem)?:(school|contest):([\w-]+):/.exec(x.ref || ''); return m ? link(`/lich-thi/${m[1]}:${m[2]}?n=${x.id}`) : null; };
export function bellHref(x, role) {
  const s = schedHref(x); if (s) return s;
  const ref = x.ref || '';
  if (x.kind === 'score') { const m = /^essay:([\w-]+):/.exec(ref); return m ? link(`/tu-luan/${m[1]}`) : ref ? link(`/ket-qua/${ref}`) : null; }
  if (x.kind === 'contest') return role === 'student' ? link('/ky-thi') : (ref ? link(`/ky-thi/${ref}`) : link('/ky-thi'));
  if (x.kind === 'deadline') return link('/ky-thi');
  if (x.kind === 'pending') {
    let m = /^join:([\w-]+):/.exec(ref); if (m) return role === 'student' ? link(`/lop-hoc/${m[1]}`) : link(`/lop-hoc/${m[1]}?tab=hs`);
    m = /^esub:([\w-]+):/.exec(ref); if (m) return link(`/tu-luan/${m[1]}`);
    return null;
  }
  return null;
}

let fetching = null, lastFetch = 0, cache = null;

function setBadge(n) {
  const b = $('#bellBtn'); if (!b) return;
  const s = $('.bell-n', b); if (!s) return;
  /* display:grid trong style.css ghi đè [hidden] nên số 0 vẫn hiện —
     đặt cả style.display (xem .bell-n[hidden] trong style.css). */
  s.hidden = !n; s.style.display = n ? '' : 'none'; s.textContent = n > 99 ? '99+' : String(n);
  b.setAttribute('aria-label', n ? tStr('bell.unread_label', { n }) : tStr('bell.title'));
}

/* Gắn nút chuông vào #bellSlot trong sidebar (xem WIRING.md). Gọi lại được:
   nếu nút đã có thì chỉ làm mới số chưa đọc; nếu chưa đăng nhập hoặc chưa có
   shell (trang đăng nhập, phòng thi) thì không làm gì. */
export function installBell() {
  if (!st.me) return;
  const slot = $('#bellSlot'); if (!slot) return;
  if ($('#bellBtn')) { refreshBell(); return; }
  cache = null; lastFetch = 0;
  put(slot, html`<button type="button" class="ic bell" id="bellBtn" aria-label="${tStr('bell.title')}" aria-haspopup="true" aria-expanded="false" aria-controls="bellPop">${raw(BELL)}<span class="bell-n" hidden style="display:none"></span></button>`);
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
  pop._pager = createPager(n.list || []);
  if (!n.list?.length) { put(box, html`<div class="mut" style="padding:16px">${tStr('notif.empty')}</div>`); }
  else { const h = pop._pager.next(); put(box, h); }
  const all = $('[data-bell="readAll"]', pop); if (all) all.hidden = !(n.list || []).some(x => !x.read);
}

function positionPop(pop, btn) {
  const r = btn.getBoundingClientRect(), w = Math.min(380, innerWidth - 16);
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
  pop.className = 'bell-pop'; pop.id = 'bellPop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', tStr('bell.title'));
  document.body.append(pop);
  btn.setAttribute('aria-expanded', 'true');
  put(pop, html`<div class="row sp bell-hd"><b>${tStr('bell.title')}</b><span class="bell-hd-act"><button type="button" class="btn min" data-bell="readAll" hidden>${tStr('notif.read_all')}</button><button type="button" class="ic" data-bell="close" aria-label="Đóng thông báo">${ic('x')}</button></span></div><div class="bell-list"><p class="mut">${tStr('bell.loading')}</p></div><div class="bell-ft"><a class="btn min" href="#/thong-bao">Xem tất cả</a></div>`);
  positionPop(pop, btn);
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKey, true);
  addEventListener('hashchange', onHash);
  $('.bell-list', pop).addEventListener('scroll', e => {
    const box = e.currentTarget;
    const p = pop._pager;
    if (!p || p.done) return;
    if (box.scrollTop + box.clientHeight >= box.scrollHeight - 120) {
      const h = p.next();
      if (h) box.insertAdjacentHTML('beforeend', String(h));
    }
  });
  pop.addEventListener('click', async e => {
    const row = e.target.closest('.notif');
    if (row) {
      const nid = row.dataset.id;
      closeBell();
      try {
        const { openNoticeDrawer } = await import('./notices-hub.js');
        await openNoticeDrawer(nid, {
          onChanged: () => { refreshBell(true); syncHomeCard(); },
          syncHash: true,
        });
      } catch {
        location.hash = `#/thong-bao/${encodeURIComponent(nid)}`;
      }
      return;
    }
    const b = e.target.closest('[data-bell]');
    if (b?.dataset.bell === 'close') return closeBell(true);
    if (b?.dataset.bell === 'readAll') {
      try {
        await api('markNotices', { all: true });
        cache = { unread: 0, list: (cache?.list || []).map(x => ({ ...x, read: true })) };
        setBadge(0); renderList(pop, cache); syncHomeCard();
      } catch { /* nút vẫn ở đó để bấm lại */ }
      return;
    }
    if (b?.dataset.bell === 'retry') { closeBell(); openBell(); return; }
  });
  // Đặt tiêu điểm vào nút đóng để dùng bàn phím duyệt được danh sách.
  $('[data-bell="close"]', pop)?.focus();
  try { const n = await api('notices'); lastFetch = Date.now(); cache = n; setBadge(n.unread); if (document.body.contains(pop)) { renderList(pop, n); positionPop(pop, btn); } }
  catch { if (document.body.contains(pop)) { put($('.bell-list', pop), html`<p class="mut">${t('bell.load_failed')}</p><button type="button" class="btn min" data-bell="retry">${t('common.retry')}</button>`); positionPop(pop, btn); } }
}
