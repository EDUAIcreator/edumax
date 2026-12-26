// Làm đề — module dùng chung cho cấu hình, phòng thi, kết quả, phân tích, bộ đề.
// Giữ đồng bộ với server/exam-config.mjs (mẫu, mặc định, chia phần).
import { html, opts, num } from './core.js';

export const DEFAULT_CONFIG = {
  template: 'custom', mode: 'exam', score_mode: 'best', max_attempts: 1,
  wait_min: 0, late_min: null, remind_mins: [10, 5, 1],
  branch_mode: 'student', branch: null, branch_by_class: {},
  display: 'all', shuffle_q: false, shuffle_o: true, shuffle_parts: null, allow_back: true,
  reveal_score: null, reveal_answers: null, reveal_explain: null, reveal_analysis: null,
};
export const TEMPLATES = [
  { id: 'tin-thpt', name: 'Tin học THPT 50 phút', desc: '24 câu trắc nghiệm × 0,25 + 4 câu Đúng/Sai × 1 = 10 điểm.', config: { template: 'tin-thpt', mode: 'exam', score_mode: 'best', max_attempts: 1, wait_min: 0, remind_mins: [10, 5, 1], branch_mode: 'student', display: 'all', shuffle_q: false, shuffle_o: true, allow_back: true } },
  { id: 'kt15', name: 'Kiểm tra 15 phút', desc: 'Bài kiểm tra ngắn, 1 lượt, xem đáp án ngay sau khi nộp.', config: { template: 'kt15', mode: 'exam', score_mode: 'best', max_attempts: 1, wait_min: 0, remind_mins: [5, 1], branch_mode: 'student', display: 'all', shuffle_q: false, shuffle_o: true, allow_back: true } },
  { id: 'kt45', name: 'Kiểm tra 45 phút', desc: 'Bài kiểm tra 1 tiết, 2 lượt, lấy điểm cao nhất.', config: { template: 'kt45', mode: 'exam', score_mode: 'best', max_attempts: 2, wait_min: 0, remind_mins: [10, 5, 1], branch_mode: 'student', display: 'all', shuffle_q: false, shuffle_o: true, allow_back: true } },
  { id: 'custom', name: 'Tùy chỉnh', desc: 'Tự đặt mọi mục.', config: { template: 'custom' } },
];
/** Áp mẫu có sẵn lên cấu hình hiện tại (chỉ điền các mục của mẫu). */
export function applyTemplate(cfg, id) {
  const t = TEMPLATES.find(x => x.id === id);
  if (!t) return cfg;
  return { ...cfg, ...t.config, template: id };
}
const REVEAL_OPT = [['', 'Theo công bố đáp án chung'], ['after', 'Ngay sau khi nộp'], ['closed', 'Sau khi kỳ thi kết thúc'], ['never', 'Không công bố']];
const REVEAL_SCORE_OPT = [['', 'Theo công bố đáp án chung'], ['after', 'Ngay sau khi nộp'], ['closed', 'Sau khi kỳ thi kết thúc']];
export const resolveReveal = (cfg, which, legacy) => cfg?.[which] || legacy || 'after';
const RV_TXT = { after: 'ngay sau khi nộp', closed: 'sau khi kỳ thi kết thúc', never: 'không công bố' };

