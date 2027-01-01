// Bài chờ chấm (27/12, lệnh 10:12): một hàm đếm duy nhất — thẻ lớp,
// Tổng quan, menu, trang Chờ chấm phải khớp nhau ở MỌI trường hợp.
// Chạy một file một mình: node --test tests/cho-cham.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4500 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-cho-cham-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Btea = client();
const S = {}; // student clients theo username
const SO = ['Một','Hai','Ba','Bốn','Năm','Sáu','Bảy','Tám','Chín','Mười','Mười Một','Mười Hai','Mười Ba','Mười Bốn','Mười Lăm','Mười Sáu','Mười Bảy','Mười Tám','Mười Chín','Hai Mươi','Hai Mươi Một','Hai Mươi Hai','Hai Mươi Ba','Hai Mươi Bốn','Hai Mươi Lăm','Hai Mươi Sáu','Hai Mươi Bảy','Hai Mươi Tám','Hai Mươi Chín','Ba Mươi','Ba Mươi Một','Ba Mươi Hai','Ba Mươi Ba','Ba Mươi Bốn','Ba Mươi Lăm','Ba Mươi Sáu','Ba Mươi Bảy','Ba Mươi Tám','Ba Mươi Chín','Bốn Mươi','Bốn Mươi Một','Bốn Mươi Hai','Bốn Mươi Ba','Bốn Mươi Bốn','Bốn Mươi Lăm','Bốn Mươi Sáu','Bốn Mươi Bảy','Bốn Mươi Tám','Bốn Mươi Chín','Năm Mươi']; // so bang chu (muc 4: ten hien thi khong duoc chua chu so)
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
const mc = (id, n) => ({ id, type: 'mc', text: `Câu ${n}: 1 + 1 bằng mấy?`, options: ['1', '2', '3', '4'], answer: (n - 1) % 4 });
const eq = (id, text) => ({ id, type: 'essay', text, guide: 'Chấm theo ý.' });
const sq = (id, text, answer) => ({ id, type: 'short', text, answer });
let subToan, uidOf = {};
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  for (const [c, u] of [[A, 'gv.a'], [Btea, 'gv.b']]) { const { pass } = await admin('createUser', { username: u, name: u === 'gv.a' ? 'GV A' : 'GV B', role: 'teacher' }); await loginAs(c, u, pass); }
  subToan = (await A('subjects')).find(s => s.name === 'Toán').id;
  // Học sinh dùng chung: a1 (lớp A), a2 (A+B), a3 (A, sẽ rời), b1 (B), c1 (lớp GV B), n01..n25 (dự phòng cho ca 25 bài).
  const mk = async (t, rows, classId) => { const r = await t('bulkStudents', { class_id: classId, rows, confirm: true }); for (const row of r.rows) { const c = client(); await loginAs(c, row.username, row.pass); S[row.username] = c; } return r.rows; };
  const clsA = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  const clsB = (await A('saveClass', { name: '10A2', grade: 10 })).id;
  const clsC = (await Btea('saveClass', { name: '10B1', grade: 10 })).id;
  await mk(A, [['hs-a1', 'Học Sinh A Một'], ['hs-a2', 'Học Sinh A Hai'], ['hs-a3', 'Học Sinh A Ba']], clsA);
  await mk(A, [['hs-b1', 'Học Sinh B Một']], clsB);
  await mk(Btea, [['hs-c1', 'Học Sinh C Một']], clsC);
  // a2 học thêm lớp B (hai lớp); n01..n25 vào lớp A.
  const idOf = u => db.prepare('SELECT id FROM users WHERE username=?').get(u).id;
  for (const u of ['hs-a1', 'hs-a2', 'hs-a3', 'hs-b1', 'hs-c1']) uidOf[u] = idOf(u);
  db.prepare('INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,?,?)').run(clsB, uidOf['hs-a2'], 'active', Date.now());
  const rows25 = Array.from({ length: 25 }, (_, i) => [`hs-n${String(i + 1).padStart(2, '0')}`, `Học Sinh N ${SO[i]}`]);
  await mk(A, rows25, clsA);
  for (const r of rows25) uidOf[r[0]] = idOf(r[0]);
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

