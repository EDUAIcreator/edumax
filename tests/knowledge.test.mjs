import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 3900 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-knowledge-')); let srv, db;
// Đọc .xlsx mẫu bằng bộ phân tích thuần (không chạm DB của server): mở module
// với DATA_DIR tạm riêng, dùng xong trả lại.
const kDir = mkdtempSync(join(tmpdir(), 'edumax-k-xlsx-')); process.env.DATA_DIR = kDir;
const K = await import('../server/knowledge.mjs'); const M = await import('../server/mastery.mjs');
process.env.DATA_DIR = dir;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.jar = () => c; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client(), s1 = client(), s2 = client(), s3 = client();
let cls, clsB, sid, u1, u2, u3, ex1, ex2, con, R1, R2, T1, T2;
const Q = n => [...Array(6)].map((_, i) => ({ type: 'mc', text: `Câu ${i + 1} đề ${n}`, options: ['a', 'b', 'c', 'd'], answer: i % 4, explain: 'X' }));
const mkStudent = async (c, t, username, name, clsId) => { const b = await t('bulkStudents', { class_id: clsId, rows: [[username, name]], confirm: true }); const pass = b.rows[0].pass; await c('login', { username, pass }); await c('changePassword', { old: pass, pass: P }); return (await c('me')).id; };
/** Luyện một đề: byId là Map từ id câu → đáp án chọn (câu không có trong Map = bỏ trống). */
const practice = async (c, exId, byId) => {
  const p = await c('startPractice', { id: exId }), w = await c('attempt', { id: p.id });
  await c('saveAttempt', { id: p.id, changes: w.questions.filter(q => byId.has(q.id)).map(q => ({ id: q.id, t: 100, v: byId.get(q.id) })) });
  await c('submitAttempt', { id: p.id });
};
const pick = (qs, flags) => new Map(qs.map((q, i) => [q.id, flags[i] ? q.answer : (q.answer + 1) % 4]));

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await c('login', { username: n, pass }); await c('changePassword', { old: pass, pass: P }); }
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id; clsB = (await Bt('saveClass', { name: '12B1', grade: 12 })).id;
  u1 = await mkStudent(s1, A, 'hs.mot', 'Học Sinh Một', cls);
  u2 = await mkStudent(s2, A, 'hs.hai', 'Học Sinh Hai', cls);
  u3 = await mkStudent(s3, Bt, 'hs.ba', 'Học Sinh Ba', clsB);
  sid = (await A('subjects')).find(x => x.name === 'Tin học').id;
  // Cây: 2 chủ đề, mỗi chủ đề 1 yêu cầu; R2 cần học trước R1.
  T1 = (await A('kSaveTopic', { subject_id: sid, grade: 12, name: 'Mạng máy tính' })).id;
  T2 = (await A('kSaveTopic', { subject_id: sid, grade: 12, name: 'Bảng tính' })).id;
  R1 = (await A('kSaveReq', { topic_id: T1, name: 'Giải thích được vai trò của địa chỉ IP' })).id;
  R2 = (await A('kSaveReq', { topic_id: T2, name: 'Dùng được hàm tra cứu trong bảng tính' })).id;
  await A('kSetPrereq', { req_id: R2, pre_id: R1 });
  ex1 = await A('saveExam', { title: 'Đề mạng', subject_id: sid, grade: 12, duration: 30, questions: Q(1), groups: { mc: 10 }, status: 'ready' });
  ex2 = await A('saveExam', { title: 'Đề bảng tính', subject_id: sid, grade: 12, duration: 30, questions: Q(2), groups: { mc: 10 }, status: 'ready' });
  for (const e of [ex1, ex2]) { await A('shareExam', { id: e.id, kind: 'Luyện bài', scope: 'student', topic: 'Tin học 12' }); await admin('reviewExam', { id: e.id, ok: true }); }
  const q1 = (await A('exam', { id: ex1.id })).questions, q2 = (await A('exam', { id: ex2.id })).questions;
  await A('kLink', { kind: 'question', item_ids: q1.slice(0, 2).map(q => q.id), req_id: R1, level: 1 });
  await A('kLink', { kind: 'question', item_ids: q1.slice(2, 4).map(q => q.id), req_id: R1, level: 2 });
  await A('kLink', { kind: 'question', item_ids: q1.slice(4).map(q => q.id), req_id: R1, level: 3 });
  await A('kLink', { kind: 'question', item_ids: q2.slice(0, 2).map(q => q.id), req_id: R2, level: 1 });
  await A('kLink', { kind: 'question', item_ids: q2.slice(2, 4).map(q => q.id), req_id: R2, level: 2 });
  await A('kLink', { kind: 'question', item_ids: q2.slice(4).map(q => q.id), req_id: R2, level: 3 });
  // s1: R1 yếu (đúng 2/6), R2 đang tiến bộ (đúng 4/6); s2: R1 vững, R2 mới làm 2 câu.
  await practice(s1, ex1.id, pick(q1, [0, 0, 0, 1, 1, 0]));
  await practice(s1, ex2.id, pick(q2, [1, 1, 1, 0, 1, 0]));
  await practice(s2, ex1.id, new Map(q1.map(q => [q.id, q.answer])));
  await practice(s2, ex2.id, new Map(q2.slice(0, 2).map(q => [q.id, q.answer])));
  con = (await A('createContest', { title: 'KT mạng', class_id: cls, sets: [{ exam_id: ex1.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  const m = await A('monitor', { id: con }), info = await s1('contestInfo', { code: m.code }), a = await s1('startAttempt', { set_id: info.sets[0].id, agree: true }), w = await s1('attempt', { id: a.id });
  const ansById = new Map(q1.map(q => [q.id, q.answer]));
  await s1('saveAttempt', { id: a.id, changes: w.questions.map(q => ({ id: q.id, t: 100, v: ansById.get(q.id) })) }); await s1('submitAttempt', { id: a.id });
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); rmSync(kDir, { recursive: true, force: true }); });

const reqOf = (map, id) => map.trees.flatMap(t => t.topics).flatMap(t => t.reqs).find(r => r.id === id);

/* ---------- Công thức mức nắm vững: ví dụ tính tay ---------- */
test('tính tay: 6 câu, mức [1,1,2,2,3,3], đúng [1,1,1,0,1,0] → 0.6333, Đang tiến bộ', () => {
  const now = Date.now();
  const ans = [[1, 1], [1, 1], [2, 1], [2, 0], [3, 1], [3, 0]].map(([level, score]) => ({ score, at: now - 36e5, level }));
  const m = M.masteryOf(ans, now);
  assert.equal(m.n, 6);
  assert.ok(Math.abs(m.weighted - 4.75 / 7.5) < 1e-9, `weighted phải là ${4.75 / 7.5}, được ${m.weighted}`);
  assert.equal(m.state, 'growing');
  assert.equal(M.STATE_LABEL.growing, 'Đang tiến bộ');
});
test('tính tay: 5 câu đúng hết, mức 1 → 1.0, Đã vững; 4 câu → luôn Chưa đủ dữ liệu', () => {
  const now = Date.now();
  assert.equal(M.masteryOf([1, 1, 1, 1, 1].map(() => ({ score: 1, at: now, level: 1 })), now).state, 'solid');
  assert.deepEqual(M.masteryOf([1, 1, 1, 1].map(() => ({ score: 1, at: now, level: 3 })), now), { n: 4, weighted: null, state: 'none' });
  assert.equal(M.masteryOf([], now).state, 'none');
});
test('tính tay: câu gần đây nặng hơn — 2 sai gần đây + 3 đúng cũ 40 ngày → Cần ôn thêm (bỏ trọng số gần đây sẽ thành Đang tiến bộ)', () => {
  const now = Date.now();
  const ans = [
    { score: 0, at: now, level: 1 }, { score: 0, at: now, level: 1 },
    { score: 1, at: now - 40 * 864e5, level: 1 }, { score: 1, at: now - 40 * 864e5, level: 1 }, { score: 1, at: now - 40 * 864e5, level: 1 },
  ];
  const m = M.masteryOf(ans, now);
  assert.ok(Math.abs(m.weighted - 1.2 / 3.2) < 1e-9, `weighted phải là ${1.2 / 3.2}, được ${m.weighted}`);
  assert.equal(m.state, 'weak'); // không trọng số gần đây thì 3/5 = 0.6 → 'growing'
  assert.match(M.explainMastery(m), /5 câu/);
});

/* ---------- Nhập Excel/CSV ---------- */
test('đọc file .xlsx thật: mẫu Tin học 12 có 18 yêu cầu, 8 quan hệ học trước', () => {
  const rows = K.parseXlsx(readFileSync(join(process.cwd(), 'public/mau-ban-do-tin-hoc-12.xlsx')));
  assert.equal(rows.length, 19); // 1 tiêu đề + 18 yêu cầu
  assert.deepEqual(rows[0], ['Môn', 'Khối', 'Chủ đề', 'Yêu cầu cần đạt', 'Cần học trước']);
  const { records } = K.rowsToRecords(rows);
  assert.equal(records.length, 18);
  assert.equal(records.filter(r => r.prereq).length, 8);
  const csvRows = K.parseCsv(readFileSync(join(process.cwd(), 'public/mau-ban-do-tin-hoc-12.csv'), 'utf8'));
  assert.equal(K.rowsToRecords(csvRows).records.length, 18);
});
test('nhập .xlsx thật qua API upload: 5 chủ đề, 18 yêu cầu, 8 quan hệ học trước', async () => {
  const buf = readFileSync(join(process.cwd(), 'public/mau-ban-do-tin-hoc-12.xlsx'));
  const r = await fetch(`${B}/api/upload?kind=mat&name=mau-ban-do-tin-hoc-12.xlsx`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: A.jar() }, body: buf });
  const j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j));
  const res = await A('kImport', { file_id: j.id });
  assert.equal(res.topics, 5); assert.equal(res.reqs, 18); assert.equal(res.prereqs, 8); assert.equal(res.totalErrors, 0);
});
test('nhập CSV qua API: tạo cây, trùng tên không tạo mới, quan hệ học trước nối đúng', async () => {
  const csv = 'Môn;Khối;Chủ đề;Yêu cầu cần đạt;Cần học trước\r\nTin học;12;Mạng máy tính;Giải thích được vai trò của địa chỉ IP;\r\nTin học;12;Mạng máy tính;Mô tả được quá trình truyền dữ liệu;Giải thích được vai trò của địa chỉ IP\r\nTin học;12;Bảng tính;Dùng được hàm tra cứu trong bảng tính;\r\n';
  const r = await A('kImport', { text: csv });
  assert.equal(r.reqs, 1); // chỉ 1 yêu cầu mới (2 yêu cầu đã có từ setup, 1 đã có tên khác chủ đề)
  assert.equal(r.prereqs, 1);
  assert.equal(r.totalErrors, 0);
  const tree = await A('kTree', { subject_id: sid, grade: 12 });
  const mang = tree.topics.find(t => t.name === 'Mạng máy tính');
  assert.equal(mang.reqs.length, 2);
  assert.deepEqual(mang.reqs.find(x => x.name.startsWith('Mô tả')).prereqs, [R1]);
});
test('quan hệ học trước tạo vòng lặp bị chặn', async () => {
  await A.no('kSetPrereq', { req_id: R1, pre_id: R2 }); // R2 đã cần R1 trước
});

