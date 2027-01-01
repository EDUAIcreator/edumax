// Làm đề — Phần 1: cấu hình kỳ thi (mẫu, lượt làm, định hướng, hiển thị,
// công bố riêng từng mục, bản chụp cấu hình theo lượt, tự kiểm trước khi giao).
// Logic mới đặt ở đây để server/api.mjs chỉ thêm đoạn ngắn có đánh dấu.
// Không đụng server/grading.mjs: mọi điểm số vẫn do grading.mjs tính.
import { all, one, run } from './db.mjs';
import { runBackup } from './backup.mjs';
import { examProblems, totalPoints, branches, answered, activeQs } from './grading.mjs';

/* ---------- Mô hình cấu hình ----------
 * max_attempts: số nguyên 1..20 | null (null = không giới hạn).
 *   Giới hạn 1..20 khớp rules() trong server/api.mjs (cột contests.max_attempts).
 *   normalizeConfig nhận thêm legacy.max_attempts (giá trị cột contests):
 *   khi cấu hình gửi lên không ghi lượt làm (ví dụ config: {}) thì lấy theo
 *   cột — R-001: config {} trước đây rơi về mặc định 1, bỏ qua cột đã ghi 5.
 * late_min: null = cho vào bất cứ lúc nào còn mở; số phút = chỉ được bắt
 *   đầu trong từng đó phút sau giờ mở.
 * reveal_*: 'after' | 'closed' | 'never'; null = theo công bố đáp án chung
 *   của kỳ thi (contests.reveal). Riêng điểm: 'never' nghĩa là không tự
 *   hiện — giáo viên xem ở trang giám sát.
 * branch_mode 'fixed' + branch_by_class: giáo viên ấn định định hướng theo
 *   lớp; 'student': học sinh tự chọn. */
export const DEFAULT_CONFIG = {
  template: 'custom', mode: 'exam', score_mode: 'best', max_attempts: 1,
  wait_min: 0, late_min: null, remind_mins: [10, 5, 1],
  branch_mode: 'student', branch: null, branch_by_class: {},
  display: 'all', shuffle_q: false, shuffle_o: true, shuffle_parts: null, shuffle_part_order: false, allow_back: true,
  reveal_score: null, reveal_answers: null, reveal_explain: null, reveal_analysis: null,
  min_submit_mode: 'none', min_submit_min: 0, lock_exit: false, max_leaves: 3, auto_submit_leaves: false,
};
export const TEMPLATES = [
  { id: 'tin-thpt', name: 'Tin học THPT 50 phút', desc: '24 câu trắc nghiệm × 0,25 + 4 câu Đúng/Sai × 1 = 10 điểm.', config: { template: 'tin-thpt', mode: 'exam', score_mode: 'best', max_attempts: 1, wait_min: 0, remind_mins: [10, 5, 1], branch_mode: 'student', display: 'all', shuffle_q: false, shuffle_o: true, allow_back: true } },
  { id: 'kt15', name: 'Kiểm tra 15 phút', desc: 'Bài kiểm tra ngắn, 1 lượt, xem đáp án ngay sau khi nộp.', config: { template: 'kt15', mode: 'exam', score_mode: 'best', max_attempts: 1, wait_min: 0, remind_mins: [5, 1], branch_mode: 'student', display: 'all', shuffle_q: false, shuffle_o: true, allow_back: true } },
  { id: 'kt45', name: 'Kiểm tra 45 phút', desc: 'Bài kiểm tra 1 tiết, 2 lượt, lấy điểm cao nhất.', config: { template: 'kt45', mode: 'exam', score_mode: 'best', max_attempts: 2, wait_min: 0, remind_mins: [10, 5, 1], branch_mode: 'student', display: 'all', shuffle_q: false, shuffle_o: true, allow_back: true } },
  { id: 'custom', name: 'Tùy chỉnh', desc: 'Tự đặt mọi mục.', config: { template: 'custom' } },
];
export const builtinTemplate = id => TEMPLATES.find(t => t.id === id) || null;

/** Chuẩn hóa cấu hình từ client; sai thì throw với thông báo tiếng Việt.
 * legacy = { reveal, max_attempts? }: giá trị cột contests của kỳ thi, dùng
 * khi cấu hình không ghi lượt làm. Thứ tự ưu tiên của max_attempts:
 * cấu hình gửi lên (1..20 hoặc null) → mẫu có sẵn (nếu chọn mẫu) →
 * cột contests → mặc định 1. Mẫu 'custom' không có lượt làm riêng nên
 * cột được dùng — đó là trường hợp R-001 (config: {} + cột 5 → 5). */
