/* Cập nhật nhanh bằng Server-Sent Events (SSE) + BroadcastChannel (Mục C1–C9):
 * - Thay hỏi định kỳ 5 giây bằng SSE (/api/events); nhiều tab cùng máy dùng chung
 *   1 kết nối qua BroadcastChannel (chỉ 1 tab trưởng giữ EventSource).
 * - Khi đang gõ, đang chấm bài hoặc mở hộp thoại: KHÔNG vẽ lại trang, hiện dải nhỏ
 *   "Có N cập nhật mới — bấm để xem".
 * - Trang làm bài thi (#/lam-bai/...): KHÔNG bao giờ tự tải lại, chỉ nhận sự kiện
 *   cần thiết như gia hạn giờ (exam_extend).
 * - Mất kết nối: nối lại theo thời gian chờ tăng dần + ngẫu nhiên; nếu SSE bị chặn
 *   hoặc máy chủ tắt SSE thì tự quay về hỏi định kỳ 20 giây (15–30 giây).
 * - Không gửi hai yêu cầu đồng bộ cùng lúc; bỏ phản hồi cũ đến muộn.
 * - Hiện trạng thái nhỏ, dễ hiểu: "Đã cập nhật HH:MM", "Đang nối lại…",
 *   "Mất mạng, đang xem dữ liệu lúc HH:MM". */
import { api, st, reload } from './core.js';
import { tStr } from './i18n.js';
import { APP_VERSION } from './mobile.js';

const FALLBACK_POLL_MS = 20_000;
const TAB_ID = Math.random().toString(36).slice(2);
const LEADER_KEY = 'edumax-sse-leader-v1';
const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('edumax-sync-v1') : null;

let started = false;
let es = null;
let fallbackTimer = null;
let reconnectTimer = null;
let backoffMs = 1500;
let sseFailCount = 0;
let usingFallback = false;
let lastOk = 0;
let pendingUpdates = 0;
let syncInFlight = false;
let syncSeq = 0;
let knownSig = null;

const route = () => location.hash.slice(1).split('?')[0] || '/';
const isExamRoute = r => r.startsWith('/lam-bai/') || r.startsWith('/vao-thi');
const isGradingRoute = r => r.startsWith('/cho-cham/cham/');
const vnTime = ts => new Date(ts).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
const sig = v => Object.entries(v || {}).sort().map(([k, x]) => k + '=' + x).join(',');

// Ánh xạ loại sự kiện SSE sang các trang liên quan để chỉ cập nhật đúng trang đang mở
function eventMatchesRoute(evType, r) {
  if (evType === 'notice') return r === '/thong-bao' || r === '/' || r === '/hom-nay';
  if (evType === 'exam_extend') return isExamRoute(r);
  if (evType === 'assignment' || evType === 'submission' || evType === 'score') {
    return r === '/' || r === '/hom-nay' || r.startsWith('/lop-hoc') || r.startsWith('/ky-thi') || r.startsWith('/cho-cham') || r.startsWith('/ket-qua') || r.startsWith('/tu-luan');
  }
  if (evType === 'exam_schedule' || evType === 'sbd' || evType === 'seating' || evType === 'attendance') {
    return r === '/' || r === '/hom-nay' || r.startsWith('/thi');
  }
  if (evType === 'user') return r === '/' || r === '/hom-nay' || r.startsWith('/nguoi-dung') || r.startsWith('/lop-hoc');
  if (evType === 'class') return r === '/' || r === '/hom-nay' || r.startsWith('/lop-hoc');
  if (evType === 'golden') return r === '/bang-vang' || r === '/' || r === '/hom-nay';
  if (evType === 'code_lab') return r === '/' || r === '/hom-nay' || r.startsWith('/lop-hoc');
  return true;
}

function isUserBusy() {
  const r = route();
  if (isExamRoute(r) || isGradingRoute(r)) return true;
  if (document.querySelector('dialog[open]')) return true;
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)) return true;
  return false;
}

function bar(id, cls) {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    el.className = 'syncbar ' + cls;
    el.setAttribute('role', 'status');
    el.hidden = true;
    document.body.appendChild(el);
  }
  return el;
}

function setSyncStatus(text, isErr = false) {
  const el = document.getElementById('syncStatusPill');
  if (el) {
    el.textContent = text;
    el.className = 'sync-pill' + (isErr ? ' err' : '');
  }
}

function showOffline(msg) {
  const el = bar('syncOff', 'off');
  el.innerHTML = '';
  const s = document.createElement('span');
  s.textContent = msg || (lastOk ? `Mất mạng, đang xem dữ liệu lúc ${vnTime(lastOk)}` : 'Mất kết nối máy chủ.');
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn min'; b.textContent = tStr('common.retry');
  b.addEventListener('click', () => { sseFailCount = 0; usingFallback = false; connectOrPoll(); });
  el.append(s, b);
  el.hidden = false;
  setSyncStatus(s.textContent, true);
}
function hideOffline() {
  const el = document.getElementById('syncOff');
  if (el) el.hidden = true;
  if (lastOk) setSyncStatus(`Đã cập nhật ${vnTime(lastOk)}`, false);
}

function showPendingBanner() {
  if (!pendingUpdates) { const old = document.getElementById('syncPend'); if (old) old.hidden = true; return; }
  const el = bar('syncPend', 'upd');
  el.innerHTML = '';
  const s = document.createElement('span');
  s.textContent = `Có ${pendingUpdates} cập nhật mới`;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn min pri'; b.textContent = 'Bấm để xem';
  b.addEventListener('click', () => {
    pendingUpdates = 0;
    el.hidden = true;
    const scrollY = window.scrollY;
    reload();
    setTimeout(() => window.scrollTo(0, scrollY), 80);
  });
  el.append(s, b);
  el.hidden = false;
}

