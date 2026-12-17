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
  return false;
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

    if (action === 'checkScope') {
      // Kiểm tra quyền xem một đơn vị. Ngoài phạm vi => 403 rõ ràng.
      const orgId = cleanId(body.orgId, 80);
      requireScope(scope, orgId);
      result = { ok: true, allowed: true, orgId, orgIds: scope.orgIds, roles: Array.from(scope.roles) };
    } else if (action === 'myState') {
      // Đồng bộ Đơn vị–Người dùng về trình duyệt (17/12/2026): trả toàn bộ
      // đơn vị + membership đang active CỦA NGƯỜI GỌI + orgIds trong phạm
      // vi. Client hợp nhất vào kho local (server thắng khi trùng id, giữ
      // dữ liệu local chưa có trên server) để giáo viên đăng nhập ở máy
      // khác vẫn thấy đơn vị của mình và tạo được lớp.
      result = { ok: true, orgs: scope.orgs, memberships: scope.memberships, orgIds: scope.orgIds, roles: Array.from(scope.roles) };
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
      requireScope(scope, orgId);
      const classes = (await firestoreList(admin, 'classes')).filter((c) => c.orgId === orgId);
      result = { ok: true, classes };
    } else if (action === 'createClass') {
      const item = cleanClass(body.class || {}, payload.sub);
      requireScope(scope, item.orgId);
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
      const needsApproval = item.type === 'chinhkhoa' && !isManager;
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
      const username = cleanUsername(data.username);
      const name = cleanText(data.name, 120);
      if (!username || !name) throw new ApiError(400, 'Học sinh cần họ tên và tên đăng nhập.', 'users-units/invalid');
      const alias = await firestoreGet(admin, `usernames/${username}`);
      if (alias) throw new ApiError(400, 'Tên đăng nhập đã tồn tại.', 'users-units/exists');
      const uid = cleanId(data.uid, 120) || ('u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
      const item = { id: uid, uid, name, username, role: 'student', email: cleanText(data.email, 120), phone: cleanText(data.phone, 40), orgId: cls.orgId, unitId: cls.orgId, status: 'approved', classes: [classId], studentCode: cleanText(data.studentCode, 40), dob: cleanText(data.dob, 40), mustChangePassword: true, createdBy: payload.sub, createdAt: Date.now() };
      const enrId = 'enr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await firestoreCommit(admin, [
        updateWrite(admin, `users/${uid}`, item),
        updateWrite(admin, `usernames/${username}`, { uid, username }),
        updateWrite(admin, `enrollments/${enrId}`, { id: enrId, classId, studentUid: uid, status: 'active', joinedAt: Date.now(), by: payload.sub }),
      ]);
      const issued = await issueTempPassword(admin, uid, username, payload.sub);
      await writeAudit(admin, { actorUid: payload.sub, action: 'student.create', target: uid, orgId: cls.orgId, before: null, after: { username, classId } });
      result = { ok: true, student: { uid, username, name }, tempPassword: issued.tempPassword, expiresAt: issued.expiresAt, authApplied: false, note: 'Mật khẩu tạm chỉ hiển thị một lần. Bước đặt mật khẩu vào Firebase Auth cần Admin SDK (đợt sau).' };
    } else if (action === 'createTeacher') {
      // Yêu cầu 2: quản trị tạo tài khoản GV thì BẮT BUỘC chọn đơn vị thật.
      const data = isObject(body.teacher) ? body.teacher : {};
      if (!canServerAction('createTeacher', profile.role)) throw new ApiError(403, 'Chỉ quản trị viên được tạo tài khoản giáo viên.', 'users-units/forbidden');
      const orgId = cleanId(data.orgId, 80);
      if (!orgId || orgId === 'org-unassigned' || orgId === 'org-root') throw new ApiError(400, 'Bắt buộc chọn một đơn vị thật cho giáo viên.', 'users-units/invalid');
      requireScope(scope, orgId);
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
      requireScope(scope, orgId);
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
      if (parentId) requireScope(scope, parentId);
      const id = cleanId(data.id, 80) || ('org_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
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
      requireScope(scope, id);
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
        requireScope(scope, fields.parentId);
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
      requireScope(scope, orgId);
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
