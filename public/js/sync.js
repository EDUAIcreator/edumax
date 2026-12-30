/* Cập nhật nhanh (Mở đề bước 3, 28/12): hỏi máy chủ định kỳ xem dữ liệu của
 * các lớp của mình có đổi không; chỉ tải lại khi số phiên bản đổi.
 * - Hỏi mỗi 5 giây; tạm dừng khi tab ẩn; mở lại tab / có mạng lại / bấm vào
 *   trang thì hỏi ngay.
 * - Chỉ tải lại khi đang ở trang danh sách bài (#/, #/hom-nay, #/lop-hoc/*,
 *   #/ky-thi); không tải lại khi đang làm bài thi, đang mở hộp thoại hay
 *   đang gõ. Bài đang làm không bao giờ bị tải lại giữa chừng.
 * - Mất mạng: hiện thanh "Đang dùng dữ liệu lúc HH:MM" + nút "Thử lại",
 *   không xóa danh sách đã có.
 * - Có bản web mới: hiện thanh "Có bản cập nhật" + nút "Tải lại" (bấm tay);
 *   không tự tải khi đang thi.
 * - API cá nhân đã no-store (server/index.mjs); service worker không lưu
 *   danh sách bài/điểm/thông báo (public/sw.js chỉ xử lý push, không có
 *   trình xử lý fetch). */
import { api, st, reload } from './core.js';
import { tStr } from './i18n.js';
import { APP_VERSION } from './mobile.js';

const POLL_MS = 5000;
let started = false, known = null, pendingReload = false, lastOk = 0;

const route = () => location.hash.slice(1).split('?')[0] || '/';
const isListRoute = r => r === '/' || r === '/hom-nay' || r.startsWith('/lop-hoc') || r === '/ky-thi';
const isExamRoute = r => r.startsWith('/lam-bai/') || r.startsWith('/vao-thi');
const vnTime = ts => new Date(ts).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
const sig = v => Object.entries(v || {}).sort().map(([k, x]) => k + '=' + x).join(',');

function bar(id, cls) {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement('div');
    el.id = id; el.className = 'syncbar ' + cls; el.setAttribute('role', 'status'); el.hidden = true;
    document.body.appendChild(el);
  }
  return el;
}
function showOffline() {
  if (!lastOk) return; // chưa từng tải được dữ liệu: trang tự hiện trạng thái lỗi + nút thử lại
  const el = bar('syncOff', 'off');
  el.innerHTML = '';
  const s = document.createElement('span');
  s.textContent = tStr('sync.offline_data', { time: vnTime(lastOk) });
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn min'; b.textContent = tStr('common.retry');
  b.addEventListener('click', () => pollOnce());
  el.append(s, b);
  el.hidden = false;
}
function hideOffline() { const el = document.getElementById('syncOff'); if (el) el.hidden = true; }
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
function hideUpdate() { const el = document.getElementById('syncUpd'); if (el) el.hidden = true; }

function shouldReload() {
  if (!isListRoute(route())) return false;
  if (document.querySelector('dialog[open]')) return false;
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')) return false;
  return true;
}

async function pollOnce() {
  if (!st.me || document.hidden) return;
  let r;
  try { r = await api('sync'); } catch (e) { if (e?.net) showOffline(); return; }
  lastOk = Date.now(); hideOffline();
  if (r.app && r.app !== APP_VERSION) { if (!isExamRoute(route())) showUpdate(); }
  else hideUpdate();
  const s = sig(r.v);
  if (known === null) { known = s; return; } // lần hỏi đầu: lấy mốc, không tải lại
  if (s !== known) {
    known = s;
    if (shouldReload()) reload();
    else pendingReload = true; // đang thi / mở hộp thoại / đang gõ: tải lại sau, không mất bài
  } else if (pendingReload && shouldReload()) { pendingReload = false; reload(); }
}

export function startSync() {
  if (started) return; started = true;
  setInterval(() => { if (!document.hidden) pollOnce(); }, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollOnce(); });
  window.addEventListener('online', () => pollOnce());
  window.addEventListener('offline', () => showOffline());
  window.addEventListener('focus', () => pollOnce());
  pollOnce();
}
