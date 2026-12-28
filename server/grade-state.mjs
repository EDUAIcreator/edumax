// Trạng thái chấm DUY NHẤT (Chờ chấm C, 28/12) — dùng chung cho Chờ chấm,
// thẻ lớp, Tổng quan, menu, giám sát, phòng chấm và trang Hôm nay.
// Mọi nơi gọi gradeStateOf*() thay vì tự suy ra từ score === null hay
// graded=0. Xem giải thích quy tắc ở essayStateOf() bên dưới.
//  - pending: còn câu tự luận có bài làm mà chưa có điểm (tay hay nháp).
//  - review: mọi câu đã có điểm nhưng còn điểm nháp chưa duyệt.
//  - graded: mọi câu đã duyệt (điểm tay đủ, không còn nháp).
//  - published: đã công bố (học sinh xem được).
// Cột đệm attempts.grade_state / essay_subs.grade_state chỉ để tra nhanh;
// mọi chỗ đọc trạng thái vẫn gọi hàm ở đây (tính trực tiếp từ manual +
// grade_drafts) để không lệch.
import { one, all, run, now } from './db.mjs';
import { answered } from './grading.mjs';

const J = s => JSON.parse(s || 'null');
/** Quy tắc trạng thái cho một bài (danh sách câu tự luận):
 *  - Câu bỏ trống tính 0 điểm, không nằm trong Chờ chấm (với bài thi,
 *    grade() đã làm vậy; answeredOf=false thì bỏ qua câu đó).
 *  - Điểm 0 là đã chấm, không coi là chưa có điểm (chỉ thiếu mới pending).
 *  - Chỉ điểm nháp CÓ SỐ mới tính — gợi ý của máy KHÔNG ghi vào đây
 *    (suggestEssay chỉ trả về để hiển thị; chỉ khi giáo viên bấm "Dùng gợi
 *    ý" mới thành nháp qua saveGradeDraft), nhận xét nháp không kèm điểm
 *    cũng không tính.
 *  - Bài tự luận riêng: mọi câu đều cần điểm rõ ràng (kể cả câu trống cho
 *    0) — answeredOf luôn đúng, giữ hành vi cũ của gradeEssaySub. */
export const essayStateOf = ({ questions, answeredOf, manualOf, draftPtsOf, published }) => {
  let total = 0, done = 0, hasDraft = false; const missing = [];
  for (const q of questions) {
    if (!answeredOf(q)) continue; // bỏ trống: 0 điểm, không chờ
    total++;
    const m = manualOf(q), d = draftPtsOf(q);
    if (typeof m === 'number') done++;
    else if (typeof d === 'number') { done++; hasDraft = true; }
    else missing.push(q.id);
  }
  if (published) return { state: 'published', done, total, missing, hasDraft };
  if (missing.length) return { state: 'pending', done, total, missing, hasDraft };
  if (hasDraft) return { state: 'review', done, total, missing: [], hasDraft };
  return { state: 'graded', done, total, missing: [], hasDraft };
};
/** Trạng thái của một bài thi (attempt). draftMap (tùy chọn): Map qid →
 *  điểm nháp đã tải sẵn (để tránh truy vấn từng bài, vd trang giám sát). */
export const gradeStateOfAttempt = (a, set, draftMap) => {
  const content = J(set.content), sv = J(a.saved), m = J(a.manual);
  const drafts = draftMap || new Map(all('SELECT qid,points_cents FROM grade_drafts WHERE kind=? AND ref_id=? AND points_cents IS NOT NULL', 'attempt', a.id).map(r => [r.qid, r.points_cents / 100]));
  return essayStateOf({
    questions: content.filter(q => q.type === 'essay'),
    answeredOf: q => answered(q, sv[q.id]),
    manualOf: q => m[q.id],
    draftPtsOf: q => drafts.get(q.id),
    published: !!a.published,
  });
};
/** Trạng thái của một bài tự luận riêng (bản nộp lại mới nhất quyết định). */
export const gradeStateOfEssay = (sub, essay) => {
  const rounds = all('SELECT * FROM essay_resubs WHERE sub_id=? ORDER BY round', sub.id);
  const cur = rounds.length ? rounds[rounds.length - 1] : sub;
  const scores = J(cur.scores) || {};
  const drafts = new Map(all('SELECT qid,points_cents FROM grade_drafts WHERE kind=? AND ref_id=? AND points_cents IS NOT NULL', 'essay', sub.id).map(r => [r.qid, r.points_cents / 100]));
  return essayStateOf({
    questions: J(essay.questions),
    answeredOf: () => true, // bài tự luận riêng: mọi câu đều cần điểm rõ ràng (kể cả câu trống cho 0)
    manualOf: q => { const v = scores[q.id]; return (v === undefined || v === null || v === '') ? undefined : Number(v); },
    draftPtsOf: q => drafts.get(q.id),
    published: !!sub.published,
  });
};
/** Ghi lại cột đệm grade_state (+ graded_at/graded_by khi chấm đủ) sau mỗi
 *  lần ghi điểm. Mọi chỗ ĐỌC vẫn dùng gradeStateOf*() trực tiếp. */
export const refreshGradeStateAttempt = (u, a, set) => {
  const st = gradeStateOfAttempt(a, set);
  if (st.state === 'graded' || st.state === 'published') run('UPDATE attempts SET grade_state=?,graded_at=?,graded_by=? WHERE id=?', st.state, now(), u.id, a.id);
  else run('UPDATE attempts SET grade_state=? WHERE id=?', st.state, a.id);
  return st;
};
export const refreshGradeStateEssay = (sub, essay) => {
  const st = gradeStateOfEssay(sub, essay);
  run('UPDATE essay_subs SET grade_state=? WHERE id=?', st.state, sub.id);
  return st;
};