/* ---------- Bản đồ của học sinh qua API ---------- */
test('bản đồ của s1: R1 yếu sau khi xóa kỳ thi, R2 đang tiến bộ; nhiệm vụ ≤ 3 và có lý do', async () => {
  const before = await s1('kMyMap');
  assert.equal(reqOf(before, R1).state, 'growing'); // 6 đúng từ kỳ thi + 2 đúng từ luyện: (2.75+7.5)/15 = 0.683
  assert.equal(reqOf(before, R1).n, 12);
  assert.equal(reqOf(before, R2).state, 'growing');
  assert.ok(Math.abs(reqOf(before, R2).weighted - 4.75 / 7.5) < 1e-9);
  assert.ok(before.tasks.length <= 3);
  assert.ok(before.tasks.every(t => t.reason && t.href && t.text));
  // Bỏ qua một việc thì việc đó không gợi ý lại trong ngày
  const skip = before.tasks.find(t => t.req_id === R1);
  if (skip) {
    await s1('kSkipTask', { req_id: R1, kind: skip.kind });
    const afterSkip = await s1('kMyMap');
    assert.ok(!afterSkip.tasks.some(t => t.req_id === R1 && t.kind === skip.kind));
  }
});
test('bản đồ của s2: R1 đã vững, R2 chưa đủ dữ liệu (mới làm 2 câu)', async () => {
  const map = await s2('kMyMap');
  assert.equal(reqOf(map, R1).state, 'solid');
  assert.equal(reqOf(map, R2).state, 'none');
  assert.equal(reqOf(map, R2).n, 2);
});

