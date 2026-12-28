/* Bảng tiêu chí: chấm tự luận / thực hành / sản phẩm — giao diện giáo viên & học sinh.
 * Điểm tiêu chí lưu theo xu ở máy chủ nên tổng điểm không lệch do số thực;
 * giao diện chỉ hiển thị điểm đã làm tròn 2 chữ số. Style chỉ dùng inline. */
import { $, $$, api, esc, html, put, st, toast, guard, num, day, dt, head, ic, modal, confirm, empty, tabs, opts, grades, save, upload, reload, onLeave, raw, rich, qimg } from './core.js';
import { t, tHtml, tStr } from './i18n.js';

const pts = c => num(c / 100);
const rubMax = r => r.criteria.reduce((a, c) => a + Math.max(0, ...c.levels.map(l => l.pts)), 0) / 100;
const FRAME = () => tStr('rubrics.khung_goi_y');
const CSV_HELP = () => tStr('rubrics.csv_help_prose') + '\n' + 'Tiêu chí,Mức,Mô tả mức,Điểm mức\nTrình bày,Chưa đạt,Chưa có mở bài,0\nTrình bày,Đạt,Có mở bài rõ ràng,1\nTrình bày,Tốt,Mở bài gây ấn tượng,2';
const fmtQ = q => q.text || q.name || '';