const validMax = v => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 20 ? n : null; };
export function normalizeConfig(input = {}, legacy = {}) {
  const d = input && typeof input === 'object' ? input : {};
  const cfg = { ...DEFAULT_CONFIG };
  if (typeof d.template === 'string' && builtinTemplate(d.template)) cfg.template = d.template;
  if (d.mode === 'practice') cfg.mode = 'practice';
  if (['best', 'last', 'avg'].includes(d.score_mode)) cfg.score_mode = d.score_mode;
  // R-001: nhận mọi số nguyên 1..20 (trước đây chỉ 1/2/3 nên 5 rơi về 1);
  // cấu hình không ghi lượt làm thì tôn trọng cột contests.max_attempts.
  if (d.max_attempts === null) cfg.max_attempts = null;
  else if (validMax(d.max_attempts) !== null) cfg.max_attempts = validMax(d.max_attempts);
  else if (legacy.max_attempts === null) cfg.max_attempts = null;
  else if (validMax(legacy.max_attempts) !== null) cfg.max_attempts = validMax(legacy.max_attempts);
  cfg.wait_min = Math.max(0, Math.min(1440, Math.floor(Number(d.wait_min) || 0)));
  if (d.late_min === null || d.late_min === '' || d.late_min === undefined) cfg.late_min = null;
  else cfg.late_min = Math.max(0, Math.min(600, Math.floor(Number(d.late_min) || 0)));
  if (Array.isArray(d.remind_mins)) cfg.remind_mins = [...new Set(d.remind_mins.map(x => Math.floor(Number(x))).filter(x => x > 0 && x <= 600))].sort((a, b) => b - a).slice(0, 5);
  if (d.branch_mode === 'fixed') cfg.branch_mode = 'fixed';
  if (['ICT', 'CS'].includes(d.branch)) cfg.branch = d.branch;
  if (d.branch_by_class && typeof d.branch_by_class === 'object')
    for (const [k, v] of Object.entries(d.branch_by_class)) if (['ICT', 'CS'].includes(v)) cfg.branch_by_class[k] = v;
  if (d.display === 'one') cfg.display = 'one';
  cfg.shuffle_q = d.shuffle_q === true; cfg.shuffle_o = d.shuffle_o !== false; cfg.shuffle_parts = normalizeShuffleParts(d.shuffle_parts); cfg.shuffle_part_order = d.shuffle_part_order === true; cfg.allow_back = d.allow_back !== false;
  for (const k of ['reveal_score', 'reveal_answers', 'reveal_explain', 'reveal_analysis'])
    if (['after', 'closed', 'never'].includes(d[k])) cfg[k] = d[k];
  if (['none', '1/5', '1/3', '1/2', '2/3', 'min'].includes(d.min_submit_mode)) cfg.min_submit_mode = d.min_submit_mode;
  cfg.min_submit_min = Math.max(0, Math.min(600, Math.floor(Number(d.min_submit_min) || 0)));
  cfg.lock_exit = d.lock_exit === true;
  cfg.max_leaves = Math.max(1, Math.min(20, Math.floor(Number(d.max_leaves ?? 3) || 3)));
  cfg.auto_submit_leaves = d.auto_submit_leaves === true;
  // Mẫu có sẵn chỉ điền giá trị mặc định cho các mục chưa được chỉ định.
  // (Mẫu thắng cột contests khi cấu hình không ghi lượt làm — kỳ thi tạo
  // từ mẫu tin-thpt phải là 1 lượt; cột chỉ dùng khi mẫu là 'custom',
  // vì mẫu 'custom' không có max_attempts để điền.)
  if (cfg.template !== 'custom') { const t = builtinTemplate(cfg.template); for (const [k, v] of Object.entries(t.config)) if (d[k] === undefined && k !== 'template') cfg[k] = v; }
  cfg.legacy_reveal = ['after', 'closed', 'never'].includes(legacy.reveal) ? legacy.reveal : 'after';
  return cfg;
}

