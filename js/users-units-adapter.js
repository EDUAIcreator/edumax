// EduMax — Adapter client cho phân hệ Người dùng
// (BẢN NHÁP — chưa gắn vào file thật)
// 25/12/2026: phân hệ Đơn vị đã gỡ — bỏ các hàm chỉ phục vụ đơn vị
// (checkScope, createOrg, updateOrg, deleteOrg, assignTeacherToOrg,
// getTeacherPolicy, saveTeacherPolicy); listClasses/getAudit không còn
// lọc theo đơn vị.
// window.EduMaxUsersUnits = {callApi, myState, listClasses, createClass,
//   listClassStudents, loadStudentStatus, loadStudentStatusSummary,
//   assignTeacher, saveGradebook, reissuePassword, getAudit}
// Lấy Firebase ID token từ FB hiện có nếu có (window.__fbGetToken nếu tồn
// tại); nếu không, fetch với header Authorization rỗng và API trả 401
// thân thiện. Khi API chưa deploy, các hàm trả {ok:false,
// code:'api/not-deployed', local:true} để UI dùng dữ liệu cục bộ
// (localStorage UU_KEY qua part0-helpers.js).
// Quy tắc: KHÔNG log token/mật khẩu; mật khẩu tạm chỉ hiện 1 lần rồi quên
// (uuTempPwSave — sessionStorage, hết hạn 30 phút).

