/* Bảng tiêu chí: chấm tự luận / thực hành / sản phẩm — giao diện giáo viên & học sinh.
 * Điểm tiêu chí lưu theo xu ở máy chủ nên tổng điểm không lệch do số thực;
 * giao diện chỉ hiển thị điểm đã làm tròn 2 chữ số. Style chỉ dùng inline. */
import { $, $$, api, esc, html, put, st, toast, guard, num, day, dt, head, ic, modal, confirm, empty, tabs, opts, grades, save, upload, reload, onLeave, raw, rich, qimg } from './core.js';
import { t } from './i18n.js';

const pts = c => num(c / 100);
const rubMax = r => r.criteria.reduce((a, c) => a + Math.max(0, ...c.levels.map(l => l.pts)), 0) / 100;
const FRAME = 'Khung gợi ý 3 phần: (1) Điều làm tốt — ghi rõ chỗ nào tốt, vì sao tốt. (2) Điều cần sửa — chỉ ra lỗi cụ thể, kèm ví dụ trong bài. (3) Bước tiếp theo — một việc nhỏ, làm được ngay để cải thiện.';
const CSV_HELP = `Định dạng bảng: 4 cột — Tiêu chí | Mức | Mô tả mức | Điểm mức.
Một tiêu chí lặp lại ở nhiều dòng, mỗi dòng là một mức. Điểm nhập theo điểm
(ví dụ 1,5). File .xlsx đọc trực tiếp; file .csv xuất từ Excel cũng nhận
(dấu phẩy, chấm phẩy hoặc tab đều được).
Ví dụ:
Tiêu chí,Mức,Mô tả mức,Điểm mức
Trình bày,Chưa đạt,Chưa có mở bài,0
Trình bày,Đạt,Có mở bài rõ ràng,1
Trình bày,Tốt,Mở bài gây ấn tượng,2`;
const fmtQ = q => q.text || q.name || '';

