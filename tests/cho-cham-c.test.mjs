// Chờ chấm C (28/12): trạng thái chấm duy nhất (Chờ chấm / Chờ duyệt /
// Đã chấm / Đã công bố) + thời gian làm theo phiên (attempt_sessions).
// Chạy một file một mình: node --test tests/cho-cham-c.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process'; import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4800 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-chocham-c-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Btea = client();
const S = {};
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
let subToan, clsA, contestId, setId, eqIds = [];
const mkExam = async (t, title, questions, groups) => (await t('saveExam', { title, subject_id: subToan, grade: 10, duration: 45, questions, groups, status: 'ready' })).id;
const mkContest = async (t, examId, classIds, opts = {}) => (await t('createContest', { title: opts.title || 'Kỳ thi kiểm thử', sets: [{ exam_id: examId, duration: 45 }], class_ids: classIds, max_attempts: opts.max || 3, monitor: 'none', reveal: 'after' })).id;
const setOfContest = cid => db.prepare('SELECT * FROM sets WHERE contest_id=?').get(cid);
const submitContest = async (student, contestId, essayAnswers = {}) => {
  const s = setOfContest(contestId), content = JSON.parse(s.content), keys = JSON.parse(s.answers);
  const { id } = await student('startAttempt', { set_id: s.id, agree: true });
  const changes = content.map((q, i) => {
    let v;
    if (q.type === 'mc') v = keys[q.id]?.answer ?? 0;
    else if (q.type === 'essay') { if (!(q.id in essayAnswers)) return null; v = essayAnswers[q.id]; }
    else return null;
    return { id: q.id, v, t: Date.now() + i };
  }).filter(Boolean);
  await student('saveAttempt', { id, changes });
  await student('submitAttempt', { id });
  return id;
};
const allEssays = () => Object.fromEntries(eqIds.map((q, i) => [q, `Bài làm câu tự luận ${i + 1}: năng lượng và hiệu suất.`]));
const pendingItem = async id => (await A('pendingGrading', {})).items.find(x => x.id === id);
const queueOf = async id => (await A('gradeRoom', { kind: 'attempt', ref_id: id })).queue.find(x => x.ref_id === id);

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  for (const [c, u] of [[A, 'gv.a'], [Btea, 'gv.b']]) { const { pass } = await admin('createUser', { username: u, name: u === 'gv.a' ? 'GV A' : 'GV B', role: 'teacher' }); await loginAs(c, u, pass); }
  subToan = (await A('subjects')).find(s => s.name === 'Toán').id;
  clsA = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  const mk = async (t, rows, classId) => { const r = await t('bulkStudents', { class_id: classId, rows, confirm: true }); for (const row of r.rows) { const c = client(); await loginAs(c, row.username, row.pass); S[row.username] = c; } return r.rows; };
  await mk(A, [['hs-a1', 'Học Sinh A Một'], ['hs-a2', 'Học Sinh A Hai'], ['hs-a3', 'Học Sinh A Ba'], ['hs-a4', 'Học Sinh A Bốn']], clsA);
  const examId = await mkExam(A, 'Đề chờ chấm C', [
    { id: 'qmc-01', type: 'mc', text: 'Câu 1: 1 + 1?', options: ['1', '2'], answer: 1 },
    { id: 'qe-01', type: 'essay', text: 'Câu 2 tự luận: năng lượng.', guide: 'năng lượng bảo toàn hiệu suất' },
    { id: 'qe-02', type: 'essay', text: 'Câu 3 tự luận: hiệu suất.', guide: 'hiệu suất ứng dụng' },
    { id: 'qe-03', type: 'essay', text: 'Câu 4 tự luận: công suất.', guide: 'công suất định luật' },
  ], { mc: 2.5, essay: 7.5 });
  contestId = await mkContest(A, examId, [clsA]);
  const setRow = setOfContest(contestId);
  setId = setRow.id;
  eqIds = JSON.parse(setRow.content).filter(q => q.type === 'essay').map(q => q.id);
  assert.equal(eqIds.length, 3, 'đề có đúng 3 câu tự luận');
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

let T1, T2, P1, P2, P3, T4;

