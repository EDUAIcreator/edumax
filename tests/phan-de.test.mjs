// Chia đề thành 4 phần theo LOẠI CÂU + đảo trong từng phần (Chloe 21:51/21:54).
// Phần 1: tạo đề (thứ tự lưu chuẩn I→II→III→IV) + cấu hình đảo theo phần.
// Phần 2: làm bài (trang trước khi làm, phòng thi, kết quả theo phần).
// Chạy một mình: node --test tests/phan-de.test.mjs (không chạy song song).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4600 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-phande-')); let srv, db;
const waitUp = (s, label) => Promise.race([new Promise(r => s.stdout.on('data', d => /đang chạy/.test(d) && r())), new Promise((_, rej) => { s.on('exit', (c) => rej(new Error(label + ' thoát trước khi sẵn sàng, mã ' + c))); setTimeout(() => rej(new Error(label + ' không sẵn sàng sau 15 giây')), 15000); })]);
const client = (base = B) => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${base}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(base + p, { headers: { cookie: c } }); return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), s1 = client(), s2 = client();
let cls, exFull, exMc, exNoEssay, exBranch, exShuf, shufIds;
// saveExam cấp id mới dạng UUID cho id ngắn (m1, t1…) nên test lấy id thật qua action exam.
const qText = q => q.text;
const spawnSrv = () => spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
before(async () => { srv = spawnSrv(); await waitUp(srv, 'máy chủ test'); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const mc = (i, branch) => ({ id: 'm' + i, type: 'mc', text: 'Câu trắc nghiệm ' + i, options: ['PA ' + i + 'a', 'PB ' + i + 'b', 'PC ' + i + 'c', 'PD ' + i + 'd'], answer: i % 4, ...(branch ? { branch } : {}) });
const tf = (i, branch) => ({ id: 't' + i, type: 'tf', text: 'Câu đúng sai ' + i, options: ['ý 1 câu ' + i, 'ý 2 câu ' + i, 'ý 3 câu ' + i, 'ý 4 câu ' + i], answer: [true, false, true, false], ...(branch ? { branch } : {}) });
const short = i => ({ id: 's' + i, type: 'short', text: 'Câu trả lời ngắn ' + i, answer: 'kq' + i });
const essay = i => ({ id: 'e' + i, type: 'essay', text: 'Câu tự luận ' + i, guide: 'Hướng dẫn ' + i, pts: 1 });
// Đề đủ 4 loại, cố tình xếp TRỘN thứ tự để chứng minh đề cũ tự xếp lại theo phần.
// Số câu chọn để điểm mỗi câu chia hết (tránh làm tròn xu trong max từng câu).
const QFULL = [essay(1), tf(1), mc(1), short(1), mc(2), tf(2), short(2), mc(3), essay(2), mc(4)];
const GFULL = { mc: 4, tf: 2, short: 2, essay: 2 };
const QMC = [1, 2, 3, 4, 5].map(i => mc(i));
const QNOESSAY = [short(1), mc(1), tf(1), mc(2), short(2), tf(2), mc(3)];
const QBRANCH = [...Array(8).keys()].map(i => mc(i + 1)).concat([1, 2].map(i => tf(i, 'ICT')), [3, 4].map(i => tf(i, 'CS')));
const GBRANCH = { mc: 6, tf_ICT: 4, tf_CS: 4 };
const QSHUF = [...Array(8).keys()].map(i => mc(i + 1)).concat([1, 2, 3, 4].map(i => tf(i)));
const GSHUF = { mc: 6, tf: 4 };
const mkContest = async (c, examId, cfg, extra = {}) => (await c('createContest', { title: 'KT phan-de', class_ids: [cls], sets: [{ exam_id: examId }], max_attempts: cfg?.max_attempts ?? 5, monitor: 'none', reveal: 'after', open_at: Date.now() - 36e5, close_at: Date.now() + 4 * 36e5, config: cfg || {}, ...extra })).id;
const beginAs = async (c, conId) => { const info = await c('contestInfo', { code: (await A('monitor', { id: conId })).code }); const a = await c('startAttempt', { set_id: info.sets[0].id, agree: true }); return c('attempt', { id: a.id }); };
const beginBranch = async (c, conId, branch) => { const info = await c('contestInfo', { code: (await A('monitor', { id: conId })).code }); const a = await c('startAttempt', { set_id: info.sets[0].id, agree: true, branch }); return { id: a.id, attempt: await c('attempt', { id: a.id }) }; };
const contestParts = async (c, conId) => { const info = await c('contestInfo', { code: (await A('monitor', { id: conId })).code }); return info.sets[0]; };
const submitFull = async (c, attemptId) => {
  const a = await c('attempt', { id: attemptId });
  const t = Date.now();
  const changes = a.questions.map(q => {
    let v;
    if (q.type === 'mc') v = +String(q.text).replace(/\D+/g, '') % 4;
    else if (q.type === 'tf') v = [true, false, true, false];
    else if (q.type === 'short') v = 'kq' + String(q.text).replace(/\D+/g, '');
    else return null;
    return { id: q.id, v, t };
  }).filter(Boolean);
  await c('saveAttempt', { id: attemptId, changes });
  await c('submitAttempt', { id: attemptId });
  return c('result', { id: attemptId });
};

test('chuẩn bị: 1 giáo viên, 1 lớp, 2 học sinh, 5 đề', async () => {
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' });
  await A('login', { username: 'gv.a', pass }); await A('changePassword', { old: pass, pass: P });
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id;
  const code = (await A('classDetail', { id: cls })).code;
  const reg = async (c, u) => { await c('register', { username: u, name: 'HS ' + u, pass: P, code }); await c('login', { username: u, pass: P }); return (await c('me')).id; };
  const u1 = await reg(s1, 'hs.mot'), u2 = await reg(s2, 'hs.hai');
  for (const uid of [u1, u2]) await A('approveMember', { class_id: cls, user_id: uid, ok: true });
  const sid = (await A('subjects')).find(s => s.name === 'Tin học').id;
  exFull = (await A('saveExam', { title: 'Đề đủ 4 loại (trộn thứ tự)', subject_id: sid, grade: 12, duration: 50, questions: QFULL, groups: GFULL, status: 'ready' })).id;
  exMc = (await A('saveExam', { title: 'Đề chỉ MCQ', subject_id: sid, grade: 12, duration: 30, questions: QMC, groups: { mc: 10 }, status: 'ready' })).id;
  exNoEssay = (await A('saveExam', { title: 'Đề không tự luận', subject_id: sid, grade: 12, duration: 30, questions: QNOESSAY, groups: { mc: 5, tf: 3, short: 2 }, status: 'ready' })).id;
  exBranch = (await A('saveExam', { title: 'Đề hai nhánh', subject_id: sid, grade: 12, duration: 50, questions: QBRANCH, groups: GBRANCH, status: 'ready' })).id;
  exShuf = (await A('saveExam', { title: 'Đề đảo trong phần', subject_id: sid, grade: 12, duration: 50, questions: QSHUF, groups: GSHUF, status: 'ready' })).id;
  shufIds = (await A('exam', { id: exShuf })).questions.map(q => q.id); // thứ tự chuẩn: 8 MCQ rồi 4 Đúng/Sai
});

test('lưu đề: câu được xếp theo thứ tự phần I→II→III→IV, giữ nguyên thứ tự trong phần', async () => {
  const e = await A('exam', { id: exFull });
  assert.deepEqual(e.questions.map(q => q.type), ['mc', 'mc', 'mc', 'mc', 'tf', 'tf', 'short', 'short', 'essay', 'essay'], 'phải xếp mc→tf→short→essay');
  assert.deepEqual(e.questions.filter(q => q.type === 'mc').map(qText), ['Câu trắc nghiệm 1', 'Câu trắc nghiệm 2', 'Câu trắc nghiệm 3', 'Câu trắc nghiệm 4'], 'thứ tự trong phần MCQ giữ nguyên');
  assert.deepEqual(e.questions.filter(q => q.type === 'tf').map(qText), ['Câu đúng sai 1', 'Câu đúng sai 2']);
  assert.deepEqual(e.questions.filter(q => q.type === 'essay').map(qText), ['Câu tự luận 1', 'Câu tự luận 2']);
  // Lưu lại với thứ tự trộn khác (đường cập nhật) vẫn xếp chuẩn.
  const again = await A('saveExam', { id: exFull, title: 'Đề đủ 4 loại (trộn thứ tự)', subject_id: e.subject_id, grade: 12, duration: 50, questions: [...QFULL].reverse(), groups: GFULL, status: 'ready', updated: e.updated });
  assert.equal(again.id, exFull);
  const e2 = await A('exam', { id: exFull });
  assert.deepEqual(e2.questions.map(q => q.type), ['mc', 'mc', 'mc', 'mc', 'tf', 'tf', 'short', 'short', 'essay', 'essay']);
  assert.deepEqual(e2.questions.filter(q => q.type === 'mc').map(qText), ['Câu trắc nghiệm 4', 'Câu trắc nghiệm 3', 'Câu trắc nghiệm 2', 'Câu trắc nghiệm 1'], 'thứ tự trong phần giữ đúng thứ tự đã gửi (đảo ngược)');
});

test('tổng điểm các phần phải khớp thang điểm chung, sai thì chặn lưu', async () => {
  const err = await A.no('saveExam', { title: 'Đề sai tổng', subject_id: (await A('subjects')).find(s => s.name === 'Tin học').id, grade: 12, duration: 30, questions: QNOESSAY, groups: { mc: 5, tf: 3, short: 1 }, status: 'ready' });
  assert.match(err, /Tổng điểm bài là|10/, 'lưu ready với tổng 9/10 phải bị chặn, báo tổng điểm');
  const ok = await A('configCheck', { exam_id: exNoEssay, config: {} });
  assert.equal(ok.total, 10, 'tổng điểm các phần của đề không tự luận phải là 10');
  assert.deepEqual(ok.problems, []);
});

test('cấu hình đảo: mặc định tắt hết; đề cũ không có shuffle_parts thì giữ hành vi cũ', async () => {
  const con0 = await mkContest(A, exShuf, {});
  const info0 = await s1('contestInfo', { code: (await A('monitor', { id: con0 })).code });
  assert.equal(info0.config.shuffle_parts, null, 'không gửi shuffle_parts thì cấu hình lưu null (đề cũ — hành vi đảo cũ)');
  assert.equal(info0.config.shuffle_q, false);
  assert.equal(info0.config.shuffle_o, true);
  const sp = { I: { q: true, o: true }, II: { q: true, o: false }, III: { q: true }, IV: { q: false } };
  const con1 = await mkContest(A, exShuf, { shuffle_parts: sp });
  const info1 = await s1('contestInfo', { code: (await A('monitor', { id: con1 })).code });
  assert.deepEqual(info1.config.shuffle_parts, { I: { q: true, o: true }, II: { q: true, o: false }, III: { q: true, o: false }, IV: { q: false, o: false } }, 'chuẩn hóa shuffle_parts: thiếu ô thì tắt, phần III/IV không có đáp án để đảo');
  const con2 = await mkContest(A, exShuf, { shuffle_q: true, shuffle_o: true });
  const info2 = await s1('contestInfo', { code: (await A('monitor', { id: con2 })).code });
  assert.equal(info2.config.shuffle_parts, null, 'cấu hình cũ chỉ có shuffle_q/shuffle_o thì vẫn null');
});

test('đảo trong phần: hai học sinh thấy thứ tự khác nhau trong phần, câu không nhảy phần; chấm vẫn đúng', async () => {
  const sp = { I: { q: true, o: true }, II: { q: true, o: true }, III: { q: false, o: false }, IV: { q: false, o: false } };
  const con = await mkContest(A, exShuf, { shuffle_parts: sp }, { shuffle: true });
  const a1 = await beginAs(s1, con), a2 = await beginAs(s2, con);
  for (const [label, a] of [['hs1', a1], ['hs2', a2]]) {
    assert.deepEqual(a.questions.slice(0, 8).map(q => q.type), Array(8).fill('mc'), label + ': 8 câu đầu phải toàn MCQ (Phần I)');
    assert.deepEqual(a.questions.slice(8).map(q => q.type), Array(4).fill('tf'), label + ': 4 câu sau phải toàn Đúng/Sai (Phần II)');
    assert.deepEqual(a.questions.map(q => q.id).sort(), [...shufIds].sort(), label + ': đủ câu, không mất câu');
  }
  assert.notDeepEqual(a1.questions.map(q => q.id), a2.questions.map(q => q.id), 'hai học sinh phải thấy thứ tự câu khác nhau');
  assert.ok(a1.questions.map(q => q.id).join() !== shufIds.join() || a2.questions.map(q => q.id).join() !== shufIds.join(), 'ít nhất một lượt phải khác thứ tự gốc');
  const permuted = a => a.questions.some(q => q.options.map(o => o.i).join() !== q.options.map((_, i) => i).join());
  assert.ok(permuted(a1) || permuted(a2), 'ít nhất một lượt phải có đáp án bị đảo');
  for (const a of [a1, a2]) for (const q of a.questions) assert.deepEqual(q.options.map(o => o.i).sort((x, y) => x - y), [0, 1, 2, 3], 'đảo đáp án chỉ đổi thứ tự, không mất/không thêm phương án');
  const r1 = await submitFull(s1, a1.id), r2 = await submitFull(s2, a2.id);
  assert.equal(r1.score, 10, 'đảo đáp án không làm lệch đáp án đúng: hs1 phải được 10');
  assert.equal(r2.score, 10, 'hs2 phải được 10');
});

test('tắt đảo ở một phần thì phần đó giữ nguyên thứ tự (câu hỏi và đáp án)', async () => {
  const sp = { I: { q: false, o: false }, II: { q: true, o: true }, III: { q: false, o: false }, IV: { q: false, o: false } };
  const con = await mkContest(A, exShuf, { shuffle_parts: sp }, { shuffle: true });
  const a1 = await beginAs(s1, con), a2 = await beginAs(s2, con);
  for (const a of [a1, a2]) {
    assert.deepEqual(a.questions.slice(0, 8).map(q => q.id), shufIds.slice(0, 8), 'Phần I tắt đảo: thứ tự câu hỏi giữ nguyên');
    for (const q of a.questions.slice(0, 8)) assert.deepEqual(q.options.map(o => o.i), [0, 1, 2, 3], 'Phần I tắt đảo: phương án giữ nguyên');
  }
  assert.ok(a1.questions.slice(8).map(q => q.id).join() !== shufIds.slice(8).join() || a2.questions.slice(8).map(q => q.id).join() !== shufIds.slice(8).join(), 'Phần II bật đảo: ít nhất một lượt phải đổi thứ tự câu Đúng/Sai');
});

test('đề cũ: shuffle_q bật thì đảo câu + phương án MCQ, ý Đúng/Sai KHÔNG đảo; tắt hết thì không đảo gì', async () => {
  const conOn = await mkContest(A, exShuf, { shuffle_q: true, shuffle_o: true }, { shuffle: true });
  const b1 = await beginAs(s1, conOn), b2 = await beginAs(s2, conOn);
  assert.ok(b1.questions.map(q => q.id).join() !== shufIds.join() || b2.questions.map(q => q.id).join() !== shufIds.join(), 'đề cũ shuffle_q bật: câu hỏi phải đảo');
  for (const a of [b1, b2]) for (const q of a.questions.filter(q => q.type === 'tf')) assert.deepEqual(q.options.map(o => o.i), [0, 1, 2, 3], 'đề cũ: các ý Đúng/Sai không đảo');
  const conOff = await mkContest(A, exShuf, {});
  const c1 = await beginAs(s1, conOff), c2 = await beginAs(s2, conOff);
  for (const a of [c1, c2]) {
    assert.deepEqual(a.questions.map(q => q.id), shufIds, 'đề cũ không đảo: thứ tự câu giữ nguyên');
    for (const q of a.questions) assert.deepEqual(q.options.map(o => o.i), [0, 1, 2, 3], 'đề cũ không đảo: đáp án giữ nguyên');
  }
});

/* ---------- Phần 2: làm bài ---------- */

test('trang trước khi làm: contestInfo liệt kê 4 phần kèm số câu + điểm phần', async () => {
  const full = await contestParts(s1, await mkContest(A, exFull, {}));
  assert.deepEqual(full.parts.map(p => [p.part, p.n, p.pts]), [['I', 4, 4], ['II', 2, 2], ['III', 2, 2], ['IV', 2, 2]]);
  assert.equal(full.parts[0].label, 'Phần I. Trắc nghiệm khách quan nhiều lựa chọn');
  assert.equal(full.parts[1].label, 'Phần II. Trắc nghiệm đúng/sai');
  assert.equal(full.parts[2].label, 'Phần III. Trắc nghiệm trả lời ngắn');
  assert.equal(full.parts[3].label, 'Phần IV. Phần tự luận');
  assert.equal(full.branchParts, null);
  const mcOnly = await contestParts(s1, await mkContest(A, exMc, {}));
  assert.deepEqual(mcOnly.parts.map(p => [p.part, p.n, p.pts]), [['I', 5, 10]], 'đề chỉ MCQ thì chỉ có Phần I');
  const noEssay = await contestParts(s1, await mkContest(A, exNoEssay, {}));
  assert.deepEqual(noEssay.parts.map(p => [p.part, p.n, p.pts]), [['I', 3, 5], ['II', 2, 3], ['III', 2, 2]], 'đề không tự luận thì không hiện Phần IV');
  const br = await contestParts(s1, await mkContest(A, exBranch, {}));
  assert.deepEqual(br.parts.map(p => [p.part, p.n, p.pts]), [['I', 8, 6], ['II', 2, 4]], 'chưa chọn nhánh: số câu = chung + max(ICT, CS)');
  assert.deepEqual(br.branchParts.ICT.map(p => [p.part, p.n, p.pts]), [['I', 8, 6], ['II', 2, 4]]);
  assert.deepEqual(br.branchParts.CS.map(p => [p.part, p.n, p.pts]), [['I', 8, 6], ['II', 2, 4]]);
});

test('trang luyện tập: practiceInfo liệt kê 4 phần', async () => {
  const e = await A('practiceInfo', { id: exFull });
  assert.deepEqual(e.parts.map(p => [p.part, p.n, p.pts]), [['I', 4, 4], ['II', 2, 2], ['III', 2, 2], ['IV', 2, 2]]);
  const br = await A('practiceInfo', { id: exBranch });
  assert.deepEqual(br.parts.map(p => [p.part, p.n, p.pts]), [['I', 8, 6], ['II', 2, 4]]);
  assert.deepEqual(br.branchParts.ICT.map(p => [p.part, p.n, p.pts]), [['I', 8, 6], ['II', 2, 4]]);
});

test('phòng thi: attempt trả parts + câu chạy liên tục qua các phần theo thứ tự loại', async () => {
  const con = await mkContest(A, exFull, {});
  const a = await beginAs(s1, con);
  assert.deepEqual(a.parts.map(p => [p.part, p.n, p.pts]), [['I', 4, 4], ['II', 2, 2], ['III', 2, 2], ['IV', 2, 2]]);
  assert.deepEqual(a.questions.map(q => q.type), ['mc', 'mc', 'mc', 'mc', 'tf', 'tf', 'short', 'short', 'essay', 'essay'], 'số câu chạy liên tục, không đánh lại từ 1 ở mỗi phần');
  const br = await beginBranch(s2, await mkContest(A, exBranch, {}), 'ICT');
  assert.deepEqual(br.attempt.parts.map(p => [p.part, p.n, p.pts]), [['I', 8, 6], ['II', 2, 4]], 'nhánh ICT: chỉ câu chung + ICT');
  assert.deepEqual(br.attempt.questions.map(q => q.type), [...Array(8).fill('mc'), ...Array(2).fill('tf')]);
});

test('nộp bài rồi xem kết quả theo phần (đủ 4 loại + nhánh Tin)', async () => {
  const con = await mkContest(A, exFull, {});
  const a = await beginAs(s1, con);
  const r = await submitFull(s1, a.id);
  assert.deepEqual(r.parts.map(p => p.key), ['I', 'II', 'III', 'IV'], 'kết quả chia theo 4 phần loại câu');
  assert.deepEqual(r.parts.map(p => [p.total, p.max]), [[4, 4], [2, 2], [2, 2], [2, 2]]);
  assert.deepEqual(r.parts.slice(0, 3).map(p => [p.pts, p.correct]), [[4, 4], [2, 2], [2, 2]], 'làm đúng hết phần tự động thì đủ điểm');
  assert.equal(r.parts[0].label, 'Phần I. Trắc nghiệm khách quan nhiều lựa chọn');
  const br = await beginBranch(s2, await mkContest(A, exBranch, {}), 'CS');
  const r2 = await submitFull(s2, br.id);
  assert.deepEqual(r2.parts.map(p => [p.key, p.total, p.max, p.pts, p.correct]), [['I', 8, 6, 6, 8], ['II', 2, 4, 4, 2]], 'nhánh CS: kết quả chỉ có Phần I + Phần II (không còn IIb)');
  const ne = await beginAs(s1, await mkContest(A, exNoEssay, {}));
  const r3 = await submitFull(s1, ne.id);
  assert.deepEqual(r3.parts.map(p => p.key), ['I', 'II', 'III'], 'đề không tự luận: kết quả không có Phần IV');
  assert.equal(r3.score, 10);
});
