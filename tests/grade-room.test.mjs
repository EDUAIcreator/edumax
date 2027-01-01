// Phòng chấm (phần B, 28/12): máy chỉ gợi ý, giáo viên duyệt mới thành điểm
// thật; chưa công bố thì học sinh chưa thấy (kiểm tra cả API).
// Chạy một file một mình: node --test tests/grade-room.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4600 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-grade-room-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Btea = client();
const S = {};
const SO = ['Một','Hai','Ba','Bốn','Năm','Sáu','Bảy','Tám','Chín','Mười','Mười Một','Mười Hai','Mười Ba','Mười Bốn','Mười Lăm','Mười Sáu','Mười Bảy','Mười Tám','Mười Chín','Hai Mươi','Hai Mươi Một','Hai Mươi Hai','Hai Mươi Ba','Hai Mươi Bốn','Hai Mươi Lăm','Hai Mươi Sáu','Hai Mươi Bảy','Hai Mươi Tám','Hai Mươi Chín','Ba Mươi','Ba Mươi Một','Ba Mươi Hai','Ba Mươi Ba','Ba Mươi Bốn','Ba Mươi Lăm','Ba Mươi Sáu','Ba Mươi Bảy','Ba Mươi Tám','Ba Mươi Chín','Bốn Mươi','Bốn Mươi Một','Bốn Mươi Hai','Bốn Mươi Ba','Bốn Mươi Bốn','Bốn Mươi Lăm','Bốn Mươi Sáu','Bốn Mươi Bảy','Bốn Mươi Tám','Bốn Mươi Chín','Năm Mươi']; // so bang chu (muc 4: ten hien thi khong duoc chua chu so)
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
let subToan, uidOf = {}, clsA, clsB, clsC;
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  for (const [c, u] of [[A, 'gv.a'], [Btea, 'gv.b']]) { const { pass } = await admin('createUser', { username: u, name: u === 'gv.a' ? 'GV A' : 'GV B', role: 'teacher' }); await loginAs(c, u, pass); }
  subToan = (await A('subjects')).find(s => s.name === 'Toán').id;
  const mk = async (t, rows, classId) => { const r = await t('bulkStudents', { class_id: classId, rows, confirm: true }); for (const row of r.rows) { const c = client(); await loginAs(c, row.username, row.pass); S[row.username] = c; } return r.rows; };
  clsA = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  clsB = (await A('saveClass', { name: '10A2', grade: 10 })).id;
  clsC = (await Btea('saveClass', { name: '10B1', grade: 10 })).id;
  await mk(A, [['hs-a1', 'Học Sinh A Một'], ['hs-a2', 'Học Sinh A Hai']], clsA);
  await mk(A, [['hs-b1', 'Học Sinh B Một']], clsB);
  await mk(Btea, [['hs-c1', 'Học Sinh C Một']], clsC);
  const rows25 = Array.from({ length: 25 }, (_, i) => [`hs-n${String(i + 1).padStart(2, '0')}`, `Học Sinh N ${SO[i]}`]);
  await mk(A, rows25, clsA);
  const idOf = u => db.prepare('SELECT id FROM users WHERE username=?').get(u).id;
  for (const u of ['hs-a1', 'hs-a2', 'hs-b1', 'hs-c1', ...rows25.map(r => r[0])]) uidOf[u] = idOf(u);
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

