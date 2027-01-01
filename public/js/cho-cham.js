/* ---------- Trang "Chờ chấm" — phần A: danh sách bài chờ (28/12) ----------
 * Một nguồn số duy nhất: API pendingGrading (server/api.mjs) — cùng hàm
 * với thẻ lớp, Tổng quan và menu, nên số trên thẻ luôn bằng số dòng ở
 * đây. Phần A CHỈ liệt kê và gợi ý thứ tự chấm: máy không tự cho điểm;
 * "gợi ý" = hướng dẫn chấm hoặc bảng tiêu chí đã gắn sẵn cho câu chờ
 * (cờ flags.sugg do máy chủ tính), giáo viên duyệt mới thành điểm thật.
 * Wiring: app.js import * as CC from './cho-cham.js'; route /cho-cham
 * -> CC.choCham ('ta'); menu ['/cho-cham', 'check', 'nav.pending_grading']
 * vào NAV.t; shell() gọi refreshChoChamBadge() (chỉ giáo viên/quản trị).
 * Mọi chuỗi giao diện qua t()/tStr() — không viết chữ Việt cứng trong file
 * này (test i18n quét public/js). */
import { $, $$, api, html, put, empty, dt, seg, opts, fold, ic, esc, gentleOn, modal, toast, guard } from './core.js';
/* --- Chấm hàng loạt P2 (30/12): nút "Chấm tất cả theo gợi ý" mở bảng xem trước. --- */
import { openBulkGrade } from './bulk-grade.js';
import { t, tStr, fmtNum } from './i18n.js';
import { mountBulkBatches } from './bulk-batches.js'; /* --- Chấm hàng loạt (phần 3, 30/12): mục "Đợt chấm" --- */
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

/* --- Phòng chấm (phần B, 28/12): nút "Chấm" mở phòng chấm thay vì trang kết
 *  quả / trang chấm cũ — cùng một luồng nháp → duyệt → công bố cho cả hai
 *  loại bài. Trang chấm cũ (#/cham/…, #/tu-luan/…/cham/…) vẫn giữ nguyên
 *  cho các đường khác (giám sát kỳ thi, trang tự luận). --- */
const hrefOf = it => it.kind === 'attempt'
  ? `#/cho-cham/cham/attempt/${it.id}?from=cho-cham&qid=${it.first_qid}`
  : `#/cho-cham/cham/essay/${it.id}?from=cho-cham&qid=${it.first_qid}${it.round ? `&vong=${it.round}` : ''}`;
const subOf = it => it.kind === 'attempt'
  ? (it.set_title && it.set_title !== it.title ? it.set_title : it.exam_title || '')
  : it.round ? t('cho_cham.resub_round', { n: it.round }) : '';
const assignKey = it => it.kind + ':' + (it.kind === 'attempt' ? it.contest_id : it.essay_id);
const OLD_MS = 3 * 864e5; // chờ trên 3 ngày: nhãn "Nên chấm trước"

/* --- Cá heo cầm bút (SVG tự vẽ, không emoji): đầu trang. Bản nghỉ ngơi
 * dùng mắt nhắm + bong bóng thay cho mắt mở. --- */
const dolphin = rest => html`<svg class="cc-dolphin" viewBox="0 0 120 96" aria-hidden="true" focusable="false"><path fill="var(--p)" d="M6 58 C18 30 46 20 74 28 C94 34 108 46 112 56 C106 62 94 62 86 58 C78 70 58 76 40 71 C24 66 10 66 6 58 Z"/><path fill="var(--pd)" d="M50 30 C50 18 58 12 64 20 C62 28 56 32 50 30 Z"/><path fill="var(--p)" d="M106 50 C114 42 121 45 116 53 C118 58 111 61 106 56 Z"/><path fill="#fff" opacity=".35" d="M14 58 C26 66 44 68 58 62 C48 70 30 70 16 63 Z"/><path fill="var(--pd)" d="M58 62 C62 70 70 72 74 66 C68 62 62 60 58 62 Z"/>${rest
  ? html`<path d="M86 40 Q90 43 94 40" fill="none" stroke="#123" stroke-width="2" stroke-linecap="round"/><circle cx="20" cy="14" r="3" fill="var(--p)" opacity=".45"/><circle cx="30" cy="7" r="2" fill="var(--p)" opacity=".45"/><circle cx="11" cy="22" r="2" fill="var(--p)" opacity=".45"/>`
  : html`<circle cx="90" cy="40" r="3.2" fill="#123"/><circle cx="91" cy="39" r="1.1" fill="#fff"/><path d="M98 50 Q102 53 106 50" fill="none" stroke="#123" stroke-width="2" stroke-linecap="round"/><g transform="rotate(28 96 68)"><rect x="93" y="58" width="7" height="22" rx="2.5" fill="var(--acc)"/><rect x="93" y="58" width="7" height="5" rx="2.5" fill="#fff" opacity=".55"/><path d="M93 80 L96.5 88 L100 80 Z" fill="#123"/></g>`}</svg>`;

