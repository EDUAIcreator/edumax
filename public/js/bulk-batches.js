/* ---------- Mục "Đợt chấm" trên trang Chờ chấm — phần 3 (30/12) ----------
 * Danh sách đợt chấm hàng loạt gần đây: giờ, người chấm, số bài, trạng thái,
 * nút [Hoàn tác] khi được phép (nháp/đã chấm-chưa công bố), [Công bố] khi
 * đã chấm-chưa công bố. Bấm vào một đợt để xem chi tiết + nhật ký; đợt đã
 * công bố cho đổi điểm từng bài (bắt buộc nhập lý do).
 * Lắng nghe sự kiện 'edumax-bulk-approved' (P2 phát sau khi duyệt xong một
 * đợt) để tải lại danh sách. Mọi chuỗi giao diện qua t()/tStr() — không viết
 * chữ Việt cứng trong file này (test i18n quét public/js). */
import { $, api, html, put, dt, toast, modal, guard } from './core.js';
import { t, tStr, fmtNum } from './i18n.js';

const STATUS_KEY = s => 'batch.status_' + (s || 'draft');
const ACTION_KEY = a => 'batch.audit_action_' + a;
const centsOut = c => (c === null || c === undefined) ? '—' : fmtNum(c / 100);

const detailModal = async (batchId, refresh) => {
  const d = await api('bulkBatchDetail', { batch_id: batchId });
  const b = d.batch;
  const canChange = b.status === 'published';
  let dlg = null;
  const changeOne = async it => {
    modal({
      title: tStr('batch.change_points'),
      body: html`<p class="mut sm">${it.student ? it.student.name : ''} · ${it.qid}</p>
        <label class="f"><span>${t('batch.new_points')}</span><input name="points" type="number" step="0.25" min="0" value="${it.current_cents === null || it.current_cents === undefined ? '' : String(it.current_cents / 100)}" required></label>
        <label class="f"><span>${t('batch.reason_label')}</span><textarea name="reason" rows="3" placeholder="${t('batch.reason_ph')}" required></textarea></label>`,
      okText: tStr('batch.change_points'),
      ok: async f => {
        const reason = String(f.reason || '').trim();
        if (!reason) throw new Error(tStr('batch.reason_required'));
        const pts = Number(String(f.points).replace(',', '.'));
        if (!Number.isFinite(pts) || pts < 0) throw new Error(tStr('batch.bad_points'));
        await api('changePublishedPoints', { kind: it.kind, ref_id: it.ref_id, qid: it.qid, points: pts, reason });
        toast(tStr('batch.changed'));
        dispatchEvent(new Event('edumax-cho-cham'));
        dlg?.close();
        await detailModal(batchId, refresh);
        refresh();
      },
    });
  };
  dlg = modal({
    title: tStr('batch.detail_title'),
    wide: true,
    body: html`<p class="mut sm">${dt(b.updated)} · ${t(STATUS_KEY(b.status))} · ${t('batch.col_count')}: ${b.item_count}</p>
      <div class="tw"><table><thead><tr><th>${t('batch.col_student')}</th><th>${t('batch.col_question')}</th><th class="n">${t('batch.col_machine')}</th><th class="n">${t('batch.col_final')}</th><th class="n">${t('batch.col_prev')}</th><th class="n">${t('batch.col_current')}</th><th></th></tr></thead>
      <tbody>${d.items.map(it => html`<tr><td>${it.student ? it.student.name : '—'}</td><td>${it.qid}</td><td class="n">${centsOut(it.machine_cents)}</td><td class="n">${centsOut(it.final_cents)}</td><td class="n">${centsOut(it.prev_cents)}</td><td class="n">${centsOut(it.current_cents)}</td><td>${canChange ? html`<button type="button" class="btn min" data-change="${it.kind}:${it.ref_id}:${it.qid}">${t('batch.change_points')}</button>` : ''}</td></tr>`)}</tbody></table></div>
      ${d.audit.length ? html`<h3 class="mt">${t('batch.audit_title')}</h3><ul>${d.audit.map(a => html`<li class="sm">${dt(a.at)} — ${a.grader_name || ''} · ${t(ACTION_KEY(a.action))} · ${a.ref_id} · ${a.qid} · ${centsOut(a.machine_cents)} → ${centsOut(a.final_cents)}${a.reason ? html` · <i>${a.reason}</i>` : ''}</li>`)}</ul>` : ''}`,
    ok: null,
  });
  // Nút "Đổi điểm" nằm trong modal vừa mở: gắn xử lý trên chính dialog đó.
  dlg.addEventListener('click', e => {
    const btn = e.target.closest('[data-change]');
    if (!btn) return;
    const [kind, refId, qid] = btn.dataset.change.split(':');
    const it = d.items.find(x => x.kind === kind && x.ref_id === refId && x.qid === qid);
    if (it) changeOne(it);
  });
};