/** Tính thời gian tối thiểu mới được nộp (ms) dựa trên thời gian thực tế học sinh có. */
export function computeMinSubmitMs(cfg, effectiveDurationMs) {
  if (!cfg || !effectiveDurationMs || effectiveDurationMs <= 0) return 0;
  const m = cfg.min_submit_mode || 'none';
  if (m === 'none') return 0;
  if (m === '1/5') return Math.round(effectiveDurationMs / 5);
  if (m === '1/3') return Math.round(effectiveDurationMs / 3);
  if (m === '1/2') return Math.round(effectiveDurationMs / 2);
  if (m === '2/3') return Math.round((effectiveDurationMs * 2) / 3);
  if (m === 'min') return Math.min(effectiveDurationMs, Math.max(0, Number(cfg.min_submit_min) || 0) * 60000);
  return 0;
}

/** Cấu hình hiệu lực của một kỳ thi (mặc định khi chưa có dòng riêng). */
export function configOf(contest) {
  const row = contest?.id && one('SELECT config FROM contest_config WHERE contest_id=?', contest.id);
  // R-001: cấu hình đã lưu không ghi lượt làm thì lấy theo cột contests.
  const legacy = { reveal: contest?.reveal || 'after', max_attempts: contest?.max_attempts ?? 1 };
  if (!row) { const cfg = { ...DEFAULT_CONFIG, ...legacy && { legacy_reveal: legacy.reveal } }; cfg.max_attempts = contest?.max_attempts ?? 1; return cfg; }
  const cfg = normalizeConfig(JSON.parse(row.config || '{}'), legacy);
  return cfg;
}
export function saveConfig(contestId, cfg) {
  run("INSERT INTO contest_config(contest_id,config,updated) VALUES(?,?,?) ON CONFLICT(contest_id) DO UPDATE SET config=excluded.config,updated=excluded.updated", contestId, JSON.stringify(cfg), Date.now());
}
/** Thời điểm công bố của một mục đã tới chưa (contestClosed = kỳ thi đã đóng). */
export function revealAllowed(cfg, which, contestClosed) {
  const v = cfg?.[which] ?? cfg?.legacy_reveal ?? 'after';
  return v === 'after' ? true : v === 'closed' ? !!contestClosed : false;
}
/** Định hướng áp cho một học sinh: ấn định theo lớp trước, rồi ấn định chung. */
export function branchFor(cfg, userClassIds = []) {
  if (cfg?.branch_mode !== 'fixed') return null;
  for (const id of userClassIds) if (cfg.branch_by_class?.[id]) return cfg.branch_by_class[id];
  return cfg.branch || null;
}
/** Điểm chung cuộc của một học sinh trên một bộ đề, theo chính sách điểm. */
export function finalScore(attempts, mode) {
  const done = (attempts || []).filter(a => a.submitted && a.score !== null && a.score !== undefined);
  if (!done.length) return null;
  if (mode === 'last') return done.sort((a, b) => b.submitted - a.submitted)[0].score;
  if (mode === 'avg') return Math.round(done.reduce((s, a) => s + a.score, 0) / done.length * 100) / 100;
  return Math.max(...done.map(a => a.score));
}

/* ---------- Tự kiểm trước khi giao (Phần 1) ---------- */
export function configProblems(exam, cfg) {
  const qs = JSON.parse(exam.questions || '[]'), g = JSON.parse(exam.groups || '{}');
  const problems = examProblems(qs, g);
  // Danh mục chủ đề thuộc về tính năng bản đồ kiến thức — bảng có thể chưa
  // có (khi bản đồ chưa được đưa vào cây chính): khi đó bỏ qua mục này.
  const hasCatalog = !!one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='k_topics'");
  const topics = hasCatalog ? one('SELECT count(*) n FROM k_topics').n : 0;
  let topicNote = null;
  if (topics > 0) {
    const linked = new Set(all("SELECT item_id FROM k_links WHERE kind='question'").map(r => r.item_id));
    const unlinked = qs.filter(q => !linked.has(q.id)).length;
    if (unlinked) problems.push(`${unlinked}/${qs.length} câu chưa gắn chủ đề/yêu cầu cần đạt`);
  } else topicNote = 'Chưa có danh mục chủ đề/yêu cầu cần đạt — gắn chủ đề sau khi có danh mục.';
  const t = totalPoints(qs, g);
  return { problems, topicNote, total: t.total, equal: t.equal, counts: { questions: qs.length, branches: branches(qs) }, shuffle: shuffleWarnings(qs, cfg) };
}

