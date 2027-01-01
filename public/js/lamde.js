// Làm đề — module dùng chung cho cấu hình, phòng thi, kết quả, phân tích, bộ đề.
// Giữ đồng bộ với server/exam-config.mjs (mẫu, mặc định, chia phần).
import { html, opts, num, raw, esc } from './core.js';
import { t, tHtml, tStr } from './i18n.js';

export const DEFAULT_CONFIG = {
  template: 'custom', mode: 'exam', score_mode: 'best', max_attempts: 1,
  wait_min: 0, late_min: null, remind_mins: [10, 5, 1],
  branch_mode: 'student', branch: null, branch_by_class: {},
  display: 'all', shuffle_q: false, shuffle_o: true, shuffle_parts: null, shuffle_part_order: false, allow_back: true,
  reveal_score: null, reveal_answers: null, reveal_explain: null, reveal_analysis: null,
  min_submit_mode: '1/5', min_submit_min: 0, lock_exit: true, max_leaves: 3, auto_submit_leaves: false,
};
export function calcMinSubmitMin(cfg, durMin) {
  const m = cfg?.min_submit_mode || 'none', d = Math.max(0, Number(durMin) || 0);
  if (m === 'none' || d <= 0) return 0;
  const frac = { '1/5': 1 / 5, '1/3': 1 / 3, '1/2': 1 / 2, '2/3': 2 / 3 }[m];
  if (frac) return Math.round(d * frac * 10) / 10;
  if (m === 'min') return Math.min(d, Math.max(0, Number(cfg?.min_submit_min) || 0));
  return 0;
}
export function minSubmitLabel(cfg, durMin) {
  const m = cfg?.min_submit_mode || 'none';
  if (m === 'none') return 'Không giới hạn (nộp bất cứ lúc nào)';
  const mins = calcMinSubmitMin(cfg, durMin);
  const tag = m === 'min' ? `${mins} phút` : `${m} thời gian${durMin ? ` (${mins} phút)` : ''}`;
  return `Sau ${tag}`;
}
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
export const resolveReveal = (cfg, which, legacy) => cfg?.[which] || legacy || 'after';
const RV_TXT = { after: 'ngay sau khi nộp', closed: 'sau khi kỳ thi kết thúc', never: 'không công bố' };
/* Helper dịch lazy: dữ liệu gốc VI (TEMPLATES, PART_LABELS, TYPE_PARTS, RV_TXT)
   giữ làm fallback khi từ điển chưa nạp; exam.js/teacher.js vẫn dùng dữ liệu VI gốc. */
const branchName = b => (b === 'ICT' ? tStr('daily.tin_hoc_ung_dung') : b === 'CS' ? tStr('daily.khoa_hoc_may_tinh') : '') || b;
const PART_LABEL_KEYS = { I: 'lamde.part.1', II: 'lamde.part.2.common', IIb: 'lamde.part.2.branch' };
const partLbl = p => tStr(PART_LABEL_KEYS[p]) || PART_LABELS[p];
const TYPE_PART_LABEL_KEYS = { I: 'lamde.part.1.label', II: 'lamde.part.2.label', III: 'lamde.part.3.label', IV: 'lamde.part.4.label' };
const TYPE_PART_SHORT_KEYS = { I: 'lamde.part.1', II: 'lamde.part.2', III: 'lamde.part.3', IV: 'lamde.part.4' };
const typePartLabel = p => tStr(TYPE_PART_LABEL_KEYS[p.key]) || p.label;
const typePartShort = p => tStr(TYPE_PART_SHORT_KEYS[p.key]) || p.short;
const tplName = t => tStr('lamde.tpl.' + t.id + '.name') || t.name;
const tplDesc = t => tStr('lamde.tpl.' + t.id + '.desc') || t.desc;
const RV_KEYS = { '': 'lamde.reveal_default', after: 'lamde.reveal_after_lc', closed: 'lamde.reveal_closed_lc', never: 'lamde.reveal_never_lc' };
const rvTxt = k => tStr(RV_KEYS[k] ?? 'lamde.reveal_default') || RV_TXT[k] || '';
const revealOpts = withNever => [['', tStr('lamde.reveal.default')], ['after', tStr('lamde.reveal.after')], ['closed', tStr('lamde.reveal.closed')], ...(withNever ? [['never', tStr('lamde.reveal.never')]] : [])];