// --- Helper ---
const mkExam = async (t, title, questions, groups) => (await t('saveExam', { title, subject_id: subToan, grade: 10, duration: 45, questions, groups, status: 'ready' })).id;
const mkContest = async (t, examId, classIds, opts = {}) => (await t('createContest', { title: opts.title || 'Kỳ thi kiểm thử', sets: [{ exam_id: examId, duration: 45 }], class_ids: classIds, max_attempts: opts.max || 1, monitor: 'none', reveal: 'after', ...(opts.config ? { config: opts.config } : {}) })).id;
const setOfContest = cid => db.prepare('SELECT * FROM sets WHERE contest_id=?').get(cid);
// essayAnswers: {qid: 'chuỗi bài làm'} — câu MC/short luôn trả lời đúng.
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
const submitEssayWork = async (student, essayId, answers) => student('saveEssaySub', { id: essayId, answers, submit: true });
const subIdOf = (essayId, userId) => db.prepare('SELECT id FROM essay_subs WHERE essay_id=? AND user_id=?').get(essayId, userId).id;
const roomOf = async (t, kind, refId) => t('gradeRoom', { kind, ref_id: refId });
// Đề dùng chung: MC 3 + short 2 + 2 tự luận × 2,5 = 10.
const ROOM_QS = [
  { id: 'qmc-01', type: 'mc', text: 'Câu 1: 1 + 1 bằng mấy?', options: ['1', '2', '3', '4'], answer: 1 },
  { id: 'qsh-01', type: 'short', text: 'Câu 2: Thủ đô của Việt Nam?', answer: 'Hà Nội' },
  { id: 'qes-01', type: 'essay', text: 'Câu 3: Phát biểu định luật bảo toàn năng lượng.', guide: 'Định luật bảo toàn năng lượng và công suất hiệu suất' },
  { id: 'qes-02', type: 'essay', text: 'Câu 4: Nêu một ứng dụng của hiệu suất.' },
];
const E1_ANSWER = 'Định luật bảo toàn năng lượng cho thấy công cơ học chuyển hóa.';
const E2_ANSWER = 'Bài làm câu bốn: dùng bóng đèn tiết kiệm điện.';
let roomExam, roomContest, attA1, attA2, rubricCrit = null;
const setupRoom = async () => {
  if (roomExam) return;
  roomExam = await mkExam(A, 'Đề phòng chấm', ROOM_QS, { mc: 3, short: 2, essay: 5 });
  roomContest = await mkContest(A, roomExam, [clsA]);
  // Bảng tiêu chí cho q-e2: Ý 1 tối đa 1,5 + Ý 2 tối đa 1 = 2,5 = điểm tối đa câu.
  const rb = (await A('saveRubric', { title: 'Bảng chấm câu 4', subject_id: subToan, grade: 10, criteria: [
    { title: 'Ý 1: đúng ứng dụng', levels: [{ label: 'Chưa đạt', desc: '', pts: 0 }, { label: 'Đạt', desc: '', pts: 1.5 }] },
    { title: 'Ý 2: giải thích rõ', levels: [{ label: 'Chưa đạt', desc: '', pts: 0 }, { label: 'Đạt', desc: '', pts: 1 }] },
  ] })).id;
  rubricCrit = JSON.parse(db.prepare('SELECT criteria FROM rubrics WHERE id=?').get(rb).criteria);
  await A('linkRubric', { rubric_id: rb, kind: 'set', target_id: setOfContest(roomContest).id, question_id: 'qes-02' });
  attA1 = await submitContest(S['hs-a1'], roomContest, { 'qes-01': E1_ANSWER, 'qes-02': E2_ANSWER });
  attA2 = await submitContest(S['hs-a2'], roomContest, { 'qes-01': E1_ANSWER, 'qes-02': E2_ANSWER });
};

test('phòng chấm: đủ 4 câu, điểm tự động 5, gợi ý máy theo từ khóa, rubric gắn đúng câu', async () => {
  await setupRoom();
  const r = await roomOf(A, 'attempt', attA1);
  assert.equal(r.title, 'Kỳ thi kiểm thử'); assert.equal(r.auto, 5); assert.equal(r.totalMax, 10);
  assert.equal(r.questions.length, 4); assert.equal(r.essayMax, 5);
  assert.equal(r.queue.length, 2); assert.equal(r.index, 0);
  assert.equal(r.student.username, 'hs-a1'); assert.equal(r.published, false);
  const e1 = r.questions.find(q => q.id === 'qes-01');
  assert.equal(e1.max, 2.5);
  // Từ khóa guide: định, luật, bảo, toàn, năng, lượng, công, suất, hiệu (9).
  // Bài làm khớp 7, thiếu suất + hiệu → 2,5 × 7/9 làm tròn 0,25 = 2,0.
  // (Guide không tách mốc "(x đ)" nên engine mới dùng đường fallback theo
  // tỉ lệ phủ như cũ — basis 'keywords-fallback'.)
  assert.equal(e1.sugg.points, 2); assert.equal(e1.sugg.matched.length, 7);
  assert.deepEqual(e1.sugg.missing, ['suất', 'hiệu']); assert.equal(e1.sugg.basis, 'keywords-fallback');
  assert.equal(e1.rubric, null);
  const e2 = r.questions.find(q => q.id === 'qes-02');
  assert.equal(e2.sugg, null); // không có guide → máy không gợi ý
  assert.ok(e2.rubric); assert.equal(e2.rubric.criteria.length, 2);
  assert.equal(r.lock.mine, true);
});