/* Vẽ danh sách đợt vào el. getFilter(): {class_id, assignment_id}.
 * Bỏ qua lần tải trùng bộ lọc (trang Chờ chấm vẽ lại nhiều lần khi gõ tìm). */
let lastKey = '', lastAt = 0;
export async function renderBulkBatches(el, filter = {}) {
  if (!el) return;
  const key = JSON.stringify(filter);
  if (key === lastKey && Date.now() - lastAt < 30000) return;
  lastKey = key; lastAt = Date.now();
  const d = await api('listBulkBatches', { assignment_id: filter.assignment_id || '', class_id: filter.class_id || '' });
  const list = d.batches || [];
  if (!list.length) { put(el, ''); return; }
  put(el, html`<section class="card cc-batches" aria-labelledby="ccBatchTitle"><h2 id="ccBatchTitle">${t('batch.title')} (${list.length})</h2>
    <div class="tw"><table><thead><tr><th>${t('batch.col_time')}</th><th>${t('batch.col_grader')}</th><th class="n">${t('batch.col_count')}</th><th>${t('batch.col_status')}</th><th></th></tr></thead>
    <tbody>${list.map(b => html`<tr><td>${dt(b.updated)}</td><td>${b.grader_name || '—'}</td><td class="n">${b.item_count}</td><td>${t(STATUS_KEY(b.status))}</td>
      <td><button type="button" class="btn min" data-detail="${b.id}">${t('batch.detail')}</button>
      ${b.status === 'approved' ? html`<button type="button" class="btn min pri" data-publish="${b.id}">${t('batch.publish')}</button>` : ''}
      ${(b.status === 'draft' || b.status === 'approved') ? html`<button type="button" class="btn min" data-undo="${b.id}">${t('batch.undo')}</button>` : ''}</td></tr>`)}</tbody></table></div></section>`);
  el.onclick = e => {
    const det = e.target.closest('[data-detail]');
    if (det) { guard(() => detailModal(det.dataset.detail, () => renderBulkBatches(el, filter))); return; }
    const un = e.target.closest('[data-undo]');
    if (un) {
      modal({
        title: tStr('batch.undo'), danger: true,
        body: html`<p>${t('batch.undo_confirm')}</p>`,
        okText: tStr('batch.undo'),
        ok: async () => { await api('undoBulkBatch', { batch_id: un.dataset.undo }); toast(tStr('batch.undone')); lastKey = ''; dispatchEvent(new Event('edumax-cho-cham')); await renderBulkBatches(el, filter); },
      });
      return;
    }
    const pub = e.target.closest('[data-publish]');
    if (pub) {
      modal({
        title: tStr('batch.publish'),
        body: html`<p>${t('batch.publish_confirm')}</p>`,
        okText: tStr('batch.publish'),
        ok: async () => {
          const r = await api('publishBulkBatch', { batch_id: pub.dataset.publish });
          toast(r.skipped ? tStr('batch.published_skip', { count: r.published, skipped: r.skipped }) : tStr('batch.published', { count: r.published }));
          lastKey = ''; dispatchEvent(new Event('edumax-cho-cham')); await renderBulkBatches(el, filter);
        },
      });
    }
  };
}

/* Gắn mục "Đợt chấm" vào el trên trang Chờ chấm; tải lại khi có đợt mới
 * được duyệt (sự kiện edumax-bulk-approved) và khi bộ lọc đổi (qua
 * refresh() mà trang gọi trong renderMain). Trả refresh(force). */
let activeBulkHandler = null;
export function mountBulkBatches(el, getFilter) {
  if (!el) return () => {};
  const refresh = (force = false) => { if (force) lastKey = ''; return renderBulkBatches(el, getFilter()); };
  if (activeBulkHandler) document.removeEventListener('edumax-bulk-approved', activeBulkHandler);
  activeBulkHandler = () => refresh(true);
  document.addEventListener('edumax-bulk-approved', activeBulkHandler);
  refresh();
  return refresh;
}
export { detailModal as openBulkBatchDetail };
