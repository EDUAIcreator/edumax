// EduMax — Vercel Function POST /api/users-units
// Phân hệ Người dùng – Đơn vị: kiểm tra phạm vi, lớp, phân công, sổ điểm,
// cấp lại mật khẩu tạm, nhật ký kiểm toán. (BẢN NHÁP — chưa deploy)
// Dựa trên mẫu api/exam-center.js: xác thực Firebase ID token bằng JWKS,
// Firestore Admin REST, CORS chỉ edumax.id.vn, ApiError, sendJson.
// Không log token, mật khẩu, mật khẩu tạm. Audit KHÔNG ghi mật khẩu.
//
// GHI CHÚ MẬT KHẨU (quan trọng):
// - Server tự sinh mật khẩu tạm 8 ký tự, chỉ trả 1 lần trong response của
//   action reissuePassword. Client hiện 1 lần rồi quên (sessionStorage 30 phút).
// - Server chỉ lưu SHA-256 hash + hạn dùng vào passwordResetRequests/{uid};
//   KHÔNG lưu mật khẩu rõ ở bất cứ đâu.
// - Firebase Auth REST không đặt được mật khẩu người dùng bằng token Admin
//   REST. Việc đặt mật khẩu thật vào Firebase Auth cần Admin SDK
//   (admin.auth().updateUser) hoặc Identity Toolkit với service account.
//   Bản nháp này ghi rõ giới hạn đó: reissuePassword trả mật khẩu tạm để
//   luồng cấp lại hoạt động ở tầng API, còn bước updateUser phải chạy bằng
//   Admin SDK (đợt sau) hoặc người dùng đổi mật khẩu qua link đặt lại.
//   Production dùng OIDC (xem getAdminAccess) thay khóa dài hạn.

const crypto = require('crypto');

const DEFAULT_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'edumax-44cf9';
const ALLOWED_ORIGINS = new Set([
  'https://edumax.id.vn',
  'https://www.edumax.id.vn',
  'https://edumax-ebon.vercel.app',
]);
// Vai trò được gọi API này (học sinh/phụ huynh không gọi trực tiếp).
const UU_STAFF_ROLES = new Set(['sysadmin', 'so_admin', 'mid_admin', 'principal', 'dept_head', 'homeroom', 'teacher', 'assistant']);
const UU_ADMIN_ROLE_SET = new Set(['sysadmin', 'so_admin', 'mid_admin', 'principal']);
const TEMP_PW_TTL_MS = 30 * 60 * 1000;

// Vai trò tài khoản app chính (users.role: admin/unit/teacher/student/parent)
// khác tập role của phân hệ UU. Ánh xạ để API không chặn nhầm tài khoản thật:
// admin -> sysadmin, unit -> principal. Đây là một phần nguyên nhân gốc khiến
// giáo viên/quản trị bị chặn ở phía server (requireApprovedUser trước đây chỉ
// chấp nhận đúng role UU).
function mapMainRole(role) {
  if (role === 'admin') return 'sysadmin';
  if (role === 'unit') return 'principal';
  return role || '';
}

// Bảng quyền phía server (dùng trong handler và test). Quyền thật kiểm tra ở
// đây, không chỉ ẩn nút ở client.
function canServerAction(action, role) {
  const r = mapMainRole(role);
  if (action === 'createOrg') return UU_ADMIN_ROLE_SET.has(r);
  if (action === 'createTeacher') return UU_ADMIN_ROLE_SET.has(r);
  if (action === 'assignTeacherToOrg') return UU_ADMIN_ROLE_SET.has(r);
  if (action === 'createStudent') return UU_ADMIN_ROLE_SET.has(r) || r === 'teacher' || r === 'homeroom';
  if (action === 'createClass') return UU_ADMIN_ROLE_SET.has(r) || r === 'teacher' || r === 'homeroom';
  if (action === 'assignTeacher' || action === 'getAudit') return UU_ADMIN_ROLE_SET.has(r);
  if (action === 'reissuePassword') return UU_ADMIN_ROLE_SET.has(r) || r === 'homeroom' || r === 'teacher';
  if (action === 'list') return UU_STAFF_ROLES.has(r);
  // Đồng bộ Đơn vị–Người dùng (17/12/2026): myState cho mọi nhân sự xem
  // được phân hệ (trả đơn vị + membership của mình); updateOrg/deleteOrg
  // chỉ quản trị.
  if (action === 'myState') return UU_STAFF_ROLES.has(r);
  if (action === 'updateOrg' || action === 'deleteOrg') return UU_ADMIN_ROLE_SET.has(r);
  // Quyền giáo viên chi tiết (17/12/2026, prompt Nâng cấp quyền GV).
  if (action === 'getMyPermissions') return UU_STAFF_ROLES.has(r);
  if (action === 'getTeacherPolicy' || action === 'saveTeacherPolicy' || action === 'decidePermissionRequest') return UU_ADMIN_ROLE_SET.has(r);
  if (action === 'listPermissionRequests' || action === 'listGrants') return UU_STAFF_ROLES.has(r);
  if (action === 'requestPermission') return r === 'teacher' || r === 'homeroom' || r === 'dept_head' || r === 'assistant';
  if (action === 'grantPermission' || action === 'revokeGrant') return UU_ADMIN_ROLE_SET.has(r) || r === 'dept_head' || r === 'homeroom';
  return false;
}

// Ủy quyền tạm thời (mục 4.1 prompt Nâng cấp quyền GV): BGH, tổ trưởng
// hoặc GVCN được cấp. profile.role là vai trò app chính (admin/unit/
// teacher/student/parent) nên tổ trưởng/GVCN tạo hàng loạt có
// profile.role='teacher' — chỉ xét profile.role thì họ bị chặn nhầm dù
// membership của họ mang vai trò dept_head/homeroom. Phải xét thêm
// scope.roles (vai trò membership). Dùng trong action grantPermission và
// revokeGrant; validateTeacherGrant vẫn kiểm tra tiếp quyền của người cấp
// tại phạm vi ủy quyền, nên nới cổng này không mở thêm quyền.
function canGrantTeacherPermission(action, profileRole, scopeRoles) {
  if (canServerAction(action, profileRole)) return true;
  const roles = scopeRoles instanceof Set ? scopeRoles : new Set(scopeRoles || []);
  return roles.has('dept_head') || roles.has('homeroom');
}

// ---------- Quyền giáo viên chi tiết (17/12/2026, prompt Nâng cấp quyền GV) ----------
// Danh mục quyền (Permission): code, nhóm, mô tả VI/EN, mức nhạy cảm.
// Nhóm: class (Lớp học) | student (Học sinh & tài khoản) | bank (Ngân hàng
// câu hỏi) | exam (Đề thi & kỳ thi) | gradebook (Sổ điểm) | role (Vai trò mở
// rộng) | admin (Quản trị). sensitivity: normal | sensitive | critical.
// Quyền 'critical' (xóa vĩnh viễn, xem mật khẩu thật) KHÔNG có trong danh
// mục nên không bao giờ được cấp — xem giới hạn an toàn mục 6 của prompt.
// MÂU THUẪN ĐÃ XỬ LÝ: quy tắc cũ "chỉ admin tạo tài khoản HS" đã được nới
// từ 16/12/2026 cho giáo viên trong phạm vi lớp mình (createStudent +
// uuCanManageClassStudents); prompt mới (mục 2.2) xác nhận lại điều này nên
// danh mục dưới đây giữ nguyên hướng đó — student.create mặc định Cho phép
// với teacher/homeroom trong phạm vi lớp phụ trách, vẫn chặn ngoài phạm vi.
const TEACHER_PERMS = [
  { code: 'class.create.subject', group: 'class', vi: 'Tạo lớp bộ môn / nhóm học tập / lớp ôn thi', en: 'Create subject / study-group / revision class', sensitivity: 'normal' },
  { code: 'class.create.core', group: 'class', vi: 'Tạo lớp chính khóa', en: 'Create core class', sensitivity: 'sensitive' },
  { code: 'class.edit', group: 'class', vi: 'Sửa thông tin lớp, ảnh bìa, lịch học, mã/QR lớp', en: 'Edit class info, cover, schedule, join code/QR', sensitivity: 'normal' },
  { code: 'class.invite', group: 'class', vi: 'Mời đồng giảng dạy / trợ giảng', en: 'Invite co-teachers / teaching assistants', sensitivity: 'normal' },
  { code: 'class.assign', group: 'class', vi: 'Phân công giáo viên dạy lớp', en: 'Assign teacher to class', sensitivity: 'normal' },
  { code: 'class.clone', group: 'class', vi: 'Nhân bản lớp sang năm học mới', en: 'Clone class to new school year', sensitivity: 'normal' },
  { code: 'class.openExternal', group: 'class', vi: 'Mở lớp cho học sinh ngoài trường', en: 'Open class to out-of-school students', sensitivity: 'sensitive' },
  { code: 'student.create', group: 'student', vi: 'Tạo tài khoản học sinh trong lớp mình', en: 'Create student accounts in own classes', sensitivity: 'sensitive' },
  { code: 'student.reissue', group: 'student', vi: 'Cấp lại mật khẩu học sinh', en: 'Reissue student passwords', sensitivity: 'sensitive' },
  { code: 'student.edit', group: 'student', vi: 'Sửa thông tin cơ bản của học sinh', en: 'Edit student basic info', sensitivity: 'normal' },
  { code: 'student.view', group: 'student', vi: 'Xem hồ sơ học tập của học sinh trong phạm vi', en: 'View student learning records in scope', sensitivity: 'normal' },
  { code: 'student.remove', group: 'student', vi: 'Gỡ học sinh khỏi lớp (không xóa tài khoản)', en: 'Remove student from class', sensitivity: 'sensitive' },
  { code: 'student.export', group: 'student', vi: 'Xuất danh sách / in phiếu tài khoản', en: 'Export lists / print account slips', sensitivity: 'sensitive' },
  { code: 'student.parentLink', group: 'student', vi: 'Tạo mã liên kết phụ huynh', en: 'Create parent-link codes', sensitivity: 'normal' },
  { code: 'bank.create', group: 'bank', vi: 'Tạo / sửa / xóa câu hỏi ngân hàng cá nhân', en: 'Create / edit / delete personal question bank', sensitivity: 'normal' },
  { code: 'bank.contribute', group: 'bank', vi: 'Đóng góp câu hỏi vào ngân hàng tổ', en: 'Contribute questions to department bank', sensitivity: 'normal' },
  { code: 'bank.share.org', group: 'bank', vi: 'Chia sẻ câu hỏi / đề trong tổ / trong trường', en: 'Share questions / papers within department / school', sensitivity: 'normal' },
  { code: 'bank.share.public', group: 'bank', vi: 'Chia sẻ câu hỏi / đề công khai', en: 'Share questions / papers publicly', sensitivity: 'sensitive' },
  { code: 'exam.create', group: 'exam', vi: 'Tạo đề theo khung cấu trúc', en: 'Create exam papers by framework', sensitivity: 'normal' },
  { code: 'exam.framework', group: 'exam', vi: 'Tạo khung cấu trúc riêng cho lớp mình', en: 'Create own framework for own classes', sensitivity: 'normal' },
  { code: 'exam.createOwn', group: 'exam', vi: 'Tạo kỳ thi riêng cho lớp / nhóm của mình', en: 'Create own exams for own classes / groups', sensitivity: 'normal' },
  { code: 'exam.export', group: 'exam', vi: 'Xuất đề ra Word/PDF, bộ 4 thành phần', en: 'Export papers to Word/PDF, 4-part set', sensitivity: 'normal' },
  { code: 'gradebook.write', group: 'gradebook', vi: 'Ghi / sửa sổ điểm môn mình phụ trách', en: 'Write / edit gradebook for assigned subjects', sensitivity: 'sensitive' },
  { code: 'role.homeroom', group: 'role', vi: 'Quyền giáo viên chủ nhiệm', en: 'Homeroom teacher rights', sensitivity: 'sensitive' },
  { code: 'role.depthead', group: 'role', vi: 'Quyền tổ trưởng / tổ phó chuyên môn', en: 'Department head rights', sensitivity: 'sensitive' },
  { code: 'role.core', group: 'role', vi: 'Quyền giáo viên cốt cán', en: 'Core teacher rights', sensitivity: 'sensitive' },
  { code: 'role.secretary', group: 'role', vi: 'Quyền thư ký hội đồng thi', en: 'Exam council secretary rights', sensitivity: 'sensitive' },
  { code: 'role.arena', group: 'role', vi: 'Quyền phụ trách Đấu trường của trường', en: 'School arena manager rights', sensitivity: 'sensitive' },
  { code: 'role.it', group: 'role', vi: 'Quyền quản trị CNTT (cấp lại MK toàn trường, không sửa điểm)', en: 'IT admin rights (reissue passwords school-wide, no grading)', sensitivity: 'sensitive' },
  { code: 'org.manage', group: 'admin', vi: 'Quản lý đơn vị (tạo / sửa / xóa)', en: 'Manage organizations', sensitivity: 'critical' },
  { code: 'teacher.create', group: 'admin', vi: 'Tạo tài khoản giáo viên', en: 'Create teacher accounts', sensitivity: 'critical' },
  { code: 'teacher.assign', group: 'admin', vi: 'Đưa giáo viên vào đơn vị', en: 'Assign teacher to organization', sensitivity: 'critical' },
  { code: 'policy.manage', group: 'admin', vi: 'Quản lý chính sách quyền giáo viên', en: 'Manage teacher permission policy', sensitivity: 'critical' },
];

function teacherPermByCode(code) {
  return TEACHER_PERMS.find((p) => p.code === code) || null;
}

