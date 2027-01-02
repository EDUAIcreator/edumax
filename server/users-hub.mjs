// Nâng cấp "Người dùng" & Bỏ "Duyệt đề & Báo lỗi" — Đợt 1 (server/users-hub.mjs):
// - Phần 1: Chuyển đề đang chờ duyệt (share='pending') về Đề của tôi (không tự công khai),
//   báo lỗi câu hỏi gửi thẳng cho giáo viên của đề, hiển thị trong Đề của tôi.
// - Phần 3: Truy vấn Người dùng ở máy chủ (tìm không dấu, lọc, phân trang 25/50/100 < 1s cho 5.000 HS),
//   KPI đầu trang, Chờ duyệt kèm phát hiện trùng, thao tác hàng loạt an toàn, Hồ sơ khung phải,
//   gợi ý tên đăng nhập không dấu + ngày tháng sinh, Nhật ký chỉ đọc.
import { all, one, run, tx, uid, now } from './db.mjs';
import { E, log, hash, tempPass } from './auth.mjs';
import { notify } from './notify.mjs';
import { checkPerm, allowedClassIdsForPerm, assertCanManageTargetUser, effectivePermsOf } from './rbac-hub.mjs';
import { lastSeenBatch, lastSeenOf, everLoggedIn, relLabel } from './activity.mjs';
import { compareViName } from './exam-ops.mjs';
import { avatarDescriptor } from './avatar.mjs';

/* ---------- Mở rộng nhẹ bảng reports (idempotent, giữ nguyên dữ liệu cũ) ---------- */
try { run('ALTER TABLE reports ADD COLUMN q_no INTEGER'); } catch { }
try { run("ALTER TABLE reports ADD COLUMN status TEXT NOT NULL DEFAULT 'open'"); } catch { }

/* ---------- Phần 1.4: Chuyển đề đang share='pending' về Đề của tôi (KHÔNG tự công khai) ---------- */
export function migratePendingShareExams() {
  const pending = all("SELECT id, owner, title FROM exams WHERE share='pending' AND deleted IS NULL");
  if (!pending.length) return 0;
  tx(() => {
    for (const e of pending) {
      run("UPDATE exams SET share='none' WHERE id=?", e.id);
      notify(
        e.owner, 'info',
        'Đề đã chuyển về Đề của tôi',
        `EduMax đã bỏ bước chờ duyệt chia sẻ. Đề “${e.title}” được chuyển về Đề của tôi (chưa tự công khai) để bạn chủ động đăng lên Ngân hàng đề chung khi sẵn sàng.`,
        e.id
      );
    }
  });
  return pending.length;
}
try { migratePendingShareExams(); } catch { }

