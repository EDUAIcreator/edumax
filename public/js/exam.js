import { $, $$, api, upload, html, put, st, ic, modal, confirm, menu, toast, guard, head, empty, num, dt, day, dur, rich, formulaBad, qimg, opts, grades, tag, TYPE, PART, REVEAL, MON, STATE, copy, reload, onLeave, seg, size, esc, raw } from './core.js';
import { t, tStr, tHtml, fmtTime } from './i18n.js';
import * as LD from './lamde.js';
/* --- Chuỗi học tập (phần 3): ăn mừng khi vừa hoàn thành, mỗi ngày một lần,
   chỉ khi học sinh xem điểm sau khi nộp. Không chạy trong lúc làm bài. --- */
import { showCelebration } from './streak-ui.js';
import { mountEssayBox, graceDecision, isEmptyTemplate, KEYBOARDS, subjectFor, insertAt, PUNNETT } from './essay.js';
import { APP_VERSION } from './mobile.js';
const AL = 'ABCDEFGH', id8 = () => (crypto.randomUUID ? crypto.randomUUID() : 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12)); const GO = h => location.hash = h;
/* --- Chia đề thành 4 phần theo loại câu (Chloe 21:51): thứ tự phần I → IV. --- */
const TORD = { mc: 0, tf: 1, short: 2, essay: 3 };
const gkey = q => q.type + (q.branch && q.branch !== 'common' ? '_' + q.branch : ''), glabel = k => { const [t, b] = k.split('_'); return TYPE[t] + (b ? ' ' + b : ''); };
const blank = (type, branch = 'common') => ({ id: id8(), type, text: '', branch, explain: '', ...(type === 'mc' ? { options: ['', '', '', ''], answer: null } : type === 'tf' ? { options: ['', '', '', ''], answer: [null, null, null, null] } : type === 'short' ? { answer: '' } : { guide: '', pts: null }) });
export function issues(q) { const e = []; if (!String(q.text || '').trim()) e.push(tStr('examedit.issue_no_text')); if ((q.warn || []).includes('Có công thức hoặc hình cần làm lại')) e.push(tStr('formula.unread_blocks_ready')); const opts = Array.isArray(q.options) ? q.options : [], ans = Array.isArray(q.answer) ? q.answer : []; if (q.type === 'mc') { if (opts.length < 2) e.push(tStr('examedit.issue_min_options')); if (opts.some(o => !String(o || '').trim())) e.push(tStr('examedit.issue_empty_option')); if (!Number.isInteger(q.answer) || q.answer >= opts.length) e.push(tStr('examedit.issue_no_answer')); } if (q.type === 'tf') { if (opts.length !== 4) e.push(tStr('examedit.issue_tf_four')); if (opts.some(o => !String(o || '').trim())) e.push(tStr('examedit.issue_empty_stmt')); if ([0, 1, 2, 3].some(i => typeof ans[i] !== 'boolean')) e.push(tStr('examedit.issue_tf_unanswered')); } if (q.type === 'short' && !String(q.answer || '').replace(/;/g, '').trim()) e.push(tStr('examedit.issue_no_short_answer')); return e; }
/** Chia 10 điểm theo dạng và số câu; hai nhánh ICT, CS nhận tổng bằng nhau.
 * fixedEssay: tổng điểm nhóm Tự luận ghi trong tiêu đề phần (nếu có) — giữ nguyên,
 * các nhóm còn lại chia phần còn lại. */
export function suggest(qs, fixedEssay) {
  const W = { mc: 25, tf: 100, short: 50, essay: 150 }, c = {}; for (const q of qs) c[gkey(q)] = (c[gkey(q)] || 0) + 1; const ks = Object.keys(c), w = k => W[k.split('_')[0]] * c[k], of = b => ks.filter(k => (k.split('_')[1] || '') === b), sum = a => a.reduce((x, k) => x + w(k), 0), out = {};
  const share = (keys, total) => { const s = sum(keys); let left = total; keys.forEach((k, i) => { const v = i === keys.length - 1 ? left : Math.min(left, Math.round(total * w(k) / s / 25) * 25); out[k] = v / 100; left -= v; }); };
  const A = of(''), I = of('ICT'), C = of('CS'), b = Math.max(sum(I), sum(C)), br = !b ? 0 : !A.length ? 1000 : Math.round(1000 * b / (sum(A) + b) / 25) * 25, both = I.length && C.length, fe = Number(fixedEssay);
  if (Number.isFinite(fe) && fe > 0 && A.includes('essay')) { const fixed = Math.min(1000 - br, Math.round(fe * 100)); out.essay = fixed / 100; share(A.filter(k => k !== 'essay'), 1000 - br - fixed); } else share(A, 1000 - br);
  if (both || !I.length || !C.length) { if (I.length) share(I, br); if (C.length) share(C, br); } return out;
}
const totals = (qs, g) => { const ks = [...new Set(qs.map(gkey))], s = b => ks.filter(k => (k.split('_')[1] || '') === b).reduce((a, k) => a + Math.round((g[k] || 0) * 100), 0), i = s('ICT'), c = s('CS'), both = ks.some(k => /ICT/.test(k)) && ks.some(k => /CS/.test(k)); return { t: (s('') + (both ? Math.max(i, c) : i + c)) / 100, eq: !both || i === c }; };