/* Thời gian tương đối: "3 giờ trước" — luôn qua từ điển (số ít/số nhiều). */
const rel = ts => {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return tStr('cho_cham.rel_just_now');
  const m = Math.floor(s / 60);
  if (m < 60) return tStr('cho_cham.rel_minutes', { count: m });
  const h = Math.floor(m / 60);
  if (h < 24) return tStr('cho_cham.rel_hours', { count: h });
  return tStr('cho_cham.rel_days', { count: Math.floor(h / 24) });
};

export async function choCham(m, a, qs) {
  const F = { c: qs?.get('class') || '', k: 'all', q: '', assign: '', view: 'assign', img: false, late: false, sugg: false, review: false, sort: 'old' };
  put(m, html`<div class="cc" aria-busy="true"><div class="cc-hero card"><div class="sk" style="height:96px"></div></div><div class="sk" style="height:92px"></div><div class="sk"></div><div class="sk"></div></div>`);
  const [d, classes] = await Promise.all([api('pendingGrading'), api('classes')]);
  refreshChoChamBadge(true);
  const stats = d.stats || { gradedToday: 0, paceMin: null };
  const total = d.total, doneToday = stats.gradedToday || 0;
  /* Ước tính thời gian từ tốc độ chấm thật (phút/bài đo từ nhật ký chấm);
   * chưa đo được thì ẩn hẳn phần thời gian. */
  const est = () => {
    const p = stats.paceMin;
    if (!p || !total) return '';
    const mins = Math.max(1, Math.round(total * p));
    if (mins < 60) return tStr('cho_cham.hero_time_min', { minutes: mins });
    const h = Math.floor(mins / 60), mm = mins % 60;
    return mm ? tStr('cho_cham.hero_time_hour', { hours: h, minutes: mm }) : tStr('cho_cham.hero_time_hours', { hours: h });
  };
  const byOld = (x, y) => x.submitted - y.submitted;
  const sortList = list => {
    const l = [...list];
    if (F.sort === 'new') return l.sort((x, y) => y.submitted - x.submitted);
    if (F.sort === 'name') return l.sort((x, y) => String(x.student.name).localeCompare(String(y.student.name), 'vi'));
    return l.sort(byOld);
  };
  const filtered = list => list.filter(it => {
    if (F.c && !it.classes.some(c => c.id === F.c)) return false;
    if (F.assign && assignKey(it) !== F.assign) return false;
    if (F.k !== 'all' && it.kind !== F.k) return false;
    const fl = it.flags || {};
    if (F.img && !fl.img) return false;
    if (F.late && !fl.late) return false;
    if (F.sugg && !fl.sugg) return false;
    if (F.review && !fl.review) return false;
    if (F.q && !fold(`${it.student.name} ${it.student.username} ${it.title} ${it.set_title || ''} ${it.exam_title || ''}`).includes(fold(F.q))) return false;
    return true;
  });
  const chip = (k, key) => html`<button type="button" class="cc-chip" data-a="chip" data-k="${k}" aria-pressed="${!!F[k]}">${t(key)}</button>`;
  const badges = it => {
    const fl = it.flags || {}, old = Date.now() - it.submitted > OLD_MS;
    return html`${it.round > 1 ? html`<span class="cc-badge">${t('cho_cham.round', { n: it.round })}</span>` : ''}${fl.img ? html`<span class="cc-badge img">${ic('img')}${t('cho_cham.badge_image')}</span>` : ''}${fl.formula ? html`<span class="cc-badge fx">∑ ${t('cho_cham.badge_formula')}</span>` : ''}${fl.code ? html`<span class="cc-badge code">${ic('code')}${t('cho_cham.badge_code')}</span>` : ''}${fl.late ? html`<span class="cc-badge late">${t('cho_cham.badge_late')}</span>` : ''}${fl.review ? html`<span class="cc-badge review">${t('cho_cham.badge_review')}</span>` : ''}${old ? html`<span class="cc-badge old">${t('cho_cham.old_first')}</span>` : ''}`;
  };
  const studentCards = list => html`<div class="cc-grid">${list.map(it => html`<article class="card cc-card"><a class="cc-who" href="${hrefOf(it)}"><span class="avt-cell">${avatarHtml(it.student.avatar, 40)}<span><b>${it.student.name}</b><small>${it.student.username}</small></span></span></a><a class="cc-title" href="${hrefOf(it)}">${it.title}</a>${subOf(it) ? html`<small class="mut">${subOf(it)}</small>` : ''}<p class="cc-meta"><b class="cc-num">${t('cho_cham.pending_q', { count: it.pending })}</b><span class="mut"> · ${it.classes.map(c => c.name).join(', ')}</span></p><p class="mut sm">${t('cho_cham.submitted_ago', { time: rel(it.submitted) })}</p><div class="cc-badges">${badges(it)}</div><div class="cc-foot"><a class="btn min pri" href="${hrefOf(it)}">${t('cho_cham.grade')}</a></div></article>`)}</div>`;
  const assignCards = list => {
    const map = new Map();
    for (const it of list) for (const c of it.classes) {
      const k = assignKey(it) + ':' + c.id;
      let g = map.get(k);
      if (!g) { g = { key: k, kind: it.kind, aid: it.kind === 'attempt' ? it.contest_id : it.essay_id, title: it.title, classId: c.id, className: c.name, items: [] }; map.set(k, g); }
      g.items.push(it);
    }
    let groups = [...map.values()];
    if (F.sort === 'new') groups.sort((x, y) => Math.max(...y.items.map(i => i.submitted)) - Math.max(...x.items.map(i => i.submitted)));
    else if (F.sort === 'name') groups.sort((x, y) => String(x.title).localeCompare(String(y.title), 'vi'));
    else groups.sort((x, y) => Math.min(...x.items.map(i => i.submitted)) - Math.min(...y.items.map(i => i.submitted)));
    return html`<div class="cc-grid">${groups.map(g => {
      const srv = (d.groups || []).find(x => x.kind === g.kind && x.id === g.aid && x.classId === g.classId);
      const tot = srv?.total ?? g.items.length, done = srv?.graded ?? 0, suggN = g.items.filter(i => i.flags?.sugg).length;
      const first = [...g.items].sort(byOld)[0], pct = tot ? Math.round(done / tot * 100) : 0;
      return html`<article class="card cc-card"><h3 class="cc-atitle" title="${g.title}">${g.title}</h3><p class="mut sm">${g.className}</p><div class="cc-prog"><div class="prog" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${t('cho_cham.graded_of', { done, total: tot })}"><i style="width:${pct}%"></i></div><span class="cc-num">${t('cho_cham.graded_of', { done, total: tot })}</span></div>${suggN ? html`<p><span class="cc-badge sugg">${t('cho_cham.has_sugg', { count: suggN })}</span></p>` : ''}<div class="cc-foot"><span class="mut sm">${t('cho_cham.card_pending', { count: g.items.length })}</span><a class="btn min pri" href="${hrefOf(first)}">${t('cho_cham.next')}</a></div></article>`;
    })}</div>`;
  };
  /* --- Chờ chấm C: nhóm riêng "Đã nhập điểm, chờ duyệt" — bài đã nhập đủ
   *  điểm nháp, chỉ còn bấm duyệt. Chọn nhiều bài rồi duyệt một lượt; mỗi
   *  bài hiện danh sách câu + điểm trước khi xác nhận (API xem trước). --- */
  const reviewCards = list => html`<div class="cc-grid">${list.map(it => html`<article class="card cc-card"><label class="cc-check"><input type="checkbox" data-review data-k="${it.kind}" data-id="${it.id}" aria-label="${t('cho_cham.batch_approve')}"><span class="avt-cell">${avatarHtml(it.student.avatar, 40)}<span><b>${it.student.name}</b><small>${it.student.username}</small></span></span></label><a class="cc-title" href="${hrefOf(it)}">${it.title}</a>${subOf(it) ? html`<small class="mut">${subOf(it)}</small>` : ''}<p class="cc-meta"><b class="cc-num">${t('cho_cham.review_done', { done: it.done, total: it.total_q })}</b><span class="mut"> · ${it.classes.map(c => c.name).join(', ')}</span></p><div class="cc-badges">${badges(it)}</div><div class="cc-foot"><a class="btn min pri" href="${hrefOf(it)}">${t('cho_cham.grade')}</a></div></article>`)}</div>`;
  const rowsHtml = (list, isLeft) => list.map(it => html`<tr><td class="t0"><a href="${hrefOf(it)}"><span class="avt-cell">${avatarHtml(it.student.avatar, 32)}<span><b>${it.student.name}</b><small>${it.student.username}</small></span></span></a></td><td>${it.classes.map(c => c.name).join(', ')}${isLeft ? html`<br><small class="mut">${it.current_classes?.length ? t('cho_cham.left_now', { classes: esc(it.current_classes.join(', ')) }) : t('cho_cham.left_noclass')}</small>` : ''}</td><td class="t0"><a class="t" href="${hrefOf(it)}">${it.title}</a>${subOf(it) ? html`<small>${subOf(it)}</small>` : ''}</td><td class="n"><b>${it.pending}</b></td><td>${dt(it.submitted)}</td><td><a class="btn min pri" href="${hrefOf(it)}">${t('cho_cham.grade')}</a></td></tr>`);
  const leftTableHtml = list => html`<div class="card flat"><div class="tw"><table><thead><tr><th>${t('cho_cham.col_student')}</th><th>${t('cho_cham.col_class')}</th><th>${t('cho_cham.col_assignment')}</th><th class="n">${t('cho_cham.col_pending')}</th><th>${t('cho_cham.col_submitted')}</th><th></th></tr></thead><tbody>${rowsHtml(list, true)}</tbody></table></div></div>`;
  const ring = (done, tot) => {
    const frac = tot ? done / tot : 1, C = 2 * Math.PI * 30, pct = Math.round(frac * 100);
    return html`<div class="cc-ring-cell" role="img" aria-label="${t('cho_cham.ring_done', { done, total: tot })}"><div class="cc-ring"><svg viewBox="0 0 76 76" aria-hidden="true"><circle cx="38" cy="38" r="30" fill="none" stroke="var(--soft)" stroke-width="7"/><circle cx="38" cy="38" r="30" fill="none" stroke="var(--ok)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(frac * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 38 38)"/></svg><b class="cc-num">${pct}%</b></div><small class="cc-ring-cap">${t('cho_cham.ring_label')}</small></div>`;
  };
  const renderMain = () => {
    const list = sortList(filtered(d.items)).filter(it => it.state !== 'review'); // --- Chờ chấm C: bài chờ duyệt nằm ở nhóm riêng bên dưới, không trộn vào đây ---
    const reviewList = sortList(filtered(d.review || []));
    const first = [...list].sort(byOld)[0], firstSugg = [...d.items].sort(byOld).find(i => i.flags?.sugg);
    const startBtn = $('#ccStart'), suggBtn = $('#ccSugg');
    if (startBtn) { if (first) { startBtn.href = hrefOf(first); startBtn.removeAttribute('aria-disabled'); } else { startBtn.removeAttribute('href'); startBtn.setAttribute('aria-disabled', 'true'); } }
    if (suggBtn) { if (firstSugg) { suggBtn.href = hrefOf(firstSugg); suggBtn.removeAttribute('aria-disabled'); } else { suggBtn.removeAttribute('href'); suggBtn.setAttribute('aria-disabled', 'true'); suggBtn.title = tStr('cho_cham.no_suggested'); } }
    put($('#ccMain'), list.length ? (F.view === 'assign' ? assignCards(list) : studentCards(list))
      : (d.items.length || d.left.length ? empty(t('cho_cham.empty_filter'), '')
        : html`<div class="cc-empty card">${dolphin(true)}<h3>${t('cho_cham.empty_all')}</h3><p>${t('cho_cham.empty_all_sub')}</p></div>`));
    const left = filtered(d.left);
    put($('#ccLeft'), d.left.length ? html`<h2 class="mt" id="ccLeftTitle">${t('cho_cham.left_title')} (${left.length})</h2><p class="mut sm">${t('cho_cham.left_sub')}</p>${left.length ? leftTableHtml(left) : html`<p class="mut">${t('cho_cham.empty_filter')}</p>`}` : '');
    put($('#ccReview'), reviewList.length ? html`<section class="card cc-review"><h2>${t('cho_cham.review_title')} (${reviewList.length})</h2><p class="mut sm">${t('cho_cham.review_sub', { count: reviewList.length })}</p>${reviewCards(reviewList)}<div class="row"><button type="button" class="btn pri" data-a="batch">${t('cho_cham.batch_approve')}</button></div></section>` : '');
    refreshBatches(); // mục "Đợt chấm" theo đúng bộ lọc lớp/bài đang chọn
  };
  /* --- Chấm hàng loạt (phần 3, 30/12): mục "Đợt chấm" — gắn sau khi trang
   *  đã vẽ xong; renderMain() gọi lại refreshBatches() mỗi lần đổi lọc. --- */
  let refreshBatches = () => {};
  const assignOpts = [['', t('cho_cham.filter_all_assignments')], ...[...new Map(d.items.map(it => [assignKey(it), it.title])).entries()].map(([k, v]) => [k, v])];
  const heroLine = tStr('cho_cham.hero_left', { count: total }) + (est() ? ', ' + est() : '');
  put(m, html`<div class="cc"><nav class="crumb" aria-label="${t('core.breadcrumb')}"><a href="#/">${t('nav.dashboard')}</a></nav>
  <section class="cc-hero card" aria-labelledby="ccTitle">${dolphin(false)}<div class="grow"><h1 id="ccTitle">${t('cho_cham.title')}</h1><p>${heroLine}</p><p class="mut sm">${t('cho_cham.sugg_note')}</p><div class="row cc-hero-acts"><a class="btn pri" id="ccStart" href="#">${t('cho_cham.start')}</a><a class="btn" id="ccSugg" href="#">${t('cho_cham.grade_suggested')}</a><button type="button" class="btn" data-a="bulk">${t('bulk.open')}</button><button type="button" class="btn min" data-g="gentle" aria-pressed="${gentleOn()}">${t('cho_cham.gentle')}</button></div></div></section>
  <section class="cc-stats" aria-label="${t('cho_cham.title')}">
    <div class="card cc-stat"><span class="cc-stat-n amber cc-num">${total}</span><span>${t('cho_cham.stat_pending')}</span></div>
    <div class="card cc-stat"><span class="cc-stat-n green cc-num">${doneToday}</span><span>${t('cho_cham.stat_today')}</span></div>
    <div class="card cc-stat"><span class="cc-stat-n blue cc-num">${stats.oldest ? rel(stats.oldest) : '—'}</span><span>${t('cho_cham.stat_oldest')}</span></div>
    <div class="card cc-stat cc-ring-wrap">${ring(doneToday, doneToday + total)}</div>
  </section>
  <div class="card cc-filters"><div class="row" style="flex-wrap:wrap;gap:8px">${seg([['assign', t('cho_cham.view_assignment')], ['student', t('cho_cham.view_student')]], F.view, 'view')}
  <label class="f" style="min-width:150px"><span>${t('cho_cham.filter_class')}</span><select data-change="flt" name="c">${opts([['', t('cho_cham.filter_all_classes')], ...classes.map(c => [c.id, c.name])], F.c)}</select></label>
  <label class="f" style="min-width:150px"><span>${t('cho_cham.filter_assignment')}</span><select data-change="assign" name="assign">${opts(assignOpts, F.assign)}</select></label>
  ${seg([['all', t('cho_cham.kind_all')], ['attempt', t('cho_cham.kind_attempt')], ['essay', t('cho_cham.kind_essay')]], F.k, 'kind')}
  <label class="f" style="min-width:130px"><span>${t('cho_cham.sort')}</span><select data-change="sort" name="sort">${opts([['old', t('cho_cham.sort_old')], ['new', t('cho_cham.sort_new')], ['name', t('cho_cham.sort_name')]], F.sort)}</select></label>
  <label class="f grow" style="min-width:170px"><span>${t('cho_cham.search_ph')}</span><input type="search" name="q" data-input="q" aria-label="${t('cho_cham.search_ph')}"></label></div>
  <div class="row cc-chips" style="flex-wrap:wrap;gap:8px;margin-top:10px">${chip('img', 'cho_cham.filter_image')}${chip('late', 'cho_cham.filter_late')}${chip('sugg', 'cho_cham.filter_sugg')}${chip('review', 'cho_cham.filter_review')}</div></div>
  <div id="ccReview"></div><div id="ccBatches"></div><div id="ccMain"></div><div id="ccLeft"></div></div>`);
  renderMain();
  const batchAid = () => { const p = (F.assign || '').split(':'); return p.length === 2 ? p[1] : ''; };
  refreshBatches = mountBulkBatches($('#ccBatches'), () => ({ class_id: F.c || '', assignment_id: batchAid() }));
  if (qs?.get('left') === '1') setTimeout(() => $('#ccLeftTitle')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  const pressIn = b => $$('button', b.closest('.seg')).forEach(x => x.setAttribute('aria-pressed', x === b));
  /* --- Chờ chấm C: duyệt hàng loạt — xem trước từng bài + từng câu rồi
   *  mới xác nhận; bài còn thiếu điểm bị bỏ qua kèm lý do, không duyệt ẩu. --- */
  const batchApprove = async () => {
    const picks = $$('input[data-review]:checked').map(c => ({ kind: c.dataset.k, ref_id: c.dataset.id }));
    if (!picks.length) { toast(tStr('cho_cham.batch_none'), true); return; }
    const prev = await api('approvePreview', { items: picks });
    modal({
      title: tStr('cho_cham.batch_title'), wide: true,
      body: html`<div>${prev.items.map(w => html`<div class="card flat"><b>${w.student.name}</b> · ${w.title} · ${t('cho_cham.review_done', { done: w.done, total: w.total })}${w.state === 'review' ? '' : html` · <span class="tag warn">${t('cho_cham.batch_missing')}</span>`}<ul>${w.questions.map(q => html`<li>${t('cho_cham.batch_q', { n: q.no })}: ${q.points === null ? '—' : fmtNum(q.points)} / ${fmtNum(q.max)}${q.fromDraft ? html` (${t('cho_cham.batch_draft')})` : ''}</li>`)}</ul></div>`)}</div>`,
      okText: tStr('cho_cham.batch_approve'),
      ok: async () => {
        const r = await api('approveBatch', { items: picks });
        toast(tStr('cho_cham.batch_done', { n: r.approved.length }) + (r.skipped.length ? ' ' + tStr('cho_cham.batch_skipped', { n: r.skipped.length }) : ''));
        dispatchEvent(new Event('edumax-cho-cham'));
        await choCham(m, a, qs); // tải lại toàn bộ trang (số liệu + hero + nhóm)
      },
    });
  };
  return {
    batch: () => guard(batchApprove),
    /* --- Chấm hàng loạt P2: phạm vi = bộ lọc hiện tại (lớp / đề / toàn bộ
     *  đang lọc); duyệt xong thì tải lại toàn bộ trang. --- */
    bulk: async () => {
      const [k, aid] = F.assign ? F.assign.split(':') : [null, null];
      const r = await openBulkGrade({ kind: k || null, assignmentId: aid || null, classId: F.c || null, qid: null });
      if (r?.approved) await choCham(m, a, qs);
    },
    flt: b => { F.c = b.value; renderMain(); },
    assign: b => { F.assign = b.value; renderMain(); },
    sort: b => { F.sort = b.value; renderMain(); },
    kind: b => { F.k = b.dataset.k; pressIn(b); renderMain(); },
    view: b => { F.view = b.dataset.k; pressIn(b); renderMain(); },
    chip: b => { const k = b.dataset.k; F[k] = !F[k]; b.setAttribute('aria-pressed', String(F[k])); renderMain(); },
    q: b => { F.q = b.value; renderMain(); },
  };
}
