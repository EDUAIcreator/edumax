// EduMax — Vercel Function /api/exam-center
// Đề thi/Đợt thi: metadata đồng bộ server, client không đọc trực tiếp Firestore
// bằng Firestore Admin REST. Không ghi log token, đáp án hoặc lời giải.
// Đề thi v2 (đợt A / P0-8, 25/12/2026): các action tiền tố v2* ở cuối file —
// tạo buổi giao, bắt đầu/lưu/nộp lượt làm, chấm ở MÁY CHỦ, chấm tự luận,
// ghi sự kiện giám sát. Đáp án chính thức giữ ở examCenterKeys (Rules đã
// chặn mọi client từ 16/12); đề trả cho học sinh luôn là bản đã lược đáp án.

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
// Môn dạy cho phép của giáo viên = hợp của profile.subject + các subject
// trong teachingAssignments đang active của giáo viên đó (Phụ lục C, C1).
// Admin -> null (không giới hạn). Giáo viên chưa có môn nào -> [].
// uid: uid của người gọi (payload.sub); nếu không truyền thì lấy từ
// profile.uid, rồi profile.id (doc users/{uid} parse ra có id = uid).
// Chuỗi môn được chuẩn hóa: trim, loại trùng, bỏ rỗng.
function teacherAllowedSubjects(profile, assignments, uid){
  if(profile&&profile.role==='admin')return null;
  const owner=uid||(profile&&(profile.uid||profile.id))||'';
  const list=[];
  const add=(value)=>{
    const s=cleanText(value,80);
    if(s&&!list.includes(s))list.push(s);
  };
  add(profile&&profile.subject);
  (Array.isArray(assignments)?assignments:[]).forEach((a)=>{
    if(!a||a.status!=='active')return;
    if(owner&&a.teacherUid&&a.teacherUid!==owner)return;
    add(a.subject);
  });
  return list;
}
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

function splitQuestions(questions){
  const clean=[],keys={};
  (Array.isArray(questions)?questions:[]).slice(0,300).forEach(q=>{
    if(!isObject(q))return;
    const {answer,explain,...rest}=q;
    clean.push(rest);
    if(q.id)keys[q.id]={answer:answer==null?'':answer,explain:explain||''};
  });
  return {clean,keys};
}
function splitExam(exam){
  const base=splitQuestions(exam.questions);
  const variants=(Array.isArray(exam.variants)?exam.variants:[]).map(v=>{
    const sp=splitQuestions(v.questions);
    return {variant:{...v,questions:sp.clean},keys:sp.keys};
  });
  const clean={...exam,questions:base.clean,variants:variants.map(x=>x.variant),questionCount:base.clean.length};
  const keys={examId:exam.id,base:base.keys,variants:{},updatedAt:Date.now()};
  variants.forEach((x,i)=>{keys.variants[String((exam.variants[i]||{}).code||i)]=x.keys});
  return {clean,keys};
}
function mergeKeys(exam,keyDoc){
  if(!exam)return exam;
  const merge=(qs,map)=>(qs||[]).map(q=>({...q,...((map||{})[q.id]||{})}));
  return {...exam,questions:merge(exam.questions,keyDoc&&keyDoc.base),variants:(exam.variants||[]).map(v=>({...v,questions:merge(v.questions,keyDoc&&keyDoc.variants&&keyDoc.variants[String(v.code||'')])}))};
}
function metadataExam(exam){
  const {questions,variants,...rest}=exam;
  return {...rest,questionCount:exam.questionCount||(questions||[]).length,questions:[],variants:(variants||[]).map(v=>({code:v.code||'',questionCount:(v.questions||[]).length}))};
}
function normShort(v){return String(v==null?'':v).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/,/g,'.').replace(/\s+/g,' ')}
// Thời gian tối thiểu phải làm trước khi được nộp (phút). Mặc định bằng 1/2
// thời gian làm bài, làm tròn xuống (cùng quy tắc với emx2MinSubmitDefault
// trong exam-model.js); minSubmitMinutes = 0 hoặc minutes <= 0 thì không
// ràng buộc. Tự nộp khi hết giờ ('timeout') hoặc đủ vi phạm ('violations')
// không bị khóa bởi ràng buộc này.
function minSubmitCheck(exam, attempt, nowMs, reason) {
  if (reason === 'timeout' || reason === 'violations') return { ok: true };
  const minutes = Number((exam || {}).minutes) || 0;
  if (minutes <= 0) return { ok: true };
  const minSubmit = (exam && exam.minSubmitMinutes != null)
    ? Math.max(0, Math.floor(Number(exam.minSubmitMinutes) || 0))
    : Math.floor(minutes / 2);
  if (minSubmit <= 0) return { ok: true };
  const startedAt = Number((attempt || {}).startedAt) || 0;
  const elapsedSec = Math.floor((Number(nowMs) - startedAt) / 1000);
  const remainingSec = minSubmit * 60 - elapsedSec;
  if (remainingSec <= 0) return { ok: true };
  return { ok: false, remainingSec };
}
function gradeExam(exam,keyDoc,code,answers,orientation){
  const variant=(exam.variants||[]).find(v=>String(v.code||'')===String(code||''));
  const questions=variant?variant.questions:(exam.questions||[]);
  const keyMap=variant?((keyDoc&&keyDoc.variants&&keyDoc.variants[String(code||'')])||{}):((keyDoc&&keyDoc.base)||{});
  let got=0,max=0,essayMax=0;
  const detail=questions.filter(q=>!q.orientation||!orientation||q.orientation===orientation).map(q=>{
    const key=keyMap[q.id]||{};let score=0,possible=0,ok=null,correctCount=null;
    if(q.type==='mcq'){possible=Number(q.points)||0;ok=answers[q.id]===key.answer;score=ok?possible:0}
    else if(q.type==='tf'){possible=Number(q.points)||0;const a=Array.isArray(answers[q.id])?answers[q.id]:[];correctCount=(key.answer||[]).filter((v,i)=>a[i]===v).length;score=possible*[0,0.1,0.25,0.5,1][correctCount];ok=correctCount===4}
    else if(q.type==='short'){possible=Number(q.points)||0;ok=(Array.isArray(key.answer)?key.answer:[key.answer]).map(normShort).includes(normShort(answers[q.id]));score=ok?possible:0}
    else if(q.type==='essay'){essayMax+=Number(q.points)||0}
    got+=score;max+=possible;
    return {q:{...q,answer:key.answer,explain:key.explain||''},answer:answers[q.id]==null?'':answers[q.id],score:Math.round(score*1000)/1000,possible,ok,correctCount};
  });
  return {score:max?Math.round(got/max*1000)/100:0,got:Math.round(got*1000)/1000,max,essayMax,detail};
}
/* ==========================================================================
 * ĐỀ THI V2 — API CHẤM Ở MÁY CHỦ (đợt A / P0-8, 25/12/2026)
 * --------------------------------------------------------------------------
 * Quyết định kiến trúc (khớp files/EXAM_V2_RULES_PATCH.md mục 0.2/3/4):
 * - Khóa đáp án: DÙNG LẠI examCenterKeys/{examId} (doc {examId, v2:true,
 *   keys:{questionId: key}, updatedAt}). Lý do: Rules đã xuất bản 16/12
 *   chặn MỌI client (allow read, write: if false) nên không cần Rules mới;
 *   một kho khóa duy nhất. Doc v2 mang cờ v2:true để không lẫn với khóa
 *   luồng cũ (dạng {base, variants}); mọi action v2 từ chối key doc thiếu
 *   cờ này. Id đề v2 (ex_...) và đề cũ (examCenterExams) thuộc 2 namespace
 *   khác nhau nên không đụng doc.
 * - Mật khẩu phòng thi: KHÔNG lưu plaintext, KHÔNG lưu trong examAssignments
 *   (học sinh được đọc doc đó theo Rules §3). Hash SHA-256 của
 *   `password + ':' + assignmentId` (muối theo từng buổi giao) lưu ở
 *   examAssignmentSecrets/{assignmentId} — collection KHÔNG có entry trong
 *   Rules nên mặc định deny với mọi client, chỉ Admin SDK đọc để so sánh
 *   khi vào thi. examAssignments chỉ mang cờ hasPassword (boolean).
 * - Thời gian trong doc v2 (openAt/closeAt/startedAt/submittedAt/gradedAt/
 *   at) ghi dạng Firestore Timestamp (Date) để khớp validator Rules
 *   (d.openAt is timestamp...); closeAt = epoch (Date(0)) = không giới hạn.
 *   API trả JSON vẫn dùng mili-giây; đọc lại chuẩn hóa bằng v2Ms().
 * - Điểm/đáp án KHÔNG BAO GIỜ đi qua response dưới dạng đề gốc: v2StartAttempt
 *   chỉ trả splitV2Exam().publicExam; kết quả nộp chỉ trả qua
 *   v2ResultForStudent() theo đúng config showScore/showAnswers.
 * - Sổ câu sai: attempt đã chấm lưu wrongQuestionIds + result.detail[]
 *   (questionId, answer, score, possible, ok, correctCount, stem, topic —
 *   KHÔNG chứa correctAnswer/explain). Client #/wrong đọc từ attempt của
 *   chính mình (response nộp/chấm, hoặc doc attempts/{id} của mình).
 * - Giới hạn biết trước: firestoreList chỉ lấy tối đa 200 doc/lần (giới hạn
 *   của code hiện có) nên đếm lượt làm / liệt kê buổi giao bị chặn trên ở
 *   200 doc; đủ cho quy mô hiện tại, cần phân trang khi vượt.
 * ========================================================================== */

const V2_PROCTOR_EVENT_TYPES = new Set(['fullscreen_exit', 'tab_hidden', 'window_blur', 'resize',
  'copy', 'paste', 'contextmenu', 'print', 'devtools_suspect',
  'multi_screen', 'second_device', 'network_change',
  'offline', 'fast_answer', 'camera_missing', 'camera_multi_face']);
const V2_PROCTORING_LEVELS = ['off', 'basic', 'standard', 'strict', 'strict_camera'];
const V2_DEFAULT_TF_SCALE = { 1: 0.1, 2: 0.25, 3: 0.5, 4: 1 };
const V2_MAX_CLASSES_PER_ASSIGNMENT = 60;
const V2_MAX_STUDENT_UIDS = 3600; // 60 lớp x 60 học sinh
const V2_MAX_ANSWERS = 500;
const V2_MAX_VIOLATION_DETAIL = 500;
/* Ghi chú/highlight từng câu đi kèm attempt (đợt hợp nhất phòng thi,
 * 25/12/2026): chỉ lưu trữ, KHÔNG chấm điểm, KHÔNG ảnh hưởng kết quả.
 * notes: {questionId: text<=2000}; highlights: {questionId: true}. */
const V2_MAX_EXTRAS = 500;
function v2CleanAttemptExtras(body) {
  body = body || {};
  const notes = {};
  const highlights = {};
  if (isObject(body.notes)) {
    Object.keys(body.notes).slice(0, V2_MAX_EXTRAS).forEach((k) => {
      const key = cleanId(k, 120);
      if (key) notes[key] = cleanText(body.notes[k], 2000);
    });
  }
  if (isObject(body.highlights)) {
    Object.keys(body.highlights).slice(0, V2_MAX_EXTRAS).forEach((k) => {
      const key = cleanId(k, 120);
      if (key) highlights[key] = body.highlights[k] === true;
    });
  }
  return { notes, highlights };
}

/* Chuẩn hóa thời gian đọc từ Firestore về mili-giây: số ms, chuỗi ISO
 * (timestampValue đã parse), Date, hoặc object {seconds, nanoseconds}. */
function v2Ms(value) {
  if (value == null) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') {
    const t = Date.parse(value);
    return Number.isFinite(t) ? t : 0;
  }
  if (isObject(value) && typeof value.seconds === 'number') {
    return value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1000000);
  }
  return 0;
}
function v2Date(ms) { return new Date(Number(ms) || 0); }
function v2Clone(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }
function v2ShuffleArr(arr) {
  const x = (arr || []).slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = x[i]; x[i] = x[j]; x[j] = t;
  }
  return x;
}
function v2NewId(prefix) {
  return prefix + Date.now().toString(36) + '_' + crypto.randomBytes(6).toString('hex');
}

/* Thang Đúng/Sai: nằm ở exam.tfScale (mặc định {1:0.1, 2:0.25, 3:0.5, 4:1}
 * theo emx2DefaultTfScale); thiếu thì dùng mặc định [0,0.1,0.25,0.5,1]. */
function v2NormTfScale(scale) {
  const d = { ...V2_DEFAULT_TF_SCALE };
  if (!scale || typeof scale !== 'object') return d;
  const out = {};
  [1, 2, 3, 4].forEach((k) => {
    const v = Number(scale[k]);
    out[k] = (Number.isFinite(v) && v >= 0 && v <= 1) ? Math.round(v * 100) / 100 : d[k];
  });
  return out;
}
function v2TfFraction(correctCount, totalStatements, tfScale) {
  let ok = Math.max(0, Math.floor(Number(correctCount) || 0));
  const total = Math.max(0, Math.floor(Number(totalStatements) || 0));
  if (total > 0) ok = Math.min(ok, total);
  if (ok <= 0) return 0;
  const s = v2NormTfScale(tfScale);
  if (ok >= 4) return s[4];
  return s[ok] != null ? s[ok] : 0;
}

/* Hash mật khẩu phòng thi: sha256(password + ':' + assignmentId). */
function v2HashPassword(password, assignmentId) {
  return crypto.createHash('sha256').update(String(password) + ':' + String(assignmentId)).digest('hex');
}

/* Chuẩn hóa config buổi giao — mirror emx2NormAssignmentConfig trong
 * hidden_files/exam-model.js (cùng giá trị mặc định, cùng miền giá trị).
 * KHÁC BIỆT DUY NHẤT: password luôn bị ép '' ở đây — mật khẩu thật do
 * handler đọc riêng và chỉ lưu hash ở examAssignmentSecrets. */
