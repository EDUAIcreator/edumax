// Nâng cấp Phân quyền Giáo viên (Đợt 2) & Dọn dữ liệu / Gộp trùng 30 ngày (Đợt 3) — server/rbac-hub.mjs:
// - 7 nhóm quyền a-g (22 công tắc) × 3 phạm vi (own: Lớp mình dạy | grade: Khối | school: Toàn trường).
// - 3 mẫu quyền có sẵn: Giáo viên (mặc định, áp cho mọi GV hiện có), Tổ trưởng (theo khối/môn), Toàn quyền (mặc định TẮT).
// - Chốt an toàn trên máy chủ: không tự tăng quyền, không cấp quyền mình không có, không chạm quản trị viên,
//   luôn còn >=1 quản trị viên hoạt động, xác nhận mật khẩu khi cấp quyền, hiệu lực tức thì không cần đăng nhập lại.
// - Dọn dữ liệu (nghi trùng, tên HOA/thường, chưa có lớp) & Gộp trùng giữ bài làm/điểm, hoàn tác trong 30 ngày.
import { all, one, run, tx, uid, now } from './db.mjs';
import { E, log, check as verify } from './auth.mjs';
const foldVi = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();

/* ---------- Khởi tạo bảng Đợt 2 & Đợt 3 (idempotent) ---------- */
run(`CREATE TABLE IF NOT EXISTS teacher_perms(
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  template TEXT NOT NULL DEFAULT 'teacher',
  perms_json TEXT NOT NULL DEFAULT '{}',
  grades_json TEXT NOT NULL DEFAULT '[]',
  expires_at INTEGER,
  updated_by TEXT,
  updated INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS user_merge_history(
  id TEXT PRIMARY KEY,
  keep_id TEXT NOT NULL,
  merge_id TEXT NOT NULL,
  keep_name TEXT NOT NULL,
  merge_name TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  undone INTEGER NOT NULL DEFAULT 0,
  actor_id TEXT NOT NULL,
  created INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
)`);

/* ---------- Danh mục chuẩn 7 nhóm quyền (a–g) ---------- */
export const PERM_GROUPS = [
  { key: 'a', label: 'a. Lớp học', items: [
    { key: 'cls_create', label: 'Tạo, sửa, lưu trữ lớp' },
    { key: 'cls_students', label: 'Thêm, chuyển, gỡ học sinh khỏi lớp' },
  ]},
  { key: 'b', label: 'b. Tài khoản học sinh', items: [
    { key: 'stu_approve', label: 'Duyệt tài khoản học sinh' },
    { key: 'stu_create', label: 'Tạo & nhập Excel học sinh' },
    { key: 'stu_edit', label: 'Sửa thông tin học sinh' },
    { key: 'stu_lock', label: 'Khóa / mở khóa học sinh' },
    { key: 'stu_reset_pass', label: 'Đặt lại mật khẩu học sinh' },
    { key: 'stu_trash', label: 'Xóa học sinh vào Thùng rác' },
  ]},
  { key: 'c', label: 'c. Đề và bài', items: [
    { key: 'exam_author', label: 'Soạn đề' },
    { key: 'exam_assign', label: 'Giao bài' },
    { key: 'exam_grade', label: 'Chấm & công bố điểm' },
    { key: 'exam_bank_manage', label: 'Quản lý Ngân hàng đề chung' },
  ]},
  { key: 'd', label: 'd. Thi', items: [
    { key: 'thi_manage', label: 'Đợt thi, lịch, phòng, SBD, sơ đồ, điểm danh' },
  ]},
  { key: 'e', label: 'e. Nội dung', items: [
    { key: 'content_materials', label: 'Học liệu' },
    { key: 'content_news', label: 'Tin tức & Sự kiện' },
    { key: 'content_arena', label: 'Đấu trường' },
    { key: 'content_avatar', label: 'Duyệt ảnh đại diện' },
  ]},
  { key: 'f', label: 'f. Dữ liệu', items: [
    { key: 'data_reports', label: 'Xem báo cáo' },
    { key: 'data_export', label: 'Xuất Excel' },
    { key: 'data_restore', label: 'Khôi phục từ Thùng rác' },
  ]},
  { key: 'g', label: 'g. Hệ thống (mặc định TẮT)', sensitive: true, items: [
    { key: 'sys_subjects', label: 'Quản lý môn học' },
    { key: 'sys_settings', label: 'Cài đặt chung hệ thống' },
    { key: 'sys_audit', label: 'Xem nhật ký hệ thống' },
    { key: 'sys_teachers', label: 'Quản lý tài khoản giáo viên' },
    { key: 'sys_grant', label: 'Cấp quyền cho giáo viên khác' },
  ]},
];

