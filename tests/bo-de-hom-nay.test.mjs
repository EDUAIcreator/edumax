// Bỏ "Đề hôm nay" (28/12): giao diện không còn chỗ nào hiện Đề hôm nay;
// job nửa đêm không còn tạo bộ đề; lượt daily không còn tính chuỗi;
// dữ liệu cũ (bộ đề, lượt làm, điểm) vẫn giữ và xem được.
// Chạy một file một mình: node --test tests/bo-de-hom-nay.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { randomUUID } from 'node:crypto'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4400 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-dehomnay-')); let srv, db;
const ROOT = process.cwd();
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), S = client();
const vnDay = (ts = Date.now()) => new Date(ts + 7 * 36e5).toISOString().slice(0, 10);
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) + n * 864e5).toISOString().slice(0, 10); };
const today = vnDay(), yday = addDays(today, -1);
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
const mc = (id, n) => ({ id, type: 'mc', text: `Câu ${n}: 1 + 1 bằng mấy?`, options: ['1', '2', '3', '4'], answer: (n - 1) % 4 });
let subToan, cls10, examId, toanQs;
const read = p => readFileSync(join(ROOT, p), 'utf8');

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' }); await loginAs(A, 'gv.a', pass);
  const subs = await A('subjects'); subToan = subs.find(s => s.name === 'Toán').id;
  cls10 = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  const r = await A('bulkStudents', { class_id: cls10, rows: [['hs1', 'Học Sinh Một']], confirm: true });
  await loginAs(S, r.rows[0].username, r.rows[0].pass);
  // Đề ngân hàng 5 câu trắc nghiệm + đánh dấu vào ngân hàng đề hôm nay (để
  // chứng minh sweep cũng không tạo bộ đề nữa dù ngân hàng còn câu).
  toanQs = [1, 2, 3, 4, 5].map(n => mc('toan-c' + String(n).padStart(2, '0'), n));
  examId = (await A('saveExam', { title: 'Ngân hàng Toán 10', subject_id: subToan, grade: 10, duration: 45, questions: toanQs, groups: { mc: 10 }, status: 'ready' })).id;
  for (const q of toanQs) await A('dailyPoolAdd', { exam_id: examId, qid: q.id });
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* ---------- Giao diện: không còn "Đề hôm nay" ---------- */
test('menu: không còn route/menu Đề hôm nay; Đề của tôi đúng một lần; địa chỉ cũ chuyển về Hôm nay', () => {
  const app = read('public/js/app.js'), daily = read('public/js/daily.js'), mobile = read('public/js/mobile.js'), teacher = read('public/js/teacher.js');
  assert.ok(!app.includes('D.dailyAdmin'), 'app.js không còn gọi D.dailyAdmin');
  assert.ok(!app.includes('[/^\\/de-hom-nay$/'), 'app.js không còn route /de-hom-nay');
  assert.ok(!app.includes('nav.daily_exam'), 'app.js không còn nav.daily_exam');
  assert.ok(app.includes("if (path === '/de-hom-nay')"), 'app.js có chuyển hướng địa chỉ cũ');
  assert.ok(app.includes("location.hash = link(PATHS.today)"), 'địa chỉ cũ chuyển về Hôm nay');
  const navT = app.match(/t: \[\[.*?\]\],\n/)?.[0] || '';
  assert.ok(navT.length > 0, 'tìm được NAV giáo viên');
  assert.ok(!navT.includes('/de-hom-nay'), 'menu giáo viên không còn /de-hom-nay');
  assert.equal((navT.match(/'\/thu-vien'/g) || []).length, 1, 'Đề của tôi (/thu-vien) đúng một lần trong menu giáo viên');
  const paths = [...navT.matchAll(/\['(\/[^']*)'/g)].map(m => m[1]);
  assert.equal(new Set(paths).size, paths.length, 'menu giáo viên không có hai mục trùng đường dẫn: ' + paths.join(','));
  const navS = app.match(/s: \[\[.*?\]\]/)?.[0] || '';
  assert.ok(!navS.includes('/de-hom-nay'), 'menu học sinh không còn /de-hom-nay');
  const pathsS = [...navS.matchAll(/\['(\/[^']*)'/g)].map(m => m[1]);
  assert.equal(new Set(pathsS).size, pathsS.length, 'menu học sinh không có hai mục trùng đường dẫn');
  assert.ok(!daily.includes('dailyCard') && !daily.includes('calCard') && !daily.includes('dayDialog') && !daily.includes('dailyAdmin') && !daily.includes('startDaily'), 'daily.js không còn thẻ/lịch/hộp thoại/quản trị Đề hôm nay');
  assert.ok(!daily.includes('board_daily') && !daily.includes('do_today_paper') && !daily.includes('explain_daily'), 'daily.js không còn tab Làm đề / nút Làm đề hôm nay');
  assert.ok(daily.includes("let board = 'golden'"), 'Xếp hạng mặc định bảng Chăm học');
  assert.ok(!mobile.includes('de-hom-nay') && !mobile.includes('Đề hôm nay'), 'mobile.js (thanh dưới + Thêm) không còn Đề hôm nay');
  assert.ok(!teacher.includes('de-hom-nay'), 'teacher.js không còn liên kết tới /de-hom-nay');
});

/* ---------- Máy chủ: không tạo bộ đề, không tính chuỗi, dữ liệu cũ còn ---------- */
test('sweep + todayData không tạo bộ đề hôm nay dù ngân hàng còn câu', async () => {
  assert.equal(db.prepare('SELECT count(*) n FROM daily_sets').get().n, 0, 'ban đầu chưa có bộ đề nào');
  for (let i = 0; i < 3; i++) await S('contests'); // mỗi lần gọi đều chạy sweep()
  assert.equal(db.prepare('SELECT count(*) n FROM daily_sets').get().n, 0, 'sweep() không tạo bộ đề');
  const d = await S('todayData');
  assert.equal(d.daily, undefined, 'todayData không còn trả trường daily');
  assert.ok(!d.checklist.some(c => c.key === 'daily'), 'checklist không còn mục daily');
  assert.notEqual(d.nextAction.kind, 'daily', 'nextAction không còn kind daily');
  assert.equal(db.prepare('SELECT count(*) n FROM daily_sets').get().n, 0, 'todayData cũng không tạo bộ đề');
});

test('chuỗi: lượt daily không tính ngày; lượt contest cùng ngày thì tính; ngày cũ đã ghi vẫn giữ', async () => {
  const uid = db.prepare("SELECT id FROM users WHERE username='hs1'").get().id;
  // Ngày hôm qua đã ghi sẵn trong sổ (dữ liệu cũ) — phải còn sau khi tính lại.
  db.prepare('INSERT OR IGNORE INTO streak_days(user_id,day,source,at) VALUES(?,?,?,?)').run(uid, yday, 'attempt', Date.now() - 864e5);
  // Bộ đề + lượt daily hôm nay (trả lời đủ 2/2 câu).
  const setId = randomUUID();
  const content = toanQs.slice(0, 2), answers = {}; for (const q of content) answers[q.id] = { answer: q.answer };
  db.prepare('INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos,shuffle) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(setId, null, null, 0, 'Đề hôm nay cũ', subToan, 10, JSON.stringify(content), JSON.stringify(answers), '{"mc":10}', 0, 1);
  db.prepare('INSERT INTO daily_sets(day,subject_id,grade,set_id,questions,created) VALUES(?,?,?,?,?,?)').run(today, subToan, 10, setId, JSON.stringify(content.map(q => ({ qid: q.id, exam_id: examId }))), Date.now());
  const attId = randomUUID(), nowMs = Date.now();
  const saved = {}; for (const q of content) saved[q.id] = q.answer;
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,saved,ord,score,correct,total,synced) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)").run(attId, setId, uid, 'daily', nowMs - 600000, nowMs - 540000, nowMs, JSON.stringify(saved), JSON.stringify({ q: content.map(q => q.id), o: {} }), 10, 2, 2);
  let s = await S('streak');
  assert.equal(s.studied, false, 'chỉ làm đề hôm nay thì hôm nay chưa tính là đã học');
  assert.equal(s.total, 1, 'tổng ngày học vẫn là 1 (chỉ ngày hôm qua đã ghi)');
  assert.equal(db.prepare('SELECT count(*) n FROM streak_days WHERE user_id=? AND day=?').get(uid, yday).n, 1, 'ngày chuỗi cũ vẫn giữ');
  // Cùng ngày, nộp thêm một bài được giao (kind contest, trả lời đủ) → tính ngày.
  const cSet = randomUUID();
  db.prepare('INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos,shuffle) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(cSet, null, null, 0, 'Bài được giao', subToan, 10, JSON.stringify(content), JSON.stringify(answers), '{"mc":10}', 0, 0);
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,saved,ord,score,correct,total,synced) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)").run(randomUUID(), cSet, uid, 'contest', nowMs - 600000, nowMs - 540000, nowMs, JSON.stringify(saved), JSON.stringify({ q: content.map(q => q.id), o: {} }), 10, 2, 2);
  s = await S('streak');
  assert.equal(s.studied, true, 'nộp bài được giao thì hôm nay tính là đã học');
  assert.equal(s.total, 2, 'tổng ngày học là 2 (hôm qua + hôm nay)');
  assert.equal(db.prepare('SELECT count(*) n FROM streak_days WHERE user_id=? AND day=?').get(uid, yday).n, 1, 'ngày chuỗi cũ vẫn giữ sau khi thêm ngày mới');
});

