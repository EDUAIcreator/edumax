// Đề hôm nay (phần 2): tạo đề theo ngày, lượt làm, làm lại, đổi câu, thiếu câu, 21:00.
// Trang Hôm nay (phần 3) + Trang Xếp hạng (phần 4): todayData, bảng Làm đề / Chăm học, kỳ, phạm vi, riêng tư, đệm, tính lại, hiệu năng.
// Chạy một file một mình: node --test tests/hom-nay.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process'; import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { randomUUID } from 'node:crypto'; import { DatabaseSync } from 'node:sqlite';
import { totalPoints, split } from '../server/grading.mjs';
const PORT = 4400 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-hom-nay-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Btea = client();
const vnDay = (ts = Date.now()) => new Date(ts + 7 * 36e5).toISOString().slice(0, 10);
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) + n * 864e5).toISOString().slice(0, 10); };
const today = vnDay(), yday = addDays(today, -1), tmr = addDays(today, 1);
const mc = (id, n, branch) => ({ id, type: 'mc', text: `Câu ${n}: 1 + 1 bằng mấy?`, options: ['1', '2', '3', '4'], answer: (n - 1) % 4, ...(branch ? { branch } : {}) });
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
let toanId, tinId, examCId, subToan, subTin, cls10, cls11, toanQs, tinQs, examCQs;
const S = {}; // student clients theo username
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  for (const [c, u] of [[A, 'gv.a'], [Btea, 'gv.b']]) { const { pass } = await admin('createUser', { username: u, name: u === 'gv.a' ? 'GV A' : 'GV B', role: 'teacher' }); await loginAs(c, u, pass); }
  const subs = await A('subjects'); subToan = subs.find(s => s.name === 'Toán').id; subTin = subs.find(s => s.name === 'Tin học').id;
  cls10 = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  cls11 = (await A('saveClass', { name: '11A1', grade: 11 })).id;
  // Học sinh: 6 em lớp 10 (đảo câu), 1 em làm lại đề cũ, 1 em lớp 11, 1 em chưa vào lớp nào.
  const mk = async (rows, classId) => { const r = await A('bulkStudents', { class_id: classId, rows, confirm: true }); for (const row of r.rows) { const c = client(); await loginAs(c, row.username, row.pass); S[row.username] = c; } return r.rows; };
  await mk([['hs1', 'Học Sinh Một'], ['hs2', 'Học Sinh Hai'], ['hs3', 'Học Sinh Ba'], ['hs4', 'Học Sinh Bốn'], ['hs5', 'Học Sinh Năm'], ['hs6', 'Học Sinh Sáu'], ['hsredo', 'Học Sinh Làm Lại']], cls10);
  await mk([['hs11', 'Học Sinh Mười Một']], cls11);
  const { pass: pNo } = await admin('createUser', { username: 'hsnoclass', name: 'Học Sinh Chưa Có Lớp', role: 'student' });
  S.hsnoclass = client(); await loginAs(S.hsnoclass, 'hsnoclass', pNo);
  // Đề: Toán 50 câu chung; Tin 12 chung + 8 ICT + 8 CS; đề C (6 câu, sẽ bị loại vì đang thi); đề nháp; đề có tự luận.
  toanQs = Array.from({ length: 50 }, (_, i) => mc(`toan-c${String(i + 1).padStart(2, '0')}`, i + 1));
  const tinC = Array.from({ length: 6 }, (_, i) => mc(`tin-c${String(i + 1).padStart(2, '0')}`, i + 1));
  const tinI = Array.from({ length: 4 }, (_, i) => mc(`tin-ict${String(i + 1).padStart(2, '0')}`, i + 1, 'ICT'));
  const tinS = Array.from({ length: 4 }, (_, i) => mc(`tin-cs${String(i + 1).padStart(2, '0')}`, i + 1, 'CS'));
  tinQs = [...tinC, ...tinI, ...tinS];
  examCQs = Array.from({ length: 6 }, (_, i) => mc(`examc-c${i + 1}`, i + 1));
  toanId = (await A('saveExam', { title: 'Ngân hàng Toán 10', subject_id: subToan, grade: 10, duration: 45, questions: toanQs, groups: { mc: 10 }, status: 'ready' })).id;
  tinId = (await A('saveExam', { title: 'Ngân hàng Tin 10', subject_id: subTin, grade: 10, duration: 45, questions: tinQs, groups: { mc: 6, mc_ICT: 4, mc_CS: 4 }, status: 'ready' })).id;
  examCId = (await A('saveExam', { title: 'Đề đang thi', subject_id: subToan, grade: 10, duration: 45, questions: examCQs, groups: { mc: 10 }, status: 'ready' })).id;
  // Gieo kỳ thi đang mở dùng đề C (câu của đề C không được vào đề hôm nay).
  const cid = randomUUID(), nowMs = Date.now();
  db.prepare('INSERT INTO contests(id,owner,title,class_id,code,open_at,close_at,max_attempts,shuffle,monitor,reveal,closed,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(cid, db.prepare("SELECT id FROM users WHERE username='gv.a'").get().id, 'Kỳ thi đang mở', cls10, 'TEST01', nowMs - 36e5, nowMs + 36e5, 1, 0, 'none', 'after', null, nowMs);
  db.prepare('INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos,shuffle) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(randomUUID(), cid, examCId, 0, 'Bộ đề thi thử', subToan, 45, '[]', '{}', '{}', 0, 0);
  // Gieo một bộ đề hôm nay cũ (5 ngày trước) dùng toan-c01..c05 — các câu này không được lặp trong 30 ngày.
  const oldSet = randomUUID();
  db.prepare('INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos,shuffle) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(oldSet, null, null, 0, 'Đề hôm nay cũ', subToan, 10, '[]', '{}', '{"mc":10}', 0, 1);
  db.prepare('INSERT INTO daily_sets(day,subject_id,grade,set_id,questions,created) VALUES(?,?,?,?,?,?)').run(addDays(today, -5), subToan, 10, oldSet, JSON.stringify(toanQs.slice(0, 5).map(q => ({ qid: q.id, exam_id: toanId }))), nowMs);
  // Gieo ngân hàng đề hôm nay trực tiếp (nhanh, đủ trước lần tạo đề đầu tiên): Toán 50 + Tin 28 + đề C 6.
  const ins = db.prepare('INSERT OR IGNORE INTO daily_pool(qid,exam_id,branch,by_id,created) VALUES(?,?,?,?,?)');
  const tId = db.prepare("SELECT id FROM users WHERE username='gv.a'").get().id;
  for (const q of [...toanQs, ...examCQs]) ins.run(q.id, examCQs.includes(q) ? examCId : toanId, 'common', tId, nowMs);
  for (const q of tinQs) ins.run(q.id, tinId, q.branch || 'common', tId, nowMs);
  // Một câu thiếu đáp án trong đề Toán (chèn thẳng vào JSON đề — saveExam 'ready' không cho lưu câu thiếu).
  const broken = [...toanQs, { id: 'toan-thieu01', type: 'mc', text: 'Câu thiếu đáp án', options: ['A', 'B'], answer: null, branch: 'common' }];
  db.prepare('UPDATE exams SET questions=? WHERE id=?').run(JSON.stringify(broken), toanId);
  // Bỏ "Đề hôm nay" (28/12): bộ đề không còn tự tạo khi mở trang hay chạy
  // sweep — test này tạo tường minh một lần để các test lớp API cũ (lượt
  // làm, 21:00, làm lại, lịch, bảng Làm đề) vẫn có dữ liệu.
  const genScript = join(dir, 'ensure-daily.mjs');
  writeFileSync(genScript, `import { ensureDailySets } from ${JSON.stringify(join(process.cwd(), 'server/daily.mjs'))};\nensureDailySets();\nconsole.log('ensureDailySets OK');`);
  execFileSync(process.execPath, [genScript], { env: { ...process.env, DATA_DIR: dir }, stdio: 'inherit' });
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const dailySet = (day, sub, grade = 10) => db.prepare('SELECT ds.*, s.content, s.answers, s.groups, s.shuffle FROM daily_sets ds JOIN sets s ON s.id=ds.set_id WHERE ds.day=? AND ds.subject_id=? AND ds.grade=?').get(day, sub, grade);
const qidsOf = row => (JSON.parse(row.questions) || []).map(p => p.qid);

test('pool: câu thiếu đáp án / tự luận / đề nháp bị từ chối; giáo viên khác không thêm được', async () => {
  await A.no('dailyPoolAdd', { exam_id: toanId, qid: 'toan-thieu01' });
  const essay = await A('saveExam', { title: 'Đề có tự luận', subject_id: subToan, grade: 10, duration: 45, questions: [...toanQs.slice(0, 4), { id: 'tuluan-01', type: 'essay', text: 'Trình bày suy nghĩ của em.', guide: 'Chấm theo ý.' }], groups: { mc: 5, essay: 5 }, status: 'ready' });
  await A.no('dailyPoolAdd', { exam_id: essay.id, qid: 'tuluan-01' });
  const draft = await A('saveExam', { title: 'Đề nháp', subject_id: subToan, grade: 10, duration: 45, questions: [mc('nhap-c01', 1)], groups: { mc: 10 }, status: 'draft' });
  await A.no('dailyPoolAdd', { exam_id: draft.id, qid: 'nhap-c01' });
  await Btea.no('dailyPoolAdd', { exam_id: toanId, qid: 'toan-c06' });
  const ok = await A('dailyPoolAdd', { exam_id: toanId, qid: 'toan-c06' });
  assert.equal(ok.qid, 'toan-c06');
});

test('tạo đề: 8 ngày Toán đủ 5 câu không lặp, không lấy câu đề đang thi hay câu 30 ngày trước; Tin phân nhánh 3+2+2, ngày thứ 3 thiếu câu + báo giáo viên', async () => {
  const t = await S.hs1('dailyToday');
  assert.equal(t.day, today); assert.deepEqual(t.grades, [10]);
  const toan = t.sets.find(s => s.subject_id === subToan);
  assert.equal(toan.count, 5); assert.equal(toan.duration, 10); assert.equal(toan.status, 'todo'); assert.deepEqual(toan.branches, []);
  const tin = t.sets.find(s => s.subject_id === subTin);
  assert.equal(tin.count, 5); assert.deepEqual(tin.branches, ['ICT', 'CS']);
  // Toán: 8 ngày, mỗi ngày 5 câu khác nhau, không trùng nhau, không có câu đề C hay toan-c01..c05.
  const seen = new Set(); const usedC = new Set(examCQs.map(q => q.id)); const used30 = new Set(toanQs.slice(0, 5).map(q => q.id));
  for (let i = 0; i <= 7; i++) {
    const row = dailySet(addDays(today, i), subToan);
    assert.ok(row, `ngày +${i} phải có đề Toán`);
    assert.equal(row.shuffle, 1);
    const qs = qidsOf(row); assert.equal(qs.length, 5);
    for (const q of qs) { assert.ok(!seen.has(q), `câu ${q} lặp trong 8 ngày`); assert.ok(!usedC.has(q), `câu ${q} thuộc đề đang thi`); assert.ok(!used30.has(q), `câu ${q} đã dùng 5 ngày trước`); seen.add(q); }
    const tp = totalPoints(JSON.parse(row.content), JSON.parse(row.groups));
    assert.equal(tp.total, 10); assert.ok(tp.equal);
  }
  assert.equal(seen.size, 40);
  // Tin: ngày 1, 2 đủ 7 câu (3 chung + 2 ICT + 2 CS); ngày 3 không có đề, báo thiếu.
  for (const i of [0, 1]) {
    const row = dailySet(addDays(today, i), subTin);
    assert.ok(row, `ngày +${i} phải có đề Tin`);
    const content = JSON.parse(row.content); assert.equal(content.length, 7);
    const n = b => content.filter(q => (q.branch || 'common') === b).length;
    assert.deepEqual([n('common'), n('ICT'), n('CS')], [3, 2, 2]);
    const tp = totalPoints(content, JSON.parse(row.groups)); assert.equal(tp.total, 10); assert.ok(tp.equal);
  }
  assert.equal(dailySet(addDays(today, 2), subTin), undefined);
  const notice = db.prepare("SELECT * FROM notices WHERE kind='daily_shortage' AND ref=?").get(`daily-shortage:${addDays(today, 2)}:${subTin}:10`);
  assert.ok(notice, 'phải có thông báo thiếu câu cho ngày thứ 3');
  const st = await A('dailyStatus');
  const tinSt = st.find(x => x.subject_id === subTin && x.grade === 10);
  assert.equal(tinSt.pool, 14); assert.equal(tinSt.days[0].has, true); assert.equal(tinSt.days[1].has, true); assert.equal(tinSt.days[2].has, false); assert.equal(tinSt.days[2].short, true);
});

test('bắt đầu 20 lần chỉ có một lượt; attempt không lộ đáp án; 6 em đảo thứ tự khác nhau', async () => {
  const toan = (await S.hs1('dailyToday')).sets.find(s => s.subject_id === subToan);
  const first = await S.hs1('startDaily', { set_id: toan.set_id });
  assert.ok(first.id);
  for (let i = 0; i < 19; i++) assert.equal((await S.hs1('startDaily', { set_id: toan.set_id })).id, first.id);
  assert.equal(db.prepare("SELECT count(*) n FROM attempts WHERE set_id=? AND user_id=(SELECT id FROM users WHERE username='hs1') AND kind='daily'").get(toan.set_id).n, 1);
  const att = await S.hs1('attempt', { id: first.id });
  assert.equal(att.sub, 'Đề hôm nay');
  for (const q of att.questions) { assert.ok(!('answer' in q) && !('explain' in q) && !('guide' in q), 'attempt lộ đáp án/lời giải'); assert.ok(Array.isArray(q.options) && q.options[0].t); }
  const orders = new Set([db.prepare('SELECT ord FROM attempts WHERE id=?').get(first.id).ord]);
  for (const u of ['hs2', 'hs3', 'hs4', 'hs5', 'hs6']) {
    const r = await S[u]('startDaily', { set_id: toan.set_id });
    orders.add(db.prepare('SELECT ord FROM attempts WHERE id=?').get(r.id).ord);
  }
  assert.ok(orders.size >= 2, 'thứ tự câu phải được đảo giữa các em');
  const contentIds = JSON.parse(db.prepare('SELECT content FROM sets WHERE id=?').get(toan.set_id).content).map(q => q.id).sort();
  for (const o of orders) assert.deepEqual([...JSON.parse(o).q].sort(), contentIds);
});

test('nộp bài: thấy điểm + đáp án + lời giải; câu sai vào Sổ câu sai', async () => {
  const toan = (await S.hs1('dailyToday')).sets.find(s => s.subject_id === subToan);
  const keys = JSON.parse(db.prepare('SELECT answers FROM sets WHERE id=?').get(toan.set_id).answers);
  const att = await S.hs1('attempt', { id: toan.attempt_id });
  const wrong = att.questions[0].id;
  const changes = att.questions.map((q, i) => ({ id: q.id, v: q.id === wrong ? (keys[q.id].answer + 1) % 4 : keys[q.id].answer, t: Date.now() + i }));
  await S.hs1('saveAttempt', { id: toan.attempt_id, changes });
  await S.hs1('submitAttempt', { id: toan.attempt_id });
  const r = await S.hs1('result', { id: toan.attempt_id });
  assert.ok(typeof r.score === 'number'); assert.equal(r.correct, 4); assert.equal(r.questions.length, 5);
  assert.ok(r.questions.every(q => q.key && 'answer' in q.key));
  const m = await S.hs1('mistakes');
  assert.ok(m.list.some(x => x.question.id === wrong), 'câu sai phải vào Sổ câu sai');
});

test('21:00: revealAllowed thuần + API result ẩn đáp án trước 21:00, hiện sau 21:00', async () => {
  // (a) kiểm tra hàm thuần trong tiến trình con với DATA_DIR tạm (không đụng dữ liệu test).
  const scratch = mkdtempSync(join(tmpdir(), 'edumax-reveal-'));
  const script = join(scratch, 'reveal-check.mjs');
  writeFileSync(script, `import assert from 'node:assert/strict'; import { revealAllowed } from ${JSON.stringify(join(process.cwd(), 'server/daily.mjs'))};
const sub = Date.UTC(2026, 11, 26, 3, 0, 0); // 26/12/2026 10:00 giờ VN
assert.equal(revealAllowed(sub, true, Date.UTC(2026, 11, 26, 8, 0, 0)), false); // 15:00 cùng ngày: chưa tới 21:00
assert.equal(revealAllowed(sub, true, Date.UTC(2026, 11, 26, 15, 0, 0)), true); // 22:00 cùng ngày: đã qua 21:00
assert.equal(revealAllowed(sub, false, Date.UTC(2026, 11, 26, 8, 0, 0)), true); // tắt cờ thì hiện ngay
assert.equal(revealAllowed(Date.UTC(2026, 11, 25, 3, 0, 0), true, Date.UTC(2026, 11, 26, 8, 0, 0)), true); // nộp hôm qua: đã qua 21:00 hôm qua
console.log('revealAllowed OK');`);
  execFileSync(process.execPath, [script], { env: { ...process.env, DATA_DIR: scratch }, stdio: 'inherit' });
  rmSync(scratch, { recursive: true, force: true });
  // (b) tích hợp: hs2 nộp rồi dời giờ nộp sang 10:00 ngày mai (chưa tới 21:00) rồi sang 10:00 hôm qua (đã qua 21:00).
  const toan = (await S.hs2('dailyToday')).sets.find(s => s.subject_id === subToan);
  const keys = JSON.parse(db.prepare('SELECT answers FROM sets WHERE id=?').get(toan.set_id).answers);
  const att = await S.hs2('attempt', { id: toan.attempt_id });
  await S.hs2('saveAttempt', { id: toan.attempt_id, changes: att.questions.map((q, i) => ({ id: q.id, v: keys[q.id].answer, t: Date.now() + i })) });
  await S.hs2('submitAttempt', { id: toan.attempt_id });
  await admin('setDailyReveal', { after21: true });
  assert.equal((await admin('dailyReveal')).after21, true);
  const subTmr = Date.parse(tmr + 'T10:00:00+07:00'), subYday = Date.parse(yday + 'T10:00:00+07:00');
  db.prepare('UPDATE attempts SET submitted=? WHERE id=?').run(subTmr, toan.attempt_id);
  let r = await S.hs2('result', { id: toan.attempt_id });
  assert.equal(r.questions, null); assert.ok(typeof r.score === 'number');
  const [y, m, d] = tmr.split('-').map(Number);
  assert.equal(r.reveal_at, Date.UTC(y, m - 1, d, 14));
  db.prepare('UPDATE attempts SET submitted=? WHERE id=?').run(subYday, toan.attempt_id);
  r = await S.hs2('result', { id: toan.attempt_id });
  assert.equal(r.questions.length, 5);
  await admin('setDailyReveal', { after21: false });
});

test('làm lại đề ngày cũ: kind practice, không tính chuỗi, câu sai vẫn vào sổ, không chặn đề hôm nay', async () => {
  const row = dailySet(tmr, subToan);
  assert.ok(row, 'cần bộ đề ngày mai để dời về hôm qua');
  db.prepare('UPDATE daily_sets SET day=? WHERE set_id=?').run(yday, row.set_id);
  const { id } = await S.hsredo('redoDaily', { set_id: row.set_id });
  assert.equal(db.prepare('SELECT kind FROM attempts WHERE id=?').get(id).kind, 'practice');
  const att = await S.hsredo('attempt', { id });
  const keys = JSON.parse(db.prepare('SELECT answers FROM sets WHERE id=?').get(row.set_id).answers);
  const wrongs = att.questions.slice(0, 2).map(q => q.id);
  await S.hsredo('saveAttempt', { id, changes: att.questions.map((q, i) => ({ id: q.id, v: wrongs.includes(q.id) ? (keys[q.id].answer + 1) % 4 : keys[q.id].answer, t: Date.now() + i })) });
  await S.hsredo('submitAttempt', { id });
  // Chuỗi: lượt làm lại không được tính. (API streak thuộc agent chuỗi học tập;
  // test tự phát hiện khi chưa có trong cây và chỉ kiểm tra mức DB.)
  const stRes = await S.hsredo('streak', {}, { err: 1 });
  if (S.hsredo.status === 200) { assert.equal(stRes.total, 0); assert.equal(stRes.current, 0); }
  else console.log('  (ghi chú: API streak chưa có trong cây này — bỏ qua kiểm tra chuỗi, đã kiểm tra kind= practice ở DB)');
  const m = await S.hsredo('mistakes');
  assert.ok(wrongs.every(w => m.list.some(x => x.question.id === w)), 'câu sai của lượt làm lại vẫn vào sổ');
  await S.hsredo.no('redoDaily', { set_id: (await S.hsredo('dailyToday')).sets.find(s => s.subject_id === subToan).set_id }); // không làm lại đề hôm nay
  const fresh = await S.hsredo('startDaily', { set_id: (await S.hsredo('dailyToday')).sets.find(s => s.subject_id === subToan).set_id });
  assert.notEqual(fresh.id, id);
  assert.equal(db.prepare('SELECT kind FROM attempts WHERE id=?').get(fresh.id).kind, 'daily');
});

test('hết giờ: quá hạn thì máy chủ tự nộp (đọc lại + sweep), giờ nộp = đúng hạn', async () => {
  const toan3 = (await S.hs3('dailyToday')).sets.find(s => s.subject_id === subToan);
  const toan4 = (await S.hs4('dailyToday')).sets.find(s => s.subject_id === subToan);
  const dl3 = Date.parse(today + 'T00:00:00+07:00') - 60000; // hạn chót ngay trước nửa đêm hôm nay
  db.prepare('UPDATE attempts SET deadline=? WHERE id=?').run(dl3, toan3.attempt_id);
  assert.deepEqual(await S.hs3('attempt', { id: toan3.attempt_id }), { submitted: true });
  assert.equal(db.prepare('SELECT submitted FROM attempts WHERE id=?').get(toan3.attempt_id).submitted, dl3);
  db.prepare('UPDATE attempts SET deadline=? WHERE id=?').run(Date.now() - 60000, toan4.attempt_id);
  await S.hs4('myResults'); // sweep() chạy trong myResults
  assert.ok(db.prepare('SELECT submitted FROM attempts WHERE id=?').get(toan4.attempt_id).submitted);
});

test('đổi câu: xem trước + đổi được câu ngày tới, không đổi đề hôm nay, sai nhánh bị từ chối', async () => {
  const day2 = addDays(today, 2);
  const pv = await A('dailyPreview', { day: day2, subject_id: subToan, grade: 10 });
  assert.equal(pv.set.questions.length, 5);
  const fresh = await A('saveExam', { title: 'Câu mới cho đề hôm nay', subject_id: subToan, grade: 10, duration: 45, questions: [mc('toan-moi01', 1), mc('toan-moi02', 2)], groups: { mc: 10 }, status: 'ready' });
  await A('dailyPoolAdd', { exam_id: fresh.id, qid: 'toan-moi01' });
  await A('dailyPoolAdd', { exam_id: fresh.id, qid: 'toan-moi02' });
  const oldQ = pv.set.questions[0].id;
  const after = await A('dailySwap', { day: day2, subject_id: subToan, grade: 10, old_qid: oldQ, new_qid: 'toan-moi01' });
  assert.ok(after.set.questions.some(q => q.id === 'toan-moi01'));
  assert.ok(!after.set.questions.some(q => q.id === oldQ));
  const row = dailySet(day2, subToan);
  const tp = totalPoints(JSON.parse(row.content), JSON.parse(row.groups)); assert.equal(tp.total, 10); assert.ok(tp.equal);
  await A.no('dailySwap', { day: today, subject_id: subToan, grade: 10, old_qid: 'toan-moi01', new_qid: 'toan-moi02' });
  await A.no('dailySwap', { day: day2, subject_id: subToan, grade: 10, old_qid: 'toan-moi01', new_qid: 'khong-co-dau' });
  // Tin: đổi câu chung ngày mai bằng câu ICT mới → bị từ chối vì khác nhánh.
  const freshTin = await A('saveExam', { title: 'Câu ICT mới', subject_id: subTin, grade: 10, duration: 45, questions: [mc('tin-ict-moi01', 1, 'ICT')], groups: { mc_ICT: 10 }, status: 'ready' });
  await A('dailyPoolAdd', { exam_id: freshTin.id, qid: 'tin-ict-moi01' });
  const pvTin = await A('dailyPreview', { day: tmr, subject_id: subTin, grade: 10 });
  const commonQ = pvTin.set.questions.find(q => (q.branch || 'common') === 'common').id;
  const err = await A.no('dailySwap', { day: tmr, subject_id: subTin, grade: 10, old_qid: commonQ, new_qid: 'tin-ict-moi01' });
  assert.match(err, /cùng nhánh/);
});

test('học sinh mới / đổi lớp / hai lớp: chưa có lớp thì không có đề; hai lớp thì có đề cả hai khối', async () => {
  const none = await S.hsnoclass('dailyToday');
  assert.deepEqual(none.grades, []); assert.deepEqual(none.sets, []);
  const only11 = await S.hs11('dailyToday');
  assert.deepEqual(only11.grades, [11]); assert.deepEqual(only11.sets, []); // khối 11 chưa có ngân hàng
  const hs11id = db.prepare("SELECT id FROM users WHERE username='hs11'").get().id;
  db.prepare("INSERT INTO members VALUES(?,?, 'active', ?)").run(cls10, hs11id, Date.now());
  const both = await S.hs11('dailyToday');
  assert.deepEqual(both.grades.sort(), [10, 11]); assert.ok(both.sets.some(s => s.subject_id === subToan));
  db.prepare('DELETE FROM members WHERE class_id=? AND user_id=?').run(cls10, hs11id);
  const back = await S.hs11('dailyToday');
  assert.deepEqual(back.grades, [11]); assert.deepEqual(back.sets, []);
});

test('ngày thi + cờ đáp án: quản trị nhập được, ngày sai bị từ chối', async () => {
  assert.deepEqual(await admin('examDate'), { date: null, official: false });
  const set = await admin('setExamDate', { date: '2027-06-25', official: false });
  assert.deepEqual(set, { date: '2027-06-25', official: false });
  assert.deepEqual(await S.hs1('examDate'), { date: '2027-06-25', official: false });
  await admin.no('setExamDate', { date: '25/06/2027', official: true });
  await S.hs1.no('setExamDate', { date: '2027-06-26', official: true });
});

test('migration: gọi dailyToday hai lần không tạo trùng; đề luyện tập cũ không bị đảo; dữ liệu cũ giữ nguyên', async () => {
  const before1 = db.prepare('SELECT count(*) n FROM daily_sets WHERE day=? AND subject_id=? AND grade=10').get(today, subToan).n;
  await S.hs1('dailyToday'); await S.hs1('dailyToday');
  const after1 = db.prepare('SELECT count(*) n FROM daily_sets WHERE day=? AND subject_id=? AND grade=10').get(today, subToan).n;
  assert.equal(before1, 1); assert.equal(after1, 1);
  // Đề luyện tập (snap) vẫn shuffle=0 và không đảo thứ tự câu.
  const { id: attId } = await A('startPractice', { id: toanId });
  const setId = db.prepare('SELECT set_id FROM attempts WHERE id=?').get(attId).set_id;
  assert.equal(db.prepare('SELECT shuffle FROM sets WHERE id=?').get(setId).shuffle, 0);
  const ord = JSON.parse(db.prepare('SELECT ord FROM attempts WHERE id=?').get(attId).ord).q;
  const content = JSON.parse(db.prepare('SELECT content FROM sets WHERE id=?').get(setId).content).map(q => q.id);
  assert.deepEqual(ord, content);
  // Cột shuffle đã có và lần migrate sau là no-op (pragma kiểm tra trước khi ALTER).
  assert.ok(db.prepare("SELECT 1 FROM pragma_table_info('sets') WHERE name='shuffle'").get());
  const nSets = db.prepare('SELECT count(*) n FROM sets').get().n;
  assert.ok(nSets > 0);
});

/* ================= Trang Hôm nay (phần 3) ================= */
const uidOf = u => db.prepare('SELECT id FROM users WHERE username=?').get(u).id;
const mkStudent = async (username, name, classId, teacher = A) => { const r = await teacher('bulkStudents', { class_id: classId, rows: [[username, name]], confirm: true }); const row = r.rows[0]; const c = client(); await loginAs(c, row.username, row.pass); S[row.username] = c; return c; };
// Gieo một lượt đề hôm nay đã nộp (mặc định Toán; sub=Tin thì lấy nhánh ICT).
// Mỗi câu 2 điểm (Toán 5 câu MC nhóm mc:10; Tin 3 chung + 2 ICT, nhóm 6/4).
const seedDaily = (username, wrong = 0, at = Date.now(), sub = subToan) => {
  const row = dailySet(today, sub); const content = JSON.parse(row.content), keys = JSON.parse(row.answers);
  const br = content.some(q => q.branch === 'ICT') && content.some(q => q.branch === 'CS') ? 'ICT' : null;
  const active = br ? content.filter(q => !['ICT', 'CS'].includes(q.branch) || q.branch === br) : content;
  const saved = {}, ord = [];
  active.forEach((q, i) => { ord.push(q.id); saved[q.id] = i < wrong ? (keys[q.id].answer + 1) % 4 : keys[q.id].answer; });
  const correct = active.length - wrong;
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,saved,ord,score,correct,total,synced) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)").run(randomUUID(), row.set_id, uidOf(username), 'daily', at - 600000, at - 540000, at, JSON.stringify(saved), JSON.stringify({ q: ord, o: {} }), correct * 2, correct, active.length);
  return { score: correct * 2, correct };
};
let cls10A2;

test('hôm nay: học sinh mới chưa có lớp — mọi khối đều có hướng dẫn, không có số giả', async () => {
  // Test phần 2 để lại ngày thi 2027-06-25 — trả về quá khứ để test này độc lập.
  await admin('setExamDate', { date: addDays(today, -1), official: true });
  const d = await S.hsnoclass('todayData');
  assert.equal(d.day, today); assert.ok(typeof d.weekday === 'string' && d.weekday.length > 0);
  assert.equal(d.exam, null);
  assert.equal(d.nextAction.kind, 'done'); assert.equal(d.nextAction.noClass, true);
  assert.equal(d.daily, undefined, 'todayData không còn trả trường daily (Bỏ Đề hôm nay 28/12)');
  assert.deepEqual(d.checklist.map(c => [c.key, c.done]), [['assigned', true], ['review', true], ['materials', true]]);
  assert.deepEqual(d.calendar, { month: today.slice(0, 7), days: [] });
  assert.deepEqual(d.weakTopics, []);
  assert.equal(d.continueLearning, null);
  assert.equal(d.classTop5, null);
  // todayData không chứa bất kỳ số chuỗi nào — chuỗi chỉ lấy từ action `streak`.
  assert.ok(!('streak' in d) && !('current' in d) && !('longest' in d) && !('total' in d), 'todayData lộ số chuỗi');
  // Action `streak` thuộc agent chuỗi (chưa vào HEAD khi commit phần này):
  // cây nào không có thì ghi chú và bỏ qua phần kiểm tra số chuỗi.
  let s = null;
  try { s = await S.hsnoclass('streak'); } catch { console.log('  (ghi chú: cây này chưa có action streak — bỏ qua phần kiểm tra số chuỗi)'); }
  if (s) { assert.equal(typeof s.current, 'number'); assert.equal(typeof s.longest, 'number'); assert.equal(typeof s.total, 'number'); }
});

test('nextAction: thứ tự ưu tiên bài đang làm dở → kỳ thi đang mở → bài sắp hết hạn → ôn câu sai → xong việc (không còn đề hôm nay)', async () => {
  cls10A2 = (await A('saveClass', { name: '10A2', grade: 10 })).id;
  // (a) Chưa vào lớp nào → xong việc + hướng dẫn nhập mã lớp.
  const { pass: pJoin } = await admin('createUser', { username: 'hsn-join', name: 'HS N Join', role: 'student' });
  S['hsn-join'] = client(); await loginAs(S['hsn-join'], 'hsn-join', pJoin);
  assert.equal((await S['hsn-join']('todayData')).nextAction.kind, 'done');
  // (b) Vào lớp 10A1 (có kỳ thi đang mở TEST01) → kỳ thi đang mở.
  db.prepare("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?, 'active', ?)").run(cls10, uidOf('hsn-join'), Date.now());
  let n = (await S['hsn-join']('todayData')).nextAction;
  assert.equal(n.kind, 'contest'); assert.equal(n.href, '#/vao-thi/TEST01');
  // (c) Gieo lượt làm dở của kỳ thi đó → tiếp tục làm bài.
  const contestSet = db.prepare("SELECT id FROM sets WHERE contest_id=(SELECT id FROM contests WHERE code='TEST01')").get().id;
  const attId = randomUUID();
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,ord,saved) VALUES(?,?,?,?,?,?,?,?)").run(attId, contestSet, uidOf('hsn-join'), 'contest', Date.now(), Date.now() + 45 * 60000, JSON.stringify({ q: [], o: {} }), '{}');
  n = (await S['hsn-join']('todayData')).nextAction;
  assert.equal(n.kind, 'doing'); assert.equal(n.href, '#/lam-bai/' + attId);
  // Kỳ thi đã làm xong thì không chặn nữa → không còn đề hôm nay nên rơi xuống xong việc.
  db.prepare('UPDATE attempts SET submitted=?, score=10, correct=1, total=1 WHERE id=?').run(Date.now(), attId);
  assert.equal((await S['hsn-join']('todayData')).nextAction.kind, 'done');
  // (e) Học sinh lớp 10A2 (không có kỳ thi): không còn đề hôm nay → xong việc.
  await mkStudent('hsn-daily', 'HS N Daily', cls10A2);
  n = (await S['hsn-daily']('todayData')).nextAction;
  assert.equal(n.kind, 'done');
  // (f) Có câu đến hạn ôn → ôn câu sai (dù đã làm đề hôm nay cũ hay chưa).
  await mkStudent('hsn-review', 'HS N Review', cls10A2);
  seedDaily('hsn-review', 0); seedDaily('hsn-review', 0, Date.now(), subTin);
  db.prepare('INSERT INTO mistakes(id,user_id,qid,question,answer,subject_id,source,stage,due,mastered) VALUES(?,?,?,?,?,?,?,0,?,0)').run(randomUUID(), uidOf('hsn-review'), 'toan-c11', '{}', '{}', subToan, 'Đề hôm nay', today);
  n = (await S['hsn-review']('todayData')).nextAction;
  assert.equal(n.kind, 'review'); assert.equal(n.href, '#/so-cau-sai');
  // (g) Không còn việc gì → xong việc.
  await mkStudent('hsn-done', 'HS N Done', cls10A2);
  seedDaily('hsn-done', 0); seedDaily('hsn-done', 0, Date.now(), subTin);
  n = (await S['hsn-done']('todayData')).nextAction;
  assert.equal(n.kind, 'done'); assert.equal(n.noClass, false);
});