/* ---------- Chia phần (Phần I / Phần II chung / Phần II định hướng) ---------- */
export const PART_LABELS = { I: 'Phần I', II: 'Phần II · chung', IIb: 'Phần II · định hướng của em' };
export function partOf(q, branch) {
  if (q.type === 'mc') return 'I';
  return q.branch && ['ICT', 'CS'].includes(q.branch) ? 'IIb' : 'II';
}
export function partGroups(questions, branch) {
  const out = [];
  for (const q of questions) { const p = partOf(q, branch); if (!out.some(x => x.part === p)) out.push({ part: p, label: PART_LABELS[p], ids: [] }); out.find(x => x.part === p).ids.push(q.id); }
  return out;
}

/* ---------- Chia đề thành 4 phần theo LOẠI CÂU (Chloe 21:51) ----------
 * Cách nhóm CHÍNH trong cả tạo đề và làm bài, cho mọi môn:
 *   Phần I. Trắc nghiệm khách quan nhiều lựa chọn (mc)
 *   Phần II. Trắc nghiệm đúng/sai (tf)
 *   Phần III. Trắc nghiệm trả lời ngắn (short)
 *   Phần IV. Phần tự luận (essay)
 * Phần không có câu thì không hiện. Nhóm theo định hướng môn Tin (partOf /
 * partGroups ở trên) vẫn giữ nguyên — hai cách nhóm cùng tồn tại: nhóm theo
 * loại câu là nhóm chính, chọn nhánh ICT/CS vẫn như cũ.
 * branch: null = đếm mọi câu (soạn đề); 'ICT'/'CS' = chỉ câu học sinh đó
 * làm; 'max' = câu chung + max(ICT, CS) — dùng cho trang trước khi làm khi
 * học sinh chưa chọn nhánh (cùng cách tính điểm của totalPoints). */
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
    if (branches(qs).length !== 2) return qs.filter(q => q.type === type).length;
    const common = qs.filter(q => q.type === type && !(q.branch && ['ICT', 'CS'].includes(q.branch))).length;
    const ict = qs.filter(q => q.type === type && q.branch === 'ICT').length;
    const cs = qs.filter(q => q.type === type && q.branch === 'CS').length;
    return common + Math.max(ict, cs);
  }
  return activeQs(qs, branch).filter(q => q.type === type).length;
}
function partPoints(g, type, branch) {
  const n = t => Number(g[t] || 0);
  if (branch && ['ICT', 'CS'].includes(branch)) return n(type) + n(type + '_' + branch);
  return n(type) + Math.max(n(type + '_ICT'), n(type + '_CS'));
}
/** Các phần không trống, theo thứ tự I → IV: { part, type, label, short, n, pts }. */
export function typePartGroups(questions, groups, branch = null) {
  const qs = questions || [], g = groups || {}, out = [];
  for (const p of TYPE_PARTS) {
    const n = partCount(qs, p.type, branch);
    if (n) out.push({ part: p.key, type: p.type, label: p.label, short: p.short, n, pts: partPoints(g, p.type, branch) });
  }
  return out;
}

/* ---------- Đảo câu hỏi và đáp án TRONG TỪNG PHẦN (Chloe 21:54) ----------
 * Giáo viên bật/tắt riêng từng phần, riêng đảo câu hỏi (q) và đảo đáp án (o).
 * Chỉ đảo trong phạm vi phần: câu không nhảy sang phần khác; số câu vẫn
 * chạy liên tục qua các phần. Trả lời ngắn và tự luận không có đáp án để đảo.
 * Mặc định: TẮT hết — giữ hành vi đảo đang có của app (shuffle_q=false nên
 * trước đây mặc định không đảo gì cả).
 * shuffle_parts = null (đề cũ, chưa có cài đặt riêng từng phần): giữ đúng
 * hành vi cũ — đảo câu hỏi khi cờ shuffle của bộ đề bật; đảo phương án
 * trắc nghiệm chỉ khi đã đảo câu hỏi; các ý Đúng/Sai không đảo. */
export function normalizeShuffleParts(d) {
  if (!d || typeof d !== 'object') return null;
  const out = {};
  for (const p of TYPE_PARTS) {
    const v = d[p.key];
    out[p.key] = { q: v?.q === true, o: (p.type === 'mc' || p.type === 'tf') ? v?.o === true : false };
  }
  return out;
}
/** Công tắc đảo hiệu lực cho một lượt làm (cfg = cấu hình đã chuẩn hóa hoặc
 * null; setShuffle = cờ shuffle của bộ đề/kỳ thi). */
