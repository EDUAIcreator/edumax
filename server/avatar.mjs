// Ảnh đại diện khung tròn (xem đặc tả avatar).
// An toàn: ảnh tải lên dùng loại tệp riêng 'avatar' (không dùng chung 'img'),
// máy chủ quyết định vai trò + trạng thái duyệt, kiểm tra lại chữ ký tệp,
// kích thước đúng 512×512/128×128, tối đa 300 KB mỗi tệp, từ chối tệp còn
// EXIF. Ảnh chờ duyệt chỉ chủ tài khoản, giáo viên của lớp và quản trị viên
// thấy; người khác thấy ảnh cũ đã duyệt hoặc chữ cái đầu.
// Migration: chỉ tạo thêm bảng mới (CREATE TABLE IF NOT EXISTS), không sửa
// bảng/cột cũ. Sao lưu trước khi chạy trên dữ liệu thật: node scripts/backup.mjs
// --force (gồm cả thư mục data/files nơi chứa ảnh đại diện).
import { readFileSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { FILES, one, all, run, now, uid } from './db.mjs';
import { E, log } from './auth.mjs';
import { file as fileRow } from './files.mjs';
import { notify, notifyAdmins } from './notify.mjs';

/* --- Bảng mới (chỉ cộng thêm) --- */
run(`CREATE TABLE IF NOT EXISTS avatar_state(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL DEFAULT 'none', stock TEXT, f512 TEXT, f128 TEXT, status TEXT NOT NULL DEFAULT 'approved', p512 TEXT, p128 TEXT, created INTEGER, updated INTEGER)`);
run(`CREATE TABLE IF NOT EXISTS avatar_changes(user_id TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id,day))`);
run(`CREATE TABLE IF NOT EXISTS avatar_reports(id TEXT PRIMARY KEY, target_id TEXT NOT NULL, by_id TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created INTEGER NOT NULL)`);
run(`CREATE TABLE IF NOT EXISTS avatar_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
run(`CREATE TABLE IF NOT EXISTS avatar_locks(class_id TEXT NOT NULL, user_id TEXT NOT NULL, by_id TEXT NOT NULL, created INTEGER NOT NULL, until_at INTEGER, PRIMARY KEY(class_id,user_id))`);
try { run('ALTER TABLE avatar_locks ADD COLUMN until_at INTEGER'); } catch { }

/** Phần 1.2: Bỏ cơ chế "Ảnh chờ duyệt" — áp dụng ngay các ảnh còn chờ (sau khi quản trị đồng ý). */
export function autoApprovePendingAvatars() {
  const pend = all("SELECT user_id, f512, f128, p512, p128 FROM avatar_state WHERE p512 IS NOT NULL AND p128 IS NOT NULL");
  if (!pend.length) return 0;
  for (const r of pend) {
    deleteAvatarFiles(r.f512, r.f128);
    run("UPDATE avatar_state SET kind='upload', stock=NULL, f512=?, f128=?, status='approved', p512=NULL, p128=NULL, updated=? WHERE user_id=?",
      r.p512, r.p128, now(), r.user_id);
  }
  return pend.length;
}
try { autoApprovePendingAvatars(); } catch { }

/* --- Hình có sẵn: 12 hình chung (8 hình Bảng vàng + 4 hình mới) + 6 hình giáo viên.
 * Dùng chung bộ 8 hình của Bảng vàng (server/golden.mjs AVATAR_KEYS), không tạo
 * bộ thứ hai cạnh tranh. Bảng vàng công khai vẫn chỉ dùng 8 hình cũ. --- */
export const STOCK_COMMON = ['ca-heo', 'sao-bien', 'rua', 'ca', 'so', 'ngoc-trai', 'thuyen', 'mat-troi', 'sach', 'but', 'ten-lua', 'may-tinh'];
export const STOCK_TEACHER = ['bang', 'thuoc', 'cup', 'den', 'kinh-lup', 'mu-tot-nghiep'];
export const STOCK_KEYS = [...STOCK_COMMON, ...STOCK_TEACHER];
export const STOCK_LABEL = { 'ca-heo': 'Cá heo', 'sao-bien': 'Sao biển', 'rua': 'Rùa biển', 'ca': 'Cá', 'so': 'Sò', 'ngoc-trai': 'Ngọc trai', 'thuyen': 'Thuyền giấy', 'mat-troi': 'Mặt trời', 'sach': 'Sách', 'but': 'Bút', 'ten-lua': 'Tên lửa', 'may-tinh': 'Máy tính', 'bang': 'Bảng', 'thuoc': 'Thước', 'cup': 'Cúp', 'den': 'Đèn học', 'kinh-lup': 'Kính lúp', 'mu-tot-nghiep': 'Mũ tốt nghiệp' };
export const STOCK_BG = { 'ca-heo': '#0154AB', 'sao-bien': '#E4572E', 'rua': '#2E7D5B', 'ca': '#0E7490', 'so': '#9333EA', 'ngoc-trai': '#DB2777', 'thuyen': '#CA8A04', 'mat-troi': '#EA580C', 'sach': '#1D4E89', 'but': '#7C3AED', 'ten-lua': '#DC2626', 'may-tinh': '#0891B2', 'bang': '#14532D', 'thuoc': '#92400E', 'cup': '#A16207', 'den': '#BE185D', 'kinh-lup': '#1E40AF', 'mu-tot-nghiep': '#4C1D95' };

/* --- Chữ cái đầu khi chưa có ảnh: chữ cái đầu của TÊN (từ cuối), màu cố định
 * theo tài khoản, chữ trắng đủ tương phản. --- */
const PALETTE = ['#0154AB', '#2E7D5B', '#B45309', '#9333EA', '#0E7490', '#DB2777', '#DC2626', '#1D4E89'];
export const initialOf = name => { const w = String(name || '').trim().split(/\s+/).filter(Boolean); return ([...(w[w.length - 1] || '?')][0] || '?').toUpperCase(); };
const hashStr = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
export const initialColor = userId => PALETTE[hashStr(userId) % PALETTE.length];

const VN = 7 * 36e5;
export const vnDay = (ts = now()) => new Date(ts + VN).toISOString().slice(0, 10);
export const AVATAR_MAX = 5 * 1024 * 1024; // tối đa 5 MB (JPG/PNG/WebP, cấm SVG, xóa EXIF)
const MAX_PER_DAY = 5; // mỗi tài khoản đổi tối đa 5 lần/ngày

/* --- Kiểm tra ảnh thuần JS: chữ ký tệp thật, kích thước, EXIF --- */
function pngDims(b) { if (b.length < 24 || b.readUInt32BE(0) !== 0x89504E47 || b.readUInt32BE(4) !== 0x0D0A1A0A || b.toString('ascii', 12, 16) !== 'IHDR') return null; return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; }
function jpegDims(b) {
  if (b.length < 2 || b[0] !== 0xFF || b[1] !== 0xD8) return null; let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xFF) { i++; continue; } const m = b[i + 1];
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
    if (i + 4 > b.length) break; const len = b.readUInt16BE(i + 2);
    if (m === 0xC0 || m === 0xC1 || m === 0xC2) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
    i += 2 + len;
  }
  return null;
}
function webpDims(b) {
  if (b.length < 12 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null;
  const tag = b.toString('ascii', 12, 16);
  if (tag === 'VP8X') return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
  if (tag === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3FFF, h: b.readUInt16LE(28) & 0x3FFF };
  if (tag === 'VP8L' && b.length >= 25) return { w: 1 + (b[21] | ((b[22] & 0x3F) << 8)), h: 1 + ((b[22] >> 6) | (b[23] << 2) | ((b[24] & 0x0F) << 10)) };
  return null;
}
function hasExif(b, mime) {
  if (mime === 'image/jpeg') { let i = 2; while (i + 4 < b.length) { if (b[i] !== 0xFF) break; const m = b[i + 1]; if (m === 0xDA || m === 0xD9) break; const len = b.readUInt16BE(i + 2); if (m === 0xE1 && b.toString('ascii', i + 4, i + 10) === 'Exif\0\0') return true; i += 2 + len; } return false; }
  if (mime === 'image/png') { let i = 8; while (i + 12 <= b.length) { const len = b.readUInt32BE(i), type = b.toString('ascii', i + 4, i + 8); if (type === 'eXIf') return true; if (type === 'IEND') break; i += 12 + len; } return false; }
  if (mime === 'image/webp') { let i = 12; while (i + 8 <= b.length) { const type = b.toString('ascii', i, i + 4), len = b.readUInt32LE(i + 4); if (type === 'EXIF') return true; i += 8 + len + (len % 2); } return false; }
  return false;
}
/** Kiểm tra một buffer ảnh: đúng JPG/PNG/WebP thật, đọc được kích thước,
 * không EXIF, tối đa 300 KB. Trả {ok, mime, w, h} hoặc {ok:false, error}. */
export function inspectAvatar(buf) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  let mime = null, dims = null;
  if (buf.length >= 8 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') { mime = 'image/png'; dims = pngDims(buf); }
  else if (buf.length >= 2 && buf[0] === 0xFF && buf[1] === 0xD8) { mime = 'image/jpeg'; dims = jpegDims(buf); }
  else if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') { mime = 'image/webp'; dims = webpDims(buf); }
  if (!mime) return { ok: false, error: 'Tệp không phải ảnh JPG, PNG hoặc WebP.' };
  if (!dims) return { ok: false, error: 'Không đọc được kích thước ảnh.' };
  if (buf.length > AVATAR_MAX) return { ok: false, error: 'Mỗi ảnh tối đa 5 MB.' };
  if (hasExif(buf, mime)) return { ok: false, error: 'Ảnh còn thông tin vị trí chụp (EXIF). Hãy xuất lại ảnh không kèm vị trí rồi tải lên.' };
  return { ok: true, mime, w: dims.w, h: dims.h };
}
/** Kiểm tra cặp ảnh 512 + 96 (hoặc 128 cũ), thứ tự không quan trọng. */
export function validateAvatarPair(b1, b2) {
  const a = inspectAvatar(b1), b = inspectAvatar(b2);
  if (!a.ok) return a; if (!b.ok) return b;
  const isSmall = x => (x.w === 96 && x.h === 96) || (x.w === 128 && x.h === 128);
  const ok512 = (a.w === 512 && a.h === 512 && isSmall(b)), okSwap = (b.w === 512 && b.h === 512 && isSmall(a));
  if (!ok512 && !okSwap) return { ok: false, error: 'Ảnh phải đúng 512×512 px và 96×96 px (hoặc 128×128 px).' };
  return { ok: true, swap: okSwap };
}

/* --- Quan hệ lớp/vai trò (máy chủ quyết định, không tin trình duyệt) --- */
const userRow = id => one('SELECT * FROM users WHERE id=?', id);
const stateOf = userId => one('SELECT * FROM avatar_state WHERE user_id=?', userId);
const ensureState = userId => { run(`INSERT OR IGNORE INTO avatar_state(user_id,created,updated) VALUES(?,?,?)`, userId, now(), now()); return stateOf(userId); };
const teacherOf = (teacherId, studentId) => !!one(`SELECT 1 FROM members mb JOIN classes c ON c.id=mb.class_id WHERE c.teacher_id=? AND mb.user_id=? AND mb.status='active'`, teacherId, studentId);
/** Giáo viên dạy lớp mà học sinh đang ở (kể cả em đang chờ duyệt vào lớp). */
const teacherOfAny = (teacherId, studentId) => !!one(`SELECT 1 FROM members mb JOIN classes c ON c.id=mb.class_id WHERE c.teacher_id=? AND mb.user_id=?`, teacherId, studentId);
const sameClass = (aId, bId) => !!one(`SELECT 1 FROM members m1 JOIN members m2 ON m1.class_id=m2.class_id WHERE m1.user_id=? AND m2.user_id=? AND m1.status='active' AND m2.status='active'`, aId, bId);
/** Học sinh/người dùng có đang bị tạm khóa quyền đổi ảnh không (tự mở lại khi hết hạn 7 ngày). */
export const isLocked = userId => !!one(`SELECT 1 FROM avatar_locks l WHERE l.user_id=? AND (l.until_at IS NULL OR l.until_at > ?) LIMIT 1`, userId, now());

/* --- Cài đặt ảnh: mặc định hiện ngay cho mọi vai trò (đã bỏ chờ duyệt) --- */
export function getSettings() {
  const s = { student: 'open', teacher: 'open' };
  for (const r of all(`SELECT key,value FROM avatar_settings`)) {
    if (r.key === 'student_policy' && r.value === 'stock') s.student = 'stock';
    if (r.key === 'teacher_policy' && r.value === 'stock') s.teacher = 'stock';
  }
  return s;
}
export function setSettings(patch) {
  const s = getSettings();
  if (patch.student !== undefined) { if (!['review', 'open', 'stock'].includes(patch.student)) throw new E('Cài đặt ảnh học sinh không hợp lệ.'); s.student = patch.student; }
  if (patch.teacher !== undefined) { if (!['open', 'review', 'stock'].includes(patch.teacher)) throw new E('Cài đặt ảnh giáo viên không hợp lệ.'); s.teacher = patch.teacher; }
  run(`INSERT INTO avatar_settings(key,value) VALUES('student_policy',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, s.student);
  run(`INSERT INTO avatar_settings(key,value) VALUES('teacher_policy',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, s.teacher);
  return s;
}

/* --- Mô tả avatar mà người xem được phép thấy (không bao giờ lộ file id
 * của ảnh chờ duyệt cho người không có quyền). --- */
function canSeeApproved(viewer, t) {
  if (!viewer) return false;
  if (viewer.role === 'teacher') {
    if (t.role === 'student') return teacherOf(viewer.id, t.id);
    return true; // giáo viên thấy ảnh đã duyệt của giáo viên khác
  }
  if (viewer.role === 'student') {
    if (t.role === 'teacher') return teacherOfAny(t.id, viewer.id); // kể cả em chờ duyệt vào lớp
    if (t.role === 'student') return sameClass(viewer.id, t.id);
    return false;
  }
  return false;
}
export function avatarDescriptor(viewer, target) {
  const t = typeof target === 'string' ? userRow(target) : target;
  if (!t) return null;
  const st = stateOf(t.id);
  const base = { initial: initialOf(t.name), color: initialColor(t.id), role: t.role };
  const me = !!viewer && viewer.id === t.id, admin = viewer?.role === 'admin';
  if (st?.p128) { // ảnh đang chờ duyệt: chỉ em đó, giáo viên của lớp, quản trị viên thấy
    const canSeePending = me || admin || (t.role === 'student' && viewer?.role === 'teacher' && teacherOf(viewer.id, t.id));
    if (canSeePending) return { ...base, kind: 'upload', file: st.p128, status: 'pending' };
  }
  if (st?.kind === 'upload' && st.f128) {
    if (me || admin || canSeeApproved(viewer, t)) return { ...base, kind: 'upload', file: st.f128, status: 'approved' };
  }
  if (st?.kind === 'stock' && st.stock) return { ...base, kind: 'stock', stock: st.stock };
  return { ...base, kind: 'initial' };
}
/** Người xem hiện tại có được mở tệp avatar này không (dùng trong canFile). */
export function canAvatar(u, f) {
  if (!u || !f || f.kind !== 'avatar') return false;
  if (f.owner === u.id || u.role === 'admin') return true;
  const st = one('SELECT * FROM avatar_state WHERE user_id=?', f.owner);
  if (!st) return false;
  const target = userRow(f.owner); if (!target) return false;
  if (f.id === st.p512 || f.id === st.p128) // ảnh chờ duyệt
    return target.role === 'student' && u.role === 'teacher' && teacherOf(u.id, target.id);
  if (f.id === st.f512 || f.id === st.f128) return canSeeApproved(u, target);
  return false;
}
/** Cache-Control cho tệp avatar: chưa duyệt không lưu đệm; đã duyệt kiểm tra
 * quyền mỗi lần mở. */
export function avatarCache(f) {
  const st = one('SELECT * FROM avatar_state WHERE user_id=?', f.owner);
  if (st && (f.id === st.p512 || f.id === st.p128)) return 'no-store';
  return 'private, no-cache';
}

/* --- Đổi ảnh: giới hạn 5 lần/ngày, xóa tệp cũ khỏi đĩa --- */
function checkLimit(userId) {
  const n = one('SELECT n FROM avatar_changes WHERE user_id=? AND day=?', userId, vnDay())?.n || 0;
  if (n >= MAX_PER_DAY) throw new E('Mỗi tài khoản chỉ đổi ảnh đại diện tối đa 5 lần mỗi ngày. Hãy thử lại vào ngày mai.');
}
function bumpLimit(userId) { run(`INSERT INTO avatar_changes(user_id,day,n) VALUES(?,?,1) ON CONFLICT(user_id,day) DO UPDATE SET n=n+1`, userId, vnDay()); }
export function deleteAvatarFiles(...ids) {
  for (const id of ids) {
    if (!id) continue;
    try { const p = join(FILES, id); if (existsSync(p)) unlinkSync(p); } catch { }
    run(`UPDATE files SET deleted=1 WHERE id=?`, id);
  }
}
/** Chọn hình có sẵn: dùng ngay, không cần duyệt. Học sinh không chọn được
 * 6 hình dành cho giáo viên. */
export function setStock(user, key) {
  if (!STOCK_KEYS.includes(key)) throw new E('Hình có sẵn không hợp lệ.');
  const isTeacher = user.role !== 'student';
  if (!isTeacher && STOCK_TEACHER.includes(key)) throw new E('Hình này chỉ dành cho giáo viên.');
  if (isLocked(user.id)) throw new E('Thầy cô đã tạm khóa quyền đổi ảnh của bạn.');
  checkLimit(user.id);
  const cur = ensureState(user.id);
  deleteAvatarFiles(cur.f512, cur.f128, cur.p512, cur.p128); // bỏ ảnh tải lên cũ (kể cả đang chờ)
  run(`UPDATE avatar_state SET kind='stock', stock=?, f512=NULL, f128=NULL, status='approved', p512=NULL, p128=NULL, updated=? WHERE user_id=?`, key, now(), user.id);
  bumpLimit(user.id);
  return avatarDescriptor(user, user);
}
/** Nhận cặp ảnh đã tải lên (đã cắt 512×512 + 128×128 ở trình duyệt): kiểm tra
 * lại chủ sở hữu, chữ ký tệp, kích thước, EXIF. Học sinh: chờ duyệt (mặc
 * định) thì ảnh cũ đã duyệt vẫn hiện cho người khác tới khi được duyệt. */
export function setUpload(user, f512id, f128id) {
  const s = getSettings(), isTeacher = user.role !== 'student', pol = isTeacher ? s.teacher : s.student;
  if (pol === 'stock') throw new E('Tài khoản của bạn chỉ được dùng hình có sẵn.');
  if (isLocked(user.id)) throw new E('Thầy cô đã tạm khóa quyền đổi ảnh của bạn.');
  checkLimit(user.id);
  const f1 = fileRow(f512id), f2 = fileRow(f128id);
  if (!f1 || !f2 || f1.kind !== 'avatar' || f2.kind !== 'avatar' || f1.owner !== user.id || f2.owner !== user.id)
    throw new E('Không tìm thấy ảnh đã tải lên. Hãy tải lại ảnh.');
  let b1, b2;
  try { b1 = readFileSync(join(FILES, f1.id)); b2 = readFileSync(join(FILES, f2.id)); } catch { throw new E('Không đọc được ảnh đã tải lên. Hãy tải lại ảnh.'); }
  const v = validateAvatarPair(b1, b2);
  if (!v.ok) { deleteAvatarFiles(f1.id, f2.id); throw new E(v.error); }
  const bigId = v.swap ? f2.id : f1.id, smallId = v.swap ? f1.id : f2.id;
  const cur = ensureState(user.id);
  // Phần 1.2: Ảnh đại diện mới hiện ngay lập tức, không chờ duyệt!
  deleteAvatarFiles(cur.f512, cur.f128, cur.p512, cur.p128);
  run(`UPDATE avatar_state SET kind='upload', stock=NULL, f512=?, f128=?, status='approved', p512=NULL, p128=NULL, updated=? WHERE user_id=?`, bigId, smallId, now(), user.id);
  bumpLimit(user.id);
  return avatarDescriptor(user, user);
}
/** Xóa ảnh: xóa cả tệp trên đĩa, không chỉ xóa liên kết. */
export function deleteAvatar(user) {
  const cur = stateOf(user.id); if (!cur || cur.kind === 'none') return { ok: true };
  checkLimit(user.id);
  deleteAvatarFiles(cur.f512, cur.f128, cur.p512, cur.p128);
  run(`UPDATE avatar_state SET kind='none', stock=NULL, f512=NULL, f128=NULL, status='approved', p512=NULL, p128=NULL, updated=? WHERE user_id=?`, now(), user.id);
  bumpLimit(user.id);
  return { ok: true };
}
/** Thông tin avatar của chính mình cho trang Tài khoản. */
export function avatarMe(user) {
  const st = ensureState(user.id), s = getSettings();
  return { ...avatarDescriptor(user, user), policy: user.role === 'student' ? s.student : s.teacher, locked: isLocked(user.id), pending: !!(st.p512 || st.p128), stock: st.stock || null };
}
/** Đổi vai trò: học sinh → giáo viên thì ảnh đang chờ vẫn phải duyệt (giữ
 * nguyên trạng thái chờ); giáo viên → học sinh thì ảnh đã duyệt chuyển về
 * chờ duyệt. Gọi từ action đổi vai trò của quản trị viên (phần 4+5). */
export function onRoleChange(userId, newRole) {
  const st = stateOf(userId); if (!st) return;
  if (newRole === 'student' && st.kind === 'upload' && st.status === 'approved' && st.f512)
    run(`UPDATE avatar_state SET p512=f512, p128=f128, f512=NULL, f128=NULL, status='pending', updated=? WHERE user_id=?`, now(), userId);
}

/* --- Phần 4+5: duyệt ảnh, báo cáo, gỡ ảnh, khóa đổi ảnh --- */
/** Lý do từ chối có sẵn (hiện ở hộp thoại duyệt); giáo viên vẫn được gõ lý do riêng. */
export const REJECT_REASONS = ['Ảnh không phù hợp với trường học', 'Ảnh có người khác trong ảnh', 'Ảnh mờ hoặc không rõ mặt', 'Ảnh có thông tin liên hệ (địa chỉ, số điện thoại)', 'Lý do khác'];
const classesOfStudent = id => all(`SELECT c.name FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' ORDER BY c.name`, id).map(r => r.name);
/** Ai được duyệt ảnh của ai: quản trị viên duyệt mọi người; giáo viên chỉ
 * duyệt học sinh trong lớp mình dạy. Ảnh chờ duyệt của giáo viên (khi cài
 * đặt yêu cầu duyệt) chỉ quản trị viên duyệt. */
export function canApprove(viewer, target) {
  if (!viewer || !target) return false;
  if (viewer.role === 'admin') return true;
  return viewer.role === 'teacher' && target.role === 'student' && teacherOf(viewer.id, target.id);
}
/** Danh sách ảnh đang chờ duyệt mà người xem được duyệt. Học sinh học nhiều
 * lớp thì một giáo viên duyệt là đủ (duyệt xong là dùng ngay cho mọi lớp). */
export function pendingFor(viewer) {
  const rows = all(`SELECT u.id,u.name,u.username,u.role FROM avatar_state s JOIN users u ON u.id=s.user_id WHERE s.p512 IS NOT NULL ORDER BY u.name`);
  return rows.filter(t => canApprove(viewer, t)).map(t => ({ user_id: t.id, name: t.name, username: t.username, role: t.role, classes: classesOfStudent(t.id), avatar: avatarDescriptor(viewer, t) }));
}
/** Duyệt ảnh chờ duyệt: ảnh mới thành ảnh chính thức, ảnh cũ đã duyệt (nếu có) bị xóa khỏi đĩa. */
export function approveAvatar(viewer, targetId) {
  const t = userRow(targetId); if (!t) throw new E('Không tìm thấy tài khoản.');
  if (!canApprove(viewer, t)) throw new E('Bạn không có quyền duyệt ảnh này.');
  const st = stateOf(t.id);
  if (!st?.p512) throw new E('Tài khoản này không có ảnh chờ duyệt.');
  const old512 = st.f512, old128 = st.f128;
  run(`UPDATE avatar_state SET kind='upload', stock=NULL, f512=?, f128=?, status='approved', p512=NULL, p128=NULL, updated=? WHERE user_id=?`, st.p512, st.p128, now(), t.id);
  deleteAvatarFiles(old512, old128); // ảnh cũ đã duyệt không còn dùng
  notify(t.id, 'pending', 'Ảnh đại diện đã được duyệt', 'Ảnh đại diện của bạn đã được duyệt và hiện với cả lớp.', 'avap:' + t.id);
  log(viewer, 'duyệt ảnh đại diện', t.id);
  return avatarDescriptor(viewer, t);
}
/** Từ chối ảnh chờ duyệt: ảnh cũ đã duyệt (nếu có) vẫn giữ nguyên. */
export function rejectAvatar(viewer, targetId, reason) {
  const t = userRow(targetId); if (!t) throw new E('Không tìm thấy tài khoản.');
  if (!canApprove(viewer, t)) throw new E('Bạn không có quyền từ chối ảnh này.');
  const why = String(reason || '').trim().slice(0, 200);
  if (!why) throw new E('Hãy chọn hoặc ghi lý do từ chối.');
  const st = stateOf(t.id);
  if (!st?.p512) throw new E('Tài khoản này không có ảnh chờ duyệt.');
  deleteAvatarFiles(st.p512, st.p128);
  run(`UPDATE avatar_state SET p512=NULL, p128=NULL, updated=? WHERE user_id=?`, now(), t.id);
  notify(t.id, 'pending', 'Ảnh đại diện chưa được duyệt', `Ảnh đại diện của bạn chưa được duyệt. Lý do: ${why}`, 'avrej:' + t.id);
  log(viewer, 'từ chối ảnh đại diện', t.id);
  return { ok: true };
}
/** Gỡ ảnh (đã duyệt hoặc đang chờ) của người khác: quản trị viên gỡ được ảnh
 * giáo viên không phù hợp; giáo viên chỉ gỡ được ảnh học sinh lớp mình. */
export function removeAvatarBy(viewer, targetId, reason, lockDays = 0) {
  const t = userRow(targetId); if (!t) throw new E('Không tìm thấy tài khoản.');
  const why = String(reason || '').trim().slice(0, 500) || 'Ảnh không phù hợp với môi trường học tập';
  if (viewer.role === 'admin') { /* quản trị viên gỡ được mọi ảnh */ }
  else if (viewer.role === 'teacher' && t.role === 'student' && teacherOf(viewer.id, t.id)) { /* giáo viên lớp */ }
  else throw new E('Bạn không có quyền gỡ ảnh này.');
  const st = stateOf(t.id);
  if (st) deleteAvatarFiles(st.f512, st.f128, st.p512, st.p128);
  run(`UPDATE avatar_state SET kind='none', stock=NULL, f512=NULL, f128=NULL, status='approved', p512=NULL, p128=NULL, updated=? WHERE user_id=?`, now(), t.id);
  const days = Math.max(0, Math.min(30, Number(lockDays) || 0));
  if (days > 0) {
    const until = now() + days * 864e5;
    run(`INSERT INTO avatar_locks(class_id,user_id,by_id,created,until_at) VALUES('*',?,?,?,?) ON CONFLICT(class_id,user_id) DO UPDATE SET by_id=excluded.by_id, created=excluded.created, until_at=excluded.until_at`, t.id, viewer.id, now(), until);
  }
  notify(t.id, 'pending', 'Ảnh đại diện đã bị gỡ', `Ảnh đại diện của bạn đã bị gỡ về mặc định. Lý do: ${why}${days > 0 ? ` (Tạm khóa đổi ảnh ${days} ngày.)` : ''}`, 'avrm:' + t.id);
  log(viewer, days > 0 ? `gỡ ảnh & khóa ${days} ngày` : 'gỡ ảnh đại diện', t.id);
  return { ok: true, locked_days: days };
}
/** Báo cáo ảnh không phù hợp: lưu vào bảng, báo cho quản trị viên. */
export function reportAvatar(viewer, targetId, reason) {
  const t = userRow(targetId); if (!t) throw new E('Không tìm thấy tài khoản.');
  if (t.id === viewer.id) throw new E('Bạn không thể báo cáo ảnh của chính mình.');
  const why = String(reason || '').trim().slice(0, 500);
  if (!why) throw new E('Hãy ghi lý do báo cáo.');
  const id = uid();
  run(`INSERT INTO avatar_reports(id,target_id,by_id,reason,status,created) VALUES(?,?,?,?, 'open',?)`, id, t.id, viewer.id, why, now());
  notifyAdmins('pending', 'Ảnh đại diện bị báo cáo', `${viewer.name} báo cáo ảnh của ${t.name}: ${why}`, 'avrep:' + id);
  return { id };
}
/** Báo cáo đang mở (chỉ quản trị viên). */
export function listAvatarReports(viewer) {
  if (viewer.role !== 'admin') throw new E('Chỉ quản trị viên xem được báo cáo ảnh.');
  return all(`SELECT r.*,t.name target_name,t.username target_username,b.name by_name FROM avatar_reports r JOIN users t ON t.id=r.target_id JOIN users b ON b.id=r.by_id WHERE r.status='open' ORDER BY r.created DESC`);
}
export function resolveAvatarReport(viewer, reportId) {
  if (viewer.role !== 'admin') throw new E('Chỉ quản trị viên xử lý được báo cáo ảnh.');
  const r = one(`SELECT * FROM avatar_reports WHERE id=?`, reportId); if (!r) throw new E('Không tìm thấy báo cáo.');
  run(`UPDATE avatar_reports SET status='done' WHERE id=?`, reportId);
  return { ok: true };
}
/** Khóa / mở khóa quyền đổi ảnh của học sinh trong một lớp (chỉ giáo viên của
 * lớp đó hoặc quản trị viên). */
export function lockAvatar(viewer, classId, userId) {
  const c = one(`SELECT * FROM classes WHERE id=?`, classId); if (!c) throw new E('Không tìm thấy lớp.');
  if (viewer.role !== 'admin' && c.teacher_id !== viewer.id) throw new E('Bạn không phụ trách lớp này.');
  const m = one(`SELECT * FROM members WHERE class_id=? AND user_id=?`, classId, userId); if (!m) throw new E('Học sinh này không ở trong lớp.');
  run(`INSERT OR IGNORE INTO avatar_locks(class_id,user_id,by_id,created) VALUES(?,?,?,?)`, classId, userId, viewer.id, now());
  log(viewer, 'khóa đổi ảnh', userId);
  return { ok: true };
}
export function unlockAvatar(viewer, classId, userId) {
  const c = one(`SELECT * FROM classes WHERE id=?`, classId); if (!c) throw new E('Không tìm thấy lớp.');
  if (viewer.role !== 'admin' && c.teacher_id !== viewer.id) throw new E('Bạn không phụ trách lớp này.');
  run(`DELETE FROM avatar_locks WHERE class_id=? AND user_id=?`, classId, userId);
  log(viewer, 'mở khóa đổi ảnh', userId);
  return { ok: true };
}