test('A1: lưu nháp đủ 3 câu -> nhóm chờ duyệt, phòng chấm đếm 3/3', async () => {
  T1 = await submitContest(S['hs-a1'], contestId, allEssays());
  for (const qid of eqIds) await A('saveGradeDraft', { kind: 'attempt', ref_id: T1, qid, points: 2, ver: 0 });
  const it = await pendingItem(T1);
  assert.ok(it, 'bài vẫn nằm trong Chờ chấm sau khi lưu nháp');
  assert.equal(it.state, 'review', 'trạng thái = chờ duyệt');
  assert.equal(it.pending, 0, 'không còn câu chờ chấm');
  assert.equal(it.done, 3, 'đã chấm 3/3 câu');
  assert.equal(it.total_q, 3);
  assert.equal(it.round, 1, 'lượt 1');
  const pg = await A('pendingGrading', {});
  assert.equal(pg.reviewTotal, 1, 'có 1 bài chờ duyệt');
  assert.equal(pg.review.length, 1);
  assert.equal(pg.total, 1, 'tổng cần xử lý = 1 (chờ duyệt vẫn đếm)');
  const q = await queueOf(T1);
  assert.equal(q.status, 'review', 'hàng chờ phòng chấm = review');
  assert.equal(q.done, 3); assert.equal(q.total, 3);
});

test('A2: duyệt bài chờ duyệt -> rời Chờ chấm, "Đã chấm hôm nay" tăng 1', async () => {
  const before = (await A('pendingGrading', {})).stats.gradedToday;
  const r = await A('approveGrade', { kind: 'attempt', ref_id: T1 });
  assert.equal(r.state, 'graded', 'duyệt xong trạng thái = đã chấm');
  assert.equal(await pendingItem(T1), undefined, 'bài rời Chờ chấm sau khi duyệt');
  const after = (await A('pendingGrading', {})).stats.gradedToday;
  assert.equal(after, before + 1, 'đã chấm hôm nay tăng đúng 1');
  assert.equal((await queueOf(T1)).status, 'graded');
});

test('A3: nháp thiếu 1 câu -> vẫn chờ chấm, xem trước ghi rõ câu thiếu, duyệt hàng loạt chặn', async () => {
  T2 = await submitContest(S['hs-a2'], contestId, allEssays());
  await A('saveGradeDraft', { kind: 'attempt', ref_id: T2, qid: eqIds[0], points: 2, ver: 0 });
  const it = await pendingItem(T2);
  assert.equal(it.state, 'pending', 'còn câu thiếu điểm -> chờ chấm');
  assert.equal(it.done, 1, 'đã chấm 1/3 câu');
  assert.equal((await queueOf(T2)).status, 'draft', 'phòng chấm đếm nháp dở');
  const prev = await A('approvePreview', { items: [{ kind: 'attempt', ref_id: T2 }] });
  assert.equal(prev.items[0].state, 'pending');
  assert.equal(prev.items[0].questions.filter(q => q.points === null).length, 2, 'xem trước ghi rõ 2 câu thiếu điểm');
  assert.equal(prev.items[0].questions[0].points, 2, 'câu đã nhập điểm hiện đúng điểm');
  assert.equal(prev.items[0].questions[0].fromDraft, true);
  const b = await A('approveBatch', { items: [{ kind: 'attempt', ref_id: T2 }] });
  assert.deepEqual(b.approved, [], 'không duyệt bài còn thiếu điểm');
  assert.equal(b.skipped.length, 1, 'bài thiếu điểm bị bỏ qua kèm lý do');
  assert.equal(b.skipped[0].reason, 'missing', 'lý do bỏ qua = còn thiếu điểm (mã missing)');
  assert.ok(await pendingItem(T2), 'bài vẫn chờ chấm sau khi duyệt hàng loạt bị chặn');
});