/* ---------------- Hub bảng tiêu chí (giáo viên) ---------------- */
export async function hub(m, _, qs) {
  const tab = qs.get('tab') || 'rubric';
  const [list, subjects] = await Promise.all([api('rubrics'), api('subjects')]);
  const go = t => location.hash = '#/tieu-chi?tab=' + t;
  put(m, html`${head('Bảng tiêu chí', 'Mẫu chấm theo tiêu chí dùng lại cho nhiều bài. Tổng điểm tối đa của bảng phải bằng đúng điểm tối đa của câu khi gắn.', html`<button class="btn" data-a="import">Nhập từ Excel/CSV</button><button class="btn pri" data-a="new">${ic('plus')}Tạo bảng tiêu chí</button>`)}
  ${tabs([['rubric', 'Bảng tiêu chí'], ['link', 'Gắn vào bài'], ['bank', 'Ngân hàng nhận xét']], tab)}
  ${tab === 'rubric' ? html`${list.length ? html`<div class="card flat"><div class="tw"><table><thead><tr><th>Bảng tiêu chí</th><th>Môn</th><th>Khối</th><th class="n">Điểm tối đa</th><th>Cho xem trước</th><th></th></tr></thead><tbody>${list.map((r, i) => html`<tr><td class="t0"><b>${r.title}</b><small>${r.criteria.length} tiêu chí · ${r.criteria.reduce((a, c) => a + c.levels.length, 0)} mức</small></td><td>${subjects.find(s => s.id === r.subject_id)?.name || '—'}</td><td>${r.grade ? 'Lớp ' + r.grade : '—'}</td><td class="n"><b>${num(rubMax(r))}</b></td><td>${r.show ? tag('Có', 'ok') : tag('Không')}</td><td><div class="row"><button class="btn min" data-a="edit" data-i="${i}">Sửa</button><button class="btn min" data-a="imp" data-i="${i}">Sao chép</button><button class="btn min dan" data-a="del" data-i="${i}">Xóa</button></div></td></tr>`)}</tbody></table></div></div>` : empty('Chưa có bảng tiêu chí', 'Tạo bảng mẫu rồi gắn vào câu tự luận của bài thi hoặc bài tự luận.', html`<button class="btn pri" data-a="new">Tạo bảng tiêu chí</button>`)}` : ''}
  ${tab === 'link' ? html`<div id="linkbox"></div>` : ''}
  ${tab === 'bank' ? html`<div id="bankbox"></div>` : ''}`);
  const ed = r => {
    const d = { id: r?.id, title: r?.title || '', subject_id: r?.subject_id || '', grade: r?.grade || '', show: !!r?.show, criteria: r ? JSON.parse(JSON.stringify(r.criteria)) : [{ title: '', levels: [{ label: '', desc: '', pts: 0 }, { label: '', desc: '', pts: 1 }] }] };
    const body = () => html`<label class="f"><span>Tên bảng tiêu chí</span><input name="title" value="${d.title}" maxlength="200" required></label>
    <div class="row"><label class="f"><span>Môn</span><select name="subject_id">${opts([['', '—'], ...subjects.map(s => [s.id, s.name])], d.subject_id)}</select></label><label class="f"><span>Khối</span><select name="grade">${opts([['', '—'], ...grades], d.grade)}</select></label><label class="f"><span><input type="checkbox" name="show" ${d.show ? 'checked' : ''}> Cho học sinh xem trước mặc định</span><small class="mut">Có thể đổi riêng cho từng bài khi gắn.</small></label></div>
    <p class="mut sm">Mỗi tiêu chí có nhiều mức, mỗi mức có tên, mô tả và điểm. Tổng điểm tối đa của bảng = tổng mức cao nhất của từng tiêu chí; khi gắn vào câu, tổng này phải bằng đúng điểm tối đa của câu.</p>
    <div id="crits">${d.criteria.map((c, i) => html`<fieldset class="card" style="margin:8px 0;padding:10px"><legend>Tiêu chí ${i + 1}</legend><div class="row"><label class="f grow"><span>Tên tiêu chí</span><input name="c${i}_title" value="${c.title}" maxlength="200"></label><button type="button" class="btn min dan" data-a="delc" data-i="${i}">Xóa tiêu chí</button></div>${c.levels.map((l, j) => html`<div class="row"><label class="f grow"><span>Mức ${j + 1} — tên mức</span><input name="c${i}_l${j}_label" value="${l.label}" maxlength="60"></label><label class="f grow"><span>Mô tả</span><input name="c${i}_l${j}_desc" value="${l.desc}" maxlength="1000"></label><label class="f" style="max-width:110px"><span>Điểm</span><input name="c${i}_l${j}_pts" type="number" min="0" max="10" step="0.25" value="${l.pts / 100}"></label><button type="button" class="btn min dan" data-a="dell" data-c="${i}" data-l="${j}" aria-label="Xóa mức">×</button></div>`) }<button type="button" class="btn min" data-a="addl" data-i="${i}">+ Thêm mức</button></fieldset>`)}</div>
    <button type="button" class="btn" data-a="addc">+ Thêm tiêu chí</button>`;
    const sync = dlg => { const f = new FormData($('form', dlg)); d.title = f.get('title') || ''; d.subject_id = f.get('subject_id') || ''; d.grade = f.get('grade') || ''; d.show = !!f.get('show'); d.criteria = d.criteria.map((c, i) => ({ ...c, title: f.get(`c${i}_title`) || '', levels: c.levels.map((l, j) => ({ ...l, label: f.get(`c${i}_l${j}_label`) || '', desc: f.get(`c${i}_l${j}_desc`) || '', pts: Number(f.get(`c${i}_l${j}_pts`)) || 0 })) })); };
    modal({ title: r ? 'Sửa bảng tiêu chí' : 'Tạo bảng tiêu chí', wide: true, body: body(), okText: 'Lưu bảng tiêu chí', ok: async (f, dlg) => {
      sync(dlg); const criteria = d.criteria.map(c => ({ id: c.id, title: c.title, levels: c.levels.map(l => ({ id: l.id, label: l.label, desc: l.desc, pts: l.pts })) }));
      const out = await api('saveRubric', { id: d.id, title: d.title, subject_id: d.subject_id || null, grade: d.grade ? Number(d.grade) : null, show: d.show, criteria });
      toast('Đã lưu bảng tiêu chí.'); reload(); return out;
    }, acts: {
      addc: (b, e, dlg) => { sync(dlg); d.criteria.push({ title: '', levels: [{ label: '', desc: '', pts: 0 }, { label: '', desc: '', pts: 1 }] }); put($('.bd', dlg), body()); },
      delc: (b, e, dlg) => { sync(dlg); d.criteria.splice(+b.dataset.i, 1); put($('.bd', dlg), body()); },
      addl: (b, e, dlg) => { sync(dlg); d.criteria[+b.dataset.i].levels.push({ label: '', desc: '', pts: 0 }); put($('.bd', dlg), body()); },
      dell: (b, e, dlg) => { sync(dlg); d.criteria[+b.dataset.c].levels.splice(+b.dataset.l, 1); put($('.bd', dlg), body()); },
    } });
  };
  const handlers = {
    new: () => ed(),
    import: () => modal({ title: 'Nhập bảng tiêu chí từ Excel / CSV', wide: true, body: html`<pre class="mut sm" style="white-space:pre-wrap;font-family:inherit">${CSV_HELP}</pre><label class="f"><span>File .xlsx (tối đa 2 MB)</span><input type="file" id="impFile" accept=".xlsx"></label><label class="f"><span>Hoặc dán nội dung CSV</span><textarea id="impCsv" rows="6" placeholder="Tiêu chí,Mức,Mô tả mức,Điểm mức"></textarea></label>`, okText: 'Nhập', ok: async (f, dlg) => {
      const file = $('#impFile', dlg).files[0]; let r;
      if (file) { const bytes = new Uint8Array(await file.arrayBuffer()); let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); r = await api('importRubric', { xlsx: btoa(bin) }); }
      else { const csv = $('#impCsv', dlg).value.trim(); if (!csv) throw new Error('Hãy chọn file .xlsx hoặc dán nội dung CSV.'); r = await api('importRubric', { csv }); }
      toast('Đã nhập bảng tiêu chí.'); reload(); return r;
    } }),
    edit: b => ed(list[+b.dataset.i]),
    imp: b => ed({ ...list[+b.dataset.i], id: undefined, title: list[+b.dataset.i].title + ' (bản sao)' }),
    del: b => confirm('Xóa bảng tiêu chí?', `“${list[+b.dataset.i].title}” sẽ bị xóa. Bảng đang gắn vào bài thì phải gỡ liên kết trước.`, 'Xóa', async () => { await api('deleteRubric', { id: list[+b.dataset.i].id }); toast('Đã xóa.'); reload(); }),
    tab: b => go(b.dataset.k),
  };
  if (tab === 'bank') bankBox($('#bankbox'));
  if (tab === 'link') linkBox($('#linkbox'), list);
  return handlers;
}
async function bankBox(box) {
  const list = await api('commentBank');
  put(box, html`<div class="card"><p class="mut">${FRAME}</p><p class="mut sm">Câu nhận xét lưu ở đây là của riêng bạn, dùng lại khi chấm: chèn vào rồi sửa cho hợp từng bài.</p>
  <div class="row"><input id="newc" placeholder="Câu nhận xét hay dùng…" maxlength="1000" style="flex:1"><button class="btn pri" data-a="addc">Lưu câu này</button></div>
  ${list.length ? html`<ul class="list">${list.map(c => html`<li><div class="grow"><div class="q">${c.text}</div><small class="mut">${day(c.created)}</small></div><button class="btn min dan" data-a="delc" data-i="${c.id}">Xóa</button></li>`)}</ul>` : html`<p class="mut">Chưa có câu nhận xét nào.</p>`}</div>`);
  box.onclick = async e => { const b = e.target.closest('[data-a]'); if (!b) return; await guard(async () => { if (b.dataset.a === 'addc') { const t = $('#newc', box).value.trim(); if (!t) throw new Error('Chưa nhập câu nhận xét.'); await api('saveComment', { text: t }); toast('Đã lưu.'); reload(); } if (b.dataset.a === 'delc') { await api('deleteComment', { id: b.dataset.i }); toast('Đã xóa.'); reload(); } }); };
}
async function linkBox(box, rubrics) {
  const essays = await api('essays'), contests = await api('contests');
  const rubOpts = r => opts(rubrics.map(x => [x.id, `${x.title} — tối đa ${num(rubMax(x))} điểm`]), r);
  put(box, html`<div class="card"><h2>Bài tự luận</h2>${essays.length ? html`<ul class="list">${essays.map(e => html`<li><div class="grow"><b>${e.title}</b><span class="sub">${e.class_name} · ${e.subs} đã nộp / ${e.graded} đã chấm</span></div><button class="btn min" data-a="eq" data-i="${e.id}">Gắn tiêu chí</button></li>`)}</ul>` : html`<p class="mut">Chưa có bài tự luận.</p>`}<h2 class="mt">Kỳ thi</h2>${contests.length ? html`<ul class="list">${contests.map(c => html`<li><div class="grow"><b>${c.title}</b><span class="sub">${c.class_name || ''} · ${c.state === 'open' ? 'Đang mở' : c.state === 'soon' ? 'Sắp mở' : 'Đã kết thúc'}</span></div><button class="btn min" data-a="cq" data-i="${c.id}">Gắn tiêu chí</button></li>`)}</ul>` : html`<p class="mut">Chưa có kỳ thi.</p>`}</div><div id="qlist"></div>`);
  const row = (kind, targetId, q, cur) => {
    const sel = rubOpts(cur?.rubric_id);
    return html`<div class="row" style="align-items:flex-end;flex-wrap:wrap"><div class="grow"><b>${fmtQ(q)}</b><small class="mut"> · tối đa ${q.max !== undefined ? num(q.max) : 'theo nhóm'} điểm</small></div><label class="f" style="min-width:260px"><span>Bảng tiêu chí</span><select id="r-${kind}-${targetId}-${q.id}">${opts([['', '— Chưa gắn —']], '')}${sel}</select></label><label class="f"><span><input type="checkbox" id="s-${kind}-${targetId}-${q.id}" ${cur?.show ? 'checked' : ''}> Cho xem trước</span></label><button class="btn min pri" data-a="link" data-kind="${kind}" data-t="${targetId}" data-q="${q.id}">Gắn</button>${cur ? html`<button class="btn min dan" data-a="unlink" data-i="${cur.id}">Gỡ</button>` : ''}</div>`;
  };
  box.onclick = async e => { const b = e.target.closest('[data-a]'); if (!b) return; const ql = $('#qlist', box);
    await guard(async () => {
      if (b.dataset.a === 'eq') { const d = await api('essay', { id: b.dataset.i }), links = await api('rubricLinks', { kind: 'essay', target_id: d.id });
        put(ql, html`<div class="card"><h3>${d.title}</h3>${d.questions.map(q => row('essay', d.id, q, links.find(l => l.question_id === q.id))).join('')}</div>`); }
      if (b.dataset.a === 'cq') { const d = await api('contest', { id: b.dataset.i });
        const qs = d.sets.flatMap(s => J(s.content).filter(x => x.type === 'essay').map(q => ({ set: s, q })));
        const links = {}; for (const { set } of qs) links[set.id] = await api('rubricLinks', { kind: 'set', target_id: set.id });
        put(ql, html`<div class="card"><h3>${d.title}</h3>${qs.length ? qs.map(({ set, q }) => html`<div style="border-top:1px solid var(--line);padding:8px 0"><small class="mut">Bộ đề: ${set.title || ''}</small>${row('set', set.id, q, (links[set.id] || []).find(l => l.question_id === q.id))}</div>`).join('') : html`<p class="mut">Bộ đề của kỳ thi này không có câu tự luận.</p>`}</div>`); }
      if (b.dataset.a === 'link') { const { kind, t, q } = b.dataset, rid = $(`#r-${kind}-${t}-${q}`, box).value, show = $(`#s-${kind}-${t}-${q}`, box).checked; if (!rid) throw new Error('Hãy chọn một bảng tiêu chí.'); await api('linkRubric', { kind, target_id: t, question_id: q, rubric_id: rid, show }); toast('Đã gắn bảng tiêu chí.'); reload(); }
      if (b.dataset.a === 'unlink') { await api('unlinkRubric', { id: b.dataset.i }); toast('Đã gỡ liên kết.'); reload(); }
    });
  };
}
const J = s => { try { return JSON.parse(s || '[]'); } catch { return []; } };

