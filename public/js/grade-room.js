/* ---------- Phòng chấm (phần B, 28/12) ----------
 * Máy chỉ GỢI Ý điểm; giáo viên duyệt mới thành điểm thật; công bố rồi học
 * sinh mới thấy. Trang bare (không menu chính — route có cờ bare trong
 * app.js). Ba vùng: trái 220px (danh sách học sinh, thu gọn được), giữa (đề
 * thu gọn được + bài làm trên nền giấy trắng, chữ 17px), phải 340px đứng yên
 * (đáp án, thang điểm, gợi ý máy, ô điểm, nhận xét). Tự lưu nháp sau 1 giây;
 * mất mạng thì nháp nằm trên máy này và gửi lại khi có mạng; hai người cùng
 * mở một bài thì có cảnh báo khóa, cùng lưu một câu thì bản sau bị từ chối
 * (ver lạc quan), không ghi đè lặng lẽ. Mọi chuỗi giao diện qua t()/tStr(). */
import { $, $$, api, html, put, empty, seg, ic, esc, raw, rich, qimg, modal, toast, guard, onLeave } from './core.js';
/* --- Chấm hàng loạt P2 (30/12): nút mở bảng xem trước, phạm vi = câu đang mở. --- */
import { openBulkGrade } from './bulk-grade.js';
import { t, tStr, fmtScore, fmtNum, fmtTime, parseScore } from './i18n.js';
import { avatarHtml } from './avatar.js';
import { openGuideEditor } from './guide-editor.js'; /* --- Chấm hàng loạt P1 (30/12): sửa hướng dẫn chấm theo từng ý --- */

const STATUS = { pending: ['room.status_pending', 'amber'], draft: ['room.status_draft', 'blue'], review: ['room.status_awaiting', 'orange'], graded: ['room.status_graded', 'green'], published: ['room.status_published', 'green'] }; /* --- Chờ chấm C: trạng thái review = đã nhập đủ điểm, chỉ còn duyệt (cùng quy tắc máy chủ gradeStateOf). --- */
const quickSteps = max => { const step = max > 4 ? 0.5 : 0.25, out = []; for (let v = 0; v <= max + 1e-9; v = Math.round((v + step) * 100) / 100) out.push(v); if (out[out.length - 1] !== max) out.push(max); return out; };
const rubricTotal = q => q.rubric.criteria.reduce((a, c) => a + (q._levels?.[c.id] ? (c.levels.find(l => l.id === q._levels[c.id])?.pts || 0) : 0), 0) / 100;
const lsKey = (kind, ref, qid) => `gr-draft:${kind}:${ref}:${qid}`;
const lsRead = (kind, ref, qid) => { try { return JSON.parse(localStorage.getItem(lsKey(kind, ref, qid)) || 'null'); } catch { return null; } };
const lsWrite = (kind, ref, qid, v) => { try { localStorage.setItem(lsKey(kind, ref, qid), JSON.stringify(v)); } catch { } };
const lsClear = (kind, ref, qid) => { try { localStorage.removeItem(lsKey(kind, ref, qid)); } catch { } };