// --- Helper ---
const mkClass = async (t, name) => (await t('saveClass', { name, grade: 10 })).id;
const enroll = (classId, usernames) => { const ins = db.prepare('INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,?,?)'); for (const u of usernames) ins.run(classId, uidOf[u], 'active', Date.now()); };
const mkExam = async (t, title, questions, groups) => (await t('saveExam', { title, subject_id: subToan, grade: 10, duration: 45, questions, groups, status: 'ready' })).id;
const mkContest = async (t, examId, classIds, opts = {}) => (await t('createContest', { title: opts.title || 'Kỳ thi kiểm thử', sets: [{ exam_id: examId, duration: 45 }], class_ids: classIds, max_attempts: opts.max || 1, monitor: 'none', reveal: 'after', ...(opts.config ? { config: opts.config } : {}) })).id;
const setOfContest = cid => db.prepare('SELECT * FROM sets WHERE contest_id=?').get(cid);
const submitContest = async (student, contestId, essayMode = 'text') => {
  const s = setOfContest(contestId), content = JSON.parse(s.content), keys = JSON.parse(s.answers);
  const { id } = await student('startAttempt', { set_id: s.id, agree: true });
  const changes = content.map((q, i) => {
    let v;
    if (q.type === 'mc') v = keys[q.id]?.answer ?? 0;
    else if (q.type === 'short') v = keys[q.id]?.answer ?? '';
    else if (q.type === 'essay') { if (essayMode === 'blank') return null; v = essayMode === 'photo' ? '![ảnh bài làm](/file/test-anh-01)' : essayMode === 'formula' ? 'Đáp án: $x^2+\\frac{1}{2}$.' : essayMode === 'code' ? 'def tinh(x):\n    return x * 2' : 'Bài làm mẫu cho câu tự luận.'; }
    else return null;
    return { id: q.id, v, t: Date.now() + i };
  }).filter(Boolean);
  await student('saveAttempt', { id, changes });
  await student('submitAttempt', { id });
  return id;
};
const mkEssay = async (t, classId, title, questions) => { const id = (await t('saveEssay', { class_id: classId, title, questions })).id; await t('essayAction', { id, do: 'open' }); return id; };
const submitEssayWork = async (student, essayId, answers) => student('saveEssaySub', { id: essayId, answers, submit: true });
const cardCount = async (t, classId) => (await t('classes')).find(c => c.id === classId)?.pendingGrade;
const ovCount = async (t, classId) => (await t('classOverview', { id: classId })).todo;
const pg = async (t, classId) => t('pendingGrading', classId ? { class_id: classId } : {});
// Bất biến: số trên thẻ = số trong Tổng quan = số dòng danh sách.
const assertInvariant = async (t, classId, label) => {
  const card = await cardCount(t, classId), ov = await ovCount(t, classId), list = await pg(t, classId);
  assert.equal(card, list.items.length, `${label}: thẻ (${card}) phải bằng số dòng (${list.items.length})`);
  assert.equal(ov.pendingGrade, list.items.length, `${label}: Tổng quan (${ov.pendingGrade}) phải bằng số dòng (${list.items.length})`);
  assert.equal(list.total, list.items.length, `${label}: total phải bằng số dòng`);
};

test('0 bài chờ: thẻ 0, Tổng quan 0, danh sách rỗng; học sinh không gọi được pendingGrading', async () => {
  const cls = await mkClass(A, 'Lớp Rỗng');
  await assertInvariant(A, cls, 'lớp rỗng');
  const all = await pg(A, cls);
  assert.deepEqual(all.items, []); assert.deepEqual(all.left, []);
  await S['hs-a1'].no('pendingGrading', {});
});

test('1 bài chờ (đề thi tự luận): thẻ 1, danh sách 1, đủ trường để mở đúng bài', async () => {
  const cls = await mkClass(A, 'Lớp Một Bài'); enroll(cls, ['hs-a1']);
  const ex = await mkExam(A, 'Đề 1 MC + 1 tự luận', [mc('m1-c01', 1), eq('m1-e01', 'Trình bày suy nghĩ của em.')], { mc: 5, essay: 5 });
  const ct = await mkContest(A, ex, [cls]);
  const attId = await submitContest(S['hs-a1'], ct, 'text');
  await assertInvariant(A, cls, 'một bài chờ');
  const list = await pg(A, cls);
  const it = list.items[0];
  assert.equal(it.kind, 'attempt'); assert.equal(it.id, attId); assert.equal(it.pending, 1);
  assert.equal(it.first_qid, 'm1-e01'); assert.equal(it.contest_id, ct);
  assert.equal(it.student.username, 'hs-a1'); assert.equal(it.classes[0].id, cls);
  assert.ok(it.submitted > 0);
});