/* ---------- Soạn đề ---------- */
export async function editor(m, [id]) { const e = id ? await api('exam', { id }) : null; return edit(m, e || { title: '', subject_id: '', grade: 12, duration: 45, folder_id: '', questions: [blank('mc')], groups: {} }, { title: id ? tStr('examedit.edit_title') : tStr('examedit.new_title'), crumb: [[tStr('examedit.my_exams'), '#/thu-vien'], [id ? e.title : tStr('examedit.new_exam'), id && '#/de/' + id], ...(id ? [[tStr('examedit.edit_short')]] : [])] }); }
async function edit(m, D, ui) {
  const [subs, lib] = await Promise.all([api('subjects'), api('library')]); let dirty = !!ui.dirty, manual = !!D.id || !!ui.hasPartTotals, prev = {}, timer, saving; if (!manual) D.groups = suggest(D.questions, D.essayTotal);
  const Q = D.questions; onLeave(() => dirty);
  /* --- Chia đề thành 4 phần theo loại câu (Chloe 21:51): xếp câu vào đúng
   * phần theo loại (MCQ → I, Đúng/Sai → II, trả lời ngắn → III, tự luận → IV),
   * sắp xếp ổn định, giữ nguyên thứ tự trong phần. Đề cũ tự xếp lại khi mở
   * soạn, không bắt giáo viên làm lại đề. --- */
  const sortQ = () => Q.sort((a, b) => (TORD[a.type] ?? 9) - (TORD[b.type] ?? 9)); sortQ();
  /** Lệch giữa tổng điểm riêng của câu tự luận và điểm nhóm (null nếu khớp hoặc chưa ghi điểm). */
  const essayGap = () => { const es = Q.filter(q => q.type === 'essay'); if (!es.length) return null; const a = es.filter(q => q.pts != null), s = a.reduce((x, q) => x + (Number(q.pts) || 0), 0), t = D.groups.essay || 0; if (!a.length) return null; if (s > t + 0.005 || (a.length === es.length && Math.abs(s - t) > 0.005)) return { s, t, d: s - t }; return null; };
  const essaySmall = k => { const es = Q.filter(q => gkey(q) === k), a = es.filter(q => q.pts != null), s = a.reduce((x, q) => x + (Number(q.pts) || 0), 0), t = D.groups[k] || 0, rest = es.length - a.length; return a.length ? `${tHtml('examedit.essay_scored', { s: num(s) })}${rest ? tHtml('examedit.essay_unscored', { rest, per: num(Math.max(0, t - s) / rest, 3) }) : tHtml('examedit.essay_need', { total: num(t) })}` : `${tHtml('examedit.essay_each', { per: num(t / es.length, 3) })}`; };
  const mark = () => { dirty = true; put($('#dirty'), tStr('examedit.unsaved')); clearTimeout(timer); if (D.id && D.status === 'draft') timer = setTimeout(() => guard(() => store('draft', true)), 20000); };
  const qHtml = (q, i) => { const p = issues(q), T = (f, v, ph, x = '') => html`<textarea data-input="txt" data-i="${i}" data-f="${f}" ${x} placeholder="${ph}" aria-label="${t('examedit.q_aria', { ph: ph })} ${i + 1}">${v}</textarea>`; return html`<div class="card qc" id="q${i}"><div class="qh"><b>${t('exam.q_label')} ${i + 1}</b><select data-change="type" data-i="${i}" aria-label="${tStr('examedit.q_type_aria', { n: i + 1 })}" style="width:auto">${opts(Object.entries(TYPE), q.type)}</select><select data-change="branch" data-i="${i}" aria-label="${tStr('examedit.q_branch_aria', { n: i + 1 })}" style="width:auto">${opts([['common', tStr('examedit.branch_all')], ['ICT', tStr('examedit.branch_ict_opt')], ['CS', tStr('examedit.branch_cs_opt')]], q.branch)}</select><span class="right row" style="gap:0"><button class="ic" data-a="prev" data-i="${i}" title="${t('examedit.q_preview')}" aria-label="${tStr('examedit.q_preview_aria', { n: i + 1 })}">${ic('find')}</button><button class="ic" data-a="img" data-i="${i}" title="${t('examedit.q_add_img')}" aria-label="${tStr('examedit.q_add_img_aria', { n: i + 1 })}">${ic('img')}</button><button class="ic" data-a="mv" data-d="-1" data-i="${i}" ${i && Q[i - 1].type === q.type ? '' : 'disabled'} aria-label="${tStr('examedit.q_move_up_aria', { n: i + 1 })}">${ic('up')}</button><button class="ic" data-a="mv" data-d="1" data-i="${i}" ${i < Q.length - 1 && Q[i + 1].type === q.type ? '' : 'disabled'} aria-label="${tStr('examedit.q_move_down_aria', { n: i + 1 })}">${ic('down')}</button><button class="ic" data-a="dup" data-i="${i}" aria-label="${tStr('examedit.q_dup_aria', { n: i + 1 })}">${ic('copy')}</button><button class="ic" data-a="del" data-i="${i}" aria-label="${tStr('examedit.q_del_aria', { n: i + 1 })}">${ic('trash')}</button></span></div><div class="row mt sm" style="flex-wrap:wrap"><label class="chk"><input type="checkbox" data-change="lock" data-i="${i}" ${q.locked ? 'checked' : ''}><span>${t('examedit.q_lock')}</span></label><label class="f" style="max-width:220px;margin:0"><span>${t('examedit.q_stem')}</span><input data-input="txt" data-i="${i}" data-f="stem" value="${q.stem || ''}" placeholder="${tStr('examedit.q_stem_ph')}"></label></div>${q.warn?.length ? html`<div class="note warn sm">${q.warn.join('. ')}.</div>` : ''}${T('text', q.text, q.type === 'tf' ? tStr('examedit.q_ph_lead') : tStr('examedit.q_ph_text'))}${q.image && html`${qimg(q.image)}<button class="lnk" data-a="noimg" data-i="${i}">${t('examedit.q_remove_img')}</button>`}<div class="mt">${q.type === 'mc' ? html`${q.options.map((o, j) => html`<div class="eo"><button class="k" data-a="key" data-i="${i}" data-j="${j}" aria-pressed="${q.answer === j}" aria-label="${tStr('examedit.q_key_aria', { letter: AL[j] })}">${AL[j]}</button>${T('o' + j, o, tStr('examedit.q_opt_ph', { letter: AL[j] }))}<button class="ic" data-a="delo" data-i="${i}" data-j="${j}" ${q.options.length > 2 ? '' : 'disabled'} aria-label="${tStr('examedit.q_delo_aria', { letter: AL[j] })}">${ic('x')}</button></div>`)}${q.options.length < 8 && html`<button class="lnk" data-a="addo" data-i="${i}">${t('examedit.q_add_opt')}</button>`}` : q.type === 'tf' ? [0, 1, 2, 3].map(j => html`<div class="eo"><b>${'abcd'[j]})</b>${T('o' + j, q.options[j] || '', tStr('examedit.q_stmt_ph', { letter: 'abcd'[j] }))}<span class="tfb">${[[true, tStr('exam.correct')], [false, tStr('exam.wrong')]].map(([v, t]) => html`<button data-a="tf" data-i="${i}" data-j="${j}" data-v="${v}" aria-pressed="${q.answer[j] === v}">${t}</button>`)}</span></div>`) : q.type === 'short' ? html`<label class="f"><span>${t('examedit.q_short_label')}</span><input data-input="txt" data-i="${i}" data-f="answer" value="${q.answer}" placeholder="${tStr('examedit.q_short_ph')}"><small>${t('examedit.q_short_help')}</small></label>` : html`<label class="f" style="max-width:220px"><span>${t('examedit.q_essay_pts')}</span><input type="number" min="0" max="10" step="0.25" data-input="qpts" data-i="${i}" value="${q.pts ?? ''}"></label><label class="f"><span>${t('examedit.q_guide_label')}</span>${T('guide', q.guide || '', tStr('examedit.q_guide_ph'))}</label>`}</div><details ${q.explain ? 'open' : ''}><summary>${t('examedit.explain_opt')}</summary>${T('explain', q.explain || '', tStr('examedit.q_explain_ph'))}</details><p class="err" id="e${i}">${p.join(' · ')}</p></div>`; };
  /* --- Chia đề thành 4 phần theo loại câu: tiêu đề phần trên danh sách câu,
   * kèm số câu + điểm phần (lấy từ cấu hình đề đang có). --- */
  let onlyWarn = false, showRaw = !!ui.rawText && window.innerWidth >= 1024;
  const list = () => {
    if (!manual) D.groups = suggest(Q, D.essayTotal);
    const pm = new Map(LD.typePartGroups(Q, D.groups).map(g => [g.part, g]));
    let part = '';
    const indexed = Q.map((q, i) => ({ q, i, bad: issues(q).length > 0 || (q.warn?.length > 0) }));
    const shown = onlyWarn ? indexed.filter(x => x.bad) : (ui.rawText ? [...indexed.filter(x => x.bad), ...indexed.filter(x => !x.bad)] : indexed);
    put($('#qs'), shown.length ? shown.map(({ q, i }) => { const p = LD.typePartOf(q), g = pm.get(p); const ph = (!onlyWarn && p !== part) ? (part = p, html`<h2 class="part">${g.label} · ${t('examedit.part_head_count', { n: g.n, pts: num(g.pts) })}</h2>`) : ''; return html`${ph}${qHtml(q, i)}`; }) : empty(onlyWarn ? 'Không còn câu nghi lỗi' : tStr('examedit.empty_exam'), onlyWarn ? 'Tất cả câu hỏi đã hợp lệ.' : tStr('examedit.empty_exam_hint')));
  };
  const side = () => { const ks = [...new Set(Q.map(gkey))]; if (!manual) D.groups = suggest(Q, D.essayTotal); const t = totals(Q, D.groups), bad = Q.filter(q => issues(q).length).length; put($('#grp'), ks.map(k => { const n = Q.filter(q => gkey(q) === k).length; return html`<label class="f"><span>${glabel(k)} · ${tStr('examedit.n_questions', { n: n })}</span><input type="number" min="0" max="10" step="0.25" data-input="pts" data-k="${k}" value="${D.groups[k] ?? 0}"><small data-e="${k}">${k.split('_')[0] === 'essay' ? essaySmall(k) : tStr('examedit.per_q_n', { n: num((D.groups[k] || 0) / n, 3) })}</small></label>`; })); sum(); const pg = LD.typePartGroups(Q, D.groups); put($('#map'), html`<p><b>${tStr('examedit.n_questions', { n: Q.length })}</b>${bad ? html` · <span class="err">${tStr('examedit.map_bad', { n: bad })}</span>` : ''}</p>${pg.length > 1 ? html`<p class="mut sm">${pg.map(g => tHtml('examedit.map_part', { short: g.short, n: g.n })).join(' · ')}</p>` : ''}<div class="nums">${Q.map((q, i) => html`<button data-a="jump" data-i="${i}" class="${issues(q).length || q.warn?.length ? 'b' : 'd'}" aria-label="${tStr('examedit.map_jump_aria', { n: i + 1 })}">${i + 1}</button>`)}</div>`); };
  const sum = () => { const t = totals(Q, D.groups), g = essayGap(); put($('#sum'), html`<b class="${t.t === 10 && t.eq && !g ? '' : 'err'}">${tStr('examedit.total_score', { total: num(t.t) })}</b>${t.eq ? '' : html`<p class="err">${tStr('examedit.sum_branch_err')}</p>`}${g ? html`<p class="err">${tStr('examedit.sum_essay_gap', { s: num(g.s), t: num(g.t), d: num(Math.abs(g.d)) })}</p>` : ''}`); };
  const re = f => { f(); sortQ(); mark(); list(); side(); };
  const store = async (status, quiet) => {
    if (saving) return; saving = true; try {
      sortQ();
      const snap = JSON.stringify(Q); const r = await api('saveExam', { ...D, title: D.title || (quiet ? tStr('examedit.untitled') : ''), status }); D.id = r.id; D.updated = r.updated; D.status = status; if (JSON.stringify(Q) === snap) { dirty = false; put($('#dirty'), tStr('examedit.saved_at', { time: fmtTime(new Date()) })); } if (!quiet) { toast(status === 'ready' ? tStr('examedit.saved_ready') : tStr('examedit.saved_draft')); dirty = false; onLeave(null); GO('#/de/' + r.id); }
    } finally { saving = false; }
  };
  let edMode = 'edit', edKb = subjectFor(subs.find(s => s.id === D.subject_id)?.name || ''), activeInp = null;
  const drawPrev = () => { const el = $('#edPrev'); if (el) put(el, Q.length ? Q.map(keyed) : empty(tStr('examedit.empty_exam'), tStr('examedit.empty_exam_hint'))); };
  const setEdMode = mode => { edMode = mode; $$('[data-a="edMode"]').forEach(x => x.setAttribute('aria-pressed', x.dataset.k === mode)); const ew = $('#edWriteWrap'), ep = $('#edPrevWrap'); if (ew) ew.hidden = mode === 'preview'; if (ep) ep.hidden = mode !== 'preview'; if (mode === 'preview') drawPrev(); };
  const warnCount = () => Q.filter(q => issues(q).length || q.warn?.length).length;
  const insertIntoActive = sn => {
    const inp = (activeInp && activeInp.isConnected) ? activeInp : $('#qs textarea');
    if (!inp) { toast('Hãy chạm vào ô đề bài, phương án, lời giải hoặc hướng dẫn chấm trước.', true); return; }
    const r = insertAt(inp.value, inp.selectionStart ?? inp.value.length, inp.selectionEnd ?? inp.value.length, sn);
    inp.value = r.text; inp.selectionStart = inp.selectionEnd = r.start;
    inp.focus(); inp.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const openVisualFormula = () => {
    modal({
      title: 'Chèn công thức / bảng / mã (không cần biết LaTeX)',
      wide: true,
      okText: 'Chèn vào ô đang soạn',
      body: html`
        <label class="f"><span>Chọn loại</span>
          <select name="kind" id="vfKind">
            <option value="frac">Phân số (tử / mẫu)</option>
            <option value="sqrt">Căn bậc 2 / bậc n</option>
            <option value="int">Tích phân</option>
            <option value="sys">Hệ phương trình 2 ẩn</option>
            <option value="arrow">Mũi tên phản ứng có điều kiện (Hóa)</option>
            <option value="code">Khối mã lập trình (Python / C++ / SQL / HTML)</option>
            <option value="table">Bảng số liệu</option>
          </select>
        </label>
        <div id="vfFields">
          <div class="fg"><label class="f"><span>Tử số</span><input name="a" value="a"></label><label class="f"><span>Mẫu số</span><input name="b" value="b"></label></div>
        </div>`,
      ok: d => {
        const k = d.kind;
        if (k === 'frac') insertIntoActive(`$\\frac{${d.a || 'a'}}{${d.b || 'b'}}$`);
        else if (k === 'sqrt') insertIntoActive(d.b ? `$\\sqrt[${d.b}]{${d.a || 'x'}}$` : `$\\sqrt{${d.a || 'x'}}$`);
        else if (k === 'int') insertIntoActive(`$\\int_{${d.a || '0'}}^{${d.b || '1'}} ${d.c || 'f(x)\\,dx'}$`);
        else if (k === 'sys') insertIntoActive(`$\\left\\{\\begin{aligned}${d.a || 'x + y = 3'} \\\\ ${d.b || 'x - y = 1'}\\end{aligned}\\right.$`);
        else if (k === 'arrow') insertIntoActive(`$\\xrightarrow{${d.a || 't^\\circ, xt'}}$`);
        else if (k === 'code') insertIntoActive(`\n\`\`\`${d.a || 'python'}\n${d.b || 'print("Hello")'}\n\`\`\`\n`);
        else if (k === 'table') {
          const rows = Math.max(2, Math.min(8, +d.a || 2)), cols = Math.max(2, Math.min(6, +d.b || 3));
          const hdr = '| ' + Array.from({ length: cols }, (_, i) => `Cột ${i + 1}`).join(' | ') + ' |';
          const sep = '| ' + Array.from({ length: cols }, () => '---').join(' | ') + ' |';
          const body = Array.from({ length: rows - 1 }, () => '| ' + Array.from({ length: cols }, () => '…').join(' | ') + ' |').join('\n');
          insertIntoActive(`\n${hdr}\n${sep}\n${body}\n`);
        }
      }
    });
    const sel = $('#vfKind'), box = $('#vfFields');
    if (sel && box) sel.onchange = () => {
      const k = sel.value;
      if (k === 'frac') put(box, html`<div class="fg"><label class="f"><span>Tử số</span><input name="a" value="a"></label><label class="f"><span>Mẫu số</span><input name="b" value="b"></label></div>`);
      else if (k === 'sqrt') put(box, html`<div class="fg"><label class="f"><span>Biểu thức dưới căn</span><input name="a" value="x"></label><label class="f"><span>Bậc căn (để trống = căn bậc 2)</span><input name="b" placeholder="vd 3"></label></div>`);
      else if (k === 'int') put(box, html`<div class="fg"><label class="f"><span>Cận dưới</span><input name="a" value="0"></label><label class="f"><span>Cận trên</span><input name="b" value="2"></label><label class="f"><span>Biểu thức</span><input name="c" value="3x^2\\,dx"></label></div>`);
      else if (k === 'sys') put(box, html`<label class="f"><span>Phương trình 1</span><input name="a" value="2x + y = 5"></label><label class="f"><span>Phương trình 2</span><input name="b" value="x - y = 1"></label>`);
      else if (k === 'arrow') put(box, html`<label class="f"><span>Điều kiện trên mũi tên</span><input name="a" value="t^\\circ, xt"></label>`);
      else if (k === 'code') put(box, html`<label class="f"><span>Ngôn ngữ</span><select name="a"><option value="python">Python</option><option value="cpp">C++</option><option value="sql">SQL</option><option value="html">HTML</option></select></label><label class="f"><span>Đoạn mã</span><textarea name="b" rows="4" class="essay-code">s = 0\nfor i in range(1, 5):\n    s += i\nprint(s)</textarea></label>`);
      else if (k === 'table') put(box, html`<div class="fg"><label class="f"><span>Số hàng (2–8)</span><input type="number" name="a" min="2" max="8" value="2"></label><label class="f"><span>Số cột (2–6)</span><input type="number" name="b" min="2" max="6" value="4"></label></div>`);
    };
  };
  const drawEdKb = () => {
    const el = $('#edKbRow'); if (!el) return;
    const list = KEYBOARDS[edKb] || KEYBOARDS.general;
    put(el, html`${list.slice(0, 12).map((b, i) => html`<button type="button" class="kb" data-a="edIns" data-i="${i}">${b.k ? tStr(b.k) : (b.label || '')}</button>`)}`);
  };
  const openStudentPreview = () => {
    const dlg = modal({
      title: 'Xem trước như học sinh',
      wide: true,
      cancel: 'Đóng',
      foot: false,
      body: html`<div class="row mb"><button type="button" class="btn min pri" data-a="pvSize" data-w="100%">Máy tính (1440px)</button><button type="button" class="btn min" data-a="pvSize" data-w="390px">Điện thoại (390px)</button></div><div id="stuPvFrame" style="margin:0 auto;max-width:100%;transition:max-width .2s">${Q.map((q, i) => html`<div class="card"><div class="qh"><b>Câu ${i + 1}</b></div>${rich(q.text)}${qimg(q.image)}${q.type === 'mc' ? (q.options || []).map((o, j) => html`<div class="an"><span class="L">${AL[j]}</span>${rich(o)}</div>`) : q.type === 'tf' ? (q.options || []).map((o, j) => html`<div class="an"><b>${'abcd'[j]})</b>${rich(o)}</div>`) : q.type === 'short' ? html`<input disabled placeholder="Ô nhập trả lời ngắn">` : html`<textarea rows="3" disabled placeholder="Ô làm bài tự luận của học sinh"></textarea>`}</div>`)}</div>`,
      acts: { pvSize: (b, e, d) => { const f = $('#stuPvFrame', d); if (f) f.style.maxWidth = b.dataset.w; $$('[data-a="pvSize"]', d).forEach(x => x.classList.toggle('pri', x === b)); } }
    });
  };
  put(m, html`${head(ui.title, ui.note, html`<button class="btn" data-a="stuPrev">Xem như học sinh</button><button class="btn" data-a="paste">${t('examedit.paste_many')}</button>`, ui.crumb)}${ui.banner}<div class="row sp mb" style="flex-wrap:wrap;gap:8px"><div class="row" style="gap:8px">${seg([['edit', 'Soạn đề'], ['preview', 'Xem trước']], edMode, 'edMode')}${ui.rawText ? html`<button type="button" class="btn min" id="rawTogBtn" data-a="toggleRaw" aria-pressed="${showRaw}">${showRaw ? 'Ẩn bản gốc Word' : 'Đối chiếu bản gốc Word'}</button>` : ''}${ui.rawText && warnCount() ? html`<button type="button" class="btn min" id="warnFltBtn" data-a="toggleWarn" aria-pressed="${onlyWarn}">Chỉ câu nghi lỗi (${warnCount()})</button>` : ''}</div><span class="mut sm">Chuyển qua lại Soạn &amp; Xem trước bất cứ lúc nào</span></div><div id="edPrevWrap" hidden><div id="edPrev"></div></div><div id="edWriteWrap" class="${showRaw ? 'ed-split' : ''}">${ui.rawText ? html`<aside class="card ed-raw" id="edRawPane" ${showRaw ? '' : 'hidden'}><div class="row sp mb"><h3>Bản gốc từ file Word</h3><button type="button" class="ic" data-a="toggleRaw" aria-label="Đóng">${ic('x')}</button></div><pre class="ed-raw-pre">${ui.rawText}</pre></aside>` : ''}<div class="cols"><div><div class="card"><label class="f"><span>${t('examedit.exam_title')}</span><input data-input="meta" data-f="title" value="${D.title}" maxlength="200" placeholder="${t('examedit.title_ph')}"></label><div class="fg"><label class="f"><span>${t('examedit.subject')}</span><select data-change="meta" data-f="subject_id">${opts([['', tStr('examedit.choose_subject')], ...subs.filter(s => s.active || s.id === D.subject_id).map(s => [s.id, s.name])], D.subject_id)}</select></label><label class="f"><span>${t('examedit.grade')}</span><select data-change="meta" data-f="grade">${opts(grades, D.grade)}</select></label><label class="f"><span>${t('examedit.duration')}</span><input type="number" min="1" max="600" data-input="meta" data-f="duration" value="${D.duration}"></label><label class="f"><span>${t('examedit.folder')}</span><select data-change="meta" data-f="folder_id">${opts([['', tStr('examedit.root_folder')], ...lib.folders.map(f => [f.id, f.name])], D.folder_id)}</select></label></div>${!D.id && !ui.banner ? html`<p class="lab">${t('examedit.start_template')}</p><div class="row"><button class="btn min" data-a="tpl" data-k="mc">${t('examedit.tpl_mc')}</button><button class="btn min" data-a="tpl" data-k="mc,tf,short">${t('examedit.tpl_3types')}</button><button class="btn min" data-a="tpl" data-k="essay">${t('examedit.tpl_essay')}</button><button class="btn min" data-a="tpl" data-k="mc,essay">${t('examedit.tpl_mc_essay')}</button></div>` : ''}</div><div class="card flat" style="padding:10px 14px;position:sticky;top:8px;z-index:6;margin-bottom:14px"><div class="row sp" style="gap:8px;flex-wrap:wrap"><div class="row" style="gap:6px"><button type="button" class="btn min pri" data-a="visForm">+ Chèn công thức / bảng / mã</button><select data-change="edKbSel" aria-label="Bảng ký hiệu theo môn" style="width:auto;min-height:33px;padding:4px 8px">${opts([['math', 'Toán'], ['physics', 'Vật lí'], ['chem', 'Hóa học'], ['bio', 'Sinh học'], ['cs', 'Tin học'], ['general', 'Môn khác']], edKb)}</select></div><div class="kb-row" id="edKbRow" style="margin:0"></div></div></div><div id="qs"></div><p class="lab">${t('examedit.add_q')}</p><div class="row mb">${Object.entries(TYPE).map(([k, t]) => html`<button class="btn" data-a="add" data-k="${k}">${ic('plus')}${t}</button>`)}</div><p class="mut sm">${t('examedit.tip_formula')}</p></div><aside class="stick"><div class="card"><h2>${t('examedit.points_by_group')}</h2><p class="mut sm">${t('examedit.points_help')}</p><div id="grp"></div><div id="sum"></div><button class="btn min mt" data-a="sug">${t('examedit.use_suggested')}</button></div><div class="card" id="map"></div></aside></div></div><div class="bar"><span id="dirty" class="mut sm grow">${dirty ? tStr('examedit.unsaved') : ''}</span><a class="btn" href="${D.id ? '#/de/' + D.id : '#/thu-vien'}">${t('common.cancel')}</a><button class="btn" data-a="draft">${t('examedit.save_draft')}</button><button class="btn pri" data-a="ready">${t('examedit.save_ready')}</button></div>`); list(); side(); drawEdKb();
  const trackFocus = e => { if (e.target.closest('#qs') && /^(TEXTAREA|INPUT)$/.test(e.target.tagName)) activeInp = e.target; };
  m.addEventListener('focusin', trackFocus);
  const I = b => +b.dataset.i;
  return {
    stop: () => { clearTimeout(timer); m.removeEventListener('focusin', trackFocus); }, edMode: b => setEdMode(b.dataset.k),
    visForm: () => openVisualFormula(),
    stuPrev: () => openStudentPreview(),
    edKbSel: b => { edKb = b.value; drawEdKb(); },
    edIns: b => { const item = (KEYBOARDS[edKb] || KEYBOARDS.general)[+b.dataset.i]; if (!item) return; if (typeof item.ins === 'string') insertIntoActive(item.ins); else if (item.ins?.fn === 'code') insertIntoActive('```python\n|\n```'); else if (item.ins?.fn === 'punnett') insertIntoActive(PUNNETT); else if (item.ins?.fn === 'sub') insertIntoActive('₂'); },
    toggleRaw: () => { showRaw = !showRaw; const p = $('#edRawPane'), w = $('#edWriteWrap'), btn = $('#rawTogBtn'); if (p) p.hidden = !showRaw; if (w) w.classList.toggle('ed-split', showRaw); if (btn) { btn.setAttribute('aria-pressed', String(showRaw)); btn.textContent = showRaw ? 'Ẩn bản gốc Word' : 'Đối chiếu bản gốc Word'; } },
    toggleWarn: () => { onlyWarn = !onlyWarn; const btn = $('#warnFltBtn'); if (btn) btn.setAttribute('aria-pressed', String(onlyWarn)); list(); },
    meta: b => { D[b.dataset.f] = b.value; if (b.dataset.f === 'subject_id') { const sn = subs.find(s => s.id === b.value)?.name || ''; if (sn) { edKb = subjectFor(sn); const sel = $('[data-change="edKbSel"]'); if (sel) sel.value = edKb; drawEdKb(); } } mark(); },
    txt: b => { const q = Q[I(b)], f = b.dataset.f; if (f[0] === 'o' && f.length === 2) q.options[+f[1]] = b.value; else q[f] = b.value; if (q.warn) q.warn = null; put($('#e' + I(b)), issues(q).join(' · ')); const n = $$('#map .nums button')[I(b)]; if (n) n.className = issues(q).length ? 'b' : 'd'; mark(); },
    pts: b => { manual = true; D.groups[b.dataset.k] = Number(b.value) || 0; const k = b.dataset.k; put($(`[data-e="${k}"]`), k.split('_')[0] === 'essay' ? essaySmall(k) : tStr('examedit.per_q_n', { n: num(D.groups[k] / Q.filter(q => gkey(q) === k).length, 3) })); sum(); mark(); },
    qpts: b => { const q = Q[I(b)]; q.pts = b.value === '' ? null : Math.max(0, Math.min(10, Math.round((Number(b.value) || 0) * 100) / 100)); mark(); side(); }, sug: () => { manual = false; side(); mark(); },
    type: b => re(() => { const q = Q[I(b)], n = blank(b.value, q.branch); Object.assign(n, { id: q.id, text: q.text, explain: q.explain, image: q.image }); if (q.locked) n.locked = true; if (q.stem) n.stem = q.stem; if (n.options && q.options) n.options = n.type === 'tf' ? [0, 1, 2, 3].map(i => q.options[i] || '') : q.options; Q[I(b)] = n; }), branch: b => re(() => Q[I(b)].branch = b.value),
    lock: b => { Q[I(b)].locked = b.checked; mark(); },
    key: b => { const q = Q[I(b)]; q.answer = +b.dataset.j; q.warn = null; $$('.k', b.closest('.qc')).forEach(x => x.setAttribute('aria-pressed', x === b)); put($('#e' + I(b)), issues(q).join(' · ')); side(); mark(); }, tf: b => { const q = Q[I(b)]; q.answer[+b.dataset.j] = b.dataset.v === 'true'; q.warn = null; $$('button', b.parentNode).forEach(x => x.setAttribute('aria-pressed', x === b)); put($('#e' + I(b)), issues(q).join(' · ')); side(); mark(); },
    addo: b => re(() => Q[I(b)].options.push('')), delo: b => re(() => { const q = Q[I(b)], j = +b.dataset.j; q.options.splice(j, 1); q.answer = q.answer === j ? null : q.answer > j ? q.answer - 1 : q.answer; }), mv: b => re(() => { const i = I(b), j = i + +b.dataset.d; [Q[i], Q[j]] = [Q[j], Q[i]]; setTimeout(() => $('#q' + j).scrollIntoView({ block: 'center' })); }), dup: b => re(() => Q.splice(I(b) + 1, 0, { ...structuredClone(Q[I(b)]), id: id8() })), del: b => { const q = Q[I(b)], f = () => re(() => Q.splice(I(b), 1)); q.text.trim() ? confirm(tStr('examedit.del_q_confirm'), `${tHtml('examedit.del_q_body', { n: I(b) + 1 })}`, tStr('examedit.del_q'), f) : f(); },
    add: b => { re(() => Q.push(blank(b.dataset.k))); $(`#q${Q.length - 1} textarea`).focus(); }, tpl: b => { const f = () => re(() => { manual = false; Q.splice(0, Q.length, ...b.dataset.k.split(',').map(k => blank(k))); }); Q.some(q => q.text.trim()) ? confirm(tStr('examedit.use_tpl_confirm'), tStr('examedit.use_tpl_warn'), tStr('examedit.use_tpl'), f) : f(); }, jump: b => $('#q' + I(b)).scrollIntoView({ behavior: 'smooth', block: 'start' }),
    img: b => { const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/png,image/jpeg,image/gif,image/webp'; f.onchange = () => f.files[0] && guard(async () => { const r = await upload('img', f.files[0]); re(() => Q[I(b)].image = r.id); }); f.click(); }, noimg: b => re(() => Q[I(b)].image = null), prev: b => { const q = Q[I(b)]; modal({ title: `${tHtml('examedit.preview_q')} ${I(b) + 1}`, cancel: tStr('common.close'), wide: true, body: keyed(q, 0) }); },
    paste: () => modal({ title: tStr('examedit.paste_title'), wide: true, okText: tStr('examedit.paste_ok'), body: html`<label class="f"><span>${t('examedit.paste_content')}</span><textarea name="t" rows="14" placeholder="Câu 1. Nội dung câu hỏi&#10;A. Phương án A&#10;B. Phương án B&#10;C. Phương án C&#10;D. Phương án D&#10;Đáp án: B&#10;Lời giải: …"></textarea><small>${t('examedit.paste_help')}</small></label>`, ok: async d => { const r = await api('parseText', { text: d.t }); if (!r.questions.length) throw new Error(tStr('examedit.paste_none')); re(() => { if (Q.length === 1 && !Q[0].text.trim()) Q.pop(); Q.push(...r.questions); if (r.essayTotal != null) D.essayTotal = r.essayTotal; }); toast(`${tHtml('examedit.paste_added', { n: r.questions.length })}`); } }),
    draft: () => store('draft'), ready: async () => { const b = Q.findIndex(q => issues(q).length); if (b >= 0) { $('#q' + b).scrollIntoView({ behavior: 'smooth' }); throw new Error(`${tHtml('exam.q_label')} ${b + 1}: ${issues(Q[b]).join(', ')}.`); } const g = essayGap(); if (g) throw new Error(tHtml('examedit.essay_gap_err', { s: num(g.s), t: num(g.t), d: num(Math.abs(g.d)) })); await store('ready'); }
  };
}
/** Hiển thị câu kèm đáp án (trang giáo viên). Đề cũ thiếu options/answer
 * vẫn vẽ được (hiện "chưa chọn") thay vì văng lỗi — xem de-cua-toi. */
export const keyed = (q, i) => { const opts = Array.isArray(q.options) ? q.options : [], ans = Array.isArray(q.answer) ? q.answer : []; return html`<div class="card"><div class="qh"><b>${t('exam.q_label')} ${i + 1}</b>${q.type !== 'mc' && tag(TYPE[q.type])}${q.branch && q.branch !== 'common' && tag(tStr('examedit.branch_prefix', { branch: q.branch }), 'p')}${q.locked ? tag(tStr('examedit.q_lock'), 'p') : ''}${q.stem ? tag(tStr('examedit.q_stem_tag', { stem: q.stem }), 'p') : ''}</div>${rich(q.text)}${qimg(q.image)}${q.type === 'mc' ? opts.map((o, j) => html`<div class="an ${q.answer === j ? 'good' : ''}"><span class="L">${AL[j]}</span>${rich(o)}${q.answer === j && tag(tStr('examedit.key_answer'), 'ok')}</div>`) : q.type === 'tf' ? opts.map((o, j) => html`<div class="an"><b>${'abcd'[j]})</b>${rich(o)}${tag(ans[j] === true ? tStr('exam.correct') : ans[j] === false ? tStr('exam.wrong') : tStr('examedit.not_chosen'), ans[j] ? 'ok' : 'bad')}</div>`) : q.type === 'short' ? html`<div class="ex"><b>${t('examedit.key_answer')}</b>${q.answer ?? ''}</div>` : q.guide ? html`<div class="ex"><b>${t('examedit.q_guide_label')}</b>${rich(q.guide)}</div>` : ''}${q.explain && html`<div class="ex"><b>${t('examedit.key_explain')}</b>${rich(q.explain)}</div>`}</div>`; };
/* Nhãn trạng thái chia sẻ: getter lười — gọi tStr() ở cấp module sẽ chạy
 * trước khi từ điển tải (chuỗi rỗng + lỗi console). shareTag chỉ gọi khi vẽ. */
