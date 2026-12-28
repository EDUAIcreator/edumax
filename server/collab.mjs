// Học tập hợp tác trong lớp: dự án nhóm + hỏi đáp của lớp.
// Không có tin nhắn riêng giữa học sinh — mọi trao đổi đều trong không gian
// nhóm/lớp mà giáo viên của lớp thấy được.
// Quyền kiểm tra theo từng yêu cầu (thành viên nhóm / giáo viên của lớp /
// quản trị viên) nên học sinh rời lớp hoặc chuyển nhóm thì mất quyền ngay,
// không cần đăng nhập lại.
// Nội dung người dùng (ghi chú, câu hỏi, câu trả lời) được lưu nguyên văn;
// việc chống chèn mã HTML/JS do lớp hiển thị đảm nhiệm (public/js/core.js:
// mẫu html`` tự thoát ký tự, rich() chỉ cho phép LaTeX/mã đã thoát).
import { all, one, run, uid, now } from './db.mjs';
import { E } from './auth.mjs';

export const deny = () => { throw new E('Không tìm thấy nội dung hoặc bạn không có quyền xem.', 404); };
export const adm = u => u.role === 'admin';
export const isMember = (u, cid) => !!one("SELECT 1 FROM members WHERE class_id=? AND user_id=? AND status='active'", cid, u.id);
export const isClassTeacher = (u, cid) => { const c = one('SELECT teacher_id FROM classes WHERE id=?', cid); return !!c && (c.teacher_id === u.id || adm(u)); };
export const projectOf = id => { const p = one('SELECT * FROM collab_projects WHERE id=?', id); if (!p) deny(); return p; };
export const groupOf = id => { const g = one('SELECT * FROM collab_groups WHERE id=?', id); if (!g) deny(); return g; };
/** Giáo viên của lớp (hoặc quản trị viên) mới quản lý được dự án. */
export const projectTeacher = (u, p) => { if (!isClassTeacher(u, p.class_id)) deny(); return p; };
/** Khóa tạm chia lại nhóm (chờ mục 1: lưu bản cũ/khôi phục khi chia lại).
 * Dự án bị khóa khi đã có ĐIỂM — một dòng collab_scores với group_score đã
 * lưu cho dự án — hoặc BÀI NỘP: việc đã xong (collab_tasks status='done'
 * trong một nhóm của dự án) hoặc tệp đã nộp (collab_files trong một nhóm
 * của dự án). Chia lại xóa nhóm cũ kèm điểm/việc/tệp nên phải chờ bản
 * lưu/khôi phục xong mới mở lại. Việc chưa xong (todo/doing), ghi chú,
 * mốc, đánh giá chéo và hỏi đáp KHÔNG khóa — chia lại các dự án đó vẫn
 * chạy như cũ. Trả về 'graded' / 'submitted' hoặc null khi chưa khóa. */
export function regroupLock(pid) {
  if (one('SELECT 1 FROM collab_scores WHERE project_id=? AND group_score IS NOT NULL LIMIT 1', pid)) return 'graded';
  if (one("SELECT 1 FROM collab_tasks t JOIN collab_groups g ON g.id=t.group_id WHERE g.project_id=? AND t.status='done' LIMIT 1", pid)) return 'submitted';
  if (one('SELECT 1 FROM collab_files f JOIN collab_groups g ON g.id=f.group_id WHERE g.project_id=? LIMIT 1', pid)) return 'submitted';
  return null;
}
/** Ai được xem một nhóm: giáo viên của lớp, quản trị viên, hoặc học sinh
 * đang là thành viên của nhóm đó (và vẫn đang trong lớp). */
export function canGroup(u, g) {
  const p = projectOf(g.project_id);
  if (isClassTeacher(u, p.class_id)) return true;
  if (u.role === 'student' && isMember(u, p.class_id) && one('SELECT 1 FROM collab_members WHERE group_id=? AND user_id=?', g.id, u.id)) return true;
  return false;
}
export const requireGroup = (u, gid) => { const g = groupOf(gid); if (!canGroup(u, g)) deny(); return g; };
export const myGroup = (u, pid) => one('SELECT g.* FROM collab_groups g JOIN collab_members m ON m.group_id=g.id WHERE g.project_id=? AND m.user_id=?', pid, u.id);
export const groupMembers = gid => all('SELECT u.id,u.name,u.username FROM collab_members m JOIN users u ON u.id=m.user_id WHERE m.group_id=? ORDER BY u.name', gid);
export function logContrib(gid, userId, action, detail) {
  run('INSERT INTO collab_log(id,group_id,user_id,action,detail,at) VALUES(?,?,?,?,?,?)', uid(), gid, userId, action, detail || '', now());
}
/** Ghi chú chung của nhóm, chống ghi đè bằng số phiên bản.
 * Trả về {conflict:true, current} khi base_ver đã cũ — người lưu thấy cả
 * hai bản và tự chọn ghi đè hay giữ bản hiện tại. Không lặng lẽ ghi đè. */
export function saveNote(u, gid, baseVer, body) {
  const g = requireGroup(u, gid);
  const cur = one('SELECT * FROM collab_notes WHERE group_id=?', gid);
  const ver = cur ? cur.ver : 0;
  if (Number(baseVer) !== ver) {
    return { conflict: true, current: { ver, body: cur ? cur.body : '', updated_by: cur?.updated_by || null, updated: cur?.updated || null } };
  }
  const nv = ver + 1, t = now();
  run(`INSERT INTO collab_notes(group_id,body,ver,updated_by,updated) VALUES(?,?,?,?,?) ON CONFLICT(group_id) DO UPDATE SET body=excluded.body,ver=excluded.ver,updated_by=excluded.updated_by,updated=excluded.updated`, gid, body, nv, u.id, t);
  run('INSERT INTO collab_note_revs(id,group_id,ver,body,user_id,at) VALUES(?,?,?,?,?,?)', uid(), gid, nv, body, u.id, t);
  logContrib(gid, u.id, 'ghi chú', `Lưu ghi chú (bản ${nv})`);
  return { conflict: false, ver: nv };
}

/* ---------- Hỏi đáp của lớp ---------- */
export const isMuted = (u, cid) => !!one('SELECT 1 FROM collab_mutes WHERE class_id=? AND user_id=?', cid, u.id);
export const canPost = (u, cid) => { if (isMuted(u, cid)) throw new E('Bạn đang bị tạm dừng quyền đăng trong lớp này. Hãy hỏi giáo viên.'); };
/** Tên hiển thị của người viết: học sinh khác chỉ thấy "Bạn ẩn danh" khi bài
 * đăng ẩn tên; giáo viên và quản trị viên luôn thấy tên thật. */
export function qaAuthor(u, authorId, anon) {
  if (!anon || u.role !== 'student') return one('SELECT name FROM users WHERE id=?', authorId)?.name || 'Tài khoản đã xóa';
  return 'Bạn ẩn danh';
}
export const qaThreadOf = id => { const t = one('SELECT * FROM collab_qa WHERE id=?', id); if (!t) deny(); return t; };
/** Ai được xem một chủ đề hỏi đáp: thành viên lớp / giáo viên / quản trị.
 * Bài đã ẩn chỉ giáo viên và chính người viết thấy. */
export function canQa(u, t) {
  if (isClassTeacher(u, t.class_id)) return true;
  if (u.role === 'student' && isMember(u, t.class_id)) {
    if (t.hidden && t.author_id !== u.id) deny();
    return true;
  }
  deny();
}
export function qaAnswerView(u, a) {
  if (a.hidden && u.role === 'student' && a.author_id !== u.id) return null;
  return a;
}