test('checklist: không còn mục Đề hôm nay; làm đề hôm nay cũ không đổi checklist', async () => {
  const before = (await S['hsn-daily']('todayData')).checklist;
  assert.deepEqual(before.map(c => [c.key, c.done]), [['assigned', true], ['review', true], ['materials', true]]);
  assert.ok(!before.some(c => c.key === 'daily'), 'checklist không còn mục daily');
  const after = (await S['hsn-done']('todayData')).checklist;
  assert.deepEqual(after.map(c => [c.key, c.done]), [['assigned', true], ['review', true], ['materials', true]]);
});

test('nextAction: bài sắp hết hạn trong 24 giờ (tự luận) đứng sau kỳ thi đang mở', async () => {
  const essay = await A('saveEssay', { class_id: cls10A2, title: 'Bài tự luận sắp hết hạn', due: Date.now() + 2 * 3600e3, questions: [{ id: 'tl-due-01', text: 'Trình bày ý kiến của em.', max: 10, guide: 'Chấm theo ý.' }] });
  await A('essayAction', { id: essay.id, do: 'open' });
  await mkStudent('hsn-due', 'HS N Due', cls10A2);
  const n = (await S['hsn-due']('todayData')).nextAction;
  assert.equal(n.kind, 'due'); assert.equal(n.href, '#/tu-luan/' + essay.id);
});

