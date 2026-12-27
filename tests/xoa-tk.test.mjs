// Xóa người dùng — Thùng rác 30 ngày (tính năng 5, 28/12).
// Chỉ dùng dữ liệu tự tạo (tên hư cấu) trên máy chủ thử với DATA_DIR tạm
// riêng — KHÔNG chạm dữ liệu thật. Chạy một file một mình:
//   node --test tests/xoa-tk.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, existsSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4700 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-xoatk-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(B + p, { headers: { cookie: c } }); return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client();
const S = {}; // student clients theo username
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
const mkStudents = async (rows, classId) => { const r = await A('bulkStudents', { class_id: classId, rows, confirm: true }); for (const row of r.rows) { const c = client(); await loginAs(c, row.username, row.pass); S[row.username] = c; } return r.rows; };
let cls, ex, con, code, s1id;
const Q = [...[1, 2, 3].map(i => ({ type: 'mc', text: 'Câu ' + i, options: ['a', 'b', 'c', 'd'], answer: i, explain: 'BIMAT' })), { type: 'tf', text: 'ds', options: ['1', '2', '3', '4'], answer: [true, true, false, false], explain: 'BIMAT' }, { type: 'short', text: 'n', answer: '3,14', explain: 'BIMAT' }];
const G = { mc: 6, tf: 3, short: 1 };
const users = async c => (await c('users')).map(x => x.username);
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await loginAs(c, n, pass); }
  cls = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  await mkStudents([['hs.mot', 'Học Sinh Một'], ['hs.hai', 'Học Sinh Hai'], ['hs.ba', 'Học Sinh Ba'], ['hs.bon', 'Học Sinh Bốn'], ['hs.nam', 'Học Sinh Năm'], ['hs.sau', 'Học Sinh Sáu']], cls);
  s1id = (await admin('users')).find(x => x.username === 'hs.mot').id;
  const sid = (await A('subjects')).find(s => s.name === 'Tin học').id;
  ex = (await A('saveExam', { title: 'Đề 1', subject_id: sid, grade: 10, duration: 30, questions: Q, groups: G, status: 'ready' })).id;
  con = (await A('createContest', { title: 'KT', class_id: cls, sets: [{ exam_id: ex }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  code = (await A('monitor', { id: con })).code;
  // hs.mot làm xong 1 bài, điểm 8,5 — làm mốc để đối chiếu sau xóa/khôi phục.
  const i = await S['hs.mot']('contestInfo', { code }), set = i.sets[0].id;
  const a = await S['hs.mot']('startAttempt', { set_id: set, agree: true });
  const w = await S['hs.mot']('attempt', { id: a.id });
  const ch = w.questions.map(q => ({ id: q.id, t: 100, v: q.type === 'mc' ? Number(q.text.at(-1)) : q.type === 'tf' ? [true, true, false, true] : '3.14' }));
  await S['hs.mot']('saveAttempt', { id: a.id, changes: ch });
  await S['hs.mot']('submitAttempt', { id: a.id });
  assert.equal((await S['hs.mot']('result', { id: a.id })).score, 8.5);
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('xóa rồi khôi phục: lớp, bài, điểm trùng hoàn toàn', async () => {
  const before = await A('classDetail', { id: cls });
  const attBefore = db.prepare("SELECT score,submitted FROM attempts WHERE user_id=? AND submitted IS NOT NULL").get(s1id);
  assert.equal(before.students.find(x => x.id === s1id).done, 1);
  const r = await admin('deleteUsers', { ids: [s1id] });
  assert.equal(r.deleted.length, 1);
  assert.ok(!(await users(admin)).includes('hs.mot'));
  assert.equal((await A('classDetail', { id: cls })).students.some(x => x.id === s1id), false);
  // Phiên cũ bị từ chối, đăng nhập lại cũng không được.
  await S['hs.mot'].no('me');
  await client().no('login', { username: 'hs.mot', pass: P });
  await S['hs.mot'].no('contestInfo', { code });
  // Bài làm + điểm còn nguyên trong DB (thống kê lớp giữ số, chỉ mất tên).
  const attMid = db.prepare("SELECT score,submitted FROM attempts WHERE user_id=? AND submitted IS NOT NULL").get(s1id);
  assert.deepEqual(attMid, attBefore);
  // Tên đăng nhập chưa cấp cho người khác trong thời gian thùng rác.
  assert.match(await admin.no('createUser', { username: 'hs.mot', name: 'Kẻ khác', role: 'student' }), /đã có người dùng/);
  // Thùng rác liệt kê đúng 1 người, còn ~30 ngày.
  const trash = await admin('deletedUsers');
  assert.equal(trash.length, 1); assert.equal(trash[0].username, 'hs.mot'); assert.ok(trash[0].daysLeft >= 29 && trash[0].daysLeft <= 30);
  // Khôi phục: lớp, bài, điểm như cũ; đăng nhập lại được.
  const back = await admin('restoreUser', { id: s1id });
  assert.equal(back.username, 'hs.mot');
  assert.ok((await users(admin)).includes('hs.mot'));
  await S['hs.mot']('login', { username: 'hs.mot', pass: P });
  const after = await A('classDetail', { id: cls });
  assert.equal(after.students.find(x => x.id === s1id).done, 1);
  assert.equal(after.students.find(x => x.id === s1id).avg, before.students.find(x => x.id === s1id).avg);
  const attAfter = db.prepare("SELECT score,submitted FROM attempts WHERE user_id=? AND submitted IS NOT NULL").get(s1id);
  assert.deepEqual(attAfter, attBefore);
});

test('xóa nhiều người (≥5): phải gõ đúng số lượng', async () => {
  const ids = (await admin('users')).filter(x => ['hs.hai', 'hs.ba', 'hs.bon', 'hs.nam', 'hs.sau'].includes(x.username)).map(x => x.id);
  assert.equal(ids.length, 5);
  assert.match(await admin.no('deleteUsers', { ids }), /gõ đúng số 5/);
  assert.match(await admin.no('deleteUsers', { ids, confirmCount: 4 }), /gõ đúng số 5/);
  const r = await admin('deleteUsers', { ids, confirmCount: 5 });
  assert.equal(r.deleted.length, 5);
  const left = await users(admin);
  for (const n of ['hs.hai', 'hs.ba', 'hs.bon', 'hs.nam', 'hs.sau']) assert.ok(!left.includes(n));
  assert.equal((await admin('deletedUsers')).length, 5);
  // Khôi phục cả 5 để các test sau còn dùng.
  for (const id of ids) await admin('restoreUser', { id });
  assert.equal((await admin('deletedUsers')).length, 0);
});

test('không xóa được chính mình, quản trị viên cuối cùng; giáo viên không được xóa tài khoản', async () => {
  const me = (await admin('me')).id;
  assert.match(await admin.no('deleteUsers', { ids: [me] }), /chính mình/);
  await A.no('deleteUsers', { ids: [s1id] });
  await S['hs.mot'].no('deleteUsers', { ids: [s1id] });
  await S['hs.mot'].no('deletedUsers');
  // Quản trị viên bị khóa vẫn xóa được (không làm mất quản trị viên đang dùng duy nhất).
  const { pass } = await admin('createUser', { username: 'admin.phu', name: 'Admin Phụ', role: 'admin' });
  const aux = client(); await loginAs(aux, 'admin.phu', pass);
  const auxId = (await admin('users')).find(x => x.username === 'admin.phu').id;
  await admin('setUserStatus', { id: auxId, status: 'locked' });
  assert.equal((await admin('deleteUsers', { ids: [auxId] })).deleted.length, 1);
  assert.equal((await admin('users')).filter(x => x.role === 'admin').length, 1);
});

test('không xóa em đang làm bài thi; xóa khỏi lớp cũng chặn', async () => {
  await S['hs.hai']('login', { username: 'hs.hai', pass: P }); // phiên cũ mất khi khôi phục ở test trước
  const i = await S['hs.hai']('contestInfo', { code }), a = await S['hs.hai']('startAttempt', { set_id: i.sets[0].id, agree: true });
  const haiId = (await admin('users')).find(x => x.username === 'hs.hai').id;
  assert.match(await admin.no('deleteUsers', { ids: [haiId] }), /đang làm bài thi/);
  assert.match(await A.no('removeMember', { class_id: cls, user_id: haiId }), /đang làm bài thi/);
  await S['hs.hai']('submitAttempt', { id: a.id });
  assert.equal((await admin('deleteUsers', { ids: [haiId] })).deleted.length, 1);
  await admin('restoreUser', { id: haiId });
  await S['hs.hai']('login', { username: 'hs.hai', pass: P });
});

test('giáo viên còn lớp/đề phải chọn người nhận bàn giao', async () => {
  const gvA = (await admin('users')).find(x => x.username === 'gv.a').id;
  const gvB = (await admin('users')).find(x => x.username === 'gv.b').id;
  assert.match(await admin.no('deleteUsers', { ids: [gvA] }), /bàn giao/);
  assert.match(await admin.no('deleteUsers', { ids: [gvA], handoverTo: gvA }), /bàn giao/);
  assert.match(await admin.no('deleteUsers', { ids: [gvA], handoverTo: s1id }), /bàn giao/);
  const r = await admin('deleteUsers', { ids: [gvA], handoverTo: gvB });
  assert.equal(r.deleted.length, 1);
  assert.equal(r.handoverTo.id, gvB);
  assert.equal((await Bt('classDetail', { id: cls })).teacher, 'GV gv.b');
  assert.equal((await Bt('exam', { id: ex })).owner, gvB);
  // Khôi phục giáo viên: lớp/đề đã bàn giao thì ở lại với người nhận.
  await admin('restoreUser', { id: gvA });
  await A('login', { username: 'gv.a', pass: P });
  assert.equal((await Bt('classDetail', { id: cls })).teacher, 'GV gv.b');
});

test('giáo viên "Xóa khỏi lớp" không xóa tài khoản; giáo viên khác lớp bị từ chối', async () => {
  const sauId = (await admin('users')).find(x => x.username === 'hs.sau').id;
  // gv.b đang giữ lớp 10A1 sau bàn giao ở test trước.
  await Bt('removeMember', { class_id: cls, user_id: sauId });
  assert.equal((await Bt('classDetail', { id: cls })).students.some(x => x.id === sauId), false);
  assert.ok((await users(admin)).includes('hs.sau'));
  await S['hs.sau']('login', { username: 'hs.sau', pass: P });
  await S['hs.sau']('me');
  // gv.a không còn dạy lớp này → bị từ chối ở API.
  await A.no('removeMember', { class_id: cls, user_id: s1id });
  // Cho hs.sau vào lại lớp để các test sau còn dùng.
  await Bt('addMembers', { class_id: cls, names: ['hs.sau'] });
  assert.equal((await Bt('classDetail', { id: cls })).students.some(x => x.id === sauId), true);
});

test('khóa tài khoản: đăng xuất ngay, mở lại dùng được', async () => {
  const namId = (await admin('users')).find(x => x.username === 'hs.nam').id;
  await admin('setUserStatus', { id: namId, status: 'locked' });
  await S['hs.nam'].no('me');
  await client().no('login', { username: 'hs.nam', pass: P });
  await admin('setUserStatus', { id: namId, status: 'active' });
  await S['hs.nam']('login', { username: 'hs.nam', pass: P });
});

test('xóa vĩnh viễn: cần xác nhận lần nữa, xóa ảnh trên đĩa, giữ bài/điểm', async () => {
  // hs.bon tải 1 ảnh bài làm lên đĩa trước khi bị xóa.
  await S['hs.bon']('login', { username: 'hs.bon', pass: P }); // phiên cũ mất khi khôi phục ở test trước
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const up = await S['hs.bon']('upload?kind=img&name=anh-bai-lam.png', 0, { raw: png });
  assert.ok(existsSync(join(dir, 'files', up.id)));
  const bonId = (await admin('users')).find(x => x.username === 'hs.bon').id;
  await admin('deleteUsers', { ids: [bonId] });
  assert.match(await admin.no('purgeUser', { id: bonId }), /xác nhận/);
  const r = await admin('purgeUser', { id: bonId, confirm: true });
  assert.equal(r.filesRemoved, 1);
  assert.equal(existsSync(join(dir, 'files', up.id)), false);
  assert.equal((await admin('deletedUsers')).some(x => x.user_id === bonId), false);
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(bonId);
  assert.equal(u.name, 'Đã xóa'); assert.match(u.username, /^da-xoa-/); assert.equal(u.status, 'deleted');
  assert.equal(db.prepare('SELECT count(*) n FROM attempts WHERE user_id=?').get(bonId).n, 0); // hs.bon chưa làm bài nào
  // Tên đăng nhập cũ được cấp lại sau khi xóa vĩnh viễn.
  const { pass } = await admin('createUser', { username: 'hs.bon', name: 'Học Sinh Bốn Mới', role: 'student' });
  assert.equal(pass.length, 12);
});

test('quét thùng rác: báo trước 3 ngày, tự xóa sau 30 ngày', async () => {
  const namId = (await admin('users')).find(x => x.username === 'hs.nam').id;
  await admin('deleteUsers', { ids: [namId] });
  // Còn 2 ngày → báo trước cho quản trị viên (kích sweep qua classDetail).
  db.prepare('UPDATE deleted_users SET purge_at=? WHERE user_id=?').run(Date.now() + 2 * 864e5, namId);
  await Bt('classDetail', { id: cls });
  assert.ok(db.prepare("SELECT warned_at FROM deleted_users WHERE user_id=?").get(namId).warned_at);
  assert.ok(db.prepare("SELECT count(*) n FROM notices WHERE user_id=(SELECT id FROM users WHERE username='admin') AND kind='trash'").get().n >= 1);
  // Hết hạn → tự xóa vĩnh viễn ở lần sweep sau.
  db.prepare('UPDATE deleted_users SET purge_at=? WHERE user_id=?').run(Date.now() - 1000, namId);
  await Bt('classDetail', { id: cls });
  assert.equal(db.prepare('SELECT count(*) n FROM deleted_users WHERE user_id=?').get(namId).n, 0);
  assert.equal(db.prepare('SELECT name FROM users WHERE id=?').get(namId).name, 'Đã xóa');
});