test('A4: cho 0 điểm vẫn tính là đã chấm', async () => {
  await A('gradeEssay', { id: T2, points: { [eqIds[1]]: 0, [eqIds[2]]: 1.5 } });
  const m = JSON.parse(db.prepare('SELECT manual FROM attempts WHERE id=?').get(T2).manual);
  assert.equal(m[eqIds[1]], 0, 'điểm 0 được lưu, không coi là chưa có điểm');
  const r = await A('approveGrade', { kind: 'attempt', ref_id: T2 });
  assert.equal(r.state, 'graded', 'đủ điểm (gồm 1 câu 0 điểm) thì duyệt được');
  assert.equal(await pendingItem(T2), undefined, 'bài rời Chờ chấm');
});

test('A5: duyệt hàng loạt — duyệt bài đủ điểm, bỏ qua bài thiếu điểm', async () => {
  P1 = await submitContest(S['hs-a3'], contestId, allEssays());
  for (const qid of eqIds) await A('saveGradeDraft', { kind: 'attempt', ref_id: P1, qid, points: 2, ver: 0 });
  P2 = await submitContest(S['hs-a2'], contestId, allEssays()); // lượt 2 của hs-a2
  await A('saveGradeDraft', { kind: 'attempt', ref_id: P2, qid: eqIds[0], points: 2, ver: 0 });
  const prev = await A('approvePreview', { items: [{ kind: 'attempt', ref_id: P1 }, { kind: 'attempt', ref_id: P2 }] });
  assert.equal(prev.items.find(x => x.ref_id === P1).state, 'review');
  assert.equal(prev.items.find(x => x.ref_id === P2).state, 'pending');
  const b = await A('approveBatch', { items: [{ kind: 'attempt', ref_id: P1 }, { kind: 'attempt', ref_id: P2 }] });
  assert.deepEqual(b.approved.map(x => x.ref_id), [P1], 'chỉ duyệt bài đủ điểm');
  assert.equal(b.skipped.length, 1, 'bài thiếu điểm bị bỏ qua');
  assert.equal(await pendingItem(P1), undefined, 'P1 rời Chờ chấm');
  /* --- Chấm hàng loạt (phần 3, 30/12 — yêu cầu 19): chỉ lượt tính điểm
   *  hiện trong Chờ chấm. Lượt 1 của hs-a2 (T2) đã chấm điểm 6,0 > điểm tự
   *  động 2,5 của lượt 2 nên lượt 2 ẩn khỏi Chờ chấm — nhưng vẫn ở trạng
   *  thái chờ trong dữ liệu, không bị duyệt nhầm. --- */
  assert.equal(await pendingItem(P2), undefined, 'P2 ẩn khỏi Chờ chấm (lượt 1 là lượt tính điểm)');
  assert.equal(db.prepare('SELECT grade_state FROM attempts WHERE id=?').get(P2).grade_state, 'pending', 'P2 vẫn chờ chấm trong dữ liệu, không bị duyệt nhầm');
});

test('A6: hai lượt nộp — chỉ lượt tính điểm hiện trong Chờ chấm, lượt còn lại ẩn (không xóa)', async () => {
  const pg = await A('pendingGrading', {});
  const mine = pg.items.filter(x => x.student.username === 'hs-a2');
  assert.equal(mine.length, 0, 'hs-a2 không còn bài chờ: lượt 1 đã chấm là lượt tính điểm, lượt 2 ẩn');
  assert.equal(db.prepare('SELECT grade_state FROM attempts WHERE id=?').get(T2).grade_state, 'graded', 'lượt 1 vẫn đã chấm');
  assert.equal(db.prepare('SELECT grade_state FROM attempts WHERE id=?').get(P2).grade_state, 'pending', 'lượt 2 vẫn chờ chấm trong dữ liệu (chỉ ẩn khỏi Chờ chấm)');
  const res = await A('result', { id: P2 });
  assert.equal(res.id, P2, 'lượt ẩn vẫn xem được ở kết quả, không bị xóa');
});

