/* ---------- Chấm hàng loạt theo máy gợi ý — PHẦN 2 (30/12) ----------
 * Bảng xem trước: chưa lưu gì cho tới khi giáo viên bấm duyệt. Máy chỉ gợi
 * ý; điểm duyệt đi qua đúng đường nháp → duyệt như phòng chấm.
 * Mọi chuỗi giao diện qua t()/tStr() — không viết chữ Việt cứng.
 * Sau khi finalize: phát sự kiện 'edumax-bulk-approved' (P3 lắng nghe để tải
 * lại danh sách đợt chấm) + 'edumax-cho-cham' (huy hiệu + trang Chờ chấm). */
import { $, $$, api, html, put, esc, modal, toast, guard } from './core.js';
import { t, tStr, fmtNum } from './i18n.js';

const keyOf = it => `${it.kind}:${it.refId}:${it.qid}`;
const BATCH = 20;
const newBatchId = () => (crypto.randomUUID ? crypto.randomUUID() : 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12));
const reasonText = r => {
  const map = { 'already-graded': 'bulk.skip_already-graded', published: 'bulk.skip_published', locked: 'bulk.skip_locked', 'draft-by-other': 'bulk.skip_draft-by-other', 'invalid-points': 'bulk.skip_invalid-points', 'no-question': 'bulk.skip_no-question', error: 'bulk.skip_error' };
  return tStr(map[r] || 'bulk.skip_error');
};

/** Mở bảng xem trước chấm hàng loạt. Trả Promise resolve {approved} khi duyệt
 *  xong, hoặc null khi đóng mà chưa duyệt. */
