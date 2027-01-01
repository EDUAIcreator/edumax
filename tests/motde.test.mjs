// Mở đề (Bước 2, 28/12): học sinh chỉ thấy 1 đề dù lớp được giao 5 đề.
// Hôm nay phải hiện đủ "Bài được giao (N)", #/ky-thi đủ nhóm, bài đã nộp
// còn lượt vẫn hiện để làm lại. Seed tái dùng từ Bước 1
// (.deploy-motde/scripts/diag-motde.mjs): 5 đề Toán 10 cho 10A1–10A5,
// 3 đề Toán 11 cho 11D2+11D7, 3 đề riêng 11D3, 1 đề Lớp ảo; max_attempts=3.
// Chạy một file một mình: node --test tests/motde.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { randomUUID } from 'node:crypto'; import { DatabaseSync } from 'node:sqlite';
import vi from '../public/i18n/vi.js'; import en from '../public/i18n/en.js';
import { tStr, setLang } from '../public/js/i18n.js';
const PORT = 4400 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-motde-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json().catch(() => ({})); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), GV = client();
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
const mc = (id, n) => ({ id, type: 'mc', text: `Câu ${n}: 1 + 1 bằng mấy?`, options: ['1', '2', '3', '4'], answer: (n - 1) % 4 });
const S = {}; let cls = {}, contestIds = {};
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  const { pass: gvPass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' });
  await loginAs(GV, 'gv.a', gvPass);
  const subToan = (await GV('subjects')).find(s => s.name === 'Toán').id;
  for (const [name, grade] of [['10A1', 10], ['10A2', 10], ['10A3', 10], ['10A4', 10], ['10A5', 10], ['11D2', 11], ['11D3', 11], ['11D7', 11], ['Lớp ảo', 10]])
    cls[name] = (await GV('saveClass', { name, grade })).id;
  const mk = async (rows, classId) => {
    const r = await GV('bulkStudents', { class_id: classId, rows, confirm: true });
    for (const row of r.rows) { const c = client(); await loginAs(c, row.username, row.pass); S[row.username] = { c, id: db.prepare('SELECT id FROM users WHERE username=?').get(row.username).id }; }
    return r.rows;
  };
  await mk([['hs-fresh', 'HS Chưa Làm Gì'], ['hs-done', 'HS Đã Nộp Một'], ['hs-doing', 'HS Đang Làm Dở']], cls['10A1']);
  await mk([['hs-2lop', 'HS Hai Lớp']], cls['10A1']);
  await GV('bulkStudents', { class_id: cls['10A2'], rows: [['hs-2lop', 'HS Hai Lớp']], link: [{ i: 0, id: S['hs-2lop'].id }], confirm: true });
  await mk([['hs-2k', 'HS Hai Khối']], cls['10A1']);
  await GV('bulkStudents', { class_id: cls['11D3'], rows: [['hs-2k', 'HS Hai Khối']], link: [{ i: 0, id: S['hs-2k'].id }], confirm: true });
  await mk([['hs-11d2', 'HS Mười Một D Hai']], cls['11D2']);
  await mk([['hs-11d3', 'HS Mười Một D Ba']], cls['11D3']);
  await mk([['hs-ao', 'HS Lớp Ảo']], cls['Lớp ảo']);
  await mk([['hs-noatt', 'HS Sẽ Rời Lớp']], cls['10A1']);
  const mkExam = async (title, grade) => (await GV('saveExam', { title, subject_id: subToan, grade, duration: 45, questions: Array.from({ length: 10 }, (_, i) => mc(`${title.replace(/\s/g, '')}-c${i + 1}`, i + 1)), groups: { mc: 10 }, status: 'ready' })).id;
  const ex10 = []; for (let i = 1; i <= 5; i++) ex10.push(await mkExam(`Đề 0${i} Toán 10`, 10));
  const ex11 = []; for (let i = 1; i <= 3; i++) ex11.push(await mkExam(`Đề 0${i} Toán 11`, 11));
  const exAo = await mkExam('Đề Lớp Ảo', 10);
  const nowMs = Date.now();
  const mkContest = async (title, examId, classNames, closeAt) => {
    const r = await GV('createContest', { title, sets: [{ exam_id: examId, duration: 45 }], class_ids: classNames.map(n => cls[n]), max_attempts: 3, open_at: null, close_at: closeAt || null, monitor: 'log', reveal: 'after' });
    contestIds[title] = r.id; return r.id;
  };
  for (let i = 0; i < 5; i++) await mkContest(`Đề 0${i + 1} Toán 10`, ex10[i], ['10A1', '10A2', '10A3', '10A4', '10A5'], i === 0 ? nowMs + 2 * 864e5 : null);
  for (let i = 0; i < 3; i++) await mkContest(`Đề 0${i + 1} Toán 11 (11D2+11D7)`, ex11[i], ['11D2', '11D7'], null);
  for (let i = 0; i < 3; i++) await mkContest(`Đề 0${i + 1} Toán 11 (riêng 11D3)`, ex11[i], ['11D3'], null);
  await mkContest('Đề Lớp Ảo', exAo, ['Lớp ảo'], null);
  const setOf = title => db.prepare('SELECT s.id FROM sets s JOIN contests c ON c.id=s.contest_id WHERE c.title=?').get(title).id;
  const ordOf = setId => JSON.stringify({ q: JSON.parse(db.prepare('SELECT content FROM sets WHERE id=?').get(setId).content).map(q => q.id) });
  const insAtt = (user, setId, submitted) => db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,score,correct,total,saved,ord) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(randomUUID(), setId, user, 'contest', nowMs - 36e5, nowMs + 45 * 6e4, submitted, submitted ? 8 : null, submitted ? 8 : null, 10, '{}', ordOf(setId));
  insAtt(S['hs-done'].id, setOf('Đề 01 Toán 10'), nowMs - 18e5);
  insAtt(S['hs-doing'].id, setOf('Đề 02 Toán 10'), null);
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const titles = l => l.map(x => x.title);
const byTitle = (l, t) => l.find(x => x.title === t);

