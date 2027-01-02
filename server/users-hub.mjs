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

const shortClsName = s => String(s || '').replace(/\s*[-–—]\s*[^-–—]+$/, '').trim() || String(s || '');

function userClassesMap() {
  const map = new Map(); // user_id -> [{ id, name, short_name, school, grade, status }]
  for (const r of all(`SELECT m.user_id, m.class_id, m.status mstatus, c.name, c.school, c.grade
    FROM members m JOIN classes c ON c.id=m.class_id WHERE c.archived=0`)) {
    if (!map.has(r.user_id)) map.set(r.user_id, []);
    map.get(r.user_id).push({ id: r.class_id, name: r.name, short_name: shortClsName(r.name), school: r.school || '', grade: r.grade, status: r.mstatus });
  }
  const tMap = new Map(); // teacher_id -> count of active classes
  for (const r of all('SELECT teacher_id, count(*) n FROM classes WHERE archived=0 GROUP BY teacher_id')) {
    tMap.set(r.teacher_id, r.n);
  }
  const tStuMap = new Map(); // teacher_id -> distinct active students
  for (const r of all(`SELECT c.teacher_id, count(DISTINCT m.user_id) n FROM classes c JOIN members m ON m.class_id=c.id AND m.status='active' WHERE c.archived=0 GROUP BY c.teacher_id`)) {
    tStuMap.set(r.teacher_id, r.n);
  }
  return { map, tMap, tStuMap };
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
  const { map: clsMap, tMap: teacherClassCnt, tStuMap: teacherStuCnt } = userClassesMap();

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
    if (x.role === 'student' && x.status === 'active' && (!lg || !lg.has_activity)) counts.never_logged++;
    if (x.status === 'active' && x.dob) {
      const k = `${foldVi(x.name)}|${x.dob}`;
      if (!activeKeyMap.has(k)) activeKeyMap.set(k, []);
      activeKeyMap.get(k).push({ id: x.id, username: x.username, name: x.name });
    }
  }

  const filtered = [];
  for (const x of visibleUsers) {
    // Lọc theo tab (nếu đang bật bộ lọc never_logged hoặc status='locked' từ thẻ KPI thì giữ khớp 100% với thẻ KPI)
    if (tab === 'students' && !neverLogged && statusF !== 'locked' && x.role !== 'student') continue;
    if (tab === 'teachers' && !['teacher', 'admin'].includes(x.role)) continue;
    if (tab === 'pending' && x.status !== 'pending') continue;

    if (roleF && x.role !== roleF) continue;
    if (statusF && x.status !== statusF) continue;

    const lg = logins.get(x.id);
    if (neverLogged && (x.role !== 'student' || x.status !== 'active' || (lg && lg.has_activity))) continue;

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
      student_count: x.role === 'student' ? 0 : (teacherStuCnt.get(x.id) || 0),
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

const ACT_MAP = {
  delete: 'Xóa tài khoản',
  reset_pass: 'Đặt lại mật khẩu',
  lock: 'Khóa tài khoản',
  unlock: 'Mở khóa tài khoản',
  approve: 'Duyệt tài khoản',
  reject: 'Từ chối tài khoản',
  assign_class: 'Xếp lớp',
  move_class: 'Chuyển lớp',
  snake: 'Xếp chỗ hình chữ S',
  random: 'Xếp chỗ ngẫu nhiên',
  interleave: 'Xếp chỗ xen kẽ lớp',
};

function humanizeAuditRow(r, nameById, clsById, examById) {
  let act = String(r.action || '').trim();
  const bulkM = /^thao tác hàng loạt \(([^)]+)\)$/.exec(act);
  if (bulkM && ACT_MAP[bulkM[1]]) act = ACT_MAP[bulkM[1]];
  else if (ACT_MAP[act]) act = ACT_MAP[act];
  else act = act.replace(/\b(delete|reset_pass|lock|unlock|approve|reject|snake|random)\b/g, m => ACT_MAP[m] || m);

  let tgt = String(r.target || '').trim();
  // Thay thế mã UUID/ID bằng tên thật (người dùng / lớp / đề thi)
  const uuidRe = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
  tgt = tgt.replace(uuidRe, id => nameById.get(id) || clsById.get(id) || examById.get(id) || id.slice(0, 8));
  if (nameById.has(tgt)) tgt = nameById.get(tgt);
  else if (clsById.has(tgt)) tgt = `Lớp ${clsById.get(tgt)}`;
  else if (examById.has(tgt)) tgt = `Đề ${examById.get(tgt)}`;

  let kind = 'other';
  const low = foldVi(act);
  if (/xoa|khoa|mo khoa|duyet|mat khau|tai khoan|ho so/.test(low)) kind = 'user';
  else if (/lop|xep lop|chuyen lop/.test(low)) kind = 'class';
  else if (/thi|sbd|so do|phong|diem|de/.test(low)) kind = 'exam';
  else if (/quyen/.test(low)) kind = 'perm';
  return { ...r, action_label: act, target_label: tgt || '—', kind };
}

