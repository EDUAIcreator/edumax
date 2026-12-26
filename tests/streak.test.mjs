import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 3900 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-streak-')); let srv, db, S;
process.env.DATA_DIR = dir;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client(), s1 = client(), s2 = client(), s3 = client(), s4 = client(), s5 = client(), s6 = client(), s7 = client(), s8 = client();
let cls, clsB, sid, ex, con, con2, con3, setId, u1, u2, u3, u4, u5, u6, u7, u8;
const vnToday = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const seedDay = (uid, day, source = 'attempt') => db.prepare(`INSERT OR IGNORE INTO streak_days(user_id,day,source,at) VALUES(?,?,?,?)`).run(uid, day, source, Date.now());
const Q = [...[1, 2, 3].map(i => ({ type: 'mc', text: 'Câu ' + i, options: ['a', 'b', 'c', 'd'], answer: i, explain: 'X' })), { type: 'tf', text: 'ds', options: ['1', '2', '3', '4'], answer: [true, true, false, false], explain: 'X' }, { type: 'short', text: 'n', answer: '3,14', explain: 'X' }];
const G = { mc: 6, tf: 3, short: 1 };
const mkStudent = async (c, username, name) => { const b = await A('bulkStudents', { class_id: cls, rows: [[username, name]], confirm: true }); const pass = b.rows[0].pass; await c('login', { username, pass }); await c('changePassword', { old: pass, pass: P }); return (await c('me')).id; };

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  S = await import('../server/streak.mjs');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await c('login', { username: n, pass }); await c('changePassword', { old: pass, pass: P }); }
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id; clsB = (await Bt('saveClass', { name: '12B1', grade: 12 })).id;
  const dA = await A('classDetail', { id: cls }), dB = await Bt('classDetail', { id: clsB });
  await s1('register', { username: 'hs.mot', name: 'Học Sinh Một', pass: P, code: dA.code }); await s1('login', { username: 'hs.mot', pass: P }); u1 = (await s1('me')).id;
  await s2('register', { username: 'hs.hai', name: 'Học Sinh Hai', pass: P }); const id2 = (await admin('users')).find(x => x.username === 'hs.hai').id; await admin('setUserStatus', { id: id2, status: 'active' }); await s2('login', { username: 'hs.hai', pass: P }); u2 = (await s2('me')).id; await A('addMembers', { class_id: cls, names: ['hs.hai'] });
  await s3('register', { username: 'hs.ba', name: 'Học Sinh Ba', pass: P, code: dB.code }); await s3('login', { username: 'hs.ba', pass: P }); u3 = (await s3('me')).id; await Bt('approveMember', { class_id: clsB, user_id: u3, ok: true });
  await A('approveMember', { class_id: cls, user_id: u1, ok: true });
  u4 = await mkStudent(s4, 'hs.bon', 'Học Sinh Bốn'); u5 = await mkStudent(s5, 'hs.nam', 'Học Sinh Năm'); u6 = await mkStudent(s6, 'hs.sau', 'Học Sinh Sáu'); u7 = await mkStudent(s7, 'hs.bay', 'Học Sinh Bảy'); u8 = await mkStudent(s8, 'hs.tam', 'Học Sinh Tám');
  sid = (await A('subjects')).find(x => x.name === 'Tin học').id;
  ex = await A('saveExam', { title: 'Đề 1', subject_id: sid, grade: 12, duration: 30, questions: Q, groups: G, status: 'ready' });
  await A('shareExam', { id: ex.id, kind: 'Luyện bài', scope: 'student', topic: 'Mạng' }); await admin('reviewExam', { id: ex.id, ok: true });
  con = (await A('createContest', { title: 'KT1', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  con2 = (await A('createContest', { title: 'KT2', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  con3 = (await A('createContest', { title: 'KT3', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  setId = db.prepare('SELECT id FROM sets WHERE contest_id=?').get(con).id;
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* ---------- Logic thuần: ngày, tuần, chuỗi ---------- */
test('ranh giới ngày Việt Nam: 23:59 và 00:01 là hai ngày', () => {
  assert.equal(S.vnDay(Date.parse('2026-12-31T16:59:00Z')), '2026-12-31');
  assert.equal(S.vnDay(Date.parse('2026-12-31T17:01:00Z')), '2027-01-01');
  assert.equal(S.vnDay(Date.parse('2026-12-31T16:59:00Z')), S.vnDay(Date.parse('2026-12-31T16:00:00Z')));
  assert.notEqual(S.vnDay(Date.parse('2026-12-31T16:59:00Z')), S.vnDay(Date.parse('2026-12-31T17:01:00Z')));
});
test('tuần tính từ thứ Hai, qua năm mới', () => {
  assert.equal(S.weekMonday('2026-12-26'), '2026-12-21'); // thứ Bảy 26/12
  assert.equal(S.weekMonday('2026-12-28'), '2026-12-28'); // thứ Hai
  assert.equal(S.weekMonday('2027-01-01'), '2026-12-28'); // thứ Sáu 01/01 vẫn thuộc tuần bắt đầu 28/12
  const days = new Set(['2026-12-30', '2026-12-31', '2027-01-01']);
  assert.equal(S.computeStreak(days, new Set(), '2027-01-01').current, 3);
});
test('chuỗi cơ bản, hôm nay chưa học vẫn còn đến hết ngày', () => {
  const days = new Set(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']);
  assert.deepEqual((({ current, longest, total }) => ({ current, longest, total }))(S.computeStreak(days, new Set(), '2026-12-25')), { current: 5, longest: 5, total: 5 });
  assert.equal(S.computeStreak(days, new Set(), '2026-12-26').current, 5); // thứ Bảy chưa học, chuỗi vẫn còn
});
test('ngày nghỉ tự động: nghỉ 1 ngày không đứt, nghỉ 2 ngày thì đứt', () => {
  const one = new Set(['2026-12-21', '2026-12-22', '2026-12-24', '2026-12-25']); // nghỉ thứ Tư
  assert.equal(S.computeStreak(one, new Set(), '2026-12-25').current, 4);
  const two = new Set(['2026-12-21', '2026-12-22', '2026-12-25']); // nghỉ thứ Tư + thứ Năm
  assert.equal(S.computeStreak(two, new Set(), '2026-12-25').current, 1);
  assert.equal(S.computeStreak(two, new Set(), '2026-12-25').longest, 2);
  // nghỉ cuối tuần: học thứ Hai–thứ Sáu, thứ Bảy + Chủ nhật nghỉ thì chuỗi vẫn còn đến hết Chủ nhật, đứt vào thứ Hai nếu không học
  const wknd = new Set(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']);
  assert.equal(S.computeStreak(wknd, new Set(), '2026-12-27').current, 5);
  assert.equal(S.computeStreak(wknd, new Set(), '2026-12-28').current, 0);
});
test('ngày nghỉ lớp không đứt chuỗi và không tốn ngày nghỉ tự động', () => {
  const days = new Set(['2026-12-21', '2026-12-22', '2026-12-25']);
  const br = new Set(['2026-12-23', '2026-12-24']); // nghỉ lễ thứ Tư, thứ Năm
  assert.equal(S.computeStreak(days, br, '2026-12-25').current, 3);
  // nghỉ lễ + 1 ngày nghỉ tự động trong cùng tuần vẫn giữ chuỗi
  const days2 = new Set(['2026-12-21', '2026-12-22', '2026-12-25']);
  const br2 = new Set(['2026-12-23']); // chỉ thứ Tư nghỉ lễ, thứ Năm nghỉ tự động
  assert.equal(S.computeStreak(days2, br2, '2026-12-25').current, 3);
});
test('đứt chuỗi vẫn giữ kỷ lục cũ', () => {
  const days = new Set(['2026-12-21', '2026-12-22', '2026-12-23']);
  const r = S.computeStreak(days, new Set(), '2026-12-26');
  assert.equal(r.current, 0); assert.equal(r.longest, 3); assert.equal(r.total, 3);
});
test('ô tuần và lịch 12 tuần', () => {
  const days = new Set(['2026-12-21', '2026-12-22', '2026-12-25']), br = new Set(['2026-12-23']);
  const w = S.weekCells(days, br, '2026-12-25', S.computeStreak(days, br, '2026-12-25').covered);
  assert.equal(w.length, 7); assert.equal(w[0].day, '2026-12-21'); assert.equal(w[0].status, 'studied'); assert.equal(w[2].status, 'break'); assert.equal(w[4].status, 'studied'); assert.equal(w[5].status, 'future');
  const cal = S.calendarWeeks(days, br, '2026-12-25', S.computeStreak(days, br, '2026-12-25').coveredAll, 12);
  assert.equal(cal.length, 12); assert.equal(cal[11].monday, '2026-12-21'); assert.equal(cal[11].days.length, 7);
});
test('không nhắc sau 21 giờ (giờ VN truyền vào)', () => {
  assert.equal(S.nextAction('khong-co', vnToday(), 21), null);
  assert.equal(S.nextAction('khong-co', vnToday(), 22), null);
  assert.equal(S.nextAction('khong-co', vnToday(), 20)?.kind, 'practice');
});

/* ---------- Luồng thật qua API ---------- */
test('nộp bài đủ 50% được tính ngày, dưới 50% không; hai bài cùng ngày chỉ tính một ngày', async () => {
  const m1 = await A('monitor', { id: con }), i1 = await s1('contestInfo', { code: m1.code }), a1 = await s1('startAttempt', { set_id: i1.sets[0].id, agree: true });
  const w1 = await s1('attempt', { id: a1.id });
  const ch1 = w1.questions.slice(0, 3).map(q => ({ id: q.id, t: 100, v: q.type === 'mc' ? Number(q.text.at(-1)) : null }));
  await s1('saveAttempt', { id: a1.id, changes: ch1 }); await s1('submitAttempt', { id: a1.id });
  // s1 luyện thêm một bài cùng ngày: vẫn chỉ tính một ngày
  const p = await s1('startPractice', { id: ex.id }), wp = await s1('attempt', { id: p.id });
  await s1('saveAttempt', { id: p.id, changes: wp.questions.map(q => ({ id: q.id, t: 100, v: q.type === 'mc' ? Number(q.text.at(-1)) : q.type === 'tf' ? [true, true, false, false] : '3,14' })) }); await s1('submitAttempt', { id: p.id });
  const st1 = await s1('streak');
  assert.equal(st1.studied, true); assert.equal(st1.current, 1); assert.equal(st1.total, 1); assert.equal(st1.state, 'alive');
  assert.ok(st1.week.some(c => c.status === 'studied')); assert.equal(st1.calendar.length, 12); assert.ok(Array.isArray(st1.badges));
  const i2 = await s2('contestInfo', { code: m1.code }), a2 = await s2('startAttempt', { set_id: i2.sets[0].id, agree: true });
  const w2 = await s2('attempt', { id: a2.id });
  await s2('saveAttempt', { id: a2.id, changes: w2.questions.slice(0, 2).map(q => ({ id: q.id, t: 100, v: Number(q.text.at(-1)) })) }); await s2('submitAttempt', { id: a2.id });
  const st2 = await s2('streak');
  assert.equal(st2.studied, false); assert.equal(st2.total, 0); assert.equal(st2.state, 'none');
});
test('bài hết giờ tự nộp đủ 50% vẫn tính ngày', async () => {
  const m = await A('monitor', { id: con2 }), i = await s2('contestInfo', { code: m.code }), a = await s2('startAttempt', { set_id: i.sets[0].id, agree: true });
  const w = await s2('attempt', { id: a.id });
  await s2('saveAttempt', { id: a.id, changes: w.questions.slice(0, 3).map(q => ({ id: q.id, t: 100, v: Number(q.text.at(-1)) })) });
  db.prepare('UPDATE attempts SET deadline=? WHERE id=?').run(Date.now() - 6e4, a.id);
  assert.ok((await s2('saveAttempt', { id: a.id, changes: [] })).submitted);
  assert.equal((await s2('result', { id: a.id })).reason, 'timeout');
  const st = await s2('streak'); assert.equal(st.studied, true); assert.equal(st.total, 1);
});
test('23:59 và 00:01 giờ Việt Nam rút ra thành hai ngày khác nhau', async () => {
  const m = await A('monitor', { id: con }), i = await s5('contestInfo', { code: m.code }), a = await s5('startAttempt', { set_id: i.sets[0].id, agree: true });
  const w = await s5('attempt', { id: a.id });
  await s5('saveAttempt', { id: a.id, changes: w.questions.slice(0, 3).map(q => ({ id: q.id, t: 100, v: Number(q.text.at(-1)) })) }); await s5('submitAttempt', { id: a.id });
  db.prepare('UPDATE attempts SET submitted=? WHERE id=?').run(Date.parse('2026-12-31T16:59:00Z'), a.id);
  db.prepare("DELETE FROM streak_days WHERE user_id=?").run(u5); await s5('streak');
  assert.ok(db.prepare("SELECT 1 FROM streak_days WHERE user_id=? AND day='2026-12-31'").get(u5));
  db.prepare('UPDATE attempts SET submitted=? WHERE id=?').run(Date.parse('2026-12-31T17:01:00Z'), a.id);
  await s5('streak');
  assert.ok(db.prepare("SELECT 1 FROM streak_days WHERE user_id=? AND day='2027-01-01'").get(u5));
  assert.equal(db.prepare("SELECT count(*) n FROM streak_days WHERE user_id=?").get(u5).n, 2);
});
test('ôn câu sai: đủ 5 câu đến hạn thì tính ngày; ôn 3/6 thì không; ít hơn 5 thì ôn hết là đủ', async () => {
  const q = JSON.stringify({ type: 'mc', text: 'Hỏi?', options: ['a', 'b'], answer: 0 }), k = JSON.stringify({ answer: 0 });
  const seed = (uid, n) => { for (let i = 0; i < n; i++) db.prepare(`INSERT INTO mistakes(id,user_id,qid,question,answer,due) VALUES(?,?,?,?,?,?)`).run('m-' + uid.slice(0, 4) + '-' + i + '-' + Date.now() % 100000, uid, 'q' + i, q, k, vnToday()); };
  seed(u3, 6);
  const list3 = (await s3('mistakes')).list.filter(x => x.ready);
  assert.equal(list3.length, 6);
  for (const m of list3.slice(0, 5)) await s3('answerMistake', { id: m.id, v: 0 });
  assert.equal((await s3('streak')).studied, true);
  // s6: ôn 3 trên 6 câu đến hạn -> chưa đủ
  seed(u6, 6);
  const list6 = db.prepare(`SELECT id FROM mistakes WHERE user_id=? AND due<=?`).all(u6, vnToday());
  assert.equal(list6.length, 6);
  for (const m of list6.slice(0, 3)) db.prepare(`INSERT INTO mistake_reviews(id,mistake_id,user_id,due,at,ok) VALUES(?,?,?,?,?,?)`).run('r-' + m.id, m.id, u6, vnToday(), Date.now(), 1);
  assert.equal((await s6('streak')).studied, false);
  // s7: chỉ có 3 câu đến hạn, ôn hết 3 là đủ
  seed(u7, 3);
  const list7 = db.prepare(`SELECT id FROM mistakes WHERE user_id=? AND due<=?`).all(u7, vnToday());
  for (const m of list7) db.prepare(`INSERT INTO mistake_reviews(id,mistake_id,user_id,due,at,ok) VALUES(?,?,?,?,?,?)`).run('r-' + m.id, m.id, u7, vnToday(), Date.now(), 1);
  assert.equal((await s7('streak')).studied, true);
});
test('ngày nghỉ tự động và nghỉ lễ của lớp, học sinh nhiều lớp', async () => {
  const mon = S.weekMonday(S.addDays(vnToday(), -7)); // thứ Hai tuần trước
  const seedWeek = (uid, days) => { for (const d of days) seedDay(uid, S.addDays(mon, d)); };
  seedWeek(u6, [0, 1, 2, 3, 4]); // thứ Hai–thứ Sáu tuần trước
  assert.equal((await s6('streak')).longest, 5);
  db.prepare('DELETE FROM streak_days WHERE user_id=?').run(u6);
  seedWeek(u6, [0, 1, 3, 4]); // nghỉ thứ Tư (1 ngày nghỉ tự động)
  assert.equal((await s6('streak')).longest, 4);
  db.prepare('DELETE FROM streak_days WHERE user_id=?').run(u6);
  seedWeek(u6, [0, 1, 4]); // nghỉ thứ Tư + thứ Năm
  assert.equal((await s6('streak')).longest, 2);
  // nghỉ lễ lớp A (thứ Tư, thứ Năm) áp cho s1 (học 2 lớp) nhưng không áp cho s3 (chỉ lớp B)
  await A('addMembers', { class_id: cls, names: ['hs.mot'] }); // s1 đã ở lớp A; thêm vào lớp B do Bt quản lý thì cần Bt
  await Bt('addMembers', { class_id: clsB, names: ['hs.mot'] });
  await A('saveBreak', { class_id: cls, start: S.addDays(mon, 2), end: S.addDays(mon, 3), label: 'Nghỉ lễ' });
  db.prepare('DELETE FROM streak_days WHERE user_id=?').run(u1); db.prepare('DELETE FROM streak_days WHERE user_id=?').run(u3);
  seedWeek(u1, [0, 1, 4]); seedWeek(u3, [0, 1, 4]);
  assert.equal((await s1('streak')).longest, 3); // nghỉ lễ bù 2 ngày
  assert.equal((await s3('streak')).longest, 2); // lớp B không có nghỉ lễ
  await A.no('saveBreak', { class_id: cls, start: S.addDays(mon, 3), end: S.addDays(mon, 2) });
  await Bt.no('saveBreak', { class_id: cls, start: S.addDays(mon, 2), end: S.addDays(mon, 3) });
});
test('giáo viên xóa kỳ thi thì chuỗi không mất', async () => {
  const m = await A('monitor', { id: con3 }), i = await s4('contestInfo', { code: m.code }), a = await s4('startAttempt', { set_id: i.sets[0].id, agree: true });
  const w = await s4('attempt', { id: a.id });
  await s4('saveAttempt', { id: a.id, changes: w.questions.slice(0, 3).map(q => ({ id: q.id, t: 100, v: Number(q.text.at(-1)) })) }); await s4('submitAttempt', { id: a.id });
  assert.equal((await s4('streak')).total, 1);
  await A('deleteContest', { id: con3 });
  assert.equal(db.prepare('SELECT count(*) n FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=?').get(con3).n, 0); // bài làm mất theo kỳ thi
  assert.equal(db.prepare('SELECT count(*) n FROM sets WHERE contest_id=?').get(con3).n, 0);
  const st = await s4('streak');
  assert.equal(st.total, 1); assert.equal(st.current, 1); assert.equal(st.studied, true);
});
test('riêng tư: học sinh khác và giáo viên lớp khác không xem được', async () => {
  await s2.no('studentStreak', { user_id: u1 });
  await Bt.no('studentStreak', { user_id: u2 }); // Bt không dạy lớp A của s2
  await s1.no('classStreaks', { class_id: cls });
  const r = await A('studentStreak', { user_id: u1 });
  assert.equal(r.student.username, 'hs.mot'); assert.ok('current' in r); assert.equal(r.next, null);
  await A.no('streak'); // giáo viên không có chuỗi của chính mình
  const cl = await A('classStreaks', { class_id: cls });
  assert.ok(cl.some(x => x.username === 'hs.mot')); assert.ok(cl.every(x => 'current' in x));
  assert.deepEqual(cl.map(x => x.name), [...cl.map(x => x.name)].sort((a, b) => a.localeCompare(b, 'vi'))); // sắp theo tên, không xếp hạng
});
test('huy hiệu: mốc 3 ngày, thuộc 50 câu sai, tiến bộ theo tuần', async () => {
  const mon = S.weekMonday(S.addDays(vnToday(), -7));
  for (const d of [0, 1, 2]) seedDay(u7, S.addDays(mon, d));
  let r = await s7('streak');
  assert.ok(r.badges.some(b => b.key === 'streak3')); assert.ok(r.newBadges.some(b => b.key === 'streak3'));
  r = await s7('streak'); assert.equal(r.newBadges.length, 0); // chỉ chúc mừng một lần
  for (let i = 0; i < 50; i++) db.prepare(`INSERT INTO mistakes(id,user_id,qid,question,answer,stage,mastered,due) VALUES(?,?,?,?,?,?,?,?)`).run('mm-' + i, u7, 'qq' + i, '{}', '{}', 5, 1, '2099-01-01');
  r = await s7('streak'); assert.ok(r.badges.some(b => b.key === 'master50'));
  // tuần trước trung bình 6, tuần này trung bình 8 -> huy hiệu tiến bộ
  const ins = db.prepare(`INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,score) VALUES(?,?,?,?,?,?,?,?)`);
  ins.run('at-1', setId, u7, 'contest', Date.now(), Date.now(), Date.parse(S.addDays(mon, 0) + 'T05:00:00Z'), 6);
  ins.run('at-2', setId, u7, 'contest', Date.now(), Date.now(), Date.parse(S.addDays(mon, 1) + 'T05:00:00Z'), 6);
  ins.run('at-3', setId, u7, 'contest', Date.now(), Date.now(), Date.parse(S.weekMonday(vnToday()) + 'T05:00:00Z'), 8);
  r = await s7('streak'); assert.ok(r.badges.some(b => b.key === 'weekup'));
  // s8: tuần này thấp hơn tuần trước -> không có huy hiệu tiến bộ
  ins.run('at-4', setId, u8, 'contest', Date.now(), Date.now(), Date.parse(S.addDays(mon, 0) + 'T05:00:00Z'), 8);
  ins.run('at-5', setId, u8, 'contest', Date.now(), Date.now(), Date.parse(S.weekMonday(vnToday()) + 'T05:00:00Z'), 6);
  r = await s8('streak'); assert.ok(!r.badges.some(b => b.key === 'weekup'));
});
test('móc Phòng code và ẩn thẻ', async () => {
  S.recordActivity(u8, 'code', 'bai-1'); // u8 chưa có ngày nào hôm nay nên ghi được dòng nguồn 'code'
  assert.ok(db.prepare("SELECT 1 FROM streak_days WHERE user_id=? AND day=? AND source='code'").get(u8, vnToday()));
  assert.equal((await s8('streak')).studied, true);
  await s8('streak'); // ensureDays chạy lại cũng không xóa dòng code
  assert.ok(db.prepare("SELECT 1 FROM streak_days WHERE user_id=? AND day=? AND source='code'").get(u8, vnToday()));
  await s1('setPrefs', { hideStreak: true });
  assert.equal((await s1('streak')).hidden, true);
  await s1('setPrefs', { theme: 1 }); // đổi bảng màu không làm mất lựa chọn ẩn thẻ
  assert.equal((await s1('streak')).hidden, true);
  assert.equal((await s1('me')).prefs.theme, 1);
  await s1('setPrefs', { hideStreak: false });
  assert.equal((await s1('streak')).hidden, false);
});
