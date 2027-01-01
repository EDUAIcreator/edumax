// Phân loại bài làm gần như bỏ trống — DÙNG CHUNG với đội rà soát (mục 14).
// Không phụ thuộc module nào khác để đội rà soát import trực tiếp.
// classifyNearEmpty(answerText, questionText) → { nearEmpty, reason }
// reason ∈ 'blank' | 'code-skeleton' | 'copied-question' | 'too-short' | null.
// (Tự chứa hàm fold riêng — 1 dòng — để tránh import vòng với suggest.mjs.)
const fold = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
const foldTokens = s => fold(s).split(/[^a-z0-9_]+/).filter(Boolean);

const CODE_FRAME = /^\s*(def\s+\w+\s*\(.*\)\s*:|class\s+\w+.*:|for\s+.+:\s*|while\s+.+:\s*|if\s+.+:\s*|elif\s+.+:\s*|else\s*:\s*|try\s*:\s*|except.*:\s*|return\b.*|print\s*\(.*\)|input\s*\(.*\)|pass\s*$|#.*)$/;
const CODE_FRAME_TOKENS = new Set(['def', 'class', 'for', 'while', 'if', 'elif', 'else', 'try', 'except', 'return', 'print', 'input', 'pass', 'import', 'from']);

export function classifyNearEmpty(answerText, questionText = '') {
  const raw = String(answerText ?? '');
  const stripped = raw.replace(/!\[.*?\]\(.*?\)/g, ' ').trim();
  if (!stripped) return { nearEmpty: true, reason: 'blank' };
  const compact = stripped.replace(/\s+/g, '');
  // Chỉ còn khung mã: mọi dòng đều là dòng khung (def/if/for/.../print/return).
  const lines = stripped.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length && lines.every(l => CODE_FRAME.test(l))) return { nearEmpty: true, reason: 'code-skeleton' };
  const toks = foldTokens(stripped);
  const contentToks = toks.filter(t => !CODE_FRAME_TOKENS.has(t));
  // Khung mã rời rạc (vd 'def (): pass'): chỉ vài token nội dung, còn lại
  // toàn token khung mã — kiểm tra TRƯỚC 'too-short', vì bài này ngắn nên
  // kiểm tra độ dài sẽ chặn trước và gắn nhầm nhãn 'too-short' (nhóm vẫn
  // là nearEmpty, nhưng nhãn 'code-skeleton' mới đúng bản chất để giáo viên
  // xem nhanh; đội chấm hàng loạt P2 cũng kỳ vọng nhãn này).
  if (contentToks.length <= 3 && toks.length - contentToks.length >= toks.length - 3 && /def|for|while|if|print|return/.test(fold(stripped))) {
    return { nearEmpty: true, reason: 'code-skeleton' };
  }
  if (compact.length < 12 || toks.length < 3) return { nearEmpty: true, reason: 'too-short' };
  // Chép lại đề: Jaccard token ≥0,8, hoặc bài làm là chuỗi con của đề (hoặc
  // ngược lại với tỉ lệ độ dài tương ứng).
  const q = String(questionText || '').trim();
  if (q) {
    const qToks = new Set(foldTokens(q));
    const aSet = new Set(toks);
    const inter = [...aSet].filter(t => qToks.has(t)).length;
    const union = new Set([...aSet, ...qToks]).size;
    if (union && inter / union >= 0.8) return { nearEmpty: true, reason: 'copied-question' };
    const aFold = fold(stripped), qFold = fold(q);
    if ((aFold.length >= 12 && qFold.includes(aFold)) || (qFold.length >= 12 && aFold.includes(qFold) && aFold.length / qFold.length >= 0.8)) {
      return { nearEmpty: true, reason: 'copied-question' };
    }
  }
  return { nearEmpty: false, reason: null };
}