const SH = {
  get none() { return [tStr('examedit.share_none'), '']; },
  get pending() { return [tStr('examedit.share_pending'), 'warn']; },
  get approved() { return [tStr('examedit.share_approved'), 'ok']; },
  get rejected() { return [tStr('examedit.share_rejected'), 'bad']; },
};
export const shareTag = s => tag(...SH[s]);
export async function shareForm(e) {
  const m = e.share_meta && typeof e.share_meta === 'object' ? e.share_meta : {};
  const chk = await api('shareExam', { id: e.id, check: true }).catch(() => ({ activeContests: [] }));
  const act = chk.activeContests || [];
  modal({
    title: 'Đăng lên Ngân hàng đề chung',
    okText: 'Đăng ngay',
    body: html`
      <div class="note mb">Đề sẽ được <b>đăng ngay</b> lên Ngân hàng đề chung (không cần chờ duyệt) và ghi tên người đăng. Vui lòng kiểm tra kỹ đáp án trước khi đăng.</div>
      ${act.length ? html`<div class="note bad mb"><b>Cảnh báo:</b> Đề này đang được dùng cho ${act.length} kỳ thi đang mở hoặc sắp mở (${act.map(c => c.title).join(', ')}). Đăng công khai có thể lộ câu hỏi cho học sinh!</div>` : ''}
      <label class="f"><span>${t('examedit.share_topic')}</span><input name="topic" value="${m.topic || ''}" maxlength="120"></label>
      <div class="fg">
        <label class="f"><span>${t('examedit.share_kind')}</span><select name="kind">${opts([['Luyện bài', tStr('examedit.share_kind_practice')], ['Kiểm tra chương', tStr('examedit.share_kind_chapter')], ['Giữa kỳ', tStr('examedit.share_kind_mid')], ['Cuối kỳ', tStr('examedit.share_kind_final')], ['Khác', tStr('examedit.share_kind_misc')]], m.kind)}</select></label>
        <label class="f"><span>${t('examedit.share_book')}</span><input name="book" value="${m.book || ''}" placeholder="${t('examedit.share_book_ph')}"></label>
      </div>
      <label class="f"><span>${t('examedit.share_scope')}</span><select name="scope">${opts([['teacher', tStr('examedit.share_scope_t')], ['student', tStr('examedit.share_scope_ts')]], m.scope)}</select></label>
    `,
    ok: async d => {
      await api('shareExam', { id: e.id, ...d });
      toast('Đã đăng đề lên Ngân hàng đề chung.');
      reload();
    },
  });
}
export const renameForm = (kind, x) => modal({ title: tStr('examedit.rename'), body: html`<label class="f"><span>${t('examedit.new_name')}</span><input name="name" value="${x.title || x.name}" maxlength="200"></label>`, ok: async d => { await api('renameItem', { kind, id: x.id, name: d.name }); reload(); } });
export const trashIt = (kind, id, to) => confirm(tStr('examedit.trash_title'), tStr('examedit.trash_note'), tStr('examedit.trash_btn'), async () => { await api('trashItem', { kind, id }); toast(tStr('examedit.trashed')); to ? GO(to) : reload(); });
export async function view(m, [id]) {
  /* --- Sửa iPhone 27/12 (R-024): khôi phục dòng tải đề bị mất khi gộp Công thức (phần 2) — render thiếu dòng này nên MỌI trang #/de/:id đều ném "e is not defined" rồi rơi vào "Không tải được nội dung" (đây mới là lỗi thật khi Chloe bấm vào đề). Dòng này giống hệt cây main a5e394a. --- */
  const [e, repData] = await Promise.all([api('exam', { id }), api('myExamReports', { exam_id: id }).catch(() => ({ total: 0, groups: [] }))]);
  const ks = [...new Set(e.questions.map(gkey))];
  const repHtml = repData?.groups?.length ? html`<div class="card noprint mb" style="border-left:4px solid var(--warn)">
    <h3 style="margin:0 0 8px">Báo lỗi câu hỏi từ học sinh (${repData.total})</h3>
    <ul class="list">${repData.groups.map(g => html`<li>
      <div class="grow">
        <b>${g.q_no ? `Câu ${g.q_no} có ${g.count} báo lỗi` : `Đề có ${g.count} báo lỗi chung`}</b>
        ${g.items.map(it => html`<div class="sub">${it.reporter_name}: ${it.body}</div>`)}
      </div>
      <div class="row wrap" style="gap:4px">
        <a class="btn min pri" href="#/de/${id}/sua">Sửa câu</a>
        <button type="button" class="btn min ok" data-a="repResolve" data-ids="${g.items.map(x => x.id).join(',')}">Đã xử lý</button>
        <button type="button" class="btn min" data-a="repIgnore" data-ids="${g.items.map(x => x.id).join(',')}">Bỏ qua</button>
      </div>
    </li>`)}</ul>
  </div>` : '';
  /* --- Công thức (phần 2): liệt kê công thức lỗi cú pháp trong đề (câu nào,
   * chỗ nào, lỗi gì) để giáo viên sửa; học sinh không vào được trang này. --- */
  const fb = e.questions.flatMap((q, i) => ['text', 'guide', 'explain'].flatMap(f => formulaBad(q[f] || '').map(b => ({ ...b, q: i, field: f }))).concat((q.options || []).flatMap((o, j) => formulaBad(o || '').map(b => ({ ...b, q: i, field: 'options', opt: j })))));
  put(m, html`${head(e.title, `${e.subject || 'Chưa chọn môn'} · Lớp ${e.grade} · ${e.questions.length} câu · ${e.duration} phút`, html`${e.status === 'ready' ? html`<a class="btn" href="#/luyen/${id}">${t('exam.trial')}</a><a class="btn pri" href="#/ky-thi/moi?exam=${id}">${t('examedit.assign')}</a>` : ''}<a class="btn" href="#/de/${id}/sua">${ic('pen')}${t('examedit.edit_exam')}</a><button class="ic" data-a="more" aria-label="${tStr('examedit.more_aria')}">${ic('dots')}</button>`, [['Đề của tôi', '#/thu-vien'], [e.title]])}${repHtml}<div class="row mb noprint">${e.status === 'ready' ? tag(tStr('examedit.ready_tag'), 'ok') : tag(tStr('examedit.draft_tag'), 'warn')}${shareTag(e.share)}<span class="mut sm">${t('examedit.used_in', { n: e.used })} ${dt(e.updated)}</span>${e.source && html`<a class="sm" href="/file/${e.source.id}?dl">${t('examedit.dl_source')}</a>`}</div>${e.share === 'rejected' && e.share_meta.note ? html`<div class="note bad">Lý do trả lại: ${e.share_meta.note}</div>` : ''}${e.status === 'draft' && e.problems.length ? html`<div class="note warn noprint"><b>${t('examedit.need_finish')}</b><ul>${e.problems.slice(0, 8).map(p => html`<li>${p}</li>`)}</ul></div>` : ''}${st.me.role !== 'student' && fb.length ? html`<div class="note bad noprint"><b>${tStr('formula.bad_title')} (${fb.length})</b><ul>${fb.slice(0, 8).map(b => html`<li>${tStr('formula.bad_q', { n: b.q + 1 })} · ${tStr('formula.scan_field_' + b.field)}: <code>${b.src}</code> — ${b.err}</li>`)}</ul><p class="mut sm">${tStr('formula.bad_hint')}</p></div>` : ''}<div class="card flat noprint"><div class="tw"><table><thead><tr><th>${t('examedit.tbl_group')}</th><th class="n">${t('examedit.tbl_n')}</th><th class="n">${t('examedit.tbl_pts')}</th><th class="n">${t('examedit.tbl_each')}</th></tr></thead><tbody>${ks.map(k => { const es = e.questions.filter(q => gkey(q) === k), per = k.split('_')[0] === 'essay' && es.some(q => q.pts != null); return html`<tr><td>${glabel(k)}</td><td class="n">${es.length}</td><td class="n">${num(e.groups[k] || 0)}</td><td class="n">${per ? tStr('examedit.per_each') : num((e.groups[k] || 0) / es.length, 3)}</td></tr>`; })}</tbody></table></div></div>${e.questions.map(keyed)}`);
  const pr = hide => { document.body.classList.toggle('hidekey', hide); print(); document.body.classList.remove('hidekey'); };
  return {
    repResolve: async b => { for (const rid of String(b.dataset.ids || '').split(',').filter(Boolean)) await api('resolveExamReport', { id: rid, action: 'resolved' }); toast('Đã đánh dấu đã xử lý.'); reload(); },
    repIgnore: async b => { for (const rid of String(b.dataset.ids || '').split(',').filter(Boolean)) await api('resolveExamReport', { id: rid, action: 'ignored' }); toast('Đã bỏ qua báo lỗi.'); reload(); },
    more: b => menu(b, [['Đổi tên', () => renameForm('exam', e)], e.status === 'ready' && ['none', 'rejected'].includes(e.share) && ['Đăng lên Ngân hàng đề chung', () => shareForm(e)], ['pending', 'approved'].includes(e.share) && ['Gỡ khỏi Ngân hàng đề chung', async () => { await api('shareExam', { id, cancel: true }); toast('Đã gỡ khỏi Ngân hàng đề chung.'); reload(); }], e.status === 'ready' && ['Chuyển về nháp', async () => { await api('draftExam', { id }); reload(); }], ['Nhân bản', async () => { const r = await api('copyExam', { id }); toast('Đã tạo bản sao.'); GO('#/de/' + r.id); }], [tStr('formula.scan_title'), () => scanFormulasUI(id)], ['In đề', () => pr(true)], ['In đề kèm đáp án', () => pr(false)], [tStr('formula.word_export'), () => location.assign('/word/exam/' + id)], ['Chuyển vào thùng rác', () => trashIt('exam', id, '#/thu-vien'), 'dan']])
  };
}
/* --- Công thức (phần 1): kiểm tra đề cũ, gợi ý chỗ nghi mất chỉ số.
 * Chỉ gợi ý — giáo viên duyệt từng chỗ, không tự sửa, không đổi điểm. --- */
