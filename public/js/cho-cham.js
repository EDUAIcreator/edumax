/* ---------- Trang "Chờ chấm" (27/12, sửa lỗi đếm sai 10:12) ----------
 * Một nguồn số duy nhất: API pendingGrading (server/api.mjs) — cùng hàm
 * với thẻ lớp, Tổng quan và menu, nên số trên thẻ luôn bằng số dòng ở
 * đây. Wiring (xem .preview/cho-cham/WIRING.md): app.js import * as CC
 * from './cho-cham.js'; route /cho-cham -> CC.choCham ('ta'); menu thêm
 * ['/cho-cham', 'check', 'nav.pending_grading'] vào NAV.t (NAV.a kế
 * thừa); shell() gọi refreshChoChamBadge() sau installBell() (chỉ giáo
 * viên/quản trị). */
import { $, $$, api, html, put, head, empty, dt, seg, opts, fold } from './core.js';
import { t } from './i18n.js';
import { avatarHtml } from './avatar.js';

/* --- Huy hiệu số trên mục menu "Chờ chấm": ẩn khi bằng 0. Giáo viên chấm
 * xong ở trang khác thì trang đó phát sự kiện edumax-cho-cham để huy hiệu
 * giảm ngay (xem exam.js, student.js, rubrics.js). --- */
let badgeCache = null, badgeAt = 0, badgeBusy = null;
const applyBadge = n => {
  const a = document.querySelector('nav a[href="#/cho-cham"]');
  if (!a) return;
  let b = a.querySelector('.nav-count');
  if (!n) { b?.remove(); return; }
  if (!b) { b = document.createElement('span'); b.className = 'nav-count'; a.append(b); }
  b.textContent = n > 99 ? '99+' : String(n);
};
export async function refreshChoChamBadge(force = false) {
  if (!force && badgeCache !== null && Date.now() - badgeAt < 30000) return applyBadge(badgeCache);
  if (badgeBusy) return badgeBusy;
  badgeBusy = (async () => {
    try { const d = await api('pendingGrading'); badgeCache = d.total; badgeAt = Date.now(); applyBadge(d.total); }
    catch { /* huy hiệu chỉ là tiện ích; trang Chờ chấm vẫn là nguồn đúng */ }
    finally { badgeBusy = null; }
  })();
  return badgeBusy;
}
addEventListener('edumax-cho-cham', () => refreshChoChamBadge(true));

const hrefOf = it => it.kind === 'attempt'
  ? `#/ket-qua/${it.id}?focus=pending&from=cho-cham`
  : it.round ? `#/tu-luan/${it.id}/cham/${it.first_qid}?vong=${it.round}&from=cho-cham`
  : `#/tu-luan/${it.essay_id}?sub=${it.id}&from=cho-cham`;
const subOf = it => it.kind === 'attempt'
  ? (it.set_title && it.set_title !== it.title ? it.set_title : it.exam_title || '')
  : it.round ? t('cho_cham.resub_round', { n: it.round }) : '';

export async function choCham(m, a, qs) {
  const F = { c: qs?.get('class') || '', k: 'all', q: '' };
  const [d, classes] = await Promise.all([api('pendingGrading'), api('classes')]);
  refreshChoChamBadge(true);
  const filtered = list => list.filter(it => {
    if (F.c && !it.classes.some(c => c.id === F.c)) return false;
    if (F.k !== 'all' && it.kind !== F.k) return false;
    if (F.q && !fold(`${it.student.name} ${it.student.username} ${it.title} ${it.set_title || ''} ${it.exam_title || ''}`).includes(fold(F.q))) return false;
    return true;
  });
  const rowsHtml = (list, isLeft) => list.map(it => html`<tr><td class="t0"><a href="${hrefOf(it)}"><span class="avt-cell">${avatarHtml(it.student.avatar, 32)}<span><b>${it.student.name}</b><small>${it.student.username}</small></span></span></a></td><td>${it.classes.map(c => c.name).join(', ')}${isLeft ? html`<br><small class="mut">${it.current_classes?.length ? t('cho_cham.left_now', { classes: it.current_classes.join(', ') }) : t('cho_cham.left_noclass')}</small>` : ''}</td><td class="t0"><a class="t" href="${hrefOf(it)}">${it.title}</a>${subOf(it) ? html`<small>${subOf(it)}</small>` : ''}</td><td class="n"><b>${it.pending}</b></td><td>${dt(it.submitted)}</td><td><a class="btn min pri" href="${hrefOf(it)}">${t('cho_cham.grade')}</a></td></tr>`);
  const tableHtml = list => html`<div class="card flat"><div class="tw"><table><thead><tr><th>${t('cho_cham.col_student')}</th><th>${t('cho_cham.col_class')}</th><th>${t('cho_cham.col_assignment')}</th><th class="n">${t('cho_cham.col_pending')}</th><th>${t('cho_cham.col_submitted')}</th><th></th></tr></thead><tbody>${rowsHtml(list, false)}</tbody></table></div></div>`;
  const leftTableHtml = list => html`<div class="card flat"><div class="tw"><table><thead><tr><th>${t('cho_cham.col_student')}</th><th>${t('cho_cham.col_class')}</th><th>${t('cho_cham.col_assignment')}</th><th class="n">${t('cho_cham.col_pending')}</th><th>${t('cho_cham.col_submitted')}</th><th></th></tr></thead><tbody>${rowsHtml(list, true)}</tbody></table></div></div>`;
  const render = () => {
    const list = filtered(d.items);
    put($('#ccMain'), list.length ? tableHtml(list) : empty(d.items.length || d.left.length ? t('cho_cham.empty_filter') : t('cho_cham.empty_all'), d.items.length || d.left.length ? '' : t('cho_cham.empty_all_sub')));
    const left = filtered(d.left);
    put($('#ccLeft'), d.left.length ? html`<h2 class="mt" id="ccLeftTitle">${t('cho_cham.left_title')} (${left.length})</h2><p class="mut sm">${t('cho_cham.left_sub')}</p>${left.length ? leftTableHtml(left) : html`<p class="mut">${t('cho_cham.empty_filter')}</p>`}` : '');
  };
  put(m, html`${head(t('cho_cham.title'), t('cho_cham.sub'), '', [[t('nav.dashboard'), '#/']])}<div class="card"><div class="row" style="flex-wrap:wrap;gap:8px"><label class="f" style="min-width:160px"><span>${t('cho_cham.filter_class')}</span><select data-change="flt" name="c">${opts([['', t('cho_cham.filter_all_classes')], ...classes.map(c => [c.id, c.name])], F.c)}</select></label>${seg([['all', t('cho_cham.kind_all')], ['attempt', t('cho_cham.kind_attempt')], ['essay', t('cho_cham.kind_essay')]], F.k, 'kind')}<label class="f grow" style="min-width:180px"><span>${t('cho_cham.search_ph')}</span><input type="search" name="q" data-input="q" aria-label="${t('cho_cham.search_ph')}"></label></div></div><div id="ccMain"></div><div id="ccLeft"></div>`);
  render();
  if (qs?.get('left') === '1') setTimeout(() => $('#ccLeftTitle')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  return {
    flt: b => { F.c = b.value; render(); },
    kind: b => { F.k = b.dataset.k; $$('.seg button').forEach(x => x.setAttribute('aria-pressed', x === b)); render(); },
    q: b => { F.q = b.value; render(); },
  };
}
