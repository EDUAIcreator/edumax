// Chấm hàng loạt theo máy gợi ý — PHẦN 2 (30/12).
// Chạy một file một mình: node --test tests/bulk-grade.test.mjs
// Trên bản sao DATA_DIR tạm + bài giả — KHÔNG chạm 165 bài thật.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite'; import { randomUUID } from 'node:crypto';
const PORT = 4800 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-bulk-grade-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Btea = client();
const S = {};
const SO = ['Một', 'Hai', 'Ba', 'Bốn', 'Năm', 'Sáu', 'Bảy', 'Tám', 'Chín', 'Mười', 'Mười Một', 'Mười Hai', 'Mười Ba', 'Mười Bốn', 'Mười Lăm', 'Mười Sáu', 'Mười Bảy', 'Mười Tám', 'Mười Chín', 'Hai Mươi'];
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
let subToan, uidOf = {}, clsA, clsB;
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  for (const [c, u] of [[A, 'gv.a'], [Btea, 'gv.b']]) { const { pass } = await admin('createUser', { username: u, name: u === 'gv.a' ? 'GV A' : 'GV B', role: 'teacher' }); await loginAs(c, u, pass); }
  subToan = (await A('subjects')).find(s => s.name === 'Toán').id;
  const mk = async (t, rows, classId) => { const r = await t('bulkStudents', { class_id: classId, rows, confirm: true }); for (const row of r.rows) { const c = client(); await loginAs(c, row.username, row.pass); S[row.username] = c; } return r.rows; };
  clsA = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  clsB = (await Btea('saveClass', { name: '10B1', grade: 10 })).id;
  await mk(A, [['hs-a1', 'Học Sinh A Một'], ['hs-a2', 'Học Sinh A Hai']], clsA);
  await mk(Btea, [['hs-b1', 'Học Sinh B Một']], clsB);
  const rows25 = Array.from({ length: 25 }, (_, i) => [`hs-n${String(i + 1).padStart(2, '0')}`, `Học Sinh N ${SO[i]}`]);
  await mk(A, rows25, clsA);
  const idOf = u => db.prepare('SELECT id FROM users WHERE username=?').get(u).id;
  for (const u of ['hs-a1', 'hs-a2', 'hs-b1', ...rows25.map(r => r[0])]) uidOf[u] = idOf(u);
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