// Quyền mặc định theo vai trò ở chính sách "Cân bằng" (mục 2 của prompt).
// '*' = toàn bộ danh mục. Vai trò giữ nhiều vai trò cùng lúc thì quyền là
// tổng (hợp) của các vai trò đó. Trợ giảng chỉ xem hồ sơ HS (student.view);
// học sinh/phụ huynh không có quyền hành động nào trong danh mục này.
const TEACHER_ROLE_DEFAULTS = {
  sysadmin: '*', so_admin: '*', mid_admin: '*', principal: '*',
  dept_head: ['class.create.subject', 'class.create.core', 'class.edit', 'class.invite', 'class.clone', 'class.openExternal', 'student.create', 'student.reissue', 'student.edit', 'student.view', 'student.remove', 'student.export', 'student.parentLink', 'bank.create', 'bank.contribute', 'bank.share.org', 'bank.share.public', 'exam.create', 'exam.framework', 'exam.createOwn', 'exam.export', 'gradebook.write', 'role.depthead'],
  homeroom: ['class.create.subject', 'class.create.core', 'class.edit', 'class.invite', 'class.clone', 'class.openExternal', 'student.create', 'student.reissue', 'student.edit', 'student.view', 'student.remove', 'student.export', 'student.parentLink', 'bank.create', 'bank.contribute', 'bank.share.org', 'bank.share.public', 'exam.create', 'exam.framework', 'exam.createOwn', 'exam.export', 'gradebook.write', 'role.homeroom'],
  teacher: ['class.create.subject', 'class.create.core', 'class.edit', 'class.invite', 'class.clone', 'class.openExternal', 'student.create', 'student.reissue', 'student.edit', 'student.view', 'student.remove', 'student.export', 'student.parentLink', 'bank.create', 'bank.contribute', 'bank.share.org', 'bank.share.public', 'exam.create', 'exam.framework', 'exam.createOwn', 'exam.export', 'gradebook.write'],
  assistant: ['student.view'],
  student: [], parent: [],
};

// Các quyền mặc định ở trạng thái "Cho phép nhưng cần duyệt" (chính sách
// "Cân bằng"). Mẫu "Mở" nới 3 quyền này thành Cho phép; mẫu "Chặt chẽ" đưa
// thêm 7 quyền về trạng thái cần duyệt. Mẫu KHÔNG bao giờ biến deny thành
// allow (quyền theo vai trò vẫn do vai trò quyết định).
const TEACHER_REQUIRE_APPROVAL_DEFAULTS = ['class.create.core', 'class.openExternal', 'bank.share.public'];
const PERM_TEMPLATES = {
  open: { 'class.create.core': 'allow', 'class.openExternal': 'allow', 'bank.share.public': 'allow' },
  balanced: {},
  strict: { 'class.create.subject': 'require_approval', 'class.invite': 'require_approval', 'student.create': 'require_approval', 'student.reissue': 'require_approval', 'exam.createOwn': 'require_approval', 'bank.share.org': 'require_approval', 'exam.export': 'require_approval' },
};
const PERM_EFFECTS = ['allow', 'require_approval', 'deny'];

// Phạm vi: {type:'org'|'school'|'grade'|'class', id, orgId}.
// grantCoversScope: một ủy quyền có bao phủ phạm vi được yêu cầu không?
// - grant 'org'/'school': bao phủ đơn vị đó + mọi đơn vị con, và lớp thuộc
//   các đơn vị đó. - grant 'grade': bao phủ các lớp đúng khối đó trong
//   cùng đơn vị (scopeId = số khối, vd '10'). - grant 'class': chỉ đúng lớp đó.
// scopeCtx: {orgDescendants: {orgId:[descendantIds]}, classOrg: {classId:orgId}, classGrade: {classId:grade}}.
function permScopeOrgId(reqScope, scopeCtx) {
  if (!reqScope) return '';
  if (reqScope.type === 'class') return (scopeCtx && scopeCtx.classOrg && scopeCtx.classOrg[reqScope.id]) || reqScope.orgId || '';
  return reqScope.orgId || reqScope.id || '';
}
function grantCoversScope(grant, reqScope, scopeCtx) {
  if (!grant || !grant.scopeType) return false;
  if (!reqScope) return true; // không yêu cầu phạm vi cụ thể: chỉ cần ủy quyền còn hiệu lực
  const ctx = scopeCtx || {};
  const orgDesc = ctx.orgDescendants || {};
  const inOrgTree = (orgId, rootId) => orgId === rootId || (orgDesc[rootId] || []).includes(orgId);
  if (grant.scopeType === 'org' || grant.scopeType === 'school') {
    const reqOrg = permScopeOrgId(reqScope, ctx);
    return !!reqOrg && inOrgTree(reqOrg, grant.scopeId);
  }
  if (grant.scopeType === 'grade') {
    if (reqScope.type === 'grade') return reqScope.id === grant.scopeId && (reqScope.orgId || '') === (grant.orgId || '');
    if (reqScope.type === 'class') return String((ctx.classGrade || {})[reqScope.id] || '') === String(grant.scopeId) && (permScopeOrgId(reqScope, ctx) === (grant.orgId || '') || !grant.orgId);
    return false;
  }
  if (grant.scopeType === 'class') return reqScope.type === 'class' && reqScope.id === grant.scopeId;
  return false;
}

// Override của chính sách có áp dụng cho người này không?
// override: {target:'all'|'dept'|'user', targetId, permission, effect}.
// - 'all': mọi giáo viên trong đơn vị của chính sách đó.
// - 'dept': giáo viên thuộc tổ đó (targetId nằm trong orgIds của người đó).
// - 'user': đúng người đó (targetId === uid).
function policyOverrideApplies(override, uid, orgIds) {
  if (!override) return false;
  if (override.target === 'all') return true;
  if (override.target === 'dept') return (orgIds || []).includes(override.targetId);
  if (override.target === 'user') return override.targetId === uid;
  return false;
}

// Giải quyết quyền cho một người, tại một phạm vi yêu cầu (thuần, test được).
// input: {uid, roles:[], template, overrides:[], grants:[], reqScope, scopeCtx, now}.
// Thứ tự thắng (mục 1.2): quyền bị chặn (deny) do nhà trường đặt LUÔN
// thắng ủy quyền; ủy quyền còn hạn thắng require_approval; mẫu chính sách
// chỉ đổi giữa allow/require_approval, không tạo quyền từ deny (trừ khi
// override của chính sách ghi rõ allow cho nhóm class/student/bank/exam/
// gradebook — quyền role.* và admin.* chỉ có qua vai trò, không mở bằng
// policy hay ủy quyền).
// Trả {code: {effect, source, grantedBy, validTo, scope}} với source:
// 'admin' | 'role' | 'template' | 'policy' | 'grant'.
function resolveTeacherPermissions(input) {
  const inp = input || {};
  const now = inp.now || Date.now();
  const roles = inp.roles || [];
  const isAdmin = roles.some((r) => UU_ADMIN_ROLE_SET.has(r));
  const overrides = inp.overrides || [];
  const grants = inp.grants || [];
  const out = {};
  TEACHER_PERMS.forEach((p) => {
    let effect = 'deny';
    let source = 'role';
    let grantedBy = '';
    let validTo = 0;
    if (isAdmin) { effect = 'allow'; source = 'admin'; }
    else {
      const allowed = roles.some((r) => {
        const d = TEACHER_ROLE_DEFAULTS[r];
        return d === '*' || (Array.isArray(d) && d.includes(p.code));
      });
      if (allowed) effect = 'allow';
      if (effect === 'allow' && TEACHER_REQUIRE_APPROVAL_DEFAULTS.includes(p.code)) effect = 'require_approval';
    }
    // Mẫu chính sách (chỉ đổi allow <-> require_approval).
    const tpl = (inp.template && PERM_TEMPLATES[inp.template]) || {};
    if (tpl[p.code] && effect !== 'deny') { effect = tpl[p.code]; source = 'template'; }
    // Override của chính sách trường.
    const ovs = overrides.filter((o) => o && o.permission === p.code && policyOverrideApplies(o, inp.uid, inp.orgIds));
    let policyDenied = false;
    if (ovs.length) {
      if (ovs.some((o) => o.effect === 'deny')) { effect = 'deny'; source = 'policy'; policyDenied = true; }
      else if (ovs.some((o) => o.effect === 'require_approval') && effect === 'allow') { effect = 'require_approval'; source = 'policy'; }
      else if (ovs.some((o) => o.effect === 'allow') && effect === 'deny' && p.group !== 'role' && p.group !== 'admin') { effect = 'allow'; source = 'policy'; }
    }
    // Ủy quyền tạm thời còn hạn, bao phủ phạm vi yêu cầu.
    if (!policyDenied) {
      const active = grants.filter((g) => g && g.permission === p.code && g.status !== 'revoked' && !g.revokedAt
        && (!g.validFrom || g.validFrom <= now) && (!g.validTo || g.validTo > now)
        && grantCoversScope(g, inp.reqScope, inp.scopeCtx));
      if (active.length) {
        effect = 'allow'; source = 'grant';
        grantedBy = active[0].grantedBy || '';
        validTo = active[0].validTo || 0;
      }
    }
    out[p.code] = { effect, source, grantedBy, validTo, scope: inp.reqScope || null };
  });
  return out;
}

// Kiểm tra một quyền đã giải quyết xong. Trả {allowed, effect, source,
// grantedBy, validTo, reason}. allowed=true chỉ khi effect==='allow'.
// require_approval: không chặn hẳn — action tự chuyển sang chờ duyệt (vd
// tạo lớp chính khóa) hoặc trả 403 need-approval (vd cấp lại mật khẩu).
function checkTeacherPermission(resolved, code) {
  const perm = teacherPermByCode(code);
  const label = perm ? perm.vi : code;
  const entry = (resolved || {})[code];
  if (!entry) return { allowed: false, effect: 'deny', source: 'role', reason: 'Quyền "' + label + '" không tồn tại.' };
  if (entry.effect === 'allow') return { allowed: true, effect: 'allow', source: entry.source, grantedBy: entry.grantedBy || '', validTo: entry.validTo || 0, reason: '' };
  if (entry.effect === 'require_approval') return { allowed: false, effect: 'require_approval', source: entry.source, reason: 'Quyền "' + label + '" cần được duyệt trước khi dùng.' };
  return { allowed: false, effect: 'deny', source: entry.source, reason: 'Bạn không có quyền "' + label + '".' };
}

// Kiểm tra policy trường trước khi lưu (thuần, test được). Trả '' nếu hợp
// lệ, còn lại là thông báo lỗi. policy: {orgId, template, overrides:[]}.
function validateTeacherPolicy(policy) {
  if (!policy || typeof policy !== 'object') return 'Thiếu chính sách quyền.';
  if (!policy.orgId) return 'Thiếu đơn vị áp dụng chính sách.';
  if (!['open', 'balanced', 'strict'].includes(policy.template)) return 'Mẫu chính sách phải là Mở, Cân bằng hoặc Chặt chẽ.';
  const ovs = policy.overrides || [];
  if (!Array.isArray(ovs)) return 'Danh sách chỉnh riêng chưa hợp lệ.';
  for (let i = 0; i < ovs.length; i++) {
    const o = ovs[i];
    if (!o || !teacherPermByCode(o.permission)) return 'Quyền "' + ((o && o.permission) || '') + '" không tồn tại.';
    if (!['all', 'dept', 'user'].includes(o.target)) return 'Nhóm áp dụng của quyền "' + o.permission + '" chưa hợp lệ.';
    if ((o.target === 'dept' || o.target === 'user') && !o.targetId) return 'Quyền "' + o.permission + '" cần chọn tổ hoặc người áp dụng.';
    if (!PERM_EFFECTS.includes(o.effect)) return 'Trạng thái của quyền "' + o.permission + '" chưa hợp lệ.';
  }
  return '';
}

// Kiểm tra một ủy quyền tạm thời trước khi cấp (thuần, test được).
// granterResolved: quyền đã giải quyết của NGƯỜI CẤP tại phạm vi ủy quyền.
// grant: {granteeUid, permission, scopeType, scopeId, orgId, reason,
// validFrom, validTo}. granterCtx: {uid, orgIds, myClassIds, classOrg}.
// Trả '' nếu hợp lệ, còn lại là thông báo lỗi.
function validateTeacherGrant(granterResolved, grant, granterCtx) {
  if (!grant || typeof grant !== 'object') return 'Thiếu thông tin ủy quyền.';
  const perm = teacherPermByCode(grant.permission);
  if (!perm) return 'Quyền "' + (grant.permission || '') + '" không tồn tại.';
  if (perm.group === 'role' || perm.group === 'admin') return 'Không ủy quyền tạm thời cho quyền vai trò/quản trị — hãy gán vai trò cho người đó.';
  if (!grant.granteeUid) return 'Thiếu người nhận ủy quyền.';
  if (granterCtx && grant.granteeUid === granterCtx.uid) return 'Không tự cấp quyền cho chính mình.';
  const chk = checkTeacherPermission(granterResolved || {}, grant.permission);
  if (chk.effect !== 'allow') return 'Bạn không có quyền "' + perm.vi + '" nên không thể ủy quyền này cho người khác.';
  if (!['org', 'school', 'grade', 'class'].includes(grant.scopeType)) return 'Phạm vi ủy quyền chưa hợp lệ.';
  if (!grant.scopeId) return 'Thiếu phạm vi ủy quyền.';
  if (granterCtx) {
    const orgIds = granterCtx.orgIds || [];
    const myClassIds = granterCtx.myClassIds || [];
    const isAdmin = (granterCtx.roles || []).some((r) => UU_ADMIN_ROLE_SET.has(r));
    if (!isAdmin) {
      if ((grant.scopeType === 'org' || grant.scopeType === 'school') && !orgIds.includes(grant.scopeId)) return 'Phạm vi ủy quyền nằm ngoài đơn vị của bạn.';
      if (grant.scopeType === 'grade' && grant.orgId && !orgIds.includes(grant.orgId)) return 'Phạm vi ủy quyền nằm ngoài đơn vị của bạn.';
      if (grant.scopeType === 'class' && !myClassIds.includes(grant.scopeId)) return 'Bạn không phụ trách lớp này nên không ủy quyền trên lớp này được.';
    }
  }
  if (!grant.reason || !String(grant.reason).trim()) return 'Nhập lý do ủy quyền.';
  const now = Date.now();
  if (!grant.validTo || grant.validTo <= now) return 'Ngày hết hạn phải ở tương lai.';
  if (grant.validFrom && grant.validTo <= grant.validFrom) return 'Ngày hết hạn phải sau ngày bắt đầu.';
  return '';
}