test('25 bài chờ: thẻ 25, danh sách 25, tổng 25', async () => {
  const cls = await mkClass(A, 'Lớp 25 Bài');
  const names = Array.from({ length: 25 }, (_, i) => `hs-n${String(i + 1).padStart(2, '0')}`);
  enroll(cls, names);
  const ex = await mkExam(A, 'Đề tự luận 25', [eq('n25-e01', 'Viết một đoạn văn.')], { essay: 10 });
  const ct = await mkContest(A, ex, [cls]);
  for (const u of names) await submitContest(S[u], ct, 'text');
  await assertInvariant(A, cls, '25 bài chờ');
  assert.equal((await pg(A)).total >= 25, true);
});

test('2 câu tự luận mới chấm 1: còn chờ 1 câu; chấm nốt thì hết chờ, điểm tổng cập nhật', async () => {
  const cls = await mkClass(A, 'Lớp Hai Câu'); enroll(cls, ['hs-a1']);
  const ex = await mkExam(A, 'Đề 2 tự luận', [eq('h2-e01', 'Câu một.'), eq('h2-e02', 'Câu hai.')], { essay: 10 });
  const ct = await mkContest(A, ex, [cls]);
  const attId = await submitContest(S['hs-a1'], ct, 'text');
  await A('gradeEssay', { id: attId, points: { 'h2-e01': 4 } });
  let list = await pg(A, cls);
  assert.equal(list.items.length, 1); assert.equal(list.items[0].pending, 1); assert.equal(list.items[0].first_qid, 'h2-e02');
  await assertInvariant(A, cls, 'chấm 1/2 câu');
  await A('gradeEssay', { id: attId, points: { 'h2-e01': 4, 'h2-e02': 5 } });
  await assertInvariant(A, cls, 'chấm đủ 2 câu');
  const res = await A('result', { id: attId });
  assert.equal(res.score, 9);
  const mine = await S['hs-a1']('result', { id: attId });
  assert.equal(mine.score, 9); // reveal 'after': học sinh thấy điểm khi đã chấm xong
});

test('bài chỉ nộp ảnh thì chờ chấm; bài bỏ trống câu tự luận thì không chờ', async () => {
  const cls = await mkClass(A, 'Lớp Ảnh Trống'); enroll(cls, ['hs-a1', 'hs-a2']);
  const ex = await mkExam(A, 'Đề MC + tự luận', [mc('at-c01', 1), eq('at-e01', 'Giải thích.')], { mc: 5, essay: 5 });
  const ct = await mkContest(A, ex, [cls]);
  await submitContest(S['hs-a1'], ct, 'photo');
  const blankId = await submitContest(S['hs-a2'], ct, 'blank');
  await assertInvariant(A, cls, 'ảnh/trống');
  const list = await pg(A, cls);
  assert.equal(list.items.length, 1); assert.equal(list.items[0].student.username, 'hs-a1');
  const blank = await A('result', { id: blankId });
  assert.equal(blank.score, 5); // MC đúng 5 điểm + tự luận trống 0, không chờ chấm
});

/* --- Chấm hàng loạt (phần 3, 30/12 — yêu cầu 19): chỉ lượt tính điểm hiện
 *  trong Chờ chấm; các lượt còn lại ẩn, không xóa. Chưa chấm câu nào, hòa
 *  điểm tự động → lượt nộp sau là lượt tính điểm. Chấm lượt không tính điểm
 *  thì lượt tính điểm đổi sang lượt đó (đã chấm) → Chờ chấm hết. --- */
test('làm nhiều lượt: chỉ lượt tính điểm hiện trong Chờ chấm', async () => {
  const cls = await mkClass(A, 'Lớp Nhiều Lượt'); enroll(cls, ['hs-a1']);
  const ex = await mkExam(A, 'Đề làm lại', [eq('ml-e01', 'Viết lại.')], { essay: 10 });
  const ct = await mkContest(A, ex, [cls], { max: 2 });
  const r1 = await submitContest(S['hs-a1'], ct, 'text');
  const r2 = await submitContest(S['hs-a1'], ct, 'text');
  assert.notEqual(r1, r2);
  await assertInvariant(A, cls, '1 lượt tính điểm chờ');
  const list = await pg(A, cls);
  assert.equal(list.items.length, 1, 'chỉ lượt tính điểm hiện trong Chờ chấm');
  assert.equal(list.items[0].id, r2, 'hòa điểm tự động → lượt nộp sau là lượt tính điểm');
  assert.equal(list.items[0].round, 2, 'ghi rõ Lượt 2');
  await A('gradeEssay', { id: r1, points: { 'ml-e01': 7 } });
  await assertInvariant(A, cls, 'chấm lượt 1');
  assert.equal((await pg(A, cls)).items.length, 0, 'lượt 1 thành lượt tính điểm và đã chấm xong');
  const res2 = await A('result', { id: r2 });
  assert.equal(res2.id, r2, 'lượt ẩn vẫn xem được ở kết quả, không bị xóa');
});

