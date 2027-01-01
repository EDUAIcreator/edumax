// Chấm hàng loạt — PHẦN 3 (30/12): lưu/công bố/hoàn tác đợt chấm.
// Duyệt → hoàn tác (trả đúng điểm cũ, cả khi đã duyệt lẻ sau đó) → công bố
// → đổi điểm sau công bố phải có lý do; hai giáo viên cùng chấm (khóa/ver
// 409, quyền chỉ lớp mình); đa lượt (chỉ lượt tính điểm trong Chờ chấm);
// học sinh không thấy nhãn gợi ý. Chạy một file một mình:
// node --test tests/grade-batches.test.mjs
// DATA_DIR tạm đặt dưới ~/workspace (không dùng /tmp cho cây test).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, mkdirSync, readFileSync } from 'node:fs'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4800 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`;
const root = join(process.cwd(), '..', '.deploy-chamhangloat', 'p3', 'test-data');
mkdirSync(root, { recursive: true });
const dir = mkdtempSync(join(root, 'grade-batches-')); let srv, db, GB;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Btea = client();
const S = {};
const SO = ['Một', 'Hai', 'Ba', 'Bốn', 'Năm'];
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
let subToan, uidOf = {}, clsA, clsB;
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  process.env.DATA_DIR = dir;
  GB = await import('../server/grade-batches.mjs');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  for (const [c, u] of [[A, 'gv.a'], [Btea, 'gv.b']]) { const { pass } = await admin('createUser', { username: u, name: u === 'gv.a' ? 'GV A' : 'GV B', role: 'teacher' }); await loginAs(c, u, pass); }
  subToan = (await A('subjects')).find(s => s.name === 'Toán').id;
  const mk = async (t, rows, classId) => { const r = await t('bulkStudents', { class_id: classId, rows, confirm: true }); for (const row of r.rows) { const c = client(); await loginAs(c, row.username, row.pass); S[row.username] = c; } return r.rows; };
  clsA = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  clsB = (await Btea('saveClass', { name: '10B1', grade: 10 })).id;
  await mk(A, [['hs-a1', 'Học Sinh A Một'], ['hs-a2', 'Học Sinh A Hai']], clsA);
  await mk(Btea, [['hs-b1', 'Học Sinh B Một']], clsB);
  const idOf = u => db.prepare('SELECT id FROM users WHERE username=?').get(u).id;
  for (const u of ['hs-a1', 'hs-a2', 'hs-b1']) uidOf[u] = idOf(u);
  uidOf['gv.a'] = idOf('gv.a'); uidOf['gv.b'] = idOf('gv.b'); uidOf.admin = idOf('admin');
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