test('Hôm nay + todayData.assigned: 10A1 đủ 5, 11D2 đủ 3, Lớp ảo đủ 1', async () => {
  const cases = [['hs-fresh', 5], ['hs-done', 5], ['hs-doing', 5], ['hs-2lop', 5], ['hs-11d2', 3], ['hs-11d3', 3], ['hs-ao', 1]];
  for (const [u, n] of cases) {
    const h = await S[u].c('home'), td = await S[u].c('todayData'), cs = await S[u].c('contests');
    assert.equal(h.contests.length, n, `${u}: home phải có ${n} bài`);
    assert.equal(td.assigned.length, n, `${u}: todayData.assigned phải có ${n} bài`);
    assert.equal(cs.length, n, `${u}: contests API phải có ${n} bài`);
    assert.deepEqual(titles(td.assigned), titles(h.contests), `${u}: assigned phải khớp home`);
    assert.equal(new Set(h.contests.map(x => x.id)).size, n, `${u}: không trùng kỳ thi`);
  }
});

test('bài đã nộp còn lượt vẫn hiện ở mọi tầng, "Làm lại, còn 2 lượt"', async () => {
  const h = await S['hs-done'].c('home'), d01 = byTitle(h.contests, 'Đề 01 Toán 10');
  assert.ok(d01, 'Đề 01 phải còn trong home sau khi nộp 1 lần');
  assert.equal(d01.mine.done, 1); assert.equal(d01.mine.submitted, 1); assert.equal(d01.attemptsLeft, 2, 'max_attempts=3 trừ 1 lần đã nộp = 2 lượt còn');
  assert.equal(d01.group, 'submitted');
  const td = await S['hs-done'].c('todayData');
  assert.equal(byTitle(td.assigned, 'Đề 01 Toán 10').attemptsLeft, 2);
  assert.equal(td.checklist.find(x => x.key === 'assigned').hint, '4 bài chưa làm xong');
  assert.equal(td.checklist.find(x => x.key === 'assigned').href, '#/ky-thi');
  assert.equal((await S['hs-fresh'].c('todayData')).checklist.find(x => x.key === 'assigned').hint, '5 bài chưa làm xong');
  const ov = await S['hs-done'].c('classOverview', { id: cls['10A1'] });
  assert.equal(ov.due.length, 5, 'trang Lớp: due đủ 5, không slice(0,3)');
  assert.ok(byTitle(ov.due, 'Đề 01 Toán 10'), 'trang Lớp: Đề 01 đã nộp còn lượt vẫn hiện');
  const det = await S['hs-done'].c('classDetail', { id: cls['10A1'] });
  assert.equal(det.contests.length, 5);
  assert.equal(byTitle(det.contests, 'Đề 01 Toán 10').attemptsLeft, 2);
});

test('thứ tự: đang làm dở trước, rồi sắp hết hạn, rồi chưa làm, mới giao trước', async () => {
  const doing = await S['hs-doing'].c('home');
  assert.equal(doing.contests[0].title, 'Đề 02 Toán 10', 'bài đang làm dở lên đầu');
  assert.equal(doing.contests[0].group, 'doing');
  const fresh = await S['hs-fresh'].c('home');
  assert.deepEqual(titles(fresh.contests), ['Đề 01 Toán 10', 'Đề 05 Toán 10', 'Đề 04 Toán 10', 'Đề 03 Toán 10', 'Đề 02 Toán 10'], 'Đề 01 có hạn (+2 ngày) trước, còn lại mới giao trước');
  const td = await S['hs-doing'].c('todayData');
  assert.equal(td.nextAction.kind, 'doing'); assert.equal(td.nextAction.title, 'Đề 02 Toán 10');
  assert.equal((await S['hs-fresh'].c('todayData')).nextAction.title, 'Đề 01 Toán 10');
});

