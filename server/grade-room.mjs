// Phòng chấm (phần B, 28/12) — gợi ý điểm của máy cho câu tự luận.
//
// NGUYÊN TẮC: máy chỉ GỢI Ý, giáo viên duyệt mới thành điểm thật. Gợi ý ở đây
// là phép tính theo từng ý trong hướng dẫn chấm (server/suggest.mjs): tách
// hướng dẫn thành ý kèm điểm, khớp từ khóa từng ý, kèm đoạn chứng minh và
// mức chắc chắn — không phải AI, không gửi bài làm ra ngoài. Không có hướng
// dẫn chấm → không gợi ý (null), giáo viên tự chấm. Bài để trống → gợi ý 0.
// Bài chỉ là khung mã → không tự cho điểm (null), xếp "Cần xem".
import { suggestPoints, fold as foldShared, isStopWord } from './suggest.mjs';
const norm = foldShared;
/** Từ khóa từ một đoạn hướng dẫn: từ dài ≥ 2 ký tự, bỏ từ dừng, giữ dạng gốc
 *  (có dấu) để hiển thị và dạng chuẩn hóa để so khớp. */
export function guideKeywords(text) {
  const seen = new Map();
  for (const w of String(text || '').split(/[^A-Za-zÀ-ỹ0-9_]+/)) {
    const n = norm(w);
    if (n.length < 2 || isStopWord(w) || /^\d+$/.test(n)) continue;
    if (!seen.has(n)) seen.set(n, w);
  }
  return [...seen.entries()].map(([n, orig]) => ({ n, orig }));
}
/** Gợi ý điểm cho một câu tự luận — GIỮ NGUYÊN tên/chữ ký (gradeRoom đang
 *  gọi). Cài lại trên suggestPoints: trả đủ trường cũ {points, coverage,
 *  matched, missing, basis} CỘNG thêm {perPoint, confidence, nearEmpty,
 *  needsReview, evidence}. guidePoints (đã lưu) truyền qua tham số thứ 4.
 *  Trả null khi không đủ dữ kiện (không có hướng dẫn chấm, hoặc bài chỉ là
 *  khung mã — xem suggestPoints). */
export function suggestEssay(q, answerText, max, guidePoints) {
  const r = suggestPoints(q, answerText, max, guidePoints);
  if (r.total === null) return null;
  const matched = [...new Set(r.perPoint.flatMap(p => p.matchedTerms))].slice(0, 12);
  return {
    points: r.total,
    // coverage = TỈ LỆ PHỦ TỪ KHÓA (nghĩa cũ): để classifyItem (chấm hàng
    // loạt P2) dùng ngưỡng ≥0,8 Cao / ≥0,5 Vừa và phòng chấm hiện "từ khóa
    // X%". Tỉ lệ điểm đạt xem qua points/max, không dùng coverage nữa.
    // (P1 từng đổi coverage thành tỉ lệ điểm: MEDIUM 2/2,5 = 0,8 bị xếp
    // Cao sai — làm tròn bước 0,25 đẩy 0,78 lên đúng ngưỡng 0,8.)
    coverage: typeof r.keywordCoverage === 'number' ? r.keywordCoverage : (r.max ? Math.round((r.total / r.max) * 100) / 100 : 0),
    matched,
    missing: missingOf(r),
    basis: r.basis,
    perPoint: r.perPoint, confidence: r.confidence, nearEmpty: r.nearEmpty,
    needsReview: r.needsReview,
    evidence: [...new Set(r.perPoint.flatMap(p => p.evidence))].slice(0, 6),
  };
}
/** Từ khóa còn thiếu: vài từ đầu của các ý chưa đạt (tối đa 12) — chỉ để
 *  hiển thị, giáo viên xem chi tiết từng ý trong perPoint. Đường fallback
 *  (guide không tách mốc) có sẵn danh sách từ khóa của ý → thiếu = từ khóa
 *  chưa khớp. */
function missingOf(r) {
  const out = [];
  for (const p of r.perPoint) {
    if (p.keywords) {
      // Đường fallback (guide không tách mốc): thiếu = từ khóa chưa khớp,
      // kể cả khi ý đã đạt một phần — như hành vi cũ.
      out.push(...p.keywords.filter(k => !(p.matchedTerms || []).includes(k)));
    } else if (!p.met) {
      out.push(...p.text.split(/[^A-Za-zÀ-ỹ0-9_]+/).filter(w => w.length >= 2).slice(0, 4));
    }
  }
  return [...new Set(out)].slice(0, 12);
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