export const ALL_PERM_KEYS = PERM_GROUPS.flatMap(g => g.items.map(i => i.key));
const GROUP_G_KEYS = new Set(PERM_GROUPS.find(g => g.key === 'g').items.map(i => i.key));
const SCOPE_RANK = { none: 0, own: 1, grade: 2, school: 3 };

export function buildTemplatePerms(template = 'teacher') {
  const perms = {};
  for (const g of PERM_GROUPS) {
    for (const it of g.items) {
      if (template === 'full') {
        perms[it.key] = { on: true, scope: 'school' };
      } else if (template === 'head') {
        perms[it.key] = g.key === 'g' ? { on: false, scope: 'own' } : { on: true, scope: 'grade' };
      } else {
        // Mặc định "Giáo viên": nhóm a–f trong phạm vi Lớp mình dạy, nhóm g TẮT
        perms[it.key] = g.key === 'g' ? { on: false, scope: 'own' } : { on: true, scope: 'own' };
      }
    }
  }
  return perms;
}

/** Đọc quyền hiệu lực TỨC THÌ từ DB (không cache phiên -> đổi quyền có hiệu lực ngay!). */
export function effectivePermsOf(u) {
  if (!u) return { template: 'none', perms: {}, grades: [], expired: false, isAdmin: false };
  if (u.role === 'admin') {
    return { template: 'admin', perms: buildTemplatePerms('full'), grades: [1,2,3,4,5,6,7,8,9,10,11,12], expired: false, isAdmin: true };
  }
  if (u.role !== 'teacher') {
    return { template: 'student', perms: {}, grades: [], expired: false, isAdmin: false };
  }
  const row = one('SELECT * FROM teacher_perms WHERE user_id=?', u.id);
  if (!row) {
    return { template: 'teacher', perms: buildTemplatePerms('teacher'), grades: [], expired: false, isAdmin: false };
  }
  const expired = !!(row.expires_at && row.expires_at < now());
  if (expired) {
    return { template: 'teacher', perms: buildTemplatePerms('teacher'), grades: [], expired: true, expires_at: row.expires_at, isAdmin: false };
  }
  let stored = {};
  try { stored = JSON.parse(row.perms_json || '{}'); } catch { stored = {}; }
  let grades = [];
  try { grades = JSON.parse(row.grades_json || '[]').map(Number).filter(n => n >= 1 && n <= 12); } catch { grades = []; }
  const base = buildTemplatePerms(row.template || 'teacher');
  const merged = {};
  for (const k of ALL_PERM_KEYS) {
    const s = stored[k];
    if (s && typeof s === 'object') {
      merged[k] = {
        on: !!s.on,
        scope: ['own', 'grade', 'school'].includes(s.scope) ? s.scope : (base[k]?.scope || 'own'),
      };
    } else {
      merged[k] = base[k] || { on: false, scope: 'own' };
    }
  }
  return { template: row.template || 'teacher', perms: merged, grades, expired: false, expires_at: row.expires_at || null, isAdmin: false };
}

/** Kiểm quyền 1 khóa cụ thể ở máy chủ. Trả về { ok, scope, grades }. */
export function checkPerm(u, permKey) {
  if (!u) return { ok: false, scope: 'none', grades: [] };
  if (u.role === 'admin') return { ok: true, scope: 'school', grades: [1,2,3,4,5,6,7,8,9,10,11,12] };
  const eff = effectivePermsOf(u);
  const p = eff.perms[permKey];
  if (!p || !p.on) return { ok: false, scope: 'none', grades: eff.grades };
  return { ok: true, scope: p.scope || 'own', grades: eff.grades };
}

