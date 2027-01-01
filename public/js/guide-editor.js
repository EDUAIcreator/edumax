/* ---------- Sửa hướng dẫn chấm theo từng ý (Chấm hàng loạt P1, 30/12) ----------
 * Giáo viên sửa một lần, dùng cho cả lớp: sửa text/điểm/từ khóa từng ý, kiểm
 * tổng vs điểm tối đa trực tiếp, lưu qua saveGuidePoints (máy chủ từ chối khi
 * tổng lệch), xong tải lại gợi ý của câu đang mở. Mọi chuỗi qua t()/tStr(). */
import { $, $$, api, html, modal, toast } from './core.js';
import { t, tStr, fmtNum } from './i18n.js';

const rowHtml = (p, i) => html`<div class="ge-row card" data-i="${i}" style="margin:8px 0;padding:10px">
  <div class="row sp"><b>${t('sugg.guide_point', { n: i + 1 })}</b><button type="button" class="btn min" data-a="delpoint" data-i="${i}" aria-label="${tStr('common.close')}">✕</button></div>
  <label class="f"><span>${t('sugg.guide_text')}</span><textarea name="text-${i}" rows="2" maxlength="500">${p.text}</textarea></label>
  <div class="row">
    <label class="f" style="max-width:120px"><span>${t('sugg.guide_pts')}</span><input name="pts-${i}" inputmode="decimal" value="${fmtNum(p.pts)}"></label>
    <label class="f grow"><span>${t('sugg.guide_keywords')}</span><input name="kw-${i}" value="${(p.keywords || []).map(k => (k.terms || []).join(' ')).join(', ')}" placeholder="${tStr('sugg.guide_keywords_hint')}"></label>
  </div></div>`;

const readRows = dlg => {
  const rows = $$('.ge-row', dlg);
  return rows.map(r => {
    const i = r.dataset.i;
    const q = s => r.querySelector(`[name="${s}"]`)?.value ?? '';
    const pts = Number(String(q('pts-' + i)).replace(',', '.'));
    const kws = String(q('kw-' + i)).split(',').map(s => s.trim()).filter(Boolean).map(s => ({ terms: [s] }));
    return { text: q('text-' + i).trim(), pts, keywords: kws };
  });
};
const totalOf = pts => Math.round(pts.reduce((a, p) => a + (Number.isFinite(p.pts) ? p.pts : 0), 0) * 100) / 100;

export async function openGuideEditor({ kind, targetId, qid, max, guide, onSaved }) {
  const g = await api('getGuidePoints', { kind, target_id: targetId, question_id: qid, guide: guide || '', max });
  const dlg = modal({
    title: tStr('sugg.guide_title'), wide: true,
    body: html`<p class="mut">${t('sugg.guide_note')}</p>
      <div id="geRows">${g.points.map((p, i) => rowHtml(p, i))}</div>
      <div class="row"><button type="button" class="btn min" data-a="addpoint">${t('sugg.guide_add')}</button><b id="geTotal"></b></div>`,
    okText: tStr('common.save'),
    ok: async (f, d) => {
      const points = readRows(d);
      const total = totalOf(points);
      if (Math.abs(total - max) > 0.005) throw new Error(tStr('sugg.guide_total_bad', { diff: fmtNum(total - max) }));
      await api('saveGuidePoints', { kind, target_id: targetId, question_id: qid, points, max });
      toast(tStr('sugg.guide_saved'));
      if (onSaved) await onSaved();
    },
    acts: {
      addpoint: (b, e, d) => {
        const rows = $('#geRows', d); if (!rows) return;
        const i = $$('.ge-row', d).length;
        const host = document.createElement('div');
        host.innerHTML = `<div class="ge-row card" data-i="${i}" style="margin:8px 0;padding:10px">
          <div class="row sp"><b>${tStr('sugg.guide_point', { n: i + 1 })}</b><button type="button" class="btn min" data-a="delpoint" data-i="${i}">✕</button></div>
          <label class="f"><span>${tStr('sugg.guide_text')}</span><textarea name="text-${i}" rows="2" maxlength="500"></textarea></label>
          <div class="row">
            <label class="f" style="max-width:120px"><span>${tStr('sugg.guide_pts')}</span><input name="pts-${i}" inputmode="decimal" value=""></label>
            <label class="f grow"><span>${tStr('sugg.guide_keywords')}</span><input name="kw-${i}" value="" placeholder="${tStr('sugg.guide_keywords_hint')}"></label>
          </div></div>`;
        rows.append(host.firstElementChild);
        updateTotal(d);
      },
      delpoint: (b, e, d) => { b.closest('.ge-row')?.remove(); updateTotal(d); },
    },
  });
  const updateTotal = d => {
    const el = $('#geTotal', d); if (!el) return;
    const total = totalOf(readRows(d));
    el.textContent = tStr('sugg.guide_total', { total: fmtNum(total), max: fmtNum(max) });
    el.style.color = Math.abs(total - max) > 0.005 ? '#E02424' : '';
  };
  dlg.addEventListener('input', () => updateTotal(dlg));
  updateTotal(dlg);
  return dlg;
}