/** Nhóm form cấu hình (Phần 1). templates = mẫu riêng của giáo viên đã lưu. */
export function configForm(cfg, templates = []) {
  const segBtn = (f, list, cur) => html`<div class="seg" role="group">${list.map(([v, t]) => html`<button type="button" data-a="cfgs" data-f="${f}" data-v="${v}" aria-pressed="${String(v) === String(cur)}">${t}</button>`)}</div>`;
  const chk = (k, t, on, d) => html`<label class="chk"><input type="checkbox" data-change="cfgf" data-k="${k}" ${on ? 'checked' : ''}><span>${t}${d ? html`<small>${d}</small>` : ''}</span></label>`;
  return html`
  <div class="mb"><label class="f" style="margin:0"><span>Mẫu có sẵn</span><select data-change="tpl" aria-label="Mẫu cấu hình có sẵn">${opts([...TEMPLATES.map(t => [t.id, `${t.name} — ${t.desc}`]), ...templates.map(t => ['own:' + t.id, `Mẫu của tôi: ${t.name}`])], cfg.template || 'custom')}</select></label>
  <div class="row mt"><input id="tplName" placeholder="Tên mẫu riêng, ví dụ: Tin 12 — kiểm tra miệng" aria-label="Tên mẫu riêng" style="max-width:260px"><button class="btn min" data-a="saveTpl">Lưu mẫu riêng</button>${templates.length ? html`<button class="btn min dan" data-a="delTpl">Xóa mẫu đang chọn</button>` : ''}</div></div>
  <h3>Chế độ</h3>${segBtn('mode', [['exam', 'Thi'], ['practice', 'Luyện tập']], cfg.mode)}
  <p class="mut sm">Thi: không xem đáp án khi làm. Luyện tập: kiểm tra từng câu, có lời giải ngay.</p>
  <h3>Lượt làm</h3><div class="fg"><label class="f"><span>Số lượt mỗi em</span><select data-change="cfgf" data-k="max_attempts">${opts([['1', '1 lượt'], ['2', '2 lượt'], ['3', '3 lượt'], ['', 'Không giới hạn']], cfg.max_attempts ?? '')}</select></label>
  <label class="f"><span>Tính điểm</span><select data-change="cfgf" data-k="score_mode">${opts([['best', 'Cao nhất'], ['last', 'Lần cuối'], ['avg', 'Trung bình']], cfg.score_mode)}</select></label>
  <label class="f"><span>Nghỉ giữa hai lượt (phút)</span><input type="number" min="0" max="1440" data-input="cfgf" data-k="wait_min" value="${cfg.wait_min}"></label></div>
  <h3>Thời gian</h3><div class="fg"><label class="f"><span>Cho vào trễ (phút sau giờ mở)</span><input type="number" min="0" max="600" data-input="cfgf" data-k="late_min" value="${cfg.late_min ?? ''}" placeholder="Trống = không giới hạn"></label></div>
  <p class="mut sm">Nhắc còn:</p><div class="row">${[10, 5, 1].map(m => html`<label class="chk"><input type="checkbox" data-change="cfgrem" data-m="${m}" ${cfg.remind_mins.includes(m) ? 'checked' : ''}><span>${m} phút</span></label>`)}</div>
  <h3>Định hướng</h3>${segBtn('branch_mode', [['student', 'Học sinh tự chọn'], ['fixed', 'Giáo viên ấn định']], cfg.branch_mode)}
  <div class="mt" ${cfg.branch_mode === 'fixed' ? '' : 'hidden'} id="cfgBranch">${segBtn('branch', [['ICT', 'Tin học ứng dụng'], ['CS', 'Khoa học máy tính']], cfg.branch || 'ICT')}
  <p class="mut sm">Ấn định chung cho cả kỳ thi. Muốn ấn định riêng từng lớp, chọn lớp ở mục “Giao cho” rồi đặt ở bảng dưới.</p><div id="cfgBranchCls"></div></div>
  <h3>Hiển thị</h3>${segBtn('display', [['all', 'Cả đề'], ['one', 'Từng câu một']], cfg.display)}
  <div class="row mt">${chk('allow_back', 'Cho quay lại câu trước', cfg.allow_back)}</div>
  <h3>Đảo câu hỏi và đáp án — theo từng phần</h3>
  <p class="mut sm">Chỉ đảo trong phạm vi từng phần: câu hỏi không nhảy sang phần khác, đáp án đúng đi theo đáp án khi đảo. Mặc định: không đảo.</p>
  <div class="tw"><table><thead><tr><th>Phần</th><th>Đảo câu hỏi</th><th>Đảo đáp án</th></tr></thead><tbody>${TYPE_PARTS.map(p => { const sp = shuffleParts(cfg)[p.key]; const hasOpts = p.type === 'mc' || p.type === 'tf'; return html`<tr><td>${p.label}</td><td><label class="chk"><input type="checkbox" data-change="cfgsp" data-p="${p.key}" data-k="q" ${sp.q ? 'checked' : ''}><span>Đảo thứ tự câu</span></label></td><td>${hasOpts ? html`<label class="chk"><input type="checkbox" data-change="cfgsp" data-p="${p.key}" data-k="o" ${sp.o ? 'checked' : ''}><span>${p.type === 'mc' ? 'Đảo các phương án' : 'Đảo thứ tự các ý'}</span></label>` : html`<span class="mut sm">Không có đáp án để đảo</span>`}</td></tr>`; })}</tbody></table></div>
  <h3>Sau khi nộp — công bố riêng từng mục</h3>
  <div class="fg"><label class="f"><span>Điểm</span><select data-change="cfgf" data-k="reveal_score">${opts(REVEAL_SCORE_OPT, cfg.reveal_score ?? '')}</select></label>
  <label class="f"><span>Đáp án</span><select data-change="cfgf" data-k="reveal_answers">${opts(REVEAL_OPT, cfg.reveal_answers ?? '')}</select></label></div>
  <div class="fg"><label class="f"><span>Lời giải</span><select data-change="cfgf" data-k="reveal_explain">${opts(REVEAL_OPT, cfg.reveal_explain ?? '')}</select></label>
  <label class="f"><span>Phân tích “Mất điểm ở đâu”</span><select data-change="cfgf" data-k="reveal_analysis">${opts(REVEAL_OPT, cfg.reveal_analysis ?? '')}</select></label></div>
  <h3>Tự kiểm trước khi giao</h3>
  <div class="row"><button class="btn" data-a="checkCfg">Kiểm tra đề</button><button class="btn" data-a="previewStudent">Xem như học sinh</button></div>
  <div id="cfgCheck" class="mt"></div>`;
}
/** Bảng ấn định định hướng riêng từng lớp (hiện khi đã chọn lớp + chế độ ấn định). */
export function branchClsHtml(cfg, classes) {
  if (!classes?.length) return '';
  return html`<div class="tw mt"><table><thead><tr><th>Lớp</th><th>Định hướng</th></tr></thead><tbody>${classes.map(c => html`<tr><td><b>${c.name}</b></td><td><select data-change="cfgbr" data-c="${c.id}" aria-label="Định hướng của lớp ${c.name}">${opts([['', 'Theo chung (' + (cfg.branch || 'chưa chọn') + ')'], ['ICT', 'Tin học ứng dụng'], ['CS', 'Khoa học máy tính']], cfg.branch_by_class?.[c.id] || '')}</select></td></tr>`)}</tbody></table></div>`;
}
/** Các dòng tóm tắt cấu hình, chèn vào cột Tóm tắt của trang Tổ chức thi. */
export function configSummary(cfg, legacyReveal = 'after') {
  const att = cfg.max_attempts == null ? 'Không giới hạn lượt' : `${cfg.max_attempts} lượt`;
  const sc = { best: 'lấy điểm cao nhất', last: 'lấy lần cuối', avg: 'lấy trung bình' }[cfg.score_mode];
  const br = cfg.branch_mode === 'fixed' ? `Định hướng: ${cfg.branch ? (cfg.branch === 'ICT' ? 'Tin học ứng dụng' : 'Khoa học máy tính') : 'chưa chọn'} (giáo viên ấn định)` : 'Định hướng: học sinh tự chọn';
  return html`<br><b>Chế độ:</b> ${cfg.mode === 'practice' ? 'Luyện tập (kiểm tra từng câu)' : 'Thi (không xem đáp án khi làm)'}<br><b>Lượt làm:</b> ${att}, ${sc}${cfg.wait_min ? html`, nghỉ ${cfg.wait_min} phút giữa hai lượt` : ''}<br><b>Hiển thị:</b> ${cfg.display === 'one' ? 'từng câu một' : 'cả đề'}${shuffleSummary(cfg)}${cfg.allow_back ? '' : ', không cho quay lại'}<br><b>${br}</b><br><b>Công bố:</b> điểm ${RV_TXT[resolveReveal(cfg, 'reveal_score', legacyReveal)]}, đáp án ${RV_TXT[resolveReveal(cfg, 'reveal_answers', legacyReveal)]}, lời giải ${RV_TXT[resolveReveal(cfg, 'reveal_explain', legacyReveal)]}, phân tích ${RV_TXT[resolveReveal(cfg, 'reveal_analysis', legacyReveal)]}${cfg.remind_mins?.length ? html`<br><b>Nhắc còn:</b> ${cfg.remind_mins.join(', ')} phút` : ''}${cfg.late_min != null ? html`<br><b>Vào trễ:</b> trong ${cfg.late_min} phút sau giờ mở` : ''}`;
}