test('lịch tháng: done/missed/none/future/today, rồi doing sau khi bắt đầu đề hôm nay', async () => {
  await mkStudent('hscal', 'HS N Lịch', cls10);
  // Ngày -4: có đề, chưa làm → missed. Ngày -5: đã làm (gieo lượt nộp, điểm 8).
  const set4 = randomUUID();
  db.prepare('INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos,shuffle) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(set4, null, null, 0, 'Đề hôm nay -4', subToan, 10, JSON.stringify(toanQs.slice(5, 10)), '{}', '{"mc":10}', 0, 1);
  db.prepare('INSERT INTO daily_sets(day,subject_id,grade,set_id,questions,created) VALUES(?,?,?,?,?,?)').run(addDays(today, -4), subToan, 10, set4, JSON.stringify(toanQs.slice(5, 10).map(q => ({ qid: q.id, exam_id: toanId }))), Date.now());
  const oldSetId = db.prepare('SELECT set_id FROM daily_sets WHERE day=? AND subject_id=? AND grade=?').get(addDays(today, -5), subToan, 10).set_id;
  const at5 = Date.parse(addDays(today, -5) + 'T05:00:00Z');
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,saved,ord,score,correct,total,synced) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)").run(randomUUID(), oldSetId, uidOf('hscal'), 'daily', at5 - 600000, at5 - 540000, at5, '{}', '{"q":[],"o":{}}', 8, 4, 5);
  const stateOf = (cal, day) => cal.days.find(x => x.day === day)?.state;
  let cal = (await S.hscal('todayData')).calendar;
  assert.equal(stateOf(cal, addDays(today, -5)), 'done');
  assert.equal(cal.days.find(x => x.day === addDays(today, -5)).sets[0].score, 8);
  assert.equal(stateOf(cal, addDays(today, -4)), 'missed');
  assert.equal(stateOf(cal, addDays(today, -3)), 'none');
  assert.equal(stateOf(cal, today), 'today');
  assert.equal(stateOf(cal, tmr), 'future');
  // Bộ đề Tin trong lịch hôm nay có đủ thông tin nhánh để làm lại đúng nhánh.
  const tinToday = cal.days.find(x => x.day === today).sets.find(s => s.subject === 'Tin học');
  assert.deepEqual(tinToday.branches, ['ICT', 'CS']);
  // Bắt đầu đề Toán hôm nay → hôm nay chuyển sang doing.
  const toan = (await S.hscal('dailyToday')).sets.find(s => s.subject_id === subToan);
  await S.hscal('startDaily', { set_id: toan.set_id });
  cal = (await S.hscal('todayData')).calendar;
  assert.equal(stateOf(cal, today), 'doing');
  assert.equal(cal.days.find(x => x.day === today).sets.find(s => s.subject === 'Toán').status, 'doing');
});

