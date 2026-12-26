// Kiểm thử Phần B: màu trạng thái câu (seen lưu cùng bài, xóa đáp án về
// Để trống, TF làm dở, đảo thứ tự vẫn key theo id, hết giờ tự nộp,
// dữ liệu bảng số câu ở trang kết quả + gating công bố).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4500 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-qst-')); let srv, db;
const waitUp = (s, label) => Promise.race([new Promise(r => s.stdout.on('data', d => /đang chạy/.test(d) && r())), new Promise((_, rej) => { s.on('exit', (c) => rej(new Error(label + ' thoát trước khi sẵn sàng, mã ' + c))); setTimeout(() => rej(new Error(label + ' không sẵn sàng sau 15 giây')), 15000); })]);
const client = (base = B) => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${base}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(base + p, { headers: { cookie: c } }); return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), s1 = client(), s1b = client(), s2 = client();
// Dấu thời gian tăng đơn điệu cho mọi lần lưu đáp án (tránh Date.now() + số giả vượt thời gian thật).
const stamp = () => (stamp.t = Math.max(Date.now(), (stamp.t || 0) + 1));
let cA1, ex, qs, con, con2, setId, code, a1, a2, u1, u2;
const Q = [
  { type: 'mc', text: 'Câu MC 1', options: ['a', 'b', 'c', 'd'], answer: 1, explain: 'x' },
  { type: 'mc', text: 'Câu MC 2', options: ['a', 'b', 'c', 'd'], answer: 2, explain: 'x' },
  { type: 'tf', text: 'Câu Đ/S', options: ['ý a', 'ý b', 'ý c', 'ý d'], answer: [true, false, true, false], explain: 'x' },
  { type: 'short', text: 'Tính 1,5 + 1,64.', answer: '3,14', explain: 'x' },
  { type: 'essay', text: 'Nêu một ứng dụng của đạo hàm.', guide: 'Nêu đúng và có giải thích.', pts: 3, explain: 'x' },
];
const G = { mc: 3, tf: 2, short: 2, essay: 3 };
const spawnSrv = () => spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
before(async () => { srv = spawnSrv(); await waitUp(srv, 'máy chủ test'); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const restart = async () => {
  db.close(); srv.kill(); await new Promise(r => srv.on('exit', r));
  srv = spawnSrv(); await waitUp(srv, 'máy chủ khởi động lại');
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  for (const [c, n] of [[admin, 'admin'], [A, 'gv.a'], [s1, 'hs.mot'], [s1b, 'hs.mot'], [s2, 'hs.hai']]) await c('login', { username: n, pass: n === 'admin' ? P + '1' : P });
};
test('chuẩn bị: giáo viên, lớp 10A1, 2 học sinh, đề 5 câu, kỳ thi đảo thứ tự', async () => {
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' }); await A('login', { username: 'gv.a', pass }); await A('changePassword', { old: pass, pass: P });
  cA1 = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  const codeC = (await A('classDetail', { id: cA1 })).code;
  const reg = async (c, u) => { await c('register', { username: u, name: 'HS ' + u, pass: P, code: codeC }); await c('login', { username: u, pass: P }); return (await c('me')).id; };
  u1 = await reg(s1, 'hs.mot'); u2 = await reg(s2, 'hs.hai'); await s1b('login', { username: 'hs.mot', pass: P });
  for (const uid of [u1, u2]) await A('approveMember', { class_id: cA1, user_id: uid, ok: true });
  const sid = (await A('subjects')).find(s => s.name === 'Tin học').id;
  const r = await A('saveExam', { title: 'Đề 5 câu', subject_id: sid, grade: 10, duration: 30, questions: Q, groups: G, status: 'ready' });
  ex = r.id; qs = r.questions;
  assert.equal(qs.length, 5, 'đề có đủ 5 câu');
  const t = Date.now(), H = 36e5;
  con = (await A('createContest', { title: 'KT trạng thái', class_ids: [cA1], sets: [{ exam_id: ex }], max_attempts: 5, monitor: 'none', reveal: 'after', shuffle: true, open_at: t - H, close_at: t + 4 * H })).id;
  code = (await A('monitor', { id: con })).code;
  const info = await s1('contestInfo', { code });
  setId = info.sets[0].id;
  assert.equal(info.sets[0].count, 5);
});
test('seen: lưu qua saveAttempt, attempt trả lại, đổi máy vẫn còn, id lạ bị lọc, hợp nhất 2 máy', async () => {
  const [mc1, mc2, tf1, sh1] = qs.map(q => q.id);
  a1 = (await s1('startAttempt', { set_id: setId, agree: true })).id;
  let w = await s1('attempt', { id: a1 });
  assert.deepEqual(w.seen, [], 'mới bắt đầu chưa xem câu nào');
  await s1('saveAttempt', { id: a1, seen: [mc1, mc2] });
  w = await s1('attempt', { id: a1 });
  assert.deepEqual([...w.seen].sort(), [mc1, mc2].sort());
  // id lạ bị lọc, id hợp lệ được thêm
  await s1('saveAttempt', { id: a1, seen: ['khong-ton-tai', tf1] });
  w = await s1('attempt', { id: a1 });
  assert.ok(!w.seen.includes('khong-ton-tai'), 'id không thuộc đề bị lọc');
  assert.ok(w.seen.includes(tf1));
  // "máy khác" (client mới, cùng tài khoản) thấy đúng seen đã lưu, rồi thêm câu nữa
  const wb = await s1b('attempt', { id: a1 });
  assert.deepEqual([...wb.seen].sort(), [mc1, mc2, tf1].sort(), 'đổi máy vẫn thấy danh sách đã xem');
  await s1b('saveAttempt', { id: a1, seen: [sh1] });
  w = await s1('attempt', { id: a1 });
  assert.deepEqual([...w.seen].sort(), [mc1, mc2, tf1, sh1].sort(), 'seen hợp nhất từ hai máy');
});
test('xóa đáp án MC: saved bị xóa, seen vẫn giữ, monitor đếm Để trống', async () => {
  const [mc1, mc2] = qs.map(q => q.id);
  await s1('saveAttempt', { id: a1, changes: [{ id: mc1, v: 1, t: stamp() }] });
  let w = await s1('attempt', { id: a1 });
  assert.equal(w.saved[mc1], 1, 'đã lưu đáp án MC 1');
  await s1('saveAttempt', { id: a1, changes: [{ id: mc1, v: null, t: stamp() }] });
  w = await s1('attempt', { id: a1 });
  assert.ok(!(mc1 in w.saved), 'xóa đáp án thì saved không còn câu đó');
  assert.ok(w.seen.includes(mc1), 'seen vẫn giữ câu đã xem sau khi xóa đáp án');
  const m = await A('monitor', { id: con });
  const row = m.rows.find(r => r.user_id === u1);
  assert.ok(row, 'có hàng giám sát của s1');
  assert.equal(row.blank, 4, 'đang làm: 4 câu đã xem mà chưa trả lời (mc1, mc2, tf1, sh1)');
  assert.equal(row.done, 0);
  // trả lời mc2 -> Để trống còn 3
  await s1('saveAttempt', { id: a1, changes: [{ id: mc2, v: 2, t: stamp() }] });
  const m2 = await A('monitor', { id: con });
  const row2 = m2.rows.find(r => r.user_id === u1);
  assert.equal(row2.blank, 3); assert.equal(row2.done, 1);
});
test('Đúng/Sai làm dở: chỉ chọn 2/4 ý thì lưu mảng một phần', async () => {
  const tf1 = qs[2].id;
  await s1('saveAttempt', { id: a1, changes: [{ id: tf1, v: [true, true, null, null], t: stamp() }] });
  const w = await s1('attempt', { id: a1 });
  assert.deepEqual(w.saved[tf1], [true, true, null, null], 'mảng TF giữ đúng 2 ý đã chọn, 2 ý còn null');
  await s1('saveAttempt', { id: a1, changes: [{ id: tf1, v: [true, false, true, false], t: stamp() }] });
  const w2 = await s1('attempt', { id: a1 });
  assert.deepEqual(w2.saved[tf1], [true, false, true, false], 'chọn đủ 4 ý thì lưu đủ');
});
test('đảo thứ tự: đáp án gắn theo id câu, không theo vị trí', async () => {
  const w = await s1('attempt', { id: a1 });
  const ids = w.questions.map(q => q.id);
  assert.deepEqual([...ids].sort(), qs.map(q => q.id).sort(), 'bài làm có đúng 5 câu của đề, chỉ khác thứ tự');
  // trả lời MC1 bằng đúng đáp án (tìm theo option id gốc, không theo vị trí hiển thị)
  const mc1q = w.questions.find(q => q.id === qs[0].id);
  const right = mc1q.options.find(o => o.i === 1);
  assert.ok(right, 'tìm được phương án đúng theo id gốc');
  await s1('saveAttempt', { id: a1, changes: [{ id: qs[0].id, v: right.i, t: stamp() }] });
  const w2 = await s1('attempt', { id: a1 });
  assert.equal(w2.saved[qs[0].id], 1, 'đáp án lưu theo id câu');
});
test('mất mạng rồi có lại: thay đổi cũ bị bỏ qua, thay đổi mới hơn được nhận', async () => {
  const mc2 = qs[1].id, s0 = stamp();
  await s1('saveAttempt', { id: a1, changes: [{ id: mc2, v: 0, t: s0 }] });
  await s1('saveAttempt', { id: a1, changes: [{ id: mc2, v: 3, t: s0 - 1000 }] }); // gửi lại bản cũ (mất mạng rồi gửi muộn)
  let w = await s1('attempt', { id: a1 });
  assert.equal(w.saved[mc2], 0, 'bản ghi cũ hơn không ghi đè bản mới');
  await s1('saveAttempt', { id: a1, changes: [{ id: mc2, v: 2, t: stamp() }] });
  w = await s1('attempt', { id: a1 });
  assert.equal(w.saved[mc2], 2, 'bản ghi mới hơn được nhận');
});
test('hết giờ tự nộp: deadline quá hạn thì attempt trả submitted, lý do timeout', async () => {
  // s2 làm 1 câu rồi để hết giờ
  const info = await s2('contestInfo', { code });
  a2 = (await s2('startAttempt', { set_id: info.sets[0].id, agree: true })).id;
  await s2('saveAttempt', { id: a2, changes: [{ id: qs[0].id, v: 1, t: stamp() }] });
  db.prepare('UPDATE attempts SET deadline=? WHERE id=?').run(Date.now() - 10000, a2); // quá hạn + GRACE (5 giây) thì mới chốt
  // hết giờ được chốt khi mở kết quả (fresh) hoặc khi giáo viên mở giám sát (sweep)
  const r0 = await s2('result', { id: a2 });
  assert.equal(r0.reason, 'timeout', 'quá hạn thì bài được chấm với lý do timeout');
  const w = await s2('attempt', { id: a2 });
  assert.equal(w.submitted, true, 'quá hạn thì bài được coi là đã nộp');
  const r = await s2('result', { id: a2 });
  assert.equal(r.submitted !== null, true);
  const m = await A('monitor', { id: con });
  const row = m.rows.find(x => x.id === a2);
  assert.ok(row?.submitted, 'giám sát thấy bài đã nộp do hết giờ');
});
test('trang kết quả: đủ 5 trạng thái màu (Đúng/Sai một phần/Sai/Bỏ trống/Chờ chấm) + chưa công bố thì không có dữ liệu', async () => {
  // s1 hoàn thiện: MC1 đúng, MC2 sai, TF 1/4 đúng, short đúng, essay có bài nhưng chưa chấm
  await s1('saveAttempt', { id: a1, changes: [
    { id: qs[0].id, v: 1, t: stamp() },
    { id: qs[1].id, v: 0, t: stamp() },
    { id: qs[2].id, v: [true, true, null, null], t: stamp() },
    { id: qs[3].id, v: '3,14', t: stamp() },
    { id: qs[4].id, v: 'Đạo hàm dùng để tìm vận tốc tức thời.', t: stamp() },
  ] });
  // s2 đã nộp (timeout) chỉ làm đúng MC1 -> kiểm tra monitor bài đã nộp: Để trống = 5-1
  const m = await A('monitor', { id: con });
  const row2 = m.rows.find(x => x.id === a2);
  assert.equal(row2.blank, 4, 'đã nộp: Để trống = tổng câu − đã làm');
  await s1('submitAttempt', { id: a1 });
  const r = await s1('result', { id: a1 });
  assert.equal(r.show, true, 'reveal=after: nộp xong thấy đáp án');
  assert.equal(r.questions.length, 5);
  const byId = Object.fromEntries(r.questions.map(q => [q.id, q]));
  assert.equal(byId[qs[0].id].pct, 100, 'MC1 đúng');
  assert.equal(byId[qs[1].id].pct, 0, 'MC2 sai');
  assert.equal(byId[qs[2].id].pct, 10, 'TF đúng 1/4 ý -> Đúng một phần (thang TF 0/10/25/50/100)');
  assert.equal(byId[qs[3].id].pct, 100, 'short đúng');
  assert.equal(byId[qs[4].id].pts, null, 'essay chưa chấm -> pts null (màu Tím)');
  assert.ok(byId[qs[4].id].given, 'essay đã có bài làm');
  // kỳ thi reveal=closed: chưa đóng thì không có dữ liệu bảng số câu
  const t2 = Date.now(), H = 36e5;
  con2 = (await A('createContest', { title: 'KT chưa công bố', class_ids: [cA1], sets: [{ exam_id: ex }], max_attempts: 5, monitor: 'none', reveal: 'closed', open_at: t2 - H, close_at: t2 + 4 * H })).id;
  const code2 = (await A('monitor', { id: con2 })).code;
  const info2 = await s2('contestInfo', { code: code2 });
  const a3 = (await s2('startAttempt', { set_id: info2.sets[0].id, agree: true })).id;
  await s2('submitAttempt', { id: a3 });
  const r2 = await s2('result', { id: a3 });
  assert.equal(r2.show, false, 'reveal=closed: chưa đóng kỳ thi thì chưa thấy đáp án');
  assert.equal(r2.questions, null, 'không có dữ liệu câu hỏi khi chưa công bố');
  await A('closeContest', { id: con2 });
  const r3 = await s2('result', { id: a3 });
  assert.equal(r3.show, true, 'đóng kỳ thi xong thì thấy đáp án');
  assert.equal(r3.questions.length, 5);
});
test('seen bền sau khởi động lại máy chủ (migration chạy lại không lỗi)', async () => {
  await restart();
  const w = await s1('attempt', { id: a1 });
  assert.equal(w.submitted, true, 'bài s1 đã nộp trước khi khởi động lại');
  // bài của người khác: học sinh khác không xem được kết quả
  const err = await s2.no('result', { id: a1 });
  assert.ok(typeof err === 'string' && err.length, 'result của bài người khác bị từ chối');
  const rows = db.prepare("SELECT name FROM pragma_table_info('attempts') WHERE name='seen'").all();
  assert.equal(rows.length, 1, 'cột seen tồn tại sau restart');
  const seenRow = db.prepare('SELECT seen FROM attempts WHERE id=?').get(a1);
  assert.ok(JSON.parse(seenRow.seen).length >= 4, 'seen vẫn lưu trong DB sau restart');
});