async function scanFormulasUI(id) {
  const d = modal({ title: tStr('formula.scan_title'), foot: false, body: html`<p class="mut" id="scanOut">${tStr('formula.scan_scanning')}</p>` });
  let dirty = false, r;
  try { const list = await api('scanFormulas', { exam_id: id }); r = list[0]; } catch (e) { put($('#scanOut', d), html`<p class="err">${esc(e.message)}</p>`); return; }
  if (!r) { put($('#scanOut', d), html`<p>${tStr('formula.scan_none')}</p>`); return; }
  const draw = () => put($('#scanOut', d), html`${r.hasAttempts ? html`<p class="note warn">${tStr('formula.scan_used_warn')}</p>` : ''}${r.items.length ? html`<ul class="list">${r.items.map((s, i) => html`<li><div class="grow"><b>${tStr('formula.scan_q', { n: s.q + 1 })}</b> · ${tStr('formula.scan_field_' + s.field)}<br><code>${s.from}</code> → <code>${s.to}</code></div><button class="btn min" data-fix="${i}">${tStr('formula.scan_apply')}</button></li>`)}</ul>` : html`<p>${tStr('formula.scan_none')}</p>`}`);
  draw();
  d.addEventListener('click', e2 => {
    const b = e2.target.closest('[data-fix]'); if (!b) return;
    const s = r.items[+b.dataset.fix]; if (!s) return;
    guard(async () => {
      b.disabled = true;
      const done = () => { r.items.splice(+b.dataset.fix, 1); dirty = true; draw(); toast(tStr('formula.scan_applied')); };
      const args = { exam_id: id, q: s.q, field: s.field, opt: s.opt, at: s.at, from: s.from, to: s.to };
      const res = await api('applyFormulaFix', args);
      if (res.needsConfirm) { b.disabled = false; confirm(tStr('formula.scan_title'), tStr('formula.scan_confirm'), tStr('formula.scan_apply'), async () => { await api('applyFormulaFix', { ...args, confirm: true }); done(); }, false); return; }
      done();
    });
  });
  d.addEventListener('close', () => { if (dirty) reload(); });
}
const SAMPLE = `Câu 1. Đạo hàm của y = x² là
A. x
B. 2x
C. 2
D. x²
Đáp án: B
Lời giải: Áp dụng công thức đạo hàm của lũy thừa.

Câu 2. Cho hàm số y = x³.
a) Hàm số đồng biến trên ℝ
b) Đồ thị đi qua điểm (1; 2)
c) Hàm số là hàm lẻ
d) Đạo hàm là 2x
Đáp án: Đ S Đ S

Câu 3. Tính 1,5 + 1,64.
Đáp án: 3,14`;
export async function word(m, [id]) {
  if (id) { const r = await api('parseWord', { id }), w = r.questions.filter(q => q.warn.length || issues(q).length).length, counts = [...new Set(r.questions.map(q => q.type))].map(t => `${tHtml('examedit.word_count_q', { n: r.questions.filter(q => q.type === t).length })} ${TYPE[t].toLowerCase()}`).join(', '), noGuide = r.questions.filter(q => q.type === 'essay' && !String(q.guide || '').trim()).length; if (r.old || !r.questions.length) { put(m, html`${head(tStr('examedit.word_import'), '', '', [[tStr('examedit.my_exams'), '#/thu-vien'], [r.name]])}<div class="note warn">${r.old ? tStr('examedit.word_old_doc') : tStr('examedit.word_none')}</div><div class="row"><a class="btn" href="/file/${id}?dl">${t('examedit.dl_file')}</a><a class="btn pri" href="#/nhap-word">${t('examedit.pick_another_file')}</a></div>`); return; }
    const initGroups = r.partTotals ? { ...r.partTotals } : {};
    return edit(m, { title: r.name.replace(/\.docx?$/i, '').replace(/_/g, ' '), subject_id: '', grade: 12, duration: 45, folder_id: '', questions: r.questions, groups: initGroups, source_file: id, essayTotal: r.essayTotal }, { dirty: true, hasPartTotals: !!r.partTotals && Object.keys(r.partTotals).length > 0, rawText: r.rawText || '', title: tStr('examedit.word_review'), crumb: [[tStr('examedit.my_exams'), '#/thu-vien'], [r.name]], banner: html`<div class="note ${w ? 'warn' : 'ok'}"><b>${t('examedit.word_found')} ${counts}.</b> ${w ? tHtml('examedit.word_check_n', { n: w }) : tHtml('examedit.word_reread')}${noGuide ? tHtml('examedit.word_no_guide', { n: noGuide }) : ''} <a href="/file/${id}?dl">${t('examedit.dl_file')}</a></div>${r.totalWarn ? html`<div class="note bad"><b>Cảnh báo thang điểm:</b> ${r.totalWarn}</div>` : ''}` }); }
  put(m, html`${head(tStr('examedit.word_import'), tStr('examedit.word_import_sub'), html`<a class="btn pri" href="/mau-de-edumax.docx" download="Mau_de_trac_nghiem_va_tu_luan.docx">Tải file Word mẫu</a>`, [[tStr('examedit.my_exams'), '#/thu-vien'], [tStr('examedit.word_import_crumb')]])}<div class="cols"><div class="card"><label class="drop"><input type="file" accept=".docx,.doc" data-change="pick" style="position:absolute;opacity:0;width:1px;min-height:0;height:1px"><b>${t('examedit.word_drop')}</b><p class="mut">${t('examedit.word_drop_note')}</p></label><div class="mt"><a class="btn pri" href="/mau-de-edumax.docx" download="Mau_de_trac_nghiem_va_tu_luan.docx">Tải file Word mẫu (.docx)</a><p class="mut sm mt">Một file mẫu duy nhất gồm đủ cả 4 phần: Nhiều lựa chọn, Đúng/Sai, Trả lời ngắn và Tự luận (có công thức, bảng, đoạn mã và hướng dẫn chấm). File theo 2 mẫu cũ vẫn nhập bình thường.</p></div></div><div class="card"><h2>${t('examedit.word_sample')}</h2><pre class="sm" style="white-space:pre-wrap">${SAMPLE}</pre></div></div><div class="card"><h2>${t('examedit.word_how')}</h2><ul><li>${t('examedit.word_h1')} <b>Câu 1.</b> ${t('examedit.word_or')} <b>Câu 1:</b> (mỗi phần đánh lại từ Câu 1 đều được)</li><li>${t('examedit.word_h2')}</li><li>${t('examedit.word_h3')} <b>Đáp án: B</b>${t('examedit.word_h4')} <b>ĐÁP ÁN</b> ${t('examedit.word_h5')}</li><li>${t('examedit.word_h6')} <b>Đ S Đ S</b>.</li><li>${t('examedit.word_h7')}</li><li>${t('examedit.word_h8')}</li><li>${t('examedit.word_h9')} <b>Lời giải:</b> ${t('examedit.word_or')} <b>Giải thích:</b></li><li>${t('examedit.word_h10')}</li></ul></div><div class="card"><h2>${t('examedit.word_essay_h')}</h2><p>${t('examedit.word_essay_a')} <b>PHẦN IV. TỰ LUẬN (4 điểm)</b> ${t('examedit.word_essay_b')} <b>Câu 1 (1,0 điểm).</b> ${t('examedit.word_essay_c')} <b>Hướng dẫn chấm:</b> ${t('examedit.word_essay_d')} <b>(0,5 đ)</b> để EduMax tự tách thành từng ý chấm nhanh.</p><pre class="sm" style="white-space:pre-wrap">PHẦN IV. TỰ LUẬN (4 điểm)
Câu 1 (1,0 điểm). Giải hệ phương trình...
Hướng dẫn chấm:
- Cộng hai phương trình được 3x = 6, suy ra x = 2 (0,5 đ).
- Tính được y = 1 và kết luận nghiệm (2; 1) (0,5 đ).</pre></div>`);
  const up = async f => { if (!f) return; toast(tStr('examedit.uploading')); const r = await upload('word', f); GO('#/nhap-word/' + r.id); }, d = $('.drop'); d.ondragover = e => { e.preventDefault(); d.classList.add('on'); }; d.ondragleave = () => d.classList.remove('on'); d.ondrop = e => { e.preventDefault(); d.classList.remove('on'); guard(() => up(e.dataTransfer.files[0])); }; return { pick: b => up(b.files[0]) };
}

/* ---------- Vào thi, luyện tập ---------- */
const full = async on => { if (on) try { await document.documentElement.requestFullscreen(); } catch { } };
/* ---------- Trang trước khi làm (Phần 2) ----------
 * Mỗi đề hiện: số câu thực làm theo nhánh, thang điểm bằng lời, lượt đã
 * dùng, hạn nộp, chế độ Thi/Luyện tập. Chọn nhánh bằng hai thẻ lớn, không
 * chọn sẵn; nút bắt đầu khóa cho tới khi chọn. Hộp xác nhận nhắc lại
 * định hướng + thời gian + "không đổi được sau khi bắt đầu". */
const brName = br => br === 'ICT' ? tStr('exam.branch_ict') : br === 'CS' ? tStr('exam.branch_cs') : tStr('exam.branch_none');
export async function enter(m, [code]) {
  if (!code) { put(m, html`${head(tStr('exam.enter_by_code'), tStr('exam.enter_code_hint'))}<form class="card" style="max-width:430px"><label class="f"><span>${t('exam.enter_code')}</span><input name="c" class="mono" maxlength="6" autocapitalize="characters" autocomplete="off" style="font-size:24px"></label><button class="btn pri">${t('exam.continue')}</button></form>`); $('form', m).onsubmit = e => { e.preventDefault(); const c = e.target.c.value.trim().toUpperCase(); if (/^\w{4,8}$/.test(c)) GO('#/vao-thi/' + c); else toast(tStr('exam.code_invalid'), true); }; $('input', m).focus(); return; }
  const c = await api('contestInfo', { code }), S = STATE[c.state];
  const cfg = c.config || {}, dur0 = c.sets[0]?.duration || 45;
  const hasRules = cfg.lock_exit || (cfg.min_submit_mode && cfg.min_submit_mode !== 'none');
  const setCard = (s, i) => { const canStart = c.max == null || s.used < c.max, needBr = s.branches.length && !c.fixedBranch; return html`<div class="card" data-s="${s.id}"><div class="row sp"><h3>${s.title}</h3>${s.variant_code ? tag(tStr('variant.ma_de', { code: s.variant_code }), 'p') : ''}${tag(...S)}</div><p class="mut" id="ac${i}">${LD.actualLine(s.counts, c.fixedBranch)}</p><p class="mut" id="sc${i}">${c.fixedBranch && s.branchScales ? s.branchScales[c.fixedBranch] : s.scale}</p><p class="mut sm" id="pt${i}">${LD.partsHtml(c.fixedBranch && s.branchParts ? s.branchParts[c.fixedBranch] : s.parts)}</p><p class="mut">${t('exam.enter_meta', { dur: s.duration, used: s.used, max: c.max == null ? tStr('exam.no_limit') : c.max, close: c.my_close ? dt(c.my_close) : tStr('exam.no_limit'), mode: c.mode === 'practice' ? tStr('exam.mode_practice') : tStr('exam.mode_exam') })}${s.final != null ? html` · ${t('exam.final_label')} <b>${num(s.final)}</b>` : ''}</p>${s.attempts.length ? html`<p>${s.attempts.map((a, n) => html`<a href="#/ket-qua/${a.id}">${t('exam.attempt_n', { n: n + 1, score: a.score === null ? tStr('exam.pending') : tStr('exam.attempt_score', { score: num(a.score) }) })}</a>${n < s.attempts.length - 1 ? ' · ' : ''}`)}</p>` : ''}${c.student && c.state === 'open' && !s.doing && canStart ? (c.fixedBranch ? html`<p class="note ok sm">${t('exam.fixed_branch_a')} <b>${brName(c.fixedBranch)}</b> ${t('exam.fixed_branch_b')}</p>` : LD.branchCards(s.branches, i)) : ''}${!c.student ? '' : s.doing ? html`<a class="btn pri" href="#/lam-bai/${s.doing}">${t('exam.resume_exam', { left: s.doingLeft ?? '?' })}</a>` : c.state === 'open' && canStart ? html`<button class="btn pri" data-a="start" data-i="${i}" ${needBr ? 'disabled' : ''}>${t('exam.start_exam')}</button>` : ''}${!c.student ? html`<a class="btn" href="#/xem-truoc/${s.id}">${t('exam.preview_as_student')}</a>` : ''}</div>`; };
  put(m, html`${head(c.title, tStr('exam.enter_sub', { teacher: c.teacher, cls: c.class_name ? tStr('exam.enter_class', { name: c.class_name }) : '' }), '', [[tStr('exam.enter_crumb'), '#/vao-thi'], [c.code]])}<div class="cols"><div>${c.sets.map(setCard)}</div><aside><div class="card"><h2>${t('exam.before_start')}</h2><p>${t('exam.enter_open')} ${c.open_at ? dt(c.open_at) : tStr('exam.right_now')}<br>${t('exam.enter_close')} ${c.close_at ? dt(c.close_at) : tStr('exam.no_limit')}<br>${t('exam.enter_reveal')} ${REVEAL[c.reveal].toLowerCase()}</p>${c.classes?.length > 1 && new Set(c.classes.map(x => `${x.open_at}|${x.close_at}`)).size > 1 ? html`<p class="sm">${t('exam.class_hours_title')}<br>${c.classes.map(x => html`${t('exam.class_hours', { name: esc(x.name), open: x.open_at ? dt(x.open_at) : tStr('exam.right_now'), close: x.close_at ? dt(x.close_at) : tStr('exam.no_limit'), closed: x.state === 'closed' ? tStr('exam.class_closed') : '' })}<br>`)}</p>` : ''}${hasRules ? html`<div class="note warn sm"><b>Quy định phòng thi:</b><ul style="margin:6px 0 0 18px;padding:0"><li>Thời gian làm bài: <b>${dur0} phút</b>.</li>${cfg.min_submit_mode && cfg.min_submit_mode !== 'none' ? html`<li>Thời gian tối thiểu mới được nộp: <b>${LD.minSubmitLabel(cfg, dur0)}</b>.</li>` : ''}${cfg.lock_exit ? html`<li><b>Phải nộp bài mới được thoát</b> (mở toàn màn hình, ẩn thanh menu).</li><li>Số lần rời trang cho phép: <b>${cfg.max_leaves ?? 3} lần</b>. Việc rời trang sẽ được ghi nhận để giáo viên xem xét${cfg.auto_submit_leaves ? ' (vượt quá sẽ tự nộp bài)' : ''}.</li>` : ''}</ul></div>` : (c.monitor !== 'none' ? html`<div class="note warn sm">${t('exam.monitor_note')}${c.monitor === 'full' ? tStr('exam.monitor_fs') : ''}</div>` : '')}${c.student ? html`<label class="chk"><input type="checkbox" id="ag"><span>${hasRules ? 'Em đã đọc và hiểu rõ quy định làm bài' : t('exam.agree')}</span></label>` : html`<p class="mut">${t('exam.teacher_view')}</p>`}${!c.student && c.takeErrors?.length ? html`<div class="note warn sm"><b>${t('exam.take_errors_title')}</b><br>${c.takeErrors.slice(0, 5).map(e => html`${dt(e.at)} · ${e.student || ''} · ${t('exam.q_label')} ${e.qpos || '?'}: ${e.message}<br>`)}<a href="#/ky-thi/${c.id}">${t('exam.take_errors_more')}</a></div>` : ''}</div></aside></div>`);
  return {
    brpick: b => { const i = +b.dataset.n, s = c.sets[i], br = b.value; put($('#ac' + i), LD.actualLine(s.counts, br)); if (s.branchScales) put($('#sc' + i), s.branchScales[br]); if (s.branchParts) put($('#pt' + i), LD.partsHtml(s.branchParts[br] || s.parts)); const btn = $(`[data-a=start][data-i="${i}"]`); if (btn) btn.disabled = false; },
    start: async b => { const s = c.sets[+b.dataset.i], br = c.fixedBranch || $(`[name=br${b.dataset.i}]:checked`)?.value; if (!$('#ag').checked) { $('#ag').focus(); throw new Error(tStr('exam.need_agree')); } if (s.branches.length && !br) throw new Error(tStr('exam.pick_branch')); confirm(tStr('exam.start_title'), tStr('exam.start_confirm', { branch: brName(br), dur: s.duration }), tStr('daily.start_btn'), async () => { await full(c.monitor === 'full' || !!cfg.lock_exit); const r = await api('startAttempt', { set_id: s.id, agree: true, branch: br }); GO('#/lam-bai/' + r.id); }); }
  };
}
/* ---------- Làm đề (Phần 6): trang bộ đề ---------- */
export async function examSetPage(m, [id]) {
  const S = await api('examSet', { id });
  let q = '', f = 'all', cur = S.items[0]?.exam_id || null;
  const draw = () => { const l = S.items.filter(x => (f === 'all' || x.state === f) && (!q || x.code.toLowerCase().includes(q) || x.title.toLowerCase().includes(q)));
    put($('#setList'), l.length ? l.map(x => html`<button type="button" class="setitem ${x.exam_id === cur ? 'on' : ''}" data-a="pick" data-i="${x.exam_id}"><b>${t('exam.exam_code')} ${x.code}</b><span class="grow">${x.title}</span><small>${x.state === 'done' ? tStr('exam.set_done_best', { best: num(x.best) }) : x.state === 'doing' ? tStr('exam.set_doing') : tStr('exam.set_todo')}</small></button>`) : empty(tStr('exam.no_exams_found'), tStr('exam.try_other_filter')));
    const c = S.items.find(x => x.exam_id === cur);
    put($('#setDetail'), c ? html`<h2>${c.title}</h2><p class="mut">${t('exam.exam_code')} ${c.code} · ${t('exam.set_detail_counts', { n: c.count, dur: c.duration })}${c.grade ? tStr('exam.set_grade', { grade: c.grade }) : ''}</p><p>${c.state === 'done' ? html`${t('exam.set_best')} <b>${num(c.best)}</b>` : c.state === 'doing' ? tStr('exam.set_doing_now') : tStr('exam.set_not_started')}</p><a class="btn pri" href="#/luyen/${c.exam_id}?set=${S.id}">${c.state === 'doing' ? tStr('exam.set_continue') : tStr('exam.set_start')}</a>${S.items.length > 1 ? html`<div class="row sp mt"><span>${S.items.findIndex(x => x.exam_id === cur) > 0 ? html`<a class="btn" href="#/luyen/${S.items[S.items.findIndex(x => x.exam_id === cur) - 1].exam_id}?set=${S.id}">${t('exam.prev_set')}</a>` : ''}</span><span class="mut"><b>${S.items.findIndex(x => x.exam_id === cur) + 1}/${S.items.length}</b></span><span>${S.items.findIndex(x => x.exam_id === cur) < S.items.length - 1 ? html`<a class="btn" href="#/luyen/${S.items[S.items.findIndex(x => x.exam_id === cur) + 1].exam_id}?set=${S.id}">${t('exam.next_set')}</a>` : ''}</span></div>` : ''}` : ''); };
  put(m, html`${head(S.title, tStr('exam.set_title', { n: S.items.length }), '', [[tStr('nav.practice'), '#/luyen-de'], [S.title]])}<div class="cols setwrap"><aside class="card setcol"><label class="f"><span>${t('exam.search_exam')}</span><input data-change="setq" placeholder="${tStr('exam.set_code_ph')}" value=""></label><div class="row mt">${seg([['all', tStr('exam.set_all')], ['todo', tStr('exam.set_todo')], ['doing', tStr('exam.set_doing')], ['done', tStr('exam.set_done')]], f, 'setflt')}</div><div class="setlist" id="setList"></div></aside><div class="card" id="setDetail" style="min-width:0"></div></div>`);
  draw();
  return { setq: b => { q = b.value.trim().toLowerCase(); draw(); }, setflt: b => { f = b.dataset.k; $$('.seg button').forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); }, pick: b => { cur = b.dataset.i; draw(); } };
}