/** Nhóm form cấu hình (Phần 1). templates = mẫu riêng của giáo viên đã lưu. */
export function configForm(cfg, templates = [], durMin = 45) {
  const segBtn = (f, list, cur) => html`<div class="seg" role="group">${list.map(([v, t]) => html`<button type="button" data-a="cfgs" data-f="${f}" data-v="${v}" aria-pressed="${String(v) === String(cur)}">${t}</button>`)}</div>`;
  const chk = (k, t, on, d) => html`<label class="chk"><input type="checkbox" data-change="cfgf" data-k="${k}" ${on ? 'checked' : ''}><span>${t}${d ? html`<small>${d}</small>` : ''}</span></label>`;
  const minSubOpts = [['none', 'Không giới hạn'], ['1/5', '1/5 thời gian (mặc định)'], ['1/3', '1/3 thời gian'], ['1/2', '1/2 thời gian'], ['2/3', '2/3 thời gian'], ['min', 'Nhập số phút cụ thể']];
  const calcM = calcMinSubmitMin(cfg, durMin);
  // R-001: cho chọn đủ 1..20 lượt (trước đây chỉ 1/2/3) + không giới hạn.
  // 1–3 dùng khóa riêng đã có; 4–20 dùng khóa số nhiều attempts_n (VI/EN đủ).
  const maxOpts = [...Array(20)].map((_, i) => { const n = i + 1; return [String(n), n <= 3 ? tStr('lamde.' + n + '_luot') : tStr('lamde.attempts_n', { count: n })]; });
  maxOpts.push(['', tStr('lamde.khong_gioi_han')]);
  return html`
  <div class="mb"><label class="f" style="margin:0"><span>${t('lamde.tpl_available')}</span><select data-change="tpl" aria-label="${tStr('lamde.tpl_select_label')}">${opts([...TEMPLATES.map(t => [t.id, tplName(t) + ' — ' + tplDesc(t)]), ...templates.map(t => ['own:' + t.id, tStr('lamde.my_template') + ' ' + t.name])], cfg.template || 'custom')}</select></label>
  <div class="row mt"><input id="tplName" placeholder="${tStr('lamde.tpl_name_ph')}" aria-label="${tStr('lamde.tpl_name_label')}" style="max-width:260px"><button class="btn min" data-a="saveTpl">${t('lamde.save_template')}</button>${templates.length ? html`<button class="btn min dan" data-a="delTpl">${t('lamde.delete_template')}</button>` : ''}</div></div>
  <h3>${t('lamde.che_do')}</h3>${segBtn('mode', [['exam', tStr('lamde.mode_exam')], ['practice', tStr('student.kind_practice')]], cfg.mode)}
  <p class="mut sm">${t('lamde.thi_khong_xem_dap_an_khi')}</p>
  <h3>${t('lamde.luot_lam')}</h3><div class="fg"><label class="f"><span>${t('lamde.so_luot_moi_em')}</span><select data-change="cfgf" data-k="max_attempts">${opts(maxOpts, cfg.max_attempts ?? '')}</select></label>
  <label class="f"><span>${t('lamde.tinh_diem')}</span><select data-change="cfgf" data-k="score_mode">${opts([['best', tStr('lamde.cao_nhat')], ['last', tStr('teacher.lan_cuoi')], ['avg', tStr('lamde.trung_binh')]], cfg.score_mode)}</select></label>
  <label class="f"><span>${t('lamde.nghi_giua_hai_luot_phut')}</span><input type="number" min="0" max="1440" data-input="cfgf" data-k="wait_min" value="${cfg.wait_min}"></label></div>
  <h3>${t('lamde.thoi_gian')}</h3><div class="fg"><label class="f"><span>${t('lamde.late_label')}</span><input type="number" min="0" max="600" data-input="cfgf" data-k="late_min" value="${cfg.late_min ?? ''}" placeholder="${tStr('lamde.trong_khong_gioi_han')}"></label></div>
  <p class="mut sm">${t('lamde.nhac_con')}</p><div class="row">${[10, 5, 1].map(m => html`<label class="chk"><input type="checkbox" data-change="cfgrem" data-m="${m}" ${cfg.remind_mins.includes(m) ? 'checked' : ''}><span>${t('lamde.remind_mins_n', { mins: m })}</span></label>`)}</div>
  <h3>Quy định nộp bài &amp; rời trang</h3>
  <div class="fg">
    <label class="f"><span>Chỉ được nộp bài sau</span><select data-change="cfgf" data-k="min_submit_mode">${opts(minSubOpts, cfg.min_submit_mode || 'none')}</select></label>
    <label class="f" id="cfgMinSubWrap" ${cfg.min_submit_mode === 'min' ? '' : 'hidden'}><span>Số phút tối thiểu</span><input type="number" min="0" max="600" data-input="cfgf" data-k="min_submit_min" value="${cfg.min_submit_min || 0}"></label>
    <label class="f"><span>Số lần rời trang cho phép</span><input type="number" min="1" max="20" data-input="cfgf" data-k="max_leaves" value="${cfg.max_leaves ?? 3}"></label>
  </div>
  <p class="mut sm" id="minSubPrev">${cfg.min_submit_mode && cfg.min_submit_mode !== 'none' ? `Với đề ${durMin || 45} phút → học sinh chỉ được nộp sau ${calcM} phút (tính trên máy chủ).` : 'Học sinh có thể nộp bài bất cứ lúc nào.'}</p>
  <div class="row mt" style="flex-direction:column;align-items:flex-start;gap:6px">
    ${chk('lock_exit', 'Phải nộp bài mới được thoát', !!cfg.lock_exit, 'Mở toàn màn hình, ẩn thanh menu & nút quay lại; rời trang sẽ che đề và ghi nhận cho giáo viên xem. Mặc định bật với Thi, tắt với Luyện tập.')}
    ${chk('auto_submit_leaves', 'Tự nộp bài khi vượt số lần rời trang cho phép', !!cfg.auto_submit_leaves, 'Mặc định tắt — chỉ báo giáo viên xem xét, không tự nộp hay trừ điểm.')}
  </div>
  <h3>${t('lamde.dinh_huong')}</h3>${segBtn('branch_mode', [['student', tStr('lamde.hoc_sinh_tu_chon')], ['fixed', tStr('lamde.giao_vien_an_dinh')]], cfg.branch_mode)}
  <div class="mt" ${cfg.branch_mode === 'fixed' ? '' : 'hidden'} id="cfgBranch">${segBtn('branch', [['ICT', branchName('ICT')], ['CS', branchName('CS')]], cfg.branch || 'ICT')}
  <p class="mut sm">${t('lamde.an_dinh_chung_cho_ca_ky')}</p><div id="cfgBranchCls"></div></div>
  <h3>${t('lamde.hien_thi')}</h3>${segBtn('display', [['all', tStr('lamde.ca_de')], ['one', tStr('lamde.tung_cau_mot')]], cfg.display)}
  <div class="row mt">${chk('allow_back', tStr('lamde.cho_quay_lai_cau_truoc'), cfg.allow_back)}</div>
  <h3>${t('lamde.dao_cau_hoi_va_dap_an')}</h3>
  <p class="mut sm">${t('lamde.chi_dao_trong_pham_vi_tung')}</p>
  <div class="tw"><table><thead><tr><th>${t('lamde.phan')}</th><th>${t('lamde.dao_cau_hoi')}</th><th>${t('lamde.dao_dap_an')}</th></tr></thead><tbody>${TYPE_PARTS.map(p => { const sp = shuffleParts(cfg)[p.key]; const hasOpts = p.type === 'mc' || p.type === 'tf'; return html`<tr><td>${typePartLabel(p)}</td><td><label class="chk"><input type="checkbox" data-change="cfgsp" data-p="${p.key}" data-k="q" ${sp.q ? 'checked' : ''}><span>${t('lamde.dao_thu_tu_cau')}</span></label></td><td>${hasOpts ? html`<label class="chk"><input type="checkbox" data-change="cfgsp" data-p="${p.key}" data-k="o" ${sp.o ? 'checked' : ''}><span>${p.type === 'mc' ? tStr('lamde.dao_cac_phuong_an') : tStr('lamde.dao_thu_tu_cac_y')}</span></label>` : html`<span class="mut sm">${t('lamde.no_answers_shuffle')}</span>`}</td></tr>`; })}</tbody></table></div>
  <div class="row mt" style="flex-wrap:wrap">${chk('shuffle_part_order', tStr('lamde.dao_thu_tu_phan'), cfg.shuffle_part_order === true, tStr('lamde.dao_thu_tu_phan_help'))}</div>
  <h3>${t('lamde.sau_khi_nop_cong_bo_rieng')}</h3>
  <div class="fg"><label class="f"><span>${t('lamde.score_label')}</span><select data-change="cfgf" data-k="reveal_score">${opts(revealOpts(false), cfg.reveal_score ?? '')}</select></label>
  <label class="f"><span>${t('lamde.dap_an')}</span><select data-change="cfgf" data-k="reveal_answers">${opts(revealOpts(true), cfg.reveal_answers ?? '')}</select></label></div>
  <div class="fg"><label class="f"><span>${t('lamde.loi_giai')}</span><select data-change="cfgf" data-k="reveal_explain">${opts(revealOpts(true), cfg.reveal_explain ?? '')}</select></label>
  <label class="f"><span>${t('lamde.phan_tich_mat_diem_o_dau')}</span><select data-change="cfgf" data-k="reveal_analysis">${opts(revealOpts(true), cfg.reveal_analysis ?? '')}</select></label></div>
  <h3>${t('lamde.tu_kiem_truoc_khi_giao')}</h3>
  <div class="row"><button class="btn" data-a="checkCfg">${t('lamde.kiem_tra_de')}</button><button class="btn" data-a="previewStudent">${t('lamde.xem_nhu_hoc_sinh')}</button></div>
  <div id="cfgCheck" class="mt"></div>`;
}
/** Bảng ấn định định hướng riêng từng lớp (hiện khi đã chọn lớp + chế độ ấn định). */
export function branchClsHtml(cfg, classes) {
  if (!classes?.length) return '';
  return html`<div class="tw mt"><table><thead><tr><th>${t('app.lop')}</th><th>${t('lamde.dinh_huong')}</th></tr></thead><tbody>${classes.map(c => html`<tr><td><b lang="vi" data-user-content>${c.name}</b></td><td><select data-change="cfgbr" data-c="${c.id}" aria-label="${tStr('lamde.branch_class_aria', { name: c.name })}">${opts([['', tStr('lamde.branch_follow', { branch: cfg.branch ? branchName(cfg.branch) : tStr('lamde.chua_chon') })], ['ICT', branchName('ICT')], ['CS', branchName('CS')]], cfg.branch_by_class?.[c.id] || '')}</select></td></tr>`)}</tbody></table></div>`;
}
/** Các dòng tóm tắt cấu hình, chèn vào cột Tóm tắt của trang Tổ chức thi. */
export function configSummary(cfg, legacyReveal = 'after', durMin = 0) {
  const att = cfg.max_attempts == null ? tStr('lamde.khong_gioi_han_luot') : tStr('lamde.attempts_n', { count: cfg.max_attempts });
  const sc = { best: tStr('lamde.lay_diem_cao_nhat'), last: tStr('lamde.lay_lan_cuoi'), avg: tStr('lamde.lay_trung_binh') }[cfg.score_mode];
  const br = cfg.branch_mode === 'fixed' ? t('lamde.summary_branch_fixed', { branch: cfg.branch ? branchName(cfg.branch) : tStr('lamde.chua_chon') }) : t('lamde.summary_branch_free');
  const lockTxt = cfg.lock_exit ? `Phải nộp mới được thoát (tối đa ${cfg.max_leaves ?? 3} lần rời trang${cfg.auto_submit_leaves ? ', vượt sẽ tự nộp' : ''})` : 'Không khóa thoát';
  return html`<br><b>${t('lamde.che_do_2')}</b> ${cfg.mode === 'practice' ? t('lamde.luyen_tap_kiem_tra_tung_cau') : t('lamde.thi_khong_xem_dap_an_khi_3')}<br><b>${t('lamde.luot_lam_2')}</b> ${att}, ${sc}${cfg.wait_min ? t('lamde.wait_between', { wait: cfg.wait_min }) : ''}<br><b>Nộp tối thiểu:</b> ${minSubmitLabel(cfg, durMin)}<br><b>Khóa rời trang:</b> ${lockTxt}<br><b>${t('lamde.hien_thi_2')}</b> ${cfg.display === 'one' ? tStr('lamde.tung_cau_mot_2') : tStr('lamde.ca_de_2')}${shuffleSummary(cfg)}${cfg.allow_back ? '' : t('lamde.khong_cho_quay_lai')}<br><b>${br}</b><br><b>${t('lamde.cong_bo')}</b> ${t('lamde.reveal_summary', { score: rvTxt(resolveReveal(cfg, 'reveal_score', legacyReveal)), answers: rvTxt(resolveReveal(cfg, 'reveal_answers', legacyReveal)), explain: rvTxt(resolveReveal(cfg, 'reveal_explain', legacyReveal)), analysis: rvTxt(resolveReveal(cfg, 'reveal_analysis', legacyReveal)) })}${cfg.remind_mins?.length ? html`<br><b>${t('lamde.nhac_con')}</b> ${t('lamde.remind_mins_n', { mins: cfg.remind_mins.join(', ') })}` : ''}${cfg.late_min != null ? html`<br><b>${t('lamde.vao_tre')}</b> ${t('lamde.late_within', { min: cfg.late_min })}` : ''}`;
}