test('A7: hai giáo viên chấm cùng lúc không ghi đè nhau; chấm tiêu chí + chấm trực tiếp cùng trạng thái', async () => {
  P3 = await submitContest(S['hs-a3'], contestId, allEssays()); // lượt 2 của hs-a3
  // Hai tài khoản chấm cùng lúc: GV A + quản trị (đại diện giáo viên thứ hai —
  // gv.b không có quyền chấm lớp của gv.a theo luật phân quyền hiện hành).
  await Promise.all([
    A('gradeEssay', { id: P3, points: { [eqIds[0]]: 2 } }),
    admin('gradeEssay', { id: P3, points: { [eqIds[1]]: 1 } }),
  ]);
  let m = JSON.parse(db.prepare('SELECT manual FROM attempts WHERE id=?').get(P3).manual);
  assert.equal(m[eqIds[0]], 2, 'điểm câu 1 của GV A còn nguyên');
  assert.equal(m[eqIds[1]], 1, 'điểm câu 2 của GV B còn nguyên');
  const rb = (await A('saveRubric', { title: 'Bảng chấm C', subject_id: subToan, grade: 10, criteria: [
    { title: 'Ý 1', levels: [{ label: 'Chưa đạt', desc: '', pts: 0 }, { label: 'Đạt', desc: '', pts: 1.5 }] },
    { title: 'Ý 2', levels: [{ label: 'Chưa đạt', desc: '', pts: 0 }, { label: 'Đạt', desc: '', pts: 1 }] },
  ] })).id;
  const crit = JSON.parse(db.prepare('SELECT criteria FROM rubrics WHERE id=?').get(rb).criteria);
  await A('linkRubric', { rubric_id: rb, kind: 'set', target_id: setId, question_id: eqIds[2] });
  const lv = Object.fromEntries(crit.map(c => [c.id, c.levels.find(l => l.pts > 0).id]));
  const rs = await A('saveRubricScore', { attempt_id: P3, qid: eqIds[2], levels: lv });
  assert.equal(rs.total, 2.5, 'điểm tiêu chí = 1,5 + 1');
  m = JSON.parse(db.prepare('SELECT manual FROM attempts WHERE id=?').get(P3).manual);
  assert.equal(m[eqIds[2]], 2.5, 'điểm tiêu chí ghi cùng chỗ manual với chấm trực tiếp');
  assert.equal(await pendingItem(P3), undefined, 'đủ 3 câu (trực tiếp + tiêu chí) thì rời Chờ chấm');
  assert.equal(db.prepare('SELECT grade_state FROM attempts WHERE id=?').get(P3).grade_state, 'graded');
});

test('A8: gợi ý của máy không tạo nháp, không đổi trạng thái', async () => {
  T4 = await submitContest(S['hs-a1'], contestId, allEssays()); // lượt 2 của hs-a1
  const room = await A('gradeRoom', { kind: 'attempt', ref_id: T4 });
  const withSugg = room.questions.filter(q => q.sugg && q.sugg.points !== null && q.sugg.points !== undefined);
  assert.ok(withSugg.length >= 1, 'phòng chấm có gợi ý máy cho ít nhất 1 câu');
  const drafts = db.prepare('SELECT count(*) n FROM grade_drafts WHERE kind=? AND ref_id=?').get('attempt', T4).n;
  assert.equal(drafts, 0, 'chỉ xem gợi ý thì không tạo nháp');
  /* --- Chấm hàng loạt (phần 3, 30/12 — yêu cầu 19): lượt 2 ẩn khỏi Chờ
   *  chấm vì lượt 1 (T1, đã chấm 8,5) là lượt tính điểm; trạng thái tính
   *  trực tiếp vẫn 'pending', không bị gợi ý máy đổi. (Cột đệm grade_state
   *  của bài chưa từng chạm là NULL nên không assert cột đó ở đây.) --- */
  assert.equal(await pendingItem(T4), undefined, 'lượt 2 ẩn khỏi Chờ chấm (lượt 1 là lượt tính điểm)');
  assert.equal(room.state, 'pending', 'trạng thái vẫn chờ chấm');
});

