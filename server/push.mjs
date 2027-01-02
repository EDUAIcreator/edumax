// Web Push cho nhắc lịch thi (mục 4).
// Chuẩn RFC 8291 (mã hóa aes128gcm) + RFC 8292 (VAPID), chỉ dùng node:crypto —
// không thêm thư viện. Khóa VAPID đọc từ biến môi trường, không ghi vào code:
//   VAPID_PUBLIC_KEY  — JWK công khai (JSON)
//   VAPID_PRIVATE_KEY — JWK riêng (JSON)
//   VAPID_SUBJECT     — mailto:… (mặc định mailto:admin@edumax.id.vn)
// Tạo cặp khóa bằng: node scripts/gen-vapid.mjs
// Nội dung đẩy ra màn hình khóa chỉ có tên môn + giờ thi (không điểm, không
// đáp án, không thông tin riêng). Giờ yên lặng 21:00–06:00: không đẩy, chỉ để
// trong chuông — trừ khi buổi thi bắt đầu trong khung giờ đó hoặc trước 08:00.
import { createCipheriv, createECDH, createHmac, createPrivateKey, createPublicKey, randomBytes, sign } from 'node:crypto';
import { all, one, run, uid, now } from './db.mjs';

export const b64u = b => Buffer.from(b).toString('base64url');
export const unb64 = s => Buffer.from(String(s || ''), 'base64url');
const jwk = s => { try { const j = JSON.parse(s || ''); return j?.kty === 'EC' && j.crv === 'P-256' ? j : null; } catch { return null; } };
const vapidKeys = () => { const pub = jwk(process.env.VAPID_PUBLIC_KEY), priv = jwk(process.env.VAPID_PRIVATE_KEY); return pub && priv ? { pub, priv } : null; };
export const vapidConfigured = () => !!vapidKeys();
/** Khóa công khai dạng raw (điểm nén 65 byte, base64url) để trình duyệt đăng ký. */
export const vapidPublicKeyRaw = () => { const k = vapidKeys(); if (!k) return null; return b64u(Buffer.concat([Buffer.from([4]), unb64(k.pub.x), unb64(k.pub.y)])); };
export const vnHour = (ts = now()) => new Date(ts + 7 * 36e5).getUTCHours();
export function pushAllowedFor(startAt, at = now()) {
  const h = vnHour(at); if (h >= 6 && h < 21) return true;
  const sh = vnHour(startAt); return sh >= 21 || sh < 8;
}

/** JWT VAPID (ES256, chữ ký raw R||S theo JWS). aud là origin của endpoint. */
export function vapidJwt(aud) {
  const k = vapidKeys(); if (!k) return null;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(now() / 1000) + 43200, sub: process.env.VAPID_SUBJECT || 'mailto:admin@edumax.id.vn' }));
  const data = `${head}.${body}`;
  const sig = sign(null, Buffer.from(data), { key: createPrivateKey({ key: k.priv, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `${data}.${b64u(sig)}`;
}
const hkdfExpand = (prk, info, len) => createHmac('sha256', prk).update(Buffer.concat([info, Buffer.from([1])])).digest().subarray(0, len);
/** Mã hóa payload theo RFC 8291 (aes128gcm). Trả về {body, salt, serverPub}. */
export function encryptPush(sub, payload) {
  const clientPub = unb64(sub.keys.p256dh), auth = unb64(sub.keys.auth);
  if (clientPub.length !== 65 || auth.length !== 16) throw new Error('Khóa đăng ký không hợp lệ.');
  const ecdh = createECDH('prime256v1'); ecdh.generateKeys();
  const serverPub = ecdh.getPublicKey();
  const secret = ecdh.computeSecret(clientPub);
  const salt = randomBytes(16);
  const prk = createHmac('sha256', auth).update(secret).digest(); // HKDF-Extract(auth, secret)
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), clientPub, serverPub]);
  const nonceInfo = Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), clientPub, serverPub]);
  const key = hkdfExpand(prk, info, 16), nonce = hkdfExpand(prk, nonceInfo, 12); // aes128gcm: khóa 16 byte, nonce 12 byte
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  const ct = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21); salt.copy(header, 0); header.writeUInt32BE(ct.length, 16); header[20] = serverPub.length;
  return { body: Buffer.concat([header, serverPub, ct]), salt: b64u(salt), serverPub: b64u(serverPub) };
}
/** Gửi một payload tới một đăng ký. Trả về {ok, reason}. 404/410 = đăng ký
 * đã hết hạn → xóa khỏi bảng để không gửi lại. */
export async function sendPushToSub(sub, payload) {
  const k = vapidKeys(); if (!k) return { ok: false, reason: 'no-vapid' };
  const url = new URL(sub.endpoint);
  const { body, salt, serverPub } = encryptPush(sub, payload);
  const pubRaw = vapidPublicKeyRaw();
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', 'Encryption': `salt=${salt}`, 'Crypto-Key': `dh=${serverPub};p256ecdsa=${pubRaw}`, 'Authorization': `vapid t=${vapidJwt(url.origin)}, k=${pubRaw}`, 'TTL': '3600' },
    body,
  });
  if (r.status === 404 || r.status === 410) { run('DELETE FROM push_subs WHERE endpoint=?', sub.endpoint); return { ok: false, reason: 'gone' }; }
  if (!r.ok) return { ok: false, reason: 'http-' + r.status };
  return { ok: true };
}