test('em rời lớp: thẻ không đếm, mục rời lớp có bài, vẫn chấm được, không mất bài', async () => {
  const cls = await mkClass(A, 'Lớp Rời'); enroll(cls, ['hs-a3']);
  const ex = await mkExam(A, 'Đề rời lớp', [eq('rl-e01', 'Viết.')], { essay: 10 });
  const ct = await mkContest(A, ex, [cls]);
  const attId = await submitContest(S['hs-a3'], ct, 'text');
  await assertInvariant(A, cls, 'trước khi rời');
  await A('removeMember', { class_id: cls, user_id: uidOf['hs-a3'] });
  await assertInvariant(A, cls, 'sau khi rời');
  const list = await pg(A, cls);
  assert.equal(list.items.length, 0); assert.equal(list.leftTotal, 1);
  assert.equal(list.left[0].id, attId); assert.equal(list.left[0].student.username, 'hs-a3');
  assert.deepEqual(list.left[0].current_classes, ['10A1']); // vẫn còn ở lớp 10A1 (lớp khác)
  assert.equal((await ovCount(A, cls)).pendingLeft, 1);
  await A('gradeEssay', { id: attId, points: { 'rl-e01': 8 } }); // vẫn chấm được
  const after = await pg(A, cls);
  assert.equal(after.leftTotal, 0);
  assert.equal((await A('result', { id: attId })).score, 8);
});

test('kỳ thi đã đóng vẫn đếm; lớp lưu trữ vẫn đếm; thẻ = danh sách', async () => {
  const cls = await mkClass(A, 'Lớp Đóng Lưu'); enroll(cls, ['hs-a1']);
  const ex = await mkExam(A, 'Đề đóng', [eq('dl-e01', 'Viết.')], { essay: 10 });
  const ct = await mkContest(A, ex, [cls]);
  await submitContest(S['hs-a1'], ct, 'text');
  await A('closeContest', { id: ct });
  await assertInvariant(A, cls, 'kỳ thi đã đóng');
  await A('archiveClass', { id: cls });
  await assertInvariant(A, cls, 'lớp lưu trữ');
  assert.equal((await pg(A, cls)).items.length, 1);
});

test('đề đã xóa, đề không tự luận, bài làm thử của giáo viên: đều không đếm', async () => {
  const cls = await mkClass(A, 'Lớp Không Đếm'); enroll(cls, ['hs-a1']);
  const noEssay = await mkExam(A, 'Đề trắc nghiệm', [mc('ne-c01', 1), sq('ne-s01', '2 + 3 = ?', '5')], { mc: 5, short: 5 });
  const ctNo = await mkContest(A, noEssay, [cls]);
  await submitContest(S['hs-a1'], ctNo, 'text');
  const trash = await mkExam(A, 'Đề sẽ xóa', [eq('tx-e01', 'Viết.')], { essay: 10 });
  const ctTx = await mkContest(A, trash, [cls]);
  await submitContest(S['hs-a1'], ctTx, 'text');
  await A('trashItem', { kind: 'exam', id: trash });
  const trial = await mkExam(A, 'Đề làm thử', [eq('tr-e01', 'Viết thử.')], { essay: 10 });
  const { id: trialId } = await A('startPractice', { id: trial });
  const tset = db.prepare('SELECT content FROM sets WHERE id=(SELECT set_id FROM attempts WHERE id=?)').get(trialId);
  const tq = JSON.parse(tset.content).find(q => q.type === 'essay');
  await A('saveAttempt', { id: trialId, changes: [{ id: tq.id, v: 'Bài làm thử của giáo viên.', t: Date.now() }] });
  await A('submitAttempt', { id: trialId });
  await assertInvariant(A, cls, 'không đếm');
  assert.equal((await pg(A, cls)).items.length, 0);
});

