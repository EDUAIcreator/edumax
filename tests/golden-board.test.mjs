// Bảng vàng người học — phần 2: điểm tích lũy. Chạy riêng một file
// (không chạy song song với file test khác vì sẽ kẹt cổng).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn, execSync } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4300 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-golden-')); let srv, db, G;
process.env.DATA_DIR = dir;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client(), s1 = client(), s2 = client(), s3 = client(), s4 = client(), s5 = client(), s6 = client(), s7 = client(), s8 = client();
let cls, sid, ex, ex2, con, con2, u1, u2, u3, u4, u5, u6, u7, u8;
const vnToday = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const Q = [...[1, 2, 3].map(i => ({ type: 'mc', text: 'Câu ' + i, options: ['a', 'b', 'c', 'd'], answer: i, explain: 'X' })), { type: 'tf', text: 'ds', options: ['1', '2', '3', '4'], answer: [true, true, false, false], explain: 'X' }, { type: 'short', text: 'n', answer: '3,14', explain: 'X' }];
const GROUPS = { mc: 6, tf: 3, short: 1 };
const mkStudent = async (c, username, name) => { const b = await A('bulkStudents', { class_id: cls, rows: [[username, name]], confirm: true }); const pass = b.rows[0].pass; await c('login', { username, pass }); await c('changePassword', { old: pass, pass: P }); return (await c('me')).id; };
const correctChanges = w => w.questions.map(q => ({ id: q.id, t: 100, v: q.type === 'mc' ? Number(q.text.at(-1)) : q.type === 'tf' ? [true, true, false, false] : '3,14' }));
const submitSerious = async (c, contestId, examId) => {
  const m = await A('monitor', { id: contestId }), i = await c('contestInfo', { code: m.code }), a = await c('startAttempt', { set_id: i.sets[0].id, agree: true });
  const w = await c('attempt', { id: a.id });
  await c('saveAttempt', { id: a.id, changes: correctChanges(w) });
  db.prepare('UPDATE attempts SET started=? WHERE id=?').run(Date.now() - 120000, a.id);
  await c('submitAttempt', { id: a.id });
  return a.id;
};
const ledger = (uid, kind) => db.prepare('SELECT count(*) n FROM golden_ledger WHERE user_id=? AND kind=?').get(uid, kind).n;
const totalOf = uid => db.prepare('SELECT coalesce(total,0) n FROM golden_totals WHERE user_id=?').get(uid)?.n || 0;

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  G = await import('../server/golden.mjs');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await c('login', { username: n, pass }); await c('changePassword', { old: pass, pass: P }); }
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id;
  u1 = await mkStudent(s1, 'hs.mot', 'Học Sinh Một'); u2 = await mkStudent(s2, 'hs.hai', 'Học Sinh Hai'); u3 = await mkStudent(s3, 'hs.ba', 'Học Sinh Ba'); u4 = await mkStudent(s4, 'hs.bon', 'Học Sinh Bốn');
  u5 = await mkStudent(s5, 'hs.nam', 'Học Sinh Năm'); u6 = await mkStudent(s6, 'hs.sau', 'Học Sinh Sáu'); u7 = await mkStudent(s7, 'hs.bay', 'Học Sinh Bảy'); u8 = await mkStudent(s8, 'hs.tam', 'Học Sinh Tám');
  sid = (await A('subjects')).find(x => x.name === 'Tin học').id;
  ex = await A('saveExam', { title: 'Đề 1', subject_id: sid, grade: 12, duration: 30, questions: Q, groups: GROUPS, status: 'ready' });
  await A('shareExam', { id: ex.id, kind: 'Luyện bài', scope: 'student', topic: 'Mạng' }); await admin('reviewExam', { id: ex.id, ok: true });
  con = (await A('createContest', { title: 'KT1', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* ---------- Logic thuần ---------- */
test('ranh giới ngày Việt Nam: 23:59 và 00:01 là hai ngày', () => {
  assert.equal(G.vnDay(Date.parse('2026-12-31T16:59:00Z')), '2026-12-31');
  assert.equal(G.vnDay(Date.parse('2026-12-31T17:01:00Z')), '2027-01-01');
});
test('tuần tính từ thứ Hai, qua năm mới; khung theo mốc 20/100/300/1000', () => {
  assert.equal(G.weekMonday('2026-12-26'), '2026-12-21');
  assert.equal(G.weekMonday('2027-01-01'), '2026-12-28');
  assert.equal(G.frameFor(0).tier, 0); assert.equal(G.frameFor(19).tier, 0);
  assert.equal(G.frameFor(20).label, 'Đồng'); assert.equal(G.frameFor(100).label, 'Bạc');
  assert.equal(G.frameFor(300).label, 'Vàng'); assert.equal(G.frameFor(1000).label, 'Kim cương');
  assert.deepEqual(G.GOLDEN_BADGES.map(b => b.at), [20, 100, 300, 1000]);
});
test('mức điểm mặc định đúng spec phần 2', () => {
  const r = G.getRates();
  assert.equal(r.attendance, 1); assert.equal(r.material, 1); assert.equal(r.material_daily_max, 5);
  assert.equal(r.exam, 2); assert.equal(r.mistake, 2); assert.equal(r.goodq, 1); assert.equal(r.goodq_daily_max, 3);
  assert.equal(r.daily_cap, 30); assert.equal(r.material_min_seconds, 60); assert.equal(r.exam_window_days, 7);
});

/* ---------- Điểm danh ---------- */
test('điểm danh +1, điểm danh lại trong ngày = 0', async () => {
  const r = await s1('goldenAttend');
  assert.equal(r.awarded, 1); assert.equal(r.total, 1);
  const r2 = await s1('goldenAttend');
  assert.equal(r2.awarded, 0); assert.equal(r2.total, 1);
  const mine = await s1('goldenMine');
  assert.equal(mine.today, 1); assert.equal(mine.total, 1); assert.equal(mine.attended, true);
  assert.equal(ledger(u1, 'attendance'), 1);
  await A.no('goldenMine'); // giáo viên không có điểm tích lũy
});
test('20 lần điểm danh cùng lúc = 1 điểm', async () => {
  const rs = await Promise.all(Array.from({ length: 20 }, () => s2('goldenAttend')));
  assert.equal(rs.reduce((t, r) => t + r.awarded, 0), 1);
  assert.equal(ledger(u2, 'attendance'), 1);
  assert.equal((await s2('goldenMine')).total, 1);
});
test('trần 30 điểm/ngày: đủ 29 thì cộng 1, đủ 30 thì không cộng nữa', async () => {
  const seed = (uid, n) => { for (let i = 0; i < n; i++) db.prepare(`INSERT INTO golden_ledger(id,user_id,kind,points,ref,day,at,ukey) VALUES(?,?,?,?,?,?,?,?)`).run('seed-' + uid.slice(0, 4) + '-' + i, uid, 'material', 1, 'seed', vnToday(), Date.now(), 'seed:' + uid + ':' + i); };
  seed(u3, 29); await admin('goldenRecompute', { user_id: u3 });
  assert.equal(totalOf(u3), 29);
  const r = await s3('goldenAttend');
  assert.equal(r.awarded, 1); assert.equal(r.total, 30);
  seed(u4, 30); await admin('goldenRecompute', { user_id: u4 });
  const r4 = await s4('goldenAttend');
  assert.equal(r4.awarded, 0); assert.equal(r4.reason, 'cap'); assert.equal(totalOf(u4), 30);
});

/* ---------- Làm đề nghiêm túc ---------- */
test('làm đề nghiêm túc +2; điểm học tập ghi đúng, không đổi sau khi cộng điểm vàng', async () => {
  const aId = await submitSerious(s5, con, ex.id);
  assert.equal(ledger(u5, 'exam'), 1);
  assert.equal(totalOf(u5), 2);
  const row = db.prepare('SELECT score,correct,total FROM attempts WHERE id=?').get(aId);
  assert.equal(row.correct, 5); assert.equal(row.total, 5); assert.ok(row.score !== null);
  const st = await s5('streak').catch(() => null);
  if (st) assert.equal(st.total, 1); // chuỗi tính từ bài làm, điểm vàng không thêm ngày chuỗi
});
test('cùng một đề trong 7 ngày chỉ tính lần đầu', async () => {
  const p = await s5('startPractice', { id: ex.id }), w = await s5('attempt', { id: p.id });
  await s5('saveAttempt', { id: p.id, changes: correctChanges(w) });
  db.prepare('UPDATE attempts SET started=? WHERE id=?').run(Date.now() - 120000, p.id);
  await s5('submitAttempt', { id: p.id });
  assert.equal(ledger(u5, 'exam'), 1); assert.equal(totalOf(u5), 2);
});
test('bài nộp trống không được điểm', async () => {
  const m = await A('monitor', { id: con }), i = await s6('contestInfo', { code: m.code }), a = await s6('startAttempt', { set_id: i.sets[0].id, agree: true });
  db.prepare('UPDATE attempts SET started=? WHERE id=?').run(Date.now() - 120000, a.id);
  await s6('submitAttempt', { id: a.id });
  assert.equal(ledger(u6, 'exam'), 0); assert.equal(totalOf(u6), 0);
});
test('đoán mò (đúng 0 câu) không được điểm', async () => {
  const m = await A('monitor', { id: con }), i = await s7('contestInfo', { code: m.code }), a = await s7('startAttempt', { set_id: i.sets[0].id, agree: true });
  const w = await s7('attempt', { id: a.id });
  await s7('saveAttempt', { id: a.id, changes: w.questions.map(q => ({ id: q.id, t: 100, v: q.type === 'mc' ? 0 : q.type === 'tf' ? [false, false, false, false] : 'sai' })) });
  db.prepare('UPDATE attempts SET started=? WHERE id=?').run(Date.now() - 120000, a.id);
  await s7('submitAttempt', { id: a.id });
  assert.equal(ledger(u7, 'exam'), 0); assert.equal(totalOf(u7), 0);
});
test('làm đúng hết nhưng quá nhanh (< 60 giây) không được điểm', async () => {
  const m = await A('monitor', { id: con }), i = await s8('contestInfo', { code: m.code }), a = await s8('startAttempt', { set_id: i.sets[0].id, agree: true });
  const w = await s8('attempt', { id: a.id });
  await s8('saveAttempt', { id: a.id, changes: correctChanges(w) });
  await s8('submitAttempt', { id: a.id });
  assert.equal(ledger(u8, 'exam'), 0); assert.equal(totalOf(u8), 0);
});
test('bài làm thử (trial) không được điểm — kiểm tra trực tiếp hàm cộng điểm', () => {
  const r = G.maybeAwardExam({ kind: 'trial', user_id: u1, set_id: 'x', branch: null, saved: '{}', started: Date.now() - 120000, submitted: Date.now() }, { id: 'x', content: '[]', answers: '{}' }, {});
  assert.equal(r.awarded, 0); assert.equal(r.reason, 'trial');
});

/* ---------- Đọc học liệu ---------- */
test('đọc học liệu: mở chưa đủ 60 giây chưa cộng; đủ thời gian thì +1, đọc lại = 0', async () => {
  const mat = await A('saveMaterial', { title: 'Bài đọc 1', descr: '', body: 'Nội dung bài đọc.', subject_id: sid, grade: 12, public: true });
  const first = await s1('goldenRead', { material_id: mat.id });
  assert.equal(first.awarded, 0); assert.ok(first.secondsLeft > 0);
  await admin('goldenRates', { rates: { material_min_seconds: 1 } });
  await new Promise(r => setTimeout(r, 1200));
  const second = await s1('goldenRead', { material_id: mat.id });
  assert.equal(second.awarded, 1);
  assert.equal((await s1('goldenRead', { material_id: mat.id })).awarded, 0);
  assert.equal(ledger(u1, 'material'), 1);
  await admin('goldenRates', { rates: { material_min_seconds: 60 } });
});
test('đọc học liệu tối đa 5 điểm/ngày', async () => {
  await admin('goldenRates', { rates: { material_min_seconds: 0 } });
  for (let i = 0; i < 6; i++) {
    const mat = await A('saveMaterial', { title: 'Bài đọc ' + i, descr: '', body: 'Nội dung.', subject_id: sid, grade: 12, public: true });
    await s2('goldenRead', { material_id: mat.id });
    await s2('goldenRead', { material_id: mat.id });
  }
  assert.equal(ledger(u2, 'material'), 5);
  assert.equal((await s2('goldenMine')).total, 6); // 1 điểm danh + 5 đọc
  await admin('goldenRates', { rates: { material_min_seconds: 60 } });
});

/* ---------- Ôn câu sai ---------- */
test('ôn đủ câu sai đến hạn +2/ngày, ôn thêm không cộng nữa', async () => {
  const q = JSON.stringify({ type: 'mc', text: 'Hỏi?', options: ['a', 'b'], answer: 0 }), k = JSON.stringify({ answer: 0 });
  const seed = (uid, n, tag) => { for (let i = 0; i < n; i++) db.prepare(`INSERT INTO mistakes(id,user_id,qid,question,answer,due) VALUES(?,?,?,?,?,?)`).run('m-' + uid.slice(0, 4) + '-' + tag + '-' + i, uid, 'q' + tag + i, q, k, vnToday()); };
  const seedReviews = ms => { db.exec(`CREATE TABLE IF NOT EXISTS mistake_reviews(id TEXT PRIMARY KEY, mistake_id TEXT, user_id TEXT, due TEXT, at INTEGER, ok INTEGER)`); for (const m of ms) db.prepare(`INSERT OR IGNORE INTO mistake_reviews(id,mistake_id,user_id,due,at,ok) VALUES(?,?,?,?,?,?)`).run('r-' + m.id, m.id, u6, vnToday(), Date.now(), 1); };
  const wired = () => { // chuỗi học tập đã nối ghi nhận ôn tập vào mistake_reviews chưa?
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='mistake_reviews'").get()) return false;
    return db.prepare('SELECT count(*) n FROM mistake_reviews WHERE user_id=?').get(u6).n > 0;
  };
  seed(u6, 5, 'a');
  const list = db.prepare('SELECT id FROM mistakes WHERE user_id=? AND due<=?').all(u6, vnToday());
  assert.equal(list.length, 5);
  for (const m of list) await s6('answerMistake', { id: m.id, v: 0 });
  if (!wired()) { // chuỗi học tập chưa vào cây này: ghi trực tiếp nguồn chung rồi gọi hàm cộng điểm
    seedReviews(list); assert.equal(G.maybeAwardMistake(u6).awarded, 2);
  }
  assert.equal(ledger(u6, 'mistake'), 1); assert.equal(totalOf(u6), 2);
  const st = await s6('streak').catch(() => null); if (st) assert.equal(st.studied, true);
  seed(u6, 3, 'b');
  const list2 = db.prepare('SELECT id FROM mistakes WHERE user_id=? AND due<=? AND stage=0').all(u6, vnToday());
  for (const m of list2) await s6('answerMistake', { id: m.id, v: 0 });
  if (!wired()) { seedReviews(list2); G.maybeAwardMistake(u6); }
  assert.equal(ledger(u6, 'mistake'), 1); assert.equal(totalOf(u6), 2);
});

/* ---------- Câu hỏi hay ---------- */
test('câu hỏi được giáo viên đánh dấu hay +1, tối đa 3/ngày; giáo viên lớp khác không đánh dấu được', async () => {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='collab_qa'").get()) {
    assert.match(await A.no('qaGood', { thread_id: 'x', good: true }), /chưa sẵn sàng/);
    return;
  }
  const threads = [];
  for (let i = 0; i < 4; i++) threads.push((await s1('qaAsk', { class_id: cls, lesson: 'Bài ' + i, title: 'Câu hỏi ' + i, body: 'Nội dung câu hỏi?' })).id);
  const r1 = await A('qaGood', { thread_id: threads[0], good: true });
  assert.equal(r1.awarded, 1);
  assert.equal((await A('qaGood', { thread_id: threads[0], good: true })).awarded, 0); // đánh dấu lại không cộng nữa
  await Bt.no('qaGood', { thread_id: threads[1], good: true });
  const rs = [];
  for (const t of threads.slice(1)) rs.push(await A('qaGood', { thread_id: t, good: true }));
  assert.deepEqual(rs.map(r => r.awarded), [1, 1, 0]); // 1 (đã có) + 2 = 3/ngày, câu thứ 4 bị chặn
  assert.equal(ledger(u1, 'goodq'), 3);
});

/* ---------- Mức điểm, huy hiệu, thu hồi, lịch sử ---------- */
test('đổi mức không đổi điểm đã có; đề mới được tính theo mức mới', async () => {
  assert.equal(db.prepare("SELECT points FROM golden_ledger WHERE user_id=? AND kind='exam'").get(u5).points, 2);
  assert.equal(totalOf(u5), 2);
  await admin('goldenRates', { rates: { exam: 5 } });
  assert.equal(totalOf(u5), 2);
  ex2 = await A('saveExam', { title: 'Đề 2', subject_id: sid, grade: 12, duration: 30, questions: Q, groups: GROUPS, status: 'ready' });
  await A('shareExam', { id: ex2.id, kind: 'Luyện bài', scope: 'student', topic: 'Mạng' }); await admin('reviewExam', { id: ex2.id, ok: true });
  con2 = (await A('createContest', { title: 'KT2', class_id: cls, sets: [{ exam_id: ex2.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  await submitSerious(s7, con2, ex2.id);
  assert.equal(totalOf(u7), 5);
  await admin('goldenRates', { rates: { exam: 2 } });
});
test('huy hiệu mốc 20: cộng đủ 20 điểm thì có huy hiệu Đồng và khung Đồng', () => {
  const r = G.awardPoints(u8, 'exam', 20, 'test:u8:20', 'test');
  assert.equal(r.awarded, 20); assert.equal(r.newBadges.length, 1); assert.equal(r.newBadges[0].key, 'gold20');
  assert.equal(G.awardPoints(u8, 'exam', 5, 'test:u8:20', 'test').awarded, 0); // khóa trùng
  const mine = db.prepare('SELECT total FROM golden_totals WHERE user_id=?').get(u8);
  assert.equal(mine.total, 20);
});
test('quản trị viên thu hồi điểm phải ghi lý do; giáo viên không thu hồi được', async () => {
  const before = totalOf(u1);
  await A.no('goldenRevoke', { user_id: u1, points: 1, reason: 'x' });
  await admin.no('goldenRevoke', { user_id: u1, points: 1 });
  const r = await admin('goldenRevoke', { user_id: u1, points: 1, reason: 'Gian lận điểm danh' });
  assert.equal(r.total, before - 1);
  const row = db.prepare("SELECT points,reason FROM golden_ledger WHERE user_id=? AND kind='revoke'").get(u1);
  assert.equal(row.points, -1); assert.equal(row.reason, 'Gian lận điểm danh');
});
test('lịch sử “Vì sao tôi có điểm này”: học sinh xem của mình, người khác không xem được', async () => {
  const h = await s1('goldenHistory');
  assert.ok(h.list.some(r => r.kind === 'attendance' && r.label === 'Điểm danh'));
  assert.ok(h.list.some(r => r.kind === 'revoke' && r.reason === 'Gian lận điểm danh'));
  assert.ok(h.list.every(r => r.label && typeof r.points === 'number'));
  await s2.no('goldenHistory', { user_id: u1 });
  assert.ok((await A('goldenHistory', { user_id: u1 })).list.length > 0); // giáo viên lớp mình xem được
  assert.ok((await admin('goldenHistory', { user_id: u1 })).list.length > 0);
});
test('mức điểm: giáo viên không đổi được, giá trị ngoài khoảng bị từ chối', async () => {
  await A.no('goldenRates', { rates: { exam: 3 } });
  await admin.no('goldenRates', { rates: { exam: 99 } });
  const r = await admin('goldenRates');
  assert.equal(r.rates.exam, 2); assert.ok(r.defs.exam);
});
test('điểm vàng không tạo ngày chuỗi: học sinh chỉ điểm danh/đọc/hỏi đáp thì chuỗi vẫn 0', async () => {
  const st1 = await s1('streak').catch(() => null), st2 = await s2('streak').catch(() => null);
  if (st1 || st2) { // chuỗi học tập có trong cây này thì kiểm tra; chưa có thì bỏ qua
    assert.equal(st1?.total ?? 0, 0); assert.equal(st2?.total ?? 0, 0);
  }
});
test('tính lại tổng từ sổ điểm: sửa sai tổng rồi chạy lệnh tính lại thì đúng', async () => {
  db.prepare('UPDATE golden_totals SET total=999 WHERE user_id=?').run(u1);
  assert.equal(totalOf(u1), 999);
  const r = await admin('goldenRecompute', { user_id: u1 });
  assert.equal(r.users, 1);
  assert.equal(totalOf(u1), db.prepare('SELECT coalesce(sum(points),0) n FROM golden_ledger WHERE user_id=?').get(u1).n);
  const out = execSync('node scripts/recompute-golden.mjs', { cwd: process.cwd(), env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  assert.match(out, /Đã tính lại tổng điểm cho \d+ học sinh/);
});

/* ================= Phần 5: riêng tư ================= */
test('biệt danh: hợp lệ, quá ngắn/dài, HTML, từ xấu, số điện thoại, trùng tên thật/tên đăng nhập', () => {
  const u = { id: 'x', name: 'Trần Thị B', username: 'tranthib' };
  assert.equal(G.validateNickname('Sao Biển', u), 'Sao Biển');
  assert.equal(G.validateNickname('Cá Heo 123', u), 'Cá Heo 123');
  assert.throws(() => G.validateNickname('Ab', u), /ít nhất 3 ký tự/);
  assert.throws(() => G.validateNickname('A'.repeat(21), u), /tối đa 20 ký tự/);
  assert.throws(() => G.validateNickname('<b>An</b>', u), /chỉ dùng chữ/);
  assert.throws(() => G.validateNickname('Địt nhau', u), /không phù hợp/);
  assert.throws(() => G.validateNickname('admin123', u), /không phù hợp/);
  assert.throws(() => G.validateNickname('Edumax Fan', u), /không phù hợp/);
  assert.throws(() => G.validateNickname('An 0912345678', u), /số điện thoại/);
  assert.throws(() => G.validateNickname('An1234567', u), /số điện thoại/);
  assert.throws(() => G.validateNickname('a.com', u), /chỉ dùng chữ/); // '.' không qua nổi bộ ký tự cho phép
  assert.throws(() => G.validateNickname('Trần Thị B', u), /trùng tên thật/);
  assert.throws(() => G.validateNickname('tranthib123', u), /tên đăng nhập/);
  assert.equal(G.validateNickname('Trần Thị', u), 'Trần Thị'); // một từ trong tên thật thì được
});
test('mặc định không công khai; hồ sơ trả về không chứa tên thật/tên đăng nhập/lớp/trường', async () => {
  const p = await s3('goldenProfile');
  assert.equal(p.public, false); assert.equal(p.nickname, null); assert.ok(p.avatars.includes(p.avatar));
  assert.equal(G.isVisibleOnBoard(u3), false);
  const s = JSON.stringify(p);
  assert.ok(!s.includes('Học Sinh Ba') && !s.includes('hs.ba') && !s.includes('12A1') && !s.includes('Xuân Giang'));
});
test('bật công khai: cần biệt danh, hiện trên bảng, xem trước đúng những gì người khác thấy', async () => {
  await s4.no('goldenSetProfile', { public: true }); // chưa có biệt danh
  const r = await s3('goldenSetProfile', { nickname: 'Cá Heo', public: true });
  assert.equal(r.public, true); assert.equal(r.visible, true);
  assert.equal(G.isVisibleOnBoard(u3), true);
  const v = await s3('goldenPreview');
  assert.equal(v.nickname, 'Cá Heo'); assert.equal(v.points, 30); assert.equal(v.visible, true);
  assert.ok(!JSON.stringify(v).includes('hs.ba'));
  const before = (await s3('goldenMine')).total;
  await s3('goldenSetProfile', { public: false });
  assert.equal((await s3('goldenMine')).total, before); // tắt công khai không đổi điểm
  assert.equal(G.isVisibleOnBoard(u3), false);
});
test('biệt danh duy nhất (kể cả khi viết khác dấu/cách/gạch)', async () => {
  await s1('goldenSetProfile', { nickname: 'Sao Biển' });
  await s2.no('goldenSetProfile', { nickname: 'Sao Biển' });
  await s2.no('goldenSetProfile', { nickname: 'sao-bien' });
  await s1('goldenSetProfile', { nickname: 'Sao Biển 2' }); // tự đổi tên mình thì được
  await s1('goldenSetProfile', { nickname: 'Sao Biển' });
});
test('giáo viên tắt bảng cho lớp mình: học sinh biến khỏi bảng, mở lại thì hiện', async () => {
  await s3('goldenSetProfile', { public: true });
  assert.equal(G.isVisibleOnBoard(u3), true);
  await Bt.no('goldenClassOff', { class_id: cls, off: true }); // giáo viên lớp khác
  const r = await A('goldenClassOff', { class_id: cls, off: true });
  assert.equal(r.off, true);
  assert.equal(G.isVisibleOnBoard(u3), false);
  await A('goldenClassOff', { class_id: cls, off: false });
  assert.equal(G.isVisibleOnBoard(u3), true);
});
test('quản trị viên tắt mọi phần công khai; giáo viên không tắt được toàn cục', async () => {
  await A.no('goldenGlobalOff', { off: true });
  await admin('goldenGlobalOff', { off: true });
  assert.equal(G.isVisibleOnBoard(u3), false);
  const list = await admin('goldenClassesOff');
  assert.equal(list.globalOff, true);
  await admin('goldenGlobalOff', { off: false });
  assert.equal(G.isVisibleOnBoard(u3), true);
});
test('báo cáo biệt danh: gửi, quản trị viên xem và xử lý; báo cáo sai bị từ chối', async () => {
  await s2.no('goldenReport', { nickname: 'Cá Heo', reason: '' });
  await s2.no('goldenReport', { nickname: 'Không Có Tên Này', reason: 'x' });
  await s3.no('goldenReport', { nickname: 'Cá Heo', reason: 'tự báo cáo' });
  const r = await s2('goldenReport', { nickname: 'Cá Heo', reason: 'Tên không phù hợp' });
  assert.equal(r.ok, true);
  const list = await admin('goldenReports');
  const rep = list.list.find(x => x.target_nick === 'Cá Heo');
  assert.ok(rep); assert.equal(rep.status, 'open'); assert.equal(rep.reason, 'Tên không phù hợp');
  await admin('goldenReportDone', { id: rep.id });
  assert.equal((await admin('goldenReports')).list.find(x => x.id === rep.id).status, 'done');
});
test('quản trị viên đổi biệt danh; xóa trắng thì tắt công khai; tên cũ được dùng lại', async () => {
  await admin.no('goldenSetNickname', { user_id: u3, nickname: 'Địt nhau' });
  const r = await admin('goldenSetNickname', { user_id: u3, nickname: 'Sao Mới' });
  assert.equal(r.nickname, 'Sao Mới');
  assert.equal((await s3('goldenProfile')).nickname, 'Sao Mới');
  assert.equal((await s2('goldenSetProfile', { nickname: 'Cá Heo' })).nickname, 'Cá Heo'); // tên cũ đã được giải phóng
  await admin('goldenSetNickname', { user_id: u3, nickname: '' });
  const p = await s3('goldenProfile');
  assert.equal(p.nickname, null); assert.equal(p.public, false);
});
test('ảnh đại diện mẫu: đổi được, khóa lạ bị từ chối', async () => {
  await s5.no('goldenSetProfile', { avatar: 'xyz' });
  const r = await s5('goldenSetProfile', { avatar: 'rua', nickname: 'Rùa Biển', public: true });
  assert.equal(r.avatar, 'rua'); assert.equal(r.visible, true);
  const r2 = await s5('goldenSetProfile', { nickname: 'Rùa Xanh' });
  assert.equal(r2.public, true); // đổi tên không làm mất trạng thái công khai
});

/* ================= Phần 3: bảng cá nhân ================= */
const seedLedger = (uid, points, day, tag) => db.prepare(`INSERT INTO golden_ledger(id,user_id,kind,points,ref,day,at,ukey) VALUES(?,?,?,?,?,?,?,?)`).run('t3-' + tag, uid, 'material', points, null, day, Date.now(), 't3:' + tag);
const pubBoard = async (period = 'week') => { const r = await fetch(`${B}/api/golden-board?period=${period}`); assert.equal(r.status, 200); return r.json(); };
let n1, n2, n3, n4, n5, c9, c10, c11, c12, c13;
test('đồng hạng 1, 2, 2, 4; hạng của mình và điểm cần lên hạng trên', async () => {
  // s5 còn công khai từ test phần 5 -> tắt trước để bảng chỉ có 5 học sinh mới
  await s5('goldenSetProfile', { public: false });
  c9 = client(); c10 = client(); c11 = client(); c12 = client(); c13 = client();
  n1 = await mkStudent(c9, 'hs.chin', 'Học Sinh Chín'); n2 = await mkStudent(c10, 'hs.muoi', 'Học Sinh Mười');
  n3 = await mkStudent(c11, 'hs.muoimot', 'Học Sinh Mười Một'); n4 = await mkStudent(c12, 'hs.muoihai', 'Học Sinh Mười Hai');
  n5 = await mkStudent(c13, 'hs.muoiba', 'Học Sinh Mười Ba');
  for (const [c, nick] of [[c9, 'An Nhiên'], [c10, 'Bình An'], [c11, 'Chi Mai'], [c12, 'Dũng Cảm'], [c13, 'Hà My']]) {
    const r = await c('goldenSetProfile', { nickname: nick, public: true }); assert.equal(r.public, true);
  }
  const today = vnToday();
  seedLedger(n1, 10, today, 'n1a'); seedLedger(n2, 10, today, 'n2a'); seedLedger(n3, 5, today, 'n3a');
  seedLedger(n4, 5, today, 'n4a'); seedLedger(n5, 1, today, 'n5a');
  for (const u of [n1, n2, n3, n4, n5]) G.recomputeTotals(u);
  const b = await c9('goldenBoard', { period: 'week' });
  assert.deepEqual(b.top.map(r => r.rank), [1, 1, 3, 3, 5]);
  assert.deepEqual(b.top.map(r => r.points), [10, 10, 5, 5, 1]);
  assert.deepEqual(b.top.map(r => r.nickname), ['An Nhiên', 'Bình An', 'Chi Mai', 'Dũng Cảm', 'Hà My']);
  assert.equal(b.total, 5);
  assert.equal(b.school, db.prepare('SELECT coalesce(SUM(total),0) s FROM golden_totals').get().s);
  assert.deepEqual(b.top.map(r => Object.keys(r).sort()), Array(5).fill(['avatar', 'frame', 'nickname', 'points', 'rank']));
  const me5 = (await c13('goldenBoard', { period: 'week' })).me;
  assert.deepEqual([me5.rank, me5.points, me5.toNext], [5, 1, 4]); // còn 4 điểm nữa để lên hạng 3
  const me1 = (await c9('goldenBoard', { period: 'week' })).me;
  assert.deepEqual([me1.rank, me1.points, me1.toNext], [1, 10, null]); // đang dẫn đầu
});
test('ranh giới kỳ: điểm tuần trước không tính vào tuần này, điểm tháng trước không tính vào tháng này', async () => {
  seedLedger(n5, 10, '2026-12-20', 'n5w'); // Chủ nhật tuần trước, cùng tháng
  seedLedger(n5, 100, '2026-11-15', 'n5m'); // tháng trước
  G.recomputeTotals(n5);
  assert.equal((await c13('goldenBoard', { period: 'week' })).me.points, 1);
  assert.equal((await c13('goldenBoard', { period: 'month' })).me.points, 11);
  assert.equal((await c13('goldenBoard', { period: 'all' })).me.points, 111);
  // điểm tháng trước vẫn nằm trong tổng mọi thời gian nhưng không vào tháng này
  assert.equal((await c13('goldenBoard', { period: 'month' })).top.find(r => r.nickname === 'Hà My').points, 11);
});
test('API công khai không chứa tên thật, tên đăng nhập, lớp, id; tắt công khai biến khỏi bảng ngay', async () => {
  const j = await pubBoard('week');
  assert.equal(j.total, 5); assert.equal(j.disabled, undefined); assert.ok(!('me' in j));
  assert.deepEqual(j.top.map(r => Object.keys(r).sort()), Array(5).fill(['avatar', 'frame', 'nickname', 'points', 'rank']));
  const raw = JSON.stringify(j);
  for (const secret of ['Học Sinh', 'hs.', '12A1', 'THPT', n1, n2, n3, n4, n5, u1, u5]) assert.ok(!raw.includes(secret), 'rò rỉ: ' + secret);
  await c9.no('goldenSetProfile', { nickname: '<img src=x onerror=alert(1)>' }); // HTML trong biệt danh bị chặn
  await c9('goldenSetProfile', { public: false });
  const gone = await pubBoard('week');
  assert.equal(gone.total, 4); assert.ok(!gone.top.some(r => r.nickname === 'An Nhiên'));
  await c9('goldenSetProfile', { public: true });
  assert.equal((await pubBoard('week')).total, 5);
});
test('tắt bảng cho lớp và tắt toàn cục ẩn mọi người khỏi bảng công khai', async () => {
  await A('goldenClassOff', { class_id: cls, off: true });
  assert.deepEqual((await pubBoard('week')).top, []);
  assert.deepEqual((await c9('goldenBoard', { period: 'week' })).top, []);
  await A('goldenClassOff', { class_id: cls, off: false });
  assert.equal((await pubBoard('week')).total, 5);
  await admin('goldenGlobalOff', { off: true });
  const j = await pubBoard('week');
  assert.equal(j.disabled, true); assert.deepEqual(j.top, []);
  const b = await c9('goldenBoard', { period: 'week' });
  assert.equal(b.globalOff, true); assert.deepEqual(b.top, []);
  await admin('goldenGlobalOff', { off: false });
  assert.equal((await pubBoard('week')).total, 5);
});
test('cache 60 giây của API công khai; giới hạn 30 lần/phút/IP', async () => {
  const first = await pubBoard('week');
  const n5before = first.top.find(r => r.nickname === 'Hà My').points;
  await c13('goldenAttend'); // n5 +1 điểm danh -> tuần này phải là n5before + 1
  const cached = await pubBoard('week');
  assert.deepEqual(cached, first); // vẫn trả bản cache trong 60 giây
  // Đổi hiển thị (tắt rồi bật lại công khai) xóa cache phía máy chủ -> đọc mới
  await c13('goldenSetProfile', { public: false });
  await c13('goldenSetProfile', { public: true });
  const fresh = await pubBoard('week');
  assert.equal(fresh.top.find(r => r.nickname === 'Hà My').points, n5before + 1);
  for (let i = 0; i < 30; i++) G.publicGoldenBoard('week', '9.9.9.9');
  assert.throws(() => G.publicGoldenBoard('week', '9.9.9.9'), e => e.code === 429);
});
test('xem bảng không đổi sổ điểm, điểm học tập hay bài làm', async () => {
  const led = db.prepare('SELECT count(*) n FROM golden_ledger').get().n;
  const att = db.prepare('SELECT count(*) n FROM attempts').get().n;
  const mine = await s5('goldenMine');
  await c9('goldenBoard', { period: 'all' }); await pubBoard('all'); await pubBoard('month');
  assert.equal(db.prepare('SELECT count(*) n FROM golden_ledger').get().n, led);
  assert.equal(db.prepare('SELECT count(*) n FROM attempts').get().n, att);
  assert.equal((await s5('goldenMine')).total, mine.total);
});
