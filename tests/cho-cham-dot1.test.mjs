// LỖI 5 — ĐỢT 1 (28/12, lệnh Chloe 07:27): Chờ chấm xếp nhầm học sinh vào
// "Học sinh đã rời lớp" khi bài giao nhiều lớp.
// Quy tắc đúng: một học sinh chỉ tính là "đã rời lớp" với một bài giao khi
// em KHÔNG CÒN ở lớp nào được giao bài đó. Còn ở ≥1 lớp được giao thì bài
// của em vẫn thuộc nhóm chờ chấm bình thường — không vào nhóm rời lớp,
// không mất khỏi danh sách, không đếm hai lần.
// Chạy một file một mình: node --test tests/cho-cham-dot1.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4500 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-dot1-5-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client();
const S = {};
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
const eq = (id, text) => ({ id, type: 'essay', text, guide: 'Chấm theo ý.' });
let subToan, uidOf = {}, clsA, clsB, ct, attId;
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.dot1', name: 'GV Đợt 1', role: 'teacher' }); await loginAs(A, 'gv.dot1', pass);
  subToan = (await A('subjects')).find(s => s.name === 'Toán').id;
  clsA = (await A('saveClass', { name: '10D1A', grade: 10 })).id;
  clsB = (await A('saveClass', { name: '10D1B', grade: 10 })).id;
  // Học sinh hs-dot1 ở CẢ hai lớp.
  const r = await A('bulkStudents', { class_id: clsA, rows: [['hs-dot1', 'Học Sinh Đợt Một']], confirm: true });
  const row = r.rows[0]; const c = client(); await loginAs(c, row.username, row.pass); S['hs-dot1'] = c;
  uidOf['hs-dot1'] = db.prepare('SELECT id FROM users WHERE username=?').get('hs-dot1').id;
  db.prepare('INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,?,?)').run(clsB, uidOf['hs-dot1'], 'active', Date.now());
  // Một bài thi tự luận giao cho CẢ hai lớp; học sinh nộp bài.
  const ex = await A('saveExam', { title: 'Đề đợt 1 lỗi 5', subject_id: subToan, grade: 10, duration: 45, questions: [eq('d15-e01', 'Trình bày suy nghĩ của em.')], groups: { essay: 10 }, status: 'ready' });
  ct = (await A('createContest', { title: 'Kỳ thi đợt 1 lỗi 5', sets: [{ exam_id: ex.id, duration: 45 }], class_ids: [clsA, clsB], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  const s = db.prepare('SELECT * FROM sets WHERE contest_id=?').get(ct);
  const content = JSON.parse(s.content);
  const { id } = await S['hs-dot1']('startAttempt', { set_id: s.id, agree: true });
  await S['hs-dot1']('saveAttempt', { id, changes: [{ id: content.find(q => q.type === 'essay').id, v: 'Bài làm mẫu cho câu tự luận.', t: Date.now() }] });
  await S['hs-dot1']('submitAttempt', { id });
  attId = id;
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

const pg = async (t, classId) => t('pendingGrading', classId ? { class_id: classId } : {});
const cardCount = async (t, classId) => (await t('classes')).find(c => c.id === classId)?.pendingGrade;
const ovCount = async (t, classId) => (await t('classOverview', { id: classId })).todo;
// Bất biến: mỗi bài nộp chỉ ở đúng một nơi (chờ chấm XOR rời lớp), số đếm
// thẻ lớp = Tổng quan = danh sách, không trùng lặp trong từng danh sách.
const assertOnePlace = async (label) => {
  const all = await pg(A);
  const ids = [...all.items, ...all.left].map(i => i.id);
  assert.equal(new Set(ids).size, ids.length, `${label}: mỗi bài chỉ xuất hiện một lần trong items+left`);
  assert.equal(all.total, all.items.length, `${label}: total = số dòng chờ chấm`);
  assert.equal(all.leftTotal, all.left.length, `${label}: leftTotal = số dòng rời lớp`);
  for (const cls of [clsA, clsB]) {
    const card = await cardCount(A, cls), ov = await ovCount(A, cls), list = await pg(A, cls);
    assert.equal(card, list.items.length, `${label}: thẻ lớp (${card}) = số dòng (${list.items.length})`);
    assert.equal(ov.pendingGrade, list.items.length, `${label}: Tổng quan (${ov.pendingGrade}) = số dòng`);
    assert.equal(ov.pendingLeft, list.leftTotal, `${label}: Tổng quan rời lớp (${ov.pendingLeft}) = leftTotal (${list.leftTotal})`);
  }
};

test('chưa rời lớp: bài giao 2 lớp chỉ đếm 1 lần trong tổng, mỗi lớp 1', async () => {
  const all = await pg(A);
  const mine = all.items.filter(i => i.id === attId);
  assert.equal(mine.length, 1, 'bài chỉ xuất hiện 1 lần trong danh sách chờ');
  assert.equal(all.leftTotal, 0, 'chưa rời lớp nào nên nhóm rời lớp trống');
  assert.deepEqual(mine[0].classes.map(c => c.id).sort(), [clsA, clsB].sort(), 'bài hiện ở cả 2 lớp được giao');
  assert.equal((await pg(A, clsA)).items.length, 1);
  assert.equal((await pg(A, clsB)).items.length, 1);
  await assertOnePlace('chưa rời');
});

test('LỖI 5: rời 1 trong 2 lớp, còn 1 lớp → bài vẫn chờ chấm, KHÔNG vào nhóm rời lớp', async () => {
  await A('removeMember', { class_id: clsB, user_id: uidOf['hs-dot1'] });
  const all = await pg(A);
  assert.equal(all.items.filter(i => i.id === attId).length, 1, 'bài vẫn ở danh sách chờ chấm');
  assert.equal(all.left.filter(i => i.id === attId).length, 0, 'bài KHÔNG được xếp vào nhóm rời lớp khi em còn ở lớp 10D1A');
  assert.equal(all.leftTotal, 0, 'nhóm rời lớp trống');
  assert.equal(all.total, 1);
  // Lớp còn em: thẻ 1; lớp em đã rời: thẻ 0 và cũng không có bài rời lớp.
  assert.equal((await pg(A, clsA)).items.length, 1);
  assert.equal((await pg(A, clsA)).leftTotal, 0);
  assert.equal((await pg(A, clsB)).items.length, 0);
  assert.equal((await pg(A, clsB)).leftTotal, 0);
  assert.equal((await ovCount(A, clsB)).pendingLeft, 0);
  await assertOnePlace('rời 1/2 lớp');
  // Vẫn chấm được bình thường từ danh sách chờ.
  await A('gradeEssay', { id: attId, points: { 'd15-e01': 8 } });
  assert.equal((await A('result', { id: attId })).score, 8);
});

test('rời CẢ 2 lớp → bài vào nhóm rời lớp, không còn ở danh sách chờ', async () => {
  // Bài đã chấm xong ở test trước nên không còn chờ; nộp thêm lượt mới
  // không được (max_attempts=1) — dùng bài tự luận riêng cho ca này.
  const es = await A('saveEssay', { class_id: clsA, title: 'Bài tự luận rời hết', questions: [{ id: 'rh-q01', text: 'Viết một đoạn.', max: 10, guide: '' }] });
  await A('essayAction', { id: es.id, do: 'open' });
  // Học sinh đã rời lớp B ở test trước; cho em vào lại lớp B rồi nộp bài
  // tự luận (bài này chỉ giao lớp A, nhưng em rời cả A+B sau đó).
  db.prepare('INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,?,?)').run(clsB, uidOf['hs-dot1'], 'active', Date.now());
  await S['hs-dot1']('saveEssaySub', { id: es.id, answers: { 'rh-q01': { text: 'Bài làm.', images: [] } }, submit: true });
  let list = await pg(A, clsA);
  assert.equal(list.items.filter(i => i.kind === 'essay').length, 1, 'trước khi rời: bài tự luận ở danh sách chờ');
  await A('removeMember', { class_id: clsA, user_id: uidOf['hs-dot1'] });
  await A('removeMember', { class_id: clsB, user_id: uidOf['hs-dot1'] });
  list = await pg(A);
  assert.equal(list.items.filter(i => i.kind === 'essay').length, 0, 'sau khi rời cả 2 lớp: không còn ở danh sách chờ');
  assert.equal(list.left.filter(i => i.kind === 'essay').length, 1, 'sau khi rời cả 2 lớp: vào nhóm rời lớp');
  assert.deepEqual(list.left.find(i => i.kind === 'essay').current_classes, [], 'em không còn ở lớp nào');
  await assertOnePlace('rời cả 2 lớp');
});
