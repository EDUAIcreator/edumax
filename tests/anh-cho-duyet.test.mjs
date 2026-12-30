// Ảnh chờ duyệt — R-017 (đợt rà soát 27/12): link "Ảnh chờ duyệt" ở trang
// Người dùng trỏ tới #/anh-cho-duyet nhưng route chưa nối nên rơi vào
// "Không tìm thấy trang". Test khóa: route có trong bảng đường dẫn duy
// nhất (roles 'ta', nhãn đủ vi+en), handler đã nối trong app.js, API
// avatarPending chỉ cho giáo viên/quản trị, và giáo viên của lớp thấy
// đúng ảnh đang chờ duyệt của học sinh lớp mình, duyệt xong thì hết.
// Chạy một mình: node --test tests/anh-cho-duyet.test.mjs (không chạy song song).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { ROUTES, routeByKey, findRoute, canView, navRoutes, moreRoutes } from '../public/js/routes.js';
import vi from '../public/i18n/vi.js'; import en from '../public/i18n/en.js';
const PORT = 4400 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-anhchoduyet-')); let srv, db;
const waitUp = s => Promise.race([new Promise(r => s.stdout.on('data', d => /đang chạy/.test(d) && r())), new Promise((_, rej) => { s.on('exit', c => rej(new Error('máy chủ thoát, mã ' + c))); setTimeout(() => rej(new Error('máy chủ không lên sau 15 giây')), 15000); })]);
const client = (base = B) => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${base}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), s1 = client();
let cls, u1;
const spawnSrv = () => spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
before(async () => { srv = spawnSrv(); await waitUp(srv); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const src = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

/* ---------- Bảng đường dẫn + từ điển + wiring ---------- */
test('R-017 route: #/anh-cho-duyet có trong bảng, roles ta, nhãn đủ vi+en, ở menu giáo viên + quản trị (theo menu live)', () => {
  const r = routeByKey('avatarPending');
  assert.ok(r, 'thiếu route avatarPending');
  assert.equal(r.path, '/anh-cho-duyet');
  assert.equal(r.roles, 'ta');
  assert.equal(findRoute('/anh-cho-duyet')?.route.key, 'avatarPending');
  assert.equal(vi['teacher.anh_cho_duyet_2'], 'Ảnh chờ duyệt');
  assert.equal(en['teacher.anh_cho_duyet_2'], 'Photos pending approval');
  assert.ok(canView(r, 't') && canView(r, 'a'), 'giáo viên + quản trị xem được');
  assert.ok(!canView(r, 's'), 'học sinh không có quyền xem');
  assert.ok(!navRoutes('s').some(x => x.key === 'avatarPending'), 'học sinh không thấy mục này');
  assert.ok(navRoutes('t').some(x => x.key === 'avatarPending'), 'giáo viên thấy Ảnh chờ duyệt trong menu');
  assert.ok(navRoutes('a').some(x => x.key === 'avatarPending'), 'quản trị thấy Ảnh chờ duyệt trong menu');
  for (const role of ['s', 't', 'a']) {
    assert.ok(!moreRoutes(role).some(x => x.key === 'avatarPending'), 'không có trong mục Thêm (' + role + ')');
  }
  assert.ok(ROUTES.some(x => x.key === 'avatarPending' && x.icon), 'route phải có icon (quy tắc bảng)');
});

test('R-017 wiring: app.js nối route /anh-cho-duyet tới T.avatarPending', () => {
  const app = src('public/js/app.js');
  const block = app.slice(app.indexOf('const R = ['), app.indexOf('];', app.indexOf('const R = [')));
  const res = [...block.matchAll(/\/\^(.+?)\$\//g)].map(m => new RegExp('^' + m[1] + '$'));
  assert.ok(res.some(re => re.test('/anh-cho-duyet')), 'bảng R trong app.js thiếu /anh-cho-duyet');
  assert.ok(/T\.avatarPending/.test(block), 'bảng R không nối tới T.avatarPending');
  assert.ok(/export async function avatarPending/.test(src('public/js/teacher.js')), 'teacher.js thiếu hàm avatarPending');
});

/* ---------- API + luồng duyệt ---------- */
test('R-017 API: quản trị/giáo viên xem được ảnh chờ duyệt, học sinh bị chặn, duyệt xong hết chờ', async () => {
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.c', name: 'GV C', role: 'teacher' });
  await A('login', { username: 'gv.c', pass }); await A('changePassword', { old: pass, pass: P });
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id;
  const code = (await A('classDetail', { id: cls })).code;
  await s1('register', { username: 'hs.ba', name: 'HS Ba', pass: P, code }); await s1('login', { username: 'hs.ba', pass: P });
  u1 = (await s1('me')).id;
  await A('approveMember', { class_id: cls, user_id: u1, ok: true });
  assert.deepEqual(await admin('avatarPending'), [], 'chưa có ảnh chờ duyệt');
  assert.deepEqual(await A('avatarPending'), [], 'giáo viên chưa thấy ảnh chờ nào');
  await s1.no('avatarPending', {});
  // Gieo 1 ảnh đang chờ duyệt cho học sinh lớp mình (ghi thẳng DB thử:
  // files + avatar_state, như dữ liệu upload thật đã qua validate).
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6360000000020001e221bc330000000049454e44ae426082', 'hex');
  mkdirSync(join(dir, 'files'), { recursive: true });
  for (const id of ['av512', 'av128']) { writeFileSync(join(dir, 'files', id), png); db.prepare(`INSERT INTO files(id,owner,kind,name,mime,size,created,updated) VALUES(?,?,?,?,?,?,?,?)`).run(id, u1, 'avatar', id + '.png', 'image/png', png.length, Date.now(), Date.now()); }
  db.prepare(`INSERT INTO avatar_state(user_id,p512,p128,status,created,updated) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET p512=excluded.p512,p128=excluded.p128,status=excluded.status`).run(u1, 'av512', 'av128', 'pending', Date.now(), Date.now());
  const pendA = await A('avatarPending');
  assert.equal(pendA.length, 1, 'giáo viên phải thấy 1 ảnh chờ duyệt của học sinh lớp mình');
  assert.equal(pendA[0].user_id, u1); assert.equal(pendA[0].name, 'HS Ba');
  const pendAdmin = await admin('avatarPending');
  assert.equal(pendAdmin.length, 1, 'quản trị cũng thấy ảnh chờ duyệt');
  await A('avatarApprove', { user_id: u1 });
  assert.deepEqual(await A('avatarPending'), [], 'duyệt xong thì hết ảnh chờ');
  assert.deepEqual(await admin('avatarPending'), [], 'quản trị cũng hết ảnh chờ sau khi duyệt');
});