// Tải bối cảnh quyền của người gọi từ Firestore: chính sách của các đơn vị
// trong phạm vi + ủy quyền còn hiệu lực cho người đó. Đọc policy mỗi lần
// gọi nên đổi mẫu chính sách có hiệu lực NGAY cho lần kiểm tra tiếp theo,
// không cần đăng nhập lại. classes chỉ tải khi có ủy quyền theo lớp/khối
// (để giải quyết phạm vi grade/class).
async function loadTeacherPermContext(admin, uid, profile, scope) {
  const [policies, grants] = await Promise.all([
    firestoreList(admin, 'schoolPolicies'),
    firestoreList(admin, 'permissionGrants'),
  ]);
  const myPolicies = (policies || []).filter((p) => p && scope.orgIds.includes(p.orgId || p.id));
  const myGrants = (grants || []).filter((g) => g && g.granteeUid === uid);
  const needClasses = myGrants.some((g) => g.scopeType === 'grade' || g.scopeType === 'class');
  let scopeCtx = { orgDescendants: {}, classOrg: {}, classGrade: {} };
  if (needClasses) {
    const classes = await firestoreList(admin, 'classes');
    const orgs = scope.orgs || [];
    const desc = {};
    orgs.forEach((o) => { desc[o.id] = orgDescendantIds(orgs, o.id); });
    scopeCtx = {
      orgDescendants: desc,
      classOrg: Object.fromEntries((classes || []).map((c) => [c.id, c.orgId || ''])),
      classGrade: Object.fromEntries((classes || []).map((c) => [c.id, String(c.grade || '')])),
    };
  } else {
    const orgs = scope.orgs || [];
    scopeCtx.orgDescendants = Object.fromEntries(orgs.map((o) => [o.id, orgDescendantIds(orgs, o.id)]));
  }
  const roles = Array.from(scope.roles || []);
  const template = (myPolicies[0] && myPolicies[0].template) || 'balanced';
  const overrides = [];
  myPolicies.forEach((p) => (p.overrides || []).forEach((o) => overrides.push(o)));
  return {
    roles, template, overrides, grants: myGrants, scopeCtx,
    resolved: resolveTeacherPermissions({ uid, roles, template, overrides, grants: myGrants, reqScope: null, scopeCtx, now: Date.now() }),
  };
}

// Đổi scope body thành orgId để kiểm tra phạm vi: class -> org của lớp;
// grade -> orgId gửi kèm; org/school -> chính scopeId.
async function resolveScopeOrgId(admin, scopeType, scopeId, orgId) {
  if (scopeType === 'class') {
    const cls = scopeId && await firestoreGet(admin, `classes/${scopeId}`);
    if (!cls) throw new ApiError(404, 'Không tìm thấy lớp.', 'users-units/not-found');
    return cls.orgId || '';
  }
  if (scopeType === 'grade') return cleanId(orgId, 80);
  return cleanId(scopeId, 80);
}


// ---------- Lọc danh sách tài khoản theo phạm vi (17/12/2026) ----------
// Hàm thuần cho action 'list' của trang Người dùng & Tài khoản đã gộp —
// cùng ma trận với phía client (uuVisibleAccounts trong users-units-ui.js):
// - sysadmin: mọi tài khoản.
// - so/mid/principal: tài khoản có đơn vị trong phạm vi, hoặc HS có lớp
//   thuộc đơn vị trong phạm vi; không thấy tài khoản sysadmin.
// - homeroom/teacher: CHỈ học sinh có lớp mình phụ trách (myClassIds) —
//   không thấy tài khoản giáo viên/quản trị nào.
// - dept_head: chỉ xem HS trong phạm vi đơn vị; assistant: chỉ xem HS
//   trong lớp mình. student/parent: không gọi được (canServerAction=false).
// ctx: {role, orgIds, myClassIds}. users/enrollments/classes là dữ liệu
// Firestore đã đọc. Trả danh sách đã lược trường (không mật khẩu/hash).
function publicAccountItem(u, classIds) {
  return {
    uid: u.id || u.uid || '',
    name: u.name || '',
    username: u.username || '',
    role: u.role || '',
    orgId: u.orgId || u.unitId || '',
    classes: classIds,
    status: u.status || '',
    studentCode: u.studentCode || '',
  };
}

function filterListAccounts(ctx, users, enrollments, classes) {
  const role = mapMainRole(ctx && ctx.role);
  if (!UU_STAFF_ROLES.has(role)) return [];
  const orgIds = new Set(ctx.orgIds || []);
  const myClassIds = new Set(ctx.myClassIds || []);
  const classOrg = new Map((classes || []).map((c) => [c.id, c.orgId || c.unitId || '']));
  const studentClasses = new Map();
  const addCls = (uid, cid) => {
    if (!uid || !cid) return;
    if (!studentClasses.has(uid)) studentClasses.set(uid, new Set());
    studentClasses.get(uid).add(cid);
  };
  (enrollments || []).filter((e) => e && e.status === 'active').forEach((e) => {
    addCls(e.studentUid || e.studentId, e.classId);
  });
  const classIdsOf = (u) => {
    const out = new Set(studentClasses.get(u.id || u.uid) || []);
    (u.classes || []).forEach((cid) => out.add(cid));
    return Array.from(out);
  };
  const inOrg = (u) => {
    const uOrg = u.orgId || u.unitId || '';
    if (uOrg && orgIds.has(uOrg)) return true;
    return classIdsOf(u).some((cid) => orgIds.has(classOrg.get(cid) || ''));
  };
  return (users || []).filter((u) => {
    if (!u) return false;
    if (role === 'sysadmin') return true;
    // Tài khoản quản trị hệ thống mang role 'admin' trong users chính
    // (hoặc 'sysadmin' trong kho UU) — quản trị đơn vị/GV không được thấy.
    if (u.role === 'sysadmin' || u.role === 'admin') return false;
    if (UU_ADMIN_ROLE_SET.has(role)) return inOrg(u);
    if (role === 'teacher' || role === 'homeroom') {
      if (u.role !== 'student') return false;
      return classIdsOf(u).some((cid) => myClassIds.has(cid));
    }
    if (role === 'dept_head') {
      return u.role === 'student' && inOrg(u);
    }
    if (role === 'assistant') {
      if (u.role !== 'student') return false;
      return classIdsOf(u).some((cid) => myClassIds.has(cid));
    }
    return false;
  }).map((u) => publicAccountItem(u, classIdsOf(u)));
}

let jwksCache = { at: 0, keys: [] };
let adminTokenCache = { token: '', expiresAt: 0, projectId: '' };

class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || 'users-units/error';
  }
}

function isObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function cleanText(value, max) {
  return String(value == null ? '' : value).trim().slice(0, max || 500);
}

function cleanId(value, max) {
  const s = cleanText(value, max || 120);
  return /^[A-Za-z0-9_-]+$/.test(s) ? s : '';
}

function cleanNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function setCors(req, res) {
  const origin = req.headers && req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch (_) { return {}; }
  }
  if (req && typeof req.on === 'function') {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) throw new ApiError(413, 'Dữ liệu gửi lên quá lớn.', 'users-units/body-too-large');
      chunks.push(chunk);
    }
    if (!chunks.length) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (_) { return {}; }
  }
  return {};
}

