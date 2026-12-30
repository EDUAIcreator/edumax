// Kiểm thử Mục 1–3: sao lưu + ảnh bài làm, thêm giờ / mở lại / thi bù /
// nhiều lớp, thông báo trong trang.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn, execFileSync } from 'node:child_process'; import { mkdtempSync, rmSync, existsSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4100 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-f13-')); let srv, db;
// Dải cổng riêng (4100+, 4200+) để không tranh với các file test khác (3900+).
const waitUp = (s, label) => Promise.race([new Promise(r => s.stdout.on('data', d => /đang chạy/.test(d) && r())), new Promise((_, rej) => { s.on('exit', (c) => rej(new Error(label + ' thoát trước khi sẵn sàng, mã ' + c))); setTimeout(() => rej(new Error(label + ' không sẵn sàng sau 15 giây')), 15000); })]);
const client = (base = B) => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${base}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(base + p, { headers: { cookie: c } }); return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client(), s1 = client(), s2 = client(), s3 = client(), s4 = client();
let cls, cls2, sid, ex, exE, con, u1, u2, u3, u4;
const vnToday = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const ROOT = new URL('..', import.meta.url).pathname;
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await waitUp(srv, 'máy chủ test'); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const Q = [...[1, 2, 3].map(i => ({ type: 'mc', text: 'Câu ' + i, options: ['a', 'b', 'c', 'd'], answer: i, explain: 'BIMAT' })), { type: 'tf', text: 'ds', options: ['1', '2', '3', '4'], answer: [true, true, false, false], explain: 'BIMAT' }, { type: 'short', text: 'n', answer: '3,14', explain: 'BIMAT' }];
const G = { mc: 6, tf: 3, short: 1 };
test('chuẩn bị: tài khoản, 2 lớp, đề, kỳ thi', async () => {
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await c('login', { username: n, pass }); await c('changePassword', { old: pass, pass: P }); }
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id; cls2 = (await A('saveClass', { name: '12A2', grade: 12 })).id;
  const d1 = await A('classDetail', { id: cls }), d2 = await A('classDetail', { id: cls2 });
  await s1('register', { username: 'hs.mot', name: 'Học Sinh Một', pass: P, code: d1.code }); await s1('login', { username: 'hs.mot', pass: P });
  await s2('register', { username: 'hs.hai', name: 'Học Sinh Hai', pass: P, code: d1.code }); await s2('login', { username: 'hs.hai', pass: P });
  await s3('register', { username: 'hs.ba', name: 'Học Sinh Ba', pass: P, code: d2.code }); await s3('login', { username: 'hs.ba', pass: P });
  await s4('register', { username: 'hs.bon', name: 'Học Sinh Bốn', pass: P }); await admin('setUserStatus', { id: (await admin('users')).find(x => x.username === 'hs.bon').id, status: 'active' }); await s4('login', { username: 'hs.bon', pass: P });
  u1 = (await s1('me')).id; u2 = (await s2('me')).id; u3 = (await s3('me')).id; u4 = (await s4('me')).id;
  await A('approveMember', { class_id: cls, user_id: u1, ok: true }); await A('approveMember', { class_id: cls, user_id: u2, ok: true }); await A('approveMember', { class_id: cls2, user_id: u3, ok: true });
  sid = (await A('subjects')).find(s => s.name === 'Tin học').id;
  ex = (await A('saveExam', { title: 'Đề 1', subject_id: sid, grade: 12, duration: 30, questions: Q, groups: G, status: 'ready' })).id;
  exE = (await A('saveExam', { title: 'Đề tự luận', subject_id: sid, grade: 12, duration: 30, questions: [{ type: 'mc', text: 'Câu 1', options: ['a', 'b', 'c', 'd'], answer: 1 }, { type: 'essay', text: 'Trình bày.', pts: 4, guide: 'BIMAT2' }], groups: { mc: 6, essay: 4 }, status: 'ready' })).id;
  con = (await A('createContest', { title: 'KT', class_id: cls, sets: [{ exam_id: ex }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
});
test('mục 1: sao lưu ngay, sao lưu tự động, giữ 7 bản', async () => {
  // Sao lưu tự động đã chạy trong lúc setup (classDetail gọi sweep()).
  assert.ok(existsSync(join(dir, 'backups', vnToday(), 'edumax.db')), 'sao lưu tự động phải tạo bản hôm nay khi máy chủ chạy');
  const r = await admin('backupNow'); assert.equal(r.name, vnToday()); assert.ok(existsSync(join(dir, 'backups', r.name, 'edumax.db'))); assert.ok(existsSync(join(dir, 'backups', r.name, 'manifest.json'))); assert.ok(r.counts.users >= 6);
  const again = await admin('backupNow'); assert.equal(again.name, vnToday());
  for (let i = 1; i <= 8; i++) { const d = join(dir, 'backups', `2026-01-0${i}`); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'manifest.json'), JSON.stringify({ name: `2026-01-0${i}`, created: 0, counts: {}, diskFiles: 0 })); }
  await admin('backupNow');
  const kept = (await admin('backups')).map(b => b.name); assert.equal(kept.length, 7); assert.ok(!kept.includes('2026-01-01')); assert.ok(kept.includes(vnToday()));
  await s1.no('backupNow'); await s1.no('backups');
});
test('mục 1 (R-021): sao lưu ngay khi thư mục data/files chưa tồn tại → 200', async () => {
  // Tái hiện R-021: cpSync ném ENOENT lstat khi files/ vắng mặt (chỉ được
  // tạo lúc khởi động trong db.mjs) nên backupNow trả 500.
  rmSync(join(dir, 'files'), { recursive: true, force: true });
  assert.ok(!existsSync(join(dir, 'files')), 'files/ phải vắng mặt trước khi gọi');
  const r = await admin('backupNow');
  assert.equal(r.name, vnToday());
  assert.ok(existsSync(join(dir, 'files')), 'runBackup phải tạo lại thư mục files');
  assert.ok(existsSync(join(dir, 'backups', r.name, 'edumax.db')));
  assert.ok(existsSync(join(dir, 'backups', r.name, 'files')), 'bản sao lưu phải có thư mục files (trống)');
  assert.ok(existsSync(join(dir, 'backups', r.name, 'manifest.json')));
});
test('mục 1: khôi phục thật bằng lệnh restore', async () => {
  const dir2 = mkdtempSync(join(tmpdir(), 'edumax-restore-')), P2 = 4200 + Math.floor(Math.random() * 80), B2 = `http://localhost:${P2}`;
  const srv2 = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT: P2, DATA_DIR: dir2, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await waitUp(srv2, 'máy chủ khôi phục');
    const a2 = client(B2); await a2('login', { username: 'admin', pass: P }); await a2('changePassword', { old: P, pass: P + '1' });
    await a2('saveClass', { name: 'Lớp khôi phục', grade: 12 });
    execFileSync(process.execPath, [join(ROOT, 'scripts/backup.mjs')], { env: { ...process.env, DATA_DIR: dir2 }, stdio: 'pipe' });
    assert.ok(existsSync(join(dir2, 'backups', vnToday(), 'edumax.db')));
    assert.throws(() => execFileSync(process.execPath, [join(ROOT, 'scripts/restore.mjs'), vnToday()], { env: { ...process.env, DATA_DIR: dir2 }, stdio: 'pipe' }), /Command failed/, 'khôi phục phải từ chối khi máy chủ chưa được xác nhận đã dừng');
    srv2.kill(); await new Promise(r => srv2.on('exit', r));
    const db2 = new DatabaseSync(join(dir2, 'edumax.db')); db2.exec('PRAGMA busy_timeout=5000');
    db2.prepare('DELETE FROM classes').run(); assert.equal(db2.prepare('SELECT count(*) n FROM classes').get().n, 0); db2.close();
    execFileSync(process.execPath, [join(ROOT, 'scripts/restore.mjs'), vnToday(), '--i-stopped-the-server'], { env: { ...process.env, DATA_DIR: dir2 }, stdio: 'pipe' });
    const db3 = new DatabaseSync(join(dir2, 'edumax.db')); assert.equal(db3.prepare('SELECT count(*) n FROM classes').get().n, 1); assert.equal(db3.prepare("SELECT name FROM classes").get().name, 'Lớp khôi phục'); db3.close();
    assert.ok(readdirSync(dir2).some(d => d.startsWith('.pre-restore-')), 'phải chụp nhanh dữ liệu hiện tại trước khi khôi phục');
  } finally { srv2.kill(); rmSync(dir2, { recursive: true, force: true }); }
});
test('mục 1: ảnh bài làm viết tay chỉ chủ bài và giáo viên lớp xem được', async () => {
  const { id } = await A('saveEssay', { title: 'TL', class_id: cls, questions: [{ text: 'Viết tay', max: 10, guide: 'BIMAT' }] });
  await A('essayAction', { id, do: 'open' });
  const jpg = await s1('upload?kind=img&name=bai.jpg', 0, { raw: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]) });
  const e = await s1('essay', { id }), q = e.questions[0].id;
  await s1('saveEssaySub', { id, answers: { [q]: { text: '', images: [jpg.id] } }, submit: true });
  assert.equal((await s1.get('/file/' + jpg.id)).status, 200);
  assert.equal((await A.get('/file/' + jpg.id)).status, 200);
  assert.equal((await s2.get('/file/' + jpg.id)).status, 404, 'học sinh cùng lớp nhưng không phải chủ bài không được xem');
  assert.equal((await Bt.get('/file/' + jpg.id)).status, 404, 'giáo viên lớp khác không được xem');
  assert.equal((await s3.get('/file/' + jpg.id)).status, 404);
  const plain = await A('upload?kind=img&name=hinh.png', 0, { raw: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) });
  assert.equal((await s1.get('/file/' + plain.id)).status, 200, 'ảnh câu hỏi không gắn trong bài nộp vẫn xem được như trước');
});
test('mục 2: thêm giờ cho từng em', async () => {
  const m = await A('monitor', { id: con }), i = await s1('contestInfo', { code: m.code }), set = i.sets[0].id;
  const a = await s1('startAttempt', { set_id: set, agree: true });
  const w = await s1('attempt', { id: a.id });
  assert.ok(w.deadline - Date.now() > 29 * 6e4 && w.deadline - Date.now() <= 30 * 6e4 + 5000);
  await A('setExtraTime', { contest_id: con, user_id: u1, minutes: 15 });
  const w2 = await s1('attempt', { id: a.id });
  assert.ok(w2.deadline - Date.now() > 44 * 6e4 && w2.deadline - Date.now() <= 45 * 6e4 + 5000, 'bài đang làm dở được kéo dài hạn ngay');
  await s1('submitAttempt', { id: a.id });
  const con2 = (await A('createContest', { title: 'KT thêm giờ', class_id: cls, sets: [{ exam_id: ex }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  await A('setExtraTime', { contest_id: con2, user_id: u1, minutes: 10 });
  const m2 = await A('monitor', { id: con2 }), i2 = await s1('contestInfo', { code: m2.code }), a2 = await s1('startAttempt', { set_id: i2.sets[0].id, agree: true });
  const w3 = await s1('attempt', { id: a2.id }); assert.ok(w3.deadline - Date.now() > 39 * 6e4 && w3.deadline - Date.now() <= 40 * 6e4 + 5000, 'bài bắt đầu sau khi thêm giờ dùng hạn mới');
  await s1('submitAttempt', { id: a2.id });
  const close = Date.now() + 20 * 6e4;
  const con3 = (await A('createContest', { title: 'KT hạn đóng', class_id: cls, sets: [{ exam_id: ex }], close_at: close, max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  await A('setExtraTime', { contest_id: con3, user_id: u1, minutes: 30 });
  const m3 = await A('monitor', { id: con3 }), i3 = await s1('contestInfo', { code: m3.code }), a3 = await s1('startAttempt', { set_id: i3.sets[0].id, agree: true });
  const w4 = await s1('attempt', { id: a3.id }); assert.ok(Math.abs(w4.deadline - close) < 5000, 'thêm giờ không vượt giờ đóng của kỳ thi');
  await s1('submitAttempt', { id: a3.id });
  await Bt.no('setExtraTime', { contest_id: con, user_id: u1, minutes: 5 });
  await A.no('setExtraTime', { contest_id: con, user_id: u3, minutes: 5 });
  await A.no('setExtraTime', { contest_id: con, user_id: u1, minutes: 601 });
  await A('setExtraTime', { contest_id: con, user_id: u1, minutes: 0 });
  assert.equal((await A('monitor', { id: con })).rows.find(r => r.user_id === u1).extra, 0);
});
test('mục 2: mở lại bài nộp nhầm có ghi lý do', async () => {
  const m = await A('monitor', { id: con }), att = m.rows.find(r => r.user_id === u1);
  assert.ok(att.submitted);
  await A.no('reopenAttempt', { attempt_id: att.id, reason: '' });
  await Bt.no('reopenAttempt', { attempt_id: att.id, reason: 'nhầm' });
  const r = await A('reopenAttempt', { attempt_id: att.id, reason: 'Em nộp nhầm khi chưa làm xong' });
  assert.ok(r.deadline > Date.now());
  const m2 = await A('monitor', { id: con }), att2 = m2.rows.find(r => r.user_id === u1);
  assert.equal(att2.submitted, null); assert.match(att2.reopened.reason, /nộp nhầm/);
  const w = await s1('attempt', { id: att.id }); assert.ok(!w.submitted && Array.isArray(w.questions), 'bài mở lại trả về dạng chưa nộp, có câu hỏi'); assert.ok(w.deadline > Date.now(), 'bài mở lại có hạn mới');
  const back = await s1('startAttempt', { set_id: (await s1('contestInfo', { code: m.code })).sets[0].id, agree: true });
  assert.equal(back.id, att.id, 'mở lại thì làm tiếp đúng bài cũ, không tạo lượt mới');
  await A.no('reopenAttempt', { attempt_id: att.id, reason: 'lại nhầm' });
  await s1('submitAttempt', { id: att.id });
  assert.ok((await s1('result', { id: att.id })).score !== null);
});
test('mục 2: mở lại bị chặn khi học sinh đang làm lượt khác', async () => {
  const conX = (await A('createContest', { title: 'KT 2 lượt', class_id: cls, sets: [{ exam_id: ex }], max_attempts: 2, monitor: 'none', reveal: 'after' })).id;
  const m = await A('monitor', { id: conX }), i = await s1('contestInfo', { code: m.code }), set = i.sets[0].id;
  const a1 = await s1('startAttempt', { set_id: set, agree: true });
  const w1 = await s1('attempt', { id: a1.id });
  await s1('saveAttempt', { id: a1.id, changes: [{ id: w1.questions[0].id, t: 1, v: 1 }, { id: w1.questions[1].id, t: 1, v: 2 }, { id: w1.questions[2].id, t: 1, v: 3 }, { id: w1.questions[3].id, t: 1, v: [true, true, false, false] }, { id: w1.questions[4].id, t: 1, v: '3,14' }] });
  await s1('submitAttempt', { id: a1.id });
  assert.equal((await s1('result', { id: a1.id })).correct, 5);
  const a2 = await s1('startAttempt', { set_id: set, agree: true });
  await A.no('reopenAttempt', { attempt_id: a1.id, reason: 'nhầm' });
  await s1('submitAttempt', { id: a2.id });
  await A('reopenAttempt', { attempt_id: a1.id, reason: 'nhầm' });
  await s1('submitAttempt', { id: a1.id });
  assert.equal((await s1('result', { id: a1.id })).correct, 5, 'đáp án đã lưu được giữ nguyên sau khi mở lại');
});
test('mục 2: thi bù chỉ học sinh được chỉ định thấy', async () => {
  const mk = (await A('createMakeup', { parent_id: con, title: 'Thi bù KT', student_ids: [u1] })).id;
  const mm = await A('monitor', { id: mk });
  assert.equal((await s1('contests')).some(c => c.id === mk), true);
  assert.equal((await s2('contests')).some(c => c.id === mk), false, 'học sinh cùng lớp nhưng không được chỉ định không thấy thi bù');
  await s2.no('contestInfo', { code: mm.code });
  const i = await s1('contestInfo', { code: mm.code });
  const a = await s1('startAttempt', { set_id: i.sets[0].id, agree: true }); await s1('submitAttempt', { id: a.id });
  await Bt.no('createMakeup', { parent_id: con, title: 'x', student_ids: [u1] });
  await A.no('createMakeup', { parent_id: con, title: 'x', student_ids: [] });
  await A.no('createMakeup', { parent_id: con, title: 'x', student_ids: [u3] });
});
test('mục 2: giao cho nhiều lớp', async () => {
  const conM = (await A('createContest', { title: 'KT nhiều lớp', class_ids: [cls, cls2], sets: [{ exam_id: ex }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  const mm = await A('monitor', { id: conM });
  assert.match(mm.class_name, /12A1/); assert.match(mm.class_name, /12A2/);
  assert.equal((await s1('contests')).some(c => c.id === conM), true);
  assert.equal((await s3('contests')).some(c => c.id === conM), true);
  assert.equal((await s4('contests')).some(c => c.id === conM), false, 'học sinh ngoài hai lớp không thấy bài');
  const i3 = await s3('contestInfo', { code: mm.code });
  const a3 = await s3('startAttempt', { set_id: i3.sets[0].id, agree: true }); await s3('submitAttempt', { id: a3.id });
  assert.ok((await A('classDetail', { id: cls2 })).contests.some(c => c.id === conM));
  assert.ok((await A('classDetail', { id: cls })).contests.some(c => c.id === conM));
  const csv = await (await A.get('/csv/class/' + cls2)).text(); assert.match(csv, /KT nhiều lớp/);
  const old = await A('monitor', { id: con }); assert.equal(old.class_name, '12A1', 'kỳ thi cũ một lớp vẫn chạy như trước');
});
test('mục 3: thông báo bài mới, sắp hết hạn, có điểm, chờ duyệt', async () => {
  const n1 = await s1('notices');
  assert.ok(n1.list.some(x => x.kind === 'contest' && x.title === 'Bài mới: KT'), 'học sinh nhận thông báo bài mới');
  assert.ok(!n1.list.some(x => x.kind === 'contest' && x.title === 'Bài mới: KT' && x.ref !== con), 'mỗi bài mới chỉ một thông báo');
  assert.ok(!(await s3('notices')).list.some(x => x.ref === con), 'học sinh lớp khác không nhận thông báo bài của lớp này');
  assert.ok((await s1('notices')).list.some(x => x.kind === 'pending' && /vào lớp 12A1/.test(x.title)), 'học sinh được báo khi duyệt vào lớp');
  assert.ok((await admin('notices')).list.some(x => x.kind === 'pending' && x.title === 'Tài khoản mới chờ duyệt'), 'quản trị viên được báo tài khoản chờ duyệt');
  assert.ok((await A('notices')).list.some(x => x.kind === 'pending' && /xin vào lớp 12A1/.test(x.title)), 'giáo viên được báo học sinh xin vào lớp');
  assert.ok(!(await s1('notices')).list.some(x => x.title === 'Tài khoản mới chờ duyệt'), 'học sinh không thấy thông báo duyệt của quản trị viên');
  const conD = (await A('createContest', { title: 'KT sắp hết hạn', class_id: cls, sets: [{ exam_id: ex }], close_at: Date.now() + 36e5, max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  const dl1 = (await s1('notices')).list.filter(x => x.kind === 'deadline' && x.ref === conD);
  assert.equal(dl1.length, 1, 'bài sắp hết hạn có đúng một thông báo');
  assert.equal((await s1('notices')).list.filter(x => x.kind === 'deadline' && x.ref === conD).length, 1, 'gọi lại không tạo trùng');
  const h = await s1('home'); assert.ok(h.notices.unread >= 1); assert.ok(Array.isArray(h.notices.list));
  const r = await s1('markNotices', { all: true }); assert.equal(r.unread, 0);
  assert.equal((await s1('notices')).unread, 0);
});
test('mục 3: thông báo có điểm không lộ con số, bài tự luận công bố mới báo', async () => {
  const conE = (await A('createContest', { title: 'KT tự luận', class_id: cls, sets: [{ exam_id: exE }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  const m = await A('monitor', { id: conE }), i = await s1('contestInfo', { code: m.code }), a = await s1('startAttempt', { set_id: i.sets[0].id, agree: true });
  const w = await s1('attempt', { id: a.id }), eq = w.questions.find(q => q.type === 'essay').id, mq = w.questions.find(q => q.type === 'mc').id;
  await s1('saveAttempt', { id: a.id, changes: [{ id: mq, t: 1, v: 1 }, { id: eq, t: 2, v: 'Bài làm' }] }); await s1('submitAttempt', { id: a.id });
  assert.equal((await s1('result', { id: a.id })).score, null);
  const g = await A('gradeEssay', { id: a.id, points: { [eq]: 3 } }); assert.equal(g.score, 9);
  const sc = (await s1('notices')).list.find(x => x.kind === 'score' && x.ref === a.id);
  assert.ok(sc, 'học sinh nhận thông báo đã có điểm sau khi chấm xong');
  assert.ok(!/\d/.test(sc.body), 'thông báo điểm không ghi con số');
  assert.ok(!/9/.test(sc.title), 'tiêu đề thông báo không ghi điểm');
  const { id } = await A('saveEssay', { title: 'TL2', class_id: cls, questions: [{ text: 'Viết', max: 10, guide: 'HD' }] });
  await A('essayAction', { id, do: 'open' });
  const e = await s1('essay', { id }), q = e.questions[0].id;
  await s1('saveEssaySub', { id, answers: { [q]: { text: 'bài' } }, submit: true });
  assert.ok((await A('notices')).list.some(x => x.kind === 'pending' && /đã nộp bài TL2/.test(x.title)), 'giáo viên được báo bài tự luận mới nộp');
  const s = (await A('essay', { id })).subs.find(x => x.submitted);
  await A('gradeEssaySub', { id: s.id, scores: { [q]: 8 }, comments: {} });
  assert.ok(!(await s1('notices')).list.some(x => x.kind === 'score' && x.ref === 'essay:' + id + ':' + u1), 'chưa công bố thì chưa báo điểm tự luận');
  await A('essayAction', { id, do: 'publish' });
  const sc2 = (await s1('notices')).list.find(x => x.kind === 'score' && x.ref === 'essay:' + id + ':' + u1);
  assert.ok(sc2, 'công bố điểm tự luận thì báo cho học sinh');
  assert.ok(!/\d/.test(sc2.body));
});
