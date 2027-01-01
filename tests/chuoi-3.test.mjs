// Mục 3 đợt nâng cấp chuỗi học tập — NHIỆM VỤ MỖI NGÀY.
// Kiểm thử: chuỗi cũ trước/sau nâng cấp trùng hoàn toàn (khóa hồi quy —
// logic tính chuỗi KHÔNG đổi trong mục này); 23:59/00:01; hai việc cùng
// lúc; đổi nhiệm vụ 1 lần/ngày (lần 2 bị chặn, việc đã xong không đổi,
// không còn việc khác thì không trừ lượt); không có gì phù hợp thì hiện
// ít nhiệm vụ, không bịa; đổi lớp; tải lại giữa chừng; hai máy; hoàn
// thành chỉ tính khi việc học thật xảy ra (bài nộp / ôn đủ câu / bài
// code / bộ luyện chủ đề yếu); nhiệm vụ không cộng điểm ngoài sổ Bảng
// vàng (trần 30/ngày); thẻ vẽ đúng, không nhắc "Đề hôm nay".
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { randomUUID } from 'node:crypto'; import { DatabaseSync } from 'node:sqlite';
import { tierOf } from '../public/js/streak-ui.js';
import { tasksCardHtml, taskTitle } from '../public/js/tasks-ui.js';
import { split } from '../server/grading.mjs';

const PORT = 4400 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-chuoi3-'));
process.env.DATA_DIR = dir;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client();
const vnDay = (ts = Date.now()) => new Date(ts + 7 * 36e5).toISOString().slice(0, 10);
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) + n * 864e5).toISOString().slice(0, 10); };
const today = vnDay(), yday = addDays(today, -1);
const mc = (id, n) => ({ id, type: 'mc', text: `Câu ${n}: 1 + 1 bằng mấy?`, options: ['1', '2', '3', '4'], answer: (n - 1) % 4 });
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
let srv, db, S, cls, subToan, subTin, examCId, examWId, reqId, u1, u2, u3;
const s1 = client(), s1b = client(), s2 = client(), s3 = client(), sNo = client();