// --- Helper ---
const mkExam = async (t, title, questions, groups) => (await t('saveExam', { title, subject_id: subToan, grade: 10, duration: 45, questions, groups, status: 'ready' })).id;
const mkContest = async (t, examId, classIds, opts = {}) => (await t('createContest', { title: opts.title || 'Kỳ thi kiểm thử', sets: [{ exam_id: examId, duration: 45 }], class_ids: classIds, max_attempts: opts.max || 1, monitor: 'none', reveal: 'after', ...(opts.config ? { config: opts.config } : {}) })).id;
const setOfContest = cid => db.prepare('SELECT * FROM sets WHERE contest_id=?').get(cid);
const submitContest = async (student, contestId, essayAnswers = {}) => {
  const s = setOfContest(contestId), content = JSON.parse(s.content), keys = JSON.parse(s.answers);
  const { id } = await student('startAttempt', { set_id: s.id, agree: true });
  const changes = content.map((q, i) => {
    let v;
    if (q.type === 'mc') v = keys[q.id]?.answer ?? 0;
    else if (q.type === 'short') v = keys[q.id]?.answer ?? '';
    else if (q.type === 'essay') { if (!(q.id in essayAnswers)) return null; v = essayAnswers[q.id]; }
    else return null;
    return { id: q.id, v, t: Date.now() + i };
  }).filter(Boolean);
  await student('saveAttempt', { id, changes });
  await student('submitAttempt', { id });
  return id;
};
const mkEssay = async (t, classId, title, questions) => { const id = (await t('saveEssay', { class_id: classId, title, questions })).id; await t('essayAction', { id, do: 'open' }); return id; };
const subIdOf = (essayId, userId) => db.prepare('SELECT id FROM essay_subs WHERE essay_id=? AND user_id=?').get(essayId, userId).id;
const userObj = u => ({ id: uidOf[u], role: u === 'admin' ? 'admin' : 'teacher', name: u });
const manualOf = attId => JSON.parse(db.prepare('SELECT manual FROM attempts WHERE id=?').get(attId).manual);
const approveAttempt = async (t, refId, drafts) => {
  for (const [qid, points] of Object.entries(drafts)) await t('saveGradeDraft', { kind: 'attempt', ref_id: refId, qid, points, ver: 0 });
  return t('approveGrade', { kind: 'attempt', ref_id: refId });
};
const ROOM_QS = [
  { id: 'qmc-01', type: 'mc', text: 'Câu 1: 1 + 1 bằng mấy?', options: ['1', '2', '3', '4'], answer: 1 },
  { id: 'qsh-01', type: 'short', text: 'Câu 2: Thủ đô của Việt Nam?', answer: 'Hà Nội' },
  { id: 'qes-01', type: 'essay', text: 'Câu 3: Phát biểu định luật bảo toàn năng lượng.', guide: 'Định luật bảo toàn năng lượng và công suất hiệu suất' },
  { id: 'qes-02', type: 'essay', text: 'Câu 4: Nêu một ứng dụng của hiệu suất.' },
];
const E1_ANSWER = 'Định luật bảo toàn năng lượng cho thấy công cơ học chuyển hóa.';
const E2_ANSWER = 'Bài làm câu bốn: dùng bóng đèn tiết kiệm điện.';
let roomExam, roomContest, attA1, attA2, essayId, essaySubA1;
const setup = async () => {
  if (roomExam) return;
  roomExam = await mkExam(A, 'Đề đợt chấm', ROOM_QS, { mc: 3, short: 2, essay: 5 });
  roomContest = await mkContest(A, roomExam, [clsA]);
  attA1 = await submitContest(S['hs-a1'], roomContest, { 'qes-01': E1_ANSWER, 'qes-02': E2_ANSWER });
  attA2 = await submitContest(S['hs-a2'], roomContest, { 'qes-01': E1_ANSWER, 'qes-02': E2_ANSWER });
  essayId = await mkEssay(A, clsA, 'Bài tự luận đợt chấm', [
    { id: 'qe-001', text: 'Câu 1: Trình bày một ví dụ về năng lượng.', max: 5 },
    { id: 'qe-002', text: 'Câu 2: Nêu một ứng dụng.', max: 5 },
  ]);
  await S['hs-a1']('saveEssaySub', { id: essayId, answers: { 'qe-001': { text: 'Ví dụ: bóng đèn chuyển điện năng thành quang năng.' }, 'qe-002': { text: 'Ứng dụng: đèn tiết kiệm điện.' } }, submit: true });
  essaySubA1 = subIdOf(essayId, uidOf['hs-a1']);
};

test('phiên bản mới 2026.12.30-chamhangloat.1', () => {
  const mob = readFileSync(join(process.cwd(), 'public/js/mobile.js'), 'utf8');
  assert.ok(mob.includes("APP_VERSION = '2026.12.30-chamhangloat.1'"));
  const idx = readFileSync(join(process.cwd(), 'public/index.html'), 'utf8');
  assert.equal((idx.match(/\?v=20261230-chamhangloat1/g) || []).length, 5, 'đủ 5 asset ?v= mới');
});

