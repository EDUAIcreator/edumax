// Mở đề (Bước 3+4, 28/12): cập nhật nhanh + giáo viên dễ kiểm tra.
// - Bước 3: máy chủ giữ số phiên bản dữ liệu từng lớp (class_versions);
//   trình duyệt hỏi `sync` định kỳ, chỉ tải lại khi số đổi; mất mạng hiện
//   "Đang dùng dữ liệu lúc HH:MM" + "Thử lại"; bản web mới hiện "Có bản cập
//   nhật" + nút tải lại; API cá nhân no-store; sw.js không cache.
// - Bước 4: "Xem như học sinh" dùng đúng hàm studentOpenContests (chỉ đọc,
//   không tạo lượt, không lộ đáp án); giao bài xong trả số lớp + số học sinh
//   thật nhìn thấy.
// Seed tái dùng từ motde.test.mjs (Bước 1+2): 5 đề Toán 10 cho 10A1–10A5,
// 3 đề Toán 11 cho 11D2+11D7, 3 đề riêng 11D3, 1 đề Lớp ảo; max_attempts=3.
// Chạy một file một mình: node --test tests/motde34.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { randomUUID } from 'node:crypto'; import { DatabaseSync } from 'node:sqlite';
import vi from '../public/i18n/vi.js'; import en from '../public/i18n/en.js';
import { tStr, setLang } from '../public/js/i18n.js';
const PORT = 4500 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-motde34-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json().catch(() => ({})); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), GV = client(), GV2 = client();
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
const mc = (id, n) => ({ id, type: 'mc', text: `Câu ${n}: 1 + 1 bằng mấy?`, options: ['1', '2', '3', '4'], answer: (n - 1) % 4 });
const S = {}; let cls = {}, contestIds = {}, gv2Cls;
const verOf = async (c, classId) => (await c('sync')).v[classId];
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  const { pass: gvPass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' });
  await loginAs(GV, 'gv.a', gvPass);
  const { pass: gv2Pass } = await admin('createUser', { username: 'gv.b', name: 'GV B', role: 'teacher' });
  await loginAs(GV2, 'gv.b', gv2Pass);
  const subToan = (await GV('subjects')).find(s => s.name === 'Toán').id;
  for (const [name, grade] of [['10A1', 10], ['10A2', 10], ['10A3', 10], ['10A4', 10], ['10A5', 10], ['11D2', 11], ['11D3', 11], ['11D7', 11], ['Lớp ảo', 10]])
    cls[name] = (await GV('saveClass', { name, grade })).id;
  gv2Cls = (await GV2('saveClass', { name: '11D9', grade: 11 })).id;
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
const distinctStudents = ids => db.prepare(`SELECT count(DISTINCT user_id) n FROM members WHERE class_id IN (${ids.map(() => '?').join(',')}) AND status='active'`).get(...ids).n;

test('sync: chỉ nhận phiên bản lớp của mình; quản trị không có lớp', async () => {
  const sFresh = await S['hs-fresh'].c('sync');
  assert.ok(sFresh.v[cls['10A1']] >= 0, 'hs-fresh nhận phiên bản 10A1');
  assert.ok(!(cls['11D3'] in sFresh.v), 'hs-fresh không nhận phiên bản 11D3');
  assert.ok(!(cls['Lớp ảo'] in sFresh.v), 'hs-fresh không nhận phiên bản Lớp ảo');
  assert.ok(typeof sFresh.app === 'string' && sFresh.app.length > 0, 'sync trả phiên bản web');
  assert.equal(sFresh.app, '2026.12.30-chamhangloat.1', 'phiên bản web phải là chamhangloat.1');
  const s11d3 = await S['hs-11d3'].c('sync');
  assert.ok(!(cls['10A1'] in s11d3.v), 'hs-11d3 không nhận phiên bản 10A1');
  assert.ok(s11d3.v[cls['11D3']] >= 0);
  assert.deepEqual((await admin('sync')).v, {}, 'quản trị không có lớp nên v rỗng');
  const g = await GV('sync');
  assert.ok(g.v[cls['10A1']] >= 0 && g.v[cls['11D3']] >= 0, 'giáo viên nhận lớp mình phụ trách');
  assert.ok(!(gv2Cls in g.v), 'giáo viên không nhận lớp của giáo viên khác');
});

test('bump: giao/sửa/bớt lớp/đóng/xóa tăng phiên bản đúng lớp', async () => {
  const exId = db.prepare("SELECT id FROM exams WHERE title='Đề 01 Toán 10'").get().id;
  const v10A1_0 = await verOf(S['hs-fresh'].c, cls['10A1']);
  const v10A2_0 = await verOf(S['hs-2lop'].c, cls['10A2']);
  const v11D3_0 = await verOf(S['hs-11d3'].c, cls['11D3']);
  // Giao thêm 1 đề chỉ cho 10A1.
  const r = await GV('createContest', { title: 'Đề Bump', sets: [{ exam_id: exId, duration: 45 }], class_ids: [cls['10A1']], max_attempts: 3, open_at: null, close_at: null, monitor: 'log', reveal: 'after' });
  assert.equal(await verOf(S['hs-fresh'].c, cls['10A1']), v10A1_0 + 1, 'giao bài tăng phiên bản 10A1 đúng 1');
  assert.equal(await verOf(S['hs-2lop'].c, cls['10A2']), v10A2_0, 'giao cho 10A1 không tăng phiên bản 10A2');
  // Sửa kỳ thi.
  await GV('updateContest', { id: r.id, title: 'Đề Bump (đã sửa)', open_at: null, close_at: null, max_attempts: 3, monitor: 'log', reveal: 'after' });
  assert.equal(await verOf(S['hs-fresh'].c, cls['10A1']), v10A1_0 + 2, 'sửa kỳ thi tăng phiên bản');
  // Thêm lớp 10A2 vào kỳ thi: cả 2 lớp cùng tăng.
  await GV('setContestClasses', { id: r.id, classes: [{ class_id: cls['10A1'] }, { class_id: cls['10A2'] }] });
  assert.equal(await verOf(S['hs-fresh'].c, cls['10A1']), v10A1_0 + 3, 'thêm lớp tăng phiên bản lớp cũ');
  assert.equal(await verOf(S['hs-2lop'].c, cls['10A2']), v10A2_0 + 1, 'thêm lớp tăng phiên bản lớp mới');
  // Đóng riêng cho 10A2: chỉ 10A2 tăng.
  await GV('closeContest', { id: r.id, class_id: cls['10A2'] });
  assert.equal(await verOf(S['hs-2lop'].c, cls['10A2']), v10A2_0 + 2, 'đóng riêng lớp tăng phiên bản lớp đó');
  assert.equal(await verOf(S['hs-fresh'].c, cls['10A1']), v10A1_0 + 3, 'đóng riêng 10A2 không tăng 10A1');
  // Xóa kỳ thi: cả 2 lớp đều tăng.
  await GV('deleteContest', { id: r.id });
  assert.equal(await verOf(S['hs-fresh'].c, cls['10A1']), v10A1_0 + 4, 'xóa kỳ thi tăng phiên bản');
  assert.equal(await verOf(S['hs-2lop'].c, cls['10A2']), v10A2_0 + 3, 'xóa kỳ thi tăng phiên bản lớp còn lại');
  assert.equal(await verOf(S['hs-11d3'].c, cls['11D3']), v11D3_0, 'lớp không liên quan không tăng');
});

test('bump: thi bù + bài ôn thêm + tự luận mở/đóng tăng phiên bản; tạo nháp tự luận không tăng', async () => {
  const parentId = contestIds['Đề 01 Toán 10'];
  const v0 = await verOf(S['hs-fresh'].c, cls['10A1']);
  // Thi bù cho 1 học sinh của 10A1.
  const mk = await GV('createMakeup', { parent_id: parentId, title: 'Thi bù test', student_ids: [S['hs-fresh'].id], max_attempts: 1 });
  assert.ok(mk.id);
  assert.equal(await verOf(S['hs-fresh'].c, cls['10A1']), v0 + 1, 'tạo thi bù tăng phiên bản lớp của kỳ thi gốc');
  // Bài ôn thêm cho 1 học sinh của 10A1 (cần cây kiến thức).
  const subToan = (await GV('subjects')).find(s => s.name === 'Toán').id;
  const topic = (await GV('kSaveTopic', { subject_id: subToan, grade: 10, name: 'Ôn thêm test' })).id;
  const req = (await GV('kSaveReq', { topic_id: topic, name: 'Yêu cầu ôn thêm test' })).id;
  const exId = db.prepare("SELECT id FROM exams WHERE title='Đề 01 Toán 10'").get().id;
  const rem = await GV('kAssignRemedial', { class_id: cls['10A1'], req_id: req, exam_id: exId, student_ids: [S['hs-fresh'].id] });
  assert.ok(rem.id);
  assert.equal(await verOf(S['hs-fresh'].c, cls['10A1']), v0 + 2, 'giao bài ôn thêm tăng phiên bản');
  // Tự luận: tạo nháp không tăng; mở tăng 1; đóng tăng 1.
  const essayId = randomUUID();
  db.prepare('INSERT INTO essays(id,owner,class_id,title,due,questions,created) VALUES(?,?,?,?,?,?,?)')
    .run(essayId, db.prepare("SELECT id FROM users WHERE username='gv.a'").get().id, cls['10A1'], 'Tự luận test', null, '[]', Date.now());
  assert.equal(await verOf(S['hs-fresh'].c, cls['10A1']), v0 + 2, 'tạo nháp tự luận chưa mở thì không tăng phiên bản');
  await GV('essayAction', { id: essayId, do: 'open' });
  assert.equal(await verOf(S['hs-fresh'].c, cls['10A1']), v0 + 3, 'mở tự luận tăng phiên bản');
  await GV('essayAction', { id: essayId, do: 'close' });
  assert.equal(await verOf(S['hs-fresh'].c, cls['10A1']), v0 + 4, 'đóng tự luận tăng phiên bản');
});

test('rời/vào lớp đổi danh sách sync mà không cần bump', async () => {
  const before = await S['hs-noatt'].c('sync');
  assert.ok(cls['10A1'] in before.v, 'trước khi rời lớp, sync có 10A1');
  await GV('removeMember', { class_id: cls['10A1'], user_id: S['hs-noatt'].id });
  const afterLeave = await S['hs-noatt'].c('sync');
  assert.ok(!(cls['10A1'] in afterLeave.v), 'rời lớp thì sync không còn 10A1 (màn hình tự tải lại vì danh sách đổi)');
  assert.equal((await S['hs-noatt'].c('home')).contests.length, 0);
  const r = await GV('addMembers', { class_id: cls['10A1'], names: [db.prepare('SELECT username FROM users WHERE id=?').get(S['hs-noatt'].id).username] });
  assert.equal(r.ok, 1);
  const afterJoin = await S['hs-noatt'].c('sync');
  assert.ok(cls['10A1'] in afterJoin.v, 'vào lại lớp thì sync lại có 10A1');
  assert.equal((await S['hs-noatt'].c('home')).contests.length, 5, 'vào lại lớp thì thấy đủ 5 bài');
});

test('previewAsStudent: khớp đúng danh sách học sinh thật, không tạo lượt, không lộ đáp án', async () => {
  // hs-2lop (10A1+10A2, chưa làm bài nào, không nằm trong danh sách thi bù/
  // bài ôn thêm của hs-fresh) là mốc so sánh đúng nhất với bản xem trước.
  const home = await S['hs-2lop'].c('home');
  const pv = await GV('previewAsStudent', { class_id: cls['10A1'] });
  assert.equal(pv.class_name, '10A1');
  assert.equal(pv.students, distinctStudents([cls['10A1']]), 'số học sinh của lớp phải khớp DB');
  assert.deepEqual(titles(pv.contests), titles(home.contests), 'bản xem trước phải cùng tên + cùng thứ tự với học sinh thật');
  for (const c of pv.contests) {
    const h = home.contests.find(x => x.id === c.id);
    assert.equal(c.my_close, h.my_close, c.title + ': hạn theo lớp phải khớp');
    assert.equal(c.state, h.state, c.title + ': trạng thái phải khớp');
    assert.equal(c.attemptsLeft, h.attemptsLeft, c.title + ': lượt còn phải khớp');
    assert.equal(c.group, h.group, c.title + ': nhóm phải khớp');
  }
  const attBefore = db.prepare("SELECT count(*) n FROM attempts WHERE user_id=(SELECT id FROM users WHERE username='gv.a')").get().n;
  const totalBefore = db.prepare('SELECT count(*) n FROM attempts').get().n;
  await GV('previewAsStudent', { class_id: cls['10A1'] });
  assert.equal(db.prepare("SELECT count(*) n FROM attempts WHERE user_id=(SELECT id FROM users WHERE username='gv.a')").get().n, attBefore, 'xem trước không tạo lượt làm bài cho giáo viên');
  assert.equal(db.prepare('SELECT count(*) n FROM attempts').get().n, totalBefore, 'xem trước không tạo lượt làm bài nào');
  const s = JSON.stringify(pv);
  assert.ok(!s.includes('"answers"'), 'bản xem trước không chứa đáp án');
  assert.ok(!s.includes('1 + 1 bằng mấy?'), 'bản xem trước không chứa nội dung câu hỏi');
  assert.ok(!s.includes('"content"'), 'bản xem trước không chứa nội dung bộ đề');
});

test('previewAsStudent: giờ riêng từng lớp', async () => {
  const nowMs = Date.now();
  const exId = db.prepare("SELECT id FROM exams WHERE title='Đề 02 Toán 10'").get().id;
  const r = await GV('createContest', { title: 'Đề Giờ Riêng', sets: [{ exam_id: exId, duration: 45 }], class_ids: [cls['10A1'], cls['10A2']], class_times: [{ class_id: cls['10A1'], open_at: null, close_at: nowMs + 36e5 }, { class_id: cls['10A2'], open_at: null, close_at: nowMs + 5 * 864e5 }], max_attempts: 3, open_at: null, close_at: null, monitor: 'log', reveal: 'after' });
  const pv1 = await GV('previewAsStudent', { class_id: cls['10A1'] });
  const pv2 = await GV('previewAsStudent', { class_id: cls['10A2'] });
  const c1 = pv1.contests.find(x => x.id === r.id), c2 = pv2.contests.find(x => x.id === r.id);
  assert.ok(c1 && c2, 'đề giờ riêng phải hiện ở cả 2 bản xem trước');
  assert.ok(Math.abs(c1.my_close - (nowMs + 36e5)) < 60000, 'xem trước 10A1 thấy hạn +1 giờ');
  assert.ok(Math.abs(c2.my_close - (nowMs + 5 * 864e5)) < 60000, 'xem trước 10A2 thấy hạn +5 ngày');
  // Học sinh 2 lớp thấy hạn muộn nhất (5 ngày), không phải hạn của 10A1.
  const home2 = await S['hs-2lop'].c('home');
  const h = home2.contests.find(x => x.id === r.id);
  assert.ok(Math.abs(h.my_close - (nowMs + 5 * 864e5)) < 60000, 'học sinh 2 lớp thấy hạn muộn nhất');
});

test('previewAsStudent: quyền — học sinh bị chặn, giáo viên lớp khác bị chặn, quản trị xem được', async () => {
  await S['hs-fresh'].c('previewAsStudent', { class_id: cls['10A1'] }, { err: true });
  assert.ok(S['hs-fresh'].c.status >= 400, 'học sinh gọi previewAsStudent phải bị chặn, được ' + S['hs-fresh'].c.status);
  await GV2('previewAsStudent', { class_id: cls['10A1'] }, { err: true });
  assert.ok(GV2.status >= 400, 'giáo viên lớp khác gọi previewAsStudent phải bị chặn, được ' + GV2.status);
  const pv = await admin('previewAsStudent', { class_id: cls['10A1'] });
  assert.equal(pv.class_name, '10A1', 'quản trị xem trước được mọi lớp');
  await GV('previewAsStudent', { class_id: 'khong-co' }, { err: true });
  assert.ok(GV.status >= 400, 'lớp không tồn tại phải bị chặn');
});

test('createContest/setContestClasses trả số lớp + số học sinh thật (học sinh 2 lớp đếm 1 lần)', async () => {
  const exId = db.prepare("SELECT id FROM exams WHERE title='Đề 03 Toán 10'").get().id;
  const ids5 = [cls['10A1'], cls['10A2'], cls['10A3'], cls['10A4'], cls['10A5']];
  const r = await GV('createContest', { title: 'Đề Đếm HS', sets: [{ exam_id: exId, duration: 45 }], class_ids: ids5, max_attempts: 3, open_at: null, close_at: null, monitor: 'log', reveal: 'after' });
  assert.equal(r.classes, 5, 'giao cho 5 lớp');
  assert.equal(r.students, distinctStudents(ids5), 'số học sinh phải bằng số đếm DISTINCT trong DB');
  assert.equal(r.students, 6, '10A1 có 6 em; hs-2lop ở cả 10A1+10A2 chỉ đếm 1 lần; 10A3/10A4/10A5 chưa có học sinh');
  // Bớt/đổi lớp: số học sinh tính lại theo danh sách mới.
  const r2 = await GV('setContestClasses', { id: r.id, classes: [{ class_id: cls['10A1'] }, { class_id: cls['11D2'] }] });
  assert.deepEqual(r2.classes, [cls['10A1'], cls['11D2']]);
  assert.equal(r2.students, distinctStudents([cls['10A1'], cls['11D2']]), 'đổi lớp xong số học sinh tính lại đúng');
});

test('200 học sinh cùng mở Hôm nay + sync: không lỗi, báo thời gian phản hồi', async () => {
  const clients = Object.values(S).map(s => s.c);
  const timeIt = async (fn, n) => {
    const times = [], t0 = Date.now();
    await Promise.all(Array.from({ length: n }, (_, i) => (async () => { const c = clients[i % clients.length]; const s = Date.now(); await fn(c); times.push(Date.now() - s); })()));
    times.sort((a, b) => a - b);
    return { total: Date.now() - t0, p50: times[Math.floor(times.length / 2)], p95: times[Math.floor(times.length * 0.95)], max: times[times.length - 1] };
  };
  const home = await timeIt(c => c('home'), 200);
  console.log(`200× home: tổng ${home.total}ms, p50 ${home.p50}ms, p95 ${home.p95}ms, max ${home.max}ms`);
  assert.ok(home.max < 10000, 'một lần mở Hôm nay không quá 10 giây, max=' + home.max + 'ms');
  const sync = await timeIt(c => c('sync'), 200);
  console.log(`200× sync: tổng ${sync.total}ms, p50 ${sync.p50}ms, p95 ${sync.p95}ms, max ${sync.max}ms`);
  assert.ok(sync.max < 10000, 'một lần sync không quá 10 giây, max=' + sync.max + 'ms');
});

test('no-store cho API cá nhân; service worker không lưu danh sách bài/điểm/thông báo', async () => {
  // Đăng nhập thô để lấy cookie (client() không lộ cookie ra ngoài).
  const lr = await fetch(`${B}/api/login`, { method: 'POST', headers: { 'X-EduMax': '1', 'content-type': 'application/json' }, body: JSON.stringify({ username: 'hs-fresh', pass: P }) });
  const cookie = lr.headers.get('set-cookie').split(';')[0];
  for (const n of ['home', 'sync', 'contests', 'todayData']) {
    const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie }, body: '{}' });
    assert.equal(r.status, 200, n + ' phải 200');
    assert.equal(r.headers.get('cache-control'), 'no-store', n + ' phải no-store, được ' + r.headers.get('cache-control'));
  }
  const js = await fetch(`${B}/js/sync.js?v=20261230-chamhangloat1`);
  assert.equal(js.status, 200, 'sync.js phải 200');
  assert.ok((js.headers.get('cache-control') || '').includes('no-cache'), 'file JS phải no-cache');
  const sw = readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8');
  assert.ok(!sw.includes("addEventListener('fetch'"), 'sw.js không được có fetch handler');
  assert.ok(!sw.includes('caches.'), 'sw.js không được dùng Cache API');
  assert.ok(!sw.includes('cache.add') && !sw.includes('cache.put'), 'sw.js không được ghi cache');
});