export function shufflePartsOf(cfg, setShuffle) {
  if (cfg?.shuffle_parts && typeof cfg.shuffle_parts === 'object') {
    const out = {};
    for (const p of TYPE_PARTS) { const v = cfg.shuffle_parts[p.key]; out[p.key] = { q: v?.q === true, o: (p.type === 'mc' || p.type === 'tf') ? v?.o === true : false }; }
    return out;
  }
  const q = !!setShuffle, o = q && (cfg?.shuffle_o ?? true);
  return { I: { q, o }, II: { q, o: false }, III: { q, o: false }, IV: { q, o: false } };
}
/** Có công tắc đảo nào đang bật không (để ghi cờ shuffle của kỳ thi). */
export function anyShuffle(cfg) {
  if (cfg?.shuffle_part_order === true) return true;
  if (cfg?.shuffle_parts && typeof cfg.shuffle_parts === 'object') return Object.values(cfg.shuffle_parts).some(v => v?.q || v?.o);
  return cfg?.shuffle_q === true;
}

/* ---------- Đảo câu nâng cao (Tính năng 3, 28/12) — NÂNG CẤP của đảo theo
 * phần (21:54), không làm lại: vẫn đảo trong từng phần, vẫn lưu thứ tự cố
 * định theo lượt làm trong attempts.ord, vẫn chấm theo mã câu/mã phương án
 * gốc (client lưu chỉ số gốc o.i, grading.mjs so với key.answer gốc).
 * Thêm: (1) khóa vị trí từng câu (q.locked) — câu bị khóa không đổi chỗ,
 * đoạn giữa hai câu khóa đảo độc lập; (2) nhóm đoạn chung (q.stem, hoặc
 * cùng hình q.image) — các câu cùng nhóm đi liền nhau, đúng thứ tự, được
 * đảo như một khối; (3) phương án khóa — "Tất cả các đáp án trên", "Cả A
 * và B", "Không có đáp án đúng"… giữ nguyên vị trí khi đảo phương án;
 * (4) phương án nhắc tới chữ A/B/C/D ("phương án B", "chọn C") thì KHÔNG
 * đảo phương án của câu đó, báo giáo viên; (5) lời giải nhắc tới chữ
 * ("chọn B là đúng") thì báo giáo viên — ở trang kết quả đáp án đúng vẫn
 * hiện ở vị trí mới (thẻ "Đáp án"); (6) đổi thứ tự các phần
 * (cfg.shuffle_part_order, mặc định tắt); tự luận mặc định không đảo. */
