/* ---------- Công cụ học tập chuyên nghiệp & Giao diện Tết 2027 ----------
 * 1. Dải chúc Tết & đếm ngược Tết Nguyên Đán Đinh Mùi (06/02/2027) — tự ẩn
 *    trong phòng thi (#/lam-bai/), cho phép bật/tắt nhanh giao diện Tết.
 * 2. Đồng hồ tập trung Pomodoro (25 / 5 / 15 phút) — vòng tiến độ SVG,
 *    đếm số phiên trong ngày, chạy nền kèm huy hiệu nhỏ ở thanh bên.
 * 3. Sổ tay ghi chú nhanh — tự lưu theo tài khoản (localStorage), sao chép
 *    và tải về .txt chỉ với 1 bấm. */
import { $, html, put, st, modal, toast, copy, save, raw } from './core.js';
import { t, tStr } from './i18n.js';

/* ---------- 1. Dải chúc Tết & đếm ngược Tết Đinh Mùi 2027 ---------- */
const TET_2027_MS = Date.parse('2027-02-06T00:00:00+07:00');
const TET_END_MS = Date.parse('2027-02-20T23:59:59+07:00');

export function tetDaysLeft(nowMs = Date.now()) {
  if (nowMs > TET_END_MS) return null;
  const diff = TET_2027_MS - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / 864e5);
}

const LANTERN_SVG = `<svg class="tet-lantern" viewBox="0 0 36 44" aria-hidden="true" focusable="false"><line x1="18" y1="0" x2="18" y2="7" stroke="#fbbf24" stroke-width="2"/><rect x="12" y="6" width="12" height="4" rx="2" fill="#f59e0b"/><ellipse cx="18" cy="21" rx="13" ry="12" fill="#dc2626" stroke="#fbbf24" stroke-width="1.5"/><ellipse cx="18" cy="21" rx="6" ry="12" fill="none" stroke="#fde68a" stroke-width="1" opacity=".7"/><rect x="13" y="32" width="10" height="3.5" rx="1.5" fill="#f59e0b"/><line x1="18" y1="35.5" x2="18" y2="43" stroke="#fbbf24" stroke-width="2"/><circle cx="18" cy="42" r="1.8" fill="#fde047"/></svg>`;
const BLOSSOM_SVG = `<svg class="tet-blossom" viewBox="0 0 28 28" aria-hidden="true" focusable="false"><g fill="#fde047"><circle cx="14" cy="6" r="4.5"/><circle cx="21.6" cy="11.5" r="4.5"/><circle cx="18.7" cy="20.5" r="4.5"/><circle cx="9.3" cy="20.5" r="4.5"/><circle cx="6.4" cy="11.5" r="4.5"/></g><circle cx="14" cy="14" r="3.4" fill="#d97706"/></svg>`;

export function mountTetBanner(host, { isTet, onToggleTet }) {
  if (!host || location.hash.startsWith('#/lam-bai/')) return;
  try { if (localStorage.getItem('edumax-tet-hide-v2') === '1') return; } catch { }
  const days = tetDaysLeft();
  if (days === null) return;
  let bar = $('.tet-bar', host);
  if (bar) bar.remove();
  bar = document.createElement('div');
  bar.className = 'tet-bar';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', tStr('pro.tet_label'));
  const msg = days > 0 ? t('pro.tet_countdown', { days }) : t('pro.tet_now');
  put(bar, html`<div class="tet-bar-in">${raw(LANTERN_SVG)}<div class="tet-bar-tx"><b>${t('pro.tet_title')}</b><span>${msg}</span></div>${raw(BLOSSOM_SVG)}<div class="tet-bar-acts"><button type="button" class="btn min tet-btn" data-tet="toggle">${isTet() ? t('pro.tet_off') : t('pro.tet_on')}</button><button type="button" class="ic tet-x" data-tet="close" aria-label="${t('common.close')}">×</button></div></div>`);
  bar.addEventListener('click', e => {
    const b = e.target.closest('[data-tet]');
    if (!b) return;
    if (b.dataset.tet === 'close') {
      try { localStorage.setItem('edumax-tet-hide-v2', '1'); } catch { }
      bar.remove();
    } else if (b.dataset.tet === 'toggle') {
      onToggleTet?.();
    }
  });
  host.prepend(bar);
}

/* ---------- 2. Đồng hồ tập trung Pomodoro ---------- */
const POMO_MODES = [
  { key: 'focus', min: 25, label: 'pro.pomo_focus' },
  { key: 'short', min: 5, label: 'pro.pomo_short' },
  { key: 'long', min: 15, label: 'pro.pomo_long' },
];
const todayKey = () => {
  const d = new Date(Date.now() + 7 * 36e5);
  return 'edumax-pomo-' + d.toISOString().slice(0, 10);
};
const getDoneCount = () => { try { return Number(localStorage.getItem(todayKey()) || 0); } catch { return 0; } };
const incDoneCount = () => { const n = getDoneCount() + 1; try { localStorage.setItem(todayKey(), String(n)); } catch { } return n; };

const P = { mode: 'focus', total: 25 * 60, left: 25 * 60, running: false, timer: null, dlg: null };
const fmtMMSS = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

function updatePomoBadge() {
  const pill = $('#pomoPill');
  if (!pill) return;
  if (P.running || P.left < P.total) {
    pill.hidden = false;
    pill.textContent = fmtMMSS(P.left);
    pill.classList.toggle('run', P.running);
  } else {
    pill.hidden = true;
  }
}

