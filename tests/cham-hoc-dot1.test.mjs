// Mục 3 (28/12) — Quản trị xem tab Chăm học chỉ đọc, máy chủ chặn sửa.
// Thu hẹp theo quyết định của Chloe 17:29: CHỈ khóa riêng tab Chăm học.
// Quản trị bị chặn (403 golden_admin_readonly) ở 2 ghi thuộc tab Chăm học:
// tắt/mở bảng một lớp (goldenClassOff) và đánh dấu câu hỏi hay (qaGood).
// Các công cụ quản lý Bảng vàng khác của quản trị ở tab Quản trị (mức điểm,
// thu hồi điểm, tính lại tổng, tắt/mở toàn cục, đổi biệt danh, xử lý báo
// cáo) GIỮ NGUYÊN như trước mục 3 — test dưới đây khẳng định chúng còn chạy.
// Chạy riêng một file (không chạy song song với file test khác vì kẹt cổng).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4400 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-chamdoc-')); let srv, db;
const P = 'matkhau-kiem-thu';
const mkClient = () => { let c = ''; return { post: async (n, d = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c }, body: JSON.stringify(d) }); const s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json().catch(() => ({})); return { status: r.status, body: j }; } }; };
const admin = mkClient(), A = mkClient(), Bt = mkClient(), s1 = mkClient(), s2 = mkClient();
const ok = async (c, n, d) => { const r = await c.post(n, d); assert.equal(r.status, 200, `${n} phải 200, nhận ${r.status}: ${JSON.stringify(r.body)}`); return r.body; };
const no403 = async (c, n, d, code) => { const r = await c.post(n, d); assert.equal(r.status, 403, `${n} phải 403, nhận ${r.status}: ${JSON.stringify(r.body)}`); if (code) assert.equal(r.body.code, code, `${n} phải có code ${code}, nhận ${r.body.code}`); return r.body; };
let clsA, clsB, u1, u2, qaA, qaB;
const totalOf = uid => db.prepare('SELECT coalesce(total,0) n FROM golden_totals WHERE user_id=?').get(uid)?.n || 0;
const ledgerKind = (uid, kind) => db.prepare('SELECT count(*) n FROM golden_ledger WHERE user_id=? AND kind=?').get(uid, kind).n;
const classOff = cid => db.prepare('SELECT count(*) n FROM golden_class_off WHERE class_id=?').get(cid).n;
const globalOff = () => db.prepare("SELECT value FROM golden_settings WHERE key='public_off'").get()?.value === '1';
const nickOf = uid => db.prepare('SELECT nickname FROM golden_profiles WHERE user_id=?').get(uid)?.nickname ?? null;
// Khôi phục tổng sau test thu hồi (xóa dòng thu hồi rồi tính lại từ sổ điểm).
const setTotal = uid => { const n = db.prepare('SELECT coalesce(sum(points),0) n FROM golden_ledger WHERE user_id=?').get(uid).n; db.prepare(`INSERT INTO golden_totals(user_id,total,updated) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET total=excluded.total,updated=excluded.updated`).run(uid, Math.max(0, n), Date.now()); };

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await ok(admin, 'login', { username: 'admin', pass: P }); await ok(admin, 'changePassword', { old: P, pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await ok(admin, 'createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await ok(c, 'login', { username: n, pass }); await ok(c, 'changePassword', { old: pass, pass: P }); }
  clsA = (await ok(A, 'saveClass', { name: '12A1', grade: 12 })).id;
  clsB = (await ok(Bt, 'saveClass', { name: '12A2', grade: 12 })).id;
  const mkStudent = async (c, cls, username, name) => { const b = await ok(A, 'bulkStudents', { class_id: cls, rows: [[username, name]], confirm: true }); const pass = b.rows[0].pass; await ok(c, 'login', { username, pass }); await ok(c, 'changePassword', { old: pass, pass: P }); return (await ok(c, 'me')).id; };
  // Học sinh tạo qua GV A cho cả hai lớp (GV tạo tài khoản trong phạm vi lớp mình dạy;
  // ở đây dùng chung client A vì bulkStudents của lớp 12A2 cần GV của lớp đó — dùng Bt).
  u1 = await mkStudent(s1, clsA, 'hs.mot', 'Học Sinh Một');
  const b2 = await ok(Bt, 'bulkStudents', { class_id: clsB, rows: [['hs.hai', 'Học Sinh Hai']], confirm: true });
  await ok(s2, 'login', { username: 'hs.hai', pass: b2.rows[0].pass }); await ok(s2, 'changePassword', { old: b2.rows[0].pass, pass: P }); u2 = (await ok(s2, 'me')).id;
  // Điểm Chăm học thật: mỗi em điểm danh +1.
  assert.equal((await ok(s1, 'goldenAttend')).awarded, 1);
  assert.equal((await ok(s2, 'goldenAttend')).awarded, 1);
  // Hai câu hỏi Hỏi đáp (gieo trực tiếp, đủ cột theo server/db.mjs).
  qaA = 'qa-a-' + Date.now(); qaB = 'qa-b-' + Date.now();
  db.prepare('INSERT INTO collab_qa(id,class_id,author_id,lesson,title,body,created) VALUES(?,?,?,?,?,?,?)').run(qaA, clsA, u1, '', 'Câu hỏi lớp A', 'Nội dung', Date.now());
  db.prepare('INSERT INTO collab_qa(id,class_id,author_id,lesson,title,body,created) VALUES(?,?,?,?,?,?,?)').run(qaB, clsB, u2, '', 'Câu hỏi lớp B', 'Nội dung', Date.now());
  // Một báo cáo biệt danh để thử goldenReportDone (mục tiêu đã có hồ sơ).
  db.prepare('INSERT OR IGNORE INTO golden_profiles(user_id,avatar,public,updated) VALUES(?,?,0,?)').run(u1, 'ca-heo', Date.now());
  db.prepare('INSERT INTO golden_reports(id,target_user_id,by_id,reason,created) VALUES(?,?,?,?,?)').run('rep-1', u1, u2, 'Biệt danh không phù hợp', Date.now());
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* ---------- Quản trị: 2 ghi của tab Chăm học bị chặn 403 ---------- */
test('quản trị tắt bảng một lớp (goldenClassOff) -> 403, lớp không bị tắt', async () => {
  await no403(admin, 'goldenClassOff', { class_id: clsA, off: true }, 'golden_admin_readonly');
  assert.equal(classOff(clsA), 0);
});
test('quản trị đánh dấu câu hỏi hay (qaGood) -> 403, không cộng điểm', async () => {
  await no403(admin, 'qaGood', { thread_id: qaA, good: true }, 'golden_admin_readonly');
  assert.equal(db.prepare('SELECT count(*) n FROM golden_goodq WHERE thread_id=?').get(qaA).n, 0);
  assert.equal(totalOf(u1), 1);
});

/* ---------- Quản trị: các công cụ tab Quản trị GIỮ NGUYÊN (còn chạy) ---------- */
test('quản trị sửa mức điểm (goldenRates ghi) vẫn được, rồi trả lại mức cũ', async () => {
  await ok(admin, 'goldenRates', { rates: { attendance: 5 } });
  assert.equal((await ok(admin, 'goldenRates')).rates.attendance, 5, 'mức điểm danh phải đổi thành 5');
  await ok(admin, 'goldenRates', { rates: { attendance: 1 } });
  assert.equal((await ok(admin, 'goldenRates')).rates.attendance, 1, 'mức điểm danh phải trả lại 1');
});
test('quản trị đọc mức điểm vẫn được (nhánh đọc goldenRates)', async () => {
  const r = await ok(admin, 'goldenRates');
  assert.equal(r.rates.attendance, 1); assert.ok(r.defs.attendance, 'thiếu defs mức điểm');
});
test('quản trị thu hồi điểm (goldenRevoke) vẫn được, rồi khôi phục tổng', async () => {
  const r = await ok(admin, 'goldenRevoke', { user_id: u1, points: 1, reason: 'thu hồi thử' });
  assert.equal(r.total, 0);
  assert.equal(ledgerKind(u1, 'revoke'), 1);
  db.prepare("DELETE FROM golden_ledger WHERE user_id=? AND kind='revoke'").run(u1); setTotal(u1);
  assert.equal(totalOf(u1), 1, 'tổng phải khôi phục về 1 cho các test sau');
});
test('quản trị tính lại tổng (goldenRecompute) vẫn được', async () => {
  db.prepare('UPDATE golden_totals SET total=999 WHERE user_id=?').run(u1);
  assert.equal(totalOf(u1), 999);
  const r = await ok(admin, 'goldenRecompute', { user_id: u1 });
  assert.equal(r.users, 1);
  assert.equal(totalOf(u1), 1, 'tổng sai phải được tính lại về 1');
});
test('quản trị tắt/mở Bảng vàng toàn cục (goldenGlobalOff) vẫn được', async () => {
  await ok(admin, 'goldenGlobalOff', { off: true });
  assert.equal(globalOff(), true);
  await ok(admin, 'goldenGlobalOff', { off: false });
  assert.equal(globalOff(), false);
});
test('quản trị đổi biệt danh học sinh (goldenSetNickname) vẫn được, rồi xóa trắng', async () => {
  const r = await ok(admin, 'goldenSetNickname', { user_id: u1, nickname: 'Sao Mới' });
  assert.equal(r.nickname, 'Sao Mới'); assert.equal(nickOf(u1), 'Sao Mới');
  await ok(admin, 'goldenSetNickname', { user_id: u1, nickname: '' });
  assert.equal(nickOf(u1), null);
});
test('quản trị xử lý báo cáo biệt danh (goldenReportDone) vẫn được', async () => {
  // Gieo báo cáo thứ hai để báo cáo rep-1 vẫn mở cho test đọc ở dưới.
  db.prepare('INSERT INTO golden_reports(id,target_user_id,by_id,reason,created) VALUES(?,?,?,?,?)').run('rep-2', u1, u2, 'Báo cáo thử xử lý', Date.now());
  await ok(admin, 'goldenReportDone', { id: 'rep-2' });
  assert.equal(db.prepare("SELECT status FROM golden_reports WHERE id='rep-2'").get().status, 'done');
  assert.equal(db.prepare("SELECT status FROM golden_reports WHERE id='rep-1'").get().status, 'open');
});

/* ---------- Học sinh: không ghi trạng thái bảng ---------- */
test('học sinh ghi trạng thái bảng -> 403', async () => {
  await no403(s1, 'goldenRates', { rates: { attendance: 5 } }, 'auth_forbidden');
  await no403(s1, 'goldenRevoke', { user_id: u2, points: 1, reason: 'x' }, 'auth_forbidden');
  await no403(s1, 'goldenGlobalOff', { off: true }, 'auth_forbidden');
  await no403(s1, 'goldenSetNickname', { user_id: u2, nickname: 'X' }, 'auth_forbidden');
  await no403(s1, 'goldenClassOff', { class_id: clsA, off: true }, 'auth_forbidden');
  await no403(s1, 'qaGood', { thread_id: qaA, good: true }, 'auth_forbidden');
  assert.equal(totalOf(u2), 1); assert.equal(classOff(clsA), 0); assert.equal(globalOff(), false);
});

/* ---------- Giáo viên: chỉ lớp mình dạy ---------- */
test('giáo viên tắt/mở bảng lớp mình được; tắt lớp khác -> 403', async () => {
  await ok(A, 'goldenClassOff', { class_id: clsA, off: true });
  assert.equal(classOff(clsA), 1);
  await no403(A, 'goldenClassOff', { class_id: clsB, off: true });
  assert.equal(classOff(clsB), 0, 'lớp 12A2 không được tắt bởi GV lớp 12A1');
  await ok(A, 'goldenClassOff', { class_id: clsA, off: false });
  assert.equal(classOff(clsA), 0);
  await ok(Bt, 'goldenClassOff', { class_id: clsB, off: true });
  assert.equal(classOff(clsB), 1);
  // Quản trị đọc được danh sách lớp đang tắt (chỉ lớp đang tắt mới có trong danh sách).
  const offList = await ok(admin, 'goldenClassesOff', {});
  assert.equal(offList.list.length, 1); assert.equal(offList.list[0].id, clsB); assert.equal(offList.list[0].off, 1);
  await ok(Bt, 'goldenClassOff', { class_id: clsB, off: false });
  assert.equal(classOff(clsB), 0);
});
test('giáo viên đánh dấu câu hỏi hay ở lớp mình (+1); lớp khác -> 403', async () => {
  const r = await ok(A, 'qaGood', { thread_id: qaA, good: true });
  assert.equal(r.good, true); assert.equal(r.awarded, 1);
  assert.equal(totalOf(u1), 2, 'tác giả câu hỏi lớp A được +1');
  await no403(A, 'qaGood', { thread_id: qaB, good: true });
  assert.equal(db.prepare('SELECT count(*) n FROM golden_goodq WHERE thread_id=?').get(qaB).n, 0);
  assert.equal(totalOf(u2), 1, 'tác giả câu hỏi lớp B không được cộng');
  const r2 = await ok(Bt, 'qaGood', { thread_id: qaB, good: true });
  assert.equal(r2.awarded, 1); assert.equal(totalOf(u2), 2);
});

/* ---------- Học sinh: ghi của chính mình (điểm danh, ẩn tên, hồ sơ) vẫn chạy ---------- */
test('học sinh tự ẩn/hiện tên (rankOptOut) và tự đặt biệt danh vẫn được', async () => {
  assert.deepEqual(await ok(s1, 'rankOptOut', { hidden: true }), { hidden: true });
  assert.equal(db.prepare('SELECT count(*) n FROM rank_hidden WHERE user_id=?').get(u1).n, 1);
  assert.deepEqual(await ok(s1, 'rankOptOut', { hidden: false }), { hidden: false });
  assert.equal(db.prepare('SELECT count(*) n FROM rank_hidden WHERE user_id=?').get(u1).n, 0);
  const p = await ok(s1, 'goldenSetProfile', { nickname: 'CaHeo1' });
  assert.equal(p.nickname, 'CaHeo1'); assert.equal(nickOf(u1), 'CaHeo1');
});

/* ---------- Đọc: quản trị vẫn xem được; giáo viên chỉ thấy lớp mình ---------- */
test('quản trị đọc rankData / goldenBoard / goldenClassesOff / goldenReports được', async () => {
  const r = await ok(admin, 'rankData', { board: 'golden', period: 'week', scope: 'class', class_id: clsA });
  assert.equal(r.classId, clsA); assert.equal(r.classes.length, 2, 'quản trị thấy cả 2 lớp để chọn');
  assert.ok(r.total >= 1, 'phải thấy học sinh có điểm');
  const b = await ok(admin, 'goldenBoard', { period: 'week' });
  assert.equal(typeof b.total, 'number');
  const c = await ok(admin, 'goldenClassesOff', {});
  assert.equal(c.list.length, 0, 'không lớp nào đang tắt nên danh sách rỗng');
  assert.equal(c.globalOff, false);
  const reps = await ok(admin, 'goldenReports', {});
  assert.equal(reps.list.length, 2); assert.equal(reps.list.find(x => x.id === 'rep-1').status, 'open');
});
test('giáo viên rankData với class_id lớp khác -> rơi về lớp mình, không thấy học sinh lớp khác', async () => {
  const r = await ok(A, 'rankData', { board: 'golden', period: 'week', scope: 'class', class_id: clsB });
  assert.equal(r.classId, clsA, 'GV 12A1 xin lớp 12A2 phải rơi về 12A1');
  const names = [...(r.podium || []), ...(r.list || [])].map(x => x.name);
  assert.ok(names.includes('Học Sinh Một'), 'phải thấy HS lớp mình: ' + names.join(','));
  assert.ok(!names.includes('Học Sinh Hai'), 'không được thấy HS lớp khác: ' + names.join(','));
});

/* ---------- Giao diện: tab Lớp của quản trị chỉ đọc; tab Quản trị còn đủ công cụ ---------- */
test('giao diện: tab Lớp chỉ đọc với quản trị; tab Quản trị còn nút/ô nhập sửa', () => {
  const g = readFileSync(new URL('../public/js/golden.js', import.meta.url), 'utf8');
  // Tab Quản trị (adminSection) GIỮ NGUYÊN công cụ: lưu mức điểm, bật/tắt toàn cục, ô nhập mức.
  assert.ok(g.includes('data-a="saveRates"'), 'tab Quản trị phải còn nút Lưu mức điểm');
  assert.ok(g.includes('data-a="setGlobal"'), 'tab Quản trị phải còn nút bật/tắt Bảng vàng');
  assert.ok(g.includes('r_${k}'), 'tab Quản trị phải còn ô nhập mức điểm');
  // Tab Lớp: quản trị không có nút đóng/mở — nút chỉ vẽ khi readOnly=false.
  assert.ok(g.includes('classOffSection(list, globalOff, readOnly'), 'classOffSection phải có nhánh chỉ đọc');
  assert.ok(g.includes('readOnly ?'), 'classOffSection phải ẩn nút khi readOnly');
  assert.ok(g.includes("classOffSection(classes.list, classes.globalOff, role === 'a')"), 'tab Lớp phải truyền readOnly cho quản trị');
});