test('nháp: lưu được, điểm tổng và số chờ chấm không đổi; tải lại thấy nháp', async () => {
  await setupRoom();
  const before = await A('pendingGrading', { class_id: clsA });
  const d = await A('saveGradeDraft', { kind: 'attempt', ref_id: attA1, qid: 'qes-01', points: 2, comment: 'Trình bày rõ ràng.', ver: 0 });
  assert.equal(d.ver, 1); assert.equal(d.points, 2);
  const att = db.prepare('SELECT score FROM attempts WHERE id=?').get(attA1);
  assert.equal(att.score, null); // nháp không chạm điểm thật
  const after = await A('pendingGrading', { class_id: clsA });
  assert.equal(after.total, before.total);
  const r = await roomOf(A, 'attempt', attA1);
  const e1 = r.questions.find(q => q.id === 'qes-01');
  assert.equal(e1.draft.points, 2); assert.equal(e1.draft.comment, 'Trình bày rõ ràng.'); assert.equal(e1.draft.ver, 1);
  assert.equal(r.total, 7); // 5 tự động + 2 nháp
  assert.equal(r.queue.find(q => q.ref_id === attA1).status, 'draft');
});

test('xung đột: ver cũ của người khác bị 409, nháp không bị ghi đè', async () => {
  await setupRoom();
  // Admin mở phòng, thấy nháp ver 1 của GV A, lưu đè lên ver 2.
  const ad = await admin('saveGradeDraft', { kind: 'attempt', ref_id: attA1, qid: 'qes-01', points: 1.5, comment: 'Bản của quản trị.', ver: 1 });
  assert.equal(ad.ver, 2);
  // GV A vẫn cầm ver 1 cũ, lưu tiếp → 409 grade_conflict, nháp giữ bản quản trị.
  const bad = await A('saveGradeDraft', { kind: 'attempt', ref_id: attA1, qid: 'qes-01', points: 2.5, comment: 'Bản cũ.', ver: 1 }, { err: 1 });
  assert.equal(A.status, 409); assert.equal(bad.code, 'grade_conflict');
  const r = await roomOf(A, 'attempt', attA1);
  const e1 = r.questions.find(q => q.id === 'qes-01');
  assert.equal(e1.draft.points, 1.5); assert.equal(e1.draft.comment, 'Bản của quản trị.');
});

test('duyệt: điểm tổng = tự động + tự luận; chờ chấm giảm; học sinh chưa thấy gì', async () => {
  await setupRoom();
  // Nháp q-e1 = 2 (điểm tay), q-e2 = rubric Ý1 Đạt 1,5 + Ý2 Đạt 1 = 2,5.
  await A('saveGradeDraft', { kind: 'attempt', ref_id: attA1, qid: 'qes-01', points: 2, comment: 'Trình bày rõ ràng.', ver: 2 });
  const c1 = rubricCrit[0], c2 = rubricCrit[1];
  await A('saveGradeDraft', { kind: 'attempt', ref_id: attA1, qid: 'qes-02', levels: { [c1.id]: c1.levels[1].id, [c2.id]: c2.levels[1].id }, ver: 0 });
  const before = await A('pendingGrading', { class_id: clsA });
  const ap = await A('approveGrade', { kind: 'attempt', ref_id: attA1 });
  assert.equal(ap.score, 9.5); assert.equal(ap.graded, true); assert.equal(ap.pending, 0);
  const after = await A('pendingGrading', { class_id: clsA });
  assert.equal(after.total, before.total - 1);
  // Nháp đã xóa khỏi phòng.
  const r = await roomOf(A, 'attempt', attA1);
  assert.equal(r.questions.find(q => q.id === 'qes-01').draft, null);
  assert.equal(r.questions.find(q => q.id === 'qes-02').draft, null);
  assert.equal(r.total, 9.5);
  // Học sinh chưa thấy: điểm tổng null ở cả result, myResults; rubric chưa hiện; không có thông báo.
  const mine = await S['hs-a1']('result', { id: attA1 });
  assert.equal(mine.score, null);
  assert.equal((await S['hs-a1']('myResults')).find(x => x.id === attA1).score, null);
  assert.equal((await S['hs-a1']('myRubricScore', { kind: 'attempt', attempt_id: attA1, qid: 'qes-02' })).visible, false);
  assert.equal((await S['hs-a1']('notices')).list.some(n => n.kind === 'score'), false);
  // Bài của em khác (attA2) vẫn chờ chấm, điểm chưa đổi.
  assert.equal(db.prepare('SELECT score FROM attempts WHERE id=?').get(attA2).score, null);
});

