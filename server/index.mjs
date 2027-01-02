import { createServer } from 'node:http'; import { readFileSync, existsSync } from 'node:fs'; import { join, extname, normalize } from 'node:path'; import { gzipSync } from 'node:zlib';
import { ROOT, one } from './db.mjs'; import { E, login, session, userOf, makeUser, tempPass } from './auth.mjs'; import { run } from './db.mjs';
import { API, register, registerPreview, sweep, csv, xlsxExport, wordExport, variantWordExport, vnDate, canFile, pub } from './api.mjs'; import { upload, send, file } from './files.mjs';
/* --- Trạng thái hoạt động (phần 1): ghi "đã đăng nhập" khác với "đã vào nhưng chưa có nhịp tim nào" (xem server/activity.mjs) --- */
import { recordLogin } from './activity.mjs';
import { publicGoldenBoard } from './golden.mjs';
import { publicSchoolBoard, publicSchoolDetail } from './schools.mjs';
import { startScheduleSweep } from './schedule.mjs';
import { parentVerify, parentOverview, parentSendMessage, parentAckMonth } from './parent-portal.mjs';
import { handleShortLinkRequest } from './short-links.mjs';
import { streamCodeLabZip } from './code-lab.mjs';
import { handleSseRequest, emitForApiAction } from './sse.mjs';
/* serverTarget() định nghĩa cục bộ phía dưới (bản đợt 1 mục 4 + gộp Xếp hạng);
 * nhóm này KHÔNG import serverTarget từ routes.js nữa. */