/* ---------- Xóa kỳ thi / xóa câu hỏi không làm hỏng bản đồ ---------- */
test('xóa kỳ thi: mức tính lại từ dữ liệu còn lại, không crash', async () => {
  await A('deleteContest', { id: con });
  const map = await s1('kMyMap');
  assert.equal(reqOf(map, R1).state, 'weak'); // chỉ còn 6 câu luyện, đúng 2/6 có trọng số 2.75/7.5 = 0.367
  assert.equal(reqOf(map, R1).n, 6);
  assert.equal(reqOf(map, R2).state, 'growing');
});
/* ---------- Quyền riêng tư ---------- */
test('học sinh không xem được bản đồ của bạn khác (cùng lớp và khác lớp)', async () => {
  // kMyMap không nhận user_id: có truyền cũng chỉ trả về bản đồ của chính mình
  const asS2 = await s2('kMyMap', { user_id: u1 });
  assert.equal(reqOf(asS2, R1).state, 'solid'); // của s2, không phải của s1
  const asS3 = await s3('kMyMap', { user_id: u1 });
  assert.equal(reqOf(asS3, R1).state, 'none'); // s3 lớp khác: thấy cây chung khối 12 nhưng chưa làm câu nào, không thấy dữ liệu của s1
  assert.equal(reqOf(asS3, R1).n, 0);
  await s1.no('kTree', { subject_id: sid, grade: 12 });
  await s1.no('kClassMap', { class_id: cls, subject_id: sid });
  await s1.no('kAssignRemedial', { class_id: cls, req_id: R1, exam_id: ex1.id, student_ids: [u1] });
  await s1.no('kSaveTopic', { subject_id: sid, grade: 12, name: 'X' });
});