function renderPomoBody() {
  if (!P.dlg) return;
  const bd = $('.bd', P.dlg);
  if (!bd) return;
  const pct = P.total ? Math.max(0, Math.min(1, (P.total - P.left) / P.total)) : 0;
  const C = 2 * Math.PI * 58;
  const off = (C * (1 - pct)).toFixed(2);
  const done = getDoneCount();
  put(bd, html`
    <div class="seg pomo-modes">${POMO_MODES.map(m => html`<button type="button" data-a="mode" data-k="${m.key}" aria-pressed="${P.mode === m.key}">${t(m.label)} (${m.min}')</button>`)}</div>
    <div class="pomo-clock">
      <svg viewBox="0 0 140 140" class="pomo-ring" aria-hidden="true">
        <circle cx="70" cy="70" r="58" class="pomo-bg"/>
        <circle cx="70" cy="70" r="58" class="pomo-fg" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${off}"/>
      </svg>
      <div class="pomo-time"><b>${fmtMMSS(P.left)}</b><small class="mut">${t(POMO_MODES.find(m => m.key === P.mode)?.label || 'pro.pomo_focus')}</small></div>
    </div>
    <div class="row pomo-acts">
      <button type="button" class="btn pri" data-a="toggle">${P.running ? t('pro.pomo_pause') : t('pro.pomo_start')}</button>
      <button type="button" class="btn" data-a="reset">${t('pro.pomo_reset')}</button>
    </div>
    <p class="mut sm" style="text-align:center;margin-top:12px">${t('pro.pomo_done_today', { count: done })}</p>
  `);
}

function tickPomo() {
  if (!P.running) return;
  if (P.left > 0) {
    P.left--;
    updatePomoBadge();
    renderPomoBody();
    return;
  }
  P.running = false;
  clearInterval(P.timer); P.timer = null;
  if (P.mode === 'focus') {
    const n = incDoneCount();
    toast(tStr('pro.pomo_finish_focus', { count: n }));
  } else {
    toast(tStr('pro.pomo_finish_break'));
  }
  updatePomoBadge();
  renderPomoBody();
}

export function openPomodoro() {
  if (P.dlg) { P.dlg.close(); P.dlg = null; }
  P.dlg = modal({
    title: tStr('pro.pomo_title'),
    cancel: tStr('common.close'),
    ok: null,
    body: html`<div class="pomo-wrap"></div>`,
    acts: {
      mode: b => {
        const m = POMO_MODES.find(x => x.key === b.dataset.k);
        if (!m) return;
        P.running = false; clearInterval(P.timer); P.timer = null;
        P.mode = m.key; P.total = m.min * 60; P.left = P.total;
        updatePomoBadge(); renderPomoBody();
      },
      toggle: () => {
        if (P.running) {
          P.running = false; clearInterval(P.timer); P.timer = null;
        } else {
          if (P.left <= 0) P.left = P.total;
          P.running = true;
          P.timer = setInterval(tickPomo, 1000);
        }
        updatePomoBadge(); renderPomoBody();
      },
      reset: () => {
        P.running = false; clearInterval(P.timer); P.timer = null;
        P.left = P.total;
        updatePomoBadge(); renderPomoBody();
      },
    },
  });
  P.dlg.addEventListener('close', () => { P.dlg = null; });
  renderPomoBody();
}

export function syncPomoBadge() { updatePomoBadge(); }

/* ---------- 3. Sổ tay ghi chú nhanh (lưu cục bộ theo tài khoản) ---------- */
const noteKey = () => 'edumax-notes-' + (st.me?.id || 'guest');

export function openQuickNotes() {
  let saved = '';
  try { saved = localStorage.getItem(noteKey()) || ''; } catch { }
  const dlg = modal({
    title: tStr('pro.notes_title'),
    wide: true,
    cancel: tStr('common.close'),
    ok: null,
    body: html`
      <p class="mut sm">${t('pro.notes_sub')}</p>
      <textarea id="proNotes" rows="10" placeholder="${t('pro.notes_ph')}">${saved}</textarea>
      <div class="row sp mt">
        <small class="mut" id="proNotesStat"></small>
        <div class="row">
          <button type="button" class="btn min" data-a="cp">${t('pro.notes_copy')}</button>
          <button type="button" class="btn min" data-a="dl">${t('pro.notes_export')}</button>
          <button type="button" class="btn min dan" data-a="clr">${t('pro.notes_clear')}</button>
        </div>
      </div>`,
    acts: {
      cp: () => { const v = $('#proNotes', dlg)?.value || ''; if (!v) return; copy(v, tStr('pro.notes_copied')); },
      dl: () => {
        const v = $('#proNotes', dlg)?.value || '';
        const d = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
        save(`edumax-ghi-chu-${d}.txt`, v, 'text/plain;charset=utf-8');
      },
      clr: () => {
        const ta = $('#proNotes', dlg);
        if (!ta) return;
        ta.value = '';
        try { localStorage.removeItem(noteKey()); } catch { }
        updStat();
        toast(tStr('pro.notes_cleared'));
      },
    },
  });
  const ta = $('#proNotes', dlg), stat = $('#proNotesStat', dlg);
  const updStat = () => {
    if (!ta || !stat) return;
    const words = ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0;
    stat.textContent = tStr('pro.notes_stat', { words, chars: ta.value.length });
  };
  if (ta) ta.addEventListener('input', () => {
    try { localStorage.setItem(noteKey(), ta.value); } catch { }
    updStat();
  });
  updStat();
}