test('công bố: học sinh thấy điểm + nhận xét + điểm tiêu chí; đúng 1 em nhận thông báo', async () => {
  await setupRoom();
  const pub = await A('publishGrades', { kind: 'attempt', assignment_id: roomContest, ref_ids: [attA1] });
  assert.deepEqual(pub, { published: 1, notified: 1, skipped: 0, hidden: 0 });
  const mine = await S['hs-a1']('result', { id: attA1 });
  assert.equal(mine.score, 9.5);
  const q2 = mine.questions.find(q => q.id === 'qes-02');
  assert.equal(q2.comment, null); // q-e2 không có nhận xét
  const q1 = mine.questions.find(q => q.id === 'qes-01');
  assert.equal(q1.comment, 'Trình bày rõ ràng.');
  const rs = await S['hs-a1']('myRubricScore', { kind: 'attempt', attempt_id: attA1, qid: 'qes-02' });
  assert.equal(rs.visible, true); assert.equal(rs.total, 2.5);
  const notes = (await S['hs-a1']('notices')).list;
  assert.equal(notes.filter(n => n.kind === 'score').length, 1);
  // Công bố lại cùng bài: không gửi thông báo trùng.
  const pub2 = await A('publishGrades', { kind: 'attempt', assignment_id: roomContest, ref_ids: [attA1] });
  assert.equal(pub2.notified, 0); assert.equal(pub2.published, 1);
});

test('giáo viên lớp khác bị từ chối; học sinh không mở được phòng chấm', async () => {
  await setupRoom();
  await Btea.no('gradeRoom', { kind: 'attempt', ref_id: attA1 });
  await Btea.no('approveGrade', { kind: 'attempt', ref_id: attA1 });
  await Btea.no('publishGrades', { kind: 'attempt', assignment_id: roomContest });
  await S['hs-a1'].no('gradeRoom', { kind: 'attempt', ref_id: attA1 });
  await S['hs-a1'].no('saveGradeDraft', { kind: 'attempt', ref_id: attA1, qid: 'qes-01', points: 1 });
});

test('0 bài: phòng không tồn tại → 404; 45 bài: hàng chờ đủ 45', async () => {
  await A('gradeRoom', { kind: 'attempt', ref_id: 'khong-ton-tai' }, { err: 1 });
  assert.equal(A.status, 404);
  const cls = (await A('saveClass', { name: 'Lớp 45 Bài', grade: 10 })).id;
  const names = Array.from({ length: 45 }, (_, i) => `hs-m${String(i + 1).padStart(2, '0')}`);
  const mk = async (rows) => { const r = await A('bulkStudents', { class_id: cls, rows, confirm: true }); for (const row of r.rows) { const c = client(); await loginAs(c, row.username, row.pass); S[row.username] = c; } };
  await mk(names.map((n, i) => [n, 'Học Sinh M ' + SO[i]]));
  const ex = await mkExam(A, 'Đề 45 bài', [{ id: 'xes-01', type: 'essay', text: 'Viết.', guide: 'Viết rõ ràng mạch lạc' }], { essay: 10 });
  const ct = await mkContest(A, ex, [cls]);
  const s = setOfContest(ct);
  const first = await submitContest(S['hs-m01'], ct, { 'xes-01': 'Bài làm một.' });
  // Nhân bản dòng attempts cho 44 em còn lại (cùng nội dung bài làm).
  const cols = db.prepare('PRAGMA table_info(attempts)').all().map(c => c.name).filter(c => c !== 'id' && c !== 'user_id');
  const ins = db.prepare(`INSERT INTO attempts(id,user_id,${cols.join(',')}) SELECT ?,?,${cols.join(',')} FROM attempts WHERE id=?`);
  for (let i = 1; i < 45; i++) ins.run(`att-clone-${i}`, db.prepare('SELECT id FROM users WHERE username=?').get(names[i]).id, first);
  const r = await roomOf(A, 'attempt', first);
  assert.equal(r.queue.length, 45);
  assert.equal((await A('pendingGrading', { class_id: cls })).total, 45);
});