/* ---------------- Hub bảng tiêu chí (giáo viên) ---------------- */
export async function hub(m, _, qs) {
  const tab = qs.get('tab') || 'rubric';
  const [list, subjects] = await Promise.all([api('rubrics'), api('subjects')]);
  const go = t => location.hash = '#/tieu-chi?tab=' + t;
  put(m, html`${head(tStr('rubrics.bang_tieu_chi'), tStr('rubrics.head_mo_ta'), html`<button class="btn" data-a="import">${t('rubrics.nhap_tu_excel_csv')}</button><button class="btn pri" data-a="new">${ic('plus')}${t('rubrics.tao_bang_tieu_chi')}</button>`)}
  ${tabs([['rubric', tStr('rubrics.bang_tieu_chi')], ['link', tStr('rubrics.gan_vao_bai')], ['bank', tStr('rubrics.ngan_hang_nhan_xet')]], tab)}
  ${tab === 'rubric' ? html`${list.length ? html`<div class="card flat"><div class="tw"><table><thead><tr><th>${t('rubrics.bang_tieu_chi')}</th><th>${t('material.mon')}</th><th>${t('material.khoi')}</th><th class="n">${t('rubrics.diem_toi_da')}</th><th>${t('rubrics.cho_xem_truoc')}</th><th></th></tr></thead><tbody>${list.map((r, i) => html`<tr><td class="t0"><b lang="vi" data-user-content>${r.title}</b><small>${t('rubrics.tieu_chi_count', { count: r.criteria.length })} · ${t('rubrics.muc_count', { count: r.criteria.reduce((a, c) => a + c.levels.length, 0) })}</small></td><td lang="vi" data-user-content>${subjects.find(s => s.id === r.subject_id)?.name || '—'}</td><td>${r.grade ? tStr('mobile.lop') + ' ' + r.grade : '—'}</td><td class="n"><b>${num(rubMax(r))}</b></td><td>${r.show ? tag(tStr('rubrics.co'), 'ok') : tag(tStr('rubrics.khong'))}</td><td><div class="row"><button class="btn min" data-a="edit" data-i="${i}">${t('material.sua')}</button><button class="btn min" data-a="imp" data-i="${i}">${t('rubrics.sao_chep')}</button><button class="btn min dan" data-a="del" data-i="${i}">${t('music.xoa')}</button></div></td></tr>`)}</tbody></table></div></div>` : empty(tStr('rubrics.chua_co_bang_tieu_chi'), tStr('rubrics.tao_bang_mau_roi_gan'), html`<button class="btn pri" data-a="new">${t('rubrics.tao_bang_tieu_chi')}</button>`)}` : ''}
  ${tab === 'link' ? html`<div id="linkbox"></div>` : ''}
  ${tab === 'bank' ? html`<div id="bankbox"></div>` : ''}`);
  const ed = r => {
    const d = { id: r?.id, title: r?.title || '', subject_id: r?.subject_id || '', grade: r?.grade || '', show: !!r?.show, criteria: r ? JSON.parse(JSON.stringify(r.criteria)) : [{ title: '', levels: [{ label: '', desc: '', pts: 0 }, { label: '', desc: '', pts: 1 }] }] };
    const body = () => html`<label class="f"><span>${t('rubrics.ten_bang_tieu_chi')}</span><input name="title" value="${d.title}" maxlength="200" required></label>
    <div class="row"><label class="f"><span>${t('material.mon')}</span><select name="subject_id">${opts([['', '—'], ...subjects.map(s => [s.id, s.name])], d.subject_id)}</select></label><label class="f"><span>${t('material.khoi')}</span><select name="grade">${opts([['', '—'], ...grades], d.grade)}</select></label><label class="f"><span><input type="checkbox" name="show" ${d.show ? 'checked' : ''}> ${t('rubrics.cho_hoc_sinh_xem_truoc')}</span><small class="mut">${t('rubrics.co_the_doi_rieng_cho_tung')}</small></label></div>
    <p class="mut sm">${t('rubrics.moi_tieu_chi_co_nhieu_muc')}</p>
    <div id="crits">${d.criteria.map((c, i) => html`<fieldset class="card" style="margin:8px 0;padding:10px"><legend>${t('rubrics.tieu_chi_2')} ${i + 1}</legend><div class="row"><label class="f grow"><span>${t('rubrics.ten_tieu_chi')}</span><input name="c${i}_title" value="${c.title}" maxlength="200"></label><button type="button" class="btn min dan" data-a="delc" data-i="${i}">${t('rubrics.xoa_tieu_chi')}</button></div>${c.levels.map((l, j) => html`<div class="row"><label class="f grow"><span>${t('rubrics.muc_2', { j1: esc(j + 1) })}</span><input name="c${i}_l${j}_label" value="${l.label}" maxlength="60"></label><label class="f grow"><span>${t('rubrics.mo_ta')}</span><input name="c${i}_l${j}_desc" value="${l.desc}" maxlength="1000"></label><label class="f" style="max-width:110px"><span>${t('rubrics.diem_label')}</span><input name="c${i}_l${j}_pts" type="number" min="0" max="10" step="0.25" value="${l.pts / 100}"></label><button type="button" class="btn min dan" data-a="dell" data-c="${i}" data-l="${j}" aria-label="${t('rubrics.xoa_muc')}">×</button></div>`) }<button type="button" class="btn min" data-a="addl" data-i="${i}">${t('rubrics.them_muc')}</button></fieldset>`)}</div>
    <button type="button" class="btn" data-a="addc">${t('rubrics.them_tieu_chi')}</button>`;
    const sync = dlg => { const f = new FormData($('form', dlg)); d.title = f.get('title') || ''; d.subject_id = f.get('subject_id') || ''; d.grade = f.get('grade') || ''; d.show = !!f.get('show'); d.criteria = d.criteria.map((c, i) => ({ ...c, title: f.get(`c${i}_title`) || '', levels: c.levels.map((l, j) => ({ ...l, label: f.get(`c${i}_l${j}_label`) || '', desc: f.get(`c${i}_l${j}_desc`) || '', pts: Number(f.get(`c${i}_l${j}_pts`)) || 0 })) })); };
    modal({ title: r ? tStr('rubrics.sua_bang_tieu_chi') : tStr('rubrics.tao_bang_tieu_chi'), wide: true, body: body(), okText: tStr('rubrics.luu_bang_tieu_chi'), ok: async (f, dlg) => {
      sync(dlg); const criteria = d.criteria.map(c => ({ id: c.id, title: c.title, levels: c.levels.map(l => ({ id: l.id, label: l.label, desc: l.desc, pts: l.pts })) }));
      const out = await api('saveRubric', { id: d.id, title: d.title, subject_id: d.subject_id || null, grade: d.grade ? Number(d.grade) : null, show: d.show, criteria });
      toast(tStr('rubrics.da_luu_bang_tieu_chi')); reload(); return out;
    }, acts: {
      addc: (b, e, dlg) => { sync(dlg); d.criteria.push({ title: '', levels: [{ label: '', desc: '', pts: 0 }, { label: '', desc: '', pts: 1 }] }); put($('.bd', dlg), body()); },
      delc: (b, e, dlg) => { sync(dlg); d.criteria.splice(+b.dataset.i, 1); put($('.bd', dlg), body()); },
      addl: (b, e, dlg) => { sync(dlg); d.criteria[+b.dataset.i].levels.push({ label: '', desc: '', pts: 0 }); put($('.bd', dlg), body()); },
      dell: (b, e, dlg) => { sync(dlg); d.criteria[+b.dataset.c].levels.splice(+b.dataset.l, 1); put($('.bd', dlg), body()); },
    } });
  };
  const handlers = {
    new: () => ed(),
    import: () => modal({ title: tStr('rubrics.nhap_bang_tieu_chi_tu_excel_csv'), wide: true, body: html`<pre class="mut sm" style="white-space:pre-wrap;font-family:inherit">${CSV_HELP()}</pre><label class="f"><span>${t('rubrics.file_xlsx_toi_da_2_mb')}</span><input type="file" id="impFile" accept=".xlsx"></label><label class="f"><span>${t('rubrics.hoac_dan_noi_dung_csv')}</span><textarea id="impCsv" rows="6" placeholder="Tiêu chí,Mức,Mô tả mức,Điểm mức"></textarea></label>`, okText: tStr('rubrics.nhap'), ok: async (f, dlg) => {
      const file = $('#impFile', dlg).files[0]; let r;
      if (file) { const bytes = new Uint8Array(await file.arrayBuffer()); let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); r = await api('importRubric', { xlsx: btoa(bin) }); }
      else { const csv = $('#impCsv', dlg).value.trim(); if (!csv) throw new Error(tStr('rubrics.hay_chon_file_xlsx_hoac_dan_noi_dung_csv')); r = await api('importRubric', { csv }); }
      toast(tStr('rubrics.da_nhap_bang_tieu_chi')); reload(); return r;
    } }),
    edit: b => ed(list[+b.dataset.i]),
    imp: b => ed({ ...list[+b.dataset.i], id: undefined, title: list[+b.dataset.i].title + ' ' + tStr('rubrics.ban_sao') }),
    del: b => confirm(tStr('rubrics.xoa_bang_tieu_chi'), `“${list[+b.dataset.i].title}${tHtml('rubrics.se_bi_xoa_bang_dang_gan')}`, tStr('music.xoa'), async () => { await api('deleteRubric', { id: list[+b.dataset.i].id }); toast(tStr('rubrics.da_xoa')); reload(); }),
    tab: b => go(b.dataset.k),
  };
  if (tab === 'bank') bankBox($('#bankbox'));
  if (tab === 'link') linkBox($('#linkbox'), list);
  return handlers;
}
async function bankBox(box) {
  const list = await api('commentBank');
  put(box, html`<div class="card"><p class="mut">${FRAME}</p><p class="mut sm">${t('rubrics.cau_nhan_xet_luu_o_day')}</p>
  <div class="row"><input id="newc" placeholder="${t('rubrics.cau_nhan_xet_hay_dung')}" maxlength="1000" style="flex:1"><button class="btn pri" data-a="addc">${t('rubrics.luu_cau_nay')}</button></div>
  ${list.length ? html`<ul class="list">${list.map(c => html`<li><div class="grow"><div class="q">${c.text}</div><small class="mut">${day(c.created)}</small></div><button class="btn min dan" data-a="delc" data-i="${c.id}">${t('music.xoa')}</button></li>`)}</ul>` : html`<p class="mut">${t('rubrics.chua_co_cau_nhan_xet')}</p>`}</div>`);
  box.onclick = async e => { const b = e.target.closest('[data-a]'); if (!b) return; await guard(async () => { if (b.dataset.a === 'addc') { const t = $('#newc', box).value.trim(); if (!t) throw new Error(tStr('rubrics.chua_nhap_cau_nhan_xet')); await api('saveComment', { text: t }); toast(tStr('rubrics.da_luu')); reload(); } if (b.dataset.a === 'delc') { await api('deleteComment', { id: b.dataset.i }); toast(tStr('rubrics.da_xoa')); reload(); } }); };
}
async function linkBox(box, rubrics) {
  const essays = await api('essays'), contests = await api('contests');
  const rubOpts = r => opts(rubrics.map(x => [x.id, `${tHtml('rubrics.toi_da', { title: x.title, numrubMaxx: num(rubMax(x)) })}`]), r);
  put(box, html`<div class="card"><h2>${t('rubrics.bai_tu_luan')}</h2>${essays.length ? html`<ul class="list">${essays.map(e => html`<li><div class="grow"><b lang="vi" data-user-content>${e.title}</b><span class="sub">${e.class_name} · ${t('rubrics.da_nop_da_cham', { subs: esc(e.subs), graded: esc(e.graded) })}</span></div><button class="btn min" data-a="eq" data-i="${e.id}">${t('rubrics.gan_tieu_chi')}</button></li>`)}</ul>` : html`<p class="mut">${t('rubrics.chua_co_bai_tu_luan')}</p>`}<h2 class="mt">${t('mobile.ky_thi')}</h2>${contests.length ? html`<ul class="list">${contests.map(c => html`<li><div class="grow"><b lang="vi" data-user-content>${c.title}</b><span class="sub">${c.class_name || ''} · ${c.state === 'open' ? tStr('collab.dang_mo') : c.state === 'soon' ? tStr('core.state_soon') : tStr('core.state_closed')}</span></div><button class="btn min" data-a="cq" data-i="${c.id}">${t('rubrics.gan_tieu_chi')}</button></li>`)}</ul>` : html`<p class="mut">${t('rubrics.chua_co_ky_thi')}</p>`}</div><div id="qlist"></div>`);
  const row = (kind, targetId, q, cur) => {
    const sel = rubOpts(cur?.rubric_id);
    return html`<div class="row" style="align-items:flex-end;flex-wrap:wrap"><div class="grow"><b>${fmtQ(q)}</b><small class="mut"> ${t('rubrics.toi_da_2')} ${q.max !== undefined ? num(q.max) : tStr('rubrics.theo_nhom')} ${t('exam.diem')}</small></div><label class="f" style="min-width:260px"><span>${t('rubrics.bang_tieu_chi')}</span><select id="r-${kind}-${targetId}-${q.id}">${opts([['', tStr('rubrics.chua_gan')]], '')}${sel}</select></label><label class="f"><span><input type="checkbox" id="s-${kind}-${targetId}-${q.id}" ${cur?.show ? 'checked' : ''}> ${t('rubrics.cho_xem_truoc')}</span></label><button class="btn min pri" data-a="link" data-kind="${kind}" data-t="${targetId}" data-q="${q.id}">${t('rubrics.gan')}</button>${cur ? html`<button class="btn min dan" data-a="unlink" data-i="${cur.id}">${t('rubrics.go')}</button>` : ''}</div>`;
  };
  box.onclick = async e => { const b = e.target.closest('[data-a]'); if (!b) return; const ql = $('#qlist', box);
    await guard(async () => {
      if (b.dataset.a === 'eq') { const d = await api('essay', { id: b.dataset.i }), links = await api('rubricLinks', { kind: 'essay', target_id: d.id });
        put(ql, html`<div class="card"><h3 lang="vi" data-user-content>${d.title}</h3>${d.questions.map(q => row('essay', d.id, q, links.find(l => l.question_id === q.id))).join('')}</div>`); }
      if (b.dataset.a === 'cq') { const d = await api('contest', { id: b.dataset.i });
        const qs = d.sets.flatMap(s => J(s.content).filter(x => x.type === 'essay').map(q => ({ set: s, q })));
        const links = {}; for (const { set } of qs) links[set.id] = await api('rubricLinks', { kind: 'set', target_id: set.id });
        put(ql, html`<div class="card"><h3 lang="vi" data-user-content>${d.title}</h3>${qs.length ? qs.map(({ set, q }) => html`<div style="border-top:1px solid var(--line);padding:8px 0"><small class="mut">${t('rubrics.bo_de_label')} ${set.title || ''}</small>${row('set', set.id, q, (links[set.id] || []).find(l => l.question_id === q.id))}</div>`).join('') : html`<p class="mut">${t('rubrics.bo_de_khong_co_cau_tu_luan')}</p>`}</div>`); }
      if (b.dataset.a === 'link') { const { kind, t, q } = b.dataset, rid = $(`#r-${kind}-${t}-${q}`, box).value, show = $(`#s-${kind}-${t}-${q}`, box).checked; if (!rid) throw new Error(tStr('rubrics.hay_chon_mot_bang_tieu_chi')); await api('linkRubric', { kind, target_id: t, question_id: q, rubric_id: rid, show }); toast(tStr('rubrics.da_gan_bang_tieu_chi')); reload(); }
      if (b.dataset.a === 'unlink') { await api('unlinkRubric', { id: b.dataset.i }); toast(tStr('rubrics.da_go_lien_ket')); reload(); }
    });
  };
}
const J = s => { try { return JSON.parse(s || '[]'); } catch { return []; } };

