import { scryptSync, randomBytes, timingSafeEqual, createHash, randomInt } from 'node:crypto';
import { one, run, all, uid, now } from './db.mjs';
import { notify } from './notify.mjs';
/* --- Song ngữ (phần a): lỗi mang MÃ (errCode) + biến (vars) để giao diện
 *  tự dịch theo ngôn ngữ hiện tại. msg vẫn là câu tiếng Việt đầy đủ để
 *  tương thích (client tiếng Việt hiện nguyên câu đó; client tiếng Anh dịch
 *  theo mã, thiếu mã thì hiện câu tiếng Việt). Thứ tự tham số cũ giữ nguyên:
 *  new E(msg, httpStatus, errCode, vars). --- */
export class E extends Error { constructor(msg, code = 400, errCode = null, vars = null) { super(msg); this.code = code; this.errCode = errCode; this.vars = vars; } }
const N = 32768;
export function hash(p) { const s = randomBytes(16); return `${s.toString('hex')}:${scryptSync(p.normalize('NFC'), s, 32, { N, r: 8, p: 1, maxmem: 64e6 }).toString('hex')}`; }
export function check(p, h) { const [s, k] = h.split(':'); return timingSafeEqual(scryptSync(String(p).normalize('NFC'), Buffer.from(s, 'hex'), 32, { N, r: 8, p: 1, maxmem: 64e6 }), Buffer.from(k, 'hex')); }
const DUMMY = hash(randomBytes(9).toString('hex'));
export const code = n => { const A = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; let s = ''; while (s.length < n) s += A[randomInt(A.length)]; return s; };
export const tempPass = () => { const A = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = ''; while (s.length < 12) s += A[randomInt(A.length)]; return s; };
const H = t => createHash('sha256').update(t).digest('hex');
const DAY = 864e5;
export function session(user) { const t = randomBytes(32).toString('base64url'); run('DELETE FROM sessions WHERE expires<?', now()); run('INSERT INTO sessions VALUES(?,?,?,?)', H(t), user.id, now(), now() + 14 * DAY); return t; }
export function userOf(t) { if (!t) return null; const s = one('SELECT s.token,s.created login_at,u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?', H(t), now()); return s && s.status !== 'locked' && s.status !== 'deleted' ? s : null; }
const hits = new Map();
export function limit(key, max, ms) { const t = now(), a = (hits.get(key) || []).filter(x => x > t - ms); if (a.length >= max) throw new E('Thao tác quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.', 429, 'auth_too_many'); a.push(t); hits.set(key, a); if (hits.size > 5000) for (const [k, v] of hits) if (v.at(-1) < t - 36e5) hits.delete(k); }
export function login(username, pass, ip) {
  username = String(username || '').trim().toLowerCase(); limit('u' + username, 10, 6e5);
  let u = one('SELECT * FROM users WHERE username=?', username), ok = check(pass || '', u?.pass || DUMMY);
  let usedAlias = null;
  if (!u || !ok) {
    /* --- Bí danh tên cũ (delta 22:11): trong 30 ngày sau đổi tên, nhập tên
       cũ + đúng mật khẩu thì vẫn vào được. Sai mật khẩu thì báo lỗi chung,
       không lộ tên mới (không phân biệt "không có tài khoản" với "sai mật
       khẩu" ở bất kỳ nhánh nào). --- */
    const a = one('SELECT * FROM username_aliases WHERE old_username=? AND expires_at>?', username, now());
    if (a) {
      const u2 = one('SELECT * FROM users WHERE id=?', a.user_id);
      if (u2 && check(pass || '', u2.pass)) { u = u2; ok = true; usedAlias = a; }
    }
  }
  /* --- Chặn dò mật khẩu (phần 3): giới hạn theo từng tài khoản (10 lần/10
     phút), và theo IP chỉ tính lần SAI — đăng nhập đúng của cả trường dùng
     chung Wi-Fi không bao giờ bị khóa theo IP. --- */
  if (!u || !ok) { limit('ip' + ip, 1000, 6e5); throw new E('Sai tên đăng nhập hoặc mật khẩu.', 401, 'auth_invalid'); }
  /* --- Xóa người dùng (tính năng 5): tài khoản trong Thùng rác không đăng
   *  nhập được — báo lỗi chung như sai mật khẩu, không lộ đã bị xóa. --- */
  if (u.status === 'deleted') throw new E('Sai tên đăng nhập hoặc mật khẩu.', 401, 'auth_invalid');
  if (u.status === 'locked') throw new E('Tài khoản đang bị khóa. Hãy liên hệ quản trị viên.', 403, 'auth_locked');
  hits.delete('u' + username);
  if (usedAlias) {
    u._renamedTo = u.username; // tên hiện tại (mới nhất) — tên lưu trong bí danh có thể đã cũ nếu đổi lần nữa
    notify(u.id, 'account', 'Tên đăng nhập của bạn đã đổi', `Tên đăng nhập mới của bạn là ${u.username}. Từ nay hãy dùng tên mới để đăng nhập. Mật khẩu không đổi.`, 'rename-alias:' + usedAlias.old_username);
  }
  return u;
}
export const nameOk = s => /^[a-z0-9._-]{3,40}$/.test(s);
/* --- Đăng ký trùng (đợt 1, lỗi 6, 28/12): họ tên hợp lệ = ít nhất 2 từ,
 *  không chứa chữ số. Dùng cho tự đăng ký (client báo ngay + máy chủ chặn).
 *  Trả chuỗi lỗi tiếng Việt hoặc '' khi hợp lệ. --- */