test('chủ đề yếu + luyện 10 câu: đủ dữ liệu thì hiện, thiếu thì ẩn; không có bản đồ kiến thức thì trả []', async () => {
  const hasK = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='k_links'").get() && db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='k_reqs'").get();
  if (!hasK) {
    console.log('  (ghi chú: cây này chưa có bảng bản đồ kiến thức — weakTopics phải trả [] và practiceReq bị từ chối)');
    assert.deepEqual((await S.hs1('todayData')).weakTopics, []);
    await S.hs1.no('practiceReq', { req_id: 'req-yeu-01' });
    return;
  }
  await mkStudent('hsyeu', 'HS N Yếu', cls10);
  db.prepare("INSERT INTO k_topics(id,subject_id,grade,name,pos,owner,created) VALUES(?,?,?,?,?,?,?)").run('top-yeu-01', subToan, 10, 'Đại số', 0, uidOf('gv.a'), Date.now());
  db.prepare("INSERT INTO k_reqs(id,topic_id,name,pos,owner,created) VALUES(?,?,?,?,?,?)").run('req-yeu-01', 'top-yeu-01', 'Giải phương trình', 0, uidOf('gv.a'), Date.now());
  db.prepare("INSERT INTO k_reqs(id,topic_id,name,pos,owner,created) VALUES(?,?,?,?,?,?)").run('req-it-01', 'top-yeu-01', 'Hệ phương trình', 0, uidOf('gv.a'), Date.now());
  const link = db.prepare("INSERT INTO k_links(id,kind,item_id,req_id,level,owner,created) VALUES(?,?,?,?,?,?,?)");
  toanQs.slice(10, 16).forEach(q => link.run(randomUUID(), 'question', q.id, 'req-yeu-01', 1, uidOf('gv.a'), Date.now()));
  toanQs.slice(16, 19).forEach(q => link.run(randomUUID(), 'question', q.id, 'req-it-01', 1, uidOf('gv.a'), Date.now()));
  // Gieo một lượt luyện: 6 câu của req-yeu-01 (5 sai, 1 đúng), 3 câu của req-it-01 (đúng hết).
  const qs = toanQs.slice(10, 19), { content, keys } = split(qs);
  const saved = {};
  qs.forEach((q, i) => { saved[q.id] = i < 5 ? (keys[q.id].answer + 1) % 4 : keys[q.id].answer; });
  const setId = randomUUID();
  db.prepare('INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos,shuffle) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(setId, null, null, 0, 'Luyện gieo', subToan, 30, JSON.stringify(content), JSON.stringify(keys), '{"mc":10}', 0, 0);
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,saved,ord,score,correct,total,synced) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)").run(randomUUID(), setId, uidOf('hsyeu'), 'practice', Date.now() - 600000, Date.now() - 540000, Date.now() - 540000, JSON.stringify(saved), JSON.stringify({ q: qs.map(q => q.id), o: {} }), 4.44, 4, 9);
  const weak = (await S.hsyeu('todayData')).weakTopics;
  assert.equal(weak.length, 1, 'chỉ req đủ 5 câu mới hiện');
  assert.equal(weak[0].req_id, 'req-yeu-01');
  assert.deepEqual([weak[0].correct, weak[0].total], [1, 6]);
  const r = await S.hsyeu('practiceReq', { req_id: 'req-yeu-01' });
  assert.ok(r.id); assert.equal(r.count, 6);
  const made = JSON.parse(db.prepare('SELECT content FROM sets WHERE id=?').get(r.set_id).content).map(q => q.id);
  assert.deepEqual(made.slice(0, 5), toanQs.slice(10, 15).map(q => q.id), 'câu từng làm sai phải đứng trước');
  const att = await S.hsyeu('attempt', { id: r.id });
  assert.ok(att.questions.length === 6 && att.questions.every(q => !('answer' in q)), 'bộ luyện không lộ đáp án');
});

test('tiếp tục học: chưa có gì → null; học liệu đã mở → material; bài đang làm dở → attempt', async () => {
  await mkStudent('hsn-cont', 'HS N Tiếp Tục', cls10A2);
  assert.equal((await S['hsn-cont']('todayData')).continueLearning, null);
  const matId = randomUUID();
  db.prepare("INSERT INTO materials(id,owner,title,subject_id,grade,public,attachments,links,created,updated) VALUES(?,?,?,?,?,?,'[]','[]',?,?)").run(matId, uidOf('gv.a'), 'Học liệu mẫu', subToan, 10, 1, Date.now(), Date.now());
  db.prepare('INSERT INTO golden_reads(user_id,material_id,first_at) VALUES(?,?,?)').run(uidOf('hsn-cont'), matId, Date.now());
  let c = (await S['hsn-cont']('todayData')).continueLearning;
  assert.equal(c.kind, 'material'); assert.equal(c.href, '#/tai-lieu/' + matId);
  const toan = (await S['hsn-cont']('dailyToday')).sets.find(s => s.subject_id === subToan);
  await S['hsn-cont']('startDaily', { set_id: toan.set_id });
  c = (await S['hsn-cont']('todayData')).continueLearning;
  assert.equal(c.kind, 'attempt'); assert.equal(c.progress, 0);
});

test('top 5 lớp hôm nay: điểm theo ngày của bộ đề, đồng điểm đồng hạng, hạng của em', async () => {
  await mkStudent('hsn-t4', 'HS N Top Bốn', cls10A2);
  seedDaily('hsn-daily', 1); // 8 điểm (chỉ Toán)
  seedDaily('hsn-t4', 2); // 6 điểm (chỉ Toán)
  // hsn-review và hsn-done đã có 10 + 10 = 20 điểm (2 môn) từ test nextAction.
  const t = (await S['hsn-daily']('todayData')).classTop5;
  assert.equal(t.class_name, '10A2');
  assert.equal(t.top[0].points, 20); assert.equal(t.top[0].rank, 1);
  assert.equal(t.top[1].points, 20); assert.equal(t.top[1].rank, 1);
  const eight = t.top.find(r => r.points === 8);
  assert.equal(eight.rank, 3, 'hai em 10 điểm đứng trên thì 8 điểm hạng 3');
  assert.equal(t.selfRank, 3); assert.equal(t.selfPoints, 8);
});

