// EduMax — Vercel Function POST /api/users-units
// Phân hệ Người dùng (25/12/2026: phân hệ Đơn vị đã gỡ — không còn
// organizations/memberships; phạm vi theo lớp giáo viên phụ trách + vai trò):
// kiểm tra phạm vi lớp, phân công, sổ điểm, cấp lại mật khẩu tạm, nhật ký
// kiểm toán. (BẢN NHÁP — chưa deploy)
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
const UU_STAFF_ROLES = new Set(['sysadmin', 'so_admin', 'mid_admin', 'dept_head', 'homeroom', 'teacher', 'assistant']); // 25/12/2026: gỡ 'principal'
const UU_ADMIN_ROLE_SET = new Set(['sysadmin', 'so_admin', 'mid_admin']); // 25/12/2026: gỡ 'principal' (quản trị đơn vị)
const TEMP_PW_TTL_MS = 30 * 60 * 1000;

// Vai trò tài khoản app chính (users.role: admin/unit/teacher/student/parent)
// khác tập role của phân hệ UU. Ánh xạ để API không chặn nhầm tài khoản thật:
// admin -> sysadmin, unit -> principal. Đây là một phần nguyên nhân gốc khiến
// giáo viên/quản trị bị chặn ở phía server (requireApprovedUser trước đây chỉ
// chấp nhận đúng role UU).
function mapMainRole(role) {
  if (role === 'admin') return 'sysadmin';
  // 25/12/2026: role app chính 'unit' (quản trị đơn vị) đã gỡ — không còn
  // ánh xạ sang 'principal'; tài khoản role 'unit' còn sót sẽ không khớp
  // tập vai trò nào và bị chặn ở requireApprovedUser.
  return role || '';
}