export const validFullName = name => {
  const words = String(name || '').normalize('NFC').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return 'Họ tên cần ít nhất 2 từ (ví dụ: Nguyễn Văn An).';
  if (/\d/.test(String(name))) return 'Họ tên không được chứa chữ số.';
  return '';
};
/** Gộp khoảng trắng thừa trong họ tên để lưu + so trùng ('  Nguyễn   Văn An ' → 'Nguyễn Văn An'). */
export const foldName = name => String(name || '').normalize('NFC').trim().replace(/\s+/g, ' ');
export function makeUser({ username, name, role, status = 'active', pass, must = 0, dob = null }) {
  username = String(username || '').trim().toLowerCase(); name = String(name || '').normalize('NFC').trim().slice(0, 80);
  if (!nameOk(username)) throw new E('Tên đăng nhập gồm 3–40 ký tự: chữ không dấu, số, dấu chấm, gạch ngang, gạch dưới.');
  if (!name) throw new E('Vui lòng nhập họ tên.', 400, 'auth_name_required');
  /* --- Ngày sinh trong danh sách lớp (phần 1): lưu dạng YYYY-MM-DD; ngày
     sai như 31/02 thì từ chối, không tự đoán. --- */
  if (dob !== null && dob !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new E('Ngày sinh không hợp lệ.');
    const [y, m, d] = dob.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) throw new E('Ngày sinh không tồn tại (ví dụ 31/02).');
  }
  if (one('SELECT 1 FROM users WHERE username=?', username)) throw new E(`Tên đăng nhập "${username}" đã có người dùng.`, 400, 'auth_username_taken', { username });
  /* --- Bí danh tên cũ (delta 22:11): tên cũ còn hạn 30 ngày thì không cấp
     cho người khác. --- */
  if (one('SELECT 1 FROM username_aliases WHERE old_username=? AND expires_at>?', username, now())) throw new E(`Tên đăng nhập "${username}" đang được giữ cho học sinh vừa đổi tên (30 ngày).`, 400, 'auth_username_held', { username });
  const id = uid(); run('INSERT INTO users(id,username,name,role,status,pass,must_change,dob,created) VALUES(?,?,?,?,?,?,?,?,?)', id, username, name, role, status, hash(pass), must, dob || null, now()); return id;
}
export const log = (u, action, target) => run('INSERT INTO audit(user_id,action,target,at) VALUES(?,?,?,?)', u.id, action, target, now());