/** Tập lớp mà giáo viên có quyền truy cập theo phạm vi (own / grade / school). */
export function allowedClassIdsForPerm(u, permKey) {
  const c = checkPerm(u, permKey);
  if (!c.ok) return { ok: false, scope: 'none', classIds: new Set(), grades: [] };
  if (c.scope === 'school') {
    return { ok: true, scope: 'school', classIds: new Set(all('SELECT id FROM classes WHERE archived=0').map(x => x.id)), grades: c.grades };
  }
  if (c.scope === 'grade') {
    const ownIds = all('SELECT id, grade FROM classes WHERE teacher_id=? AND archived=0', u.id);
    const gradeSet = new Set([...c.grades, ...ownIds.map(x => x.grade).filter(Boolean)]);
    const ids = new Set(ownIds.map(x => x.id));
    if (gradeSet.size) {
      for (const r of all(`SELECT id FROM classes WHERE archived=0 AND grade IN (${[...gradeSet].map(() => '?').join(',')})`, ...gradeSet)) ids.add(r.id);
    }
    return { ok: true, scope: 'grade', classIds: ids, grades: [...gradeSet] };
  }
  // own: chỉ lớp giáo viên này dạy (hoặc là giáo viên cùng dạy)
  const ids = new Set(all('SELECT id FROM classes WHERE teacher_id=? AND archived=0', u.id).map(x => x.id));
  try {
    for (const r of all('SELECT class_id FROM class_co_teachers WHERE teacher_id=?', u.id)) ids.add(r.class_id);
  } catch { }
  return { ok: true, scope: 'own', classIds: ids, grades: c.grades };
}

/** Kiểm giáo viên u có được xem/thao tác trên học sinh targetUserId theo permKey không. */
export function assertCanManageTargetUser(u, targetUser, permKey) {
  if (!targetUser) throw new E('Không tìm thấy tài khoản.', 404);
  if (u.role === 'admin') return true;

  // Chốt an toàn: giáo viên (kể cả Toàn quyền) KHÔNG ĐƯỢC tác động tài khoản quản trị viên!
  if (targetUser.role === 'admin') {
    log(u, 'bị chặn: thử thao tác tài khoản quản trị viên', `${permKey} -> ${targetUser.username}`);
    throw new E('Giáo viên không được thay đổi vai trò, mật khẩu hay trạng thái của quản trị viên.', 403);
  }
  if (targetUser.role === 'teacher') {
    const cp = checkPerm(u, 'sys_teachers');
    if (!cp.ok) {
      log(u, 'bị chặn: thiếu quyền quản lý giáo viên', `${permKey} -> ${targetUser.username}`);
      throw new E('Bạn không có quyền quản lý tài khoản giáo viên.', 403);
    }
    return true;
  }
  // Học sinh: kiểm quyền + phạm vi (own / grade / school)
  const scopeInfo = allowedClassIdsForPerm(u, permKey);
  if (!scopeInfo.ok) {
    log(u, 'bị chặn: thiếu quyền', `${permKey} -> ${targetUser.username}`);
    throw new E('Bạn không có quyền thực hiện thao tác này (quyền đã tắt hoặc chưa được cấp).', 403);
  }
  if (scopeInfo.scope === 'school') return true;
  const stuClasses = all("SELECT class_id FROM members WHERE user_id=?", targetUser.id).map(x => x.class_id);
  const inScope = stuClasses.some(cid => scopeInfo.classIds.has(cid));
  if (!inScope) {
    log(u, 'bị chặn: ngoài phạm vi quyền', `${permKey} (${scopeInfo.scope}) -> ${targetUser.username}`);
    throw new E(scopeInfo.scope === 'grade'
      ? 'Học sinh này không thuộc khối bạn được phân quyền.'
      : 'Học sinh này không thuộc lớp bạn phụ trách.', 403);
  }
  return true;
}