test('mỗi bài đủ thông tin: tên, môn, lớp, thời gian, hạn, lượt còn, trạng thái', async () => {
  const h = await S['hs-fresh'].c('home');
  for (const c of h.contests) {
    assert.equal(c.subject, 'Toán', c.title + ': môn');
    assert.ok((c.class_name || '').includes('10A1'), c.title + ': lớp');
    assert.equal(c.duration, 45, c.title + ': thời gian làm 45 phút');
    assert.ok(Number.isInteger(c.attemptsLeft) && c.attemptsLeft === 3, c.title + ': còn 3 lượt');
    assert.ok(['todo', 'doing', 'submitted', 'soon', 'closed'].includes(c.group), c.title + ': có nhóm');
    assert.equal(c.state, 'open');
  }
  const d01 = byTitle(h.contests, 'Đề 01 Toán 10');
  assert.ok(d01.close_at, 'Đề 01 có hạn đóng'); assert.ok(d01.my_close, 'Đề 01 có hạn theo lớp');
  assert.equal(byTitle(h.contests, 'Đề 02 Toán 10').close_at, null, 'Đề 02 không hạn đóng');
});

test('học sinh 2 lớp thấy đủ bài cả 2 lớp, không trùng; vào lớp sau khi giao vẫn thấy', async () => {
  const h = await S['hs-2k'].c('home');
  assert.equal(h.contests.length, 8, '10A1 (5) + 11D3 (3) = 8');
  assert.equal(new Set(h.contests.map(x => x.id)).size, 8, 'cùng kỳ thi không hiện 2 lần');
  assert.ok(byTitle(h.contests, 'Đề 01 Toán 10') && byTitle(h.contests, 'Đề 01 Toán 11 (riêng 11D3)'));
  // Học sinh tạo sau khi đã giao bài vẫn thấy đủ 5 bài đang mở của lớp.
  const r = await GV('bulkStudents', { class_id: cls['10A1'], rows: [['hs-muon', 'HS Vào Muộn']], confirm: true });
  const c = client(); await loginAs(c, r.rows[0].username, r.rows[0].pass);
  assert.equal((await c('home')).contests.length, 5, 'vào lớp sau khi giao vẫn thấy 5 bài');
});

test('ranh giới quyền: không thấy bài lớp khác, kể cả gọi thẳng API', async () => {
  const h = await S['hs-11d3'].c('home');
  assert.ok(!JSON.stringify(h).includes('Toán 10'), 'hs-11d3 không thấy đề Toán 10');
  assert.equal((await S['hs-11d3'].c('contests')).length, 3);
  const ao = await S['hs-ao'].c('home');
  assert.equal(ao.contests.length, 1); assert.equal(ao.contests[0].title, 'Đề Lớp Ảo');
  // Bài bị bớt lớp thì biến mất ở lớp đó (học sinh chưa làm bài nào ở lớp).
  await GV('removeMember', { class_id: cls['10A1'], user_id: S['hs-noatt'].id });
  assert.equal((await S['hs-noatt'].c('home')).contests.length, 0, 'rời lớp thì hết bài của lớp đó');
  assert.equal((await S['hs-noatt'].c('contests')).length, 0);
});