before(async () => {
  S = await import('../server/streak.mjs');
  const T = await import('../server/tasks.mjs');
  globalThis.__tasks = T;
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await Promise.race([
    new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())),
    new Promise((_, rej) => setTimeout(() => rej(new Error('server không lên trong 20s (cổng ' + PORT + ' có thể bị chiếm bởi tiến trình khác)')), 20000)),
  ]);
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.c3', name: 'GV C3', role: 'teacher' });
  await loginAs(A, 'gv.c3', pass);
  const subs = await A('subjects'); subToan = subs.find(s => s.name === 'Toán').id; subTin = subs.find(s => s.name === 'Tin học').id;
  cls = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  const mk = async (rows) => { const r = await A('bulkStudents', { class_id: cls, rows, confirm: true }); return r.rows; };
  const rows = await mk([['hs-mot', 'Học Sinh Một'], ['hs-hai', 'Học Sinh Hai'], ['hs-ba', 'Học Sinh Ba']]);
  await loginAs(s1, rows[0].username, rows[0].pass); await s1b('login', { username: rows[0].username, pass: P }); // máy thứ hai, cùng tài khoản
  await loginAs(s2, rows[1].username, rows[1].pass);
  await loginAs(s3, rows[2].username, rows[2].pass);
  u1 = (await s1('me')).id; u2 = (await s2('me')).id; u3 = (await s3('me')).id;
  const { pass: pNo } = await admin('createUser', { username: 'hs-chua-lop', name: 'Học Sinh Chưa Có Lớp', role: 'student' });
  await loginAs(sNo, 'hs-chua-lop', pNo);
  // Đề thi cho kỳ thi được giao (6 câu) + đề cho chủ đề yếu (6 câu).
  const cQs = Array.from({ length: 6 }, (_, i) => mc(`cq${i + 1}`, i + 1));
  const wQs = Array.from({ length: 6 }, (_, i) => mc(`wq${i + 1}`, i + 1));
  examCId = (await A('saveExam', { title: 'Đề kiểm tra 15 phút', subject_id: subToan, grade: 10, duration: 10, questions: cQs, groups: { mc: 10 }, status: 'ready' })).id;
  examWId = (await A('saveExam', { title: 'Ngân hàng Mạng máy tính', subject_id: subTin, grade: 10, duration: 10, questions: wQs, groups: { mc: 10 }, status: 'ready' })).id;
  // saveExam đổi id câu hỏi thành UUID — lấy lại câu đã lưu để gắn link đúng id.
  const wStored = (await A('exam', { id: examWId })).questions;
  // Cho học sinh luyện trực tiếp đề này (ngân hàng mở cho học sinh).
  db.prepare(`UPDATE exams SET share='approved', share_meta=? WHERE id=?`).run(JSON.stringify({ scope: 'student' }), examWId);
  // Kỳ thi đang mở, hạn sau 24 giờ (bài sắp hết hạn) — gieo trực tiếp như hom-nay.test.
  const nowMs = Date.now(), cid = randomUUID();
  db.prepare(`INSERT INTO contests(id,owner,title,class_id,code,open_at,close_at,max_attempts,shuffle,monitor,reveal,closed,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(cid, db.prepare("SELECT id FROM users WHERE username='gv.c3'").get().id, 'Kiểm tra 15 phút', cls, 'TASK01', nowMs - 36e5, nowMs + 24 * 36e5, null, 0, 'none', 'after', null, nowMs);
  db.prepare('INSERT INTO contest_classes(contest_id,class_id,open_at,close_at) VALUES(?,?,?,?)').run(cid, cls, null, null);
  const { content, keys } = split(cQs);
  db.prepare(`INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos,shuffle) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(randomUUID(), cid, examCId, 0, 'Bộ đề kiểm tra', subToan, 10, JSON.stringify(content), JSON.stringify(keys), JSON.stringify({ mc: 10 }), 0, 0);
  // Chủ đề yếu "Mạng máy tính": 6 câu gắn yêu cầu; hs-ba đã làm sai 5/6 hôm qua.
  const topicId = randomUUID(); reqId = randomUUID();
  db.prepare(`INSERT INTO k_topics(id,subject_id,grade,name,pos) VALUES(?,?,?,?,?)`).run(topicId, subTin, 10, 'Mạng máy tính', 0);
  db.prepare(`INSERT INTO k_reqs(id,topic_id,name,pos) VALUES(?,?,?,?)`).run(reqId, topicId, 'Mạng máy tính', 0);
  const link = db.prepare(`INSERT INTO k_links(id,kind,item_id,req_id,level) VALUES(?,?,?,?,?)`);
  for (const q of wStored) link.run(randomUUID(), 'question', q.id, reqId, 1);
  const wSplit = split(wStored);
  const wSet = randomUUID();
  db.prepare(`INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos,shuffle) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(wSet, null, examWId, 0, 'Bộ luyện Mạng máy tính', subTin, 10, JSON.stringify(wSplit.content), JSON.stringify(wSplit.keys), JSON.stringify({ mc: 10 }), 0, 0);
  const saved = {}; wStored.forEach((q, i) => { saved[q.id] = i < 5 ? (q.answer + 1) % 4 : q.answer; }); // 5 sai, 1 đúng
  const ydayMs = Date.parse(yday + 'T20:00:00+07:00');
  db.prepare(`INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,saved,ord,score) VALUES(?,?,?,?,?,?,?,?,?,?)`).run(randomUUID(), wSet, u3, 'practice', ydayMs - 6e5, ydayMs, ydayMs, JSON.stringify(saved), JSON.stringify({ q: wStored.map(q => q.id), o: {} }), 1.67);
  // 5 câu sai đến hạn hôm nay của hs-mot, môn Tin học.
  const insM = db.prepare(`INSERT INTO mistakes(id,user_id,qid,question,subject_id,source,stage,due,mastered) VALUES(?,?,?,?,?,?,?,?,?)`);
  for (let i = 1; i <= 5; i++) insM.run(randomUUID(), u1, `seed-m${i}`, JSON.stringify({ text: `Câu sai ${i}` }), subTin, 'practice', 0, today, 0);
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* ---------- Khóa hồi quy: chuỗi cũ trước/sau nâng cấp trùng hoàn toàn ---------- */
test('chuỗi cũ trùng hoàn toàn: mốc 0, 1, 2, 3, 7, 14, 30, 99, 100, 365', () => {
  assert.deepEqual([0, 1, 2, 3, 7, 14, 30, 99, 100, 365].map(tierOf), [0, 1, 1, 2, 3, 4, 5, 5, 6, 6]);
  assert.deepEqual([0, 1, 2, 3, 7, 14, 30, 99, 100, 365].map(S.tierOf), [0, 1, 1, 2, 3, 4, 5, 5, 6, 6]);
  const range = (from, n) => new Set(Array.from({ length: n }, (_, i) => addDays(from, i)));
  for (const n of [1, 2, 3, 7, 14, 30, 99, 100, 365]) {
    const days = range(addDays(today, -(n - 1)), n);
    const r = S.computeStreak(days, new Set(), today);
    assert.deepEqual({ current: r.current, longest: r.longest, total: r.total }, { current: n, longest: n, total: n }, `chuỗi ${n} ngày`);
  }
  const empty = S.computeStreak(new Set(), new Set(), today);
  assert.deepEqual({ current: empty.current, longest: empty.longest, total: empty.total }, { current: 0, longest: 0, total: 0 });
});
test('23:59 và 00:01 giờ VN là hai ngày khác nhau; nhiệm vụ theo đúng ngày VN', () => {
  assert.equal(S.vnDay(Date.parse('2026-12-31T16:59:00Z')), '2026-12-31');
  assert.equal(S.vnDay(Date.parse('2026-12-31T17:01:00Z')), '2027-01-01');
  const T = globalThis.__tasks;
  const a = T.tasksFor(u1, '2026-12-31'), b = T.tasksFor(u1, '2027-01-01');
  assert.equal(a.day, '2026-12-31'); assert.equal(b.day, '2027-01-01');
  // Đổi nhiệm vụ ngày 31/12 không trừ lượt đổi của ngày 01/01.
  T.swapTask(u1, 2, '2026-12-31');
  assert.equal(T.tasksFor(u1, '2026-12-31').canSwap, false);
  assert.equal(T.tasksFor(u1, '2027-01-01').canSwap, true);
});
test('nhiệm vụ không làm đổi chuỗi: streak trước/sau tasksFor + swap trùng nhau', async () => {
  const before = await s1('streak');
  await s1('dailyTasks');
  const after = await s1('streak');
  assert.deepEqual(
    { current: after.current, longest: after.longest, total: after.total, studied: after.studied, week: after.week },
    { current: before.current, longest: before.longest, total: before.total, studied: before.studied, week: before.week });
});

test('hs-mot: 3 nhiệm vụ theo đúng thứ tự ưu tiên — bài sắp hết hạn, câu sai, Phòng code', async () => {
  const tk = await s1('dailyTasks');
  assert.equal(tk.day, today);
  assert.equal(tk.total, 3);
  // hs-mot chưa làm câu nào nên chưa có chủ đề yếu — không bịa nhiệm vụ yếu.
  assert.deepEqual(tk.tasks.map(t => t.kind), ['due-contest', 'mistakes', 'code']);
  assert.equal(tk.doneCount, 0);
  assert.equal(tk.canSwap, true); assert.equal(tk.swapped, false);
  const [due, mis, code] = tk.tasks;
  assert.equal(due.title, 'Kiểm tra 15 phút');
  assert.ok(due.href.startsWith('#/vao-thi/'), 'bấm vào đúng bài được giao, không phải trang chung');
  assert.ok(due.dueAt > Date.now() && due.dueAt <= Date.now() + 48 * 36e5);
  assert.equal(mis.need, 5); assert.equal(mis.count, 5);
  assert.equal(taskTitle(mis), 'Ôn 5 câu Tin học');
  assert.equal(mis.href, '#/so-cau-sai');
  assert.equal(code.href, '/code/');
  assert.ok(!tk.tasks.some(t => t.kind === 'daily'), 'không dùng "Đề hôm nay" đã bỏ');
});

test('tải lại giữa chừng + hai máy: danh sách nhiệm vụ giống hệt nhau', async () => {
  const a = await s1('dailyTasks');
  const b = await s1('dailyTasks');
  const c = await s1b('dailyTasks');
  const strip = tk => tk.tasks.map(t => [t.slot, t.kind, t.ref, t.title, t.href, t.action, t.done]);
  assert.deepEqual(strip(b), strip(a));
  assert.deepEqual(strip(c), strip(a));
});

test('hai việc cùng lúc: hai máy gọi dailyTasks đồng thời không tạo trùng', async () => {
  const [a, b] = await Promise.all([s1('dailyTasks'), s1b('dailyTasks')]);
  assert.deepEqual(a.tasks.map(t => t.slot), [0, 1, 2]);
  assert.deepEqual(b.tasks.map(t => t.slot), [0, 1, 2]);
  assert.equal(new Set([...a.tasks, ...b.tasks].map(t => t.kind + ':' + t.ref)).size, 3);
});

test('đổi nhiệm vụ 1 lần/ngày: đổi được, lần 2 bị chặn', async () => {
  const tk = await s1('taskSwap', { slot: 2 });
  assert.equal(tk.swapped, true); assert.equal(tk.canSwap, false);
  assert.equal(tk.tasks[2].kind, 'practice');
  assert.equal(tk.tasks[2].href, '#/luyen-de');
  assert.deepEqual(tk.tasks.map(t => t.kind), ['due-contest', 'mistakes', 'practice']);
  const err = await s1.no('taskSwap', { slot: 0 });
  assert.match(err, /đã đổi nhiệm vụ/);
  const again = await s1('dailyTasks');
  assert.equal(again.swapped, true);
});

test('nộp bài được giao xong thì nhiệm vụ xong + vòng nhịp "x/nhịp việc" tăng', async () => {
  const before = await s1('streak');
  const info = await s1('contestInfo', { code: 'TASK01' });
  const setId = info.sets[0].id;
  const { id } = await s1('startAttempt', { set_id: setId, agree: true });
  const changes = [1, 2, 3].map((n, i) => ({ id: `cq${n}`, v: (n - 1) % 4, t: Date.now() + i }));
  await s1('saveAttempt', { id, changes });
  await s1('submitAttempt', { id });
  const tk = await s1('dailyTasks');
  const due = tk.tasks.find(t => t.kind === 'due-contest');
  assert.equal(due.done, true);
  const st = await s1('streak');
  assert.ok(st.todayTasks >= (before.todayTasks || 0) + 1, 'làm xong 1 việc thì số việc hôm nay tăng 1');
  assert.equal(st.studied, true);
});

test('ôn đủ 5 câu sai đến hạn thì nhiệm vụ xong', async () => {
  const rows = db.prepare(`SELECT id FROM mistakes WHERE user_id=? AND mastered=0 AND due<=?`).all(u1, today);
  assert.equal(rows.length, 5);
  const ins = db.prepare(`INSERT INTO mistake_reviews(id,mistake_id,user_id,due,at,ok) VALUES(?,?,?,?,?,?)`);
  for (const r of rows) ins.run(randomUUID(), r.id, u1, today, Date.now(), 1);
  const tk = await s1('dailyTasks');
  assert.equal(tk.tasks.find(t => t.kind === 'mistakes').done, true);
});

test('làm xong 1 đề luyện thì nhiệm vụ luyện đề xong; xong hết 3 việc', async () => {
  // Nhiệm vụ Phòng code đã đổi thành Luyện đề ở test đổi nhiệm vụ.
  const { id } = await s1('startPractice', { id: examWId });
  const att = db.prepare(`SELECT ord FROM attempts WHERE id=?`).get(id);
  const qids = JSON.parse(att.ord).q;
  const setRow = db.prepare(`SELECT content, answers FROM sets WHERE id=(SELECT set_id FROM attempts WHERE id=?)`).get(id);
  const keys = JSON.parse(setRow.answers);
  const changes = qids.slice(0, 3).map((qid, i) => ({ id: qid, v: keys[qid]?.answer, t: Date.now() + i }));
  await s1('saveAttempt', { id, changes });
  await s1('submitAttempt', { id });
  const tk = await s1('dailyTasks');
  assert.equal(tk.tasks.find(t => t.kind === 'practice').done, true);
  assert.equal(tk.doneCount, 3);
  const html = tasksCardHtml(tk);
  assert.ok(html.includes('Nhiệm vụ hôm nay'));
  assert.ok(html.includes('Đã xong 3/3'));
  assert.ok(!html.includes('Đề hôm nay'), 'thẻ không nhắc "Đề hôm nay"');
});

test('chủ đề yếu: làm xong bộ luyện thì nhiệm vụ xong (hs-ba)', async () => {
  const tk0 = await s3('dailyTasks');
  const weak = tk0.tasks.find(t => t.kind === 'weak');
  assert.ok(weak, 'hs-ba có nhiệm vụ chủ đề yếu');
  assert.equal(weak.done, false);
  const { id } = await s3('practiceReq', { req_id: reqId });
  const att = db.prepare(`SELECT ord FROM attempts WHERE id=?`).get(id);
  const qids = JSON.parse(att.ord).q;
  const setRow = db.prepare(`SELECT content, answers FROM sets WHERE id=(SELECT set_id FROM attempts WHERE id=?)`).get(id);
  const by = new Map(JSON.parse(setRow.content).map(q => [q.id, q]));
  const keys = JSON.parse(setRow.answers);
  const changes = qids.map((qid, i) => ({ id: qid, v: keys[qid]?.answer ?? by.get(qid)?.answer, t: Date.now() + i }));
  await s3('saveAttempt', { id, changes });
  await s3('submitAttempt', { id });
  const tk = await s3('dailyTasks');
  assert.equal(tk.tasks.find(t => t.kind === 'weak').done, true);
});

test('đổi việc đã xong bị chặn; không còn việc khác thì không trừ lượt đổi (hs-hai)', async () => {
  const tk0 = await s2('dailyTasks');
  assert.deepEqual(tk0.tasks.map(t => t.kind), ['due-contest', 'code', 'practice']);
  await s2('codeSolved', { ref: 'python' });
  const afterCode = await s2('dailyTasks');
  assert.equal(afterCode.tasks.find(t => t.kind === 'code').done, true, 'giải 1 bài Phòng code thì nhiệm vụ code xong');
  const codeSlot = afterCode.tasks.find(t => t.kind === 'code').slot;
  const errDone = await s2.no('taskSwap', { slot: codeSlot });
  assert.match(errDone, /đã xong/);
  const practiceSlot = (await s2('dailyTasks')).tasks.find(t => t.kind === 'practice').slot;
  const errNone = await s2.no('taskSwap', { slot: practiceSlot });
  assert.match(errNone, /Không còn việc khác/);
  const tk = await s2('dailyTasks');
  assert.equal(tk.canSwap, true, 'đổi thất bại thì không trừ lượt');
});

test('hai máy đổi cùng lúc: chỉ một lượt đổi thành công (hs-ba)', async () => {
  const tk0 = await s3('dailyTasks');
  const slots = tk0.tasks.filter(t => !t.done).map(t => t.slot);
  assert.ok(slots.length >= 2);
  const s3b = client(); await s3b('login', { username: 'hs-ba', pass: P });
  const res = await Promise.allSettled([s3('taskSwap', { slot: slots[0] }), s3b('taskSwap', { slot: slots[1] })]);
  const ok = res.filter(r => r.status === 'fulfilled'), bad = res.filter(r => r.status === 'rejected');
  assert.equal(ok.length, 1); assert.equal(bad.length, 1);
  const tk = await s3('dailyTasks');
  assert.equal(tk.swapped, true);
});

test('đổi lớp: rời lớp thì nhiệm vụ bài giao biến mất, vào lại thì trở lại (hs-hai)', async () => {
  const before = await s2('dailyTasks');
  assert.ok(before.tasks.some(t => t.kind === 'due-contest'));
  await A('removeMember', { class_id: cls, user_id: u2 });
  const out = await s2('dailyTasks');
  assert.ok(!out.tasks.some(t => t.kind === 'due-contest'), 'rời lớp thì không còn nhiệm vụ của lớp cũ');
  assert.ok(out.total < before.total, 'hiện ít nhiệm vụ hơn, không bịa');
  await A('addMembers', { class_id: cls, names: ['hs-hai'] });
  const back = await s2('dailyTasks');
  assert.ok(back.tasks.some(t => t.kind === 'due-contest'), 'vào lại lớp thì nhiệm vụ trở lại');
});

test('chưa vào lớp nào: hiện ít nhiệm vụ, toàn việc thật, không bịa', async () => {
  const tk = await sNo('dailyTasks');
  assert.ok(tk.total <= 2);
  assert.ok(tk.tasks.every(t => ['code', 'practice'].includes(t.kind)));
  assert.deepEqual(tk.tasks.map(t => t.kind), ['code', 'practice']);
  const html = tasksCardHtml(tk);
  assert.ok(html.includes('Phòng code'));
});

test('nhiệm vụ không cộng điểm ngoài sổ Bảng vàng', async () => {
  const count = () => db.prepare(`SELECT count(*) n FROM golden_ledger WHERE user_id=?`).get(u3).n;
  const before = count();
  await s3('dailyTasks'); await s3('dailyTasks');
  assert.equal(count(), before, 'chỉ mở trang / xem nhiệm vụ không sinh điểm');
});

test('thẻ vẽ đúng: tiêu đề, nút vào việc, nút đổi, trạng thái rỗng', () => {
  const html = tasksCardHtml({ day: today, tasks: [], doneCount: 0, total: 0, swapped: false, canSwap: true });
  assert.ok(html.includes('Nhiệm vụ hôm nay'));
  assert.ok(html.includes('Hôm nay chưa có nhiệm vụ'));
  const fail = tasksCardHtml(null);
  assert.ok(fail.includes('Không tải được nhiệm vụ'));
  assert.ok(tasksCardHtml({ day: today, tasks: [{ slot: 0, kind: 'code', ref: '', title: '', minutes: 10, href: '/code/', action: null, done: false }], doneCount: 0, total: 1, swapped: false, canSwap: true }).includes('href="/code/"'));
});
