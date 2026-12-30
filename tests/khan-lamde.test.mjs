// Lỗi khẩn 30/12 (khan-lamde): học sinh vào làm đề nhưng không hiện câu hỏi.
// Nguyên nhân gốc (d): id lạ trong attempts.ord làm attempt/result sập 500.
// Test bao phủ: id lạ không sập 500 (attempt/result/monitor), câu lỗi chỉ hiện
// ở câu đó, chặn nộp khi 0 câu hiện, tải lại không mất đáp án/không tốn lượt,
// cộng lại giờ đã mất vì đề tải lỗi, kiểm lúc giao bài, swapDaily sửa ord,
// báo lỗi về máy chủ + giáo viên thấy cảnh báo, xem-trước như học sinh,
// <script> trong đề chỉ là chữ và API không trả đáp án khi đang làm.
// Chạy một file một mình: node --test tests/khan-lamde.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const PORT = 4500 + Math.floor(Math.random() * 80), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-khan-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json().catch(() => ({})); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), GV = client(), GV2 = client();
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
const mc = (id, n, text) => ({ id, type: 'mc', text: text || `Câu ${n}: 1 + 1 bằng mấy?`, options: ['1', '2', '3', '4'], answer: (n - 1) % 4 });
const S = {}; let cls = {}, examId, contestId, setId, code;
const ordOf = attId => JSON.parse(db.prepare('SELECT ord FROM attempts WHERE id=?').get(attId).ord);
const setOrd = (attId, ord) => db.prepare('UPDATE attempts SET ord=? WHERE id=?').run(JSON.stringify(ord), attId);
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { cwd: join(import.meta.dirname, '..'), env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  const { pass: gvPass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' });
  await loginAs(GV, 'gv.a', gvPass);
  const { pass: gv2Pass } = await admin('createUser', { username: 'gv.b', name: 'GV B', role: 'teacher' });
  await loginAs(GV2, 'gv.b', gv2Pass);
  const subTin = (await GV('subjects')).find(s => s.name === 'Tin học').id;
  cls['11D2'] = (await GV('saveClass', { name: '11D2', grade: 11 })).id;
  const mk = async (rows) => { const r = await GV('bulkStudents', { class_id: cls['11D2'], rows, confirm: true }); for (const row of r.rows) { const c = client(); await loginAs(c, row.username, row.pass); S[row.username] = { c, id: db.prepare('SELECT id FROM users WHERE username=?').get(row.username).id }; } };
  await mk([['hs-a', 'HS A'], ['hs-b', 'HS B']]);
  // Đề thi: 5 câu, câu 3 chứa <script> + HTML (chỉ được hiện thành chữ).
  const qs = [mc('khan-c1', 1), mc('khan-c2', 2), mc('khan-c3', 3, 'Đoạn mã <script>alert(1)</script> và <form action="/go"><input name="a"> có thực thi khi hiện câu hỏi không?'), mc('khan-c4', 4), mc('khan-c5', 5)];
  examId = (await GV('saveExam', { title: 'Đề Khan Lamde', subject_id: subTin, grade: 11, duration: 45, questions: qs, groups: { mc: 10 }, status: 'ready' })).id;
  const r = await GV('createContest', { title: 'Kỳ thi Khan', sets: [{ exam_id: examId, duration: 45 }], class_ids: [cls['11D2']], max_attempts: 3, open_at: null, close_at: null, monitor: 'log', reveal: 'after' });
  contestId = r.id; code = db.prepare('SELECT code FROM contests WHERE id=?').get(contestId).code;
  setId = db.prepare('SELECT id FROM sets WHERE contest_id=?').get(contestId).id;
});
after(() => { srv?.kill(); try { rmSync(dir, { recursive: true, force: true }); } catch { } });