const normTxt = s => String(s ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
/** Các mẫu phương án khóa (so trên văn bản đã chuẩn hóa). Chỉ áp cho trắc
 * nghiệm — ý Đúng/Sai là mệnh đề, không có phương án "tất cả". */
const LOCKED_OPTION_RES = [
  /tất cả (các )?(đáp án|phương án|câu trả lời)( trên)?( đều)?( đúng)?/,
  /tất cả đều đúng/, /không có đáp án (nào )?đúng/, /không có phương án (nào )?đúng/,
  /không có câu trả lời đúng/, /^(cả )?a và b( đều đúng)?$/,
  /\ba và b đều đúng\b/, /\ba, ?b đều đúng\b/,
  /all of the above/, /all of these/, /none of the above/, /none of these/,
];
/** Chỉ số các phương án khóa của một câu trắc nghiệm. */
export function lockedOptionIndices(q) {
  if (q?.type !== 'mc' || !Array.isArray(q.options)) return [];
  const out = [];
  q.options.forEach((o, i) => { if (LOCKED_OPTION_RES.some(re => re.test(normTxt(o)))) out.push(i); });
  return out;
}
/** Các chữ A–D mà một đoạn văn bản nhắc tới như "phương án B", "chọn C",
 * "đáp án A", "câu D", "ý B". Trả về mảng chữ đã sắp xếp, rỗng nếu không có. */
const LETTER_REF_RES = [
  /(phương án|đáp án)( đúng)?( là)?\s*:?\s*([a-d])\b/,
  /\b(chọn|option|answer|choice)\s*:?\s*([a-d])\b/, /(câu|ý|statement)\s+([a-d])\b/,
];
export function mentionedLetters(text) {
  const t = normTxt(text), found = new Set();
  for (const re of LETTER_REF_RES) { const m = t.match(new RegExp(re.source, 'g')); if (m) for (const x of m) { const l = x.match(/([a-d])\b\s*$/)?.[1] || x.match(/([a-d])\b/)?.[1]; if (l) found.add(l.toUpperCase()); } }
  return [...found].sort();
}
/** Khóa nhóm đoạn chung của một câu: q.stem do giáo viên đặt (cùng mã =
 * cùng đoạn văn/hình/mã), nếu không có thì cùng hình cũng tính là cùng nhóm. */
export function stemKeyOf(q) {
  const s = String(q?.stem ?? '').trim();
  if (s) return 'stem:' + s;
  if (q?.image) return 'img:' + q.image;
  return null;
}
/** Công tắc đảo hiệu lực khi chỉ có cấu hình (dùng cho cảnh báo trước khi
 * giao — không có cờ shuffle của bộ đề, đề cũ suy từ shuffle_q). */
function effectiveShuffleParts(cfg) {
  if (cfg?.shuffle_parts && typeof cfg.shuffle_parts === 'object') return shufflePartsOf(cfg, false);
  const q = cfg?.shuffle_q === true, o = q && cfg?.shuffle_o !== false;
  return { I: { q, o }, II: { q, o: false }, III: { q, o: false }, IV: { q, o: false } };
}
/** Cảnh báo đảo cho giáo viên trước khi giao (configCheck): mỗi mục
 * { no, qid, kind, letters?, text?, stem? } — no là số thứ tự câu trong đề
 * gốc (đúng thứ tự giáo viên thấy ở trình soạn). Không chặn giao bài. */
export function shuffleWarnings(questions, cfg) {
  const qs = questions || [], sp = effectiveShuffleParts(cfg), out = [];
  qs.forEach((q, idx) => {
    const no = idx + 1, part = typePartOf(q), sw = sp[part];
    if ((q.type === 'mc' || q.type === 'tf') && sw?.o) {
      const locked = new Set(lockedOptionIndices(q));
      if (q.type === 'mc') for (const j of locked) out.push({ no, qid: q.id, kind: 'locked-option', text: q.options[j] });
      const letters = new Set();
      (q.options || []).forEach((o, j) => { if (!locked.has(j)) mentionedLetters(o).forEach(l => letters.add(l)); });
      if (letters.size) out.push({ no, qid: q.id, kind: 'letter-option', letters: [...letters].sort() });
    }
    if (q.explain && (q.type === 'mc' || q.type === 'tf') && sw?.o) {
      const letters = mentionedLetters(q.explain);
      if (letters.length) out.push({ no, qid: q.id, kind: 'letter-explain', letters });
    }
  });
  // Cùng mã đoạn nhưng không liền nhau: chỉ giữ thứ tự trong từng đoạn.
  const runs = new Map(); let prev = null;
  qs.forEach((q, idx) => {
    const k = stemKeyOf(q);
    if (!k) { prev = null; return; }
    if (k !== prev) { runs.set(k, (runs.get(k) || 0) + 1); prev = k; }
  });
  for (const [k, n] of runs) {
    if (n < 2) continue;
    const i = qs.findIndex(q => stemKeyOf(q) === k), q = qs[i];
    if (effectiveShuffleParts(cfg)[typePartOf(q)]?.q) out.push({ no: i + 1, qid: q.id, kind: 'stem-split', stem: k.slice(5) });
  }
  return out;
}
const mixArr = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[a[i], a[j]] = [a[j], a[i]]; } return a; };
/** Đảo một đoạn câu không bị khóa chặn: các khối cùng đoạn chung đi như một
 * khối (giữ thứ tự trong khối), các câu lẻ đảo tự do. */
function shuffleSegment(seg) {
  if (seg.length < 2) return [...seg];
  const units = [];
  for (let i = 0; i < seg.length;) {
    const k = stemKeyOf(seg[i]);
    if (!k) { units.push([seg[i]]); i++; continue; }
    const run = [seg[i]]; let j = i + 1;
    while (j < seg.length && stemKeyOf(seg[j]) === k) { run.push(seg[j]); j++; }
    units.push(run); i = j;
  }
  return mixArr(units).flat();
}
/** Đảo câu hỏi trong một phần: câu khóa giữ đúng vị trí, đoạn giữa hai câu
 * khóa đảo độc lập (khối đoạn chung không bị câu khóa chẻ đôi). */
