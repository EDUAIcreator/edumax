// Điều chỉnh khối lớp — tính năng 1 (28/12).
// Chỉ dùng dữ liệu tự tạo (tên hư cấu) trên máy chủ thử với DATA_DIR tạm
// riêng — KHÔNG chạm dữ liệu thật. Chạy một file một mình:
//   node --test tests/khoilop.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4700 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-khoilop-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(B + p, { headers: { cookie: c } }); return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client();
const S = {}; // student clients theo username
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
const mkStudents = async (rows, classId) => { const r = await A('bulkStudents', { class_id: classId, rows, confirm: true }); for (const row of r.rows) { const c = client(); await loginAs(c, row.username, row.pass); S[row.username] = c; } return r.rows; };
let cls10, cls12, cls9, clsB, s1id, s2id, s3id, code, setId;
const Q = [...[1, 2, 3].map(i => ({ type: 'mc', text: 'Câu ' + i, options: ['a', 'b', 'c', 'd'], answer: i, explain: 'BIMAT' })), { type: 'tf', text: 'ds', options: ['1', '2', '3', '4'], answer: [true, true, false, false], explain: 'BIMAT' }, { type: 'short', text: 'n', answer: '3,14', explain: 'BIMAT' }];
const G = { mc: 6, tf: 3, short: 1 };
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await loginAs(c, n, pass); }
  cls10 = (await A('saveClass', { name: '10A1', grade: 10, school_year: '2026–2027' })).id;
  cls12 = (await A('saveClass', { name: '12A1', grade: 12, school_year: '2026–2027' })).id;
  cls9 = (await A('saveClass', { name: '9A2', grade: 9 })).id;
  clsB = (await Bt('saveClass', { name: '10B1', grade: 10 })).id;
  await mkStudents([['hs.mot', 'Học Sinh Một'], ['hs.hai', 'Học Sinh Hai'], ['hs.ba', 'Học Sinh Ba']], cls10);
  await mkStudents([['hs.bon', 'Học Sinh Bốn'], ['hs.nam', 'Học Sinh Năm']], cls12);
  const allUsers = await admin('users');
  s1id = allUsers.find(x => x.username === 'hs.mot').id;
  s2id = allUsers.find(x => x.username === 'hs.hai').id;
  s3id = allUsers.find(x => x.username === 'hs.ba').id;
  const sid = (await A('subjects')).find(s => s.name === 'Tin học').id;
  const ex = (await A('saveExam', { title: 'Đề 1', subject_id: sid, grade: 10, duration: 30, questions: Q, groups: G, status: 'ready' })).id;
  const con = (await A('createContest', { title: 'KT', class_id: cls10, sets: [{ exam_id: ex }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  code = (await A('monitor', { id: con })).code;
  // hs.mot làm xong 1 bài, điểm 8,5 — mốc đối chiếu sau lên lớp/hoàn tác.
  const i = await S['hs.mot']('contestInfo', { code }); setId = i.sets[0].id;
  const a = await S['hs.mot']('startAttempt', { set_id: setId, agree: true });
  const w = await S['hs.mot']('attempt', { id: a.id });
  const ch = w.questions.map(q => ({ id: q.id, t: 100, v: q.type === 'mc' ? Number(q.text.at(-1)) : q.type === 'tf' ? [true, true, false, true] : '3.14' }));
  await S['hs.mot']('saveAttempt', { id: a.id, changes: ch });
  await S['hs.mot']('submitAttempt', { id: a.id });
  assert.equal((await S['hs.mot']('result', { id: a.id })).score, 8.5);
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('đổi khối lệch tên: chỉ cảnh báo, không tự sửa tên; năm học lưu đúng', async () => {
  const r = await A('saveClass', { id: cls10, name: '10A1', grade: 11, school_year: '2026–2027' });
  assert.equal(r.nameGradeWarn, true, 'tên ghi 10 mà khối chọn 11 phải cảnh báo');
  let c = await A('classDetail', { id: cls10 });
  assert.equal(c.name, '10A1', 'tên lớp không được tự sửa');
  assert.equal(c.grade, 11);
  assert.equal(c.school_year, '2026–2027');
  assert.match(await A.no('saveClass', { id: cls10, name: '10A1', grade: 10, school_year: '2026-2028' }), /Năm học/);
  assert.match(await A.no('saveClass', { id: cls10, name: '10A1', grade: 10, school_year: '2026–2029' }), /Năm học/);
  const ok = await A('saveClass', { id: cls10, name: '10A1', grade: 10, school_year: '2026–2027' });
  assert.equal(ok.nameGradeWarn, false, 'tên 10A1 với khối 10 thì không cảnh báo');
  c = await A('classDetail', { id: cls10 });
  assert.equal(c.grade, 10);
});

test('đổi khối/năm học nhiều lớp cùng lúc; lọc theo khối thấy đúng', async () => {
  const r = await A('bulkUpdateClasses', { ids: [cls10, cls9], grade: 11, school_year: '2027–2028' });
  assert.equal(r.count, 2);
  assert.equal(r.updated.find(x => x.id === cls10).grade, 11);
  assert.equal(r.updated.find(x => x.id === cls9).school_year, '2027–2028');
  // Tên 10A1/9A2 giờ lệch khối mới → phải có cảnh báo, tên vẫn giữ nguyên.
  assert.ok(r.updated.every(x => x.warn), 'đổi khối mà tên cũ còn số khối cũ thì cảnh báo');
  const list = await A('classes');
  assert.equal(list.find(x => x.id === cls10).grade, 11);
  assert.equal(list.find(x => x.id === cls10).school_year, '2027–2028');
  assert.match(await A.no('bulkUpdateClasses', { ids: [] }), /Chưa chọn lớp/);
  assert.match(await A.no('bulkUpdateClasses', { ids: [cls10] }), /Chưa chọn khối hay năm học/);
  assert.match(await A.no('bulkUpdateClasses', { ids: [cls10], grade: 5 }), /Khối lớp/);
  assert.match(await A.no('bulkUpdateClasses', { ids: [cls10], school_year: '2027–2029' }), /Năm học/);
  // Khôi phục để các test sau dùng đúng khối ban đầu.
  const back = await A('bulkUpdateClasses', { ids: [cls10, cls9], grade: 10, school_year: '2026–2027' });
  assert.equal(back.count, 2);
  await A('bulkUpdateClasses', { ids: [cls9], grade: 9 });
  assert.equal((await A('classes')).find(x => x.id === cls9).grade, 9);
});

test('xem trước lên lớp: 10A1 → 11A1, năm 2027–2028; lớp 12 chỉ lưu trữ', async () => {
  const pv = await A('promotePreview', { class_ids: [cls10, cls12] });
  assert.equal(pv.items.length, 2);
  const p10 = pv.items[0], p12 = pv.items[1];
  assert.equal(p10.new_name, '11A1');
  assert.equal(p10.new_grade, 11);
  assert.equal(p10.new_year, '2027–2028');
  assert.equal(p10.students.length, 3);
  assert.equal(p10.archive_only, false);
  assert.equal(p12.archive_only, true);
  assert.equal(p12.new_name, null);
  assert.match(await A.no('promotePreview', { class_ids: [] }), /Chưa chọn lớp/);
});

test('chặn lên lớp khi học sinh đang làm bài thi của lớp', async () => {
  const i = await S['hs.hai']('contestInfo', { code });
  const a = await S['hs.hai']('startAttempt', { set_id: i.sets[0].id, agree: true });
  const pv = await A('promotePreview', { class_ids: [cls10] });
  assert.match(pv.items[0].blocked, /đang làm bài thi/);
  assert.match(await A.no('promoteClasses', { items: [{ old_id: cls10, new_name: '11A1', excluded: [] }] }), /đang làm bài thi/);
  // Nộp bài xong thì lên lớp được trở lại.
  const w = await S['hs.hai']('attempt', { id: a.id });
  await S['hs.hai']('saveAttempt', { id: a.id, changes: w.questions.map(q => ({ id: q.id, t: 100, v: q.type === 'mc' ? 1 : q.type === 'tf' ? [true, false, true, false] : '3' })) });
  await S['hs.hai']('submitAttempt', { id: a.id });
  const pv2 = await A('promotePreview', { class_ids: [cls10] });
  assert.equal(pv2.items[0].blocked, null);
});

test('lên lớp rồi hoàn tác: học sinh, bài, điểm trùng hoàn toàn', async () => {
  const before = await A('classDetail', { id: cls10 });
  const motBefore = before.students.find(x => x.id === s1id);
  assert.equal(motBefore.done, 1); assert.equal(motBefore.avg, 8.5);
  const attBefore = db.prepare('SELECT score,submitted FROM attempts WHERE user_id=? AND submitted IS NOT NULL').get(s1id);
  // Bỏ chọn hs.ba (ở lại lớp cũ / chuyển trường).
  const r = await A('promoteClasses', { items: [{ old_id: cls10, new_name: '11A1', school_year: '2027–2028', excluded: [s3id] }] });
  assert.equal(r.items.length, 1);
  const newId = r.items[0].new_id;
  assert.ok(newId, 'phải tạo lớp mới');
  assert.equal(r.items[0].moved, 2); assert.equal(r.items[0].stayed, 1);
  assert.equal(r.items[0].archived_old, false, 'còn em ở lại nên lớp cũ chưa lưu trữ');
  const afterNew = await A('classDetail', { id: newId });
  assert.equal(afterNew.name, '11A1');
  assert.equal(afterNew.grade, 11);
  assert.equal(afterNew.school_year, '2027–2028');
  assert.deepEqual(afterNew.students.map(x => x.id).sort(), [s1id, s2id].sort());
  const motNew = afterNew.students.find(x => x.id === s1id);
  assert.equal(motNew.done, 1); assert.equal(motNew.avg, 8.5);
  const afterOld = await A('classDetail', { id: cls10 });
  assert.deepEqual(afterOld.students.map(x => x.id), [s3id], 'chỉ em ở lại còn ở lớp cũ');
  const attMid = db.prepare('SELECT score,submitted FROM attempts WHERE user_id=? AND submitted IS NOT NULL').get(s1id);
  assert.deepEqual(attMid, attBefore, 'bài làm + điểm không đổi giữa chừng');
  // Lịch sử ghi đúng, hoàn tác được.
  const hist = await A('promoteHistory', {});
  const rec = hist.items.find(x => x.id === r.promotion_id);
  assert.ok(rec && rec.can_undo, 'lần lên lớp phải hoàn tác được trong 7 ngày');
  assert.equal(rec.summary[0].moved, 2); assert.equal(rec.summary[0].stayed, 1);
  const undo = await A('undoPromotion', { id: r.promotion_id });
  assert.equal(undo.undone, true);
  assert.match(await A.no('undoPromotion', { id: r.promotion_id }), /đã được hoàn tác/);
  const back = await A('classDetail', { id: cls10 });
  assert.deepEqual(back.students.map(x => x.id).sort(), [s1id, s2id, s3id].sort(), 'cả 3 em về lại lớp cũ');
  const motBack = back.students.find(x => x.id === s1id);
  assert.equal(motBack.done, 1); assert.equal(motBack.avg, 8.5);
  const attAfter = db.prepare('SELECT score,submitted FROM attempts WHERE user_id=? AND submitted IS NOT NULL').get(s1id);
  assert.deepEqual(attAfter, attBefore);
  assert.ok(!(await A('classes')).some(x => x.id === newId), 'lớp mới đã trống nên bị xóa sau hoàn tác');
  const hist2 = await A('promoteHistory', {});
  assert.equal(hist2.items.find(x => x.id === r.promotion_id).undone, true);
});

test('lớp 12 chỉ lưu trữ, không tạo lớp mới; hoàn tác mở lại lớp', async () => {
  const before = (await A('classes')).find(x => x.id === cls12);
  assert.equal(before.archived, 0);
  const r = await A('promoteClasses', { items: [{ old_id: cls12, new_name: null, excluded: [] }] });
  assert.equal(r.items[0].new_id, null, 'lớp 12 không tạo lớp mới');
  assert.equal(r.items[0].archived_old, true);
  const mid = (await A('classes')).find(x => x.id === cls12);
  assert.equal(mid.archived, 1, 'lớp 12 đã vào lưu trữ');
  // Học sinh lớp 12 vẫn xem được lớp cũ (bài + điểm còn nguyên).
  const det = await A('classDetail', { id: cls12 });
  assert.equal(det.students.length, 2);
  const undo = await A('undoPromotion', { id: r.promotion_id });
  assert.equal(undo.undone, true);
  assert.equal((await A('classes')).find(x => x.id === cls12).archived, 0, 'hoàn tác mở lại lớp 12');
});

test('hoàn tác quá 7 ngày bị từ chối', async () => {
  const r = await A('promoteClasses', { items: [{ old_id: cls9, new_name: '10A2', excluded: [] }] });
  assert.ok(r.items[0].new_id, '9A2 lên thành 10A2');
  db.prepare('UPDATE class_promotions SET created=? WHERE id=?').run(Date.now() - 8 * 864e5, r.promotion_id);
  assert.match(await A.no('undoPromotion', { id: r.promotion_id }), /quá 7 ngày/);
  const hist = await A('promoteHistory', {});
  assert.equal(hist.items.find(x => x.id === r.promotion_id).can_undo, false);
  // Dọn dẹp bằng tay cho DB thử (không phải tính năng): lớp 10A2 mới ở lại, lớp 9A2 cũ đã lưu trữ — đúng trạng thái đã lên lớp.
  assert.equal((await A('classes')).find(x => x.id === cls9).archived, 1);
});

test('quyền: giáo viên khác và học sinh không đổi/lên lớp được', async () => {
  assert.match(await Bt.no('bulkUpdateClasses', { ids: [cls10], grade: 11 }), /không có quyền|Không tìm thấy lớp/);
  assert.match(await Bt.no('promotePreview', { class_ids: [cls10] }), /không có quyền|Không tìm thấy lớp/);
  assert.match(await Bt.no('promoteClasses', { items: [{ old_id: cls10, new_name: '11A1', excluded: [] }] }), /không có quyền|Không tìm thấy lớp/);
  assert.match(await S['hs.mot'].no('bulkUpdateClasses', { ids: [cls10], grade: 11 }), /quyền|Không tìm thấy/);
  // Quản trị viên làm được trên lớp của giáo viên khác.
  const r = await admin('bulkUpdateClasses', { ids: [clsB], school_year: '2027–2028' });
  assert.equal(r.count, 1);
});

test('hai lớp trùng tên mới trong một lần lên lớp bị chặn, không đổi dở lớp nào', async () => {
  const a = await A('saveClass', { name: '10Z1', grade: 10 });
  const b = await A('saveClass', { name: '10Z1', grade: 10 });
  const err = await A.no('promoteClasses', { items: [
    { old_id: a.id, new_name: '11Z1', excluded: [] },
    { old_id: b.id, new_name: '11Z1', excluded: [] },
  ] });
  assert.match(err, /cùng tên mới/);
  const all = await A('classes');
  assert.equal(all.find(x => x.id === a.id).archived, 0, 'lớp A không đổi dở');
  assert.equal(all.find(x => x.id === b.id).archived, 0, 'lớp B không đổi dở');
  assert.equal(all.some(x => x.name === '11Z1'), false, 'không tạo lớp 11Z1 nào');
});