/* --- Ảnh đại diện: cache riêng theo trạng thái duyệt (xem server/avatar.mjs) --- */
import { avatarCache, avatarDescriptor } from './avatar.mjs';
const PORT = Number(process.env.PORT) || 3000, PUB = join(ROOT, 'public'), PROXY = process.env.TRUST_PROXY === '1';
if (!one("SELECT 1 FROM users WHERE role='admin'")) {
  const username = (process.env.ADMIN_USERNAME || 'admin').toLowerCase(), pass = process.env.ADMIN_PASSWORD || tempPass(); makeUser({ username, name: 'Quản trị viên', role: 'admin', pass, must: 1 });
  console.log(`\n==============================================\n  TÀI KHOẢN QUẢN TRỊ ĐẦU TIÊN (chỉ hiện một lần)\n  Tên đăng nhập: ${username}\n  Mật khẩu tạm : ${process.env.ADMIN_PASSWORD ? '(lấy từ ADMIN_PASSWORD)' : pass}\n==============================================`);
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.csv': 'text/csv; charset=utf-8', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
/* CSP chính: img-src thêm blob: CHỈ để xem trước ảnh đại diện khi cắt ở trình
 * duyệt (phần 2); không nới quyền nào khác. */
const CSP = "default-src 'self'; img-src 'self' data: blob: https://i.ytimg.com; style-src 'self' 'unsafe-inline'; frame-src 'self' https://www.youtube-nocookie.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";
/* LƯU Ý: CSP_CODE/CSP_PREVIEW dùng ở statics() dưới đây do mục 11 định nghĩa
 * (sửa /code/ 500) — nhóm này KHÔNG định nghĩa lại để khỏi chồng chéo. */
/** CSP riêng cho Phòng code (/code/): chỉ nới quyền WebAssembly để chạy Pyodide/SQLite,
 * không thêm unsafe-eval cho toàn trang. Trang chính vẫn dùng CSP ở trên. */
const CSP_CODE = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; worker-src 'self'; child-src 'self'; frame-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
/** CSP riêng cho khung xem trước HTML/CSS/JS (/code/preview.html): tài liệu này
 * CHẠY mã người dùng nên cần script/style nội tuyến, nhưng iframe có
 * sandbox="allow-scripts" (không allow-same-origin) và connect-src 'none'
 * nên mã trong khung vẫn không đọc được cookie/DOM/API hay gọi mạng. */
const CSP_PREVIEW = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src data:; media-src 'none'; font-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";
const cache = new Map();
/* --- Đợt 1 mục 4: đường không có # (vd /dang-nhap, /lop-hoc/abc) chuyển 302
 * về địa chỉ hash chuẩn; địa chỉ lạ KHÔNG chuyển — statics trả 404 thật.
 * Đầu mục = các route hash của app (bảng R trong public/js/app.js); thêm
 * route mới ở R thì thêm đầu mục vào đây. NEED_ID: đầu mục chỉ hợp lệ khi
 * có đủ tham số (vd /de phải có id: /de/moi hoặc /de/<id>). --- */
const HASH_TOP = new Set('hom-nay lop-hoc thu-vien de nhap-word ky-thi thi vao-thi luyen lam-bai xem-truoc ket-qua chuoi luyen-de bo-de ngan-hang tai-lieu so-cau-sai bang-vang dau-truong tu-luan cho-cham mon-hoc thung-rac gop-y nguoi-dung xem-thu-chuoi duyet-de anh-cho-duyet lich-thi tieu-chi cham danh-gia ho-so nop-lai nop-lai-xem du-an hoi-dap dang-nhap dang-ky'.split(' '));
const HASH_NEED = { de: 2, luyen: 2, 'lam-bai': 2, 'xem-truoc': 2, 'bo-de': 2, 'ngan-hang': 2, 'nop-lai': 2, 'nop-lai-xem': 2, 'hoi-dap': 2, cham: 3 };
/* --- Gộp Xếp hạng vào Bảng vàng (ĐỢT 1 lỗi 2, 28/12): /xep-hang không
 * còn là route (đã gỡ khỏi HASH_TOP) mà là alias sang tab Chăm học của
 * #/bang-vang. File này = bản mục 4 + delta 2 dòng này (xem MANIFEST mục 2
 * — bước gộp lấy bản này, KHÔNG lấy bản mục 4 đè lên). --- */
const HASH_ALIAS = { 'tong-quan': '#/', 'trang-chu': '#/', 'home': '#/', 'de-hom-nay': '#/hom-nay', 'xep-hang': '#/bang-vang?tab=cham-hoc' };
function serverTarget(pathname) {
  const p = '/' + String(pathname || '').replace(/^\/+/, '');
  if (p === '/' || p === '/code' || p === '/code/') return null;
  const segs = p.slice(1).split('/');
  if (segs.length === 1 && Object.hasOwn(HASH_ALIAS, segs[0])) return HASH_ALIAS[segs[0]];
  if (!HASH_TOP.has(segs[0])) return null;
  if ((HASH_NEED[segs[0]] || 1) > segs.length) return null;
  return '#' + p;
}
function statics(req, res, path) {
  let p = normalize(path === '/' ? '/index.html' : path === '/code' || path === '/code/' ? '/code/index.html' : path), f = join(PUB, p); if (!f.startsWith(PUB) || !existsSync(f) || !extname(f)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Không tìm thấy trang.'); return; }
  const pPosix = p.replace(/\\/g, '/');
  let c = cache.get(f); if (!c || process.env.DEV) { const b = readFileSync(f); cache.set(f, c = { b, z: /\.(js|css|html|svg)$/.test(f) ? gzipSync(b) : null }); }
  const gz = c.z && /gzip/.test(req.headers['accept-encoding'] || ''); res.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream', 'Cache-Control': pPosix.startsWith('/vendor') ? 'public, max-age=604800' : 'no-cache', 'Content-Security-Policy': pPosix === '/code/preview.html' ? CSP_PREVIEW : pPosix.startsWith('/code/') ? CSP_CODE : CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', ...(gz ? { 'Content-Encoding': 'gzip' } : {}) }).end(req.method === 'HEAD' ? undefined : gz ? c.z : c.b);
}
const body = req => new Promise((ok, no) => { let n = 0; const a = []; req.on('data', c => { if ((n += c.length) > 12e6) { no(new E('Dữ liệu gửi lên quá lớn.', 413)); req.destroy(); } else a.push(c); }).on('end', () => { try { const x = JSON.parse(Buffer.concat(a).toString() || '{}'); ok(x && typeof x === 'object' ? x : {}); } catch { no(new E('Dữ liệu không hợp lệ.')); } }).on('error', no); });
const server = createServer(async (req, res) => {
  const json = (s, d, h = {}) => { if (!res.headersSent) res.writeHead(s, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...h }).end(JSON.stringify(d ?? {})); };
  try {
    const url = new URL(req.url, 'http://x'), path = decodeURIComponent(url.pathname), https = PROXY && req.headers['x-forwarded-proto'] === 'https', ip = (PROXY && String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim()) || req.socket.remoteAddress;
    if (!/^\/(api|file|csv|xlsx|word|zip)\//.test(path)) {
      if (!['GET', 'HEAD'].includes(req.method)) return json(405, {});
      if (path.startsWith('/b/')) {
        const u = userOf(/(?:^|;\s*)edumax=([^;]+)/.exec(req.headers.cookie || '')?.[1]);
        const r = handleShortLinkRequest(path.slice(3), u, ip, req.headers.host || '');
        res.writeHead(r.status, r.headers).end(req.method === 'HEAD' ? undefined : (r.html || ''));
        return;
      }
      if (path.startsWith('/ph/')) {
        const b = readFileSync(join(PUB, 'ph.html'));
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store, private',
          'X-Robots-Tag': 'noindex, nofollow',
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
        }).end(req.method === 'HEAD' ? undefined : b);
        return;
      }
      if (path === '/mau-de.docx' || path === '/mau-de-tu-luan.docx') { res.writeHead(302, { Location: '/mau-de-edumax.docx' }).end(); return; }
      const tgt = serverTarget(path);
      if (tgt) { res.writeHead(302, { Location: '/' + tgt + (url.search ? (tgt.includes('?') ? '&' : '?') + url.search.slice(1) : '') }).end(); return; }
      return statics(req, res, path);
    }
    if (path.startsWith('/api/ph/') && req.method === 'POST') {
      const phEp = path.slice(8), phBody = await body(req);
      const phHdrs = { 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' };
      if (phEp === 'verify') return json(200, parentVerify(phBody, req.headers['user-agent'] || ''), phHdrs);
      if (phEp === 'overview') return json(200, parentOverview(phBody), phHdrs);
      if (phEp === 'message') return json(200, parentSendMessage(phBody), phHdrs);
      if (phEp === 'ack') return json(200, parentAckMonth(phBody), phHdrs);
      return json(404, { error: 'Không có chức năng này.' }, phHdrs);
    }
    const u = userOf(/(?:^|;\s*)edumax=([^;]+)/.exec(req.headers.cookie || '')?.[1]), ck = (v, age) => ({ 'Set-Cookie': `edumax=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${https ? '; Secure' : ''}` });
    const full = u && u.status === 'active' && !u.must_change;
    if (path === '/api/events' && req.method === 'GET') {
      return handleSseRequest(req, res, u, url);
    }
    if (path.startsWith('/zip/code-lab/') && req.method === 'GET') {
      if (!full) return json(401, { error: 'Vui lòng đăng nhập.' });
      const labId = path.slice('/zip/code-lab/'.length);
      const class_ids = (url.searchParams.get('classes') || '').split(',').filter(Boolean);
      const lang = url.searchParams.get('lang') || '';
      const mode = url.searchParams.get('mode') || 'latest';
      const drafts = url.searchParams.get('drafts') === '1';
      streamCodeLabZip(u, labId, { class_ids, lang, mode, drafts }, res);
      return;
    }
    if (path.startsWith('/file/') || path.startsWith('/csv/') || path.startsWith('/xlsx/') || path.startsWith('/word/')) {
      if (req.method !== 'GET' || !full) throw new E('Vui lòng đăng nhập.', 401, 'auth_login_required'); if (path.startsWith('/file/')) { const f = file(path.slice(6)); if (!canFile(u, f)) throw new E('Không tìm thấy tệp.', 404); return send(req, res, f, url.searchParams.has('dl'), f.kind === 'avatar' ? avatarCache(f) : undefined); }
      const [, , k, id] = path.split('/'), cls = url.searchParams.get('class') || undefined;
      /* --- Xuất file (.xlsx): file Excel thật, mở mọi máy đều đúng cột --- */
      if (path.startsWith('/xlsx/')) { const b = xlsxExport(u, k, id, cls); return res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="edumax-${k === 'class' ? 'bang-diem' : 'ky-thi'}-${vnDate()}.xlsx"`, 'Content-Length': b.length, 'Cache-Control': 'no-store' }).end(b); }
      /* --- Xuất Word (công thức phần 2): đề thi ra file .docx, công thức LaTeX đổi sang OMML --- */
      if (path.startsWith('/word/')) { const fn = k === 'exam' ? 'edumax-de' : `edumax-ma-${k}`; const b = k === 'exam' ? wordExport(u, id) : variantWordExport(u, k, id, url.searchParams.get('code') || undefined); return res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Content-Disposition': `attachment; filename="${fn}-${vnDate()}.docx"`, 'Content-Length': b.length, 'Cache-Control': 'no-store' }).end(b); }      /* --- Xuất CSV: giữ lựa chọn phụ, cho chọn dấu tách cột (?sep=, hoặc ;) --- */
      const t = csv(u, k, id, cls, url.searchParams.get('sep') === ',' ? ',' : ';'); return res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="edumax-${k === 'class' ? 'bang-diem' : 'ky-thi'}.csv"`, 'Cache-Control': 'no-store' }).end(t);
    }
    /* Bảng vàng người học — API công khai chỉ-đọc (phần 3): chỉ trả biệt danh,
     * ảnh mẫu, khung và điểm; không id/tên/lớp. Giới hạn 30 lần/phút/IP, cache 60 giây. */
    if (path === '/api/golden-board' && req.method === 'GET') return json(200, publicGoldenBoard(url.searchParams.get('period'), ip));
    /* Bảng vàng — bảng trường/lớp công khai chỉ-đọc (phần 4): chỉ trả tên
     * trường, tỉnh, số học sinh có điểm và điểm; không id/tên/lớp. Chi tiết
     * trường có thêm lớp/top lớp chỉ khi người xem đã đăng nhập và ở trong
     * trường đó (hoặc là quản trị viên). */
    if (path === '/api/golden-schools' && req.method === 'GET') return json(200, publicSchoolBoard(url.searchParams.get('period'), url.searchParams.get('mode'), ip));
    if (path.startsWith('/api/golden-schools/') && req.method === 'GET') return json(200, publicSchoolDetail(decodeURIComponent(path.slice(20)), url.searchParams.get('period'), u, ip));
    if (req.method !== 'POST') return json(405, { error: 'Phương thức không hợp lệ.', code: 'common_bad_method' });
    const o = req.headers.origin; if (req.headers['x-edumax'] !== '1' || (o && new URL(o).host !== req.headers.host)) throw new E('Yêu cầu không hợp lệ.', 403, 'common_bad_request');
    const name = path.slice(5);
    if (name === 'upload') { if (!full) throw new E('Vui lòng đăng nhập.', 401, 'auth_login_required'); return json(200, await upload(req, u, url.searchParams.get('kind'), url.searchParams.get('name'))); }
    const d = await body(req);
    if (name === 'login') { const x = login(d.username, d.pass, ip); recordLogin(x.id); return json(200, { ...pub(x), avatar: avatarDescriptor(x, x), renamedTo: x._renamedTo || null }, ck(session(x), 1209600)); }
    if (name === 'register') { const r = register(d, ip); return json(200, { username: r?.username || null }); }
    if (name === 'registerPreview') { return json(200, registerPreview(d, ip)); }
    if (name === 'logout') { if (u) run('DELETE FROM sessions WHERE token=?', u.token); return json(200, {}, ck('', 0)); }
    const a = Object.hasOwn(API, name) && API[name]; if (!a) throw new E('Không có chức năng này.', 404, 'common_not_found'); if (!u) throw new E('Vui lòng đăng nhập.', 401, 'auth_login_required');
    if (!a.open && !full) throw new E(u.must_change ? 'Vui lòng đổi mật khẩu trước.' : 'Tài khoản đang chờ duyệt.', 403, u.must_change ? 'auth_must_change' : 'auth_pending'); if (!a.roles.includes(u.role[0])) throw new E('Bạn không có quyền làm việc này.', 403, 'auth_forbidden');
    const out = a.fn(u, d);
    emitForApiAction(name, u, d, out);
    json(200, out, { 'Cache-Control': 'no-store, private' });
  } catch (e) { if (e instanceof E) json(e.code, { error: e.message, ...(e.errCode ? { code: e.errCode, vars: e.vars || {} } : {}) }); else { const ref = 'SRV-' + Date.now().toString(36).slice(-4).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase(); console.error(new Date().toISOString(), `[${ref}]`, req.method, req.url?.split('?')[0], e?.stack || e); json(500, { error: `Chưa lưu được, vui lòng thử lại (Mã lỗi: ${ref})`, code: 'server', ref }); } }
});
setInterval(() => { try { sweep(); } catch (e) { console.error(e); } }, 30000).unref();
startScheduleSweep(); // Lịch thi: quét nhắc 3d/1d/1h + kỳ thi vừa mở, mỗi 60 giây
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Cổng ${PORT} đang được dùng. Đặt biến PORT khác rồi chạy lại.` : e); process.exit(1); });
server.listen(PORT, () => console.log(`\nEduMax đang chạy tại http://localhost:${PORT}\nNhấn Ctrl + C để dừng.\n`));

