// Đảo câu nâng cao trong từng phần (Tính năng 3, 28/12) — NÂNG CẤP của đảo
// theo phần (21:54): khóa vị trí từng câu, nhóm đoạn chung đi liền nhau,
// phương án khóa giữ nguyên vị trí, câu nhắc tới chữ A/B/C/D thì không đảo
// phương án (báo giáo viên), lời giải nhắc tới chữ thì cảnh báo, đổi thứ tự
// các phần (mặc định tắt), tự luận mặc định không đảo.
// Chạy một mình: node --test tests/dao-cau.test.mjs (không chạy song song).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4700 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-daocau-')); let srv, db;
const waitUp = (s, label) => Promise.race([new Promise(r => s.stdout.on('data', d => /đang chạy/.test(d) && r())), new Promise((_, rej) => { s.on('exit', (c) => rej(new Error(label + ' thoát trước khi sẵn sàng, mã ' + c))); setTimeout(() => rej(new Error(label + ' không sẵn sàng sau 15 giây')), 15000); })]);
const client = (base = B) => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${base}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(base + p, { headers: { cookie: c } }); return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), s1 = client(), s2 = client();
let cls, exDao, exPo, daoIds, IDS = {};
// saveExam cấp id mới dạng UUID cho id ngắn (m1, t1…) — tra id thật theo nội dung câu.
const idOf = t => IDS[t];
const spawnSrv = () => spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
before(async () => { srv = spawnSrv(); await waitUp(srv, 'máy chủ test'); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
// Đề đảo: 8 trắc nghiệm + 4 Đúng/Sai + 2 trả lời ngắn + 2 tự luận.
// m1,m2 cùng nhóm đoạn "1"; m3 khóa vị trí; m4 có phương án khóa "Tất cả các
// đáp án trên" ở cuối; m5 có phương án nhắc tới chữ B; m6 có lời giải nhắc "chọn B".
const mc = (i, extra = {}) => ({ id: 'm' + i, type: 'mc', text: 'Câu trắc nghiệm ' + i, options: ['PA ' + i + 'a', 'PB ' + i + 'b', 'PC ' + i + 'c', 'PD ' + i + 'd'], answer: i % 4, ...extra });
const tf = i => ({ id: 't' + i, type: 'tf', text: 'Câu đúng sai ' + i, options: ['ý 1 câu ' + i, 'ý 2 câu ' + i, 'ý 3 câu ' + i, 'ý 4 câu ' + i], answer: [true, false, true, false] });
const short = i => ({ id: 's' + i, type: 'short', text: 'Câu trả lời ngắn ' + i, answer: 'kq' + i });
const essay = (i, pts = 1) => ({ id: 'e' + i, type: 'essay', text: 'Câu tự luận ' + i, guide: 'Hướng dẫn ' + i, pts });
const QDAO = [
  mc(1, { stem: '1' }), mc(2, { stem: '1' }), mc(3, { locked: true }),
  mc(4, { options: ['PA 4a', 'PB 4b', 'PC 4c', 'Tất cả các đáp án trên'], answer: 0 }),
  mc(5, { options: ['PA 5a', 'giống phương án B', 'PC 5c', 'PD 5d'], answer: 1 }),
  mc(6, { explain: 'Vì chọn B là đúng.' }),
  mc(7), mc(8),
  tf(1), tf(2), tf(3), tf(4),
  short(1), short(2), essay(1, 0.5), essay(2, 0.5),
];
const GDAO = { mc: 6, tf: 2, short: 1, essay: 1 };
const QPO = [1, 2, 3, 4].map(i => mc(i)).concat([1, 2].map(i => tf(i)), [short(1)], [essay(1)]);
const GPO = { mc: 6, tf: 2, short: 1, essay: 1 };
const mkContest = async (c, examId, cfg, extra = {}) => (await c('createContest', { title: 'KT dao-cau', class_ids: [cls], sets: [{ exam_id: examId }], max_attempts: cfg?.max_attempts ?? 5, monitor: 'none', reveal: 'after', open_at: Date.now() - 36e5, close_at: Date.now() + 4 * 36e5, config: cfg || {}, ...extra })).id;
const beginAs = async (c, conId, branch) => { const info = await c('contestInfo', { code: (await A('monitor', { id: conId })).code }); const a = await c('startAttempt', { set_id: info.sets[0].id, agree: true, ...(branch ? { branch } : {}) }); return c('attempt', { id: a.id }); };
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
const SP_ALL = { I: { q: true, o: true }, II: { q: true, o: true }, III: { q: true, o: false }, IV: { q: false, o: false } };

test('chuẩn bị: 1 giáo viên, 1 lớp, 2 học sinh, 2 đề', async () => {
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' });
  await A('login', { username: 'gv.a', pass }); await A('changePassword', { old: pass, pass: P });
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id;
  const code = (await A('classDetail', { id: cls })).code;
  const reg = async (c, u) => { await c('register', { username: u, name: 'HS ' + u, pass: P, code }); await c('login', { username: u, pass: P }); return (await c('me')).id; };
  const u1 = await reg(s1, 'hs.mot'), u2 = await reg(s2, 'hs.hai');
  for (const uid of [u1, u2]) await A('approveMember', { class_id: cls, user_id: uid, ok: true });
  const sid = (await A('subjects')).find(s => s.name === 'Tin học').id;
  exDao = (await A('saveExam', { title: 'Đề đảo nâng cao', subject_id: sid, grade: 12, duration: 50, questions: QDAO, groups: GDAO, status: 'ready' })).id;
  exPo = (await A('saveExam', { title: 'Đề đổi thứ tự phần', subject_id: sid, grade: 12, duration: 50, questions: QPO, groups: GPO, status: 'ready' })).id;
  const saved = (await A('exam', { id: exDao })).questions;
  daoIds = saved.map(q => q.id);
  for (const q of saved) IDS[q.text] = q.id;
  // Khóa vị trí + nhóm đoạn phải lưu được qua saveExam (không bị cleanQs gọt).
  assert.equal(saved.find(q => q.text === 'Câu trắc nghiệm 3').locked, true, 'câu m3 phải lưu được locked');
  assert.equal(saved.find(q => q.text === 'Câu trắc nghiệm 1').stem, '1', 'câu m1 phải lưu được stem');
  assert.equal(saved.find(q => q.text === 'Câu trắc nghiệm 2').stem, '1', 'câu m2 phải lưu được stem');
});

test('configCheck báo giáo viên: phương án khóa, câu nhắc tới chữ, lời giải nhắc tới chữ', async () => {
  const r = await A('configCheck', { exam_id: exDao, config: { shuffle_parts: SP_ALL } });
  assert.deepEqual(r.problems, [], 'đề đảo phải sẵn sàng giao');
  const kinds = r.shuffle.map(w => w.kind);
  assert.ok(kinds.includes('locked-option'), 'phải báo phương án khóa: ' + JSON.stringify(r.shuffle));
  assert.ok(kinds.includes('letter-option'), 'phải báo câu nhắc tới chữ: ' + JSON.stringify(r.shuffle));
  assert.ok(kinds.includes('letter-explain'), 'phải báo lời giải nhắc tới chữ: ' + JSON.stringify(r.shuffle));
  const lo = r.shuffle.find(w => w.kind === 'locked-option');
  assert.equal(lo.text, 'Tất cả các đáp án trên', 'phương án khóa phải đúng chữ');
  const le = r.shuffle.find(w => w.kind === 'letter-option');
  assert.deepEqual(le.letters, ['B'], 'câu m5 nhắc tới chữ B');
  const lx = r.shuffle.find(w => w.kind === 'letter-explain');
  assert.deepEqual(lx.letters, ['B'], 'lời giải m6 nhắc tới chữ B');
  // Tắt đảo đáp án thì không còn cảnh báo đảo nào.
  const off = await A('configCheck', { exam_id: exDao, config: { shuffle_parts: { I: { q: false, o: false }, II: { q: false, o: false }, III: { q: false }, IV: { q: false } } } });
  assert.deepEqual(off.shuffle, [], 'tắt hết đảo thì không còn cảnh báo đảo');
});

test('đảo nâng cao: nhóm đoạn đi liền nhau, câu khóa đúng vị trí, phương án khóa giữ chỗ, câu nhắc chữ không đảo', async () => {
  const con = await mkContest(A, exDao, { shuffle_parts: SP_ALL }, { shuffle: true });
  const a1 = await beginAs(s1, con), a2 = await beginAs(s2, con);
  for (const [label, a] of [['hs1', a1], ['hs2', a2]]) {
    assert.deepEqual(a.questions.map(q => q.id).sort(), [...daoIds].sort(), label + ': đủ câu, không mất câu');
    // Số câu + điểm mỗi phần không đổi.
    assert.deepEqual(a.parts.map(p => [p.part, p.n, p.pts]), [['I', 8, 6], ['II', 4, 2], ['III', 2, 1], ['IV', 2, 1]], label + ': số câu/điểm mỗi phần giữ nguyên');
    // Nhóm đoạn m1,m2 đi liền nhau, đúng thứ tự.
    const ids = a.questions.map(q => q.id), i1 = ids.indexOf(idOf('Câu trắc nghiệm 1')), i2 = ids.indexOf(idOf('Câu trắc nghiệm 2'));
    assert.equal(i2, i1 + 1, label + ': m1,m2 cùng đoạn phải đi liền nhau, đúng thứ tự');
    // Câu khóa m3 đúng vị trí gốc (vị trí 3 trong Phần I = vị trí 2 toàn đề).
    assert.equal(ids.indexOf(idOf('Câu trắc nghiệm 3')), 2, label + ': câu khóa m3 phải ở đúng vị trí gốc');
    // Phương án khóa của m4 ("Tất cả các đáp án trên", gốc vị trí 3) giữ nguyên vị trí cuối.
    const m4 = a.questions.find(q => q.id === idOf('Câu trắc nghiệm 4'));
    assert.equal(m4.options[3].i, 3, label + ': phương án khóa phải ở nguyên vị trí cuối');
    assert.equal(m4.options[3].t, 'Tất cả các đáp án trên');
    // Câu m5 nhắc tới chữ B: phương án không đảo.
    const m5 = a.questions.find(q => q.id === idOf('Câu trắc nghiệm 5'));
    assert.deepEqual(m5.options.map(o => o.i), [0, 1, 2, 3], label + ': câu nhắc tới chữ thì không đảo phương án');
    // Câu trong phần vẫn là câu của phần đó (không nhảy phần).
    assert.deepEqual(a.questions.slice(0, 8).map(q => q.type), Array(8).fill('mc'), label + ': 8 câu đầu toàn MCQ');
    assert.deepEqual(a.questions.slice(8, 12).map(q => q.type), Array(4).fill('tf'), label + ': 4 câu tiếp toàn Đúng/Sai');
  }
  assert.notDeepEqual(a1.questions.map(q => q.id), a2.questions.map(q => q.id), 'hai học sinh phải thấy thứ tự câu khác nhau');
});

test('mỗi học sinh có thứ tự cố định: tải lại trang, đổi máy vẫn như cũ', async () => {
  const con = await mkContest(A, exDao, { shuffle_parts: SP_ALL }, { shuffle: true });
  const a1 = await beginAs(s1, con);
  const again = await s1('attempt', { id: a1.id });
  assert.deepEqual(again.questions.map(q => q.id), a1.questions.map(q => q.id), 'tải lại trang (gọi lại attempt) phải cùng thứ tự câu');
  assert.deepEqual(again.questions.map(q => q.options.map(o => o.i)), a1.questions.map(q => q.options.map(o => o.i)), 'tải lại trang phải cùng thứ tự phương án');
  // "Đổi máy": đăng nhập lại bằng phiên mới, cùng tài khoản — vẫn trả về lượt đang mở.
  const s1b = client();
  await s1b('login', { username: 'hs.mot', pass: P });
  const info = await s1b('contestInfo', { code: (await A('monitor', { id: con })).code });
  assert.equal(info.sets[0].doing, a1.id, 'đổi máy phải thấy đúng lượt đang làm dở');
  const onOther = await s1b('attempt', { id: a1.id });
  assert.deepEqual(onOther.questions.map(q => q.id), a1.questions.map(q => q.id), 'đổi máy vẫn cùng thứ tự câu');
});

test('chấm đúng theo mã câu/mã phương án sau khi đảo (kể cả phương án khóa)', async () => {
  const con = await mkContest(A, exDao, { shuffle_parts: SP_ALL }, { shuffle: true });
  const a1 = await beginAs(s1, con), a2 = await beginAs(s2, con);
  const r1 = await submitFull(s1, a1.id), r2 = await submitFull(s2, a2.id);
  assert.equal(r1.score, 9, 'hs1 làm đúng hết phần tự động thì được 9 (tự luận để trống 0 điểm)');
  assert.equal(r2.score, 9, 'hs2 cũng được 9');
  assert.equal(r1.pending, false, 'tự luận để trống thì không chờ chấm');
  assert.deepEqual(r1.parts.map(p => [p.key, p.total, p.max]), [['I', 8, 6], ['II', 4, 2], ['III', 2, 1], ['IV', 2, 1]], 'kết quả: số câu/điểm tối đa mỗi phần không đổi');
});

test('lời giải nhắc "chọn B": kết quả cảnh báo và hiện đáp án ở vị trí mới', async () => {
  const con = await mkContest(A, exDao, { shuffle_parts: SP_ALL }, { shuffle: true });
  const a1 = await beginAs(s1, con);
  // explainWarn phải khớp đúng với việc phương án m6 có thực sự bị đảo trong lượt này không.
  const m6 = a1.questions.find(q => q.id === idOf('Câu trắc nghiệm 6'));
  const shuffled = m6.options.map(o => o.i).some((v, i) => v !== i);
  const r1 = await submitFull(s1, a1.id);
  const rq = r1.questions.find(q => q.id === idOf('Câu trắc nghiệm 6'));
  assert.equal(rq.explainWarn, shuffled, 'explainWarn phải bật đúng khi phương án m6 thực sự bị đảo');
  if (shuffled) {
    assert.equal(rq.options.find(o => o.i === rq.key.answer).t, 'PC 6c', 'đáp án đúng vẫn là phương án gốc C, hiện ở vị trí mới');
  }
});

test('tự luận mặc định không đảo: bật hết các phần khác thì thứ tự tự luận vẫn nguyên', async () => {
  const con = await mkContest(A, exDao, { shuffle_parts: SP_ALL }, { shuffle: true });
  const a1 = await beginAs(s1, con);
  assert.deepEqual(a1.questions.slice(14).map(q => q.text), ['Câu tự luận 1', 'Câu tự luận 2'], 'phần tự luận tắt đảo: thứ tự giữ nguyên');
});

test('đổi thứ tự các phần (mặc định tắt): bật thì các phần đổi chỗ, số câu/điểm không đổi', async () => {
  const off = await mkContest(A, exPo, { shuffle_parts: SP_ALL }, { shuffle: true });
  const b0 = await beginAs(s1, off);
  assert.deepEqual(b0.parts.map(p => p.part), ['I', 'II', 'III', 'IV'], 'mặc định: thứ tự phần I→IV');
  const orders = new Set();
  const expect = { I: [4, 6], II: [2, 2], III: [1, 1], IV: [1, 1] };
  const typeOf = { I: 'mc', II: 'tf', III: 'short', IV: 'essay' };
  for (let k = 0; k < 6; k++) {
    const con = await mkContest(A, exPo, { shuffle_parts: SP_ALL, shuffle_part_order: true }, { shuffle: true });
    const a = await beginAs(s1, con);
    orders.add(a.parts.map(p => p.part).join(','));
    // Số câu/điểm mỗi phần không đổi; câu gom đúng theo thứ tự phần đã đảo.
    for (const p of a.parts) assert.deepEqual([p.n, p.pts], expect[p.part], 'số câu/điểm phần ' + p.part + ' không đổi');
    assert.deepEqual(a.questions.map(q => q.type), a.parts.flatMap(p => Array(p.n).fill(typeOf[p.part])), 'câu gom đúng theo thứ tự phần đã đảo');
    assert.equal(new Set(a.questions.map(q => q.type)).size, 4, 'đủ 4 phần');
    await submitFull(s1, a.id);
  }
  assert.ok(orders.size >= 2, 'đổi thứ tự phần phải cho ra ít nhất 2 thứ tự khác nhau sau 6 lượt (được ' + orders.size + ')');
});