export async function gradeRoom(m, [kind, refId], qs) {
  const from = qs.get('from') || 'cho-cham';
  const backHash = from === 'cho-cham' ? '#/cho-cham' : '#/';
  const S = {
    kind, refId, mode: qs.get('mode') === 'question' ? 'question' : 'student',
    classId: qs.get('class') || '', anon: false, leftOpen: window.innerWidth > 1100, /* ≤1100px: panel trái là drawer cố định — mở sẵn sẽ che kín bài làm */
    d: null, qi: 0, saveT: null, saveState: 'saved', saveAt: null,
    lockT: null, viewer: null, conflictQ: null, restored: false,
  };
  /* --- Chờ chấm C: cờ rời phòng có chủ đích — khi giáo viên đã chọn "Để sau"
   *  (hoặc "Duyệt ngay") trong hộp rời phòng thì lần đổi hash đó KHÔNG được
   *  chặn lại bởi chính hộp hỏi rời phòng (leave() trả chuỗi → confirm → chặn). --- */
  let leaving = false;
  put(m, html`<div class="gr" aria-busy="true"><div class="gr-top sk" style="height:56px"></div><div class="sk" style="height:400px"></div></div>`);
  const loadWork = async (ref, keepQ = true) => {
    S.refId = ref;
    S.d = await api('gradeRoom', { kind: S.kind, ref_id: ref, class_id: S.classId });
    S.d.questions.forEach(q => {
      const dr = q.draft, ap = q.approved;
      const fromLevels = arr => Object.fromEntries((arr || []).map(p => [p.criterionId, p.levelId]));
      q._levels = dr?.levels ? fromLevels(dr.levels) : ap?.levels ? fromLevels(ap.levels) : {};
      q._points = dr?.points ?? ap?.points ?? null;
      q._comment = dr?.comment ?? ap?.comment ?? '';
      q._ver = dr?.ver ?? 0;
      q._saved = JSON.stringify({ p: q._points, l: q._levels, c: q._comment });
      q._hasDraft = !!dr;
      const stash = lsRead(S.kind, ref, q.id);
      if (!dr && stash && (stash.points !== null || stash.comment)) { q._points = stash.points; q._levels = stash.levels || {}; q._comment = stash.comment || ''; q._ver = stash.ver || 0; S.restored = true; }
    });
    if (!keepQ || S.qi >= S.d.questions.length) S.qi = 0;
    S.conflictQ = null;
    renderAll();
    /* Mở phòng từ trang Chờ chấm trên điện thoại: giáo viên đã cuộn xuống để
     * bấm nút Chấm; trình duyệt khôi phục lại vị trí cuộn cũ sau khi phòng
     * render xong (bấm chuột thật focus vào link rồi link bị gỡ khỏi DOM)
     * nên phòng mở ra đã ở giữa danh sách. Cuộn về đầu ngay và thêm một lần
     * sau 100ms để thắng lần khôi phục muộn đó; đổi em cũng về đầu phòng. */
    requestAnimationFrame(() => scrollTo(0, 0));
    setTimeout(() => scrollTo(0, 0), 100);
  };
  const curQ = () => S.d?.questions[S.qi];
  const dirty = q => JSON.stringify({ p: q._points, l: q._levels, c: q._comment }) !== q._saved;
  const anyDirty = () => S.d?.questions.some(dirty);
  /* --- Chờ chấm C: câu tự luận có bài làm mà chưa có điểm (câu trống tính
   *  0, không thiếu; tiêu chí chưa chọn đủ mức cũng tính là thiếu). --- */
  const missingEssayQs = () => S.d ? S.d.questions.map((q, i) => ({ q, i })).filter(({ q }) => {
    if (q.type !== 'essay' || !String(q.answer || '').trim()) return false;
    if (q.rubric) return Object.keys(q._levels).length < q.rubric.criteria.length;
    return q._points === null;
  }).map(({ i }) => i) : [];
  /* --- Chờ chấm C: câu đã nhập điểm nhưng chưa duyệt — nháp còn trên máy
   *  chủ, hoặc vừa sửa điểm chưa kịp lưu nháp (điểm khác điểm đã lưu). --- */
  const unapprovedQs = () => S.d ? S.d.questions.filter(q => q._points !== null && (q._hasDraft || (dirty(q) && q._points !== JSON.parse(q._saved).p))) : [];
  const essayPart = () => S.d ? Math.round(S.d.questions.filter(q => q.type === 'essay').reduce((a, q) => a + (q._points || 0), 0) * 100) / 100 : 0;
  const setSave = (state, at) => { S.saveState = state; S.saveAt = at || null; const el = $('#grSave'); if (el) { el.className = 'gr-save ' + state; el.textContent = state === 'saving' ? tStr('room.save_saving') : state === 'offline' ? tStr('room.save_offline') : state === 'conflict' ? tStr('room.save_conflict') : at ? tStr('room.save_saved', { time: fmtTime(at) }) : tStr('room.save_saved_idle'); } };
  const stashSave = q => lsWrite(S.kind, S.refId, q.id, { points: q._points, levels: q._levels, comment: q._comment, ver: q._ver, at: Date.now() });
  const doSave = async q => {
    if (!dirty(q)) return true;
    setSave('saving');
    try {
      const r = await api('saveGradeDraft', { kind: S.kind, ref_id: S.refId, qid: q.id, points: q.rubric ? undefined : q._points, levels: q.rubric ? q._levels : undefined, comment: q._comment, ver: q._ver });
      q._ver = r.ver; q._saved = JSON.stringify({ p: q._points, l: q._levels, c: q._comment }); q._hasDraft = true;
      lsClear(S.kind, S.refId, q.id);
      setSave('saved', Date.now());
      renderLeft(); renderTotal();
      return true;
    } catch (e) {
      if (e.errCode === 'grade_conflict') { S.conflictQ = q.id; setSave('conflict'); renderConflict(); return false; }
      if (e.net) { stashSave(q); setSave('offline'); return false; }
      setSave('saved', S.saveAt); toast(e.message || tStr('common.error'), true); return false;
    }
  };
  const scheduleSave = q => { clearTimeout(S.saveT); S.saveT = setTimeout(() => doSave(q), 1000); };
  const flushAll = async () => { for (const q of S.d.questions) if (dirty(q)) await doSave(q); };
  const setPoints = (q, p) => { q._points = p; renderRight(); renderTotal(); scheduleSave(q); };
  const setLevels = (q, crit, level) => { if (q._levels[crit] === level) delete q._levels[crit]; else q._levels[crit] = level; q._points = rubricTotal(q); renderRight(); renderTotal(); scheduleSave(q); };
  const applySugg = q => { if (!q.sugg || q.sugg.points === undefined || q.sugg.points === null) return false; if (q.rubric) return false; q._points = q.sugg.points; renderRight(); renderTotal(); scheduleSave(q); return true; };

  /* ---------- Hiển thị ---------- */
  const stBadge = it => { const [k, c] = STATUS[it.status] || STATUS.pending; return html`<span class="gr-st ${c}">${t(k)}${it.published ? ' · ' + tStr('room.status_published') : ''}</span>${it.review ? html`<span class="gr-st orange">${t('room.status_review')}</span>` : ''}`; };
  const renderLeft = () => {
    const el = $('#grLeft'); if (!el) return;
    put(el, html`<div class="gr-left-h"><b>${t('room.left_title')}</b><span class="mut sm">${S.d.queue.length}</span><button type="button" class="ic" data-a="collapse" aria-label="${tStr('room.collapse')}">${ic('x')}</button></div>
    <div class="gr-queue">${S.d.queue.map((it, i) => html`<button type="button" class="gr-q ${it.ref_id === S.refId ? 'on' : ''}" data-a="pick" data-i="${i}"><span class="avt-cell">${avatarHtml(it.avatar, 32)}<span class="gr-q-who"><b>${S.anon ? tStr('room.student_code', { n: i + 1 }) : it.name}</b><small>${S.anon ? '' : it.username}</small></span></span><span class="gr-q-st">${stBadge(it)}</span><span class="mut sm">${tStr('room.q_done', { done: it.done, total: it.total })}</span></button>`)}</div>`);
  };
  const answerHtml = q => {
    if (q.type === 'mc') return html`<p>${t('room.answer_given')}: <b>${q.answer === null || q.answer === undefined ? tStr('room.blank') : String.fromCharCode(65 + q.answer)}</b> · ${t('room.answer_key')}: <b>${q.key.answer === null || q.key.answer === undefined ? '—' : String.fromCharCode(65 + q.key.answer)}</b> · ${t('room.auto_points', { pts: fmtNum(q.sugg?.points ?? 0), max: fmtNum(q.max) })}</p>`;
    if (q.type === 'tf') return html`<p>${(q.options || []).map((o, i) => html`<span class="gr-tf">${'abcd'[i]}) ${q.answer?.[i] === true ? tStr('room.tf_true') : q.answer?.[i] === false ? tStr('room.tf_false') : tStr('room.blank')} · ${t('room.answer_key')}: ${q.key.answer?.[i] ? tStr('room.tf_true') : tStr('room.tf_false')}</span>`)} · ${t('room.auto_points', { pts: fmtNum(q.sugg?.points ?? 0), max: fmtNum(q.max) })}</p>`;
    if (q.type === 'short') return html`<p>${t('room.answer_given')}: <b lang="vi">${q.answer ?? tStr('room.blank')}</b> · ${t('room.answer_key')}: <b lang="vi">${q.key.answer ?? '—'}</b> · ${t('room.auto_points', { pts: fmtNum(q.sugg?.points ?? 0), max: fmtNum(q.max) })}</p>`;
    const txt = String(q.answer || '');
    return html`${txt.trim() ? rich(txt) : html`<p class="mut">${t('room.no_answer')}</p>`}${(q.images || []).map((id, i) => html`<figure class="gr-img"><img src="/file/${id}" alt="${tStr('room.img_alt', { n: i + 1 })}" data-a="viewimg" data-q="${q.id}" data-i="${i}" loading="lazy"><figcaption>${tStr('room.img_of', { i: i + 1, n: q.images.length })}</figcaption></figure>`)}`;
  };
  const questionCard = (q, i) => html`<article class="card gr-qcard" id="grq-${q.id}">
    <div class="row sp"><h2>${t('room.q', { n: i + 1 })} · ${t('core.type_' + q.type)} · ${t('room.max_points', { max: fmtNum(q.max) })}</h2><span>${q.sugg ? html`<span class="gr-st purple">${t('room.has_sugg')}</span>` : ''}${q._hasDraft ? html`<span class="gr-st blue">${t('room.status_draft')}</span>` : ''}${q.approved ? html`<span class="gr-st green">${t('room.status_graded')}</span>` : ''}</span></div>
    <details class="gr-qtext" open><summary>${t('room.show_q')}</summary>${rich(q.text)}${q.image ? qimg(q.image) : ''}</details>
    <div class="gr-paper" lang="vi">${answerHtml(q)}</div>
  </article>`;
  const renderCenter = () => {
    const el = $('#grCenter'); if (!el) return;
    if (!S.d.questions.length) { put(el, empty(t('room.no_questions'), t('room.no_questions_sub'), '')); return; }
    const list = S.mode === 'question' ? [curQ()] : S.d.questions;
    const idx0 = S.mode === 'question' ? S.qi : 0;
    put(el, html`${S.mode === 'question' ? html`<div class="card gr-qnav"><button type="button" class="btn min" data-a="qprev" ${S.qi === 0 ? 'disabled' : ''}>← ${t('room.prev_q')}</button><b>${t('room.q', { n: S.qi + 1 })} / ${S.d.questions.length}</b><button type="button" class="btn min" data-a="qnext" ${S.qi >= S.d.questions.length - 1 ? 'disabled' : ''}>${t('room.next_q')} →</button></div>` : html`<div class="card gr-qnav"><span class="mut sm">${t('room.jump_to')}</span>${S.d.questions.map((q, i) => html`<a class="btn min ${i === S.qi ? 'pri' : ''}" href="#grq-${q.id}" data-a="jumpq" data-i="${i}">${i + 1}</a>`)}</div>`}
    ${list.map((q, j) => questionCard(q, idx0 + j))}`);
  };
  const suggCard = q => {
    if (!q.sugg) return html`<div class="card gr-sugg none"><b>${t('room.sugg_title')}</b><p class="mut sm">${t('room.sugg_none')}</p></div>`;
    const s = q.sugg;
    const basis = s.basis === 'blank' ? tStr('room.sugg_blank') : s.basis === 'auto' ? tStr('room.sugg_auto') : s.basis === 'code-structure' ? tStr('sugg.code_note') : s.basis === 'no-guide' ? tStr('sugg.no_points') : tStr('room.sugg_keywords', { pct: Math.round(s.coverage * 100) });
    const confKey = s.confidence === 'high' ? 'sugg.conf_high' : s.confidence === 'medium' ? 'sugg.conf_medium' : 'sugg.conf_low';
    const neKey = s.nearEmpty?.nearEmpty ? { blank: 'sugg.near_empty_blank', 'too-short': 'sugg.near_empty_short', 'code-skeleton': 'sugg.near_empty_code', 'copied-question': 'sugg.near_empty_copied' }[s.nearEmpty.reason] : null;
    return html`<div class="card gr-sugg"><div class="row sp"><b>${t('room.sugg_title')}</b><b class="gr-sugg-n">${s.points === null || s.points === undefined ? '—' : fmtScore(s.points)}</b></div>
    <p class="mut sm">${basis}</p>
    ${s.needsReview ? html`<p><span class="gr-st orange">${t('sugg.needs_review')}</span> <span class="gr-st ${s.confidence === 'high' ? 'green' : s.confidence === 'medium' ? 'amber' : 'purple'}">${t(confKey)}</span></p>` : html`<p><span class="gr-st ${s.confidence === 'high' ? 'green' : s.confidence === 'medium' ? 'amber' : 'purple'}">${t(confKey)}</span></p>`}
    ${neKey ? html`<p class="sm" role="note">${t(neKey)}</p>` : ''}
    ${s.perPoint?.length ? html`<div class="gr-sugg-pts"><b class="sm">${t('sugg.per_point')}</b>${s.perPoint.map(p => html`<div class="gr-sugg-pt" style="margin:6px 0;padding:6px 0;border-top:1px solid var(--line,#e0e3e9)">
      <div class="row sp"><span lang="vi">${p.met ? '✓' : p.score > 0 ? '◐' : '–'} ${p.text}</span><b>${p.score === null || p.score === undefined ? '—' : fmtNum(p.score)} / ${fmtNum(p.pts)}</b></div>
      <div class="sm mut">${p.met ? t('sugg.point_met') : p.score > 0 ? t('sugg.point_partial') : t('sugg.point_missed')} · ${t(p.confidence === 'high' ? 'sugg.conf_high' : p.confidence === 'medium' ? 'sugg.conf_medium' : 'sugg.conf_low')}</div>
      ${p.evidence?.length ? html`<p class="sm" lang="vi">${t('sugg.evidence')}: ${p.evidence.filter(e => !String(e).startsWith('negated:')).map(e => '“' + e + '”').join(' · ') || p.evidence.join(', ')}</p>` : ''}
    </div>`)}</div>` : ''}
    ${s.matched?.length && !s.perPoint?.length ? html`<p class="sm">${t('room.sugg_matched')}: <span lang="vi">${raw(s.matched.map(esc).join(', '))}</span></p>` : ''}
    ${s.missing?.length && !s.perPoint?.length ? html`<p class="sm">${t('room.sugg_missing')}: <span lang="vi">${raw(s.missing.map(esc).join(', '))}</span></p>` : ''}
    <div class="row">
    ${!q.rubric && s.points !== null && s.points !== undefined ? html`<button type="button" class="btn min pri" data-a="usesugg">${t('room.sugg_use')}</button>` : !q.rubric ? html`<p class="mut sm">${t('sugg.no_points')}</p>` : html`<p class="mut sm">${t('room.sugg_rubric_note')}</p>`}
    ${!q.rubric ? html`<button type="button" class="btn min" data-a="editguide">${t('sugg.edit_guide')}</button>` : ''}
    </div></div>`;
  };
  const renderRight = () => {
    const el = $('#grRight'); if (!el || !S.d) return;
    const q = curQ(); if (!q) { put(el, ''); return; }
    const steps = quickSteps(q.max);
    put(el, html`<div class="card gr-panel">
    <h2>${t('room.score_panel')}</h2>
    <p class="mut sm">${t('room.q', { n: S.qi + 1 })} · ${t('room.max_points', { max: fmtNum(q.max) })}</p>
    ${q.key.answer !== null && q.key.answer !== undefined && q.type !== 'essay' ? html`<p><b>${t('room.key')}:</b> <span lang="vi">${q.type === 'mc' ? String.fromCharCode(65 + q.key.answer) : q.type === 'tf' ? (q.key.answer || []).map(a => a ? tStr('room.tf_true') : tStr('room.tf_false')).join(', ') : q.key.answer}</span></p>` : ''}
    ${q.key.explain ? html`<details><summary>${t('room.explain')}</summary><div lang="vi">${rich(q.key.explain)}</div></details>` : ''}
    ${q.key.guide ? html`<details open><summary>${t('room.guide')}</summary><div lang="vi">${rich(q.key.guide)}</div></details>` : ''}
    ${suggCard(q)}
    ${q.rubric ? html`<div class="gr-rubric"><h3>${q.rubric.title}</h3>${q.rubric.criteria.map((c, i) => html`<div class="gr-crit"><b>${i + 1}. ${c.title}</b><div class="row" style="flex-wrap:wrap">${c.levels.map(l => html`<button type="button" class="btn min ${q._levels[c.id] === l.id ? 'pri' : ''}" data-a="level" data-c="${c.id}" data-l="${l.id}" aria-pressed="${q._levels[c.id] === l.id}">${l.label}${l.desc ? ` — ${l.desc}` : ''} · ${fmtScore(l.pts / 100)}</button>`)}</div></div>`)}
    <p class="gr-rubtot">${t('room.rubric_total')}: <b>${fmtNum(rubricTotal(q))}</b> / ${fmtNum(q.max)} ${t('exam.diem')}</p>${Object.keys(q._levels).length < q.rubric.criteria.length ? html`<p class="mut sm">${t('room.rubric_incomplete', { n: q.rubric.criteria.length - Object.keys(q._levels).length })}</p>` : ''}</div>`
    : html`<div class="gr-quick" role="group" aria-label="${t('room.score')}">${steps.map(v => html`<button type="button" class="btn min ${q._points === v ? 'pri' : ''}" data-a="pts" data-v="${v}" aria-pressed="${q._points === v}">${fmtNum(v)}</button>`)}</div>
    <label class="f"><span>${t('room.score')}</span><input id="grScore" inputmode="decimal" value="${q._points === null ? '' : fmtNum(q._points)}" placeholder="${tStr('room.score_ph')}" aria-label="${t('room.score')}"></label>`}
    <p class="gr-total" id="grTotal"></p>
    <label class="f"><span>${t('room.comment')}</span><textarea id="grComment" rows="4" placeholder="${tStr('room.comment_ph')}">${q._comment}</textarea></label>
    <div class="gr-bank">${S.d.bank.map(b => html`<button type="button" class="btn min" data-a="bank" data-t="${b.text}">${b.text.length > 48 ? b.text.slice(0, 48) + '…' : b.text}</button>`)}</div>
    <div class="row"><button type="button" class="btn min" data-a="addbank">${t('room.comment_add')}</button><button type="button" class="btn min" data-a="preview">${t('room.comment_preview')}</button></div>
    <div class="row"><button type="button" class="btn pri grow" data-a="approve">${t('room.approve')}</button></div>
    <div class="row"><button type="button" class="btn min grow" data-a="bulk">${t('bulk.open')}</button></div>
    <button type="button" class="btn pri gr-next" data-a="savenext">${t('room.save_next')}</button>
    </div>`);
    renderTotal();
    const sc = $('#grScore'); if (sc) sc.addEventListener('change', () => { const v = parseScore(sc.value); if (v === null) { sc.value = q._points === null ? '' : fmtNum(q._points); return; } if (v < 0 || v > q.max) { toast(tStr('room.score_range', { max: fmtScore(q.max) }), true); sc.value = q._points === null ? '' : fmtNum(q._points); return; } setPoints(q, Math.round(v * 100) / 100); });
    const cm = $('#grComment'); if (cm) cm.addEventListener('input', () => { q._comment = cm.value; scheduleSave(q); });
  };
  const renderTotal = () => {
    const el = $('#grTotal'); if (!el || !S.d) return;
    const ep = essayPart();
    put(el, S.kind === 'attempt'
      ? t('room.total_line', { auto: fmtScore(S.d.auto), essay: fmtScore(ep), total: fmtScore(Math.round((S.d.auto + ep) * 100) / 100) })
      : t('room.total_line_essay', { total: fmtScore(ep), max: fmtScore(S.d.essayMax) }));
  };
  const renderConflict = () => {
    const el = $('#grConflict'); if (!el) return;
    const q = S.conflictQ ? S.d.questions.find(x => x.id === S.conflictQ) : null;
    put(el, q ? html`<div class="gr-conflict" role="alert"><b>${t('room.save_conflict')}</b><p>${t('room.conflict_msg')}</p><div class="row"><button type="button" class="btn min pri" data-a="conflictkeep">${t('room.lock_keep')}</button><button type="button" class="btn min" data-a="conflicttheirs">${t('room.lock_theirs')}</button></div></div>` : '');
  };
  const renderTop = () => {
    const el = $('#grTop'); if (!el || !S.d) return;
    const i = S.d.index, n = S.d.queue.length;
    const graded = S.d.queue.filter(x => x.status === 'graded' || x.status === 'published').length;
    put(el, html`<div class="gr-top-in">
    <button type="button" class="btn" data-a="exit">← ${t('room.exit')}</button>
    <h1 class="gr-title" title="${S.d.title}">${S.d.title}</h1>
    <span class="gr-pos">${t('room.student_of', { i: Math.max(i, 0) + 1, n })}</span>
    <span class="prog gr-prog" role="progressbar" aria-valuenow="${graded}" aria-valuemin="0" aria-valuemax="${n}" aria-label="${t('room.progress', { done: graded, total: n })}"><i style="width:${n ? Math.round(graded / n * 100) : 100}%"></i></span>
    <span class="gr-save saved" id="grSave">${S.saveAt ? tStr('room.save_saved', { time: fmtTime(S.saveAt) }) : tStr('room.save_saved_idle')}</span>
    <button type="button" class="btn min" data-a="anon" aria-pressed="${S.anon}">${S.anon ? t('room.show_names') : t('room.anon')}</button>
    ${seg([['student', tStr('room.mode_student')], ['question', tStr('room.mode_question')]], S.mode, 'mode')}
    <button type="button" class="btn min" data-a="summary">${t('room.summary')}</button>
    <button type="button" class="btn min pri" data-a="publish">${t('room.publish')}</button>
    ${!S.leftOpen ? html`<button type="button" class="btn min gr-openleft" data-a="openleft">${ic('menu')} ${t('room.left_title')}</button>` : ''}
    <button type="button" class="btn min" data-a="keys" aria-label="${tStr('room.keys_help')}">?</button>
    </div>
    ${S.d.lock.holder ? html`<div class="gr-lock" role="alert">${ic('flag')} ${t('room.lock_warn', { name: esc(S.d.lock.holder.name) })}</div>` : ''}
    ${S.restored ? html`<div class="gr-lock" role="status">${t('room.saved_offline_restored')}</div>` : ''}`);
  };
  const renderAll = () => {
    if (!S.d) return;
    /* Vẽ lại khung mỗi lần đổi bài/chế độ/thu gọn — các ô nhập chỉ vẽ lại
     * khi bấm điểm (renderRight), nên đang gõ nhận xét không mất focus. */
    put(m, html`<div class="gr" id="grShell">
      <header class="gr-top" id="grTop"></header>
      <div id="grConflict"></div>
      <div class="gr-body">
        <aside class="gr-left ${S.leftOpen ? '' : 'closed'}" id="grLeft"></aside>
        <main class="gr-center" id="grCenter"></main>
        <aside class="gr-right" id="grRight"></aside>
      </div></div>`);
    renderTop(); renderLeft(); renderCenter(); renderRight(); renderConflict();
    if (S.saveState === 'saved' && S.saveAt) setSave('saved', S.saveAt);
    /* Điện thoại: vuốt trái/phải trên vùng bài làm để chuyển em tiếp theo / em trước */
    const ctr = $('#grCenter');
    if (ctr && !ctr.dataset.swipeBound) {
      ctr.dataset.swipeBound = '1';
      let sx = 0, sy = 0;
      ctr.addEventListener('touchstart', e => { if (e.touches.length === 1) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; } }, { passive: true });
      ctr.addEventListener('touchend', async e => {
        if (!sx || !S.d?.queue?.length) return;
        const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
        sx = 0;
        if (Math.abs(dx) < 75 || Math.abs(dx) < Math.abs(dy) * 2) return;
        const idx = S.d.queue.findIndex(x => x.ref_id === S.refId);
        const nxt = idx + (dx < 0 ? 1 : -1);
        if (nxt >= 0 && nxt < S.d.queue.length) {
          const q = curQ(); if (q && dirty(q)) await doSave(q);
          await loadWork(S.d.queue[nxt].ref_id);
        }
      }, { passive: true });
    }
  };

  /* ---------- Xem ảnh viết tay ---------- */
  const openViewer = (q, idx) => {
    const imgs = q.images || []; if (!imgs.length) return;
    const V = { imgs, i: idx, zoom: 1, rot: 0, bright: 100, x: 0, y: 0 };
    S.viewer = V;
    const box = document.createElement('div'); box.className = 'gr-viewer'; box.id = 'grViewer';
    const draw = () => { const im = $('#grvImg', box); if (im) { im.style.transform = `translate(${V.x}px,${V.y}px) rotate(${V.rot}deg) scale(${V.zoom})`; im.style.filter = `brightness(${V.bright}%)`; } const cap = $('#grvCap', box); if (cap) cap.textContent = tStr('room.img_of', { i: V.i + 1, n: V.imgs.length }); };
    put(box, html`<div class="grv-back" data-a="vclose"></div><div class="grv-box" role="dialog" aria-label="${t('room.img_view')}">
    <div class="grv-stage"><img id="grvImg" src="/file/${V.imgs[V.i]}" alt="${tStr('room.img_alt', { n: V.i + 1 })}" draggable="false"></div>
    <div class="grv-bar"><button type="button" class="btn min" data-a="vzoomout" aria-label="${tStr('room.img_zoom_out')}">−</button><span id="grvCap"></span><button type="button" class="btn min" data-a="vzoomin" aria-label="${tStr('room.img_zoom_in')}">+</button>
    <button type="button" class="btn min" data-a="vrot">${t('room.img_rotate')}</button>
    <label class="f" style="min-width:140px;margin:0"><span>${t('room.img_bright')}</span><input type="range" min="50" max="150" value="100" data-v="bright" aria-label="${t('room.img_bright')}"></label>
    <button type="button" class="btn min" data-a="vreset">${t('room.img_reset')}</button>
    <button type="button" class="btn" data-a="vclose">${t('common.close')}</button></div>
    <div class="grv-thumbs">${V.imgs.map((id, j) => html`<button type="button" data-a="vthumb" data-i="${j}" class="${j === V.i ? 'on' : ''}"><img src="/file/${id}" alt="${tStr('room.img_alt', { n: j + 1 })}"></button>`)}</div>
    <p class="mut sm">${t('room.img_drag')}</p></div>`);
    document.body.append(box); draw();
    const stage = $('.grv-stage', box);
    let drag = null;
    stage.addEventListener('pointerdown', e => { drag = { x: e.clientX - V.x, y: e.clientY - V.y }; stage.setPointerCapture(e.pointerId); });
    stage.addEventListener('pointermove', e => { if (!drag) return; V.x = e.clientX - drag.x; V.y = e.clientY - drag.y; draw(); });
    stage.addEventListener('pointerup', () => { drag = null; });
    box.addEventListener('input', e => { if (e.target.dataset.v === 'bright') { V.bright = +e.target.value; draw(); } });
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      const a = b.dataset.a;
      if (a === 'vclose') { S.viewer = null; box.remove(); }
      if (a === 'vzoomin') { V.zoom = Math.min(4, Math.round((V.zoom + 0.25) * 100) / 100); draw(); }
      if (a === 'vzoomout') { V.zoom = Math.max(0.25, Math.round((V.zoom - 0.25) * 100) / 100); draw(); }
      if (a === 'vrot') { V.rot = (V.rot + 90) % 360; draw(); }
      if (a === 'vreset') { V.zoom = 1; V.rot = 0; V.bright = 100; V.x = 0; V.y = 0; $('[data-v="bright"]', box).value = 100; draw(); }
      if (a === 'vthumb') { V.i = +b.dataset.i; V.zoom = 1; V.x = 0; V.y = 0; $('#grvImg', box).src = '/file/' + V.imgs[V.i]; $$('[data-a="vthumb"]', box).forEach(x => x.classList.toggle('on', +x.dataset.i === V.i)); draw(); }
    });
  };

  /* ---------- Công bố + tổng kết + xem trước ---------- */
  const openPublish = async () => {
    const graded = S.d.queue.filter(x => x.status === 'graded' || x.status === 'published');
    if (!graded.length) { toast(tStr('room.publish_none'), true); return; }
    const picked = new Set(graded.map(x => x.ref_id));
    modal({
      title: tStr('room.publish_title'), wide: true,
      body: html`<p class="mut">${t('room.publish_note')}</p>
      <label class="f"><span>${t('room.publish_scope')}</span></label>
      <div class="row"><label><input type="radio" name="scope" value="all" checked> ${t('room.publish_all')} (${graded.length})</label><label><input type="radio" name="scope" value="some"> ${t('room.publish_some')}</label></div>
      <div id="pubList" class="gr-publist" hidden>${graded.map(x => html`<label><input type="checkbox" data-pub="${x.ref_id}" checked> ${S.anon ? tStr('room.student_code', { n: S.d.queue.indexOf(x) + 1 }) : x.name} · ${tStr('room.q_done', { done: x.done, total: x.total })}</label>`)}</div>`,
      okText: tStr('room.publish'),
      ok: async (f, dlg) => {
        const scope = dlg.querySelector('input[name=scope]:checked')?.value || 'all';
        const ids = scope === 'all' ? null : $$('[data-pub]', dlg).filter(c => c.checked).map(c => c.dataset.pub);
        if (scope === 'some' && !ids.length) throw new Error(tStr('room.publish_none'));
        const r = await api('publishGrades', { kind: S.kind, assignment_id: S.d.assignment_id, class_id: S.classId || undefined, ref_ids: ids });
        toast(tStr('room.publish_done', { n: r.published, m: r.notified }) + (r.skipped ? ' ' + tStr('room.publish_skipped', { n: r.skipped }) : '') + (r.hidden ? ' ' + tStr('room.publish_hidden', { n: r.hidden }) : ''));
        dispatchEvent(new Event('edumax-cho-cham'));
        await loadWork(S.refId);
      },
      acts: {},
    });
    const dlg = document.querySelector('dialog:last-of-type');
    dlg?.addEventListener('change', e => { if (e.target.name === 'scope') { const l = $('#pubList', dlg); if (l) l.hidden = e.target.value !== 'some'; } });
  };
  const openSummary = async () => {
    const s = await api('gradeSummary', { kind: S.kind, assignment_id: S.d.assignment_id, class_id: S.classId || undefined });
    const top = s.perQ[0];
    modal({
      title: tStr('room.summary_title'), wide: true,
      body: html`${s.pending === 0 && s.total ? html`<div class="gr-bubbles" aria-hidden="true">${raw('<i></i>'.repeat(8))}</div>` : ''}
      <div class="gr-sum">
      <div class="card cc-stat"><span class="cc-stat-n blue cc-num">${s.total}</span><span>${t('room.summary_total', { n: s.total })}</span></div>
      <div class="card cc-stat"><span class="cc-stat-n green cc-num">${s.graded}</span><span>${t('room.summary_graded', { n: s.graded })}</span></div>
      <div class="card cc-stat"><span class="cc-stat-n amber cc-num">${s.pending}</span><span>${t('room.summary_pending', { n: s.pending })}</span></div>
      <div class="card cc-stat"><span class="cc-stat-n blue cc-num">${s.avg === null ? '—' : fmtScore(s.avg)}</span><span>${t('room.summary_avg')}</span></div>
      </div>
      ${s.pending === 0 && s.total ? html`<p class="gr-done">${t('room.summary_all_done')}</p>` : ''}
      <h3>${t('room.summary_lost')}</h3>
      ${top ? html`<p lang="vi">${top.text.slice(0, 160)}</p><p class="mut sm">${t('room.summary_lost_avg', { avg: fmtNum(top.avgLost), max: fmtNum(top.max), n: top.n })}</p>` : html`<p class="mut">${t('room.summary_lost_none')}</p>`}
      ${s.draft ? html`<p class="mut sm">${t('room.summary_draft', { n: s.draft })}</p>` : ''}`,
      okText: tStr('room.publish'), cancel: tStr('common.close'),
      ok: async () => { await openPublish(); },
    });
  };
  const openPreview = () => {
    const q = curQ(); if (!q) return;
    const pts = q._points;
    modal({
      title: tStr('room.preview_title'),
      body: html`<p><b>${t('room.q', { n: S.qi + 1 })}</b> · ${t('room.max_points', { max: fmtNum(q.max) })}</p>
      <p>${t('room.score')}: <b>${pts === null ? tStr('room.preview_no_score') : fmtScore(pts) + ' / ' + fmtScore(q.max)}</b></p>
      ${q.rubric && Object.keys(q._levels).length ? html`<div>${q.rubric.criteria.map(c => { const l = c.levels.find(x => x.id === q._levels[c.id]); return l ? html`<p>${c.title}: <b>${l.label} · ${fmtScore(l.pts / 100)}</b></p>` : ''; })}</div>` : ''}
      ${q._comment.trim() ? html`<div class="q" lang="vi" style="white-space:pre-wrap">${q._comment}</div>` : html`<p class="mut">${t('room.preview_no_comment')}</p>`}
      <p class="mut sm">${q._hasDraft || dirty(q) ? tStr('room.preview_draft') : tStr('room.preview_approved')}</p>`,
      okText: tStr('common.close'), ok: async () => { },
    });
  };
  const openKeys = () => modal({
    title: tStr('room.keys_title'),
    body: html`<table><tbody>
    <tr><td><kbd>0</kbd>–<kbd>9</kbd></td><td>${t('room.keys_digits')}</td></tr>
    <tr><td><kbd>Ctrl</kbd>+<kbd>Enter</kbd></td><td>${t('room.keys_ctrl_enter')}</td></tr>
    <tr><td><kbd>←</kbd> <kbd>→</kbd></td><td>${t('room.keys_arrows')}</td></tr>
    <tr><td><kbd>N</kbd></td><td>${t('room.keys_n')}</td></tr>
    <tr><td><kbd>?</kbd></td><td>${t('room.keys_help')}</td></tr>
    <tr><td><kbd>Esc</kbd></td><td>${t('room.keys_esc')}</td></tr>
    </tbody></table>`,
    okText: tStr('common.close'), ok: async () => { },
  });

  /* ---------- Chuyển bài ---------- */
  const navStudent = async dir => {
    const n = S.d.queue[S.d.index + dir]; if (!n) return;
    const q = curQ(); if (q && dirty(q)) await doSave(q);
    await loadWork(n.ref_id);
    if (S.mode === 'question') { /* giữ nguyên câu đang chấm */ }
  };
  const navQuestion = dir => { const n = S.qi + dir; if (n < 0 || n >= S.d.questions.length) return; S.qi = n; renderCenter(); renderRight(); };
  /* --- Chờ chấm C: duyệt = ghi nháp vào điểm thật (dùng chung cho nút
   *  Duyệt và "Duyệt và sang em tiếp theo"). Gợi ý của máy KHÔNG tự áp —
   *  chỉ khi giáo viên bấm "Dùng gợi ý" mới thành nháp (applySugg). --- */
  const approveWork = async () => { await flushAll(); const r = await api('approveGrade', { kind: S.kind, ref_id: S.refId }); dispatchEvent(new Event('edumax-cho-cham')); return r; };
  const approve = async () => {
    const r = await approveWork();
    toast(tStr('room.approved_toast') + (r.score !== null && r.score !== undefined ? ` — ${fmtScore(r.score)}` : r.total !== null && r.total !== undefined ? ` — ${fmtScore(r.total)}` : ''));
    await loadWork(S.refId);
  };
  /* --- Chờ chấm C: "Duyệt và sang em tiếp theo" — đủ điểm mọi câu tự luận
   *  thì duyệt luôn bài này rồi chuyển; thiếu câu nào thì báo rõ số câu
   *  và cho chọn "Để chấm sau" (ở lại phòng, không duyệt, không chuyển). --- */
  const approveNext = async () => {
    const missing = missingEssayQs();
    if (missing.length) {
      modal({
        title: tStr('room.missing_title'),
        body: html`<p>${t('room.missing_body', { nos: missing.map(i => i + 1).join(', ') })}</p>`,
        okText: tStr('room.missing_later'), cancel: tStr('room.exit_stay'),
        ok: async () => { },
      });
      return;
    }
    if (unapprovedQs().length) { try { await approveWork(); } catch (e) { toast(e.message || tStr('common.error'), true); return; } }
    const next = S.d.queue[S.d.index + 1];
    if (!next) { toast(tStr('room.last_student')); await openSummary(); return; }
    await loadWork(next.ref_id);
  };

  /* ---------- Phím tắt ---------- */
  const onKey = async e => {
    if (S.viewer) { if (e.key === 'Escape') { S.viewer = null; $('#grViewer')?.remove(); } return; }
    const tag = (e.target.tagName || '').toLowerCase();
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); await guard(approveNext); return; }
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
    const q = curQ(); if (!q || !S.d) return;
    if (/^[0-9]$/.test(e.key)) {
      const dgt = +e.key;
      if (q.rubric) {
        const first = q.rubric.criteria.find(c => !q._levels[c.id]);
        if (!first) return;
        const lv = first.levels[dgt - 1] || (dgt === 0 ? first.levels[0] : null);
        if (lv) setLevels(q, first.id, lv.id);
      } else if (dgt <= q.max) setPoints(q, dgt);
      else if (dgt === 0) setPoints(q, 0);
      return;
    }
    if (e.key === 'ArrowRight') { e.preventDefault(); await guard(() => navStudent(1)); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); await guard(() => navStudent(-1)); }
    else if (e.key === 'ArrowDown' && S.mode === 'question') { e.preventDefault(); navQuestion(1); }
    else if (e.key === 'ArrowUp' && S.mode === 'question') { e.preventDefault(); navQuestion(-1); }
    else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); $('#grComment')?.focus(); }
    else if (e.key === '?') { e.preventDefault(); openKeys(); }
  };
  const onOnline = async () => { for (const q of S.d?.questions || []) if (dirty(q)) await doSave(q); };
  document.addEventListener('keydown', onKey);
  addEventListener('online', onOnline);
  /* --- Chờ chấm C: rời phòng khi còn điểm nháp chưa duyệt thì hỏi rõ số
   *  câu (trả chuỗi để app.js confirm đúng câu đó); chỉ sửa nhận xét chưa
   *  lưu thì hỏi câu chung như cũ. --- */
  onLeave(() => { if (leaving) return false; const n = unapprovedQs().length; if (n) return tStr('room.leave_unapproved', { count: n }); return anyDirty(); });
  S.lockT = setInterval(async () => { try { const l = await api('gradeLockPing', { kind: S.kind, ref_id: S.refId }); if (S.d) { S.d.lock = l; renderTop(); } } catch { /* nhịp giữ khóa lỗi thì khóa cũ hết hạn sau 2 phút, không chặn chấm */ } }, 60000);

  await loadWork(refId);
  if (qs.get('qid')) { const i = S.d.questions.findIndex(q => q.id === qs.get('qid')); if (i >= 0) { S.qi = i; renderCenter(); renderRight(); } }
  return {
    stop: () => { document.removeEventListener('keydown', onKey); removeEventListener('online', onOnline); clearInterval(S.lockT); clearTimeout(S.saveT); S.viewer = null; $('#grViewer')?.remove(); },
    exit: async () => {
      const doExit = async () => { leaving = true; try { await api('releaseGradeLock', { kind: S.kind, ref_id: S.refId }); } catch { } location.hash = backHash; };
      const n = unapprovedQs().length;
      if (!n) { await doExit(); return; }
      /* --- Chờ chấm C: còn điểm nháp chưa duyệt — hỏi trước khi rời phòng.
       *  "Duyệt ngay": duyệt bài này rồi rời; "Để sau": rời, điểm nháp còn
       *  nguyên trong nhóm chờ duyệt; "Ở lại chấm tiếp": đóng hộp thoại. --- */
      modal({
        title: tStr('room.exit_title'),
        body: html`<p>${t('room.exit_body', { count: n })}</p><button type="button" class="btn" data-a="later">${t('room.exit_later')}</button>`,
        okText: tStr('room.exit_approve'), cancel: tStr('room.exit_stay'),
        ok: async () => { try { await approveWork(); } catch (e) { toast(e.message || tStr('common.error'), true); return false; } await doExit(); },
        acts: { later: async (b, e, d) => { d.close(); await doExit(); } },
      });
    },
    collapse: () => { S.leftOpen = false; renderAll(); },
    openleft: () => { S.leftOpen = true; renderAll(); },
    pick: async b => { const it = S.d.queue[+b.dataset.i]; if (!it || it.ref_id === S.refId) return; const q = curQ(); if (q && dirty(q)) await doSave(q); await loadWork(it.ref_id); },
    anon: () => { S.anon = !S.anon; renderTop(); renderLeft(); },
    mode: b => { S.mode = b.dataset.k; renderTop(); renderCenter(); renderRight(); },
    summary: () => guard(openSummary),
    publish: () => guard(openPublish),
    keys: () => openKeys(),
    jumpq: (b, e) => { e.preventDefault(); S.qi = +b.dataset.i; renderCenter(); renderRight(); const el = $('#grq-' + curQ().id); el?.scrollIntoView({ block: 'start' }); },
    qprev: () => navQuestion(-1),
    qnext: () => navQuestion(1),
    pts: b => { const q = curQ(); if (q) setPoints(q, +b.dataset.v); },
    level: b => { const q = curQ(); if (q) setLevels(q, b.dataset.c, b.dataset.l); },
    usesugg: () => { const q = curQ(); if (q) applySugg(q); },
    editguide: async () => {
      const q = curQ(); if (!q || q.rubric) return;
      await guard(() => openGuideEditor({
        kind: S.kind, targetId: S.d.assignment_id, qid: q.id, max: q.max, guide: q.key.guide || '',
        onSaved: async () => {
          const r = await api('resuggestQuestion', { kind: S.kind, ref_id: S.refId, qid: q.id });
          q.sugg = r.sugg; renderRight();
        },
      }));
    },
    bank: b => { const q = curQ(); if (!q) return; const tx = b.dataset.t; q._comment = (q._comment ? q._comment + '\n' : '') + tx; renderRight(); $('#grComment')?.focus(); scheduleSave(q); },
    addbank: () => modal({
      title: tStr('room.comment_new_title'),
      body: html`<label class="f"><span>${t('room.comment')}</span><textarea name="text" rows="4" placeholder="${tStr('room.comment_new_ph')}" maxlength="1000"></textarea></label>`,
      okText: tStr('common.save'),
      ok: async f => {
        if (!f.text.trim()) throw new Error(tStr('room.comment_empty'));
        const r = await api('saveComment', { text: f.text.trim() });
        S.d.bank.unshift({ id: r.id, text: f.text.trim() });
        const q = curQ(); if (q) { q._comment = (q._comment ? q._comment + '\n' : '') + f.text.trim(); }
        renderRight(); scheduleSave(q);
      },
    }),
    preview: () => openPreview(),
    approve: () => guard(approve), /* KHÔNG truyền nút vào guard: dispatcher ở app.js đã guard + disable nút, truyền nữa thì guard trong thấy nút disable và thoát luôn */
    /* --- Chấm hàng loạt P2: phạm vi = câu đang mở trong phòng chấm; duyệt
     *  xong thì tải lại bài đang mở (điểm + trạng thái mới). --- */
    bulk: async () => {
      const q = curQ();
      const r = await openBulkGrade({ kind: S.kind, assignmentId: S.d.assignment_id, classId: S.d.class_id, qid: q?.id || null });
      if (r?.approved) await loadWork(S.refId);
    },
    savenext: () => guard(approveNext), /* (như trên) — nút "Duyệt và sang em tiếp theo" */
    viewimg: b => { const q = S.d.questions.find(x => x.id === b.dataset.q); if (q) openViewer(q, +b.dataset.i); },
    conflictkeep: async () => {
      const q = S.d.questions.find(x => x.id === S.conflictQ); if (!q) return;
      const fresh = await api('gradeRoom', { kind: S.kind, ref_id: S.refId, class_id: S.classId });
      const srv = fresh.questions.find(x => x.id === q.id)?.draft;
      q._ver = srv?.ver ?? 0; S.conflictQ = null;
      await doSave(q); renderConflict(); renderRight();
    },
    conflicttheirs: async () => { S.conflictQ = null; await loadWork(S.refId); },
  };
}
