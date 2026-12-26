// Trạng thái hoạt động & chuyên cần — phần 2+6 (cách ghi nhận + kỹ thuật).
// Chạy một file một mình: node --test tests/activity.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite'; import { createHash } from 'node:crypto';
const PORT = 4300 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-activity-')); let srv, db, Act;
process.env.DATA_DIR = dir;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client(), s1 = client(), s2 = client(), s3 = client(), anon = client();
let cls, clsB, sid, ex, con, setId, u1, u2, u3, u9, u10, u11;
const vnToday = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const vnDay = t => new Date(t + 7 * 36e5).toISOString().slice(0, 10);
const mkStudent = async (c, username, name) => { const b = await A('bulkStudents', { class_id: cls, rows: [[username, name]], confirm: true }); const pass = b.rows[0].pass; await c('login', { username, pass }); await c('changePassword', { old: pass, pass: P }); return (await c('me')).id; };
const H = t => createHash('sha256').update(t).digest('hex');

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  Act = await import('../server/activity.mjs');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await c('login', { username: n, pass }); await c('changePassword', { old: pass, pass: P }); }
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id; clsB = (await Bt('saveClass', { name: '12B1', grade: 12 })).id;
  u1 = await mkStudent(s1, 'hs.mot', 'Học Sinh Một'); u2 = await mkStudent(s2, 'hs.hai', 'Học Sinh Hai');
  const dB = await Bt('classDetail', { id: clsB });
  await s3('register', { username: 'hs.ba', name: 'Học Sinh Ba', pass: P, code: dB.code }); await s3('login', { username: 'hs.ba', pass: P }); u3 = (await s3('me')).id; await Bt('approveMember', { class_id: clsB, user_id: u3, ok: true });
  // u9: tạo tài khoản nhưng chưa từng đăng nhập -> "Chưa từng đăng nhập".
  u9 = (await A('bulkStudents', { class_id: cls, rows: [['hs.chin', 'Học Sinh Chín']], confirm: true }), db.prepare(`SELECT id FROM users WHERE username='hs.chin'`).get().id);
  // u10: chưa đăng nhập, chỉ có một bài đang làm dở -> không phải "Chưa từng đăng nhập".
  u10 = (await A('bulkStudents', { class_id: cls, rows: [['hs.muoi', 'Học Sinh Mười']], confirm: true }), db.prepare(`SELECT id FROM users WHERE username='hs.muoi'`).get().id);
  // u11: chưa đăng nhập, đã nộp bài 20 ngày trước -> "Lâu chưa vào", không phải "Chưa từng đăng nhập".
  u11 = (await A('bulkStudents', { class_id: cls, rows: [['hs.muoimot', 'Học Sinh Mười Một']], confirm: true }), db.prepare(`SELECT id FROM users WHERE username='hs.muoimot'`).get().id);
  sid = (await A('subjects')).find(x => x.name === 'Tin học').id;
  ex = await A('saveExam', { title: 'Đề 1', subject_id: sid, grade: 12, duration: 30, questions: [{ type: 'mc', text: 'Câu 1', options: ['a', 'b', 'c', 'd'], answer: 1, explain: 'X' }], groups: { mc: 10 }, status: 'ready' });
  await A('shareExam', { id: ex.id, kind: 'Luyện bài', scope: 'student', topic: 'Mạng' }); await admin('reviewExam', { id: ex.id, ok: true });
  con = (await A('createContest', { title: 'KT1', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  setId = db.prepare('SELECT id FROM sets WHERE contest_id=?').get(con).id;
  const qid = JSON.parse(db.prepare('SELECT content FROM sets WHERE id=?').get(setId).content)[0].id;
  const ord = JSON.stringify({ q: [qid] });
  db.prepare(`INSERT INTO attempts(id,set_id,user_id,kind,started,submitted,ord) VALUES(?,?,?,?,?,NULL,?)`).run('att-open-u2', setId, u2, 'contest', Date.now(), ord);
  db.prepare(`INSERT INTO attempts(id,set_id,user_id,kind,started,submitted,ord) VALUES(?,?,?,?,?,NULL,?)`).run('att-open-u10', setId, u10, 'contest', Date.now(), ord);
  db.prepare(`INSERT INTO attempts(id,set_id,user_id,kind,started,submitted,ord) VALUES(?,?,?,?,?,?,?)`).run('att-old-u11', setId, u11, 'contest', Date.now() - 20 * 864e5, Date.now() - 20 * 864e5, ord);
  // u3: lần đăng nhập cuối cách đây 8 ngày, không có hoạt động nào khác -> "Lâu chưa vào".
  db.prepare(`UPDATE activity_logins SET last_login=? WHERE user_id=?`).run(Date.now() - 8 * 864e5, u3);
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('không phụ thuộc chuỗi học tập: activity.mjs không import streak.mjs', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../server/activity.mjs', import.meta.url), 'utf8');
  assert.ok(!src.includes("from './streak.mjs'"), 'activity.mjs không được import streak.mjs (chuỗi chưa vào HEAD)');
  assert.ok(src.includes("from './golden.mjs'"), 'hàm ngày lấy từ golden.mjs (đã có trong HEAD)');
});
test('nhịp tim: lần đầu cộng 1 phút, nhịp trong 55 giây bị bỏ qua, nhịp sau 61 giây cộng tiếp', async () => {
  assert.deepEqual(await s1('activityPing', {}), { ok: true });
  assert.deepEqual(await s1('activityPing', {}), { ok: true, skipped: true }); // nhịp trong 55 giây: máy chủ nhận nhưng không cộng phút
  let row = db.prepare(`SELECT minutes FROM activity_days WHERE user_id=? AND day=?`).get(u1, vnToday());
  assert.equal(row.minutes, 1);
  assert.equal(Act.recordPing(u1, Date.now() + 61e3).skipped, undefined);
  row = db.prepare(`SELECT minutes FROM activity_days WHERE user_id=? AND day=?`).get(u1, vnToday());
  assert.equal(row.minutes, 2);
  assert.equal(Act.recordPing(u1, Date.now() + 62e3).skipped, true);
  assert.equal(db.prepare(`SELECT minutes FROM activity_days WHERE user_id=? AND day=?`).get(u1, vnToday()).minutes, 2);
});
test('số phút giả từ trình duyệt bị bỏ qua hoàn toàn', async () => {
  const before = db.prepare(`SELECT minutes FROM activity_days WHERE user_id=? AND day=?`).get(u2, vnToday())?.minutes || 0;
  await s2('activityPing', { minutes: 999, totalMinutes: 999 });
  assert.equal(db.prepare(`SELECT minutes FROM activity_days WHERE user_id=? AND day=?`).get(u2, vnToday()).minutes, before + 1);
});
test('giáo viên ping không tạo dòng hoạt động; chưa đăng nhập ping bị từ chối', async () => {
  assert.deepEqual(await A('activityPing', {}), { ok: true });
  assert.equal(db.prepare(`SELECT count(*) n FROM activity_days WHERE user_id=(SELECT id FROM users WHERE username='gv.a')`).get().n, 0);
  await anon.no('activityPing', {});
});
test('đăng nhập ghi lần đăng nhập (hook ở server/index.mjs)', () => {
  assert.ok(db.prepare(`SELECT last_login FROM activity_logins WHERE user_id=?`).get(u1).last_login > 0);
  assert.ok(db.prepare(`SELECT last_login FROM activity_logins WHERE user_id=?`).get(u2).last_login > 0);
});
test('trạng thái: đang hoạt động / đang làm bài / lâu chưa vào / chưa từng đăng nhập', async () => {
  const a = await A('classAttendance', { class_id: cls });
  const byId = Object.fromEntries(a.rows.map(r => [r.id, r]));
  assert.equal(byId[u1].status, 'active'); assert.equal(byId[u1].label, 'Đang hoạt động');
  assert.equal(byId[u2].status, 'doing'); assert.match(byId[u2].label, /^Đang làm bài: KT1/);
  assert.equal(byId[u9].status, 'never'); assert.equal(byId[u9].label, 'Chưa từng đăng nhập');
  assert.equal(byId[u10].status, 'unknown'); // có bài làm dở nhưng không còn mốc giờ nào
  assert.equal(byId[u11].status, 'idle'); assert.equal(byId[u11].label, 'Lâu chưa vào'); // từng nộp bài -> không phải "chưa từng đăng nhập"
  const b = await Bt('classAttendance', { class_id: clsB });
  assert.equal(b.rows.find(r => r.id === u3).status, 'idle');
  assert.equal(a.since, vnToday()); // "Bắt đầu ghi nhận từ ..." = ngày cài đặt (ngày chạy test)
});
test('phần 1 — presence trong classDetail/monitor: giáo viên thấy, học sinh không', async () => {
  const d = await A('classDetail', { id: cls });
  assert.equal(d.presence[u1].key, 'active');
  assert.equal(d.presence[u2].key, 'doing');
  assert.equal(d.presence[u9].key, 'never');
  assert.match(d.presence[u2].label, /^Đang làm bài: /);
  const m = await A('monitor', { id: con });
  assert.equal(m.presence[u1].key, 'active');
  assert.equal(m.presence[u2].key, 'doing');
  const ds = await s1('classDetail', { id: cls });
  assert.equal(ds.presence, undefined); // học sinh không thấy trạng thái của bạn khác
  await Bt.no('classDetail', { id: cls }); // giáo viên lớp khác bị từ chối
});
test('phần 3 — tab Chuyên cần: 4 số + từng dòng + chi tiết 30 ngày', async () => {
  const a = await A('classAttendance', { class_id: cls });
  assert.deepEqual(a.counts, { active: 2, today: 2, week7: 2, idle: 2 });
  assert.equal(a.rows.length, 5);
  const byId = Object.fromEntries(a.rows.map(r => [r.id, r]));
  assert.deepEqual((({ days7, days30, weekMin, done, assigned }) => ({ days7, days30, weekMin, done, assigned }))(byId[u1]), { days7: 1, days30: 1, weekMin: 2, done: 0, assigned: 1 });
  assert.deepEqual((({ days7, days30, weekMin, done, assigned }) => ({ days7, days30, weekMin, done, assigned }))(byId[u2]), { days7: 1, days30: 1, weekMin: 1, done: 0, assigned: 1 });
  assert.equal(byId[u11].days30, 1); // bài nộp 20 ngày trước vẫn tính ngày vào
  assert.equal(byId[u11].days7, 0);
  const det = await A('studentActivity', { user_id: u1 });
  assert.equal(det.month.length, 30);
  assert.equal(det.month.at(-1).minutes, 2); // hôm nay
  assert.equal(det.month.at(-1).level, 1);
  assert.equal(det.status, 'active');
  assert.equal(det.student.name, 'Học Sinh Một');
});
test('phần 3 — nhắc học: mỗi em tối đa 1 lần/ngày, có thông báo trong EduMax', async () => {
  const r1 = await A('activityNudge', { class_id: cls, user_ids: [u1, u9], text: 'Chào {ten}, vào ôn bài nhé!' });
  assert.deepEqual(r1, { sent: 2, skipped: 0 });
  const n1 = db.prepare(`SELECT body FROM notices WHERE user_id=? AND kind='pending'`).get(u1);
  assert.match(n1.body, /Chào Một, vào ôn bài nhé!/); // {ten} thay bằng tên gọi
  assert.equal(db.prepare(`SELECT count(*) n FROM notices WHERE user_id=? AND kind='pending'`).get(u9).n, 1);
  const r2 = await A('activityNudge', { class_id: cls, user_ids: [u1, u9], text: 'Nhắc lại' });
  assert.deepEqual(r2, { sent: 0, skipped: 2 }); // cùng ngày không gửi lại
  const r3 = await A('activityNudge', { class_id: cls, user_ids: [u3], text: 'Nhắc' });
  assert.deepEqual(r3, { sent: 0, skipped: 1 }); // u3 không ở lớp này
  await A.no('activityNudge', { class_id: cls, user_ids: [u1], text: '   ' }); // lời nhắc trống bị từ chối
  await Bt.no('activityNudge', { class_id: cls, user_ids: [u1], text: 'Nhắc' }); // giáo viên lớp khác bị từ chối
});
test('nhãn lần cuối bằng lời', () => {
  const t = Date.now();
  assert.equal(Act.relLabel(t - 30e3, t), 'Vừa xong');
  assert.equal(Act.relLabel(t - 20 * 60e3, t), '20 phút trước');
  assert.match(Act.relLabel(t - 26 * 36e5, t), /^Hôm qua \d{2}:\d{2}/);
  assert.equal(Act.relLabel(t - 3 * 864e5, t), '3 ngày trước');
});
test('tóm tắt 30 ngày gộp đúng phút và bài nộp', async () => {
  const d1 = vnDay(Date.now() - 2 * 864e5), d2 = vnDay(Date.now() - 864e5);
  db.prepare(`INSERT INTO activity_days(user_id,day,minutes,first_at,last_at) VALUES(?,?,12,?,?)`).run(u1, d1, Date.now() - 2 * 864e5, Date.now() - 2 * 864e5);
  db.prepare(`INSERT INTO activity_days(user_id,day,minutes,first_at,last_at) VALUES(?,?,7,?,?)`).run(u1, d2, Date.now() - 864e5, Date.now() - 864e5);
  const det = await A('studentActivity', { user_id: u1 });
  const byDay = Object.fromEntries(det.month.map(m => [m.day, m]));
  assert.equal(byDay[d1].minutes, 12); assert.equal(byDay[d2].minutes, 7);
  assert.ok(byDay[vnToday()].minutes >= 2);
  assert.equal(byDay[d1].level, 1); assert.equal(byDay[d2].level, 1);
  assert.equal(det.recent.length, 0); // chưa nộp bài nào
  assert.equal(det.status, 'active');
});
test('giữ 12 tháng: pruneActivity xóa ngày cũ hơn 365 ngày, giữ ngày mới', () => {
  const old = vnDay(Date.now() - 400 * 864e5), recent = vnDay(Date.now() - 10 * 864e5);
  db.prepare(`INSERT INTO activity_days(user_id,day,minutes,first_at,last_at) VALUES(?,?,5,?,?)`).run(u2, old, Date.now() - 400 * 864e5, Date.now() - 400 * 864e5);
  db.prepare(`INSERT INTO activity_days(user_id,day,minutes,first_at,last_at) VALUES(?,?,5,?,?)`).run(u2, recent, Date.now() - 10 * 864e5, Date.now() - 10 * 864e5);
  Act.pruneActivity();
  assert.equal(db.prepare(`SELECT count(*) n FROM activity_days WHERE user_id=? AND day=?`).get(u2, old).n, 0);
  assert.equal(db.prepare(`SELECT count(*) n FROM activity_days WHERE user_id=? AND day=?`).get(u2, recent).n, 1);
});
test('myActivity: học sinh xem được của mình, giáo viên không', async () => {
  const m = await s1('myActivity', {});
  assert.ok(m.today.minutes >= 2); assert.equal(m.since, vnToday()); assert.match(m.explain, /không cộng vào điểm/);
  await A.no('myActivity', {});
  await s1.no('classAttendance', { class_id: cls }); // học sinh không xem chuyên cần của lớp
  await Bt.no('classAttendance', { class_id: cls }); // giáo viên lớp khác bị từ chối
  await Bt.no('studentActivity', { user_id: u1 }); // giáo viên lớp khác không xem được học sinh lớp này
});
test('phần 4 — thẻ Cần quan tâm: từ 7 ngày chưa vào hoặc trễ từ 2 bài', async () => {
  // Kỳ thi 2 bộ đề đã đóng + kỳ thi 1 bộ đề đã đóng. u1 nộp đủ 2 bộ của kỳ
  // 2 bộ (chỉ trễ 1 bài ở kỳ 1 bộ) nên KHÔNG xuất hiện; các em khác trễ 2 bài.
  const ex2 = await A('saveExam', { title: 'Đề 2', subject_id: sid, grade: 12, duration: 30, questions: [{ type: 'mc', text: 'Câu 1', options: ['a', 'b', 'c', 'd'], answer: 1, explain: 'X' }], groups: { mc: 10 }, status: 'ready' });
  await A('shareExam', { id: ex2.id, kind: 'Luyện bài', scope: 'student', topic: 'Mạng' }); await admin('reviewExam', { id: ex2.id, ok: true });
  const con2 = (await A('createContest', { title: 'KT2b', class_id: cls, sets: [{ exam_id: ex.id }, { exam_id: ex2.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  const con3 = (await A('createContest', { title: 'KT3b', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  const sets2 = db.prepare(`SELECT id,content FROM sets WHERE contest_id=?`).all(con2);
  const ord2 = JSON.stringify({ q: [JSON.parse(sets2[0].content)[0].id] });
  for (const s of sets2) db.prepare(`INSERT INTO attempts(id,set_id,user_id,kind,started,submitted,ord,score) VALUES(?,?,?,?,?,?,?,8)`).run('att-u1-' + s.id, s.id, u1, 'contest', Date.now() - 36e5, Date.now() - 36e5, ord2);
  await A('closeContest', { id: con2 }); await A('closeContest', { id: con3 });
  const a = await A('teacherAttention', {});
  const byId = Object.fromEntries(a.list.map(r => [r.id, r]));
  assert.equal(byId[u1], undefined); // đang hoạt động, chỉ trễ 1 bài
  assert.match(byId[u2].reasons.join(' '), /Trễ 2 bài/); // đang làm bài nhưng trễ 2 bài
  assert.ok(byId[u9].reasons.join(' ').includes('Chưa từng đăng nhập') && byId[u9].reasons.join(' ').includes('Trễ 2 bài'));
  assert.match(byId[u11].reasons.join(' '), /Trễ 2 bài/);
  assert.equal(byId[u3], undefined); // u3 ở lớp khác, giáo viên A không thấy
  const b = await Bt('teacherAttention', {});
  assert.equal(b.list.find(r => r.id === u3)?.class_name, '12B1'); // giáo viên B chỉ thấy lớp mình
  assert.equal(b.list.find(r => r.id === u1), undefined);
  const adm = await admin('teacherAttention', {});
  assert.ok(adm.list.some(r => r.id === u3)); // quản trị viên thấy tất cả
  assert.ok(!JSON.stringify(a.list).includes('lười')); // không dùng từ "lười"
});
test('qua nửa đêm: nhịp trước và sau 00:00 VN vào hai ngày khác nhau', () => {
  const today = vnToday();
  const mid = Date.parse(today + 'T17:00:00Z'); // 00:00 VN ngày mai
  const before = db.prepare(`SELECT minutes FROM activity_days WHERE user_id=? AND day=?`).get(u2, today)?.minutes || 0;
  Act.recordPing(u2, mid - 60e3); // 23:59 VN hôm nay
  Act.recordPing(u2, mid + 60e3); // 00:01 VN ngày mai
  assert.equal(db.prepare(`SELECT minutes FROM activity_days WHERE user_id=? AND day=?`).get(u2, today).minutes, before + 1);
  const tomorrow = new Date(mid + 60e3 + 7 * 36e5).toISOString().slice(0, 10);
  assert.equal(db.prepare(`SELECT minutes FROM activity_days WHERE user_id=? AND day=?`).get(u2, tomorrow).minutes, 1);
});
test('em học hai lớp: hiện ở cả hai lớp, giáo viên mỗi lớp đều thấy', async () => {
  await Bt('addMembers', { class_id: clsB, names: ['hs.hai'] });
  const a = await A('classAttendance', { class_id: cls });
  const b = await Bt('classAttendance', { class_id: clsB });
  assert.ok(a.rows.some(r => r.id === u2));
  assert.ok(b.rows.some(r => r.id === u2));
  assert.equal(b.rows.find(r => r.id === u2).status, a.rows.find(r => r.id === u2).status);
});
test('500 em ping cùng lúc: đo thời gian thật, mỗi em đúng 1 phút', async () => {
  // Tạo 500 học sinh đã duyệt trực tiếp qua DB (một hash dùng chung — việc tạo
  // tài khoản đã có test riêng ở bulk-import; ở đây chỉ đo đường ping).
  const { hash } = await import('../server/auth.mjs');
  const pass = hash(P);
  const ins = db.prepare(`INSERT INTO users(id,username,name,role,status,pass,must_change,created) VALUES(?, ?, ?, 'student', 'active', ?, 0, ?)`);
  const ids = [];
  for (let i = 0; i < 500; i++) { const id = 'u-load-' + i; ins.run(id, `hs.load${i}`, `HS Load ${i}`, pass, Date.now()); ids.push(id); }
  const t0 = Date.now();
  const tokens = ids.map(id => { const tok = 'load-' + id; db.prepare(`INSERT INTO sessions VALUES(?,?,?,?)`).run(H(tok), id, Date.now(), Date.now() + 14 * 864e5); return tok; });
  const res = await Promise.all(tokens.map(tok => fetch(`${B}/api/activityPing`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: `edumax=${tok}` }, body: '{}' }).then(r => r.status)));
  const ms = Date.now() - t0;
  console.log(`  500 ping đồng thời: ${ms}ms, mã trạng thái ${[...new Set(res)].join(',')}`);
  assert.deepEqual([...new Set(res)], [200]);
  assert.equal(db.prepare(`SELECT count(*) n FROM activity_days WHERE day=? AND minutes=1 AND user_id LIKE 'u-load-%'`).get(vnToday()).n, 500);
  assert.ok(ms < 30000, `500 ping mất ${ms}ms — quá chậm`);
});
