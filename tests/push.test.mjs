// Web Push nhắc lịch thi (server/push.mjs): VAPID, mã hóa aes128gcm, giờ yên
// lặng, đăng ký/hủy theo thiết bị, gửi đúng 1 lần qua bộ quét.
// Phần mã hóa được kiểm chứng bằng giải mã ngược; phần gửi được kiểm chứng
// bằng một máy chủ push giả (fake service) chạy ngay trong test.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { createServer } from 'node:http'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { generateKeyPairSync, createECDH, createDecipheriv, createHmac, createPublicKey, randomBytes, verify } from 'node:crypto';

// Khóa VAPID riêng cho test (không phải khóa production).
const VAPID = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const VAPID_PUB = VAPID.publicKey.export({ format: 'jwk' }), VAPID_PRIV = VAPID.privateKey.export({ format: 'jwk' });
process.env.VAPID_PUBLIC_KEY = JSON.stringify(VAPID_PUB);
process.env.VAPID_PRIVATE_KEY = JSON.stringify(VAPID_PRIV);
process.env.VAPID_SUBJECT = 'mailto:test@edumax.id.vn';
const kDir = mkdtempSync(join(tmpdir(), 'edumax-push-unit-')); process.env.DATA_DIR = kDir;
const P = await import('../server/push.mjs');
const PORT = 3900 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-push-'));
process.env.DATA_DIR = dir;

const b64u = b => Buffer.from(b).toString('base64url');
const hkdfExpand = (prk, info, len) => createHmac('sha256', prk).update(Buffer.concat([info, Buffer.from([1])])).digest().subarray(0, len);
/** Giải mã một bản tin aes128gcm bằng khóa riêng của "thiết bị". */
function decryptPush(clientECDH, auth, body) {
  const salt = body.subarray(0, 16), rs = body.readUInt32BE(16), klen = body[20], serverPub = body.subarray(21, 21 + klen), ct = body.subarray(21 + klen);
  assert.equal(rs, ct.length);
  const secret = clientECDH.computeSecret(serverPub);
  const prk = createHmac('sha256', auth).update(secret).digest();
  const clientPub = clientECDH.getPublicKey();
  const key = hkdfExpand(prk, Buffer.concat([Buffer.from('WebPush: info\0'), clientPub, serverPub]), 16);
  const nonce = hkdfExpand(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), clientPub, serverPub]), 12);
  const d = createDecipheriv('aes-128-gcm', key, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.equal(plain[plain.length - 1], 2); // byte phân cách của aes128gcm
  return plain.subarray(0, plain.length - 1).toString('utf8');
}
const mkDevice = () => { const e = createECDH('prime256v1'); e.generateKeys(); return { ecdh: e, keys: { p256dh: b64u(e.getPublicKey()), auth: b64u(randomBytes(16)) } }; };