/* =========================================================================
 * API PHÂN QUYỀN GIÁO VIÊN (ĐỢT 2)
 * ========================================================================= */
export function permCatalog(u) {
  if (u.role === 'student') throw new E('Không có quyền.', 403);
  return {
    groups: PERM_GROUPS,
    templates: {
      teacher: { label: 'Giáo viên (Mặc định)', perms: buildTemplatePerms('teacher') },
      head: { label: 'Tổ trưởng (Theo khối/môn)', perms: buildTemplatePerms('head') },
      full: { label: 'Toàn quyền (Toàn trường)', perms: buildTemplatePerms('full') },
    },
    my_perms: effectivePermsOf(u),
  };
}

export function teacherPermsList(u) {
  const cp = checkPerm(u, 'sys_grant');
  if (!cp.ok) throw new E('Bạn không có quyền xem/cấp phân quyền giáo viên.', 403);
  const teachers = all("SELECT id, username, name, role, status FROM users WHERE role='teacher' AND status<>'deleted' ORDER BY name");
  return teachers.map(t => {
    const eff = effectivePermsOf(t);
    const activeCount = Object.values(eff.perms).filter(x => x.on).length;
    const hasSensitive = Object.entries(eff.perms).some(([k, v]) => v.on && (GROUP_G_KEYS.has(k) || v.scope === 'school'));
    return {
      id: t.id, username: t.username, name: t.name, status: t.status,
      template: eff.template, perms: eff.perms, grades: eff.grades,
      expires_at: eff.expires_at || null, expired: eff.expired,
      active_count: activeCount, total_count: ALL_PERM_KEYS.length, has_sensitive: hasSensitive,
    };
  });
}

export function saveTeacherPerms(u, d = {}) {
  const cp = checkPerm(u, 'sys_grant');
  if (!cp.ok) {
    log(u, 'bị chặn: thử cấp quyền không hợp lệ', String(d.user_id || ''));
    throw new E('Bạn không có quyền cấp phân quyền.', 403);
  }
  const targetId = String(d.user_id || '');
  // Chốt an toàn 1: không tự tăng quyền cho chính mình!
  if (targetId === u.id) {
    log(u, 'bị chặn: thử tự cấp quyền cho chính mình', u.username);
    throw new E('Không thể tự cấp hoặc tăng quyền cho chính tài khoản của mình.', 403);
  }
  const target = one("SELECT id, username, name, role, status FROM users WHERE id=? AND status<>'deleted'", targetId);
  if (!target) throw new E('Không tìm thấy tài khoản giáo viên.', 404);
  if (target.role === 'admin') {
    log(u, 'bị chặn: thử đổi quyền quản trị viên', target.username);
    throw new E('Không thể thay đổi quyền của quản trị viên.', 403);
  }
  if (target.role !== 'teacher') throw new E('Chỉ áp dụng phân quyền công tắc cho tài khoản giáo viên.', 400);

  // Chốt an toàn 2: xác nhận lại mật khẩu của chính người thao tác!
  const actorRow = one('SELECT pass FROM users WHERE id=?', u.id);
  if (!d.confirm_pass || !verify(String(d.confirm_pass), actorRow?.pass || '')) {
    throw new E('Vui lòng nhập đúng mật khẩu của bạn để xác nhận cấp quyền.', 400, 'need_password');
  }

  const template = ['teacher', 'head', 'full', 'custom'].includes(d.template) ? d.template : 'custom';
  const rawPerms = d.perms && typeof d.perms === 'object' ? d.perms : buildTemplatePerms(template === 'custom' ? 'teacher' : template);
  const myEff = effectivePermsOf(u);

  const cleanPerms = {};
  for (const k of ALL_PERM_KEYS) {
    const v = rawPerms[k] || { on: false, scope: 'own' };
    const on = !!v.on;
    const scope = ['own', 'grade', 'school'].includes(v.scope) ? v.scope : 'own';
    // Chốt an toàn 3: không cấp quyền mình không có (với giáo viên có quyền sys_grant)
    if (u.role !== 'admin' && on) {
      const mine = myEff.perms[k];
      if (!mine || !mine.on || SCOPE_RANK[scope] > SCOPE_RANK[mine.scope || 'own']) {
        log(u, 'bị chặn: thử cấp quyền vượt quá quyền bản thân', `${k}:${scope} -> ${target.username}`);
        throw new E(`Bạn không thể cấp quyền "${k}" (${scope}) mà chính bạn không có.`, 403);
      }
    }
    cleanPerms[k] = { on, scope };
  }

  const grades = [...new Set((Array.isArray(d.grades) ? d.grades : []).map(Number).filter(n => n >= 1 && n <= 12))].sort((a, b) => a - b);
  const expiresAt = d.expires_at ? Number(d.expires_at) : null;
  const before = effectivePermsOf(target);

  run(
    `INSERT INTO teacher_perms(user_id,template,perms_json,grades_json,expires_at,updated_by,updated)
     VALUES(?,?,?,?,?,?,?)
     ON CONFLICT(user_id) DO UPDATE SET template=excluded.template, perms_json=excluded.perms_json, grades_json=excluded.grades_json, expires_at=excluded.expires_at, updated_by=excluded.updated_by, updated=excluded.updated`,
    target.id, template, JSON.stringify(cleanPerms), JSON.stringify(grades), expiresAt, u.id, now()
  );
  log(u, 'cập nhật phân quyền giáo viên', `${target.username}: ${before.template} → ${template}${expiresAt ? ' (có hạn)' : ''}`);
  return { ok: true, user_id: target.id, effective: effectivePermsOf(target) };
}