function v2NormAssignmentConfig(src) {
  const d = {
    audienceMode: 'all', minutes: 0, minSubmitMinutes: 0, labMode: false,
    maxAttempts: 0, password: '', proctoring: 'off',
    verifyStudentInfo: { required: false, fields: [] },
    shuffle: { questions: false, groups: 'none', hideGroupTitles: false, restartNumbering: false },
    showScore: 'after-finish', showAnswers: 'never', thresholdScore: 0,
    hideWrongAnswers: false, hideAttemptStats: false, hideLeaderboard: false,
    headerInfo: '', preExamNotice: '',
  };
  src = src || {};
  const cfg = (src.config && typeof src.config === 'object') ? src.config : {};
  const val = (name, fb) => {
    if (cfg[name] != null) return cfg[name];
    if (src[name] != null && name !== 'config') return src[name];
    return fb;
  };
  d.audienceMode = ['all', 'classes', 'students'].indexOf(val('audienceMode', d.audienceMode)) >= 0
    ? val('audienceMode', d.audienceMode) : 'all';
  d.minutes = Math.max(0, Math.floor(Number(val('minutes', d.minutes)) || 0));
  d.minSubmitMinutes = Math.max(0, Math.floor(Number(val('minSubmitMinutes', d.minSubmitMinutes)) || 0));
  if (d.minutes > 0) d.minSubmitMinutes = Math.min(d.minSubmitMinutes, d.minutes);
  d.labMode = val('labMode', d.labMode) === true;
  d.maxAttempts = Math.max(0, Math.floor(Number(val('maxAttempts', d.maxAttempts)) || 0));
  d.password = ''; // xem ghi chú ở đầu hàm — không lưu mật khẩu trong config.
  d.proctoring = val('proctoring', d.proctoring) === 'screen-exit' ? 'screen-exit' : 'off';
  const vsi = val('verifyStudentInfo', d.verifyStudentInfo);
  if (vsi && typeof vsi === 'object') {
    d.verifyStudentInfo = {
      required: vsi.required === true,
      fields: Array.isArray(vsi.fields)
        ? vsi.fields.map((f) => cleanText(f, 80)).filter(Boolean).slice(0, 10) : [],
    };
  } else if (vsi === true) d.verifyStudentInfo = { required: true, fields: [] };
  const sh = val('shuffle', d.shuffle);
  if (sh === true) {
    d.shuffle = { questions: true, groups: 'none', hideGroupTitles: false, restartNumbering: false };
  } else if (sh && typeof sh === 'object') {
    d.shuffle = {
      questions: sh.questions === true,
      groups: ['none', 'all', 'by-set'].indexOf(sh.groups) >= 0 ? sh.groups : 'none',
      hideGroupTitles: sh.hideGroupTitles === true,
      restartNumbering: sh.restartNumbering === true,
    };
  }
  d.showScore = ['never', 'after-finish', 'after-all'].indexOf(val('showScore', d.showScore)) >= 0
    ? val('showScore', d.showScore) : 'after-finish';
  d.showAnswers = ['never', 'after-finish', 'after-all', 'threshold'].indexOf(val('showAnswers', d.showAnswers)) >= 0
    ? val('showAnswers', d.showAnswers) : 'never';
  d.thresholdScore = Math.max(0, Number(val('thresholdScore', d.thresholdScore)) || 0);
  d.hideWrongAnswers = val('hideWrongAnswers', d.hideWrongAnswers) === true;
  d.hideAttemptStats = val('hideAttemptStats', d.hideAttemptStats) === true;
  d.hideLeaderboard = val('hideLeaderboard', d.hideLeaderboard) === true;
  d.headerInfo = cleanText(val('headerInfo', d.headerInfo), 500);
  d.preExamNotice = cleanText(val('preExamNotice', d.preExamNotice), 2000);
  return d;
}
/* ----- Chấm điểm v2 (pure function) ----- */

function v2NormBool(v) {
  if (v === true || v === 1 || v === '1') return true;
  if (v === false || v === 0 || v === '0') return false;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (s === 'true' || s === 'đ' || s === 'd' || s === 't') return true;
    if (s === 'false' || s === 's' || s === 'f') return false;
  }
  return null;
}
function v2NumMatch(answer, accepted, tolerance, round) {
  const a = Number(String(answer).replace(',', '.'));
  const b = Number(String(accepted).replace(',', '.'));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  if (tolerance != null && Number.isFinite(Number(tolerance))) return Math.abs(a - b) <= Number(tolerance);
  if (round != null && Number.isFinite(Number(round))) {
    const f = Math.pow(10, Number(round));
    return Math.round(a * f) === Math.round(b * f);
  }
  return false;
}
/* So khớp 1 đáp án ngắn với danh sách đáp án chấp nhận: chuẩn hóa như
 * normShort (không dấu, thường, ',' -> '.') hoặc khớp số theo
 * tolerance/round của câu. */
function v2ShortOk(answer, acceptedList, tolerance, round) {
  const list = (Array.isArray(acceptedList) ? acceptedList : [acceptedList])
    .filter((x) => x != null && String(x).trim() !== '');
  if (!list.length) return false;
  const ans = answer == null ? '' : String(answer);
  if (ans.trim() === '') return false;
  return list.some((acc) => v2NumMatch(ans, acc, tolerance, round) || normShort(ans) === normShort(acc));
}

/* Chấm 1 câu lá (không phải cluster). Trả {score, possible, ok, correctCount, pending}.
 * pending=true chỉ cho essay (chờ chấm tay/AI xác nhận). */
function v2GradeLeafQuestion(q, key, answer, tfScale) {
  const possible = Number(q.points) || 0;
  const k = key || {};
  if (q.type === 'mcq') {
    const correct = Array.isArray(k.correctOptionIds) ? k.correctOptionIds : [];
    const selected = Array.isArray(answer) ? answer.map(String) : (answer == null || answer === '' ? [] : [String(answer)]);
    const correctCount = selected.filter((id) => correct.includes(id)).length;
    const ok = correct.length > 0 && selected.length === correct.length && correct.every((id) => selected.includes(id));
    return { score: ok ? possible : 0, possible, ok, correctCount, pending: false };
  }
  if (q.type === 'tf') {
    const keyArr = Array.isArray(k.tf) ? k.tf : [];
    const ansArr = Array.isArray(answer) ? answer : [];
    let total = 0, correctCount = 0;
    keyArr.forEach((expected, i) => {
      if (expected !== true && expected !== false) return; // ý chưa đánh dấu: không tính
      total++;
      if (v2NormBool(ansArr[i]) === expected) correctCount++;
    });
    const fraction = v2TfFraction(correctCount, total, tfScale);
    return { score: roundScore(possible * fraction), possible, ok: total > 0 && correctCount === total, correctCount, pending: false };
  }
  if (q.type === 'short' || q.type === 'fill' || q.type === 'drag' || q.type === 'listen') {
    const accepted = Array.isArray(k.answers) ? k.answers : [];
    if (Array.isArray(answer) && accepted.length > 1) {
      // Điền khuyết nhiều chỗ trống: chấm theo từng chỗ, điểm chia đều.
      let correctCount = 0;
      accepted.forEach((acc, i) => {
        if (v2ShortOk(answer[i], [acc], k.tolerance, k.round)) correctCount++;
      });
      return { score: roundScore(possible * correctCount / accepted.length), possible, ok: correctCount === accepted.length, correctCount, pending: false };
    }
    const ok = v2ShortOk(answer, accepted, k.tolerance, k.round);
    return { score: ok ? possible : 0, possible, ok, correctCount: ok ? 1 : 0, pending: false };
  }
  if (q.type === 'essay') {
    return { score: 0, possible, ok: null, correctCount: null, pending: true };
  }
  if (q.type === 'match') {
    const pairs = Array.isArray(k.matchPairs) ? k.matchPairs : [];
    if (!pairs.length) return { score: 0, possible, ok: false, correctCount: 0, pending: false };
    const given = {};
    if (isObject(answer)) {
      Object.entries(answer).forEach(([left, right]) => { given[String(left)] = right; });
    } else if (Array.isArray(answer)) {
      answer.forEach((item, i) => {
        if (isObject(item) && item.left != null) given[String(item.left)] = item.right;
        else if (pairs[i]) given[String(pairs[i].left)] = item;
      });
    }
    let correctCount = 0;
    pairs.forEach((p) => {
      const g = given[String(p.left)];
      if (g != null && String(g).trim() !== '' && normShort(g) === normShort(p.right)) correctCount++;
    });
    return { score: roundScore(possible * correctCount / pairs.length), possible, ok: correctCount === pairs.length, correctCount, pending: false };
  }
  if (q.type === 'order') {
    const order = Array.isArray(k.order) ? k.order : [];
    const given = Array.isArray(answer) ? answer.map(String) : [];
    if (!order.length) return { score: 0, possible, ok: false, correctCount: 0, pending: false };
    let correctCount = 0;
    order.forEach((id, i) => { if (given[i] === String(id)) correctCount++; });
    return { score: roundScore(possible * correctCount / order.length), possible, ok: correctCount === order.length && given.length === order.length, correctCount, pending: false };
  }
  return { score: 0, possible, ok: false, correctCount: 0, pending: false };
}

/* Chấm toàn đề v2 ở máy chủ. Trả {score (thang 10), got, max, essayMax,
 * essayPending, scale, detail[]}. detail KHÔNG chứa đáp án đúng/lời giải —
 * đáp án chỉ được gắn thêm lúc trả response qua v2ResultForStudent() khi
 * config cho phép. Điểm làm tròn 4 chữ số thập phân như gradeExam cũ. */
function v2GradeExam(exam, keyDoc, answers) {
  const keys = (keyDoc && keyDoc.keys) || {};
  const tfScale = v2NormTfScale(exam && exam.tfScale);
  const scale = Number((exam && exam.scale) || 10) || 10;
  let got = 0, max = 0, essayMax = 0, essayPending = false;
  const detail = [];
  const ans = isObject(answers) ? answers : {};
  const gradeOne = (q) => {
    if (!q || !q.id) return;
    if (q.type === 'cluster' && Array.isArray(q.questions)) { q.questions.forEach(gradeOne); return; }
    const r = v2GradeLeafQuestion(q, keys[q.id] || {}, ans[q.id], tfScale);
    got += r.score; max += r.possible;
    if (r.pending) { essayPending = true; essayMax += r.possible; }
    detail.push({
      questionId: q.id, stem: cleanText(q.stem || '', 500), topic: cleanText(q.topic || '', 120),
      answer: ans[q.id] == null ? '' : ans[q.id],
      score: r.score, possible: r.possible, ok: r.ok, correctCount: r.correctCount, pending: !!r.pending,
    });
  };
  ((exam && exam.sections) || []).forEach((sec) => { (sec.questions || []).forEach(gradeOne); });
  return {
    score: max > 0 ? roundScore((got / max) * 10) : 0,
    got: roundScore(got), max: roundScore(max),
    essayMax: roundScore(essayMax), essayPending, scale, detail,
  };
}

/* ----- Tách đáp án v2 (mirror emx2StripAnswers trong exam-model.js) -----
 * Trả {publicExam, answerKey}: publicExam KHÔNG còn bất kỳ trường đáp án
 * nào (mcq: correctOptionIds; tf: mảng correct; short/fill/drag/listen:
 * answers+tolerance+round; essay: rubric; match: matchPairs; order: XÁO
 * orderItems; cluster: đệ quy; explain luôn tách ra). answerKey có dạng
 * {examId, v2:true, keys:{questionId: key}, updatedAt} để lưu vào
 * examCenterKeys/{examId}. */
function splitV2Exam(exam) {
  const pub = v2Clone(exam);
  const key = {};
  const strip = (q) => {
    const k = {};
    if (q.type === 'mcq') {
      k.correctOptionIds = (q.options || []).filter((o) => o && o.correct).map((o) => o.id);
      (q.options || []).forEach((o) => { if (o) delete o.correct; });
    } else if (q.type === 'tf') {
      k.tf = (q.tfStatements || []).map((s) => (s ? s.correct : null));
      (q.tfStatements || []).forEach((s) => { if (s) delete s.correct; });
    } else if (q.type === 'short' || q.type === 'fill' || q.type === 'drag') {
      k.answers = (q.answers || []).slice();
      k.tolerance = q.tolerance; k.round = q.round;
      q.answers = [];
    } else if (q.type === 'essay') {
      k.rubric = (q.rubric || []).slice();
      q.rubric = [];
    } else if (q.type === 'match') {
      k.matchPairs = (q.matchPairs || []).slice();
      q.matchPairs = (q.matchPairs || []).map((p) => ({ left: p.left, right: '' }));
    } else if (q.type === 'order') {
      k.order = (q.orderItems || []).map((o) => o.id);
      /* XÁO TRỘN thứ tự trong bản public — giữ nguyên thứ tự thì đáp án
         đúng vẫn nằm trong đề gửi xuống trình duyệt học sinh (lỗi P0). */
      q.orderItems = v2ShuffleArr(q.orderItems || []);
    } else if (q.type === 'listen') {
      k.answers = (q.answers || []).slice();
      k.tolerance = q.tolerance; k.round = q.round;
      q.answers = [];
    } else if (q.type === 'cluster') {
      (q.questions || []).forEach((sub) => { key[sub.id] = strip(sub); });
    }
    if (q.explain) { k.explain = q.explain; q.explain = ''; }
    return k;
  };
  (pub.sections || []).forEach((sec) => {
    (sec.questions || []).forEach((q) => { key[q.id] = strip(q); });
  });
  return { publicExam: pub, answerKey: { examId: (exam && exam.id) || '', v2: true, keys: key, updatedAt: Date.now() } };
}

/* Xáo đề cho từng học sinh — mirror emx2ShuffleExamForStudent: chỉ xáo câu
 * trong từng phần + phương án MCQ (key theo OPTION ID nên an toàn); KHÔNG
 * xáo ý Đúng/Sai (key Đ/S lưu theo VỊ TRÍ); order/drag đã xáo ở strip. */
