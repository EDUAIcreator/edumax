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

  // Lấy ID token: ưu tiên hàm FB hiện có của EduMax (window.__fbGetToken),
  // nếu không có thì trả chuỗi rỗng để API trả 401 thân thiện.
  async function getIdToken() {
    try {
      if (typeof window !== 'undefined' && typeof window.__fbGetToken === 'function') {
        var t = await window.__fbGetToken();
        if (t) return String(t);
      }
    } catch (e) { /* token lỗi/hết hạn: để API trả 401 */ }
    return '';
  }

  async function callApi(action, payload) {
    var token = await getIdToken();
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

  // Tạo tài khoản giáo viên (chỉ quản trị; server bắt buộc chọn đơn vị thật).
  async function createTeacher(teacher) {
    var out = await callApi('createTeacher', { teacher: teacher });
    if (out && out.ok && out.tempPassword) {
      try {
        if (typeof uuTempPwSave === 'function') uuTempPwSave(out.teacher.username || teacher.username, out.tempPassword);
      } catch (e) { /* bỏ qua */ }
    }
    return out;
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

  var api = {
    API_URL: API_URL,
    BRAND: BRAND,
    callApi: callApi,
    checkScope: checkScope,
    listClasses: listClasses,
    createClass: createClass,
    createStudent: createStudent,
    createTeacher: createTeacher,
    createOrg: createOrg,
    listClassStudents: listClassStudents,
    assignTeacher: assignTeacher,
    saveGradebook: saveGradebook,
    reissuePassword: reissuePassword,
    getAudit: getAudit,
    notDeployed: notDeployed,
  };

  if (typeof window !== 'undefined') window.EduMaxUsersUnits = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
