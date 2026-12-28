// Học tập hợp tác trong lớp: dự án nhóm + hỏi đáp của lớp.
// Không có tin nhắn riêng giữa học sinh — mọi trao đổi đều trong không gian
// nhóm/lớp mà giáo viên của lớp thấy được.
// Quyền kiểm tra theo từng yêu cầu (thành viên nhóm / giáo viên của lớp /
// quản trị viên) nên học sinh rời lớp hoặc chuyển nhóm thì mất quyền ngay,
// không cần đăng nhập lại.
// Nội dung người dùng (ghi chú, câu hỏi, câu trả lời) được lưu nguyên văn;
// việc chống chèn mã HTML/JS do lớp hiển thị đảm nhiệm (public/js/core.js:
// mẫu html`` tự thoát ký tự, rich() chỉ cho phép LaTeX/mã đã thoát).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { all, one, run, uid, now, tx, FILES } from './db.mjs';
import { E, log } from './auth.mjs';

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
/* ---------- Bản lưu nhóm cũ khi chia lại (mục 1, 28/12) ----------
 * Chia lại nhóm (replace) xóa nhóm cũ kèm việc/ghi chú/tệp/điểm nên trước
 * đó máy chủ phải cất toàn bộ trạng thái cũ vào một bản lưu, khôi phục
 * được trong 30 ngày. regroupLock() vẫn giữ lại — không còn chặn chia lại
 * nữa mà dùng để hiện cảnh báo + bắt tick xác nhận khi đã có điểm/bài nộp. */
export const SNAPSHOT_DAYS = 30;
export const snapshotExpires = (at = now()) => at + SNAPSHOT_DAYS * 864e5;
/** Số lượng thật của trạng thái hiện tại — hộp xác nhận chia lại hiện đúng
 * các số này, không đoán. scores = số dòng điểm nhóm đã lưu. */
export function regroupCounts(pid) {
  const groups = one('SELECT count(*) n FROM collab_groups WHERE project_id=?', pid).n;
  const tasks = one('SELECT count(*) n FROM collab_tasks t JOIN collab_groups g ON g.id=t.group_id WHERE g.project_id=?', pid).n;
  const files = one('SELECT count(*) n FROM collab_files f JOIN collab_groups g ON g.id=f.group_id WHERE g.project_id=?', pid).n;
  const scores = one('SELECT count(*) n FROM collab_scores WHERE project_id=? AND group_score IS NOT NULL', pid).n;
  const notes = one('SELECT count(*) n FROM collab_notes n JOIN collab_groups g ON g.id=n.group_id WHERE g.project_id=?', pid).n;
  return { groups, tasks, files, scores, notes };
}
export function regroupInfo(pid) { return { lock: regroupLock(pid), ...regroupCounts(pid) }; }
/** Cất toàn bộ trạng thái nhóm hiện tại của dự án vào một bản lưu. Trả về
 * {id, summary, expires}. Chỉ gọi khi dự án còn nhóm (groupize replace).
 * Tệp trên đĩa không sao chép — chỉ lưu file_id (xem chú thích bảng
 * collab_snapshots trong server/db.mjs). */
export function createSnapshot(u, p) {
  const groups = all('SELECT * FROM collab_groups WHERE project_id=? ORDER BY created', p.id).map(g => ({
    id: g.id, name: g.name, created: g.created,
    members: all('SELECT user_id FROM collab_members WHERE group_id=?', g.id).map(m => m.user_id),
    tasks: all('SELECT * FROM collab_tasks WHERE group_id=? ORDER BY created', g.id),
    note: one('SELECT * FROM collab_notes WHERE group_id=?', g.id) || null,
    note_revs: all('SELECT * FROM collab_note_revs WHERE group_id=? ORDER BY ver', g.id),
    files: all('SELECT * FROM collab_files WHERE group_id=? ORDER BY created', g.id),
    scores: all('SELECT * FROM collab_scores WHERE group_id=?', g.id),
    log: all('SELECT * FROM collab_log WHERE group_id=? ORDER BY at', g.id),
  }));
  const summary = regroupCounts(p.id);
  const id = uid(), t = now();
  run('INSERT INTO collab_snapshots(id,project_id,by_id,created,expires,summary,data) VALUES(?,?,?,?,?,?,?)', id, p.id, u.id, t, snapshotExpires(t), JSON.stringify(summary), JSON.stringify({ groups }));
  return { id, summary, expires: snapshotExpires(t) };
}
export const snapshotOf = id => { const s = one('SELECT * FROM collab_snapshots WHERE id=?', id); if (!s) deny(); return { ...s, summary: JSON.parse(s.summary || '{}'), data: JSON.parse(s.data || '{"groups":[]}') }; };
export const listSnapshots = pid => all('SELECT s.*,u.name by_name FROM collab_snapshots s LEFT JOIN users u ON u.id=s.by_id WHERE s.project_id=? AND s.expires>? ORDER BY s.created DESC', pid, now()).map(s => ({ id: s.id, project_id: s.project_id, by_id: s.by_id, by_name: s.by_name || 'Tài khoản đã xóa', created: s.created, expires: s.expires, summary: JSON.parse(s.summary || '{}') }));
/** Xóa bản lưu đã quá 30 ngày. Gọi từ sweep() (mỗi lần chạy sweep) và lọc
 * lại ở listSnapshots() khi truy cập — bản lưu hết hạn không liệt kê cũng
 * không khôi phục được. */
