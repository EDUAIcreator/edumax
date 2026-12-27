// Ảnh đại diện khung tròn — phần 6 (an toàn) + phần 1 (chọn ảnh).
// Chạy riêng một file (không chạy song song với file test khác vì kẹt cổng).
// Phần 2 import avatar.js (client) trong Node: core.js đăng ký nhịp tim ở cấp
// module nên cần addEventListener giả; setInterval nhịp tim giữ event loop mãi
// không thoát nên chặn thành no-op; document giả để actTick không ném lỗi.
// Chỉ chạm test, không chạm code sản phẩm.
if (typeof globalThis.addEventListener !== 'function') globalThis.addEventListener = () => {};
globalThis.setInterval = () => 0;
if (typeof globalThis.document === 'undefined') globalThis.document = { hidden: true, querySelector: () => null };
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import zlib from 'node:zlib';
const PORT = 4600 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-avatar-'));
process.env.DATA_DIR = dir;
let srv, db, AV;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), TA = client(), TB = client(), s1 = client(), s2 = client(), s3 = client(), s4 = client();
const get = async (c, path) => { const r = await fetch(B + path, { headers: c ? { cookie: c } : {} }); return { status: r.status, type: r.headers.get('content-type'), cache: r.headers.get('cache-control'), buf: Buffer.from(await r.arrayBuffer()) }; };
const cookieOf = c => c._cookie || '';
const up = async (c, name, buf) => { const r = await fetch(`${B}/api/upload?kind=avatar&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c._cookie || '' }, body: buf }); const j = await r.json(); if (!r.ok) { const e = new Error(j.error || 'upload lỗi'); e.status = r.status; throw e; } return j; };
// Tạo ảnh PNG thật (màu đồng nhất) bằng zlib — không cần thư viện ngoài.
const CRC_T = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (const x of b) c = CRC_T[(c ^ x) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
const png = (w, h, rgb = [1, 84, 171], exif = false) => {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = rgb[0]; raw[o + 1] = rgb[1]; raw[o + 2] = rgb[2]; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const parts = [Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', ihdr)];
  if (exif) parts.push(chunk('eXIf', Buffer.from('II*\0', 'latin1')));
  parts.push(chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
};
// JPEG tối giản có SOF0 ghi đúng kích thước (+ APP1 Exif tùy chọn).
const jpeg = (w, h, exif = false) => {
  const parts = [Buffer.from([0xFF, 0xD8]), Buffer.from([0xFF, 0xE0, 0, 16, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0])];
  if (exif) { const ex = Buffer.concat([Buffer.from('Exif\0\0'), Buffer.alloc(10)]); const len = Buffer.alloc(2); len.writeUInt16BE(ex.length + 2); parts.push(Buffer.concat([Buffer.from([0xFF, 0xE1]), len, ex])); }
  const sof = Buffer.alloc(19); sof[0] = 0xFF; sof[1] = 0xC0; sof.writeUInt16BE(17, 2); sof[4] = 8; sof.writeUInt16BE(h, 5); sof.writeUInt16BE(w, 7); sof[9] = 3; sof[10] = 1; sof[11] = 0x11; sof[13] = 2; sof[14] = 0x11; sof[15] = 1; sof[16] = 3; sof[17] = 0x11; sof[18] = 1;
  parts.push(sof, Buffer.from([0xFF, 0xD9]));
  return Buffer.concat(parts);
};
// WebP tối giản VP8X (+ chunk EXIF tùy chọn).
const webp = (w, h, exif = false) => {
  const vp8x = Buffer.alloc(18); vp8x.write('VP8X', 0); vp8x.writeUInt32LE(10, 4); vp8x[8] = exif ? 0x08 : 0; vp8x.writeUIntLE(w - 1, 12, 3); vp8x.writeUIntLE(h - 1, 15, 3);
  const chunks = [vp8x];
  if (exif) { const ch = Buffer.alloc(8); ch.write('EXIF', 0); ch.writeUInt32LE(10, 4); chunks.push(Buffer.concat([ch, Buffer.alloc(10)])); }
  const body = Buffer.concat(chunks), riff = Buffer.alloc(12); riff.write('RIFF', 0); riff.writeUInt32LE(4 + body.length, 4); riff.write('WEBP', 8);
  return Buffer.concat([riff, body]);
};
const mkUser = async (c, username, name, role) => { const { pass } = await admin('createUser', { username, name, role }); await c('login', { username, pass }); await c('changePassword', { old: pass, pass: P }); const me = await c('me'); return me.id; };
const _ids = {};

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  AV = await import('../server/avatar.mjs');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  // Giáo viên A dạy lớp 12A1 (s1, s2); giáo viên B dạy lớp 12A2 (s3). s4 chưa có lớp.
  _ids.ta = await mkUser(TA, 'gv.a', 'Giáo Viên A', 'teacher');
  _ids.tb = await mkUser(TB, 'gv.b', 'Giáo Viên B', 'teacher');
  _ids.s1 = await mkUser(s1, 'hs.mot', 'Học Sinh Một', 'student');
  _ids.s2 = await mkUser(s2, 'hs.hai', 'Học Sinh Hai', 'student');
  _ids.s3 = await mkUser(s3, 'hs.ba', 'Học Sinh Ba', 'student');
  _ids.s4 = await mkUser(s4, 'hs.bon', 'Học Sinh Bốn', 'student');
  const clsA = (await TA('saveClass', { name: '12A1', grade: 12 })).id;
  const clsB = (await TB('saveClass', { name: '12A2', grade: 12 })).id;
  const mem = db.prepare(`INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?, 'active',?)`);
  mem.run(clsA, _ids.s1, Date.now()); mem.run(clsA, _ids.s2, Date.now()); mem.run(clsB, _ids.s3, Date.now());
  _ids.clsA = clsA; _ids.clsB = clsB;
  // Lấy cookie của từng client cho fetch /file/: gọi lại login rồi đọc set-cookie.
  for (const [c, username, pass] of [[TA, 'gv.a', P], [TB, 'gv.b', P], [s1, 'hs.mot', P], [s2, 'hs.hai', P], [s3, 'hs.ba', P], [s4, 'hs.bon', P], [admin, 'admin', P + '1']]) {
    const r = await fetch(`${B}/api/login`, { method: 'POST', headers: { 'X-EduMax': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ username, pass }) });
    c._cookie = (r.headers.get('set-cookie') || '').split(';')[0]; assert.ok(c._cookie, 'login lấy cookie cho ' + username);
  }
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* --- Phần 6: kiểm tra ảnh thuần JS --- */
test('inspectAvatar: PNG/JPEG/WebP đúng kích thước được nhận; sai chữ ký bị từ chối', () => {
  assert.deepEqual([AV.inspectAvatar(png(512, 512)).ok, AV.inspectAvatar(png(128, 128)).w], [true, 128]);
  const j = AV.inspectAvatar(jpeg(512, 512)); assert.equal(j.ok, true); assert.equal(j.w, 512);
  const w = AV.inspectAvatar(webp(512, 512)); assert.equal(w.ok, true); assert.equal(w.mime, 'image/webp');
  assert.match(AV.inspectAvatar(Buffer.from('MZ' + 'x'.repeat(100))).error, /không phải ảnh/);
  assert.match(AV.inspectAvatar(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).error, /không phải ảnh/);
});
test('inspectAvatar: từ chối ảnh còn EXIF (JPEG APP1, PNG eXIf, WebP EXIF)', () => {
  assert.match(AV.inspectAvatar(jpeg(512, 512, true)).error, /EXIF/);
  assert.match(AV.inspectAvatar(png(512, 512, [1, 84, 171], true)).error, /EXIF/);
  assert.match(AV.inspectAvatar(webp(512, 512, true)).error, /EXIF/);
});
test('inspectAvatar: từ chối ảnh quá 300 KB; validateAvatarPair đòi đúng 512 và 128', () => {
  const big = Buffer.concat([png(512, 512), Buffer.alloc(400000)]);
  assert.match(AV.inspectAvatar(big).error, /300 KB/);
  assert.equal(AV.validateAvatarPair(png(512, 512), png(128, 128)).ok, true);
  assert.equal(AV.validateAvatarPair(png(128, 128), png(512, 512)).swap, true);
  assert.match(AV.validateAvatarPair(png(300, 300), png(128, 128)).error, /512×512/);
});
test('chữ cái đầu: lấy từ cuối của tên; màu cố định theo tài khoản', () => {
  assert.equal(AV.initialOf('Đỗ Duy Bình'), 'B');
  assert.equal(AV.initialOf('An'), 'A');
  assert.equal(AV.initialColor(_ids.s1), AV.initialColor(_ids.s1));
});

/* --- Phần 2: toán khung cắt tròn (client, test bằng Node) --- */
test('cropBase: cạnh ngắn phủ kín ô vuông; xoay 90° đổi vai trò dài/ngắn', async () => {
  const C = await import('../public/js/avatar.js');
  assert.equal(C.cropBase(800, 400, 0), 0.0025); // cạnh ngắn 400 phủ kín
  assert.equal(C.cropBase(400, 800, 0), 0.0025);
  assert.equal(C.cropBase(800, 400, 90), 0.0025); // xoay: cạnh ngắn vẫn 400
  assert.equal(C.cropBase(512, 512, 0), 1 / 512);
});
test('clampPan: không kéo ra ngoài để lộ nền; ảnh rất dài chỉ trượt theo chiều dài', async () => {
  const C = await import('../public/js/avatar.js');
  // Ảnh 800×400 ở tỉ lệ vừa phủ: chỉ trượt ngang tối đa ±0.5, dọc = 0.
  assert.deepEqual(C.clampPan(2, 1, 0.0025, 0, 800, 400), [0.5, 0]);
  assert.deepEqual(C.clampPan(-2, -1, 0.0025, 0, 800, 400), [-0.5, 0]);
  // Phóng to 2× thì trượt được nhiều hơn cả hai chiều.
  assert.deepEqual(C.clampPan(2, 2, 0.005, 0, 800, 400), [1.5, 0.5]);
  // Ảnh vuông nhỏ (40×40) phóng vừa phủ thì không trượt được.
  assert.deepEqual(C.clampPan(1, 1, 1 / 40, 0, 40, 40), [0, 0]);
});

/* --- Phần 1: chọn hình có sẵn --- */
test('học sinh chọn hình chung được, không chọn được 6 hình giáo viên; giáo viên chọn được', async () => {
  const d = await s1('avatarSetStock', { stock: 'ca-heo' }); assert.equal(d.kind, 'stock'); assert.equal(d.stock, 'ca-heo');
  const err = await s1.no('avatarSetStock', { stock: 'cup' }); assert.match(err, /chỉ dành cho giáo viên/);
  const t = await TA('avatarSetStock', { stock: 'cup' }); assert.equal(t.stock, 'cup');
  assert.match(await s1.no('avatarSetStock', { stock: 'khong-co' }), /không hợp lệ/);
});
test('me trả mô tả avatar của chính mình', async () => {
  const me = await s1('me'); assert.equal(me.avatar.kind, 'stock'); assert.equal(me.avatar.initial, 'M');
});

/* --- Phần 6: tải ảnh lên + chờ duyệt + quyền xem --- */
test('học sinh tải ảnh lên thì chờ duyệt: bạn cùng lớp không mở được, giáo viên lớp mở được', async () => {
  const a = await up(s1, 'avatar-512.png', png(512, 512)), b = await up(s1, 'avatar-128.png', png(128, 128));
  const d = await s1('avatarSetUpload', { f512: a.id, f128: b.id });
  assert.equal(d.status, 'pending');
  const me = await s1('avatarMe'); assert.equal(me.pending, true);
  const r2 = await get(s2._cookie, '/file/' + b.id); assert.equal(r2.status, 404); // bạn cùng lớp
  const rT = await get(TA._cookie, '/file/' + b.id); assert.equal(rT.status, 200); assert.equal(rT.type, 'image/png'); assert.equal(rT.cache, 'no-store');
  const r3 = await get(s3._cookie, '/file/' + b.id); assert.equal(r3.status, 404); // lớp khác
  const rG = await get(null, '/file/' + b.id); assert.equal(rG.status, 401); // khách
});
test('giáo viên tải ảnh lên dùng ngay; học sinh trong lớp mở được, cache private, no-cache', async () => {
  const a = await up(TA, 'avatar-512.png', png(512, 512, [228, 87, 46])), b = await up(TA, 'avatar-128.png', png(128, 128, [228, 87, 46]));
  const d = await TA('avatarSetUpload', { f512: a.id, f128: b.id }); assert.equal(d.status, 'approved');
  const r = await get(s1._cookie, '/file/' + b.id); assert.equal(r.status, 200); assert.equal(r.cache, 'private, no-cache');
  const r3 = await get(s3._cookie, '/file/' + b.id); assert.equal(r3.status, 404); // không phải lớp của giáo viên A
});
test('học sinh không sửa được ảnh người khác; tệp .exe đổi tên .jpg và SVG bị từ chối', async () => {
  const a = await up(s2, 'avatar-512.png', png(512, 512)), b = await up(s2, 'avatar-128.png', png(128, 128));
  assert.match(await s1.no('avatarSetUpload', { f512: a.id, f128: b.id }), /Không tìm thấy ảnh/);
  await assert.rejects(up(s1, 'avatar-512.jpg', Buffer.from('MZ' + 'x'.repeat(200))), /không khớp/);
  await assert.rejects(up(s1, 'avatar-512.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), /chưa được hỗ trợ/);
});
test('avatarSetUpload từ chối cặp ảnh sai kích thước và xóa tệp rác khỏi đĩa', async () => {
  const a = await up(s4, 'avatar-512.png', png(300, 300)), b = await up(s4, 'avatar-128.png', png(128, 128));
  assert.match(await s4.no('avatarSetUpload', { f512: a.id, f128: b.id }), /512×512/);
  assert.equal(existsSync(join(dir, 'files', a.id)), false);
  assert.equal(existsSync(join(dir, 'files', b.id)), false);
});
test('tệp 11 MB bị từ chối 413', async () => {
  await assert.rejects(up(s4, 'avatar-512.png', Buffer.concat([png(512, 512), Buffer.alloc(11 * 1024 * 1024)])), /vượt quá|413/);
});
test('mỗi tài khoản đổi tối đa 5 lần/ngày', async () => {
  for (let i = 0; i < 5; i++) await s4('avatarSetStock', { stock: ['ca-heo', 'rua', 'ca', 'so', 'sach'][i] });
  assert.match(await s4.no('avatarSetStock', { stock: 'but' }), /5 lần/);
});
test('xóa ảnh: tệp mất khỏi đĩa, đường dẫn cũ 404', async () => {
  const a = await up(TB, 'avatar-512.png', png(512, 512)), b = await up(TB, 'avatar-128.png', png(128, 128));
  await TB('avatarSetUpload', { f512: a.id, f128: b.id });
  assert.equal(existsSync(join(dir, 'files', b.id)), true);
  await TB('avatarDelete');
  assert.equal(existsSync(join(dir, 'files', b.id)), false);
  const r = await get(TB._cookie, '/file/' + b.id); assert.equal(r.status, 404);
  const me = await TB('avatarMe'); assert.equal(me.kind, 'initial');
});
test('cài đặt duyệt: học sinh "open" thì dùng ngay; "stock" thì chặn tải lên', async () => {
  const s = await admin('avatarSettings', { patch: { student: 'open' } }); assert.equal(s.student, 'open');
  const a = await up(s2, 'avatar-512.png', png(512, 512)), b = await up(s2, 'avatar-128.png', png(128, 128));
  const d = await s2('avatarSetUpload', { f512: a.id, f128: b.id }); assert.equal(d.status, 'approved');
  await admin('avatarSettings', { patch: { student: 'stock' } });
  assert.match(await s2.no('avatarSetUpload', { f512: a.id, f128: b.id }), /chỉ được dùng hình có sẵn/);
  await admin('avatarSettings', { patch: { student: 'review' } });
  assert.match(await s2.no('avatarSettings', {}), /không có quyền/);
});
test('loại img cũ không đổi: học sinh khác vẫn mở được tệp img khi biết mã', async () => {
  const r = await fetch(`${B}/api/upload?kind=img&name=anh.png`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: s1._cookie || '' }, body: png(64, 64) });
  const j = await r.json(); assert.equal(r.status, 200);
  const g = await get(s2._cookie, '/file/' + j.id); assert.equal(g.status, 200);
});