/** Đăng ký một thiết bị (upsert theo user + endpoint). */
export function savePushSub(u, d) {
  if (!vapidConfigured()) throw new Error('Web Push chưa được cấu hình trên máy chủ.');
  const ep = String(d.endpoint || ''); let url;
  try { url = new URL(ep); } catch { throw new Error('Endpoint không hợp lệ.'); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1'))) throw new Error('Endpoint phải dùng HTTPS.');
  const p256dh = String(d.keys?.p256dh || ''), auth = String(d.keys?.auth || '');
  if (unb64(p256dh).length !== 65 || unb64(auth).length !== 16) throw new Error('Khóa đăng ký không hợp lệ.');
  const device = String(d.device || '').slice(0, 100);
  const ex = one('SELECT id FROM push_subs WHERE user_id=? AND endpoint=?', u.id, ep);
  if (ex) run('UPDATE push_subs SET p256dh=?,auth=?,device=? WHERE id=?', p256dh, auth, device, ex.id);
  else run('INSERT INTO push_subs(id,user_id,endpoint,p256dh,auth,device,created) VALUES(?,?,?,?,?,?,?)', uid(), u.id, ep, p256dh, auth, device, now());
  return { ok: true };
}
export function removePushSub(u, d = {}) {
  const ep = String(d.endpoint || '').trim();
  if (ep) run('DELETE FROM push_subs WHERE user_id=? AND endpoint=?', u.id, ep);
  else run('DELETE FROM push_subs WHERE user_id=?', u.id);
  return { ok: true };
}
export function pushStatusFor(u, d = {}) {
  const ep = String(d.endpoint || '');
  return { vapid: vapidConfigured(), publicKey: vapidPublicKeyRaw(), subscribed: ep ? !!one('SELECT 1 FROM push_subs WHERE user_id=? AND endpoint=?', u.id, ep) : false, devices: all('SELECT id,device,created FROM push_subs WHERE user_id=? ORDER BY created DESC', u.id) };
}
/** Gửi Web Push chung (mục G): tôn trọng giờ yên lặng, KHÔNG bao giờ hiện điểm số trên màn hình khóa. */
export async function sendGeneralPush(userId, { title, body, url = '/#/thong-bao', tag = 'edumax', kind = 'info', isExamChange = false } = {}) {
  if (!vapidConfigured()) return 0;
  // Mục G: tin trên màn hình khóa không hiện điểm số
  const safeBody = kind === 'score' ? 'Bạn có kết quả bài làm mới trên EduMax. Mở ứng dụng để xem.' : String(body || '').slice(0, 140);
  const safeTitle = kind === 'score' ? 'EduMax · Kết quả mới' : String(title || 'Thông báo EduMax').slice(0, 80);
  if (!isExamChange) {
    const h = vnHour();
    if (h >= 22 || h < 6) return 0;
  }
  const subs = all('SELECT * FROM push_subs WHERE user_id=?', userId);
  if (!subs.length) return 0;
  const payload = JSON.stringify({ title: safeTitle, body: safeBody, url, tag });
  let n = 0;
  for (const s of subs) {
    try { if ((await sendPushToSub({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload)).ok) n++; }
    catch { /* bỏ qua lỗi mạng tạm thời */ }
  }
  return n;
}
/** Gửi nhắc lịch thi tới các thiết bị đã đăng ký của một người dùng. Chỉ gửi
 * khi còn trong giờ cho phép (xem pushAllowedFor). Trả về số thiết bị đã gửi. */
export async function sendSchedulePush(userId, { subject, startAt, room, key, kind }) {
  if (!vapidConfigured() || !pushAllowedFor(startAt)) return 0;
  const subs = all('SELECT * FROM push_subs WHERE user_id=?', userId);
  if (!subs.length) return 0;
  const hm = new Date(startAt).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
  const day = new Date(startAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit' });
  const payload = JSON.stringify({
    title: subject ? `Lịch thi: ${subject}` : 'Lịch thi EduMax',
    body: `${hm} · ${day}${room ? ` · Phòng ${room}` : ''}${kind === 'open' ? ' · Kỳ thi vừa mở' : ''}`,
    url: '/#/lich-thi/' + key, tag: 'sched:' + key,
  });
  let n = 0;
  for (const s of subs) {
    try { if ((await sendPushToSub({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload)).ok) n++; }
    catch (e) { console.error('push', e?.message || e); }
  }
  return n;
}
// Giữ hàm này để test xác minh chữ ký VAPID bằng khóa công khai.
export const vapidPublicKeyObj = () => { const k = vapidKeys(); return k ? createPublicKey({ key: k.pub, format: 'jwk' }) : null; };