/* ---------- Tiện ích gấp dấu tiếng Việt nhanh (dùng cho tìm kiếm 5.000 tài khoản < 1s) ---------- */
export function foldVi(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

/* =========================================================================
 * PHẦN 1: KIỂM TRA ĐỀ ĐANG THI + BÁO LỖI CÂU HỎI GỬI THẲNG GIÁO VIÊN
 * ========================================================================= */
export function examActiveContestsCheck(examId) {
  const t = now();
  return all(
    `SELECT DISTINCT c.id, c.title, c.open_at, c.close_at
     FROM contests c JOIN sets s ON s.contest_id=c.id
     WHERE s.exam_id=? AND c.closed IS NULL AND (c.close_at IS NULL OR c.close_at > ?)
     ORDER BY coalesce(c.open_at, c.created) ASC`,
    String(examId || ''), t
  );
}

export function myExamReports(u, d = {}) {
  const examId = d.exam_id ? String(d.exam_id) : null;
  const rows = examId
    ? all(
        `SELECT r.*, e.title exam_title, e.owner exam_owner, u.name reporter_name
         FROM reports r JOIN exams e ON e.id=r.exam_id LEFT JOIN users u ON u.id=r.user_id
         WHERE r.exam_id=? AND r.done=0 ORDER BY coalesce(r.q_no, 9999), r.created DESC`,
        examId
      ).filter(r => u.role === 'admin' || r.exam_owner === u.id)
    : all(
        `SELECT r.*, e.title exam_title, e.owner exam_owner, u.name reporter_name
         FROM reports r JOIN exams e ON e.id=r.exam_id LEFT JOIN users u ON u.id=r.user_id
         WHERE e.owner=? AND r.done=0 ORDER BY r.created DESC`,
        u.id
      );

  // Gom theo (exam_id, q_no) để hiện "Câu 5 có 2 báo lỗi"
  const grouped = new Map();
  for (const r of rows) {
    const key = `${r.exam_id}|${r.q_no ?? 0}`;
    if (!grouped.has(key)) {
      grouped.set(key, { exam_id: r.exam_id, exam_title: r.exam_title, q_no: r.q_no ?? null, count: 0, items: [] });
    }
    const g = grouped.get(key);
    g.count++;
    g.items.push({ id: r.id, body: r.body, reporter_name: r.reporter_name || 'Học sinh', created: r.created });
  }
  return { total: rows.length, groups: [...grouped.values()], rows };
}

export function resolveExamReport(u, d = {}) {
  const r = one('SELECT r.*, e.owner exam_owner FROM reports r JOIN exams e ON e.id=r.exam_id WHERE r.id=?', String(d.id || ''));
  if (!r) throw new E('Không tìm thấy báo lỗi.', 404);
  if (u.role !== 'admin' && r.exam_owner !== u.id) throw new E('Chỉ giáo viên soạn đề mới xử lý được báo lỗi này.', 403);
  const st = d.action === 'ignored' ? 'ignored' : 'resolved';
  run('UPDATE reports SET done=1, status=? WHERE id=?', st, r.id);
  log(u, st === 'ignored' ? 'bỏ qua báo lỗi đề' : 'đã xử lý báo lỗi đề', `${r.exam_id}#${r.q_no || 0}`);
  return { ok: true, status: st };
}

/* =========================================================================
 * PHẦN 3: TRANG "NGƯỜI DÙNG" — TRUY VẤN MÁY CHỦ NHANH (< 1s VỚI 5.000 TÀI KHOẢN)
 * ========================================================================= */
function lastLoginMap() {
  return lastSeenBatch();
}

function userClassesMap() {
  const map = new Map(); // user_id -> [{ id, name, grade, status }]
  for (const r of all(`SELECT m.user_id, m.class_id, m.status mstatus, c.name, c.grade
    FROM members m JOIN classes c ON c.id=m.class_id WHERE c.archived=0`)) {
    if (!map.has(r.user_id)) map.set(r.user_id, []);
    map.get(r.user_id).push({ id: r.class_id, name: r.name, grade: r.grade, status: r.mstatus });
  }
  const tMap = new Map(); // teacher_id -> count of active classes
  for (const r of all('SELECT teacher_id, count(*) n FROM classes WHERE archived=0 GROUP BY teacher_id')) {
    tMap.set(r.teacher_id, r.n);
  }
  return { map, tMap };
}

export function usersQuery(u, d = {}) {
  let scopeInfo = { ok: true, scope: 'school', classIds: null };
  if (u.role !== 'admin') {
    const tabReq = String(d.tab || 'students');
    if (tabReq === 'teachers') {
      if (!checkPerm(u, 'sys_teachers').ok && !checkPerm(u, 'sys_grant').ok) {
        throw new E('Bạn không có quyền xem danh sách giáo viên.', 403);
      }
    } else {
      const sEdit = allowedClassIdsForPerm(u, 'stu_edit');
      const sApp = allowedClassIdsForPerm(u, 'stu_approve');
      scopeInfo = sEdit.ok ? sEdit : sApp;
      if (!scopeInfo.ok) throw new E('Bạn không có quyền xem danh sách học sinh (quyền đã tắt).', 403);
    }
  }
  const allUsers = all("SELECT id, username, name, role, status, dob, must_change, created FROM users WHERE status<>'deleted'");
  const logins = lastLoginMap();
  const { map: clsMap, tMap: teacherClassCnt } = userClassesMap();

  const tab = String(d.tab || 'students');
  const qFold = foldVi(d.q || '');
  const roleF = String(d.role || '');
  const statusF = String(d.status || '');
  const classF = String(d.class_id || '');
  const gradeF = d.grade !== undefined && d.grade !== null && String(d.grade) !== '' ? Number(d.grade) : null;
  const noClass = !!d.no_class;
  const neverLogged = !!d.never_logged;

  // Giới hạn phạm vi cho giáo viên không phải toàn trường
  const visibleUsers = u.role === 'admin' || scopeInfo.scope === 'school'
    ? allUsers
    : allUsers.filter(x => {
        if (x.role !== 'student') return tab === 'teachers';
        const clsList = clsMap.get(x.id) || [];
        return clsList.some(c => scopeInfo.classIds.has(c.id));
      });

  // Tính bộ đếm KPI đầu trang (1 vòng duyệt duy nhất O(N))
  const counts = { total: visibleUsers.length, students: 0, teachers: 0, teachers_inactive: 0, admins: 0, pending: 0, never_logged: 0, locked: 0 };
  const activeKeyMap = new Map();
  for (const x of visibleUsers) {
    if (x.role === 'student') counts.students++;
    else if (x.role === 'teacher') { counts.teachers++; if (x.status !== 'active') counts.teachers_inactive++; }
    else if (x.role === 'admin') counts.admins++;
    if (x.status === 'pending') counts.pending++;
    if (x.status === 'locked') counts.locked++;
    const lg = logins.get(x.id);
    if (!lg || !lg.has_activity) counts.never_logged++;
    if (x.status === 'active' && x.dob) {
      const k = `${foldVi(x.name)}|${x.dob}`;
      if (!activeKeyMap.has(k)) activeKeyMap.set(k, []);
      activeKeyMap.get(k).push({ id: x.id, username: x.username, name: x.name });
    }
  }

  const filtered = [];
  for (const x of visibleUsers) {
    // Lọc theo tab (nếu đang bật bộ lọc never_logged hoặc status='locked' từ thẻ KPI thì không cắt mất GV khi bấm thẻ tổng)
    if (tab === 'students' && !neverLogged && statusF !== 'locked' && x.role !== 'student') continue;
    if (tab === 'teachers' && !['teacher', 'admin'].includes(x.role)) continue;
    if (tab === 'pending' && x.status !== 'pending') continue;

    if (roleF && x.role !== roleF) continue;
    if (statusF && x.status !== statusF) continue;

    const lg = logins.get(x.id);
    if (neverLogged && lg && lg.has_activity) continue;

    const clsList = clsMap.get(x.id) || [];
    if (noClass && clsList.length > 0) continue;
    if (classF && !clsList.some(c => c.id === classF)) continue;
    if (gradeF !== null && !clsList.some(c => Number(c.grade) === gradeF)) continue;

    if (qFold) {
      const hay = foldVi(`${x.name} ${x.username} ${clsList.map(c => c.name).join(' ')}`);
      if (!hay.includes(qFold)) continue;
    }

    const dupKey = x.dob ? `${foldVi(x.name)}|${x.dob}` : '';
    const possibleDups = tab === 'pending' && dupKey ? (activeKeyMap.get(dupKey) || []).filter(p => p.id !== x.id) : [];

    filtered.push({
      id: x.id,
      username: x.username,
      name: x.name,
      role: x.role,
      status: x.status,
      dob: x.dob || null,
      must_change: !!x.must_change,
      created: x.created,
      last_login: lg?.last_seen || null,
      last_seen_label: lg ? lg.label : 'Chưa vào',
      has_activity: !!lg?.has_activity,
      classes: clsList,
      class_count: x.role === 'student' ? clsList.length : (teacherClassCnt.get(x.id) || 0),
      perm_template: x.role === 'admin' ? 'Toàn quyền' : x.role === 'teacher' ? ({ teacher: 'Giáo viên', head: 'Tổ trưởng', full: 'Toàn quyền', custom: 'Tùy chỉnh' }[effectivePermsOf(x).template] || 'Giáo viên') : '',
      possible_dups: possibleDups,
    });
  }

  // Sắp xếp (A4: Tên A-Z xếp theo TÊN trước, rồi đệm và họ, đúng bảng chữ cái tiếng Việt)
  const sort = String(d.sort || (tab === 'pending' ? 'created' : 'name'));
  const dir = d.dir === 'desc' ? -1 : 1;
  filtered.sort((a, b) => {
    if (sort === 'created') return ((a.created || 0) - (b.created || 0)) * dir;
    if (sort === 'last_login') return ((a.last_login || 0) - (b.last_login || 0)) * dir;
    if (sort === 'role') return a.role.localeCompare(b.role) * dir || compareViName(a.name, b.name);
    return compareViName(a.name, b.name) * dir;
  });

  const pageSize = [25, 50, 100].includes(Number(d.page_size)) ? Number(d.page_size) : 50;
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(pages, Number(d.page) || 1));
  const start = (page - 1) * pageSize;
  const rows = filtered.slice(start, start + pageSize).map(r => ({
    ...r,
    avatar: avatarDescriptor(u, r.id),
  }));

  return {
    counts,
    total,
    page,
    pages,
    page_size: pageSize,
    from: total ? start + 1 : 0,
    to: Math.min(total, start + pageSize),
    rows,
    all_matching_ids: filtered.map(r => r.id),
  };
}