test('ngày thi: quản trị nhập + cờ dự kiến/chính thức; học sinh không nhập được; ngày sai bị từ chối', async () => {
  const future = addDays(today, 30);
  await admin('setExamDate', { date: future, official: false });
  let d = await S.hs1('todayData');
  assert.deepEqual(d.exam, { date: future, official: false, daysLeft: 30 });
  await admin('setExamDate', { date: future, official: true });
  d = await S.hs1('todayData');
  assert.equal(d.exam.official, true);
  await S.hs1.no('setExamDate', { date: future, official: true });
  await admin.no('setExamDate', { date: '2026-02-30', official: true });
  await admin('setExamDate', { date: addDays(today, -1), official: true });
  assert.equal((await S.hs1('todayData')).exam, null);
});

test('số chuỗi giống hệt nhau: todayData không chứa số chuỗi; gọi streak hai lần ra cùng số', async () => {
  const d = await S.hs1('todayData');
  assert.ok(!('streak' in d) && !('current' in d) && !('longest' in d) && !('total' in d), 'todayData lộ số chuỗi');
  let s1 = null;
  try { s1 = await S.hs1('streak'); } catch { console.log('  (ghi chú: cây này chưa có action streak — bỏ qua phần kiểm tra số chuỗi)'); return; }
  const s2 = await S.hs1('streak');
  assert.equal(s1.current, s2.current); assert.equal(s1.longest, s2.longest); assert.equal(s1.total, s2.total);
  assert.deepEqual(s1.week.map(c => c.status), s2.week.map(c => c.status));
});

/* ================= Trang Xếp hạng (phần 4) ================= */
// Gieo lượt đề hôm nay đã nộp cho một ngày bất kỳ (dùng bộ đề của ngày đó
// nếu có; không thì tạo hàng daily_sets trỏ tới bộ đề Toán hôm nay).
const seedDailyOn = (username, day, score, atMs = Date.parse(day + 'T12:00:00+07:00')) => {
  let row = dailySet(day, subToan);
  if (!row) {
    const base = dailySet(today, subToan);
    const setId = randomUUID();
    db.prepare('INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos,shuffle) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(setId, null, null, 0, 'Đề hôm nay ' + day, subToan, 10, base.content, base.answers, base.groups, 0, 1);
    db.prepare('INSERT INTO daily_sets(day,subject_id,grade,set_id,questions,created) VALUES(?,?,?,?,?,?)').run(day, subToan, 10, setId, '[]', Date.now());
    row = dailySet(day, subToan);
  }
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,saved,ord,score,correct,total,synced) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)").run(randomUUID(), row.set_id, uidOf(username), 'daily', atMs - 600000, atMs - 540000, atMs, '{}', '{"q":[]}', score, Math.round(score / 2), 5);
  return score;
};
const seedGolden = (username, day, points, kind = 'exam') => {
  db.prepare("INSERT INTO golden_ledger(id,user_id,kind,points,ref,day,at,ukey) VALUES(?,?,?,?,?,?,?,?)").run(randomUUID(), uidOf(username), kind, points, null, day, Date.parse(day + 'T12:00:00+07:00'), 'test-' + randomUUID());
};
const setNick = (username, nickname) => {
  db.prepare("INSERT INTO golden_profiles(user_id,nickname,nick_fold,avatar,public,updated) VALUES(?,?,?,?,1,?) ON CONFLICT(user_id) DO UPDATE SET nickname=excluded.nickname, nick_fold=excluded.nick_fold, public=1").run(uidOf(username), nickname, nickname.toLowerCase(), 'ca-heo', Date.now());
};
// Bỏ đệm bảng xếp hạng bằng action thật (rankOptOut cũng bỏ đệm): các test
// gieo điểm thẳng qua DB sau lần đọc đầu phải bỏ đệm trước khi đọc lại.
const bustRank = async () => { await S.hr1('rankOptOut', { hidden: false }); };
const monday = addDays(today, -((new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10))).getUTCDay() + 6) % 7));
// Ngày gieo điểm trong mục xếp hạng: sd1/sd2/sd3 là 3 ngày trong tuần này, khác
// hôm nay và khác nhau. Dùng monday/monday+1/monday+2 trực tiếp sẽ sai khi
// hôm nay là thứ Hai/Ba/Tư (trùng hôm nay → số ngày bị tính gộp, hạng đồng
// điểm đổi chỗ, test rớt dù máy chủ đúng). `today` vẫn giữ nguyên cho các
// lượt cần điểm "hôm nay" (bảng ngày); monday gốc vẫn dùng cho nhãn kỳ/tuần trước.
const weekDays = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(monday, i)).filter(d => d !== today);
const [sd1, sd2, sd3] = weekDays;
let clsR, clsR2, clsR3, clsB, clsG;
const rowKeys = r => Object.keys(r).sort();