export async function practice(m, [id], qs) { const e = await api('practiceInfo', { id }), isT = st.me.role !== 'student';
  // --- Làm đề (Phần 6): mở từ một bộ đề thì hiện cột bộ đề + Đề trước/sau ---
  const setId = qs?.get('set') || null;
  const S = setId ? await api('examSet', { id: setId, exam_id: id }).catch(() => null) : null;
  const setCol = S ? html`<aside class="card setcol"><h2>${S.title}</h2><p class="mut sm">${t('exam.set_title', { n: S.items.length })}</p><div class="setlist">${S.items.map(x => html`<a href="#/luyen/${x.exam_id}?set=${S.id}" class="setitem ${x.exam_id === id ? 'on' : ''}"><b>${t('exam.exam_code')} ${x.code}</b><span class="grow">${x.title}</span><small>${x.state === 'done' ? tStr('exam.set_done_best', { best: num(x.best) }) : x.state === 'doing' ? tStr('exam.set_doing') : tStr('exam.set_todo')}</small></a>`)}</div></aside>` : '';
  const setNav = S?.nav ? html`<div class="row sp mt"><span>${S.nav.prev ? html`<a class="btn" href="#/luyen/${S.items[S.nav.i - 2].exam_id}?set=${S.id}">${t('exam.prev_set')}</a>` : html`<span></span>`}<span class="mut"><b>${S.nav.i}/${S.nav.total}</b></span>${S.nav.next ? html`<a class="btn" href="#/luyen/${S.items[S.nav.i].exam_id}?set=${S.id}">${t('exam.next_set')}</a>` : html`<span></span>`}</div>` : '';
  put(m, html`${head(e.title, tStr('exam.practice_sub', { n: e.count, dur: e.duration }), '', [[isT ? tStr('exam.trial') : tStr('nav.practice'), isT ? '#/de/' + id : '#/luyen-de'], ...(S ? [[S.title, '#/bo-de/' + S.id]] : []), [e.title]])}${S ? html`<div class="cols setwrap">${setCol}<div style="min-width:0">` : ''}<div class="card" style="max-width:640px"><p>${isT ? tStr('exam.trial_note') : tStr('exam.practice_note')}</p><p class="mut" id="pac">${LD.actualLine(e.counts, null)}</p><p class="mut" id="psc">${e.scale}</p><p class="mut sm" id="ppt">${LD.partsHtml(e.parts)}</p><p class="mut">${t('exam.practice_meta', { dur: e.duration })}</p>${LD.branchCards(e.branches, 0)}${e.doing ? html`<a class="btn pri" href="#/lam-bai/${e.doing}">${t('exam.resume_practice', { left: e.doingLeft ?? '?' })}</a>` : html`<button class="btn pri" data-a="go" ${e.branches.length ? 'disabled' : ''}>${isT ? tStr('exam.start_trial') : tStr('exam.start_practice')}</button>`}</div>${e.history.length ? html`<div class="card" style="max-width:640px"><h2>${t('exam.history_title')}</h2><ul class="list">${e.history.map(h => html`<li><a class="grow" href="#/ket-qua/${h.id}">${dt(h.submitted)}</a><b>${h.score === null ? tStr('exam.pending') : num(h.score)}</b></li>`)}</ul></div>` : ''}${setNav}${S ? html`</div></div>` : ''}`);
  return {
    brpick: b => { const br = b.value; put($('#pac'), LD.actualLine(e.counts, br)); if (e.branchScales) put($('#psc'), e.branchScales[br]); if (e.branchParts) put($('#ppt'), LD.partsHtml(e.branchParts[br] || e.parts)); const btn = $('[data-a=go]'); if (btn) btn.disabled = false; },
    go: async () => { const br = $('[name=br0]:checked')?.value; if (e.branches.length && !br) throw new Error(tStr('exam.pick_branch')); confirm(tStr('exam.practice_title'), tStr('exam.practice_confirm', { branch: brName(br), dur: e.duration }), tStr('daily.start_btn'), async () => { const r = await api('startPractice', { id, branch: br }); GO('#/lam-bai/' + r.id); }); }
  };
}

/* ---------- Làm bài ---------- */
const has = (q, v) => q.type === 'mc' ? Number.isInteger(v) : q.type === 'tf' ? Array.isArray(v) && v.some(x => typeof x === 'boolean') : q.type === 'essay' ? !isEmptyTemplate(v) : !!String(v ?? '').trim();
/* --- Lỗi khẩn 30/12 (khan-lamde): trang tải đề lỗi — hiện lý do cụ thể +
 *  nút Thử lại (không để màn hình trống), đồng thời tự ghi lỗi về máy chủ
 *  (mã đề, thiết bị, phiên bản web; không ghi nội dung bài làm). --- */
const takeLoadError = (m, id, e, isPreview) => {
  document.body.classList.remove('exam-lock');
  if (!isPreview) api('reportTakeError', { id, kind: 'load', message: e.message || 'Không tải được đề', ua: navigator.userAgent, app: APP_VERSION }).catch(() => { });
  put(m, empty(tStr('exam.load_failed_title'), (e.net ? tStr('common.no_network') : (e.message || tStr('app.load_failed'))) + ' Em không bị mất lượt và có thể thoát ra ngoài.', html`<div class="row" style="justify-content:center;flex-wrap:wrap"><button class="btn pri" data-a="retry">${t('common.retry')}</button>${isPreview ? '' : html`<button class="btn" data-a="reportLoad">Báo giáo viên</button>`}<a class="btn" href="#/ky-thi">Thoát</a></div>`));
  return {
    retry: () => reload(),
    reportLoad: async () => { try { await api('requestAttemptHelp', { id, reason: 'Lỗi tải đề: ' + (e.message || 'không tải được câu hỏi') }); toast('Đã gửi báo lỗi tới giáo viên.'); } catch { toast('Đã ghi nhận báo lỗi.', true); } }
  };
};
export async function take(m, [id]) {
  let A; try { A = await api('attempt', { id }); } catch (e) { return takeLoadError(m, id, e, false); }
  if (A.submitted) { location.replace('#/ket-qua/' + id); return; }
  return takeInner(m, id, A, false);
}
/* --- Lỗi khẩn 30/12: "Xem như học sinh" — mở đúng giao diện làm bài, chỉ
 *  xem trước: không tạo bài làm, không lưu đáp án, không tính giờ, không
 *  tính điểm. Mở rộng nút xem-trước dạng danh sách của motde34
 *  (previewAsStudent) sang giao diện làm bài thật. --- */
