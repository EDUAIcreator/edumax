// EduMax — Adapter client cho phân hệ Người dùng – Đơn vị
// (BẢN NHÁP — chưa gắn vào file thật)
// window.EduMaxUsersUnits = {callApi, checkScope, listClasses, createClass,
//   listClassStudents, assignTeacher, saveGradebook, reissuePassword, getAudit}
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

  async function checkScope(orgId) {
    return callApi('checkScope', { orgId: orgId });
  }

  // Trạng thái Đơn vị–Người dùng của người gọi (17/12/2026): đơn vị +
  // membership của mình + phạm vi — dùng để đồng bộ kho local về máy
  // giáo viên khi mở phân hệ.
  async function myState() {
    return callApi('myState', {});
  }

  // Sửa / xóa đơn vị trên server (17/12/2026, chỉ quản trị).
  async function updateOrg(org) {
    return callApi('updateOrg', { org: org });
  }

  async function deleteOrg(orgId) {
    return callApi('deleteOrg', { orgId: orgId });
  }

  async function listClasses(orgId) {
    return callApi('listClasses', { orgId: orgId });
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

  // Đưa giáo viên đã có vào đơn vị (17/12/2026; chỉ quản trị; server kiểm
  // tra đơn vị thật + phạm vi). Không tạo tài khoản, không sinh mật khẩu.
  async function assignTeacherToOrg(teacher) {
    return callApi('assignTeacherToOrg', { teacher: teacher });
  }

  // Tạo đơn vị (chỉ quản trị; server kiểm tra quyền).
  async function createOrg(org) {
    return callApi('createOrg', { org: org });
  }

  async function listClassStudents(classId) {
    return callApi('listClassStudents', { classId: classId });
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

  async function getAudit(orgId, limit) {
    return callApi('getAudit', { orgId: orgId || '', limit: limit || 50 });
  }

  // Quyền giáo viên chi tiết (17/12/2026): chính sách trường, ủy quyền tạm
  // thời, yêu cầu quyền, trang "Quyền của tôi".
  async function getMyPermissions() {
    return callApi('getMyPermissions', {});
  }

  async function getTeacherPolicy(orgId) {
    return callApi('getTeacherPolicy', { orgId: orgId });
  }

  async function saveTeacherPolicy(policy) {
    return callApi('saveTeacherPolicy', { policy: policy });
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

  var api = {
    API_URL: API_URL,
    BRAND: BRAND,
    callApi: callApi,
    checkScope: checkScope,
    myState: myState,
    updateOrg: updateOrg,
    deleteOrg: deleteOrg,
    listClasses: listClasses,
    createClass: createClass,
    createStudent: createStudent,
    assignTeacherToOrg: assignTeacherToOrg,
    createOrg: createOrg,
    listClassStudents: listClassStudents,
    assignTeacher: assignTeacher,
    saveGradebook: saveGradebook,
    reissuePassword: reissuePassword,
    getAudit: getAudit,
    getMyPermissions: getMyPermissions,
    getTeacherPolicy: getTeacherPolicy,
    saveTeacherPolicy: saveTeacherPolicy,
    requestPermission: requestPermission,
    decidePermissionRequest: decidePermissionRequest,
    grantPermission: grantPermission,
    revokeGrant: revokeGrant,
    listPermissionRequests: listPermissionRequests,
    listGrants: listGrants,
    notDeployed: notDeployed,
  };

  if (typeof window !== 'undefined') window.EduMaxUsersUnits = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