test('dữ liệu cũ: lượt đề hôm nay cũ vẫn xem được bài làm + kết quả; nhãn lịch sử còn', async () => {
  const uid = db.prepare("SELECT id FROM users WHERE username='hs1'").get().id;
  const setId = db.prepare("SELECT set_id FROM daily_sets LIMIT 1").get().set_id;
  const submittedId = db.prepare("SELECT id FROM attempts WHERE kind='daily' AND submitted IS NOT NULL ORDER BY submitted DESC LIMIT 1").get().id;
  assert.ok(submittedId, 'có lượt daily cũ đã nộp trong DB');
  // Lượt daily cũ chưa nộp → xem được đề (nhãn + câu hỏi) qua API attempt.
  const openId = randomUUID(), nowMs = Date.now();
  const content = JSON.parse(db.prepare('SELECT content FROM sets WHERE id=?').get(setId).content);
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,saved,ord,synced) VALUES(?,?,?,?,?,?,?,?,1)").run(openId, setId, uid, 'daily', nowMs, nowMs + 600000, '{}', JSON.stringify({ q: content.map(q => q.id), o: {} }));
  const att = await S('attempt', { id: openId });
  assert.equal(att.sub, 'Đề hôm nay', 'nhãn bài làm cũ vẫn là Đề hôm nay');
  assert.ok(Array.isArray(att.questions) && att.questions.length === 2, 'xem được câu hỏi bài cũ');
  // Lượt daily cũ đã nộp → xem được điểm qua API result.
  const r = await S('result', { id: submittedId });
  assert.equal(typeof r.score, 'number', 'xem được điểm bài cũ');
  const mine = await S('myResults');
  assert.ok(mine.some(x => x.id === submittedId && x.kind === 'daily'), 'Kết quả của em vẫn liệt kê bài daily cũ');
  assert.equal(db.prepare('SELECT count(*) n FROM daily_sets').get().n, 1, 'bộ đề cũ vẫn còn trong DB');
  const student = read('public/js/student.js');
  assert.ok(student.includes("daily: 'Đề hôm nay'"), 'nhãn kind daily còn để hiển thị lịch sử kết quả');
});

test('teacherToday: không còn thẻ Đề hôm nay; ngày thi THPT sửa được ngay trên trang', async () => {
  const d = await A('teacherToday');
  assert.ok(!('dailyByClass' in d) && !('pool' in d) && !('mostMissed' in d) && !('revealAfter21' in d), 'teacherToday không còn trường daily');
  assert.ok('exam' in d, 'teacherToday vẫn trả ngày thi');
  await admin('setExamDate', { date: '2027-06-11', official: true });
  const d2 = await A('teacherToday');
  assert.equal(d2.exam.date, '2027-06-11');
  assert.equal(d2.exam.official, true);
  const r = await S('rankData', { board: 'golden', period: 'week', scope: 'class' });
  assert.equal(r.board, 'golden', 'Xếp hạng trả bảng Chăm học');
});
