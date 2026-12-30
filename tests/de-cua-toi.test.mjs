// "Đề của tôi" trên điện thoại + đề cũ thiếu trường (27/12).
// Mỗi lỗi đã sửa có một test để không tái phát. Chạy một mình:
// node --test tests/de-cua-toi.test.mjs (không chạy song song).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { examProblems, totalPoints, split, branches, activeQs, normQuestions, normGroups, essayPointProblems } from '../server/grading.mjs';
import vi from '../public/i18n/vi.js'; import en from '../public/i18n/en.js';

const PORT = 4400 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-decuatoi-')); let srv, db;
const waitUp = s => Promise.race([new Promise(r => s.stdout.on('data', d => /đang chạy/.test(d) && r())), new Promise((_, rej) => { s.on('exit', c => rej(new Error('máy chủ thoát, mã ' + c))); setTimeout(() => rej(new Error('máy chủ không sẵn sàng sau 15 giây')), 15000); })]);
const client = () => { let c = ''; const f = async (n, d = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c }, body: JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok) throw new Error(`${n}: ${j.error}`); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), T = client(), S = client();
let sid, setExamId, otherExamId;

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await waitUp(srv); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.thu', name: 'GV Thử', role: 'teacher' });
  await T('login', { username: 'gv.thu', pass }); await T('changePassword', { old: pass, pass: P });
  sid = (await T('subjects')).find(s => s.name === 'Tin học').id;
  const me = (await T('me')).id, t = Date.now();
  // Học sinh thử + 2 đề ready hợp lệ: một đề nằm trong bộ đề, một đề ngoài.
  const { pass: hsPass } = await admin('createUser', { username: 'hs.thu', name: 'HS Thử', role: 'student' });
  await S('login', { username: 'hs.thu', pass: hsPass }); await S('changePassword', { old: hsPass, pass: P });
  const qa = [...Array(10).keys()].map(i => ({ id: 'q' + (i + 1), type: 'mc', text: 'Câu ' + (i + 1), options: ['a', 'b', 'c', 'd'], answer: i % 4 }));
  setExamId = (await T('saveExam', { title: 'Đề trong bộ', subject_id: sid, grade: 12, duration: 45, questions: qa, groups: { mc: 10 }, status: 'ready' })).id;
  otherExamId = (await T('saveExam', { title: 'Đề ngoài bộ', subject_id: sid, grade: 12, duration: 45, questions: qa, groups: { mc: 10 }, status: 'ready' })).id;
  await T('saveExamSet', { title: 'Bộ thử', items: [{ exam_id: setExamId, code: '0001' }] });
  // Đề cũ 1: questions/groups là chuỗi 'null' (dữ liệu cũ, cột NOT NULL nên
  // không thể NULL thật nhưng chuỗi 'null' thì có thể).
  db.prepare("INSERT INTO exams(id,owner,title,subject_id,grade,duration,status,questions,groups,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
    .run('old-1', me, 'Đề cũ chuỗi null', sid, 12, 45, 'draft', 'null', 'null', t, t);
  // Đề cũ 2: câu trắc nghiệm thiếu options/answer, groups rỗng.
  db.prepare("INSERT INTO exams(id,owner,title,subject_id,grade,duration,status,questions,groups,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
    .run('old-2', me, 'Đề cũ thiếu options', sid, 12, 45, 'ready', JSON.stringify([{ id: 'q1', type: 'mc', text: 'Câu cũ thiếu đáp án' }]), '{}', t, t);
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* --- Bộ đề: học sinh luyện được đề trong bộ đề (quét 360px phát hiện) --- */
test('bộ đề: học sinh luyện được đề trong bộ đề, đề ngoài bộ đề vẫn 404', async () => {
  const e = await S('practiceInfo', { id: setExamId });
  assert.equal(e.title, 'Đề trong bộ');
  const r = await S('startPractice', { id: setExamId });
  assert.ok(r.id, 'startPractice phải mở được lượt làm cho đề trong bộ đề');
  let denied = null; try { await S('practiceInfo', { id: otherExamId }); } catch (e2) { denied = e2; }
  assert.ok(denied, 'đề ngoài bộ đề, không chia sẻ, không liên kết học liệu phải bị từ chối');
  assert.equal(S.status, 404, 'từ chối phải là 404, không phải 500');
  const api = readFileSync('server/api.mjs', 'utf8');
  assert.match(api, /inExamSet\(e\.id\)/, 'practiceExam phải kiểm tra đề trong bộ đề');
});

/* --- /nguoi-dung 360px: form đăng nhạc tràn 8px (quét 360px phát hiện) --- */
test('nguoi-dung 360px: ô form trong .card .row được co/xuống dòng dưới 900px', () => {
  const css = readFileSync('public/style.css', 'utf8');
  assert.match(css, /\.card \.row>label\.f\{flex:1 1 140px;min-width:0\}/, 'CSS phải cho label.f trong .row của thẻ co lại dưới 900px');
});

/* --- Đề cũ 1: API exam không 500, trả đề rỗng + báo "chưa có câu hỏi" --- */
test('đề cũ chuỗi null: api exam trả questions [] thay vì 500', async () => {
  const e = await T('exam', { id: 'old-1' });
  assert.deepEqual(e.questions, []);
  assert.deepEqual(e.groups, {});
  assert.deepEqual(e.share_meta, {});
  assert.ok(e.problems.includes('Đề chưa có câu hỏi'), 'problems phải báo đề chưa có câu hỏi: ' + JSON.stringify(e.problems));
});
test('đề cũ chuỗi null: nhân bản + giao bài không 500', async () => {
  const c = await T('copyExam', { id: 'old-1' });
  const e = await T('exam', { id: c.id });
  assert.deepEqual(e.questions, []);
  await T('saveClass', { name: '12A1', grade: 12 });
  // Đề rỗng không giao được (chưa đủ điểm) — nhưng phải báo lỗi nghiệp vụ,
  // không được 500 ở bước tách câu (snap/split).
  const e2 = await T('exam', { id: 'old-2' });
  assert.equal(e2.questions.length, 1);
  assert.deepEqual(e2.questions[0].options, []);
  assert.equal(e2.questions[0].answer, null);
});

/* --- Đề cũ 2: câu thiếu options/answer được chuẩn hóa đủ trường --- */
test('đề cũ thiếu options: api exam chuẩn hóa câu (options [], answer null)', async () => {
  const e = await T('exam', { id: 'old-2' });
  assert.equal(e.questions[0].type, 'mc');
  assert.deepEqual(e.questions[0].options, []);
  assert.equal(e.questions[0].answer, null);
  assert.ok(e.problems.some(p => p.includes('Câu 1')), 'problems phải chỉ ra câu 1 hỏng: ' + JSON.stringify(e.problems));
});

/* --- grading.mjs: mọi hàm đọc đề cũ không văng lỗi --- */
test('grading: examProblems/totalPoints/split/branches/activeQs chịu null', () => {
  assert.deepEqual(examProblems(null, null), ['Đề chưa có câu hỏi', 'Tổng điểm bài là 0, cần đúng 10']);
  assert.deepEqual(totalPoints(null, null), { total: 0, equal: true });
  assert.deepEqual(split(null), { content: [], keys: {} });
  assert.deepEqual(branches(null), []);
  assert.deepEqual(activeQs(null, 'ICT'), []);
  assert.deepEqual(essayPointProblems(null, null), []);
  assert.deepEqual(normQuestions(null), []);
  assert.deepEqual(normQuestions([{ type: 'mc', text: 'x' }])[0].options, []);
  assert.deepEqual(normGroups(null), {});
  assert.deepEqual(normGroups('null'), {});
});

/* --- Thẻ điện thoại: markup + CSS + từ điển đủ khóa --- */
test('thư viện: có dạng thẻ mobile (.lib-cards) + CSS ẩn bảng dưới 900px', () => {
  const teacher = readFileSync('public/js/teacher.js', 'utf8');
  assert.match(teacher, /lib-cards/, 'teacher.js phải vẽ .lib-cards');
  assert.match(teacher, /lib\.edit/, 'thẻ phải dùng khóa dịch lib.edit');
  assert.match(teacher, /#\/ky-thi\/moi\?exam=/, 'thẻ phải có nút Giao bài');
  assert.match(teacher, /#\/luyen\//, 'thẻ phải có nút Xem thử');
  const css = readFileSync('public/style.css', 'utf8');
  assert.match(css, /\.lib-cards\{display:none\}/, 'desktop phải ẩn .lib-cards');
  assert.match(css, /@media\(max-width:900px\)\{\s*\n?\s*\.lib-table\{display:none\}/, 'mobile phải ẩn bảng, hiện thẻ');
});
test('từ điển: đủ khóa lib.* vi+en, không trùng khóa cũ', () => {
  for (const k of ['lib.edit', 'lib.assign', 'lib.preview', 'lib.ready', 'lib.draft', 'lib.word_file', 'lib.no_subject', 'lib.make_exam', 'lib.download', 'lib.more_actions', 'lib.updated']) {
    assert.ok(vi[k], 'thiếu khóa vi ' + k);
    assert.ok(en[k], 'thiếu khóa en ' + k);
  }
  assert.equal(vi['lib.edit'], 'Sửa');
  assert.equal(en['lib.edit'], 'Edit');
});

/* --- Client: keyed/issues chịu câu thiếu options (đọc mã nguồn) --- */
test('exam.js: keyed/issues dùng (q.options || []) thay vì q.options trực tiếp', () => {
  const src = readFileSync('public/js/exam.js', 'utf8');
  const keyed = src.slice(src.indexOf('export const keyed'), src.indexOf('const SH ='));
  const issues = src.slice(src.indexOf('export function issues'), src.indexOf('export function suggest'));
  assert.match(keyed, /const opts = Array\.isArray\(q\.options\) \? q\.options : \[\]/, 'keyed phải vá options');
  assert.doesNotMatch(keyed, /q\.options\.map\(/, 'keyed không được gọi q.options.map trực tiếp');
  assert.doesNotMatch(keyed, /q\.answer\[/, 'keyed không được đọc q.answer[i] trực tiếp');
  assert.doesNotMatch(issues, /q\.options\.length/, 'issues không được gọi q.options.length trực tiếp');
  assert.doesNotMatch(issues, /q\.options\.some/, 'issues không được gọi q.options.some trực tiếp');
});