/* ---------------- Màn hình chấm chung ---------------- */
function rubricPanel(d, state) {
  if (!d.rubric) return html`<div class="card"><p class="mut">${t('rubrics.cau_nay_chua_gan_bang_tieu')} <a href="#/tieu-chi?tab=link">${t('rubrics.bang_tieu_chi_gan_vao_bai')}</a> ${t('rubrics.de_gan_roi_quay_lai_cham')}</p></div>`;
  const total = d.rubric.criteria.reduce((a, c) => a + (state.levels[c.id] ? (c.levels.find(l => l.id === state.levels[c.id])?.pts || 0) : 0), 0);
  return html`<div class="card"><div class="row sp"><h2 lang="vi" data-user-content>${d.rubric.title}</h2><b>${t('rubrics.tong')} <span id="rtot">${pts(total)}</span> ${t('exam.diem')}</b></div>
  ${d.rubric.criteria.map((c, i) => html`<div style="margin:10px 0"><b>${i + 1}. ${c.title}</b><div class="row" style="flex-wrap:wrap;margin-top:4px">${c.levels.map(l => html`<button type="button" class="btn min ${state.levels[c.id] === l.id ? 'pri' : ''}" data-a="level" data-c="${c.id}" data-l="${l.id}" aria-pressed="${state.levels[c.id] === l.id}">${l.label}${l.desc ? ` — ${l.desc}` : ''} · ${pts(l.pts)}</button>`)}</div></div>`)}
  <p class="mut sm">${t('rubrics.phim_tat')} <b>1–9</b> ${t('rubrics.chon_muc_cho_tieu_chi_chua')} <b>J / K</b> ${t('rubrics.chuyen_bai')} <b>Ctrl+Enter</b> ${t('rubrics.luu_diem_phim_tat')}</p></div>`;
}
function marksHTML(marks) {
  if (!marks.length) return html`<p class="mut sm">${t('rubrics.chua_co_nhan_xet_dinh_kem')}</p>`;
  return html`<ul class="list">${marks.map((m, i) => html`<li><div class="grow"><b>${m.type === 'image' ? tStr('rubrics.khoanh_tren_anh') : m.type === 'note' ? tStr('rubrics.nhan_xet_chung') : tStr('rubrics.doan_van')}</b>${m.anchor ? html`<div class="q">${m.anchor}</div>` : ''}<div>${m.text}</div></div><button class="btn min dan" data-a="delmark" data-i="${i}">${t('music.xoa')}</button></li>`)}</ul>`;
}
function bankSelect(bank) { return html`<label class="f"><span>${t('rubrics.chen_cau_nhan_xet_co_san')}</span><select id="bankSel">${opts([['', tStr('rubrics.chon_cau')], ...bank.map(b => [b.text, b.text.slice(0, 60)])], '')}</select></label>`; }
function bindBank() { const s = $('#bankSel'); if (!s) return; s.onchange = () => { if (!s.value) return; const t = $('#cmBox'); t.value = (t.value ? t.value + '\n' : '') + s.value; s.value = ''; t.focus(); }; }
function ansHTML(text, marks) {
  // Tô sáng các đoạn đã gắn nhận xét (chỉ đoạn đầu tiên của mỗi neo).
  let parts = [{ t: text || '', mark: false }];
  for (const m of marks.filter(x => x.type === 'text' && x.anchor)) {
    const next = [];
    for (const p of parts) { if (p.mark) { next.push(p); continue; } const i = p.t.indexOf(m.anchor); if (i < 0) { next.push(p); continue; } if (i) next.push({ t: p.t.slice(0, i), mark: false }); next.push({ t: m.anchor, mark: true }); if (i + m.anchor.length < p.t.length) next.push({ t: p.t.slice(i + m.anchor.length), mark: false }); }
    parts = next;
  }
  return raw(`<div class="q" id="ansText" style="white-space:pre-wrap">${parts.map(p => p.mark ? `<mark>${esc(p.t)}</mark>` : esc(p.t)).join('')}</div>`);
}
function keys(onSave, onNav) {
  let live = true; onLeave(() => { live = false; });
  document.addEventListener('keydown', function h(e) {
    if (!live) { document.removeEventListener('keydown', h); return; }
    const tag = (e.target.tagName || '').toLowerCase();
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSave(); return; }
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
    if (e.key === 'j' || e.key === 'J') onNav(1); if (e.key === 'k' || e.key === 'K') onNav(-1);
    if (/^[1-9]$/.test(e.key)) { const btns = $$('[data-a="level"]'); const first = btns.find(b => !b.classList.contains('pri')); const crit = first ? first.dataset.c : null; if (!crit) return; const pick = $$(`[data-a="level"][data-c="${crit}"]`)[+e.key - 1]; if (pick) pick.click(); }
  });
}

