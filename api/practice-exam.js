// EduMax — Vercel Function /api/practice-exam
// Kho luyện đề miễn phí: câu hỏi/đáp án chỉ nằm ở server, chấm D1/D2/D3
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
    this.code = code || 'practice/error';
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
      if (size > 5 * 1024 * 1024) throw new ApiError(413, 'Dữ liệu gửi lên quá lớn.', 'practice/body-too-large');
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
      'practice/not-configured',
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
      'practice/not-configured',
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
      throw new ApiError(502, 'Máy chủ chưa xác thực được quyền chấm điểm với Firebase.', 'practice/admin-auth');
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
      throw new ApiError(502, 'Máy chủ chưa xác thực được quyền chấm điểm với Firebase.', 'practice/admin-auth');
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
    throw new ApiError(503, 'Khóa chấm điểm trên máy chủ chưa đúng địa chỉ xác thực Google.', 'practice/not-configured');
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
    throw new ApiError(503, 'Khóa chấm điểm trên máy chủ không ký được yêu cầu xác thực.', 'practice/not-configured');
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
    throw new ApiError(502, 'Máy chủ chưa xác thực được quyền chấm điểm với Firebase.', 'practice/admin-auth');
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
    const error = new ApiError(502, 'Máy chủ chưa đọc/ghi được dữ liệu luyện đề trên Firebase.', 'practice/firestore');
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
  if (!response.ok) throw new ApiError(502, 'Máy chủ chưa đọc được dữ liệu luyện đề trên Firebase.', 'practice/firestore');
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

async function firestoreQueryAttempts(admin, examId) {
  const rows = [];
  const pageSize = 500;
  for (let offset = 0; offset < 10000; offset += pageSize) {
    const data = await firestoreRequest(admin, `${documentsBase(admin.projectId)}:runQuery`, {
      method: 'POST',
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'practiceAttempts' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'examId' },
              op: 'EQUAL',
              value: { stringValue: examId },
            },
          },
          limit: pageSize,
          offset,
        },
      }),
    });
    const page = (Array.isArray(data) ? data : [])
      .filter((item) => item && item.document)
      .map((item) => parseFirestoreDoc(item.document));
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

function normalizeOrientations(exam) {
  const raw = Array.isArray(exam && exam.orientations) ? exam.orientations : [];
  return raw.map((item) => {
    if (typeof item === 'string') return { key: cleanId(item, 80), label: cleanText(item, 160) };
    return {
      key: cleanId(item && item.key, 80),
      label: cleanText(item && (item.label || item.key), 160),
    };
  }).filter((item) => item.key);
}

function normalizeSections(exam) {
  const raw = Array.isArray(exam && exam.sections) ? exam.sections : [];
  return raw.map((section) => ({
    key: cleanId(section && section.key, 80),
    label: cleanText(section && (section.label || section.key), 200),
    type: cleanText(section && section.type, 20),
    count: Math.max(0, Math.floor(cleanNumber(section && section.count, 0))),
    pointsEach: cleanNumber(section && section.pointsEach, section && section.type === 'D2' ? 1 : 0),
    orientation: cleanId(section && section.orientation, 80),
  }));
}

function sanitizeQuestion(question) {
  const q = isObject(question) ? question : {};
  return {
    id: cleanId(q.id, 120),
    sectionKey: cleanId(q.sectionKey, 80),
    type: cleanText(q.type, 20),
    orientation: cleanId(q.orientation, 80),
    content: cleanText(q.content || q.stem || q.question, 30000),
    options: Array.isArray(q.options) ? q.options.slice(0, 12).map((option) => {
      if (isObject(option)) {
        return {
          key: cleanText(option.key || option.id || option.label, 40),
          text: cleanText(option.text || option.content || option.label, 10000),
        };
      }
      return cleanText(option, 10000);
    }) : [],
    tfItems: Array.isArray(q.tfItems) ? q.tfItems.slice(0, 12).map((item) => {
      if (isObject(item)) return cleanText(item.text || item.content || item.label, 10000);
      return cleanText(item, 10000);
    }) : [],
    sourceLabel: cleanText(q.sourceLabel, 500),
  };
}

function filterQuestionsForOrientation(questions, orientation) {
  const selected = cleanId(orientation, 80);
  return (Array.isArray(questions) ? questions : [])
    .map(sanitizeQuestion)
    .filter((question) => !question.orientation || question.orientation === selected);
}

function lockedSectionsForOrientation(exam, orientation) {
  const selected = cleanId(orientation, 80);
  return normalizeSections(exam)
    .filter((section) => section.orientation && section.orientation !== selected)
    .map((section) => ({
      key: section.key,
      label: section.label,
      type: section.type,
      count: section.count,
      orientation: section.orientation,
      locked: true,
    }));
}

function unwrapAnswer(value) {
  if (isObject(value) && 'value' in value) return value.value;
  if (isObject(value) && 'answer' in value) return value.answer;
  return value;
}