export function sweepCollabSnapshots() { run('DELETE FROM collab_snapshots WHERE expires<=?', now()); }
const userAlive = id => !!id && !!one('SELECT 1 FROM users WHERE id=?', id);
const userOrNull = id => (userAlive(id) ? id : null);
/** Khôi phục một bản lưu: nhóm/việc/ghi chú/tệp/điểm cũ trở lại đúng như
 * trước khi chia. Hành vi khi đã có nhóm mới: khôi phục THAY nhóm hiện
 * tại — trước khi ghi đè, trạng thái hiện tại được cất vào một bản lưu
 * mới (trả về prior_snapshot) nên lần khôi phục này cũng khôi phục được.
 * Bản lưu đã khôi phục vẫn giữ lại tới hết hạn, khôi phục lại được.
 * Học sinh đã xóa khỏi hệ thống thì bỏ qua (thành viên/điểm/ghi chú);
 * tệp gốc đã mất thì bỏ qua và báo skipped_files. */
export function restoreSnapshot(u, snapId) {
  const s = snapshotOf(snapId);
  if (s.expires <= now()) throw new E('Bản lưu này đã hết hạn 30 ngày nên không khôi phục được.', 410, 'collab_snapshot_expired');
  const p = projectTeacher(u, projectOf(s.project_id));
  const cur = regroupCounts(p.id);
  return { ...txRestore(u, p, s), prior_groups: cur.groups };
}
function txRestore(u, p, s) {
  return tx(() => {
    // Cất nhóm hiện tại trước khi ghi đè (chỉ khi còn nhóm để cất).
    const prior = one('SELECT count(*) n FROM collab_groups WHERE project_id=?', p.id).n ? createSnapshot(u, p) : null;
    run('DELETE FROM collab_groups WHERE project_id=?', p.id);
    let skippedFiles = 0;
    for (const g of s.data.groups) {
      run('INSERT INTO collab_groups(id,project_id,name,created) VALUES(?,?,?,?)', g.id, p.id, g.name, g.created);
      for (const mid of g.members || []) if (userAlive(mid)) run('INSERT OR IGNORE INTO collab_members VALUES(?,?)', g.id, mid);
      for (const t of g.tasks || []) run('INSERT INTO collab_tasks(id,group_id,title,status,assignee,created_by,created,updated) VALUES(?,?,?,?,?,?,?,?)', t.id, g.id, t.title, t.status, userOrNull(t.assignee), userOrNull(t.created_by), t.created, t.updated);
      if (g.note) run('INSERT INTO collab_notes(group_id,body,ver,updated_by,updated) VALUES(?,?,?,?,?)', g.id, g.note.body, g.note.ver, userOrNull(g.note.updated_by), g.note.updated);
      for (const r of g.note_revs || []) run('INSERT INTO collab_note_revs(id,group_id,ver,body,user_id,at) VALUES(?,?,?,?,?,?)', r.id, g.id, r.ver, r.body, userOrNull(r.user_id), r.at);
      for (const f of g.files || []) {
        // Tệp gốc còn cả dòng files lẫn tệp trên đĩa mới nối lại được.
        if (!one('SELECT 1 FROM files WHERE id=? AND deleted IS NULL', f.file_id) || !existsSync(join(FILES, f.file_id))) { skippedFiles++; continue; }
        run('INSERT INTO collab_files(id,group_id,file_id,user_id,created) VALUES(?,?,?,?,?)', f.id, g.id, f.file_id, userOrNull(f.user_id), f.created);
      }
      for (const sc of g.scores || []) if (userAlive(sc.user_id)) run('INSERT INTO collab_scores(project_id,group_id,user_id,group_score,adj,reason,by_id,updated) VALUES(?,?,?,?,?,?,?,?)', p.id, g.id, sc.user_id, sc.group_score, sc.adj, sc.reason, userOrNull(sc.by_id), sc.updated);
      for (const l of g.log || []) run('INSERT INTO collab_log(id,group_id,user_id,action,detail,at) VALUES(?,?,?,?,?,?)', l.id, g.id, userOrNull(l.user_id), l.action, l.detail, l.at);
    }
    log(u, 'khôi phục bản lưu nhóm', s.id);
    return { restored: s.summary, skipped_files: skippedFiles, prior_snapshot: prior ? { id: prior.id, summary: prior.summary, expires: prior.expires } : null };
  });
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
