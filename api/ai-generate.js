// EduMax — Vercel Function /api/ai-generate
// Giữ khóa Gemini ở biến môi trường server. Không đặt khóa API trong client,
// GitHub hoặc Firestore. Function chỉ trả câu nháp; giáo viên vẫn phải duyệt
// trước khi đưa vào ngân hàng, bài tập hoặc đề thi.

const crypto = require('crypto');

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'edumax-44cf9';
const AI_PROVIDER = (process.env.AI_PROVIDER || 'gemini').toLowerCase();
const AI_API_KEY = process.env.AI_API_KEY || process.env.GEMINI_API_KEY || '';
const AI_MODEL = process.env.AI_MODEL || 'gemini-2.5-flash-lite';
const AI_MODEL_FALLBACKS = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];
const AI_DAILY_LIMIT = clampInt(process.env.AI_DAILY_LIMIT, 20, 1, 500);
const AI_MAX_QUESTIONS = clampInt(process.env.AI_MAX_QUESTIONS, 20, 1, 40);
const ADMIN_EMAILS = (process.env.AI_ADMIN_EMAILS || 'binhdo1104.gv@gmail.com')
  .split(',').map((s) => s.trim()).filter(Boolean);
const ALLOWED_ORIGINS = (process.env.AI_ALLOWED_ORIGINS || 'https://edumax-ebon.vercel.app,https://edumax.id.vn,https://www.edumax.id.vn')
  .split(',').map((s) => s.trim()).filter(Boolean);

let jwksCache = { at: 0, keys: [] };

function clampInt(value, fallback, min, max) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function fail(res, status, message, code) {
  sendJson(res, status, { ok: false, code: code || 'ai/error', message });
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch (_) { return {}; }
  }
  return {};
}

function cleanText(value, max) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

function cleanId(value, max) {
  const s = cleanText(value, max || 80);
  return /^[A-Za-z0-9_-]*$/.test(s) ? s : '';
}

function dateKeyVN(now) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now || new Date());
  const get = (t) => (parts.find((p) => p.type === t) || {}).value || '';
  return `${get('year')}${get('month')}${get('day')}`;
}

function base64UrlToBuffer(s) {
  return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function base64UrlToJson(s) {
  return JSON.parse(base64UrlToBuffer(s).toString('utf8'));
}

async function loadJwks() {
  if (Date.now() - jwksCache.at < 60 * 60 * 1000 && jwksCache.keys.length) return jwksCache.keys;
  const r = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
  if (!r.ok) throw new Error('jwks');
  const data = await r.json();
  jwksCache = { at: Date.now(), keys: data.keys || [] };
  return jwksCache.keys;
}

async function verifyFirebaseToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('token');
  const header = base64UrlToJson(parts[0]);
  const payload = base64UrlToJson(parts[1]);
  const now = Math.floor(Date.now() / 1000);
  if (header.alg !== 'RS256' || !header.kid) throw new Error('token');
  if (payload.aud !== FIREBASE_PROJECT_ID) throw new Error('token');
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) throw new Error('token');
  if (!payload.sub || payload.exp <= now || payload.iat > now + 300) throw new Error('token');
  const keys = await loadJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('token');
  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const ok = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), publicKey, base64UrlToBuffer(parts[2]));
  if (!ok) throw new Error('token');
  return payload;
}

function firestoreValue(v) {
  if (v == null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(firestoreValue) } };
  if (typeof v === 'object') {
    const fields = {};
    Object.entries(v).forEach(([k, val]) => { fields[k] = firestoreValue(val); });
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

function parseFirestoreValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return !!v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return ((v.arrayValue && v.arrayValue.values) || []).map(parseFirestoreValue);
  if ('mapValue' in v) {
    const out = {};
    Object.entries((v.mapValue && v.mapValue.fields) || {}).forEach(([k, val]) => { out[k] = parseFirestoreValue(val); });
    return out;
  }
  return null;
}