test('B1: làm 10 phút, hôm sau mở lại làm 5 phút -> hiện 15 phút; 65 phút hiện "1 giờ 5 phút"', async () => {
  const t0 = Date.now();
  // Phiên 1: 10 phút (giả lập giờ phiên, không giả giờ nộp).
  const s1 = db.prepare('SELECT * FROM attempt_sessions WHERE attempt_id=? ORDER BY started').get(T4);
  assert.ok(s1, 'có phiên làm bài sau khi nộp');
  db.prepare('UPDATE attempt_sessions SET started=?,ended=? WHERE id=?').run(t0 - 24 * 36e5, t0 - 24 * 36e5 + 10 * 6e4, s1.id);
  // Mở lại hôm sau, làm thêm 5 phút rồi nộp.
  await A('reopenAttempt', { attempt_id: T4, reason: 'Nộp nhầm, mở lại để làm tiếp' });
  await S['hs-a1']('startAttempt', { set_id: setId, agree: true });
  await S['hs-a1']('submitAttempt', { id: T4 });
  const s2 = db.prepare('SELECT * FROM attempt_sessions WHERE attempt_id=? ORDER BY started DESC').get(T4);
  db.prepare('UPDATE attempt_sessions SET started=?,ended=? WHERE id=?').run(t0, t0 + 5 * 6e4, s2.id);
  const res = await A('result', { id: T4 });
  assert.equal(res.work_ms, 15 * 6e4, 'tổng thời gian làm = 10 + 5 phút');
  assert.equal(res.work_label, '15 phút');
  assert.equal(res.sessions.length, 2, 'gồm 2 phiên');
  assert.equal(res.work_incomplete, false);
  // 65 phút -> có giờ.
  db.prepare('UPDATE attempt_sessions SET started=?,ended=? WHERE id=?').run(t0 - 36e5, t0, s1.id);
  const res2 = await A('result', { id: T4 });
  assert.equal(res2.work_ms, 65 * 6e4);
  assert.equal(res2.work_label, '1 giờ 5 phút');
  // Trả lại 15 phút cho các test sau.
  db.prepare('UPDATE attempt_sessions SET started=?,ended=? WHERE id=?').run(t0 - 24 * 36e5, t0 - 24 * 36e5 + 10 * 6e4, s1.id);
});

test('B2: hết giờ khi đã tắt trang — sweep chốt tại deadline, phiên đóng đúng deadline', async () => {
  const att = await S['hs-a4']('startAttempt', { set_id: setId, agree: true });
  const t0 = Date.now();
  db.prepare('UPDATE attempts SET started=?,deadline=? WHERE id=?').run(t0 - 60 * 6e4, t0 - 10 * 6e4, att.id);
  await A('contests', {}); // chạy sweep()
  const a = db.prepare('SELECT submitted,reason FROM attempts WHERE id=?').get(att.id);
  assert.ok(a.submitted, 'bài được chốt nộp dù học sinh đã tắt trang');
  assert.equal(a.reason, 'timeout');
  const sess = db.prepare('SELECT * FROM attempt_sessions WHERE attempt_id=?').get(att.id);
  assert.equal(sess.end_reason, 'timeout', 'phiên đóng vì hết giờ');
  assert.equal(sess.ended, t0 - 10 * 6e4, 'phiên đóng đúng tại deadline, không phải lúc sweep chạy');
});

test('B3: mở lại rồi thêm 10 phút — deadline ở tương lai (hồi quy lỗi quá khứ)', async () => {
  await A('reopenAttempt', { attempt_id: T4, reason: 'Mở lại để kiểm thêm giờ' });
  const uid = db.prepare('SELECT user_id FROM attempts WHERE id=?').get(T4).user_id;
  await A('setExtraTime', { contest_id: contestId, user_id: uid, minutes: 10 });
  const a = db.prepare('SELECT deadline FROM attempts WHERE id=?').get(T4);
  assert.ok(a.deadline > Date.now() + 30 * 6e4, 'deadline sau khi mở lại + thêm giờ phải ở tương lai (kỳ thi 45p + 10p thêm)');
  // Đóng bài lại để dữ liệu gọn cho test sau.
  await S['hs-a1']('submitAttempt', { id: T4 });
});