export function userProfileDrawer(u, d = {}) {
  const target = one("SELECT id, username, name, role, status, dob, must_change, created FROM users WHERE id=? AND status<>'deleted'", String(d.user_id || ''));
  assertCanManageTargetUser(u, target, 'stu_edit');
  const classes = target.role === 'student'
    ? all(`SELECT c.id, c.name, c.grade, m.status, m.joined FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND c.archived=0 ORDER BY c.name`, target.id)
    : all(`SELECT id, name, grade, created FROM classes WHERE teacher_id=? AND archived=0 ORDER BY name`, target.id);
  const attempts = target.role === 'student'
    ? all(`SELECT a.id, a.score, a.submitted, a.started, coalesce(s.title, e.title, 'Bài làm') title
           FROM attempts a LEFT JOIN sets s ON s.id=a.set_id LEFT JOIN exams e ON e.id=s.exam_id
           WHERE a.user_id=? ORDER BY a.started DESC LIMIT 15`, target.id)
    : [];
  let logins = [];
  try {
    const r = one('SELECT last_login FROM activity_logins WHERE user_id=?', target.id);
    if (r?.last_login) logins.push({ at: r.last_login, ua: 'Đăng nhập gần nhất' });
  } catch { }
  const lastSeen = lastSeenOf(target.id);
  const hasAct = !!lastSeen || everLoggedIn(target.id);
  const lastSeenLabel = lastSeen ? relLabel(lastSeen) : (hasAct ? 'Có hoạt động' : 'Chưa vào');
  const sessions = one('SELECT count(*) n FROM sessions WHERE user_id=? AND expires>?', target.id, now()).n;
  const history = all(`SELECT a.*, u2.name actor_name FROM audit a LEFT JOIN users u2 ON u2.id=a.user_id
    WHERE a.target LIKE ? OR a.user_id=? ORDER BY a.at DESC LIMIT 20`, `%${target.id}%`, target.id);
  return {
    user: { ...target, avatar: avatarDescriptor(u, target.id), last_login: lastSeen, last_seen_label: lastSeenLabel, must_change: !!target.must_change, perm_template: target.role === 'admin' ? 'Toàn quyền' : target.role === 'teacher' ? 'Giáo viên' : '' },
    classes,
    attempts,
    logins,
    active_sessions: sessions,
    history,
  };
}

