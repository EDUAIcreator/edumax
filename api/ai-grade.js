// EduMax — Vercel Function /api/ai-grade
// Chấm AI cho bài tự luận gõ chữ: Gemini chỉ GỢI Ý điểm theo từng ý rubric
// (itemScores + nhận xét + điểm tổng gợi ý). Giáo viên vẫn phải xác nhận
// hoặc sửa rồi mới chốt điểm — endpoint KHÔNG bao giờ tự chốt điểm.
// Mẫu theo /api/ai-generate.js: xác thực token Firebase, chỉ giáo viên đã
// duyệt/quản trị, hạn mức riêng AI_GRADE_DAILY_LIMIT qua collection
// aiGradeUsage (không dùng chung aiUsage để không tranh lượt tạo câu).
// Bài nộp bằng ảnh chưa hỗ trợ chấm AI (Firebase Storage chưa bật).

const crypto = require('crypto');

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'edumax-44cf9';
const AI_PROVIDER = (process.env.AI_PROVIDER || 'gemini').toLowerCase();
const AI_API_KEY = process.env.AI_API_KEY || process.env.GEMINI_API_KEY || '';
const AI_MODEL = process.env.AI_MODEL || 'gemini-2.5-flash-lite';
const AI_MODEL_FALLBACKS = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];
const AI_GRADE_DAILY_LIMIT = clampInt(process.env.AI_GRADE_DAILY_LIMIT, 20, 1, 500);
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

function docName(path) {
  return `projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${path}`;
}

async function firestoreSetAiGradeUsage(usageId, fields, token, updateTime) {
  const write = {
    update: {
      name: docName(`aiGradeUsage/${usageId}`),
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
    const err = new Error('firestore-ai-grade-usage');
    err.status = r.status;
    err.stage = 'firestore';
    throw err;
  }
  return r.json().catch(() => ({}));
}

// ----- Validation + prompt (hàm thuần, export để test) -----

function validateGradeInput(body) {
  const b = body && typeof body === 'object' ? body : {};
  const input = {
    stem: cleanText(b.stem, 8000),
    answer: cleanText(b.answer, 12000),
    maxPoints: Number(b.maxPoints),
    subject: cleanText(b.subject, 120),
    questionId: cleanId(b.questionId, 80),
  };
  if (!input.stem) return { error: 'Thiếu đề bài (stem) cần chấm.' };
  if (!input.answer) return { error: 'Thiếu bài làm của học sinh.' };
  if (!Array.isArray(b.rubric) || b.rubric.length === 0) return { error: 'Rubric chấm chưa có ý nào.' };
  const rubric = [];
  for (let i = 0; i < b.rubric.length; i++) {
    const item = b.rubric[i];
    if (!item || typeof item !== 'object') return { error: `Ý rubric số ${i + 1} chưa hợp lệ.` };
    const text = cleanText(item.text, 2000);
    const points = Number(item.points);
    if (!text) return { error: `Ý rubric số ${i + 1} thiếu nội dung.` };
    if (!Number.isFinite(points) || points < 0) return { error: `Ý rubric số ${i + 1} chưa có điểm hợp lệ (điểm phải >= 0).` };
    rubric.push({ text, points });
  }
  input.rubric = rubric;
  if (!Number.isFinite(input.maxPoints) || input.maxPoints <= 0) return { error: 'Điểm tối đa của câu (maxPoints) phải lớn hơn 0.' };
  const rubricTotal = rubric.reduce((a, r) => a + r.points, 0);
  if (Math.abs(rubricTotal - input.maxPoints) > 0.01) {
    return { error: `Tổng điểm rubric (${rubricTotal}) không khớp điểm tối đa của câu (${input.maxPoints}). Hãy kiểm tra lại điểm từng ý rubric.` };
  }
  return { input };
}

function buildGradePrompt(input) {
  const rubricText = input.rubric.map((r, i) => `Ý ${i + 1} (${r.points} điểm): ${r.text}`).join('\n');
  return [
    'Bạn là trợ lý chấm bài tự luận cho giáo viên Việt Nam. Hãy chấm chặt chẽ theo từng ý rubric dưới đây.',
    'Chỉ dựa vào bài làm của học sinh và rubric. Không bịa thêm kiến thức ngoài rubric và bài làm; ý nào bài làm không thể hiện thì cho 0 điểm ở ý đó và ghi rõ.',
    'Chỉ trả về JSON đúng schema. Không thêm markdown ngoài JSON.',
    `Môn: ${input.subject || 'không nêu'}.`,
    `Đề bài:\n${input.stem}`,
    `Rubric chấm (tổng ${input.maxPoints} điểm):\n${rubricText}`,
    `Bài làm của học sinh:\n${input.answer}`,
    'Yêu cầu chấm:',
    '- itemScores: một mục cho MỖI ý rubric, theo đúng thứ tự rubric; rubricIndex là chỉ số ý (bắt đầu từ 0); points là điểm gợi ý cho ý đó, không vượt điểm của ý đó; comment là nhận xét ngắn gọn, cụ thể cho ý đó.',
    '- totalSuggested: tổng điểm gợi ý, bằng đúng tổng points của itemScores, làm tròn 2 chữ số thập phân.',
    '- overallComment: nhận xét chung ngắn gọn (tối đa 3 câu) về bài làm.',
    'Đây chỉ là gợi ý chấm để giáo viên xem lại và chốt điểm. Không tự kết luận điểm chính thức.',
  ].join('\n');
}

function gradeSchema() {
  return {
    type: 'object',
    properties: {
      itemScores: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            rubricIndex: { type: 'integer' },
            points: { type: 'number' },
            comment: { type: 'string' },
          },
          required: ['rubricIndex', 'points', 'comment'],
        },
      },
      totalSuggested: { type: 'number' },
      overallComment: { type: 'string' },
    },
    required: ['itemScores', 'totalSuggested', 'overallComment'],
  };
}

