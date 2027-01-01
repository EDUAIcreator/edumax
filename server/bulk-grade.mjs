// Chấm hàng loạt theo máy gợi ý — PHẦN 2 (30/12).
// Máy chỉ GỢI Ý điểm theo từ khóa minh bạch (suggestEssay hiện có); giáo viên
// duyệt mới thành điểm thật. Module này KHÔNG lưu gì: preview chỉ đọc, duyệt
// đi qua writeGradeDraft + approveDraftList trong api.mjs (nháp → duyệt).
// Phụ thuộc: classifyNearEmpty từ server/nearEmpty.mjs của P1 (trong cây làm
// việc này đang là bản thay thế tối thiểu chỉ để test — xem file đó).
// scoringAttemptOf: lượt tính điểm duy nhất của một học sinh trên một kỳ thi
// (best/last theo cài đặt kỳ thi; bài tự luận riêng lấy vòng nộp mới nhất —
// đã có sẵn trong roomWork/gradeStateOfEssay, không cần hàm riêng ở đây).
import { one, all } from './db.mjs';
import { suggestEssay, guideKeywords } from './grade-room.mjs';
import { classifyNearEmpty } from './nearEmpty.mjs';
import { configOf } from './exam-config.mjs';

const fold = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
/** Khóa nhóm bài giống hệt: gấp không dấu + nén khoảng trắng + thường hoá. */
export const identicalKey = answerText => fold(answerText).replace(/\s+/g, ' ').trim();
const IMAGES_OF = v => typeof v === 'string' ? [...v.matchAll(/!\[.*?\]\(\/file\/([\w-]+)\)/g)].map(m => m[1]) : [];
const stripImages = t => String(t ?? '').replace(/!\[.*?\]\(.*?\)/g, ' ');
const HAS_FORMULA = t => /\$[^$\n]{1,200}\$|\\ce\s*\{|\\(frac|sqrt|sum|prod|int|lim|log|sin|cos|tan|pi|Delta|alpha|beta|theta)\b/.test(t);
const HAS_CODE = t => /```/.test(t) || /(^|\n)[ \t]{2,}\S/.test(t) || /(^|\n)\s*(def |class |import |from \w+ import |print\(|input\(|for \s+\w+\s+in\s|while\s|if\s+.+:\s*$|return\s+\S|elif\s|else:)/m.test(t);
const EXCERPT_LEN = 120;

/** Lượt tính điểm của một học sinh trên một kỳ thi: best → lượt có điểm
 *  (score, chưa có thì auto) cao nhất, hòa thì lượt nộp sau; last/avg →
 *  lượt nộp sau cùng (avg cần mọi lượt, nhưng Chờ chấm chỉ hiện một lượt
 *  đại diện — lấy lượt mới nhất). Chỉ xét lượt đã nộp. Trả null nếu chưa có. */
export function scoringAttemptOf(contestId, userId) {
  const rows = all(`SELECT a.* FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.user_id=? AND a.kind='contest' AND a.submitted IS NOT NULL ORDER BY a.submitted`, contestId, userId);
  if (!rows.length) return null;
  if (rows.length === 1) return rows[0];
  const c = one('SELECT * FROM contests WHERE id=?', contestId);
  const mode = configOf(c)?.score_mode || 'best';
  if (mode === 'last' || mode === 'avg') return rows[rows.length - 1];
  const val = a => (a.score ?? a.auto ?? null);
  let best = rows[0];
  for (const r of rows.slice(1)) {
    const bv = val(best), rv = val(r);
    if (rv !== null && (bv === null || rv > bv || (rv === bv && r.submitted > best.submitted))) best = r;
  }
  return best;
}

/** Phân loại một bài làm cho một câu: gợi ý điểm + nhóm.
 *  q: {id, text, guide?, explain?}; answerText: đáp án thô (kèm ảnh dạng
 *  markdown ![...](/file/<id>)); max: điểm tối đa câu.
 *  Trả { points|null, confidence: 'high'|'medium'|'low', group, nearEmpty,
 *  needsReview, reasons[], evidence[], matched[], missing[], basis,
 *  answerExcerpt, hasImage, hasFormula, hasCode }.
 *  Nhóm: 'high' | 'medium' | 'low' | 'nearEmpty' | 'needsReview'.
 *  - nearEmpty: classifyNearEmpty → gợi ý 0, chọn sẵn.
 *  - needsReview: có ảnh / công thức / chương trình / giống bất thường với
 *    hướng dẫn (khớp TẤT CẢ từ khóa của hướng dẫn VÀ bài dài gấp ≥3 lần
 *    hướng dẫn → nghi chép lại hướng dẫn). Gợi ý điểm (nếu có) vẫn giữ
 *    để giáo viên tham khảo, nhưng KHÔNG chọn sẵn.
 *  - high/medium/low theo độ phủ từ khóa của suggestEssay: ≥0,8 cao;
 *    ≥0,5 vừa; còn lại thấp. Không có hướng dẫn → không gợi ý (null),
 *    nhóm 'low', giáo viên tự chấm. */
export function classifyItem({ q, answerText, max }) {
  const raw = String(answerText ?? '');
  const text = stripImages(raw).trim();
  const images = IMAGES_OF(raw);
  const hasImage = images.length > 0, hasFormula = HAS_FORMULA(text), hasCode = HAS_CODE(text);
  const excerpt = text.slice(0, EXCERPT_LEN) + (text.length > EXCERPT_LEN ? '…' : '');
  const guide = q.guide || q.explain || '';
  const base = { answerExcerpt: excerpt, hasImage, hasFormula, hasCode, nearEmpty: false, needsReview: false, reasons: [], evidence: [], matched: [], missing: [], basis: 'keywords' };
  const ne = classifyNearEmpty(text, q.text || '');
  if (ne.nearEmpty) return { ...base, points: 0, confidence: 'high', group: 'nearEmpty', nearEmpty: true, reasons: ['near-empty:' + ne.reason], basis: 'near-empty' };
  if (!text && hasImage) return { ...base, points: null, confidence: 'low', group: 'needsReview', needsReview: true, reasons: ['image-only'], basis: 'image-only' };
  const sugg = suggestEssay({ guide: q.guide, explain: q.explain }, text, max);
  const kws = guideKeywords(guide);
  // Nghi chép hướng dẫn: khớp hết từ khóa VÀ bài dài gấp ≥3 lần hướng dẫn.
  const suspicious = kws.length >= 3 && sugg && sugg.matched.length >= kws.length && text.length >= 3 * guide.length;
  const reasons = [];
  if (hasImage) reasons.push('image');
  if (hasFormula) reasons.push('formula');
  if (hasCode) reasons.push('code');
  if (suspicious) reasons.push('guide-copy');
  if (sugg === null) {
    if (reasons.length) return { ...base, points: null, confidence: 'low', group: 'needsReview', needsReview: true, reasons, basis: 'no-guide' };
    return { ...base, points: null, confidence: 'low', group: 'low', basis: 'no-guide' };
  }
  const confidence = sugg.coverage >= 0.8 ? 'high' : sugg.coverage >= 0.5 ? 'medium' : 'low';
  const group = reasons.length ? 'needsReview' : confidence;
  return { ...base, points: sugg.points, confidence, group, needsReview: reasons.length > 0, reasons, evidence: sugg.matched, matched: sugg.matched, missing: sugg.missing, basis: sugg.basis };
}

/** Gán nhóm giống hệt cho danh sách item đã phân loại: cùng qid + cùng
 *  identicalKey của đáp án (đã có chữ) → chung identicalGroupId
 *  ('q:<qid>:<key>'), identicalCount = số bài trong nhóm. Bài trống/không
 *  có chữ không gộp (mỗi bài một nhóm riêng). Trả list mới (không sửa list cũ). */
export function groupBulkItems(items) {
  const seen = new Map();
  return items.map(it => {
    const key = identicalKey(it.answerText || '');
    if (!key || it.group === 'nearEmpty') return { ...it, identicalGroupId: null, identicalCount: 1 };
    const gk = it.qid + ':' + key;
    let g = seen.get(gk);
    if (!g) { g = { id: gk, count: 0, members: [] }; seen.set(gk, g); }
    g.count++; g.members.push(it);
    return { ...it, identicalGroupId: gk, identicalCount: g.count, _grp: g };
  }).map(it => {
    if (!it._grp) return it;
    const { _grp, ...rest } = it;
    return { ...rest, identicalCount: _grp.count };
  });
}

/** Tóm tắt: phân bổ điểm gợi ý + điểm trung bình + số lượng từng nhóm.
 *  rows: item đã phân loại (có .points, .group). distribution: [{points, n}]
 *  theo điểm gợi ý (làm tròn 2 chữ số), chỉ tính bài có gợi ý. avg: trung
 *  bình điểm gợi ý (null khi không có bài nào có gợi ý). */
export function summarizeBulk(rows) {
  const groups = { high: 0, medium: 0, low: 0, nearEmpty: 0, needsReview: 0 };
  const dist = new Map(); let sum = 0, n = 0;
  for (const r of rows) {
    if (groups[r.group] !== undefined) groups[r.group]++;
    if (typeof r.points === 'number') {
      const k = Math.round(r.points * 100) / 100;
      dist.set(k, (dist.get(k) || 0) + 1);
      sum += r.points; n++;
    }
  }
  return { groups, distribution: [...dist.entries()].sort((a, b) => a[0] - b[0]).map(([points, n]) => ({ points, n })), avg: n ? Math.round((sum / n) * 100) / 100 : null, total: rows.length };
}

/** Chọn ngẫu nhiên n phần tử có seed (mulberry32) để test lặp lại được.
 *  rows ít hơn n thì trả hết. Không sửa mảng gốc. */
export function pickTrial(rows, n, seed) {
  const list = [...rows];
  let s = (seed >>> 0) || 1;
  const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1));[list[i], list[j]] = [list[j], list[i]]; }
  return list.slice(0, Math.max(0, n));
}