export function suggestUsername(u, d = {}) {
  if (u.role === 'student') throw new E('Không có quyền.', 403);
  const baseName = foldVi(d.name || '').replace(/[^a-z0-9]/g, '');
  const dobRaw = String(d.dob || '').trim();
  let ddmm = '';
  const mIso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobRaw);
  const mVn = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(dobRaw);
  if (mIso) ddmm = mIso[3] + mIso[2];
  else if (mVn) ddmm = mVn[1].padStart(2, '0') + mVn[2].padStart(2, '0');
  const base = (baseName + ddmm).slice(0, 28) || 'user';
  const typed = String(d.username || '').trim().toLowerCase();
  const checkName = typed || base;
  const taken = !!one('SELECT 1 FROM users WHERE lower(username)=?', checkName);
  let suggestion = base;
  if (one('SELECT 1 FROM users WHERE lower(username)=?', suggestion)) {
    let k = 2;
    while (one('SELECT 1 FROM users WHERE lower(username)=?', `${base}${k}`)) k++;
    suggestion = `${base}${k}`;
  }
  return { check: checkName, taken, suggestion };
}

export function usersBulkAction(u, d = {}) {
  const ids = [...new Set((Array.isArray(d.user_ids) ? d.user_ids : []).map(String).filter(Boolean))];
  if (!ids.length) throw new E('Hãy chọn ít nhất một tài khoản.');
  const action = String(d.action || '');
  const permByAction = {
    approve: 'stu_approve', reject: 'stu_approve',
    assign_class: 'cls_students', move_class: 'cls_students',
    lock: 'stu_lock', unlock: 'stu_lock',
    reset_pass: 'stu_reset_pass', delete: 'stu_trash',
  };
  const reqPerm = permByAction[action];
  if (!reqPerm) throw new E('Thao tác không hợp lệ.', 400);
  const t = now();

  // Kiểm quyền & phạm vi trên máy chủ cho TỪNG tài khoản đích trước (chặn 403 + ghi nhật ký nếu GV thử chạm admin!)
  for (const id of ids) {
    const tgt = one("SELECT id, name, username, role, status FROM users WHERE id=? AND status<>'deleted'", id);
    if (tgt) assertCanManageTargetUser(u, tgt, reqPerm);
  }

  // Chốt an toàn: không tự khóa / tự xóa chính mình, luôn còn ít nhất 1 admin hoạt động
  if (['lock', 'delete', 'reject'].includes(action)) {
    if (ids.includes(u.id)) throw new E('Không thể tự khóa hoặc xóa chính tài khoản của bạn.', 400);
    const activeAdmins = all("SELECT id FROM users WHERE role='admin' AND status='active'").map(x => x.id);
    const remaining = activeAdmins.filter(aid => !ids.includes(aid));
    if (!remaining.length) throw new E('Hệ thống phải luôn còn ít nhất một quản trị viên đang hoạt động.', 400);
  }

  let affected = 0;
  const resetSlips = [];
  tx(() => {
    for (const id of ids) {
      const x = one("SELECT id, name, username, role, status FROM users WHERE id=? AND status<>'deleted'", id);
      if (!x) continue;
      if (action === 'approve') {
        run("UPDATE users SET status='active' WHERE id=?", id);
        if (d.class_id) {
          run("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?) ON CONFLICT(class_id,user_id) DO UPDATE SET status='active', joined=excluded.joined", String(d.class_id), id, t);
        } else {
          run("UPDATE members SET status='active', joined=? WHERE user_id=? AND status='pending'", t, id);
        }
        notify(id, 'pending', 'Tài khoản đã được duyệt', 'Bạn đã có thể đăng nhập và học trên EduMax.', 'approved:' + id);
        affected++;
      } else if (action === 'reject') {
        const reason = String(d.reason || 'Chưa đủ thông tin xác minh').trim().slice(0, 300);
        run("UPDATE users SET status='locked' WHERE id=?", id);
        run("DELETE FROM members WHERE user_id=? AND status='pending'", id);
        notify(id, 'pending', 'Yêu cầu tài khoản bị từ chối', `Lý do: ${reason}`, 'rejected:' + id);
        affected++;
      } else if (action === 'assign_class' && d.class_id) {
        run("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?) ON CONFLICT(class_id,user_id) DO UPDATE SET status='active'", String(d.class_id), id, t);
        affected++;
      } else if (action === 'move_class' && d.to_class_id) {
        if (d.from_class_id) run('DELETE FROM members WHERE class_id=? AND user_id=?', String(d.from_class_id), id);
        run("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?) ON CONFLICT(class_id,user_id) DO UPDATE SET status='active'", String(d.to_class_id), id, t);
        affected++;
      } else if (action === 'lock') {
        run("UPDATE users SET status='locked' WHERE id=?", id);
        run('DELETE FROM sessions WHERE user_id=?', id);
        affected++;
      } else if (action === 'unlock') {
        run("UPDATE users SET status='active' WHERE id=?", id);
        affected++;
      } else if (action === 'reset_pass') {
        const p = tempPass();
        run('UPDATE users SET pass=?, must_change=1 WHERE id=?', hash(p), id);
        run('DELETE FROM sessions WHERE user_id=?', id);
        resetSlips.push({ id: x.id, name: x.name, username: x.username, pass: p });
        affected++;
      } else if (action === 'delete') {
        // Xóa vào Thùng rác 30 ngày — KHÔNG xóa bài làm và điểm trong báo cáo lớp!
        run("UPDATE users SET status='deleted' WHERE id=?", id);
        run('DELETE FROM sessions WHERE user_id=?', id);
        affected++;
      }
    }
  });
  log(u, `thao tác hàng loạt (${action})`, `${affected} tài khoản`);
  return { ok: true, action, affected, slips: resetSlips };
}

export function auditLogList(u, d = {}) {
  if (u.role !== 'admin' && !checkPerm(u, 'sys_audit').ok) throw new E('Bạn không có quyền xem nhật ký hệ thống.', 403);
  const qFold = foldVi(d.q || '');
  const limit = Math.max(10, Math.min(300, Number(d.limit) || 100));
  const rows = all(`SELECT a.id, a.user_id, a.action, a.target, a.at, u.name actor_name, u.username actor_username
    FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.at DESC LIMIT 500`);
  const filtered = qFold
    ? rows.filter(r => foldVi(`${r.actor_name || ''} ${r.actor_username || ''} ${r.action} ${r.target}`).includes(qFold))
    : rows;
  return { total: filtered.length, rows: filtered.slice(0, limit) };
}