/* --- Sửa lỗi 5 đợt 1 (28/12): bài của b1 (chỉ ở lớp B) và a1 (chỉ ở lớp
 * A) KHÔNG vào mục rời lớp — cả hai em đều còn ở một lớp được giao bài.
 * Trước đây mỗi lớp tính "rời lớp" theo lớp mình nên b1 bị xếp vào mục rời
 * lớp của lớp A (và ngược lại), dù em vẫn đang học lớp kia. --- */
test('giao nhiều lớp: em hai lớp đếm 1 trong tổng; em chỉ ở lớp kia không vào mục rời lớp', async () => {
  const clsA = await mkClass(A, 'Lớp Đa A'); enroll(clsA, ['hs-a2', 'hs-a1']);
  const clsB = await mkClass(A, 'Lớp Đa B'); enroll(clsB, ['hs-a2', 'hs-b1']);
  const ex = await mkExam(A, 'Đề đa lớp', [eq('da-e01', 'Viết.')], { essay: 10 });
  const ct = await mkContest(A, ex, [clsA, clsB]);
  await submitContest(S['hs-a2'], ct, 'text'); // học cả hai lớp
  await submitContest(S['hs-a1'], ct, 'text'); // chỉ lớp A
  await submitContest(S['hs-b1'], ct, 'text'); // chỉ lớp B
  await assertInvariant(A, clsA, 'đa lớp A');
  await assertInvariant(A, clsB, 'đa lớp B');
  assert.equal((await pg(A, clsA)).items.length, 2); // a2 + a1
  assert.equal((await pg(A, clsB)).items.length, 2); // a2 + b1
  const total = await pg(A);
  const mine = total.items.filter(i => i.contest_id === ct);
  assert.equal(mine.length, 3); // a2 chỉ 1 lần trong tổng
  assert.equal(total.leftTotal, 0); // không em nào rời hết các lớp được giao
  assert.equal(total.left.filter(i => i.contest_id === ct).length, 0);
  assert.equal((await pg(A, clsA)).leftTotal, 0); // b1 còn ở lớp B nên không rời lớp
  assert.equal((await pg(A, clsB)).leftTotal, 0); // a1 còn ở lớp A nên không rời lớp
  assert.equal((await ovCount(A, clsA)).pendingLeft, 0);
  assert.equal((await ovCount(A, clsB)).pendingLeft, 0);
});

test('giáo viên khác không thấy bài chờ chấm của lớp mình không dạy', async () => {
  const cls = await mkClass(A, 'Lớp Riêng A'); enroll(cls, ['hs-a1']);
  const ex = await mkExam(A, 'Đề riêng', [eq('rk-e01', 'Viết.')], { essay: 10 });
  const ct = await mkContest(A, ex, [cls]);
  await submitContest(S['hs-a1'], ct, 'text');
  const seen = await pg(Btea, cls);
  assert.equal(seen.total, 0); assert.deepEqual(seen.items, []);
  assert.equal((await Btea('classes')).some(c => c.id === cls), false);
  await Btea.no('classOverview', { id: cls });
  assert.equal((await pg(Btea)).items.filter(i => i.contest_id === ct).length, 0);
});

test('bài tự luận riêng: 2 câu chấm 1 còn chờ; câu trống phải cho 0 mới xong', async () => {
  const cls = await mkClass(A, 'Lớp Tự Luận'); enroll(cls, ['hs-a1', 'hs-a2']);
  const es = await mkEssay(A, cls, 'Bài tự luận 2 câu', [{ id: 'tl-q01', text: 'Câu một.', max: 5, guide: '' }, { id: 'tl-q02', text: 'Câu hai.', max: 5, guide: '' }]);
  await submitEssayWork(S['hs-a1'], es, { 'tl-q01': { text: 'Trả lời một.', images: [] }, 'tl-q02': { text: 'Trả lời hai.', images: [] } });
  await submitEssayWork(S['hs-a2'], es, { 'tl-q01': { text: 'Trả lời một.', images: [] }, 'tl-q02': { text: '', images: [] } });
  let list = await pg(A, cls);
  assert.equal(list.items.length, 2);
  const a1 = list.items.find(i => i.student.username === 'hs-a1');
  assert.equal(a1.kind, 'essay'); assert.equal(a1.pending, 2); assert.equal(a1.first_qid, 'tl-q01');
  await A('gradeEssaySub', { id: a1.id, scores: { 'tl-q01': 4 }, comments: {} });
  list = await pg(A, cls);
  assert.equal(list.items.find(i => i.student.username === 'hs-a1').pending, 1);
  await assertInvariant(A, cls, 'tự luận chấm 1/2');
  await A('gradeEssaySub', { id: a1.id, scores: { 'tl-q01': 4, 'tl-q02': 5 }, comments: {} });
  const a2 = (await pg(A, cls)).items.find(i => i.student.username === 'hs-a2');
  await A('gradeEssaySub', { id: a2.id, scores: { 'tl-q01': 3 }, comments: {} });
  assert.equal((await pg(A, cls)).items.find(i => i.student.username === 'hs-a2').pending, 1); // câu trống vẫn chờ
  await A('gradeEssaySub', { id: a2.id, scores: { 'tl-q01': 3, 'tl-q02': 0 }, comments: {} });
  await assertInvariant(A, cls, 'tự luận chấm xong');
});