test('xếp hạng: bục 3 hạng đầu, đồng hạng, điểm/ngày, không lộ username/email/mã nội bộ', async () => {
  clsR = (await A('saveClass', { name: '10A9', grade: 10 })).id;
  clsR2 = (await A('saveClass', { name: '10A10', grade: 10 })).id;
  clsR3 = (await A('saveClass', { name: '10A12', grade: 10 })).id;
  clsB = (await Btea('saveClass', { name: '10B1', grade: 10 })).id;
  clsG = (await A('saveClass', { name: '11A9', grade: 11 })).id;
  for (const [u, n] of [['hr1', 'Hạng Một'], ['hr2', 'Hạng Hai'], ['hr3', 'Hạng Ba'], ['hr4', 'Hạng Bốn'], ['hr5', 'Hạng Năm'], ['hr6', 'Hạng Sáu']]) await mkStudent(u, n, clsR);
  for (const [u, n] of [['hr7', 'Hạng Bảy'], ['hr8', 'Hạng Tám'], ['hr11', 'Hạng Mười Một'], ['hr12', 'Hạng Mười Hai'], ['hr13', 'Hạng Mười Ba']]) await mkStudent(u, n, clsR2);
  for (const [u, n] of [['hr21', 'Hạng Hai Mốt'], ['hr22', 'Hạng Hai Hai']]) await mkStudent(u, n, clsR3);
  for (const [u, n] of [['hg1', 'Hạng G Một'], ['hg2', 'Hạng G Hai']]) await mkStudent(u, n, clsG);
  seedDailyOn('hg1', today, 10); seedDailyOn('hg2', today, 6); // khối 11 chỉ có 2 em có điểm — để kiểm tra biệt danh ngoài lớp
  // Tuần này (lớp 10A9): hr1 30đ/3 ngày, hr2 20đ/2 ngày, hr6 10đ/1 ngày,
  // hr3 = hr4 8đ/1 ngày (đồng hạng), hr5 6đ/1 ngày (đứng cuối duy nhất).
  seedDailyOn('hr1', today, 10); seedDailyOn('hr1', sd1, 10); seedDailyOn('hr1', sd2, 10);
  seedDailyOn('hr2', today, 10); seedDailyOn('hr2', sd1, 10);
  seedDailyOn('hr6', sd1, 10);
  seedDailyOn('hr3', today, 8); seedDailyOn('hr4', today, 8); seedDailyOn('hr5', today, 6);
  const w = await S.hr1('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.equal(w.period, 'week'); assert.equal(w.scope, 'class'); assert.equal(w.classId, clsR); assert.equal(w.total, 6);
  assert.equal(w.podium.length, 3);
  assert.deepEqual(w.podium.map(r => r.points), [30, 20, 10]);
  assert.deepEqual(w.podium.map(r => r.name), ['Hạng Một', 'Hạng Hai', 'Hạng Sáu']);
  assert.deepEqual(w.list.map(r => [r.name, r.rank]).sort(), [['Hạng Ba', 4], ['Hạng Bốn', 4]]); // hr5 (hạng 6, đứng cuối duy nhất) không hiện; thứ tự đồng hạng không ổn định nên so sánh sau khi sắp xếp
  assert.ok(!w.list.some(r => r.name === 'Hạng Năm'));
  assert.deepEqual(w.me, { rank: 1, points: 30, days: 3, move: 'new', toNext: null, toNextDays: null, visible: true });
  assert.deepEqual(w.above, []);
  // Không trả username/email/mã nội bộ: mỗi dòng chỉ có các khóa hiển thị.
  for (const r of [...w.podium, ...w.list]) {
    assert.deepEqual(rowKeys(r), ['avatar', 'days', 'inClass', 'move', 'name', 'points', 'rank', 'self']);
    assert.ok(!JSON.stringify(r).includes('hr'));
  }
  assert.ok(!JSON.stringify(w).includes('hr1') && !JSON.stringify(w).includes('@'));
  // Hôm nay: hr1 = hr2 10đ/1 ngày đồng hạng 1; hr6 không có điểm hôm nay.
  const dy = await S.hr1('rankData', { board: 'daily', period: 'day', scope: 'class' });
  assert.equal(dy.total, 5);
  assert.deepEqual(dy.podium.map(r => r.rank), [1, 1, 3]);
  assert.deepEqual(dy.podium.map(r => r.points), [10, 10, 8]);
  assert.ok(dy.podium.some(r => r.name === 'Hạng Một') && dy.podium.some(r => r.name === 'Hạng Hai'));
  assert.ok(['Hạng Ba', 'Hạng Bốn'].includes(dy.podium[2].name), 'hạng 3 đồng 8đ/1 ngày nên một trong hai em');
  assert.equal(dy.list.length, 1); assert.equal(dy.list[0].points, 8); // hr5 (6đ, hạng 5) đã bị bỏ
});

test('xếp hạng: bằng điểm thì nhiều ngày hơn đứng trên; tăng/giảm hạng so với kỳ trước', async () => {
  // hr6 thêm 1 ngày → 20đ/2 ngày, đồng hạng 2 với hr2. hr4 thêm 3 ngày → 30đ/4 ngày, vượt hr1.
  seedDailyOn('hr6', sd2, 10);
  seedDailyOn('hr4', sd1, 10); seedDailyOn('hr4', sd2, 10); seedDailyOn('hr4', sd3, 2);
  // hr5 thêm 1 ngày → 8đ/2 ngày, đứng trên hr3 (8đ/1 ngày).
  seedDailyOn('hr5', sd1, 2);
  // Tuần trước: hr5 20đ/2 ngày (hạng 1), hr3 10đ/1 ngày (hạng 2); hr1/hr2/hr4/hr6 không có điểm tuần trước.
  const pm = addDays(monday, -7);
  seedDailyOn('hr5', pm, 10); seedDailyOn('hr5', addDays(pm, 1), 10);
  seedDailyOn('hr3', pm, 10);
  await bustRank();
  const w = await S.hr1('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.deepEqual([w.podium[0].name, w.podium[0].rank, w.podium[0].points, w.podium[0].days], ['Hạng Bốn', 1, 30, 4]);
  assert.deepEqual([w.podium[1].name, w.podium[1].rank, w.podium[1].points, w.podium[1].days], ['Hạng Một', 2, 30, 3]);
  assert.equal(w.podium[2].rank, 3); assert.equal(w.podium[2].points, 20); assert.equal(w.podium[2].days, 2);
  assert.ok(['Hạng Hai', 'Hạng Sáu'].includes(w.podium[2].name), 'hạng 3 đồng điểm/đồng ngày nên một trong hai em');
  assert.equal(w.list.find(r => r.name === 'Hạng Năm').rank, 5);
  assert.ok(![...w.podium, ...w.list].some(r => r.name === 'Hạng Ba'), 'Hạng Ba đứng cuối duy nhất (hạng 6) nên không hiện trong danh sách');
  // hr1 bằng điểm tối đa (30) nhưng ít ngày hơn hr4 → toNext null, cần thêm 1 ngày.
  assert.equal(w.me.rank, 2); assert.equal(w.me.toNext, null); assert.equal(w.me.toNextDays, 1);
  // Tăng/giảm hạng đọc qua hạng của chính em (em đứng cuối không nằm trong danh sách hiển thị).
  const w5 = await S.hr5('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.equal(w5.me.rank, 5); assert.equal(w5.me.move, -4); // tuần trước hạng 1, tuần này hạng 5
  const w3 = await S.hr3('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.equal(w3.me.rank, 6); assert.equal(w3.me.move, -4); // tuần trước hạng 2, tuần này hạng 6
  assert.equal(w.podium[0].move, 'new'); // hr4 chưa từng lên bảng tuần trước
});

test('xếp hạng: top 20 + hạng của em kèm 2 bạn liền trên', async () => {
  // Thêm 19 em vào 10A9: 10 em 30đ/3 ngày, 9 em 20đ/2 ngày; hr9 (mới) chỉ 2đ.
  const insU = db.prepare("INSERT INTO users(id,username,name,role,status,pass,created) VALUES(?,?,?,'student','active','x',?)");
  const insM = db.prepare('INSERT INTO members VALUES(?,?,?,?)');
  for (let i = 1; i <= 19; i++) {
    const u = 'hx' + String(i).padStart(2, '0'), id = randomUUID();
    insU.run(id, u, 'HX ' + String(i).padStart(2, '0'), Date.now());
    insM.run(clsR, id, 'active', Date.now());
    const days = i <= 10 ? 3 : 2;
    for (let j = 0; j < days; j++) seedDailyOn(u, addDays(monday, j), 10);
  }
  await mkStudent('hr9', 'Hạng Chín', clsR);
  seedDailyOn('hr9', today, 2);
  await bustRank();
  const w = await S.hr9('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.equal(w.total, 26);
  assert.equal(w.podium.length, 3); assert.equal(w.list.length, 17); // bục 3 + danh sách 17 = 20 hạng hiển thị
  assert.equal(w.me.rank, 26); assert.equal(w.me.points, 2);
  assert.equal(w.above.length, 2); // 2 bạn liền trên: Hạng Năm (8đ/2 ngày) rồi Hạng Ba (8đ/1 ngày)
  assert.deepEqual(w.above.map(r => [r.name, r.points]), [['Hạng Năm', 8], ['Hạng Ba', 8]]);
  assert.ok(![...w.podium, ...w.list].some(r => r.self), 'em ngoài top 20 không nằm trong danh sách hiển thị');
});

test('xếp hạng: dưới 3 em thì không có bục; lớp chưa có điểm thì hướng dẫn bắt đầu', async () => {
  seedDailyOn('hr21', today, 10); seedDailyOn('hr22', today, 6);
  const two = await S.hr21('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.equal(two.total, 2); assert.deepEqual(two.podium, []);
  assert.deepEqual(two.list.map(r => [r.name, r.rank]), [['Hạng Hai Mốt', 1], ['Hạng Hai Hai', 2]]);
  const none = await S.hs11('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.equal(none.total, 0); assert.match(none.notice, /Chưa có ai/);
  assert.equal(none.me.rank, null); assert.equal(none.me.points, 0);
});

test('xếp hạng: người đứng cuối duy nhất không hiện, nhưng vẫn thấy hạng của mình', async () => {
  seedDailyOn('hr7', today, 10); seedDailyOn('hr11', today, 8); seedDailyOn('hr12', today, 8); seedDailyOn('hr8', today, 4); seedDailyOn('hr13', today, 2);
  const w = await S.hr7('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.equal(w.total, 5); assert.equal(w.podium.length, 3); assert.equal(w.list.length, 1);
  assert.equal(w.list[0].name, 'Hạng Tám'); // hạng 4; Hạng Mười Ba (hạng 5, cuối duy nhất) không hiện
  assert.ok(![...w.podium, ...w.list].some(r => r.name === 'Hạng Mười Ba'));
  const me = await S.hr13('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.equal(me.me.rank, 5); assert.equal(me.me.points, 2);
  assert.equal(me.above.length, 2); assert.equal(me.above[1].name, 'Hạng Tám'); // bạn liền trên gần nhất là 4đ
  assert.ok(['Hạng Mười Một', 'Hạng Mười Hai'].includes(me.above[0].name) && me.above[0].points === 8, 'bạn liền trên thứ hai đồng 8đ/1 ngày nên một trong hai em');
});

test('xếp hạng: riêng tư — tên thật trong lớp, biệt danh ngoài lớp, tắt hiển thị, tắt cả lớp, giáo viên/quản trị/bài thử', async () => {
  setNick('hg1', 'BiDanhBay');
  // Phạm vi khối 11 (chỉ 2 em có điểm): hg1 ở lớp khác hiện biệt danh; hg2 không có biệt danh thì hiện "Học sinh lớp 11".
  const g = await S.hs11('rankData', { board: 'daily', period: 'week', scope: 'grade' });
  assert.equal(g.total, 2); assert.deepEqual(g.podium, []);
  assert.deepEqual(g.list.map(r => [r.name, r.inClass]), [['BiDanhBay', false], ['Học sinh lớp 11', false]]);
  // Toàn trường đông (top 20 chật): kiểm tra hàng của chính em vẫn hiện họ tên thật trong lớp.
  const s = await S.hr1('rankData', { board: 'daily', period: 'week', scope: 'school' });
  assert.ok(s.total > 20);
  assert.ok([...s.podium, ...s.list].find(r => r.name === 'Hạng Một').inClass, 'trong lớp hiện họ tên thật');
  // hr2 tắt hiển thị: biến khỏi bảng của người khác, vẫn thấy hạng của mình.
  assert.deepEqual(await S.hr2('rankOptOut', { hidden: true }), { hidden: true });
  const w1 = await S.hr1('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.ok(!JSON.stringify([...w1.podium, ...w1.list]).includes('Hạng Hai'));
  const w2 = await S.hr2('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.equal(w2.me.rank, 13); assert.equal(w2.me.visible, false); // 12 em 30đ (Hạng Một, Hạng Bốn + 10 em hx) đứng trên Hạng Hai 20đ
  assert.deepEqual(await S.hr2('rankOptOut', { hidden: false }), { hidden: false });
  const w1b = await S.hr1('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.equal(w1b.total, w1.total + 1, 'bật lại hiển thị thì tổng số em trên bảng tăng 1');
  const w2b = await S.hr2('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.equal(w2b.me.visible, true); // (không kiểm tra Hạng Hai nằm trong top 20 hiển thị vì hạng 13 đồng hạng với 10 em khác)
  // Giáo viên tắt cả lớp (show_rank = 0): học sinh không xem được danh sách, vẫn thấy hạng mình; giáo viên vẫn xem được.
  db.prepare('UPDATE classes SET show_rank=0 WHERE id=?').run(clsR);
  const off = await S.hr1('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.match(off.notice, /đã tắt bảng xếp hạng/); assert.deepEqual(off.podium, []); assert.deepEqual(off.list, []);
  assert.equal(off.me.rank, 2);
  const tOff = await A('rankData', { board: 'daily', period: 'week', scope: 'class', class_id: clsR });
  assert.ok(tOff.total > 0, 'giáo viên vẫn xem được bảng lớp khi show_rank tắt');
  db.prepare('UPDATE classes SET show_rank=1 WHERE id=?').run(clsR);
  // Giáo viên: chỉ xem lớp mình phụ trách; xin lớp của giáo viên khác thì về lớp đầu của mình; giáo viên chưa có lớp thì báo.
  const t = await A('rankData', { board: 'daily', period: 'week', scope: 'class', class_id: clsR });
  assert.equal(t.scope, 'class'); assert.equal(t.classId, clsR); assert.equal(t.me, null);
  assert.ok(t.classes.some(c => c.id === clsR));
  const tOther = await A('rankData', { board: 'daily', period: 'week', scope: 'class', class_id: clsB });
  assert.equal(tOther.classId, cls10, 'xin lớp của giáo viên khác phải về lớp đầu của mình');
  const tOwn = await Btea('rankData', { board: 'daily', period: 'week', scope: 'class', class_id: clsR });
  assert.equal(tOwn.classId, clsB, 'xin lớp của giáo viên khác phải về lớp của mình (10B1)');
  assert.equal(tOwn.total, 0, 'lớp 10B1 chưa có ai làm đề hôm nay');
  const { pass: pC } = await admin('createUser', { username: 'gv.c', name: 'GV C', role: 'teacher' });
  const C = client(); await loginAs(C, 'gv.c', pC);
  const tNone = await C('rankData', { board: 'daily', period: 'week', scope: 'class', class_id: clsR });
  assert.match(tNone.notice, /chưa có lớp/);
  // Quản trị viên XEM ĐƯỢC bảng Chăm học (gộp vào Bảng vàng, ĐỢT 1 lỗi 2,
  // 28/12): chỉ xem như giáo viên, không vào bảng; xin phạm vi trường thì
  // vẫn về phạm vi lớp (chọn lớp trong mọi lớp).
  const adm = await admin('rankData', { board: 'daily', period: 'week', scope: 'school' });
  assert.equal(adm.scope, 'class'); assert.equal(adm.me, null);
  assert.ok(adm.total > 0, 'quản trị xem được bảng lớp');
  assert.ok(adm.classes.length >= 2, 'quản trị thấy mọi lớp, không chỉ lớp mình phụ trách');
  // Bài làm thử không vào bảng: gieo lượt trial 10đ cho hr5, điểm Làm đề tuần của hr5 không đổi.
  // (Đọc qua hạng của chính em vì hạng 24 không nằm trong top 20 hiển thị; bỏ đệm trước lần đọc sau.)
  const before = (await S.hr5('rankData', { board: 'daily', period: 'week', scope: 'class' })).me.points;
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,saved,ord,score,correct,total,synced) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)").run(randomUUID(), dailySet(today, subToan).set_id, uidOf('hr5'), 'trial', Date.now() - 600000, Date.now() - 540000, Date.now(), '{}', '{"q":[]}', 10, 5, 5);
  await bustRank();
  const after = (await S.hr5('rankData', { board: 'daily', period: 'week', scope: 'class' })).me.points;
  assert.equal(after, before);
});

test('xếp hạng: kỳ ngày/tuần/tháng/học kỳ + nhãn kỳ', async () => {
  // Gieo trước mọi lần đọc tháng/học kỳ (đệm 60 giây giữ nguyên số sau lần đọc đầu).
  const y = +today.slice(0, 4), m = +today.slice(5, 7);
  const prevMonthDay = addDays(today.slice(0, 8) + '01', -5);
  seedDailyOn('hr1', prevMonthDay, 10); // tháng trước, cùng học kỳ
  const prevSemDay = m >= 9 ? `${y}-08-15` : `${y - 1}-08-15`;
  seedDailyOn('hr2', prevSemDay, 10); // học kỳ trước
  const dmy = d => d.split('-').reverse().join('/');
  const dy = await S.hr1('rankData', { board: 'daily', period: 'day', scope: 'class' });
  assert.equal(dy.periodLabel, 'Hôm nay · ' + dmy(today));
  const wk = await S.hr1('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.equal(wk.periodLabel, 'Tuần này · ' + dmy(monday) + ' – ' + dmy(addDays(monday, 6)));
  const mo = await S.hr1('rankData', { board: 'daily', period: 'month', scope: 'class' });
  assert.equal(mo.periodLabel, `Tháng ${+today.slice(5, 7)}/${today.slice(0, 4)}`);
  const se = await S.hr1('rankData', { board: 'daily', period: 'semester', scope: 'class' });
  assert.equal(se.periodLabel, m >= 9 ? `Học kỳ 1 · ${y}–${y + 1}` : m === 1 ? `Học kỳ 1 · ${y - 1}–${y}` : `Học kỳ 2 · ${y - 1}–${y}`);
  // Tháng trước (cùng học kỳ) có điểm nhưng không vào bảng tháng này; học kỳ vẫn tính.
  assert.equal(mo.podium[0].points, 30); // tháng này hr1 vẫn 30đ (điểm tháng trước không tính)
  assert.equal([...se.podium, ...se.list].find(r => r.name === 'Hạng Một').points, 40);
  // Học kỳ trước không vào học kỳ này (đọc qua hạng của chính em vì hạng 13 có thể rớt khỏi top 20 hiển thị).
  const w2se = await S.hr2('rankData', { board: 'daily', period: 'semester', scope: 'class' });
  assert.equal(w2se.me.points, 20);
});

test('xếp hạng: bảng Chăm học ẩn khi sổ điểm trống, hiện khi có điểm; tắt công khai thì ẩn', async () => {
  db.prepare('DELETE FROM golden_ledger').run();
  const empty = await S.hr1('rankData', { board: 'golden', period: 'week', scope: 'class' });
  assert.equal(empty.goldenAvailable, false); assert.match(empty.notice, /chưa sẵn sàng/);
  assert.deepEqual(empty.podium, []); assert.deepEqual(empty.list, []);
  // Bảng Làm đề không bị ảnh hưởng khi sổ điểm trống.
  const d = await S.hr1('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.ok(d.total > 0);
  seedGolden('hr1', today, 5); seedGolden('hr1', sd1, 3); seedGolden('hr2', today, 4); seedGolden('hr3', today, 4);
  const g = await S.hr1('rankData', { board: 'golden', period: 'week', scope: 'class' });
  assert.equal(g.goldenAvailable, true); assert.equal(g.total, 3);
  assert.deepEqual([g.podium[0].name, g.podium[0].points, g.podium[0].days], ['Hạng Một', 8, 2]);
  assert.deepEqual(g.podium.slice(1).map(r => r.points), [4, 4]);
  assert.deepEqual(new Set(g.podium.slice(1).map(r => r.name)), new Set(['Hạng Hai', 'Hạng Ba'])); // đồng 4đ/1 ngày nên thứ tự không ổn định
  assert.equal(g.me.points, 8); assert.equal(g.me.days, 2);
  // Tắt công khai toàn cục → bảng Chăm học ẩn.
  db.prepare("INSERT INTO golden_settings(key,value) VALUES('public_off','1') ON CONFLICT(key) DO UPDATE SET value='1'").run();
  const off = await S.hr1('rankData', { board: 'golden', period: 'week', scope: 'class' });
  assert.equal(off.goldenAvailable, false);
  db.prepare("INSERT INTO golden_settings(key,value) VALUES('public_off','0') ON CONFLICT(key) DO UPDATE SET value='0'").run();
  assert.equal((await S.hr1('rankData', { board: 'golden', period: 'week', scope: 'class' })).goldenAvailable, true);
});

test('xếp hạng: nộp sau nửa đêm vẫn tính cho ngày bắt đầu (ngày của bộ đề)', async () => {
  await mkStudent('hr10', 'Hạng Mười', clsR);
  // Lượt làm bộ đề hôm qua, nộp lúc 00:05 hôm nay.
  seedDailyOn('hr10', yday, 8, Date.parse(today + 'T00:05:00+07:00'));
  await bustRank();
  const dy = await S.hr10('rankData', { board: 'daily', period: 'day', scope: 'class' });
  assert.equal(dy.me.rank, null); // hôm nay em chưa có điểm
  // Hôm qua có thể thuộc tuần trước (khi hôm nay là thứ Hai): kiểm tra bảng
  // của kỳ chứa ngày bộ đề (tuần này, cùng tháng thì bảng tháng, không thì bảng học kỳ).
  const period = yday >= monday ? 'week' : (yday.slice(0, 7) === today.slice(0, 7) ? 'month' : 'semester');
  const wk = await S.hr10('rankData', { board: 'daily', period, scope: 'class' });
  assert.equal(wk.me.points, 8); assert.equal(wk.me.days, 1); // tính cho ngày hôm qua (ngày của bộ đề), không phải ngày nộp
});

test('xếp hạng: đệm 60 giây + nộp đề hôm nay thì bỏ đệm', async () => {
  await S.hs4('myResults'); // sweep() chạy trong myResults: nộp hết lượt quá hạn đang mở
  assert.equal(db.prepare("SELECT count(*) n FROM attempts WHERE kind='daily' AND submitted IS NULL AND deadline+5000<?").get(Date.now()).n, 0, 'không còn lượt đề hôm nay quá hạn đang mở (sweep mới không bỏ đệm ngoài ý muốn)');
  const before = await S.hr8('rankData', { board: 'daily', period: 'week', scope: 'class' });
  const hr8Before = [...before.podium, ...before.list].find(r => r.name === 'Hạng Tám');
  assert.equal(hr8Before.points, 4);
  // Chèn thẳng lượt Tin hôm nay 10đ cho hr8 (không qua API nên đệm chưa bỏ).
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,saved,ord,score,correct,total,synced) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)").run(randomUUID(), dailySet(today, subTin).set_id, uidOf('hr8'), 'daily', Date.now() - 600000, Date.now() - 540000, Date.now(), '{}', '{"q":[]}', 10, 5, 5);
  const cached = await S.hr8('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.equal([...cached.podium, ...cached.list].find(r => r.name === 'Hạng Tám').points, 4, 'đệm 60 giây: điểm mới chèn thẳng chưa hiện');
  // hr7 nộp đề Tin hôm nay thật qua API → finish() bỏ đệm → điểm mới hiện.
  const tin = (await S.hr7('dailyToday')).sets.find(s => s.subject_id === subTin);
  const st = await S.hr7('startDaily', { set_id: tin.set_id, branch: 'ICT' });
  const att = await S.hr7('attempt', { id: st.id });
  const keys = JSON.parse(db.prepare('SELECT answers FROM sets WHERE id=?').get(tin.set_id).answers);
  await S.hr7('saveAttempt', { id: st.id, changes: att.questions.map((q, i) => ({ id: q.id, v: keys[q.id].answer, t: Date.now() + i })) });
  await S.hr7('submitAttempt', { id: st.id });
  const fresh = await S.hr8('rankData', { board: 'daily', period: 'week', scope: 'class' });
  assert.equal([...fresh.podium, ...fresh.list].find(r => r.name === 'Hạng Tám').points, 14, 'sau khi nộp đề hôm nay, đệm đã bỏ và điểm mới hiện');
  assert.ok([...fresh.podium, ...fresh.list].some(r => r.name === 'Hạng Bảy' && r.points === 20));
});

test('xếp hạng: script tính lại từ bài làm gốc in đúng top 10 + đối soát', async () => {
  const out = execFileSync(process.execPath, ['scripts/recompute-rank.mjs', '--board', 'daily', '--period', 'week', '--scope', 'school'], { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  assert.match(out, /Bảng: Làm đề · Tuần này/);
  assert.match(out, /Tổng số học sinh có điểm: \d+/);
  const tops = out.split('\n').filter(l => /^#\d+ /.test(l));
  assert.equal(tops.length, 10);
  assert.match(out, /Đối soát gốc: \d+ lượt đề hôm nay đã nộp · \d+ học sinh · tổng \d+ điểm/);
  const outG = execFileSync(process.execPath, ['scripts/recompute-rank.mjs', '--board', 'golden', '--period', 'week', '--scope', 'school'], { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  assert.match(outG, /Bảng: Chăm học · Tuần này/);
  assert.match(outG, /Đối soát gốc: \d+ dòng sổ điểm/);
});

test('hiệu năng: 1.000 học sinh × 30 ngày — đo thời gian mở trang Hôm nay và Xếp hạng', async () => {
  const clsP = (await A('saveClass', { name: '10A11', grade: 10 })).id;
  await mkStudent('perf1', 'Hiệu Năng Một', clsP);
  const base = dailySet(today, subToan);
  const insU = db.prepare("INSERT INTO users(id,username,name,role,status,pass,created) VALUES(?,?,?,'student','active','x',?)");
  const insM = db.prepare('INSERT INTO members VALUES(?,?,?,?)');
  const insSet = db.prepare('INSERT OR IGNORE INTO daily_sets(day,subject_id,grade,set_id,questions,created) VALUES(?,?,?,?,?,?)');
  const insA = db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,saved,ord,score,correct,total,synced) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)");
  const insG = db.prepare("INSERT INTO golden_ledger(id,user_id,kind,points,ref,day,at,ukey) VALUES(?,?,?,?,?,?,?,?)");
  const nowMs = Date.now();
  const days = Array.from({ length: 30 }, (_, j) => addDays(today, j - 29));
  db.exec('BEGIN');
  const ids = [uidOf('perf1')];
  for (let i = 2; i <= 1000; i++) {
    const id = randomUUID();
    insU.run(id, 'pf' + String(i).padStart(4, '0'), 'PF ' + i, nowMs);
    insM.run(clsP, id, 'active', nowMs);
    ids.push(id);
  }
  for (const day of days) insSet.run(day, subToan, 10, base.set_id, '[]', nowMs);
  for (let i = 0; i < ids.length; i++) {
    for (let j = 0; j < 30; j++) {
      const at = Date.parse(days[j] + 'T12:00:00+07:00'), sc = (i + j) % 11;
      insA.run(randomUUID(), base.set_id, ids[i], 'daily', at - 600000, at - 540000, at, '{}', '{"q":[]}', sc, Math.round(sc / 2), 5);
      insG.run(randomUUID(), ids[i], 'exam', 1 + ((i + j) % 3), null, days[j], at, `perf-${i}-${j}`);
    }
  }
  db.exec('COMMIT');
  const t0 = Date.now();
  const rd = await S.perf1('rankData', { board: 'daily', period: 'semester', scope: 'school' });
  const t1 = Date.now();
  const rg = await S.perf1('rankData', { board: 'golden', period: 'semester', scope: 'school' });
  const t2 = Date.now();
  const td = await S.perf1('todayData');
  const t3 = Date.now();
  console.log(`  (hiệu năng: rank Làm đề ${t1 - t0}ms · rank Chăm học ${t2 - t1}ms · todayData ${t3 - t2}ms — 1.000 học sinh × 30 ngày)`);
  assert.ok(rd.total >= 1000, 'bảng trường phải thấy 1.000 học sinh hiệu năng');
  assert.ok(rg.total >= 1000);
  assert.ok(td.day === today);
  assert.ok(t1 - t0 < 3000, `rank Làm đề quá chậm: ${t1 - t0}ms`);
  assert.ok(t2 - t1 < 3000, `rank Chăm học quá chậm: ${t2 - t1}ms`);
  assert.ok(t3 - t2 < 3000, `todayData quá chậm: ${t3 - t2}ms`);
});

/* ================= Trang Hôm nay — giáo viên + quản trị đề hôm nay (phần 5) ================= */
let clsT5, clsT5B, essayId, essayQid;
const seedDailyWrong = (username, setId, wrongCount) => {
  const row = db.prepare('SELECT content, answers FROM sets WHERE id=?').get(setId);
  const content = JSON.parse(row.content), keys = JSON.parse(row.answers), saved = {}, ord = [];
  const wrongIds = content.slice(0, wrongCount).map(q => q.id);
  content.forEach(q => { ord.push(q.id); const w = wrongIds.includes(q.id); saved[q.id] = w ? (keys[q.id].answer + 1) % 4 : keys[q.id].answer; });
  const correct = content.length - wrongIds.length, t = Date.now();
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,saved,ord,score,correct,total,synced) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)").run(randomUUID(), setId, uidOf(username), 'daily', t - 600000, t - 540000, t, JSON.stringify(saved), JSON.stringify({ q: ord, o: {} }), correct * 2, correct, content.length);
  return wrongIds;
};

test('trang hôm nay giáo viên: kỳ thi đang mở, bài chờ chấm, chờ duyệt, hết hạn hôm nay, vắng ≥5 ngày (không còn thẻ đề hôm nay)', async () => {
  clsT5 = (await A('saveClass', { name: '10T5', grade: 10 })).id;
  clsT5B = (await Btea('saveClass', { name: '10T5B', grade: 10 })).id;
  await mkStudent('t5a', 'Em A Năm', clsT5);
  await mkStudent('t5e', 'Em E Năm', clsT5);
  await mkStudent('t5d', 'Em D Năm', clsT5B, Btea);
  await mkStudent('t5b', 'Em B Năm', clsT5);
  db.prepare('UPDATE members SET joined=? WHERE class_id=? AND user_id=?').run(Date.now() - 10 * 864e5, clsT5, uidOf('t5b'));
  db.prepare('UPDATE members SET joined=? WHERE class_id=? AND user_id=?').run(Date.now() - 10 * 864e5, clsT5B, uidOf('t5d'));
  const { pass: pC } = await admin('createUser', { username: 't5c', name: 'Em C Năm', role: 'student' });
  db.prepare("INSERT INTO members VALUES(?,?,'pending',?)").run(clsT5, uidOf('t5c'), Date.now());
  const contestId = (await A('createContest', { title: 'Kiểm tra 15 phút', sets: [{ exam_id: toanId, duration: 15 }], class_ids: [clsT5], open_at: Date.now() - 3600e3, close_at: Math.min(Date.now() + 3 * 3600e3, Date.parse(today + 'T16:59:00Z')), max_attempts: 1, monitor: 'log', reveal: 'after' })).id;
  await A('createContest', { title: 'Kiểm tra ngày mai', sets: [{ exam_id: toanId, duration: 15 }], class_ids: [clsT5], open_at: Date.now() - 3600e3, close_at: Date.parse(addDays(today, 1) + 'T16:00:00Z'), max_attempts: 1, monitor: 'log', reveal: 'after' });
  const cSet = db.prepare('SELECT id FROM sets WHERE contest_id=?').get(contestId).id;
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,saved,ord,score,correct,total,synced) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)").run(randomUUID(), cSet, uidOf('t5a'), 'contest', Date.now() - 600000, Date.now() - 540000, Date.now(), '{}', '{"q":[],"o":{}}', 8, 4, 5);
  essayId = (await A('saveEssay', { class_id: clsT5, title: 'Viết đoạn văn', due: Math.min(Date.now() + 2 * 3600e3, Date.parse(today + 'T16:59:00Z')), questions: [{ text: 'Viết đoạn văn 200 chữ.', max: 10 }] })).id;
  await A('essayAction', { id: essayId, do: 'open' });
  essayQid = (await A('essay', { id: essayId })).questions[0].id;
  await S.t5a('saveEssaySub', { id: essayId, answers: { [essayQid]: { text: 'Bài làm của em A.' } }, submit: true });
  await S.t5e('saveEssaySub', { id: essayId, answers: { [essayQid]: { text: 'Bài làm của em E.' } }, submit: true });
  const subA = (await A('essay', { id: essayId })).subs.find(s => s.user_id === uidOf('t5a'));
  await A('gradeEssaySub', { id: subA.id, scores: { [essayQid]: 8 } });
  const tSet = dailySet(today, subToan);
  const w1 = seedDailyWrong('t5a', tSet.set_id, 1);
  seedDailyWrong('t5e', tSet.set_id, 2);
  const d = await A('teacherToday');
  assert.equal(d.day, today);
  assert.ok(d.classes.some(c => c.id === clsT5 && c.name === '10T5'));
  const oc = d.openContests.find(c => c.id === contestId);
  assert.ok(oc, 'kỳ thi đang mở phải hiện'); assert.equal(oc.done, 1); assert.equal(oc.members, 3); // t5a + t5e + t5b đang học (t5c chờ duyệt không tính)
  const ep = d.essaysPending.find(e => e.id === essayId);
  assert.ok(ep, 'bài tự luận còn 1 bài chưa chấm phải hiện'); assert.equal(ep.pending, 1); assert.equal(ep.subs, 2); assert.equal(ep.graded, 1);
  assert.ok(d.pending.some(p => p.name === 'Em C Năm' && p.class_name === '10T5'), 'học sinh chờ duyệt phải hiện');
  assert.ok(d.expiringToday.contests.some(c => c.id === contestId), 'kỳ thi hết hạn hôm nay phải hiện');
  assert.ok(!d.expiringToday.contests.some(c => c.title === 'Kiểm tra ngày mai'), 'kỳ thi hết hạn ngày mai không hiện');
  assert.ok(d.expiringToday.essays.some(e => e.id === essayId), 'bài tự luận hết hạn hôm nay phải hiện');
  const ab = d.absent.find(a => a.name === 'Em B Năm');
  assert.ok(ab, 'em vắng 10 ngày phải hiện'); assert.ok(ab.days >= 5);
  assert.ok(!d.absent.some(a => a.name === 'Em D Năm'), 'thầy A không thấy em vắng lớp thầy B');
  assert.ok(!d.absent.some(a => a.name === 'Em A Năm'), 'em vừa học hôm nay không vắng');
  assert.ok(!('dailyByClass' in d) && !('mostMissed' in d) && !('pool' in d) && !('revealAfter21' in d), 'teacherToday không còn trường đề hôm nay');
  assert.equal(d.exam.official, true, 'ngày thi đang là chính thức (phần 3 để lại)');
});

test('trang hôm nay giáo viên: thầy khác chỉ thấy lớp mình; quản trị thấy mọi lớp', async () => {
  const dB = await Btea('teacherToday');
  assert.ok(dB.absent.some(a => a.name === 'Em D Năm'), 'thầy B thấy em vắng lớp mình');
  assert.ok(!dB.absent.some(a => a.name === 'Em B Năm'), 'thầy B không thấy em vắng lớp thầy A');
  assert.equal(dB.openContests.length, 0, 'thầy B chưa giao kỳ thi nào');
  assert.ok(!dB.pending.some(p => p.name === 'Em C Năm'), 'thầy B không thấy học sinh chờ duyệt lớp thầy A');
  const dAd = await admin('teacherToday');
  assert.ok(dAd.absent.some(a => a.name === 'Em B Năm'));
  assert.ok(dAd.absent.some(a => a.name === 'Em D Năm'));
  assert.ok(dAd.classes.some(c => c.id === clsT5) && dAd.classes.some(c => c.id === clsT5B));
  assert.ok(dAd.openContests.some(c => c.title === 'Kiểm tra 15 phút'));
});

test('quản trị đề hôm nay: xem ngân hàng câu, thêm/bỏ đánh dấu, ứng viên đổi câu, quyền truy cập', async () => {
  const pool = await A('dailyPool', { exam_id: toanId });
  assert.ok(pool.questions.some(q => q.id === 'toan-c01' && q.inPool), 'câu đã đánh dấu từ phần 2 phải hiện cờ');
  assert.ok(pool.questions.every(q => typeof q.usable === 'boolean' && Array.isArray(q.problems)));
  const fresh = (await A('saveExam', { title: 'Ngân hàng thử', subject_id: subToan, grade: 10, duration: 45, questions: Array.from({ length: 6 }, (_, i) => ({ id: `moi-c${i + 1}`, type: 'mc', text: `Câu mới ${i + 1}`, options: ['1', '2', '3', '4'], answer: 0 })), groups: { mc: 10 }, status: 'ready' })).id;
  const before = await A('dailyPool', { exam_id: fresh });
  assert.ok(before.questions.every(q => !q.inPool), 'đề mới chưa có câu nào đánh dấu');
  await A('dailyPoolAdd', { exam_id: fresh, qid: 'moi-c1' });
  assert.ok((await A('dailyPool', { exam_id: fresh })).questions.find(q => q.id === 'moi-c1').inPool);
  await A('dailyPoolRemove', { exam_id: fresh, qid: 'moi-c1' });
  assert.ok(!(await A('dailyPool', { exam_id: fresh })).questions.find(q => q.id === 'moi-c1').inPool);
  await Btea.no('dailyPool', { exam_id: toanId });
  await S.hs1.no('dailyPool', { exam_id: toanId });
  assert.ok((await admin('dailyPool', { exam_id: toanId })).questions.length > 0, 'quản trị xem được ngân hàng của giáo viên');
  const cands = await A('dailyCandidates', { day: addDays(today, 1), subject_id: subTin, grade: 10 });
  assert.ok(cands.length > 0, 'ngày mai còn ứng viên Tin');
  assert.ok(cands.every(q => !('_exam' in q) && q.answer !== undefined), 'ứng viên kèm đáp án nhưng không lộ mã đề chứa câu');
});

test('quản trị đề hôm nay: chỉ quản trị nhập ngày thi và đổi cờ hiện đáp án sau 21:00', async () => {
  await A.no('setExamDate', { date: addDays(today, 40), official: true });
  await A.no('setDailyReveal', { after21: true });
  await admin('setExamDate', { date: addDays(today, 40), official: false });
  assert.deepEqual(await A('examDate'), { date: addDays(today, 40), official: false });
  await admin('setDailyReveal', { after21: true });
  assert.deepEqual(await admin('dailyReveal'), { after21: true });
  await admin('setExamDate', { date: addDays(today, 30), official: true });
  await admin('setDailyReveal', { after21: false });
});

test('trang hôm nay giáo viên: giáo viên mới chưa có lớp thì không ô trống, không còn trường đề hôm nay', async () => {
  const { pass: pN } = await admin('createUser', { username: 'gv.moi', name: 'GV Mới', role: 'teacher' });
  const N = client(); await loginAs(N, 'gv.moi', pN);
  const d = await N('teacherToday');
  assert.deepEqual(d.classes, []);
  assert.deepEqual(d.openContests, []);
  assert.deepEqual(d.absent, []);
  assert.ok(!('dailyByClass' in d) && !('mostMissed' in d) && !('pool' in d) && !('revealAfter21' in d), 'teacherToday không còn trường đề hôm nay');
  assert.ok('exam' in d, 'teacherToday vẫn trả ngày thi');
});

test('trang hôm nay giáo viên: lớp không còn thẻ đề hôm nay, dữ liệu lớp vẫn hiện', async () => {
  const d = await A('teacherToday');
  const c11 = d.classes.find(c => c.id === cls11);
  assert.ok(c11, 'lớp 11A1 của thầy A phải hiện');
  assert.ok(!('dailyByClass' in d), 'không còn số liệu đề hôm nay theo lớp');
});

test('trang hôm nay giáo viên: học sinh không gọi được; không lộ tên đăng nhập/email', async () => {
  await S.hs1.no('teacherToday');
  const d = await A('teacherToday');
  const s = JSON.stringify(d);
  assert.ok(!s.includes('hs1') && !s.includes('t5a') && !s.includes('@'), 'không lộ tên đăng nhập hay email');
});