/* ---------- Chia phần (dùng chung cho phòng thi, kết quả, phân tích) ---------- */
export const PART_LABELS = { I: 'Phần I', II: 'Phần II · chung', IIb: 'Phần II · định hướng của em' };
export function partOf(q, branch) {
  if (q.type === 'mc') return 'I';
  return q.branch && ['ICT', 'CS'].includes(q.branch) ? 'IIb' : 'II';
}
export function partGroups(questions, branch) {
  const out = [];
  for (const q of questions) { const p = partOf(q, branch); let g = out.find(x => x.part === p); if (!g) { g = { part: p, label: PART_LABELS[p], qs: [] }; out.push(g); } g.qs.push(q); }
  return out;
}
/** Thang điểm viết bằng lời, ví dụ: "Thang điểm 10: mỗi câu trắc nghiệm 0,25 điểm, mỗi câu Đúng/Sai 1 điểm". */
export function scaleWords(questions, groups, branch) {
  const gkey = q => q.type + (q.branch && ['ICT', 'CS'].includes(q.branch) ? '_' + q.branch : '');
  const byType = {};
  for (const q of questions) {
    if (branch && q.branch && ['ICT', 'CS'].includes(q.branch) && q.branch !== branch) continue;
    const k = gkey(q); byType[k] = byType[k] || { type: q.type, branch: (q.branch && q.branch !== 'common') ? q.branch : null, n: 0, pts: Number(groups[k] || 0) };
    byType[k].n++;
  }
  const TN = { mc: 'trắc nghiệm', tf: 'Đúng/Sai', short: 'trả lời ngắn', essay: 'tự luận' };
  const parts = Object.values(byType).filter(x => x.n && x.pts > 0).map(x => `mỗi câu ${TN[x.type]}${x.branch ? ` (${x.branch === 'ICT' ? 'Tin học ứng dụng' : 'Khoa học máy tính'})` : ''} ${num(x.pts / x.n)} điểm`);
  return `Thang điểm 10${parts.length ? ': ' + parts.join(', ') : ''}.`;
}