function v2ShufflePublicExam(publicExam, assignment) {
  const ex = v2Clone(publicExam);
  const cfg = (assignment && assignment.config) || {};
  const sh = cfg.shuffle || {};
  if (sh.questions !== true) return ex;
  (ex.sections || []).forEach((sec) => {
    (sec.questions || []).forEach((q) => {
      if (q.type === 'mcq' && Array.isArray(q.options) && q.options.length > 1 && q.shuffleOptions !== false) {
        q.options = v2ShuffleArr(q.options);
      }
    });
    sec.questions = v2ShuffleArr(sec.questions || []);
  });
  if (sh.groups === 'all') ex.sections = v2ShuffleArr(ex.sections || []);
  return ex;
}

/* ----- Xuất bản đề v2 lên máy chủ (Đợt 1, 26/12/2026) -----
 * Đề v2 trước đây chỉ sống trong localStorage 'edumax_exam_v2' của một trình
 * duyệt nên tạo trên máy tính thì điện thoại không thấy, học sinh không bao
 * giờ thấy. Xuất bản ghi BẢN PUBLIC (đã tách đáp án bằng splitV2Exam) vào
 * exams/{id} + khóa đáp án vào examCenterKeys/{id} — học sinh chỉ đọc đề qua
 * assignment, đáp án không bao giờ xuống trình duyệt học sinh (P0). Xuất bản
 * lại cùng id thì cập nhật, không tạo trùng. Bản xuất bản là bản phân phối:
 * muốn sửa tiếp thì sửa bản local gốc rồi xuất bản lại (không có bản khôi
 * phục riêng cho chủ đề trong đợt này). */
function v2PublishCheck(profile, exam, existing, uid) {
  if (!profile || (profile.role !== 'admin' && profile.role !== 'teacher')) return { ok: false, status: 403, code: 'exam-center/forbidden', message: 'Chỉ giáo viên/quản trị xuất bản đề thi.' };
  const id = exam && typeof exam.id === 'string' ? exam.id.trim() : '';
  if (!id) return { ok: false, status: 400, code: 'exam-center/invalid', message: 'Thiếu mã đề.' };
  if (exam.status !== 'ready') return { ok: false, status: 400, code: 'exam-center/invalid', message: 'Đề phải ở trạng thái Sẵn sàng mới xuất bản được.' };
  // 26/12/2026 (sửa lưu đề): chặn đề 0 câu lên máy chủ. Cổng "Sẵn sàng" ở
  // client chặn lỗi đỏ lúc bấm, nhưng đề đã Sẵn sàng vẫn có thể bị xóa hết
  // câu sau đó rồi bấm "Lưu lại lên máy chủ" — server là cổng cuối.
  const qCount = (exam.sections || []).reduce((s, sec) => s + ((sec.questions || []).reduce((a, q) => a + ((q && q.type === 'cluster' && Array.isArray(q.questions)) ? q.questions.length : 1), 0)), 0);
  if (!qCount) return { ok: false, status: 400, code: 'exam-center/invalid', message: 'Đề chưa có câu hỏi nào — thêm câu hỏi rồi bấm "Sẵn sàng" trước khi xuất bản.' };
  const ownerId = (existing && existing.ownerId) || exam.ownerId || uid || '';
  if (profile.role === 'teacher' && ownerId !== uid) return { ok: false, status: 403, code: 'exam-center/forbidden', message: 'Bạn chỉ xuất bản đề của mình.' };
  return { ok: true, examId: id, ownerId: ownerId };
}
/* Bản public + khóa đáp án để ghi lên máy chủ. Giữ vip/assignCount/
 * submitCount/publishedAt đã có (xuất bản lại không reset số liệu). */
function v2PublishDoc(exam, uid, existing, nowMs) {
  const split = splitV2Exam(exam);
  const now = Number(nowMs) || Date.now();
  const pub = {
    ...split.publicExam,
    ownerId: cleanText((existing && existing.ownerId) || exam.ownerId || uid || '', 120),
    ownerName: cleanText(exam.ownerName || (existing && existing.ownerName) || '', 200),
    status: 'ready',
    vip: !!(existing && existing.vip),
    assignCount: Number((existing && existing.assignCount) || 0),
    submitCount: Number((existing && existing.submitCount) || 0),
    publishedAt: (existing && existing.publishedAt) || v2Date(now),
    publishedBy: cleanText(uid || '', 120),
    updatedAt: v2Date(now),
  };
  return { pub: pub, answerKey: split.answerKey };
}
/* Meta đề để gửi xuống client (danh sách quản lý + Kỳ thi): chỉ trường hiển
 * thị, KHÔNG bao giờ kèm sections/questions (đáp án nằm trong đó nếu đề gốc
 * chưa tách — và bản public cũng không cần gửi nguyên đề xuống danh sách). */
function v2PublicExamMeta(pub) {
  if (!pub) return null;
  const qCount = (pub.sections || []).reduce((s, sec) => s + ((sec.questions || []).reduce((a, q) => a + ((q && q.type === 'cluster' && Array.isArray(q.questions)) ? q.questions.length : 1), 0)), 0);
  return {
    id: pub.id || '', title: pub.title || 'Đề thi', subject: pub.subject || '', grade: pub.grade || '',
    minutes: Number(pub.minutes) || 0, questionCount: qCount, ownerName: pub.ownerName || '',
    status: pub.status || '', vip: pub.vip === true,
    publishedAt: pub.publishedAt || null, updatedAt: pub.updatedAt || null,
    assignCount: Number(pub.assignCount) || 0,
  };
}
/* Ghi audit phía server cho exam-center (cùng hình dạng auditLogs của
 * users-units.js; KHÔNG ghi đáp án/mật khẩu vào before/after). */
async function v2WriteAudit(admin, entry) {
  const id = 'audit_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const clean = {
    id, at: Date.now(),
    actorUid: cleanText(entry.actorUid, 120), action: cleanText(entry.action, 120),
    target: cleanText(entry.target, 200), orgId: cleanText(entry.orgId || '', 120),
    before: entry.before == null ? null : entry.before,
    after: entry.after == null ? null : entry.after,
    device: cleanText(entry.device || '', 120),
  };
  await firestoreCommit(admin, [updateWrite(admin, `auditLogs/${id}`, clean)]);
  return clean;
}

/* ----- Phạm vi / cửa sổ / hạn nộp ----- */

function v2StudentInAssignment(assignment, uid, classIds) {
  if (!assignment || !uid) return false;
  if ((assignment.studentUids || []).includes(uid)) return true;
  const mine = classIds || [];
  if ((assignment.classIds || []).some((c) => mine.includes(c))) return true;
  const cfg = assignment.config || null;
  if (!cfg) return false; // assignment cũ không có config: chỉ theo danh sách.
  return (cfg.audienceMode || 'all') === 'all';
}
function v2AssignmentWindow(assignment, nowMs) {
  if (!assignment) return { ok: false, reason: 'Buổi giao đề không tồn tại.' };
  if (assignment.status === 'cancelled') return { ok: false, reason: 'Buổi giao đề đã bị hủy.' };
  if (assignment.status === 'ended') return { ok: false, reason: 'Buổi giao đề đã kết thúc.' };
  const now = Number(nowMs) || Date.now();
  const openAt = v2Ms(assignment.openAt);
  const closeAt = v2Ms(assignment.closeAt);
  if (openAt > 0 && now < openAt) return { ok: false, reason: 'Chưa tới giờ mở đề.' };
  if (closeAt > 0 && now > closeAt) return { ok: false, reason: 'Đề đã đóng.' };
  return { ok: true, reason: '' };
}
function v2EffectiveMinutes(assignment, exam) {
  const cfg = (assignment && assignment.config) || {};
  const m = Number(cfg.minutes) || Number((exam && exam.minutes)) || 0;
  return Math.max(0, Math.floor(m));
}
function v2DeadlineMs(assignment, exam, startedAt) {
  const minutes = v2EffectiveMinutes(assignment, exam);
  let deadline = minutes > 0 ? Number(startedAt) + minutes * 60000 : 0;
  const closeAt = v2Ms(assignment && assignment.closeAt);
  if (closeAt > 0) deadline = deadline > 0 ? Math.min(deadline, closeAt) : closeAt;
  return deadline;
}
/* Thời gian tối thiểu trước khi nộp: ưu tiên config.minSubmitMinutes của
 * buổi giao (0 = không ràng buộc, theo quy tắc minSubmitCheck); thiếu thì
 * exam.minSubmitMinutes; thiếu nữa thì 1/2 thời lượng. */
function v2MinSubmitMinutes(assignment, exam) {
  const cfg = (assignment && assignment.config) || {};
  if (cfg.minSubmitMinutes != null) return Math.max(0, Math.floor(Number(cfg.minSubmitMinutes) || 0));
  if (exam && exam.minSubmitMinutes != null) return Math.max(0, Math.floor(Number(exam.minSubmitMinutes) || 0));
  return Math.floor(v2EffectiveMinutes(assignment, exam) / 2);
}
function v2MaxAttemptsReached(count, maxAttempts) {
  const max = Math.max(0, Math.floor(Number(maxAttempts) || 0));
  if (max <= 0) return false;
  return Number(count) >= max;
}
/* Nộp muộn cho phép 300 giây sau hạn (cùng AUTO_SUBMIT_GRACE_MS luồng cũ);
 * expiresAt = 0 (không giới hạn thời gian) thì luôn trong hạn. */
function v2WithinGrace(expiresAt, nowMs) {
  const exp = Number(expiresAt) || 0;
  if (exp <= 0) return true;
  return Number(nowMs) <= exp + AUTO_SUBMIT_GRACE_MS;
}

/* ----- Lọc kết quả trả cho học sinh theo config ----- */

function v2CorrectDisplay(q, key) {
  if (!q || !key) return '';
  if (q.type === 'mcq') {
    const ids = key.correctOptionIds || [];
    return (q.options || []).filter((o) => ids.includes(o.id)).map((o) => o.text || '').filter(Boolean);
  }
  if (q.type === 'tf') return (key.tf || []).slice();
  if (q.type === 'short' || q.type === 'fill' || q.type === 'drag' || q.type === 'listen') return (key.answers || []).slice();
  if (q.type === 'match') return (key.matchPairs || []).slice();
  if (q.type === 'order') {
    const order = key.order || [];
    const byId = {};
    (q.orderItems || []).forEach((o) => { byId[o.id] = o.text; });
    return order.map((id) => byId[id] || id);
  }
  if (q.type === 'essay') return (key.rubric || []).slice();
  return '';
}
function v2AnswersAllowed(config, officialScore, assignment, nowMs) {
  const mode = (config && config.showAnswers) || 'never';
  if (mode === 'never') return false;
  if (officialScore == null) return false; // chưa chấm xong thì chưa lộ đáp án.
  if (mode === 'after-finish') return true;
  if (mode === 'threshold') return Number(officialScore) >= Number(config.thresholdScore || 0);
  if (mode === 'after-all') {
    const closeAt = v2Ms(assignment && assignment.closeAt);
    return (assignment && assignment.status === 'ended') || (closeAt > 0 && Number(nowMs) > closeAt);
  }
  return false;
}
function v2ScoreAllowed(config, assignment, nowMs) {
  const mode = (config && config.showScore) || 'after-finish';
  if (mode === 'never') return false;
  if (mode === 'after-finish') return true;
  if (mode === 'after-all') {
    const closeAt = v2Ms(assignment && assignment.closeAt);
    return (assignment && assignment.status === 'ended') || (closeAt > 0 && Number(nowMs) > closeAt);
  }
  return true;
}
function v2EnrichDetail(detail, exam, keyDoc, allowed, hideWrongAnswers) {
  const keys = (keyDoc && keyDoc.keys) || {};
  const byId = {};
  ((exam && exam.sections) || []).forEach((sec) => {
    (sec.questions || []).forEach((q) => {
      if (!q) return;
      byId[q.id] = q;
      if (q.type === 'cluster' && Array.isArray(q.questions)) {
        q.questions.forEach((sub) => { if (sub) byId[sub.id] = sub; });
      }
    });
  });
  return (detail || []).map((d) => {
    const out = { ...d };
    const q = byId[d.questionId];
    const key = keys[d.questionId] || {};
    const hideThis = hideWrongAnswers && d.ok === false;
    if (allowed && !hideThis && q) {
      out.correctAnswer = v2CorrectDisplay(q, key);
      if (key.explain) out.explain = key.explain;
    }
    return out;
  });
}
/* Kết quả trả cho người xem từ attempt đã lưu. stored.result.detail KHÔNG
 * bao giờ chứa đáp án đúng — đáp án chỉ gắn thêm ở đây khi config cho
 * phép. opts.teacher=true (giáo viên chủ đề/admin) bỏ qua mọi lọc. */
function v2ResultForStudent(stored, assignment, exam, keyDoc, nowMs, opts) {
  const result = (stored && stored.result) || stored || {};
  const config = (assignment && assignment.config) || (stored && stored.assignmentConfig) || {};
  const officialScore = stored && stored.officialScore != null
    ? stored.officialScore
    : (result.officialScore != null ? result.officialScore : null);
  const now = Number(nowMs) || Date.now();
  const isTeacher = !!(opts && opts.teacher);
  const showNumbers = isTeacher || (v2ScoreAllowed(config, assignment, now) && !result.essayPending);
  const ansOk = isTeacher || v2AnswersAllowed(config, officialScore, assignment, now);
  const detail = v2EnrichDetail(result.detail || [], exam || {}, keyDoc || {}, ansOk, !isTeacher && config.hideWrongAnswers === true);
  const out = {
    attemptId: result.attemptId || (stored && stored.id) || '',
    examId: result.examId || (stored && stored.examId) || '',
    assignmentId: result.assignmentId || (stored && stored.assignmentId) || '',
    title: result.title || '',
    max: result.max || 0,
    essayMax: result.essayMax || 0,
    essayPending: !!result.essayPending,
    submittedAt: result.submittedAt || v2Ms(stored && stored.submittedAt) || 0,
    reason: result.reason || '',
    wrongQuestionIds: result.wrongQuestionIds || (stored && stored.wrongQuestionIds) || [],
    detail,
  };
  if (showNumbers) {
    out.score = result.score != null ? result.score : officialScore;
    out.got = result.got;
    out.officialScore = officialScore;
  }
  return out;
}