function base64Url(input) {
  return Buffer.from(input).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlToBuffer(value) {
  return Buffer.from(String(value).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function base64UrlToJson(value) {
  return JSON.parse(base64UrlToBuffer(value).toString('utf8'));
}

async function loadJwks() {
  if (Date.now() - jwksCache.at < 60 * 60 * 1000 && jwksCache.keys.length) return jwksCache.keys;
  const response = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
  if (!response.ok) throw new Error('jwks');
  const data = await response.json();
  jwksCache = { at: Date.now(), keys: data.keys || [] };
  return jwksCache.keys;
}

async function verifyFirebaseToken(token, projectId) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('token');
  const header = base64UrlToJson(parts[0]);
  const payload = base64UrlToJson(parts[1]);
  const now = Math.floor(Date.now() / 1000);
  if (header.alg !== 'RS256' || !header.kid) throw new Error('token');
  if (payload.aud !== projectId) throw new Error('token');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw new Error('token');
  if (!payload.sub || payload.exp <= now || payload.iat > now + 300) throw new Error('token');
  const keys = await loadJwks();
  const jwk = keys.find((key) => key.kid === header.kid);
  if (!jwk) throw new Error('token');
  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const ok = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${parts[0]}.${parts[1]}`),
    publicKey,
    base64UrlToBuffer(parts[2]),
  );
  if (!ok) throw new Error('token');
  return payload;
}

function parseServiceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '';
  if (!raw.trim()) {
    throw new ApiError(
      503,
      'Máy chủ chưa cấu hình khóa quản trị. Quản trị viên cần thêm biến môi trường trên Vercel.',
      'users-units/not-configured',
    );
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed.client_email || !parsed.private_key) throw new Error('missing');
    parsed.private_key = String(parsed.private_key).replace(/\\n/g, '\n');
    return parsed;
  } catch (_) {
    throw new ApiError(
      503,
      'Khóa quản trị trên máy chủ chưa đúng định dạng. Quản trị viên cần kiểm tra biến môi trường trên Vercel.',
      'users-units/not-configured',
    );
  }
}

// Lấy Firestore Admin token. Production dùng OIDC workload identity
// (GCP_WORKLOAD_IDENTITY_PROVIDER + GCP_SERVICE_ACCOUNT_EMAIL + token OIDC
// của Vercel); fallback FIREBASE_SERVICE_ACCOUNT_JSON chỉ cho môi trường
// chưa có OIDC. Không log token.
async function getAdminAccess(req) {
  const projectId = cleanText(process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID, 120);
  const wifProvider = cleanText(process.env.GCP_WORKLOAD_IDENTITY_PROVIDER || '', 300);
  const serviceAccountEmail = cleanText(process.env.GCP_SERVICE_ACCOUNT_EMAIL || '', 200);
  const vercelOidcToken = cleanText((req && req.headers && (req.headers['x-vercel-oidc-token'] || req.headers['X-Vercel-Oidc-Token'])) || process.env.VERCEL_OIDC_TOKEN || '', 8000);
  if (wifProvider && serviceAccountEmail && vercelOidcToken) {
    if (adminTokenCache.token && adminTokenCache.projectId === projectId && adminTokenCache.expiresAt > Date.now() + 60000) {
      return { token: adminTokenCache.token, projectId };
    }
    const stsResponse = await fetch('https://sts.googleapis.com/v1/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audience: `//iam.googleapis.com/${wifProvider}`,
        grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
        requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
        scope: 'https://www.googleapis.com/auth/cloud-platform',
        subjectToken: vercelOidcToken,
        subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt',
      }),
    });
    const stsData = await stsResponse.json().catch(() => ({}));
    if (!stsResponse.ok || !stsData.access_token) {
      throw new ApiError(502, 'Máy chủ chưa xác thực được quyền quản trị với Firebase.', 'users-units/admin-auth');
    }
    const impersonateResponse = await fetch(
      `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(serviceAccountEmail)}:generateAccessToken`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stsData.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          scope: ['https://www.googleapis.com/auth/datastore'],
          lifetime: '3600s',
        }),
      },
    );
    const impersonateData = await impersonateResponse.json().catch(() => ({}));
    if (!impersonateResponse.ok || !impersonateData.accessToken) {
      throw new ApiError(502, 'Máy chủ chưa xác thực được quyền quản trị với Firebase.', 'users-units/admin-auth');
    }
    adminTokenCache = {
      token: impersonateData.accessToken,
      projectId,
      expiresAt: impersonateData.expireTime ? Date.parse(impersonateData.expireTime) : Date.now() + 3600000,
    };
    return { token: adminTokenCache.token, projectId };
  }
  const serviceAccount = parseServiceAccount();
  if (adminTokenCache.token && adminTokenCache.projectId === projectId && adminTokenCache.expiresAt > Date.now() + 60000) {
    return { token: adminTokenCache.token, projectId };
  }
  const now = Math.floor(Date.now() / 1000);
  const tokenUri = cleanText(serviceAccount.token_uri || 'https://oauth2.googleapis.com/token', 300);
  if (!/^https:\/\/oauth2\.googleapis\.com\/token$/.test(tokenUri)) {
    throw new ApiError(503, 'Khóa quản trị trên máy chủ chưa đúng địa chỉ xác thực Google.', 'users-units/not-configured');
  }
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64Url(JSON.stringify({
    iss: serviceAccount.client_email,
    sub: serviceAccount.client_email,
    aud: tokenUri,
    scope: 'https://www.googleapis.com/auth/datastore',
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${header}.${claims}`;
  let signature;
  try {
    signature = crypto.sign('RSA-SHA256', Buffer.from(unsigned), serviceAccount.private_key);
  } catch (_) {
    throw new ApiError(503, 'Khóa quản trị trên máy chủ không ký được yêu cầu xác thực.', 'users-units/not-configured');
  }
  const assertion = `${unsigned}.${base64Url(signature)}`;
  const response = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    throw new ApiError(502, 'Máy chủ chưa xác thực được quyền quản trị với Firebase.', 'users-units/admin-auth');
  }
  adminTokenCache = {
    token: data.access_token,
    projectId,
    expiresAt: Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000,
  };
  return { token: adminTokenCache.token, projectId };
}

// ---------- Firestore REST ----------
function firestoreValue(value) {
  if (value == null) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  if (isObject(value)) {
    const fields = {};
    Object.entries(value).forEach(([key, item]) => {
      if (item !== undefined) fields[key] = firestoreValue(item);
    });
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

function parseFirestoreValue(value) {
  if (!value || typeof value !== 'object') return null;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('booleanValue' in value) return !!value.booleanValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('nullValue' in value) return null;
  if ('arrayValue' in value) return ((value.arrayValue && value.arrayValue.values) || []).map(parseFirestoreValue);
  if ('mapValue' in value) {
    const out = {};
    Object.entries((value.mapValue && value.mapValue.fields) || {}).forEach(([key, item]) => {
      out[key] = parseFirestoreValue(item);
    });
    return out;
  }
  return null;
}

function parseFirestoreDoc(doc) {
  if (!doc || !doc.fields) return null;
  const out = {};
  Object.entries(doc.fields).forEach(([key, value]) => { out[key] = parseFirestoreValue(value); });
  if (doc.name) out.id = doc.name.split('/').pop();
  out._updateTime = doc.updateTime || '';
  return out;
}

function documentsBase(projectId) {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
}

function docUrl(projectId, path) {
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  return `${documentsBase(projectId)}/${encoded}`;
}

function docName(projectId, path) {
  return `projects/${projectId}/databases/(default)/documents/${path}`;
}

async function firestoreRequest(admin, url, options) {
  const response = await fetch(url, {
    ...(options || {}),
    headers: {
      Authorization: `Bearer ${admin.token}`,
      'Content-Type': 'application/json',
      ...((options && options.headers) || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(502, 'Máy chủ chưa đọc/ghi được dữ liệu người dùng trên Firebase.', 'users-units/firestore');
  }
  return data;
}

async function firestoreGet(admin, path) {
  const response = await fetch(docUrl(admin.projectId, path), {
    headers: { Authorization: `Bearer ${admin.token}` },
  });
  if (response.status === 404) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(502, 'Máy chủ chưa đọc được dữ liệu người dùng trên Firebase.', 'users-units/firestore');
  return parseFirestoreDoc(data);
}

async function firestoreCommit(admin, writes) {
  return firestoreRequest(admin, `${documentsBase(admin.projectId)}:commit`, {
    method: 'POST',
    body: JSON.stringify({ writes }),
  });
}

function updateWrite(admin, path, fields, options) {
  const opts = options || {};
  const firestoreFields = {};
  Object.entries(fields).forEach(([key, value]) => {
    if (value !== undefined) firestoreFields[key] = firestoreValue(value);
  });
  const write = {
    update: { name: docName(admin.projectId, path), fields: firestoreFields },
  };
  if (opts.updateMask) write.updateMask = { fieldPaths: opts.updateMask };
  if (opts.exists != null) write.currentDocument = { exists: !!opts.exists };
  if (opts.updateTime) write.currentDocument = { updateTime: opts.updateTime };
  return write;
}

async function firestoreList(admin, collection) {
  const url = `${documentsBase(admin.projectId)}/${collection}?pageSize=200`;
  const data = await firestoreRequest(admin, url, { method: 'GET' });
  return (data.documents || []).map(parseFirestoreDoc).filter(Boolean);
}

// ---------- Phạm vi (scope) ----------
// sysadmin: mọi đơn vị. Các vai trò khác: đơn vị được gán (membership active)
// + toàn bộ đơn vị con. Giáo viên trường A gọi dữ liệu trường B => 403.
function orgDescendantIds(orgs, id) {
  const out = [];
  const walk = (pid) => {
    orgs.filter((o) => o.parentId === pid).forEach((c) => { out.push(c.id); walk(c.id); });
  };
  walk(id);
  return out;
}

async function myScope(admin, uid, profile) {
  const [orgs, memberships] = await Promise.all([
    firestoreList(admin, 'organizations'),
    firestoreList(admin, 'memberships'),
  ]);
  const mine = memberships.filter((m) => m.uid === uid && m.status === 'active');
  const roles = new Set(mine.map((m) => m.role));
  if (roles.has('sysadmin')) return { orgs, memberships: mine, orgIds: orgs.map((o) => o.id), roles };
  const ids = new Set();
  mine.forEach((m) => {
    ids.add(m.orgId);
    orgDescendantIds(orgs, m.orgId).forEach((x) => ids.add(x));
  });
  // Cầu nối từ hồ sơ app chính (như phía client): quản trị app chính là
  // sysadmin toàn hệ thống; tài khoản có unitId khớp một đơn vị trong kho
  // thì được phạm vi của đơn vị đó. Không có cầu nối này, giáo viên/quản trị
  // app chính chưa có membership sẽ có phạm vi rỗng và bị 403 ở mọi action.
  const mainRole = mapMainRole(profile && profile.role);
  if (mainRole === 'sysadmin') { roles.add('sysadmin'); return { orgs, memberships: mine, orgIds: orgs.map((o) => o.id), roles }; }
  if (profile && profile.unitId) {
    const unitOrg = orgs.find((o) => o.id === profile.unitId);
    if (unitOrg) { roles.add(mainRole || 'teacher'); ids.add(unitOrg.id); orgDescendantIds(orgs, unitOrg.id).forEach((x) => ids.add(x)); }
  }
  return { orgs, memberships: mine, orgIds: Array.from(ids), roles };
}

function requireScope(scope, orgId) {
  if (!orgId) throw new ApiError(400, 'Thiếu mã đơn vị.', 'users-units/invalid');
  if (!scope.orgIds.includes(orgId)) {
    throw new ApiError(403, 'Bạn không có quyền xem dữ liệu của đơn vị này.', 'users-units/out-of-scope');
  }
}

// Phân biệt 404/403 cho đơn vị (17/12/2026): đơn vị chỉ tồn tại trong
// localStorage của quản trị (chưa đồng bộ lên Firestore) thì KHÔNG có
// trong scope.orgs — trả 404 kèm hướng dẫn bấm "Đồng bộ đơn vị lên máy
// chủ", thay vì 403 "không có quyền xem" gây hiểu lầm là lỗi phân quyền
// hay hết phiên đăng nhập. Đơn vị có thật nhưng ngoài phạm vi thì giữ
// 403 như trước. scope.orgs là toàn bộ đơn vị trên máy chủ (myScope tải
// hết), nên kiểm tra tồn tại ở đây là đủ, không cần đọc Firestore thêm.
function requireOrgInScope(scope, orgId) {
  if (!orgId) throw new ApiError(400, 'Thiếu mã đơn vị.', 'users-units/invalid');
  const orgs = (scope && scope.orgs) || [];
  if (!orgs.some((o) => o && o.id === orgId)) {
    throw new ApiError(404, 'Đơn vị này chưa có trên máy chủ — hãy bấm "Đồng bộ đơn vị lên máy chủ" ở trang Đơn vị rồi thử lại.', 'users-units/org-not-synced');
  }
  if (!scope.orgIds.includes(orgId)) {
    throw new ApiError(403, 'Bạn không có quyền xem dữ liệu của đơn vị này.', 'users-units/out-of-scope');
  }
}

async function requireApprovedUser(admin, uid) {
  const profile = await firestoreGet(admin, `users/${uid}`);
  if (!profile || profile.status !== 'approved') throw new ApiError(403, 'Tài khoản chưa được duyệt.', 'users-units/not-approved');
  const role = mapMainRole(profile.role);
  if (!UU_STAFF_ROLES.has(role)) throw new ApiError(403, 'Vai trò của bạn không dùng được phân hệ này.', 'users-units/forbidden');
  return Object.assign({}, profile, { role });
}

async function myClassIds(admin, uid, scope) {
  const classes = await firestoreList(admin, 'classes');
  const assignments = await firestoreList(admin, 'teachingAssignments');
  const mine = new Set();
  classes.forEach((c) => {
    if (scope.roles.has('sysadmin') || scope.roles.has('so_admin') || scope.roles.has('mid_admin') || scope.roles.has('principal')) {
      if (scope.orgIds.includes(c.orgId)) mine.add(c.id);
    } else if (c.homeroomUid === uid || c.ownerId === uid) mine.add(c.id);
  });
  assignments.forEach((a) => {
    if (a.teacherUid === uid && a.status === 'active') mine.add(a.classId);
  });
  return { classes, assignments, myClassIds: Array.from(mine) };
}

// Ghi audit phía server. KHÔNG bao giờ ghi mật khẩu/mật khẩu tạm/hash mật khẩu
// vào before/after (chỉ ghi "đã cấp lại mật khẩu tạm", không ghi giá trị).
async function writeAudit(admin, entry) {
  const id = 'audit_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const clean = {
    id,
    at: Date.now(),
    actorUid: cleanText(entry.actorUid, 120),
    action: cleanText(entry.action, 120),
    target: cleanText(entry.target, 200),
    orgId: cleanText(entry.orgId || '', 120),
    before: entry.before == null ? null : entry.before,
    after: entry.after == null ? null : entry.after,
    device: cleanText(entry.device || '', 120),
  };
  await firestoreCommit(admin, [updateWrite(admin, `auditLogs/${id}`, clean)]);
  return clean;
}

function genTempPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'; // bỏ 0/O/1/l/I
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) out += chars[bytes[i] % chars.length];
  if (!/[a-z]/.test(out)) out = 'a' + out.slice(1);
  if (!/[A-Z]/.test(out)) out = out.slice(0, 1) + 'B' + out.slice(2);
  if (!/[2-9]/.test(out)) out = out.slice(0, 2) + '7' + out.slice(3);
  return out;
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

// Tên đăng nhập có dấu chấm (vd thpta.10a1.nguyenvanan) nên không dùng cleanId
// (chỉ cho [A-Za-z0-9_-]). Trả '' nếu chứa / hoặc khoảng trắng.
function cleanUsername(value) {
  const s = cleanText(value, 80);
  if (!s || /[/\s]/.test(s)) return '';
  return s;
}

// Sinh mật khẩu tạm + ghi hash vào passwordResetRequests/{uid}. Trả
// {tempPassword, expiresAt}. Dùng chung cho createStudent/createTeacher/
// reissuePassword. Chỉ lưu SHA-256 hash + hạn dùng; KHÔNG lưu mật khẩu rõ.
// GIỚI HẠN: bước đặt mật khẩu vào Firebase Auth cần Admin SDK (đợt sau).
async function issueTempPassword(admin, uid, username, actorUid) {
  const tempPassword = genTempPassword();
  const resetDoc = {
    uid,
    username: username || '',
    hash: sha256Hex(tempPassword),
    expiresAt: Date.now() + TEMP_PW_TTL_MS,
    createdBy: actorUid,
    createdAt: Date.now(),
    status: 'pending',
    authApplied: false,
  };
  await firestoreCommit(admin, [updateWrite(admin, `passwordResetRequests/${uid}`, resetDoc)]);
  return { tempPassword, expiresAt: resetDoc.expiresAt };
}

function cleanClass(raw, uid) {
  if (!isObject(raw)) throw new ApiError(400, 'Dữ liệu lớp chưa hợp lệ.', 'users-units/invalid');
  const id = cleanId(raw.id, 80) || ('class_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
  const orgId = cleanId(raw.orgId, 80);
  const name = cleanText(raw.name, 80);
  const schoolYearId = cleanId(raw.schoolYearId, 80);
  if (!orgId || !name) throw new ApiError(400, 'Lớp cần đơn vị và tên lớp.', 'users-units/invalid');
  const type = ['chinhkhoa', 'bomon', 'onthi'].includes(raw.type) ? raw.type : 'bomon';
  return {
    id,
    orgId,
    schoolYearId: schoolYearId || '',
    name,
    grade: cleanNumber(raw.grade, 0),
    type,
    subject: cleanText(raw.subject, 80),
    ownerId: cleanId(raw.ownerId, 120) || uid,
    joinCode: cleanText(raw.joinCode, 12),
    homeroomUid: cleanId(raw.homeroomUid, 120),
    status: raw.status === 'pending' ? 'pending' : (raw.status === 'inactive' ? 'inactive' : 'active'),
    createdBy: uid,
    updatedAt: Date.now(),
  };
}

function cleanGradebook(raw, uid) {
  if (!isObject(raw)) throw new ApiError(400, 'Dữ liệu sổ điểm chưa hợp lệ.', 'users-units/invalid');
  const id = cleanId(raw.id, 80) || ('gb_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
  const classId = cleanId(raw.classId, 80);
  const subject = cleanText(raw.subject, 80);
  if (!classId || !subject) throw new ApiError(400, 'Sổ điểm cần lớp và môn học.', 'users-units/invalid');
  const rows = (Array.isArray(raw.rows) ? raw.rows : []).slice(0, 200).map((r) => ({
    studentUid: cleanId(r.studentUid, 120),
    scores: isObject(r.scores) ? r.scores : {},
  })).filter((r) => r.studentUid);
  return {
    id,
    classId,
    subject,
    teacherUid: uid,
    term: cleanText(raw.term, 40),
    rows,
    updatedAt: Date.now(),
  };
}

async function handler(req, res) {
  setCors(req, res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, code: 'users-units/method', message: 'Chỉ hỗ trợ POST.' });
  const origin = req.headers && req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) return sendJson(res, 403, { ok: false, code: 'users-units/origin', message: 'Nguồn gọi chưa được phép.' });
  try {
    const projectId = cleanText(process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID, 120);
    const auth = (req.headers && req.headers.authorization) || '';
    let payload;
    try { payload = await verifyFirebaseToken(auth.startsWith('Bearer ') ? auth.slice(7) : '', projectId); }
    catch (_) { throw new ApiError(401, 'Phiên đăng nhập chưa hợp lệ. Hãy đăng nhập lại.', 'users-units/auth'); }
    const body = await readBody(req);
    const action = cleanText(body.action, 40);
    const admin = await getAdminAccess(req);
    const profile = await requireApprovedUser(admin, payload.sub);
    const scope = await myScope(admin, payload.sub, profile);
    let result;

    // Bối cảnh quyền giáo viên chi tiết (17/12/2026): tải lười — chỉ các
    // action ghi mới cần (policy + grants). Vì can() đọc policy từ server
    // mỗi lần gọi nên đổi mẫu chính sách có hiệu lực ngay, không cần đăng
    // nhập lại. requireTeacherPerm: effect 'deny' thì 403 + ghi audit;
    // effect 'require_approval' thì trả về để action tự chuyển sang chờ
    // duyệt (không chặn hẳn ở đây).
    let permCtx = null;
    async function getPermCtx() {
      if (!permCtx) permCtx = await loadTeacherPermContext(admin, payload.sub, profile, scope);
      return permCtx;
    }
    async function requireTeacherPerm(code, reqScope) {
      const ctx = await getPermCtx();
      const resolved = resolveTeacherPermissions({ uid: payload.sub, roles: ctx.roles, template: ctx.template, overrides: ctx.overrides, grants: ctx.grants, reqScope: reqScope || null, scopeCtx: ctx.scopeCtx, now: Date.now() });
      const chk = checkTeacherPermission(resolved, code);
      if (chk.effect === 'deny') {
        try {
          await writeAudit(admin, { actorUid: payload.sub, action: 'permission.denied', target: code, orgId: (reqScope && reqScope.orgId) || '', before: null, after: { permission: code, scope: reqScope || null, reason: chk.reason } });
        } catch (e) { /* ghi audit lỗi không chặn 403 */ }
        throw new ApiError(403, chk.reason, 'users-units/permission-denied');
      }
      return chk;
    }

    if (action === 'checkScope') {
      // Kiểm tra quyền xem một đơn vị. Đơn vị chỉ có ở local (chưa đồng
      // bộ) thì 404 kèm hướng dẫn đồng bộ thay vì 403 gây hiểu lầm — xem
      // requireOrgInScope. Ngoài phạm vi => 403 rõ ràng.
      const orgId = cleanId(body.orgId, 80);
      requireOrgInScope(scope, orgId);
      result = { ok: true, allowed: true, orgId, orgIds: scope.orgIds, roles: Array.from(scope.roles) };
    } else if (action === 'myState') {
      // Đồng bộ Đơn vị–Người dùng về trình duyệt (17/12/2026): trả toàn bộ
      // đơn vị + membership đang active CỦA NGƯỜI GỌI + orgIds trong phạm
      // vi. Client hợp nhất vào kho local (server thắng khi trùng id, giữ
      // dữ liệu local chưa có trên server) để giáo viên đăng nhập ở máy
      // khác vẫn thấy đơn vị của mình và tạo được lớp.
      // Mở rộng 17/12/2026 (quyền GV): kèm chính sách quyền của các đơn vị
      // trong phạm vi + ủy quyền còn hiệu lực cho người gọi + yêu cầu quyền
      // của người gọi, để trang "Quyền của tôi" hiển thị được cả khi API
      // myState là nguồn duy nhất (client hợp nhất vào kho local như
      // orgs/memberships).
      const [policies, grants, requests] = await Promise.all([
        firestoreList(admin, 'schoolPolicies'),
        firestoreList(admin, 'permissionGrants'),
        firestoreList(admin, 'permissionRequests'),
      ]);
      const myPolicies = (policies || []).filter((p) => p && scope.orgIds.includes(p.orgId || p.id));
      const now = Date.now();
      const myGrants = (grants || []).filter((g) => g && g.granteeUid === payload.sub && g.status !== 'revoked' && !g.revokedAt && (!g.validTo || g.validTo > now));
      const myRequests = (requests || []).filter((r) => r && r.requesterUid === payload.sub)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 20);
      // Lớp trong phạm vi (17/12/2026): giáo viên tạo lớp ở máy này thì lớp
      // phải hiện ở máy khác (và quản trị phải thấy) — trước đây myState
      // không trả lớp nên lớp chỉ sống ở localStorage của máy tạo. Quản trị/
      // BGH: mọi lớp trong phạm vi đơn vị; giáo viên: lớp mình chủ nhiệm/
      // sở hữu/được phân công. Chỉ gửi các trường cleanClass lưu.
      const { classes: allClasses, myClassIds: myClsIds } = await myClassIds(admin, payload.sub, scope);
      const myClasses = (allClasses || []).filter((c) => myClsIds.includes(c.id)).map((c) => ({
        id: c.id, orgId: c.orgId || '', schoolYearId: c.schoolYearId || '', name: c.name || '',
        grade: c.grade || 0, type: c.type || 'bomon', subject: c.subject || '',
        ownerId: c.ownerId || '', homeroomUid: c.homeroomUid || '', joinCode: c.joinCode || '',
        status: c.status || 'active', createdBy: c.createdBy || '', updatedAt: c.updatedAt || 0,
      }));
      result = { ok: true, orgs: scope.orgs, memberships: scope.memberships, orgIds: scope.orgIds, roles: Array.from(scope.roles), policies: myPolicies, grants: myGrants, requests: myRequests, classes: myClasses };
    } else if (action === 'list') {
      // Danh sách tài khoản cho trang Người dùng & Tài khoản đã gộp
      // (17/12/2026). Học sinh/phụ huynh đã bị chặn ở requireApprovedUser;
      // các vai trò còn lại chỉ thấy tài khoản trong phạm vi của mình theo
      // filterListAccounts — ngoài phạm vi thì không trả về, không 403
      // toàn bộ (danh sách rỗng thay vì lộ sự tồn tại của tài khoản khác).
      if (!canServerAction('list', profile.role)) {
        throw new ApiError(403, 'Vai trò của bạn không xem được danh sách tài khoản.', 'users-units/forbidden');
      }
      const [users, enrollments, classes] = await Promise.all([
        firestoreList(admin, 'users'),
        firestoreList(admin, 'enrollments'),
        firestoreList(admin, 'classes'),
      ]);
      const { myClassIds: mine } = await myClassIds(admin, payload.sub, scope);
      const accounts = filterListAccounts(
        { role: profile.role, orgIds: scope.orgIds, myClassIds: mine },
        users, enrollments, classes,
      );
      result = { ok: true, accounts, total: accounts.length };
    } else if (action === 'listClasses') {
      const orgId = cleanId(body.orgId, 80);
      requireOrgInScope(scope, orgId);
      const classes = (await firestoreList(admin, 'classes')).filter((c) => c.orgId === orgId);
      result = { ok: true, classes };
    } else if (action === 'createClass') {
      const item = cleanClass(body.class || {}, payload.sub);
      // orgId do client gửi: đơn vị local-only thì 404 hướng dẫn đồng bộ
      // thay vì 403 "không có quyền xem" gây hiểu lầm.
      requireOrgInScope(scope, item.orgId);
      // SỬA TẬN GỐC: trước đây chặn mọi role teacher/homeroom bằng 403 nên
      // giáo viên không bao giờ tạo được lớp qua API. Giờ giáo viên trong
      // phạm vi được tạo lớp; lớp chính khóa do giáo viên tạo chờ BGH duyệt
      // (trừ khi người tạo là quản trị); lớp bộ môn tạo ngay.
      if (!canServerAction('createClass', profile.role)) {
        throw new ApiError(403, 'Chỉ giáo viên và quản trị tạo được lớp.', 'users-units/forbidden');
      }
      const existing = await firestoreGet(admin, `classes/${item.id}`);
      if (existing) throw new ApiError(400, 'Lớp đã tồn tại.', 'users-units/exists');
      const isManager = UU_ADMIN_ROLE_SET.has(profile.role);
      // Quyền GV chi tiết (17/12/2026): lớp chính khóa dùng quyền
      // class.create.core, lớp bộ môn/nhóm/ôn thi dùng class.create.subject.
      // Effect require_approval (vd chính sách "Chặt chẽ") thì lớp cũng vào
      // hàng chờ duyệt như lớp chính khóa — không chặn hẳn.
      const permChk = await requireTeacherPerm(item.type === 'chinhkhoa' ? 'class.create.core' : 'class.create.subject', { type: 'org', id: item.orgId, orgId: item.orgId });
      const needsApproval = !isManager && (item.type === 'chinhkhoa' || permChk.effect === 'require_approval');
      const finalItem = needsApproval ? Object.assign({}, item, { status: 'pending' }) : item;
      const writes = [updateWrite(admin, `classes/${item.id}`, finalItem)];
      if (needsApproval) {
        const apprId = 'appr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        writes.push(updateWrite(admin, `approvals/${apprId}`, { id: apprId, kind: 'create-class', type: 'class', targetId: item.id, orgId: item.orgId, requestedBy: payload.sub, reason: 'Lớp chính khóa cần BGH duyệt', status: 'pending', createdAt: Date.now() }));
      }
      await firestoreCommit(admin, writes);
      await writeAudit(admin, { actorUid: payload.sub, action: 'class.create', target: item.id, orgId: item.orgId, before: null, after: { name: item.name, grade: item.grade, type: item.type, status: finalItem.status } });
      result = { ok: true, class: finalItem, pendingApproval: needsApproval };
    } else if (action === 'createStudent') {
      // Giáo viên tự tạo tài khoản HS của lớp mình (yêu cầu 3). Trước đây API
      // không có action này nên tạo HS chỉ chạy ở client localStorage. Chỉ tạo
      // được tài khoản role student, trong lớp thuộc phạm vi và do mình phụ
      // trách; không tạo được tài khoản giáo viên/quản trị.
      const data = isObject(body.student) ? body.student : {};
      const classId = cleanId(data.classId, 80);
      const cls = classId && await firestoreGet(admin, `classes/${classId}`);
      if (!cls) throw new ApiError(404, 'Không tìm thấy lớp.', 'users-units/not-found');
      requireScope(scope, cls.orgId);
      if (!canServerAction('createStudent', profile.role)) throw new ApiError(403, 'Bạn không có quyền tạo tài khoản học sinh.', 'users-units/forbidden');
      if (data.role && data.role !== 'student') throw new ApiError(400, 'Chỉ tạo được tài khoản học sinh ở đây.', 'users-units/invalid');
      const isManager = UU_ADMIN_ROLE_SET.has(profile.role);
      if (!isManager) {
        const { myClassIds: mine } = await myClassIds(admin, payload.sub, scope);
        if (!mine.includes(classId)) throw new ApiError(403, 'Bạn không phụ trách lớp này.', 'users-units/forbidden');
      }
      // Quyền GV chi tiết (17/12/2026): student.create bị deny thì 403 (kèm
      // audit trong requireTeacherPerm); require_approval (vd chính sách
      // "Chặt chẽ") thì tạo tài khoản ở trạng thái chờ duyệt + ghi vào
      // approvals, KHÔNG cấp mật khẩu tạm cho tới khi BGH duyệt.
      const stuPerm = await requireTeacherPerm('student.create', { type: 'class', id: classId, orgId: cls.orgId });
      const stuNeedsApproval = !isManager && stuPerm.effect === 'require_approval';
      const username = cleanUsername(data.username);
      const name = cleanText(data.name, 120);
      if (!username || !name) throw new ApiError(400, 'Học sinh cần họ tên và tên đăng nhập.', 'users-units/invalid');
      const alias = await firestoreGet(admin, `usernames/${username}`);
      if (alias) throw new ApiError(400, 'Tên đăng nhập đã tồn tại.', 'users-units/exists');
      const uid = cleanId(data.uid, 120) || ('u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
      const item = { id: uid, uid, name, username, role: 'student', email: cleanText(data.email, 120), phone: cleanText(data.phone, 40), orgId: cls.orgId, unitId: cls.orgId, status: stuNeedsApproval ? 'pending' : 'approved', classes: [classId], studentCode: cleanText(data.studentCode, 40), dob: cleanText(data.dob, 40), mustChangePassword: true, createdBy: payload.sub, createdAt: Date.now() };
      const enrId = 'enr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const stuWrites = [
        updateWrite(admin, `users/${uid}`, item),
        updateWrite(admin, `usernames/${username}`, { uid, username }),
        updateWrite(admin, `enrollments/${enrId}`, { id: enrId, classId, studentUid: uid, status: stuNeedsApproval ? 'pending' : 'active', joinedAt: Date.now(), by: payload.sub }),
      ];
      if (stuNeedsApproval) {
        const apprId = 'appr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        stuWrites.push(updateWrite(admin, `approvals/${apprId}`, { id: apprId, kind: 'create-student', type: 'student', targetId: uid, orgId: cls.orgId, requestedBy: payload.sub, reason: 'Tạo tài khoản học sinh cần BGH duyệt (chính sách quyền giáo viên)', status: 'pending', createdAt: Date.now() }));
      }
      await firestoreCommit(admin, stuWrites);
      await writeAudit(admin, { actorUid: payload.sub, action: 'student.create', target: uid, orgId: cls.orgId, before: null, after: { username, classId, status: item.status } });
      if (stuNeedsApproval) {
        result = { ok: true, pendingApproval: true, student: { uid, username, name }, note: 'Tài khoản đang chờ BGH duyệt — mật khẩu tạm sẽ được cấp sau khi duyệt.' };
      } else {
        const issued = await issueTempPassword(admin, uid, username, payload.sub);
        result = { ok: true, student: { uid, username, name }, tempPassword: issued.tempPassword, expiresAt: issued.expiresAt, authApplied: false, note: 'Mật khẩu tạm chỉ hiển thị một lần. Bước đặt mật khẩu vào Firebase Auth cần Admin SDK (đợt sau).' };
      }
    } else if (action === 'createTeacher') {
      // Yêu cầu 2: quản trị tạo tài khoản GV thì BẮT BUỘC chọn đơn vị thật.
      const data = isObject(body.teacher) ? body.teacher : {};
      if (!canServerAction('createTeacher', profile.role)) throw new ApiError(403, 'Chỉ quản trị viên được tạo tài khoản giáo viên.', 'users-units/forbidden');
      const orgId = cleanId(data.orgId, 80);
      if (!orgId || orgId === 'org-unassigned' || orgId === 'org-root') throw new ApiError(400, 'Bắt buộc chọn một đơn vị thật cho giáo viên.', 'users-units/invalid');
      requireScope(scope, orgId);
      await requireTeacherPerm('teacher.create', { type: 'org', id: orgId, orgId });
      const org = await firestoreGet(admin, `organizations/${orgId}`);
      if (!org) throw new ApiError(404, 'Không tìm thấy đơn vị.', 'users-units/not-found');
      const username = cleanUsername(data.username);
      const name = cleanText(data.name, 120);
      if (!username || !name) throw new ApiError(400, 'Giáo viên cần họ tên và tên đăng nhập.', 'users-units/invalid');
      const alias = await firestoreGet(admin, `usernames/${username}`);
      if (alias) throw new ApiError(400, 'Tên đăng nhập đã tồn tại.', 'users-units/exists');
      const uid = cleanId(data.uid, 120) || ('u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
      const role = ['teacher', 'homeroom', 'dept_head', 'assistant'].includes(data.role) ? data.role : 'teacher';
      const item = { id: uid, uid, name, username, role, email: cleanText(data.email, 120), phone: cleanText(data.phone, 40), orgId, unitId: orgId, subject: cleanText(data.subject, 80), status: 'approved', mustChangePassword: true, createdBy: payload.sub, createdAt: Date.now() };
      const memId = 'mem_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await firestoreCommit(admin, [
        updateWrite(admin, `users/${uid}`, item),
        updateWrite(admin, `usernames/${username}`, { uid, username }),
        updateWrite(admin, `memberships/${memId}`, { id: memId, uid, orgId, role, status: 'active', createdAt: Date.now() }),
      ]);
      const issued = await issueTempPassword(admin, uid, username, payload.sub);
      await writeAudit(admin, { actorUid: payload.sub, action: 'teacher.create', target: uid, orgId, before: null, after: { username, role } });
      result = { ok: true, teacher: { uid, username, name, orgId, role }, tempPassword: issued.tempPassword, expiresAt: issued.expiresAt, authApplied: false, note: 'Mật khẩu tạm chỉ hiển thị một lần. Bước đặt mật khẩu vào Firebase Auth cần Admin SDK (đợt sau).' };
    } else if (action === 'assignTeacherToOrg') {
      // Đưa giáo viên đã có vào đơn vị (17/12/2026): KHÔNG tạo tài khoản
      // mới, không sinh mật khẩu — chỉ ghi membership + gán orgId/unitId.
      // Chỉ quản trị; đơn vị phải là đơn vị thật trong phạm vi.
      const data = isObject(body.teacher) ? body.teacher : {};
      if (!canServerAction('assignTeacherToOrg', profile.role)) throw new ApiError(403, 'Chỉ quản trị viên được đưa giáo viên vào đơn vị.', 'users-units/forbidden');
      const orgId = cleanId(data.orgId, 80);
      if (!orgId || orgId === 'org-unassigned' || orgId === 'org-root') throw new ApiError(400, 'Bắt buộc chọn một đơn vị thật cho giáo viên.', 'users-units/invalid');
      requireOrgInScope(scope, orgId);
      await requireTeacherPerm('teacher.assign', { type: 'org', id: orgId, orgId });
      const org = await firestoreGet(admin, `organizations/${orgId}`);
      if (!org) throw new ApiError(404, 'Không tìm thấy đơn vị.', 'users-units/not-found');
      const uid = cleanId(data.uid, 120);
      const teacher = uid && await firestoreGet(admin, `users/${uid}`);
      if (!teacher || !['teacher', 'homeroom', 'dept_head', 'assistant'].includes(teacher.role)) throw new ApiError(400, 'Tài khoản này không phải giáo viên.', 'users-units/invalid');
      const role = ['teacher', 'homeroom', 'dept_head', 'assistant'].includes(data.role) ? data.role : 'teacher';
      const subject = cleanText(data.subject, 80);
      const mems = (await firestoreList(admin, 'memberships')).filter((mm) => mm.uid === uid && mm.orgId === orgId && mm.role === role && mm.status === 'active');
      // BẮT BUỘC updateMask: Firestore REST mà update không kèm mask sẽ
      // GHI ĐÈ toàn bộ document — viết 3 trường kiểu cũ sẽ xóa sạch hồ sơ
      // giáo viên (tên, vai trò, trạng thái…), khiến lần gọi API sau bị
      // 403 "Tài khoản chưa được duyệt". Chỉ cập nhật đúng 3 trường này.
      const writes = [updateWrite(admin, `users/${uid}`, { orgId, unitId: orgId, subject: subject || teacher.subject || '' }, { updateMask: ['orgId', 'unitId', 'subject'], exists: true })];
      let memId;
      if (mems.length) { memId = mems[0].id; }
      else {
        memId = 'mem_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        writes.push(updateWrite(admin, `memberships/${memId}`, { id: memId, uid, orgId, role, status: 'active', createdAt: Date.now() }));
      }
      await firestoreCommit(admin, writes);
      await writeAudit(admin, { actorUid: payload.sub, action: 'teacher.assign-org', target: uid, orgId, before: { orgId: teacher.orgId || '' }, after: { orgId, role } });
      result = { ok: true, teacher: { uid, orgId, role }, alreadyAssigned: mems.length > 0 };
    } else if (action === 'createOrg') {
      // Yêu cầu 1: chỉ quản trị tạo đơn vị (kiểm tra ở server, không chỉ ẩn nút).
      const data = isObject(body.org) ? body.org : {};
      if (!canServerAction('createOrg', profile.role)) throw new ApiError(403, 'Chỉ quản trị viên được tạo đơn vị.', 'users-units/forbidden');
      const code = cleanText(data.code, 40);
      const name = cleanText(data.name, 120);
      if (!code || !name) throw new ApiError(400, 'Đơn vị cần mã và tên.', 'users-units/invalid');
      const parentId = cleanId(data.parentId, 80);
      // Đơn vị cha chỉ có ở local (chưa đồng bộ) thì 404 kèm hướng dẫn
      // đồng bộ, thay vì 403 gây hiểu lầm — như requireOrgInScope.
      if (parentId) requireOrgInScope(scope, parentId);
      await requireTeacherPerm('org.manage', { type: 'org', id: parentId || '', orgId: parentId || '' });
      const id = cleanId(data.id, 80) || ('org_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
      // SỬA TẬN GỐC (17/12/2026): trước đây createOrg ghi đè im lặng khi
      // trùng id (updateWrite không kiểm tra tồn tại) và cho trùng mã — nút
      // đồng bộ có thể tạo hai đơn vị cùng mã, hoặc ghi đè đơn vị đã có
      // trên máy chủ bằng dữ liệu local cũ. Giờ trùng id/mã đều 400 rõ ràng.
      const existingById = await firestoreGet(admin, `organizations/${id}`);
      if (existingById) throw new ApiError(400, 'Đơn vị "' + (existingById.name || id) + '" đã có trên máy chủ.', 'users-units/exists');
      const dupCode = (await firestoreList(admin, 'organizations')).find((o) => (o.code || '').toLowerCase() === code.toLowerCase());
      if (dupCode) throw new ApiError(400, 'Mã "' + code + '" đã dùng cho "' + (dupCode.name || '') + '".', 'users-units/exists');
      const item = { id, code, name, type: cleanText(data.type, 40) || 'truong', level: cleanText(data.level, 40), parentId: parentId || null, path: '', address: cleanText(data.address, 200), province: cleanText(data.province, 80), ward: cleanText(data.ward, 80), manager: cleanText(data.manager, 120), status: 'active', createdBy: payload.sub, createdAt: Date.now() };
      await firestoreCommit(admin, [updateWrite(admin, `organizations/${id}`, item)]);
      await writeAudit(admin, { actorUid: payload.sub, action: 'org.create', target: id, orgId: parentId || id, before: null, after: { code, name } });
      result = { ok: true, org: item };
    } else if (action === 'updateOrg') {
      // Sửa đơn vị đã có trên server (17/12/2026): chỉ quản trị; đơn vị
      // phải tồn tại; đổi cha thì cha mới phải trong phạm vi; mã không được
      // trùng đơn vị khác. Chỉ cập nhật các trường gửi lên (updateMask)
      // để không ghi đè các trường khác của đơn vị.
      const data = isObject(body.org) ? body.org : {};
      if (!canServerAction('updateOrg', profile.role)) throw new ApiError(403, 'Chỉ quản trị viên được sửa đơn vị.', 'users-units/forbidden');
      const id = cleanId(data.id, 80);
      if (!id) throw new ApiError(400, 'Thiếu mã đơn vị.', 'users-units/invalid');
      requireOrgInScope(scope, id);
      await requireTeacherPerm('org.manage', { type: 'org', id, orgId: id });
      const existing = await firestoreGet(admin, `organizations/${id}`);
      if (!existing) throw new ApiError(404, 'Không tìm thấy đơn vị.', 'users-units/not-found');
      const fields = {};
      if (data.name != null) fields.name = cleanText(data.name, 120);
      if (data.code != null) fields.code = cleanText(data.code, 40);
      if (data.type != null) fields.type = cleanText(data.type, 40);
      if (data.level != null) fields.level = cleanText(data.level, 40);
      if (data.parentId !== undefined) fields.parentId = data.parentId ? cleanId(data.parentId, 80) : null;
      if (data.address != null) fields.address = cleanText(data.address, 200);
      if (data.province != null) fields.province = cleanText(data.province, 80);
      if (data.ward != null) fields.ward = cleanText(data.ward, 80);
      if (data.manager != null) fields.manager = cleanText(data.manager, 120);
      if (data.status != null) fields.status = cleanText(data.status, 40);
      if (!fields.name && !existing.name) throw new ApiError(400, 'Đơn vị cần tên.', 'users-units/invalid');
      if (fields.code) {
        const dup = (await firestoreList(admin, 'organizations')).find((o) => o.id !== id && (o.code || '').toLowerCase() === fields.code.toLowerCase());
        if (dup) throw new ApiError(400, 'Mã "' + fields.code + '" đã dùng cho "' + (dup.name || '') + '".', 'users-units/exists');
      }
      if (fields.parentId) {
        requireOrgInScope(scope, fields.parentId);
        if (fields.parentId === id) throw new ApiError(400, 'Đơn vị không thể là cha của chính nó.', 'users-units/invalid');
        const parent = await firestoreGet(admin, `organizations/${fields.parentId}`);
        if (!parent) throw new ApiError(404, 'Không tìm thấy đơn vị cha.', 'users-units/not-found');
      }
      fields.updatedAt = Date.now();
      await firestoreCommit(admin, [updateWrite(admin, `organizations/${id}`, fields, { updateMask: Object.keys(fields), exists: true })]);
      await writeAudit(admin, { actorUid: payload.sub, action: 'org.update', target: id, orgId: id, before: { name: existing.name, code: existing.code }, after: fields });
      result = { ok: true, org: Object.assign({}, existing, fields) };
    } else if (action === 'deleteOrg') {
      // Xóa đơn vị trên server (17/12/2026): chỉ quản trị; chặn khi còn
      // đơn vị con / thành viên đang hoạt động / tài khoản gán vào / lớp
      // trực thuộc (giống uuCanDeleteOrg phía client nhưng kiểm tra trên
      // dữ liệu server). Membership trỏ tới đơn vị được dọn cùng.
      const orgId = cleanId(body.orgId, 80);
      if (!canServerAction('deleteOrg', profile.role)) throw new ApiError(403, 'Chỉ quản trị viên được xóa đơn vị.', 'users-units/forbidden');
      if (!orgId) throw new ApiError(400, 'Thiếu mã đơn vị.', 'users-units/invalid');
      requireOrgInScope(scope, orgId);
      await requireTeacherPerm('org.manage', { type: 'org', id: orgId, orgId });
      const org = await firestoreGet(admin, `organizations/${orgId}`);
      if (!org) throw new ApiError(404, 'Không tìm thấy đơn vị.', 'users-units/not-found');
      const [allOrgs, allMems, allUsers, allClasses] = await Promise.all([
        firestoreList(admin, 'organizations'),
        firestoreList(admin, 'memberships'),
        firestoreList(admin, 'users'),
        firestoreList(admin, 'classes'),
      ]);
      const kids = allOrgs.filter((o) => o.parentId === orgId);
      if (kids.length) throw new ApiError(400, 'Không xóa được "' + (org.name || '') + '" vì còn ' + kids.length + ' đơn vị con.', 'users-units/in-use');
      const members = allMems.filter((mm) => mm.orgId === orgId && mm.status === 'active');
      if (members.length) throw new ApiError(400, 'Không xóa được "' + (org.name || '') + '" vì còn ' + members.length + ' thành viên đang thuộc đơn vị này.', 'users-units/in-use');
      const accounts = allUsers.filter((u) => (u.orgId === orgId || u.unitId === orgId) && u.status !== 'deleted');
      if (accounts.length) throw new ApiError(400, 'Không xóa được "' + (org.name || '') + '" vì còn ' + accounts.length + ' tài khoản gán vào đơn vị này.', 'users-units/in-use');
      const classes = allClasses.filter((c) => c.orgId === orgId);
      if (classes.length) throw new ApiError(400, 'Không xóa được "' + (org.name || '') + '" vì còn ' + classes.length + ' lớp trực thuộc đơn vị này.', 'users-units/in-use');
      const writes = [{ delete: docName(admin.projectId, `organizations/${orgId}`) }];
      allMems.filter((mm) => mm.orgId === orgId).forEach((mm) => writes.push({ delete: docName(admin.projectId, `memberships/${mm.id}`) }));
      await firestoreCommit(admin, writes);
      await writeAudit(admin, { actorUid: payload.sub, action: 'org.delete', target: orgId, orgId, before: { name: org.name, code: org.code }, after: null });
      result = { ok: true, deleted: orgId };
    } else if (action === 'listClassStudents') {
      const classId = cleanId(body.classId, 80);
      const cls = classId && await firestoreGet(admin, `classes/${classId}`);
      if (!cls) throw new ApiError(404, 'Không tìm thấy lớp.', 'users-units/not-found');
      requireScope(scope, cls.orgId);
      // Quyền GV chi tiết (17/12/2026): xem HS lớp cần student.view.
      await requireTeacherPerm('student.view', { type: 'class', id: classId, orgId: cls.orgId });
      const { myClassIds: mine } = await myClassIds(admin, payload.sub, scope);
      const isManager = ['sysadmin', 'so_admin', 'mid_admin', 'principal'].includes(profile.role);
      if (!isManager && !mine.includes(classId)) {
        throw new ApiError(403, 'Bạn không phụ trách lớp này.', 'users-units/forbidden');
      }
      const enrollments = (await firestoreList(admin, 'enrollments')).filter((e) => e.classId === classId && e.status === 'active');
      const studentUids = enrollments.map((e) => e.studentUid);
      const students = [];
      for (const uid of studentUids) {
        const u = await firestoreGet(admin, `users/${uid}`);
        if (u) students.push({ uid: u.id || uid, displayName: u.displayName || '', username: u.username || '', studentCode: u.studentCode || '' });
      }
      result = { ok: true, class: { id: cls.id, name: cls.name, orgId: cls.orgId }, students };
    } else if (action === 'assignTeacher') {
      const classId = cleanId(body.classId, 80);
      const teacherUid = cleanId(body.teacherUid, 120);
      const subject = cleanText(body.subject, 80);
      const cls = classId && await firestoreGet(admin, `classes/${classId}`);
      if (!cls || !teacherUid || !subject) throw new ApiError(400, 'Thiếu lớp, giáo viên hoặc môn học.', 'users-units/invalid');
      requireScope(scope, cls.orgId);
      // Quyền GV chi tiết (17/12/2026): phân công dạy lớp cần class.assign.
      await requireTeacherPerm('class.assign', { type: 'class', id: classId, orgId: cls.orgId });
      if (!['sysadmin', 'so_admin', 'mid_admin', 'principal'].includes(profile.role)) {
        throw new ApiError(403, 'Chỉ quản trị phân công giáo viên.', 'users-units/forbidden');
      }
      const teacher = await firestoreGet(admin, `users/${teacherUid}`);
      if (!teacher || teacher.role !== 'teacher') throw new ApiError(400, 'Tài khoản này không phải giáo viên.', 'users-units/invalid');
      const id = 'ta_' + classId + '_' + teacherUid + '_' + subject.replace(/[^A-Za-z0-9]/g, '').slice(0, 20);
      const item = { id, classId, teacherUid, subject, orgId: cls.orgId, status: 'active', assignedBy: payload.sub, updatedAt: Date.now() };
      await firestoreCommit(admin, [updateWrite(admin, `teachingAssignments/${id}`, item)]);
      await writeAudit(admin, { actorUid: payload.sub, action: 'teachingAssignment.assign', target: id, orgId: cls.orgId, before: null, after: { classId, teacherUid, subject } });
      result = { ok: true, assignment: item };
    } else if (action === 'saveGradebook') {
      const item = cleanGradebook(body.gradebook || {}, payload.sub);
      const cls = await firestoreGet(admin, `classes/${item.classId}`);
      if (!cls) throw new ApiError(404, 'Không tìm thấy lớp.', 'users-units/not-found');
      requireScope(scope, cls.orgId);
      // Quyền GV chi tiết (17/12/2026): ghi sổ điểm cần gradebook.write.
      // Kiểm tra phân công môn vẫn giữ nguyên bên dưới (chỉ GV được phân
      // công môn này mới ghi được, kể cả khi quyền chung đang Cho phép).
      await requireTeacherPerm('gradebook.write', { type: 'class', id: item.classId, orgId: cls.orgId });
      const { assignments } = await myClassIds(admin, payload.sub, scope);
      const isAssigned = assignments.some((a) => a.classId === item.classId && a.teacherUid === payload.sub && a.subject === item.subject && a.status === 'active');
      const isManager = ['sysadmin', 'so_admin', 'mid_admin', 'principal'].includes(profile.role);
      if (!isAssigned && !isManager) {
        throw new ApiError(403, 'Chỉ giáo viên được phân công môn này mới ghi sổ điểm.', 'users-units/forbidden');
      }
      await firestoreCommit(admin, [updateWrite(admin, `gradebooks/${item.id}`, item)]);
      await writeAudit(admin, { actorUid: payload.sub, action: 'gradebook.save', target: item.id, orgId: cls.orgId, before: null, after: { classId: item.classId, subject: item.subject, term: item.term, rowCount: item.rows.length } });
      result = { ok: true, gradebook: item };
    } else if (action === 'reissuePassword') {
      const targetUid = cleanId(body.uid, 120);
      const target = targetUid && await firestoreGet(admin, `users/${targetUid}`);
      if (!target) throw new ApiError(404, 'Không tìm thấy tài khoản.', 'users-units/not-found');
      const targetOrgId = cleanText(target.orgId || '', 80);
      if (targetOrgId) requireScope(scope, targetOrgId);
      const canReissue = ['sysadmin', 'so_admin', 'mid_admin', 'principal', 'homeroom'].includes(profile.role)
        || (profile.role === 'teacher' && target.role === 'student');
      if (!canReissue) throw new ApiError(403, 'Bạn không có quyền cấp lại mật khẩu cho tài khoản này.', 'users-units/forbidden');
      // Quyền GV chi tiết (17/12/2026): cấp lại MK cho HS cần student.reissue.
      // Effect require_approval (vd chính sách "Chặt chẽ") thì không cấp
      // ngay mà trả 403 need-approval — giáo viên gửi yêu cầu quyền ở trang
      // "Quyền của tôi" để được ủy quyền tạm thời rồi thử lại.
      if (target.role === 'student') {
        const rePerm = await requireTeacherPerm('student.reissue', { type: 'org', id: targetOrgId, orgId: targetOrgId });
        if (rePerm.effect === 'require_approval') {
          throw new ApiError(403, 'Quyền cấp lại mật khẩu đang cần duyệt — hãy gửi yêu cầu quyền ở trang "Quyền của tôi".', 'users-units/need-approval');
        }
      }
      if (target.role === 'sysadmin' && profile.role !== 'sysadmin') {
        throw new ApiError(403, 'Không cấp lại mật khẩu cho quản trị hệ thống.', 'users-units/forbidden');
      }
      // Giáo viên chỉ cấp lại cho HS lớp mình phụ trách (trước đây chỉ kiểm
      // tra phạm vi đơn vị nên GV trường A cấp lại được cho mọi HS trường A).
      if ((profile.role === 'teacher' || profile.role === 'homeroom') && target.role === 'student') {
        const { myClassIds: mine } = await myClassIds(admin, payload.sub, scope);
        const enrollments = (await firestoreList(admin, 'enrollments')).filter((e) => (e.studentUid || e.studentId) === targetUid && e.status === 'active');
        if (!enrollments.some((e) => mine.includes(e.classId))) {
          throw new ApiError(403, 'Bạn không phụ trách lớp của học sinh này.', 'users-units/forbidden');
        }
      }
      // Sinh mật khẩu tạm phía server, chỉ trả 1 lần trong response này.
      // Chỉ lưu hash SHA-256 + hạn dùng; KHÔNG lưu mật khẩu rõ.
      // GIỚI HẠN: Firestore REST không đặt được mật khẩu Firebase Auth.
      // Bước updateUser phải chạy bằng Admin SDK (đợt sau) hoặc người dùng
      // tự đổi qua link đặt lại mật khẩu. Xem ghi chú đầu file.
      const issued = await issueTempPassword(admin, targetUid, target.username || '', payload.sub);
      const tempPassword = issued.tempPassword;
      const resetDoc = {
        uid: targetUid,
        username: target.username || '',
        hash: sha256Hex(tempPassword),
        expiresAt: issued.expiresAt,
        createdBy: payload.sub,
        createdAt: Date.now(),
        status: 'pending',
        authApplied: false,
      };
      await writeAudit(admin, {
        actorUid: payload.sub, action: 'password.reissue', target: targetUid, orgId: targetOrgId || '',
        before: null, after: { username: target.username || '', status: 'pending', authApplied: false },
      });
      result = {
        ok: true,
        uid: targetUid,
        username: target.username || '',
        tempPassword, // CHỈ TRẢ 1 LẦN — client hiện 1 lần rồi quên
        expiresAt: resetDoc.expiresAt,
        authApplied: false,
        note: 'Mật khẩu tạm chỉ hiển thị một lần. Bước đặt mật khẩu vào Firebase Auth cần Admin SDK (đợt sau).',
      };
    } else if (action === 'getAudit') {
      if (!['sysadmin', 'so_admin', 'mid_admin', 'principal'].includes(profile.role)) {
        throw new ApiError(403, 'Chỉ quản trị xem nhật ký kiểm toán.', 'users-units/forbidden');
      }
      const orgId = cleanId(body.orgId, 80);
      if (orgId) requireScope(scope, orgId);
      const limit = Math.min(100, Math.max(1, cleanNumber(body.limit, 50)));
      const logs = (await firestoreList(admin, 'auditLogs'))
        .filter((l) => scope.orgIds.includes(l.orgId) && (!orgId || l.orgId === orgId))
        .sort((a, b) => (b.at || 0) - (a.at || 0))
        .slice(0, limit);
      result = { ok: true, logs };
    } else if (action === 'getMyPermissions') {
      // Trang "Quyền của tôi" (17/12/2026): quyền đã giải quyết của người
      // gọi (mặc định theo vai trò + mẫu chính sách + override + ủy quyền
      // còn hạn), kèm mẫu chính sách đang áp dụng và lịch sử yêu cầu quyền.
      if (!canServerAction('getMyPermissions', profile.role)) {
        throw new ApiError(403, 'Vai trò của bạn không xem được quyền giáo viên.', 'users-units/forbidden');
      }
      const ctx = await getPermCtx();
      const perms = TEACHER_PERMS.map((p) => {
        const e = ctx.resolved[p.code] || { effect: 'deny', source: 'role' };
        return { code: p.code, group: p.group, vi: p.vi, en: p.en, sensitivity: p.sensitivity, effect: e.effect, source: e.source, grantedBy: e.grantedBy || '', validTo: e.validTo || 0 };
      });
      const requests = (await firestoreList(admin, 'permissionRequests'))
        .filter((r) => r && r.requesterUid === payload.sub)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 20);
      const grants = (await firestoreList(admin, 'permissionGrants'))
        .filter((g) => g && g.granteeUid === payload.sub && g.status !== 'revoked' && !g.revokedAt)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 20);
      result = { ok: true, roles: ctx.roles, template: ctx.template, permissions: perms, requests, grants };
    } else if (action === 'getTeacherPolicy') {
      // Đọc chính sách quyền của một đơn vị (BGH/quản trị). Chưa có doc thì
      // trả mẫu "Cân bằng" mặc định (không tạo doc).
      if (!canServerAction('getTeacherPolicy', profile.role)) throw new ApiError(403, 'Chỉ quản trị xem chính sách quyền giáo viên.', 'users-units/forbidden');
      const orgId = cleanId(body.orgId, 80);
      if (!orgId) throw new ApiError(400, 'Thiếu mã đơn vị.', 'users-units/invalid');
      requireScope(scope, orgId);
      const doc = await firestoreGet(admin, `schoolPolicies/${orgId}`);
      result = { ok: true, policy: doc || { id: orgId, orgId, template: 'balanced', overrides: [], updatedBy: '', updatedAt: 0 } };
    } else if (action === 'saveTeacherPolicy') {
      // Lưu chính sách quyền của một đơn vị (BGH/quản trị trong phạm vi).
      // Đổi mẫu có hiệu lực NGAY cho lần kiểm tra quyền tiếp theo vì can()
      // đọc policy từ server mỗi lần gọi — không cần đăng nhập lại.
      if (!canServerAction('saveTeacherPolicy', profile.role)) throw new ApiError(403, 'Chỉ quản trị lưu chính sách quyền giáo viên.', 'users-units/forbidden');
      const data = isObject(body.policy) ? body.policy : {};
      const orgId = cleanId(data.orgId || body.orgId, 80);
      if (!orgId) throw new ApiError(400, 'Thiếu mã đơn vị.', 'users-units/invalid');
      requireScope(scope, orgId);
      const policy = { id: orgId, orgId, template: cleanText(data.template, 20) || 'balanced', overrides: Array.isArray(data.overrides) ? data.overrides : [] };
      const err = validateTeacherPolicy(policy);
      if (err) throw new ApiError(400, err, 'users-units/invalid');
      await requireTeacherPerm('policy.manage', { type: 'org', id: orgId, orgId });
      const before = await firestoreGet(admin, `schoolPolicies/${orgId}`);
      policy.updatedBy = payload.sub;
      policy.updatedAt = Date.now();
      await firestoreCommit(admin, [updateWrite(admin, `schoolPolicies/${orgId}`, policy)]);
      await writeAudit(admin, { actorUid: payload.sub, action: 'policy.save', target: orgId, orgId, before: before ? { template: before.template, overrides: before.overrides || [] } : null, after: { template: policy.template, overrides: policy.overrides } });
      result = { ok: true, policy };
    } else if (action === 'requestPermission') {
      // Giáo viên xin thêm quyền (mục 4.2): tạo yêu cầu chờ duyệt. Người
      // duyệt là BGH/quản trị của đơn vị chứa phạm vi (xem ở trang Duyệt
      // yêu cầu / danh sách yêu cầu). Lý do bắt buộc.
      if (!canServerAction('requestPermission', profile.role)) throw new ApiError(403, 'Vai trò của bạn không gửi được yêu cầu quyền.', 'users-units/forbidden');
      const data = isObject(body.request) ? body.request : {};
      const permission = cleanText(data.permission, 80);
      const perm = teacherPermByCode(permission);
      if (!perm) throw new ApiError(400, 'Quyền "' + permission + '" không tồn tại.', 'users-units/invalid');
      if (perm.group === 'admin') throw new ApiError(400, 'Không xin quyền quản trị qua đây — liên hệ quản trị hệ thống.', 'users-units/invalid');
      const scopeType = cleanText(data.scopeType, 20);
      const scopeId = cleanText(data.scopeId, 80);
      const reason = cleanText(data.reason, 500);
      if (!['org', 'school', 'grade', 'class'].includes(scopeType) || !scopeId) throw new ApiError(400, 'Thiếu phạm vi xin quyền.', 'users-units/invalid');
      if (!reason) throw new ApiError(400, 'Nhập lý do xin quyền.', 'users-units/invalid');
      const orgId = await resolveScopeOrgId(admin, scopeType, scopeId, data.orgId);
      if (!orgId) throw new ApiError(400, 'Phạm vi xin quyền chưa hợp lệ.', 'users-units/invalid');
      requireScope(scope, orgId);
      const id = 'preq_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const item = { id, requesterUid: payload.sub, permission, scopeType, scopeId, orgId, reason, status: 'pending', reviewerUid: '', note: '', createdAt: Date.now(), decidedAt: 0 };
      await firestoreCommit(admin, [updateWrite(admin, `permissionRequests/${id}`, item)]);
      await writeAudit(admin, { actorUid: payload.sub, action: 'permission.request', target: id, orgId, before: null, after: { permission, scopeType, scopeId } });
      result = { ok: true, request: item };
    } else if (action === 'decidePermissionRequest') {
      // BGH/quản trị duyệt hoặc từ chối yêu cầu quyền. Duyệt thì tạo ủy
      // quyền tạm thời (PermissionGrant) có hạn — mặc định 30 ngày nếu
      // không ghi rõ validTo. Người duyệt không được là người xin.
      if (!canServerAction('decidePermissionRequest', profile.role)) throw new ApiError(403, 'Chỉ quản trị duyệt yêu cầu quyền.', 'users-units/forbidden');
      const requestId = cleanId(body.requestId, 80);
      const decision = cleanText(body.decision, 20);
      const note = cleanText(body.note, 500);
      if (!requestId || !['approved', 'rejected'].includes(decision)) throw new ApiError(400, 'Thiếu yêu cầu hoặc quyết định duyệt/từ chối.', 'users-units/invalid');
      const req = await firestoreGet(admin, `permissionRequests/${requestId}`);
      if (!req) throw new ApiError(404, 'Không tìm thấy yêu cầu quyền.', 'users-units/not-found');
      if (req.status !== 'pending') throw new ApiError(400, 'Yêu cầu này đã được xử lý.', 'users-units/invalid');
      if (req.requesterUid === payload.sub) throw new ApiError(403, 'Không tự duyệt yêu cầu của chính mình.', 'users-units/forbidden');
      requireScope(scope, req.orgId);
      const now = Date.now();
      const writes = [updateWrite(admin, `permissionRequests/${requestId}`, { status: decision, reviewerUid: payload.sub, note, decidedAt: now }, { updateMask: ['status', 'reviewerUid', 'note', 'decidedAt'], exists: true })];
      let grant = null;
      if (decision === 'approved') {
        const validTo = cleanNumber(body.validTo, now + 30 * 24 * 3600 * 1000);
        if (validTo <= now) throw new ApiError(400, 'Ngày hết hạn phải ở tương lai.', 'users-units/invalid');
        const gid = 'pgr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        grant = { id: gid, granteeUid: req.requesterUid, permission: req.permission, scopeType: req.scopeType, scopeId: req.scopeId, orgId: req.orgId, grantedBy: payload.sub, reason: req.reason, validFrom: now, validTo, revokedAt: 0, status: 'active', createdAt: now, requestId };
        writes.push(updateWrite(admin, `permissionGrants/${gid}`, grant));
      }
      await firestoreCommit(admin, writes);
      await writeAudit(admin, { actorUid: payload.sub, action: 'permission.decide', target: requestId, orgId: req.orgId, before: { status: 'pending' }, after: { status: decision, grantId: grant ? grant.id : '' } });
      result = { ok: true, request: Object.assign({}, req, { status: decision, reviewerUid: payload.sub, note, decidedAt: now }), grant };
    } else if (action === 'grantPermission') {
      // Ủy quyền tạm thời trực tiếp (mục 4.1): BGH, tổ trưởng hoặc GVCN
      // cấp cho một giáo viên một quyền cụ thể trong một phạm vi cụ thể,
      // có ngày hết hạn. Không ai được cấp quyền vượt quá quyền của chính
      // mình (kiểm tra bằng validateTeacherGrant trên quyền đã giải quyết
      // của người cấp tại phạm vi đó).
      if (!canGrantTeacherPermission('grantPermission', profile.role, scope.roles)) throw new ApiError(403, 'Vai trò của bạn không ủy quyền được.', 'users-units/forbidden');
      const data = isObject(body.grant) ? body.grant : {};
      const scopeType = cleanText(data.scopeType, 20);
      const scopeId = cleanText(data.scopeId, 80);
      const orgId = await resolveScopeOrgId(admin, scopeType, scopeId, data.orgId);
      if (!orgId) throw new ApiError(400, 'Phạm vi ủy quyền chưa hợp lệ.', 'users-units/invalid');
      requireScope(scope, orgId);
      const granterCtx = await getPermCtx();
      const { myClassIds: mine } = await myClassIds(admin, payload.sub, scope);
      const granterResolved = resolveTeacherPermissions({ uid: payload.sub, roles: granterCtx.roles, template: granterCtx.template, overrides: granterCtx.overrides, grants: granterCtx.grants, reqScope: { type: scopeType, id: scopeId, orgId }, scopeCtx: granterCtx.scopeCtx, now: Date.now() });
      const grant = {
        granteeUid: cleanId(data.granteeUid, 120),
        permission: cleanText(data.permission, 80),
        scopeType, scopeId, orgId,
        reason: cleanText(data.reason, 500),
        validFrom: cleanNumber(data.validFrom, Date.now()),
        validTo: cleanNumber(data.validTo, 0),
      };
      const err = validateTeacherGrant(granterResolved, grant, { uid: payload.sub, orgIds: scope.orgIds, myClassIds: mine, roles: granterCtx.roles });
      if (err) throw new ApiError(400, err, 'users-units/invalid');
      const grantee = await firestoreGet(admin, `users/${grant.granteeUid}`);
      if (!grantee) throw new ApiError(404, 'Không tìm thấy người nhận ủy quyền.', 'users-units/not-found');
      const id = 'pgr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const item = Object.assign({ id, grantedBy: payload.sub, revokedAt: 0, status: 'active', createdAt: Date.now() }, grant);
      await firestoreCommit(admin, [updateWrite(admin, `permissionGrants/${id}`, item)]);
      await writeAudit(admin, { actorUid: payload.sub, action: 'permission.grant', target: id, orgId, before: null, after: { granteeUid: grant.granteeUid, permission: grant.permission, scopeType, scopeId, validTo: grant.validTo } });
      result = { ok: true, grant: item };
    } else if (action === 'revokeGrant') {
      // Thu hồi ủy quyền: người cấp hoặc quản trị. Đặt revokedAt + status.
      if (!canGrantTeacherPermission('revokeGrant', profile.role, scope.roles)) throw new ApiError(403, 'Vai trò của bạn không thu hồi ủy quyền được.', 'users-units/forbidden');
      const grantId = cleanId(body.grantId, 80);
      if (!grantId) throw new ApiError(400, 'Thiếu mã ủy quyền.', 'users-units/invalid');
      const g = await firestoreGet(admin, `permissionGrants/${grantId}`);
      if (!g) throw new ApiError(404, 'Không tìm thấy ủy quyền.', 'users-units/not-found');
      requireScope(scope, g.orgId);
      const isManager = UU_ADMIN_ROLE_SET.has(profile.role);
      if (!isManager && g.grantedBy !== payload.sub) throw new ApiError(403, 'Chỉ người cấp hoặc quản trị mới thu hồi được ủy quyền này.', 'users-units/forbidden');
      if (g.status === 'revoked' || g.revokedAt) throw new ApiError(400, 'Ủy quyền này đã bị thu hồi.', 'users-units/invalid');
      await firestoreCommit(admin, [updateWrite(admin, `permissionGrants/${grantId}`, { status: 'revoked', revokedAt: Date.now() }, { updateMask: ['status', 'revokedAt'], exists: true })]);
      await writeAudit(admin, { actorUid: payload.sub, action: 'permission.revoke', target: grantId, orgId: g.orgId, before: { status: 'active' }, after: { status: 'revoked' } });
      result = { ok: true, grant: Object.assign({}, g, { status: 'revoked', revokedAt: Date.now() }) };
    } else if (action === 'listPermissionRequests') {
      // BGH/quản trị: yêu cầu chờ duyệt trong phạm vi; giáo viên: chỉ yêu
      // cầu của chính mình. Lọc theo status nếu gửi kèm.
      if (!canServerAction('listPermissionRequests', profile.role)) throw new ApiError(403, 'Vai trò của bạn không xem được yêu cầu quyền.', 'users-units/forbidden');
      const status = cleanText(body.status, 20);
      const isManager = UU_ADMIN_ROLE_SET.has(profile.role);
      const all = await firestoreList(admin, 'permissionRequests');
      const list = all.filter((r) => {
        if (!r) return false;
        if (!isManager && r.requesterUid !== payload.sub) return false;
        if (isManager && r.orgId && !scope.orgIds.includes(r.orgId)) return false;
        if (status && r.status !== status) return false;
        return true;
      }).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 100);
      result = { ok: true, requests: list };
    } else if (action === 'listGrants') {
      // BGH/quản trị: ủy quyền trong phạm vi; giáo viên: chỉ ủy quyền của
      // chính mình. Mặc định chỉ hiện ủy quyền còn hiệu lực.
      if (!canServerAction('listGrants', profile.role)) throw new ApiError(403, 'Vai trò của bạn không xem được ủy quyền.', 'users-units/forbidden');
      const onlyActive = body.onlyActive !== false;
      const now = Date.now();
      const isManager = UU_ADMIN_ROLE_SET.has(profile.role);
      const all = await firestoreList(admin, 'permissionGrants');
      const list = all.filter((g) => {
        if (!g) return false;
        if (!isManager && g.granteeUid !== payload.sub) return false;
        if (isManager && g.orgId && !scope.orgIds.includes(g.orgId)) return false;
        if (onlyActive && (g.status === 'revoked' || g.revokedAt || (g.validTo && g.validTo <= now))) return false;
        return true;
      }).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 100);
      result = { ok: true, grants: list };
    } else {
      throw new ApiError(400, 'Thao tác chưa hợp lệ.', 'users-units/action');
    }
    return sendJson(res, 200, result);
  } catch (error) {
    return sendJson(res, error instanceof ApiError ? error.status : 502, {
      ok: false,
      code: error.code || 'users-units/error',
      message: error instanceof ApiError ? error.message : 'Máy chủ chưa xử lý được yêu cầu. Hãy thử lại sau.',
    });
  }
}

module.exports = handler;
module.exports.cleanClass = cleanClass;
module.exports.cleanGradebook = cleanGradebook;
module.exports.genTempPassword = genTempPassword;
module.exports.mapMainRole = mapMainRole;
module.exports.canServerAction = canServerAction;
module.exports.cleanUsername = cleanUsername;
module.exports.filterListAccounts = filterListAccounts;
module.exports.publicAccountItem = publicAccountItem;
// Quyền giáo viên chi tiết (17/12/2026).
module.exports.TEACHER_PERMS = TEACHER_PERMS;
module.exports.teacherPermByCode = teacherPermByCode;
module.exports.TEACHER_ROLE_DEFAULTS = TEACHER_ROLE_DEFAULTS;
module.exports.TEACHER_REQUIRE_APPROVAL_DEFAULTS = TEACHER_REQUIRE_APPROVAL_DEFAULTS;
module.exports.PERM_TEMPLATES = PERM_TEMPLATES;
module.exports.PERM_EFFECTS = PERM_EFFECTS;
module.exports.grantCoversScope = grantCoversScope;
module.exports.policyOverrideApplies = policyOverrideApplies;
module.exports.resolveTeacherPermissions = resolveTeacherPermissions;
module.exports.checkTeacherPermission = checkTeacherPermission;
module.exports.validateTeacherPolicy = validateTeacherPolicy;
module.exports.validateTeacherGrant = validateTeacherGrant;
module.exports.requireOrgInScope = requireOrgInScope;
module.exports.canGrantTeacherPermission = canGrantTeacherPermission;