/* ---------------- Chấm câu tự luận trong bài thi (theo từng câu, cả lớp) ---------------- */
export async function gradeAttempt(m, [attemptId, qid], qs) {
  const anon = qs.get('anon') === '1';
  const d = await api('rubricAttempt', { attempt_id: attemptId, qid, anon });
  const note = d.score ? (d.marks.find(m => m.type === 'note')?.text || '') : '';
  const state = { levels: Object.fromEntries((d.score?.levels || []).map(p => [p.criterionId, p.levelId])), marks: d.score ? JSON.parse(JSON.stringify(d.marks.filter(m => m.type !== 'note'))) : [], comment: '' };
  const idx = d.queue.findIndex(q => q.attempt_id === attemptId);
  const save = async () => {
    if (!d.rubric) throw new Error(tStr('rubrics.cau_nay_chua_gan_bang_tieu_chi'));
    const r = await api('saveRubricScore', { attempt_id: attemptId, qid, levels: state.levels, marks: state.marks, comment: $('#cmBox').value });
    toast(`${tHtml('rubrics.da_luu_diem_2')} ${num(r.total)} cho ${d.anon ? d.code : (d.who?.name || '')}.`);
    if (r.score !== null && r.score !== undefined) reload();
  };
  put(m, html`${head(`${tHtml('rubrics.cham')} ${d.title}`, `${d.anon ? tStr('rubrics.che_do_an_danh_2') + d.code : (d.who?.name || '')} ${tHtml('rubrics.bai')} ${idx + 1}/${tHtml('rubrics.cau_toi_da_2', { count: d.queue.length, max: d.question.max })}`, html`<label class="f" style="margin:0"><span><input type="checkbox" data-a="anon" ${d.anon ? 'checked' : ''}> ${t('rubrics.an_ten_khi_cham')}</span></label><a class="btn" href="#/ky-thi/${d.contest_id}">${t('rubrics.ve_trang_giam_sat')}</a>`, [[d.title, `#/ky-thi/${d.contest_id}`], [tStr('rubrics.cham_tu_luan'), '']])}
  <div class="cols" style="grid-template-columns:1.2fr .8fr">
  <div>
    <div class="card"><h2>${t('rubrics.cau_hoi')}</h2>${rich(d.question.text)}${d.question.image ? qimg(d.question.image) : ''}</div>
    <div class="card"><div class="row sp"><h2>${t('rubrics.bai_lam')}</h2><button class="btn min" data-a="selmark">${t('rubrics.gan_nhan_xet_cho_doan_dang')}</button></div>
    ${d.answer ? ansHTML(d.answer.text || '', state.marks) : html`<p class="mut">${t('rubrics.hoc_sinh_chua_lam_cau_nay')}</p>`}
    <h3 class="mt">${t('rubrics.nhan_xet_dinh_kem')}</h3><div id="marks">${marksHTML(state.marks)}</div></div>
  </div>
  <div>
    <div id="rpanel">${rubricPanel(d, state)}</div>
    <div class="card"><h2>${t('rubrics.nhan_xet_chung')}</h2>${bankSelect(d.bank)}
    <label class="f"><span>${t('rubrics.nhan_xet_khung_3_phan_lam')}</span><textarea id="cmBox" rows="5" placeholder="${t('rubrics.placeholder_nhan_xet_3_phan')}"></textarea></label>
    <div class="row"><button class="btn pri" data-a="save">${t('rubrics.luu_diem')}</button><button class="btn" data-a="clear">${t('rubrics.xoa_diem_cau_nay')}</button><label class="f" style="margin:0"><span><input type="checkbox" id="pubBox" data-a="pub" ${d.score?.published ? 'checked' : ''}> ${t('rubrics.da_cong_bo_cho_hoc_sinh')}</span></label></div>
    <p class="mut sm">${t('rubrics.diem_chi_hoc_sinh_thay_sau')}</p></div>
    <div class="card"><h2>${t('rubrics.chuyen_bai_2')}</h2><div class="row">${idx > 0 ? html`<a class="btn" href="#/cham/${d.queue[idx - 1].attempt_id}/${qid}${anon ? '?anon=1' : ''}">${t('rubrics.bai_truoc_k')}</a>` : ''}${idx < d.queue.length - 1 ? html`<a class="btn pri" href="#/cham/${d.queue[idx + 1].attempt_id}/${qid}${anon ? '?anon=1' : ''}">${t('rubrics.bai_tiep_j')}</a>` : ''}</div>
    <div class="row" style="flex-wrap:wrap;margin-top:8px">${d.queue.map((q, i) => html`<a class="btn min ${q.attempt_id === attemptId ? 'pri' : ''}" href="#/cham/${q.attempt_id}/${qid}${anon ? '?anon=1' : ''}" title="${q.name || q.code}">${q.code}${q.scored ? ' ✓' : ''}</a>`)}</div></div>
  </div></div>`);
  bindBank();
  $('#cmBox').value = note;
  keys(() => guard(save), dir => { const n = d.queue[idx + dir]; if (n) location.hash = `#/cham/${n.attempt_id}/${qid}${anon ? '?anon=1' : ''}`; });
  const rerender = () => { put($('#rpanel'), rubricPanel(d, state)); put($('#marks'), marksHTML(state.marks)); };
  return {
    level: b => { const c = b.dataset.c, l = b.dataset.l; if (state.levels[c] === l) delete state.levels[c]; else state.levels[c] = l; rerender(); },
    save: b => guard(save, b),
    clear: b => guard(async () => { await api('saveRubricScore', { attempt_id: attemptId, qid, clear: true }); toast(tStr('rubrics.da_xoa_diem_cau_nay')); reload(); }, b),
    anon: b => { location.hash = `#/cham/${attemptId}/${qid}${b.checked ? '?anon=1' : ''}`; },
    selmark: () => {
      const sel = getSelection(); if (!sel || sel.isCollapsed) return toast(tStr('rubrics.hay_to_chon_mot_doan_trong_bai_lam_truoc'), true);
      const anchor = sel.toString().slice(0, 500);
      modal({ title: tStr('rubrics.gan_nhan_xet_vao_doan_da_chon'), body: html`<div class="q">${anchor}</div><label class="f"><span>${t('rubrics.nhan_xet')}</span><textarea name="text" rows="4" placeholder="${t('rubrics.placeholder_nhan_xet_3_phan')}"></textarea></label>`, ok: async f => { if (!f.text.trim()) throw new Error(tStr('rubrics.chua_nhap_nhan_xet')); state.marks.push({ type: 'text', anchor, text: f.text.trim() }); rerender(); toast(tStr('rubrics.da_gan_nhan_xet_luu_cung_diem_khi_bam_luu_die')); } });
    },
    delmark: b => { state.marks.splice(+b.dataset.i, 1); rerender(); },
    pub: async b => { try { await api('publishRubricScore', { kind: 'attempt', attempt_id: attemptId, qid, publish: b.checked }); toast(b.checked ? tStr('rubrics.da_cong_bo_diem_cau_nay_cho_hoc_sinh') : tStr('rubrics.da_an_diem_cau_nay')); } catch (e) { b.checked = !b.checked; throw e; } },
  };
}

/* ---------------- Chấm bài tự luận (kèm ảnh viết tay + nộp lại) ---------------- */
export async function gradeEssaySub(m, [subId, qid], qs) {
  const round = qs.get('vong') === null ? null : Number(qs.get('vong'));
  const d = await api('rubricEssaySub', { sub_id: subId, qid, round });
  const state = { levels: Object.fromEntries((d.score?.levels || []).map(p => [p.criterionId, p.levelId])), marks: d.score ? JSON.parse(JSON.stringify(d.marks)) : [] };
  const rounds = await api('essayResubs', { sub_id: subId }).catch(() => ({ rounds: [] }));
  const ans = d.answer || {};
  const save = async () => {
    if (!d.rubric) throw new Error(tStr('rubrics.cau_nay_chua_gan_bang_tieu_chi'));
    const r = await api('saveRubricEssayScore', { sub_id: subId, qid, round, levels: state.levels, marks: state.marks, comment: $('#cmBox').value });
    toast(`${tHtml('rubrics.da_luu_diem_2')} ${num(r.total)}${r.graded ? tStr('rubrics.da_du_diem_moi_cau_2') : ''}`);
    /* --- Bài chờ chấm (27/12): chấm từ trang Chờ chấm thì quay lại hàng chờ thay vì tải lại trang. --- */
    if (qs?.get('from') === 'cho-cham') { dispatchEvent(new Event('edumax-cho-cham')); location.hash = '#/cho-cham'; } else reload();
  };
  const imgMarks = (imgId, i) => state.marks.map((mk, n) => mk.type === 'image' && (mk.anchor || mk.img) === imgId ? html`<button type="button" class="mk" data-a="showmark" data-i="${n}" title="${mk.text}" style="position:absolute;left:${mk.x * 100}%;top:${mk.y * 100}%;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:50%;background:#B5121B;color:#fff;border:2px solid #fff;font-size:12px;cursor:pointer">${n + 1}</button>` : '').join('');
  put(m, html`${head(`${tHtml('rubrics.cham_2')} ${d.title}`, `${tHtml('rubrics.cau', { name: d.student?.name || '', slice060: d.question.text?.slice(0, 60) || '', max: num(d.question.max) })}${d.round !== null && d.round !== undefined ? tStr('rubrics.ban_nop_lai') + d.round : ''}`, html`<a class="btn" href="#/tu-luan/${d.essay_id}">${t('rubrics.ve_bai_tu_luan')}</a>${rounds.rounds.length > 1 ? html`<a class="btn" href="#/nop-lai-xem/${subId}">${t('rubrics.so_sanh_cac_ban_nop')}</a>` : ''}`, [[d.title, `#/tu-luan/${d.essay_id}`], [tStr('rubrics.cham_bai'), '']])}
  ${rounds.rounds.length > 1 ? html`<div class="card"><b>${t('rubrics.ban_nop')}</b> <a class="btn min ${d.round === null ? 'pri' : ''}" href="#/tu-luan/${subId}/cham/${qid}">${t('rubrics.ban_dau')}</a>${rounds.rounds.filter(r => r.round > 0).map(r => html`<a class="btn min ${d.round === r.round ? 'pri' : ''}" href="#/tu-luan/${subId}/cham/${qid}?vong=${r.round}">${t('rubrics.nop_lai')} ${r.round}${r.chosen ? tStr('rubrics.dang_tinh_diem_2') : ''}</a>`)} <span class="mut sm">${t('rubrics.cham_ban_nao_diem_luu_rieng')}</span></div>` : ''}
  <div class="cols" style="grid-template-columns:1.2fr .8fr">
  <div>
    <div class="card"><h2>${t('rubrics.cau_hoi')}</h2>${rich(d.question.text)}${d.question.guide ? html`<p class="mut sm">${t('rubrics.huong_dan_cham_label')} ${d.question.guide}</p>` : ''}</div>
    <div class="card"><div class="row sp"><h2>${t('rubrics.bai_lam')}</h2><button class="btn min" data-a="selmark">${t('rubrics.gan_nhan_xet_cho_doan_dang')}</button></div>
    ${ans.text ? ansHTML(ans.text, state.marks) : html`<p class="mut">${t('rubrics.bai_nay_khong_co_phan_chu')}</p>`}
    ${(ans.images || []).map((id, i) => html`<div style="position:relative;margin-top:10px" data-img="${id}"><img src="/file/${id}" alt="${t('rubrics.anh_bai_lam')} ${i + 1}" data-a="imgclick" style="max-width:100%;display:block;cursor:crosshair">${raw(imgMarks(id, i))}<small class="mut">${t('rubrics.bam_vao_anh_de_khoanh')}</small></div>`)}
    <h3 class="mt">${t('rubrics.nhan_xet_dinh_kem')}</h3><div id="marks">${marksHTML(state.marks)}</div></div>
  </div>
  <div>
    <div id="rpanel">${rubricPanel(d, state)}</div>
    <div class="card"><h2>${t('rubrics.nhan_xet_chung')}</h2>${bankSelect(d.bank)}
    <label class="f"><span>${t('rubrics.nhan_xet_khung_3_phan_lam')}</span><textarea id="cmBox" rows="5" placeholder="${t('rubrics.placeholder_nhan_xet_3_phan')}"></textarea></label>
    <div class="row"><button class="btn pri" data-a="save">${t('rubrics.luu_diem')}</button><button class="btn" data-a="clear">${t('rubrics.xoa_diem_cau_nay')}</button><label class="f" style="margin:0"><span><input type="checkbox" id="pubBox" data-a="pub" ${d.score?.published ? 'checked' : ''}> ${t('rubrics.da_cong_bo_cho_hoc_sinh')}</span></label></div>
    <p class="mut sm">${t('rubrics.diem_chi_hoc_sinh_thay_sau_2')}</p></div>
    <div class="card"><h2>${t('rubrics.chuyen_em')}</h2><div class="row">${d.queueIndex > 0 ? html`<a class="btn" href="#/tu-luan/${d.queue[d.queueIndex - 1].sub_id}/cham/${qid}">← ${d.queue[d.queueIndex - 1].name} (K)</a>` : ''}${d.queueIndex < d.queue.length - 1 ? html`<a class="btn pri" href="#/tu-luan/${d.queue[d.queueIndex + 1].sub_id}/cham/${qid}">${d.queue[d.queueIndex + 1].name} (J) →</a>` : ''}</div>
    <div class="row" style="flex-wrap:wrap;margin-top:8px">${d.queue.map(q => html`<a class="btn min ${q.sub_id === subId ? 'pri' : ''}" href="#/tu-luan/${q.sub_id}/cham/${qid}" title="${q.name}">${q.code}${q.scored ? ' ✓' : ''}</a>`)}</div></div>
  </div></div>`);
  bindBank();
  $('#cmBox').value = d.comment || '';
  /* --- Bài chờ chấm (27/12): mở từ trang Chờ chấm thì nút lưu thành "Lưu và chấm bài tiếp theo". --- */
  if (qs?.get('from') === 'cho-cham') { const sb = document.querySelector('button[data-a="save"]'); if (sb) sb.textContent = tStr('cho_cham.save_next'); }
  keys(() => guard(save), dir => { const n = d.queue[d.queueIndex + dir]; if (n) location.hash = `#/tu-luan/${n.sub_id}/cham/${qid}`; });
  const rerender = () => { put($('#rpanel'), rubricPanel(d, state)); put($('#marks'), marksHTML(state.marks)); };
  return {
    level: b => { const c = b.dataset.c, l = b.dataset.l; if (state.levels[c] === l) delete state.levels[c]; else state.levels[c] = l; rerender(); },
    save: b => guard(save, b),
    clear: b => guard(async () => { await api('saveRubricEssayScore', { sub_id: subId, qid, round, clear: true }); toast(tStr('rubrics.da_xoa_diem_cau_nay')); reload(); }, b),
    selmark: () => {
      const sel = getSelection(); if (!sel || sel.isCollapsed) return toast(tStr('rubrics.hay_to_chon_mot_doan_trong_bai_lam_truoc'), true);
      const anchor = sel.toString().slice(0, 500);
      modal({ title: tStr('rubrics.gan_nhan_xet_vao_doan_da_chon'), body: html`<div class="q">${anchor}</div><label class="f"><span>${t('rubrics.nhan_xet')}</span><textarea name="text" rows="4" placeholder="${t('rubrics.placeholder_nhan_xet_3_phan')}"></textarea></label>`, ok: async f => { if (!f.text.trim()) throw new Error(tStr('rubrics.chua_nhap_nhan_xet')); state.marks.push({ type: 'text', anchor, text: f.text.trim() }); rerender(); toast(tStr('rubrics.da_gan_nhan_xet_luu_cung_diem_khi_bam_luu_die')); } });
    },
    delmark: b => { state.marks.splice(+b.dataset.i, 1); rerender(); },
    imgclick: (b, e) => {
      const r = b.getBoundingClientRect(); const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      const imgId = b.closest('[data-img]').dataset.img;
      modal({ title: tStr('rubrics.danh_dau_tren_anh'), body: html`<p class="mut sm">${t('rubrics.vi_tri_anh', { x: Math.round(x * 100), y: Math.round(y * 100) })}</p><label class="f"><span>${t('rubrics.nhan_xet_tai_diem_nay')}</span><textarea name="text" rows="3" placeholder="${t('rubrics.placeholder_vi_du_nhan_xet')}"></textarea></label>`, ok: async f => { if (!f.text.trim()) throw new Error(tStr('rubrics.chua_nhap_nhan_xet')); state.marks.push({ type: 'image', img: imgId, x, y, text: f.text.trim() }); rerender(); toast(tStr('rubrics.da_danh_dau_tren_anh_luu_cung_diem_khi_bam_lu')); } });
    },
    showmark: b => { const mk = state.marks[+b.dataset.i]; modal({ title: tStr('rubrics.nhan_xet_tren_anh'), body: html`<p>${mk.text}</p><p class="mut sm">${t('rubrics.vi_tri_anh_ngan', { x: Math.round(mk.x * 100), y: Math.round(mk.y * 100) })}</p>`, okText: tStr('rubrics.xoa_dau_nay'), danger: true, ok: async () => { state.marks.splice(+b.dataset.i, 1); rerender(); } }); },
    pub: async b => { try { await api('publishRubricScore', { kind: 'essaysub', sub_id: subId, qid, publish: b.checked }); toast(b.checked ? tStr('rubrics.da_cong_bo_diem_cau_nay_cho_hoc_sinh') : tStr('rubrics.da_an_diem_cau_nay')); } catch (e) { b.checked = !b.checked; throw e; } },
  };
}

/* ---------------- Tự đánh giá & đánh giá chéo (học sinh) ---------------- */
export async function reviews(m) {
  const [rv, essays] = await Promise.all([api('myReviews'), api('essays')]);
  const done = new Set(rv.self.map(s => s.essay_id + '|' + s.qid));
  const withQs = await Promise.all(essays.filter(e => e.submitted).map(async e => ({ ...e, questions: (await api('essay', { id: e.id })).questions })) );
  put(m, html`${head(tStr('rubrics.danh_gia_cheo_tu_danh_gia'), tStr('rubrics.bai_ban_cham_chi_hien_ma_an_danh'))}
  <div class="card"><h2>${t('rubrics.bai_can_danh_gia')} (${rv.toWrite.filter(x => x.status === 'open').length})</h2>
  ${rv.toWrite.length ? rv.toWrite.map(p => html`<article style="border-top:1px solid var(--line);padding:10px 0"><div class="row sp"><b>${p.title} · ${p.code}</b>${p.status === 'submitted' ? tag(tStr('rubrics.da_gui_cho_duyet'), 'warn') : tag(tStr('rubrics.chua_danh_gia'), 'warn')}</div><p class="mut sm">${t('rubrics.cau_label')} ${p.question}</p><div class="q" style="white-space:pre-wrap">${p.answer || tStr('rubrics.bai_nay_khong_co_phan_chu_ngoac')}</div>${p.hasImage ? html`<p class="mut sm">${t('rubrics.bai_nay_co_anh_viet_tay')}</p>` : ''}
  ${p.status === 'open' ? html`<label class="f"><span>${t('rubrics.nhan_xet_cua_ban_khung')}</span><textarea id="rv-${p.id}" rows="4" placeholder="${t('rubrics.dieu_lam_tot_10_dieu_can')}"></textarea></label><button class="btn pri" data-a="send" data-i="${p.id}">${t('rubrics.gui_danh_gia')}</button>` : html`<div class="q" lang="vi" data-user-content>${p.body}</div>`}</article>`) : empty(tStr('rubrics.chua_co_bai_de_danh_gia'), tStr('rubrics.khi_giao_vien_chia_bai_cheo'))}
  </div>
  <div class="card"><h2>${t('rubrics.nhan_xet_cheo_ban_da_nhan')} (${rv.received.length})</h2>
  ${rv.received.length ? rv.received.map(p => html`<article style="border-top:1px solid var(--line);padding:10px 0"><b lang="vi" data-user-content>${p.title}</b><div class="q" lang="vi" data-user-content>${p.body}</div><small class="mut">${t('rubrics.da_duoc_giao_vien_duyet')}</small></article>`) : html`<p class="mut">${t('rubrics.chua_co_nhan_xet_nao_duoc_duyet')}</p>`}</div>
  <div class="card"><h2>${t('rubrics.tu_danh_gia_bai_cua_minh')}</h2>
  ${withQs.map(e => html`<article style="border-top:1px solid var(--line);padding:10px 0"><b lang="vi" data-user-content>${e.title}</b>${(e.questions || []).map(q => html`<div style="margin:8px 0"><p class="mut sm">${q.text}</p>${done.has(e.id + '|' + q.id) ? html`<div class="q" lang="vi" data-user-content>${rv.self.find(s => s.essay_id === e.id && s.qid === q.id)?.body}</div>` : html`<label class="f"><span>${t('rubrics.tu_danh_gia_cau_nay')}</span><textarea id="self-${e.id}-${q.id}" rows="3" placeholder="${t('rubrics.placeholder_tu_danh_gia')}"></textarea></label><button class="btn min" data-a="self" data-e="${e.id}" data-q="${q.id}">${t('rubrics.luu_tu_danh_gia')}</button>`}</div>`)} </article>`)}
  </div>`);
  return {
    send: b => guard(async () => { const t = $('#rv-' + b.dataset.i).value.trim(); if (!t) throw new Error(tStr('rubrics.chua_nhap_nhan_xet')); await api('savePeerReview', { id: b.dataset.i, body: t }); toast(tStr('rubrics.da_gui_danh_gia_cho_giao_vien_duyet')); reload(); }, b),
    self: b => guard(async () => { const t = $('#self-' + b.dataset.e + '-' + b.dataset.q).value.trim(); if (!t) throw new Error(tStr('rubrics.chua_nhap_tu_danh_gia')); await api('saveSelfReview', { essay_id: b.dataset.e, qid: b.dataset.q, body: t }); toast(tStr('rubrics.da_luu_tu_danh_gia')); reload(); }, b),
  };
}

/* ---------------- Hồ sơ học tập ---------------- */
export async function portfolio(m) {
  const [p, essays, results] = await Promise.all([api('portfolio'), api('essays'), api('myResults')]);
  const items = p ? JSON.parse(JSON.stringify(p.items)) : [];
  const essaySubs = essays.filter(e => e.submitted);
  const render = () => put($('#items'), items.length ? items.map((it, i) => html`<li><div class="grow"><b lang="vi" data-user-content>${it.title}</b><span class="sub">${it.meta}</span><input data-note="${i}" value="${it.note || ''}" placeholder="${t('rubrics.suy_ngam_ngan_ve_san_pham')}" maxlength="500" style="width:100%;margin-top:4px"></div><button class="btn min dan" data-a="del" data-i="${i}">${t('rubrics.bo')}</button></li>`) : html`<p class="mut">${t('rubrics.chua_chon_san_pham_nao')}</p>`);
  put(m, html`${head(tStr('rubrics.ho_so_hoc_tap'), tStr('rubrics.head_ho_so_mo_ta'))}
  <div class="card"><label class="f"><span>${t('rubrics.tieu_de_ho_so')}</span><input id="pfTitle" value="${p?.title || tStr('rubrics.ho_so_hoc_tap')}" maxlength="200"></label>
  <label class="f"><span>${t('rubrics.suy_ngam_chung')}</span><textarea id="pfRefl" rows="4" placeholder="${t('rubrics.placeholder_suy_ngam_chung')}">${p?.reflection || ''}</textarea></label>
  <label class="f"><span><input type="checkbox" id="pfShared" ${p?.shared ? 'checked' : ''}> ${t('rubrics.chia_se_trong_lop')}</span></label>
  <h3>${t('rubrics.san_pham_da_chon')} (${items.length}/30)</h3><ul class="list" id="items"></ul>
  <div class="row" style="flex-wrap:wrap"><label class="f" style="min-width:240px"><span>${t('rubrics.them_bai_tu_luan_da_nop')}</span><select id="addEssay">${opts([['', tStr('rubrics.chon_bai')], ...essaySubs.map(e => [e.id, e.title])], '')}</select></label><button class="btn" data-a="addE">${t('mobile.them')}</button>
  <label class="f" style="min-width:240px"><span>${t('rubrics.them_bai_thi_da_nop')}</span><select id="addAtt">${opts([['', tStr('rubrics.chon_bai')], ...results.filter(r => r.id).map(r => [r.id, `${r.title} — ${r.score === null ? tStr('rubrics.cho_cham') : r.score + ' ' + tStr('exam.diem')}`])], '')}</select></label><button class="btn" data-a="addA">${t('mobile.them')}</button></div>
  <div class="row mt"><button class="btn pri" data-a="save">${t('rubrics.luu_ho_so')}</button>${p ? html`<button class="btn" data-a="exp">${ic('download')}${t('rubrics.xuat_file_html_in_duoc')}</button>` : ''}</div>
  <p class="mut sm">${t('rubrics.file_html_xuat_ra_in_duoc')}</p></div>`);
  render();
  return {
    addE: b => guard(async () => { const id = $('#addEssay').value; if (!id) throw new Error(tStr('rubrics.hay_chon_mot_bai_tu_luan')); if (items.some(x => x.kind === 'essay' && x.ref === id)) throw new Error(tStr('rubrics.bai_nay_da_co_trong_ho_so')); const e = essaySubs.find(x => x.id === id); items.push({ kind: 'essay', ref: id, title: e?.title || tStr('rubrics.bai_tu_luan'), meta: tStr('rubrics.bai_tu_luan'), note: '' }); render(); }, b),
    addA: b => guard(async () => { const id = $('#addAtt').value; if (!id) throw new Error(tStr('rubrics.hay_chon_mot_bai_thi')); if (items.some(x => x.kind === 'attempt' && x.ref === id)) throw new Error(tStr('rubrics.bai_nay_da_co_trong_ho_so')); const r = results.find(x => x.id === id); items.push({ kind: 'attempt', ref: id, title: r?.title || tStr('rubrics.bai_thi'), meta: tStr('rubrics.bai_da_nop') + ' ' + (r?.score === null || r?.score === undefined ? tStr('rubrics.cho_cham') : r.score + ' ' + tStr('exam.diem')), note: '' }); render(); }, b),
    del: b => { items.splice(+b.dataset.i, 1); render(); },
    save: b => guard(async () => { $$('[data-note]').forEach(inp => { items[+inp.dataset.note].note = inp.value; }); await api('savePortfolio', { title: $('#pfTitle').value, reflection: $('#pfRefl').value, items, shared: $('#pfShared').checked }); toast(tStr('rubrics.da_luu_ho_so_hoc_tap')); reload(); }, b),
    exp: b => guard(async () => { const r = await api('exportPortfolio'); save(r.name, r.html, 'text/html'); toast(tStr('rubrics.da_tai_file_ho_so')); }, b),
  };
}
export async function portfolioOf(m, [userId]) {
  const d = await api('studentPortfolio', { user_id: userId });
  put(m, html`${head(`${tHtml('rubrics.ho_so_hoc_tap_3')} ${d.student.name}`, d.portfolio ? `${d.portfolio.title} ${tHtml('rubrics.cap_nhat_2')} ${day(d.portfolio.updated)}${d.portfolio.shared ? tStr('rubrics.da_chia_se_trong_lop_2') : tStr('rubrics.rieng_tu_chi_ban_va_hoc')}` : tStr('rubrics.hoc_sinh_nay_chua_tao_ho_so'), '', [[d.student.name, `#/lop-hoc`], [tStr('rubrics.ho_so'), '']])}
  ${d.portfolio ? html`<div class="card">${d.portfolio.reflection ? html`<p>${d.portfolio.reflection}</p>` : ''}${d.portfolio.items.map(it => html`<article style="border-top:1px solid var(--line);padding:10px 0"><b lang="vi" data-user-content>${it.title}</b><span class="sub">${it.meta}</span>${it.note ? html`<p class="mut">${t('rubrics.suy_ngam_label')} ${it.note}</p>` : ''}${it.text ? html`<div class="q" style="white-space:pre-wrap">${it.text}</div>` : ''}</article>`)}</div>` : empty(tStr('rubrics.chua_co_ho_so'), tStr('rubrics.hoc_sinh_chua_chon_san_pham'))}`);
}

/* ---------------- Nộp lại bài tự luận (học sinh) ---------------- */
export async function resubPage(m, [essayId]) {
  const [e, st] = await Promise.all([api('essay', { id: essayId }), api('resubState', { essay_id: essayId })]);
  if (!st.allowed) { put(m, html`${head(tStr('rubrics.nop_lai_bai'), tStr('rubrics.giao_vien_chua_cho_nop_lai'), '', [[e.title, `#/tu-luan/${essayId}`], [tStr('rubrics.nop_lai'), '']])}${empty(tStr('rubrics.chua_duoc_nop_lai'), tStr('rubrics.giao_vien_chua_bat_nop_lai'))}`); return {}; }
  if (st.published) { put(m, html`${head(tStr('rubrics.nop_lai_bai'), tStr('rubrics.bai_da_cong_bo_diem_nen_khong_nop_lai'), '', [[e.title, `#/tu-luan/${essayId}`], [tStr('rubrics.nop_lai'), '']])}${empty(tStr('rubrics.da_cong_bo_diem'), tStr('rubrics.bai_da_cong_bo_diem_khong_nop_lai'))}`); return {}; }
  const ans = e.answers || {};
  const imgs = {}; for (const q of e.questions) imgs[q.id] = [...(ans[q.id]?.images || [])];
  put(m, html`${head(`${tHtml('rubrics.nop_lai_4')} ${e.title}`, tStr('rubrics.sua_bai_theo_gop_y'), '', [[e.title, `#/tu-luan/${essayId}`], [tStr('rubrics.nop_lai'), '']])}
  <div class="card">${e.questions.map(q => html`<div style="margin-bottom:16px"><h3>${q.text}</h3>${q.guide ? html`<p class="mut sm">${q.guide}</p>` : ''}<label class="f"><span>${t('rubrics.bai_lam_moi')}</span><textarea id="a-${q.id}" rows="8">${ans[q.id]?.text || ''}</textarea></label>
  <div id="imgs-${q.id}">${imgs[q.id].map(id => html`<img src="/file/${id}" style="max-width:140px;margin:2px" alt="${t('rubrics.anh_bai_lam')}">`)}</div>
  <label class="btn min">${ic('upload')}${t('rubrics.them_anh_viet_tay')}<input type="file" accept="image/*" data-up="${q.id}" hidden></label></div>`)}
  <button class="btn pri" data-a="submit">${t('rubrics.nop_ban_sua')}</button></div>
  ${st.rounds.length ? html`<div class="card"><h2>${t('rubrics.cac_ban_da_nop')}</h2>${st.rounds.map(r => html`<p><b>${r.round === 0 ? tStr('rubrics.ban_dau') : tStr('rubrics.nop_lai') + ' ' + r.round}</b> · ${dt(r.submitted)}${r.chosen ? ' · ' + tag(tStr('rubrics.dang_tinh_diem'), 'ok') : ''}${r.scores && st.published ? tStr('rubrics.diem_9') + Object.values(r.scores).join(', ') : ''}</p>`)}</div>` : ''}`);
  const up = async inp => { const f = inp.files[0]; if (!f) return; const j = await upload('img', f); imgs[inp.dataset.up].push(j.id); const box = $('#imgs-' + inp.dataset.up); box.insertAdjacentHTML('beforeend', `<img src="/file/${j.id}" style="max-width:140px;margin:2px" alt="${tHtml('rubrics.anh_bai_lam')}">`); toast(tStr('rubrics.da_tai_anh_len')); };
  m.addEventListener('change', e2 => { if (e2.target.matches('[data-up]')) guard(() => up(e2.target)); });
  return {
    submit: b => guard(async () => { const answers = {}; for (const q of e.questions) answers[q.id] = { text: $('#a-' + q.id).value, images: imgs[q.id] }; const r = await api('saveResub', { essay_id: essayId, answers }); toast(tStr('rubrics.da_nop_lai_ban', { round: r.round })); location.hash = `#/tu-luan/${essayId}`; }, b),
  };
}

/* ---------------- So sánh các bản nộp (giáo viên) ---------------- */
export async function resubCompare(m, [subId]) {
  const d = await api('essayResubs', { sub_id: subId });
  const qs = (await api('essay', { id: d.essay_id })).questions;
  put(m, html`${head(`${tHtml('rubrics.so_sanh_cac_ban_nop_2')} ${d.title}`, t('rubrics.so_sanh_phu_de', { name: esc(d.student?.name || ''), count: d.rounds.length }), '', [[d.title, `#/tu-luan/${d.essay_id}`], [tStr('rubrics.so_sanh_ban_nop'), '']])}
  <div class="cols" style="grid-template-columns:repeat(${Math.min(d.rounds.length, 3)},1fr)">
  ${d.rounds.map(r => html`<div class="card"><div class="row sp"><h3>${r.round === 0 ? tStr('rubrics.ban_dau') : tStr('rubrics.nop_lai') + ' ' + r.round}</h3>${r.chosen ? tag(tStr('rubrics.dang_tinh_diem'), 'ok') : ''}</div><p class="mut sm">${t('rubrics.nop')} ${dt(r.submitted)}</p>
  ${qs.map(q => html`<div style="margin:10px 0"><b>${q.text}</b>${r.answers[q.id]?.text ? html`<div class="q" style="white-space:pre-wrap">${r.answers[q.id].text}</div>` : ''}${(r.answers[q.id]?.images || []).map(id => html`<img src="/file/${id}" style="max-width:100%;margin:2px 0" alt="${t('rubrics.anh_bai_lam')}">`)}${r.scores?.[q.id] !== undefined ? html`<p>${t('rubrics.diem_cau_nay')} <b>${num(r.scores[q.id])}</b></p>` : ''}${r.comments?.[q.id] ? html`<p class="mut sm">${t('rubrics.nhan_xet_3')} ${r.comments[q.id]}</p>` : ''}</div>`)}
  <div class="row"><a class="btn min" href="#/tu-luan/${subId}/cham/${qs[0].id}${r.round ? '?vong=' + r.round : ''}">${t('rubrics.cham_ban_nay')}</a>${!r.chosen ? html`<button class="btn min pri" data-a="choose" data-i="${r.id}">${t('rubrics.lay_diem_ban_nay_2')}</button>` : ''}</div></div>`)}
  </div>`);
  return {
    choose: b => confirm(tStr('rubrics.lay_diem_ban_nay'), tStr('rubrics.diem_cua_ban_nay_se_tro_thanh_diem_chinh_thuc'), tStr('rubrics.lay_diem_ban_nay_2'), async () => { await api('chooseResub', { resub_id: b.dataset.i }); toast(tStr('rubrics.da_chon_ban_nay_lam_diem_chinh_thuc')); reload(); }, false),
  };
}
