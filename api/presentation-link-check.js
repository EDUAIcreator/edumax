// EduMax — Vercel Function /api/presentation-link-check
// Kiểm tra link trình chiếu phía server. Không ghi URL đầy đủ vào log.

const crypto = require('crypto');

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'edumax-44cf9';
const ADMIN_EMAILS = (process.env.AI_ADMIN_EMAILS || 'binhdo1104.gv@gmail.com')
  .split(',').map((s) => s.trim()).filter(Boolean);
const ALLOWED_ORIGINS = (process.env.AI_ALLOWED_ORIGINS || 'https://edumax-ebon.vercel.app,https://edumax.id.vn,https://www.edumax.id.vn')
  .split(',').map((s) => s.trim()).filter(Boolean);

let jwksCache = { at: 0, keys: [] };

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}
function fail(res, status, message, code) {
  sendJson(res, status, { ok: false, code: code || 'presentation/error', message });
}
function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch (_) { return {}; }
  }
  return {};
}
function cleanId(value) {
  const s = String(value == null ? '' : value).trim().slice(0, 80);
  return /^[A-Za-z0-9_-]*$/.test(s) ? s : '';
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
async function firestoreGet(path, token) {
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${encoded}`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('firestore-get');
  const doc = await r.json();
  if (!doc.fields) return null;
  const out = {};
  Object.entries(doc.fields).forEach(([k, v]) => { out[k] = parseFirestoreValue(v); });
  return out;
}

function extractIframeSrc(input) {
  const text = String(input || '').trim();
  if (!text) return '';
  const match = text.match(/<iframe\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
  return (match ? (match[1] || match[2] || '') : text).replace(/&amp;/g, '&').trim();
}

function normalizePresentationUrl(input) {
  const raw = extractIframeSrc(input);
  if (!raw || raw.length > 2000) throw new Error('Hãy dán link trình chiếu hoặc mã nhúng hợp lệ.');
  let url;
  try { url = new URL(raw); } catch (_) { throw new Error('Link trình chiếu chưa hợp lệ.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    throw new Error('Link trình chiếu phải là HTTPS và không chứa tài khoản, mật khẩu hoặc cổng riêng.');
  }
  const host = url.hostname.toLowerCase();
  const path = url.pathname;

  if (host === '1drv.ms') {
    throw new Error('Link rút gọn OneDrive chưa đủ để nhúng. Hãy mở PowerPoint for the web, chọn File > Share > Embed rồi dán mã nhúng hoặc URL src.');
  }
  if (host === 'onedrive.live.com') {
    if (path !== '/embed') {
      throw new Error('Link OneDrive này chưa phải link nhúng. Hãy mở PowerPoint for the web, chọn File > Share > Embed rồi dán mã nhúng hoặc URL src.');
    }
    return { provider: 'microsoft_onedrive', originalUrl: url.toString(), embedUrl: url.toString(), openUrl: url.toString() };
  }
  if (host === 'view.officeapps.live.com' && path === '/op/embed.aspx') {
    const src = url.searchParams.get('src') || '';
    let inner;
    try { inner = new URL(src); } catch (_) { throw new Error('Link Office viewer thiếu địa chỉ file hợp lệ.'); }
    if (inner.protocol !== 'https:' || inner.username || inner.password) throw new Error('File trong Office viewer phải là link HTTPS công khai.');
    return { provider: 'microsoft_onedrive', originalUrl: url.toString(), embedUrl: url.toString(), openUrl: url.toString() };
  }
  if (host === 'sharepoint.com' || host.endsWith('.sharepoint.com')) {
    const action = (url.searchParams.get('action') || '').toLowerCase();
    const isEmbed = action === 'embedview' || /\/guestaccess\.aspx$/i.test(path) || /\/embed\.aspx$/i.test(path);
    if (!isEmbed) {
      throw new Error('Link SharePoint này chưa phải link nhúng. Hãy mở PowerPoint for the web, chọn File > Share > Embed rồi dán mã nhúng hoặc URL src.');
    }
    return { provider: 'microsoft_sharepoint', originalUrl: url.toString(), embedUrl: url.toString(), openUrl: url.toString() };
  }
  if (host === 'docs.google.com' && path.startsWith('/presentation/')) {
    let embed = new URL(url.toString());
    if (/^\/presentation\/d\/e\/[^/]+\/(embed|pubembed|pub)$/.test(path)) {
      embed.pathname = path.replace(/\/(pubembed|pub)$/, '/embed');
    } else if (/^\/presentation\/d\/[^/]+\/(edit|present|view|embed)$/.test(path)) {
      embed.pathname = path.replace(/\/(edit|present|view)$/, '/embed');
    } else {
      throw new Error('Link Google Slides chưa đúng dạng. Hãy dùng File > Share > Publish to web > Embed.');
    }
    embed.searchParams.set('start', 'false');
    embed.searchParams.set('loop', 'false');
    embed.hash = '';
    return {
      provider: 'google_slides',
      originalUrl: url.toString(),
      embedUrl: embed.toString(),
      openUrl: url.toString(),
      warning: /^\/presentation\/d\/[^/]+\//.test(path) && !path.startsWith('/presentation/d/e/')
        ? 'Đây là link chia sẻ Google Slides, không phải link Publish to web. Học sinh có thể phải đăng nhập Google hoặc không xem được nếu quyền chia sẻ chưa mở.'
        : '',
    };
  }
  if ((host === 'www.canva.com' || host === 'canva.com') && path.startsWith('/design/')) {
    if (/\/edit\/?$/.test(path)) {
      throw new Error('Đây là link sửa Canva. Hãy chọn Share > Embed rồi dán mã nhúng hoặc link xem.');
    }
    if (!/\/view\/?$/.test(path)) {
      throw new Error('Link Canva chưa đúng dạng xem/nhúng. Hãy chọn Share > Embed rồi dán mã nhúng.');
    }
    const embed = new URL(url.toString());
    embed.hostname = 'www.canva.com';
    embed.searchParams.set('embed', '');
    embed.hash = '';
    return { provider: 'canva', originalUrl: url.toString(), embedUrl: embed.toString(), openUrl: url.toString() };
  }
  throw new Error('Tên miền này chưa nằm trong danh sách trình chiếu được phép. Hiện hỗ trợ OneDrive, SharePoint, Google Slides và Canva.');
}

function isAllowedFetchUrl(url) {
  const host = url.hostname.toLowerCase();
  return url.protocol === 'https:' && !url.username && !url.password && !url.port && (
    host === 'onedrive.live.com'
    || host === 'view.officeapps.live.com'
    || host === 'sharepoint.com'
    || host.endsWith('.sharepoint.com')
    || host === 'docs.google.com'
    || host === 'www.canva.com'
    || host === 'canva.com'
    || host === 'accounts.google.com'
    || host === 'login.microsoftonline.com'
    || host === 'login.live.com'
  );
}

async function checkEmbedUrl(embedUrl) {
  let current = new URL(embedUrl);
  for (let hop = 0; hop <= 5; hop += 1) {
    if (!isAllowedFetchUrl(current)) {
      return { status: 'blocked', message: 'Link chuyển hướng ra ngoài danh sách tên miền được phép.', requiresLoginLikely: false };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let response;
    try {
      response = await fetch(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'EduMax presentation link checker', Accept: 'text/html,application/xhtml+xml' },
      });
    } catch (_) {
      clearTimeout(timer);
      return { status: 'unreachable', message: 'Máy chủ EduMax chưa kết nối được tới link này. Hãy xem trước trong trình duyệt hoặc thử lại.', requiresLoginLikely: false };
    }
    clearTimeout(timer);
    const location = response.headers.get('location') || '';
    if ([301, 302, 303, 307, 308].includes(response.status) && location) {
      const next = new URL(location, current);
      if (['accounts.google.com', 'login.microsoftonline.com', 'login.live.com'].includes(next.hostname.toLowerCase())) {
        return { status: 'warning', message: 'Link có thể yêu cầu học sinh đăng nhập tài khoản Google/Microsoft riêng.', requiresLoginLikely: true };
      }
      current = next;
      continue;
    }
    const xfo = (response.headers.get('x-frame-options') || '').toLowerCase();
    const csp = (response.headers.get('content-security-policy') || '').toLowerCase();
    if (xfo.includes('deny') || xfo.includes('sameorigin') || /frame-ancestors\s+[^;]*(?:'none'|'self')/.test(csp)) {
      return { status: 'blocked', message: 'Nhà cung cấp đang chặn nhúng link này vào EduMax. Hãy dùng link Embed/Publish to web hoặc upload file.', requiresLoginLikely: false };
    }
    if (response.status === 401 || response.status === 403) {
      return { status: 'warning', message: 'Link có thể chưa mở quyền xem hoặc yêu cầu đăng nhập. Hãy kiểm tra quyền Anyone with the link/Publish to web và xem trước.', requiresLoginLikely: true };
    }
    if (response.status === 404 || response.status === 410) {
      return { status: 'unreachable', message: 'Link không còn tồn tại hoặc đã bị xóa.', requiresLoginLikely: false };
    }
    if (!response.ok) {
      return { status: 'warning', message: `Nhà cung cấp trả về trạng thái ${response.status}. Hãy xem trước trước khi trình chiếu.`, requiresLoginLikely: false };
    }
    return { status: 'ok', message: 'Link truy cập được từ máy chủ EduMax. Hãy xem trước để chắc chắn học sinh không bị yêu cầu đăng nhập.', requiresLoginLikely: false };
  }
  return { status: 'blocked', message: 'Link chuyển hướng quá nhiều lần.', requiresLoginLikely: false };
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.end();
    return;
  }
  if (req.method !== 'POST') return fail(res, 405, 'Chỉ hỗ trợ POST.', 'presentation/method');
  const origin = req.headers.origin || '';
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return fail(res, 403, 'Nguồn gọi kiểm tra link chưa được phép.', 'presentation/origin');

  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  let payload;
  try { payload = await verifyFirebaseToken(token); } catch (_) {
    return fail(res, 401, 'Phiên đăng nhập chưa hợp lệ. Hãy đăng nhập lại.', 'presentation/auth');
  }

  const body = readBody(req);
  const sessionId = cleanId(body.sessionId);
  if (!sessionId) return fail(res, 400, 'Thiếu mã buổi học.', 'presentation/session');

  let normalized;
  try { normalized = normalizePresentationUrl(body.url); } catch (e) {
    return fail(res, 400, e.message || 'Link trình chiếu chưa hợp lệ.', 'presentation/url');
  }

  try {
    const [profile, session] = await Promise.all([
      firestoreGet(`users/${payload.sub}`, token),
      firestoreGet(`liveSessions/${sessionId}`, token),
    ]);
    if (!session) return fail(res, 404, 'Không tìm thấy buổi học.', 'presentation/session-not-found');
    const cls = await firestoreGet(`classes/${session.classId}`, token);
    if (!cls) return fail(res, 404, 'Không tìm thấy lớp của buổi học.', 'presentation/class-not-found');
    const isAdmin = payload.email_verified === true && ADMIN_EMAILS.includes(payload.email || '');
    const isUnit = profile && profile.role === 'unit' && profile.status === 'approved' && profile.unitId === cls.unitId;
    const isTeacher = profile && profile.role === 'teacher' && profile.status === 'approved'
      && Array.isArray(cls.teacherIds) && cls.teacherIds.includes(payload.sub);
    if (!isAdmin && !isUnit && !isTeacher) {
      return fail(res, 403, 'Chỉ giáo viên phụ trách lớp, đơn vị hoặc quản trị mới kiểm tra link trình chiếu.', 'presentation/role');
    }
    const checked = await checkEmbedUrl(normalized.embedUrl);
    const warning = normalized.warning || '';
    return sendJson(res, 200, {
      ok: true,
      provider: normalized.provider,
      originalUrl: normalized.originalUrl,
      embedUrl: normalized.embedUrl,
      openUrl: normalized.openUrl,
      status: warning && checked.status === 'ok' ? 'warning' : checked.status,
      message: warning ? `${warning} ${checked.message}` : checked.message,
      requiresLoginLikely: !!checked.requiresLoginLikely || !!warning,
      checkedAt: new Date().toISOString(),
    });
  } catch (_) {
    return fail(res, 502, 'Chưa kiểm tra được link trình chiếu. Hãy thử lại hoặc xem trước trong trình duyệt.', 'presentation/check');
  }
};
