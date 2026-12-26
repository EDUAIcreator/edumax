// Kiểm thử Phần A: giao cho nhiều lớp (giờ riêng từng lớp, thêm/bớt lớp,
// đóng từng lớp, công bố khi tất cả các lớp đã đóng, migration class_id cũ).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4400 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-mcs-')); let srv, db;
const waitUp = (s, label) => Promise.race([new Promise(r => s.stdout.on('data', d => /đang chạy/.test(d) && r())), new Promise((_, rej) => { s.on('exit', (c) => rej(new Error(label + ' thoát trước khi sẵn sàng, mã ' + c))); setTimeout(() => rej(new Error(label + ' không sẵn sàng sau 15 giây')), 15000); })]);
const client = (base = B) => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${base}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(base + p, { headers: { cookie: c } }); f.text = async p => (await f.get(p)).text(); return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client(), s1 = client(), s2 = client(), s3 = client(), s4 = client(), s5 = client(), s6 = client(), s7 = client();
let cA1, cA2, cA3, cB1, cA4, ex, con, u1, u2, u3, u4, u5, u6, u7;
const spawnSrv = () => spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
before(async () => { srv = spawnSrv(); await waitUp(srv, 'máy chủ test'); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const Q = [1, 2, 3].map(i => ({ type: 'mc', text: 'Câu ' + i, options: ['a', 'b', 'c', 'd'], answer: i, explain: 'x' }));
const G = { mc: 10 };
const restart = async () => {
  db.close(); srv.kill(); await new Promise(r => srv.on('exit', r));
  srv = spawnSrv(); await waitUp(srv, 'máy chủ khởi động lại');
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  for (const [c, n] of [[admin, 'admin'], [A, 'gv.a'], [Bt, 'gv.b'], [s1, 'hs.mot'], [s2, 'hs.hai'], [s3, 'hs.ba'], [s4, 'hs.bon'], [s5, 'hs.nam'], [s6, 'hs.sau'], [s7, 'hs.bay']]) await c('login', { username: n, pass: n === 'admin' ? P + '1' : P });
};
test('chuẩn bị: 2 giáo viên, 4 lớp, 7 học sinh (1 em học 2 lớp), 1 đề', async () => {
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await c('login', { username: n, pass }); await c('changePassword', { old: pass, pass: P }); }
  cA1 = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  cA2 = (await A('saveClass', { name: '10A2', grade: 10 })).id;
  cA3 = (await A('saveClass', { name: '10A3', grade: 10 })).id;
  cB1 = (await Bt('saveClass', { name: '10B1', grade: 10 })).id;
  const codes = {};
  for (const id of [cA1, cA2, cA3, cB1]) codes[id] = (await (id === cB1 ? Bt : A)('classDetail', { id })).code;
  const reg = async (c, u, code) => { await c('register', { username: u, name: 'HS ' + u, pass: P, code }); await c('login', { username: u, pass: P }); return (await c('me')).id; };
  u1 = await reg(s1, 'hs.mot', codes[cA1]); u2 = await reg(s2, 'hs.hai', codes[cA1]); u3 = await reg(s3, 'hs.ba', codes[cA2]); u4 = await reg(s4, 'hs.bon', codes[cA3]); u5 = await reg(s5, 'hs.nam', codes[cB1]);
  await s6('register', { username: 'hs.sau', name: 'HS sau', pass: P }); await admin('setUserStatus', { id: (await admin('users')).find(x => x.username === 'hs.sau').id, status: 'active' }); await s6('login', { username: 'hs.sau', pass: P }); u6 = (await s6('me')).id;
  for (const [cid, uid] of [[cA1, u1], [cA1, u2], [cA2, u3], [cA3, u4], [cB1, u5]]) await (cid === cB1 ? Bt : A)('approveMember', { class_id: cid, user_id: uid, ok: true });
  await A('addMembers', { class_id: cA2, names: ['hs.mot'] }); // s1 học cả 10A1 và 10A2
  const sid = (await A('subjects')).find(s => s.name === 'Tin học').id;
  ex = (await A('saveExam', { title: 'Đề KT', subject_id: sid, grade: 10, duration: 30, questions: Q, groups: G, status: 'ready' })).id;
});
test('xem trước: em học nhiều lớp chỉ đếm một lần; tạo kỳ thi 3 lớp giờ khác nhau', async () => {
  const t = Date.now(), H = 36e5;
  const pv = await A('contestPreview', { class_ids: [cA1, cA2, cA3] });
  assert.equal(pv.total, 4, '10A1(2) + 10A2(2: s1,s3) + 10A3(1) = 4 riêng biệt, s1 chỉ đếm một lần');
  assert.equal(pv.text, 'Giao cho 3 lớp, 4 học sinh');
  assert.deepEqual(pv.classes.map(c => c.students), [2, 2, 1]);
  await A.no('createContest', { title: 'X', class_ids: [cA1], class_times: [{ class_id: cA1, open_at: t + H, close_at: t }], sets: [{ exam_id: ex }], max_attempts: 1, monitor: 'none', reveal: 'after' });
  await A.no('createContest', { title: 'X', class_ids: [cA1], class_times: [{ class_id: cA2, open_at: t, close_at: t + H }], sets: [{ exam_id: ex }], max_attempts: 1, monitor: 'none', reveal: 'after' });
  con = (await A('createContest', {
    title: 'KT 3 lớp', class_ids: [cA1, cA2, cA3], sets: [{ exam_id: ex }], max_attempts: 5, monitor: 'none', reveal: 'after',
    open_at: t - H, close_at: t + 4 * H,
    class_times: [
      { class_id: cA1, open_at: t - H, close_at: t + 20 * 6e4 },
      { class_id: cA2, open_at: t - H, close_at: t + 3 * H },
      { class_id: cA3, open_at: t + H, close_at: t + 4 * H },
    ],
  })).id;
  const rows = db.prepare('SELECT class_id,open_at,close_at FROM contest_classes WHERE contest_id=? ORDER BY class_id').all(con);
  assert.equal(rows.length, 3);
  assert.equal(rows.find(r => r.class_id === cA1).close_at, t + 20 * 6e4);
  assert.equal(rows.find(r => r.class_id === cA3).open_at, t + H);
  const cc = await A('contestClasses', { id: con });
  assert.deepEqual(cc.classes.map(c => c.state), ['open', 'open', 'soon']);
});
test('học sinh hai lớp: bài hiện một lần, một bộ lượt làm, hạn theo lớp đang mở muộn nhất', async () => {
  const t = Date.now();
  const list = await s1('contests');
  assert.equal(list.filter(c => c.id === con).length, 1, 'bài chỉ hiện một lần');
  const info = await s1('contestInfo', { code: (await A('monitor', { id: con })).code });
  assert.equal(info.state, 'open'); assert.equal(info.my_close, info.classes.find(c => c.id === cA2).close_at);
  const a1 = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
  const w1 = await s1('attempt', { id: a1.id });
  assert.ok(Math.abs(w1.deadline - (t + 30 * 6e4)) < 8000, 's1 thuộc 10A2 đang mở (đóng sau 3 giờ) nên hạn = thời lượng 30 phút');
  const back = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
  assert.equal(back.id, a1.id, 'vào lại thì tiếp tục đúng bài cũ, không tạo lượt mới');
  await s1('submitAttempt', { id: a1.id });
  // s2 chỉ thuộc 10A1 (đóng sau 20 phút) -> hạn bị kẹp bởi giờ đóng của lớp
  const info2 = await s2('contestInfo', { code: (await A('monitor', { id: con })).code });
  const a2 = await s2('startAttempt', { set_id: info2.sets[0].id, agree: true });
  const w2 = await s2('attempt', { id: a2.id });
  assert.ok(Math.abs(w2.deadline - (t + 20 * 6e4)) < 8000, 'hạn của s2 = giờ đóng 10A1');
  await s2('submitAttempt', { id: a2.id });
  // s4 thuộc 10A3 chưa mở
  const info4 = await s4('contestInfo', { code: (await A('monitor', { id: con })).code });
  assert.equal(info4.state, 'soon');
  await s4.no('startAttempt', { set_id: info4.sets[0].id, agree: true });
});
test('thêm lớp sau khi mở: học sinh lớp mới vào được ngay', async () => {
  cA4 = (await A('saveClass', { name: '10A4', grade: 10 })).id;
  const code = (await A('classDetail', { id: cA4 })).code;
  await s7('register', { username: 'hs.bay', name: 'HS bay', pass: P, code }); await s7('login', { username: 'hs.bay', pass: P }); u7 = (await s7('me')).id;
  await A('approveMember', { class_id: cA4, user_id: u7, ok: true });
  const r = await A('setContestClasses', { id: con, classes: [{ class_id: cA1 }, { class_id: cA2 }, { class_id: cA3 }, { class_id: cA4, open_at: Date.now() - 36e5, close_at: Date.now() + 36e5 }] });
  assert.deepEqual(r.classes.sort(), [cA1, cA2, cA3, cA4].sort());
  const info = await s7('contestInfo', { code: (await A('monitor', { id: con })).code });
  assert.equal(info.state, 'open');
  const a = await s7('startAttempt', { set_id: info.sets[0].id, agree: true });
  await s7('submitAttempt', { id: a.id });
});
test('bớt lớp đã có bài: cảnh báo số bài, xác nhận rồi bớt; bài đã nộp vẫn giữ', async () => {
  const warn = await A('setContestClasses', { id: con, classes: [{ class_id: cA2 }, { class_id: cA3 }, { class_id: cA4 }] });
  assert.ok(warn.warn?.some(w => w.class_id === cA1 && w.attempts >= 1), 'phải cảnh báo lớp 10A1 đã có bài nộp');
  assert.ok((await A('contestClasses', { id: con })).classes.some(c => c.class_id === cA1), 'chưa xác nhận thì chưa bớt');
  const r = await A('setContestClasses', { id: con, classes: [{ class_id: cA2 }, { class_id: cA3 }, { class_id: cA4 }], confirm: true });
  assert.ok(!r.classes.includes(cA1));
  const m = await A('monitor', { id: con });
  assert.ok(m.rows.some(x => x.user_id === u2 && x.submitted), 'bài đã nộp của s2 vẫn còn trong giám sát');
  // s2 không còn thuộc lớp nào được giao -> không vào lượt mới được nữa
  await s2.no('startAttempt', { set_id: (await s1('contestInfo', { code: m.code })).sets[0].id, agree: true });
});
test('đóng từng lớp: em chỉ thuộc lớp đóng thì dừng, em còn lớp mở thì làm tiếp', async () => {
  const m = await A('monitor', { id: con });
  const a3 = await s3('startAttempt', { set_id: (await s3('contestInfo', { code: m.code })).sets[0].id, agree: true });
  await A('closeContest', { id: con, class_id: cA2 });
  const m2 = await A('monitor', { id: con });
  assert.equal(m2.rows.find(r => r.user_id === u3).submitted, m2.rows.find(r => r.user_id === u3).submitted, 'bài của s3 đã nộp do lớp đóng');
  assert.ok(m2.rows.find(r => r.user_id === u3).submitted, 'bài đang làm của s3 được nộp khi lớp 10A2 đóng');
  assert.equal(m2.rows.find(r => r.user_id === u3).reason, 'closed');
  await s3.no('startAttempt', { set_id: (await s3('contestInfo', { code: m.code })).sets[0].id, agree: true });
  // s1 thuộc 10A1 (đã bớt) và 10A2 (vừa đóng)... s1 còn 10A4? không. s1 thuộc 10A1+10A2, cả hai đều không còn mở -> bị chặn
  await s1.no('startAttempt', { set_id: (await s1('contestInfo', { code: m.code })).sets[0].id, agree: true });
  // s7 thuộc 10A4 vẫn mở -> làm tiếp được
  const a7 = await s7('startAttempt', { set_id: (await s7('contestInfo', { code: m.code })).sets[0].id, agree: true });
  assert.ok(a7.id);
  await s7('submitAttempt', { id: a7.id });
});
test('lớp lưu trữ bị từ chối khi giao', async () => {
  await A('archiveClass', { id: cA4 });
  await A.no('createContest', { title: 'X', class_ids: [cA4], sets: [{ exam_id: ex }], max_attempts: 1, monitor: 'none', reveal: 'after' });
  await A.no('setContestClasses', { id: con, classes: [{ class_id: cA3 }, { class_id: cA4 }] });
  await A('archiveClass', { id: cA4 }); // mở lại để các test sau dùng
});
test('công bố sau khi kết thúc: lớp A đóng, lớp B mở -> chưa xem được đáp án (kiểm tra cả API)', async () => {
  const t = Date.now(), H = 36e5;
  const con2 = (await A('createContest', {
    title: 'KT công bố', class_ids: [cA1, cA3], sets: [{ exam_id: ex }], max_attempts: 5, monitor: 'none', reveal: 'closed',
    open_at: t - H, close_at: t + 4 * H,
    class_times: [{ class_id: cA1, open_at: t - H, close_at: t + 2 * H }, { class_id: cA3, open_at: t - H, close_at: t + 3 * H }],
  })).id;
  const m = await A('monitor', { id: con2 });
  // s2 thuộc 10A1: làm và nộp (trả lời đúng 1 câu, sai 2 câu)
  const setId = (await s2('contestInfo', { code: m.code })).sets[0].id;
  const a = await s2('startAttempt', { set_id: setId, agree: true });
  const w = await s2('attempt', { id: a.id });
  const qs = w.questions;
  await s2('saveAttempt', { id: a.id, changes: qs.map((q, i) => ({ id: q.id, v: i === 0 ? q.options[1].i : q.options[0].i, t: Date.now() })) });
  await s2('submitAttempt', { id: a.id });
  // Đóng riêng 10A1, 10A3 vẫn mở -> đáp án chưa công bố
  await A('closeContest', { id: con2, class_id: cA1 });
  const r1 = await s2('result', { id: a.id });
  assert.equal(r1.show, false, 'lớp 10A3 chưa đóng nên đáp án chưa công bố cho học sinh 10A1');
  assert.equal(r1.questions, null);
  assert.equal(r1.correct, null);
  assert.equal((await s2('myResults')).find(x => x.id === a.id).correct, null, 'myResults cũng không lộ điểm đúng/sai');
  // Đóng nốt 10A3 -> công bố
  await A('closeContest', { id: con2, class_id: cA3 });
  const r2 = await s2('result', { id: a.id });
  assert.equal(r2.show, true);
  assert.ok(Array.isArray(r2.questions) && r2.questions.length === 3);
  assert.equal(r2.correct, 1);
});
test('giáo viên khác không thêm được lớp của mình vào kỳ thi người khác; học sinh ngoài lớp bị từ chối khi có mã', async () => {
  await Bt.no('setContestClasses', { id: con, classes: [{ class_id: cB1 }] });
  await Bt.no('createContest', { title: 'X', class_ids: [cA1], sets: [{ exam_id: ex }], max_attempts: 1, monitor: 'none', reveal: 'after' });
  const m = await A('monitor', { id: con });
  await s6.no('contestInfo', { code: m.code });
  await s5.no('contestInfo', { code: m.code });
  await s5.no('startAttempt', { set_id: (await s1('contestInfo', { code: m.code })).sets[0].id, agree: true });
});
test('nhóm lớp hay dùng: lưu, dùng lại, xóa', async () => {
  const g = await A('saveClassGroup', { name: 'Khối 10', class_ids: [cA1, cA2] });
  assert.ok(g.id);
  const list = await A('classGroups');
  assert.equal(list.find(x => x.id === g.id).name, 'Khối 10');
  assert.deepEqual(list.find(x => x.id === g.id).classes, [cA1, cA2]);
  await Bt.no('deleteClassGroup', { id: g.id });
  await A('deleteClassGroup', { id: g.id });
  assert.ok(!(await A('classGroups')).some(x => x.id === g.id));
});
test('theo dõi theo lớp, thống kê câu theo lớp, CSV có cột Lớp, tab lớp chỉ tính học sinh lớp đó', async () => {
  const m = await A('monitor', { id: con, class_id: cA4 });
  assert.ok(m.rows.every(r => r.user_id === u7), 'lọc 10A4 chỉ còn bài của s7');
  assert.ok(m.students.every(s => s.id === u7));
  assert.equal(m.classStats.find(c => c.class_id === cA4).submitted, 1);
  assert.equal(m.classStats.find(c => c.class_id === cA4).members, 1);
  const all = await A('monitor', { id: con });
  assert.ok(all.classStats.length >= 3, 'bảng so sánh có đủ các lớp');
  const st = await A('itemStats', { id: con, class_id: cA4 });
  assert.equal(st[0].questions[0].n, 2, 'thống kê câu theo lớp chỉ đếm bài lớp đó (s7 nộp 2 lượt)');
  const stAll = await A('itemStats', { id: con });
  assert.equal(stAll[0].questions[0].n, 5, 'tất cả các lượt đã nộp: s1, s2, s3, s7 x2');
  const csv = await A.text('/csv/contest/' + con + '?class=' + cA4);
  const lines = csv.trim().split('\r\n');
  assert.ok(lines[0].includes('Lớp'), 'CSV có cột Lớp');
  assert.equal(lines.length, 3, 'CSV theo lớp: 2 lượt của s7 + tiêu đề');
  assert.ok(lines[1].includes('10A4') && lines[1].includes('hs.bay'));
  const d = await A('classDetail', { id: cA4 });
  const row = d.contests.find(c => c.id === con);
  assert.equal(row.members, 1, 'tab Bài đã giao của lớp chỉ tính học sinh lớp đó');
  assert.equal(row.done, 1);
});
test('migration: kỳ thi cũ (chỉ có class_id) trước/sau khởi động lại giống hệt', async () => {
  const con3 = (await A('createContest', { title: 'KT cũ', class_id: cA3, sets: [{ exam_id: ex }], max_attempts: 5, monitor: 'none', reveal: 'after' })).id;
  const m3 = await A('monitor', { id: con3 });
  const setId = (await s4('contestInfo', { code: m3.code })).sets[0].id;
  const a = await s4('startAttempt', { set_id: setId, agree: true });
  await s4('saveAttempt', { id: a.id, changes: [{ id: (await s4('attempt', { id: a.id })).questions[0].id, v: 1, t: Date.now() }] });
  await s4('submitAttempt', { id: a.id });
  const snap = async () => ({
    mon: await A('monitor', { id: con3 }),
    items: await A('itemStats', { id: con3 }),
    csv: await A.text('/csv/contest/' + con3),
    detail: await A('classDetail', { id: cA3 }),
  });
  const before = await snap();
  // Giả lập dữ liệu cũ: xóa dòng contest_classes, chỉ còn contests.class_id
  db.prepare('DELETE FROM contest_classes WHERE contest_id=?').run(con3);
  assert.equal(db.prepare('SELECT count(*) n FROM contest_classes WHERE contest_id=?').get(con3).n, 0);
  await restart();
  assert.equal(db.prepare('SELECT count(*) n FROM contest_classes WHERE contest_id=?').get(con3).n, 1, 'migration chuyển class_id cũ sang bảng mới');
  assert.equal(db.prepare('SELECT class_id FROM contest_classes WHERE contest_id=?').get(con3).class_id, cA3);
  const after = await snap();
  assert.deepEqual(after.mon, before.mon);
  assert.deepEqual(after.items, before.items);
  assert.equal(after.csv, before.csv);
  assert.deepEqual(after.detail.contests, before.detail.contests);
  assert.deepEqual(after.detail.rank, before.detail.rank);
});
