// Chuông thông báo sidebar — kiểm thử phía máy chủ cho nguồn dữ liệu của
// chuông (action `notices` / `markNotices`, dùng chung với thẻ "Thông báo"
// trên trang Tổng quan). Hành vi trình duyệt (nút chuông, mở bảng, bấm thông
// báo lịch thi mở đúng buổi, khách không thấy chuông) kiểm chứng bằng CDP
// trong .preview/sidebar-bell/shot.mjs — xem báo cáo của agent.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite'; import { randomUUID } from 'node:crypto';
const PORT = 4600 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-bell-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client(), s1 = client(), s2 = client(), guest = client();
let u1, u2, ids;
async function start() { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); }
const mkStudent = async (c, t, username, name, clsId) => { const b = await t('bulkStudents', { class_id: clsId, rows: [[username, name]], confirm: true }); const pass = b.rows[0].pass; await c('login', { username, pass }); await c('changePassword', { old: pass, pass: P }); return (await c('me')).id; };
// Gieo thông báo trực tiếp vào bảng notices (dữ liệu tự tạo, chỉ trong DB tạm
// của test): cùng nguồn mà chuông và thẻ Tổng quan cùng đọc.
const seedNotices = (userId, rows) => { const ins = db.prepare('INSERT INTO notices(id,user_id,kind,title,body,ref,created,read) VALUES(?,?,?,?,?,?,?,0)'); for (const [kind, title, ref] of rows) ins.run(randomUUID(), userId, kind, title, 'Nội dung ' + title, ref, Date.now()); };
before(async () => {
  await start(); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await c('login', { username: n, pass }); await c('changePassword', { old: pass, pass: P }); }
  const cls = (await A('saveClass', { name: '12A1', grade: 12 })).id, clsB = (await Bt('saveClass', { name: '12B1', grade: 12 })).id;
  u1 = await mkStudent(s1, A, 'hs.mot', 'Học Sinh Một', cls);
  u2 = await mkStudent(s2, Bt, 'hs.hai', 'Học Sinh Hai', clsB);
  seedNotices(u1, [['sched_new', 'Lịch thi mới: Kiểm tra Tin học', 'sched:school:buoi-1:v1'], ['score', 'Bài Kiểm tra đã có điểm', 'att-1'], ['contest', 'Bài mới: Ôn tập chương 1', 'contest-1']]);
  ids = db.prepare('SELECT id FROM notices WHERE user_id=? ORDER BY created DESC').all(u1).map(r => r.id);
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('số chưa đọc đúng: 3 thông báo, đọc 1 còn 2, đọc hết còn 0', async () => {
  let n = await s1('notices');
  assert.equal(n.unread, 3); assert.equal(n.list.length, 3); assert.ok(n.list.every(x => !x.read));
  n = await s1('markNotices', { ids: [ids[0]] });
  assert.equal(n.unread, 2);
  assert.equal((await s1('notices')).list.find(x => x.id === ids[0]).read, true);
  n = await s1('markNotices', { all: true });
  assert.equal(n.unread, 0);
  assert.ok((await s1('notices')).list.every(x => x.read));
});

test('học sinh không thấy thông báo của lớp khác, không đánh dấu hộ được', async () => {
  db.prepare('UPDATE notices SET read=0 WHERE user_id=?').run(u1); // test trước đã đọc hết
  const n2 = await s2('notices');
  assert.equal(n2.unread, 0); assert.equal(n2.list.length, 0);
  // s2 cố đánh dấu thông báo của s1: máy chủ chỉ đổi dòng của chính s2.
  await s2('markNotices', { ids: [ids[1]] });
  assert.equal((await s1('notices')).list.find(x => x.id === ids[1]).read, false);
  // Giáo viên cũng chỉ thấy thông báo của chính mình.
  assert.equal((await A('notices')).unread, 0);
});

test('khách chưa đăng nhập không gọi được notices (không có chuông)', async () => {
  await guest.no('notices');
  await guest.no('markNotices', { all: true });
});

test('thông báo lịch thi mang đủ dữ liệu để chuông mở đúng buổi', async () => {
  const n = await s1('notices');
  const sc = n.list.find(x => x.kind === 'sched_new');
  assert.ok(sc); assert.match(sc.ref, /^sched:school:buoi-1:v1$/);
  // Regex đích của chuông (cùng regex với thẻ Tổng quan) phải trích được buổi.
  const m = /^sched(?:rem)?:(school|contest):([\w-]+):/.exec(sc.ref);
  assert.ok(m); assert.equal(m[1], 'school'); assert.equal(m[2], 'buoi-1');
});