/* ---------------- Màn hình chấm chung ---------------- */
function rubricPanel(d, state) {
  if (!d.rubric) return html`<div class="card"><p class="mut">Câu này chưa gắn bảng tiêu chí. Vào <a href="#/tieu-chi?tab=link">Bảng tiêu chí → Gắn vào bài</a> để gắn rồi quay lại chấm.</p></div>`;
  const total = d.rubric.criteria.reduce((a, c) => a + (state.levels[c.id] ? (c.levels.find(l => l.id === state.levels[c.id])?.pts || 0) : 0), 0);
  return html`<div class="card"><div class="row sp"><h2>${d.rubric.title}</h2><b>Tổng: <span id="rtot">${pts(total)}</span> điểm</b></div>
  ${d.rubric.criteria.map((c, i) => html`<div style="margin:10px 0"><b>${i + 1}. ${c.title}</b><div class="row" style="flex-wrap:wrap;margin-top:4px">${c.levels.map(l => html`<button type="button" class="btn min ${state.levels[c.id] === l.id ? 'pri' : ''}" data-a="level" data-c="${c.id}" data-l="${l.id}" aria-pressed="${state.levels[c.id] === l.id}">${l.label}${l.desc ? ` — ${l.desc}` : ''} · ${pts(l.pts)}</button>`)}</div></div>`)}
  <p class="mut sm">Phím tắt: <b>1–9</b> chọn mức cho tiêu chí chưa chấm đầu tiên · <b>J / K</b> chuyển bài · <b>Ctrl+Enter</b> lưu điểm.</p></div>`;
}
function marksHTML(marks) {
  if (!marks.length) return html`<p class="mut sm">Chưa có nhận xét đính kèm.</p>`;
  return html`<ul class="list">${marks.map((m, i) => html`<li><div class="grow"><b>${m.type === 'image' ? 'Khoanh trên ảnh' : m.type === 'note' ? 'Nhận xét chung' : 'Đoạn văn'}</b>${m.anchor ? html`<div class="q">${m.anchor}</div>` : ''}<div>${m.text}</div></div><button class="btn min dan" data-a="delmark" data-i="${i}">Xóa</button></li>`)}</ul>`;
}
function bankSelect(bank) { return html`<label class="f"><span>Chèn câu nhận xét có sẵn</span><select id="bankSel">${opts([['', '— Chọn câu —'], ...bank.map(b => [b.text, b.text.slice(0, 60)])], '')}</select></label>`; }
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
    if (!d.rubric) throw new Error('Câu này chưa gắn bảng tiêu chí.');
    const r = await api('saveRubricScore', { attempt_id: attemptId, qid, levels: state.levels, marks: state.marks, comment: $('#cmBox').value });
    toast(`Đã lưu điểm ${num(r.total)} cho ${d.anon ? d.code : (d.who?.name || '')}.`);
    if (r.score !== null && r.score !== undefined) reload();
  };
  put(m, html`${head(`Chấm: ${d.title}`, `${d.anon ? 'Chế độ ẩn danh — ' + d.code : (d.who?.name || '')} · Bài ${idx + 1}/${d.queue.length} · Câu tối đa ${d.question.max} điểm`, html`<label class="f" style="margin:0"><span><input type="checkbox" data-a="anon" ${d.anon ? 'checked' : ''}> Ẩn tên khi chấm</span></label><a class="btn" href="#/ky-thi/${d.contest_id}">Về trang giám sát</a>`, [[d.title, `#/ky-thi/${d.contest_id}`], ['Chấm tự luận', '']])}
  <div class="cols" style="grid-template-columns:1.2fr .8fr">
  <div>
    <div class="card"><h2>Câu hỏi</h2>${rich(d.question.text)}${d.question.image ? qimg(d.question.image) : ''}</div>
    <div class="card"><div class="row sp"><h2>Bài làm</h2><button class="btn min" data-a="selmark">Gắn nhận xét cho đoạn đang chọn</button></div>
    ${d.answer ? ansHTML(d.answer.text || '', state.marks) : html`<p class="mut">Học sinh chưa làm câu này.</p>`}
    <h3 class="mt">Nhận xét đính kèm</h3><div id="marks">${marksHTML(state.marks)}</div></div>
  </div>
  <div>
    <div id="rpanel">${rubricPanel(d, state)}</div>
    <div class="card"><h2>Nhận xét chung</h2>${bankSelect(d.bank)}
    <label class="f"><span>Nhận xét (khung 3 phần: làm tốt — cần sửa — bước tiếp theo)</span><textarea id="cmBox" rows="5" placeholder="Điều làm tốt: …&#10;Điều cần sửa: …&#10;Bước tiếp theo: …"></textarea></label>
    <div class="row"><button class="btn pri" data-a="save">Lưu điểm</button><button class="btn" data-a="clear">Xóa điểm câu này</button><label class="f" style="margin:0"><span><input type="checkbox" id="pubBox" data-a="pub" ${d.score?.published ? 'checked' : ''}> Đã công bố cho học sinh</span></label></div>
    <p class="mut sm">Điểm chỉ học sinh thấy sau khi bạn bật công bố và kỳ thi đã công bố đáp án.</p></div>
    <div class="card"><h2>Chuyển bài</h2><div class="row">${idx > 0 ? html`<a class="btn" href="#/cham/${d.queue[idx - 1].attempt_id}/${qid}${anon ? '?anon=1' : ''}">← Bài trước (K)</a>` : ''}${idx < d.queue.length - 1 ? html`<a class="btn pri" href="#/cham/${d.queue[idx + 1].attempt_id}/${qid}${anon ? '?anon=1' : ''}">Bài tiếp (J) →</a>` : ''}</div>
    <div class="row" style="flex-wrap:wrap;margin-top:8px">${d.queue.map((q, i) => html`<a class="btn min ${q.attempt_id === attemptId ? 'pri' : ''}" href="#/cham/${q.attempt_id}/${qid}${anon ? '?anon=1' : ''}" title="${q.name || q.code}">${q.code}${q.scored ? ' ✓' : ''}</a>`)}</div></div>
  </div></div>`);
  bindBank();
  $('#cmBox').value = note;
  keys(() => guard(save), dir => { const n = d.queue[idx + dir]; if (n) location.hash = `#/cham/${n.attempt_id}/${qid}${anon ? '?anon=1' : ''}`; });
  const rerender = () => { put($('#rpanel'), rubricPanel(d, state)); put($('#marks'), marksHTML(state.marks)); };
  return {
    level: b => { const c = b.dataset.c, l = b.dataset.l; if (state.levels[c] === l) delete state.levels[c]; else state.levels[c] = l; rerender(); },
    save: b => guard(save, b),
    clear: b => guard(async () => { await api('saveRubricScore', { attempt_id: attemptId, qid, clear: true }); toast('Đã xóa điểm câu này.'); reload(); }, b),
    anon: b => { location.hash = `#/cham/${attemptId}/${qid}${b.checked ? '?anon=1' : ''}`; },
    selmark: () => {
      const sel = getSelection(); if (!sel || sel.isCollapsed) return toast('Hãy tô chọn một đoạn trong bài làm trước.', true);
      const anchor = sel.toString().slice(0, 500);
      modal({ title: 'Gắn nhận xét vào đoạn đã chọn', body: html`<div class="q">${anchor}</div><label class="f"><span>Nhận xét</span><textarea name="text" rows="4" placeholder="Điều làm tốt: …&#10;Điều cần sửa: …&#10;Bước tiếp theo: …"></textarea></label>`, ok: async f => { if (!f.text.trim()) throw new Error('Chưa nhập nhận xét.'); state.marks.push({ type: 'text', anchor, text: f.text.trim() }); rerender(); toast('Đã gắn nhận xét (lưu cùng điểm khi bấm Lưu điểm).'); } });
    },
    delmark: b => { state.marks.splice(+b.dataset.i, 1); rerender(); },
    pub: async b => { try { await api('publishRubricScore', { kind: 'attempt', attempt_id: attemptId, qid, publish: b.checked }); toast(b.checked ? 'Đã công bố điểm câu này cho học sinh.' : 'Đã ẩn điểm câu này.'); } catch (e) { b.checked = !b.checked; throw e; } },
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
    if (!d.rubric) throw new Error('Câu này chưa gắn bảng tiêu chí.');
    const r = await api('saveRubricEssayScore', { sub_id: subId, qid, round, levels: state.levels, marks: state.marks, comment: $('#cmBox').value });
    toast(`Đã lưu điểm ${num(r.total)}${r.graded ? ' — đã đủ điểm mọi câu.' : ''}`);
    /* --- Bài chờ chấm (27/12): chấm từ trang Chờ chấm thì quay lại hàng chờ thay vì tải lại trang. --- */
    if (qs?.get('from') === 'cho-cham') { dispatchEvent(new Event('edumax-cho-cham')); location.hash = '#/cho-cham'; } else reload();
  };
  const imgMarks = (imgId, i) => state.marks.map((mk, n) => mk.type === 'image' && (mk.anchor || mk.img) === imgId ? html`<button type="button" class="mk" data-a="showmark" data-i="${n}" title="${mk.text}" style="position:absolute;left:${mk.x * 100}%;top:${mk.y * 100}%;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:50%;background:#B5121B;color:#fff;border:2px solid #fff;font-size:12px;cursor:pointer">${n + 1}</button>` : '').join('');
  put(m, html`${head(`Chấm: ${d.title}`, `${d.student?.name || ''} · Câu ${d.question.text?.slice(0, 60) || ''} · tối đa ${num(d.question.max)} điểm${d.round !== null && d.round !== undefined ? ' · Bản nộp lại ' + d.round : ''}`, html`<a class="btn" href="#/tu-luan/${d.essay_id}">Về bài tự luận</a>${rounds.rounds.length > 1 ? html`<a class="btn" href="#/nop-lai-xem/${subId}">So sánh các bản nộp</a>` : ''}`, [[d.title, `#/tu-luan/${d.essay_id}`], ['Chấm bài', '']])}
  ${rounds.rounds.length > 1 ? html`<div class="card"><b>Bản nộp:</b> <a class="btn min ${d.round === null ? 'pri' : ''}" href="#/tu-luan/${subId}/cham/${qid}">Bản đầu</a>${rounds.rounds.filter(r => r.round > 0).map(r => html`<a class="btn min ${d.round === r.round ? 'pri' : ''}" href="#/tu-luan/${subId}/cham/${qid}?vong=${r.round}">Nộp lại ${r.round}${r.chosen ? ' (đang tính điểm)' : ''}</a>`)} <span class="mut sm">Chấm bản nào thì điểm của bản đó lưu riêng; chọn “Lấy điểm bản này” ở trang so sánh để làm điểm chính thức.</span></div>` : ''}
  <div class="cols" style="grid-template-columns:1.2fr .8fr">
  <div>
    <div class="card"><h2>Câu hỏi</h2>${rich(d.question.text)}${d.question.guide ? html`<p class="mut sm">Hướng dẫn chấm: ${d.question.guide}</p>` : ''}</div>
    <div class="card"><div class="row sp"><h2>Bài làm</h2><button class="btn min" data-a="selmark">Gắn nhận xét cho đoạn đang chọn</button></div>
    ${ans.text ? ansHTML(ans.text, state.marks) : html`<p class="mut">Bài này không có phần chữ.</p>`}
    ${(ans.images || []).map((id, i) => html`<div style="position:relative;margin-top:10px" data-img="${id}"><img src="/file/${id}" alt="Ảnh bài làm ${i + 1}" data-a="imgclick" style="max-width:100%;display:block;cursor:crosshair">${raw(imgMarks(id, i))}<small class="mut">Bấm vào ảnh để khoanh / đánh dấu và ghi nhận xét tại vị trí đó. Tọa độ lưu theo tỉ lệ ảnh nên vẫn đúng khi ảnh co giãn.</small></div>`)}
    <h3 class="mt">Nhận xét đính kèm</h3><div id="marks">${marksHTML(state.marks)}</div></div>
  </div>
  <div>
    <div id="rpanel">${rubricPanel(d, state)}</div>
    <div class="card"><h2>Nhận xét chung</h2>${bankSelect(d.bank)}
    <label class="f"><span>Nhận xét (khung 3 phần: làm tốt — cần sửa — bước tiếp theo)</span><textarea id="cmBox" rows="5" placeholder="Điều làm tốt: …&#10;Điều cần sửa: …&#10;Bước tiếp theo: …"></textarea></label>
    <div class="row"><button class="btn pri" data-a="save">Lưu điểm</button><button class="btn" data-a="clear">Xóa điểm câu này</button><label class="f" style="margin:0"><span><input type="checkbox" id="pubBox" data-a="pub" ${d.score?.published ? 'checked' : ''}> Đã công bố cho học sinh</span></label></div>
    <p class="mut sm">Điểm chỉ học sinh thấy sau khi bạn bật công bố và đã công bố điểm bài tự luận.</p></div>
    <div class="card"><h2>Chuyển em</h2><div class="row">${d.queueIndex > 0 ? html`<a class="btn" href="#/tu-luan/${d.queue[d.queueIndex - 1].sub_id}/cham/${qid}">← ${d.queue[d.queueIndex - 1].name} (K)</a>` : ''}${d.queueIndex < d.queue.length - 1 ? html`<a class="btn pri" href="#/tu-luan/${d.queue[d.queueIndex + 1].sub_id}/cham/${qid}">${d.queue[d.queueIndex + 1].name} (J) →</a>` : ''}</div>
    <div class="row" style="flex-wrap:wrap;margin-top:8px">${d.queue.map(q => html`<a class="btn min ${q.sub_id === subId ? 'pri' : ''}" href="#/tu-luan/${q.sub_id}/cham/${qid}" title="${q.name}">${q.code}${q.scored ? ' ✓' : ''}</a>`)}</div></div>
  </div></div>`);
  bindBank();
  $('#cmBox').value = d.comment || '';
  /* --- Bài chờ chấm (27/12): mở từ trang Chờ chấm thì nút lưu thành "Lưu và chấm bài tiếp theo". --- */
  if (qs?.get('from') === 'cho-cham') { const sb = document.querySelector('button[data-a="save"]'); if (sb) sb.textContent = t('cho_cham.save_next'); }
  keys(() => guard(save), dir => { const n = d.queue[d.queueIndex + dir]; if (n) location.hash = `#/tu-luan/${n.sub_id}/cham/${qid}`; });
  const rerender = () => { put($('#rpanel'), rubricPanel(d, state)); put($('#marks'), marksHTML(state.marks)); };
  return {
    level: b => { const c = b.dataset.c, l = b.dataset.l; if (state.levels[c] === l) delete state.levels[c]; else state.levels[c] = l; rerender(); },
    save: b => guard(save, b),
    clear: b => guard(async () => { await api('saveRubricEssayScore', { sub_id: subId, qid, round, clear: true }); toast('Đã xóa điểm câu này.'); reload(); }, b),
    selmark: () => {
      const sel = getSelection(); if (!sel || sel.isCollapsed) return toast('Hãy tô chọn một đoạn trong bài làm trước.', true);
      const anchor = sel.toString().slice(0, 500);
      modal({ title: 'Gắn nhận xét vào đoạn đã chọn', body: html`<div class="q">${anchor}</div><label class="f"><span>Nhận xét</span><textarea name="text" rows="4" placeholder="Điều làm tốt: …&#10;Điều cần sửa: …&#10;Bước tiếp theo: …"></textarea></label>`, ok: async f => { if (!f.text.trim()) throw new Error('Chưa nhập nhận xét.'); state.marks.push({ type: 'text', anchor, text: f.text.trim() }); rerender(); toast('Đã gắn nhận xét (lưu cùng điểm khi bấm Lưu điểm).'); } });
    },
    delmark: b => { state.marks.splice(+b.dataset.i, 1); rerender(); },
    imgclick: (b, e) => {
      const r = b.getBoundingClientRect(); const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      const imgId = b.closest('[data-img]').dataset.img;
      modal({ title: 'Đánh dấu trên ảnh', body: html`<p class="mut sm">Vị trí: ${Math.round(x * 100)}% ngang · ${Math.round(y * 100)}% dọc (lưu theo tỉ lệ ảnh).</p><label class="f"><span>Nhận xét tại điểm này</span><textarea name="text" rows="3" placeholder="Ví dụ: Chỗ này trình bày chưa rõ, nên tách thành 2 ý."></textarea></label>`, ok: async f => { if (!f.text.trim()) throw new Error('Chưa nhập nhận xét.'); state.marks.push({ type: 'image', img: imgId, x, y, text: f.text.trim() }); rerender(); toast('Đã đánh dấu trên ảnh (lưu cùng điểm khi bấm Lưu điểm).'); } });
    },
    showmark: b => { const mk = state.marks[+b.dataset.i]; modal({ title: 'Nhận xét trên ảnh', body: html`<p>${mk.text}</p><p class="mut sm">Vị trí: ${Math.round(mk.x * 100)}% ngang · ${Math.round(mk.y * 100)}% dọc.</p>`, okText: 'Xóa dấu này', danger: true, ok: async () => { state.marks.splice(+b.dataset.i, 1); rerender(); } }); },
    pub: async b => { try { await api('publishRubricScore', { kind: 'essaysub', sub_id: subId, qid, publish: b.checked }); toast(b.checked ? 'Đã công bố điểm câu này cho học sinh.' : 'Đã ẩn điểm câu này.'); } catch (e) { b.checked = !b.checked; throw e; } },
  };
}

/* ---------------- Tự đánh giá & đánh giá chéo (học sinh) ---------------- */
export async function reviews(m) {
  const [rv, essays] = await Promise.all([api('myReviews'), api('essays')]);
  const done = new Set(rv.self.map(s => s.essay_id + '|' + s.qid));
  const withQs = await Promise.all(essays.filter(e => e.submitted).map(async e => ({ ...e, questions: (await api('essay', { id: e.id })).questions })) );
  put(m, html`${head('Đánh giá chéo & tự đánh giá', 'Bài bạn chấm chỉ hiện dưới mã ẩn danh, không có tên người làm. Nhận xét chéo phải được giáo viên duyệt mới gửi tới bạn. Kết quả chỉ để tham khảo, không thành điểm.')}
  <div class="card"><h2>Bài cần đánh giá (${rv.toWrite.filter(x => x.status === 'open').length})</h2>
  ${rv.toWrite.length ? rv.toWrite.map(p => html`<article style="border-top:1px solid var(--line);padding:10px 0"><div class="row sp"><b>${p.title} · ${p.code}</b>${p.status === 'submitted' ? tag('Đã gửi, chờ giáo viên duyệt', 'warn') : tag('Chưa đánh giá', 'warn')}</div><p class="mut sm">Câu: ${p.question}</p><div class="q" style="white-space:pre-wrap">${p.answer || '(Bài này không có phần chữ.)'}</div>${p.hasImage ? html`<p class="mut sm">Bài này có ảnh viết tay — người chấm chéo không xem được ảnh, chỉ xem phần chữ để tránh lộ thông tin.</p>` : ''}
  ${p.status === 'open' ? html`<label class="f"><span>Nhận xét của bạn (khung 3 phần: làm tốt — cần sửa — bước tiếp theo)</span><textarea id="rv-${p.id}" rows="4" placeholder="Điều làm tốt: …&#10;Điều cần sửa: …&#10;Bước tiếp theo: …"></textarea></label><button class="btn pri" data-a="send" data-i="${p.id}">Gửi đánh giá</button>` : html`<div class="q">${p.body}</div>`}</article>`) : empty('Chưa có bài để đánh giá', 'Khi giáo viên chia bài chéo, bài của bạn khác sẽ hiện ở đây dưới mã ẩn danh.')}
  </div>
  <div class="card"><h2>Nhận xét chéo bạn đã nhận (${rv.received.length})</h2>
  ${rv.received.length ? rv.received.map(p => html`<article style="border-top:1px solid var(--line);padding:10px 0"><b>${p.title}</b><div class="q">${p.body}</div><small class="mut">Đã được giáo viên duyệt trước khi gửi cho bạn.</small></article>`) : html`<p class="mut">Chưa có nhận xét nào được duyệt.</p>`}</div>
  <div class="card"><h2>Tự đánh giá bài của mình</h2>
  ${withQs.map(e => html`<article style="border-top:1px solid var(--line);padding:10px 0"><b>${e.title}</b>${(e.questions || []).map(q => html`<div style="margin:8px 0"><p class="mut sm">${q.text}</p>${done.has(e.id + '|' + q.id) ? html`<div class="q">${rv.self.find(s => s.essay_id === e.id && s.qid === q.id)?.body}</div>` : html`<label class="f"><span>Tự đánh giá câu này</span><textarea id="self-${e.id}-${q.id}" rows="3" placeholder="Mình làm tốt chỗ nào? Chỗ nào chưa ổn? Lần sau sẽ làm khác thế nào?"></textarea></label><button class="btn min" data-a="self" data-e="${e.id}" data-q="${q.id}">Lưu tự đánh giá</button>`}</div>`)} </article>`)}
  </div>`);
  return {
    send: b => guard(async () => { const t = $('#rv-' + b.dataset.i).value.trim(); if (!t) throw new Error('Chưa nhập nhận xét.'); await api('savePeerReview', { id: b.dataset.i, body: t }); toast('Đã gửi đánh giá, chờ giáo viên duyệt.'); reload(); }, b),
    self: b => guard(async () => { const t = $('#self-' + b.dataset.e + '-' + b.dataset.q).value.trim(); if (!t) throw new Error('Chưa nhập tự đánh giá.'); await api('saveSelfReview', { essay_id: b.dataset.e, qid: b.dataset.q, body: t }); toast('Đã lưu tự đánh giá.'); reload(); }, b),
  };
}

/* ---------------- Hồ sơ học tập ---------------- */
export async function portfolio(m) {
  const [p, essays, results] = await Promise.all([api('portfolio'), api('essays'), api('myResults')]);
  const items = p ? JSON.parse(JSON.stringify(p.items)) : [];
  const essaySubs = essays.filter(e => e.submitted);
  const render = () => put($('#items'), items.length ? items.map((it, i) => html`<li><div class="grow"><b>${it.title}</b><span class="sub">${it.meta}</span><input data-note="${i}" value="${it.note || ''}" placeholder="Suy ngẫm ngắn về sản phẩm này…" maxlength="500" style="width:100%;margin-top:4px"></div><button class="btn min dan" data-a="del" data-i="${i}">Bỏ</button></li>`) : html`<p class="mut">Chưa chọn sản phẩm nào.</p>`);
  put(m, html`${head('Hồ sơ học tập', 'Chọn những sản phẩm tốt nhất của bạn, viết suy ngẫm cho từng sản phẩm. Mặc định chỉ bạn và giáo viên lớp xem được; bật “Chia sẻ trong lớp” thì giáo viên có thể giới thiệu hồ sơ của bạn với lớp.')}
  <div class="card"><label class="f"><span>Tiêu đề hồ sơ</span><input id="pfTitle" value="${p?.title || 'Hồ sơ học tập'}" maxlength="200"></label>
  <label class="f"><span>Suy ngẫm chung</span><textarea id="pfRefl" rows="4" placeholder="Học kỳ này mình tiến bộ ở đâu? Điều gì còn khó? Mình sẽ làm gì tiếp theo?">${p?.reflection || ''}</textarea></label>
  <label class="f"><span><input type="checkbox" id="pfShared" ${p?.shared ? 'checked' : ''}> Chia sẻ trong lớp (giáo viên có thể giới thiệu hồ sơ của bạn)</span></label>
  <h3>Sản phẩm đã chọn (${items.length}/30)</h3><ul class="list" id="items"></ul>
  <div class="row" style="flex-wrap:wrap"><label class="f" style="min-width:240px"><span>Thêm bài tự luận đã nộp</span><select id="addEssay">${opts([['', '— Chọn bài —'], ...essaySubs.map(e => [e.id, e.title])], '')}</select></label><button class="btn" data-a="addE">Thêm</button>
  <label class="f" style="min-width:240px"><span>Thêm bài thi đã nộp</span><select id="addAtt">${opts([['', '— Chọn bài —'], ...results.filter(r => r.id).map(r => [r.id, `${r.title} — ${r.score === null ? 'chờ chấm' : r.score + ' điểm'}`])], '')}</select></label><button class="btn" data-a="addA">Thêm</button></div>
  <div class="row mt"><button class="btn pri" data-a="save">Lưu hồ sơ</button>${p ? html`<button class="btn" data-a="exp">${ic('download')}Xuất file HTML in được</button>` : ''}</div>
  <p class="mut sm">File HTML xuất ra in được trực tiếp từ trình duyệt (Ctrl+P), không cần phần mềm khác.</p></div>`);
  render();
  return {
    addE: b => guard(async () => { const id = $('#addEssay').value; if (!id) throw new Error('Hãy chọn một bài tự luận.'); if (items.some(x => x.kind === 'essay' && x.ref === id)) throw new Error('Bài này đã có trong hồ sơ.'); const e = essaySubs.find(x => x.id === id); items.push({ kind: 'essay', ref: id, title: e?.title || 'Bài tự luận', meta: 'Bài tự luận', note: '' }); render(); }, b),
    addA: b => guard(async () => { const id = $('#addAtt').value; if (!id) throw new Error('Hãy chọn một bài thi.'); if (items.some(x => x.kind === 'attempt' && x.ref === id)) throw new Error('Bài này đã có trong hồ sơ.'); const r = results.find(x => x.id === id); items.push({ kind: 'attempt', ref: id, title: r?.title || 'Bài thi', meta: 'Bài đã nộp · ' + (r?.score === null || r?.score === undefined ? 'chờ chấm' : r.score + ' điểm'), note: '' }); render(); }, b),
    del: b => { items.splice(+b.dataset.i, 1); render(); },
    save: b => guard(async () => { $$('[data-note]').forEach(inp => { items[+inp.dataset.note].note = inp.value; }); await api('savePortfolio', { title: $('#pfTitle').value, reflection: $('#pfRefl').value, items, shared: $('#pfShared').checked }); toast('Đã lưu hồ sơ học tập.'); reload(); }, b),
    exp: b => guard(async () => { const r = await api('exportPortfolio'); save(r.name, r.html, 'text/html'); toast('Đã tải file hồ sơ.'); }, b),
  };
}
export async function portfolioOf(m, [userId]) {
  const d = await api('studentPortfolio', { user_id: userId });
  put(m, html`${head(`Hồ sơ học tập — ${d.student.name}`, d.portfolio ? `${d.portfolio.title} · Cập nhật ${day(d.portfolio.updated)}${d.portfolio.shared ? ' · Đã chia sẻ trong lớp' : ' · Riêng tư (chỉ bạn và học sinh xem được)'}` : 'Học sinh này chưa tạo hồ sơ.', '', [[d.student.name, `#/lop-hoc`], ['Hồ sơ', '']])}
  ${d.portfolio ? html`<div class="card">${d.portfolio.reflection ? html`<p>${d.portfolio.reflection}</p>` : ''}${d.portfolio.items.map(it => html`<article style="border-top:1px solid var(--line);padding:10px 0"><b>${it.title}</b><span class="sub">${it.meta}</span>${it.note ? html`<p class="mut">Suy ngẫm: ${it.note}</p>` : ''}${it.text ? html`<div class="q" style="white-space:pre-wrap">${it.text}</div>` : ''}</article>`)}</div>` : empty('Chưa có hồ sơ', 'Học sinh chưa chọn sản phẩm nào cho hồ sơ học tập.')}`);
}

/* ---------------- Nộp lại bài tự luận (học sinh) ---------------- */
export async function resubPage(m, [essayId]) {
  const [e, st] = await Promise.all([api('essay', { id: essayId }), api('resubState', { essay_id: essayId })]);
  if (!st.allowed) { put(m, html`${head('Nộp lại bài', 'Giáo viên chưa cho nộp lại bài này.', '', [[e.title, `#/tu-luan/${essayId}`], ['Nộp lại', '']])}${empty('Chưa được nộp lại', 'Giáo viên chưa bật nộp lại cho bài này.')}`); return {}; }
  if (st.published) { put(m, html`${head('Nộp lại bài', 'Bài đã công bố điểm nên không nộp lại được nữa.', '', [[e.title, `#/tu-luan/${essayId}`], ['Nộp lại', '']])}${empty('Đã công bố điểm', 'Bài đã công bố điểm, không nộp lại được nữa.')}`); return {}; }
  const ans = e.answers || {};
  const imgs = {}; for (const q of e.questions) imgs[q.id] = [...(ans[q.id]?.images || [])];
  put(m, html`${head(`Nộp lại: ${e.title}`, 'Sửa bài theo góp ý của giáo viên rồi nộp lại. Bản cũ vẫn được giữ nguyên; giáo viên sẽ chọn lấy điểm bản nào.', '', [[e.title, `#/tu-luan/${essayId}`], ['Nộp lại', '']])}
  <div class="card">${e.questions.map(q => html`<div style="margin-bottom:16px"><h3>${q.text}</h3>${q.guide ? html`<p class="mut sm">${q.guide}</p>` : ''}<label class="f"><span>Bài làm mới</span><textarea id="a-${q.id}" rows="8">${ans[q.id]?.text || ''}</textarea></label>
  <div id="imgs-${q.id}">${imgs[q.id].map(id => html`<img src="/file/${id}" style="max-width:140px;margin:2px" alt="Ảnh bài làm">`)}</div>
  <label class="btn min">${ic('upload')}Thêm ảnh viết tay<input type="file" accept="image/*" data-up="${q.id}" hidden></label></div>`)}
  <button class="btn pri" data-a="submit">Nộp bản sửa</button></div>
  ${st.rounds.length ? html`<div class="card"><h2>Các bản đã nộp</h2>${st.rounds.map(r => html`<p><b>${r.round === 0 ? 'Bản đầu' : 'Nộp lại ' + r.round}</b> · ${dt(r.submitted)}${r.chosen ? ' · ' + tag('Đang tính điểm', 'ok') : ''}${r.scores && st.published ? ' · Điểm: ' + Object.values(r.scores).join(', ') : ''}</p>`)}</div>` : ''}`);
  const up = async inp => { const f = inp.files[0]; if (!f) return; const j = await upload('img', f); imgs[inp.dataset.up].push(j.id); const box = $('#imgs-' + inp.dataset.up); box.insertAdjacentHTML('beforeend', `<img src="/file/${j.id}" style="max-width:140px;margin:2px" alt="Ảnh bài làm">`); toast('Đã tải ảnh lên.'); };
  m.addEventListener('change', e2 => { if (e2.target.matches('[data-up]')) guard(() => up(e2.target)); });
  return {
    submit: b => guard(async () => { const answers = {}; for (const q of e.questions) answers[q.id] = { text: $('#a-' + q.id).value, images: imgs[q.id] }; const r = await api('saveResub', { essay_id: essayId, answers }); toast(`Đã nộp lại (bản ${r.round}). Giáo viên sẽ chấm và chọn lấy điểm bản nào.`); location.hash = `#/tu-luan/${essayId}`; }, b),
  };
}

/* ---------------- So sánh các bản nộp (giáo viên) ---------------- */
export async function resubCompare(m, [subId]) {
  const d = await api('essayResubs', { sub_id: subId });
  const qs = (await api('essay', { id: d.essay_id })).questions;
  put(m, html`${head(`So sánh các bản nộp — ${d.title}`, `${d.student?.name || ''} · ${d.rounds.length} bản · bản được chọn làm điểm chính thức được ghi rõ.`, '', [[d.title, `#/tu-luan/${d.essay_id}`], ['So sánh bản nộp', '']])}
  <div class="cols" style="grid-template-columns:repeat(${Math.min(d.rounds.length, 3)},1fr)">
  ${d.rounds.map(r => html`<div class="card"><div class="row sp"><h3>${r.round === 0 ? 'Bản đầu' : 'Nộp lại ' + r.round}</h3>${r.chosen ? tag('Đang tính điểm', 'ok') : ''}</div><p class="mut sm">Nộp ${dt(r.submitted)}</p>
  ${qs.map(q => html`<div style="margin:10px 0"><b>${q.text}</b>${r.answers[q.id]?.text ? html`<div class="q" style="white-space:pre-wrap">${r.answers[q.id].text}</div>` : ''}${(r.answers[q.id]?.images || []).map(id => html`<img src="/file/${id}" style="max-width:100%;margin:2px 0" alt="Ảnh bài làm">`)}${r.scores?.[q.id] !== undefined ? html`<p>Điểm câu này: <b>${num(r.scores[q.id])}</b></p>` : ''}${r.comments?.[q.id] ? html`<p class="mut sm">Nhận xét: ${r.comments[q.id]}</p>` : ''}</div>`)}
  <div class="row"><a class="btn min" href="#/tu-luan/${subId}/cham/${qs[0].id}${r.round ? '?vong=' + r.round : ''}">Chấm bản này</a>${!r.chosen ? html`<button class="btn min pri" data-a="choose" data-i="${r.id}">Lấy điểm bản này</button>` : ''}</div></div>`)}
  </div>`);
  return {
    choose: b => confirm('Lấy điểm bản này?', 'Điểm của bản này sẽ trở thành điểm chính thức của bài. Các bản khác vẫn được giữ nguyên để đối chiếu.', 'Lấy điểm bản này', async () => { await api('chooseResub', { resub_id: b.dataset.i }); toast('Đã chọn bản này làm điểm chính thức.'); reload(); }, false),
  };
}