function parseFirestoreDoc(doc) {
  if (!doc || !doc.fields) return null;
  const out = { _updateTime: doc.updateTime || '' };
  Object.entries(doc.fields).forEach(([k, v]) => { out[k] = parseFirestoreValue(v); });
  return out;
}

function docUrl(path) {
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  return `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${encoded}`;
}

async function firestoreGet(path, token) {
  const r = await fetch(docUrl(path), { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 404) return null;
  if (!r.ok) {
    const err = new Error('firestore-get');
    err.status = r.status;
    err.stage = 'firestore';
    throw err;
  }
  return parseFirestoreDoc(await r.json());
}

async function firestoreCreate(collection, id, fields, token) {
  const url = `${docUrl(collection)}?documentId=${encodeURIComponent(id)}`;
  const body = { fields: {} };
  Object.entries(fields).forEach(([k, v]) => { body.fields[k] = firestoreValue(v); });
  const r = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const err = new Error('firestore-create');
    err.status = r.status;
    err.stage = 'firestore';
    throw err;
  }
  return parseFirestoreDoc(await r.json());
}

async function firestorePatch(path, fields, token, updateTime) {
  const params = new URLSearchParams();
  Object.keys(fields).forEach((k) => params.append('updateMask.fieldPaths', k));
  if (updateTime) params.set('currentDocument.updateTime', updateTime);
  const body = { fields: {} };
  Object.entries(fields).forEach(([k, v]) => { body.fields[k] = firestoreValue(v); });
  const r = await fetch(`${docUrl(path)}?${params.toString()}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const err = new Error('firestore-patch');
    err.status = r.status;
    err.stage = 'firestore';
    throw err;
  }
  return parseFirestoreDoc(await r.json());
}

function docName(path) {
  return `projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${path}`;
}

async function firestoreSetAiUsage(usageId, fields, token, updateTime) {
  const write = {
    update: {
      name: docName(`aiUsage/${usageId}`),
      fields: {
        uid: firestoreValue(fields.uid),
        dateKey: firestoreValue(fields.dateKey),
        count: firestoreValue(fields.count),
      },
    },
    updateMask: { fieldPaths: ['uid', 'dateKey', 'count', 'updatedAt'] },
    updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    currentDocument: updateTime ? { updateTime } : { exists: false },
  };
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents:commit`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [write] }),
  });
  if (!r.ok) {
    const err = new Error('firestore-ai-usage');
    err.status = r.status;
    err.stage = 'firestore';
    throw err;
  }
  return r.json().catch(() => ({}));
}

function normalizeCounts(input) {
  const raw = input.counts || {};
  const counts = {
    mcq: clampInt(raw.mcq, 0, 0, AI_MAX_QUESTIONS),
    truefalse: clampInt(raw.truefalse != null ? raw.truefalse : raw.tf, 0, 0, AI_MAX_QUESTIONS),
    short: clampInt(raw.short, 0, 0, AI_MAX_QUESTIONS),
    essay: clampInt(raw.essay, 0, 0, AI_MAX_QUESTIONS),
    code: clampInt(raw.code, 0, 0, AI_MAX_QUESTIONS),
  };
  if (input.purpose !== 'homework') counts.code = 0;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return { counts, total };
}

