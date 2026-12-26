import { scryptSync, randomBytes, timingSafeEqual, createHash, randomInt } from 'node:crypto';
import { one, run, all, uid, now } from './db.mjs';
export class E extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }
const N = 32768;
export function hash(p) { const s = randomBytes(16); return `${s.toString('hex')}:${scryptSync(p.normalize('NFC'), s, 32, { N, r: 8, p: 1, maxmem: 64e6 }).toString('hex')}`; }
export function check(p, h) { const [s, k] = h.split(':'); return timingSafeEqual(scryptSync(String(p).normalize('NFC'), Buffer.from(s, 'hex'), 32, { N, r: 8, p: 1, maxmem: 64e6 }), Buffer.from(k, 'hex')); }
const DUMMY = hash(randomBytes(9).toString('hex'));
export const code = n => { const A = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; let s = ''; while (s.length < n) s += A[randomInt(A.length)]; return s; };
export const tempPass = () => { const A = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = ''; while (s.length < 12) s += A[randomInt(A.length)]; return s; };
const H = t => createHash('sha256').update(t).digest('hex');
const DAY = 864e5;
export function session(user) { const t = randomBytes(32).toString('base64url'); run('DELETE FROM sessions WHERE expires<?', now()); run('INSERT INTO sessions VALUES(?,?,?,?)', H(t), user.id, now(), now() + 14 * DAY); return t; }
export function userOf(t) { if (!t) return null; const s = one('SELECT s.token,s.created login_at,u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?', H(t), now()); return s && s.status !== 'locked' ? s : null; }
const hits = new Map();
export function limit(key, max, ms) { const t = now(), a = (hits.get(key) || []).filter(x => x > t - ms); if (a.length >= max) throw new E('Thao tác quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.', 429); a.push(t); hits.set(key, a); if (hits.size > 5000) for (const [k, v] of hits) if (v.at(-1) < t - 36e5) hits.delete(k); }
export function login(username, pass, ip) {
  username = String(username || '').trim().toLowerCase(); limit('u' + username, 10, 6e5);
  const u = one('SELECT * FROM users WHERE username=?', username), ok = check(pass || '', u?.pass || DUMMY);
  /* --- Chặn dò mật khẩu (phần 3): giới hạn theo từng tài khoản (10 lần/10
     phút), và theo IP chỉ tính lần SAI — đăng nhập đúng của cả trường dùng
     chung Wi-Fi không bao giờ bị khóa theo IP. --- */
  if (!u || !ok) { limit('ip' + ip, 1000, 6e5); throw new E('Sai tên đăng nhập hoặc mật khẩu.', 401); }
  if (u.status === 'locked') throw new E('Tài khoản đang bị khóa. Hãy liên hệ quản trị viên.', 403);
  hits.delete('u' + username); return u;
}
export const nameOk = s => /^[a-z0-9._-]{3,40}$/.test(s);
export function makeUser({ username, name, role, status = 'active', pass, must = 0, dob = null }) {
  username = String(username || '').trim().toLowerCase(); name = String(name || '').normalize('NFC').trim().slice(0, 80);
  if (!nameOk(username)) throw new E('Tên đăng nhập gồm 3–40 ký tự: chữ không dấu, số, dấu chấm, gạch ngang, gạch dưới.');
  if (!name) throw new E('Vui lòng nhập họ tên.');
  /* --- Ngày sinh trong danh sách lớp (phần 1): lưu dạng YYYY-MM-DD; ngày
     sai như 31/02 thì từ chối, không tự đoán. --- */
  if (dob !== null && dob !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new E('Ngày sinh không hợp lệ.');
    const [y, m, d] = dob.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) throw new E('Ngày sinh không tồn tại (ví dụ 31/02).');
  }
  if (one('SELECT 1 FROM users WHERE username=?', username)) throw new E(`Tên đăng nhập "${username}" đã có người dùng.`);
  const id = uid(); run('INSERT INTO users(id,username,name,role,status,pass,must_change,dob,created) VALUES(?,?,?,?,?,?,?,?,?)', id, username, name, role, status, hash(pass), must, dob || null, now()); return id;
}
export const log = (u, action, target) => run('INSERT INTO audit(user_id,action,target,at) VALUES(?,?,?,?)', u.id, action, target, now());