function shufflePartQuestions(part, sw) {
  if (!sw?.q || part.length < 2) return [...part];
  const out = [];
  let seg = [];
  const flush = () => { out.push(...shuffleSegment(seg)); seg = []; };
  for (const q of part) { if (q.locked === true) { flush(); out.push(q); } else seg.push(q); }
  flush();
  return out;
}
/** Thứ tự hiển thị các phương án của một câu (mảng chỉ số gốc theo vị trí
 * hiện): phương án khóa giữ nguyên vị trí; câu có phương án nhắc tới chữ
 * thì không đảo (trả null = giữ nguyên); ít hơn 2 phương án đảo được cũng
 * giữ nguyên. Trả null khi thứ tự không đổi. */
function shuffleOptions(q) {
  const n = (q.options || []).length;
  if (n < 2) return null;
  const locked = new Set(q.type === 'mc' ? lockedOptionIndices(q) : []);
  const hasLetter = (q.options || []).some((o, j) => !locked.has(j) && mentionedLetters(o).length > 0);
  if (hasLetter) return null;
  const movable = [...Array(n).keys()].filter(i => !locked.has(i));
  if (movable.length < 2) return null;
  const perm = mixArr(movable), out = [...Array(n).keys()];
  let k = 0;
  for (let pos = 0; pos < n; pos++) { if (locked.has(pos)) continue; out[pos] = perm[k++]; }
  return out.every((v, i) => v === i) ? null : out;
}
/** Thứ tự làm bài của một lượt: { q: [id câu theo thứ tự hiện], o: { qid:
 * [chỉ số gốc theo vị trí hiện] }, po: [thứ tự các phần, vd ['II','I']] }.
 * Thứ tự này lưu vào attempts.ord nên mỗi học sinh cố định một thứ tự —
 * tải lại trang hay đổi máy vẫn như cũ (begin trả lại lượt đang mở). */
export function shuffleAttemptOrder(questions, branch, cfg, setShuffle) {
  const sp = shufflePartsOf(cfg, setShuffle);
  const qs = activeQs(questions || [], branch);
  const present = TYPE_PARTS.map(p => p.key).filter(k => qs.some(q => typePartOf(q) === k));
  const po = cfg?.shuffle_part_order === true ? mixArr(present) : present;
  const o = {}, qIds = [];
  for (const key of po) {
    const part = qs.filter(q => typePartOf(q) === key);
    for (const q of shufflePartQuestions(part, sp[key])) {
      qIds.push(q.id);
      if ((q.type === 'mc' || q.type === 'tf') && sp[key]?.o) { const p = shuffleOptions(q); if (p) o[q.id] = p; }
    }
  }
  return { q: qIds, o, po };
}

/* ---------- Cơ chế 5 trạng thái câu — DÙNG CHUNG với agent "màu trạng thái câu" (Phần B) ----------
 * Trạng thái trong phòng thi: unseen (chưa xem) / blank (đã xem, để trống) /
 * part (làm dở — Đúng/Sai mới trả lời một phần) / done (đã làm) + flagged
 * (đánh dấu, là lớp phủ riêng). Phía client, take() trong public/js/exam.js
 * đã có statusOf() với đúng logic này (hợp nhất seen máy chủ + localStorage);
 * hàm dưới đây là bản phía máy chủ, dùng cho giám sát/phân tích/kiểm thử.
 * Điểm giao nhau để hợp nhất: nếu Phần B đổi quy tắc (ví dụ: ngưỡng "đã xem"),
 * sửa cả hai chỗ, giữ tên trạng thái và thứ tự ưu tiên flag > done > part >
 * blank > unseen. */
/* ---------- Làm đề (Phần 2+3): thang điểm viết bằng lời + số câu theo nhánh ----------
 * Bản sao phía máy chủ của LD.scaleWords (public/js/lamde.js): giữ hai bên
 * đồng bộ câu chữ. Dùng ở trang trước khi làm để học sinh thấy thang điểm
 * và số câu thực làm trước khi chọn nhánh. */
