// Xóa người dùng — Thùng rác 30 ngày (tính năng 5, 27–28/12/2026).
//   Quản trị viên xóa tài khoản (một hoặc nhiều người); giáo viên chỉ
// "Xóa khỏi lớp" (API removeMember có sẵn — không xóa tài khoản).
//   Xóa mềm: tài khoản chuyển trạng thái 'deleted', bị đăng xuất ngay
// (xóa hết phiên), không đăng nhập được, tên đăng nhập vẫn giữ nên không
// cấp cho người khác; thành viên lớp + ghim + nhóm hợp tác được chụp
// nhanh (snapshot) rồi gỡ khỏi lớp — bài làm, điểm, chuỗi, sổ câu sai
// giữ nguyên nên khôi phục là đủ lớp/bài/điểm. Sau 30 ngày tự xóa vĩnh
// viễn (quét trong sweep()), có báo trước 3 ngày cho quản trị viên.
//   Xóa vĩnh viễn: chỉ từ Thùng rác, chỉ quản trị viên; ẩn danh hóa
// dòng users (giữ lại bài làm/điểm để thống kê lớp không mất số, chỉ
// mất tên) + xóa ảnh đại diện và ảnh bài làm trên đĩa.
//   MUSE KHÔNG tự xóa tài khoản thật nào — chỉ làm chức năng, Chloe tự bấm.
import { existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { all, one, run, uid, now, tx, FILES } from './db.mjs';
import { E, hash, log } from './auth.mjs';
import { notifyAdmins } from './notify.mjs';

export const TRASH_DAYS = 30;
export const WARN_DAYS = 3;
const DAY = 864e5;

const hasTable = n => !!one("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", n);
/** Tài khoản này có bài thi đang mở không (kỳ thi / đề hôm nay / luyện).
 *  Bài quá hạn nhưng chưa chốt vẫn tính là đang làm — sweep sẽ chốt
 *  thành timeout rồi mới xóa được. */
export function openAttemptOf(userId) {
  return one('SELECT a.id, s.title, c.title contest FROM attempts a LEFT JOIN sets s ON s.id=a.set_id LEFT JOIN contests c ON c.id=s.contest_id WHERE a.user_id=? AND a.submitted IS NULL', userId) || null;
}
/** Bài tự luận đang làm dở (đã gõ đáp án, chưa nộp). */
export function openEssayOf(userId) {
  return one("SELECT id FROM essay_subs WHERE user_id=? AND submitted IS NULL AND answers<>'{}'", userId) || null;
}
/** Lớp + đề + học liệu… mà tài khoản này đang sở hữu (cần bàn giao). */
export function ownsWork(userId) {
  const n = (sql, ...p) => one(sql, ...p).n;
  return {
    classes: n('SELECT count(*) n FROM classes WHERE teacher_id=?', userId),
    exams: n("SELECT count(*) n FROM exams WHERE owner=? AND deleted IS NULL", userId),
    contests: n('SELECT count(*) n FROM contests WHERE owner=?', userId),
    materials: n("SELECT count(*) n FROM materials WHERE owner=? AND deleted IS NULL", userId),
    rubrics: n('SELECT count(*) n FROM rubrics WHERE owner=?', userId),
    essays: n('SELECT count(*) n FROM essays WHERE owner=?', userId),
  };
}
export const ownsAnything = o => Object.values(o).some(v => v > 0);
/** Bài thi đang mở của em trong một lớp cụ thể (để chặn "Xóa khỏi lớp"
 *  giữa bài thi — giáo viên chỉ gỡ khỏi lớp khi em không đang làm bài). */
export function openAttemptInClass(userId, classId) {
  return one(`SELECT a.id FROM attempts a JOIN sets s ON s.id=a.set_id JOIN contests c ON c.id=s.contest_id
    WHERE a.user_id=? AND a.submitted IS NULL AND (c.class_id=? OR c.id IN (SELECT contest_id FROM contest_classes WHERE class_id=?))`, userId, classId, classId)
    || one('SELECT es.id FROM essay_subs es JOIN essays e ON e.id=es.essay_id WHERE es.user_id=? AND e.class_id=? AND es.submitted IS NULL AND es.answers<>?', userId, classId, '{}') || null;
}
/** Số bài đã nộp (để hiện trong hộp xác nhận) + lớp đang học/dạy. */
export function userSummary(id) {
  const u = one('SELECT id,username,name,role,status,created FROM users WHERE id=?', id);
  if (!u) return null;
  const classes = u.role === 'student'
    ? all('SELECT c.name FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status=?', id, 'active').map(r => r.name)
    : all('SELECT name FROM classes WHERE teacher_id=? AND archived=0', id).map(r => r.name);
  return {
    ...u,
    classes,
    attempts: one('SELECT count(*) n FROM attempts WHERE user_id=? AND submitted IS NOT NULL', id).n,
    openAttempt: !!openAttemptOf(id) || !!openEssayOf(id),
    owns: ownsWork(id),
  };
}
function checkDeletable(caller, target) {
  if (!target) throw new E('Không tìm thấy tài khoản.', 404, 'trash_not_found');
  if (target.status === 'deleted') throw new E('Tài khoản này đã ở trong Thùng rác.', 400, 'trash_already');
  if (target.id === caller.id) throw new E('Bạn không thể xóa chính mình.', 400, 'trash_self');
  if (target.role === 'admin' && target.status === 'active' && one("SELECT count(*) n FROM users WHERE role='admin' AND status='active'").n <= 1)
    throw new E('Không xóa được quản trị viên cuối cùng. Hãy tạo quản trị viên khác trước.', 400, 'trash_last_admin');
  const open = openAttemptOf(target.id);
  if (open) throw new E(`${target.name} đang làm bài thi (${open.contest || open.title || 'chưa đặt tên'}) nên chưa xóa được. Chờ em nộp bài rồi xóa sau.`, 400, 'trash_in_exam', { name: target.name });
  if (openEssayOf(target.id)) throw new E(`${target.name} đang làm bài tự luận dở nên chưa xóa được. Chờ em nộp bài rồi xóa sau.`, 400, 'trash_in_exam', { name: target.name });
}
function checkHandover(target, handoverTo, ids) {
  const owns = ownsWork(target.id);
  if (!ownsAnything(owns)) return null;
  if (!handoverTo) throw new E(`${target.name} còn ${owns.classes ? owns.classes + ' lớp' : ''}${owns.classes && owns.exams ? ', ' : ''}${owns.exams ? owns.exams + ' đề thi' : ''}${!owns.classes && !owns.exams ? 'lớp/đề/học liệu' : ''} — hãy chọn người nhận bàn giao trước.`, 400, 'trash_need_handover', { name: target.name });
  const r = one('SELECT * FROM users WHERE id=?', handoverTo);
  if (!r || !['teacher', 'admin'].includes(r.role) || r.status !== 'active')
    throw new E('Người nhận bàn giao phải là giáo viên hoặc quản trị viên đang dùng.', 400, 'trash_bad_handover');
  if (r.id === target.id || (ids && ids.includes(r.id)))
    throw new E('Người nhận bàn giao không được là người sắp bị xóa.', 400, 'trash_bad_handover');
  return r;
}
/** Bàn giao lớp/đề/học liệu… + tệp công việc (trừ ảnh đại diện, nhạc nền). */
function handover(targetId, toId) {
  run('UPDATE classes SET teacher_id=? WHERE teacher_id=?', toId, targetId);
  run('UPDATE exams SET owner=? WHERE owner=?', toId, targetId);
  run('UPDATE contests SET owner=? WHERE owner=?', toId, targetId);
  run('UPDATE materials SET owner=? WHERE owner=?', toId, targetId);
  run('UPDATE rubrics SET owner=? WHERE owner=?', toId, targetId);
  run('UPDATE essays SET owner=? WHERE owner=?', toId, targetId);
  run('UPDATE folders SET owner=? WHERE owner=?', toId, targetId);
  if (hasTable('collab_projects')) run('UPDATE collab_projects SET owner=? WHERE owner=?', toId, targetId);
  run("UPDATE files SET owner=? WHERE owner=? AND kind IN ('mat','word','img')", toId, targetId);
}
/** Xóa mềm một tài khoản (đã kiểm tra xong) — chạy trong tx của đợt xóa. */
function softDelete(caller, target, handoverTo) {
  const snap = {
    members: all('SELECT class_id,status,joined FROM members WHERE user_id=?', target.id),
    pins: all('SELECT class_id FROM class_pins WHERE user_id=?', target.id).map(r => r.class_id),
    collabGroups: hasTable('collab_members') ? all('SELECT group_id FROM collab_members WHERE user_id=?', target.id).map(r => r.group_id) : [],
  };
  if (handoverTo) handover(target.id, handoverTo);
  run('DELETE FROM members WHERE user_id=?', target.id);
  run('DELETE FROM class_pins WHERE user_id=?', target.id);
  if (hasTable('collab_members')) run('DELETE FROM collab_members WHERE user_id=?', target.id);
  run('DELETE FROM sessions WHERE user_id=?', target.id);
  run("UPDATE users SET status='deleted' WHERE id=?", target.id);
  run('INSERT INTO deleted_users(user_id,prev_status,deleted_by,deleted_at,purge_at,snapshot) VALUES(?,?,?,?,?,?)',
    target.id, target.status, caller.id, now(), now() + TRASH_DAYS * DAY, JSON.stringify(snap));
  log(caller, 'xóa tài khoản (thùng rác 30 ngày)', target.id);
}
/** Xóa một hoặc nhiều tài khoản — kiểm tra hết rồi mới xóa (nguyên tử). */
export function deleteUsersCore(caller, ids, handoverTo) {
  const list = [...new Set((ids || []).map(String).filter(Boolean))].slice(0, 200);
  if (!list.length) throw new E('Chưa chọn tài khoản nào để xóa.', 400, 'trash_empty');
  const targets = list.map(id => one('SELECT * FROM users WHERE id=?', id));
  for (const t of targets) checkDeletable(caller, t);
  let recipient = null;
  for (const t of targets) { const r = checkHandover(t, handoverTo, list); if (r) recipient = r; }
  const done = [];
  tx(() => { for (const t of targets) { softDelete(caller, t, handoverTo); done.push({ id: t.id, name: t.name, username: t.username, role: t.role }); } });
  return { deleted: done, handoverTo: recipient ? { id: recipient.id, name: recipient.name } : null };
}
/** Danh sách Thùng rác (quản trị viên). */
export function listTrash() {
  return all(`SELECT d.*, u.name, u.username, u.role, b.name deleted_by_name,
    (SELECT count(*) FROM attempts WHERE user_id=d.user_id AND submitted IS NOT NULL) attempts
    FROM deleted_users d JOIN users u ON u.id=d.user_id LEFT JOIN users b ON b.id=d.deleted_by ORDER BY d.deleted_at DESC`)
    .map(r => ({ ...r, snapshot: undefined, daysLeft: Math.max(0, Math.ceil((r.purge_at - now()) / DAY)) }));
}
/** Khôi phục đầy đủ: trạng thái cũ + lớp + ghim (+ nhóm hợp tác nếu còn). */
export function restoreUserCore(caller, id) {
  const t = one('SELECT * FROM deleted_users WHERE user_id=?', id);
  if (!t) throw new E('Tài khoản không có trong Thùng rác.', 404, 'trash_not_found');
  const u = one('SELECT * FROM users WHERE id=?', id);
  if (!u || u.status !== 'deleted') throw new E('Tài khoản không ở trạng thái đã xóa.', 400, 'trash_not_found');
  const snap = JSON.parse(t.snapshot || '{}');
  tx(() => {
    run('UPDATE users SET status=? WHERE id=?', t.prev_status || 'active', id);
    for (const m of snap.members || []) {
      if (!one('SELECT 1 FROM classes WHERE id=?', m.class_id)) continue;
      run("INSERT INTO members VALUES(?,?,?,?) ON CONFLICT(class_id,user_id) DO UPDATE SET status=excluded.status", m.class_id, id, m.status || 'active', m.joined || now());
    }
    for (const cid of snap.pins || []) {
      if (!one('SELECT 1 FROM classes WHERE id=?', cid)) continue;
      run('INSERT OR IGNORE INTO class_pins VALUES(?,?,?)', id, cid, now());
    }
    if (hasTable('collab_members')) for (const gid of snap.collabGroups || []) {
      if (!one('SELECT 1 FROM collab_groups WHERE id=?', gid)) continue;
      run('INSERT OR IGNORE INTO collab_members VALUES(?,?)', gid, id);
    }
    run('DELETE FROM deleted_users WHERE user_id=?', id);
  });
  log(caller, 'khôi phục tài khoản từ thùng rác', id);
  return { id, name: u.name, username: u.username };
}
/** Xóa vĩnh viễn: ẩn danh hóa dòng users (bài/điểm còn để thống kê lớp
 *  giữ số, chỉ mất tên) + xóa tệp ảnh trên đĩa. Chỉ gọi từ Thùng rác. */
export function purgeUserCore(id, byId) {
  const t = one('SELECT * FROM deleted_users WHERE user_id=?', id);
  if (!t) throw new E('Tài khoản không có trong Thùng rác.', 404, 'trash_not_found');
  const u = one('SELECT * FROM users WHERE id=?', id);
  const fileRows = all("SELECT id FROM files WHERE owner=? AND kind IN ('avatar','img','word')", id);
  const anon = 'da-xoa-' + String(id).slice(0, 8);
  tx(() => {
    run('DELETE FROM avatar_state WHERE user_id=?', id);
    run('DELETE FROM avatar_reports WHERE target_id=? OR by_id=?', id, id);
    run('DELETE FROM avatar_locks WHERE user_id=?', id);
    run('DELETE FROM avatar_changes WHERE user_id=?', id);
    run('DELETE FROM push_subs WHERE user_id=?', id);
    if (hasTable('code_projects')) run('DELETE FROM code_projects WHERE user_id=?', id);
    if (hasTable('code_prefs')) run('DELETE FROM code_prefs WHERE user_id=?', id);
    run('DELETE FROM saved WHERE user_id=?', id);
    run('DELETE FROM class_pins WHERE user_id=?', id);
    run('DELETE FROM notices WHERE user_id=?', id);
    run('DELETE FROM sessions WHERE user_id=?', id);
    run('DELETE FROM username_aliases WHERE user_id=?', id);
    run('DELETE FROM deleted_users WHERE user_id=?', id);
    run("UPDATE users SET name='Đã xóa', username=?, pass=?, dob=NULL, prefs='{}', must_change=0, lang='vi', status='deleted' WHERE id=?",
      anon, hash(randomBytes(16).toString('hex')), id);
  });
  for (const f of fileRows) {
    try { const p = join(FILES, f.id); if (existsSync(p)) unlinkSync(p); } catch { }
    run('DELETE FROM files WHERE id=?', f.id);
  }
  run('INSERT INTO audit(user_id,action,target,at) VALUES(?,?,?,?)', byId || 'auto', 'xóa vĩnh viễn tài khoản', id, now());
  return { id, username: anon, filesRemoved: fileRows.length, attemptsKept: u ? one('SELECT count(*) n FROM attempts WHERE user_id=?', id).n : 0 };
}
/** Quét Thùng rác: báo trước 3 ngày cho quản trị viên, tự xóa sau 30 ngày.
 *  Chạy lười trong sweep() — lỗi một tài khoản không chặn các tài khoản khác. */
export function sweepTrashUsers() {
  const t = now();
  for (const row of all('SELECT * FROM deleted_users')) {
    try {
      if (row.purge_at <= t) { purgeUserCore(row.user_id, 'auto'); continue; }
      if (row.purge_at - t <= WARN_DAYS * DAY && !row.warned_at) {
        const u = one('SELECT name, username FROM users WHERE id=?', row.user_id);
        notifyAdmins('trash', 'Sắp xóa vĩnh viễn tài khoản',
          `${u ? `${u.name} (${u.username})` : 'Một tài khoản'} trong Thùng rác sẽ bị xóa vĩnh viễn sau ${Math.ceil((row.purge_at - t) / DAY)} ngày nữa. Mở trang Người dùng → Thùng rác để khôi phục nếu cần.`,
          'trash-warn:' + row.user_id);
        run('UPDATE deleted_users SET warned_at=? WHERE user_id=?', t, row.user_id);
      }
    } catch (e) { console.error('trash sweep', row.user_id, e?.message || e); }
  }
}
