// Mức nắm vững của một yêu cầu cần đạt, tính từ các câu học sinh đã làm.
//
// Mỗi câu trả lời có một điểm số s (0–1) và một trọng số w:
//   w = trọng số mới × trọng số khó.
//   - Mới: câu làm trong 7 ngày qua tính 1; 7–30 ngày tính 0,7; quá 30 ngày
//     tính 0,4. Câu gần đây phản ánh đúng khả năng hiện tại hơn.
//   - Khó: mức độ gắn cho câu — Nhận biết tính 1; Thông hiểu tính 1,25;
//     Vận dụng tính 1,5. Làm đúng câu khó đáng giá hơn câu dễ.
// Điểm có trọng số W = tổng(w×s) / tổng(w). Dưới 5 câu thì không kết luận:
// luôn là "Chưa đủ dữ liệu". Từ 5 câu trở lên:
//   W >= 0,8 → Đã vững; W >= 0,6 → Đang tiến bộ; còn lại → Cần ôn thêm.
// Mức này CHỈ dùng để gợi ý việc học và nhóm ôn tập, không tính điểm chính
// thức và không hiện trong sổ điểm.
export const LEVELS = {
  1: { label: 'Nhận biết', w: 1 },
  2: { label: 'Thông hiểu', w: 1.25 },
  3: { label: 'Vận dụng', w: 1.5 },
};
export const STATE_LABEL = {
  none: 'Chưa đủ dữ liệu',
  weak: 'Cần ôn thêm',
  growing: 'Đang tiến bộ',
  solid: 'Đã vững',
};
export function recencyWeight(ageDays) {
  const a = Math.max(0, ageDays);
  if (a < 7) return 1;
  if (a <= 30) return 0.7;
  return 0.4;
}
const levelW = l => LEVELS[l]?.w || 1;
/** answers: [{score: 0..1, at: ms, level: 1..3}]. */
export function masteryOf(answers, nowMs = Date.now()) {
  const n = answers.length;
  if (n < 5) return { n, weighted: null, state: 'none' };
  let sw = 0, s = 0;
  for (const a of answers) {
    const w = recencyWeight((nowMs - a.at) / 864e5) * levelW(a.level);
    sw += w; s += w * a.score;
  }
  const weighted = s / sw;
  return { n, weighted, state: weighted >= 0.8 ? 'solid' : weighted >= 0.6 ? 'growing' : 'weak' };
}
/** Câu giải thích ngắn để hiện trên giao diện, học sinh đọc là hiểu. */
export function explainMastery(m) {
  if (m.state === 'none') return `Mới làm ${m.n}/5 câu — cần làm thêm ít nhất ${5 - m.n} câu nữa mới kết luận được.`;
  const pct = Math.round(m.weighted * 100);
  return `Đã làm ${m.n} câu · đúng có trọng số ${pct}% · câu gần đây và câu khó được tính nặng hơn.`;
}