/* ---------- Trang trước khi làm (Phần 2) ---------- */
/** Hai thẻ lớn chọn định hướng — KHÔNG chọn sẵn. n = số thứ tự để tên radio không trùng khi nhiều đề trên trang. */
export function branchCards(branches, n) {
  if (!branches?.length) return '';
  const INFO = { ICT: ['ICT', 'Tin học ứng dụng', 'Ứng dụng tin học vào học tập và đời sống.'], CS: ['CS', 'Khoa học máy tính', 'Tư duy thuật toán, lập trình và hệ thống máy tính.'] };
  return html`<fieldset class="brcards" style="border:0;padding:0;margin:14px 0"><legend class="lab">Chọn định hướng của bạn</legend><div class="brgrid">${branches.map(k => { const [c, t, d] = INFO[k] || [k, k, '']; return html`<label class="brcard"><input type="radio" name="br${n}" value="${k}" data-change="brpick" data-n="${n}"><b>${c}</b><span>${t}</span><small>${d}</small></label>`; })}</div><p class="mut sm">Sau khi bắt đầu, định hướng không đổi được.</p></fieldset>`;
}
/** Dòng số câu thực làm: "Đề có 30 câu, em làm 28 câu theo định hướng đã chọn". */
export function actualLine(counts, branch) {
  if (!counts) return '';
  if (branch) return html`Đề có <b>${counts.total} câu</b>, em làm <b>${counts[branch]} câu</b> theo định hướng ${branch === 'ICT' ? 'Tin học ứng dụng' : 'Khoa học máy tính'} đã chọn.`;
  if (counts.ICT && counts.CS) return html`Đề có <b>${counts.total} câu</b>. Chọn định hướng để biết số câu em làm (ICT: ${counts.ICT} câu · CS: ${counts.CS} câu).`;
  return html`Đề có <b>${counts.total} câu</b>.`;
}

/* ---------- Chia đề thành 4 phần theo LOẠI CÂU (Chloe 21:51) ----------
 * Bản phía client của server/exam-config.mjs: giữ hai bên đồng bộ tên phần.
 * Cách nhóm chính trong cả tạo đề và làm bài; nhóm theo định hướng môn Tin
 * (partOf/partGroups) vẫn giữ nguyên bên cạnh. */