/* ---------- Giáo viên: bảng lớp, nhóm ôn, giao bài bổ trợ ---------- */
test('bảng lớp: s1 yếu R1, s2 vững R1; nhóm ôn chỉ có s1', async () => {
  const km = await A('kClassMap', { class_id: cls, subject_id: sid });
  assert.equal(km.class.grade, 12);
  const row1 = km.students.find(x => x.id === u1), row2 = km.students.find(x => x.id === u2);
  assert.equal(row1.cells[R1].state, 'weak');
  assert.equal(row2.cells[R1].state, 'solid');
  const g = km.groups.find(x => x.req.id === R1);
  assert.deepEqual(g.students.map(x => x.id), [u1]);
  await Bt.no('kClassMap', { class_id: cls, subject_id: sid }); // giáo viên lớp khác không xem được
});
test('giao bài ôn thêm: chỉ học sinh trong nhóm thấy, tên bài chỉ là "Bài ôn thêm"', async () => {
  const r = await A('kAssignRemedial', { class_id: cls, req_id: R1, exam_id: ex1.id, student_ids: [u1] });
  assert.ok(r.id);
  const c1 = await s1('contests'), c2 = await s2('contests');
  assert.ok(c1.some(c => c.id === r.id && c.title === 'Bài ôn thêm'));
  assert.ok(!c2.some(c => c.id === r.id));
  const m = await A('monitor', { id: r.id });
  await s2.no('contestInfo', { code: m.code });
  const info = await s1('contestInfo', { code: m.code });
  assert.ok(info.sets.length >= 1);
});
test('xóa câu hỏi khỏi đề: bản đồ còn nguyên, luyện lại vẫn tính được', async () => {
  const e = await A('exam', { id: ex1.id });
  await A('saveExam', { ...e, questions: e.questions.slice(0, 5), status: 'ready' });
  // Sửa đề gỡ khỏi ngân hàng chung nên phải gửi duyệt lại thì học sinh mới luyện được
  await A('shareExam', { id: ex1.id, kind: 'Luyện bài', scope: 'student', topic: 'Tin học 12' }); await admin('reviewExam', { id: ex1.id, ok: true });
  const e2 = await A('exam', { id: ex1.id });
  await practice(s1, ex1.id, new Map(e2.questions.map(q => [q.id, q.answer]))); // 5 câu mới, làm đúng hết
  const map = await s1('kMyMap');
  assert.equal(reqOf(map, R1).n, 11); // 6 cũ + 5 mới
  assert.equal(reqOf(map, R1).state, 'growing'); // (2.75+6)/13.5 = 0.648
});
test('thi bù vẫn chỉ định đúng học sinh (hồi quy sau khi tổng quát hóa danh sách chỉ định)', async () => {
  const con2 = (await A('createContest', { title: 'KT2', class_id: cls, sets: [{ exam_id: ex2.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  const mk = await A('createMakeup', { parent_id: con2, title: 'Thi bù KT2', student_ids: [u2] });
  const c1 = await s1('contests'), c2 = await s2('contests');
  assert.ok(!c1.some(c => c.id === mk.id));
  assert.ok(c2.some(c => c.id === mk.id));
});

test('chỉ người tạo/quản trị mới sửa cây: giáo viên khác bị chặn, người tạo và admin được', async () => {
  await Bt.no('kSaveTopic', { id: T1, subject_id: sid, grade: 12, name: 'Đổi tên trái phép' });
  await Bt.no('kDeleteTopic', { id: T1 });
  await Bt.no('kSaveReq', { id: R1, topic_id: T1, name: 'Đổi tên trái phép' });
  await Bt.no('kSaveReq', { topic_id: T1, name: 'Yêu cầu mới của B' });
  await Bt.no('kDeleteReq', { id: R1 });
  await Bt.no('kSetPrereq', { req_id: R1, pre_id: R2 });
  await Bt.no('kDelPrereq', { req_id: R2, pre_id: R1 });
  await Bt.no('kLink', { kind: 'question', item_ids: ['x'], req_id: R1, level: 1 });
  await Bt.no('kUnlink', { kind: 'question', item_ids: ['x'], req_id: R1 });
  const csv = 'Môn;Khối;Chủ đề;Yêu cầu cần đạt;Cần học trước\r\nTin học;12;Mạng máy tính;Yêu cầu mới của B;\r\n';
  const r = await Bt('kImport', { text: csv });
  assert.equal(r.reqs, 0); assert.ok(r.totalErrors >= 1); assert.match(r.errors.join(' '), /giáo viên khác/);
  // Người tạo và quản trị vẫn sửa được; giáo viên khác tạo chủ đề mới của mình thì sửa được.
  await A('kSaveTopic', { id: T1, subject_id: sid, grade: 12, name: 'Mạng máy tính' });
  await admin('kSaveTopic', { id: T1, subject_id: sid, grade: 12, name: 'Mạng máy tính' });
  const tb = (await Bt('kSaveTopic', { subject_id: sid, grade: 12, name: 'Chủ đề của B' })).id;
  await Bt('kSaveReq', { topic_id: tb, name: 'Yêu cầu của B' });
  await Bt('kDeleteTopic', { id: tb });
  const tree = await A('kTree', { subject_id: sid, grade: 12 });
  assert.equal(tree.topics.find(t => t.id === T1).name, 'Mạng máy tính');
  assert.equal(tree.topics.find(t => t.id === T1).reqs.find(x => x.id === R1).name, 'Giải thích được vai trò của địa chỉ IP');
});