export async function takePreview(m, [setId]) {
  let A; try { A = await api('previewAttempt', { set_id: setId }); } catch (e) { return takeLoadError(m, setId, e, true); }
  return takeInner(m, 'preview-' + setId, { ...A, id: null, preview: true, deadline: Date.now() + (A.duration || 45) * 60000, now: Date.now(), saved: {}, flags: [], seen: [], mode: 'practice', monitor: 'none', cfg: {}, code: A.code }, true);
}
async function takeInner(m, id, A, PV) {
  const key = 'edumax-bai-' + id, skey = 'edumax-seen-' + id, pendSubKey = 'edumax-sub-' + id, V = A.saved, F = new Set(A.flags), Q = A.questions, skew = A.now - Date.now(), P = new Map(); let deadline = A.deadline, cur = 0, over = false, sending = false, timer, away = 0, lastT = 0, fdirty = false, sdirty = false, filter = '';
  /* --- Lỗi khẩn 30/12: tổng số câu HIỆN ĐƯỢC (không tính câu lỗi) — mọi
   *  đếm tiến độ / vị trí / nộp bài dùng QT, còn số thứ tự câu giữ theo vị
   *  trí trong đề (kể cả câu lỗi) để khớp với báo lỗi của giáo viên. --- */
  const QT = Q.filter(q => !q.broken).length;
  /* --- Quy định khóa thoát & thời gian nộp tối thiểu --- */
  const lockExit = !!A.lock_exit && !PV && QT > 0;
  let minSubmitAt = A.min_submit_at || null, allowEarly = !!A.allow_early, allowExit = !!A.allow_exit, minReachedToast = false;
  let pendingOfflineSubmit = false; try { pendingOfflineSubmit = localStorage.getItem(pendSubKey) === '1'; } catch { }
  let lastOrient = 0, baseVpH = window.visualViewport?.height || window.innerHeight;
  if (lockExit) document.body.classList.add('exam-lock');
  else document.body.classList.remove('exam-lock');
  /* --- Làm đề (Phần 2+3): từng câu một, không quay lại, gạch bỏ phương án (chỉ trên máy này), cỡ chữ, nhắc giờ --- */
  const single = A.cfg?.display === 'one', canBack = A.cfg?.allow_back !== false;
  const xkey = 'edumax-xout-' + id, X = new Set((() => { try { return JSON.parse(localStorage.getItem(xkey) || '[]'); } catch { return []; } })());
  const reminded = new Set();
  let fsStep = 0; try { fsStep = Math.max(-2, Math.min(3, +localStorage.getItem('edumax-take-fs') || 0)); } catch { }
  try { for (const c of JSON.parse(localStorage.getItem(key) || '[]')) { if (Q.some(q => q.id === c.id)) { P.set(c.id, c); V[c.id] = c.v; } } } catch { }
  /* --- Màu trạng thái câu (Phần B): câu đã xem = hợp nhất máy chủ + máy này, theo id câu nên không phụ thuộc thứ tự đảo --- */
  const valid = qid => Q.some(q => q.id === qid);
  const seenIds = new Set([...(A.seen || []).filter(valid), ...(() => { try { return JSON.parse(localStorage.getItem(skey) || '[]'); } catch { return []; } })().filter(valid)]);
  const tfDone = (q, v) => Array.isArray(v) ? v.filter(x => typeof x === 'boolean').length : 0;
  const statusOf = q => { if (q.broken) return 'broken'; const v = V[q.id]; if (has(q, v)) return q.type === 'tf' ? (tfDone(q, v) >= 4 ? 'done' : 'part') : 'done'; return seenIds.has(q.id) ? 'blank' : 'unseen'; };
  const STXT = { done: tStr('exam.st_done'), part: tStr('exam.st_part'), blank: tStr('exam.st_blank'), unseen: tStr('exam.st_unseen'), broken: tStr('exam.q_broken_short') };
  const counts = () => { const c = { done: 0, part: 0, blank: 0, unseen: 0, broken: 0, flagged: 0 }; for (const q of Q) { if (q.broken) { c.broken++; continue; } c[statusOf(q)]++; if (F.has(q.id)) c.flagged++; } return c; };
  const markSeen = (qid, paint = true) => { if (PV || !qid || seenIds.has(qid)) return; seenIds.add(qid); sdirty = true; try { localStorage.setItem(skey, JSON.stringify([...seenIds])); } catch { } if (paint) nav(); clearTimeout(timer); timer = setTimeout(flush, 500); };
  const keep = () => { try { P.size ? localStorage.setItem(key, JSON.stringify([...P.values()])) : localStorage.removeItem(key); } catch { } }, status = t => put($('#sv'), t);
  const brokenCard = (i, errMsg = '') => html`<section class="card qc${i === cur ? ' cur' : ''}" id="q${i}" data-n="${i}" aria-label="${tStr('exam.q_aria_num', { n: i + 1 })}"><div class="qh"><b>${t('exam.q_label')} ${i + 1}</b></div><p class="mut">${t('exam.q_broken')}${errMsg ? ` (${errMsg})` : ''}</p>${PV ? '' : html`<div class="row"><button type="button" class="btn min pri" data-a="retryq" data-i="${i}">Tải lại câu này</button><button type="button" class="btn min" data-a="reportq" data-i="${i}">${t('exam.q_report')}</button></div>`}</section>`;
  let part = ''; const qh = (q, i, withPart = true) => {
    /* --- Lỗi khẩn 30/12: một câu lỗi chỉ hiện ở đúng câu đó — kèm nút
     *  "Tải lại câu này" và "Báo lỗi"; bọc try/catch để 1 câu lỗi không bao
     *  giờ làm trắng cả trang thi. --- */
    if (!q || q.broken) return brokenCard(i);
    try {
      const p = LD.typePartOf(q); const ph = withPart && p !== part ? (part = p, html`<h2 class="part" data-part="${p}">${LD.TYPE_PART_LABELS[p]}</h2>`) : ''; const v = V[q.id];
      const qOpts = Array.isArray(q.options) ? q.options : [];
      return html`${ph}<section class="card qc${i === cur ? ' cur' : ''}" id="q${i}" data-n="${i}" aria-label="${tStr('exam.q_aria_num', { n: i + 1 })}"><div class="qh"><b>${t('exam.q_label')} ${i + 1}</b>${q.type === 'essay' && q.pts != null ? html`<span class="mut sm">· ${t('exam.q_pts', { pts: num(q.pts) })}</span>` : ''}<button class="btn min right" data-a="flag" data-i="${i}" aria-pressed="${F.has(q.id)}" ${PV ? 'disabled' : ''}>${ic('flag')}<span>${F.has(q.id) ? tStr('exam.unflag') : tStr('exam.flag')}</span></button></div>${rich(q.text)}${qimg(q.image)}${q.type === 'mc' ? html`<div role="radiogroup" aria-label="${tStr('exam.q_opts_aria', { n: i + 1 })}">${qOpts.map((o, j) => html`<div class="anrow"><button class="an ${v === o.i ? 'sel' : ''} ${X.has(q.id + ':' + o.i) ? 'xout' : ''}" role="radio" aria-checked="${v === o.i}" data-a="mc" data-i="${i}" data-v="${o.i}" ${PV ? 'disabled' : ''}><span class="L">${AL[j]}</span>${rich(o.t)}</button><button type="button" class="ic xout-btn" data-a="xout" data-i="${i}" data-j="${o.i}" aria-pressed="${X.has(q.id + ':' + o.i)}" aria-label="${tStr('exam.q_xout_aria', { letter: AL[j] })}" title="${tStr('exam.q_xout_aria', { letter: AL[j] })}" ${PV ? 'disabled' : ''}>✕</button></div>`)}</div><button class="btn min mt" data-a="clear" data-i="${i}" ${Number.isInteger(v) && !PV ? '' : 'disabled'}>${t('exam.q_clear')}</button>` : q.type === 'tf' ? qOpts.map((o, j) => html`<div class="an tfrow"><b>${'abcd'[j]})</b><div class="tf-txt">${rich(o.t)}</div><span class="tfb" role="group" aria-label="${tStr('exam.q_stmt_aria', { letter: 'abcd'[j] })}">${[[true, tStr('exam.correct')], [false, tStr('exam.wrong')]].map(([x, t]) => html`<button data-a="tf" data-i="${i}" data-j="${o.i}" data-v="${x}" aria-pressed="${v?.[o.i] === x}" ${PV ? 'disabled' : ''}>${t}</button>`)}</span></div>`) : q.type === 'short' ? html`<label class="f mt" style="max-width:340px"><span>${t('exam.q_short_input')}</span><input data-input="txt" data-i="${i}" value="${v}" autocomplete="off" ${PV ? 'disabled' : ''}></label>` : html`<div class="essaybox" data-i="${i}" data-qid="${q.id}"><label class="f mt"><span>${t('exam.q_essay_input')}</span><textarea rows="10" aria-label="${tStr('exam.q_essay_aria', { n: i + 1 })}" ${PV ? 'disabled' : ''}>${v}</textarea></label><div class="essay-ui"></div></div>`}${A.mode === 'practice' && !PV && q.type !== 'essay' ? html`<div class="row mt"><button class="btn min" data-a="check" data-i="${i}">${t('exam.q_check')}</button></div><div id="ck${i}"></div>` : ''}</section>`;
    } catch (err) {
      if (!PV) api('reportTakeError', { id, kind: 'render', qpos: i + 1, message: err?.message || 'Lỗi hiển thị câu hỏi', ua: navigator.userAgent, app: APP_VERSION }).catch(() => { });
      return brokenCard(i, 'lỗi hiển thị');
    }
  };
  put(m, html`<div class="take mob-one${single ? ' one' : ''}" style="font-size:${16 + fsStep * 2}px"><header class="tb"><img src="/logo.png" width="38" height="38" alt=""><div class="grow"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${A.title}</b><small class="mut" id="sv" role="status">${A.sub}</small></div><span class="prog-txt" id="cntTop">0/${QT}</span><span class="clock" id="ck" role="timer"></span><button class="btn" data-a="fs" data-d="-1" aria-label="${tStr('exam.fs_down')}">A−</button><button class="btn" data-a="fs" data-d="1" aria-label="${tStr('exam.fs_up')}">A+</button><button class="btn" data-a="fscr">${t('exam.fullscreen')}</button>${PV ? '' : html`<button class="btn" data-a="help">Cần giúp đỡ</button>`}<button class="btn mob" data-a="nav">${t('exam.nav_q')}</button>${PV ? html`<button class="btn pri" data-a="submit">${t('exam.preview_close')}</button>` : html`<button class="btn pri" id="subBtn" data-a="submit" ${QT ? '' : 'disabled'}>${t('exam.submit')}</button>`}</header><div id="offlineSubBanner" class="note bad" ${pendingOfflineSubmit ? '' : 'hidden'} style="margin:10px 14px 0"><b>Mất mạng — Chưa nộp xong, đừng đóng trang.</b> Bài làm đã lưu trên máy, hệ thống sẽ tự gửi ngay khi có mạng trở lại.</div><div id="examCover" class="exam-cover" hidden><div class="card" style="max-width:440px;text-align:center"><h2>Em chưa nộp bài</h2><p class="mut">Hệ thống tạm che đề khi em rời khỏi màn hình làm bài. Đồng hồ vẫn chạy và câu trả lời của em vẫn được lưu.</p><button class="btn pri" data-a="resumeExam" style="width:100%">Bấm để quay lại làm tiếp</button></div></div><h1 class="skip">${A.title}</h1>${PV ? html`<p class="note warn">${t('exam.preview_banner')}</p>` : ''}${QT === 0 ? html`<div class="note warn"><p>${t('exam.no_questions')} Em không bị mất lượt và có thể thoát.</p><div class="row mt"><button class="btn pri" data-a="retryq">${t('common.retry')}</button><button class="btn" data-a="help">Báo giáo viên</button><a class="btn" href="#/ky-thi">Thoát</a></div></div>` : ''}<div class="cols"><div>${Q.map(qh)}<div class="qnav"><button class="btn" data-a="prev" ${canBack ? '' : 'disabled'}>${t('exam.prev_q')}</button><span id="qpos" class="mut">${t('exam.q_pos', { n: 1, total: Q.length })}</span><button class="btn pri" data-a="nextq">${t('exam.next_q')}</button></div></div><aside class="card stick"><div class="row sp mob mb"><b>${t('exam.nav_q')}</b><button type="button" class="ic" data-a="nav" aria-label="${t('common.close')}">${ic('x')}</button></div><div id="nv"></div><p class="mut sm mt">${t('exam.keys_hint')}</p></aside></div></div>`);
  /* --- Màu trạng thái câu (Phần B): bảng số câu 5 trạng thái + chú thích lọc + thanh tiến độ nhiều màu --- */
  const numBtn = (q, i) => { const s = statusOf(q), fl = F.has(q.id), show = !filter || s === filter || (filter === 'flagged' && fl); return html`<button data-a="jump" data-i="${i}" class="st-${s} ${fl ? 'fl' : ''} ${i === cur ? 'cur' : ''} ${show ? '' : 'dim'}" aria-label="${tStr('exam.q_status_aria', { n: i + 1, st: STXT[s], flagged: fl ? tStr('exam.aria_flagged') : '' })}" ${!canBack && i < cur ? 'disabled' : ''}>${i + 1}${s === 'part' ? html`<small>${tfDone(q, V[q.id])}/4</small>` : ''}</button>`; };
  /* --- Chia đề thành 4 phần theo loại câu (Chloe 21:51): bảng số câu nhóm
   * theo 4 phần, số câu chạy liên tục qua các phần, 5 trạng thái giữ nguyên. --- */
  const nav = () => { const c = counts(), ct = $('#cntTop'); if (ct) ct.textContent = `${c.done}/${QT}`; put($('#nv'), html`<div class="row sp mb"><b>${t('exam.progress_done', { done: c.done, total: QT })}</b><span class="mut">${QT ? Math.round(c.done / QT * 100) : 0}%</span></div><div class="prog-seg mb" role="img" aria-label="${tStr('exam.progress_aria', { done: c.done, part: c.part, blank: c.blank, unseen: c.unseen })}">${[['done', c.done], ['part', c.part], ['blank', c.blank], ['unseen', c.unseen]].filter(([, n]) => n).map(([k, n]) => html`<i class="sg-${k}" style="flex:${n}"></i>`)}</div>${c.broken ? html`<p class="mut sm">${t('exam.q_broken_count', { count: c.broken })}</p>` : ''}${LD.typePartGroups(Q.filter(q => !q.broken)).map(g => { const ap = A.parts?.find(p => p.part === g.part); return html`<h3 class="pg">${g.label} <span class="mut">· ${t('exam.nav_part_count', { n: g.qs.length })}${ap ? tHtml('exam.nav_part_pts', { pts: num(ap.pts) }) : ''}</span></h3><div class="nums">${g.qs.map(q => numBtn(q, Q.indexOf(q)))}</div>`; })}${c.broken ? html`<h3 class="pg">${t('exam.q_broken_count', { count: c.broken })}</h3><div class="nums">${Q.map((q, i) => q.broken ? numBtn(q, i) : '')}</div>` : ''}<div class="lg" role="group" aria-label="${tStr('exam.lg_aria')}">${[['done', tStr('exam.lg_done'), c.done], ['part', tStr('exam.lg_part'), c.part], ['blank', tStr('exam.lg_blank'), c.blank], ['unseen', tStr('exam.lg_unseen'), c.unseen], ['flagged', tStr('exam.lg_flagged'), c.flagged]].map(([k, t, n]) => html`<button type="button" class="lg-chip ${filter === k ? 'on' : ''}" data-a="lg" data-k="${k}" aria-pressed="${filter === k}"><i class="sw st-${k}"></i>${t} ${n}</button>`)}</div><button class="btn min mt" data-a="next">${t('exam.next_unanswered')}</button>`); };
  const done = () => { over = true; pendingOfflineSubmit = false; document.body.classList.remove('exam-lock'); try { localStorage.removeItem(key); localStorage.removeItem(skey); localStorage.removeItem(xkey); localStorage.removeItem(pendSubKey); } catch { } if (io) io.disconnect(); seenTimers.forEach(clearTimeout); if (document.fullscreenElement) document.exitFullscreen().catch(() => { }); if (location.hash === '#/lam-bai/' + id) location.replace('#/ket-qua/' + id); };
  const flush = async (forceSync = false) => { if (PV || sending || over || (!forceSync && !P.size && !fdirty && !sdirty)) return; sending = true; const b = [...P.values()]; fdirty = false; const sv = sdirty ? [...seenIds] : null; sdirty = false; if (b.length) status(tStr('exam.saving')); try { const r = await api('saveAttempt', { id, changes: b, flags: [...F], ...(sv ? { seen: sv } : {}) }); if (r.submitted) return done(); deadline = r.deadline; if (r.min_submit_at !== undefined) minSubmitAt = r.min_submit_at; if (r.allow_early !== undefined) allowEarly = !!r.allow_early; if (r.allow_exit !== undefined) { allowExit = !!r.allow_exit; if (allowExit) document.body.classList.remove('exam-lock'); } for (const c of b) if (P.get(c.id)?.t === c.t) P.delete(c.id); keep(); if (!P.size && b.length) status(`${tStr('exam.take_saved')} ${fmtTime(Date.now())}`); } catch (e) { if (b.length) fdirty = true; if (sv) sdirty = true; if (b.length) status(e.net ? tStr('exam.offline_keep') : e.message); } finally { sending = false; } };
  const set = (q, v, wait = 0) => { if (over || PV || q.broken) return; V[q.id] = v; lastT = Math.max(lastT + 1, Date.now() + skew); P.set(q.id, { id: q.id, v, t: lastT }); keep(); status(tStr('exam.unsaved_take')); clearTimeout(timer); timer = setTimeout(flush, wait); nav(); };
  const focusQ = (i, s) => { if (!canBack && i < cur) return; cur = Math.max(0, Math.min(Q.length - 1, i)); $$('.take .qc').forEach(el => el.classList.toggle('cur', +el.dataset.n === cur)); $$('.take .part').forEach(h => h.classList.toggle('on', !Q[cur].broken && h.dataset.part === LD.typePartOf(Q[cur]))); const qp = $('#qpos'); if (qp) qp.textContent = tStr('exam.q_pos', { n: cur + 1, total: Q.length }); const pv = $('[data-a=prev]'); if (pv) pv.disabled = !canBack || cur === 0; markSeen(Q[cur].id, false); nav(); if (s) $('#q' + cur).scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const choose = (i, v) => { const q = Q[i]; X.delete(q.id + ':' + v); const xb = $(`#q${i} .an[data-v="${v}"]`); if (xb) xb.classList.remove('xout'); set(q, v); paintMc(i, v); const cb = $(`#q${i} [data-a=clear]`); if (cb) cb.disabled = false; };
  const submit = async (auto, dlg) => {
    if (over || PV) return; if (!auto && QT === 0) throw new Error(tStr('exam.no_questions_submit')); clearTimeout(timer);
    /* R-023: nộp bài phải chờ ảnh bài viết tay tải xong rồi mới nộp — trước
     * đây chỉ flush đáp án chữ rồi nộp ngay nên ảnh đang tải bị mất khỏi
     * bài nộp (bài nộp không có marker /file/). Nộp tay chờ tối đa 120 giây;
     * hết giờ chỉ chờ thêm tối đa 10 giây (đã có +2 phút grace trước đó)
     * rồi nộp theo bài đã lưu. Ảnh lỗi/chờ mạng không tự xong: hết thời
     * gian chờ mà vẫn còn ảnh thì báo rõ số ảnh, KHÔNG nộp thiếu — hộp
     * nộp bài vẫn mở để bấm thử lại trên ảnh rồi nộp lại. */
    const note = m => { if (dlg) { let p = dlg.querySelector('[data-submit-wait]'); if (!p) { p = document.createElement('p'); p.className = 'mut'; p.dataset.submitWait = ''; dlg.querySelector('.bd')?.appendChild(p); } p.textContent = m; } };
    const n0 = pendingPhotos();
    if (n0 > 0) {
      const w = tStr('essay.submit_waiting_photos', { n: n0 });
      if (!auto) { status(w); note(w); }
      await Promise.all([...EB.values()].map(b => b.waitUploads(auto ? 10000 : 120000)));
      if (!auto && pendingPhotos() > 0) throw new Error(tStr('essay.submit_photos_pending', { n: pendingPhotos() }));
    }
    for (let i = 0; i < 3 && (P.size || sending); i++) { await flush(); if (sending) await new Promise(r => setTimeout(r, 300)); } if (over) return; if (P.size && !auto) { pendingOfflineSubmit = true; try { localStorage.setItem(pendSubKey, '1'); } catch { } const ob = $('#offlineSubBanner'); if (ob) ob.hidden = false; throw new Error('Mất mạng — Chưa nộp xong, đừng đóng trang. Hệ thống sẽ tự nộp khi có mạng.'); }
    try { await api('submitAttempt', { id, auto }); done(); }
    catch (e) {
      if (e.net) { pendingOfflineSubmit = true; try { localStorage.setItem(pendSubKey, '1'); } catch { } const ob = $('#offlineSubBanner'); if (ob) ob.hidden = false; if (!auto) throw new Error('Mất mạng — Chưa nộp xong, đừng đóng trang. Hệ thống sẽ tự nộp khi có mạng.'); return; }
      throw e;
    }
  };
  const paintMc = (i, v) => $$(`#q${i} .an`).forEach(b => { const on = +b.dataset.v === v; b.classList.toggle('sel', on); b.setAttribute('aria-checked', on); });
  const flag = i => { const q = Q[i]; F.has(q.id) ? F.delete(q.id) : F.add(q.id); const b = $(`#q${i} [data-a=flag]`); b.setAttribute('aria-pressed', F.has(q.id)); $('span', b).textContent = F.has(q.id) ? tStr('exam.unflag') : tStr('exam.flag'); fdirty = true; nav(); clearTimeout(timer); timer = setTimeout(flush, 500); };
  const updateSubBtn = (l) => {
    const sb = $('#subBtn'); if (!sb || PV || QT === 0) return;
    const nowSrv = Date.now() + skew;
    if (minSubmitAt && !allowEarly && l > 0 && nowSrv < minSubmitAt) {
      const msLeft = Math.ceil((minSubmitAt - nowSrv) / 1000);
      sb.disabled = true; sb.classList.add('locked');
      sb.textContent = `Nộp được sau ${String(Math.floor(msLeft / 60)).padStart(2, '0')}:${String(msLeft % 60).padStart(2, '0')}`;
    } else {
      sb.disabled = false; sb.classList.remove('locked');
      sb.textContent = tStr('exam.submit');
      if (minSubmitAt && !minReachedToast && !allowEarly && l > 0) { minReachedToast = true; toast('Đã đến thời gian tối thiểu — em có thể nộp bài khi làm xong.'); }
    }
  };
  const tick = () => { const l = deadline - Date.now() - skew, s = Math.max(0, Math.ceil(l / 1000)), c = $('#ck'); if (!c) return; c.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; c.classList.toggle('low', s <= 300); updateSubBtn(l); const rm = Math.ceil(l / 60000); for (const mm of (A.cfg?.remind_mins || [10, 5, 1])) if (rm === mm && !reminded.has(mm)) { reminded.add(mm); toast(`${tHtml('exam.remind', { m: mm })}`); } if (l <= 0 && !over && !tick.b) {
    /* Công thức (phần 3): hết giờ mà ảnh bài viết tay đang tải thì cho thêm
     * 2 phút CHỈ để tải nốt ảnh đã chọn trước khi hết giờ. */
    const g = graceDecision({ now: Date.now() + skew, deadline, pending: pendingPhotos(), graceUntil });
    if (g.action === 'grace') { graceUntil = Date.now() + skew + 120000; toast(tStr('exam.grace_msg')); EB.forEach(b => b.setLocked(true)); if (!graceCalled) { graceCalled = true; api('photoGrace', { id }).then(r => { deadline = r.deadline; }).catch(() => { graceUntil = Date.now() + skew; }); } }
    else if (g.action === 'wait') { const s2 = Math.max(0, Math.ceil(g.graceLeft / 1000)); c.textContent = '+' + String(Math.floor(s2 / 60)).padStart(2, '0') + ':' + String(s2 % 60).padStart(2, '0'); status(tStr('exam.grace_wait', { n: pendingPhotos(), time: `${Math.floor(s2 / 60)}:${String(s2 % 60).padStart(2, '0')}` })); }
    else { tick.b = 1; toast(tStr('exam.time_up_submit')); submit(true).catch(() => { tick.b = 0; status(tStr('exam.time_up_saved')); }); }
  } if (s % 5 === 0) { if (P.size || fdirty || sdirty) flush(); else if (s % 10 === 0 && (lockExit || (minSubmitAt && !allowEarly))) flush(true); } if (pendingOfflineSubmit && navigator.onLine && s % 10 === 0) submit(false).catch(() => { }); };
  const showCover = on => { if (!lockExit || over || allowExit) return; const cv = $('#examCover'), tk = $('.take'); if (cv) cv.hidden = !on; if (tk) tk.classList.toggle('blurred', !!on); };
  const isMobileKbOrOrient = () => { if (Date.now() - lastOrient < 1500) return true; const vh = window.visualViewport?.height || window.innerHeight; if (Math.abs(vh - baseVpH) > 120) return true; return false; };
  const onOrient = () => { lastOrient = Date.now(); baseVpH = window.visualViewport?.height || window.innerHeight; };
  const log = (type, d = 0) => { if (!over && (A.monitor !== 'none' || lockExit)) api('logEvent', { id, type, dur: d }).then(r => { if (r?.submitted) done(); }).catch(() => { }); };
  const out = () => { if (over || allowExit || isMobileKbOrOrient()) return; if (!away) away = Date.now(); if (lockExit) showCover(true); };
  const inn = () => { if (away && document.visibilityState === 'visible') { const d = Date.now() - away; away = 0; if (d >= 3000) { log('leave', d); if (A.monitor !== 'none' || lockExit) toast(tStr('exam.leave_logged')); } else if (lockExit && document.fullscreenElement) showCover(false); } };
  const vis = () => document.hidden ? out() : inn();
  const fs = () => { if (!document.fullscreenElement && !over && !allowExit) { log('fullscreen'); if (lockExit) showCover(true); else fsAsk(); } };
  const fsAsk = () => { if (A.monitor === 'full' && !lockExit && !document.fullscreenElement && document.fullscreenEnabled && !$('dialog')) modal({ title: tStr('exam.fs_title'), cancel: tStr('exam.fs_later'), okText: tStr('exam.fs_go'), body: html`<p>${t('exam.fs_body')}</p>`, ok: () => full(true) }); };
  const onOnline = () => { flush(); if (pendingOfflineSubmit && !over) submit(false).catch(() => { }); };
  const keys = e => { if (e.ctrlKey || e.metaKey || e.altKey || $('dialog') || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return; const k = e.key.toLowerCase(), q = Q[cur], oi = /^[abcd]$/.test(k) ? k.charCodeAt(0) - 97 : /^[1-8]$/.test(k) ? +k - 1 : -1; if (oi >= 0 && q.type === 'mc' && q.options[oi]) choose(cur, q.options[oi].i); else if (k === 'arrowright' || k === 'arrowdown') { e.preventDefault(); focusQ(cur + 1, 1); } else if (k === 'arrowleft' || k === 'arrowup') { e.preventDefault(); focusQ(cur - 1, 1); } else if (k === 'j') focusQ(cur + 1, 1); else if (k === 'k') focusQ(cur - 1, 1); else if (k === 'f' || k === 'm') flag(cur); };
  const seen = e => { const s = e.target.closest?.('.qc'); if (s && +s.dataset.n !== cur) focusQ(+s.dataset.n); };
// Ghi 'leave' ngay khi trang bị unload (chuyển tab, đóng tab, hoặc điều hướng
// sang trang khác như /code/ trong cùng tab). inn() chỉ log khi quay lại,
// nên không có hàm này thì rời trang cùng tab sẽ mất dấu hoàn toàn.
const hide = () => {
  if (over || A.monitor === 'none') return;
  const d = away ? Date.now() - away : 0;
  away = 0;
  // fetch thường có thể bị hủy khi unload; dùng keepalive để yêu cầu kịp gửi đi.
  // KHÔNG dùng navigator.sendBeacon: beacon không đặt được header 'X-EduMax'
  // nên máy chủ trả 403 (xem api() trong core.js, dòng 10-12).
  fetch('/api/logEvent', { method: 'POST', headers: { 'X-EduMax': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ id, type: 'leave', dur: d }), keepalive: true }).catch(() => { });
};
  /* --- Màu trạng thái câu (Phần B): cuộn tới nửa câu và giữ 2 giây thì tính là đã xem --- */
  const seenTimers = new Map();
  const io = ('IntersectionObserver' in window) ? new IntersectionObserver(es => { for (const e of es) { const qid = Q[+e.target.dataset.n]?.id; if (!qid) continue; if (e.intersectionRatio >= 0.5) { if (!seenIds.has(qid) && !seenTimers.has(qid)) seenTimers.set(qid, setTimeout(() => { seenTimers.delete(qid); markSeen(qid); }, 2000)); } else { const t = seenTimers.get(qid); if (t) { clearTimeout(t); seenTimers.delete(qid); } } } }, { threshold: 0.5 }) : null;
  if (io) Q.forEach((q, i) => { const el = $('#q' + i); if (el) io.observe(el); });
  /* --- Làm đề (Phần 3): đánh số dòng cho đoạn mã; bấm hình/bảng để phóng to --- */
  $$('.take pre').forEach(pre => { const lines = pre.textContent.replace(/\n$/, '').split('\n'); pre.innerHTML = lines.map((l, i) => `<span class="cl"><i>${i + 1}</i><span>${esc(l) || ' '}</span></span>`).join(''); });
  const zoom = e => { const im = e.target.closest?.('.take img.qimg'); if (im) { modal({ title: tStr('exam.img_title'), body: html`<img src="${im.src}" alt="${t('exam.img_title')}" style="max-width:100%">`, cancel: tStr('common.close'), foot: false }); return; } const tb = e.target.closest?.('.take table'); if (tb) modal({ title: tStr('exam.table_title'), wide: true, body: html`<div class="tw">${raw(tb.outerHTML)}</div>`, cancel: tStr('common.close'), foot: false }); };
  m.addEventListener('click', zoom);
  /* --- Công thức (phần 3): ô làm bài tự luận — bàn phím theo môn của đề,
   * xem trước công thức, chụp bài viết tay, vẽ hình; tự lưu qua set() như ô cũ.
   * Xem trước (PV): không gắn ô tự luận — câu tự luận chỉ hiện dạng đọc. --- */
  const EB = new Map(); let graceUntil = 0, graceCalled = false;
  if (!PV) $$('.essaybox', m).forEach(el => { const q = Q[+el.dataset.i]; EB.set(q.id, mountEssayBox(el, { subject: A.subject || null, questionText: q.text, mode: 'inline', uploadFn: upload, renderFn: rich, t: tStr, toast, onText: txt => set(q, txt, 900), deadline: () => deadline })); });
  const pendingPhotos = () => [...EB.values()].reduce((a, b) => a + b.pendingCount(), 0);
  /* --- Lỗi khẩn 30/12: chỉ bắt đầu tính giờ khi câu hỏi đã hiện — đồng hồ
   *  chỉ chạy sau khi trang làm bài đã vẽ xong (take() đã tải được đề).
   *  Xem trước: đồng hồ chỉ hiện thời lượng, không đếm ngược. --- */
  let iv = null;
  if (PV) { const ck = $('#ck'); if (ck) ck.textContent = `${String(A.duration || 0).padStart(2, '0')}:00`; }
  else { iv = setInterval(tick, 1000); tick(); }
  focusQ(0); if (P.size && !PV) flush();
  addEventListener('keydown', keys); addEventListener('blur', out); addEventListener('focus', inn); addEventListener('pagehide', hide); addEventListener('online', onOnline); addEventListener('orientationchange', onOrient); document.addEventListener('visibilitychange', vis); m.addEventListener('focusin', seen); m.addEventListener('pointerdown', seen); if (A.monitor === 'full' || lockExit) { document.addEventListener('fullscreenchange', fs); if (A.monitor === 'full' && !lockExit) fsAsk(); } onLeave(() => { if (over || allowExit) return false; if (lockExit) return 'Em chưa nộp bài. Hãy bấm Nộp bài trước khi rời khỏi trang thi.'; return P.size > 0; });
  return {
    stop: () => { over = true; document.body.classList.remove('exam-lock'); if (iv) clearInterval(iv); clearTimeout(timer); EB.forEach(b => b.destroy()); if (io) io.disconnect(); seenTimers.forEach(clearTimeout); removeEventListener('keydown', keys); removeEventListener('blur', out); removeEventListener('focus', inn); removeEventListener('pagehide', hide); removeEventListener('online', onOnline); removeEventListener('orientationchange', onOrient); document.removeEventListener('visibilitychange', vis); document.removeEventListener('fullscreenchange', fs); m.removeEventListener('click', zoom); m.removeEventListener('focusin', seen); m.removeEventListener('pointerdown', seen); },
    resumeExam: () => { showCover(false); if (document.fullscreenEnabled && !document.fullscreenElement) full(true); },
    help: () => {
      modal({ title: 'Cần giáo viên giúp đỡ', okText: 'Gửi yêu cầu', body: html`<p class="mut">Thông báo sẽ gửi ngay cho giáo viên đang theo dõi phòng thi. Đồng hồ vẫn tiếp tục chạy.</p><fieldset style="border:0;padding:0;margin:8px 0"><label class="opt"><input type="radio" name="reason" value="Ốm / mệt" checked><span>Ốm / mệt</span></label><label class="opt"><input type="radio" name="reason" value="Lỗi máy / thiết bị"><span>Lỗi máy / thiết bị</span></label><label class="opt"><input type="radio" name="reason" value="Mất mạng"><span>Mất mạng</span></label><label class="opt"><input type="radio" name="reason" value="Lý do khác"><span>Lý do khác</span></label></fieldset><label class="f"><span>Ghi chú thêm (không bắt buộc)</span><input name="note" maxlength="120" placeholder="Mô tả ngắn gọn…"></label>`, ok: async d => { const msg = d.note ? `${d.reason}: ${d.note}` : d.reason; await api('requestAttemptHelp', { id, reason: msg }); toast('Đã gửi yêu cầu giúp đỡ tới giáo viên.'); } });
    },
    mc: b => choose(+b.dataset.i, +b.dataset.v), tf: b => { const q = Q[+b.dataset.i], v = [0, 1, 2, 3].map(i => V[q.id]?.[i] ?? null); v[+b.dataset.j] = b.dataset.v === 'true'; set(q, v); $$('button', b.parentNode).forEach(x => x.setAttribute('aria-pressed', x === b)); }, txt: b => set(Q[+b.dataset.i], b.value, 900), flag: b => flag(+b.dataset.i), jump: b => { $('.take').classList.remove('nav'); focusQ(+b.dataset.i, 1); }, nav: () => $('.take').classList.toggle('nav'),
    /* --- Màu trạng thái câu (Phần B): bỏ chọn MC, lọc theo trạng thái, câu chưa làm tiếp theo, hộp nộp bài nhóm theo trạng thái --- */
    clear: b => { const i = +b.dataset.i, q = Q[i]; set(q, null); paintMc(i, null); b.disabled = true; },
    xout: b => { const i = +b.dataset.i, j = +b.dataset.j, q = Q[i], k2 = q.id + ':' + j, btn = $(`#q${i} .an[data-v="${j}"]`); if (X.has(k2)) { X.delete(k2); btn?.classList.remove('xout'); b.setAttribute('aria-pressed', 'false'); } else { X.add(k2); btn?.classList.add('xout'); b.setAttribute('aria-pressed', 'true'); } try { localStorage.setItem(xkey, JSON.stringify([...X])); } catch { } },
    check: async b => { const i = +b.dataset.i, q = Q[i], box = $('#ck' + i); if (!box) return; b.disabled = true; try { const r = await api('checkAnswer', { id, qid: q.id }); put(box, r.pending ? html`<div class="ex"><b>${t('exam.check_pending')}</b> — ${r.note || tStr('exam.check_teacher')}</div>` : html`<div class="ex"><p>${tag(r.correct ? tStr('exam.correct') : r.partial ? tStr('exam.partial') : tStr('exam.incorrect'), r.correct ? 'ok' : r.partial ? 'warn' : 'bad')} <b>${t('exam.check_score', { pts: num(r.pts), max: num(r.max) })}</b></p>${r.explain ? rich(r.explain) : ''}</div>`); } catch (e) { toast(e.message, true); } finally { b.disabled = false; } },
    prev: () => focusQ(cur - 1, 1), nextq: () => focusQ(cur + 1, 1), fscr: () => full(true),
    fs: b => { fsStep = Math.max(-2, Math.min(3, fsStep + (+b.dataset.d || 0))); try { localStorage.setItem('edumax-take-fs', String(fsStep)); } catch { } const t = $('.take'); if (t) t.style.fontSize = (16 + fsStep * 2) + 'px'; },
    lg: b => { filter = filter === b.dataset.k ? '' : b.dataset.k; nav(); },
    next: () => { for (let k = 1; k <= Q.length; k++) { const i = (cur + k) % Q.length; if (statusOf(Q[i]) !== 'done') { $('.take').classList.remove('nav'); focusQ(i, 1); return; } } toast(tStr('exam.all_done')); },
    submit: () => { if (PV) { GO('#/vao-thi/' + A.code); return; } if (QT === 0) { toast(tStr('exam.no_questions_submit'), true); return; } const nowSrv = Date.now() + skew, l = deadline - nowSrv; if (minSubmitAt && !allowEarly && l > 0 && nowSrv < minSubmitAt) { const msLeft = Math.ceil((minSubmitAt - nowSrv) / 1000); toast(`Chưa đến thời gian được phép nộp bài (còn ${String(Math.floor(msLeft / 60)).padStart(2, '0')}:${String(msLeft % 60).padStart(2, '0')}).`, true); return; } const sRem = Math.max(0, Math.ceil(l / 1000)), remTxt = `${String(Math.floor(sRem / 60)).padStart(2, '0')}:${String(sRem % 60).padStart(2, '0')}`; const c = counts(), by = s => Q.map((q, i) => [q, i]).filter(([q]) => statusOf(q) === s), fl = Q.map((q, i) => [q, i]).filter(([q]) => F.has(q.id)), grp = (t, l) => l.length ? html`<p><b>${t} (${l.length}):</b> ${l.map(([, i]) => html`<button type="button" class="qjump" data-i="${i}">${i + 1}</button> `)}</p>` : ''; const np = pendingPhotos(); const d = modal({ title: tStr('exam.submit_title'), cancel: tStr('exam.keep_going'), okText: tStr('exam.submit'), body: html`<p>${t('exam.submit_answered')} <b>${c.done}/${QT}</b> ${t('exam.submit_q_suffix')} · Thời gian còn lại: <b>${remTxt}</b></p>${c.broken ? html`<p class="mut">${t('exam.q_broken_count', { count: c.broken })}</p>` : ''}${grp(tStr('exam.lg_unseen'), by('unseen'))}${grp(tStr('exam.lg_blank'), by('blank'))}${grp(tStr('exam.lg_part'), by('part'))}${grp(tStr('exam.lg_flagged'), fl)}${np ? html`<p class="warn">${t('essay.submit_photos_wait', { n: np })}</p>` : ''}<p class="mut">${t('exam.submit_warn')}</p>`, ok: (f, d2) => submit(false, d2) }); d.addEventListener('click', e => { const b = e.target.closest('.qjump'); if (b) { d.close(); $('.take').classList.remove('nav'); focusQ(+b.dataset.i, 1); } }); },
    /* --- Lỗi khẩn 30/12: tải lại đúng 1 câu lỗi tại chỗ (giữ nguyên các câu đã làm) --- */
    retryq: async b => {
      if (b?.dataset?.i === undefined) { reload(); return; }
      const i = +b.dataset.i;
      if (!Number.isInteger(i) || i < 0 || i >= Q.length) { reload(); return; }
      b.disabled = true;
      try {
        const r = await api('reloadAttemptQuestion', { id, qid: Q[i]?.id, pos: i });
        if (r.submitted) { done(); return; }
        if (r.ok && r.question && !r.question.broken) {
          Q[i] = r.question;
          const oldEl = $('#q' + i);
          if (oldEl) {
            const tmp = document.createElement('div');
            put(tmp, qh(Q[i], i, false));
            const nextEl = tmp.firstElementChild;
            if (nextEl) {
              oldEl.replaceWith(nextEl);
              if (!PV && Q[i].type === 'essay') {
                const eb = nextEl.querySelector('.essaybox');
                if (eb) EB.set(Q[i].id, mountEssayBox(eb, { subject: A.subject || null, questionText: Q[i].text, mode: 'inline', uploadFn: upload, renderFn: rich, t: tStr, toast, onText: txt => set(Q[i], txt, 900), deadline: () => deadline }));
              }
            }
          }
          nav();
          toast(`Đã tải lại Câu ${i + 1}.`);
        } else {
          toast(`Câu ${i + 1} vẫn đang lỗi dữ liệu — em bấm "Báo lỗi" và làm tiếp các câu khác nhé.`, true);
        }
      } catch (e) {
        toast(e.net ? 'Đang mất mạng — thử bấm "Tải lại câu này" khi có mạng.' : (e.message || 'Không tải lại được câu này.'), true);
      } finally { b.disabled = false; }
    },
    reportq: async b => { const i = +b.dataset.i; try { await api('reportTakeError', { id, kind: 'question', qpos: i + 1, message: 'Câu ' + (i + 1) + ' không hiện được', ua: navigator.userAgent, app: APP_VERSION }); toast(tStr('exam.q_reported')); } catch { toast(tStr('exam.q_report_failed'), true); } }
  };
}