test('nội dung đặc biệt: công thức, Python thụt lề, chỉ ảnh, 6 ảnh, tên bài rất dài', async () => {
  const longTitle = 'Đề kiểm tra cuối học kỳ I môn Toán lớp 10 — phần tự luận nâng cao: hàm số bậc hai, phương trình và hệ phương trình, bất đẳng thức, hình học tọa độ (đợt tháng 12/2026)';
  const ex = await mkExam(A, 'Đề công thức + Python', [
    { id: 'spe-01', type: 'essay', text: 'Giải phương trình $\\frac{x+1}{2}=3$.', guide: 'Biến đổi tương đương nghiệm' },
    { id: 'spe-02', type: 'essay', text: 'Viết hàm Python tính giai thừa.' },
  ], { essay: 10 });
  const ct = await mkContest(A, ex, [clsA], { title: longTitle });
  const py = 'def fact(n):\n    if n <= 1:\n        return 1\n    return n * fact(n - 1)';
  const attId = await submitContest(S['hs-a1'], ct, { 'spe-01': 'Biến đổi tương đương: nhân hai vế với 2, nghiệm x bằng 5.', 'spe-02': py });
  const r = await roomOf(A, 'attempt', attId);
  assert.equal(r.title, longTitle);
  assert.equal(r.questions.find(q => q.id === 'spe-02').answer, py); // thụt lề giữ nguyên
  assert.equal(r.questions.find(q => q.id === 'spe-01').sugg.points, 5); // khớp đủ 3 từ khóa
  // Bài chỉ nộp ảnh: gợi ý 0 (bài trống chữ), ảnh liệt kê đủ.
  const ex2 = await mkExam(A, 'Đề chỉ ảnh', [{ id: 'ime-01', type: 'essay', text: 'Chụp bài làm.', guide: 'Trình bày rõ ràng mạch lạc' }], { essay: 10 });
  const ct2 = await mkContest(A, ex2, [clsA]);
  const att2 = await submitContest(S['hs-a2'], ct2, { 'ime-01': '![ảnh 1](/file/anh-01) ![ảnh 2](/file/anh-02)' });
  const r2 = await roomOf(A, 'attempt', att2);
  const im = r2.questions[0];
  assert.deepEqual(im.images, ['anh-01', 'anh-02']);
  assert.equal(im.sugg.points, 0); assert.equal(im.sugg.basis, 'blank');
});

test('bài tự luận riêng: gợi ý, nháp, duyệt, công bố theo từng em; 6 ảnh tải đủ', async () => {
  const es = await mkEssay(A, clsA, 'Bài tự luận riêng', [
    { id: 'esq-01', text: 'Mô tả hiện tượng nước sôi.', max: 4, guide: 'Nước sôi ở một trăm độ C' },
    { id: 'esq-02', text: 'Viết cảm nhận.', max: 6, guide: '' },
  ]);
  // 6 file ảnh cho hs-a1 (chèn trực tiếp vào bảng files).
  const fileIds = [];
  for (let i = 1; i <= 6; i++) {
    const fid = `f-anh-${i}`;
    db.prepare('INSERT INTO files(id,owner,kind,name,mime,size,folder_id,deleted,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)').run(fid, uidOf['hs-a1'], 'img', `anh${i}.jpg`, 'image/jpeg', 1000, null, 0, Date.now(), Date.now());
    fileIds.push(fid);
  }
  await submitEssayWork(S['hs-a1'], es, { 'esq-01': { text: 'Nước sôi ở một trăm độ.', images: fileIds }, 'esq-02': { text: 'Em thấy hay.', images: [] } });
  await submitEssayWork(S['hs-a2'], es, { 'esq-01': { text: 'Nước sôi.', images: [] }, 'esq-02': { text: 'Cũng hay.', images: [] } });
  const sub1 = subIdOf(es, uidOf['hs-a1']), sub2 = subIdOf(es, uidOf['hs-a2']);
  const r = await roomOf(A, 'essay', sub1);
  assert.equal(r.questions.length, 2); assert.equal(r.totalMax, 10); assert.equal(r.queue.length, 2);
  assert.equal(r.questions.find(q => q.id === 'esq-01').images.length, 6);
  assert.equal(r.questions.find(q => q.id === 'esq-01').sugg.points, 4); // khớp đủ từ khóa
  assert.equal(r.questions.find(q => q.id === 'esq-02').sugg, null);
  // Nháp + duyệt câu es-2 = 5 cho em 1; em 2 chưa duyệt.
  await A('saveGradeDraft', { kind: 'essay', ref_id: sub1, qid: 'esq-02', points: 5, comment: 'Cảm nhận tốt.', ver: 0 });
  const ap = await A('approveGrade', { kind: 'essay', ref_id: sub1 });
  assert.equal(ap.graded, false); assert.equal(ap.pending, 1); // còn es-1 chưa chấm
  // Học sinh chưa thấy trước khi công bố.
  let mine = await S['hs-a1']('essay', { id: es });
  assert.equal(mine.scores, null);
  // Công bố chỉ em 1: em 1 thấy, em 2 không.
  const pub = await A('publishGrades', { kind: 'essay', assignment_id: es, ref_ids: [sub1] });
  assert.deepEqual(pub, { published: 0, notified: 0, skipped: 1, hidden: 0 }); // chưa chấm đủ câu → bỏ qua
  mine = await S['hs-a1']('essay', { id: es });
  assert.equal(mine.scores, null);
  // Chấm nốt es-1 rồi công bố lại.
  await A('saveGradeDraft', { kind: 'essay', ref_id: sub1, qid: 'esq-01', points: 4, ver: 0 });
  await A('approveGrade', { kind: 'essay', ref_id: sub1 });
  const pub2 = await A('publishGrades', { kind: 'essay', assignment_id: es, ref_ids: [sub1] });
  assert.deepEqual(pub2, { published: 1, notified: 1, skipped: 0, hidden: 0 });
  mine = await S['hs-a1']('essay', { id: es });
  assert.equal(mine.scores['esq-01'], 4); assert.equal(mine.scores['esq-02'], 5);
  assert.equal(mine.comments['esq-02'], 'Cảm nhận tốt.');
  const mine2 = await S['hs-a2']('essay', { id: es });
  assert.equal(mine2.scores, null); // em 2 chưa công bố
});