// Chuẩn hóa kết quả Gemini trả về theo đúng rubric: đủ một mục cho mỗi ý,
// điểm từng ý không vượt điểm ý đó, tổng gợi ý = tổng các ý (2 chữ số).
function normalizeGradeOutput(out, input) {
  const rubric = input.rubric;
  const raw = Array.isArray(out && out.itemScores) ? out.itemScores : [];
  const byIndex = new Map();
  raw.forEach((s) => {
    if (!s || typeof s !== 'object') return;
    const idx = Number(s.rubricIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= rubric.length) return;
    if (byIndex.has(idx)) return;
    const max = rubric[idx].points;
    const pts = Math.max(0, Math.min(max, Number(s.points) || 0));
    byIndex.set(idx, {
      rubricIndex: idx,
      points: Math.round(pts * 100) / 100,
      comment: cleanText(s.comment, 500),
    });
  });
  const itemScores = rubric.map((r, i) => byIndex.get(i) || {
    rubricIndex: i,
    points: 0,
    comment: 'AI chưa chấm ý này.',
  });
  const totalSuggested = Math.round(itemScores.reduce((a, s) => a + s.points, 0) * 100) / 100;
  return {
    itemScores,
    totalSuggested,
    overallComment: cleanText(out && out.overallComment, 1000),
  };
}

async function callGemini(input, useSchema, model) {
  const generationConfig = {
    temperature: 0.2,
    responseMimeType: 'application/json',
  };
  if (useSchema) generationConfig.responseJsonSchema = gradeSchema();
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model || AI_MODEL)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': AI_API_KEY.trim() },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: 'Bạn chấm bài tự luận theo rubric giáo viên đưa. Bạn chỉ gợi ý điểm; giáo viên sẽ xem lại và chốt điểm chính thức.' }] },
      contents: [{ role: 'user', parts: [{ text: buildGradePrompt(input) }] }],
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
    return 'Gemini trả về nội dung chưa đúng định dạng. Hãy thử lại sau.';
  }
  if (raw) return `Gemini từ chối yêu cầu: ${raw.slice(0, 220)}`;
  return 'Chưa chấm được bài bằng AI. Hãy kiểm tra khóa Gemini, AI_MODEL và thử lại.';
}

async function handler(req, res) {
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

  const { input, error } = validateGradeInput(readBody(req));
  if (error) return fail(res, 400, error, 'ai/input');

  try {
    const profile = await firestoreGet(`users/${payload.sub}`, token);
    const isAdmin = payload.email_verified === true && ADMIN_EMAILS.includes(payload.email || '');
    const isTeacher = profile && profile.role === 'teacher' && profile.status === 'approved';
    if (!isAdmin && !isTeacher) return fail(res, 403, 'Chỉ giáo viên đã được duyệt hoặc quản trị mới chấm bài bằng AI.', 'ai/role');

    const dateKey = dateKeyVN();
    const usageId = `${payload.sub}_${dateKey}`;
    const usage = await firestoreGet(`aiGradeUsage/${usageId}`, token);
    const currentCount = usage ? Number(usage.count) || 0 : 0;
    if (currentCount >= AI_GRADE_DAILY_LIMIT) return fail(res, 429, 'Đã đạt hạn mức chấm bài AI hôm nay. Hãy thử lại vào ngày mai hoặc liên hệ quản trị.', 'ai/limit');
    const nextCount = currentCount + 1;
    await firestoreSetAiGradeUsage(usageId, { uid: payload.sub, dateKey, count: nextCount }, token, usage ? usage._updateTime : '');

    const { out, model } = await callGeminiWithFallback(input);
    const grade = normalizeGradeOutput(out, input);
    return sendJson(res, 200, {
      ok: true,
      suggestionOnly: true,
      requestId: `aig_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      provider: 'gemini',
      model,
      usage: { dateKey, count: nextCount, limit: AI_GRADE_DAILY_LIMIT },
      grade,
    });
  } catch (e) {
    if (e.stage === 'firestore' && e.status === 403) return fail(res, 403, 'Firestore Rules chưa mở quyền AI hoặc tài khoản chưa đủ quyền. Quản trị viên cần xuất bản Rules mới.', 'ai/rules');
    if (e.stage === 'gemini' && e.status === 429) return fail(res, 429, 'Gemini đang giới hạn lượt gọi. Hãy thử lại sau.', 'ai/gemini-limit');
    if (e.stage === 'gemini') return fail(res, 502, geminiErrorMessage(e), 'ai/gemini');
    return fail(res, 502, 'Chưa chấm được bài bằng AI. Hãy kiểm tra khóa Gemini, AI_MODEL và thử lại.', 'ai/gemini');
  }
}

module.exports = handler;
module.exports.validateGradeInput = validateGradeInput;
module.exports.buildGradePrompt = buildGradePrompt;
module.exports.normalizeGradeOutput = normalizeGradeOutput;