/** Xem thử với quyền của giáo viên (CHỈ ĐỌC: trả về menu & phạm vi để hiển thị chế độ xem thử). */
export function previewTeacherPerms(u, d = {}) {
  const cp = checkPerm(u, 'sys_grant');
  if (!cp.ok) throw new E('Bạn không có quyền xem thử phân quyền.', 403);
  const target = one("SELECT id, username, name, role FROM users WHERE id=? AND role='teacher' AND status<>'deleted'", String(d.user_id || ''));
  if (!target) throw new E('Không tìm thấy tài khoản giáo viên.', 404);
  const eff = effectivePermsOf(target);
  const visibleMenus = [
    { path: '/hom-nay', label: 'Hôm nay', on: true },
    { path: '/lop-hoc', label: 'Lớp học', on: !!(eff.perms.cls_create?.on || eff.perms.cls_students?.on) },
    { path: '/thu-vien', label: 'Đề của tôi', on: !!eff.perms.exam_author?.on },
    { path: '/ky-thi', label: 'Kỳ thi & bài tập', on: !!eff.perms.exam_assign?.on },
    { path: '/cho-cham', label: 'Chờ chấm', on: !!eff.perms.exam_grade?.on },
    { path: '/thi', label: 'Thi', on: !!eff.perms.thi_manage?.on },
    { path: '/dau-truong', label: 'Đấu trường', on: !!eff.perms.content_arena?.on },
    { path: '/tai-lieu', label: 'Học liệu', on: !!eff.perms.content_materials?.on },
    { path: '/nguoi-dung', label: 'Người dùng', on: !!(eff.perms.stu_approve?.on || eff.perms.sys_teachers?.on || eff.perms.sys_grant?.on || eff.perms.sys_audit?.on) },
    { path: '/mon-hoc', label: 'Môn học', on: !!eff.perms.sys_subjects?.on },
    { path: '/thung-rac', label: 'Thùng rác', on: !!eff.perms.data_restore?.on },
  ];
  return { read_only: true, teacher: target, effective: eff, visible_menus: visibleMenus };
}

/* =========================================================================
 * ĐỢT 3: CÔNG CỤ DỌN DỮ LIỆU & GỘP TRÙNG HOÀN TÁC TRONG 30 NGÀY
 * ========================================================================= */
function titleCaseVi(s) {
  return String(s || '').trim().replace(/\s+/g, ' ')
    .split(' ')
    .map(w => w ? w[0].toLocaleUpperCase('vi') + w.slice(1).toLocaleLowerCase('vi') : '')
    .join(' ');
}