export function auditLogList(u, d = {}) {
  if (u.role !== 'admin' && !checkPerm(u, 'sys_audit').ok) throw new E('Bạn không có quyền xem nhật ký hệ thống.', 403);
  const qFold = foldVi(d.q || '');
  const actorF = String(d.actor_id || '');
  const kindF = String(d.kind || '');
  const fromMs = d.date_from ? Date.parse(`${d.date_from}T00:00:00+07:00`) : null;
  const toMs = d.date_to ? Date.parse(`${d.date_to}T23:59:59+07:00`) : null;

  const nameById = new Map(all('SELECT id, name FROM users').map(x => [x.id, x.name]));
  const clsById = new Map(all('SELECT id, name FROM classes').map(x => [x.id, x.name]));
  const examById = new Map(all('SELECT id, title FROM exams').map(x => [x.id, x.title]));

  const rawRows = all(`SELECT a.id, a.user_id, a.action, a.target, a.at, u.name actor_name, u.username actor_username
    FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.at DESC LIMIT 2000`);

  // Gộp các việc giống nhau do cùng người làm trong vòng 5 giây
  const grouped = [];
  for (const r of rawRows) {
    const h = humanizeAuditRow(r, nameById, clsById, examById);
    const prev = grouped[grouped.length - 1];
    if (prev && prev.user_id === h.user_id && prev.action_label === h.action_label && Math.abs(prev.at - h.at) <= 5000) {
      prev.group_count = (prev.group_count || 1) + 1;
      if (prev.targets.length < 3 && h.target_label && !prev.targets.includes(h.target_label)) prev.targets.push(h.target_label);
      prev.target_label = `${prev.targets.join(', ')}${prev.group_count > prev.targets.length ? ` (+${prev.group_count - prev.targets.length} mục)` : ''}`;
    } else {
      grouped.push({ ...h, group_count: 1, targets: h.target_label ? [h.target_label] : [] });
    }
  }

  const filtered = grouped.filter(r => {
    if (actorF && r.user_id !== actorF) return false;
    if (kindF && r.kind !== kindF) return false;
    if (fromMs && Number.isFinite(fromMs) && r.at < fromMs) return false;
    if (toMs && Number.isFinite(toMs) && r.at > toMs) return false;
    if (qFold && !foldVi(`${r.actor_name || ''} ${r.actor_username || ''} ${r.action_label} ${r.target_label}`).includes(qFold)) return false;
    return true;
  });

  const pageSize = [25, 50, 100].includes(Number(d.page_size)) ? Number(d.page_size) : 50;
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(pages, Number(d.page) || 1));
  const start = (page - 1) * pageSize;
  const actors = [...new Map(rawRows.filter(r => r.user_id).map(r => [r.user_id, { id: r.user_id, name: r.actor_name || r.actor_username || r.user_id }])).values()];
  return { total, page, pages, page_size: pageSize, from: total ? start + 1 : 0, to: Math.min(total, start + pageSize), rows: filtered.slice(start, start + pageSize), actors };
}