const mkExam = async (t, title, questions, groups) => (await t('saveExam', { title, subject_id: subToan, grade: 10, duration: 45, questions, groups, status: 'ready' })).id;
const mkContest = async (t, examId, classIds, opts = {}) => (await t('createContest', { title: opts.title || 'Kỳ thi kiểm thử', sets: [{ exam_id: examId, duration: 45 }], class_ids: classIds, max_attempts: opts.max || 1, monitor: 'none', reveal: 'after', ...(opts.config ? { config: opts.config } : {}) })).id;
const setOfContest = cid => db.prepare('SELECT * FROM sets WHERE contest_id=?').get(cid);
const submitContest = async (student, contestId, essayAnswers = {}, mcAnswer = null) => {
  const s = setOfContest(contestId), content = JSON.parse(s.content), keys = JSON.parse(s.answers);
  const { id } = await student('startAttempt', { set_id: s.id, agree: true });
  const changes = content.map((q, i) => {
    let v;
    if (q.type === 'mc') v = mcAnswer === null ? (keys[q.id]?.answer ?? 0) : mcAnswer;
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

// Đề dùng chung: MC 1 + 1 tự luận × 2,5 (guide 9 từ khóa: định luật bảo toàn
// năng lượng công suất hiệu) + 1 tự luận không guide.
const BULK_QS = [
  { id: 'qmc-01', type: 'mc', text: 'Câu 1: 1 + 1 bằng mấy?', options: ['1', '2', '3', '4'], answer: 1 },
  { id: 'qes-01', type: 'essay', text: 'Câu 2: Phát biểu định luật bảo toàn năng lượng.', guide: 'Định luật bảo toàn năng lượng và công suất hiệu suất' },
  { id: 'qes-02', type: 'essay', text: 'Câu 3: Nêu một ứng dụng của hiệu suất.' },
];
const HIGH = 'Định luật bảo toàn năng lượng cho thấy công cơ học chuyển hóa thành nhiệt, hiệu suất phụ thuộc vào công suất tiêu thụ.';
const MEDIUM = 'Định luật bảo toàn năng lượng nói về công và nhiệt.';
const LOW = 'Định luật nói về điện và từ trường.';
const TOO_SHORT = 'Dạ.';
const SKELETON = 'def ():\n    pass';
const COPIED = 'Câu 2: Phát biểu định luật bảo toàn năng lượng.';
const WITH_IMAGE = 'Bài làm có hình minh họa ![hình](/file/abc123) cho thấy định luật bảo toàn năng lượng và công suất.';
const WITH_CODE = 'def tinh_tong(a, b):\n    ket_qua = a + b\n    return ket_qua\n\nHàm trên cộng hai số, minh họa định luật bảo toàn năng lượng.';
const WITH_FORMULA = 'Công thức $E = mc^2$ cho thấy định luật bảo toàn năng lượng và công.';
const GUIDE_COPY = 'Định luật bảo toàn năng lượng và công suất hiệu suất được phát biểu như sau: định luật bảo toàn năng lượng và công suất hiệu suất là nội dung trọng tâm của bài học hôm nay về định luật bảo toàn năng lượng.';
let bulkExam, c1, attOf = {};
const setupC1 = async () => {
  if (bulkExam) return;
  bulkExam = await mkExam(A, 'Đề chấm hàng loạt', BULK_QS, { mc: 5, essay: 5 });
  c1 = await mkContest(A, bulkExam, [clsA], { title: 'Kỳ thi chấm hàng loạt' });
  const cases = [
    ['hs-a1', HIGH], ['hs-a2', HIGH], ['hs-n01', MEDIUM], ['hs-n02', LOW],
    ['hs-n03', TOO_SHORT], ['hs-n04', SKELETON], ['hs-n05', COPIED],
    ['hs-n06', WITH_IMAGE], ['hs-n07', WITH_CODE], ['hs-n08', WITH_FORMULA], ['hs-n09', GUIDE_COPY],
  ];
  for (const [u, ans] of cases) attOf[u] = await submitContest(S[u], c1, { 'qes-01': ans });
};
const preview = (t, d) => t('bulkSuggestPreview', d);

// ---------- Hàm thuần (import trực tiếp, chỉ đọc — không ghi DB) ----------
let pure = null;
const loadPure = async () => {
  if (pure) return pure;
  process.env.DATA_DIR = dir;
  pure = await import('../server/bulk-grade.mjs');
  return pure;
};

test('phiên bản mới 2026.12.30-chamhangloat.1', () => {
  const mob = readFileSync(new URL('../public/js/mobile.js', import.meta.url), 'utf8');
  assert.ok(mob.includes("APP_VERSION = '2026.12.30-chamhangloat.1'"));
  const idx = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.equal((idx.match(/20261230-chamhangloat1/g) || []).length, 5, 'index.html phải có 5 ?v= mới');
});

test('hàm thuần: identicalKey gộp bài giống hệt (khác dấu/cách), groupBulkItems, summarizeBulk, pickTrial có seed', async () => {
  const m = await loadPure();
  assert.equal(m.identicalKey('Định luật  bảo toàn'), m.identicalKey('dinh luat bao toan'));
  assert.notEqual(m.identicalKey('Định luật bảo toàn'), m.identicalKey('Định luật khác'));
  const items = [
    { qid: 'q1', answerText: HIGH, group: 'high', points: 2.5 },
    { qid: 'q1', answerText: 'Định luật bảo toàn năng lượng cho thấy công cơ học chuyển hóa thành nhiệt, hiệu suất phụ thuộc vào công suất tiêu thụ.', group: 'high', points: 2.5 },
    { qid: 'q1', answerText: LOW, group: 'low', points: 0.5 },
    { qid: 'q2', answerText: HIGH, group: 'high', points: 2.5 },
  ];
  const g = m.groupBulkItems(items);
  assert.equal(g[0].identicalGroupId, g[1].identicalGroupId);
  assert.equal(g[0].identicalCount, 2); assert.equal(g[1].identicalCount, 2);
  assert.equal(g[2].identicalCount, 1);
  assert.notEqual(g[0].identicalGroupId, g[3].identicalGroupId, 'khác câu không gộp chung');
  const s = m.summarizeBulk(g);
  assert.deepEqual(s.groups, { high: 3, medium: 0, low: 1, nearEmpty: 0, needsReview: 0 });
  assert.equal(s.total, 4); assert.equal(s.avg, 2);
  assert.deepEqual(s.distribution, [{ points: 0.5, n: 1 }, { points: 2.5, n: 3 }]);
  const rows = Array.from({ length: 10 }, (_, i) => ({ i }));
  assert.deepEqual(m.pickTrial(rows, 5, 42).map(r => r.i), m.pickTrial(rows, 5, 42).map(r => r.i), 'cùng seed phải cho cùng lựa chọn');
  assert.notDeepEqual(m.pickTrial(rows, 5, 42).map(r => r.i), m.pickTrial(rows, 5, 7).map(r => r.i));
  assert.equal(m.pickTrial(rows, 3, 1).length, 3);
  assert.equal(m.pickTrial([{ i: 1 }], 5, 1).length, 1);
});

test('classifyItem: đủ 8 loại bài làm → đúng nhóm + điểm gợi ý', async () => {
  const m = await loadPure();
  const q = { id: 'qes-01', text: 'Câu 2: Phát biểu định luật bảo toàn năng lượng.', guide: 'Định luật bảo toàn năng lượng và công suất hiệu suất' };
  const c = (ans, max = 2.5) => m.classifyItem({ q, answerText: ans, max });
  assert.deepEqual([c(HIGH).group, c(HIGH).points, c(HIGH).confidence], ['high', 2.5, 'high']);
  assert.deepEqual([c(MEDIUM).group, c(MEDIUM).points], ['medium', 2]);
  assert.deepEqual([c(LOW).group, c(LOW).points], ['low', 0.5]);
  assert.deepEqual([c(TOO_SHORT).group, c(TOO_SHORT).points, c(TOO_SHORT).reasons[0]], ['nearEmpty', 0, 'near-empty:too-short']);
  assert.deepEqual([c(SKELETON).group, c(SKELETON).reasons[0]], ['nearEmpty', 'near-empty:code-skeleton']);
  assert.deepEqual([c(COPIED).group, c(COPIED).reasons[0]], ['nearEmpty', 'near-empty:copied-question']);
  assert.equal(c(WITH_IMAGE).group, 'needsReview'); assert.ok(c(WITH_IMAGE).reasons.includes('image'));
  assert.equal(c(WITH_CODE).group, 'needsReview'); assert.ok(c(WITH_CODE).reasons.includes('code'));
  assert.equal(c(WITH_FORMULA).group, 'needsReview'); assert.ok(c(WITH_FORMULA).reasons.includes('formula'));
  assert.equal(c(GUIDE_COPY).group, 'needsReview'); assert.ok(c(GUIDE_COPY).reasons.includes('guide-copy'));
  const noGuide = m.classifyItem({ q: { id: 'qes-02', text: 'Câu 3: Nêu một ứng dụng của hiệu suất.' }, answerText: 'Dùng bóng đèn tiết kiệm điện.', max: 2.5 });
  assert.equal(noGuide.points, null); assert.equal(noGuide.group, 'low'); assert.equal(noGuide.basis, 'no-guide');
  const blank = c('');
  assert.equal(blank.group, 'nearEmpty'); assert.equal(blank.points, 0);
});

test('preview: nhóm đúng 11 bài, chọn sẵn high + nearEmpty, phổ + trung bình', async () => {
  await setupC1();
  const r = await preview(A, { kind: 'attempt', assignment_id: c1 });
  assert.equal(r.total, 11);
  assert.deepEqual(r.groups, { high: 2, medium: 1, low: 1, nearEmpty: 3, needsReview: 4 });
  assert.equal(r.avg, 1.45, 'trung bình gợi ý 16/11 — WITH_CODE được 1,75 thay vì 2,0: "cộng" không còn tính là "công" (matchText P1 phân biệt đồng âm)');
  assert.ok(r.distribution.length > 0);
  const byUser = new Map(r.items.map(it => [it.student.username, it]));
  assert.equal(byUser.get('hs-a1').identicalGroupId, byUser.get('hs-a2').identicalGroupId);
  assert.equal(byUser.get('hs-a1').identicalCount, 2);
  assert.equal(byUser.get('hs-n01').group, 'medium');
  assert.equal(byUser.get('hs-n03').group, 'nearEmpty');
  assert.equal(byUser.get('hs-n06').group, 'needsReview');
  assert.ok(byUser.get('hs-n06').reasons.includes('image'));
  assert.equal(byUser.get('hs-n09').group, 'needsReview');
  assert.ok(byUser.get('hs-n09').reasons.includes('guide-copy'));
  assert.equal(byUser.get('hs-a1').preselected, true);
  assert.equal(byUser.get('hs-n03').preselected, true);
  assert.equal(byUser.get('hs-n01').preselected, false);
  assert.equal(byUser.get('hs-n06').preselected, false);
  assert.equal(byUser.get('hs-n01').qNo, 2);
  assert.equal(byUser.get('hs-n01').max, 2.5);
  assert.ok(byUser.get('hs-n01').answerExcerpt.length > 0);
  assert.equal(byUser.get('hs-n01').state, 'pending');
  // Lọc theo câu + theo lớp đều khớp.
  const q1 = await preview(A, { kind: 'attempt', assignment_id: c1, qid: 'qes-01' });
  assert.equal(q1.total, 11);
  const cls = await preview(A, { kind: 'attempt', assignment_id: c1, class_id: clsA });
  assert.equal(cls.total, 11);
  const other = await preview(A, { kind: 'attempt', assignment_id: c1, class_id: clsB });
  assert.equal(other.total, 0, 'lọc lớp khác không thấy bài');
});

test('preview: bài tự luận riêng — câu quá ngắn vào nhóm nearEmpty', async () => {
  await setupC1();
  const eid = await mkEssay(A, clsA, 'Bài tự luận chấm loạt', [{ id: 'qe-0001', type: 'essay', text: 'Trình bày suy nghĩ của em.', guide: 'Suy nghĩ cảm xúc thái độ học tập', max: 10 }]);
  // saveEssaySub từ chối bài nộp hoàn toàn trống nên dùng đáp án quá ngắn
  // ('Dạ.') cho nhóm nearEmpty; trường hợp bỏ trống hẳn đã kiểm ở classifyItem.
  await S['hs-a1']('saveEssaySub', { id: eid, answers: { 'qe-0001': { text: 'Dạ.' } }, submit: true });
  await S['hs-a2']('saveEssaySub', { id: eid, answers: { 'qe-0001': { text: 'Em suy nghĩ về cảm xúc thái độ học tập của mình.' } }, submit: true });
  const r = await preview(A, { kind: 'essay', assignment_id: eid });
  assert.equal(r.total, 2);
  const byUser = new Map(r.items.map(it => [it.student.username, it]));
  assert.equal(byUser.get('hs-a1').group, 'nearEmpty');
  assert.equal(byUser.get('hs-a1').points, 0);
  assert.equal(byUser.get('hs-a2').group, 'high');
});

test('quyền: học sinh và giáo viên khác không xem được preview', async () => {
  await setupC1();
  await S['hs-a1'].no('bulkSuggestPreview', { kind: 'attempt', assignment_id: c1 });
  await Btea.no('bulkSuggestPreview', { kind: 'attempt', assignment_id: c1 });
  await Btea.no('bulkApprove', { batchId: 'x', kind: 'attempt', assignment_id: c1, items: [] });
});

test('chấm thử: 5 bài, lệch >20% thì warn, lệch nhỏ thì không warn; có lưu bulk_trials', async () => {
  // Đợt riêng: 5 học sinh đều nộp bài high (máy gợi ý 2,5) để chấm thử xác định.
  const exam2 = await mkExam(A, 'Đề chấm thử', BULK_QS, { mc: 5, essay: 5 });
  const c2 = await mkContest(A, exam2, [clsA], { title: 'Kỳ thi chấm thử' });
  const five = ['hs-n10', 'hs-n11', 'hs-n12', 'hs-n13', 'hs-n14'];
  for (const u of five) await submitContest(S[u], c2, { 'qes-01': HIGH });
  const t = await A('bulkTrial', { kind: 'attempt', assignment_id: c2, qid: 'qes-01' });
  assert.equal(t.papers.length, 5);
  assert.ok(t.papers.every(p => p.machinePoints === 2.5));
  const far = await A('bulkTrialSubmit', { qid: 'qes-01', entries: t.papers.map(p => ({ kind: 'attempt', refId: p.refId, teacherPoints: 0 })) });
  assert.equal(far.deviations.length, 5);
  assert.equal(far.meanAbsDiff, 2.5); assert.equal(far.max, 2.5); assert.equal(far.warn, true);
  const near = await A('bulkTrialSubmit', { qid: 'qes-01', entries: t.papers.map(p => ({ kind: 'attempt', refId: p.refId, teacherPoints: 2.5 })) });
  assert.equal(near.meanAbsDiff, 0); assert.equal(near.warn, false);
  const n = db.prepare("SELECT count(*) n FROM bulk_trials WHERE grader_id=? AND qid='qes-01'").get(uidOf['gv.a'] || A && db.prepare("SELECT id FROM users WHERE username='gv.a'").get().id).n;
  assert.equal(n, 10, 'mỗi lần nộp 5 bài đều lưu');
});

test('duyệt theo lô: nháp trước, finalize thành điểm thật; bấm lại không trùng', async () => {
  await setupC1();
  const r = await preview(A, { kind: 'attempt', assignment_id: c1 });
  const batchId = randomUUID();
  const items = r.items.map(it => ({ kind: it.kind, refId: it.refId, qid: it.qid, points: it.qid === 'qes-01' && it.student.username === 'hs-n02' ? 1 : it.points, machine: it.points }));
  const first = items.slice(0, 6), rest = items.slice(6);
  const r1 = await A('bulkApprove', { batchId, kind: 'attempt', assignment_id: c1, items: first, isLast: false });
  assert.equal(r1.done, 6); assert.equal(r1.status, 'draft');
  // Sau lô đầu: mới chỉ là nháp — điểm thật chưa đổi.
  const att = db.prepare('SELECT manual FROM attempts WHERE id=?').get(attOf['hs-a1']);
  assert.equal(JSON.parse(att.manual)['qes-01'], undefined);
  assert.equal(db.prepare("SELECT count(*) n FROM grade_drafts WHERE ref_id=?").get(attOf['hs-a1']).n, 1);
  const r2 = await A('bulkApprove', { batchId, kind: 'attempt', assignment_id: c1, items: rest, isLast: true });
  assert.equal(r2.done, 5); assert.equal(r2.status, 'approved');
  const b = db.prepare('SELECT * FROM grade_batches WHERE id=?').get(batchId);
  assert.equal(b.status, 'approved'); assert.equal(b.item_count, 11);
  assert.equal(db.prepare('SELECT count(*) n FROM grade_batch_items WHERE batch_id=?').get(batchId).n, 11);
  // Điểm thật: hs-n02 được sửa tay 0,5 → 1; hs-a1 giữ gợi ý 2,5.
  const m1 = JSON.parse(db.prepare('SELECT manual FROM attempts WHERE id=?').get(attOf['hs-a1']).manual);
  assert.equal(m1['qes-01'], 2.5);
  const m2 = JSON.parse(db.prepare('SELECT manual FROM attempts WHERE id=?').get(attOf['hs-n02']).manual);
  assert.equal(m2['qes-01'], 1);
  assert.equal(db.prepare("SELECT count(*) n FROM grade_drafts WHERE ref_id=?").get(attOf['hs-a1']).n, 0, 'nháp đã duyệt thì xóa');
  // Bấm lại y hệt cùng batchId: no-op, không trùng.
  const r3 = await A('bulkApprove', { batchId, kind: 'attempt', assignment_id: c1, items, isLast: true });
  assert.equal(r3.done, 11); assert.equal(r3.skipped.length, 0);
  assert.equal(db.prepare('SELECT count(*) n FROM grade_batch_items WHERE batch_id=?').get(batchId).n, 11);
  assert.equal(JSON.parse(db.prepare('SELECT manual FROM attempts WHERE id=?').get(attOf['hs-a1']).manual)['qes-01'], 2.5);
  // Đợt mới duyệt lại các bài này: đã có điểm tay → bỏ qua.
  const r4 = await A('bulkApprove', { batchId: randomUUID(), kind: 'attempt', assignment_id: c1, items, isLast: true });
  assert.equal(r4.done, 0);
  assert.ok(r4.skipped.every(s => s.reason === 'already-graded'), 'lý do: ' + JSON.stringify(r4.skipped));
  // Sau khi duyệt xong, preview không còn bài nào.
  const after = await preview(A, { kind: 'attempt', assignment_id: c1 });
  assert.equal(after.total, 0);
});

test('mất mạng tiếp tục được: gửi lô đầu, gửi lại phần còn lại cùng batchId', async () => {
  const exam3 = await mkExam(A, 'Đề tiếp tục', BULK_QS, { mc: 5, essay: 5 });
  const c3 = await mkContest(A, exam3, [clsA], { title: 'Kỳ thi tiếp tục' });
  const who = ['hs-n15', 'hs-n16', 'hs-n17', 'hs-n18', 'hs-n19', 'hs-n20'];
  const refs = {};
  for (const u of who) refs[u] = await submitContest(S[u], c3, { 'qes-01': HIGH });
  const r = await preview(A, { kind: 'attempt', assignment_id: c3 });
  assert.equal(r.total, 6);
  const batchId = randomUUID();
  const items = r.items.map(it => ({ kind: it.kind, refId: it.refId, qid: it.qid, points: it.points, machine: it.points }));
  const p1 = await A('bulkApprove', { batchId, kind: 'attempt', assignment_id: c3, items: items.slice(0, 2), isLast: false });
  assert.equal(p1.done, 2); assert.equal(p1.status, 'draft');
  // "Mất mạng": lô giữa không gửi. Gửi lại phần còn lại cùng batchId, isLast.
  const p2 = await A('bulkApprove', { batchId, kind: 'attempt', assignment_id: c3, items: items.slice(2), isLast: true });
  assert.equal(p2.done, 4); assert.equal(p2.status, 'approved');
  assert.equal(db.prepare('SELECT count(*) n FROM grade_batch_items WHERE batch_id=?').get(batchId).n, 6);
  for (const u of who) assert.equal(JSON.parse(db.prepare('SELECT manual FROM attempts WHERE id=?').get(refs[u]).manual)['qes-01'], 2.5);
});

test('bỏ qua: đã công bố → published; khóa bởi người khác → locked', async () => {
  // Công bố đợt c1 (đã duyệt ở test trước) rồi duyệt lại → published.
  const pub = await A('publishGrades', { kind: 'attempt', assignment_id: c1 });
  assert.ok(pub.published >= 11, 'công bố: ' + JSON.stringify(pub));
  const r = await preview(A, { kind: 'attempt', assignment_id: c1 });
  assert.equal(r.total, 0, 'đã công bố thì không còn trong preview');
  // Khóa: admin mở phòng chấm một bài mới, gv.a duyệt loạt → locked.
  const exam4 = await mkExam(A, 'Đề khóa', BULK_QS, { mc: 5, essay: 5 });
  const c4 = await mkContest(A, exam4, [clsA], { title: 'Kỳ thi khóa' });
  const ref = await submitContest(S['hs-n21'], c4, { 'qes-01': HIGH });
  await admin('gradeRoom', { kind: 'attempt', ref_id: ref }); // admin giữ khóa 2 phút
  const rr = await A('bulkApprove', { batchId: randomUUID(), kind: 'attempt', assignment_id: c4, items: [{ kind: 'attempt', refId: ref, qid: 'qes-01', points: 2.5, machine: 2.5 }], isLast: true });
  assert.equal(rr.done, 0);
  assert.equal(rr.skipped[0].reason, 'locked');
  await admin('releaseGradeLock', { kind: 'attempt', ref_id: ref });
  const rr2 = await A('bulkApprove', { batchId: randomUUID(), kind: 'attempt', assignment_id: c4, items: [{ kind: 'attempt', refId: ref, qid: 'qes-01', points: 2.5, machine: 2.5 }], isLast: true });
  assert.equal(rr2.done, 1, 'hết khóa thì duyệt được');
});

test('scoringAttemptOf: best lấy lượt cao điểm, last lấy lượt mới nhất', async () => {
  const exam5 = await mkExam(A, 'Đề đa lượt', BULK_QS, { mc: 5, essay: 5 });
  const cBest = await mkContest(A, exam5, [clsA], { title: 'Đa lượt best', max: 2 });
  const a1 = await submitContest(S['hs-n22'], cBest, { 'qes-01': HIGH }, 1); // MC đúng → auto cao
  const a2 = await submitContest(S['hs-n22'], cBest, { 'qes-01': LOW }, 0); // MC sai → auto thấp
  const rb = await preview(A, { kind: 'attempt', assignment_id: cBest });
  assert.equal(rb.total, 1, 'chỉ 1 lượt tính điểm xuất hiện');
  assert.equal(rb.items[0].refId, a1, 'best: lượt điểm cao (lượt 1)');
  const cLast = await mkContest(A, exam5, [clsA], { title: 'Đa lượt last', max: 2, config: { score_mode: 'last' } });
  const b1 = await submitContest(S['hs-n23'], cLast, { 'qes-01': HIGH }, 1);
  const b2 = await submitContest(S['hs-n23'], cLast, { 'qes-01': LOW }, 0);
  const rl = await preview(A, { kind: 'attempt', assignment_id: cLast });
  assert.equal(rl.total, 1);
  assert.equal(rl.items[0].refId, b2, 'last: lượt mới nhất (lượt 2)');
  assert.notEqual(b1, b2);
});

test('publishNow: duyệt + công bố luôn trong một lần', async () => {
  const exam6 = await mkExam(A, 'Đề công bố luôn', BULK_QS, { mc: 5, essay: 5 });
  const c6 = await mkContest(A, exam6, [clsA], { title: 'Kỳ thi công bố luôn' });
  const ref = await submitContest(S['hs-n24'], c6, { 'qes-01': HIGH });
  const r = await A('bulkApprove', { batchId: randomUUID(), kind: 'attempt', assignment_id: c6, items: [{ kind: 'attempt', refId: ref, qid: 'qes-01', points: 2.5, machine: 2.5 }], isLast: true, publishNow: true });
  assert.equal(r.status, 'published');
  assert.equal(db.prepare('SELECT published FROM attempts WHERE id=?').get(ref).published, 1);
});

// ---------- Quy mô: sinh bài giả trực tiếp vào DB (nhanh hơn gọi API từng bài) ----------
const seedFakePapers = (contestId, classId, n, tag) => {
  const s = setOfContest(contestId);
  const insUser = db.prepare('INSERT INTO users(id,username,name,role,status,pass,created) VALUES(?,?,?,?,?,?,?)');
  const insMem = db.prepare('INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,?,?)');
  const insAtt = db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,submitted,saved,manual,score,auto) VALUES(?,?,?,?,?,?,?,?,?,?)");
  const answers = [HIGH, MEDIUM, LOW, TOO_SHORT, SKELETON, COPIED, WITH_IMAGE, WITH_CODE, WITH_FORMULA, GUIDE_COPY];
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const uid = randomUUID(), un = `${tag}-${String(i + 1).padStart(4, '0')}`;
    insUser.run(uid, un, `Học Sinh ${tag} ${i + 1}`, 'student', 'active', 'x', t0);
    insMem.run(classId, uid, 'active', t0);
    const ans = answers[Math.floor(rnd() * answers.length)];
    insAtt.run(randomUUID(), s.id, uid, 'contest', t0 + i, t0 + i + 1000, JSON.stringify({ 'qmc-01': 1, 'qes-01': ans }), '{}', null, null);
  }
};

test('quy mô 165 bài: preview đủ 165, nhóm cộng đủ, có số đo thời gian', async () => {
  const exam7 = await mkExam(A, 'Đề 165', BULK_QS, { mc: 5, essay: 5 });
  const c165 = await mkContest(A, exam7, [clsA], { title: 'Kỳ thi 165' });
  seedFakePapers(c165, clsA, 165, 'hs-f165');
  const t0 = Date.now();
  const r = await preview(A, { kind: 'attempt', assignment_id: c165, limit: 1000 });
  const ms = Date.now() - t0;
  console.log(`preview 165 bài: ${ms} ms`);
  assert.equal(r.total, 165);
  assert.equal(r.groups.high + r.groups.medium + r.groups.low + r.groups.nearEmpty + r.groups.needsReview, 165);
  assert.ok(ms < 30000, 'preview 165 bài phải dưới 30 giây, thực tế ' + ms + ' ms');
});

test('quy mô 1000 bài: preview đủ 1000, nhóm cộng đủ', async () => {
  const exam8 = await mkExam(A, 'Đề 1000', BULK_QS, { mc: 5, essay: 5 });
  const c1000 = await mkContest(A, exam8, [clsA], { title: 'Kỳ thi 1000' });
  seedFakePapers(c1000, clsA, 1000, 'hs-f1000');
  const t0 = Date.now();
  const r = await preview(A, { kind: 'attempt', assignment_id: c1000, limit: 1000 });
  const ms = Date.now() - t0;
  console.log(`preview 1000 bài: ${ms} ms`);
  assert.equal(r.total, 1000);
  assert.equal(r.groups.high + r.groups.medium + r.groups.low + r.groups.nearEmpty + r.groups.needsReview, 1000);
  assert.ok(ms < 60000, 'preview 1000 bài phải dưới 60 giây, thực tế ' + ms + ' ms');
});