test('nhóm Sắp mở / Đã đóng trên #/ky-thi; bài đóng không vào Hôm nay', async () => {
  const nowMs = Date.now();
  const subToan = (await GV('subjects')).find(s => s.name === 'Toán').id;
  const exSoon = (await GV('saveExam', { title: 'Đề Sắp Mở', subject_id: subToan, grade: 10, duration: 45, questions: Array.from({ length: 10 }, (_, i) => mc(`soon-c${i + 1}`, i + 1)), groups: { mc: 10 }, status: 'ready' })).id;
  await GV('createContest', { title: 'Đề Sắp Mở Toán 10', sets: [{ exam_id: exSoon, duration: 45 }], class_ids: [cls['10A1']], max_attempts: 3, open_at: nowMs + 864e5, close_at: null, monitor: 'log', reveal: 'after' });
  const cs = await S['hs-fresh'].c('contests');
  assert.equal(cs.length, 6, 'thêm 1 bài sắp mở');
  assert.equal(byTitle(cs, 'Đề Sắp Mở Toán 10').group, 'soon');
  assert.equal(byTitle(cs, 'Đề Sắp Mở Toán 10').state, 'soon');
  assert.equal((await S['hs-fresh'].c('home')).contests.length, 6, 'bài sắp mở vẫn nằm trong danh sách được giao');
  // Bài đã đóng: gieo thẳng qua DB (createContest không cho hạn đóng quá khứ).
  const cid = randomUUID();
  db.prepare('INSERT INTO contests(id,owner,title,class_id,code,open_at,close_at,max_attempts,shuffle,monitor,reveal,closed,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(cid, db.prepare("SELECT id FROM users WHERE username='gv.a'").get().id, 'Đề Đã Đóng Toán 10', cls['10A1'], 'CLOSED1', nowMs - 2 * 864e5, nowMs - 864e5, 3, 0, 'log', 'after', nowMs - 864e5, nowMs - 2 * 864e5);
  db.prepare('INSERT INTO contest_classes(contest_id,class_id,open_at,close_at) VALUES(?,?,?,?)').run(cid, cls['10A1'], null, null);
  db.prepare('INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos,shuffle) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(randomUUID(), cid, exSoon, 0, 'Bộ đề đã đóng', subToan, 45, '[]', '{}', '{}', 0, 0);
  const cs2 = await S['hs-fresh'].c('contests');
  assert.equal(cs2.length, 7);
  assert.equal(byTitle(cs2, 'Đề Đã Đóng Toán 10').group, 'closed');
  assert.equal((await S['hs-fresh'].c('home')).contests.length, 6, 'bài đã đóng không vào Hôm nay');
  assert.equal((await S['hs-fresh'].c('todayData')).assigned.length, 6);
});

test('guard syncMistakes: attempt có ord NULL không làm sập home/mistakes', async () => {
  const r = await GV('bulkStudents', { class_id: cls['10A1'], rows: [['hs-ord', 'HS Ord Null']], confirm: true });
  const c = client(); await loginAs(c, r.rows[0].username, r.rows[0].pass);
  const uid = db.prepare('SELECT id FROM users WHERE username=?').get('hs-ord').id;
  const setId = db.prepare("SELECT s.id FROM sets s JOIN contests c ON c.id=s.contest_id WHERE c.title='Đề 03 Toán 10'").get().id;
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,submitted,score,correct,total,saved,ord) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(randomUUID(), setId, uid, 'contest', Date.now() - 36e5, Date.now(), Date.now() - 18e5, 8, 8, 10, '{}', null);
  const h = await c('home'); assert.equal(h.contests.length, 6, 'home vẫn trả đủ bài (5 mở + 1 sắp mở)');
  const m = await c('mistakes'); assert.ok(Array.isArray(m.list), 'mistakes vẫn trả danh sách');
});

test('i18n: khóa mới đủ VI+EN, tStr trả chuỗi (không hiện tên khóa)', async () => {
  const keys = ['daily.bai_duoc_giao', 'daily.han_nop', 'daily.khong_han_dong', 'teacher.con_luot_one', 'teacher.con_luot_other', 'teacher.lam_bai', 'teacher.lam_lai', 'teacher.lam_lai_con_one', 'teacher.lam_lai_con_other', 'teacher.nhom_chua_lam', 'teacher.nhom_da_dong', 'teacher.nhom_da_nop', 'teacher.nhom_dang_lam', 'teacher.nhom_sap_mo', 'teacher.xem_ket_qua'];
  for (const k of keys) { assert.ok(k in vi, 'thiếu VI ' + k); assert.ok(k in en, 'thiếu EN ' + k); }
  await setLang('vi');
  assert.equal(tStr('daily.bai_duoc_giao', { count: 5 }), 'Bài được giao (5)');
  assert.equal(tStr('teacher.lam_lai_con', { count: 2 }), 'Làm lại, còn 2 lượt');
  assert.equal(tStr('teacher.con_luot', { count: 1 }), 'Còn 1 lượt');
  await setLang('en');
  assert.equal(tStr('daily.bai_duoc_giao', { count: 5 }), 'Assigned work (5)');
  assert.equal(tStr('teacher.lam_lai_con', { count: 2 }), 'Retry, 2 attempts left');
  assert.equal(tStr('teacher.con_luot', { count: 1 }), '1 attempt left');
  await setLang('vi');
});

test('phiên bản mới 2026.12.30-chamhangloat.1', () => {
  const mob = readFileSync(join(process.cwd(), 'public/js/mobile.js'), 'utf8');
  assert.ok(mob.includes("APP_VERSION = '2026.12.30-chamhangloat.1'"));
  const idx = readFileSync(join(process.cwd(), 'public/index.html'), 'utf8');
  assert.equal((idx.match(/\?v=20261230-chamhangloat1/g) || []).length, 5, 'đủ 5 asset ?v= mới');
});