export const TYPE_PARTS = [
  { key: 'I', type: 'mc', label: 'Phần I. Trắc nghiệm khách quan nhiều lựa chọn', short: 'Phần I' },
  { key: 'II', type: 'tf', label: 'Phần II. Trắc nghiệm đúng/sai', short: 'Phần II' },
  { key: 'III', type: 'short', label: 'Phần III. Trắc nghiệm trả lời ngắn', short: 'Phần III' },
  { key: 'IV', type: 'essay', label: 'Phần IV. Phần tự luận', short: 'Phần IV' },
];
export const TYPE_PART_LABELS = Object.fromEntries(TYPE_PARTS.map(p => [p.key, p.label]));
export const PART_BY_TYPE = Object.fromEntries(TYPE_PARTS.map(p => [p.type, p.key]));
export function typePartOf(q) { return PART_BY_TYPE[q.type] || 'I'; }
function partCount(qs, type, branch) {
  if (!branch) return qs.filter(q => q.type === type).length;
  if (branch === 'max') {
    const hasICT = qs.some(q => q.branch === 'ICT'), hasCS = qs.some(q => q.branch === 'CS');
    if (!hasICT || !hasCS) return qs.filter(q => q.type === type).length;
    const common = qs.filter(q => q.type === type && !(q.branch && ['ICT', 'CS'].includes(q.branch))).length;
    const ict = qs.filter(q => q.type === type && q.branch === 'ICT').length;
    const cs = qs.filter(q => q.type === type && q.branch === 'CS').length;
    return common + Math.max(ict, cs);
  }
  return qs.filter(q => q.type === type && (!q.branch || !['ICT', 'CS'].includes(q.branch) || q.branch === branch)).length;
}
function partPoints(g, type, branch) {
  const n = t => Number(g[t] || 0);
  if (branch && ['ICT', 'CS'].includes(branch)) return n(type) + n(type + '_' + branch);
  return n(type) + Math.max(n(type + '_ICT'), n(type + '_CS'));
}
/** Các phần không trống, theo thứ tự I → IV: { part, type, label, short, n, pts, qs }. */
export function typePartGroups(questions, groups, branch = null) {
  const qs = questions || [], g = groups || {}, out = [];
  for (const p of TYPE_PARTS) {
    const n = partCount(qs, p.type, branch);
    if (!n) continue;
    const list = branch && branch !== 'max'
      ? qs.filter(q => q.type === p.type && (!q.branch || !['ICT', 'CS'].includes(q.branch) || q.branch === branch))
      : qs.filter(q => q.type === p.type);
    out.push({ part: p.key, type: p.type, label: p.label, short: p.short, n, pts: partPoints(g, p.type, branch), qs: list });
  }
  return out;
}
/** Các dòng liệt kê phần cho trang trước khi làm: tên phần + số câu + điểm phần. */
export function partsHtml(parts) {
  if (!parts?.length) return '';
  return parts.map(p => html`${p.label} — <b>${p.n} câu</b> · ${num(p.pts)} điểm`).join('<br>');
}

/* ---------- Đảo trong từng phần (Chloe 21:54) — bản phía client ----------
 * shuffleParts(cfg): công tắc đang hiện trên form. shuffle_parts = null
 * (đề cũ) thì suy từ hành vi cũ: đảo câu theo shuffle_q; đảo phương án chỉ
 * khi đã đảo câu; ý Đúng/Sai không đảo. Mặc định mọi công tắc đều TẮT. */
export function shuffleParts(cfg) {
  if (cfg?.shuffle_parts && typeof cfg.shuffle_parts === 'object') {
    const out = {};
    for (const p of TYPE_PARTS) { const v = cfg.shuffle_parts[p.key]; out[p.key] = { q: v?.q === true, o: (p.type === 'mc' || p.type === 'tf') ? v?.o === true : false }; }
    return out;
  }
  const q = cfg?.shuffle_q === true, o = q && cfg?.shuffle_o !== false;
  return { I: { q, o }, II: { q, o: false }, III: { q, o: false }, IV: { q, o: false } };
}
export function anyShuffle(cfg) {
  if (cfg?.shuffle_parts && typeof cfg.shuffle_parts === 'object') return Object.values(cfg.shuffle_parts).some(v => v?.q || v?.o);
  return cfg?.shuffle_q === true;
}
/** Câu tóm tắt đảo cho cột Tóm tắt của trang Tổ chức thi. */
export function shuffleSummary(cfg) {
  if (cfg?.shuffle_parts && typeof cfg.shuffle_parts === 'object') {
    const q = TYPE_PARTS.filter(p => cfg.shuffle_parts[p.key]?.q).map(p => p.key);
    const o = TYPE_PARTS.filter(p => cfg.shuffle_parts[p.key]?.o).map(p => p.key);
    return html`${q.length ? html`, đảo câu hỏi (phần ${q.join(', ')})` : ''}${o.length ? html`, đảo đáp án (phần ${o.join(', ')})` : ''}`;
  }
  return html`${cfg.shuffle_q ? ', đảo câu' : ''}${cfg.shuffle_o ? ', đảo phương án' : ''}`;
}