/* ---------- Chia phần (dùng chung cho phòng thi, kết quả, phân tích) ---------- */
export const PART_LABELS = { I: 'Phần I', II: 'Phần II · chung', IIb: 'Phần II · định hướng của em' };
export function partOf(q, branch) {
  if (q.type === 'mc') return 'I';
  return q.branch && ['ICT', 'CS'].includes(q.branch) ? 'IIb' : 'II';
}
export function partGroups(questions, branch) {
  const out = [];
  for (const q of questions) { const p = partOf(q, branch); let g = out.find(x => x.part === p); if (!g) { g = { part: p, label: partLbl(p), qs: [] }; out.push(g); } g.qs.push(q); }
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
  const parts = Object.values(byType).filter(x => x.n && x.pts > 0).map(x => tStr('lamde.scale_part', { type: tStr('lamde.type.' + x.type), branch: x.branch ? tStr('lamde.branch_paren', { branch: branchName(x.branch) }) : '', pts: num(x.pts / x.n) }));
  return tStr('lamde.scale_total', { parts: parts.length ? ': ' + parts.join(', ') : '' });
}

/* ---------- Trang trước khi làm (Phần 2) ---------- */
/** Hai thẻ lớn chọn định hướng — KHÔNG chọn sẵn. n = số thứ tự để tên radio không trùng khi nhiều đề trên trang. */
export function branchCards(branches, n) {
  if (!branches?.length) return '';
  const INFO = { ICT: ['ICT', tStr('daily.tin_hoc_ung_dung'), tStr('lamde.ung_dung_tin_hoc_vao_hoc_tap_va_doi_song')], CS: ['CS', tStr('daily.khoa_hoc_may_tinh'), tStr('lamde.tu_duy_thuat_toan_lap_trinh_va_he_thong_may_t')] };
  return html`<fieldset class="brcards" style="border:0;padding:0;margin:14px 0"><legend class="lab">${t('lamde.chon_dinh_huong_cua_ban')}</legend><div class="brgrid">${branches.map(k => { const [c, t, d] = INFO[k] || [k, k, '']; return html`<label class="brcard"><input type="radio" name="br${n}" value="${k}" data-change="brpick" data-n="${n}"><b>${c}</b><span>${t}</span><small>${d}</small></label>`; })}</div><p class="mut sm">${t('lamde.sau_khi_bat_dau_dinh_huong')}</p></fieldset>`;
}
/** Dòng số câu thực làm: "Đề có 30 câu, em làm 28 câu theo định hướng đã chọn". */
export function actualLine(counts, branch) {
  if (!counts) return '';
  if (branch) return html`${t('lamde.actual_branch_full', { total: counts.total, mine: counts[branch], branch: branchName(branch) })}`;
  if (counts.ICT && counts.CS) return html`${t('lamde.actual_branch_pick', { total: counts.total, ict: counts.ICT, cs: counts.CS })}`;
  return html`${t('lamde.actual_total', { total: counts.total })}`;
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
    out.push({ part: p.key, type: p.type, label: typePartLabel(p), short: typePartShort(p), n, pts: partPoints(g, p.type, branch), qs: list });
  }
  return out;
}
/** Các dòng liệt kê phần cho trang trước khi làm: tên phần + số câu + điểm phần. */
export function partsHtml(parts) {
  if (!parts?.length) return '';
  return raw(parts.map(p => html`${p.label} — <b>${t('daily.questions_n', { count: p.n })}</b> · ${t('golden.school_total_points', { points: num(p.pts) })}`).join('<br>'));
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
  if (cfg?.shuffle_part_order === true) return true;
  if (cfg?.shuffle_parts && typeof cfg.shuffle_parts === 'object') return Object.values(cfg.shuffle_parts).some(v => v?.q || v?.o);
  return cfg?.shuffle_q === true;
}
/** Một dòng cảnh báo đảo (từ configCheck.shuffle) — dịch lúc hiển thị. */
export function shuffleWarnText(w) {
  if (w.kind === 'letter-option') return tHtml('lamde.warn_letter_option', { no: w.no, letters: (w.letters || []).join(', ') });
  if (w.kind === 'letter-explain') return tHtml('lamde.warn_letter_explain', { no: w.no, letters: (w.letters || []).join(', ') });
  if (w.kind === 'locked-option') return tHtml('lamde.warn_locked_option', { no: w.no, text: w.text || '' });
  if (w.kind === 'stem-split') return tHtml('lamde.warn_stem_split', { no: w.no, stem: w.stem || '' });
  return '';
}
/** Câu tóm tắt đảo cho cột Tóm tắt của trang Tổ chức thi. */
export function shuffleSummary(cfg) {
  const po = cfg?.shuffle_part_order ? html`, ${tStr('lamde.dao_thu_tu_phan_sum')}` : '';
  if (cfg?.shuffle_parts && typeof cfg.shuffle_parts === 'object') {
    const q = TYPE_PARTS.filter(p => cfg.shuffle_parts[p.key]?.q).map(p => p.key);
    const o = TYPE_PARTS.filter(p => cfg.shuffle_parts[p.key]?.o).map(p => p.key);
    return html`${q.length ? html`, đảo câu hỏi (phần ${q.join(', ')})` : ''}${o.length ? html`, đảo đáp án (phần ${o.join(', ')})` : ''}${po}`;
  }
  return html`${cfg.shuffle_q ? ', đảo câu' : ''}${cfg.shuffle_o ? ', đảo phương án' : ''}${po}`;
}