function validateInput(body) {
  const purpose = ['homework', 'exam', 'bank'].includes(body.purpose) ? body.purpose : 'exam';
  const input = {
    purpose,
    programId: cleanId(body.programId, 80),
    programName: cleanText(body.programName, 120),
    subjectId: cleanId(body.subjectId, 80),
    subjectName: cleanText(body.subjectName, 120),
    classId: cleanId(body.classId, 80),
    gradeLevel: cleanText(body.gradeLevel, 40),
    topic: cleanText(body.topic, 160),
    learningGoal: cleanText(body.learningGoal, 500),
    difficulty: cleanText(body.difficulty || 'mixed', 40),
    orient: cleanText(body.orient, 80),
    sourceText: cleanText(body.sourceText, 12000),
  };
  const { counts, total } = normalizeCounts({ ...body, purpose });
  input.counts = counts;
  input.total = total;
  if (!input.subjectId || !input.subjectName) return { error: 'Hãy chọn môn học trước khi tạo câu bằng AI.' };
  if (!input.topic && !input.learningGoal && !input.sourceText) return { error: 'Hãy nhập chủ đề, mục tiêu học tập hoặc tài liệu nguồn.' };
  if (total < 1) return { error: 'Hãy chọn ít nhất một câu cần tạo.' };
  if (total > AI_MAX_QUESTIONS) return { error: `Mỗi lần AI chỉ tạo tối đa ${AI_MAX_QUESTIONS} câu.` };
  return { input };
}

function questionSchema() {
  return {
    type: 'object',
    properties: {
      questions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['mcq', 'truefalse', 'short', 'essay', 'code'] },
            stem: { type: 'string' },
            options: { type: 'array', items: { type: 'string' } },
            statements: { type: 'array', items: { type: 'string' } },
            answer: { type: 'string' },
            answerTf: { type: 'array', items: { type: 'boolean' } },
            accepted: { type: 'array', items: { type: 'string' } },
            tolerance: { type: 'number' },
            explanation: { type: 'string' },
            rubric: { type: 'string' },
            points: { type: 'number' },
            difficulty: { type: 'string' },
            topic: { type: 'string' },
            orient: { type: 'string' },
            language: { type: 'string' },
            starterCode: { type: 'string' },
            sourceNote: { type: 'string' },
          },
          required: ['type', 'stem', 'points', 'explanation'],
        },
      },
    },
    required: ['questions'],
  };
}

function buildPrompt(input) {
  const countsText = Object.entries(input.counts).filter(([, n]) => n > 0).map(([k, n]) => `${k}: ${n}`).join(', ');
  return [
    'Bạn là trợ lý soạn câu hỏi cho giáo viên Việt Nam. Hãy tạo câu hỏi mới, rõ ràng, đúng chương trình phổ thông Việt Nam.',
    'Chỉ trả về JSON đúng schema. Không thêm markdown ngoài JSON.',
    `Mục đích: ${input.purpose === 'homework' ? 'bài tập về nhà' : 'đề thi/ngân hàng câu hỏi'}.`,
    `Chương trình/kỳ thi: ${input.programName || input.programId || 'không nêu'}.`,
    `Môn: ${input.subjectName}. Lớp/cấp: ${input.gradeLevel || 'không nêu'}.`,
    `Chủ đề: ${input.topic || 'theo mục tiêu học tập'}. Mục tiêu: ${input.learningGoal || 'không nêu'}.`,
    `Mức độ: ${input.difficulty}. Định hướng: ${input.orient || 'không nêu'}.`,
    `Số câu theo dạng: ${countsText}. Tổng số câu phải đúng ${input.total}.`,
    'Quy tắc từng dạng:',
    '- mcq: options đúng 4 phương án, answer là A/B/C/D, chỉ một đáp án đúng.',
    '- truefalse: statements đúng 4 ý, answerTf đúng 4 giá trị true/false.',
    '- short: accepted là danh sách đáp án chấp nhận, answer là đáp án chính.',
    '- essay: rubric là thang chấm ngắn gọn, explanation là gợi ý chấm.',
    '- code: chỉ dùng khi mục đích là bài tập về nhà; có language, starterCode và rubric.',
    'Mỗi câu có points > 0, explanation ngắn gọn. Công thức viết dạng $...$. Code trong stem đặt trong khối ``` nếu cần.',
    'Không bịa nguồn. Nếu có tài liệu nguồn, bám vào tài liệu và ghi sourceNote ngắn; nếu không có tài liệu nguồn, sourceNote để trống.',
    input.sourceText ? `Tài liệu nguồn:\n${input.sourceText}` : 'Không có tài liệu nguồn kèm theo.',
  ].join('\n');
}