/* ---------- Kết quả ---------- */
/* --- Chuỗi học tập (phần 3): gọi streakCelebrate sau khi học sinh xem điểm.
   Máy chủ chỉ trả celebrate:true một lần mỗi ngày nên mở lại trang, đổi máy
   hay mở hai tab cũng không ăn mừng lại. Lỗi thì bỏ qua, không chặn xem điểm. --- */
const maybeCelebrate = async () => {
  if (document.hidden) return;
  try {
    const c = await api('streakCelebrate');
    if (c.celebrate) showCelebration(c, { sound: !!st.me?.prefs?.streakSound, onSound: on => { api('setPrefs', { ...st.me.prefs, streakSound: on }).catch(() => {}); st.me.prefs.streakSound = on; } });
  } catch { /* không chặn xem điểm */ }
};
/* --- Chờ chấm C: nhãn lý do kết thúc phiên làm bài (khóa chữ đầy đủ). --- */
const SESS_END = { submit: 'exam.session_end_submit', user: 'exam.session_end_user', timeout: 'exam.session_end_timeout', closed: 'exam.session_end_closed', reopen: 'exam.session_end_reopen', superseded: 'exam.session_end_superseded', unknown: 'exam.session_end_unknown' }; /* 'user' = học sinh bấm nộp (submitAttempt truyền reason 'user') */
export async function result(m, [id], qs) {
  const r = await api('result', { id }); if (r.open) { location.replace('#/lam-bai/' + id); return; } let f = 'all'; const S = !r.boss, back = r.boss ? ['Kỳ thi', '#/ky-thi/' + r.contest_id] : r.kind === 'trial' ? ['Đề', '#/de/' + r.exam_id] : ['Kết quả', '#/ket-qua'];
  const ok = q => q.type === 'essay' ? null : q.pct === 100, qh = (q, i) => { if (q.broken) return html`<div class="card" id="rq${i}"><div class="qh"><b>${t('exam.q_label')} ${i + 1}</b></div><p class="mut">${t('exam.q_broken')}</p></div>`; const g = q.given, k = q.key.answer; return html`<div class="card" id="rq${i}"><div class="qh"><b>${t('exam.q_label')} ${i + 1}</b>${q.type === 'essay' ? tag(q.pts === null ? 'Chờ chấm' : `${num(q.pts)}/${num(q.max)} điểm`, q.pts === null ? 'warn' : 'p') : tag(q.pct === 100 ? 'Đúng' : g === null ? 'Bỏ trống' : q.pct ? 'Đúng một phần' : 'Sai', q.pct === 100 ? 'ok' : q.pct ? 'warn' : 'bad')}${q.type !== 'essay' && html`<span class="mut sm">${num(q.pts, 3)}/${num(q.max, 3)} điểm</span>`}</div>${rich(q.text)}${qimg(q.image)}${q.type === 'mc' ? q.options.map((o, j) => html`<div class="an ${o.i === k ? 'good' : o.i === g ? 'wrong' : ''}"><span class="L">${AL[j]}</span>${rich(o.t)}${o.i === g && tag(S ? 'Bạn chọn' : 'Đã chọn', o.i === k ? 'ok' : 'bad')}${o.i === k && o.i !== g && tag(tStr('examedit.key_answer'), 'ok')}</div>`) : q.type === 'tf' ? q.options.map((o, j) => { const a = g?.[o.i]; return html`<div class="an ${a === k[o.i] ? 'good' : typeof a === 'boolean' ? 'wrong' : ''}"><b>${'abcd'[j]})</b>${rich(o.t)}<span class="sm">${t('exam.tf_you')}: <b>${a === true ? tStr('exam.correct') : a === false ? tStr('exam.wrong') : tStr('exam.blank_lower')}</b> · Đáp án: <b>${k[o.i] ? 'Đúng' : 'Sai'}</b></span></div>`; }) : q.type === 'short' ? html`<div class="an ${q.pct ? 'good' : 'wrong'}"><span>Trả lời: <b>${g ?? tStr('exam.blank_lower')}</b> · Đáp án: <b>${k}</b></span></div>` : html`<div class="ex"><b>${t('exam.result_essay')}</b>${g ? rich(g) : tStr('exam.blank')}</div>${q.comment ? html`<div class="ex"><b>${t('exam.teacher_comment')}</b><div lang="vi" style="white-space:pre-wrap">${q.comment}</div></div>` : ''}${q.key.guide && html`<div class="ex"><b>${t('examedit.q_guide_label')}</b>${rich(q.key.guide)}</div>`}${r.boss && r.submitted && g ? html`<label class="f mt" style="max-width:240px"><span>${t('exam.grade_max', { max: num(q.max) })}</span><input type="number" step="0.25" min="0" max="${q.max}" data-e="${q.id}" value="${q.pts}"></label>` : ''}`}${q.key.explain && html`<div class="ex"><b>${t('examedit.key_explain')}</b>${rich(q.key.explain)}</div>`}${q.explainWarn ? html`<p class="note warn sm">${t('lamde.explain_letter_note')}</p>` : ''}</div>`; };
  /* --- Màu trạng thái câu (Phần B): bảng số câu ở trang kết quả, màu khác hẳn lúc làm bài, chỉ khi đáp án đã công bố --- */
  const isBlank = q => q.given === null || q.given === undefined || (Array.isArray(q.given) && q.given.every(x => x == null)) || (typeof q.given === 'string' && !q.given.trim());
  const rcls = q => q.broken ? 'rs-blank' : q.type === 'essay' ? (isBlank(q) ? 'rs-blank' : q.pts === null ? 'rs-pending' : q.pct === 100 ? 'rs-correct' : q.pct ? 'rs-part' : 'rs-wrong') : isBlank(q) ? 'rs-blank' : q.pct === 100 ? 'rs-correct' : q.pct ? 'rs-part' : 'rs-wrong';
  const rlabel = q => q.broken ? tStr('exam.q_broken_short') : q.type === 'essay' ? (isBlank(q) ? 'Bỏ trống' : q.pts === null ? 'Chờ chấm' : q.pct === 100 ? 'Đúng' : q.pct ? 'Đúng một phần' : 'Sai') : isBlank(q) ? 'Bỏ trống' : q.pct === 100 ? 'Đúng' : q.pct ? 'Đúng một phần' : 'Sai';
  const draw = () => { const l = (r.questions || []).map((q, i) => [q, i]).filter(([q]) => f === 'all' || ok(q) === false); put($('#l'), l.length ? l.map(([q, i]) => qh(q, i)) : empty('Không có câu sai', 'Bạn làm đúng tất cả các câu được chấm tự động.')); };
  put(m, html`${head(r.boss ? r.student.name : r.title, r.boss ? `${r.title}${r.sub !== r.title ? ' · ' + r.sub : ''}` : r.sub !== r.title ? r.sub : '', S && r.contest_id && html`<a class="btn" href="#/vao-thi/${r.code}">${t('exam.back_contest_page')}</a>`, [back, [r.boss ? r.student.name : r.title]])}<div class="stats"><div>${t('exam.score_label')}<b>${r.submitted ? r.score === null ? tStr('exam.pending') : num(r.score) : tStr('exam.doing')}</b>${r.score === null && r.submitted ? `${tStr('exam.auto_part', { score: num(r.auto) })}` : ''}</div>${r.correct !== null && html`<div>${t('exam.correct_count')}<b>${r.correct}/${r.total}</b></div>`}${r.submitted && html`<div>${t('exam.time_spent')}<b>${r.work_label || dur(r.submitted - r.started)}</b>${r.sessions?.length > 1 ? html` <small class="mut">${t('exam.sessions_count', { n: r.sessions.length })}</small>` : ''}${r.work_incomplete ? html` <small class="mut">${t('exam.work_incomplete')}</small>` : ''}</div><div>${t('exam.submitted_at')}<b style="font-size:18px">${dt(r.submitted)}</b>${{ timeout: tStr('exam.reason_timeout'), closed: tStr('exam.reason_closed') }[r.reason] || ''}</div>`}${r.branch && html`<div>${t('exam.branch_label')}<b>${r.branch}</b></div>`}</div>${r.submitted && r.sessions?.length ? html`<details class="card"><summary>${t('exam.sessions_title')}</summary><ul>${r.sessions.map(sn => html`<li>${dt(sn.started)} – ${sn.ended ? dt(sn.ended) : tStr('exam.set_doing')}: ${t(SESS_END[sn.end_reason] || 'exam.session_end_unknown')}${sn.leaves ? html` · ${t('exam.session_leaves', { n: sn.leaves, time: dur(sn.away_ms) })}` : ''}</li>`)}</ul></details>` : ''}${r.events?.length ? html`<details class="card"><summary>${t('exam.leave_log', { n: r.events.length })}</summary><p class="mut sm mt">${t('exam.leave_note')}</p><ul>${r.events.map(e => html`<li>${dt(e.at)}: ${e.type === 'leave' ? `rời trang ${dur(e.dur)}` : 'thoát toàn màn hình'}</li>`)}</ul></details>` : ''}${r.parts ? html`<div class="card mb"><h2>${t('exam.parts_title')}</h2><p>${r.parts.map((p, n) => html`${n ? ' · ' : ''}${p.label}: <b>${t('exam.part_score', { pts: num(p.pts), max: num(p.max) })}</b>${t('exam.part_correct', { c: p.correct, total: p.total })}`)}</p></div>` : ''}${r.show ? html`<div class="card mb"><h2>${t('exam.nums_title')}</h2><div class="nums res">${r.questions.map((q, i) => html`<button type="button" class="${rcls(q)}" data-a="rq" data-i="${i}" aria-label="Câu ${i + 1}, ${rlabel(q)}">${i + 1}</button>`)}</div><p class="mut sm">${t('exam.res_legend')}</p></div><div class="row sp mb">${seg([['all', 'Tất cả câu'], ['bad', 'Câu chưa đúng']], f)}${r.boss && r.submitted && r.questions.some(q => q.type === 'essay' && q.given) ? html`<button class="btn pri" data-a="grade">${qs?.get('from') === 'cho-cham' ? t('cho_cham.save_next') : t('examedit.grade_save')}</button>` : S && r.kind !== 'trial' ? html`<a class="btn" href="#/so-cau-sai">${t('exam.open_mistakes')}</a>` : ''}</div><div id="l"></div>` : html`<div class="note">${r.reveal === 'closed' ? tStr('exam.reveal_closed') : tStr('exam.reveal_none')}</div>`}`); if (r.show) draw();
  /* --- Bài chờ chấm (27/12): mở từ trang Chờ chấm thì cuộn tới câu tự
   * luận đầu tiên chưa chấm (?focus=pending). --- */
  if (qs?.get('focus') === 'pending' && r.show) { const pi = (r.questions || []).findIndex(q => q.type === 'essay' && !isBlank(q) && (q.pts === null || q.pts === undefined)); if (pi >= 0) setTimeout(() => { const el = $('#rq' + pi); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.style.outline = '2px solid var(--acc, #E4572E)'; el.style.outlineOffset = '2px'; } }, 60); }
  /* --- Chuỗi học tập (phần 3): học sinh xem điểm sau khi nộp thì ăn mừng
     nếu hôm nay vừa hoàn thành và chưa ăn mừng hôm nay. Máy chủ quyết định
     (streakCelebrate) nên mở lại trang hay đổi máy cũng không chạy lại. --- */
  if (S && r.submitted) maybeCelebrate();
  return { seg: b => { f = b.dataset.k; $$('.seg button').forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); }, rq: b => { const el = $('#rq' + b.dataset.i); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, grade: async () => { const p = {}; $$('[data-e]').forEach(i => { if (i.value !== '') p[i.dataset.e] = i.value; }); const x = await api('gradeEssay', { id, points: p }); toast(x.score === null ? 'Đã lưu. Còn câu chưa chấm.' : `${tHtml('examedit.grade_done', { score: num(x.score) })}`); if (qs?.get('from') === 'cho-cham') { dispatchEvent(new Event('edumax-cho-cham')); GO('#/cho-cham'); } else reload(); } };
}