test('attempt không sập 500 khi ord chứa id lạ; câu lỗi chỉ hiện ở câu đó; không lộ đáp án', async () => {
  const a = await S['hs-a'].c('startAttempt', { set_id: setId, agree: true });
  const ord = ordOf(a.id); assert.equal(ord.q.length, 5);
  ord.q.splice(1, 0, 'id-la-khong-co-trong-de'); setOrd(a.id, ord);
  const res = await S['hs-a'].c('attempt', { id: a.id });
  assert.equal(res.questions.length, 6, 'giữ đúng 6 vị trí (5 câu tốt + 1 câu lỗi)');
  assert.equal(res.broken.length, 1); assert.equal(res.broken[0].pos, 2); assert.equal(res.broken[0].id, 'id-la-khong-co-trong-de');
  assert.equal(res.questions.filter(q => !q.broken).length, 5);
  assert.equal(res.questions[1].broken, true);
  for (const q of res.questions.filter(q => !q.broken)) { assert.ok(!('answer' in q) && !('key' in q), 'không trả đáp án khi đang làm'); assert.ok(Array.isArray(q.options) && q.options.length === 4); }
  assert.match(res.questions.find(q => q.id === 'khan-c3').text, /<script>alert\(1\)<\/script>/, 'câu chứa <script> vẫn trả về dạng chữ');
  assert.ok(!JSON.stringify(res).includes('"answer"'), 'toàn bộ phản hồi không chứa trường answer');
});

test('result và monitor không sập khi ord lệch', async () => {
  const a = await S['hs-a'].c('startAttempt', { set_id: setId, agree: true });
  await S['hs-a'].c('saveAttempt', { id: a.id, changes: [{ id: 'khan-c1', v: 0, t: Date.now() }] });
  await S['hs-a'].c('submitAttempt', { id: a.id });
  const ord = ordOf(a.id); ord.q.push('id-la-2'); setOrd(a.id, ord);
  const res = await S['hs-a'].c('result', { id: a.id });
  assert.equal(res.questions.length, ord.q.length, 'giữ đủ vị trí, kể cả câu lỗi');
  assert.equal(res.broken.length, 2, 'cả 2 id lạ (từ test trước + mới chèn) đều thành broken');
  assert.equal(res.questions.at(-1).broken, true);
  const mon = await GV('monitor', { id: contestId });
  assert.ok(Array.isArray(mon.rows) && mon.rows.length >= 1, 'monitor vẫn trả về');
});

test('chặn nộp khi đề chưa hiện câu nào', async () => {
  const a = await S['hs-b'].c('startAttempt', { set_id: setId, agree: true });
  setOrd(a.id, { q: ['la-1', 'la-2'], o: {} });
  const res = await S['hs-b'].c('attempt', { id: a.id });
  assert.equal(res.questions.filter(q => !q.broken).length, 0); assert.equal(res.broken.length, 2);
  const bad = await S['hs-b'].c('submitAttempt', { id: a.id }, { err: true });
  assert.equal(S['hs-b'].c.status, 400); assert.match(bad.error, /chưa hiện câu nào/);
  assert.equal(db.prepare('SELECT submitted FROM attempts WHERE id=?').get(a.id).submitted, null, 'bài vẫn mở, không bị nộp');
  // Nộp tự động vì hết giờ vẫn được (sweep sẽ chốt bài) — không chặn đường này.
  await S['hs-b'].c('submitAttempt', { id: a.id, auto: true });
  assert.notEqual(db.prepare('SELECT submitted FROM attempts WHERE id=?').get(a.id).submitted, null);
});

test('tải lại không tạo bài mới, không mất đáp án, không tốn lượt', async () => {
  const s = S['hs-a'].c;
  const first = await s('startAttempt', { set_id: setId, agree: true });
  const again = await s('startAttempt', { set_id: setId, agree: true });
  assert.equal(again.id, first.id, 'tải lại / bấm bắt đầu lại vẫn là một bài');
  await s('saveAttempt', { id: first.id, changes: [{ id: 'khan-c2', v: 1, t: Date.now() }] });
  const reloaded = await s('attempt', { id: first.id });
  assert.equal(reloaded.saved['khan-c2'], 1, 'đáp án còn sau khi tải lại');
  const third = await s('startAttempt', { set_id: setId, agree: true });
  assert.equal(third.id, first.id);
  assert.equal(db.prepare("SELECT count(*) n FROM attempts WHERE set_id=? AND user_id=? AND kind='contest' AND submitted IS NULL").get(setId, S['hs-a'].id).n, 1, 'chỉ 1 bài đang mở dù bấm bắt đầu 3 lần');
  assert.equal(db.prepare("SELECT count(*) n FROM attempts WHERE set_id=? AND user_id=? AND kind='contest'").get(setId, S['hs-a'].id).n, 2, 'tổng 2 bài: 1 đã nộp ở test trước + 1 đang mở');
});