test('rubric: mức không thuộc bảng bị từ chối; tổng vượt tối đa bị từ chối; điểm bài cũ không đổi', async () => {
  await setupRoom();
  const c1 = rubricCrit[0];
  await A('saveGradeDraft', { kind: 'attempt', ref_id: attA2, qid: 'qes-02', levels: { [c1.id]: 'muc-khong-ton-tai' }, ver: 0 }, { err: 1 });
  // Điểm tay vượt tối đa câu (2,5) bị từ chối.
  await A('saveGradeDraft', { kind: 'attempt', ref_id: attA2, qid: 'qes-01', points: 3, ver: 0 }, { err: 1 });
  await A('saveGradeDraft', { kind: 'attempt', ref_id: attA2, qid: 'qes-01', points: -1, ver: 0 }, { err: 1 });
  // Điểm bài đã công bố (attA1 = 9,5) không đổi sau mọi thao tác trên bài khác.
  assert.equal(db.prepare('SELECT score FROM attempts WHERE id=?').get(attA1).score, 9.5);
  assert.equal(db.prepare('SELECT published FROM attempts WHERE id=?').get(attA1).published, 1);
});

test('tổng kết cuối đợt: số bài, điểm TB, câu mất điểm nhiều, số đã công bố', async () => {
  await setupRoom();
  // attA1 đã duyệt 9,5 + công bố; attA2 chưa chấm → tổng kết phải khớp.
  const sum = await A('gradeSummary', { kind: 'attempt', assignment_id: roomContest });
  assert.equal(sum.total, 2); assert.equal(sum.graded, 1); assert.equal(sum.pending, 1);
  assert.equal(sum.published, 1); assert.equal(sum.avg, 9.5);
  // Câu chưa chấm không tính vào điểm mất (pts null → không cộng lost);
  // q-e1 mất trung bình (2,5−2)/2 = 0,25; q-e2 mất 0.
  const lost = sum.perQ.find(q => q.qid === 'qes-01');
  assert.ok(lost); assert.equal(lost.max, 2.5); assert.equal(lost.avgLost, 0.25);
  assert.equal(sum.perQ[0].qid, 'qes-01'); // mất nhiều nhất đứng đầu
  // Tổng kết bài tự luận riêng.
  const es = db.prepare("SELECT id FROM essays WHERE title='Bài tự luận riêng'").get().id;
  const sumE = await A('gradeSummary', { kind: 'essay', assignment_id: es });
  assert.equal(sumE.total, 2); assert.equal(sumE.graded, 1); assert.equal(sumE.published, 1);
  assert.equal(sumE.avg, 9);
});