test('VAPID: JWT ký bằng khóa riêng, xác minh được bằng khóa công khai, đúng claims', () => {
  const jwt = P.vapidJwt('https://example.com');
  const [h, b, s] = jwt.split('.');
  assert.equal(JSON.parse(Buffer.from(h, 'base64url').toString()).alg, 'ES256');
  const claims = JSON.parse(Buffer.from(b, 'base64url').toString());
  assert.equal(claims.aud, 'https://example.com'); assert.equal(claims.sub, 'mailto:test@edumax.id.vn');
  assert.ok(claims.exp > Date.now() / 1000);
  const ok = verify(null, Buffer.from(`${h}.${b}`), { key: createPublicKey({ key: VAPID_PUB, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
  assert.equal(ok, true);
});

test('mã hóa aes128gcm: thiết bị giải mã được đúng nội dung', () => {
  const d = mkDevice();
  const { body, salt, serverPub } = P.encryptPush({ endpoint: 'https://example.com/push/1', keys: d.keys }, 'Lịch thi Toán 07:00');
  assert.equal(Buffer.from(salt, 'base64url').length, 16); assert.equal(Buffer.from(serverPub, 'base64url').length, 65);
  assert.equal(decryptPush(d.ecdh, Buffer.from(d.keys.auth, 'base64url'), body), 'Lịch thi Toán 07:00');
});

test('giờ yên lặng 21:00–06:00: không đẩy, trừ buổi thi trong khung đó hoặc trước 08:00', () => {
  const at = s => Date.parse(s + '+07:00');
  assert.equal(P.pushAllowedFor(at('2027-01-15T14:00:00'), at('2027-01-15T10:00:00')), true);
  assert.equal(P.pushAllowedFor(at('2027-01-16T14:00:00'), at('2027-01-15T22:00:00')), false);
  assert.equal(P.pushAllowedFor(at('2027-01-16T07:00:00'), at('2027-01-15T22:00:00')), true);
  assert.equal(P.pushAllowedFor(at('2027-01-15T23:00:00'), at('2027-01-15T05:00:00')), true);
  assert.equal(P.pushAllowedFor(at('2027-01-15T07:30:00'), at('2027-01-15T05:30:00')), true);
  assert.equal(P.pushAllowedFor(at('2027-01-15T10:00:00'), at('2027-01-15T03:00:00')), false);
  assert.equal(P.pushAllowedFor(at('2027-01-15T08:00:00'), at('2027-01-15T05:00:00')), false);
});

test('chưa cấu hình VAPID thì đăng ký bị từ chối', async () => {
  const old = [process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY];
  delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY;
  assert.equal(P.vapidConfigured(), false);
  assert.throws(() => P.savePushSub({ id: 'x' }, { endpoint: 'https://example.com/p', keys: { p256dh: 'x', auth: 'y' } }), /chưa được cấu hình/);
  process.env.VAPID_PUBLIC_KEY = old[0]; process.env.VAPID_PRIVATE_KEY = old[1];
});

// ---- Kiểm thử qua máy chủ thật + máy chủ push giả ----
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(B + p, { headers: { cookie: c } }); return f; };
const P2 = 'matkhau-kiem-thu', admin = client(), A = client(), s1 = client(), s2 = client();
let srv, db, cls, sid;
const fakePort = 3900 + Math.floor(Math.random() * 90);
const hits = []; // {path, headers, body}
const fake = createServer((req, res) => { const a = []; req.on('data', c => a.push(c)); req.on('end', () => { hits.push({ path: req.url, headers: req.headers, body: Buffer.concat(a) }); res.writeHead(req.url.includes('/gone') ? 410 : 201); res.end(); }); });
async function start() { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P2, VAPID_PUBLIC_KEY: JSON.stringify(VAPID_PUB), VAPID_PRIVATE_KEY: JSON.stringify(VAPID_PRIV), VAPID_SUBJECT: 'mailto:test@edumax.id.vn' }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); }
async function restart() { srv.kill(); await new Promise(r => srv.on('exit', r)); await start(); }
const waitFor = async (fn, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await new Promise(r => setTimeout(r, 100)); } return fn(); };
before(async () => {
  await new Promise(r => fake.listen(fakePort, r));
  await start(); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P2 }); await admin('changePassword', { old: P2, pass: P2 + '1' });
  const { pass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' });
  await A('login', { username: 'gv.a', pass }); await A('changePassword', { old: pass, pass: P2 });
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id;
  const mk = async (c, u, n) => { const b = await A('bulkStudents', { class_id: cls, rows: [[u, n]], confirm: true }); await c('login', { username: u, pass: b.rows[0].pass }); await c('changePassword', { old: b.rows[0].pass, pass: P2 }); };
  await mk(s1, 'hs.mot', 'Học Sinh Một'); await mk(s2, 'hs.hai', 'Học Sinh Hai');
  sid = (await A('subjects')).find(x => x.name === 'Tin học').id;
});
after(() => { db?.close(); srv?.kill(); fake.close(); rmSync(dir, { recursive: true, force: true }); rmSync(kDir, { recursive: true, force: true }); });