/* ---------- A5 & C: Nhập Excel 8 cột ngay tại trang Người dùng (Kiểm tra 3 nhóm + Không ghi đè) ---------- */
function parseDobImport(raw) {
  const s = String(raw || '').trim();
  if (!s) return { ok: true, iso: '' };
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { ok: true, iso: s };
  const m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(s);
  if (!m) return { ok: false, iso: s };
  return { ok: true, iso: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` };
}

export function usersImportPreview(u, d = {}) {
  if (u.role !== 'admin' && !checkPerm(u, 'stu_create').ok) throw new E('Bạn không có quyền nhập danh sách tài khoản.', 403);
  const rawRows = Array.isArray(d.rows) ? d.rows.slice(0, 1000) : [];
  const existUsers = all("SELECT id, username, name, dob FROM users WHERE status<>'deleted'");
  const existByUname = new Set(existUsers.map(x => x.username.toLowerCase()));
  const existByNameDob = new Map(existUsers.filter(x => x.dob).map(x => [`${foldVi(x.name)}|${x.dob}`, x]));
  const seenUname = new Set();

  const items = rawRows.map((r, idx) => {
    const name = String(r[0] || '').trim();
    const dobR = parseDobImport(r[1]);
    const gender = String(r[2] || '').trim();
    const class_name = String(r[3] || '').trim();
    const school = String(r[4] || '').trim();
    let username = String(r[5] || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    if (!username && name) {
      const ddmm = dobR.ok && dobR.iso ? dobR.iso.slice(8, 10) + dobR.iso.slice(5, 7) : '';
      username = (foldVi(name).replace(/[^a-z0-9]/g, '') + ddmm).slice(0, 24);
    }
    const parent = String(r[6] || '').trim();
    const pass = String(r[7] || '').trim();

    const errs = [];
    if (name.length < 2) errs.push('Thiếu hoặc tên quá ngắn');
    if (!dobR.ok) errs.push('Ngày sinh sai định dạng');
    if (!username || username.length < 3) errs.push('Tên đăng nhập quá ngắn');

    let bucket = 'valid', dupReason = '';
    if (errs.length) bucket = 'fix';
    else if (existByUname.has(username) || seenUname.has(username)) { bucket = 'duplicate'; dupReason = `Trùng tên đăng nhập "${username}"`; }
    else if (dobR.iso && existByNameDob.has(`${foldVi(name)}|${dobR.iso}`)) {
      const ex = existByNameDob.get(`${foldVi(name)}|${dobR.iso}`);
      bucket = 'duplicate';
      dupReason = `Có thể trùng với ${ex.name} (@${ex.username})`;
    }
    if (username) seenUname.add(username);
    return { row_no: idx + 1, name, dob: dobR.iso, gender, class_name, school, username, parent, pass, bucket, errs, dup_reason: dupReason };
  });

  return {
    counts: {
      valid: items.filter(x => x.bucket === 'valid').length,
      fix: items.filter(x => x.bucket === 'fix').length,
      duplicate: items.filter(x => x.bucket === 'duplicate').length,
    },
    items,
  };
}

export function usersImportCommit(u, d = {}) {
  if (u.role !== 'admin' && !checkPerm(u, 'stu_create').ok) throw new E('Bạn không có quyền tạo tài khoản hàng loạt.', 403);
  const pv = usersImportPreview(u, d);
  const toCreate = pv.items.filter(x => x.bucket === 'valid');
  if (!toCreate.length) throw new E('Không có dòng hợp lệ nào để tạo tài khoản.', 400);

  const classes = u.role === 'admin'
    ? all('SELECT id, name, school FROM classes WHERE archived=0')
    : all('SELECT id, name, school FROM classes WHERE teacher_id=? AND archived=0', u.id);
  const clsByFold = new Map(classes.map(c => [foldVi(c.name), c]));
  const fallbackClsId = d.default_class_id ? String(d.default_class_id) : '';
  const t = now();
  const slips = [];

  tx(() => {
    for (const it of toCreate) {
      if (one('SELECT 1 FROM users WHERE lower(username)=?', it.username)) continue; // KHÔNG tự ghi đè tài khoản cũ!
      const id = uid();
      const pw = it.pass && it.pass.length >= 6 ? it.pass : tempPass();
      run(`INSERT INTO users(id,username,name,role,status,pass,dob,must_change,created) VALUES(?,?,?,'student','active',?,?,1,?)`,
        id, it.username, it.name, hash(pw), it.dob || null, t);
      const matchedCls = (it.class_name && clsByFold.get(foldVi(it.class_name))) || (fallbackClsId ? classes.find(c => c.id === fallbackClsId) : null);
      if (matchedCls) {
        run("INSERT OR IGNORE INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)", matchedCls.id, id, t);
      }
      slips.push({ id, name: it.name, dob: it.dob, gender: it.gender, class_name: matchedCls?.name || it.class_name, school: matchedCls?.school || it.school, username: it.username, parent: it.parent, pass: pw });
    }
  });

  log(u, 'nhập Excel tạo tài khoản', `${slips.length} học sinh`);
  return { ok: true, created: slips.length, skipped: pv.items.length - slips.length, slips };
}

export function userQuickUpdate(u, d = {}) {
  const tid = String(d.user_id || '');
  const target = one("SELECT * FROM users WHERE id=? AND status<>'deleted'", tid);
  assertCanManageTargetUser(u, target, 'stu_edit');
  const name = d.name !== undefined ? String(d.name || '').trim() : target.name;
  if (!name || name.length < 2 || name.length > 80) throw new E('Họ và tên phải từ 2 đến 80 ký tự.', 400);
  const dobR = d.dob !== undefined ? parseDobImport(d.dob) : { ok: true, iso: target.dob || '' };
  if (!dobR.ok) throw new E('Ngày sinh không hợp lệ (DD/MM/YYYY hoặc YYYY-MM-DD).', 400);
  run('UPDATE users SET name=?, dob=? WHERE id=?', name, dobR.iso || null, target.id);
  log(u, 'sửa thông tin tài khoản', `${target.name}${name !== target.name ? ` → ${name}` : ''}`);
  return { ok: true, id: target.id, name, dob: dobR.iso || null };
}