test('nộp lại: bản mới nhất chưa chấm được đếm (round 1); chấm xong bản đó thì hết chờ', async () => {
  const cls = await mkClass(A, 'Lớp Nộp Lại'); enroll(cls, ['hs-a1']);
  const es = await mkEssay(A, cls, 'Bài nộp lại', [{ id: 'nl-q01', text: 'Viết một bài.', max: 10, guide: '' }]);
  const rb = (await A('saveRubric', { title: 'Bảng chấm nộp lại', criteria: [{ title: 'Nội dung', levels: [{ label: 'Đạt', pts: 10 }, { label: 'Chưa đạt', pts: 0 }] }] })).id;
  await A('linkRubric', { kind: 'essay', target_id: es, question_id: 'nl-q01', rubric_id: rb });
  await submitEssayWork(S['hs-a1'], es, { 'nl-q01': { text: 'Bản đầu.', images: [] } });
  const sub = (await pg(A, cls)).items[0];
  await A('gradeEssaySub', { id: sub.id, scores: { 'nl-q01': 8 }, comments: {} });
  await assertInvariant(A, cls, 'chấm xong bản đầu');
  await A('setResub', { essay_id: es, allowed: true });
  await S['hs-a1']('saveResub', { essay_id: es, answers: { 'nl-q01': { text: 'Bản nộp lại, làm tốt hơn.', images: [] } } });
  let list = await pg(A, cls);
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].round, 1); assert.equal(list.items[0].pending, 1);
  const crit = JSON.parse(db.prepare('SELECT criteria FROM rubrics WHERE id=?').get(rb).criteria);
  const top = crit[0].levels.find(l => l.pts === 1000);
  await A('saveRubricEssayScore', { sub_id: sub.id, qid: 'nl-q01', round: 1, levels: { [crit[0].id]: top.id } });
  await assertInvariant(A, cls, 'chấm xong bản nộp lại');
});

test('hồi quy: bài cũ chỉ có chữ vẫn mở, chấm được, điểm không đổi', async () => {
  const cls = await mkClass(A, 'Lớp Hồi Quy'); enroll(cls, ['hs-a1']);
  const ex = await mkExam(A, 'Đề chữ', [mc('hq-c01', 1), sq('hq-s01', '2 + 3 = ?', '5'), eq('hq-e01', 'Giải thích.')], { mc: 3, short: 2, essay: 5 });
  const ct = await mkContest(A, ex, [cls]);
  const attId = await submitContest(S['hs-a1'], ct, 'text');
  await assertInvariant(A, cls, 'hồi quy trước khi chấm');
  const before = await A('result', { id: attId });
  assert.equal(before.score, null); // còn tự luận chưa chấm
  await A('gradeEssay', { id: attId, points: { 'hq-e01': 4 } });
  const after = await A('result', { id: attId });
  assert.equal(after.score, 9); // MC 3 + ngắn 2 + tự luận 4
  await assertInvariant(A, cls, 'hồi quy sau khi chấm');
});