/* Buổi giao trả cho client: KHÔNG bao giờ kèm studentUids đầy đủ cho học
 * sinh (lộ uid bạn cùng lớp) và không kèm mật khẩu (config.password = ''). */
/* Cấu hình public của buổi giao (đợt hợp nhất phòng thi, 25/12/2026):
 * v2NormAssignmentConfig đã chuẩn hóa + ép password='' nên trả thẳng —
 * hàm này từng được gọi ở 4 chỗ mà chưa định nghĩa (lỗi 502 ở
 * v2StartAttempt/v2ListMyAssignments/v2CreateAssignment). */
function v2PublicAssignmentConfig(a) {
  return v2NormAssignmentConfig(a || {});
}
function v2PublicAssignment(a, forStudent, nowMs) {
  const cfg = v2PublicAssignmentConfig(a);
  const now = Number(nowMs) || Date.now();
  const openAt = v2Ms(a.openAt);
  const closeAt = v2Ms(a.closeAt);
  let effectiveStatus = a.status;
  if (a.status !== 'cancelled' && a.status !== 'ended') {
    if (openAt > 0 && now < openAt) effectiveStatus = 'scheduled';
    else if (closeAt > 0 && now > closeAt) effectiveStatus = 'ended';
    else effectiveStatus = 'live';
  }
  const out = {
    id: a.id, examId: a.examId, examTitle: a.examTitle || '', subject: a.subject || '',
    classIds: a.classIds || [], openAt, closeAt,
    status: a.status, effectiveStatus,
    proctoringLevel: a.proctoringLevel, violationThreshold: a.violationThreshold,
    config: cfg, ownerId: a.ownerId || '', hasPassword: a.hasPassword === true,
    createdAt: v2Ms(a.createdAt),
  };
  if (!forStudent) out.studentUids = a.studentUids || [];
  return out;
}

/* ----- Đọc Firestore cho luồng v2 ----- */

async function v2AttemptsFor(admin, assignmentId, uid) {
  const all = await firestoreList(admin, 'attempts');
  return all.filter((a) => a && a.assignmentId === assignmentId && a.studentUid === uid);
}
async function v2ClassStudentUids(admin, classIds) {
  const out = [];
  for (const cid of classIds || []) {
    const cls = await firestoreGet(admin, `classes/${cid}`);
    if (!cls) throw new ApiError(400, `Không tìm thấy lớp ${cid}.`, 'exam-center/not-found');
    (cls.studentIds || []).forEach((s) => { if (s && !out.includes(s)) out.push(s); });
  }
  return out;
}

/* ----- Bảng vàng người học (26/12/2026) -----
 * Hệ điểm thật, bắt đầu từ 0, chỉ cộng qua API máy chủ:
 *  điểm danh +1 (1 lần/ngày), học kĩ học liệu +1 (1 lần/tài liệu),
 *  làm đề nghiêm túc +2 (1 lần/bài làm đã chấm qua API), hỏi hay +1
 *  (1 lần/tin nhắn, giáo viên đánh dấu). Tối đa 30 điểm/ngày (giờ VN).
 * Sổ điểm goldLedger ghi từng lần cộng, doc id {uid}_{dayId}_{kind}_{refId},
 * ghi bằng currentDocument.exists:false trong cùng commit với goldTotals
 * nên không cộng trùng dù gọi API 2 lần. Đủ 20 điểm đổi 1 voucher mở 1 đề VIP.
 * Các hàm thuần gold* ở đây trùng logic với hidden_files/gold-board-logic.js
 * (client) — đổi số điểm/trần thì đổi cả hai bên. */
const GOLD_CHECKIN_POINTS = 1;
const GOLD_MATERIAL_POINTS = 1;
const GOLD_EXAM_POINTS = 2;
const GOLD_QUESTION_POINTS = 1;
const GOLD_DAILY_CAP = 30;
const GOLD_VOUCHER_COST = 20;
const GOLD_TOP_N = 10;
const GOLD_MIN_STUDENTS_PER_SCHOOL = 3;
function goldDayId(nowMs) {
  return new Date(nowMs == null ? Date.now() : nowMs).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
}
function goldMaskName(username) {
  const u = String(username == null ? '' : username);
  const tail = u.slice(3);
  return '***' + (tail || u);
}
function goldLedgerId(uid, dayId, kind, refId) {
  const clean = (v) => String(v == null ? '' : v).replace(/[^A-Za-z0-9_\-]/g, '_');
  return clean(uid) + '_' + clean(dayId) + '_' + clean(kind) + '_' + clean(refId);
}
function goldNormSchool(name) {
  return String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}
function goldAwardAmount(requested, dailySoFar) {
  const want = Math.max(0, Math.floor(Number(requested) || 0));
  const left = Math.max(0, GOLD_DAILY_CAP - Math.max(0, Math.floor(Number(dailySoFar) || 0)));
  return Math.min(want, left);
}
function goldTopPersonal(totals) {
  const rows = (totals || []).filter((t) => t && (Number(t.points) || 0) > 0);
  rows.sort((a, b) => {
    const d = (Number(b.points) || 0) - (Number(a.points) || 0);
    if (d) return d;
    return String(a.uid || '') < String(b.uid || '') ? -1 : 1;
  });
  return rows.slice(0, GOLD_TOP_N).map((t, i) => ({ uid: t.uid, name: t.name || '', username: t.username || '', school: t.school || '', points: Number(t.points) || 0, rank: i + 1 }));
}
function goldClassNames(totalsRow, classNameById) {
  const ids = (totalsRow && Array.isArray(totalsRow.classIds)) ? totalsRow.classIds : [];
  return ids.map((cid) => (classNameById && classNameById[cid]) || 'Lớp học').filter((n, i, arr) => arr.indexOf(n) === i);
}
function goldGroupSchools(totals, classNameById) {
  const byNorm = {};
  const order = [];
  (totals || []).forEach((t) => {
    if (!t || (Number(t.points) || 0) <= 0) return;
    const school = String(t.school || '').trim();
    if (!school) return;
    const norm = goldNormSchool(school);
    if (!byNorm[norm]) { byNorm[norm] = { name: school, students: [] }; order.push(norm); }
    byNorm[norm].students.push(t);
  });
  const out = [];
  order.forEach((norm) => {
    const g = byNorm[norm];
    if (g.students.length < GOLD_MIN_STUDENTS_PER_SCHOOL) return;
    const students = g.students.slice().sort((a, b) => {
      const d = (Number(b.points) || 0) - (Number(a.points) || 0);
      if (d) return d;
      return String(a.uid || '') < String(b.uid || '') ? -1 : 1;
    });
    const points = students.reduce((s, t) => s + (Number(t.points) || 0), 0);
    // Tên học sinh ở tab trường luôn che bớt (maskedName) — username/tên đầy
    // đủ không bao giờ rời máy chủ qua goldBoard, kể cả với khách.
    const top = students.slice(0, 3).map((t, i) => ({ uid: t.uid, maskedName: goldMaskName(t.username || t.name), points: Number(t.points) || 0, rank: i + 1, classNames: goldClassNames(t, classNameById) }));
    const byClass = {};
    const classOrder = [];
    students.forEach((t) => {
      (Array.isArray(t.classIds) ? t.classIds : []).forEach((cid) => {
        if (!byClass[cid]) { byClass[cid] = { id: cid, students: [] }; classOrder.push(cid); }
        byClass[cid].students.push(t);
      });
    });
    const classes = classOrder.map((cid) => {
      const cs = byClass[cid];
      const cstudents = cs.students.slice().sort((a, b) => (Number(b.points) || 0) - (Number(a.points) || 0));
      return {
        id: cid,
        name: (classNameById && classNameById[cid]) || 'Lớp học',
        studentCount: cs.students.length,
        points: cstudents.reduce((s, t) => s + (Number(t.points) || 0), 0),
        top: cstudents.slice(0, 3).map((t, i) => ({ uid: t.uid, maskedName: goldMaskName(t.username || t.name), points: Number(t.points) || 0, rank: i + 1 })),
      };
    }).sort((a, b) => b.points - a.points);
    out.push({ name: g.name, studentCount: students.length, points, top, classes });
  });
  out.sort((a, b) => b.points - a.points);
  return out;
}
/* Doc goldTotals đầy đủ (ghi toàn bộ mỗi lần để update không mask cũng đúng). */
function goldBuildTotals(uid, profile, classIds, prev, patch) {
  const p = prev || {};
  const pt = patch || {};
  const daily = { ...(isObject(p.daily) ? p.daily : {}) };
  if (isObject(pt.daily)) Object.assign(daily, pt.daily);
  return {
    uid,
    name: cleanText((profile && (profile.name || profile.displayName)) || '', 120),
    username: cleanText((profile && profile.username) || '', 120),
    school: cleanText((profile && (profile.school || profile.workUnit)) || '', 200),
    classIds: (classIds || []).map((c) => String(c)),
    points: pt.points != null ? pt.points : (Number(p.points) || 0),
    vouchers: pt.vouchers != null ? pt.vouchers : (Number(p.vouchers) || 0),
    daily,
    updatedAt: v2Date(Date.now()),
  };
}
/* Liệt kê toàn bộ một collection (theo nextPageToken) — goldTotals có ~500 HS
 * nên firestoreList (pageSize 200, không phân trang) sẽ thiếu. */
