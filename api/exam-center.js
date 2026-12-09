// EduMax — Vercel Function /api/exam-center
// Đề thi/Đợt thi: metadata đồng bộ server, client không đọc trực tiếp Firestore
// bằng Firestore Admin REST. Không ghi log token, đáp án hoặc lời giải.

const crypto = require('crypto');

const DEFAULT_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'edumax-44cf9';
const ALLOWED_ORIGINS = new Set([
  'https://edumax.id.vn',
  'https://www.edumax.id.vn',
  'https://edumax-ebon.vercel.app',
]);
const STAFF_ROLES = new Set(['admin', 'unit', 'teacher']);
const QUESTION_TYPES = new Set(['D1', 'D2', 'D3', 'essay']);
const AUTO_SUBMIT_GRACE_MS = 300 * 1000;

let jwksCache = { at: 0, keys: [] };
let adminTokenCache = { token: '', expiresAt: 0, projectId: '' };

class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || 'exam-center/error';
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

function roundScore(value) {
  return Math.round((Number(value) || 0) * 10000) / 10000;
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
      if (size > 5 * 1024 * 1024) throw new ApiError(413, 'Dữ liệu gửi lên quá lớn.', 'exam-center/body-too-large');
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
      'Máy chủ chưa cấu hình khóa chấm điểm. Quản trị viên cần thêm FIREBASE_SERVICE_ACCOUNT_JSON vào biến môi trường Vercel.',
      'exam-center/not-configured',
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
      'Khóa chấm điểm trên máy chủ chưa đúng định dạng. Quản trị viên cần kiểm tra FIREBASE_SERVICE_ACCOUNT_JSON trên Vercel.',
      'exam-center/not-configured',
    );
  }
}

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
      throw new ApiError(502, 'Máy chủ chưa xác thực được quyền chấm điểm với Firebase.', 'exam-center/admin-auth');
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
      throw new ApiError(502, 'Máy chủ chưa xác thực được quyền chấm điểm với Firebase.', 'exam-center/admin-auth');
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
    throw new ApiError(503, 'Khóa chấm điểm trên máy chủ chưa đúng địa chỉ xác thực Google.', 'exam-center/not-configured');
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
    throw new ApiError(503, 'Khóa chấm điểm trên máy chủ không ký được yêu cầu xác thực.', 'exam-center/not-configured');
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
    throw new ApiError(502, 'Máy chủ chưa xác thực được quyền chấm điểm với Firebase.', 'exam-center/admin-auth');
  }
  adminTokenCache = {
    token: data.access_token,
    projectId,
    expiresAt: Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000,
  };
  return { token: adminTokenCache.token, projectId };
}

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
    const error = new ApiError(502, 'Máy chủ chưa đọc/ghi được dữ liệu luyện đề trên Firebase.', 'exam-center/firestore');
    error.status = response.status >= 400 && response.status < 500 ? 502 : 502;
    error.firestoreStatus = response.status;
    throw error;
  }
  return data;
}

