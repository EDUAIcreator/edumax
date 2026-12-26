import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite'; import { zip } from './zip.mjs';
const PORT = 3900 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(B + p, { headers: { cookie: c } }); return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client(), s1 = client(), s2 = client(); let cls, sid, ex, con, u1;
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const Q = [...[1, 2, 3].map(i => ({ type: 'mc', text: 'Câu ' + i, options: ['a', 'b', 'c', 'd'], answer: i, explain: 'BIMAT' })), { type: 'tf', text: 'ds', options: ['1', '2', '3', '4'], answer: [true, true, false, false], explain: 'BIMAT' }, { type: 'short', text: 'n', answer: '3,14', explain: 'BIMAT' }];
const G = { mc: 6, tf: 3, short: 1 };
test('tài khoản: đổi mật khẩu bắt buộc, lỗi đăng nhập chung', async () => {
  await admin('login', { username: 'admin', pass: P }); await admin.no('users'); await admin('changePassword', { old: P, pass: P + '1' }); assert.equal((await admin('users')).length, 1);
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await c('login', { username: n, pass }); await c('changePassword', { old: pass, pass: P }); }
  assert.equal(await client().no('login', { username: 'khongco', pass: 'x' }), await client().no('login', { username: 'gv.a', pass: 'x' }));
  const second = client(); await second('login', { username: 'gv.a', pass: P }); await second('changePassword', { old: P, pass: P + '2' }); await A.no('me'); await A('login', { username: 'gv.a', pass: P + '2' });
  const r = await fetch(B + '/api/me', { method: 'POST', body: '{}' }); assert.equal(r.status, 403);
});
test('lớp, duyệt, phân quyền', async () => {
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id; const d = await A('classDetail', { id: cls }); assert.match(d.code, /^[2-9A-HJ-NP-Z]{5}$/);
  await s1('register', { username: 'hs.mot', name: 'Học Sinh Một', pass: P, code: d.code }); await s1('login', { username: 'hs.mot', pass: P }); await s1.no('contests'); u1 = (await s1('me')).id;
  await Bt.no('classDetail', { id: cls }); await Bt.no('saveClass', { id: cls, name: 'x' }); await Bt.no('approveMember', { class_id: cls, user_id: u1, ok: true }); await Bt.no('resetPassword', { id: u1 });
  await A('approveMember', { class_id: cls, user_id: u1, ok: true }); assert.equal((await s1('classes')).length, 1); await s1.no('users'); await s1.no('saveClass', { name: 'x' });
  await s2('register', { username: 'hs.hai', name: 'Học Sinh Hai', pass: P }); const id = (await admin('users')).find(x => x.username === 'hs.hai').id; await admin('setUserStatus', { id, status: 'active' }); await s2('login', { username: 'hs.hai', pass: P });
  let b = await A('bulkStudents', { class_id: cls, rows: [['hs.ba', 'Ba'], ['hs.mot', 'Trùng'], ['x y', 'Sai']] }); assert.deepEqual(b.rows.map(r => !!r.err), [false, true, true]); await A.no('bulkStudents', { class_id: cls, rows: [['hs.ba', 'Ba'], ['hs.mot', 'T']], confirm: true }); assert.ok(!(await admin('users')).some(x => x.username === 'hs.ba'));
  b = await A('bulkStudents', { class_id: cls, rows: [['hs.ba', 'Ba']], confirm: true }); assert.equal(b.rows[0].pass.length, 12);
  const old = d.code; await A('newClassCode', { id: cls }); await s2.no('joinClass', { code: old });
});
test('đề thi', async () => {
  sid = (await A('subjects')).find(s => s.name === 'Tin học').id; const base = { title: 'Đề 1', subject_id: sid, grade: 12, duration: 30, questions: Q, groups: G };
  await A.no('saveExam', { ...base, status: 'ready', groups: { ...G, mc: 5 } }); await A('saveExam', { ...base, questions: [{ type: 'mc', text: '' }], status: 'draft' }); ex = await A('saveExam', { ...base, status: 'ready' }); await Bt.no('exam', { id: ex.id }); await Bt.no('saveExam', { ...base, id: ex.id, status: 'ready' }); await s1.no('exam', { id: ex.id }); await s1.no('practiceInfo', { id: ex.id });
});
test('thi: không lộ đáp án, chấm, idempotent, sửa đề không ảnh hưởng', async () => {
  con = (await A('createContest', { title: 'KT', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 1, monitor: 'log', reveal: 'closed', shuffle: true })).id; const m = await A('monitor', { id: con }); await s2.no('contestInfo', { code: m.code }); await Bt.no('monitor', { id: con });
  const i = await s1('contestInfo', { code: m.code }), set = i.sets[0].id; await s2.no('startAttempt', { set_id: set, agree: true }); const [a, b] = await Promise.all([s1('startAttempt', { set_id: set, agree: true }), s1('startAttempt', { set_id: set, agree: true })]); assert.equal(a.id, b.id);
  const w = await s1('attempt', { id: a.id }), raw = JSON.stringify(w); assert.ok(!/BIMAT|3,14|"answer"|"key"/.test(raw)); await s2.no('attempt', { id: a.id });
  const ch = w.questions.map(q => ({ id: q.id, t: 100, v: q.type === 'mc' ? Number(q.text.at(-1)) : q.type === 'tf' ? [true, true, false, true] : '3.14' })); await s1('saveAttempt', { id: a.id, changes: ch }); await s1('saveAttempt', { id: a.id, changes: [{ id: ch[0].id, v: 0, t: 50 }] });
  const e = await A('exam', { id: ex.id }); await A('saveExam', { ...e, status: 'ready', questions: e.questions.map(q => q.type === 'mc' ? { ...q, answer: 0 } : q) });
  await s1('submitAttempt', { id: a.id }); await s1('submitAttempt', { id: a.id }); let r = await s1('result', { id: a.id }); assert.equal(r.score, 8.5); assert.equal(r.questions, null); assert.ok(!/BIMAT/.test(JSON.stringify(r))); assert.equal((await s1('mistakes')).list.length, 0); await s1.no('startAttempt', { set_id: set, agree: true });
  await A('closeContest', { id: con }); r = await s1('result', { id: a.id }); assert.equal(r.questions.length, 5); const k = await s1('mistakes'); assert.equal(k.list.length, 1); assert.ok(!/BIMAT|"answer"/.test(JSON.stringify(k))); await s2.no('result', { id: a.id }); await Bt.no('result', { id: a.id });
  const st = await A('itemStats', { id: con }); assert.equal(st[0].questions[0].right, 1); const t = await (await A.get('/csv/contest/' + con)).text(); assert.match(t, /Học Sinh Một/); assert.match(t, /8,5/); assert.equal((await Bt.get('/csv/contest/' + con)).status, 404);
});
test('hết giờ chốt theo bài đã lưu; giờ đóng cắt thời gian', async () => {
  const c = (await A('createContest', { title: 'KT2', sets: [{ exam_id: ex.id }], close_at: Date.now() + 6e4, max_attempts: 1, monitor: 'none', reveal: 'after' })).id, m = await A('monitor', { id: c }), i = await s2('contestInfo', { code: m.code }), a = await s2('startAttempt', { set_id: i.sets[0].id, agree: true }), w = await s2('attempt', { id: a.id }); assert.ok(w.deadline <= Date.now() + 6e4);
  const q = w.questions.find(x => x.type === 'short'); await s2('saveAttempt', { id: a.id, changes: [{ id: q.id, v: '3,14', t: 1 }] }); db.prepare('UPDATE attempts SET deadline=? WHERE id=?').run(Date.now() - 6e4, a.id); assert.ok((await s2('saveAttempt', { id: a.id, changes: [{ id: q.id, v: 'x', t: 9 }] })).submitted); const r = await s2('result', { id: a.id }); assert.equal(r.score, 1); assert.equal(r.reason, 'timeout');
});
test('sổ câu sai: 5 mốc', async () => { const L = async () => (await s1('mistakes')).list[0], push = () => db.prepare("UPDATE mistakes SET due='2000-01-01'").run(); const m = await L(); assert.ok((await s1('answerMistake', { id: m.id, v: [true, true, false, false] })).early); push(); assert.equal((await s1('answerMistake', { id: m.id, v: [true, true, false, false] })).next, 3); push(); assert.equal((await s1('answerMistake', { id: m.id, v: null })).next, 1); for (let i = 0; i < 5; i++) { push(); await s1('answerMistake', { id: m.id, v: [true, true, false, false] }); } assert.ok((await L()).mastered); });
test('ngân hàng, học liệu, tệp', async () => {
  await A('shareExam', { id: ex.id, kind: 'Luyện bài', scope: 'teacher', topic: 'Mạng' }); assert.equal((await Bt('bank')).length, 0); await admin('reviewExam', { id: ex.id, ok: true }); assert.equal((await Bt('bank')).length, 1); assert.equal((await s1('bank')).length, 0); await s1.no('startPractice', { id: ex.id }); await Bt('copyExam', { id: ex.id });
  const f = await A('upload?kind=mat&name=bai.pdf', 0, { raw: '%PDF-1.4 thử nghiệm' }); await A('upload?kind=mat&name=gia.pdf', 0, { raw: '<script>', err: 1 }); assert.equal(A.status, 400); await A('upload?kind=mat&name=x.html', 0, { raw: '<b>', err: 1 }); assert.equal(A.status, 400);
  const d = { title: 'HL', body: 'x', subject_id: sid, grade: 12, attachments: [f], links: [{ kind: 'exam', id: ex.id }], public: false }, m = await A('saveMaterial', d); await s1.no('material', { id: m.id }); assert.equal((await s1.get('/file/' + f.id)).status, 404); await A('saveMaterial', { ...d, id: m.id, public: true }); assert.equal((await s1('material', { id: m.id })).links.length, 1); assert.equal((await s1.get('/file/' + f.id)).status, 200); await s1('startPractice', { id: ex.id }); await A.no('saveMaterial', { ...d, attachments: [{ url: 'javascript:alert(1)' }] });
  const w = await A('upload?kind=word&name=de.docx', 0, { raw: zip({ 'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>Câu 1. Hỏi</w:t></w:r></w:p><w:p><w:r><w:t>A. a</w:t></w:r></w:p><w:p><w:r><w:t>B. b</w:t></w:r></w:p><w:p><w:r><w:t>Đáp án: B</w:t></w:r></w:p></w:body></w:document>' }) }); assert.equal((await A('parseWord', { id: w.id })).questions[0].answer, 1); await Bt.no('parseWord', { id: w.id });
  await A('trashItem', { kind: 'exam', id: ex.id }); await A.no('exam', { id: ex.id }); await A('restoreItem', { kind: 'exam', id: ex.id }); assert.equal((await A('exam', { id: ex.id })).status, 'draft');
});
test('tự luận: hướng dẫn và điểm chỉ hiện sau công bố', async () => {
  const d = { title: 'TL', class_id: cls, questions: [{ text: 'Q', max: 10, guide: 'BIMAT' }] }; await A.no('saveEssay', { ...d, questions: [{ text: 'Q', max: 9 }] }); const { id } = await A('saveEssay', d); await s1.no('essay', { id }); await A('essayAction', { id, do: 'open' }); await A.no('saveEssay', { ...d, id }); const e = await s1('essay', { id }); assert.ok(!/BIMAT/.test(JSON.stringify(e))); await s2.no('essay', { id }); const q = e.questions[0].id; await s1('saveEssaySub', { id, answers: { [q]: { text: 'bài' } }, submit: true }); await A.no('essayAction', { id, do: 'publish' }); const s = (await A('essay', { id })).subs.find(x => x.submitted); await A.no('gradeEssaySub', { id: s.id, scores: { [q]: 11 } }); await A('gradeEssaySub', { id: s.id, scores: { [q]: 8.5 }, comments: { [q]: 'Tốt' } }); assert.equal((await s1('essay', { id })).scores, null); await A('essayAction', { id, do: 'publish' }); assert.equal((await s1('essay', { id })).total, 8.5);
});
test('luồng Word tự luận: nhập → giao → làm → chấm, không lộ hướng dẫn', async () => {
  const docxBuf = readFileSync(new URL('../public/mau-de-tu-luan.docx', import.meta.url));
  const w = await A('upload?kind=word&name=mau-de-tu-luan.docx', 0, { raw: docxBuf });
  const r = await A('parseWord', { id: w.id });
  assert.equal(r.questions.length, 3); assert.equal(r.essayTotal, 4);
  assert.equal(r.questions[0].type, 'mc'); assert.equal(r.questions[0].answer, 1);
  assert.equal(r.questions[1].type, 'essay'); assert.equal(r.questions[1].pts, 3); assert.match(r.questions[1].guide, /Tính đúng đạo hàm/);
  assert.equal(r.questions[2].type, 'essay'); assert.equal(r.questions[2].pts, 1);
  const base = { title: 'Đề tự luận mẫu', subject_id: sid, grade: 12, duration: 30, questions: r.questions };
  assert.match(await A.no('saveExam', { ...base, groups: { mc: 6, essay: 3 }, status: 'ready' }), /lệch 1/);
  const ex2 = await A('saveExam', { ...base, groups: { mc: 6, essay: 4 }, status: 'ready' });
  const con2 = (await A('createContest', { title: 'KT tự luận', class_id: cls, sets: [{ exam_id: ex2.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  const m2 = await A('monitor', { id: con2 }), i2 = await s1('contestInfo', { code: m2.code }), a2 = await s1('startAttempt', { set_id: i2.sets[0].id, agree: true });
  const w2 = await s1('attempt', { id: a2.id }); assert.ok(!/BIMAT|Tính đúng đạo hàm|Nêu đúng và có giải thích|"guide"|"answer"|"key"/.test(JSON.stringify(w2)));
  const ch2 = w2.questions.map(q => ({ id: q.id, t: 100, v: q.type === 'mc' ? 1 : 'Bài làm của em' }));
  await s1('saveAttempt', { id: a2.id, changes: ch2 }); await s1('submitAttempt', { id: a2.id });
  let r2 = await s1('result', { id: a2.id }); assert.equal(r2.score, null); assert.equal(r2.auto, 6); assert.equal(r2.pending, true);
  const e1 = w2.questions.find(q => q.type === 'essay' && q.pts === 3).id, e2 = w2.questions.find(q => q.type === 'essay' && q.pts === 1).id;
  await A.no('gradeEssay', { id: a2.id, points: { [e1]: 3.5 } });
  const g = await A('gradeEssay', { id: a2.id, points: { [e1]: 2, [e2]: 1 } }); assert.equal(g.score, 9);
  r2 = await s1('result', { id: a2.id }); assert.equal(r2.score, 9);
});
test('tổng quan và tìm nhanh chạy cho mọi vai trò', async () => { for (const c of [admin, A, Bt, s1, s2]) { await c('home'); await c('search'); await c('feedback'); await c('essays'); await c('contests'); await c('materials'); } for (const n of ['library', 'trash']) await A(n); await admin('review'); });