function normalizeLooseText(value) {
  return String(value == null ? '' : value)
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function optionText(option) {
  if (isObject(option)) return cleanText(option.text || option.content || option.label, 10000);
  return cleanText(option, 10000);
}

function optionKey(option, index) {
  if (isObject(option) && (option.key || option.id)) return cleanText(option.key || option.id, 40);
  return String.fromCharCode(65 + index);
}

function canonicalD1Answer(value, options) {
  const raw = unwrapAnswer(value);
  if (raw == null || raw === '') return '';
  const opts = Array.isArray(options) ? options : [];
  const text = normalizeLooseText(raw);
  for (let i = 0; i < opts.length; i += 1) {
    if (text === normalizeLooseText(optionKey(opts[i], i)) || text === normalizeLooseText(optionText(opts[i]))) {
      return String.fromCharCode(65 + i);
    }
  }
  if (/^[a-z]$/i.test(text)) {
    const index = text.toUpperCase().charCodeAt(0) - 65;
    return index >= 0 && index < Math.max(4, opts.length) ? text.toUpperCase() : '';
  }
  if (typeof raw === 'number' || /^\d+$/.test(text)) {
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 0 && n < opts.length) return String.fromCharCode(65 + n);
    if (Number.isInteger(n) && n >= 1 && n <= opts.length) return String.fromCharCode(64 + n);
  }
  return text;
}

function normalizeBoolean(value) {
  const raw = unwrapAnswer(value);
  if (typeof raw === 'boolean') return raw;
  const text = normalizeLooseText(raw);
  if (['true', 'đúng', 'dung', 'd', 'yes', '1'].includes(text)) return true;
  if (['false', 'sai', 's', 'no', '0'].includes(text)) return false;
  return null;
}