test('chỉ bắt đầu tính giờ khi câu hỏi đã hiện: cộng lại giờ đã mất (tối đa 5 phút)', async () => {
  const a = await S['hs-b'].c('startAttempt', { set_id: setId, agree: true });
  const before = db.prepare('SELECT started,deadline,loaded_at FROM attempts WHERE id=?').get(a.id);
  assert.equal(before.loaded_at, null);
  // Giả lập học sinh bấm bắt đầu rồi 4 phút sau đề mới tải được.
  db.prepare('UPDATE attempts SET started=?,loaded_at=NULL WHERE id=?').run(before.started - 240000, a.id);
  const res = await S['hs-b'].c('attempt', { id: a.id });
  const after = db.prepare('SELECT deadline,loaded_at FROM attempts WHERE id=?').get(a.id);
  assert.ok(after.loaded_at, 'ghi mốc lần đầu tải được đề');
  assert.ok(Math.abs((after.deadline - before.deadline) - 240000) < 5000, `deadline cộng ~4 phút (được ${after.deadline - before.deadline}ms)`);
  assert.equal(res.deadline, after.deadline);
  const res2 = await S['hs-b'].c('attempt', { id: a.id });
  assert.equal(db.prepare('SELECT deadline FROM attempts WHERE id=?').get(a.id).deadline, after.deadline, 'lần tải sau không cộng thêm');
  assert.equal(res2.deadline, after.deadline);
});

test('kiểm lúc giao bài: đề có câu không hiển thị được thì chưa giao', async () => {
  const subTin = (await GV('subjects')).find(s => s.name === 'Tin học').id;
  const bad = (await GV('saveExam', { title: 'Đề hỏng', subject_id: subTin, grade: 11, duration: 45, questions: [mc('hole-c1', 1), mc('hole-c2', 2)], groups: { mc: 10 }, status: 'draft' })).id;
  // Mô phỏng đề đã duyệt nhưng lệch dữ liệu: chèn câu loại lạ thẳng vào DB.
  const qsBad = JSON.parse(db.prepare('SELECT questions FROM exams WHERE id=?').get(bad).questions);
  qsBad[1] = { id: 'hole-c2', type: 'weird', text: 'Câu lạ', options: [] };
  db.prepare("UPDATE exams SET questions=?,status='ready' WHERE id=?").run(JSON.stringify(qsBad), bad);
  const r = await GV('createContest', { title: 'Giao đề hỏng', sets: [{ exam_id: bad, duration: 45 }], class_ids: [cls['11D2']], max_attempts: 1, monitor: 'log', reveal: 'after' }, { err: true });
  assert.equal(GV.status, 400); assert.match(r.error, /câu 2.*loại câu không hợp lệ/);
  assert.equal(db.prepare("SELECT count(*) n FROM contests WHERE title='Giao đề hỏng'").get().n, 0, 'chưa tạo kỳ thi');
});

test('báo lỗi về máy chủ; giáo viên thấy cảnh báo ở trang kỳ thi', async () => {
  await S['hs-a'].c('reportTakeError', { id: db.prepare("SELECT id FROM attempts WHERE user_id=? AND kind='contest' ORDER BY started DESC").get(S['hs-a'].id).id, kind: 'question', qpos: 2, message: 'Câu 2 không hiện được', ua: 'TestBrowser/1.0', app: '2026.12.30-khanlamde.1' });
  const mon = await GV('monitor', { id: contestId });
  assert.equal(mon.take_errors.length, 1); assert.equal(mon.take_errors[0].qpos, 2); assert.equal(mon.take_errors[0].student, 'HS A'); assert.match(mon.take_errors[0].message, /không hiện được/);
  const ci = await GV('contestInfo', { code });
  assert.equal(ci.takeErrors.length, 1);
  const ciHs = await S['hs-a'].c('contestInfo', { code });
  assert.equal(ciHs.takeErrors, undefined, 'học sinh không thấy cảnh báo');
  // Không ghi mật khẩu hay nội dung bài làm vào bảng lỗi.
  const row = db.prepare('SELECT * FROM take_errors ORDER BY id DESC').get();
  assert.ok(!JSON.stringify(row).includes(P) && !JSON.stringify(row).includes('matkhau'));
});