test('đợt chấm: tạo + thêm bài + chốt; gửi lại giống hệt = no-op', async () => {
  await setup();
  const uA = userObj('gv.a');
  const { id } = GB.createBulkBatch(uA, { id: 'batch-p3-t1', kind: 'attempt', assignmentId: roomContest, classId: clsA });
  assert.equal(id, 'batch-p3-t1');
  const again = GB.createBulkBatch(uA, { id: 'batch-p3-t1', kind: 'attempt', assignmentId: roomContest, classId: clsA });
  assert.equal(again.existed, true);
  const r1 = GB.addBulkItems(uA, 'batch-p3-t1', [
    { kind: 'attempt', refId: attA1, qid: 'qes-01', machineCents: 200, finalCents: 200, prevCents: null, prevComment: null },
    { kind: 'attempt', refId: attA1, qid: 'qes-02', machineCents: 250, finalCents: 200, prevCents: null, prevComment: null },
    { kind: 'attempt', refId: attA1, qid: 'qes-01', machineCents: 999, finalCents: 999, prevCents: null }, // vượt tối đa → skip
  ]);
  assert.equal(r1.added, 2);
  assert.equal(r1.skipped.length, 1); assert.equal(r1.skipped[0].reason, 'over-max');
  assert.equal(r1.item_count, 2);
  const r2 = GB.addBulkItems(uA, 'batch-p3-t1', [
    { kind: 'attempt', refId: attA1, qid: 'qes-01', machineCents: 200, finalCents: 200, prevCents: null, prevComment: null },
    { kind: 'attempt', refId: attA1, qid: 'qes-02', machineCents: 250, finalCents: 200, prevCents: null, prevComment: null },
  ]);
  assert.equal(r2.added, 0, 'gửi lại giống hệt không chấm trùng');
  const fin = GB.finalizeBulkBatch(uA, 'batch-p3-t1');
  assert.equal(fin.status, 'approved');
  assert.equal(GB.finalizeBulkBatch(uA, 'batch-p3-t1').status, 'approved', 'chốt lại = no-op');
  const list = await A('listBulkBatches', { assignment_id: roomContest });
  assert.equal(list.batches.length, 1);
  assert.equal(list.batches[0].status, 'approved'); assert.equal(list.batches[0].item_count, 2);
  assert.equal(list.batches[0].grader_name, 'GV A');
  const det = await A('bulkBatchDetail', { batch_id: 'batch-p3-t1' });
  assert.equal(det.items.length, 2);
  assert.equal(det.items[0].student.username, 'hs-a1');
  assert.ok(det.audit.some(a => a.action === 'approve-draft'));
});

test('duyệt → hoàn tác trả đúng điểm cũ (điểm tay về rỗng, trạng thái về pending)', async () => {
  await setup();
  await approveAttempt(A, attA1, { 'qes-01': 2, 'qes-02': 2 });
  assert.deepEqual(manualOf(attA1), { 'qes-01': 2, 'qes-02': 2 });
  const r = await A('undoBulkBatch', { batch_id: 'batch-p3-t1' });
  assert.equal(r.status, 'undone'); assert.equal(r.restored, 2); assert.equal(r.skipped, 0);
  assert.deepEqual(manualOf(attA1), {});
  const row = db.prepare('SELECT score, grade_state FROM attempts WHERE id=?').get(attA1);
  assert.equal(row.score, null); assert.equal(row.grade_state, 'pending');
  const audits = db.prepare("SELECT action FROM grade_audit WHERE batch_id=? AND action='undo'").all('batch-p3-t1');
  assert.equal(audits.length, 2);
  const again = await A('undoBulkBatch', { batch_id: 'batch-p3-t1' });
  assert.equal(again.already, true, 'hoàn tác lại = no-op');
});

test('hoàn tác giữ nguyên điểm đã duyệt lẻ sau đợt', async () => {
  await setup();
  const uA = userObj('gv.a');
  GB.createBulkBatch(uA, { id: 'batch-p3-t2', kind: 'attempt', assignmentId: roomContest, classId: clsA });
  GB.addBulkItems(uA, 'batch-p3-t2', [
    { kind: 'attempt', refId: attA2, qid: 'qes-01', machineCents: 250, finalCents: 250, prevCents: null },
    { kind: 'attempt', refId: attA2, qid: 'qes-02', machineCents: 250, finalCents: 250, prevCents: null },
  ]);
  GB.finalizeBulkBatch(uA, 'batch-p3-t2');
  await approveAttempt(A, attA2, { 'qes-01': 2.5, 'qes-02': 2.5 });
  // Giáo viên duyệt lẻ lại câu 1 sau đợt (đổi 2,5 → 1,5).
  await A('saveGradeDraft', { kind: 'attempt', ref_id: attA2, qid: 'qes-01', points: 1.5, ver: 0 });
  await A('approveGrade', { kind: 'attempt', ref_id: attA2 });
  assert.deepEqual(manualOf(attA2), { 'qes-01': 1.5, 'qes-02': 2.5 });
  const r = await A('undoBulkBatch', { batch_id: 'batch-p3-t2' });
  assert.equal(r.restored, 1); assert.equal(r.skipped, 1);
  assert.deepEqual(manualOf(attA2), { 'qes-01': 1.5 }, 'câu đã duyệt lẻ giữ nguyên 1,5; câu còn lại trả về rỗng');
  const note = db.prepare("SELECT reason FROM grade_audit WHERE batch_id=? AND action='undo' AND qid='qes-01'").get('batch-p3-t2');
  assert.match(note.reason, /Giữ điểm mới/);
});