// Bảng quyền phía server (dùng trong handler và test). Quyền thật kiểm tra ở
// đây, không chỉ ẩn nút ở client.
function canServerAction(action, role) {
  const r = mapMainRole(role);
  // 25/12/2026: các action chỉ phục vụ đơn vị đã gỡ (createOrg,
  // assignTeacherToOrg) — không còn trong canServerAction nên rơi xuống
  // false ở cuối hàm; createTeacher GIỮ LẠI (tạo tài khoản giáo viên, nay
  // không cần đơn vị; xem branch handler).
  if (action === 'createTeacher') return UU_ADMIN_ROLE_SET.has(r);
  // 26/12/2026: tổ trưởng (dept_head) tính như giáo viên khi tạo lớp/HS.
  if (action === 'createStudent') return UU_ADMIN_ROLE_SET.has(r) || r === 'teacher' || r === 'homeroom' || r === 'dept_head';
  if (action === 'bulkCreateAccounts') return UU_ADMIN_ROLE_SET.has(r) || r === 'teacher' || r === 'homeroom' || r === 'dept_head';
  if (action === 'createClass') return UU_ADMIN_ROLE_SET.has(r) || r === 'teacher' || r === 'homeroom' || r === 'dept_head';
  if (action === 'assignTeacher' || action === 'getAudit') return UU_ADMIN_ROLE_SET.has(r);
  if (action === 'reissuePassword') return UU_ADMIN_ROLE_SET.has(r) || r === 'homeroom' || r === 'teacher';
  if (action === 'list') return UU_STAFF_ROLES.has(r);
  if (action === 'myState') return UU_STAFF_ROLES.has(r);
  // 25/12/2026: trạng thái học sinh (đăng nhập + làm bài) — giáo viên và
  // quản trị xem qua server action vì Rules chặn giáo viên đọc trực tiếp
  // loginActivity theo unitId cũ (đơn vị đã gỡ); học sinh/phụ huynh đã bị
  // chặn ở requireApprovedUser.
  if (action === 'studentStatus') return UU_STAFF_ROLES.has(r);
  // 25/12/2026: updateOrg/deleteOrg/getTeacherPolicy/saveTeacherPolicy đã
  // gỡ (chính sách quyền gắn theo đơn vị không còn ý nghĩa).
  // Quyền giáo viên chi tiết (17/12/2026, prompt Nâng cấp quyền GV).
  if (action === 'getMyPermissions') return UU_STAFF_ROLES.has(r);
  if (action === 'decidePermissionRequest') return UU_ADMIN_ROLE_SET.has(r);
  if (action === 'listPermissionRequests' || action === 'listGrants') return UU_STAFF_ROLES.has(r);
  if (action === 'requestPermission') return r === 'teacher' || r === 'homeroom' || r === 'dept_head' || r === 'assistant';
  if (action === 'grantPermission' || action === 'revokeGrant') return UU_ADMIN_ROLE_SET.has(r) || r === 'dept_head' || r === 'homeroom';
  // 25/12/2026 (Đợt 5 — bắt buộc trường/lớp): hoàn thiện hồ sơ dùng được
  // cho cả học sinh (profileStatus/completeProfile) — học sinh được qua cổng
  // này, nhưng requireApprovedUser vẫn chặn học sinh ở handler; hai action
  // này dùng requireApprovedAnyUser riêng (xem handler).
  if (action === 'profileStatus' || action === 'completeProfile') return UU_STAFF_ROLES.has(r) || r === 'student';
  // Ghi trường cho lớp (1 cú bấm ở chi tiết lớp / màn hình hoàn thiện).
  if (action === 'setClassSchool') return UU_STAFF_ROLES.has(r);
  // Đổi tên lớp (26/12/2026 — quy tắc không xóa lớp trên Firebase: đổi
  // tên là một trong hai cách dẹp lớp; giáo viên chỉ đổi tên lớp mình phụ
  // trách, kiểm tra tiếp phạm vi trong handler).
  if (action === 'renameClass') return UU_STAFF_ROLES.has(r);
  // Xóa/sửa hàng loạt (23:45 ngày 25/12/2026): quản trị mọi tài khoản;
  // giáo viên chỉ học sinh trong lớp/trường của mình (kiểm tra tiếp ở
  // từng dòng trong handler); chặn cứng tài khoản Quản trị hệ thống ở
  // validateBulkDelete + handler (không bao giờ xóa được bằng đường này).
  // Gộp lớp trùng tên (26/12/2026): chỉ quản trị hệ thống. Chloe chọn lớp
  // giữ cho từng nhóm ở công cụ trong app; máy chủ không tự chọn.
  if (action === 'mergeClasses') return UU_ADMIN_ROLE_SET.has(r);
  // Xóa lớp (26/12/2026 — đợt reset theo chốt của Chloe 13:12: xóa hết 8
  // lớp để tạo mới; chỉ quản trị hệ thống. Bỏ quy tắc "không xóa tài liệu
  // lớp trên Firebase" CHỈ cho đợt này; công cụ gộp lớp + shim vẫn giữ
  // quy tắc đó cho thao tác thường ngày, và web không có nút xóa lớp).
  if (action === 'deleteClasses') return UU_ADMIN_ROLE_SET.has(r);
  if (action === 'bulkDeleteAccounts' || action === 'bulkUpdateAccounts') return UU_ADMIN_ROLE_SET.has(r) || r === 'teacher' || r === 'homeroom';
  // 26/12/2026 (sửa "không sửa được tài khoản"): sửa 1 tài khoản qua
  // server — quản trị sửa mọi tài khoản; giáo viên chỉ học sinh lớp mình
  // (kiểm tra tiếp từng trường + phạm vi trong handler).
  if (action === 'updateAccount') return UU_ADMIN_ROLE_SET.has(r) || r === 'teacher' || r === 'homeroom';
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
  sysadmin: '*', so_admin: '*', mid_admin: '*', // 25/12/2026: gỡ 'principal' (quản trị đơn vị)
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

// 26/12/2026 — CHUYỂN TOÀN BỘ QUYỀN TẠO LỚP + TẠO TÀI KHOẢN HS CHO GIÁO
// VIÊN (quyết định của Chloe 01:25 26/12): giáo viên (teacher/homeroom/
// dept_head) được tạo lớp mọi loại (chính khóa, bộ môn, ôn thi) + tạo tài
// khoản HS (thêm 1, nhập hàng loạt, thêm vào lớp) mà KHÔNG qua cửa duyệt
// nào — 3 quyền dưới đây luôn 'allow' bất kể mẫu chính sách (Mở/Cân bằng/
// Chặt chẽ), override của trường hay ủy quyền. Chỉ 3 quyền này; mọi quyền
// khác (chấm điểm, duyệt, cấp lại mật khẩu, v.v.) giữ nguyên theo policy.
// MUỐN SIẾT LẠI (vd chỉ lớp chính khóa): đặt TEACHER_CREATE_OPEN = false
// — MỘT CỜ DUY NHẤT (bản sao phía client: UU_TEACHER_CREATE_OPEN trong
// hidden_files/users-units-ui.js — đổi cả hai thì hành vi hai phía mới khớp).
const TEACHER_CREATE_OPEN = true;
const TEACHER_OPEN_CREATE_CODES = ['class.create.core', 'class.create.subject', 'student.create'];
const TEACHER_CREATE_ROLES = ['teacher', 'homeroom', 'dept_head'];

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
    // 26/12/2026: mở toàn bộ tạo lớp + tạo HS cho giáo viên (xem cờ
    // TEACHER_CREATE_OPEN ở trên) — thắng cả mẫu Chặt chẽ, override deny
    // của trường và ủy quyền. Chỉ 3 quyền này; quyền khác giữ nguyên.
    if (TEACHER_CREATE_OPEN && TEACHER_OPEN_CREATE_CODES.indexOf(p.code) >= 0 && roles.some((r) => TEACHER_CREATE_ROLES.indexOf(r) >= 0)) { effect = 'allow'; source = 'open-create'; }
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
  // 25/12/2026: chính sách không còn gắn đơn vị (không kiểm tra orgId).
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
// 25/12/2026: không còn chính sách trường theo đơn vị (schoolPolicies đã
// gỡ) — template luôn 'balanced', overrides rỗng; chỉ còn ủy quyền tạm
// (permissionGrants) do quản trị hệ thống cấp.
async function loadTeacherPermContext(admin, uid, profile, scope) {
  const [grants] = await Promise.all([
    firestoreList(admin, 'permissionGrants'),
  ]);
  const myPolicies = [];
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
// - so/mid: tài khoản có đơn vị trong phạm vi, hoặc HS có lớp
//   thuộc đơn vị trong phạm vi; không thấy tài khoản sysadmin.
//   (25/12/2026: 'principal' đã gỡ cùng phân hệ Đơn vị.)
// - homeroom/teacher: CHỈ học sinh có lớp mình phụ trách (myClassIds) —
//   không thấy tài khoản giáo viên/quản trị nào.
// - dept_head: chỉ xem HS trong phạm vi đơn vị; assistant: chỉ xem HS
//   trong lớp mình. student/parent: không gọi được (canServerAction=false).
// ctx: {role, orgIds, myClassIds}. users/enrollments/classes là dữ liệu
// Firestore đã đọc. Trả danh sách đã lược trường (không mật khẩu/hash).
function publicAccountItem(u, classIds) {
  // 25/12/2026 (Đợt 4): trả trường học — giáo viên: "Đơn vị công tác" của
  // mình (giống uuSchoolOfUser phía client); học sinh: trường đã ghi.
  const staffRoles = ['teacher', 'homeroom', 'dept_head', 'assistant', 'so_admin', 'mid_admin', 'sysadmin'];
  return {
    uid: u.id || u.uid || '',
    name: u.name || '',
    username: u.username || '',
    role: u.role || '',
    orgId: u.orgId || u.unitId || '',
    workUnit: u.workUnit || '',
    school: staffRoles.includes(u.role) ? (u.workUnit || u.school || '') : (u.school || ''),
    classes: classIds,
    status: u.status || '',
    studentCode: u.studentCode || '',
    // 26/12/2026 (thêm Giới tính HS): trả code đã chuẩn hóa, CHỈ cho học
    // sinh; tài khoản cũ (không có gender, hoặc còn giá trị cũ 'Nam'/'Nữ')
    // → '' = chưa ghi.
    gender: u.role === 'student' ? (cleanGender(u.gender) || '') : '',
  };
}

function filterListAccounts(ctx, users, enrollments, classes) {
  const role = mapMainRole(ctx && ctx.role);
  if (!UU_STAFF_ROLES.has(role)) return [];
  const orgIds = new Set(ctx.orgIds || []); // 25/12/2026: luôn rỗng — không còn lọc theo đơn vị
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
  // 25/12/2026 (Đợt 4): phạm vi theo trường — gương phía server của
  // uuUserInSchoolScope phía client. Trường của học sinh = trường đã ghi
  // trên hồ sơ, rơi về trường của lớp đầu tiên có ghi trường.
  const classSchool = new Map((classes || []).map((c) => [c.id, String((c && c.school) || '')]));
  const schoolOfStudent = (u) => {
    if (u.school) return String(u.school);
    for (const cid of classIdsOf(u)) {
      const cs = classSchool.get(cid);
      if (cs) return cs;
    }
    return '';
  };
  const teacherSchool = normSchool(ctx.school || '');
  const inSchoolScope = (u) => {
    if (!teacherSchool) return true; // GV chưa ghi "Đơn vị công tác": server không chặn (quản trị phải ghi)
    const ss = normSchool(schoolOfStudent(u));
    if (!ss) return true; // HS/lớp chưa ghi trường vẫn trong phạm vi (dữ liệu cũ)
    return teacherSchool === ss;
  };
  const deptHeadScope = (u) => {
    // Tổ trưởng chỉ thấy HS cùng trường (D2): chưa ghi trường thì không
    // thấy gì; HS chưa ghi trường cũng ẩn.
    if (!teacherSchool) return false;
    const ss = normSchool(schoolOfStudent(u));
    if (!ss) return false;
    return teacherSchool === ss;
  };
  // 25/12/2026: không còn phạm vi đơn vị — inOrg luôn false; quản trị
  // thấy mọi tài khoản (trừ quản trị hệ thống), tổ trưởng thấy HS cùng trường.
  const inOrg = (u) => false;
  return (users || []).filter((u) => {
    if (!u) return false;
    if (role === 'sysadmin') return true;
    // Tài khoản quản trị hệ thống mang role 'admin' trong users chính
    // (hoặc 'sysadmin' trong kho UU) — quản trị đơn vị/GV không được thấy.
    if (u.role === 'sysadmin' || u.role === 'admin') return false;
    if (UU_ADMIN_ROLE_SET.has(role)) return true; // quản trị (không còn chia theo đơn vị)
    if (role === 'teacher' || role === 'homeroom') {
      if (u.role !== 'student') return false;
      return classIdsOf(u).some((cid) => myClassIds.has(cid)) && inSchoolScope(u);
    }
    if (role === 'dept_head') {
      return u.role === 'student' && deptHeadScope(u); // tổ trưởng: chỉ xem học sinh cùng trường
    }
    if (role === 'assistant') {
      if (u.role !== 'student') return false;
      return classIdsOf(u).some((cid) => myClassIds.has(cid)) && inSchoolScope(u);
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

// Chuẩn hóa tên trường để so sánh phạm vi: không dấu, không phân biệt
// hoa/thường, gộp khoảng trắng (25/12/2026 — trường học là text tự do).
function normSchool(value) {
  return String(value == null ? '' : value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/\s+/g, ' ').trim().toLowerCase();
}

// MỘT HỌC SINH CHỈ CÓ MỘT TÀI KHOẢN DUY NHẤT (26/12/2026) — bản server của
// uuFindDuplicateStudent phía client (giữ cùng ngữ nghĩa; client báo sớm,
// server chặn chắc). Tìm tài khoản HS ĐANG HOẠT ĐỘNG trùng định danh với ứng
// viên. cand: {username?, fullName, dob?, studentCode?, classId?, school?}.
// Khóa CHẶN: 'username' (tên đăng nhập trùng — trừ khi chắc chắn là em khác:
// cả hai đều có ngày sinh và khác nhau, mã HS cũng khác), 'studentCode'
// (cùng mã HS + cùng trường), 'name-class-dob' (cùng họ tên + lớp + ngày
// sinh), 'name-class' (cùng họ tên + lớp, một bên thiếu ngày sinh nên không
// phân biệt được — chặn cho an toàn). Tài khoản đã xóa mềm (status
// 'deleted') KHÔNG tính là trùng. Chỉ xét role 'student'.
function uuFindDuplicateStudent(users, cand) {
  const c = cand || {};
  const norm = (s) => normSchool(s);
  const cName = norm(c.fullName || c.name);
  const cDob = cleanText(c.dob, 40);
  const cCode = cleanText(c.studentCode || c.code, 40);
  const cUser = String(c.username || '').trim().toLowerCase();
  const cSchool = normSchool(c.school || '');
  const inClass = (s) => {
    if (!c.classId) return false;
    const ids = Array.isArray(s.classes) ? s.classes : (s.classId ? [s.classId] : []);
    return ids.indexOf(c.classId) >= 0;
  };
  const list = (users || []).filter((s) => s && s.role === 'student' && s.status !== 'deleted');
  for (const s of list) {
    // Tên đăng nhập trùng — khóa chính (kiểm tra trước mã HS và họ tên).
    if (cUser && String(s.username || '').trim().toLowerCase() === cUser) {
      const sDob = cleanText(s.dob, 40);
      const sCode2 = cleanText(s.studentCode || s.code, 40);
      const provenDifferent = cDob && sDob && cDob !== sDob && cCode.toUpperCase() !== sCode2.toUpperCase();
      if (!provenDifferent) return { student: s, key: 'username' };
    }
    const sCode = cleanText(s.studentCode || s.code, 40);
    if (cCode && sCode && cCode.toUpperCase() === sCode.toUpperCase()) {
      const sSchool = normSchool(s.school || '');
      if (!cSchool || !sSchool || cSchool === sSchool) return { student: s, key: 'studentCode' };
    }
    if (cName && norm(s.name || s.fullName) === cName) {
      if (inClass(s) && cDob && cleanText(s.dob, 40) === cDob) return { student: s, key: 'name-class-dob' };
      if (inClass(s) && (!cDob || !cleanText(s.dob, 40))) return { student: s, key: 'name-class' };
    }
  }
  return null;
}
function uuDuplicateMessage(match, className) {
  if (!match || !match.student) return '';
  const s = match.student;
  const cls = className || ((Array.isArray(s.classes) && s.classes[0]) || '') || '';
  const keyNote = match.key === 'studentCode' ? ' (trùng mã HS' + (s.studentCode ? ' ' + s.studentCode : '') + ')'
    : match.key === 'name-class-dob' ? ' (trùng họ tên + lớp + ngày sinh)'
    : match.key === 'name-class' ? ' (trùng họ tên + lớp; thiếu ngày sinh nên chưa phân biệt được)'
    : ' (trùng tên đăng nhập)';
  return 'Đã có tài khoản cho học sinh này: ' + (s.name || '') + ' (' + (s.username || '') + (cls ? ', lớp ' + cls : '') + ')' + keyNote + ' — không tạo tài khoản mới.';
}

// ---------- Chống trùng tên lớp + gộp lớp trùng (26/12/2026) ----------
// NGUYÊN NHÂN GỐC còn lại sau đợt sửa phạm vi 01:52: máy chủ createClass
// chỉ chặn trùng id, không chặn trùng tên — tạo "10A1" lần 2 với id mới là
// một bản ghi mới hoàn toàn. Khóa trùng = tên + trường chuẩn hoá
// (normSchool: bỏ dấu, thường hoá, gọn khoảng trắng).
function classDupKey(name, school) {
  return normSchool(name) + '|' + normSchool(school);
}
// Tìm lớp đã có cùng tên + trường (trả lớp đó để mở/dùng lại thay vì tạo
// mới). Bỏ qua id cho trước (khi kiểm tra chính lớp đó).
function findDuplicateClass(classes, name, school, exceptId) {
  const key = classDupKey(name, school);
  if (!key.split('|')[0]) return null;
  const list = Array.isArray(classes) ? classes : [];
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (!c || !c.id || (exceptId && c.id === exceptId)) continue;
    if (classDupKey(c.name, c.school) === key) return c;
  }
  return null;
}
// Lập kế hoạch gộp lớp — THUẦN (không gọi Firestore, để test được offline):
// mọi tham chiếu tới id thừa chuyển sang id giữ; id thừa được GIỮ LẠI —
// đổi tên đánh dấu đã gộp + gỡ hết học sinh (studentIds []), KHÔNG xóa
// tài liệu lớp trên Firebase (quy tắc của Chloe 26/12/2026: chỉ đổi tên
// lớp hoặc gỡ học sinh khỏi lớp).
// data: {classes, enrollments, teachingAssignments, examAssignments,
// users}. Trả {ops, summary} với ops là [{kind:'update'|'delete', path,
// fields?, updateMask?}] để handler dịch thành updateWrite/deleteWrite.
// - enrollments: chuyển classId; trùng (cùng HS đã có ở lớp giữ) thì xoá.
// - teachingAssignments: chuyển classId; trùng (cùng GV + môn ở lớp giữ)
//   thì xoá bản thừa. - examAssignments: thay id thừa trong classIds bằng
//   id giữ (gộp trùng). - users: thay id thừa trong classes bằng id giữ
//   (gộp trùng). - classes: lớp giữ gộp studentIds; lớp thừa đổi tên +
//   studentIds []. (delete chỉ còn cho enrollments/teachingAssignments
//   thừa trùng — không bao giờ cho classes/.)
// Tên đánh dấu lớp đã gộp: "<tên cũ> (đã gộp vào <tên lớp giữ>)", tối đa
// 80 ký tự như cleanClass; code (mã lớp / id) chỉ thêm khi tên đó đã trùng
// với lớp khác để không sinh nhóm trùng mới.
function mergedClassName(oldName, keepName, code) {
  const suffix = ' (đã gộp vào ' + String(keepName || '') + (code ? ' · ' + String(code) : '') + ')';
  const old = String(oldName || '');
  return (old + suffix).length <= 80 ? old + suffix : old.slice(0, Math.max(0, 80 - suffix.length)) + suffix;
}
function planClassMerge(data, keepId, mergeIds) {
  const d = data || {};
  const drop = {};
  (Array.isArray(mergeIds) ? mergeIds : []).forEach((id) => { if (id && id !== keepId) drop[id] = 1; });
  const dropIds = Object.keys(drop);
  if (!keepId || !dropIds.length) throw new Error('Thiếu lớp giữ hoặc lớp cần gộp.');
  const keep = (d.classes || []).find((c) => c && c.id === keepId);
  if (!keep) throw new Error('Không tìm thấy lớp giữ ' + keepId + '.');
  for (const id of dropIds) {
    if (!(d.classes || []).some((c) => c && c.id === id)) throw new Error('Không tìm thấy lớp cần gộp ' + id + '.');
  }
  const ops = [];
  const summary = { enrollments: 0, enrollmentsDeleted: 0, assignments: 0, assignmentsDeleted: 0, examAssignments: 0, users: 0, classesRenamed: dropIds.length, renamed: [], keptStudentIds: 0 };
  const inDrop = (id) => !!drop[id];
  // enrollments
  const keptPairs = new Set();
  (d.enrollments || []).forEach((e) => { if (e && e.classId === keepId && e.status !== 'inactive') keptPairs.add(String(e.studentUid || e.studentId || '')); });
  (d.enrollments || []).forEach((e) => {
    if (!e || !e.id || !inDrop(e.classId)) return;
    const stu = String(e.studentUid || e.studentId || '');
    if (keptPairs.has(stu)) { ops.push({ kind: 'delete', path: 'enrollments/' + e.id }); summary.enrollmentsDeleted++; }
    else { ops.push({ kind: 'update', path: 'enrollments/' + e.id, fields: { classId: keepId }, updateMask: ['classId'] }); keptPairs.add(stu); summary.enrollments++; }
  });
  // teachingAssignments
  const keptAsg = new Set();
  (d.teachingAssignments || []).forEach((a) => { if (a && a.classId === keepId && a.status !== 'inactive') keptAsg.add(String(a.teacherUid || '') + '|' + String(a.subject || '')); });
  (d.teachingAssignments || []).forEach((a) => {
    if (!a || !a.id || !inDrop(a.classId)) return;
    const k = String(a.teacherUid || '') + '|' + String(a.subject || '');
    if (keptAsg.has(k)) { ops.push({ kind: 'delete', path: 'teachingAssignments/' + a.id }); summary.assignmentsDeleted++; }
    else { ops.push({ kind: 'update', path: 'teachingAssignments/' + a.id, fields: { classId: keepId }, updateMask: ['classId'] }); keptAsg.add(k); summary.assignments++; }
  });
  // examAssignments (classIds: mảng)
  (d.examAssignments || []).forEach((a) => {
    if (!a || !a.id || !Array.isArray(a.classIds) || !a.classIds.some(inDrop)) return;
    const next = [];
    a.classIds.forEach((cid) => { const m = inDrop(cid) ? keepId : cid; if (m && next.indexOf(m) < 0) next.push(m); });
    ops.push({ kind: 'update', path: 'examAssignments/' + a.id, fields: { classIds: next }, updateMask: ['classIds'] });
    summary.examAssignments++;
  });
  // users (classes: mảng)
  (d.users || []).forEach((u) => {
    if (!u || !u.id || !Array.isArray(u.classes) || !u.classes.some(inDrop)) return;
    const next = [];
    u.classes.forEach((cid) => { const m = inDrop(cid) ? keepId : cid; if (m && next.indexOf(m) < 0) next.push(m); });
    ops.push({ kind: 'update', path: 'users/' + u.id, fields: { classes: next }, updateMask: ['classes'] });
    summary.users++;
  });
  // classes: lớp giữ gộp studentIds; lớp thừa GIỮ LẠI — đổi tên đánh dấu
  // đã gộp + gỡ hết học sinh, KHÔNG xóa tài liệu lớp trên Firebase.
  const mergedStudentIds = [];
  (d.classes || []).forEach((c) => {
    if (!c || !c.id) return;
    if (c.id === keepId) (c.studentIds || []).forEach((s) => { if (s && mergedStudentIds.indexOf(s) < 0) mergedStudentIds.push(s); });
    else if (inDrop(c.id)) (c.studentIds || []).forEach((s) => { if (s && mergedStudentIds.indexOf(s) < 0) mergedStudentIds.push(s); });
  });
  summary.keptStudentIds = mergedStudentIds.length;
  ops.push({ kind: 'update', path: 'classes/' + keepId, fields: { studentIds: mergedStudentIds }, updateMask: ['studentIds'] });
  // Tên mới cho lớp thừa; trùng tên (đã chuẩn hoá) với lớp giữ, lớp khác
  // còn lại, hay lớp thừa đã đổi tên trước đó trong cùng đợt thì thêm mã
  // lớp để phân biệt — không sinh nhóm trùng mới.
  const takenNames = new Set();
  (d.classes || []).forEach((c) => { if (c && c.id && !inDrop(c.id)) takenNames.add(classDupKey(c.name, c.school)); });
  dropIds.forEach((id) => {
    const dc = (d.classes || []).find((c) => c && c.id === id) || {};
    let nm = mergedClassName(dc.name, keep.name, '');
    if (takenNames.has(classDupKey(nm, dc.school))) nm = mergedClassName(dc.name, keep.name, dc.joinCode || id);
    takenNames.add(classDupKey(nm, dc.school));
    summary.renamed.push({ id: id, name: nm });
    ops.push({ kind: 'update', path: 'classes/' + id, fields: { name: nm, studentIds: [] }, updateMask: ['name', 'studentIds'] });
  });
  return { ops, summary };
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

async function firestoreRequest(admin, url, options, step) {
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
    // 26/12/2026 (sửa 502): kèm mã HTTP của Firestore + tên bước để nhìn
    // message là biết đúng lệnh nào hỏng, khỏi đoán.
    const err = new ApiError(502, 'Máy chủ chưa đọc/ghi được dữ liệu người dùng trên Firebase. (Firestore ' + response.status + (step ? ', bước: ' + step : '') + ')', 'users-units/firestore');
    err.firestoreStatus = response.status;
    err.step = step || '';
    throw err;
  }
  return data;
}

async function firestoreGet(admin, path, step) {
  const response = await fetch(docUrl(admin.projectId, path), {
    headers: { Authorization: `Bearer ${admin.token}` },
  });
  if (response.status === 404) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new ApiError(502, 'Máy chủ chưa đọc được dữ liệu người dùng trên Firebase. (Firestore ' + response.status + ', bước: ' + (step || ('get ' + path)) + ')', 'users-units/firestore');
    err.firestoreStatus = response.status;
    err.step = step || ('get ' + path);
    throw err;
  }
  return parseFirestoreDoc(data);
}

async function firestoreCommit(admin, writes, step) {
  return firestoreRequest(admin, `${documentsBase(admin.projectId)}:commit`, {
    method: 'POST',
    body: JSON.stringify({ writes }),
  }, step || 'commit');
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
  // 26/12/2026 (sửa "không thêm/sửa/xóa được tài khoản"): updateMask nhận
  // CẢ hai dạng — mảng ['status'] (dạng chuẩn, xem exam-center.js) và
  // {fieldPaths: ['status']} (dạng 15 chỗ gọi trong file này vẫn dùng).
  // Trước đây hàm bọc thẳng opts.updateMask vào fieldPaths nên dạng
  // {fieldPaths} cho ra updateMask {fieldPaths: {fieldPaths: [...]}} —
  // DocumentMask sai kiểu → Firestore commit 400 → handler trả 502 cho
  // MỌI commit có ghi mask (xóa/sửa hàng loạt, hoàn thiện hồ sơ, gộp
  // lớp). Chỉ 2 chỗ gọi dùng dạng mảng nên lỗi này sống sót qua các đợt
  // sửa 502 trước (chúng chỉ nhìn alias rỗng).
  if (opts.updateMask) {
    const paths = Array.isArray(opts.updateMask)
      ? opts.updateMask
      : (Array.isArray(opts.updateMask.fieldPaths) ? opts.updateMask.fieldPaths : []);
    if (paths.length) write.updateMask = { fieldPaths: paths };
  }
  if (opts.exists != null) write.currentDocument = { exists: !!opts.exists };
  if (opts.updateTime) write.currentDocument = { updateTime: opts.updateTime };
  return write;
}

// 25/12/2026 (Đợt 5): ghi xóa trong cùng 1 commit (vd xóa alias usernames
// khi xóa hàng loạt tài khoản) — dùng kèm updateWrite trong firestoreCommit.
function deleteWrite(admin, path) {
  return { delete: docName(admin.projectId, path) };
}

async function firestoreList(admin, collection, step) {
  const url = `${documentsBase(admin.projectId)}/${collection}?pageSize=200`;
  const data = await firestoreRequest(admin, url, { method: 'GET' }, step || ('list ' + collection));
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

// 25/12/2026: không còn organizations/memberships — phạm vi chỉ còn vai trò
// (map từ profile app chính) + lớp (myClassIds). orgIds/orgs/memberships
// luôn rỗng để các action cũ không còn đường nào lấy phạm vi đơn vị.
async function myScope(admin, uid, profile) {
  const mainRole = mapMainRole(profile && profile.role);
  const roles = new Set();
  if (mainRole) roles.add(mainRole);
  // 25/12/2026 (Đợt 4): trường của người gọi — nguồn tự điền cho client
  // (giáo viên: "Đơn vị công tác"; học sinh: trường đã ghi).
  return { orgs: [], memberships: [], orgIds: [], roles, school: (profile && (profile.workUnit || profile.school)) || '' };
}

// 25/12/2026: requireScope/requireOrgInScope đã gỡ — không còn phạm vi
// đơn vị để kiểm tra. requireOrgInScope giữ lại dạng stub (vẫn export cho
// test) và luôn báo 410: mọi lời gọi cũ đều là gọi vào phân hệ đã gỡ.
function requireOrgInScope(scope, orgId) {
  throw new ApiError(410, 'Phân hệ Đơn vị đã được gỡ (25/12/2026).', 'users-units/org-removed');
}

// ---------- Bắt buộc trường/lớp (Đợt 5, 23:42 ngày 25/12/2026) ----------
// Trường + lớp BẮT BUỘC với giáo viên và học sinh, kể cả tài khoản hiện tại
// (42 lớp + 509 tài khoản chưa có trường/lớp vẫn dùng bình thường trước đây).
// - Giáo viên: trường = workUnit (quản trị ghi trước); lớp = lớp mình dạy
//   (tối thiểu 1 lớp, chọn từ lớp trong trường mình hoặc tạo mới).
// - Học sinh: trường cố định theo giáo viên tạo/lớp; lớp bắt buộc (chọn lớp
//   trong trường; học sinh KHÔNG tự tạo lớp — giáo viên/quản trị tạo trước).
// - Quản trị hệ thống được MIỄN (không phải giáo viên/học sinh).
// - Phụ huynh không có trường/lớp nên cũng được miễn ở màn hình chặn.
// profile: {role (đã map), workUnit, school, classes}; classIds: mảng id lớp
// đã gắn (học sinh: classes/enrollments; giáo viên: lớp phụ trách).
// Trả {needsCompletion, missing: ['school'|'class']}.
function profileCompleteness(profile, classIds) {
  const role = (profile && profile.role) || '';
  if (UU_ADMIN_ROLE_SET.has(role) || role === 'parent') return { needsCompletion: false, missing: [] };
  if (role !== 'student' && role !== 'teacher' && role !== 'homeroom' && role !== 'dept_head' && role !== 'assistant') {
    return { needsCompletion: false, missing: [] };
  }
  const missing = [];
  const school = cleanText((profile && (profile.workUnit || profile.school)) || '', 120);
  if (!school) missing.push('school');
  const ids = Array.isArray(classIds) ? classIds.filter(Boolean) : [];
  if (!ids.length) missing.push('class');
  return { needsCompletion: missing.length > 0, missing };
}

// Kiểm tra kế hoạch xóa hàng loạt (thuần — dùng ở handler và test).
// targets: [{id, role (vai trò app chính), ...}]; actorRole: vai trò đã map
// của người gọi; actorUid: uid người gọi.
// - Tài khoản Quản trị hệ thống (role app chính 'admin') KHÔNG BAO GIỜ xóa
//   được hàng loạt — chặn cứng, kể cả khi người gọi là quản trị khác.
// - Không xóa được chính mình.
// - Giáo viên chỉ xóa được học sinh (phạm vi lớp/trường kiểm tra tiếp ở
//   handler theo từng dòng).
// Trả {deletable: [...targets], blocked: [{uid, reason}]}.
function validateBulkDelete(targets, actorRole, actorUid) {
  const deletable = [];
  const blocked = [];
  (Array.isArray(targets) ? targets : []).forEach((t) => {
    const uid = (t && (t.id || t.uid)) || '';
    const role = (t && t.role) || '';
    if (!uid) { blocked.push({ uid: '', reason: 'Thiếu mã tài khoản.' }); return; }
    if (role === 'admin' || role === 'sysadmin') { blocked.push({ uid, reason: 'Không bao giờ xóa được tài khoản Quản trị hệ thống.' }); return; }
    if (uid === actorUid) { blocked.push({ uid, reason: 'Không xóa được chính mình.' }); return; }
    if ((actorRole === 'teacher' || actorRole === 'homeroom') && role !== 'student') { blocked.push({ uid, reason: 'Giáo viên chỉ xóa được tài khoản học sinh.' }); return; }
    deletable.push(t);
  });
  return { deletable, blocked };
}

// Ghi xóa mềm cho 1 tài khoản (thuần — dùng ở handler và test).
// - users/{uid} → status 'deleted' (mềm).
// - Xóa alias usernames/{username} CHỈ khi tên đăng nhập đã làm sạch còn
//   khác rỗng: cleanUsername trả '' với username chứa khoảng trắng/'/' và
//   deleteWrite('usernames/') gây batchWrite 400 → 502 cả đợt (26/12/2026).
// - Gỡ uid khỏi studentIds/teacherIds của mọi lớp; hủy enrollments đang
//   active của học sinh đó.
function bulkDeleteTargetWrites(admin, t, classes, enrollments) {
  const writes = [updateWrite(admin, `users/${t.uid}`, { status: 'deleted' }, { updateMask: { fieldPaths: ['status'] } })];
  const cleanU = cleanUsername(t.username);
  if (cleanU) writes.push(deleteWrite(admin, `usernames/${cleanU}`));
  (classes || []).forEach((c) => {
    const sIds = (c.studentIds || []).filter((x) => x !== t.uid);
    const tIds = (c.teacherIds || []).filter((x) => x !== t.uid);
    // 26/12/2026 (sửa "không xóa được tài khoản"): gỡ luôn ownerId/
    // homeroomUid trỏ tới tài khoản bị xóa — trước đây lớp còn trỏ tới
    // tài khoản đã xóa (hiện tên GV đã xóa ở chi tiết lớp, và lần xóa
    // sau của cùng người lại không bị chặn sole-teacher).
    const clearOwner = c.ownerId === t.uid;
    const clearHomeroom = c.homeroomUid === t.uid;
    if (sIds.length !== (c.studentIds || []).length || tIds.length !== (c.teacherIds || []).length || clearOwner || clearHomeroom) {
      const classFields = { studentIds: sIds, teacherIds: tIds };
      const classPaths = ['studentIds', 'teacherIds'];
      if (clearOwner) { classFields.ownerId = ''; classPaths.push('ownerId'); }
      if (clearHomeroom) { classFields.homeroomUid = ''; classPaths.push('homeroomUid'); }
      writes.push(updateWrite(admin, `classes/${c.id}`, classFields, { updateMask: { fieldPaths: classPaths } }));
    }
  });
  (enrollments || []).filter((e) => e.studentUid === t.uid && e.status === 'active').forEach((e) => {
    writes.push(updateWrite(admin, `enrollments/${e.id}`, { status: 'deleted' }, { updateMask: { fieldPaths: ['status'] } }));
  });
  return writes;
}

// Xóa mềm từng tài khoản trong targets (commit qua commitFn để test được;
// handler truyền firestoreCommit thật). Một tài khoản lỗi commit thì vào
// skipped kèm lý do, các tài khoản khác vẫn xóa tiếp — không sập cả đợt.
// Chỉ lỗi ở bước đọc chung trước vòng lặp mới throw ra ngoài (handler lo).
// Trả {deleted: [{uid, username, name, role}], skipped: [{uid, reason}]}.
async function runBulkDelete(opts) {
  const admin = opts.admin;
  const targets = opts.targets || [];
  const classes = opts.classes || [];
  const enrollments = opts.enrollments || [];
  const isManager = !!opts.isManager;
  const mine = opts.mine || [];
  const mySchool = opts.mySchool || '';
  const actorUid = opts.actorUid || '';
  const commit = opts.commitFn || firestoreCommit;
  const deleted = [];
  const skipped = [];
  for (const t of targets) {
    if (t.missing) { skipped.push({ uid: t.uid, reason: 'Không tìm thấy tài khoản.' }); continue; }
    // 26/12/2026: lỗi đọc 1 tài khoản (do handler đẩy vào readError)
    // không sập cả đợt — bỏ qua kèm lý do, các tài khoản khác vẫn xóa.
    if (t.readError) { skipped.push({ uid: t.uid, reason: 'Lỗi khi đọc tài khoản: ' + t.readError }); continue; }
    if (t.uid === actorUid) { skipped.push({ uid: t.uid, reason: 'Không xóa được chính mình.' }); continue; }
    if (!isManager) {
      if (t.role !== 'student') { skipped.push({ uid: t.uid, reason: 'Giáo viên chỉ xóa được tài khoản học sinh.' }); continue; }
      const inMyClass = (Array.isArray(t.classes) ? t.classes : []).some((c) => mine.includes(c))
        || enrollments.some((e) => e.studentUid === t.uid && e.status === 'active' && mine.includes(e.classId));
      if (!inMyClass) { skipped.push({ uid: t.uid, reason: 'Học sinh không thuộc lớp bạn phụ trách.' }); continue; }
      const tSchool = cleanText(t.school || '', 120);
      if (tSchool && mySchool && normSchool(tSchool) !== normSchool(mySchool)) { skipped.push({ uid: t.uid, reason: 'Học sinh thuộc trường khác (' + tSchool + ').' }); continue; }
    }
    if (t.role === 'teacher' || t.role === 'homeroom' || t.role === 'dept_head') {
      // 26/12/2026: chặn cả trường hợp GV chỉ còn là ownerId/homeroomUid
      // mà KHÔNG nằm trong teacherIds (lớp GV tự tạo trước đợt sửa
      // cleanClass) — trước đây chỉ xét teacherIds nên xóa xong lớp mất
      // luôn người phụ trách mà không báo gì. Lớp còn giáo viên khác
      // (trong teacherIds) hoặc còn chủ lớp khác thì vẫn xóa được.
      const sole = classes.find((c) => {
        const inTeachers = (c.teacherIds || []).includes(t.uid);
        const isOwner = c.ownerId === t.uid;
        const isHomeroom = c.homeroomUid === t.uid;
        if (!inTeachers && !isOwner && !isHomeroom) return false;
        if ((c.teacherIds || []).filter((x) => x !== t.uid).length >= 1) return false;
        return !(c.ownerId && c.ownerId !== t.uid);
      });
      if (sole) { skipped.push({ uid: t.uid, reason: 'Là giáo viên duy nhất của lớp ' + (sole.name || sole.id) + ' — hãy gán giáo viên khác trước.' }); continue; }
    }
    const writes = bulkDeleteTargetWrites(admin, t, classes, enrollments);
    try {
      await commit(admin, writes, 'commit xóa tài khoản ' + t.uid);
      deleted.push({ uid: t.uid, username: t.username || '', name: t.name || '', role: t.role || '' });
    } catch (e) {
      skipped.push({ uid: t.uid, reason: 'Lỗi khi xóa: ' + ((e && e.message) || e) });
    }
  }
  return { deleted, skipped };
}

// Xây writes xóa 1 lớp (thuần — dùng ở handler và test). Trả {writes, summary}.
//  - Xóa doc classes/{id}.
//  - Xóa enrollments + teachingAssignments trỏ tới lớp đó (không còn lớp
//    thì không còn tư cách thành viên/phân công).
//  - Gỡ classId khỏi mảng classes của các user còn trỏ tới nó (KHÔNG xóa
//    tài khoản nào — chỉ gỡ liên kết lớp).
//  - Gỡ classId khỏi mảng classIds của examAssignments (nếu còn — dữ liệu
//    thi đã xóa 25/12 nên thường rỗng).
// Chỉ chạm đúng các mảng tham chiếu; không đụng trường nào khác của user/lớp.
function deleteClassTargetWrites(admin, cls, enrollments, teachingAssignments, examAssignments, users) {
  const id = cls && cls.id;
  const writes = [deleteWrite(admin, `classes/${id}`)];
  const summary = { enrollments: 0, assignments: 0, examAssignments: 0, users: 0 };
  (enrollments || []).filter((e) => e && e.id && e.classId === id).forEach((e) => {
    writes.push(deleteWrite(admin, `enrollments/${e.id}`));
    summary.enrollments++;
  });
  (teachingAssignments || []).filter((a) => a && a.id && a.classId === id).forEach((a) => {
    writes.push(deleteWrite(admin, `teachingAssignments/${a.id}`));
    summary.assignments++;
  });
  (examAssignments || []).forEach((a) => {
    if (!a || !a.id || !Array.isArray(a.classIds) || a.classIds.indexOf(id) < 0) return;
    const next = a.classIds.filter((cid) => cid !== id);
    writes.push(updateWrite(admin, `examAssignments/${a.id}`, { classIds: next }, { updateMask: { fieldPaths: ['classIds'] } }));
    summary.examAssignments++;
  });
  (users || []).forEach((u) => {
    if (!u || !u.id || !Array.isArray(u.classes) || u.classes.indexOf(id) < 0) return;
    const next = u.classes.filter((cid) => cid !== id);
    writes.push(updateWrite(admin, `users/${u.id}`, { classes: next }, { updateMask: { fieldPaths: ['classes'] } }));
    summary.users++;
  });
  return { writes, summary };
}

// Xóa từng lớp trong classIds (commit qua commitFn để test được; handler
// truyền firestoreCommit thật; getFn tùy chọn để test chèn dữ liệu giả —
// mặc định đọc Firestore thật qua firestoreGet). Một lớp lỗi đọc/ghi thì
// vào skipped kèm lý do, các lớp khác vẫn xóa tiếp — không sập cả đợt.
// Trả {deleted: [{id, name, school, summary}], skipped: [{id, reason}],
// backup: [full class docs đã xóa]}.
async function runDeleteClasses(opts) {
  const admin = opts.admin;
  const classIds = opts.classIds || [];
  const enrollments = opts.enrollments || [];
  const teachingAssignments = opts.teachingAssignments || [];
  const examAssignments = opts.examAssignments || [];
  const users = opts.users || [];
  const getFn = opts.getFn || firestoreGet;
  const commit = opts.commitFn || firestoreCommit;
  const deleted = [];
  const skipped = [];
  const backup = [];
  for (const id of classIds) {
    let cls = null;
    try {
      cls = await getFn(admin, `classes/${id}`);
    } catch (e) {
      skipped.push({ id, reason: 'Lỗi khi đọc lớp: ' + ((e && e.message) || e) });
      continue;
    }
    if (!cls) { skipped.push({ id, reason: 'Không tìm thấy lớp.' }); continue; }
    const full = Object.assign({}, cls, { id: cls.id || id });
    const built = deleteClassTargetWrites(admin, full, enrollments, teachingAssignments, examAssignments, users);
    try {
      await commit(admin, built.writes, 'commit xóa lớp ' + id);
      deleted.push({ id, name: full.name || '', school: full.school || '', summary: built.summary });
      backup.push(full);
    } catch (e) {
      skipped.push({ id, reason: 'Lỗi khi xóa: ' + ((e && e.message) || e) });
    }
  }
  return { deleted, skipped, backup };
}

// Kiểm tra patch sửa hàng loạt (thuần — dùng ở handler và test).
// Chỉ cho sửa 2 trường: school (trường học) và classId (chuyển lớp).
// Giáo viên KHÔNG được sửa trường (trường cố định theo workUnit của mình),
// chỉ được chuyển học sinh sang lớp khác trong trường mình.
// Trả {ok: true} hoặc {ok: false, error}.
function validateBulkUpdatePatch(patch, actorRole) {
  if (!isObject(patch)) return { ok: false, error: 'Thiếu dữ liệu sửa.' };
  const keys = Object.keys(patch);
  if (!keys.length) return { ok: false, error: 'Chưa chọn trường nào để sửa.' };
  if (keys.some((k) => k !== 'school' && k !== 'classId')) return { ok: false, error: 'Chỉ sửa được trường học và lớp.' };
  if (patch.school !== undefined && !cleanText(patch.school, 120)) return { ok: false, error: 'Trường học không được để trống.' };
  if (patch.classId !== undefined && !cleanId(patch.classId, 80)) return { ok: false, error: 'Lớp không hợp lệ.' };
  if ((actorRole === 'teacher' || actorRole === 'homeroom') && patch.school !== undefined) {
    return { ok: false, error: 'Giáo viên không sửa được trường — trường cố định theo Đơn vị công tác của bạn.' };
  }
  return { ok: true };
}

// Xây writes sửa hàng loạt cho 1 tài khoản (thuần — dùng ở handler và
// test). Trả {writes, after, before} hoặc {skipReason, before, after} khi
// tài khoản này không sửa được (vd chuyển lớp cho tài khoản không phải
// học sinh — writes đã chuẩn bị trước đó bị bỏ, không ghi một phần).
// Tách từ vòng lặp trong handler ngày 26/12/2026 để sửa hàng loạt có
// try/catch từng tài khoản như bulkDeleteAccounts (xem runBulkUpdate).
function bulkUpdateTargetWrites(admin, t, patch, classes, enrollments, actorUid) {
  const uid = t.uid;
  const before = { school: t.school || t.workUnit || '', classes: Array.isArray(t.classes) ? t.classes.slice() : [] };
  const writes = [];
  const after = {};
  if (patch.school !== undefined) {
    const ns = cleanText(patch.school, 120);
    if (t.role === 'student') {
      writes.push(updateWrite(admin, `users/${uid}`, { school: ns }, { updateMask: { fieldPaths: ['school'] } }));
    } else {
      writes.push(updateWrite(admin, `users/${uid}`, { workUnit: ns }, { updateMask: { fieldPaths: ['workUnit'] } }));
    }
    after.school = ns;
  }
  if (patch.classId) {
    if (t.role !== 'student') return { skipReason: 'Chỉ chuyển lớp được cho học sinh.', before, after };
    writes.push(updateWrite(admin, `users/${uid}`, { classes: [patch.classId] }, { updateMask: { fieldPaths: ['classes'] } }));
    after.classes = [patch.classId];
    enrollments.filter((e) => e.studentUid === uid && e.status === 'active').forEach((e) => {
      if (e.classId !== patch.classId) writes.push(updateWrite(admin, `enrollments/${e.id}`, { status: 'deleted' }, { updateMask: { fieldPaths: ['status'] } }));
    });
    const hasEnr = enrollments.some((e) => e.studentUid === uid && e.classId === patch.classId && e.status === 'active');
    if (!hasEnr) {
      const enrId = 'enr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      writes.push(updateWrite(admin, `enrollments/${enrId}`, { id: enrId, classId: patch.classId, studentUid: uid, status: 'active', joinedAt: Date.now(), by: actorUid }));
    }
    classes.forEach((c) => {
      const sIds = (c.studentIds || []).filter((x) => x !== uid);
      if (c.id === patch.classId && !sIds.includes(uid)) sIds.push(uid);
      if (sIds.length !== (c.studentIds || []).length || (c.id === patch.classId && !(c.studentIds || []).includes(uid))) {
        writes.push(updateWrite(admin, `classes/${c.id}`, { studentIds: sIds }, { updateMask: { fieldPaths: ['studentIds'] } }));
      }
    });
  }
  return { writes, after, before };
}

// Sửa hàng loạt từng tài khoản (commit qua commitFn để test được; handler
// truyền firestoreCommit thật; auditFn tùy chọn, lỗi audit không chặn).
// Một tài khoản lỗi đọc/chuẩn bị/ghi thì vào skipped kèm lý do + tên bước,
// các tài khoản khác vẫn sửa tiếp — không sập cả đợt như bulkDeleteAccounts
// đã sửa ngày 26/12/2026 (trước đây await firestoreCommit trần trong vòng
// lặp nên 1 tài khoản lỗi là cả đợt 502). Trả {updated, skipped}.
async function runBulkUpdate(opts) {
  const admin = opts.admin;
  const targets = opts.targets || [];
  const classes = opts.classes || [];
  const enrollments = opts.enrollments || [];
  const patch = opts.patch || {};
  const isManager = !!opts.isManager;
  const mine = opts.mine || [];
  const mySchool = opts.mySchool || '';
  const actorUid = opts.actorUid || '';
  const commit = opts.commitFn || firestoreCommit;
  const auditFn = opts.auditFn || null;
  const updated = [];
  const skipped = [];
  for (const t of targets) {
    if (t.missing) { skipped.push({ uid: t.uid, reason: 'Không tìm thấy tài khoản.' }); continue; }
    if (t.readError) { skipped.push({ uid: t.uid, reason: 'Lỗi khi đọc tài khoản: ' + t.readError }); continue; }
    if (t.role === 'admin' || t.role === 'sysadmin') { skipped.push({ uid: t.uid, reason: 'Không sửa hàng loạt tài khoản Quản trị hệ thống.' }); continue; }
    if (!isManager) {
      if (t.role !== 'student') { skipped.push({ uid: t.uid, reason: 'Giáo viên chỉ sửa được tài khoản học sinh.' }); continue; }
      const inMyClass = (Array.isArray(t.classes) ? t.classes : []).some((c) => mine.includes(c))
        || enrollments.some((e) => e.studentUid === t.uid && e.status === 'active' && mine.includes(e.classId));
      if (!inMyClass) { skipped.push({ uid: t.uid, reason: 'Học sinh không thuộc lớp bạn phụ trách.' }); continue; }
    }
    let built;
    try {
      built = bulkUpdateTargetWrites(admin, t, patch, classes, enrollments, actorUid);
    } catch (e) {
      skipped.push({ uid: t.uid, reason: 'Lỗi khi chuẩn bị thay đổi: ' + ((e && e.message) || e) });
      continue;
    }
    if (built.skipReason) { skipped.push({ uid: t.uid, reason: built.skipReason }); continue; }
    try {
      await commit(admin, built.writes, 'commit sửa tài khoản ' + t.uid);
    } catch (e) {
      skipped.push({ uid: t.uid, reason: 'Lỗi khi sửa: ' + ((e && e.message) || e) });
      continue;
    }
    updated.push({ uid: t.uid, username: t.username || '', name: t.name || '', role: t.role || '' });
    if (auditFn) { try { await auditFn(t, built.before, built.after); } catch (e) { /* audit lỗi không chặn */ } }
  }
  return { updated, skipped };
}

// Kiểm tra patch sửa 1 tài khoản (thuần — dùng ở action updateAccount và
// test). Trả {ok: true} hoặc {ok: false, error}.
function validateUpdateAccountPatch(patch, actorRole, targetRole) {
  if (!isObject(patch)) return { ok: false, error: 'Thiếu dữ liệu sửa.' };
  const keys = Object.keys(patch);
  if (!keys.length) return { ok: false, error: 'Chưa chọn trường nào để sửa.' };
  const allowed = ['name', 'dob', 'gender', 'studentCode', 'email', 'phone', 'parentContact', 'school', 'workUnit', 'classes', 'status', 'role'];
  const bad = keys.filter((k) => allowed.indexOf(k) < 0);
  if (bad.length) return { ok: false, error: 'Có trường không sửa được: ' + bad.join(', ') + '.' };
  const isManager = UU_ADMIN_ROLE_SET.has(mapMainRole(actorRole));
  if (!isManager) {
    if (keys.indexOf('role') >= 0 || keys.indexOf('status') >= 0) return { ok: false, error: 'Giáo viên không đổi được vai trò hay trạng thái tài khoản.' };
    if (keys.indexOf('school') >= 0) return { ok: false, error: 'Giáo viên không sửa được trường — trường cố định theo Đơn vị công tác của bạn.' };
  }
  if (targetRole === 'student' && keys.indexOf('workUnit') >= 0) return { ok: false, error: 'Học sinh không có Đơn vị công tác.' };
  // 26/12/2026 (thêm Giới tính HS): chỉ học sinh mới có giới tính; giá trị
  // phải chuẩn hóa được về male/female, không ghi đè thành giá trị sai.
  if (targetRole !== 'student' && keys.indexOf('gender') >= 0) return { ok: false, error: 'Chỉ học sinh mới có giới tính.' };
  if (patch.gender !== undefined && cleanGender(patch.gender) === null) return { ok: false, error: 'Giới tính không hợp lệ (chỉ Nam hoặc Nữ).' };
  if (targetRole !== 'student' && keys.indexOf('classes') >= 0) return { ok: false, error: 'Chỉ học sinh mới có lớp.' };
  if (patch.name !== undefined && !cleanText(patch.name, 120)) return { ok: false, error: 'Họ tên không được để trống.' };
  if (patch.email !== undefined && patch.email !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(patch.email))) return { ok: false, error: 'Email chưa đúng định dạng.' };
  if (patch.status !== undefined && ['approved', 'pending', 'deleted'].indexOf(patch.status) < 0) return { ok: false, error: 'Trạng thái không hợp lệ.' };
  if (patch.role !== undefined && ['teacher', 'homeroom', 'dept_head', 'assistant', 'student', 'parent'].indexOf(patch.role) < 0) return { ok: false, error: 'Vai trò không hợp lệ.' };
  if (patch.classes !== undefined) {
    if (!Array.isArray(patch.classes) || !patch.classes.length) return { ok: false, error: 'Học sinh cần có ít nhất 1 lớp.' };
    if (patch.classes.some((c) => !cleanId(c, 80))) return { ok: false, error: 'Lớp không hợp lệ.' };
  }
  return { ok: true };
}

async function requireApprovedUser(admin, uid) {
  const profile = await firestoreGet(admin, `users/${uid}`);
  if (!profile || profile.status !== 'approved') throw new ApiError(403, 'Tài khoản chưa được duyệt.', 'users-units/not-approved');
  const role = mapMainRole(profile.role);
  if (!UU_STAFF_ROLES.has(role)) throw new ApiError(403, 'Vai trò của bạn không dùng được phân hệ này.', 'users-units/forbidden');
  return Object.assign({}, profile, { role });
}

// 25/12/2026 (Đợt 5): cổng riêng cho 2 action hoàn thiện hồ sơ — học sinh
// được qua (cần đọc danh sách trường/lớp để chọn và tự ghi trường/lớp của
// mình); các action khác vẫn dùng requireApprovedUser (chặn học sinh).
// Rules Firestore chặn học sinh tự ghi school/classes trực tiếp nên 2
// action này là đường duy nhất để học sinh hoàn thiện hồ sơ.
async function requireApprovedAnyUser(admin, uid) {
  const profile = await firestoreGet(admin, `users/${uid}`);
  if (!profile || profile.status !== 'approved') throw new ApiError(403, 'Tài khoản chưa được duyệt.', 'users-units/not-approved');
  const role = mapMainRole(profile.role);
  if (!UU_STAFF_ROLES.has(role) && role !== 'student') throw new ApiError(403, 'Vai trò của bạn không dùng được phân hệ này.', 'users-units/forbidden');
  return Object.assign({}, profile, { role });
}

async function myClassIds(admin, uid, scope) {
  const classes = await firestoreList(admin, 'classes');
  const assignments = await firestoreList(admin, 'teachingAssignments');
  const mine = new Set();
  classes.forEach((c) => {
    if (scope.roles.has('sysadmin') || scope.roles.has('so_admin') || scope.roles.has('mid_admin')) {
      mine.add(c.id); // quản trị thấy mọi lớp (không còn chia theo đơn vị)
    } else if (c.homeroomUid === uid || c.ownerId === uid) mine.add(c.id);
  });
  assignments.forEach((a) => {
    if (a.teacherUid === uid && a.status === 'active') mine.add(a.classId);
  });
  return { classes, assignments, myClassIds: Array.from(mine) };
}

// ---------- Trạng thái học sinh (25/12/2026) ----------
// Server action 'studentStatus' tổng hợp trạng thái đăng nhập + làm bài của
// học sinh trong phạm vi lớp của người gọi (giáo viên: lớp mình phụ trách
// qua myClassIds; quản trị: mọi lớp). Client đọc trực tiếp loginActivity
// chỉ tin được cho admin/chính học sinh — giáo viên bị Rules chặn theo
// unitId cũ (đơn vị đã gỡ 25/12/2026, học sinh/lớp mới có unitId='') nên
// bắt buộc đi qua action này. Cache server 60 giây theo
// (uid, classId, tab, summaryOnly, studentUid). Không onSnapshot; không
// ghi audit cho lượt đọc (đọc trạng thái là thao tác xem thường xuyên).
const STUDENT_STATUS_CACHE_TTL_MS = 60 * 1000;
const studentStatusCache = new Map();

// Ngày YYYY-MM-DD theo giờ Việt Nam (Asia/Ho_Chi_Minh) từ ms epoch.
// Mọi phép tính ngày của tính năng này dùng giờ VN, khớp cách ghi
// recordLoginActivity (client) — học sinh vào lúc 23:30 giờ VN không được
// tính sang ngày hôm sau.
function vnDayId(ms) {
  const d = new Date(Number(ms) || 0);
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  } catch (_) {
    return d.toISOString().slice(0, 10);
  }
}

// Đổi giá trị thời gian Firestore (REST) sang ms epoch: số ms, chuỗi ISO
// (timestampValue), hoặc {seconds}. Trả 0 khi không đọc được.
function firestoreMs(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v) { const n = Date.parse(v); return Number.isFinite(n) ? n : 0; }
  if (v && typeof v === 'object' && Number.isFinite(Number(v.seconds))) return Number(v.seconds) * 1000;
  return 0;
}

// Tính in7/in30/daysAgo + trạng thái đăng nhập từ tài liệu loginActivity
// THẬT (schema mục 1.1 thiết kế: 1 tài liệu/uid, 5 field duy nhất uid /
// unitId / lastLoginAt / lastLoginDay / days, tối đa 30 ngày).
// Thang mới (Chloe chốt 22:52 ngày 25/12/2026 — "thêm nhãn Đã vào hôm nay"
// + "thêm nhiều trạng thái"; Chloe đổi ngưỡng 23:09 ngày 25/12/2026):
// trạng thái đăng nhập là THANG THỜI GIAN tính từ lastLoginDay (giờ VN):
// 'Đã vào hôm nay' (daysAgo 0), 'Đã vào hôm qua' (1), 'Đã vào trong 7
// ngày' (2–7), 'Lâu chưa vào' (daysAgo > 7 — về lại ngưỡng cũ > 7 ngày
// theo quyết định 23:09; band '8–14 ngày chưa vào' đã gỡ bỏ vì 8–14 ngày
// chính là lâu chưa vào). Không có tài liệu =
// 'Chưa có dữ liệu' (tách riêng, KHÔNG gộp vào 'Lâu chưa vào').
// 'Thường xuyên' (in7>=4) KHÔNG còn là 1 trạng thái trong thang này mà là
// huy hiệu riêng: field `frequent` (boolean) trả kèm mỗi dòng.
// loginDoc: {days:[], lastLoginDay:'', lastLoginAtMs:number, lastLoginAt:string} | null.
// nowMs: Date.now() (truyền vào để test được).
function calcLoginStatus(loginDoc, nowMs) {
  const now = Number(nowMs) || Date.now();
  const todayId = vnDayId(now);
  const days = Array.isArray(loginDoc && loginDoc.days) ? loginDoc.days.filter(Boolean) : [];
  const last = String((loginDoc && loginDoc.lastLoginDay) || '');
  const lastAtMs = Number((loginDoc && loginDoc.lastLoginAtMs) || 0) || firestoreMs(loginDoc && loginDoc.lastLoginAt);
  if (!last) return { lastLoginDay: '', lastLoginAtMs: 0, in7: 0, in30: 0, daysAgo: null, loginStatus: 'Chưa có dữ liệu', frequent: false, days: [] };
  const daySet = new Set(days);
  let in7 = 0, in30 = 0;
  for (let i = 0; i < 30; i++) {
    if (daySet.has(vnDayId(now - i * 86400000))) { in30++; if (i < 7) in7++; }
  }
  const toMs = (s) => { const p = String(s).split('-').map(Number); return Date.UTC(p[0], (p[1] || 1) - 1, p[2] || 1); };
  const daysAgo = Math.round((toMs(todayId) - toMs(last)) / 86400000);
  const loginStatus = daysAgo === 0 ? 'Đã vào hôm nay'
    : daysAgo === 1 ? 'Đã vào hôm qua'
    : daysAgo <= 7 ? 'Đã vào trong 7 ngày'
    : 'Lâu chưa vào';
  const frequent = in7 >= 4;
  return { lastLoginDay: last, lastLoginAtMs: lastAtMs, in7, in30, daysAgo, loginStatus, frequent, days: days.slice(-30) };
}

// Tính trạng thái làm bài của 1 học sinh từ examAssignments + attempts
// THẬT (model v2). Chỉ đếm assignment đã tới giờ mở (openAt <= now) và
// status live/ended (không đếm scheduled chưa mở, không đếm cancelled).
// attempt 'submitted' = đã nộp; 'doing' = đang làm dở (hiện riêng, không
// tính vào đã nộp); officialScore != null = chấm xong, còn lại là 'Chờ chấm'.
// Thang mới (Chloe chốt 22:52 ngày 25/12/2026 — "thêm nhiều trạng thái"),
// thứ tự ưu tiên khi 1 học sinh rơi vào nhiều trạng thái cùng lúc:
//   Quá hạn chưa làm (có bài quá hạn) > Đang làm dở (có bài đang làm dở,
//   chưa quá hạn) > Còn thiếu bài (có bài chưa làm, không bài nào đang dở)
//   > Đã nộp, chờ chấm (nộp đủ nhưng còn bài chưa chấm xong)
//   > Hoàn thành đầy đủ (nộp đủ và chấm xong tất cả; điểm chỉ hiện khi đã
//   chấm) > Chưa có bài được giao (không có assignment nào).
// assignments: [{assignmentId, examTitle, subject, openAt(ms), closeAt(ms), status}]
// attempts: [{assignmentId, status, officialScore, submittedAt(ms)}]
function calcAssignmentStatus(assignments, attempts, nowMs) {
  const now = Number(nowMs) || Date.now();
  const list = (assignments || []).filter((a) => a
    && (a.status === 'live' || a.status === 'ended')
    && firestoreMs(a.openAt) <= now);
  const byId = {};
  (attempts || []).forEach((t) => { if (t && t.assignmentId) byId[t.assignmentId] = t; });
  let submitted = 0, doing = 0, graded = 0, overdue = 0;
  const missing = [];
  list.forEach((a) => {
    const t = byId[a.assignmentId];
    if (t && t.status === 'submitted') {
      submitted++;
      if (t.officialScore != null && t.officialScore !== '') graded++;
    } else {
      if (t && t.status === 'doing') doing++;
      const closeMs = firestoreMs(a.closeAt);
      const isOverdue = !!closeMs && closeMs < now;
      if (isOverdue) overdue++;
      missing.push({ assignmentId: a.assignmentId, examTitle: a.examTitle || '', subject: a.subject || '', closeAt: closeMs, overdue: isOverdue });
    }
  });
  missing.sort((x, y) => (y.overdue - x.overdue) || ((x.closeAt || 0) - (y.closeAt || 0)));
  const waiting = submitted - graded;
  let assignmentStatus = 'Chưa có bài được giao';
  if (list.length) {
    if (overdue > 0) assignmentStatus = 'Quá hạn chưa làm';
    else if (doing > 0) assignmentStatus = 'Đang làm dở';
    else if (submitted < list.length) assignmentStatus = 'Còn thiếu bài';
    else if (waiting > 0) assignmentStatus = 'Đã nộp, chờ chấm';
    else assignmentStatus = 'Hoàn thành đầy đủ';
  }
  return { assignedCount: list.length, submittedCount: submitted, doingCount: doing, gradedCount: graded, waitingCount: waiting, overdueCount: overdue, assignmentStatus, missingAssignments: missing };
}

// Một dòng trạng thái học sinh (thuần, test được). Chỉ trả field hiển thị;
// KHÔNG trả toàn bộ days (30 ngày × 60 học sinh là thừa) trừ khi
// detail=true (trang chi tiết 1 học sinh cần danh sách ngày đã vào).
// completionRate = null khi chưa có bài được giao (UI hiện '—', không hiện 0%).
function buildStudentStatusRow(student, loginDoc, assignments, attempts, nowMs, detail) {
  const s = student || {};
  const login = calcLoginStatus(loginDoc, nowMs);
  const asg = calcAssignmentStatus(assignments, attempts, nowMs);
  const row = {
    uid: s.uid || s.id || '',
    name: s.name || '',
    username: s.username || '',
    studentCode: s.studentCode || '',
    school: s.school || '',
    lastLoginDay: login.lastLoginDay,
    lastLoginAtMs: login.lastLoginAtMs,
    in7: login.in7, in30: login.in30, daysAgo: login.daysAgo,
    loginStatus: login.loginStatus,
    frequent: login.frequent,
    assignedCount: asg.assignedCount,
    submittedCount: asg.submittedCount,
    doingCount: asg.doingCount,
    gradedCount: asg.gradedCount,
    waitingCount: asg.waitingCount,
    overdueCount: asg.overdueCount,
    assignmentStatus: asg.assignmentStatus,
    missingAssignments: asg.missingAssignments,
    completionRate: asg.assignedCount ? Math.round(asg.submittedCount / asg.assignedCount * 100) : null,
  };
  if (detail) {
    row.days = login.days.slice(-30);
    row.assignments = (assignments || [])
      .filter((a) => a && (a.status === 'live' || a.status === 'ended') && firestoreMs(a.openAt) <= (Number(nowMs) || Date.now()))
      .map((a) => {
        const t = (attempts || []).find((x) => x && x.assignmentId === a.assignmentId) || null;
        return {
          assignmentId: a.assignmentId, examTitle: a.examTitle || '', subject: a.subject || '',
          openAt: firestoreMs(a.openAt), closeAt: firestoreMs(a.closeAt), status: a.status,
          attemptStatus: t ? t.status : 'not_started',
          officialScore: t && t.officialScore != null && t.officialScore !== '' ? Number(t.officialScore) : null,
          submittedAt: t ? firestoreMs(t.submittedAt) : 0,
        };
      });
  }
  return row;
}

// Tóm tắt 1 danh sách dòng trạng thái (thuần, test được). Không dùng số
// cứng: mọi số đếm từ rows thật; khi chưa có assignment thì các số làm bài
// là 0 và assignmentsAvailable=false (UI hiện '—', không hiện 0%).
// Thang đăng nhập (Chloe chốt 22:52, đổi ngưỡng 23:09 ngày 25/12/2026):
// today = đã vào hôm nay; yesterday = đã vào hôm qua; in7 = có vào trong
// 7 ngày qua; stale = lần gần nhất quá 7 ngày (band 8–14 đã gỡ 23:09);
// noData = chưa có dữ liệu;
// regular = số học sinh mang huy hiệu 'Thường xuyên' (in7>=4, field
// frequent — hàng cũ không có frequent thì suy ra từ loginStatus cũ);
// rare = có dữ liệu, vào trong 7 ngày qua nhưng in7 < 4 (vào thưa).
// Làm bài: doing = 'Đang làm dở', waiting = 'Đã nộp, chờ chấm'.
function summarizeStudentStatus(rows, nowMs) {
  const list = rows || [];
  const todayId = vnDayId(Number(nowMs) || Date.now());
  const s = { total: list.length, today: 0, yesterday: 0, in7: 0, regular: 0, rare: 0, stale: 0, noData: 0, assigned: 0, completedFull: 0, missing: 0, overdue: 0, doing: 0, waiting: 0, noAssignment: 0 };
  list.forEach((r) => {
    if (!r) return;
    if (r.lastLoginDay === todayId) s.today++;
    if (r.daysAgo === 1) s.yesterday++;
    if ((r.in7 || 0) > 0) s.in7++;
    if (r.loginStatus === 'Chưa có dữ liệu') s.noData++;
    else if (r.daysAgo != null && r.daysAgo > 7) s.stale++;
    if (r.frequent === true || r.loginStatus === 'Thường xuyên') s.regular++;
    else if (r.loginStatus !== 'Chưa có dữ liệu' && (r.in7 || 0) > 0 && (r.in7 || 0) < 4) s.rare++;
    if ((r.assignedCount || 0) === 0) s.noAssignment++;
    else {
      s.assigned++;
      if (r.assignmentStatus === 'Hoàn thành đầy đủ') s.completedFull++;
      else if (r.assignmentStatus === 'Còn thiếu bài') s.missing++;
      else if (r.assignmentStatus === 'Quá hạn chưa làm') s.overdue++;
      else if (r.assignmentStatus === 'Đang làm dở') s.doing++;
      else if (r.assignmentStatus === 'Đã nộp, chờ chấm') s.waiting++;
    }
  });
  return s;
}

// Lắp ráp body studentStatus từ dữ liệu đã đọc (thuần, test được).
// input: {classes:[{id,name,school,studentIds:[]}], usersById:{uid:user},
//   loginById:{uid:loginDoc}, assignments:[], attempts:[], studentUid,
//   summaryOnly, nowMs}
// - usersById chỉ chứa tài khoản role=student, status=approved (lọc ở handler).
// - assignments/attempts đã chuẩn hóa: openAt/closeAt/submittedAt là ms,
//   assignmentId = id tài liệu; lọc theo lớp/học sinh ở đây (không tin
//   client gửi lên): assignment áp dụng cho học sinh khi studentUids chứa
//   uid HOẶC classIds chứa lớp của em.
// - summaryOnly=true: chỉ trả tóm tắt từng lớp (dùng cho KPI Trung tâm
//   điều hành), không trả danh sách học sinh.
function assembleStudentStatus(input) {
  const inp = input || {};
  const nowMs = Number(inp.nowMs) || Date.now();
  const classes = inp.classes || [];
  const usersById = inp.usersById || {};
  const loginById = inp.loginById || {};
  const assignments = inp.assignments || [];
  const attempts = inp.attempts || [];
  const detailUid = inp.studentUid || '';
  const summaryOnly = !!inp.summaryOnly;
  const assignmentsAvailable = assignments.some((a) => a && (a.status === 'live' || a.status === 'ended') && firestoreMs(a.openAt) <= nowMs);
  const classesOut = classes.map((cls) => {
    const uids = Array.from(new Set((cls.studentIds || []).filter(Boolean)));
    const rows = [];
    uids.forEach((uid) => {
      const u = usersById[uid];
      if (!u || u.role !== 'student' || u.status !== 'approved') return;
      const myAsg = assignments.filter((a) => a && (a.status === 'live' || a.status === 'ended')
        && ((Array.isArray(a.studentUids) && a.studentUids.includes(uid))
          || (Array.isArray(a.classIds) && a.classIds.includes(cls.id))));
      const myAsgIds = new Set(myAsg.map((a) => a.assignmentId));
      const myAtt = attempts.filter((t) => t && t.studentUid === uid && myAsgIds.has(t.assignmentId));
      const login = calcLoginStatus(loginById[uid] || null, nowMs);
      const asg = calcAssignmentStatus(myAsg, myAtt, nowMs);
      if (summaryOnly) {
        rows.push({ uid, loginStatus: login.loginStatus, frequent: login.frequent, daysAgo: login.daysAgo, lastLoginDay: login.lastLoginDay, in7: login.in7, assignedCount: asg.assignedCount, assignmentStatus: asg.assignmentStatus });
      } else {
        rows.push(buildStudentStatusRow(Object.assign({}, u, { school: u.school || cls.school || '' }), loginById[uid] || null, myAsg, myAtt, nowMs, detailUid === uid));
      }
    });
    return { classId: cls.id, className: cls.name || '', school: cls.school || '', students: summaryOnly ? [] : rows, summary: summarizeStudentStatus(rows, nowMs) };
  });
  const allRows = classesOut.reduce((acc, c) => acc.concat(c.students), []);
  const globalSummary = summaryOnly
    ? classesOut.reduce((acc, c) => {
      const s = c.summary || {};
      Object.keys(acc).forEach((k) => { acc[k] += (s[k] || 0); });
      return acc;
    }, { total: 0, today: 0, yesterday: 0, in7: 0, regular: 0, rare: 0, stale: 0, noData: 0, assigned: 0, completedFull: 0, missing: 0, overdue: 0, doing: 0, waiting: 0, noAssignment: 0 })
    : summarizeStudentStatus(allRows, nowMs);
  const single = classesOut.length === 1 ? classesOut[0] : null;
  const body = {
    ok: true,
    classId: single ? single.classId : 'all',
    className: single ? single.className : '',
    school: single ? single.school : '',
    students: single ? single.students : [],
    classes: classesOut,
    summary: globalSummary,
    assignmentsAvailable,
    generatedAt: nowMs,
  };
  return body;
}

// Đọc song song có giới hạn (tránh mở 500 kết nối Firestore cùng lúc khi
// xem 'Tất cả lớp'). Trả mảng kết quả theo đúng thứ tự đầu vào.
async function mapLimit(items, limit, fn) {
  const list = items || [];
  const out = new Array(list.length);
  let i = 0;
  const workers = new Array(Math.min(limit > 0 ? limit : 10, list.length || 1)).fill(0).map(async () => {
    while (i < list.length) { const idx = i++; out[idx] = await fn(list[idx], idx); }
  });
  await Promise.all(workers);
  return out;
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

// 26/12/2026 (thêm Giới tính HS): chuẩn hóa về code 'male' | 'female'.
// Chấp nhận code sẵn + 'Nam'/'Nữ'/'Male'/'Female'/'M'/'F' (không phân biệt
// hoa thường/khoảng trắng, 'Nữ' có/không dấu). ''/null/undefined → '' (chưa
// ghi). Giá trị khác → null (không hợp lệ — bên gọi báo 400 / lỗi dòng,
// KHÔNG tự đoán giới tính). Chỉ dùng cho học sinh; dedup không dùng.
function cleanGender(value) {
  if (value === undefined || value === null) return '';
  const v = String(value).trim().toLowerCase();
  if (!v) return '';
  if (v === 'male' || v === 'm' || v === 'nam') return 'male';
  if (v === 'female' || v === 'f' || v === 'nữ' || v === 'nu') return 'female';
  return null;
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
  const orgId = cleanId(raw.orgId, 80); // 25/12/2026: lớp không còn bắt buộc thuộc đơn vị
  const name = cleanText(raw.name, 80);
  const schoolYearId = cleanId(raw.schoolYearId, 80);
  if (!name) throw new ApiError(400, 'Lớp cần tên lớp.', 'users-units/invalid');
  const type = ['chinhkhoa', 'bomon', 'onthi'].includes(raw.type) ? raw.type : 'bomon';
  return {
    id,
    orgId,
    school: cleanText(raw.school, 120),
    schoolYearId: schoolYearId || '',
    name,
    grade: cleanNumber(raw.grade, 0),
    type,
    subject: cleanText(raw.subject, 80),
    ownerId: cleanId(raw.ownerId, 120) || uid,
    joinCode: cleanText(raw.joinCode, 12),
    homeroomUid: cleanId(raw.homeroomUid, 120),
    // 26/12/2026 (sửa lỗi "cứ tạo thêm lớp mới"): GIỮ teacherIds khi client
    // gửi lên. Trước đây cleanClass bỏ trường này nên lớp GV tự tạo (client
    // ghi teacherIds=[uid người tạo]) lên máy chủ thì mất liên kết, và sau
    // khi tải lại, phạm vi GV ở client (chỉ đọc teacherClasses/teacherIds)
    // không còn thấy lớp đó. Chỉ ghi khi có dữ liệu thật — không gửi thì
    // không ghi đè (updateWrite là patch), để lần cập nhật sau không xóa
    // teacherIds đã có của lớp.
    ...(Array.isArray(raw.teacherIds) && raw.teacherIds.length ? { teacherIds: raw.teacherIds.map((x) => cleanId(x, 120)).filter(Boolean).slice(0, 50) } : {}),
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
    // 25/12/2026 (Đợt 5): 2 action hoàn thiện hồ sơ cho cả học sinh —
    // dùng requireApprovedAnyUser (học sinh được qua); các action khác vẫn
    // chặn học sinh/phụ huynh ở requireApprovedUser như trước.
    const isProfileAction = action === 'profileStatus' || action === 'completeProfile';
    const profile = isProfileAction ? await requireApprovedAnyUser(admin, payload.sub) : await requireApprovedUser(admin, payload.sub);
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

    if (action === 'myState') {
      // 25/12/2026: KHÔNG còn trả đơn vị/membership/chính sách theo đơn vị
      // — chỉ trả ủy quyền tạm còn hiệu lực + yêu cầu quyền của người gọi +
      // lớp của người gọi (lớp mình phụ trách / mọi lớp nếu là quản trị).
      const [grants, requests] = await Promise.all([
        firestoreList(admin, 'permissionGrants'),
        firestoreList(admin, 'permissionRequests'),
      ]);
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
        school: c.school || '', // 25/12/2026 (Đợt 4): trường của lớp
      }));
      result = { ok: true, orgIds: [], roles: Array.from(scope.roles), policies: [], grants: myGrants, requests: myRequests, classes: myClasses, school: (profile.workUnit || profile.school) || '' };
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
        { role: profile.role, orgIds: scope.orgIds, myClassIds: mine, school: profile.workUnit || profile.school || '' },
        users, enrollments, classes,
      );
      result = { ok: true, accounts, total: accounts.length };
    } else if (action === 'listClasses') {
      // 25/12/2026: không còn lọc lớp theo đơn vị — quản trị thấy mọi lớp,
      // giáo viên thấy lớp mình phụ trách (myClassIds).
      const { classes: allClasses, myClassIds: mine } = await myClassIds(admin, payload.sub, scope);
      const isManager = UU_ADMIN_ROLE_SET.has(profile.role);
      const classes = isManager ? allClasses : allClasses.filter((c) => mine.includes(c.id));
      result = { ok: true, classes };
    } else if (action === 'studentStatus') {
      // Trạng thái học sinh (25/12/2026, thiết kế mục 6.1): tổng hợp trạng
      // thái đăng nhập (loginActivity thật) + làm bài (examAssignments /
      // attempts v2 thật) theo phạm vi lớp của người gọi. Học sinh/phụ
      // huynh đã bị chặn ở requireApprovedUser; giáo viên ngoài phạm vi
      // thì trả rỗng (không 403 toàn bộ, theo mẫu action 'list').
      // Tham số: {classId: '' | 'all' | id, tab: 'login' | 'assignments',
      //   studentUid?: uid (trang chi tiết 1 học sinh), summaryOnly?: bool}.
      // classId '' hoặc 'all' = mọi lớp trong phạm vi (quản trị: mọi lớp;
      // giáo viên: lớp mình phụ trách). Không ghi audit cho lượt đọc.
      if (!canServerAction('studentStatus', profile.role)) {
        throw new ApiError(403, 'Vai trò của bạn không xem được trạng thái học sinh.', 'users-units/forbidden');
      }
      const ssClassId = cleanText(body.classId, 80);
      const ssTab = body.tab === 'assignments' ? 'assignments' : 'login';
      const ssStudentUid = cleanId(body.studentUid, 120);
      const ssSummaryOnly = body.summaryOnly === true;
      const ssNow = Date.now();
      const ssCacheKey = [payload.sub, ssClassId || 'all', ssTab, ssSummaryOnly ? 's' : 'f', ssStudentUid].join('|');
      const ssCached = studentStatusCache.get(ssCacheKey);
      if (ssCached && ssNow - ssCached.at < STUDENT_STATUS_CACHE_TTL_MS) {
        result = ssCached.body;
      } else {
        const { classes: ssAllClasses, myClassIds: ssMine } = await myClassIds(admin, payload.sub, scope);
        const ssIsManager = UU_ADMIN_ROLE_SET.has(profile.role);
        let ssTarget;
        if (!ssClassId || ssClassId === 'all') {
          ssTarget = ssIsManager ? ssAllClasses : ssAllClasses.filter((c) => ssMine.includes(c.id));
        } else {
          const one = ssAllClasses.find((c) => c.id === ssClassId);
          if (!one || (!ssIsManager && !ssMine.includes(ssClassId))) {
            result = { ok: true, classId: ssClassId, className: '', school: '', students: [], classes: [], summary: summarizeStudentStatus([], ssNow), assignmentsAvailable: false, outOfScope: true, generatedAt: ssNow };
            ssTarget = null;
          } else ssTarget = [one];
        }
        if (ssTarget) {
          // Quyền GV chi tiết: xem trạng thái HS cần student.view (mặc
          // định Cho phép với teacher/homeroom/dept_head/assistant).
          // Phạm vi lớp đã chặn ở trên bằng myClassIds.
          await requireTeacherPerm('student.view', ssTarget.length === 1 ? { type: 'class', id: ssTarget[0].id, orgId: ssTarget[0].orgId || '' } : null);
          // Đọc danh sách học sinh từng lớp: studentIds trong tài liệu
          // lớp là nguồn chính (khớp shim classMembers ở client). Nếu lớp
          // chưa có studentIds thì dùng enrollments active (giới hạn 200
          // của firestoreList — chỉ là dự phòng, ghi rõ trong báo cáo).
          const ssEnrollments = await firestoreList(admin, 'enrollments');
          const ssClassInputs = await mapLimit(ssTarget, 5, async (cls) => {
            let ids = Array.isArray(cls.studentIds) ? cls.studentIds.filter(Boolean) : [];
            if (!ids.length) {
              ids = ssEnrollments.filter((e) => e && e.classId === cls.id && e.status === 'active').map((e) => e.studentUid || e.studentId).filter(Boolean);
            }
            return { id: cls.id, name: cls.name || '', school: cls.school || '', studentIds: Array.from(new Set(ids)) };
          });
          const ssAllUids = Array.from(new Set(ssClassInputs.reduce((acc, c) => acc.concat(c.studentIds), [])));
          const ssUsersById = {};
          const ssLoginById = {};
          await mapLimit(ssAllUids, 10, async (uid) => {
            const [u, la] = await Promise.all([
              firestoreGet(admin, `users/${uid}`),
              firestoreGet(admin, `loginActivity/${uid}`),
            ]);
            if (u && u.role === 'student' && u.status === 'approved') ssUsersById[uid] = u;
            if (la) {
              ssLoginById[uid] = {
                uid: la.uid || uid,
                unitId: la.unitId || '',
                lastLoginDay: la.lastLoginDay || '',
                lastLoginAtMs: firestoreMs(la.lastLoginAt),
                days: Array.isArray(la.days) ? la.days : [],
              };
            }
          });
          // Bài được giao / lượt nộp (v2): hôm nay cả 2 collection đều 0
          // tài liệu nên 2 lệnh list này trả rỗng — giữ lại để tab Làm bài
          // tự đầy dữ liệu khi API giao đề đi vào hoạt động, không cần sửa
          // lại action. Giới hạn firestoreList pageSize=200: khi attempts
          // vượt 200 cần chuyển sang query theo assignmentId (ghi chú cho
          // đợt giao đề, không chặn tính năng này hôm nay).
          let ssAssignments = [];
          let ssAttempts = [];
          try { ssAssignments = await firestoreList(admin, 'examAssignments'); } catch (_) { ssAssignments = []; }
          if ((ssAssignments || []).length) {
            try { ssAttempts = await firestoreList(admin, 'attempts'); } catch (_) { ssAttempts = []; }
          }
          const normAssignments = (ssAssignments || []).map((a) => ({
            assignmentId: a.id || a.assignmentId || '',
            examId: a.examId || '',
            examTitle: a.examTitle || '',
            subject: a.subject || '',
            classIds: Array.isArray(a.classIds) ? a.classIds : [],
            studentUids: Array.isArray(a.studentUids) ? a.studentUids : [],
            openAt: firestoreMs(a.openAt),
            closeAt: firestoreMs(a.closeAt),
            status: a.status || '',
          })).filter((a) => a.assignmentId);
          const normAttempts = (ssAttempts || []).map((t) => ({
            assignmentId: t.assignmentId || '',
            studentUid: t.studentUid || '',
            status: t.status || '',
            officialScore: t.officialScore != null && t.officialScore !== '' ? Number(t.officialScore) : null,
            submittedAt: firestoreMs(t.submittedAt),
          })).filter((t) => t.assignmentId && t.studentUid);
          const ssBody = assembleStudentStatus({
            classes: ssClassInputs,
            usersById: ssUsersById,
            loginById: ssLoginById,
            assignments: normAssignments,
            attempts: normAttempts,
            studentUid: ssStudentUid,
            summaryOnly: ssSummaryOnly,
            nowMs: ssNow,
          });
          ssBody.tab = ssTab;
          if (studentStatusCache.size > 200) {
            studentStatusCache.forEach((v, k) => { if (ssNow - v.at >= STUDENT_STATUS_CACHE_TTL_MS) studentStatusCache.delete(k); });
          }
          studentStatusCache.set(ssCacheKey, { at: ssNow, body: ssBody });
          result = ssBody;
        }
      }
    } else if (action === 'createClass') {
      const item = cleanClass(body.class || {}, payload.sub);
      // 25/12/2026: lớp không còn gắn đơn vị bắt buộc — bỏ requireOrgInScope.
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
      // 25/12/2026 (Đợt 5 — bắt buộc trường/lớp): trường của lớp BẮT BUỘC.
      // Giáo viên chưa có workUnit thì bị chặn tạo lớp (không được tạo lớp
      // "chưa ghi trường" nữa); quản trị phải nhập trường khi tạo lớp.
      if (!isManager) {
        const mySchool = cleanText(profile.workUnit || profile.school || '', 120);
        if (!mySchool) throw new ApiError(403, 'Bạn chưa ghi Đơn vị công tác — liên hệ quản trị hệ thống để ghi trường trước khi tạo lớp.', 'users-units/school-required');
        item.school = mySchool;
      } else if (!cleanText(item.school, 120)) {
        throw new ApiError(400, 'Lớp cần ghi trường học.', 'users-units/school-required');
      }
      // Quyền GV chi tiết (17/12/2026): lớp chính khóa dùng quyền
      // class.create.core, lớp bộ môn/nhóm/ôn thi dùng class.create.subject.
      // 26/12/2026: mở toàn bộ tạo lớp cho giáo viên (TEACHER_CREATE_OPEN)
      // nên lớp chính khóa KHÔNG còn mặc định chờ duyệt — điều khoản cũ
      // "chính khóa luôn chờ duyệt" chỉ còn hiệu lực khi cờ đó tắt.
      const permChk = await requireTeacherPerm(item.type === 'chinhkhoa' ? 'class.create.core' : 'class.create.subject', { type: 'class', id: item.id, orgId: '' });
      const needsApproval = !isManager && (permChk.effect === 'require_approval' || (item.type === 'chinhkhoa' && !TEACHER_CREATE_OPEN));
      const finalItem = needsApproval ? Object.assign({}, item, { status: 'pending' }) : item;
      // 26/12/2026 (chống trùng — chặn chắc ở máy chủ): đã có lớp cùng tên
      // + trường (chuẩn hoá không dấu) thì từ chối tạo mới, báo mở lớp có
      // sẵn. Client đã chặn trước; đây là lưới cuối cho mọi đường gọi API.
      // GIỚI HẠN: firestoreList lấy tối đa 200 lớp — trên 200 lớp thì
      // trùng ngoài 200 lớp đầu không chặn được ở đây (ghi rõ trong báo cáo).
      const allClassesForDup = await firestoreList(admin, 'classes');
      const dupCls = findDuplicateClass(allClassesForDup, finalItem.name, finalItem.school, finalItem.id);
      if (dupCls) throw new ApiError(400, 'Đã có lớp “' + (dupCls.name || finalItem.name) + '”' + (dupCls.school ? ' (' + dupCls.school + ')' : '') + '. Mở lớp có sẵn thay vì tạo mới.', 'users-units/class-exists');
      const writes = [updateWrite(admin, `classes/${item.id}`, finalItem)];
      if (needsApproval) {
        const apprId = 'appr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        writes.push(updateWrite(admin, `approvals/${apprId}`, { id: apprId, kind: 'create-class', type: 'class', targetId: item.id, orgId: '', requestedBy: payload.sub, reason: 'Lớp chính khóa cần quản trị duyệt', status: 'pending', createdAt: Date.now() }));
      }
      await firestoreCommit(admin, writes);
      await writeAudit(admin, { actorUid: payload.sub, action: 'class.create', target: item.id, orgId: '', before: null, after: { name: item.name, grade: item.grade, type: item.type, status: finalItem.status, school: finalItem.school || '' } });
      result = { ok: true, class: finalItem, pendingApproval: needsApproval };
    } else if (action === 'createStudent') {
      // Giáo viên tự tạo tài khoản HS của lớp mình (yêu cầu 3). Trước đây API
      // không có action này nên tạo HS chỉ chạy ở client localStorage. Chỉ tạo
      // được tài khoản role student, trong lớp thuộc phạm vi và do mình phụ
      // trách; không tạo được tài khoản giáo viên/quản trị.
      const data = isObject(body.student) ? body.student : {};
      const classId = cleanId(data.classId, 80);
      // 25/12/2026 (Đợt 5 — bắt buộc trường/lớp): học sinh KHÔNG tạo được
      // nếu thiếu lớp — báo rõ trường thiếu, không dùng 404 chung chung.
      if (!classId) throw new ApiError(400, 'Học sinh cần chọn lớp học.', 'users-units/class-required');
      const cls = await firestoreGet(admin, `classes/${classId}`);
      if (!cls) throw new ApiError(404, 'Không tìm thấy lớp.', 'users-units/not-found');
      if (!canServerAction('createStudent', profile.role)) throw new ApiError(403, 'Bạn không có quyền tạo tài khoản học sinh.', 'users-units/forbidden');
      if (data.role && data.role !== 'student') throw new ApiError(400, 'Chỉ tạo được tài khoản học sinh ở đây.', 'users-units/invalid');
      const isManager = UU_ADMIN_ROLE_SET.has(profile.role);
      if (!isManager) {
        const { myClassIds: mine } = await myClassIds(admin, payload.sub, scope);
        if (!mine.includes(classId)) throw new ApiError(403, 'Bạn không phụ trách lớp này.', 'users-units/forbidden');
        // 25/12/2026 (Đợt 3): lớp đã có trường thì phải khớp trường của giáo
        // viên tạo (theo "Đơn vị công tác"); sai phạm vi thì 403 lý do rõ.
        const clsSchool = cleanText(cls.school || '', 120);
        const mySchool = cleanText(profile.workUnit || profile.school || '', 120);
        if (clsSchool && mySchool && normSchool(clsSchool) !== normSchool(mySchool)) {
          throw new ApiError(403, 'Lớp này thuộc trường khác (' + clsSchool + '). Bạn chỉ tạo được tài khoản cho trường của mình.', 'users-units/forbidden');
        }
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
      // 26/12/2026 (thêm Giới tính HS): không bắt buộc; có giá trị thì phải
      // chuẩn hóa được về male/female, sai thì 400 (không tự đoán).
      const gender = cleanGender(data.gender);
      if (gender === null) throw new ApiError(400, 'Giới tính không hợp lệ (chỉ Nam hoặc Nữ).', 'users-units/invalid');
      const alias = await firestoreGet(admin, `usernames/${username}`);
      if (alias) throw new ApiError(400, 'Tên đăng nhập đã tồn tại.', 'users-units/exists');
      const uid = cleanId(data.uid, 120) || ('u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
      // 25/12/2026 (Đợt 3): học sinh mới mang trường của giáo viên tạo
      // (workUnit) hoặc trường quản trị nhập, rơi về trường của lớp.
      // 25/12/2026 (Đợt 5 — bắt buộc trường/lớp): trường BẮT BUỘC — giáo
      // viên chưa có workUnit thì bị chặn tạo học sinh (quản trị phải ghi
      // Đơn vị công tác cho giáo viên trước); quản trị tạo mà không có
      // trường nào (cả form lẫn lớp) thì cũng bị chặn.
      const stuSchool = isManager ? (cleanText(data.school, 120) || cleanText(cls.school || '', 120)) : (cleanText(profile.workUnit || profile.school || '', 120) || cleanText(cls.school || '', 120));
      if (!stuSchool) {
        if (isManager) throw new ApiError(400, 'Học sinh cần ghi trường học (nhập trường hoặc chọn lớp đã có trường).', 'users-units/school-required');
        throw new ApiError(403, 'Bạn chưa ghi Đơn vị công tác — liên hệ quản trị hệ thống để ghi trường trước khi tạo tài khoản học sinh.', 'users-units/school-required');
      }
      // 26/12/2026 (một HS một tài khoản): chặn trùng định danh — mã HS +
      // trường, họ tên + lớp + ngày sinh, họ tên + lớp (thiếu ngày sinh),
      // tên đăng nhập. Tài khoản đã xóa mềm không tính là trùng.
      // GIỚI HẠN: firestoreList lấy tối đa 200 tài khoản — trên 200 thì
      // kiểm tra này chỉ bao quát 200 tài khoản đầu (xem báo cáo đợt xây).
      const allUsers = await firestoreList(admin, 'users');
      const dup = uuFindDuplicateStudent(allUsers, { username, studentCode: cleanText(data.studentCode, 40), fullName: name, dob: cleanText(data.dob, 40), classId, school: stuSchool });
      if (dup) {
        let dupClsName = '';
        if (dup.student.classes && dup.student.classes[0]) {
          const dc = await firestoreGet(admin, `classes/${dup.student.classes[0]}`);
          dupClsName = (dc && dc.name) || dup.student.classes[0];
        }
        throw new ApiError(400, uuDuplicateMessage(dup, dupClsName), 'users-units/duplicate');
      }
      const item = { id: uid, uid, name, username, role: 'student', school: stuSchool, email: cleanText(data.email, 120), phone: cleanText(data.phone, 40), orgId: cls.orgId, unitId: cls.orgId, status: stuNeedsApproval ? 'pending' : 'approved', classes: [classId], studentCode: cleanText(data.studentCode, 40), dob: cleanText(data.dob, 40), gender, mustChangePassword: true, createdBy: payload.sub, createdAt: Date.now() };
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
      // 26/12/2026 (sửa "không thêm được tài khoản"): commit lỗi thì báo
      // rõ bước lưu, không để handler trả 502 chung chung; audit lỗi
      // không chặn kết quả tạo; cấp mật khẩu tạm lỗi SAU khi tài khoản đã
      // tạo xong thì vẫn trả thành công kèm ghi chú (thử lại sẽ báo "tên
      // đăng nhập đã tồn tại" vì tài khoản đã có — dùng Cấp lại mật khẩu
      // để lấy mật khẩu mới thay vì tạo lại).
      try {
        await firestoreCommit(admin, stuWrites, 'commit tạo tài khoản học sinh ' + uid);
      } catch (e) {
        throw new ApiError(502, 'Không ghi được tài khoản ở bước lưu lên máy chủ (' + ((e && e.message) || e) + '). Hãy thử lại.', 'users-units/save-failed');
      }
      try {
        await writeAudit(admin, { actorUid: payload.sub, action: 'student.create', target: uid, orgId: cls.orgId, before: null, after: { username, classId, status: item.status, school: item.school || '' } });
      } catch (e) { /* audit lỗi không chặn kết quả tạo */ }
      if (stuNeedsApproval) {
        result = { ok: true, pendingApproval: true, student: { uid, username, name }, note: 'Tài khoản đang chờ BGH duyệt — mật khẩu tạm sẽ được cấp sau khi duyệt.' };
      } else {
        let issued = null;
        try { issued = await issueTempPassword(admin, uid, username, payload.sub); } catch (e) { issued = null; }
        result = issued
          ? { ok: true, student: { uid, username, name }, tempPassword: issued.tempPassword, expiresAt: issued.expiresAt, authApplied: false, note: 'Mật khẩu tạm chỉ hiển thị một lần. Bước đặt mật khẩu vào Firebase Auth cần Admin SDK (đợt sau).' }
          : { ok: true, student: { uid, username, name }, tempPassword: null, expiresAt: 0, authApplied: false, note: 'Đã tạo tài khoản nhưng chưa cấp được mật khẩu tạm — dùng “Cấp lại mật khẩu” để lấy mật khẩu mới.' };
      }
    } else if (action === 'bulkCreateAccounts') {
      // 25/12/2026 (Đợt 3): nhập hàng loạt học sinh lên server (trước đây
      // chỉ lưu local trong kho UU). Chỉ tạo học sinh; mỗi dòng kiểm tra lớp
      // tồn tại + trong phạm vi + khớp trường; cấp mật khẩu tạm từng dòng
      // (chỉ lưu hash, trả giá trị 1 lần). Tối đa 100 dòng/lần.
      const rows = Array.isArray(body.rows) ? body.rows.slice(0, 100) : [];
      if (!rows.length) throw new ApiError(400, 'Chưa có dữ liệu để nhập.', 'users-units/invalid');
      if (!canServerAction('bulkCreateAccounts', profile.role)) throw new ApiError(403, 'Bạn không có quyền nhập tài khoản hàng loạt.', 'users-units/forbidden');
      const isManager = UU_ADMIN_ROLE_SET.has(profile.role);
      const mySchool = cleanText(profile.workUnit || profile.school || '', 120);
      // 25/12/2026 (Đợt 5 — bắt buộc trường/lớp): giáo viên chưa có
      // workUnit thì bị chặn nhập hàng loạt ngay từ đầu (không tạo được
      // học sinh nào thiếu trường); mỗi dòng thiếu trường thì báo lỗi
      // theo từng dòng, không tạo tài khoản thiếu trường/lớp.
      if (!isManager && !mySchool) throw new ApiError(403, 'Bạn chưa ghi Đơn vị công tác — liên hệ quản trị hệ thống để ghi trường trước khi nhập tài khoản học sinh.', 'users-units/school-required');
      const { myClassIds: mine } = await myClassIds(admin, payload.sub, scope);
      // 26/12/2026 (một HS một tài khoản): tải danh sách tài khoản 1 lần để
      // kiểm tra trùng định danh từng dòng; cộng dồn cả tài khoản vừa tạo
      // trong đợt này — nhập cùng danh sách 2 lần thì lần 2 toàn bộ là trùng.
      const serverUsers = await firestoreList(admin, 'users');
      const serverClasses = await firestoreList(admin, 'classes');
      const classNameById = {};
      serverClasses.forEach((c) => { if (c && c.id) classNameById[c.id] = c.name || c.id; });
      const createdInBatch = [];
      const results = [];
      for (let i = 0; i < rows.length; i++) {
        const data = isObject(rows[i]) ? rows[i] : {};
        const rowNo = i + 1;
        const name = cleanText(data.name, 120);
        const username = cleanUsername(data.username);
        const classId = cleanId(data.classId, 80);
        const fail = (message) => results.push({ row: rowNo, status: 'error', message });
        if (!name) { fail('Thiếu họ tên.'); continue; }
        if (!username) { fail('Thiếu tên đăng nhập.'); continue; }
        if (!classId) { fail('Thiếu lớp học.'); continue; }
        // 26/12/2026 (thêm Giới tính HS): không bắt buộc; có giá trị thì
        // phải chuẩn hóa được về male/female, sai thì lỗi theo dòng.
        const gender = cleanGender(data.gender);
        if (gender === null) { fail('Giới tính không hợp lệ (chỉ Nam hoặc Nữ).'); continue; }
        // 26/12/2026 (sửa "không nhập được hàng loạt"): toàn bộ phần await
        // của 1 dòng (đọc lớp, đọc alias, kiểm tra quyền, ghi tài khoản)
        // bọc trong try/catch — 1 dòng lỗi thì dòng đó báo lỗi kèm bước,
        // các dòng khác vẫn chạy. Trước đây requireTeacherPerm ném 403
        // khi effect 'deny' (không trả về như code bên dưới tưởng) và
        // firestoreCommit/issueTempPassword ném trần nên 1 dòng lỗi là
        // cả đợt 502, mất hết kết quả các dòng đã tạo.
        try {
          const cls = await firestoreGet(admin, `classes/${classId}`);
          if (!cls) { fail('Không tìm thấy lớp.'); continue; }
          if (!isManager && !mine.includes(classId)) { fail('Lớp này không phải lớp bạn phụ trách.'); continue; }
          const clsSchool = cleanText(cls.school || '', 120);
          if (!isManager && clsSchool && mySchool && normSchool(clsSchool) !== normSchool(mySchool)) { fail('Lớp này thuộc trường khác (' + clsSchool + ').'); continue; }
          const alias = await firestoreGet(admin, `usernames/${username}`);
          if (alias) { results.push({ row: rowNo, status: 'skipped', message: 'Tên đăng nhập đã tồn tại.', username }); continue; }
          const stuPerm = await requireTeacherPerm('student.create', { type: 'class', id: classId, orgId: cls.orgId });
          if (!isManager && stuPerm.effect === 'deny') { fail('Bạn không có quyền tạo tài khoản học sinh (chính sách quyền giáo viên).'); continue; }
          const stuNeedsApproval = !isManager && stuPerm.effect === 'require_approval';
          const uid = cleanId(data.uid, 120) || ('u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + i);
          const stuSchool = isManager ? (cleanText(data.school, 120) || clsSchool) : (mySchool || clsSchool);
          // 25/12/2026 (Đợt 5): dòng thiếu trường (quản trị không nhập trường
          // mà lớp cũng chưa có trường) thì lỗi theo dòng, không tạo tài khoản.
          if (!stuSchool) { fail('Thiếu trường học.'); continue; }
          // 26/12/2026 (một HS một tài khoản): trùng định danh thì bỏ qua dòng,
          // báo rõ tài khoản đã có (tên + tên đăng nhập + lớp).
          const dupRow = uuFindDuplicateStudent(serverUsers.concat(createdInBatch), { username, studentCode: cleanText(data.studentCode, 40), fullName: name, dob: cleanText(data.dob, 40), classId, school: stuSchool });
          if (dupRow) { results.push({ row: rowNo, status: 'skipped', message: uuDuplicateMessage(dupRow, classNameById[classId] || ''), username: dupRow.student.username }); continue; }
          const item = { id: uid, uid, name, username, role: 'student', school: stuSchool, email: cleanText(data.email, 120), phone: cleanText(data.phone, 40), orgId: cls.orgId, unitId: cls.orgId, status: stuNeedsApproval ? 'pending' : 'approved', classes: [classId], studentCode: cleanText(data.studentCode, 40), dob: cleanText(data.dob, 40), gender, mustChangePassword: true, createdBy: payload.sub, createdAt: Date.now() };
          const enrId = 'enr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + i;
          const stuWrites = [
            updateWrite(admin, `users/${uid}`, item),
            updateWrite(admin, `usernames/${username}`, { uid, username }),
            updateWrite(admin, `enrollments/${enrId}`, { id: enrId, classId, studentUid: uid, status: stuNeedsApproval ? 'pending' : 'active', joinedAt: Date.now(), by: payload.sub }),
          ];
          if (stuNeedsApproval) {
            const apprId = 'appr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + i;
            stuWrites.push(updateWrite(admin, `approvals/${apprId}`, { id: apprId, kind: 'create-student', type: 'student', targetId: uid, orgId: cls.orgId, requestedBy: payload.sub, reason: 'Tạo tài khoản học sinh cần BGH duyệt (chính sách quyền giáo viên)', status: 'pending', createdAt: Date.now() }));
          }
          try {
            await firestoreCommit(admin, stuWrites, 'commit tạo tài khoản dòng ' + rowNo);
          } catch (e) {
            results.push({ row: rowNo, status: 'error', message: 'Lỗi khi ghi tài khoản: ' + ((e && e.message) || e) });
            continue;
          }
          createdInBatch.push(item);
          if (stuNeedsApproval) {
            results.push({ row: rowNo, status: 'pending', message: 'Tài khoản đang chờ BGH duyệt.', username, uid });
          } else {
            // Tài khoản đã tạo xong — cấp mật khẩu tạm lỗi thì vẫn tính là
            // đã tạo, ghi rõ để dùng Cấp lại mật khẩu (xem createStudent).
            let issued = null;
            try { issued = await issueTempPassword(admin, uid, username, payload.sub); } catch (e) { issued = null; }
            results.push(issued
              ? { row: rowNo, status: 'created', message: 'Đã tạo tài khoản.', username, tempPassword: issued.tempPassword, expiresAt: issued.expiresAt, uid }
              : { row: rowNo, status: 'created', message: 'Đã tạo tài khoản nhưng chưa cấp được mật khẩu tạm — dùng “Cấp lại mật khẩu” để lấy mật khẩu mới.', username, tempPassword: '', uid });
          }
        } catch (e) {
          results.push({ row: rowNo, status: 'error', message: 'Lỗi khi tạo tài khoản: ' + ((e && e.message) || e) });
        }
      }
      // 26/12/2026: tóm tắt cuối đợt — số dòng trùng nằm ở results (status
      // 'skipped') + summary để trang nhập báo "bỏ qua N dòng trùng".
      const summary = { created: results.filter((r) => r.status === 'created').length, skipped: results.filter((r) => r.status === 'skipped').length, pending: results.filter((r) => r.status === 'pending').length, errors: results.filter((r) => r.status === 'error').length };
      result = { ok: true, results, summary };
    } else if (action === 'createTeacher') {
      // 25/12/2026 (Đợt 5): quản trị tạo tài khoản GV — trường "Đơn vị công
      // tác" (workUnit) BẮT BUỘC (trước đây không bắt buộc). Không gắn đơn
      // vị nào; workUnit là text, chuẩn hóa không dấu để so khớp trường.
      const data = isObject(body.teacher) ? body.teacher : {};
      if (!canServerAction('createTeacher', profile.role)) throw new ApiError(403, 'Chỉ quản trị viên được tạo tài khoản giáo viên.', 'users-units/forbidden');
      await requireTeacherPerm('teacher.create', { type: 'org', id: '', orgId: '' });
      const username = cleanUsername(data.username);
      const name = cleanText(data.name, 120);
      if (!username || !name) throw new ApiError(400, 'Giáo viên cần họ tên và tên đăng nhập.', 'users-units/invalid');
      const alias = await firestoreGet(admin, `usernames/${username}`);
      if (alias) throw new ApiError(400, 'Tên đăng nhập đã tồn tại.', 'users-units/exists');
      const uid = cleanId(data.uid, 120) || ('u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
      const role = ['teacher', 'homeroom', 'dept_head', 'assistant'].includes(data.role) ? data.role : 'teacher';
      // 25/12/2026 (Đợt 5 — bắt buộc trường/lớp): giáo viên MỚI bắt buộc
      // phải có Đơn vị công tác (trường học) — quản trị phải ghi trước khi
      // giáo viên được tạo lớp/tài khoản học sinh. Không còn "không bắt buộc".
      const workUnit = cleanText(data.workUnit, 120);
      if (!workUnit) throw new ApiError(400, 'Giáo viên cần ghi Đơn vị công tác (trường học).', 'users-units/school-required');
      const item = { id: uid, uid, name, username, role, email: cleanText(data.email, 120), phone: cleanText(data.phone, 40), workUnit, subject: cleanText(data.subject, 80), status: 'approved', mustChangePassword: true, createdBy: payload.sub, createdAt: Date.now() };
      const teacherWrites = [
        updateWrite(admin, `users/${uid}`, item),
        updateWrite(admin, `usernames/${username}`, { uid, username }),
      ];
      // Lớp giáo viên dạy (tùy chọn, tối thiểu 1 lớp để đủ điều kiện hoàn
      // thiện hồ sơ): mỗi lớp phải tồn tại và cùng trường với workUnit —
      // ghi teachingAssignments để lớp hiện trong "Lớp của tôi" ngay.
      const classIds = Array.isArray(data.classIds) ? data.classIds.map((c) => cleanId(c, 80)).filter(Boolean) : [];
      for (const classId of classIds) {
        const cls = await firestoreGet(admin, `classes/${classId}`);
        if (!cls) throw new ApiError(400, 'Không tìm thấy lớp ' + classId + '.', 'users-units/not-found');
        const clsSchool = cleanText(cls.school || '', 120);
        if (clsSchool && normSchool(clsSchool) !== normSchool(workUnit)) {
          throw new ApiError(400, 'Lớp ' + (cls.name || classId) + ' thuộc trường khác (' + clsSchool + ').', 'users-units/forbidden');
        }
        const asgId = 'asg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + classIds.indexOf(classId);
        teacherWrites.push(updateWrite(admin, `teachingAssignments/${asgId}`, { id: asgId, classId, teacherUid: uid, subject: item.subject || '', orgId: cls.orgId || '', status: 'active', createdAt: Date.now() }));
      }
      // 26/12/2026: như createStudent — commit lỗi báo rõ bước; cấp mật
      // khẩu tạm lỗi sau khi tài khoản đã tạo thì vẫn trả thành công kèm
      // ghi chú (xem createStudent).
      try {
        await firestoreCommit(admin, teacherWrites, 'commit tạo tài khoản giáo viên ' + uid);
      } catch (e) {
        throw new ApiError(502, 'Không ghi được tài khoản ở bước lưu lên máy chủ (' + ((e && e.message) || e) + '). Hãy thử lại.', 'users-units/save-failed');
      }
      let issuedTeacher = null;
      try { issuedTeacher = await issueTempPassword(admin, uid, username, payload.sub); } catch (e) { issuedTeacher = null; }
      try {
        await writeAudit(admin, { actorUid: payload.sub, action: 'teacher.create', target: uid, orgId: '', before: null, after: { username, role, workUnit, classIds } });
      } catch (e) { /* audit lỗi không chặn kết quả tạo */ }
      result = issuedTeacher
        ? { ok: true, teacher: { uid, username, name, role, workUnit }, tempPassword: issuedTeacher.tempPassword, expiresAt: issuedTeacher.expiresAt, authApplied: false, note: 'Mật khẩu tạm chỉ hiển thị một lần. Bước đặt mật khẩu vào Firebase Auth cần Admin SDK (đợt sau).' }
        : { ok: true, teacher: { uid, username, name, role, workUnit }, tempPassword: null, expiresAt: 0, authApplied: false, note: 'Đã tạo tài khoản nhưng chưa cấp được mật khẩu tạm — dùng “Cấp lại mật khẩu” để lấy mật khẩu mới.' };
    } else if (action === 'listClassStudents') {
      const classId = cleanId(body.classId, 80);
      const cls = classId && await firestoreGet(admin, `classes/${classId}`);
      if (!cls) throw new ApiError(404, 'Không tìm thấy lớp.', 'users-units/not-found');
      // Quyền GV chi tiết (17/12/2026): xem HS lớp cần student.view.
      await requireTeacherPerm('student.view', { type: 'class', id: classId, orgId: cls.orgId });
      const { myClassIds: mine } = await myClassIds(admin, payload.sub, scope);
      const isManager = ['sysadmin', 'so_admin', 'mid_admin'].includes(profile.role);
      if (!isManager && !mine.includes(classId)) {
        throw new ApiError(403, 'Bạn không phụ trách lớp này.', 'users-units/forbidden');
      }
      const enrollments = (await firestoreList(admin, 'enrollments')).filter((e) => e.classId === classId && e.status === 'active');
      const studentUids = enrollments.map((e) => e.studentUid);
      const students = [];
      for (const uid of studentUids) {
        const u = await firestoreGet(admin, `users/${uid}`);
        // 25/12/2026 (Đợt 4): trả trường của từng học sinh (đã ghi, hoặc
        // trường của lớp nếu học sinh chưa ghi).
        if (u) students.push({ uid: u.id || uid, displayName: u.displayName || '', username: u.username || '', studentCode: u.studentCode || '', school: u.school || cls.school || '' });
      }
      result = { ok: true, class: { id: cls.id, name: cls.name, orgId: cls.orgId, school: cls.school || '' }, students };
    } else if (action === 'assignTeacher') {
      const classId = cleanId(body.classId, 80);
      const teacherUid = cleanId(body.teacherUid, 120);
      const subject = cleanText(body.subject, 80);
      const cls = classId && await firestoreGet(admin, `classes/${classId}`);
      if (!cls || !teacherUid || !subject) throw new ApiError(400, 'Thiếu lớp, giáo viên hoặc môn học.', 'users-units/invalid');
      // Quyền GV chi tiết (17/12/2026): phân công dạy lớp cần class.assign.
      await requireTeacherPerm('class.assign', { type: 'class', id: classId, orgId: cls.orgId });
      if (!['sysadmin', 'so_admin', 'mid_admin'].includes(profile.role)) {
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
      // Quyền GV chi tiết (17/12/2026): ghi sổ điểm cần gradebook.write.
      // Kiểm tra phân công môn vẫn giữ nguyên bên dưới (chỉ GV được phân
      // công môn này mới ghi được, kể cả khi quyền chung đang Cho phép).
      await requireTeacherPerm('gradebook.write', { type: 'class', id: item.classId, orgId: cls.orgId });
      const { assignments } = await myClassIds(admin, payload.sub, scope);
      const isAssigned = assignments.some((a) => a.classId === item.classId && a.teacherUid === payload.sub && a.subject === item.subject && a.status === 'active');
      const isManager = ['sysadmin', 'so_admin', 'mid_admin'].includes(profile.role);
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
      const canReissue = ['sysadmin', 'so_admin', 'mid_admin', 'homeroom'].includes(profile.role)
        || (profile.role === 'teacher' && target.role === 'student');
      if (!canReissue) throw new ApiError(403, 'Bạn không có quyền cấp lại mật khẩu cho tài khoản này.', 'users-units/forbidden');
      // Quyền GV chi tiết (17/12/2026): cấp lại MK cho HS cần student.reissue.
      // Effect require_approval (vd chính sách "Chặt chẽ") thì không cấp
      // ngay mà trả 403 need-approval — giáo viên gửi yêu cầu quyền ở trang
      // "Quyền của tôi" để được ủy quyền tạm thời rồi thử lại.
      if (target.role === 'student') {
        const rePerm = await requireTeacherPerm('student.reissue', { type: 'org', id: targetOrgId, orgId: targetOrgId });
        if (rePerm.effect === 'require_approval') {
          throw new ApiError(403, 'Quyền cấp lại mật khẩu đang cần duyệt — hãy liên hệ quản trị hệ thống để được cấp quyền tạm thời.', 'users-units/need-approval');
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
      if (!['sysadmin', 'so_admin', 'mid_admin'].includes(profile.role)) {
        throw new ApiError(403, 'Chỉ quản trị xem nhật ký kiểm toán.', 'users-units/forbidden');
      }
      // 25/12/2026: nhật ký không còn lọc theo đơn vị — quản trị xem toàn bộ.
      const limit = Math.min(100, Math.max(1, cleanNumber(body.limit, 50)));
      const logs = (await firestoreList(admin, 'auditLogs'))
        .sort((a, b) => (b.at || 0) - (a.at || 0))
        .slice(0, limit);
      result = { ok: true, logs };
    } else if (action === 'getMyPermissions') {
      // 25/12/2026: trang "Quyền của tôi" đã gỡ; action giữ lại để trả quyền
      // đã giải quyết của người gọi (mặc định theo vai trò + ủy quyền còn hạn).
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
    } else if (action === 'profileStatus') {
      // 25/12/2026 (Đợt 5 — bắt buộc trường/lớp): trạng thái hoàn thiện hồ
      // sơ của chính người gọi + danh sách trường để chọn + lớp để chọn.
      // Học sinh được gọi action này (qua requireApprovedAnyUser) vì Rules
      // chặn học sinh đọc trực tiếp users/classes ngoài lớp mình.
      if (!canServerAction('profileStatus', profile.role)) throw new ApiError(403, 'Vai trò của bạn không xem được trạng thái hồ sơ.', 'users-units/forbidden');
      const [classes, enrollments] = await Promise.all([
        firestoreList(admin, 'classes'),
        firestoreList(admin, 'enrollments'),
      ]);
      const isStudent = profile.role === 'student';
      let myClsIds;
      if (isStudent) {
        const fromEnr = enrollments.filter((e) => e.studentUid === payload.sub && e.status === 'active').map((e) => e.classId);
        const fromUser = Array.isArray(profile.classes) ? profile.classes : [];
        myClsIds = Array.from(new Set([...fromEnr, ...fromUser].filter(Boolean)));
      } else {
        const r = await myClassIds(admin, payload.sub, scope);
        myClsIds = r.myClassIds;
      }
      const comp = profileCompleteness(profile, myClsIds);
      // Danh sách trường để chọn: các giá trị workUnit/school đã có trên
      // máy chủ (lớp + tài khoản), gộp theo chuẩn không dấu để không trùng
      // tên ("THPT Xuân Giang" vs "Xuân Giang" chỉ hiện 1 lần, lấy cách
      // viết gặp đầu tiên). Giới hạn firestoreList pageSize=200 nên danh
      // sách từ users là best-effort; lớp (42 lớp) thì đầy đủ.
      const users = await firestoreList(admin, 'users');
      const seen = new Map();
      const addSchool = (s) => { const t = cleanText(s, 120); if (!t) return; const n = normSchool(t); if (!seen.has(n)) seen.set(n, t); };
      classes.forEach((c) => addSchool(c.school));
      users.forEach((u) => { addSchool(u.workUnit); addSchool(u.school); });
      const schoolList = Array.from(seen.values()).sort((a, b) => a.localeCompare(b, 'vi'));
      const mySchool = cleanText(profile.workUnit || profile.school || '', 120);
      // Lớp để chọn: học sinh — mọi lớp (client lọc theo trường đã chọn);
      // giáo viên — lớp mình dạy + lớp trong trường mình (để chọn lớp mình
      // dạy nhưng chưa được ghi là giáo viên phụ trách).
      let pickClasses;
      if (isStudent) {
        pickClasses = classes.map((c) => ({ id: c.id, name: c.name || '', school: c.school || '', grade: c.grade || 0 }));
      } else {
        const mine = new Set(myClsIds);
        pickClasses = classes.filter((c) => mine.has(c.id) || (mySchool && c.school && normSchool(c.school) === normSchool(mySchool)))
          .map((c) => ({ id: c.id, name: c.name || '', school: c.school || '', grade: c.grade || 0, mine: mine.has(c.id) }));
      }
      result = { ok: true, needsCompletion: comp.needsCompletion, missing: comp.missing, role: profile.role, school: mySchool, classIds: myClsIds, schoolList, classes: pickClasses };
    } else if (action === 'completeProfile') {
      // 25/12/2026 (Đợt 5): tự hoàn thiện hồ sơ của chính mình (đường duy
      // nhất cho học sinh/giáo viên tự ghi trường/lớp vì Rules chặn tự sửa
      // các trường này trực tiếp). Chấp nhận cập nhật từng phần (chỉ
      // trường, chỉ lớp, hoặc cả hai); trả lại trạng thái hoàn thiện mới.
      // - Học sinh: school bắt buộc + classId bắt buộc để xong; học sinh
      //   KHÔNG tự tạo lớp — nếu trường chưa có lớp nào thì báo rõ để nhờ
      //   giáo viên/quản trị tạo lớp trước.
      // - Giáo viên: school (= workUnit, chỉ ghi được khi chưa có; đã ghi
      //   thì khóa, đổi phải liên hệ quản trị) + lớp mình dạy (chọn từ lớp
      //   trong trường mình hoặc tạo mới ngay trong màn hình, loại
      //   bomon/onthi; lớp chính khóa cần quản trị duyệt nên không tạo ở đây).
      if (!canServerAction('completeProfile', profile.role)) throw new ApiError(403, 'Vai trò của bạn không hoàn thiện được hồ sơ ở đây.', 'users-units/forbidden');
      const school = cleanText(body.school, 120);
      const classId = cleanId(body.classId, 80);
      const classIds = Array.isArray(body.classIds) ? body.classIds.map((c) => cleanId(c, 80)).filter(Boolean) : [];
      const newClass = isObject(body.newClass) ? body.newClass : null;
      const isStudent = profile.role === 'student';
      // 26/12/2026 (thêm Giới tính HS): học sinh tự ghi giới tính của mình
      // (không bắt buộc — chỉ nhận khi có, sai thì 400, không chặn hoàn
      // thiện trường/lớp; cập nhật chỉ-giới-tính cũng được chấp nhận).
      // Giáo viên không có trường này.
      const gender = isStudent ? cleanGender(body.gender) : '';
      if (gender === null) throw new ApiError(400, 'Giới tính không hợp lệ (chỉ Nam hoặc Nữ).', 'users-units/invalid');
      if (!school && !classId && !classIds.length && !newClass && !gender) throw new ApiError(400, 'Chưa có thông tin để hoàn thiện.', 'users-units/invalid');
      const [classes, enrollments, assignments] = await Promise.all([
        firestoreList(admin, 'classes'),
        firestoreList(admin, 'enrollments'),
        firestoreList(admin, 'teachingAssignments'),
      ]);
      let finalSchool = cleanText(profile.workUnit || profile.school || '', 120);
      let finalClassIds;
      if (isStudent) {
        const fromEnr = enrollments.filter((e) => e.studentUid === payload.sub && e.status === 'active').map((e) => e.classId);
        const fromUser = Array.isArray(profile.classes) ? profile.classes : [];
        finalClassIds = Array.from(new Set([...fromEnr, ...fromUser].filter(Boolean)));
      } else {
        const r = await myClassIds(admin, payload.sub, scope);
        finalClassIds = r.myClassIds.slice();
      }
      const writes = [];
      const now = Date.now();
      if (school) {
        // Trường đã ghi thì khóa (D1 giáo viên / D3 học sinh): khác chuẩn
        // không dấu với giá trị cũ thì chặn, báo rõ trường nào thiếu.
        if (finalSchool && normSchool(finalSchool) !== normSchool(school)) {
          throw new ApiError(400, isStudent ? 'Trường học đã ghi, không đổi được — liên hệ giáo viên hoặc quản trị.' : 'Đơn vị công tác đã ghi, không đổi được — liên hệ quản trị hệ thống.', 'users-units/forbidden');
        }
        finalSchool = school;
        writes.push(updateWrite(admin, `users/${payload.sub}`, isStudent ? { school: finalSchool } : { workUnit: finalSchool }, { updateMask: { fieldPaths: isStudent ? ['school'] : ['workUnit'] } }));
      }
      // 26/12/2026 (thêm Giới tính HS): học sinh tự ghi giới tính (chỉ khi
      // có giá trị; không bắt buộc nên '' = không đổi).
      if (gender && isStudent) {
        writes.push(updateWrite(admin, `users/${payload.sub}`, { gender }, { updateMask: { fieldPaths: ['gender'] } }));
      }
      if (isStudent) {
        if (classId) {
          const cls = classes.find((c) => c.id === classId);
          if (!cls) throw new ApiError(404, 'Không tìm thấy lớp đã chọn.', 'users-units/not-found');
          const clsSchool = cleanText(cls.school || '', 120);
          const useSchool = finalSchool || school;
          if (clsSchool && useSchool && normSchool(clsSchool) !== normSchool(useSchool)) {
            throw new ApiError(400, 'Lớp này thuộc trường khác (' + clsSchool + ').', 'users-units/forbidden');
          }
          if (!finalClassIds.includes(classId)) finalClassIds.push(classId);
          writes.push(updateWrite(admin, `users/${payload.sub}`, { classes: finalClassIds }, { updateMask: { fieldPaths: ['classes'] } }));
          const hasEnr = enrollments.some((e) => e.studentUid === payload.sub && e.classId === classId && e.status === 'active');
          if (!hasEnr) {
            const enrId = 'enr_' + now.toString(36) + Math.random().toString(36).slice(2, 6);
            writes.push(updateWrite(admin, `enrollments/${enrId}`, { id: enrId, classId, studentUid: payload.sub, status: 'active', joinedAt: now, by: payload.sub }));
          }
        } else if (!finalClassIds.length && !school) {
          // Học sinh chưa có lớp nào trong trường: không tự tạo lớp được.
          throw new ApiError(400, 'Trường này chưa có lớp nào — nhờ giáo viên hoặc quản trị tạo lớp trước, rồi quay lại chọn lớp.', 'users-units/class-required');
        }
      } else {
        // Giáo viên: lớp chọn phải tồn tại; lớp chưa có trường thì ghi
        // trường theo workUnit của giáo viên (sửa luôn "Chưa ghi trường"
        // cho lớp đó); lớp có trường khác thì chặn.
        const picked = Array.from(new Set([...classIds, ...(classId ? [classId] : [])]));
        for (const cid of picked) {
          const cls = classes.find((c) => c.id === cid);
          if (!cls) throw new ApiError(404, 'Không tìm thấy lớp ' + cid + '.', 'users-units/not-found');
          const clsSchool = cleanText(cls.school || '', 120);
          if (clsSchool && finalSchool && normSchool(clsSchool) !== normSchool(finalSchool)) {
            throw new ApiError(400, 'Lớp ' + (cls.name || cid) + ' thuộc trường khác (' + clsSchool + ').', 'users-units/forbidden');
          }
          if (!finalClassIds.includes(cid)) finalClassIds.push(cid);
          if (!clsSchool && finalSchool) {
            writes.push(updateWrite(admin, `classes/${cid}`, { school: finalSchool }, { updateMask: { fieldPaths: ['school'] } }));
          }
          const tIds = Array.isArray(cls.teacherIds) ? cls.teacherIds : [];
          if (!tIds.includes(payload.sub)) {
            writes.push(updateWrite(admin, `classes/${cid}`, { teacherIds: [...tIds, payload.sub] }, { updateMask: { fieldPaths: ['teacherIds'] } }));
          }
          const hasAsg = assignments.some((a) => a.teacherUid === payload.sub && a.classId === cid && a.status === 'active');
          if (!hasAsg) {
            const asgId = 'asg_' + now.toString(36) + Math.random().toString(36).slice(2, 6) + picked.indexOf(cid);
            writes.push(updateWrite(admin, `teachingAssignments/${asgId}`, { id: asgId, classId: cid, teacherUid: payload.sub, subject: cleanText(profile.subject, 80) || '', orgId: cls.orgId || '', status: 'active', createdAt: now }));
          }
        }
        if (newClass) {
          if (!finalSchool) throw new ApiError(400, 'Cần ghi trường trước khi tạo lớp mới.', 'users-units/school-required');
          const ncType = ['bomon', 'onthi'].includes(newClass.type) ? newClass.type : 'bomon';
          const ncName = cleanText(newClass.name, 80);
          if (!ncName) throw new ApiError(400, 'Lớp mới cần tên lớp.', 'users-units/invalid');
          // 26/12/2026 (chống trùng): lớp cùng tên + trường đã có thì DÙNG
          // LẠI lớp đó (ghi GV vào teacherIds + phân công dạy như lớp đã
          // chọn) thay vì tạo lớp mới trùng tên.
          const dupNc = findDuplicateClass(classes, ncName, finalSchool);
          if (dupNc) {
            if (!finalClassIds.includes(dupNc.id)) finalClassIds.push(dupNc.id);
            const dupTIds = Array.isArray(dupNc.teacherIds) ? dupNc.teacherIds : [];
            if (!dupTIds.includes(payload.sub)) {
              writes.push(updateWrite(admin, `classes/${dupNc.id}`, { teacherIds: [...dupTIds, payload.sub] }, { updateMask: { fieldPaths: ['teacherIds'] } }));
            }
            const dupHasAsg = assignments.some((a) => a.teacherUid === payload.sub && a.classId === dupNc.id && a.status === 'active');
            if (!dupHasAsg) {
              const dupAsgId = 'asg_' + now.toString(36) + Math.random().toString(36).slice(2, 6) + 'n';
              writes.push(updateWrite(admin, `teachingAssignments/${dupAsgId}`, { id: dupAsgId, classId: dupNc.id, teacherUid: payload.sub, subject: cleanText(newClass.subject, 80) || cleanText(profile.subject, 80) || 'Toán', orgId: dupNc.orgId || '', status: 'active', createdAt: now }));
            }
          } else {
          const nc = cleanClass({ name: ncName, grade: cleanNumber(newClass.grade, 10), type: ncType, subject: cleanText(newClass.subject, 80) || cleanText(profile.subject, 80) || 'Toán', school: finalSchool, ownerId: payload.sub, homeroomUid: payload.sub, teacherIds: [payload.sub] }, payload.sub);
          writes.push(updateWrite(admin, `classes/${nc.id}`, nc));
          const asgId = 'asg_' + now.toString(36) + Math.random().toString(36).slice(2, 6) + 'n';
          writes.push(updateWrite(admin, `teachingAssignments/${asgId}`, { id: asgId, classId: nc.id, teacherUid: payload.sub, subject: nc.subject || '', orgId: '', status: 'active', createdAt: now }));
          finalClassIds.push(nc.id);
          }
        }
      }
      if (writes.length) await firestoreCommit(admin, writes);
      const comp = profileCompleteness({ role: profile.role, workUnit: isStudent ? '' : finalSchool, school: isStudent ? finalSchool : '' }, finalClassIds);
      try {
        await writeAudit(admin, { actorUid: payload.sub, action: 'profile.complete', target: payload.sub, orgId: '', before: null, after: { school: finalSchool, classIds: finalClassIds, missing: comp.missing } });
      } catch (e) { /* audit lỗi không chặn hoàn thiện hồ sơ */ }
      result = { ok: true, needsCompletion: comp.needsCompletion, missing: comp.missing, school: finalSchool, classIds: finalClassIds };
    } else if (action === 'setClassSchool') {
      // 25/12/2026 (Đợt 5): ghi trường cho 1 lớp bằng 1 cú bấm (trang chi
      // tiết lớp / màn hình hoàn thiện). Giáo viên chỉ ghi được trường theo
      // workUnit của mình cho lớp mình phụ trách; quản trị ghi mọi lớp.
      if (!canServerAction('setClassSchool', profile.role)) throw new ApiError(403, 'Vai trò của bạn không ghi được trường cho lớp.', 'users-units/forbidden');
      const classId = cleanId(body.classId, 80);
      const school = cleanText(body.school, 120);
      if (!classId || !school) throw new ApiError(400, 'Cần lớp và trường học.', 'users-units/invalid');
      const cls = await firestoreGet(admin, `classes/${classId}`);
      if (!cls) throw new ApiError(404, 'Không tìm thấy lớp.', 'users-units/not-found');
      const isManager = UU_ADMIN_ROLE_SET.has(profile.role);
      if (!isManager) {
        const { myClassIds: mine } = await myClassIds(admin, payload.sub, scope);
        if (!mine.includes(classId)) throw new ApiError(403, 'Bạn không phụ trách lớp này.', 'users-units/forbidden');
        const mySchool = cleanText(profile.workUnit || profile.school || '', 120);
        if (!mySchool || normSchool(mySchool) !== normSchool(school)) {
          throw new ApiError(403, 'Chỉ ghi được trường theo Đơn vị công tác của bạn' + (mySchool ? ' (' + mySchool + ')' : ' (bạn chưa ghi trường)') + '.', 'users-units/forbidden');
        }
      }
      await firestoreCommit(admin, [updateWrite(admin, `classes/${classId}`, { school }, { updateMask: { fieldPaths: ['school'] } })]);
      await writeAudit(admin, { actorUid: payload.sub, action: 'class.set-school', target: classId, orgId: '', before: { school: cls.school || '' }, after: { school } });
      result = { ok: true, class: { id: classId, name: cls.name || '', school } };
    } else if (action === 'renameClass') {
      // 26/12/2026 (quy tắc không xóa lớp trên Firebase): đổi tên là cách
      // dẹp lớp đúng quy tắc — nút "Đổi tên lớp" ở trang chi tiết lớp.
      // Quản trị đổi tên mọi lớp; giáo viên chỉ lớp mình phụ trách
      // (myClassIds). Tên mới không được trùng tên + trường với lớp khác
      // (trừ chính nó) để không sinh nhóm trùng mới.
      if (!canServerAction('renameClass', profile.role)) throw new ApiError(403, 'Vai trò của bạn không đổi được tên lớp.', 'users-units/forbidden');
      const classId = cleanId(body.classId, 80);
      const newName = cleanText(body.name, 80);
      if (!classId || !newName) throw new ApiError(400, 'Cần lớp và tên mới.', 'users-units/invalid');
      const cls = await firestoreGet(admin, `classes/${classId}`);
      if (!cls) throw new ApiError(404, 'Không tìm thấy lớp.', 'users-units/not-found');
      const isManager = UU_ADMIN_ROLE_SET.has(profile.role);
      if (!isManager) {
        const { myClassIds: mine } = await myClassIds(admin, payload.sub, scope);
        if (!mine.includes(classId)) throw new ApiError(403, 'Bạn không phụ trách lớp này.', 'users-units/forbidden');
      }
      if (newName !== (cls.name || '')) {
        const classes = await firestoreList(admin, 'classes');
        const dup = findDuplicateClass(classes, newName, cls.school || '', classId);
        if (dup) throw new ApiError(400, 'Đã có lớp “' + dup.name + '”' + (cls.school ? ' ở ' + cls.school : '') + ' — chọn tên khác.', 'users-units/class-exists');
      }
      await firestoreCommit(admin, [updateWrite(admin, `classes/${classId}`, { name: newName }, { updateMask: { fieldPaths: ['name'] } })]);
      await writeAudit(admin, { actorUid: payload.sub, action: 'class.rename', target: classId, orgId: '', before: { name: cls.name || '' }, after: { name: newName } });
      result = { ok: true, class: { id: classId, name: newName } };
    } else if (action === 'mergeClasses') {
      // 26/12/2026: gộp lớp trùng tên — CHỈ quản trị hệ thống. Chloe chọn
      // lớp giữ cho từng nhóm ở công cụ trong app; máy chủ không tự chọn.
      // Chuyển enrollments + phân công + giao bài + tài khoản sang id giữ;
      // lớp thừa được GIỮ LẠI, đổi tên đánh dấu đã gộp và gỡ hết học sinh
      // (KHÔNG xóa tài liệu lớp trên Firebase), ghi audit. Chỉ chạy khi
      // admin gọi với keepId + mergeIds cụ thể — không gộp tự động.
      if (!canServerAction('mergeClasses', profile.role)) {
        throw new ApiError(403, 'Chỉ quản trị hệ thống gộp được lớp trùng.', 'users-units/forbidden');
      }
      const keepId = cleanId(body.keepId, 80);
      const mergeIds = (Array.isArray(body.mergeIds) ? body.mergeIds : []).map((x) => cleanId(x, 80)).filter(Boolean);
      if (!keepId || !mergeIds.length) throw new ApiError(400, 'Cần lớp giữ và ít nhất 1 lớp cần gộp.', 'users-units/invalid');
      if (mergeIds.indexOf(keepId) >= 0) throw new ApiError(400, 'Lớp giữ không nằm trong danh sách gộp.', 'users-units/invalid');
      const mClasses = await firestoreList(admin, 'classes');
      const mEnrollments = await firestoreList(admin, 'enrollments');
      const mAssignments = await firestoreList(admin, 'teachingAssignments');
      let mExamAssignments = [];
      try { mExamAssignments = await firestoreList(admin, 'examAssignments'); } catch (_) { mExamAssignments = []; }
      const mUsers = await firestoreList(admin, 'users');
      let plan;
      try {
        plan = planClassMerge({ classes: mClasses, enrollments: mEnrollments, teachingAssignments: mAssignments, examAssignments: mExamAssignments, users: mUsers }, keepId, mergeIds);
      } catch (e) {
        throw new ApiError(400, e.message || 'Không gộp được lớp.', 'users-units/invalid');
      }
      // GIỚI HẠN: firestoreList lấy tối đa 200 tài liệu/collection — trên
      // 200 lớp/HS thì gộp có thể sót tham chiếu ngoài 200 dòng đầu.
      const mWrites = plan.ops.map((op) => {
        if (op.kind === 'delete') return deleteWrite(admin, op.path);
        return updateWrite(admin, op.path, op.fields, op.updateMask ? { updateMask: { fieldPaths: op.updateMask } } : {});
      });
      await firestoreCommit(admin, mWrites);
      const keptCls = mClasses.find((c) => c.id === keepId) || { id: keepId };
      try {
        await writeAudit(admin, { actorUid: payload.sub, action: 'class.merge', target: keepId, orgId: '', before: { mergedIds: mergeIds }, after: { name: keptCls.name || '', moved: plan.summary } });
      } catch (e) { /* audit lỗi không chặn gộp lớp */ }
      result = { ok: true, kept: { id: keepId, name: keptCls.name || '', school: keptCls.school || '' }, mergedIds: mergeIds, renamed: plan.summary.renamed, moved: plan.summary };
    } else if (action === 'deleteClasses') {
      // 26/12/2026: xóa lớp — CHỈ quản trị hệ thống, CHỈ theo chốt reset
      // của Chloe lúc 13:12 (xóa hết 8 lớp để tạo mới lại). Bỏ quy tắc
      // "không xóa tài liệu lớp trên Firebase" CHỈ cho đợt này; thao tác
      // thường ngày (gộp lớp, shim) vẫn giữ quy tắc đó và web không có nút
      // xóa lớp. Bên gọi liệt kê từng id cụ thể — KHÔNG có cờ xóa tất cả.
      // Mỗi lớp: đọc doc trước (trả về làm backup), xóa doc classes/{id},
      // dọn enrollments + teachingAssignments trỏ tới nó, gỡ classId khỏi
      // users.classes và examAssignments.classIds. KHÔNG xóa tài khoản nào.
      // Một lớp lỗi thì vào skipped, các lớp khác vẫn xóa. Audit: 1 mục
      // tổng + 1 mục/lớp vào auditLogs.
      if (!canServerAction('deleteClasses', profile.role)) {
        throw new ApiError(403, 'Chỉ quản trị hệ thống xóa được lớp.', 'users-units/forbidden');
      }
      const classIds = (Array.isArray(body.classIds) ? body.classIds : []).map((x) => cleanId(x, 80)).filter(Boolean);
      if (!classIds.length || classIds.length > 200) throw new ApiError(400, 'Chọn từ 1 đến 200 lớp mỗi lần.', 'users-units/invalid');
      // GIỚI HẠN: firestoreList lấy tối đa 200 tài liệu/collection — trên
      // 200 lớp/HS thì xóa có thể sót tham chiếu ngoài 200 dòng đầu (cùng
      // giới hạn đã ghi ở mergeClasses).
      const dEnrollments = await firestoreList(admin, 'enrollments');
      const dAssignments = await firestoreList(admin, 'teachingAssignments');
      let dExamAssignments = [];
      try { dExamAssignments = await firestoreList(admin, 'examAssignments'); } catch (_) { dExamAssignments = []; }
      const dUsers = await firestoreList(admin, 'users');
      const delRes = await runDeleteClasses({ admin, classIds, enrollments: dEnrollments, teachingAssignments: dAssignments, examAssignments: dExamAssignments, users: dUsers });
      try {
        await writeAudit(admin, { actorUid: payload.sub, action: 'classes.bulk-delete', target: delRes.deleted.map((d) => d.id).join(','), orgId: '', before: null, after: { count: delRes.deleted.length, deleted: delRes.deleted.map((d) => ({ id: d.id, name: d.name, school: d.school })), skipped: delRes.skipped.length } });
        for (const d of delRes.deleted) {
          await writeAudit(admin, { actorUid: payload.sub, action: 'class.delete', target: d.id, orgId: '', before: { name: d.name, school: d.school }, after: { status: 'deleted' } });
        }
      } catch (e) { /* audit lỗi không chặn kết quả xóa */ }
      result = { ok: true, deleted: delRes.deleted, skipped: delRes.skipped, backup: delRes.backup };
    } else if (action === 'bulkDeleteAccounts') {
      // 23:45 ngày 25/12/2026: xóa hàng loạt tài khoản (tối đa 200/lần).
      // - Quản trị: mọi tài khoản TRỪ tài khoản Quản trị hệ thống (chặn
      //   cứng cả yêu cầu chứa admin: 403 toàn bộ yêu cầu).
      // - Giáo viên: chỉ học sinh trong lớp/trường của mình.
      // - Mỗi tài khoản bị xóa: users → status 'deleted' (mềm, như
      //   adminDeleteUser), xóa alias usernames, gỡ khỏi lớp, hủy
      //   enrollments. Tài khoản Auth KHÔNG xóa được ở đây (cần Admin SDK
      //   — giới hạn đã biết); tài khoản đã xóa không đăng nhập được vì
      //   status 'deleted'.
      // - Audit: 1 mục tổng + 1 mục/tài khoản vào collection auditLogs để
      //   truy vết sau này (sự cố 09/12: nhật ký khi đó không hiển thị
      //   hoạt động nên mọi thao tác hàng loạt đều phải ghi audit).
      if (!canServerAction('bulkDeleteAccounts', profile.role)) throw new ApiError(403, 'Bạn không có quyền xóa tài khoản hàng loạt.', 'users-units/forbidden');
      const uids = Array.isArray(body.uids) ? body.uids.map((u) => cleanId(u, 120)).filter(Boolean) : [];
      if (!uids.length || uids.length > 200) throw new ApiError(400, 'Chọn từ 1 đến 200 tài khoản mỗi lần.', 'users-units/invalid');
      const isManager = UU_ADMIN_ROLE_SET.has(profile.role);
      const { myClassIds: mine } = await myClassIds(admin, payload.sub, scope);
      const mySchool = cleanText(profile.workUnit || profile.school || '', 120);
      const targets = [];
      for (const uid of uids) {
        // 26/12/2026: lỗi đọc 1 tài khoản không sập cả đợt — ghi lại để
        // runBulkDelete bỏ qua kèm lý do (kiểu sửa 502 ngày 26/12).
        let t = null;
        try {
          t = await firestoreGet(admin, `users/${uid}`);
        } catch (e) {
          targets.push({ uid, readError: ((e && e.message) || e) + '' });
          continue;
        }
        targets.push(t ? Object.assign({}, t, { uid: t.id || uid }) : { uid, missing: true });
      }
      if (targets.some((t) => !t.missing && (t.role === 'admin' || t.role === 'sysadmin'))) {
        throw new ApiError(403, 'Danh sách chứa tài khoản Quản trị hệ thống — tài khoản Quản trị hệ thống không bao giờ xóa được hàng loạt.', 'users-units/delete-admin');
      }
      const classes = await firestoreList(admin, 'classes');
      const enrollments = await firestoreList(admin, 'enrollments');
      // 26/12/2026 (sửa 502): vòng xóa tách ra runBulkDelete — một tài khoản
      // lỗi commit thì vào skipped, các tài khoản khác vẫn xóa tiếp.
      const { deleted, skipped } = await runBulkDelete({ admin, targets, classes, enrollments, isManager, mine, mySchool, actorUid: payload.sub });
      try {
        await writeAudit(admin, { actorUid: payload.sub, action: 'accounts.bulk-delete', target: deleted.map((d) => d.uid).join(','), orgId: '', before: null, after: { count: deleted.length, deleted: deleted.map((d) => ({ uid: d.uid, username: d.username, role: d.role })), skipped: skipped.length } });
        for (const d of deleted) {
          await writeAudit(admin, { actorUid: payload.sub, action: 'account.delete', target: d.uid, orgId: '', before: { username: d.username, role: d.role }, after: { status: 'deleted' } });
        }
      } catch (e) { /* audit lỗi không chặn kết quả xóa */ }
      result = { ok: true, deleted, skipped };
    } else if (action === 'bulkUpdateAccounts') {
      // 23:45 ngày 25/12/2026: sửa hàng loạt các trường cho phép (chỉ
      // school + classId). Quản trị sửa mọi tài khoản (trừ admin); giáo
      // viên chỉ chuyển lớp cho học sinh trong lớp/trường mình (không sửa
      // được trường — trường cố định theo workUnit). Chuyển lớp = thay
      // classes + enrollments + studentIds của lớp cũ/mới. Audit 1 mục
      // tổng + 1 mục/tài khoản vào auditLogs.
      if (!canServerAction('bulkUpdateAccounts', profile.role)) throw new ApiError(403, 'Bạn không có quyền sửa tài khoản hàng loạt.', 'users-units/forbidden');
      const patchCheck = validateBulkUpdatePatch(body.patch, profile.role);
      if (!patchCheck.ok) throw new ApiError(400, patchCheck.error, 'users-units/invalid');
      const patch = body.patch;
      const uids = Array.isArray(body.uids) ? body.uids.map((u) => cleanId(u, 120)).filter(Boolean) : [];
      if (!uids.length || uids.length > 200) throw new ApiError(400, 'Chọn từ 1 đến 200 tài khoản mỗi lần.', 'users-units/invalid');
      const isManager = UU_ADMIN_ROLE_SET.has(profile.role);
      const { myClassIds: mine } = await myClassIds(admin, payload.sub, scope);
      const mySchool = cleanText(profile.workUnit || profile.school || '', 120);
      let targetClass = null;
      if (patch.classId) {
        targetClass = await firestoreGet(admin, `classes/${patch.classId}`);
        if (!targetClass) throw new ApiError(404, 'Không tìm thấy lớp đích.', 'users-units/not-found');
        if (!isManager && !mine.includes(patch.classId)) throw new ApiError(403, 'Lớp đích không phải lớp bạn phụ trách.', 'users-units/forbidden');
        const tcSchool = cleanText(targetClass.school || '', 120);
        if (!isManager && tcSchool && mySchool && normSchool(tcSchool) !== normSchool(mySchool)) throw new ApiError(403, 'Lớp đích thuộc trường khác (' + tcSchool + ').', 'users-units/forbidden');
      }
      const classes = await firestoreList(admin, 'classes');
      const enrollments = await firestoreList(admin, 'enrollments');
      // 26/12/2026 (sửa "không sửa được hàng loạt"): vòng sửa tách ra
      // runBulkUpdate — một tài khoản lỗi thì vào skipped kèm lý do +
      // tên bước, các tài khoản khác vẫn sửa tiếp (trước đây
      // await firestoreCommit trần trong vòng lặp nên 1 tài khoản lỗi
      // là cả đợt 502, cùng kiểu lỗi đã sửa ở bulkDeleteAccounts).
      const targets = [];
      for (const uid of uids) {
        let t = null;
        try {
          t = await firestoreGet(admin, `users/${uid}`);
        } catch (e) {
          targets.push({ uid, readError: ((e && e.message) || e) + '' });
          continue;
        }
        targets.push(t ? Object.assign({}, t, { uid: t.id || uid }) : { uid, missing: true });
      }
      const { updated, skipped } = await runBulkUpdate({
        admin, targets, classes, enrollments, patch, isManager, mine, mySchool, actorUid: payload.sub,
        auditFn: async (t, before, after) => {
          try { await writeAudit(admin, { actorUid: payload.sub, action: 'account.bulk-update', target: t.uid, orgId: '', before, after }); } catch (e) { /* audit lỗi không chặn */ }
        },
      });
      try {
        await writeAudit(admin, { actorUid: payload.sub, action: 'accounts.bulk-update', target: updated.map((d) => d.uid).join(','), orgId: '', before: null, after: { count: updated.length, patch, skipped: skipped.length } });
      } catch (e) { /* audit lỗi không chặn */ }
      result = { ok: true, updated, skipped };
    } else if (action === 'updateAccount') {
      // 26/12/2026 (sửa "không sửa được tài khoản"): sửa 1 tài khoản qua
      // server — trước đây sửa 1 chỉ có đường client adminUpdateUser
      // (Rules chặn với tài khoản do server tạo vì validUserShape, và
      // shim chỉ truyền name/role/status/unitId nên trường/lớp bị mất
      // im lặng). Giáo viên sửa học sinh lớp mình (tên, ngày sinh, mã
      // HS, liên hệ…); đổi lớp/trạng thái/vai trò chỉ quản trị. Đổi lớp
      // đồng bộ enrollments + studentIds như bulkUpdateAccounts.
      if (!canServerAction('updateAccount', profile.role)) throw new ApiError(403, 'Bạn không có quyền sửa tài khoản.', 'users-units/forbidden');
      const updUid = cleanId(body.uid, 120);
      if (!updUid) throw new ApiError(400, 'Thiếu mã tài khoản.', 'users-units/invalid');
      const updTarget = await firestoreGet(admin, `users/${updUid}`);
      if (!updTarget) throw new ApiError(404, 'Không tìm thấy tài khoản.', 'users-units/not-found');
      const updT = Object.assign({}, updTarget, { uid: updTarget.id || updUid });
      const updIsManager = UU_ADMIN_ROLE_SET.has(profile.role);
      const updPatchCheck = validateUpdateAccountPatch(body.patch, profile.role, updT.role);
      if (!updPatchCheck.ok) throw new ApiError(400, updPatchCheck.error, 'users-units/invalid');
      const updPatch = body.patch;
      const updMySchool = cleanText(profile.workUnit || profile.school || '', 120);
      if (!updIsManager) {
        if (updT.role !== 'student') throw new ApiError(403, 'Giáo viên chỉ sửa được tài khoản học sinh.', 'users-units/forbidden');
        const { myClassIds: updMine } = await myClassIds(admin, payload.sub, scope);
        const updEnrollments0 = await firestoreList(admin, 'enrollments');
        const updInMyClass = (Array.isArray(updT.classes) ? updT.classes : []).some((c) => updMine.includes(c))
          || updEnrollments0.some((e) => e.studentUid === updT.uid && e.status === 'active' && updMine.includes(e.classId));
        if (!updInMyClass) throw new ApiError(403, 'Học sinh không thuộc lớp bạn phụ trách.', 'users-units/forbidden');
        if (updPatch.classes) {
          for (const cid of updPatch.classes) {
            if (!updMine.includes(cid)) throw new ApiError(403, 'Lớp mới không phải lớp bạn phụ trách.', 'users-units/forbidden');
          }
        }
        await requireTeacherPerm('student.edit', (Array.isArray(updT.classes) && updT.classes[0]) ? { type: 'class', id: updT.classes[0], orgId: updT.orgId || '' } : null);
      }
      const updClasses = await firestoreList(admin, 'classes');
      const updEnrollments = await firestoreList(admin, 'enrollments');
      const updWrites = [];
      const updBefore = { name: updT.name || '', school: updT.school || updT.workUnit || '', classes: Array.isArray(updT.classes) ? updT.classes.slice() : [], status: updT.status || '' };
      const updAfter = {};
      const updSet = (field, value) => {
        updWrites.push(updateWrite(admin, `users/${updUid}`, { [field]: value }, { updateMask: [field] }));
        updAfter[field] = value;
      };
      if (updPatch.name !== undefined) updSet('name', cleanText(updPatch.name, 120));
      if (updPatch.dob !== undefined) updSet('dob', cleanText(updPatch.dob, 40));
      if (updPatch.gender !== undefined) updSet('gender', cleanGender(updPatch.gender));
      if (updPatch.studentCode !== undefined) updSet('studentCode', cleanText(updPatch.studentCode, 40));
      if (updPatch.email !== undefined) updSet('email', cleanText(updPatch.email, 120));
      if (updPatch.phone !== undefined) updSet('phone', cleanText(updPatch.phone, 40));
      if (updPatch.parentContact !== undefined) updSet('parentContact', cleanText(updPatch.parentContact, 120));
      if (updPatch.school !== undefined) {
        const updNs = cleanText(updPatch.school, 120);
        updSet(updT.role === 'student' ? 'school' : 'workUnit', updNs);
      }
      if (updPatch.workUnit !== undefined && updT.role !== 'student') updSet('workUnit', cleanText(updPatch.workUnit, 120));
      if (updPatch.status !== undefined) updSet('status', updPatch.status);
      if (updPatch.role !== undefined) updSet('role', updPatch.role);
      if (updPatch.classes !== undefined) {
        const updNewClasses = updPatch.classes.map((c) => cleanId(c, 80)).filter(Boolean);
        for (const cid of updNewClasses) {
          const updCc = updClasses.find((x) => x.id === cid);
          if (!updCc) throw new ApiError(404, 'Không tìm thấy lớp ' + cid + '.', 'users-units/not-found');
          if (!updIsManager) {
            const updCcSchool = cleanText(updCc.school || '', 120);
            if (updCcSchool && updMySchool && normSchool(updCcSchool) !== normSchool(updMySchool)) throw new ApiError(403, 'Lớp ' + (updCc.name || cid) + ' thuộc trường khác (' + updCcSchool + ').', 'users-units/forbidden');
          }
        }
        updWrites.push(updateWrite(admin, `users/${updUid}`, { classes: updNewClasses }, { updateMask: ['classes'] }));
        updAfter.classes = updNewClasses;
        const updOldActive = updEnrollments.filter((e) => e.studentUid === updUid && e.status === 'active');
        updOldActive.forEach((e) => {
          if (updNewClasses.indexOf(e.classId) < 0) updWrites.push(updateWrite(admin, `enrollments/${e.id}`, { status: 'deleted' }, { updateMask: ['status'] }));
        });
        updNewClasses.forEach((cid, idx) => {
          if (!updOldActive.some((e) => e.classId === cid)) {
            const updEnrId = 'enr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + idx;
            updWrites.push(updateWrite(admin, `enrollments/${updEnrId}`, { id: updEnrId, classId: cid, studentUid: updUid, status: 'active', joinedAt: Date.now(), by: payload.sub }));
          }
        });
        updClasses.forEach((c) => {
          const updSIds = (c.studentIds || []).filter((x) => x !== updUid);
          if (updNewClasses.indexOf(c.id) >= 0 && !updSIds.includes(updUid)) updSIds.push(updUid);
          if (updSIds.length !== (c.studentIds || []).length || (updNewClasses.indexOf(c.id) >= 0 && !(c.studentIds || []).includes(updUid))) {
            updWrites.push(updateWrite(admin, `classes/${c.id}`, { studentIds: updSIds }, { updateMask: ['studentIds'] }));
          }
        });
      }
      if (!updWrites.length) throw new ApiError(400, 'Chưa chọn trường nào để sửa.', 'users-units/invalid');
      try {
        await firestoreCommit(admin, updWrites, 'commit sửa tài khoản ' + updUid);
      } catch (e) {
        throw new ApiError(502, 'Không lưu được thay đổi ở bước ghi tài khoản (' + ((e && e.message) || e) + '). Hãy thử lại.', 'users-units/save-failed');
      }
      try { await writeAudit(admin, { actorUid: payload.sub, action: 'account.update', target: updUid, orgId: updT.orgId || '', before: updBefore, after: updAfter }); } catch (e) { /* audit lỗi không chặn */ }
      result = { ok: true, account: { uid: updUid, username: updT.username || '', name: updPatch.name !== undefined ? cleanText(updPatch.name, 120) : (updT.name || ''), role: updPatch.role !== undefined ? updPatch.role : updT.role } };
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
module.exports.findDuplicateClass = findDuplicateClass;
module.exports.planClassMerge = planClassMerge;
module.exports.mergedClassName = mergedClassName;
module.exports.cleanGradebook = cleanGradebook;
module.exports.genTempPassword = genTempPassword;
module.exports.mapMainRole = mapMainRole;
module.exports.canServerAction = canServerAction;
module.exports.cleanUsername = cleanUsername;
module.exports.cleanGender = cleanGender; // 26/12/2026 (thêm Giới tính HS)
module.exports.normSchool = normSchool;
module.exports.uuFindDuplicateStudent = uuFindDuplicateStudent;
module.exports.uuDuplicateMessage = uuDuplicateMessage;
module.exports.filterListAccounts = filterListAccounts;
module.exports.publicAccountItem = publicAccountItem;
module.exports.myScope = myScope; // 25/12/2026 (Đợt 4): test school trong scope
// Bắt buộc trường/lớp + xóa/sửa hàng loạt (25/12/2026, Đợt 5).
module.exports.profileCompleteness = profileCompleteness;
module.exports.validateBulkDelete = validateBulkDelete;
module.exports.bulkDeleteTargetWrites = bulkDeleteTargetWrites;
module.exports.runBulkDelete = runBulkDelete;
// Xóa lớp (26/12/2026 — đợt reset theo chốt của Chloe 13:12).
module.exports.deleteClassTargetWrites = deleteClassTargetWrites;
module.exports.runDeleteClasses = runDeleteClasses;
module.exports.firestoreList = firestoreList;
module.exports.validateBulkUpdatePatch = validateBulkUpdatePatch;
module.exports.deleteWrite = deleteWrite;
// Sửa tài khoản (26/12/2026 — sửa "không sửa/xóa được tài khoản").
module.exports.updateWrite = updateWrite;
module.exports.bulkUpdateTargetWrites = bulkUpdateTargetWrites;
module.exports.runBulkUpdate = runBulkUpdate;
module.exports.validateUpdateAccountPatch = validateUpdateAccountPatch;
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
// Trạng thái học sinh (25/12/2026).
module.exports.vnDayId = vnDayId;
module.exports.firestoreMs = firestoreMs;
module.exports.calcLoginStatus = calcLoginStatus;
module.exports.calcAssignmentStatus = calcAssignmentStatus;
module.exports.buildStudentStatusRow = buildStudentStatusRow;
module.exports.summarizeStudentStatus = summarizeStudentStatus;
module.exports.assembleStudentStatus = assembleStudentStatus;
module.exports.STUDENT_STATUS_CACHE_TTL_MS = STUDENT_STATUS_CACHE_TTL_MS;