test('đăng ký/hủy theo thiết bị; trùng endpoint không nhân đôi; người khác không hủy được', async () => {
  const d = mkDevice(), ep = `http://localhost:${fakePort}/push/ok`;
  assert.deepEqual((await s1('pushStatus')).devices, []);
  await s1('pushSubscribe', { endpoint: ep, keys: d.keys, device: 'Chrome' });
  assert.equal((await s1('pushStatus')).devices.length, 1);
  await s1('pushSubscribe', { endpoint: ep, keys: d.keys, device: 'Chrome' });
  assert.equal((await s1('pushStatus')).devices.length, 1); // upsert, không nhân đôi
  await s2('pushUnsubscribe', { endpoint: ep }); // học sinh khác không hủy được
  assert.equal((await s1('pushStatus')).devices.length, 1);
  await s1.no('pushSubscribe', { endpoint: 'ftp://x/y', keys: d.keys });
  await s1.no('pushSubscribe', { endpoint: ep, keys: { p256dh: 'ngan', auth: 'ngan' } });
  await s1('pushUnsubscribe', { endpoint: ep });
  assert.deepEqual((await s1('pushStatus')).devices, []);
});

test('quét nhắc gửi đúng 1 lần qua push thật; khởi động lại không gửi lại; 410 thì xóa đăng ký', async () => {
  const dOk = mkDevice(), dGone = mkDevice();
  const epOk = `http://localhost:${fakePort}/push/ok`, epGone = `http://localhost:${fakePort}/push/gone`;
  await s1('pushSubscribe', { endpoint: epOk, keys: dOk.keys, device: 'Chrome' });
  await s1('pushSubscribe', { endpoint: epGone, keys: dGone.keys, device: 'Chrome cu' });
  assert.equal((await s1('pushStatus')).devices.length, 2);
  const { id } = await A('saveSession', { title: 'Kiểm tra Tin học', subject_id: sid, class_id: cls, start_at: Date.now() + 59 * 60000, duration_min: 60, room: '201', remind: ['1h'] });
  // Thông báo lịch mới đẩy ngay khi tạo (không chờ quét).
  assert.ok(await waitFor(() => hits.filter(h => h.path === '/push/ok').length >= 1));
  const first = hits.find(h => h.path === '/push/ok');
  assert.match(first.headers.authorization, /^vapid t=.+, k=/);
  assert.equal(first.headers['content-encoding'], 'aes128gcm');
  assert.match(first.headers['encryption'], /^salt=/);
  assert.match(first.headers['crypto-key'], /^dh=.*;p256ecdsa=/);
  const p1 = JSON.parse(decryptPush(dOk.ecdh, Buffer.from(dOk.keys.auth, 'base64url'), first.body));
  assert.equal(p1.title, 'Lịch thi: Tin học'); assert.match(p1.body, /Phòng 201/); assert.ok(!/điểm|đáp án/i.test(p1.title + p1.body));
  assert.equal(p1.url, '/#/lich-thi/school:' + id);
  assert.equal(hits.filter(h => h.path === '/push/gone').length, 1); // 410 → xóa đăng ký
  assert.equal(db.prepare("SELECT count(*) n FROM push_subs WHERE user_id=(SELECT id FROM users WHERE username='hs.mot')").get().n, 1);
  // Quét nhắc 1 giờ: gửi đúng 1 lần nữa cho thiết bị còn lại.
  await restart(); await A('schedule', {});
  assert.ok(await waitFor(() => hits.filter(h => h.path === '/push/ok').length >= 2));
  const second = hits.filter(h => h.path === '/push/ok')[1];
  const p2 = JSON.parse(decryptPush(dOk.ecdh, Buffer.from(dOk.keys.auth, 'base64url'), second.body));
  assert.equal(p2.title, 'Lịch thi: Tin học'); assert.match(p2.body, /Phòng 201/);
  // Khởi động lại + quét lại: không gửi thêm (thông báo đã trùng).
  await restart(); await A('schedule', {});
  await new Promise(r => setTimeout(r, 800));
  assert.equal(hits.filter(h => h.path === '/push/ok').length, 2);
  assert.equal(hits.filter(h => h.path === '/push/gone').length, 1);
  await A('cancelSession', { id });
});

test('sw.js phục vụ đúng và có xử lý đăng xuất', async () => {
  const r = await s1.get('/sw.js');
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /javascript/);
  const t = await r.text();
  assert.match(t, /showNotification/); assert.match(t, /unsubscribe/); assert.match(t, /notificationclick/);
});