test('B4: kết quả + giám sát + CSV cùng một số phút', async () => {
  const res = await A('result', { id: T4 });
  assert.equal(res.work_label, '15 phút', 'trang kết quả hiện 15 phút');
  const mon = await A('monitor', { id: contestId });
  const row = mon.rows.find(r => r.id === T4);
  assert.ok(row, 'có hàng giám sát cho bài T4');
  assert.equal(row.work_ms, 15 * 6e4, 'giám sát hiện cùng 15 phút');
  assert.equal(row.grade_state, 'pending', 'giám sát dùng trạng thái chung (T4 chưa chấm)');
  // CSV: đăng nhập lại để lấy cookie rồi tải file.
  const lr = await fetch(`${B}/api/login`, { method: 'POST', headers: { 'X-EduMax': '1' }, body: JSON.stringify({ username: 'gv.a', pass: P }) });
  const cookie = lr.headers.get('set-cookie').split(';')[0];
  const csv = await (await fetch(`${B}/csv/contest/${contestId}`, { headers: { cookie } })).text();
  assert.match(csv, /Thời gian làm \(phút\)/, 'CSV có cột Thời gian làm');
  const lines = csv.split('\n').filter(l => l.includes('hs-a1'));
  assert.ok(lines.length, 'CSV có dòng của hs-a1');
  assert.ok(lines.some(l => /(^|;)"15"(;|\r|$)/.test(l)), 'một dòng hs-a1 trong CSV ghi 15 phút làm bài (cột cuối, dấu ; )');
});

test('B5: backfill bài cũ — phiên duy nhất, bài mở lại có phiên "không đủ dữ liệu"', async () => {
  const dir2 = mkdtempSync(join(tmpdir(), 'edumax-chocham-c-backfill-'));
  try {
    const seed = join(dir2, 'seed.mjs');
    writeFileSync(seed, `
import { run, one, all } from '${join(process.cwd(), 'server/db.mjs')}';
import '${join(process.cwd(), 'server/notify.mjs')}';
run('PRAGMA foreign_keys=OFF'); // dữ liệu thử: attempts mẫu không cần user/set thật
const t0 = Date.now();
run("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,reason) VALUES('L1','set-x','u1','contest',?,?,?, 'submit')", t0 - 24*36e5, t0 - 24*36e5 + 45*6e4, t0 - 24*36e5 + 10*6e4);
run("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,reason) VALUES('L2','set-x','u1','contest',?,?,?, 'submit')", t0 - 48*36e5, t0 - 48*36e5 + 45*6e4, t0);
run("INSERT INTO reopens(id,attempt_id,teacher_id,reason,at) VALUES('r1','L2','t1','mở lại',?)", t0 - 24*36e5);
run("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,reason) VALUES('L3','set-x','u1','contest',?,?,NULL, NULL)", t0 - 60*6e4, t0 - 10*6e4);
console.log('SEEDED');
`);
    execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', seed], { env: { ...process.env, DATA_DIR: dir2 }, stdio: 'pipe' });
    const check = join(dir2, 'check.mjs');
    writeFileSync(check, `
import { all } from '${join(process.cwd(), 'server/db.mjs')}';
import '${join(process.cwd(), 'server/notify.mjs')}';
console.log(JSON.stringify(all('SELECT attempt_id,started,ended,end_reason FROM attempt_sessions ORDER BY attempt_id,started')));
`);
    const out = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', check], { env: { ...process.env, DATA_DIR: dir2 }, encoding: 'utf8' });
    const sessions = JSON.parse(out.trim().split('\n').pop());
    const of = id => sessions.filter(s => s.attempt_id === id);
    assert.equal(of('L1').length, 1, 'bài chưa mở lại: 1 phiên');
    assert.ok(of('L1')[0].ended, 'phiên L1 đóng tại giờ nộp');
    assert.equal(of('L2').length, 2, 'bài đã mở lại: phiên cũ + phiên cuối');
    assert.equal(of('L2').find(s => s.end_reason === 'unknown').started, null, 'phiên cũ ghi "không đủ dữ liệu" (started NULL), không đoán giờ');
    assert.ok(of('L2').find(s => s.end_reason !== 'unknown').started, 'phiên cuối dựng được từ giờ mở lại');
    assert.equal(of('L3').length, 1, 'bài chưa nộp, deadline đã qua: 1 phiên');
    assert.equal(of('L3')[0].end_reason, 'timeout', 'phiên L3 đóng tại deadline vì hết giờ');
  } finally { rmSync(dir2, { recursive: true, force: true }); }
});