async function callGemini(input, useSchema, model) {
  const generationConfig = {
    temperature: 0.35,
    responseMimeType: 'application/json',
  };
  if (useSchema) generationConfig.responseJsonSchema = questionSchema();
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model || AI_MODEL)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': AI_API_KEY.trim() },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: 'Bạn tạo câu hỏi nháp cho giáo viên. Giáo viên sẽ duyệt lại trước khi dùng.' }] },
      contents: [{ role: 'user', parts: [{ text: buildPrompt(input) }] }],
      generationConfig,
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error('gemini');
    err.status = r.status;
    err.stage = 'gemini';
    err.data = data;
    throw err;
  }
  const parts = (((data.candidates || [])[0] || {}).content || {}).parts || [];
  const text = parts.map((p) => p.text || '').join('').trim();
  if (!text) {
    const err = new Error('gemini-empty');
    err.stage = 'gemini';
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch (_) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    const err = new Error('gemini-json');
    err.stage = 'gemini';
    throw err;
  }
}

function isModelUnavailable(e) {
  const googleError = (e && e.data && e.data.error) || {};
  const lower = String(googleError.message || '').toLowerCase();
  return (e && e.status === 404) || (lower.includes('model') && (lower.includes('not found') || lower.includes('not supported') || lower.includes('not available')));
}