/* ---------- Phần A (28/12): cờ gợi ý, nhóm theo bài, thống kê đợt chấm ---------- */
test('phần A: cờ ảnh/công thức/mã/gợi ý/nộp muộn/cần xem từ dữ liệu thật', async () => {
  const cls = await mkClass(A, 'Lớp Cờ A'); enroll(cls, ['hs-a1', 'hs-a2']);
  // Công thức + có hướng dẫn chấm → formula + sugg.
  const exF = await mkExam(A, 'Đề công thức', [eq('co-e01', 'Tính giá trị.')], { essay: 10 });
  const ctF = await mkContest(A, exF, [cls]);
  await submitContest(S['hs-a1'], ctF, 'formula');
  // Mã Python thụt lề, không hướng dẫn → code, không sugg.
  const exC = await mkExam(A, 'Đề mã', [{ id: 'ma-e01', type: 'essay', text: 'Viết hàm.', guide: '' }], { essay: 10 });
  const ctC = await mkContest(A, exC, [cls]);
  await submitContest(S['hs-a1'], ctC, 'code');
  // Chỉ ảnh → img + cần xem (không có chữ).
  const exP = await mkExam(A, 'Đề ảnh', [eq('an-e01', 'Chụp bài làm.')], { essay: 10 });
  const ctP = await mkContest(A, exP, [cls]);
  const attP = await submitContest(S['hs-a2'], ctP, 'photo');
  // Nộp muộn: nộp xong mới lùi hạn về trước lúc nộp.
  db.prepare('UPDATE contests SET close_at=? WHERE id=?').run(Date.now() - 36e5, ctP);
  const list = await pg(A, cls);
  const byCt = id => list.items.find(i => i.contest_id === id);
  assert.deepEqual(byCt(ctF).flags, { img: false, formula: true, code: false, late: false, sugg: true, review: false });
  assert.deepEqual(byCt(ctC).flags, { img: false, formula: false, code: true, late: false, sugg: false, review: false });
  assert.equal(byCt(ctP).flags.img, true);
  assert.equal(byCt(ctP).flags.late, true); // nộp sau hạn
  assert.equal(byCt(ctP).flags.review, true); // muộn + chỉ có ảnh
  assert.equal(byCt(ctP).id, attP);
  // Bài tự luận riêng: 6 ảnh thật (file đã tải lên, không chữ) → img + cần xem; tên bài rất dài vẫn đủ.
  const longTitle = 'Bài tự luận dài ' + 'x'.repeat(180);
  const es = await mkEssay(A, cls, longTitle, [{ id: 'sa-q01', text: 'Chụp 6 ảnh.', max: 10, guide: '' }]);
  const imgIds = ['t-img-1', 't-img-2', 't-img-3', 't-img-4', 't-img-5', 't-img-6'];
  for (const fid of imgIds) db.prepare('INSERT INTO files(id,owner,kind,name,mime,size,folder_id,deleted,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)').run(fid, uidOf['hs-a1'], 'img', 'anh.png', 'image/png', 100, null, 0, Date.now(), Date.now());
  await submitEssayWork(S['hs-a1'], es, { 'sa-q01': { text: '', images: imgIds } });
  const list2 = await pg(A, cls);
  const six = list2.items.find(i => i.kind === 'essay' && i.essay_id === es);
  assert.equal(six.title.length, longTitle.length);
  assert.equal(six.flags.img, true); assert.equal(six.flags.review, true);
  assert.equal(six.flags.sugg, false);
  await assertInvariant(A, cls, 'cờ phần A');
});