test('công bố → đổi điểm sau công bố phải có lý do; học sinh không thấy nhãn gợi ý', async () => {
  await setup();
  const uA = userObj('gv.a');
  GB.createBulkBatch(uA, { id: 'batch-p3-t3', kind: 'attempt', assignmentId: roomContest, classId: clsA });
  GB.addBulkItems(uA, 'batch-p3-t3', [
    { kind: 'attempt', refId: attA1, qid: 'qes-01', machineCents: 200, finalCents: 200, prevCents: null },
    { kind: 'attempt', refId: attA1, qid: 'qes-02', machineCents: 200, finalCents: 200, prevCents: null },
  ]);
  GB.finalizeBulkBatch(uA, 'batch-p3-t3');
  await approveAttempt(A, attA1, { 'qes-01': 2, 'qes-02': 2 });
  const pub = await A('publishBulkBatch', { batch_id: 'batch-p3-t3' });
  assert.equal(pub.status, 'published'); assert.equal(pub.published, 1); assert.equal(pub.skipped, 0);
  const pub2 = await A('publishBulkBatch', { batch_id: 'batch-p3-t3' });
  assert.equal(pub2.already, true); assert.equal(pub2.published, 0, 'công bố lại không công bố trùng');
  const noReason = await A.no('changePublishedPoints', { kind: 'attempt', ref_id: attA1, qid: 'qes-01', points: 1, reason: '' });
  assert.match(noReason.error, /lý do/);
  const noReason2 = await A.no('changePublishedPoints', { kind: 'attempt', ref_id: attA1, qid: 'qes-01', points: 1 });
  assert.match(noReason2.error, /lý do/);
  const ch = await A('changePublishedPoints', { kind: 'attempt', ref_id: attA1, qid: 'qes-01', points: 1, reason: 'Chấm lại sau khi học sinh hỏi.' });
  assert.equal(ch.ok, true); assert.equal(ch.points, 1); assert.equal(ch.prev_points, 2);
  assert.equal(ch.batch_id, 'batch-p3-t3');
  assert.deepEqual(manualOf(attA1), { 'qes-01': 1, 'qes-02': 2 });
  const auditRow = db.prepare("SELECT * FROM grade_audit WHERE action='change-published'").get();
  assert.equal(auditRow.reason, 'Chấm lại sau khi học sinh hỏi.');
  assert.equal(auditRow.machine_cents, 200); assert.equal(auditRow.final_cents, 100);
  await A.no('undoBulkBatch', { batch_id: 'batch-p3-t3' }); // đã công bố: không hoàn tác được
  // Học sinh xem kết quả: thấy điểm từng ý + nhận xét, không thấy nhãn gợi ý.
  const res = await S['hs-a1']('result', { id: attA1 });
  assert.equal(res.published, true); assert.equal(res.score, 8); // 5 tự động + 1 + 2
  assert.ok(!/sugg|máy gợi ý|gợi ý/i.test(JSON.stringify(res)), 'kết quả học sinh không chứa nhãn gợi ý');
  const my = await S['hs-a1']('myResults');
  assert.ok(!/sugg|máy gợi ý|gợi ý/i.test(JSON.stringify(my)));
  const q1 = res.questions.find(q => q.id === 'qes-01');
  assert.equal(q1.pts, 1);
});

test('hai giáo viên cùng chấm: ver cũ bị 409; giáo viên khác lớp không chạm được đợt', async () => {
  await setup();
  // A lưu nháp câu 1 bài attA2 (ver 1); admin lưu với ver cũ 0 → 409.
  const d1 = await A('saveGradeDraft', { kind: 'attempt', ref_id: attA2, qid: 'qes-01', points: 2, ver: 0 });
  assert.equal(d1.ver, 1);
  const conflict = await admin.no('saveGradeDraft', { kind: 'attempt', ref_id: attA2, qid: 'qes-01', points: 1, ver: 0 });
  assert.equal(admin.status, 409); assert.equal(conflict.code, 'grade_conflict');
  const cur = db.prepare('SELECT points_cents FROM grade_drafts WHERE kind=? AND ref_id=? AND qid=?').get('attempt', attA2, 'qes-01');
  assert.equal(cur.points_cents, 200, 'nháp không bị ghi đè');
  // Giáo viên lớp khác (gv.b) không xem/hoàn tác/công bố được đợt của gv.a.
  await Btea.no('undoBulkBatch', { batch_id: 'batch-p3-t3' });
  await Btea.no('listBulkBatches', { assignment_id: roomContest });
  await Btea.no('bulkBatchDetail', { batch_id: 'batch-p3-t3' });
  await Btea.no('publishBulkBatch', { batch_id: 'batch-p3-t3' });
  // Giáo viên B không có đợt nào của mình.
  const mine = await Btea('listBulkBatches', {});
  assert.equal(mine.batches.length, 0);
});