async function listGeminiModels() {
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
    headers: { 'x-goog-api-key': AI_API_KEY.trim() },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) return [];
  return (data.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => String(m.name || '').replace(/^models\//, ''))
    .filter(Boolean);
}

async function callGeminiWithFallback(input) {
  try {
    return { out: await callGemini(input, true, AI_MODEL), model: AI_MODEL };
  } catch (e) {
    if (e.status === 400 && !isModelUnavailable(e)) {
      return { out: await callGemini(input, false, AI_MODEL), model: AI_MODEL };
    }
    if (!isModelUnavailable(e)) throw e;
  }
  const available = await listGeminiModels();
  const fallback = AI_MODEL_FALLBACKS.find((m) => m !== AI_MODEL && available.includes(m)) || available.find((m) => m !== AI_MODEL && !m.includes('image'));
  if (!fallback) {
    const err = new Error('gemini');
    err.status = 404;
    err.stage = 'gemini';
    err.data = { error: { message: `model ${AI_MODEL} not found` } };
    throw err;
  }
  try {
    return { out: await callGemini(input, true, fallback), model: fallback };
  } catch (e) {
    if (e.status === 400 && !isModelUnavailable(e)) return { out: await callGemini(input, false, fallback), model: fallback };
    throw e;
  }
}

function geminiErrorMessage(e) {
  const googleError = (e && e.data && e.data.error) || {};
  const raw = String(googleError.message || '').replace(/\s+/g, ' ').trim();
  const lower = raw.toLowerCase();
  if (lower.includes('api key not valid') || lower.includes('api_key_invalid') || lower.includes('api key expired') || lower.includes('leaked')) {
    return 'Khóa Gemini không hợp lệ, đã bị xóa hoặc đã bị chặn. Quản trị viên cần tạo khóa mới và cập nhật AI_API_KEY trên Vercel.';
  }
  if ((e && e.status === 404) || lower.includes('model') && (lower.includes('not found') || lower.includes('not supported') || lower.includes('not available'))) {
    return `AI_MODEL ${AI_MODEL} chưa khả dụng cho khóa Gemini này. Quản trị viên cần kiểm tra AI_MODEL trên Vercel.`;
  }
  if (e && (e.message === 'gemini-empty' || e.message === 'gemini-json')) {
    return 'Gemini trả về nội dung chưa đúng định dạng. Hãy thử lại với số câu ít hơn.';
  }
  if (raw) return `Gemini từ chối yêu cầu: ${raw.slice(0, 220)}`;
  return 'Chưa tạo được câu bằng AI. Hãy kiểm tra khóa Gemini, AI_MODEL và thử lại.';
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.end();
    return;
  }
  if (req.method !== 'POST') return fail(res, 405, 'Chỉ hỗ trợ POST.', 'ai/method');
  const origin = req.headers.origin || '';
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return fail(res, 403, 'Nguồn gọi AI chưa được phép.', 'ai/origin');
  if (AI_PROVIDER !== 'gemini') return fail(res, 503, 'AI_PROVIDER hiện chỉ hỗ trợ gemini.', 'ai/provider');
  if (!AI_API_KEY.trim()) return fail(res, 503, 'Chưa cấu hình khóa Gemini trên Vercel. Quản trị viên cần thêm AI_API_KEY vào Environment Variables.', 'ai/not-configured');

  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  let payload;
  try {
    payload = await verifyFirebaseToken(token);
  } catch (_) {
    return fail(res, 401, 'Phiên đăng nhập chưa hợp lệ. Hãy đăng nhập lại.', 'ai/auth');
  }

  const { input, error } = validateInput(readBody(req));
  if (error) return fail(res, 400, error, 'ai/input');

  try {
    const profile = await firestoreGet(`users/${payload.sub}`, token);
    const isAdmin = payload.email_verified === true && ADMIN_EMAILS.includes(payload.email || '');
    const isTeacher = profile && profile.role === 'teacher' && profile.status === 'approved';
    if (!isAdmin && !isTeacher) return fail(res, 403, 'Chỉ giáo viên đã được duyệt hoặc quản trị mới tạo câu bằng AI.', 'ai/role');
    if (input.classId && !isAdmin) {
      const cls = await firestoreGet(`classes/${input.classId}`, token);
      const teacherIds = (cls && cls.teacherIds) || [];
      if (!cls || !teacherIds.includes(payload.sub)) return fail(res, 403, 'Giáo viên chỉ tạo câu AI cho lớp mình phụ trách.', 'ai/class');
    }

    const dateKey = dateKeyVN();
    const usageId = `${payload.sub}_${dateKey}`;
    const usage = await firestoreGet(`aiUsage/${usageId}`, token);
    const currentCount = usage ? Number(usage.count) || 0 : 0;
    if (currentCount >= AI_DAILY_LIMIT) return fail(res, 429, 'Đã đạt hạn mức tạo câu AI hôm nay. Hãy thử lại vào ngày mai hoặc liên hệ quản trị.', 'ai/limit');
    const nextCount = currentCount + 1;
    await firestoreSetAiUsage(usageId, { uid: payload.sub, dateKey, count: nextCount }, token, usage ? usage._updateTime : '');

    const { out, model } = await callGeminiWithFallback(input);
    const questions = Array.isArray(out.questions) ? out.questions : [];
    if (questions.length !== input.total) return fail(res, 502, 'AI trả về sai số câu. Hãy thử lại với số câu ít hơn.', 'ai/count');
    return sendJson(res, 200, {
      ok: true,
      requestId: `ai_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      provider: 'gemini',
      model,
      usage: { dateKey, count: nextCount, limit: AI_DAILY_LIMIT },
      questions,
    });
  } catch (e) {
    if (e.stage === 'firestore' && e.status === 403) return fail(res, 403, 'Firestore Rules chưa mở quyền AI hoặc tài khoản chưa đủ quyền. Quản trị viên cần xuất bản Rules mới.', 'ai/rules');
    if (e.stage === 'gemini' && e.status === 429) return fail(res, 429, 'Gemini đang giới hạn lượt gọi. Hãy thử lại sau.', 'ai/gemini-limit');
    if (e.stage === 'gemini') return fail(res, 502, geminiErrorMessage(e), 'ai/gemini');
    return fail(res, 502, 'Chưa tạo được câu bằng AI. Hãy kiểm tra khóa Gemini, AI_MODEL và thử lại.', 'ai/gemini');
  }
};