async function goldListAll(admin, collection) {
  const out = [];
  let pageToken = '';
  do {
    const url = `${documentsBase(admin.projectId)}/${collection}?pageSize=200${pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''}`;
    const data = await firestoreRequest(admin, url, { method: 'GET' });
    (data.documents || []).forEach((d) => { const p = parseFirestoreDoc(d); if (p) out.push(p); });
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return out;
}
/* Cộng điểm cho một học sinh: kiểm tra trùng (ledger) + trần 30/ngày, rồi ghi
 * ledger (exists:false) + totals trong 1 commit. Trả {awarded} — 0 khi trùng
 * hoặc đã đủ trần. Lỗi commit vì ledger đã tồn tại (đua) thì trả duplicate. */
async function goldAward(admin, uid, profile, classIds, kind, points, refId) {
  const dayId = goldDayId(Date.now());
  const ledgerId = goldLedgerId(uid, dayId, kind, refId);
  const existing = await firestoreGet(admin, `goldLedger/${ledgerId}`);
  if (existing) return { ok: true, awarded: 0, duplicate: true, dayId };
  const totals = await firestoreGet(admin, `goldTotals/${uid}`);
  const dailySoFar = totals && isObject(totals.daily) ? (Number(totals.daily[dayId]) || 0) : 0;
  const awarded = goldAwardAmount(points, dailySoFar);
  if (awarded <= 0) return { ok: true, awarded: 0, capped: true, dayId };
  const now = Date.now();
  const next = goldBuildTotals(uid, profile, classIds, totals, { points: (Number(totals && totals.points) || 0) + awarded, daily: { [dayId]: dailySoFar + awarded } });
  const ledger = { id: ledgerId, uid, dayId, kind, points: awarded, refId: String(refId), at: v2Date(now), school: next.school };
  try {
    await firestoreCommit(admin, [
      updateWrite(admin, `goldLedger/${ledgerId}`, ledger, { exists: false }),
      updateWrite(admin, `goldTotals/${uid}`, next),
    ]);
  } catch (e) {
    const again = await firestoreGet(admin, `goldLedger/${ledgerId}`);
    if (again) return { ok: true, awarded: 0, duplicate: true, dayId };
    throw e;
  }
  return { ok: true, awarded, capped: awarded < points, dayId, dailyPoints: dailySoFar + awarded, points: next.points, vouchers: next.vouchers };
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
    const body=await readBody(req), action=cleanText(body.action,40);
    // Bảng vàng (goldBoard) và danh sách đề đã xuất bản (v2ListPublishedExams)
    // là công khai: khách chưa đăng nhập vẫn xem được bảng (tên che bớt) /
    // danh sách đề. Đọc body trước để biết action rồi mới xác thực —
    // token không hợp lệ thì hai action công khai chạy chế độ khách, các
    // action khác vẫn 401 như cũ; tài khoản chưa duyệt gọi hai action công
    // khai cũng chỉ xem như khách.
    let payload=null;
    try{payload=await verifyFirebaseToken(auth.startsWith('Bearer ')?auth.slice(7):'',projectId)}catch(_){
      if(action!=='goldBoard'&&action!=='v2ListPublishedExams')throw new ApiError(401,'Phiên đăng nhập chưa hợp lệ.','exam-center/auth');
    }
    const admin=await getAdminAccess(req);
    let profile=null, classIds=[];
    if(payload){
      try{profile=await requireApprovedUser(admin,payload.sub);classIds=await myClassIds(admin,payload.sub,profile);}
      catch(e){if(action!=='goldBoard'&&action!=='v2ListPublishedExams')throw e;}
    }
    let result;
    if(action==='list'){
      const [exams,rounds]=await Promise.all([firestoreList(admin,'examCenterExams'),firestoreList(admin,'examCenterRounds')]);
      const vis=exams.filter(x=>visible(profile,payload.sub,x,classIds));
      const out=[];
      for(const exam of vis){
        if(canManage(profile,payload.sub,exam)){
          const keyDoc=await firestoreGet(admin,`examCenterKeys/${exam.id}`);
          out.push(mergeKeys(exam,keyDoc));
        }else out.push(metadataExam(exam));
      }
      result={ok:true,exams:out,rounds:rounds.filter(x=>visible(profile,payload.sub,x,classIds))};
    }else if(action==='upsertExam'||action==='upsertRound'){
      if(!isStaff(profile))throw new ApiError(403,'Chỉ giáo viên/quản trị tạo đề và đợt thi.','exam-center/forbidden');
      const isExam=action==='upsertExam';
      // Giáo viên lưu đề mà chưa chọn môn -> 403 "Chưa chọn môn thi.".
      // cleanExam chặn môn trống bằng 400 cho mọi vai trò nên kiểm tra
      // này phải đặt trước cleanExam mới tới được giáo viên.
      if(isExam&&profile.role==='teacher'&&!cleanText(isObject(body.exam)?body.exam.subject:'',80))
        throw new ApiError(403,'Chưa chọn môn thi.','exam-center/subject-forbidden');
      const item=isExam?cleanExam(body.exam,payload.sub,profile):cleanRound(body.round,payload.sub,profile);
      if(profile.role==='teacher'&&item.classIds.some(id=>!classIds.includes(id)))throw new ApiError(403,'Giáo viên chỉ gắn lớp mình phụ trách.','exam-center/class-forbidden');
      // Phạm vi môn dạy (Phụ lục C, C3): giáo viên chỉ được tạo/lưu đề
      // môn mình dạy. Quản trị đi qua không kiểm tra; upsertRound không
      // mang môn nên không kiểm tra ở đó (quyền sở hữu đề đã có canManage).
      if(isExam&&profile.role==='teacher'){
        const assignments=await firestoreList(admin,'teachingAssignments');
        const allowed=teacherAllowedSubjects(profile,assignments,payload.sub);
        if(!allowed.length)throw new ApiError(403,'Tài khoản của bạn chưa được ghi môn dạy — liên hệ quản trị hệ thống để được ghi môn trước khi tạo đề.','exam-center/subject-forbidden');
        if(!allowed.includes(item.subject))throw new ApiError(403,`Giáo viên chỉ được tạo đề môn ${allowed.join(', ')}. Môn '${item.subject}' không thuộc môn dạy của bạn.`,'exam-center/subject-forbidden');
      }
      const collection=isExam?'examCenterExams':'examCenterRounds';
      const existing=await firestoreGet(admin,`${collection}/${item.id}`);
      if(existing&&!canManage(profile,payload.sub,existing))throw new ApiError(403,'Bạn chỉ quản lý dữ liệu của mình.','exam-center/forbidden');
      if(!isExam){
        const exam=await firestoreGet(admin,`examCenterExams/${item.examId}`);
        if(!exam||exam.status==='draft')throw new ApiError(400,'Đề liên kết chưa xuất bản.','exam-center/exam-draft');
        if(!canManage(profile,payload.sub,exam))throw new ApiError(403,'Bạn chỉ tạo đợt từ đề của mình.','exam-center/forbidden');
      }
      if(isExam){
        const sp=splitExam(item);
        await firestoreCommit(admin,[updateWrite(admin,`examCenterExams/${item.id}`,sp.clean),updateWrite(admin,`examCenterKeys/${item.id}`,sp.keys)]);
        result={ok:true,item};
      }else{
        await firestoreCommit(admin,[updateWrite(admin,`${collection}/${item.id}`,item)]);
        result={ok:true,item};
      }
    }else if(action==='deleteExam'){
      if(!isStaff(profile))throw new ApiError(403,'Không có quyền xóa đề.','exam-center/forbidden');
      const id=cleanId(body.examId,80), existing=id&&await firestoreGet(admin,`examCenterExams/${id}`);
      if(!existing)throw new ApiError(404,'Không tìm thấy đề.','exam-center/not-found');
      if(!canManage(profile,payload.sub,existing))throw new ApiError(403,'Bạn chỉ xóa đề của mình.','exam-center/forbidden');
      const rounds=await firestoreList(admin,'examCenterRounds');
      if(rounds.some(r=>r.examId===id))throw new ApiError(400,'Đề đã liên kết đợt thi, không xóa được.','exam-center/linked');
      await firestoreCommit(admin,[{delete:docName(admin.projectId,`examCenterExams/${id}`)},{delete:docName(admin.projectId,`examCenterKeys/${id}`)}]);
      result={ok:true};
    }else if(action==='startAttempt'){
      const roundId=cleanId(body.roundId,80), examIdReq=cleanId(body.examId,80);
      let round=null,exam=null;
      if(roundId){
        round=await firestoreGet(admin,`examCenterRounds/${roundId}`);
        if(!round||round.cancelled)throw new ApiError(404,'Không tìm thấy đợt thi đang mở.','exam-center/not-found');
        const now=Date.now();
        if(now<round.startAt||now>round.endAt)throw new ApiError(403,'Đợt thi chưa mở hoặc đã kết thúc.','exam-center/round-closed');
        if(profile.role==='student'&&!(round.classIds||[]).some(id=>classIds.includes(id)))throw new ApiError(403,'Bạn không thuộc lớp của đợt thi này.','exam-center/forbidden');
        exam=await firestoreGet(admin,`examCenterExams/${round.examId}`);
      }else if(examIdReq){
        exam=await firestoreGet(admin,`examCenterExams/${examIdReq}`);
        if(!exam||!canManage(profile,payload.sub,exam))throw new ApiError(403,'Chỉ giáo viên chủ đề/quản trị xem thử đề ngoài đợt thi.','exam-center/forbidden');
      }else throw new ApiError(400,'Thiếu đợt thi.','exam-center/invalid');
      if(!exam)throw new ApiError(404,'Không tìm thấy đề thi.','exam-center/not-found');
      const code=cleanText(body.examCode||(round&&round.examCode)||'',20);
      const attemptId=payload.sub+'_'+(round?round.id:'preview_'+exam.id);
      let attempt=await firestoreGet(admin,`examCenterAttempts/${attemptId}`);
      if(!attempt){
        attempt={id:attemptId,uid:payload.sub,examId:exam.id,roundId:round?round.id:'',examCode:code,answers:{},orientation:'',startedAt:Date.now(),expiresAt:round?round.endAt:Date.now()+((exam.minutes||45)*60000),submittedAt:0,result:null};
        await firestoreCommit(admin,[updateWrite(admin,`examCenterAttempts/${attemptId}`,attempt)]);
      }
      const variant=(exam.variants||[]).find(v=>String(v.code||'')===String(attempt.examCode||code));
      const questions=variant?variant.questions:(exam.questions||[]);
      result={ok:true,attempt:{id:attempt.id,startedAt:attempt.startedAt,expiresAt:attempt.expiresAt,answers:attempt.answers||{},orientation:attempt.orientation||'',submittedAt:attempt.submittedAt||0,result:attempt.result||null},exam:{...metadataExam(exam),questions,code:attempt.examCode||code}};
    }else if(action==='saveAttempt'||action==='submitAttempt'){
      const attemptId=cleanId(body.attemptId,160);
      const attempt=attemptId&&await firestoreGet(admin,`examCenterAttempts/${attemptId}`);
      if(!attempt||attempt.uid!==payload.sub)throw new ApiError(403,'Lượt thi không thuộc tài khoản của bạn.','exam-center/forbidden');
      if(attempt.submittedAt)throw new ApiError(400,'Bài đã nộp, không sửa được nữa.','exam-center/submitted');
      const answers=isObject(body.answers)?body.answers:(attempt.answers||{});
      const orientation=cleanText(body.orientation||attempt.orientation||'',20);
      if(action==='saveAttempt'){
        if(Date.now()>attempt.expiresAt+300000)throw new ApiError(403,'Đã hết thời gian lưu bài.','exam-center/expired');
        const next={...attempt,answers,orientation,updatedAt:Date.now()};
        await firestoreCommit(admin,[updateWrite(admin,`examCenterAttempts/${attemptId}`,next)]);
        result={ok:true,attempt:{id:attemptId,answers,orientation}};
      }else{
        if(Date.now()>attempt.expiresAt+300000)throw new ApiError(403,'Đã quá hạn nộp bài.','exam-center/expired');
        const exam=await firestoreGet(admin,`examCenterExams/${attempt.examId}`);
        const keyDoc=await firestoreGet(admin,`examCenterKeys/${attempt.examId}`);
        if(!exam||!keyDoc)throw new ApiError(404,'Không tìm thấy đề hoặc khóa chấm.','exam-center/not-found');
        const reason=cleanText(body.reason||'manual',30);
        const minCheck=minSubmitCheck(exam,attempt,Date.now(),reason);
        if(!minCheck.ok){
          const mins=Math.floor(minCheck.remainingSec/60), secs=minCheck.remainingSec%60;
          throw new ApiError(403,`Chưa đủ thời gian tối thiểu để nộp bài. Còn ${mins} phút ${secs} giây nữa mới được nộp.`,'exam-center/min-time');
        }
        const graded=gradeExam(exam,keyDoc,attempt.examCode,answers,orientation);
        const out={id:attemptId,examId:exam.id,examCode:attempt.examCode||'',roundId:attempt.roundId||'',title:exam.title,orientation,...graded,reason,at:Date.now()};
        const next={...attempt,answers,orientation,submittedAt:Date.now(),result:out};
        await firestoreCommit(admin,[updateWrite(admin,`examCenterAttempts/${attemptId}`,next)]);
        result={ok:true,result:out};
      }
    }else if(action==='migrateKeys'){
      if(profile.role!=='admin')throw new ApiError(403,'Chỉ quản trị di trú khóa đáp án.','exam-center/forbidden');
      const exams=await firestoreList(admin,'examCenterExams');
      const backupId='backup_'+Date.now();
      const payloadJson=JSON.stringify(exams);
      const hash=crypto.createHash('sha256').update(payloadJson).digest('hex');
      await firestoreCommit(admin,[updateWrite(admin,`examCenterBackups/${backupId}`,{id:backupId,createdAt:Date.now(),count:exams.length,hash,exams})]);
      const verify=await firestoreGet(admin,`examCenterBackups/${backupId}`);
      if(!verify||verify.count!==exams.length||verify.hash!==hash)throw new ApiError(502,'Sao lưu chưa kiểm chứng được, chưa di trú.','exam-center/backup');
      let migrated=0;
      for(const exam of exams){
        const sp=splitExam(exam);
        const existingKeys=await firestoreGet(admin,`examCenterKeys/${exam.id}`);
        const writes=[updateWrite(admin,`examCenterExams/${exam.id}`,sp.clean)];
        if(!existingKeys||JSON.stringify(sp.keys.base)!=='{}')writes.push(updateWrite(admin,`examCenterKeys/${exam.id}`,sp.keys));
        await firestoreCommit(admin,writes);migrated++;
      }
      result={ok:true,backupId,count:exams.length,migrated,hash};
    }else if(action==='v2CreateAssignment'){
      // Giáo viên/quản trị tạo buổi giao đề v2. Vai trò 'unit' đã gỡ 25/12
      // nên v2 chỉ chấp nhận admin + teacher (chủ đề).
      if(profile.role!=='admin'&&profile.role!=='teacher')throw new ApiError(403,'Chỉ giáo viên/quản trị tạo buổi giao đề.','exam-center/forbidden');
      const myClasses=classIds; // lớp caller phụ trách (tính ở đầu handler) — giữ trước khi đặt tên biến cục bộ.
      const examId=cleanId(body.examId,80);
      if(!examId)throw new ApiError(400,'Thiếu mã đề.','exam-center/invalid');
      const exam=await firestoreGet(admin,`exams/${examId}`);
      if(!exam)throw new ApiError(404,'Không tìm thấy đề thi v2.','exam-center/not-found');
      if(profile.role==='teacher'&&exam.ownerId!==payload.sub)throw new ApiError(403,'Bạn chỉ giao đề của mình.','exam-center/forbidden');
      if(profile.role==='teacher'){
        const tas=await firestoreList(admin,'teachingAssignments');
        const allowed=teacherAllowedSubjects(profile,tas,payload.sub);
        if(!allowed.length)throw new ApiError(403,'Tài khoản của bạn chưa được ghi môn dạy — liên hệ quản trị hệ thống để được ghi môn trước khi tạo đề.','exam-center/subject-forbidden');
        if(!allowed.includes(exam.subject))throw new ApiError(403,`Giáo viên chỉ được giao đề môn ${allowed.join(', ')}. Môn '${exam.subject}' không thuộc môn dạy của bạn.`,'exam-center/subject-forbidden');
      }
      // Mật khẩu đọc riêng, KHÔNG đi qua config lưu trữ (xem v2NormAssignmentConfig).
      const rawPassword=cleanText((body.config&&body.config.password)||body.password||'',100);
      const cfg=v2NormAssignmentConfig(body);
      const explicitMode=(body.config&&body.config.audienceMode)||body.audienceMode;
      if(!explicitMode){
        cfg.audienceMode=(Array.isArray(body.classIds)&&body.classIds.length)?'classes'
          :(Array.isArray(body.studentUids)&&body.studentUids.length)?'students':'classes';
      }
      let targetClassIds=[];
      if(cfg.audienceMode==='classes'){
        targetClassIds=(Array.isArray(body.classIds)?body.classIds:[]).map((x)=>cleanId(x,80)).filter(Boolean).slice(0,V2_MAX_CLASSES_PER_ASSIGNMENT);
        if(!targetClassIds.length)throw new ApiError(400,'Buổi giao cho lớp cần ít nhất 1 lớp.','exam-center/invalid');
      }
      if(profile.role==='teacher'&&targetClassIds.some((id)=>!myClasses.includes(id)))throw new ApiError(403,'Giáo viên chỉ giao cho lớp mình phụ trách.','exam-center/class-forbidden');
      // studentUids GHI TỪ DANH SÁCH LỚP LẤY Ở SERVER — không tin client.
      let studentUids=[];
      let droppedStudentCount=0;
      if(cfg.audienceMode==='all'){
        targetClassIds=[]; studentUids=[];
      }else if(cfg.audienceMode==='classes'){
        studentUids=await v2ClassStudentUids(admin,targetClassIds);
      }else{
        const wanted=(Array.isArray(body.studentUids)?body.studentUids:[]).map((x)=>cleanId(x,80)).filter(Boolean).slice(0,1000);
        if(!wanted.length)throw new ApiError(400,'Buổi giao cho học sinh cần ít nhất 1 học sinh.','exam-center/invalid');
        if(profile.role==='teacher'){
          const allowedUids=await v2ClassStudentUids(admin,myClasses);
          studentUids=wanted.filter((u)=>allowedUids.includes(u));
          droppedStudentCount=wanted.length-studentUids.length;
          if(!studentUids.length)throw new ApiError(403,'Không có học sinh nào trong phạm vi lớp bạn phụ trách.','exam-center/forbidden');
        }else studentUids=wanted; // admin tin cậy: chấp nhận danh sách đã gửi.
      }
      if(cfg.audienceMode!=='all'&&!targetClassIds.length&&!studentUids.length)throw new ApiError(400,'Buổi giao đề phải giao cho ít nhất 1 lớp hoặc 1 học sinh (hoặc chọn đối tượng "Tất cả học sinh").','exam-center/invalid');
      if(studentUids.length>V2_MAX_STUDENT_UIDS)throw new ApiError(400,'Số học sinh vượt giới hạn cho phép.','exam-center/invalid');
      const openAt=cleanNumber(body.openAt,0)||Date.now();
      const closeAt=cleanNumber(body.closeAt,0)||0; // 0 = không giới hạn (khớp model + Rules đã sửa 25/12)
      if(closeAt!==0&&closeAt<=openAt)throw new ApiError(400,'Giờ đóng đề phải sau giờ mở (hoặc để trống = không giới hạn).','exam-center/invalid');
      const level=V2_PROCTORING_LEVELS.includes(body.proctoringLevel)?body.proctoringLevel:(cfg.proctoring==='screen-exit'?'standard':'off');
      const violationThreshold=Number(body.violationThreshold)>=1&&Number(body.violationThreshold)<=10?Math.floor(Number(body.violationThreshold)):3;
      const assignmentId=v2NewId('asg_');
      const assignment={id:assignmentId,examId:exam.id,examTitle:cleanText(exam.title,300),subject:cleanText(exam.subject,100),classIds:targetClassIds,studentUids,openAt:v2Date(openAt),closeAt:v2Date(closeAt),status:'scheduled',proctoringLevel:level,violationThreshold,config:cfg,ownerId:payload.sub,orgId:'',hasPassword:rawPassword.length>0,createdAt:v2Date(Date.now()),updatedAt:v2Date(Date.now())};
      // Tách đáp án ngay khi giao: đề gốc có đáp án KHÔNG BAO GIỜ đi qua response.
      const sp=splitV2Exam(exam);
      const writes=[
        updateWrite(admin,`examAssignments/${assignmentId}`,assignment),
        updateWrite(admin,`examCenterKeys/${exam.id}`,sp.answerKey),
        updateWrite(admin,`exams/${exam.id}`,{assignCount:(Number(exam.assignCount)||0)+1},{updateMask:['assignCount']}),
      ];
      if(rawPassword.length>0)writes.push(updateWrite(admin,`examAssignmentSecrets/${assignmentId}`,{assignmentId,passwordHash:v2HashPassword(rawPassword,assignmentId),createdAt:v2Date(Date.now()),updatedAt:v2Date(Date.now())}));
      await firestoreCommit(admin,writes);
      result={ok:true,assignment:v2PublicAssignment(assignment,false,Date.now()),studentCount:studentUids.length,droppedStudentCount};
    }else if(action==='v2ListMyAssignments'){
      const now=Date.now();
      const all=await firestoreList(admin,'examAssignments');
      const attempts=await firestoreList(admin,'attempts');
      if(profile.role==='student'){
        const mine=all.filter((a)=>a&&a.status!=='cancelled'&&v2StudentInAssignment(a,payload.sub,classIds));
        const counts={};
        attempts.forEach((t)=>{if(t&&t.studentUid===payload.sub&&(t.status==='doing'||t.status==='submitted'))counts[t.assignmentId]=(counts[t.assignmentId]||0)+1;});
        result={ok:true,assignments:mine.map((a)=>({...v2PublicAssignment(a,true,now),attemptCount:counts[a.id]||0}))};
      }else if(profile.role==='teacher'||profile.role==='admin'){
        const mine=profile.role==='admin'?all:all.filter((a)=>a&&a.ownerId===payload.sub);
        const counts={};
        attempts.forEach((t)=>{if(t&&t.status==='submitted')counts[t.assignmentId]=(counts[t.assignmentId]||0)+1;});
        result={ok:true,assignments:mine.map((a)=>({...v2PublicAssignment(a,false,now),submittedCount:counts[a.id]||0}))};
      }else throw new ApiError(403,'Vai trò này không xem được buổi giao đề.','exam-center/forbidden');
    }else if(action==='v2StartAttempt'){
      const assignmentId=cleanId(body.assignmentId,80);
      const assignment=assignmentId&&await firestoreGet(admin,`examAssignments/${assignmentId}`);
      if(!assignment)throw new ApiError(404,'Không tìm thấy buổi giao đề.','exam-center/not-found');
      const win=v2AssignmentWindow(assignment,Date.now());
      if(!win.ok)throw new ApiError(403,win.reason,'exam-center/closed');
      if(!v2StudentInAssignment(assignment,payload.sub,classIds))throw new ApiError(403,'Đề này không giao cho bạn.','exam-center/forbidden');
      const cfg=v2NormAssignmentConfig(assignment.config?{config:assignment.config}:{});
      if(assignment.hasPassword){
        const secret=await firestoreGet(admin,`examAssignmentSecrets/${assignmentId}`);
        if(!secret||!secret.passwordHash)throw new ApiError(502,'Phòng thi chưa đặt mật khẩu đúng cách.','exam-center/config');
        if(v2HashPassword(cleanText(body.password||'',100),assignmentId)!==secret.passwordHash)throw new ApiError(403,'Mật khẩu phòng thi chưa đúng.','exam-center/password');
      }
      const exam=await firestoreGet(admin,`exams/${assignment.examId}`);
      if(!exam)throw new ApiError(404,'Không tìm thấy đề thi.','exam-center/not-found');
      const writes=[];
      let keyDoc=await firestoreGet(admin,`examCenterKeys/${exam.id}`);
      if(!keyDoc||keyDoc.v2!==true){
        // Đề chưa tách đáp án (giao trước đợt API): tự tách ngay tại đây.
        keyDoc=splitV2Exam(exam).answerKey;
        writes.push(updateWrite(admin,`examCenterKeys/${exam.id}`,keyDoc));
      }
      const publicExam=v2ShufflePublicExam(splitV2Exam(exam).publicExam,assignment);
      const now=Date.now();
      const mine=await v2AttemptsFor(admin,assignmentId,payload.sub);
      const doing=mine.find((a)=>a&&a.status==='doing');
      if(doing){
        // Tiếp tục lượt đang làm dở — không tạo lượt mới, không tính thêm lượt.
        if(writes.length)await firestoreCommit(admin,writes);
        const deadline=v2DeadlineMs(assignment,exam,v2Ms(doing.startedAt));
        result={ok:true,resumed:true,attempt:{id:doing.id,assignmentId,examId:exam.id,startedAt:v2Ms(doing.startedAt),expiresAt:deadline,deadlineMs:deadline,answers:doing.answers||{},notes:doing.notes||{},highlights:doing.highlights||{},status:'doing'},exam:publicExam,config:v2PublicAssignmentConfig(assignment),proctoringLevel:assignment.proctoringLevel||'off',violationThreshold:Number(assignment.violationThreshold)||3};
      }else{
        const count=mine.filter((a)=>a&&(a.status==='doing'||a.status==='submitted')).length;
        if(v2MaxAttemptsReached(count,cfg.maxAttempts))throw new ApiError(403,`Bạn đã hết số lượt làm cho đề này (${cfg.maxAttempts} lượt).`,'exam-center/max-attempts');
        const attemptId=v2NewId('att_');
        const deadline=v2DeadlineMs(assignment,exam,now);
        const attempt={id:attemptId,assignmentId,examId:exam.id,studentUid:payload.sub,status:'doing',startedAt:v2Date(now),submittedAt:null,officialScore:null,gradedAt:null,gradedBy:null,ownerId:assignment.ownerId||'',orgId:'',answers:{},notes:{},highlights:{},questionScores:{},violations:0,expiresAt:v2Date(deadline),deadlineMs:deadline,examTitle:cleanText(exam.title,300),subject:cleanText(exam.subject,100),assignmentConfig:cfg,createdAt:v2Date(now),updatedAt:v2Date(now)};
        writes.push(updateWrite(admin,`attempts/${attemptId}`,attempt));
        await firestoreCommit(admin,writes);
        result={ok:true,resumed:false,attempt:{id:attemptId,assignmentId,examId:exam.id,startedAt:now,expiresAt:deadline,deadlineMs:deadline,answers:{},notes:{},highlights:{},status:'doing'},exam:publicExam,config:v2PublicAssignmentConfig(assignment),proctoringLevel:assignment.proctoringLevel||'off',violationThreshold:Number(assignment.violationThreshold)||3};
      }
    }else if(action==='v2SaveAttempt'){
      const attemptId=cleanId(body.attemptId,160);
      const attempt=attemptId&&await firestoreGet(admin,`attempts/${attemptId}`);
      if(!attempt||attempt.studentUid!==payload.sub)throw new ApiError(403,'Lượt thi không thuộc tài khoản của bạn.','exam-center/forbidden');
      if(attempt.status==='submitted')throw new ApiError(400,'Bài đã nộp, không sửa được nữa.','exam-center/submitted');
      if(attempt.status==='locked')throw new ApiError(403,'Bài đang bị khóa, chờ giáo viên mở.','exam-center/locked');
      if(attempt.status==='suspended')throw new ApiError(403,'Bài đã bị đình chỉ.','exam-center/suspended');
      const now=Date.now();
      if(!v2WithinGrace(v2Ms(attempt.expiresAt),now))throw new ApiError(403,'Đã hết thời gian lưu bài.','exam-center/expired');
      const answers=isObject(body.answers)?body.answers:(attempt.answers||{});
      const cleanAnswers={};
      Object.keys(answers).slice(0,V2_MAX_ANSWERS).forEach((k)=>{const key=cleanId(k,120);if(key)cleanAnswers[key]=answers[k];});
      const extras=v2CleanAttemptExtras(body);
      const savePatch={answers:cleanAnswers,updatedAt:v2Date(now)};
      if(isObject(body.notes))savePatch.notes=extras.notes;
      if(isObject(body.highlights))savePatch.highlights=extras.highlights;
      await firestorePatch(admin,`attempts/${attemptId}`,savePatch);
      result={ok:true,attempt:{id:attemptId,answers:cleanAnswers,notes:savePatch.notes||attempt.notes||{},highlights:savePatch.highlights||attempt.highlights||{},savedAt:now}};
    }else if(action==='v2SubmitAttempt'){
      const attemptId=cleanId(body.attemptId,160);
      const attempt=attemptId&&await firestoreGet(admin,`attempts/${attemptId}`);
      if(!attempt||attempt.studentUid!==payload.sub)throw new ApiError(403,'Lượt thi không thuộc tài khoản của bạn.','exam-center/forbidden');
      const now=Date.now();
      const reason=cleanText(body.reason||'manual',30);
      if(attempt.status==='submitted'){
        // Nộp lại (tự nộp trùng khi hết giờ): trả kết quả đã chấm, không chấm lại.
        const asg0=await firestoreGet(admin,`examAssignments/${attempt.assignmentId}`);
        const ex0=await firestoreGet(admin,`exams/${attempt.examId}`);
        const key0=await firestoreGet(admin,`examCenterKeys/${attempt.examId}`);
        result={ok:true,resubmitted:true,result:v2ResultForStudent(attempt,asg0,ex0,key0,now)};
      }else{
        if(attempt.status==='locked'&&reason!=='violations'&&reason!=='timeout')throw new ApiError(403,'Bài đang bị khóa, chờ giáo viên mở.','exam-center/locked');
        if(attempt.status==='suspended')throw new ApiError(403,'Bài đã bị đình chỉ.','exam-center/suspended');
        if(!v2WithinGrace(v2Ms(attempt.expiresAt),now))throw new ApiError(403,'Đã quá hạn nộp bài.','exam-center/expired');
        const exam=await firestoreGet(admin,`exams/${attempt.examId}`);
        const keyDoc=await firestoreGet(admin,`examCenterKeys/${attempt.examId}`);
        if(!exam||!keyDoc||keyDoc.v2!==true)throw new ApiError(404,'Không tìm thấy đề hoặc khóa chấm v2.','exam-center/not-found');
        const assignment=await firestoreGet(admin,`examAssignments/${attempt.assignmentId}`);
        const cfg=v2NormAssignmentConfig(assignment&&assignment.config?{config:assignment.config}:{});
        const minutes=v2EffectiveMinutes(assignment,exam);
        const minCheck=minSubmitCheck({minutes,minSubmitMinutes:v2MinSubmitMinutes(assignment,exam)},{startedAt:v2Ms(attempt.startedAt)},now,reason);
        if(!minCheck.ok){
          const mins=Math.floor(minCheck.remainingSec/60), secs=minCheck.remainingSec%60;
          throw new ApiError(403,`Chưa đủ thời gian tối thiểu để nộp bài. Còn ${mins} phút ${secs} giây nữa mới được nộp.`,'exam-center/min-time');
        }
        const answers=isObject(body.answers)?body.answers:(attempt.answers||{});
        const graded=v2GradeExam(exam,keyDoc,answers);
        const wrongQuestionIds=graded.detail.filter((d)=>d.ok===false).map((d)=>d.questionId);
        const violations=Math.max(Number(attempt.violations)||0,Math.floor(Number(body.violations)||0));
        const officialScore=graded.essayPending?null:graded.score;
        const gradedAt=graded.essayPending?null:now;
        const gradedBy=graded.essayPending?null:'server:auto';
        const storedResult={attemptId,examId:exam.id,assignmentId:attempt.assignmentId,title:exam.title||'',score:graded.score,got:graded.got,max:graded.max,essayMax:graded.essayMax,essayPending:graded.essayPending,officialScore,reason,submittedAt:now,wrongQuestionIds,detail:graded.detail};
        const submitExtras=v2CleanAttemptExtras(body);
        const next={answers,submittedAt:v2Date(now),status:'submitted',result:storedResult,questionScores:{},autoGot:graded.got,autoMax:graded.max,essayMax:graded.essayMax,essayPending:graded.essayPending,wrongQuestionIds,violations,officialScore,gradedAt:gradedAt==null?null:v2Date(gradedAt),gradedBy,updatedAt:v2Date(now)};
        if(isObject(body.notes))next.notes=submitExtras.notes;
        if(isObject(body.highlights))next.highlights=submitExtras.highlights;
        await firestorePatch(admin,`attempts/${attemptId}`,next);
        const savedAttempt={...attempt,...next,submittedAt:now,gradedAt,officialScore};
        result={ok:true,resubmitted:false,result:v2ResultForStudent(savedAttempt,assignment,exam,keyDoc,now)};
        // Bảng vàng: nộp bài đã chấm (không chờ chấm tự luận) thì +2 điểm.
        // Best-effort: lỗi cộng điểm không làm hỏng kết quả nộp bài.
        if(!graded.essayPending){
          try{const g=await goldAward(admin,payload.sub,profile,classIds,'exam',GOLD_EXAM_POINTS,attemptId);result.goldAwarded=g.awarded;}catch(_){}
        }
      }
    }else if(action==='v2GradeEssay'){
      // Chấm tự luận thủ công theo rubric. Gợi ý AI lấy qua /api/ai-grade
      // đã có (gợi ý, không tự chốt) — endpoint này chỉ chốt điểm tay.
      if(profile.role!=='admin'&&profile.role!=='teacher')throw new ApiError(403,'Chỉ giáo viên/quản trị chấm tự luận.','exam-center/forbidden');
      const attemptId=cleanId(body.attemptId,160);
      const attempt=attemptId&&await firestoreGet(admin,`attempts/${attemptId}`);
      if(!attempt)throw new ApiError(404,'Không tìm thấy lượt làm bài.','exam-center/not-found');
      if(attempt.status!=='submitted')throw new ApiError(400,'Bài chưa nộp, chưa chấm tự luận được.','exam-center/not-submitted');
      const exam=await firestoreGet(admin,`exams/${attempt.examId}`);
      if(!exam)throw new ApiError(404,'Không tìm thấy đề thi.','exam-center/not-found');
      if(profile.role==='teacher'&&exam.ownerId!==payload.sub)throw new ApiError(403,'Bạn chỉ chấm đề của mình.','exam-center/forbidden');
      const keyDoc=await firestoreGet(admin,`examCenterKeys/${attempt.examId}`);
      const essayQs={};
      (exam.sections||[]).forEach((sec)=>{
        (sec.questions||[]).forEach((q)=>{
          if(!q)return;
          if(q.type==='essay')essayQs[q.id]=q;
          if(q.type==='cluster'&&Array.isArray(q.questions))q.questions.forEach((sub)=>{if(sub&&sub.type==='essay')essayQs[sub.id]=sub;});
        });
      });
      if(!Object.keys(essayQs).length)throw new ApiError(400,'Đề không có câu tự luận.','exam-center/no-essay');
      const scoresIn=isObject(body.scores)?body.scores:{};
      const now=Date.now();
      const questionScores={...(attempt.questionScores||{})};
      Object.keys(scoresIn).forEach((qid)=>{
        const q=essayQs[cleanId(qid,120)];
        if(!q)throw new ApiError(400,`Câu ${qid} không phải câu tự luận của đề này.`,'exam-center/invalid');
        const item=isObject(scoresIn[qid])?scoresIn[qid]:{score:scoresIn[qid]};
        const sc=Number(item.score);
        const possible=Number(q.points)||0;
        if(!Number.isFinite(sc)||sc<0||sc>possible)throw new ApiError(400,`Điểm câu tự luận phải từ 0 đến ${possible}.`,'exam-center/invalid');
        questionScores[q.id]={score:roundScore(sc),comment:cleanText(item.comment||'',1000),source:'manual',gradedAt:now,gradedBy:payload.sub};
      });
      let essayGot=0, allScored=true;
      Object.keys(essayQs).forEach((qid)=>{
        const s=questionScores[qid];
        if(!s||typeof s.score!=='number'){allScored=false;return;}
        essayGot+=Number(s.score)||0;
      });
      const autoGot=Number(attempt.autoGot)||0;
      const autoMax=Number(attempt.autoMax)||0;
      const essayMax=Number(attempt.essayMax)||0;
      const max=roundScore(autoMax+essayMax);
      const totalGot=roundScore(autoGot+essayGot);
      const officialScore=allScored?(max>0?roundScore((totalGot/max)*10):0):null;
      const gradedAt=allScored?now:null;
      const gradedBy=allScored?payload.sub:(attempt.gradedBy||null);
      const storedResult=v2Clone(attempt.result||{});
      storedResult.detail=(storedResult.detail||[]).map((d)=>{
        if(!essayQs[d.questionId])return d;
        const s=questionScores[d.questionId];
        if(!s)return d;
        return {...d,score:roundScore(Number(s.score)||0),ok:(Number(s.score)||0)>=(Number(d.possible)||0),pending:false};
      });
      storedResult.officialScore=officialScore;
      storedResult.essayPending=!allScored;
      const wrongQuestionIds=storedResult.detail.filter((d)=>d.ok===false).map((d)=>d.questionId);
      storedResult.wrongQuestionIds=wrongQuestionIds;
      const patch={questionScores,officialScore,gradedAt:gradedAt==null?null:v2Date(gradedAt),gradedBy,result:storedResult,wrongQuestionIds,updatedAt:v2Date(now)};
      await firestorePatch(admin,`attempts/${attemptId}`,patch);
      // Bảng vàng: bài có tự luận vừa được chấm xong hết (trước đó còn chờ)
      // thì +2 điểm cho học sinh. Best-effort, không ảnh hưởng kết quả chấm.
      let goldAwarded=0;
      if(allScored&&attempt.essayPending===true){
        try{
          const stu=await firestoreGet(admin,`users/${attempt.studentUid}`);
          if(stu){const stuClasses=await myClassIds(admin,attempt.studentUid,stu);const g=await goldAward(admin,attempt.studentUid,stu,stuClasses,'exam',GOLD_EXAM_POINTS,attemptId);goldAwarded=g.awarded;}
        }catch(_){}
      }
      const assignment=await firestoreGet(admin,`examAssignments/${attempt.assignmentId}`);
      const savedAttempt={...attempt,...patch,officialScore,gradedAt,result:storedResult};
      result={ok:true,attemptId,officialScore,essayPending:!allScored,gradedComplete:allScored,goldAwarded,result:v2ResultForStudent(savedAttempt,assignment,exam,keyDoc,now,{teacher:true})};
    }else if(action==='v2ProctorEvent'){
      const attemptId=cleanId(body.attemptId,160);
      const attempt=attemptId&&await firestoreGet(admin,`attempts/${attemptId}`);
      if(!attempt||attempt.studentUid!==payload.sub)throw new ApiError(403,'Lượt thi không thuộc tài khoản của bạn.','exam-center/forbidden');
      if(attempt.status!=='doing')throw new ApiError(400,'Lượt thi không còn đang làm bài.','exam-center/not-doing');
      const type=cleanText(body.type,40);
      if(!V2_PROCTOR_EVENT_TYPES.has(type))throw new ApiError(400,'Loại sự kiện giám sát chưa hợp lệ.','exam-center/invalid');
      const assignment=await firestoreGet(admin,`examAssignments/${attempt.assignmentId}`);
      const cfg=v2NormAssignmentConfig(assignment&&assignment.config?{config:assignment.config}:{});
      const now=Date.now();
      const eventId=v2NewId('pev_');
      const event={id:eventId,attemptId,type,at:v2Date(now),ownerId:attempt.ownerId||'',orgId:'',studentUid:payload.sub,assignmentId:attempt.assignmentId||'',detail:cleanText(body.detail||'',V2_MAX_VIOLATION_DETAIL)};
      // Chỉ đếm vi phạm khi phòng thi bật giám sát thoát màn hình; nếu tắt
      // thì sự kiện vẫn lưu làm bằng chứng nhưng không tăng số vi phạm.
      let violations=Number(attempt.violations)||0;
      let locked=false;
      const writes=[updateWrite(admin,`proctorEvents/${eventId}`,event)];
      if(cfg.proctoring==='screen-exit'){
        violations+=1;
        const level=(assignment&&assignment.proctoringLevel)||'off';
        const threshold=Number((assignment&&assignment.violationThreshold)||3);
        locked=(level==='strict'||level==='strict_camera')&&violations>=threshold;
        writes.push(updateWrite(admin,`attempts/${attemptId}`,{violations,status:locked?'locked':'doing',updatedAt:v2Date(now)},{updateMask:['violations','status','updatedAt']}));
      }
      await firestoreCommit(admin,writes);
      result={ok:true,eventId,violations,locked};
    }else if(action==='goldBoard'){
      // Công khai: payload/profile có thể null (khách). Trả top 10 (tên che),
      // các trường có từ 3 HS có điểm, và me (nếu đã đăng nhập).
      const totals=await goldListAll(admin,'goldTotals');
      const classRows=await firestoreList(admin,'classes');
      const classNameById={};
      classRows.forEach((c)=>{if(c&&c.id)classNameById[c.id]=c.name||'Lớp học';});
      const top=goldTopPersonal(totals);
      const schools=goldGroupSchools(totals,classNameById);
      let me=null;
      if(payload&&payload.sub){
        const mine=totals.find((t)=>t.uid===payload.sub);
        const dayId=goldDayId(Date.now());
        const checkedIn=mine?await firestoreGet(admin,`goldLedger/${goldLedgerId(payload.sub,dayId,'checkin',dayId)}`):null;
        const rankIdx=top.findIndex((t)=>t.uid===payload.sub);
        me={uid:payload.sub,name:(mine&&mine.name)||(profile?(profile.name||profile.displayName||''):'') ,points:mine?(Number(mine.points)||0):0,vouchers:mine?(Number(mine.vouchers)||0):0,dailyPoints:mine&&isObject(mine.daily)?(Number(mine.daily[dayId])||0):0,dailyCap:GOLD_DAILY_CAP,voucherCost:GOLD_VOUCHER_COST,checkedInToday:!!checkedIn,rank:rankIdx>=0?rankIdx+1:null};
      }
      const pubTop=top.map((t)=>({rank:t.rank,maskedName:goldMaskName(t.username||t.name),points:t.points,isMe:!!(payload&&payload.sub===t.uid),name:(payload&&payload.sub===t.uid)?(t.name||''):''}));
      result={ok:true,top:pubTop,schools,me,empty:top.length===0};
    }else if(action==='goldCheckin'){
      if(!profile||profile.role!=='student')throw new ApiError(403,'Chỉ học sinh điểm danh tích điểm.','exam-center/forbidden');
      const dayId=goldDayId(Date.now());
      const r=await goldAward(admin,payload.sub,profile,classIds,'checkin',GOLD_CHECKIN_POINTS,dayId);
      result={ok:true,...r,voucherCost:GOLD_VOUCHER_COST};
    }else if(action==='goldCompleteMaterial'){
      if(!profile||profile.role!=='student')throw new ApiError(403,'Chỉ học sinh tích điểm học liệu.','exam-center/forbidden');
      const materialId=cleanId(body.materialId,80);
      if(!materialId)throw new ApiError(400,'Thiếu mã tài liệu.','exam-center/invalid');
      const mat=await firestoreGet(admin,`freeMaterials/${materialId}`);
      if(!mat)throw new ApiError(404,'Không tìm thấy tài liệu.','exam-center/not-found');
      if(mat.status!=='approved')throw new ApiError(400,'Tài liệu chưa được duyệt nên chưa tính điểm.','exam-center/invalid');
      const r=await goldAward(admin,payload.sub,profile,classIds,'material',GOLD_MATERIAL_POINTS,materialId);
      result={ok:true,...r,voucherCost:GOLD_VOUCHER_COST};
    }else if(action==='goldMarkGoodQuestion'){
      if(!profile||(profile.role!=='admin'&&profile.role!=='teacher'))throw new ApiError(403,'Chỉ giáo viên/quản trị đánh dấu câu hỏi hay.','exam-center/forbidden');
      const threadId=cleanId(body.threadId,120), messageId=cleanId(body.messageId,120);
      if(!threadId||!messageId)throw new ApiError(400,'Thiếu mã thread/tin nhắn.','exam-center/invalid');
      const thread=await firestoreGet(admin,`chatThreads/${threadId}`);
      if(!thread)throw new ApiError(404,'Không tìm thấy đoạn chat.','exam-center/not-found');
      if(profile.role==='teacher'){
        const inScope=classIds.includes(thread.classId)||thread.teacherId===payload.sub||thread.studentId===payload.sub;
        if(!inScope)throw new ApiError(403,'Bạn chỉ đánh dấu câu hỏi trong lớp mình.','exam-center/forbidden');
      }
      const msg=await firestoreGet(admin,`chatMessages/${messageId}`);
      if(!msg||msg.threadId!==threadId)throw new ApiError(404,'Không tìm thấy tin nhắn trong đoạn chat này.','exam-center/not-found');
      if(msg.goodQuestion)throw new ApiError(400,'Tin nhắn này đã được đánh dấu câu hỏi hay.','exam-center/invalid');
      const senderId=String(msg.senderId||'');
      const sender=await firestoreGet(admin,`users/${senderId}`);
      if(!sender||sender.role!=='student')throw new ApiError(400,'Chỉ câu hỏi của học sinh mới được đánh dấu.','exam-center/invalid');
      const senderClasses=await myClassIds(admin,senderId,sender);
      await firestorePatch(admin,`chatMessages/${messageId}`,{goodQuestion:true,goodQuestionBy:payload.sub,goodQuestionAt:v2Date(Date.now())});
      const r=await goldAward(admin,senderId,sender,senderClasses,'question',GOLD_QUESTION_POINTS,messageId);
      result={ok:true,...r,studentName:sender.name||'',studentUid:senderId};
    }else if(action==='goldRedeemVoucher'){
      if(!profile||profile.role!=='student')throw new ApiError(403,'Chỉ học sinh đổi voucher.','exam-center/forbidden');
      const totals=await firestoreGet(admin,`goldTotals/${payload.sub}`);
      const points=totals?(Number(totals.points)||0):0;
      if(points<GOLD_VOUCHER_COST)throw new ApiError(400,`Cần đủ ${GOLD_VOUCHER_COST} điểm mới đổi được 1 voucher. Bạn đang có ${points} điểm.`,'exam-center/invalid');
      const voucherId=v2NewId('vou_');
      const now=Date.now();
      const next=goldBuildTotals(payload.sub,profile,classIds,totals,{points:points-GOLD_VOUCHER_COST,vouchers:(Number(totals&&totals.vouchers)||0)+1});
      await firestoreCommit(admin,[updateWrite(admin,`goldVouchers/${voucherId}`,{id:voucherId,uid:payload.sub,createdAt:v2Date(now),usedFor:'',usedAt:null}),updateWrite(admin,`goldTotals/${payload.sub}`,next)]);
      result={ok:true,voucherId,points:next.points,vouchers:next.vouchers};
    }else if(action==='goldVipExams'){
      const exams=await firestoreList(admin,'exams');
      const vip=exams.filter((x)=>x&&x.vip===true&&x.status==='ready');
      const totals=(profile&&profile.role==='student')?await firestoreGet(admin,`goldTotals/${payload.sub}`):null;
      let mine=[];
      if(profile&&profile.role==='student'){
        const all=await firestoreList(admin,'examAssignments');
        mine=all.filter((a)=>a&&a.source==='gold-voucher'&&(a.studentUids||[]).includes(payload.sub));
      }
      const out=[];
      for(const x of vip){
        const qCount=(x.sections||[]).reduce((s,sec)=>s+((sec.questions||[]).reduce((a,q)=>a+((q&&q.type==='cluster'&&Array.isArray(q.questions))?q.questions.length:1),0)),0);
        const asg=mine.find((a)=>a.examId===x.id);
        let used=0, hasDoing=false;
        if(asg){const atts=await v2AttemptsFor(admin,asg.id,payload.sub);used=atts.filter((a)=>a&&(a.status==='doing'||a.status==='submitted')).length;hasDoing=atts.some((a)=>a&&a.status==='doing');}
        out.push({id:x.id,title:x.title||'Đề thi',subject:x.subject||'',grade:x.grade||'',minutes:Number(x.minutes)||0,questionCount:qCount,ownerName:x.ownerName||'',hasAccess:!!asg,assignmentId:asg?asg.id:'',attemptsUsed:used,hasDoing,maxAttempts:1});
      }
      result={ok:true,exams:out,vouchers:totals?(Number(totals.vouchers)||0):0,points:totals?(Number(totals.points)||0):0,voucherCost:GOLD_VOUCHER_COST};
    }else if(action==='goldUseVoucher'){
      if(!profile||profile.role!=='student')throw new ApiError(403,'Chỉ học sinh dùng voucher mở đề VIP.','exam-center/forbidden');
      const examId=cleanId(body.examId,120);
      if(!examId)throw new ApiError(400,'Thiếu mã đề.','exam-center/invalid');
      const exam=await firestoreGet(admin,`exams/${examId}`);
      if(!exam)throw new ApiError(400,'Không tìm thấy đề thi.','exam-center/not-found');
      const totals=await firestoreGet(admin,`goldTotals/${payload.sub}`);
      const all=await firestoreList(admin,'examAssignments');
      const existing=all.find((a)=>a&&a.source==='gold-voucher'&&a.examId===examId&&(a.studentUids||[]).includes(payload.sub));
      if(existing){
        // Đề đã mở rồi thì vẫn vào được dù quản trị đã bỏ đánh dấu VIP sau
        // đó — học sinh đã trả voucher cho đề này.
        result={ok:true,assignment:v2PublicAssignment(existing,false),alreadyOpened:true,vouchers:totals?(Number(totals.vouchers)||0):0};
      }else{
        if(exam.vip!==true||exam.status!=='ready')throw new ApiError(400,'Đề này không phải đề VIP đang mở.','exam-center/invalid');
        const vouchers=totals?(Number(totals.vouchers)||0):0;
        if(vouchers<=0)throw new ApiError(400,'Bạn chưa có voucher. Đủ 20 điểm thì đổi 1 voucher để mở đề VIP.','exam-center/invalid');
        const now=Date.now();
        const assignmentId=v2NewId('asg_');
        const assignment={id:assignmentId,examId,title:exam.title||'',subject:exam.subject||'',classIds:[],studentUids:[payload.sub],openAt:v2Date(now),closeAt:0,status:'scheduled',proctoringLevel:'off',violationThreshold:3,config:v2NormAssignmentConfig({config:{audienceMode:'students',maxAttempts:1,showScore:'after-finish',showAnswers:'never',minutes:0}}),ownerId:exam.ownerId||'',orgId:'',hasPassword:false,source:'gold-voucher',createdAt:v2Date(now),updatedAt:v2Date(now)};
        const next=goldBuildTotals(payload.sub,profile,classIds,totals,{vouchers:vouchers-1});
        const voucherDocs=await goldListAll(admin,'goldVouchers');
        const open=voucherDocs.find((v)=>v&&v.uid===payload.sub&&!v.usedFor);
        const writes=[updateWrite(admin,`examAssignments/${assignmentId}`,assignment)];
        if(open)writes.push(updateWrite(admin,`goldVouchers/${open.id}`,{usedFor:examId,usedAt:v2Date(now)},{updateMask:['usedFor','usedAt']}));
        writes.push(updateWrite(admin,`goldTotals/${payload.sub}`,next));
        await firestoreCommit(admin,writes);
        result={ok:true,assignment:v2PublicAssignment(assignment,false),alreadyOpened:false,vouchers:next.vouchers};
      }
    }else if(action==='v2PublishExam'){
      // Xuất bản đề v2 lên máy chủ (Đợt 1, 26/12/2026): bản public tách đáp
      // án vào exams/{id} + khóa đáp án vào examCenterKeys/{id} + audit.
      // Xuất bản lại cùng id thì cập nhật (updateWrite không precondition
      // nên tạo mới được nếu chưa có, ghi đè toàn bộ nếu đã có).
      if(!profile||(profile.role!=='admin'&&profile.role!=='teacher'))throw new ApiError(403,'Chỉ giáo viên/quản trị xuất bản đề thi.','exam-center/forbidden');
      const examIn=isObject(body.exam)?body.exam:null;
      if(!examIn)throw new ApiError(400,'Thiếu dữ liệu đề.','exam-center/invalid');
      const examId=cleanId(examIn.id,120);
      const existing=examId?await firestoreGet(admin,`exams/${examId}`):null;
      const chk=v2PublishCheck(profile,examIn,existing,payload.sub);
      if(!chk.ok)throw new ApiError(chk.status||403,chk.message,chk.code);
      if(profile.role==='teacher'){
        const tas=await firestoreList(admin,'teachingAssignments');
        const allowed=teacherAllowedSubjects(profile,tas,payload.sub);
        if(!allowed.length)throw new ApiError(403,'Tài khoản của bạn chưa được ghi môn dạy — liên hệ quản trị hệ thống để được ghi môn trước khi xuất bản đề.','exam-center/subject-forbidden');
        if(!allowed.includes(examIn.subject))throw new ApiError(403,`Giáo viên chỉ được xuất bản đề môn ${allowed.join(', ')}. Môn '${examIn.subject}' không thuộc môn dạy của bạn.`,'exam-center/subject-forbidden');
      }
      const doc=v2PublishDoc(examIn,payload.sub,existing,Date.now());
      await firestoreCommit(admin,[updateWrite(admin,`exams/${chk.examId}`,doc.pub),updateWrite(admin,`examCenterKeys/${chk.examId}`,doc.answerKey)]);
      await v2WriteAudit(admin,{actorUid:payload.sub,action:'exam.publish',target:chk.examId,orgId:'',before:existing?{status:existing.status||'',vip:!!existing.vip,assignCount:Number(existing.assignCount)||0}:null,after:{title:examIn.title||'',subject:examIn.subject||'',status:'ready',kind:existing?'republish':'publish'}});
      result={ok:true,examId:chk.examId,published:true,updated:!!existing,publishedAt:doc.pub.publishedAt};
    }else if(action==='v2ListMyExams'){
      // Đề của mình đã xuất bản (quản trị thấy tất cả). Trả meta + cờ
      // published để trang quản lý gộp với đề local chưa đồng bộ.
      if(!profile||(profile.role!=='admin'&&profile.role!=='teacher'))throw new ApiError(403,'Chỉ giáo viên/quản trị xem đề của mình.','exam-center/forbidden');
      const all=await firestoreList(admin,'exams');
      const mine=profile.role==='admin'?all:all.filter((x)=>x&&x.ownerId===payload.sub);
      result={ok:true,exams:mine.map((x)=>({...v2PublicExamMeta(x),published:true}))};
    }else if(action==='v2ListPublishedExams'){
      // CÔNG KHAI như goldBoard: khách chưa đăng nhập cũng xem được danh sách
      // đề đã xuất bản (chỉ meta, không đáp án) — Kỳ thi dùng chung nguồn
      // với trang quản lý đề, không còn hai danh sách lệch nhau.
      const all=await firestoreList(admin,'exams');
      const pub=all.filter((x)=>x&&x.status==='ready'&&x.archived!==true);
      result={ok:true,exams:pub.map((x)=>v2PublicExamMeta(x))};
    }else if(action==='goldSetVip'){
      // Mặc định an toàn: CHỈ quản trị mới đánh dấu đề VIP. Đề v2 hiện chỉ sống
      // trong localStorage nên đánh dấu VIP đồng thời XUẤT BẢN đề lên máy chủ
      // (bản public đã tách đáp án + khóa đáp án), nếu không đề VIP không có
      // ở đâu để học sinh mở. Chỉ đề Sẵn sàng mới đánh dấu VIP được.
      if(!profile||profile.role!=='admin')throw new ApiError(403,'Chỉ quản trị hệ thống mới đánh dấu đề VIP.','exam-center/forbidden');
      const examIn=isObject(body.exam)?body.exam:null;
      const examId=examIn?cleanId(examIn.id,120):'';
      if(!examId)throw new ApiError(400,'Thiếu dữ liệu đề.','exam-center/invalid');
      const wantVip=body.vip===true;
      if(!wantVip){
        const existing=await firestoreGet(admin,`exams/${examId}`);
        if(existing)await firestorePatch(admin,`exams/${examId}`,{vip:false,updatedAt:v2Date(Date.now())});
        result={ok:true,vip:false,published:!!existing};
      }else{
        if(examIn.status!=='ready')throw new ApiError(400,'Đề phải ở trạng thái Sẵn sàng mới đánh dấu VIP được.','exam-center/invalid');
        // 26/12/2026: cùng cổng 0 câu như v2PublishCheck (đánh dấu VIP đồng
        // thời xuất bản đề — đề 0 câu không được lên máy chủ bằng đường này).
        const vipQCount=(examIn.sections||[]).reduce((s,sec)=>s+((sec.questions||[]).reduce((a,q)=>a+((q&&q.type==='cluster'&&Array.isArray(q.questions))?q.questions.length:1),0)),0);
        if(!vipQCount)throw new ApiError(400,'Đề chưa có câu hỏi nào — thêm câu hỏi rồi bấm "Sẵn sàng" trước khi đánh dấu VIP.','exam-center/invalid');
        const split=splitV2Exam(examIn);
        const pub={...split.publicExam,vip:true,ownerId:cleanText(examIn.ownerId||payload.sub,120),status:'ready',updatedAt:v2Date(Date.now())};
        await firestoreCommit(admin,[updateWrite(admin,`exams/${examId}`,pub),updateWrite(admin,`examCenterKeys/${examId}`,split.answerKey)]);
        result={ok:true,vip:true,published:true,examId};
      }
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
module.exports.splitExam=splitExam;
module.exports.metadataExam=metadataExam;
module.exports.gradeExam=gradeExam;
module.exports.minSubmitCheck=minSubmitCheck;
module.exports.teacherAllowedSubjects=teacherAllowedSubjects;
// Đề thi v2 — API chấm ở máy chủ (đợt A / P0-8).
module.exports.splitV2Exam=splitV2Exam;
module.exports.v2PublishCheck=v2PublishCheck;
module.exports.v2PublishDoc=v2PublishDoc;
module.exports.v2PublicExamMeta=v2PublicExamMeta;
module.exports.v2GradeExam=v2GradeExam;
module.exports.v2NormTfScale=v2NormTfScale;
module.exports.v2TfFraction=v2TfFraction;
module.exports.v2NormAssignmentConfig=v2NormAssignmentConfig;
module.exports.v2HashPassword=v2HashPassword;
module.exports.v2ResultForStudent=v2ResultForStudent;
module.exports.v2StudentInAssignment=v2StudentInAssignment;
module.exports.v2AssignmentWindow=v2AssignmentWindow;
module.exports.v2DeadlineMs=v2DeadlineMs;
module.exports.v2MinSubmitMinutes=v2MinSubmitMinutes;
module.exports.v2MaxAttemptsReached=v2MaxAttemptsReached;
module.exports.v2WithinGrace=v2WithinGrace;
module.exports.v2PublicAssignmentConfig=v2PublicAssignmentConfig;
module.exports.v2CleanAttemptExtras=v2CleanAttemptExtras;
module.exports.v2ShufflePublicExam=v2ShufflePublicExam;
// Bảng vàng người học (26/12/2026).
module.exports.GOLD_CHECKIN_POINTS=GOLD_CHECKIN_POINTS;
module.exports.GOLD_MATERIAL_POINTS=GOLD_MATERIAL_POINTS;
module.exports.GOLD_EXAM_POINTS=GOLD_EXAM_POINTS;
module.exports.GOLD_QUESTION_POINTS=GOLD_QUESTION_POINTS;
module.exports.GOLD_DAILY_CAP=GOLD_DAILY_CAP;
module.exports.GOLD_VOUCHER_COST=GOLD_VOUCHER_COST;
module.exports.GOLD_TOP_N=GOLD_TOP_N;
module.exports.GOLD_MIN_STUDENTS_PER_SCHOOL=GOLD_MIN_STUDENTS_PER_SCHOOL;
module.exports.goldDayId=goldDayId;
module.exports.goldMaskName=goldMaskName;
module.exports.goldLedgerId=goldLedgerId;
module.exports.goldNormSchool=goldNormSchool;
module.exports.goldAwardAmount=goldAwardAmount;
module.exports.goldTopPersonal=goldTopPersonal;
module.exports.goldGroupSchools=goldGroupSchools;
module.exports.goldBuildTotals=goldBuildTotals;
