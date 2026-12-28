// Thời gian làm bài theo PHIÊN (Chờ chấm C, phần B, 28/12).
//
// Vấn đề cũ: thời gian làm = submitted − started (cả lúc bài đã đóng).
// Bài mở lại hôm sau hiện "1313 phút". Từ nay mỗi lần làm là một phiên
// trong bảng attempt_sessions; mọi hiển thị dùng workMs() ở đây.
//  - begin() tạo phiên mới; startAttempt trả về bài đang mở thì KHÔNG tạo
//    phiên mới (tải lại/đổi máy vẫn là một phiên) — xem ensureSession().
//  - finish() đóng phiên đang mở (ended = mốc nộp/hết giờ, không phải lúc
//    sweep chạy); reopenAttempt đóng phiên cũ (lý do 'reopen').
//  - attempts.started giữ nguyên làm mốc lịch sử, không dùng để hiển thị.
//  - Chỉ dùng giờ máy chủ cho mọi mốc phiên.
//  - Phiên started=NULL là phiên "Không đủ dữ liệu" do backfill bài cũ đã
//    mở lại (giờ nộp lần trước đã mất): đóng góp 0 vào tổng, hiện kèm chú
//    thích ở trang kết quả.
import { one, all, run, now, uid } from './db.mjs';

export const openSession = (attemptId, at = now()) => {
  const ex = one('SELECT * FROM attempt_sessions WHERE attempt_id=? AND ended IS NULL ORDER BY started DESC', attemptId);
  if (ex) return ex;
  const id = uid();
  run('INSERT INTO attempt_sessions(id,attempt_id,started,ended,end_reason,away_ms,leaves,created) VALUES(?,?,?,NULL,NULL,0,0,?)', id, attemptId, at, at);
  return { id, attempt_id: attemptId, started: at, ended: null, end_reason: null, away_ms: 0, leaves: 0 };
};
/** Đảm bảo bài đang mở có một phiên mở: có rồi thì giữ nguyên (tải lại
 *  trang/đổi máy không tạo phiên mới); chưa có (vừa mở lại) thì tạo mới. */
export const ensureSession = (attemptId, at = now()) => openSession(attemptId, at);
/** Đóng phiên đang mở của một bài (nếu có): ended = mốc đóng, lý do theo
 *  finish(); cộng dồn rời trang (số lần + tổng giây) từ bảng events. */
export const closeSession = (attemptId, at, reason) => {
  const s = one('SELECT * FROM attempt_sessions WHERE attempt_id=? AND ended IS NULL ORDER BY started DESC', attemptId);
  if (!s) return null;
  const agg = one("SELECT count(*) n, coalesce(sum(dur),0) ms FROM events WHERE session_id=? AND type='leave'", s.id);
  run('UPDATE attempt_sessions SET ended=?,end_reason=?,away_ms=?,leaves=? WHERE id=?', at, reason, agg?.ms || 0, agg?.n || 0, s.id);
  return { ...s, ended: at, end_reason: reason, away_ms: agg?.ms || 0, leaves: agg?.n || 0 };
};
export const sessionsOf = attemptId => all('SELECT * FROM attempt_sessions WHERE attempt_id=? ORDER BY started', attemptId);
/** Tổng thời gian làm (ms) = SUM(ended − started) các phiên đã đóng
 *  (+ phiên đang mở tính tới thời điểm gọi). Phiên "Không đủ dữ liệu"
 *  (started NULL) đóng góp 0. */
export function workMs(attemptId, at = now()) {
  let ms = 0;
  for (const s of sessionsOf(attemptId)) {
    if (s.started === null || s.started === undefined) continue;
    const end = s.ended ?? at;
    if (end > s.started) ms += end - s.started;
  }
  return ms;
}
export function workMsMap(ids, at = now()) {
  const out = {};
  for (const id of ids) out[id] = 0;
  if (!ids.length) return out;
  const ph = ids.map(() => '?').join(',');
  for (const s of all(`SELECT * FROM attempt_sessions WHERE attempt_id IN (${ph})`, ...ids)) {
    if (s.started === null || s.started === undefined) continue;
    const end = s.ended ?? at;
    if (end > s.started) out[s.attempt_id] = (out[s.attempt_id] || 0) + (end - s.started);
  }
  return out;
}
/** Bài có phiên "Không đủ dữ liệu" (đã mở lại trước khi có bảng phiên):
 *  tổng hiển thị kèm chú thích, không cộng số không chắc chắn. */
export const workIncomplete = attemptId => !!one('SELECT 1 FROM attempt_sessions WHERE attempt_id=? AND started IS NULL', attemptId);
/** "30 phút 30 giây" / "1 giờ 5 phút" — thêm giờ khi ≥ 60 phút; cùng quy
 *  tắc với dur() ở public/js/core.js. */
export function formatWork(ms) {
  const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h > 0) return `${h} giờ${m ? ` ${m} phút` : ''}`;
  if (m > 0) return `${m} phút${sec ? ` ${sec} giây` : ''}`;
  return `${sec} giây`;
}
/** Phiên đang mở của một bài (để tính hạn thêm giờ theo phiên, không theo
 *  attempts.started gốc). */
export const openSessionOf = attemptId => one('SELECT * FROM attempt_sessions WHERE attempt_id=? AND ended IS NULL ORDER BY started DESC', attemptId);

/** Mốc tính hạn (deadline) cho một bài: phiên đang mở → giờ bắt đầu phiên đó;
 *  không có phiên mở: phiên cuối đóng vì 'reopen' → giờ mở lại (bài chưa bắt
 *  đầu lại, hạn tính từ lúc mở lại); phiên cuối đóng vì lý do khác → giờ bắt
 *  đầu phiên đó (giữ ngữ nghĩa cũ); chưa có phiên → attempts.started. */
export const deadlineBase = (a) => {
  const open = openSessionOf(a.id);
  if (open) return open.started;
  const last = one('SELECT * FROM attempt_sessions WHERE attempt_id=? ORDER BY started DESC LIMIT 1', a.id);
  if (!last) return a.started;
  if (last.end_reason === 'reopen') return last.ended ?? a.started;
  return last.started ?? a.started;
};