export function usersCleanupScan(u) {
  if (u.role !== 'admin' && !checkPerm(u, 'stu_edit').ok) throw new E('Bạn không có quyền chạy công cụ dọn dữ liệu.', 403);
  const stus = all("SELECT id, username, name, dob, status, created FROM users WHERE role='student' AND status<>'deleted'");
  const memMap = new Map();
  for (const r of all('SELECT m.user_id, c.name FROM members m JOIN classes c ON c.id=m.class_id WHERE c.archived=0')) {
    if (!memMap.has(r.user_id)) memMap.set(r.user_id, []);
    memMap.get(r.user_id).push(r.name);
  }

  // 1. Nghi trùng (cùng họ tên không dấu + cùng ngày sinh)
  const dupBuckets = new Map();
  for (const s of stus) {
    if (!s.dob) continue;
    const k = `${foldVi(s.name)}|${s.dob}`;
    if (!dupBuckets.has(k)) dupBuckets.set(k, []);
    dupBuckets.get(k).push({ ...s, classes: memMap.get(s.id) || [] });
  }
  const duplicates = [...dupBuckets.values()].filter(g => g.length >= 2).map(g => ({
    name: g[0].name, dob: g[0].dob, members: g,
  }));

  // 2. Tên viết HOA hoặc viết thường không đều
  const badCase = [];
  for (const s of stus) {
    const fixed = titleCaseVi(s.name);
    if (fixed && fixed !== s.name && (s.name === s.name.toUpperCase() || s.name === s.name.toLowerCase())) {
      badCase.push({ id: s.id, username: s.username, current: s.name, suggested: fixed, classes: memMap.get(s.id) || [] });
    }
  }

  // 3. Chưa có lớp
  const noClass = stus.filter(s => !(memMap.get(s.id)?.length)).map(s => ({
    id: s.id, username: s.username, name: s.name, dob: s.dob, status: s.status,
  }));

  const merges = all('SELECT id, keep_id, merge_id, keep_name, merge_name, undone, created, expires_at FROM user_merge_history ORDER BY created DESC LIMIT 30');
  return { duplicates, bad_case: badCase.slice(0, 100), no_class: noClass.slice(0, 100), merges };
}

export function usersFixNameCase(u, d = {}) {
  const target = one("SELECT * FROM users WHERE id=? AND status<>'deleted'", String(d.user_id || ''));
  assertCanManageTargetUser(u, target, 'stu_edit');
  const nextName = titleCaseVi(d.name || target.name);
  if (!nextName) throw new E('Tên không hợp lệ.');
  run('UPDATE users SET name=? WHERE id=?', nextName, target.id);
  log(u, 'chuẩn hóa họ tên', `${target.username}: "${target.name}" → "${nextName}"`);
  return { ok: true, id: target.id, name: nextName };
}

