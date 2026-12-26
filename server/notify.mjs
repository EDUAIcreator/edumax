// Thông báo trong trang (Mục 3) và các bảng mới của Mục 1–3.
// Bảng được tạo lúc import (CREATE TABLE IF NOT EXISTS) để không phải sửa
// server/db.mjs. Dữ liệu cũ không bị ảnh hưởng: mọi bảng đều mới, mọi cột mới
// đều có giá trị mặc định tương đương hành vi cũ.
//   notices: thông báo gửi tới từng người (bài mới, sắp hết hạn, có điểm, chờ duyệt).
//     UNIQUE(user_id,kind,ref) để cùng một sự kiện không tạo trùng thông báo.
//   contest_extras: số phút thêm giờ cho từng học sinh trong một kỳ thi (Mục 2).
//   contest_classes: kỳ thi được giao cho nhiều lớp (Mục 2); kỳ thi cũ không có
//     dòng nào ở đây thì vẫn dùng cột contests.class_id như trước.
//   contest_makeup / contest_allow: đợt thi bù gắn với kỳ thi gốc, chỉ học sinh
//     được chỉ định mới thấy và vào được (Mục 2).
//   reopens: lý do mở lại bài đã nộp nhầm (Mục 2).
import { all, one, run, uid, now } from './db.mjs';

run(`CREATE TABLE IF NOT EXISTS notices(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, ref TEXT, created INTEGER, read INTEGER DEFAULT 0, UNIQUE(user_id,kind,ref))`);
run(`CREATE TABLE IF NOT EXISTS contest_extras(contest_id TEXT NOT NULL REFERENCES contests(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, minutes INTEGER NOT NULL, by_id TEXT, created INTEGER, PRIMARY KEY(contest_id,user_id))`);
run(`CREATE TABLE IF NOT EXISTS contest_classes(contest_id TEXT NOT NULL REFERENCES contests(id) ON DELETE CASCADE, class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE, PRIMARY KEY(contest_id,class_id))`);
run(`CREATE TABLE IF NOT EXISTS contest_makeup(contest_id TEXT PRIMARY KEY REFERENCES contests(id) ON DELETE CASCADE, parent_id TEXT NOT NULL REFERENCES contests(id))`);
run(`CREATE TABLE IF NOT EXISTS contest_allow(contest_id TEXT NOT NULL REFERENCES contests(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(contest_id,user_id))`);
run(`CREATE TABLE IF NOT EXISTS reopens(id TEXT PRIMARY KEY, attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE, teacher_id TEXT NOT NULL, reason TEXT NOT NULL, at INTEGER)`);
run(`CREATE INDEX IF NOT EXISTS i_notices_user ON notices(user_id, created DESC)`);

/** Tạo một thông báo; trùng (người, loại, ref) thì bỏ qua để không spam. */
export function notify(userId, kind, title, body, ref) {
  if (!userId) return;
  // Trả về kết quả INSERT để bên gọi biết thông báo có thật sự được tạo mới
  // không (changes = 1) hay đã trùng (changes = 0) — Lịch thi dùng để chỉ
  // gửi Web Push khi thông báo mới được tạo, tránh đẩy trùng.
  return run('INSERT OR IGNORE INTO notices(id,user_id,kind,title,body,ref,created) VALUES(?,?,?,?,?,?,?)', uid(), userId, kind, title, body, ref == null ? null : String(ref), now());
}
export function notifyAdmins(kind, title, body, ref) { for (const a of all("SELECT id FROM users WHERE role='admin'")) notify(a.id, kind, title, body, ref); }
export function notifyMembers(classId, kind, title, body, ref) {
  for (const m of all("SELECT user_id FROM members WHERE class_id=? AND status='active'", classId)) notify(m.user_id, kind, title, body, ref);
}
const dt = t => t ? new Date(t).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '';
/** Tạo thông báo "sắp hết hạn" cho học sinh: kỳ thi đóng trong 24 giờ tới mà
 * còn bộ đề chưa nộp. Gọi mỗi khi học sinh mở trang thông báo/tổng quan; nhờ
 * UNIQUE(user_id,kind,ref) nên gọi nhiều lần cũng chỉ có một thông báo.
 * --- Giao cho nhiều lớp (Phần A): hạn dùng là giờ đóng muộn nhất trong các
 * lớp của học sinh (lớp đang mở có hạn muộn nhất), không phải giờ chung. */
export function ensureDeadlineNotices(u) {
  const t = now();
  for (const c of all(`SELECT c.id,c.title,c.close_at,
    (SELECT max(COALESCE(cc.close_at, c.close_at)) FROM contest_classes cc WHERE cc.contest_id=c.id AND cc.class_id IN (SELECT class_id FROM members WHERE user_id=? AND status='active')) AS my_close
    FROM contests c WHERE (c.closed IS NULL OR c.closed=0)
    AND (c.id IN (SELECT contest_id FROM contest_classes WHERE class_id IN (SELECT class_id FROM members WHERE user_id=? AND status='active'))
      OR c.class_id IN (SELECT class_id FROM members WHERE user_id=? AND status='active')
      OR c.id IN (SELECT contest_id FROM contest_allow WHERE user_id=?))
    AND (c.id NOT IN (SELECT contest_id FROM contest_makeup) OR c.id IN (SELECT contest_id FROM contest_allow WHERE user_id=?))
    AND EXISTS (SELECT 1 FROM sets s WHERE s.contest_id=c.id AND NOT EXISTS (SELECT 1 FROM attempts a WHERE a.set_id=s.id AND a.user_id=? AND a.kind='contest' AND a.submitted IS NOT NULL))`, u.id, u.id, u.id, u.id, u.id, u.id)) {
    const eff = c.my_close ?? c.close_at;
    if (!eff || eff <= t || eff > t + 864e5) continue;
    notify(u.id, 'deadline', `Sắp hết hạn: ${c.title}`, `Bài sẽ đóng vào ${dt(eff)}. Mở bài để nộp trước giờ đóng.`, c.id);
  }
}
