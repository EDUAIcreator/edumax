// Phòng chấm (phần B, 28/12) — gợi ý điểm của máy cho câu tự luận.
//
// NGUYÊN TẮC: máy chỉ GỢI Ý, giáo viên duyệt mới thành điểm thật. Gợi ý ở đây
// là phép tính theo từ khóa minh bạch, không phải AI: đếm từ khóa trong hướng dẫn chấm
// (hoặc lời giải) có mặt trong bài làm của học sinh, rồi đổi tỉ lệ phủ thành
// điểm theo bước 0,25. Không có hướng dẫn chấm → không gợi ý (null), giáo
// viên tự chấm. Bài để trống → gợi ý 0. Mọi con số trả về đều kèm danh sách
// từ khóa khớp/thiếu để giáo viên tự xét, không tin mù.
const STOP = new Set(('và hoặc là của cho với trong khi các một những đã sẽ được không có thể này đó thì mà từ đến về như sau trước sau nếu nên hãy vì bởi tại theo giữa qua lại lên xuống ra vào thì là bị được hãy cứ mỗi từng nào đâu gì ai khi mà rồi nữa cũng chỉ còn lại đã đang sẽ vừa mới ngay cả chỉ vì do nên').split(' '));
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
/** Từ khóa từ một đoạn hướng dẫn: từ dài ≥ 3 ký tự, bỏ từ dừng, giữ dạng gốc
 *  (có dấu) để hiển thị và dạng chuẩn hóa để so khớp. */
export function guideKeywords(text) {
  const seen = new Map();
  for (const w of String(text || '').split(/[^A-Za-zÀ-ỹ0-9_]+/)) {
    const n = norm(w);
    if (n.length < 3 || STOP.has(n) || /^\d+$/.test(n)) continue;
    if (!seen.has(n)) seen.set(n, w);
  }
  return [...seen.entries()].map(([n, orig]) => ({ n, orig }));
}
/** Gợi ý điểm cho một câu tự luận. Trả null khi không đủ dữ kiện (không có
 *  hướng dẫn chấm/lời giải, hoặc hướng dẫn quá ngắn để trích từ khóa).
 *  { points, coverage, matched[], missing[], basis } — matched/missing là
 *  từ gốc (có dấu) để hiển thị. */
export function suggestEssay(q, answerText, max) {
  const text = String(answerText ?? '').trim();
  if (!text) return { points: 0, coverage: 0, matched: [], missing: [], basis: 'blank' };
  const src = q.guide || q.explain || '';
  const kws = guideKeywords(src);
  if (kws.length < 3) return null;
  const have = new Set(String(text).split(/[^A-Za-zÀ-ỹ0-9_]+/).map(norm).filter(Boolean));
  const matched = [], missing = [];
  for (const k of kws) (have.has(k.n) ? matched : missing).push(k.orig);
  const coverage = matched.length / kws.length;
  const points = Math.min(max, Math.round(max * coverage * 4) / 4);
  return { points, coverage: Math.round(coverage * 100) / 100, matched: matched.slice(0, 12), missing: missing.slice(0, 12), basis: 'keywords' };
}
/** Tính điểm từng ý đã chọn (cho phép chưa chọn đủ — nháp dở vẫn lưu được).
 *  Ném lỗi nếu mức không thuộc bảng. Trả {total (xu), per, complete}. */
export function scoreRubricPartial(rubric, picked) {
  const per = [];
  for (const c of rubric.criteria) {
    const id = picked?.[c.id];
    if (id === undefined || id === null) continue;
    const lv = c.levels.find(l => l.id === id);
    if (!lv) throw new Error(`Mức đã chọn không thuộc tiêu chí “${c.title}”.`);
    per.push({ criterionId: c.id, levelId: lv.id, pts: lv.pts });
  }
  return { total: per.reduce((a, p) => a + p.pts, 0), per, complete: per.length === rubric.criteria.length };
}
/** Điểm hợp lệ cho ô gõ tay: số, 0..max, tối đa 2 chữ số thập phân. */
export function validPoints(p, max) {
  const n = Number(p);
  if (!Number.isFinite(n) || n < 0 || n > max + 1e-9) return null;
  return Math.round(n * 100) / 100;
}
/** Các nút điểm nhanh 0,25 cho một câu (tối đa max): 0; 0,25; 0,5… tới max.
 *  Câu trên 4 điểm thì nút thưa 0,5 để hàng nút không tràn (ô gõ tay vẫn
 *  nhận mọi giá trị 0,25). */
export function quickSteps(max) {
  const step = max > 4 ? 0.5 : 0.25, out = [];
  for (let v = 0; v <= max + 1e-9; v = Math.round((v + step) * 100) / 100) out.push(v);
  if (out[out.length - 1] !== max) out.push(max);
  return out;
}