(function () {
  var API_URL = '/api/users-units';
  var BRAND = '#b5121b';

  function notDeployed() {
    return { ok: false, code: 'api/not-deployed', local: true, message: 'API người dùng – đơn vị chưa triển khai. Đang dùng dữ liệu cục bộ.' };
  }

  // Lấy ID token (17/12/2026 — sửa lỗi 401: trước đây chỉ đọc
  // window.__fbGetToken mà hàm này không được định nghĩa ở đâu cả, nên mọi
  // lệnh gọi server đều gửi token rỗng và bị 401).
  // Ưu tiên window.__fbGetToken nếu app đã định nghĩa; nếu chưa có thì lấy
  // trực tiếp từ Firebase Auth của app chính qua
  // window.EduMaxFirebase.getSession().user.getIdToken() (user là đối tượng
  // Firebase Auth thật, xem files/js/firebase-adapter.js).
  async function getIdToken() {
    try {
      if (typeof window !== 'undefined' && typeof window.__fbGetToken === 'function') {
        var t = await window.__fbGetToken();
        if (t) return String(t);
      }
    } catch (e) { /* token lỗi/hết hạn: thử đường EduMaxFirebase bên dưới */ }
    try {
      if (typeof window !== 'undefined' && window.EduMaxFirebase && typeof window.EduMaxFirebase.getSession === 'function') {
        var s = window.EduMaxFirebase.getSession();
        var u = s && s.user;
        if (u && typeof u.getIdToken === 'function') {
          var t2 = await u.getIdToken();
          if (t2) return String(t2);
        }
      }
    } catch (e) { /* chưa đăng nhập hoặc token hết hạn */ }
    return '';
  }

  async function callApi(action, payload) {
    var token = await getIdToken();
    // Chưa đăng nhập thì báo rõ ngay, không gửi token rỗng để server trả
    // 401 chung chung — UI hiện đúng "Hãy đăng nhập lại" thay vì im lặng
    // dùng dữ liệu cục bộ rồi tưởng đã lưu lên máy chủ.
    if (!token) return { ok: false, code: 'users-units/not-signed-in', message: 'Bạn chưa đăng nhập. Hãy đăng nhập lại.' };
    var res;
    try {
      res = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? 'Bearer ' + token : '',
        },
        body: JSON.stringify(Object.assign({}, payload || {}, { action: action })),
      });
    } catch (e) {
      // Không tới được API (chưa deploy / mạng lỗi): fallback local.
      return notDeployed();
    }
    if (res.status === 404 || res.status === 405) return notDeployed();
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!data || typeof data !== 'object') return notDeployed();
    return data;
  }

  // Trạng thái Người dùng của người gọi (25/12/2026: không còn đơn vị/
  // membership — chỉ trả ủy quyền, yêu cầu quyền và lớp của người gọi).
  async function myState() {
    return callApi('myState', {});
  }

  // Lớp của người gọi (quản trị: mọi lớp; giáo viên: lớp mình phụ trách).
  async function listClasses() {
    return callApi('listClasses', {});
  }

  async function createClass(cls) {
    return callApi('createClass', { class: cls });
  }

  // Tạo tài khoản học sinh của lớp mình (giáo viên/quản trị; server kiểm tra
  // phạm vi + lớp phụ trách). Trả mật khẩu tạm 1 lần (lưu sessionStorage).
  async function createStudent(student) {
    var out = await callApi('createStudent', { student: student });
    if (out && out.ok && out.tempPassword) {
      try {
        if (typeof uuTempPwSave === 'function') uuTempPwSave(out.student.username || student.username, out.tempPassword);
      } catch (e) { /* bỏ qua */ }
    }
    return out;
  }

  // Tạo tài khoản giáo viên (chỉ quản trị; server kiểm tra workUnit bắt
  // buộc + phạm vi lớp được gán). Trả mật khẩu tạm 1 lần (lưu
  // sessionStorage). 26/12/2026: thêm để shim __fbSave tạo GV qua server
  // thay vì adapter client (Rules chặn).
  async function createTeacher(teacher) {
    var out = await callApi('createTeacher', { teacher: teacher });
    if (out && out.ok && out.tempPassword) {
      try {
        if (typeof uuTempPwSave === 'function') uuTempPwSave(out.teacher.username || teacher.username, out.tempPassword);
      } catch (e) { /* bỏ qua */ }
    }
    return out;
  }

  // Nhập hàng loạt học sinh lên server (25/12/2026, Đợt 3): tối đa 100
  // dòng/lần; mỗi dòng trả trạng thái riêng + mật khẩu tạm 1 lần (lưu
  // sessionStorage để phát cho học sinh).
  async function bulkCreateAccounts(rows) {
    var out = await callApi('bulkCreateAccounts', { rows: rows });
    if (out && out.ok && Array.isArray(out.results)) {
      out.results.forEach(function (r) {
        if (r && r.status === 'created' && r.tempPassword && r.username) {
          try {
            if (typeof uuTempPwSave === 'function') uuTempPwSave(r.username, r.tempPassword);
          } catch (e) { /* bỏ qua */ }
        }
      });
    }
    return out;
  }

  async function listClassStudents(classId) {
    return callApi('listClassStudents', { classId: classId });
  }

  // Trạng thái học sinh (25/12/2026): tổng hợp qua server action
  // 'studentStatus' — giáo viên chỉ thấy lớp mình phụ trách, quản trị thấy
  // tất cả (classId '' hoặc 'all' = mọi lớp trong phạm vi). Client đọc trực
  // tiếp loginActivity chỉ tin được cho admin — giáo viên đi qua action
  // này vì Rules chặn theo unitId cũ (đơn vị đã gỡ). API chưa deploy thì
  // trả {ok:false, code:'api/not-deployed'} để UI dùng dữ liệu đọc trực
  // tiếp (chỉ tin được cho admin) hoặc hiện thông báo rõ ràng.
  // opts: {studentUid (trang chi tiết 1 học sinh), summaryOnly (chỉ tóm tắt)}.
  async function loadStudentStatus(classId, tab, opts) {
    const o = opts || {};
    return callApi('studentStatus', { classId: classId || '', tab: tab || 'login', studentUid: o.studentUid || '', summaryOnly: !!o.summaryOnly });
  }

  // Tóm tắt trạng thái mọi lớp trong phạm vi (dùng cho KPI "Học sinh lâu
  // chưa vào" ở Trung tâm điều hành): chỉ đếm, không trả danh sách HS.
  async function loadStudentStatusSummary() {
    return loadStudentStatus('all', 'login', { summaryOnly: true });
  }

  async function assignTeacher(classId, teacherUid, subject) {
    return callApi('assignTeacher', { classId: classId, teacherUid: teacherUid, subject: subject });
  }

  async function saveGradebook(gradebook) {
    return callApi('saveGradebook', { gradebook: gradebook });
  }

  // Cấp lại mật khẩu tạm. API chỉ trả mật khẩu 1 lần trong response.
  // Adapter lưu vào sessionStorage (qua uuTempPwSave nếu có) để UI hiện
  // 1 lần, rồi tự hết hạn sau 30 phút; KHÔNG ghi vào localStorage/log.
  async function reissuePassword(uid, username) {
    var out = await callApi('reissuePassword', { uid: uid });
    if (out && out.ok && out.tempPassword) {
      try {
        if (typeof uuTempPwSave === 'function') uuTempPwSave(username || out.username || uid, out.tempPassword);
      } catch (e) { /* bỏ qua */ }
    }
    return out;
  }

  async function getAudit(limit) {
    return callApi('getAudit', { limit: limit || 50 });
  }

  // Quyền giáo viên chi tiết (17/12/2026): ủy quyền tạm thời + yêu cầu
  // quyền. 25/12/2026: trang "Quyền của tôi"/"Chính sách quyền GV" đã gỡ;
  // getMyPermissions giữ lại để quản trị tra cứu quyền đã giải quyết.
  async function getMyPermissions() {
    return callApi('getMyPermissions', {});
  }

  async function requestPermission(request) {
    return callApi('requestPermission', { request: request });
  }

  async function decidePermissionRequest(requestId, decision, note, validTo) {
    return callApi('decidePermissionRequest', { requestId: requestId, decision: decision, note: note || '', validTo: validTo || 0 });
  }

  async function grantPermission(grant) {
    return callApi('grantPermission', { grant: grant });
  }

  async function revokeGrant(grantId) {
    return callApi('revokeGrant', { grantId: grantId });
  }

  async function listPermissionRequests(status) {
    return callApi('listPermissionRequests', { status: status || '' });
  }

  async function listGrants(onlyActive) {
    return callApi('listGrants', { onlyActive: onlyActive !== false });
  }

  // 25/12/2026 (Đợt 5 — bắt buộc trường/lớp): trạng thái hoàn thiện hồ sơ
  // của chính người gọi (học sinh cũng gọi được) + danh sách trường/lớp
  // để chọn. API chưa deploy thì trả notDeployed để UI dùng dữ liệu cục bộ.
  async function profileStatus() {
    return callApi('profileStatus', {});
  }

  // Tự hoàn thiện hồ sơ: {school?, classId?, classIds?, newClass?{name, grade, type, subject}}.
  async function completeProfile(data) {
    return callApi('completeProfile', data || {});
  }

  // Ghi trường cho 1 lớp bằng 1 cú bấm (chi tiết lớp / màn hình hoàn thiện).
  async function setClassSchool(classId, school) {
    return callApi('setClassSchool', { classId: classId, school: school });
  }

  // Đổi tên lớp (26/12/2026 — quy tắc không xóa lớp trên Firebase).
  async function renameClass(classId, name) {
    return callApi('renameClass', { classId: classId, name: name });
  }

  // 23:45 ngày 25/12/2026: xóa hàng loạt tài khoản (tối đa 200/lần).
  // Server chặn cứng tài khoản Quản trị hệ thống + ghi audit vào auditLogs.
  async function bulkDeleteAccounts(uids) {
    return callApi('bulkDeleteAccounts', { uids: uids || [] });
  }

  // Sửa hàng loạt các trường cho phép: patch {school?, classId?}.
  async function bulkUpdateAccounts(uids, patch) {
    return callApi('bulkUpdateAccounts', { uids: uids || [], patch: patch || {} });
  }

  // 26/12/2026 (sửa "không sửa được tài khoản"): sửa 1 tài khoản qua
  // server (action 'updateAccount') — trước đây sửa 1 chỉ có đường client
  // adminUpdateUser: Rules chặn với tài khoản do server tạo, shim chỉ
  // truyền name/role/status/unitId nên trường/lớp bị mất im lặng, giáo
  // viên bị chặn hẳn. patch: {name?, dob?, gender?, studentCode?,
  // email?, phone?, parentContact?, school?, workUnit?, classes?,
  // status?, role?} — server kiểm tra từng trường + phạm vi lớp.
  async function updateAccount(uid, patch) {
    return callApi('updateAccount', { uid: uid, patch: patch || {} });
  }

  // 26/12/2026: gộp lớp trùng tên (chỉ quản trị hệ thống). keepId: id lớp
  // giữ; mergeIds: id các lớp thừa (chuyển mọi tham chiếu sang lớp giữ rồi
  // đổi tên dẹp — KHÔNG xóa tài liệu lớp trên Firebase). Chỉ gọi khi quản
  // trị đã chọn lớp giữ cho từng nhóm trùng.
  async function mergeClasses(data) {
    return callApi('mergeClasses', data || {});
  }

  // 26/12/2026: xóa lớp (chỉ quản trị hệ thống, theo chốt reset của Chloe
  // 13:12 — xóa hết 8 lớp để tạo mới). classIds: mảng id lớp cụ thể, KHÔNG
  // có cờ xóa tất cả. Không có nút gọi hàm này trên giao diện — chỉ chạy
  // khi quản trị xác nhận đợt reset. Server trả
  // {deleted, skipped, backup} (backup = full doc lớp đã xóa).
  async function deleteClasses(classIds) {
    return callApi('deleteClasses', { classIds: classIds || [] });
  }

  var api = {
    API_URL: API_URL,
    BRAND: BRAND,
    callApi: callApi,
    myState: myState,
    listClasses: listClasses,
    createClass: createClass,
    createStudent: createStudent,
    createTeacher: createTeacher,
    bulkCreateAccounts: bulkCreateAccounts,
    listClassStudents: listClassStudents,
    loadStudentStatus: loadStudentStatus,
    loadStudentStatusSummary: loadStudentStatusSummary,
    assignTeacher: assignTeacher,
    saveGradebook: saveGradebook,
    reissuePassword: reissuePassword,
    getAudit: getAudit,
    getMyPermissions: getMyPermissions,
    requestPermission: requestPermission,
    decidePermissionRequest: decidePermissionRequest,
    grantPermission: grantPermission,
    revokeGrant: revokeGrant,
    listPermissionRequests: listPermissionRequests,
    listGrants: listGrants,
    profileStatus: profileStatus,
    completeProfile: completeProfile,
    setClassSchool: setClassSchool,
    renameClass: renameClass,
    bulkDeleteAccounts: bulkDeleteAccounts,
    bulkUpdateAccounts: bulkUpdateAccounts,
    updateAccount: updateAccount,
    mergeClasses: mergeClasses,
    deleteClasses: deleteClasses,
    notDeployed: notDeployed,
  };

  if (typeof window !== 'undefined') window.EduMaxUsersUnits = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