async function firestoreGet(admin, path) {
  const response = await fetch(docUrl(admin.projectId, path), {
    headers: { Authorization: `Bearer ${admin.token}` },
  });
  if (response.status === 404) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(502, 'Máy chủ chưa đọc được dữ liệu luyện đề trên Firebase.', 'exam-center/firestore');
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

async function firestorePatch(admin, path, fields, updateTime) {
  await firestoreCommit(admin, [updateWrite(admin, path, fields, {
    updateMask: Object.keys(fields),
    updateTime: updateTime || undefined,
  })]);
}


async function requireApprovedUser(admin, uid) {
  const profile = await firestoreGet(admin, `users/${uid}`);
  if (!profile || profile.status !== 'approved') throw new ApiError(403, 'Tài khoản chưa được duyệt.', 'exam-center/not-approved');
  return profile;
}
async function firestoreList(admin, collection) {
  const url = `${documentsBase(admin.projectId)}/${collection}?pageSize=200`;
  const data = await firestoreRequest(admin, url, { method: 'GET' });
  return (data.documents || []).map(parseFirestoreDoc).filter(Boolean);
}
function isStaff(profile){return STAFF_ROLES.has(profile.role)}
function canManage(profile, uid, item){return ['admin','unit'].includes(profile.role)||(profile.role==='teacher'&&item&&item.ownerId===uid)}
function visible(profile, uid, item, classIds){
  if(['admin','unit'].includes(profile.role))return true;
  if(profile.role==='teacher')return item.ownerId===uid||(item.classIds||[]).some(id=>classIds.includes(id));
  if(profile.role==='student')return item.status!=='draft'&&!item.cancelled&&(item.classIds||[]).some(id=>classIds.includes(id));
  return false;
}
async function myClassIds(admin, uid, profile){
  const classes=await firestoreList(admin,'classes');
  return classes.filter(c=>profile.role==='student'?(c.studentIds||[]).includes(uid):profile.role==='teacher'?(c.teacherIds||[]).includes(uid):true).map(c=>c.id);
}
function cleanExam(raw, uid, profile){
  if(!isObject(raw))throw new ApiError(400,'Dữ liệu đề chưa hợp lệ.','exam-center/invalid');
  const id=cleanId(raw.id,80); if(!id)throw new ApiError(400,'Mã đề chưa hợp lệ.','exam-center/invalid');
  const title=cleanText(raw.title,160), subject=cleanText(raw.subject,80);
  if(!title||!subject)throw new ApiError(400,'Đề cần tên và môn học.','exam-center/invalid');
  const classIds=Array.isArray(raw.classIds)?raw.classIds.map(x=>cleanId(x,80)).filter(Boolean).slice(0,30):[];
  const status=raw.status==='draft'?'draft':'published';
  if(status==='published'&&!classIds.length)throw new ApiError(400,'Đề xuất bản bắt buộc gắn lớp.','exam-center/class-required');
  return {...raw,id,title,subject,classIds,status,ownerId:raw.ownerId&&['admin','unit'].includes(profile.role)?cleanId(raw.ownerId,80):uid,updatedAt:Date.now()};
}
function cleanRound(raw, uid, profile){
  if(!isObject(raw))throw new ApiError(400,'Dữ liệu đợt thi chưa hợp lệ.','exam-center/invalid');
  const id=cleanId(raw.id,80), examId=cleanId(raw.examId,80);
  if(!id||!examId)throw new ApiError(400,'Đợt thi cần mã và đề liên kết.','exam-center/invalid');
  const classIds=Array.isArray(raw.classIds)?raw.classIds.map(x=>cleanId(x,80)).filter(Boolean).slice(0,30):[];
  if(!classIds.length)throw new ApiError(400,'Đợt thi bắt buộc gắn lớp.','exam-center/class-required');
  const startAt=cleanNumber(raw.startAt,0), endAt=cleanNumber(raw.endAt,0);
  if(!startAt||!endAt||endAt<=startAt||endAt-startAt>240*60000)throw new ApiError(400,'Thời gian đợt thi chưa hợp lệ.','exam-center/time');
  return {...raw,id,examId,classIds,startAt,endAt,ownerId:raw.ownerId&&['admin','unit'].includes(profile.role)?cleanId(raw.ownerId,80):uid,updatedAt:Date.now()};
}
async function handler(req,res){
  setCors(req,res);
  if(req.method==='OPTIONS'){res.statusCode=204;res.end();return}
  if(req.method!=='POST')return sendJson(res,405,{ok:false,code:'exam-center/method',message:'Chỉ hỗ trợ POST.'});
  const origin=req.headers&&req.headers.origin;
  if(origin&&!ALLOWED_ORIGINS.has(origin))return sendJson(res,403,{ok:false,code:'exam-center/origin',message:'Nguồn gọi chưa được phép.'});
  try{
    const projectId=cleanText(process.env.FIREBASE_PROJECT_ID||DEFAULT_PROJECT_ID,120);
    const auth=(req.headers&&req.headers.authorization)||'';
    let payload;try{payload=await verifyFirebaseToken(auth.startsWith('Bearer ')?auth.slice(7):'',projectId)}catch(_){throw new ApiError(401,'Phiên đăng nhập chưa hợp lệ.','exam-center/auth')}
    const body=await readBody(req), action=cleanText(body.action,40);
    const admin=await getAdminAccess(req), profile=await requireApprovedUser(admin,payload.sub);
    const classIds=await myClassIds(admin,payload.sub,profile);
    let result;
    if(action==='list'){
      const [exams,rounds]=await Promise.all([firestoreList(admin,'examCenterExams'),firestoreList(admin,'examCenterRounds')]);
      result={ok:true,exams:exams.filter(x=>visible(profile,payload.sub,x,classIds)),rounds:rounds.filter(x=>visible(profile,payload.sub,x,classIds))};
    }else if(action==='upsertExam'||action==='upsertRound'){
      if(!isStaff(profile))throw new ApiError(403,'Chỉ giáo viên/quản trị tạo đề và đợt thi.','exam-center/forbidden');
      const isExam=action==='upsertExam';
      const item=isExam?cleanExam(body.exam,payload.sub,profile):cleanRound(body.round,payload.sub,profile);
      if(profile.role==='teacher'&&item.classIds.some(id=>!classIds.includes(id)))throw new ApiError(403,'Giáo viên chỉ gắn lớp mình phụ trách.','exam-center/class-forbidden');
      const collection=isExam?'examCenterExams':'examCenterRounds';
      const existing=await firestoreGet(admin,`${collection}/${item.id}`);
      if(existing&&!canManage(profile,payload.sub,existing))throw new ApiError(403,'Bạn chỉ quản lý dữ liệu của mình.','exam-center/forbidden');
      if(!isExam){
        const exam=await firestoreGet(admin,`examCenterExams/${item.examId}`);
        if(!exam||exam.status==='draft')throw new ApiError(400,'Đề liên kết chưa xuất bản.','exam-center/exam-draft');
        if(!canManage(profile,payload.sub,exam))throw new ApiError(403,'Bạn chỉ tạo đợt từ đề của mình.','exam-center/forbidden');
      }
      await firestoreCommit(admin,[updateWrite(admin,`${collection}/${item.id}`,item)]);
      result={ok:true,item};
    }else if(action==='deleteExam'){
      if(!isStaff(profile))throw new ApiError(403,'Không có quyền xóa đề.','exam-center/forbidden');
      const id=cleanId(body.examId,80), existing=id&&await firestoreGet(admin,`examCenterExams/${id}`);
      if(!existing)throw new ApiError(404,'Không tìm thấy đề.','exam-center/not-found');
      if(!canManage(profile,payload.sub,existing))throw new ApiError(403,'Bạn chỉ xóa đề của mình.','exam-center/forbidden');
      const rounds=await firestoreList(admin,'examCenterRounds');
      if(rounds.some(r=>r.examId===id))throw new ApiError(400,'Đề đã liên kết đợt thi, không xóa được.','exam-center/linked');
      await firestoreCommit(admin,[{delete:docName(admin.projectId,`examCenterExams/${id}`)}]);
      result={ok:true};
    }else throw new ApiError(400,'Thao tác chưa hợp lệ.','exam-center/action');
    return sendJson(res,200,result);
  }catch(error){
    return sendJson(res,error instanceof ApiError?error.status:502,{ok:false,code:error.code||'exam-center/error',message:error instanceof ApiError?error.message:'Máy chủ chưa xử lý được yêu cầu. Hãy thử lại sau.'});
  }
}
module.exports=handler;
module.exports.cleanExam=cleanExam;
module.exports.cleanRound=cleanRound;
module.exports.visible=visible;