function showUpdate() {
  const el = bar('syncUpd', 'upd');
  el.innerHTML = '';
  const s = document.createElement('span');
  s.textContent = tStr('sync.update_available');
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn min pri'; b.textContent = tStr('sync.reload');
  b.addEventListener('click', () => location.reload());
  el.append(s, b);
  el.hidden = false;
}

function handleIncomingEvent(ev) {
  lastOk = Date.now();
  hideOffline();
  const r = route();
  // Trang làm bài thi: KHÔNG tự tải lại, chỉ báo sự kiện gia hạn giờ nếu có
  if (isExamRoute(r)) {
    if (ev.type === 'exam_extend') {
      dispatchEvent(new CustomEvent('edumax-exam-extend', { detail: ev }));
    }
    return;
  }
  // Chuông thông báo luôn đồng bộ nhẹ khi có sự kiện liên quan
  if (ev.type === 'notice' || ev.type === 'user' || ev.type === 'assignment' || ev.type === 'exam_schedule') {
    dispatchEvent(new CustomEvent('edumax-bell-refresh', { detail: ev }));
  }
  if (!eventMatchesRoute(ev.type, r)) return;

  if (isUserBusy()) {
    pendingUpdates++;
    showPendingBanner();
  } else {
    const scrollY = window.scrollY;
    reload();
    setTimeout(() => window.scrollTo(0, scrollY), 80);
  }
}

async function pollOnce() {
  if (!st.me || document.hidden || syncInFlight) return;
  syncInFlight = true;
  const mySeq = ++syncSeq;
  try {
    const r = await api('sync');
    if (mySeq !== syncSeq) return; // bỏ phản hồi cũ đến muộn
    lastOk = Date.now();
    hideOffline();
    if (r.app && r.app !== APP_VERSION && !isExamRoute(route())) showUpdate();
    const s = sig(r.v);
    if (knownSig === null) { knownSig = s; return; }
    if (s !== knownSig) {
      knownSig = s;
      handleIncomingEvent({ type: 'sync', ts: Date.now() });
    }
  } catch (e) {
    if (mySeq !== syncSeq) return;
    if (e?.net) showOffline();
    else showOffline('Máy chủ tạm bận, đang thử nối lại…');
  } finally {
    syncInFlight = false;
  }
}

function claimLeader() {
  const now = Date.now();
  try {
    const cur = JSON.parse(localStorage.getItem(LEADER_KEY) || 'null');
    if (!cur || cur.id === TAB_ID || now - cur.ts > 12_000) {
      localStorage.setItem(LEADER_KEY, JSON.stringify({ id: TAB_ID, ts: now }));
      return true;
    }
    return false;
  } catch { return true; }
}

function closeSse() {
  if (es) { try { es.close(); } catch { } es = null; }
  clearTimeout(reconnectTimer);
}

function startFallbackPoll() {
  usingFallback = true;
  closeSse();
  clearInterval(fallbackTimer);
  fallbackTimer = setInterval(() => { if (!document.hidden) pollOnce(); }, FALLBACK_POLL_MS);
  pollOnce();
}

function connectSse() {
  if (!st.me || usingFallback || typeof EventSource === 'undefined') return startFallbackPoll();
  if (!claimLeader()) return; // tab khác đang giữ SSE và phát lại qua BroadcastChannel
  closeSse();
  setSyncStatus('Đang nối lại…', false);
  es = new EventSource('/api/events');
  es.onopen = () => {
    backoffMs = 1500;
    sseFailCount = 0;
    lastOk = Date.now();
    hideOffline();
    bc?.postMessage({ kind: 'status', lastOk });
  };
  es.addEventListener('update', msg => {
    let ev;
    try { ev = JSON.parse(msg.data || '{}'); } catch { return; }
    bc?.postMessage({ kind: 'event', ev });
    handleIncomingEvent(ev);
  });
  es.onerror = () => {
    closeSse();
    sseFailCount++;
    if (!navigator.onLine) {
      showOffline();
      return;
    }
    if (sseFailCount >= 3) {
      // SSE bị chặn hoặc tắt -> tự chuyển sang hỏi định kỳ 20 giây
      startFallbackPoll();
      return;
    }
    setSyncStatus('Đang nối lại…', true);
    const wait = Math.min(30_000, backoffMs) + Math.floor(Math.random() * 1000);
    backoffMs = Math.min(30_000, backoffMs * 2);
    reconnectTimer = setTimeout(() => connectSse(), wait);
  };
}

function connectOrPoll() {
  if (!st.me) return;
  if (usingFallback) pollOnce();
  else connectSse();
}

export function startSync() {
  if (started) return;
  started = true;

  if (bc) {
    bc.onmessage = e => {
      const m = e.data || {};
      if (m.kind === 'event' && m.ev) handleIncomingEvent(m.ev);
      else if (m.kind === 'status' && m.lastOk) { lastOk = m.lastOk; hideOffline(); }
    };
  }

  // Duy trì vai trò tab trưởng mỗi 5 giây; nếu tab trưởng đóng thì tab khác tự tiếp quản
  setInterval(() => {
    if (!st.me || usingFallback) return;
    if (claimLeader() && !es) connectSse();
  }, 5000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && st.me) {
      if (usingFallback) pollOnce();
      else if (!es && claimLeader()) connectSse();
    }
  });
  window.addEventListener('online', () => { sseFailCount = 0; usingFallback = false; connectOrPoll(); });
  window.addEventListener('offline', () => showOffline());
  window.addEventListener('edumax-logout', () => { closeSse(); clearInterval(fallbackTimer); });

  connectOrPoll();
}