export function openBulkGrade({ kind, assignmentId, classId, qid }) {
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    let P = null, tab = 'all', trialQ = qid || null, trial = null, trialMsg = null;
    const sel = new Set(), pts = new Map();
    let batchId = null, queue = [], offset = 0, totalN = 0, approvedN = 0, skippedAll = [], busy = false, failed = false, publishNow = false;
    let d = null;
    const visible = () => (P?.items || []).filter(it => tab === 'all' || it.group === tab);
    const curPoints = it => { const v = pts.get(keyOf(it)); return v === undefined ? (it.points ?? it.draftPoints ?? null) : v; };
    const groupOf = it => (P?.items || []).filter(x => x.identicalGroupId && it.identicalGroupId && x.identicalGroupId === it.identicalGroupId);
    const confTag = it => it.group === 'high' ? html`<span class="tag ok">${t('bulk.conf_high')}</span>`
      : it.group === 'medium' ? html`<span class="tag p">${t('bulk.conf_medium')}</span>`
      : it.group === 'nearEmpty' ? html`<span class="tag warn">${t('bulk.conf_high')}</span>`
      : it.group === 'needsReview' ? html`<span class="tag bad">${t('bulk.need_review')}</span>`
      : html`<span class="tag">${t('bulk.conf_low')}</span>`;
    const reasonList = it => {
      if (it.group === 'nearEmpty') return t('bulk.group_nearEmpty');
      if (it.group !== 'needsReview') return '';
      const rs = (it.reasons || []).map(r => tStr('bulk.reason_' + r.replace(':', '-')) || r);
      return t('bulk.group_needsReview', { reasons: rs.join(', ') });
    };
    const renderSummary = () => {
      if (!P) return '';
      const maxN = Math.max(1, ...P.distribution.map(x => x.n));
      return html`<p><b>${t('bulk.total', { count: P.total })}</b> · ${P.avg === null ? t('bulk.avg_none') : t('bulk.avg', { avg: fmtNum(P.avg) })}</p>
      ${P.distribution.length ? html`<div><b>${t('bulk.dist')}</b><div class="bars" style="height:90px">${P.distribution.map(x => html`<div><span>${x.n}</span><i style="height:${Math.max(4, Math.round(x.n / maxN * 70))}px"></i><span>${fmtNum(x.points)}</span></div>`)}</div></div>` : ''}`;
    };
    const renderRows = () => {
      const list = visible();
      if (!list.length) return html`<p class="mut">${t('bulk.empty')}</p>`;
      return html`<div class="tw"><table><thead><tr><th></th><th>${t('bulk.col_student')}</th><th>${t('bulk.col_q')}</th><th>${t('bulk.col_answer')}</th><th class="n">${t('bulk.col_sugg')}</th><th>${t('bulk.col_conf')}</th><th>${t('bulk.col_points')}</th></tr></thead><tbody>
      ${list.map(it => {
        const k = keyOf(it), v = curPoints(it);
        return html`<tr><td><input type="checkbox" data-sel="${k}" ${sel.has(k) ? 'checked' : ''} aria-label="${esc(it.student.name)}"></td>
        <td class="t0"><b>${it.student.name}</b><small>${it.student.username}</small>${it.lockedBy ? html`<br><span class="tag bad">${t('bulk.locked_by', { name: esc(it.lockedBy) })}</span>` : ''}</td>
        <td class="n">${it.qNo}</td>
        <td lang="vi" style="max-width:220px">${it.answerExcerpt || '—'}${it.identicalCount > 1 ? html`<br><span class="tag p">${t('bulk.identical', { n: it.identicalCount })}</span>` : ''}${reasonList(it) ? html`<br><small class="mut">${reasonList(it)}</small>` : ''}${it.draftPoints !== null && it.draftPoints !== undefined ? html`<br><small class="mut">${t('bulk.draft_points', { points: fmtNum(it.draftPoints) })}</small>` : ''}</td>
        <td class="n">${it.points === null || it.points === undefined ? t('bulk.no_sugg') : fmtNum(it.points)}</td>
        <td>${confTag(it)}</td>
        <td><input type="number" data-pts="${k}" data-max="${it.max}" value="${v === null || v === undefined ? '' : String(v)}" min="0" max="${it.max}" step="0.25" style="width:84px" aria-label="${t('bulk.col_points')}"></td></tr>`;
      })}</tbody></table></div>`;
    };
    const renderTrial = () => {
      const qs = [...new Map((P?.items || []).map(it => [it.qid, { qid: it.qid, qNo: it.qNo, title: it.title }])).values()];
      if (!qs.length) return '';
      if (!trialQ) trialQ = qs[0].qid;
      return html`<section class="card flat" style="margin:12px 0"><h3>${t('bulk.trial_title')}</h3>
      <div class="row" style="flex-wrap:wrap"><label class="f"><span>${t('bulk.trial_q')}</span><select data-trialq>${qs.map(q => html`<option value="${q.qid}" ${q.qid === trialQ ? 'selected' : ''}>${t('bulk.trial_q')} ${q.qNo} — ${q.title}</option>`)}</select></label>
      <button type="button" class="btn" data-a="trial">${t('bulk.trial_btn')}</button>
      <button type="button" class="btn min" data-a="trialdismiss">${t('bulk.trial_skip')}</button></div>
      ${trialMsg ? html`<p class="note ${trialMsg.bad ? 'bad' : 'ok'}">${trialMsg.text}</p>` : ''}
      ${trial ? html`<div class="tw"><table><thead><tr><th>${t('bulk.col_student')}</th><th>${t('bulk.col_answer')}</th><th class="n">${t('bulk.col_sugg')}</th><th>${t('bulk.trial_teacher')}</th><th class="n">${t('bulk.trial_dev')}</th></tr></thead><tbody>
      ${trial.papers.map((p, i) => html`<tr><td class="t0"><b>${p.student.name}</b><small>${p.student.username}</small></td><td lang="vi" style="max-width:220px">${p.answerExcerpt || '—'}</td><td class="n">${fmtNum(p.machinePoints)}</td><td><input type="number" data-trial="${i}" min="0" max="${p.max}" step="0.25" style="width:84px" aria-label="${t('bulk.trial_teacher')}"></td><td class="n" data-dev="${i}">—</td></tr>`)}
      </tbody></table></div><div class="row"><button type="button" class="btn pri" data-a="trialsubmit">${t('common.save')}</button></div>` : ''}</section>`;
    };
    const render = () => {
      if (!d) return;
      const body = $('.bd', d);
      if (!P) { put(body, html`<p>${t('bulk.loading')}</p>`); return; }
      const g = P.groups;
      put(body, html`${renderSummary()}
      <div class="tabs" role="tablist">${[['all', t('bulk.tab_all', { n: P.total })], ['high', t('bulk.tab_high', { n: g.high })], ['medium', t('bulk.tab_medium', { n: g.medium })], ['low', t('bulk.tab_low', { n: g.low })], ['nearEmpty', t('bulk.tab_nearEmpty', { n: g.nearEmpty })], ['needsReview', t('bulk.tab_needsReview', { n: g.needsReview })]].map(([k, label]) => html`<button type="button" role="tab" data-a="tab" data-k="${k}" aria-selected="${k === tab}">${label}</button>`)}</div>
      ${renderTrial()}
      ${renderRows()}
      <div class="row" style="flex-wrap:wrap;margin-top:12px">
        <button type="button" class="btn" data-a="selectall">${t('bulk.select_all')}</button>
        <button type="button" class="btn pri" data-a="approve">${t('bulk.approve_selected')}</button>
        <label style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" data-publish ${publishNow ? 'checked' : ''}> ${t('bulk.publish_now')}</label>
      </div>
      <p class="mut sm" data-progress>${busy ? t('bulk.progress', { done: approvedN, total: totalN }) : ''}</p>
      ${failed ? html`<p class="note warn">${t('bulk.resume_note')}</p><div class="row"><button type="button" class="btn pri" data-a="resume">${t('bulk.resume')}</button></div>` : ''}
      ${skippedAll.length ? html`<p class="mut sm">${t('bulk.skipped', { n: skippedAll.length })}: ${skippedAll.map(s => `${esc(s.refId.slice(0, 6))} — ${reasonText(s.reason)}`).join('; ')}</p>` : ''}`);
      // Gắn lại sự kiện cho checkbox + ô điểm (render lại toàn bộ body mỗi lần).
      $$('input[data-sel]', body).forEach(c => c.addEventListener('change', () => { const k = c.dataset.sel; if (c.checked) sel.add(k); else sel.delete(k); }));
      const pub = $('input[data-publish]', body);
      if (pub) pub.addEventListener('change', () => { publishNow = pub.checked; });
      $$('input[data-pts]', body).forEach(inp => inp.addEventListener('change', () => {
        const k = inp.dataset.pts, max = +inp.dataset.max;
        let v = parseFloat(String(inp.value).replace(',', '.'));
        if (!Number.isFinite(v) || v < 0 || v > max + 1e-9) { const it = P.items.find(x => keyOf(x) === k); const prev = it ? curPoints(it) : null; inp.value = prev === null || prev === undefined ? '' : String(prev); toast(tStr('room.score_range', { max: fmtNum(max) }), true); return; }
        v = Math.round(v * 100) / 100;
        const it = P.items.find(x => keyOf(x) === k);
        pts.set(k, v);
        const grp = it ? groupOf(it) : [];
        if (grp.length > 1) {
          for (const m of grp) { if (keyOf(m) === k) continue; pts.set(keyOf(m), v); const sib = $(`input[data-pts="${CSS.escape(keyOf(m))}"]`, body); if (sib) sib.value = String(v); }
          toast(tStr('bulk.identical_applied', { n: grp.length }));
        }
      }));
      const tq = $('select[data-trialq]', body);
      if (tq) tq.addEventListener('change', () => { trialQ = tq.value; trial = null; trialMsg = null; render(); });
      $$('input[data-trial]', body).forEach(inp => inp.addEventListener('change', () => {
        const i = +inp.dataset.trial, p = trial.papers[i];
        const v = parseFloat(String(inp.value).replace(',', '.'));
        if (!Number.isFinite(v) || v < 0 || v > p.max + 1e-9) { inp.value = ''; return; }
        const cell = $(`[data-dev="${i}"]`, body);
        if (cell) cell.textContent = (v > p.machinePoints ? '+' : '') + fmtNum(Math.round((v - p.machinePoints) * 100) / 100);
      }));
    };
    const load = async () => {
      P = await api('bulkSuggestPreview', { kind: kind || undefined, assignment_id: assignmentId || undefined, class_id: classId || undefined, qid: qid || undefined });
      for (const it of P.items) if (it.preselected) sel.add(keyOf(it));
      render();
    };
    const sendChunk = async (chunk, isLast) => {
      const r = await api('bulkApprove', { batchId, kind: kind || chunk[0].kind, assignment_id: assignmentId || undefined, class_id: classId || undefined, publishNow: isLast ? publishNow : false, items: chunk, isLast });
      approvedN += r.done; skippedAll.push(...(r.skipped || []));
      return r;
    };
    const runApprove = async () => {
      if (busy) return;
      const chosen = (P?.items || []).filter(it => sel.has(keyOf(it)));
      if (!chosen.length) { toast(tStr('bulk.no_selection'), true); return; }
      if (!batchId) { batchId = newBatchId(); queue = chosen.map(it => ({ kind: it.kind, refId: it.refId, qid: it.qid, points: curPoints(it), machine: it.points ?? null })); offset = 0; approvedN = 0; skippedAll = []; totalN = queue.length; }
      busy = true; failed = false; render();
      try {
        while (offset < queue.length) {
          const chunk = queue.slice(offset, offset + BATCH);
          const isLast = offset + chunk.length >= queue.length;
          await sendChunk(chunk, isLast);
          offset += chunk.length;
          render();
        }
        toast(tStr('bulk.done', { n: approvedN }) + (skippedAll.length ? ' ' + tStr('bulk.skipped', { n: skippedAll.length }) : ''));
        const refs = [...new Set(queue.map(x => x.refId))];
        document.dispatchEvent(new CustomEvent('edumax-bulk-approved', { detail: { batchId, kind: kind || 'attempt', assignmentId: assignmentId || null, classId: classId || null, refs } }));
        dispatchEvent(new Event('edumax-cho-cham'));
        const total = approvedN;
        d.close(); finish({ approved: total, batchId });
      } catch (e) {
        failed = true; busy = false; render();
        toast(e.message || tStr('common.error'), true);
      } finally { busy = false; }
    };
    d = modal({
      title: tStr('bulk.title'), wide: true, foot: false,
      body: html`<p>${t('bulk.loading')}</p>`,
      acts: {
        tab: b => { tab = b.dataset.k; render(); },
        selectall: () => {
          const list = visible();
          const low = list.filter(x => x.group === 'low').length, rev = list.filter(x => x.group === 'needsReview').length;
          if (!low && !rev) { for (const it of list) sel.add(keyOf(it)); render(); return; }
          modal({
            title: tStr('bulk.select_all_title'),
            body: html`<p>${t('bulk.select_all_body', { low, review: rev })}</p>`,
            okText: tStr('bulk.select_all'),
            ok: async () => { for (const it of list) sel.add(keyOf(it)); render(); },
          });
        },
        approve: () => guard(runApprove),
        resume: () => guard(runApprove),
        trial: async () => {
          if (!trialQ) return;
          try {
            const r = await api('bulkTrial', { kind: kind || undefined, assignment_id: assignmentId || undefined, class_id: classId || undefined, qid: trialQ });
            if (!r.papers.length) { trialMsg = { bad: true, text: tStr('bulk.trial_empty') }; trial = null; }
            else { trial = r; trialMsg = null; }
          } catch (e) { trialMsg = { bad: true, text: e.message || tStr('common.error') }; trial = null; }
          render();
        },
        trialdismiss: () => { trial = null; trialMsg = null; render(); },
        trialsubmit: async () => {
          const entries = trial.papers.map((p, i) => {
            const inp = $(`input[data-trial="${i}"]`, d);
            const v = inp ? parseFloat(String(inp.value).replace(',', '.')) : NaN;
            return { kind: p.kind, refId: p.refId, teacherPoints: Number.isFinite(v) ? v : null };
          }).filter(e => e.teacherPoints !== null);
          if (!entries.length) { trialMsg = { bad: true, text: tStr('bulk.no_selection') }; render(); return; }
          try {
            const r = await api('bulkTrialSubmit', { qid: trialQ, entries });
            trialMsg = { bad: r.warn, text: r.warn ? tStr('bulk.trial_warn', { diff: fmtNum(r.meanAbsDiff), max: fmtNum(r.max) }) : tStr('bulk.trial_ok') };
            toast(tStr('bulk.trial_done', { n: r.deviations.length }));
          } catch (e) { trialMsg = { bad: true, text: e.message || tStr('common.error') }; }
          render();
        },
      },
    });
    d.addEventListener('close', () => finish(null));
    load().catch(e => { put($('.bd', d), html`<p class="note bad">${esc(e.message || tStr('common.error'))}</p>`); });
  });
}