test('phần A: nhóm theo bài (tổng/đã chấm/chờ) + đã chấm hôm nay + tốc độ đo thật', async () => {
  // Giáo viên mới (gv.c): nhật ký chấm trống nên số "đã chấm hôm nay" và
  // tốc độ đo được tuyệt đối, không nhiễu từ các test trước.
  const C = client();
  const { pass: passC } = await admin('createUser', { username: 'gv.c', name: 'GV C', role: 'teacher' });
  await loginAs(C, 'gv.c', passC);
  const cls = await mkClass(C, 'Lớp Nhóm A'); enroll(cls, ['hs-a1', 'hs-a2']);
  const ex = await mkExam(C, 'Đề nhóm', [eq('nh-e01', 'Viết.')], { essay: 10 });
  const ct = await mkContest(C, ex, [cls]);
  const r1 = await submitContest(S['hs-a1'], ct, 'text');
  const r2 = await submitContest(S['hs-a2'], ct, 'text');
  let all = await pg(C);
  let g = all.groups.find(x => x.kind === 'attempt' && x.id === ct && x.classId === cls);
  assert.deepEqual([g.total, g.graded, g.pending], [2, 0, 2]);
  assert.equal(all.stats.gradedToday, 0);
  assert.equal(all.stats.paceMin, null); // chưa chấm bài nào: ẩn ước tính
  await C('gradeEssay', { id: r1, points: { 'nh-e01': 7 } });
  all = await pg(C);
  g = all.groups.find(x => x.kind === 'attempt' && x.id === ct && x.classId === cls);
  assert.deepEqual([g.total, g.graded, g.pending], [2, 1, 1]);
  assert.equal(all.stats.gradedToday, 1);
  assert.equal(all.stats.paceMin, null); // hôm nay mới 1 lần chấm: chưa đo được tốc độ
  // Tốc độ đo thật: 2 lần chấm cách nhau 10 phút vào HÔM QUA (hôm nay chỉ
  // có 1 lần nên ngày hôm qua là ngày gần nhất đủ 2 bài); mục còn chờ
  // nên không tính vào "đã chấm hôm nay".
  const ex2 = await mkExam(C, 'Đề nhóm 2', [eq('nh2-e01', 'Viết.')], { essay: 10 });
  const ct2 = await mkContest(C, ex2, [cls]);
  const r3 = await submitContest(S['hs-a1'], ct2, 'text');
  const gvC = db.prepare("SELECT id FROM users WHERE username='gv.c'").get().id;
  const ymd = new Date(Date.now() + 7 * 36e5 - 864e5).toISOString().slice(0, 10);
  const t0 = Date.parse(ymd + 'T10:00:00+07:00');
  db.prepare('INSERT INTO audit(user_id,action,target,at) VALUES(?,?,?,?)').run(gvC, 'chấm tự luận', r2, t0);
  db.prepare('INSERT INTO audit(user_id,action,target,at) VALUES(?,?,?,?)').run(gvC, 'chấm tự luận', r3, t0 + 10 * 6e4);
  all = await pg(C);
  assert.equal(all.stats.gradedToday, 1); // r2, r3 còn chờ nên không tính
  assert.equal(all.stats.paceMin, 10);
  await assertInvariant(C, cls, 'nhóm phần A');
});

test('phần A: 45 bài chờ — thẻ 45, nhóm 45, tổng 45', async () => {
  const cls = await mkClass(A, 'Lớp 45 Bài');
  const names25 = Array.from({ length: 25 }, (_, i) => `hs-n${String(i + 1).padStart(2, '0')}`);
  enroll(cls, names25);
  const rows20 = Array.from({ length: 20 }, (_, i) => [`hs-m${String(i + 1).padStart(2, '0')}`, `Học Sinh M ${SO[i]}`]);
  const mk = async (t, rows, classId) => { const r = await t('bulkStudents', { class_id: classId, rows, confirm: true }); for (const row of r.rows) { const c = client(); await loginAs(c, row.username, row.pass); S[row.username] = c; } return r.rows; };
  await mk(A, rows20, cls);
  const ex = await mkExam(A, 'Đề 45', [eq('b45-e01', 'Viết một đoạn văn.')], { essay: 10 });
  const ct = await mkContest(A, ex, [cls]);
  for (const u of [...names25, ...rows20.map(r => r[0])]) await submitContest(S[u], ct, 'text');
  await assertInvariant(A, cls, '45 bài chờ');
  const list = await pg(A, cls);
  assert.equal(list.items.length, 45);
  const g = (await pg(A)).groups.find(x => x.kind === 'attempt' && x.id === ct && x.classId === cls);
  assert.deepEqual([g.total, g.graded, g.pending], [45, 0, 45]);
});

test('phần A: chấm bài sau không đổi điểm bài đã chấm trước', async () => {
  const cls = await mkClass(A, 'Lớp Điểm Cũ'); enroll(cls, ['hs-a1', 'hs-a2']);
  const ex = await mkExam(A, 'Đề điểm cũ', [eq('dc-e01', 'Viết.')], { essay: 10 });
  const ct = await mkContest(A, ex, [cls]);
  const r1 = await submitContest(S['hs-a1'], ct, 'text');
  const r2 = await submitContest(S['hs-a2'], ct, 'text');
  await A('gradeEssay', { id: r1, points: { 'dc-e01': 8 } });
  assert.equal((await A('result', { id: r1 })).score, 8);
  await A('gradeEssay', { id: r2, points: { 'dc-e01': 5 } });
  assert.equal((await A('result', { id: r1 })).score, 8); // bài cũ không đổi
  assert.equal((await A('result', { id: r2 })).score, 5);
  await assertInvariant(A, cls, 'điểm cũ');
});