/** Gộp 2 tài khoản trùng: giữ bài làm & điểm của CẢ HAI, lưu snapshot hoàn tác trong 30 ngày! */
export function usersMergeAccounts(u, d = {}) {
  if (u.role !== 'admin') throw new E('Chỉ quản trị viên mới được gộp tài khoản trùng.', 403);
  const keepId = String(d.keep_id || ''), mergeId = String(d.merge_id || '');
  if (!keepId || !mergeId || keepId === mergeId) throw new E('Chọn hai tài khoản khác nhau để gộp.');
  const keep = one("SELECT * FROM users WHERE id=? AND status<>'deleted'", keepId);
  const merge = one("SELECT * FROM users WHERE id=? AND status<>'deleted'", mergeId);
  if (!keep || !merge) throw new E('Không tìm thấy tài khoản cần gộp.', 404);
  if (keep.role !== 'student' || merge.role !== 'student') throw new E('Chỉ gộp được hai tài khoản học sinh.', 400);

  const movedMembers = all('SELECT class_id, status, joined FROM members WHERE user_id=?', mergeId);
  const keepMemberSet = new Set(all('SELECT class_id FROM members WHERE user_id=?', keepId).map(x => x.class_id));
  const movedAttempts = all('SELECT id FROM attempts WHERE user_id=?', mergeId).map(x => x.id);
  const movedEssays = all('SELECT id, essay_id FROM essay_subs WHERE user_id=?', mergeId);
  const keepEssaySet = new Set(all('SELECT essay_id FROM essay_subs WHERE user_id=?', keepId).map(x => x.essay_id));

  const actuallyAddedClasses = movedMembers.filter(m => !keepMemberSet.has(m.class_id)).map(m => m.class_id);
  const actuallyMovedEssays = movedEssays.filter(e => !keepEssaySet.has(e.essay_id)).map(e => e.id);

  const t = now();
  const mergeHistId = uid();
  const snapshot = {
    merge_prev_status: merge.status,
    added_classes: actuallyAddedClasses,
    prev_merge_members: movedMembers,
    moved_attempts: movedAttempts,
    moved_essays: actuallyMovedEssays,
  };

  tx(() => {
    for (const m of movedMembers) {
      if (!keepMemberSet.has(m.class_id)) {
        run('INSERT OR IGNORE INTO members(class_id,user_id,status,joined) VALUES(?,?,?,?)', m.class_id, keepId, m.status, m.joined);
      }
    }
    for (const aid of movedAttempts) {
      run('UPDATE attempts SET user_id=? WHERE id=?', keepId, aid);
    }
    for (const eid of actuallyMovedEssays) {
      run('UPDATE essay_subs SET user_id=? WHERE id=?', keepId, eid);
    }
    run("UPDATE users SET status='deleted' WHERE id=?", mergeId);
    run('DELETE FROM sessions WHERE user_id=?', mergeId);
    run(
      `INSERT INTO user_merge_history(id,keep_id,merge_id,keep_name,merge_name,snapshot_json,undone,actor_id,created,expires_at)
       VALUES(?,?,?,?,?,?,0,?,?,?)`,
      mergeHistId, keepId, mergeId, `${keep.name} (${keep.username})`, `${merge.name} (${merge.username})`,
      JSON.stringify(snapshot), u.id, t, t + 30 * 86400 * 1000
    );
  });
  log(u, 'gộp tài khoản trùng', `${merge.username} → ${keep.username} (${movedAttempts.length} bài làm, ${actuallyAddedClasses.length} lớp)`);
  return { ok: true, id: mergeHistId, moved_attempts: movedAttempts.length, added_classes: actuallyAddedClasses.length };
}

export function usersUndoMerge(u, d = {}) {
  if (u.role !== 'admin') throw new E('Chỉ quản trị viên mới hoàn tác gộp tài khoản.', 403);
  const rec = one('SELECT * FROM user_merge_history WHERE id=?', String(d.id || ''));
  if (!rec) throw new E('Không tìm thấy lịch sử gộp.', 404);
  if (rec.undone) throw new E('Lần gộp này đã được hoàn tác trước đó.', 400);
  if (rec.expires_at < now()) throw new E('Đã quá thời hạn hoàn tác 30 ngày.', 400);

  const snap = JSON.parse(rec.snapshot_json || '{}');
  tx(() => {
    run('UPDATE users SET status=? WHERE id=?', snap.merge_prev_status || 'active', rec.merge_id);
    for (const cid of (snap.added_classes || [])) {
      run('DELETE FROM members WHERE class_id=? AND user_id=?', cid, rec.keep_id);
    }
    for (const aid of (snap.moved_attempts || [])) {
      run('UPDATE attempts SET user_id=? WHERE id=?', rec.merge_id, aid);
    }
    for (const eid of (snap.moved_essays || [])) {
      run('UPDATE essay_subs SET user_id=? WHERE id=?', rec.merge_id, eid);
    }
    run('UPDATE user_merge_history SET undone=1 WHERE id=?', rec.id);
  });
  log(u, 'hoàn tác gộp tài khoản', `${rec.merge_name} ← ${rec.keep_name}`);
  return { ok: true };
}