const fmtNum = n => { const v = Math.round(Number(n) * 1000) / 1000; return String(v).replace('.', ','); };
const TN = { mc: 'trắc nghiệm', tf: 'Đúng/Sai', short: 'trả lời ngắn', essay: 'tự luận' };
export function scaleWordsSrv(questions, groups, branch = null) {
  questions = Array.isArray(questions) ? questions : []; groups = groups || {};
  const gkey = q => q.type + (q.branch && ['ICT', 'CS'].includes(q.branch) ? '_' + q.branch : '');
  const byType = {};
  for (const q of questions) {
    if (branch && q.branch && ['ICT', 'CS'].includes(q.branch) && q.branch !== branch) continue;
    const k = gkey(q); byType[k] = byType[k] || { type: q.type, branch: (q.branch && q.branch !== 'common') ? q.branch : null, n: 0, pts: Number(groups[k] || 0) };
    byType[k].n++;
  }
  const parts = Object.values(byType).filter(x => x.n && x.pts > 0).map(x => `mỗi câu ${TN[x.type]}${x.branch ? ` (${x.branch === 'ICT' ? 'Tin học ứng dụng' : 'Khoa học máy tính'})` : ''} ${fmtNum(x.pts / x.n)} điểm`);
  return `Thang điểm 10${parts.length ? ': ' + parts.join(', ') : ''}.`;
}
/** Số câu học sinh thực làm: tổng + theo từng nhánh (dùng activeQs của grading). */
export function branchCounts(questions) {
  questions = Array.isArray(questions) ? questions : [];
  return { total: questions.length, ICT: activeQs(questions, 'ICT').length, CS: activeQs(questions, 'CS').length };
}
export function qState(q, saved, seenIds, flagged) {
  if (flagged) return 'flag';
  const v = saved?.[q.id];
  if (q.type === 'mc' ? Number.isInteger(v) : q.type === 'tf' ? Array.isArray(v) && v.some(x => typeof x === 'boolean') : !!String(v ?? '').trim()) {
    if (q.type === 'tf' && Array.isArray(v) && v.filter(x => typeof x === 'boolean').length < 4) return 'part';
    return 'done';
  }
  return seenIds?.has(q.id) ? 'blank' : 'unseen';
}
export function qStates(questions, saved, seen, flags) {
  const seenIds = new Set(seen || []), flagSet = new Set(flags || []);
  const counts = { unseen: 0, blank: 0, part: 0, done: 0, flag: 0 };
  const byId = {};
  for (const q of questions) { const s = qState(q, saved, seenIds, flagSet.has(q.id)); byId[q.id] = s; counts[s]++; }
  return { byId, counts };
}
/** Trạng thái câu trong trang kết quả: blank (bỏ trống) khác wrong (sai). */
export function resultState(pct, given, pending) {
  if (pending) return 'pending';
  if (given === null || given === undefined || given === '') return 'blank';
  if (pct === 100) return 'correct';
  if (pct > 0) return 'partial';
  return 'wrong';
}

/* ---------- Migration (Phần 1) ----------
 * Sao lưu: trước khi tạo bảng/cột mới, chạy runBackup(true) một lần (sao lưu
 * toàn bộ data/edumax.db + tệp đính kèm vào data/backups/) — NHƯNG chỉ khi
 * DB đã có dữ liệu thật. Trên DB mới tinh (chưa có tài khoản nào) migrate
 * chạy ở import, trước khi tạo quản trị đầu tiên: runBackup(true) sẽ ghi đè
 * bản sao lưu hôm nay bằng DB rỗng, rồi maybeDailyBackup() thấy đã có bản
 * hôm nay nên bỏ qua — dữ liệu thật tạo trong ngày không được sao lưu, và
 * khôi phục "hôm nay" chỉ ra DB rỗng. Bỏ qua sao lưu khi DB trống: không có
 * gì để mất, và sao lưu hằng ngày sẽ tạo bản thật khi đã có dữ liệu.
 * Lặp lại được: các lệnh CREATE TABLE IF NOT EXISTS / ALTER có kiểm tra
 * pragma nên lần chạy sau không sao lưu, không tạo lại. */
export function migrateExamConfig() {
  // Tên bảng là hằng nội bộ, không phải dữ liệu người dùng.
  const has = (t, c) => !!one(`SELECT 1 FROM pragma_table_info('${t}') WHERE name='${c}'`);
  const need = !one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='contest_config'") || !one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='exam_templates'") || !has('attempts', 'config');
  if (!need) return { backedUp: false };
  let users = 0;
  try { users = one("SELECT count(*) n FROM users")?.n ?? 0; } catch { users = 0; }
  if (users > 0) runBackup(true);
  run(`CREATE TABLE IF NOT EXISTS contest_config(contest_id TEXT PRIMARY KEY, config TEXT NOT NULL, updated INTEGER)`);
  run(`CREATE TABLE IF NOT EXISTS exam_templates(id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, config TEXT NOT NULL, created INTEGER)`);
  if (!has('attempts', 'config')) run(`ALTER TABLE attempts ADD COLUMN config TEXT`);
  return { backedUp: users > 0 };
}