test('i18n: khóa mới đủ VI+EN, tStr trả chuỗi (không hiện tên khóa)', async () => {
  const keys = ['sync.offline_data', 'sync.reload', 'sync.update_available', 'teacher.da_giao_cho', 'teacher.xem_nhu_hoc_sinh', 'teacher.xem_truoc_ghi_chu', 'teacher.xem_truoc_trong'];
  for (const k of keys) { assert.ok(k in vi, 'thiếu VI ' + k); assert.ok(k in en, 'thiếu EN ' + k); }
  await setLang('vi');
  assert.equal(tStr('sync.offline_data', { time: '13:40' }), 'Đang dùng dữ liệu lúc 13:40');
  assert.equal(tStr('sync.update_available'), 'Có bản cập nhật');
  assert.equal(tStr('sync.reload'), 'Tải lại');
  assert.equal(tStr('teacher.da_giao_cho', { classes: 5, students: 235 }), 'Đã giao cho 5 lớp, 235 học sinh nhìn thấy');
  assert.equal(tStr('teacher.xem_nhu_hoc_sinh'), 'Xem như học sinh');
  assert.equal(tStr('teacher.xem_truoc_ghi_chu'), 'Chỉ xem — không tạo lượt làm bài, không hiện đáp án.');
  assert.equal(tStr('teacher.xem_truoc_trong'), 'Học sinh của lớp này chưa thấy bài nào đang mở.');
  await setLang('en');
  assert.equal(tStr('sync.offline_data', { time: '13:40' }), 'Showing data from 13:40');
  assert.equal(tStr('sync.update_available'), "There's an update");
  assert.equal(tStr('sync.reload'), 'Reload');
  assert.equal(tStr('teacher.da_giao_cho', { classes: 5, students: 235 }), 'Assigned to 5 classes, 235 students can see it');
  assert.equal(tStr('teacher.xem_nhu_hoc_sinh'), 'View as student');
  assert.equal(tStr('teacher.xem_truoc_ghi_chu'), 'View only — no attempt is created and no answers are shown.');
  assert.equal(tStr('teacher.xem_truoc_trong'), 'No open work is visible to students of this class yet.');
  await setLang('vi');
});

test('phiên bản mới 2026.12.30-chamhangloat.1', () => {
  const mob = readFileSync(join(process.cwd(), 'public/js/mobile.js'), 'utf8');
  assert.ok(mob.includes("APP_VERSION = '2026.12.30-chamhangloat.1'"));
  const idx = readFileSync(join(process.cwd(), 'public/index.html'), 'utf8');
  assert.equal((idx.match(/\?v=20261230-chamhangloat1/g) || []).length, 5, 'đủ 5 asset ?v= mới');
});