function parseNumericAnswer(value) {
  let text = normalizeLooseText(unwrapAnswer(value)).replace(/\s+/g, '');
  if (!text) return null;
  if (/^-?\d+(?:[.,]\d+)?%$/.test(text)) {
    const n = Number(text.slice(0, -1).replace(',', '.'));
    return Number.isFinite(n) ? n / 100 : null;
  }
  if (/^-?\d+(?:[.,]\d+)?\/-?\d+(?:[.,]\d+)?$/.test(text)) {
    const [a, b] = text.split('/').map((part) => Number(part.replace(',', '.')));
    return b ? a / b : null;
  }
  if (/^-?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(text)) {
    const n = Number(text.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function normalizeShortAnswer(value) {
  const numeric = parseNumericAnswer(value);
  if (numeric != null) return `num:${roundScore(numeric)}`;
  return normalizeLooseText(unwrapAnswer(value)).replace(/[.;:]$/, '');
}

function isCorrectD3(studentAnswer, acceptedAnswer) {
  const accepted = Array.isArray(acceptedAnswer) ? acceptedAnswer : [acceptedAnswer];
  const studentNumeric = parseNumericAnswer(studentAnswer);
  return accepted.some((item) => {
    const acceptedNumeric = parseNumericAnswer(item);
    if (studentNumeric != null && acceptedNumeric != null) {
      return Math.abs(studentNumeric - acceptedNumeric) <= 1e-9;
    }
    return normalizeShortAnswer(studentAnswer) === normalizeShortAnswer(item)
      && normalizeShortAnswer(studentAnswer) !== '';
  });
}

function defaultPointsEach(type) {
  if (type === 'D1') return 0.25;
  if (type === 'D2') return 1;
  if (type === 'D3') return 0.5;
  return 0;
}

function scoreAttempt(examOrInput, questionsArg, answersArg, keyDocArg, orientationArg) {
  let exam = examOrInput;
  let questions = questionsArg;
  let answers = answersArg;
  let keyDoc = keyDocArg;
  let orientation = orientationArg;
  if (isObject(examOrInput) && (examOrInput.exam || examOrInput.questions || examOrInput.answers)) {
    exam = examOrInput.exam || {};
    questions = examOrInput.questions || [];
    answers = examOrInput.answers || {};
    keyDoc = examOrInput.keyDoc || examOrInput.keys || {
      answers: examOrInput.correctAnswers || {},
      explanations: examOrInput.explanations || {},
    };
    orientation = examOrInput.orientation || '';
  }
  exam = isObject(exam) ? exam : {};
  answers = isObject(answers) ? answers : {};
  const correctAnswers = isObject(keyDoc && keyDoc.answers) ? keyDoc.answers : (isObject(keyDoc) ? keyDoc : {});
  const explanations = isObject(keyDoc && keyDoc.explanations) ? keyDoc.explanations : {};
  const sections = normalizeSections(exam);
  const sectionByKey = new Map(sections.map((section) => [section.key, section]));
  const allowedQuestions = filterQuestionsForOrientation(questions, orientation);
  const sectionScores = {};
  sections
    .filter((section) => !section.orientation || section.orientation === cleanId(orientation, 80))
    .forEach((section) => {
      sectionScores[section.key] = {
        key: section.key,
        label: section.label,
        type: section.type,
        orientation: section.orientation,
        score: section.type === 'essay' ? null : 0,
        maxScore: roundScore(section.count * section.pointsEach),
        correctCount: 0,
        wrongCount: 0,
        partialCount: 0,
        answeredCount: 0,
        totalQuestions: 0,
      };
    });

  let autoScore = 0;
  let maxScore = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let partialCount = 0;
  let hasEssay = false;
  const review = allowedQuestions.map((question) => {
    const section = sectionByKey.get(question.sectionKey) || {
      key: question.sectionKey || question.type,
      label: question.sectionKey || question.type,
      type: question.type,
      pointsEach: defaultPointsEach(question.type),
      orientation: question.orientation,
    };
    if (!sectionScores[section.key]) {
      sectionScores[section.key] = {
        key: section.key,
        label: section.label,
        type: section.type,
        orientation: section.orientation || '',
        score: section.type === 'essay' ? null : 0,
        maxScore: 0,
        correctCount: 0,
        wrongCount: 0,
        partialCount: 0,
        answeredCount: 0,
        totalQuestions: 0,
      };
    }
    const bucket = sectionScores[section.key];
    const pointsEach = cleanNumber(section.pointsEach, defaultPointsEach(question.type));
    const studentAnswer = Object.prototype.hasOwnProperty.call(answers, question.id) ? answers[question.id] : null;
    const correctAnswer = Object.prototype.hasOwnProperty.call(correctAnswers, question.id)
      ? correctAnswers[question.id]
      : null;
    const answered = studentAnswer != null && studentAnswer !== ''
      && !(Array.isArray(studentAnswer) && studentAnswer.every((item) => item == null || item === ''));
    let earned = 0;
    let correct = false;
    let partial = false;
    let correctItems = null;

    bucket.totalQuestions += 1;
    bucket.maxScore = roundScore(bucket.maxScore + pointsEach);
    maxScore += pointsEach;
    if (answered) bucket.answeredCount += 1;

    if (question.type === 'essay') {
      hasEssay = true;
      earned = null;
    } else if (question.type === 'D1') {
      correct = answered
        && canonicalD1Answer(studentAnswer, question.options) === canonicalD1Answer(correctAnswer, question.options)
        && canonicalD1Answer(correctAnswer, question.options) !== '';
      earned = correct ? pointsEach : 0;
    } else if (question.type === 'D2') {
      const studentItems = Array.isArray(studentAnswer) ? studentAnswer : [];
      const correctItemsRaw = Array.isArray(correctAnswer) ? correctAnswer : [];
      correctItems = 0;
      for (let i = 0; i < 4; i += 1) {
        const studentBool = normalizeBoolean(studentItems[i]);
        const correctBool = normalizeBoolean(correctItemsRaw[i]);
        if (studentBool != null && correctBool != null && studentBool === correctBool) correctItems += 1;
      }
      const ratio = [0, 0.1, 0.25, 0.5, 1][correctItems] || 0;
      earned = pointsEach * ratio;
      correct = correctItems === 4;
      partial = correctItems > 0 && correctItems < 4;
    } else if (question.type === 'D3') {
      correct = answered && isCorrectD3(studentAnswer, correctAnswer);
      earned = correct ? pointsEach : 0;
    }

    if (question.type !== 'essay') {
      autoScore += earned;
      bucket.score = roundScore((bucket.score || 0) + earned);
      if (correct) {
        correctCount += 1;
        bucket.correctCount += 1;
      } else {
        wrongCount += 1;
        bucket.wrongCount += 1;
      }
      if (partial) {
        partialCount += 1;
        bucket.partialCount += 1;
      }
    }

    return {
      ...question,
      studentAnswer,
      correctAnswer,
      explanation: cleanText(explanations[question.id], 30000),
      correct: question.type === 'essay' ? null : correct,
      partial,
      correctItems,
      earnedScore: earned == null ? null : roundScore(earned),
      maxScore: roundScore(pointsEach),
    };
  });

  Object.values(sectionScores).forEach((bucket) => {
    if (bucket.score != null) bucket.score = roundScore(bucket.score);
    bucket.maxScore = roundScore(bucket.maxScore);
  });

  return {
    score: hasEssay ? null : roundScore(autoScore),
    autoScore: roundScore(autoScore),
    maxScore: roundScore(maxScore),
    partial: hasEssay,
    hasEssay,
    correctCount,
    wrongCount,
    partialCount,
    sectionScores,
    sectionResults: Object.values(sectionScores),
    review,
  };
}

function sanitizeExamInput(rawExam, userId, existing) {
  const exam = isObject(rawExam) ? rawExam : {};
  const orientations = normalizeOrientations(exam);
  const sections = normalizeSections(exam);
  const now = new Date().toISOString();
  return {
    id: cleanId(exam.id || exam.examId, 120),
    setId: cleanId(exam.setId, 120),
    title: cleanText(exam.title, 300),
    subjectId: cleanId(exam.subjectId, 80),
    subjectName: cleanText(exam.subjectName, 160),
    grade: cleanText(exam.grade, 40),
    examType: cleanText(exam.examType, 80),
    year: Math.floor(cleanNumber(exam.year, 0)) || '',
    code: cleanText(exam.code, 80),
    durationMin: Math.max(1, Math.min(600, Math.floor(cleanNumber(exam.durationMin, 50)))),
    questionCount: 0,
    blueprintId: cleanId(exam.blueprintId, 120),
    sections,
    orientations,
    isFree: true,
    isPro: false,
    status: ['draft', 'approved', 'published'].includes(exam.status) ? exam.status : 'approved',
    sourceLabel: cleanText(exam.sourceLabel, 500),
    totalScore: cleanNumber(exam.totalScore, 0) || null,
    createdBy: existing && existing.createdBy ? existing.createdBy : userId,
    createdAt: existing && existing.createdAt ? existing.createdAt : now,
    updatedAt: now,
    updatedBy: userId,
  };
}

function candidateQuestionCount(exam, questions) {
  const orientations = normalizeOrientations(exam);
  if (!orientations.length) return questions.length;
  return Math.max(...orientations.map((orientation) => (
    filterQuestionsForOrientation(questions, orientation.key).length
  )));
}

function sectionTotalForOrientation(sections, orientation) {
  return sections
    .filter((section) => !section.orientation || section.orientation === orientation)
    .reduce((sum, section) => sum + section.count * section.pointsEach, 0);
}

function validateImport(input) {
  const body = isObject(input) ? input : {};
  const errors = [];
  const exam = sanitizeExamInput(body.exam, body.userId || '', body.existing || null);
  const questions = (Array.isArray(body.questions) ? body.questions : []).map(sanitizeQuestion);
  const answers = isObject(body.answers) ? body.answers : {};
  const explanations = isObject(body.explanations) ? body.explanations : {};
  const orientations = exam.orientations;
  const orientationKeys = new Set(orientations.map((item) => item.key));
  const sectionByKey = new Map();

  if (!exam.title) errors.push('Đề chưa có tiêu đề.');
  if (!exam.subjectId || !exam.subjectName) errors.push('Đề chưa có môn học.');
  if (!exam.sections.length) errors.push('Đề chưa có cấu trúc phần (sections).');
  if (!questions.length) errors.push('Đề chưa có câu hỏi.');

  exam.sections.forEach((section, index) => {
    if (!section.key) errors.push(`Phần ${index + 1} chưa có mã phần.`);
    if (sectionByKey.has(section.key)) errors.push(`Mã phần ${section.key} bị trùng.`);
    sectionByKey.set(section.key, section);
    if (!QUESTION_TYPES.has(section.type)) errors.push(`Phần ${section.label || section.key} có dạng câu chưa hợp lệ.`);
    if (!section.count) errors.push(`Phần ${section.label || section.key} chưa có số câu.`);
    if (!(section.pointsEach > 0)) errors.push(`Phần ${section.label || section.key} chưa có điểm mỗi câu.`);
    if (section.orientation && !orientationKeys.has(section.orientation)) {
      errors.push(`Phần ${section.label || section.key} thuộc định hướng chưa khai báo: ${section.orientation}.`);
    }
  });

  const seenIds = new Set();
  const countsBySection = {};
  questions.forEach((question, index) => {
    const label = question.id || `câu ${index + 1}`;
    if (!question.id) errors.push(`Câu ${index + 1} chưa có mã câu.`);
    if (seenIds.has(question.id)) errors.push(`Mã câu ${question.id} bị trùng.`);
    seenIds.add(question.id);
    if (!question.content) errors.push(`Câu ${label} chưa có nội dung.`);
    if (!QUESTION_TYPES.has(question.type)) errors.push(`Câu ${label} có dạng chưa hợp lệ.`);
    const section = sectionByKey.get(question.sectionKey);
    if (!section) {
      errors.push(`Câu ${label} thuộc phần chưa khai báo: ${question.sectionKey || '(trống)'}.`);
    } else {
      countsBySection[section.key] = (countsBySection[section.key] || 0) + 1;
      if (question.type !== section.type) {
        errors.push(`Câu ${label} dạng ${question.type} không khớp phần ${section.label} dạng ${section.type}.`);
      }
      if ((question.orientation || '') !== (section.orientation || '')) {
        errors.push(`Câu ${label} có định hướng không khớp phần ${section.label}.`);
      }
    }
    if (question.orientation && !orientationKeys.has(question.orientation)) {
      errors.push(`Câu ${label} thuộc định hướng chưa khai báo: ${question.orientation}.`);
    }
    const answer = answers[question.id];
    if (question.type === 'D1') {
      if (question.options.length !== 4 || question.options.some((option) => !optionText(option))) {
        errors.push(`Câu ${label} dạng D1 phải có đúng 4 phương án có nội dung.`);
      }
      if (!canonicalD1Answer(answer, question.options)) errors.push(`Câu ${label} dạng D1 chưa có đáp án đúng.`);
    }
    if (question.type === 'D2') {
      if (question.tfItems.length !== 4 || question.tfItems.some((item) => !item)) {
        errors.push(`Câu ${label} dạng D2 phải có đúng 4 ý a, b, c, d.`);
      }
      if (!Array.isArray(answer) || answer.length !== 4 || answer.some((item) => normalizeBoolean(item) == null)) {
        errors.push(`Câu ${label} dạng D2 phải có đáp án Đúng/Sai cho đủ 4 ý.`);
      }
    }
    if (question.type === 'D3') {
      const accepted = Array.isArray(answer) ? answer : [answer];
      if (!accepted.length || accepted.every((item) => item == null || String(item).trim() === '')) {
        errors.push(`Câu ${label} dạng D3 chưa có đáp án chấp nhận.`);
      }
    }
  });

  exam.sections.forEach((section) => {
    const actual = countsBySection[section.key] || 0;
    if (actual !== section.count) {
      errors.push(`Phần ${section.label} cần ${section.count} câu nhưng đề nhập có ${actual} câu.`);
    }
  });

  const hasEssay = exam.sections.some((section) => section.type === 'essay');
  const expectedTotal = hasEssay && exam.totalScore ? exam.totalScore : 10;
  const totals = orientations.length
    ? orientations.map((orientation) => ({
      orientation: orientation.key,
      total: sectionTotalForOrientation(exam.sections, orientation.key),
    }))
    : [{ orientation: '', total: sectionTotalForOrientation(exam.sections, '') }];
  totals.forEach(({ orientation, total }) => {
    if (Math.abs(total - expectedTotal) > 0.0001) {
      errors.push(`Tổng điểm${orientation ? ` định hướng ${orientation}` : ''} là ${roundScore(total)}, cần bằng ${expectedTotal}.`);
    }
  });

  exam.questionCount = candidateQuestionCount(exam, questions);
  const cleanAnswers = {};
  const cleanExplanations = {};
  questions.forEach((question) => {
    if (Object.prototype.hasOwnProperty.call(answers, question.id)) cleanAnswers[question.id] = answers[question.id];
    if (explanations[question.id] != null) cleanExplanations[question.id] = cleanText(explanations[question.id], 30000);
  });

  return {
    ok: errors.length === 0,
    errors,
    exam,
    questions,
    answers: cleanAnswers,
    explanations: cleanExplanations,
  };
}

function sanitizeAnswers(input, allowedIds) {
  const out = {};
  if (!isObject(input)) return out;
  Object.entries(input).forEach(([qid, value]) => {
    if (!allowedIds.has(qid)) return;
    if (Array.isArray(value)) {
      out[qid] = value.slice(0, 12).map((item) => (
        typeof item === 'boolean' || typeof item === 'number' ? item : cleanText(item, 2000)
      ));
    } else if (typeof value === 'boolean' || typeof value === 'number') {
      out[qid] = value;
    } else if (value != null) {
      out[qid] = cleanText(value, 10000);
    }
  });
  return out;
}

function sanitizeMarks(input, allowedIds) {
  if (Array.isArray(input)) {
    return input.map((qid) => cleanId(qid, 120)).filter((qid) => allowedIds.has(qid)).slice(0, 500);
  }
  const out = {};
  if (!isObject(input)) return out;
  Object.entries(input).forEach(([qid, value]) => {
    if (allowedIds.has(qid)) out[qid] = !!value;
  });
  return out;
}

function publicAttempt(attempt) {
  return {
    id: attempt.id,
    attemptId: attempt.id,
    uid: attempt.uid,
    examId: attempt.examId,
    orientation: attempt.orientation || '',
    startedAt: attempt.startedAt,
    expiresAt: attempt.expiresAt,
    status: attempt.status,
    answers: isObject(attempt.answers) ? attempt.answers : {},
    marks: attempt.marks || {},
    score: attempt.score == null ? null : attempt.score,
    sectionScores: attempt.sectionScores || {},
    submittedAt: attempt.submittedAt || null,
    durationSec: attempt.durationSec == null ? null : attempt.durationSec,
  };
}

async function requireApprovedUser(admin, uid) {
  const profile = await firestoreGet(admin, `users/${uid}`);
  if (!profile || profile.status !== 'approved') {
    throw new ApiError(403, 'Tài khoản chưa được duyệt để luyện đề.', 'practice/user-not-approved');
  }
  return profile;
}

function requireStaff(profile) {
  if (!STAFF_ROLES.has(profile.role)) {
    throw new ApiError(403, 'Chỉ giáo viên, đơn vị hoặc quản trị đã được duyệt mới thực hiện thao tác này.', 'practice/role');
  }
}

async function loadExamBundle(admin, examId) {
  const [exam, questionDoc, keyDoc] = await Promise.all([
    firestoreGet(admin, `practiceExams/${examId}`),
    firestoreGet(admin, `practiceQuestions/${examId}`),
    firestoreGet(admin, `practiceQuestionKeys/${examId}`),
  ]);
  return { exam, questionDoc, keyDoc };
}

function assertExamUsable(exam) {
  if (!exam) throw new ApiError(404, 'Không tìm thấy đề luyện tập.', 'practice/exam-not-found');
  if (!['approved', 'published'].includes(exam.status)) {
    throw new ApiError(403, 'Đề luyện tập chưa được công bố.', 'practice/exam-not-approved');
  }
}

function resolveOrientation(exam, requested) {
  const orientations = normalizeOrientations(exam);
  const orientation = cleanId(requested, 80);
  if (orientations.length && !orientation) {
    throw new ApiError(400, 'Hãy chọn định hướng trước khi bắt đầu làm bài.', 'practice/orientation-required');
  }
  if (orientation && orientations.length && !orientations.some((item) => item.key === orientation)) {
    throw new ApiError(400, 'Định hướng đã chọn không thuộc đề này.', 'practice/orientation-invalid');
  }
  return orientations.length ? orientation : '';
}

async function actionStart(admin, uid, body) {
  const examId = cleanId(body.examId, 120);
  if (!examId) throw new ApiError(400, 'Thiếu mã đề luyện tập.', 'practice/exam-id');
  const { exam, questionDoc } = await loadExamBundle(admin, examId);
  assertExamUsable(exam);
  if (!questionDoc || !Array.isArray(questionDoc.questions)) {
    throw new ApiError(404, 'Đề luyện tập chưa có câu hỏi trên máy chủ.', 'practice/questions-not-found');
  }
  const orientation = resolveOrientation(exam, body.orientation);
  const questions = filterQuestionsForOrientation(questionDoc.questions, orientation);
  if (!questions.length) throw new ApiError(400, 'Đề chưa có câu hỏi cho định hướng đã chọn.', 'practice/no-questions');
  const now = new Date();
  const durationMin = Math.max(1, Math.min(600, cleanNumber(exam.durationMin, 50)));
  const expiresAt = new Date(now.getTime() + durationMin * 60 * 1000);
  const attemptId = `att_${Date.now().toString(36)}_${crypto.randomBytes(9).toString('hex')}`;
  const attempt = {
    uid,
    examId,
    orientation,
    startedAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    status: 'active',
    answers: {},
    marks: {},
    score: null,
    sectionScores: {},
    submittedAt: null,
    durationSec: null,
  };
  await firestoreCommit(admin, [
    updateWrite(admin, `practiceAttempts/${attemptId}`, attempt, { exists: false }),
  ]);
  return {
    ok: true,
    attempt: publicAttempt({ id: attemptId, ...attempt }),
    exam: { ...exam, _updateTime: undefined },
    questions,
    lockedSections: lockedSectionsForOrientation(exam, orientation),
    serverNow: now.toISOString(),
  };
}

async function loadOwnedAttempt(admin, uid, attemptIdRaw) {
  const attemptId = cleanId(attemptIdRaw, 160);
  if (!attemptId) throw new ApiError(400, 'Thiếu mã lượt làm bài.', 'practice/attempt-id');
  const attempt = await firestoreGet(admin, `practiceAttempts/${attemptId}`);
  if (!attempt) throw new ApiError(404, 'Không tìm thấy lượt làm bài.', 'practice/attempt-not-found');
  if (attempt.uid !== uid) throw new ApiError(403, 'Lượt làm bài này không thuộc tài khoản của bạn.', 'practice/attempt-owner');
  attempt.id = attemptId;
  return attempt;
}

async function buildResult(admin, attempt) {
  const { exam, questionDoc, keyDoc } = await loadExamBundle(admin, attempt.examId);
  assertExamUsable(exam);
  const scored = scoreAttempt(
    exam,
    questionDoc && questionDoc.questions,
    attempt.answers || {},
    keyDoc || { answers: {}, explanations: {} },
    attempt.orientation || '',
  );
  return {
    ok: true,
    attempt: publicAttempt(attempt),
    exam: { ...exam, _updateTime: undefined },
    result: {
      score: attempt.score == null ? scored.score : attempt.score,
      autoScore: scored.autoScore,
      maxScore: scored.maxScore,
      partial: scored.partial,
      correctCount: scored.correctCount,
      wrongCount: scored.wrongCount,
      partialCount: scored.partialCount,
      sectionScores: attempt.sectionScores && Object.keys(attempt.sectionScores).length
        ? attempt.sectionScores
        : scored.sectionScores,
      sectionResults: scored.sectionResults,
      durationSec: attempt.durationSec,
      submittedAt: attempt.submittedAt,
    },
    review: scored.review,
    lockedSections: lockedSectionsForOrientation(exam, attempt.orientation || ''),
  };
}

async function actionResume(admin, uid, body) {
  const attempt = await loadOwnedAttempt(admin, uid, body.attemptId);
  if (attempt.status === 'submitted') return buildResult(admin, attempt);
  if (attempt.status !== 'active') throw new ApiError(409, 'Lượt làm bài không còn ở trạng thái đang làm.', 'practice/attempt-status');
  const { exam, questionDoc } = await loadExamBundle(admin, attempt.examId);
  assertExamUsable(exam);
  return {
    ok: true,
    attempt: publicAttempt(attempt),
    exam: { ...exam, _updateTime: undefined },
    questions: filterQuestionsForOrientation(questionDoc && questionDoc.questions, attempt.orientation || ''),
    answers: isObject(attempt.answers) ? attempt.answers : {},
    marks: attempt.marks || {},
    expiresAt: attempt.expiresAt,
    lockedSections: lockedSectionsForOrientation(exam, attempt.orientation || ''),
    serverNow: new Date().toISOString(),
  };
}

async function loadAllowedQuestionIds(admin, attempt) {
  const { exam, questionDoc, keyDoc } = await loadExamBundle(admin, attempt.examId);
  assertExamUsable(exam);
  const questions = filterQuestionsForOrientation(questionDoc && questionDoc.questions, attempt.orientation || '');
  return {
    exam,
    questionDoc,
    keyDoc,
    questions,
    allowedIds: new Set(questions.map((question) => question.id)),
  };
}

async function actionSave(admin, uid, body) {
  const attempt = await loadOwnedAttempt(admin, uid, body.attemptId);
  if (attempt.status !== 'active') throw new ApiError(409, 'Bài đã nộp, không thể lưu thêm đáp án.', 'practice/attempt-submitted');
  if (Date.now() > Date.parse(attempt.expiresAt)) {
    throw new ApiError(409, 'Đã hết thời gian làm bài, hệ thống không nhận lưu đáp án nữa.', 'practice/expired');
  }
  const { allowedIds } = await loadAllowedQuestionIds(admin, attempt);
  const answers = {
    ...(isObject(attempt.answers) ? attempt.answers : {}),
    ...sanitizeAnswers(body.answers, allowedIds),
  };
  const marks = body.marks == null ? (attempt.marks || {}) : sanitizeMarks(body.marks, allowedIds);
  await firestorePatch(admin, `practiceAttempts/${attempt.id}`, { answers, marks }, attempt._updateTime);
  return {
    ok: true,
    attempt: publicAttempt({ ...attempt, answers, marks }),
    answers,
    marks,
    serverNow: new Date().toISOString(),
  };
}

async function actionSubmit(admin, uid, body) {
  const attempt = await loadOwnedAttempt(admin, uid, body.attemptId);
  if (attempt.status === 'submitted') return buildResult(admin, attempt);
  if (attempt.status !== 'active') throw new ApiError(409, 'Lượt làm bài không còn ở trạng thái đang làm.', 'practice/attempt-status');
  const now = Date.now();
  const expiresAt = Date.parse(attempt.expiresAt);
  const autoSubmitted = body.autoSubmitted === true;
  if (now > expiresAt && !(autoSubmitted && now <= expiresAt + AUTO_SUBMIT_GRACE_MS)) {
    throw new ApiError(409, 'Đã quá thời gian nộp bài.', 'practice/expired');
  }
  const { exam, questionDoc, keyDoc, allowedIds } = await loadAllowedQuestionIds(admin, attempt);
  const answers = {
    ...(isObject(attempt.answers) ? attempt.answers : {}),
    ...sanitizeAnswers(body.answers, allowedIds),
  };
  const marks = body.marks == null ? (attempt.marks || {}) : sanitizeMarks(body.marks, allowedIds);
  const scored = scoreAttempt(
    exam,
    questionDoc && questionDoc.questions,
    answers,
    keyDoc || { answers: {}, explanations: {} },
    attempt.orientation || '',
  );
  const startedAt = Date.parse(attempt.startedAt);
  const submittedAt = new Date(now).toISOString();
  const durationSec = Number.isFinite(startedAt)
    ? Math.max(0, Math.min(Math.floor((now - startedAt) / 1000), Math.floor((expiresAt - startedAt) / 1000)))
    : null;
  const update = {
    answers,
    marks,
    status: 'submitted',
    score: scored.score,
    sectionScores: scored.sectionScores,
    submittedAt,
    durationSec,
  };
  await firestorePatch(admin, `practiceAttempts/${attempt.id}`, update, attempt._updateTime);
  const submittedAttempt = { ...attempt, ...update };
  return {
    ok: true,
    attempt: publicAttempt(submittedAttempt),
    exam: { ...exam, _updateTime: undefined },
    result: {
      score: scored.score,
      autoScore: scored.autoScore,
      maxScore: scored.maxScore,
      partial: scored.partial,
      correctCount: scored.correctCount,
      wrongCount: scored.wrongCount,
      partialCount: scored.partialCount,
      sectionScores: scored.sectionScores,
      sectionResults: scored.sectionResults,
      durationSec,
      submittedAt,
    },
    review: scored.review,
    lockedSections: lockedSectionsForOrientation(exam, attempt.orientation || ''),
  };
}

async function actionImportExam(admin, uid, profile, body) {
  requireStaff(profile);
  const rawExam = isObject(body.exam) ? body.exam : {};
  const requestedId = cleanId(rawExam.id || rawExam.examId, 120);
  const existing = requestedId ? await firestoreGet(admin, `practiceExams/${requestedId}`) : null;
  if (existing && profile.role === 'teacher' && existing.createdBy !== uid) {
    throw new ApiError(403, 'Giáo viên chỉ sửa đề luyện tập do mình tạo.', 'practice/exam-owner');
  }
  const validated = validateImport({ ...body, userId: uid, existing });
  if (!validated.ok) {
    const error = new ApiError(400, validated.errors[0] || 'Đề nhập vào chưa hợp lệ.', 'practice/import-invalid');
    error.details = validated.errors;
    throw error;
  }
  const examId = validated.exam.id || `practice_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
  const exam = { ...validated.exam, id: examId };
  await firestoreCommit(admin, [
    updateWrite(admin, `practiceExams/${examId}`, exam),
    updateWrite(admin, `practiceQuestions/${examId}`, {
      examId,
      questions: validated.questions,
      updatedAt: exam.updatedAt,
      updatedBy: uid,
    }),
    updateWrite(admin, `practiceQuestionKeys/${examId}`, {
      examId,
      answers: validated.answers,
      explanations: validated.explanations,
      updatedAt: exam.updatedAt,
      updatedBy: uid,
    }),
  ]);
  return { ok: true, examId, exam };
}

async function actionDeleteExam(admin, uid, profile, body) {
  requireStaff(profile);
  const examId = cleanId(body.examId, 120);
  if (!examId) throw new ApiError(400, 'Thiếu mã đề luyện tập.', 'practice/exam-id');
  const exam = await firestoreGet(admin, `practiceExams/${examId}`);
  if (!exam) throw new ApiError(404, 'Không tìm thấy đề luyện tập.', 'practice/exam-not-found');
  if (profile.role === 'teacher' && exam.createdBy !== uid) {
    throw new ApiError(403, 'Giáo viên chỉ xóa đề luyện tập do mình tạo.', 'practice/exam-owner');
  }
  await firestoreCommit(admin, [
    { delete: docName(admin.projectId, `practiceExams/${examId}`) },
    { delete: docName(admin.projectId, `practiceQuestions/${examId}`) },
    { delete: docName(admin.projectId, `practiceQuestionKeys/${examId}`) },
  ]);
  return { ok: true, examId, deleted: true };
}

async function actionStats(admin, profile, body) {
  requireStaff(profile);
  const examId = cleanId(body.examId, 120);
  if (!examId) throw new ApiError(400, 'Thiếu mã đề luyện tập.', 'practice/exam-id');
  const attempts = await firestoreQueryAttempts(admin, examId);
  const submitted = attempts.filter((attempt) => attempt.status === 'submitted');
  const scored = submitted.filter((attempt) => typeof attempt.score === 'number' && Number.isFinite(attempt.score));
  const averageScore = scored.length
    ? roundScore(scored.reduce((sum, attempt) => sum + attempt.score, 0) / scored.length)
    : null;
  return {
    ok: true,
    examId,
    attemptCount: attempts.length,
    submittedCount: submitted.length,
    averageScore,
  };
}

async function handler(req, res) {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, code: 'practice/method', message: 'Chỉ hỗ trợ POST.' });
  }
  const origin = req.headers && req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return sendJson(res, 403, { ok: false, code: 'practice/origin', message: 'Nguồn gọi luyện đề chưa được phép.' });
  }

  try {
    const projectId = cleanText(process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID, 120);
    const authHeader = (req.headers && req.headers.authorization) || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    let payload;
    try {
      payload = await verifyFirebaseToken(token, projectId);
    } catch (_) {
      throw new ApiError(401, 'Phiên đăng nhập chưa hợp lệ. Hãy đăng nhập lại.', 'practice/auth');
    }
    const body = await readBody(req);
    const action = cleanText(body.action, 40);
    const admin = await getAdminAccess(req);
    const profile = await requireApprovedUser(admin, payload.sub);

    let result;
    if (action === 'start') result = await actionStart(admin, payload.sub, body);
    else if (action === 'resume') result = await actionResume(admin, payload.sub, body);
    else if (action === 'save') result = await actionSave(admin, payload.sub, body);
    else if (action === 'submit') result = await actionSubmit(admin, payload.sub, body);
    else if (action === 'importExam') result = await actionImportExam(admin, payload.sub, profile, body);
    else if (action === 'deleteExam') result = await actionDeleteExam(admin, payload.sub, profile, body);
    else if (action === 'stats') result = await actionStats(admin, profile, body);
    else throw new ApiError(400, 'Thao tác luyện đề chưa hợp lệ.', 'practice/action');
    return sendJson(res, 200, result);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 502;
    return sendJson(res, status, {
      ok: false,
      code: error.code || 'practice/error',
      message: error instanceof ApiError
        ? error.message
        : 'Máy chủ chưa xử lý được yêu cầu luyện đề. Hãy thử lại sau.',
      ...(Array.isArray(error.details) ? { details: error.details } : {}),
    });
  }
}

module.exports = handler;
module.exports.scoreAttempt = scoreAttempt;
module.exports.validateImport = validateImport;
module.exports.filterQuestionsForOrientation = filterQuestionsForOrientation;