test('xem như học sinh: giáo viên xem đúng giao diện làm bài, không tạo bài, không lộ đáp án', async () => {
  const nBefore = db.prepare("SELECT count(*) n FROM attempts").get().n;
  const pv = await GV('previewAttempt', { set_id: setId });
  assert.equal(pv.questions.length, 5); assert.equal(pv.total, 5);
  assert.ok(!JSON.stringify(pv).includes('"answer"'), 'xem trước không trả đáp án');
  assert.equal(db.prepare("SELECT count(*) n FROM attempts").get().n, nBefore, 'không tạo bài làm');
  const deniedHs = await S['hs-a'].c('previewAttempt', { set_id: setId }, { err: true });
  assert.ok([401, 403, 404].includes(S['hs-a'].c.status), 'học sinh không được xem trước');
  const deniedGv2 = await GV2('previewAttempt', { set_id: setId }, { err: true });
  assert.ok([401, 403, 404].includes(GV2.status), 'giáo viên khác lớp không được xem trước');
  const pvAdmin = await admin('previewAttempt', { set_id: setId });
  assert.equal(pvAdmin.questions.length, 5, 'quản trị xem được');
});

test('swapDaily đổi câu: sửa ord của bài đang làm dở, bài không sập', async () => {
  const subTin = (await GV('subjects')).find(s => s.name === 'Tin học').id;
  const poolQs = [1, 2, 3, 4, 5, 6].map(n => mc('daily-c' + n, n));
  const poolExam = (await GV('saveExam', { title: 'Ngân hàng đề hôm nay', subject_id: subTin, grade: 11, duration: 45, questions: poolQs, groups: { mc: 10 }, status: 'ready' })).id;
  for (const q of poolQs) await GV('dailyPoolAdd', { exam_id: poolExam, qid: q.id });
  const tomorrow = new Date(Date.now() + 7 * 3600e3 + 864e5).toISOString().slice(0, 10);
  const five = poolQs.slice(0, 5);
  const content = five.map(q => ({ id: q.id, type: q.type, text: q.text, options: q.options, branch: 'common', image: null }));
  const keys = {}; for (const q of five) keys[q.id] = { answer: q.answer, explain: '', guide: '' };
  const setIdD = 'daily-set-test';
  db.prepare("INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos,shuffle) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(setIdD, null, null, 0, 'Đề hôm nay', subTin, 30, JSON.stringify(content), JSON.stringify(keys), JSON.stringify({ mc: 10 }), 0, 1);
  db.prepare('INSERT INTO daily_sets(day,subject_id,grade,set_id,questions,created) VALUES(?,?,?,?,?,?)').run(tomorrow, subTin, 11, setIdD, JSON.stringify(five.map(q => ({ qid: q.id, exam_id: poolExam }))), Date.now());
  const attId = 'daily-att-test';
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,ord) VALUES(?,?,?,?,?,?,?)").run(attId, setIdD, S['hs-a'].id, 'daily', Date.now(), Date.now() + 30 * 60000, JSON.stringify({ q: five.map(q => q.id), o: {} }));
  await GV('dailySwap', { day: tomorrow, subject_id: subTin, grade: 11, old_qid: 'daily-c1', new_qid: 'daily-c6' });
  const ord = ordOf(attId);
  assert.ok(!ord.q.includes('daily-c1'), 'ord không còn id đã mất');
  assert.equal(ord.q.length, 4, 'chỉ loại id đã mất, giữ các câu còn lại');
  const res = await S['hs-a'].c('attempt', { id: attId });
  assert.equal(res.questions.filter(q => !q.broken).length, 4, 'bài đang làm vẫn mở được, đủ 4 câu còn lại');
});