test('đa lượt (best): chỉ lượt tính điểm trong pendingGrading + hàng chờ phòng chấm', async () => {
  await setup();
  const cBest = await mkContest(A, roomExam, [clsA], { max: 2, title: 'Kỳ thi 2 lượt best' });
  const first = await submitContest(S['hs-a1'], cBest, { 'qes-01': E1_ANSWER, 'qes-02': E2_ANSWER });
  const second = await submitContest(S['hs-a1'], cBest, { 'qes-01': E1_ANSWER + ' Bổ sung thêm.', 'qes-02': E2_ANSWER });
  assert.notEqual(first, second);
  const pg = await A('pendingGrading', { class_id: clsA });
  const mine = pg.items.filter(it => it.kind === 'attempt' && it.contest_id === cBest);
  assert.equal(mine.length, 1, 'chỉ 1 lượt trong Chờ chấm');
  assert.equal(mine[0].id, second, 'lượt tính điểm (best, hòa điểm tự động → lượt nộp sau)');
  assert.equal(mine[0].round, 2);
  const room = await A('gradeRoom', { kind: 'attempt', ref_id: second });
  assert.equal(room.queue.length, 1, 'hàng chờ chỉ 1 lượt');
  assert.equal(room.queue[0].ref_id, second);
  // Lượt còn lại vẫn xem được ở kết quả (không bị xóa).
  const res1 = await A('result', { id: first });
  assert.equal(res1.id, first);
});

test('đa lượt (last): chỉ lượt nộp sau cùng trong Chờ chấm', async () => {
  await setup();
  const cLast = await mkContest(A, roomExam, [clsA], { max: 2, title: 'Kỳ thi 2 lượt last', config: { score_mode: 'last' } });
  const first = await submitContest(S['hs-a1'], cLast, { 'qes-01': E1_ANSWER, 'qes-02': E2_ANSWER });
  const second = await submitContest(S['hs-a1'], cLast, { 'qes-01': E1_ANSWER, 'qes-02': E2_ANSWER });
  const pg = await A('pendingGrading', { class_id: clsA });
  const mine = pg.items.filter(it => it.kind === 'attempt' && it.contest_id === cLast);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].id, second);
  assert.equal(mine[0].round, 2);
});

test('đợt chấm bài tự luận riêng: duyệt → hoàn tác trả đúng điểm cũ', async () => {
  await setup();
  const uA = userObj('gv.a');
  GB.createBulkBatch(uA, { id: 'batch-p3-e1', kind: 'essay', assignmentId: essayId, classId: clsA });
  const r1 = GB.addBulkItems(uA, 'batch-p3-e1', [
    { kind: 'essay', refId: essaySubA1, qid: 'qe-001', machineCents: 200, finalCents: 200, prevCents: null },
  ]);
  assert.equal(r1.added, 1);
  GB.finalizeBulkBatch(uA, 'batch-p3-e1');
  await A('saveGradeDraft', { kind: 'essay', ref_id: essaySubA1, qid: 'qe-001', points: 2, ver: 0 });
  await A('approveGrade', { kind: 'essay', ref_id: essaySubA1 });
  let sc = JSON.parse(db.prepare('SELECT scores FROM essay_subs WHERE id=?').get(essaySubA1).scores);
  assert.deepEqual(sc, { 'qe-001': 2 });
  const r = await A('undoBulkBatch', { batch_id: 'batch-p3-e1' });
  assert.equal(r.restored, 1);
  sc = JSON.parse(db.prepare('SELECT scores FROM essay_subs WHERE id=?').get(essaySubA1).scores);
  assert.deepEqual(sc, {});
  const list = await A('listBulkBatches', { assignment_id: essayId });
  assert.equal(list.batches[0].status, 'undone');
});
