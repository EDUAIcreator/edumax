/* Đổi tên đăng nhập (delta 22:11): bí danh tên cũ 30 ngày, dán 2 cột, sao
 * lưu + chặn khi đang thi, hoàn tác 7 ngày, chỉ tạo dòng hợp lệ, tự đăng
 * ký tự tạo tên, đánh dấu chưa đổi mật khẩu tạm.
 * Chạy một file một lúc (không chạy song song với file test khác vì kẹt cổng).
 * Chỉ dùng dữ liệu tự tạo. */
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4400 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-delta-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), S = client(); let cls, passes = {};
const vnToday = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const R8 = (name, dob = '11/10/2011', u = '', p = '', c = '10A1') => [name, dob, 'Nam', c, 'Trường THPT Xuân Giang', u, '', p];
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
async function setup() {
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' });
  await A('login', { username: 'gv.a', pass }); await A('changePassword', { old: pass, pass: P }); await A('login', { username: 'gv.a', pass: P });
  cls = (await A('saveClass', { name: '10A1', grade: 10 })).id;
}
const uid = () => 't' + Math.random().toString(36).slice(2, 10);

test('quy tắc: cùng tên khác ngày sinh; cùng ngày tháng khác năm; trùng hoàn toàn; Đ/đ; dấu tổ hợp; thiếu ngày sinh; 01/02 không thành 02/01', async () => {
  await setup();
  const pv = await A('bulkStudents', { class_id: cls, rows: [
    R8('Đỗ Duy Bình', '11/04/2011'),
    R8('Đỗ Duy Bình', '12/05/2011'),
    R8('Đỗ Duy Bình', '11/04/2012'),
    R8('Đỗ Duy Bình', '11/04/2011'),
    R8('Đàm Hữu An', '07/08/2010'),
    R8('Nguyễn Trung Anh', '07/08/2010'), // Nguyễn viết bằng dấu tổ hợp (e + U+0302)
    R8('Trần Thị Bình', '01/02/2012'),
    R8('Người Thiếu', ''),
  ] });
  const [a, b, c, d, e, f, g, h] = pv.rows;
  assert.equal(a.username, 'doduybinh1104');
  assert.equal(b.username, 'doduybinh1205'); // khác ngày sinh → tên khác
  assert.equal(c.username, 'doduybinh110412'); // cùng ngày tháng, khác năm → +2 số cuối năm
  assert.equal(d.username, 'doduybinh110411'); // trùng hoàn toàn → +2 số cuối năm sinh của em đó
  assert.equal(e.username, 'damhuuan0708'); // Đ/đ → d
  assert.equal(f.username, 'nguyentrunganh0708'); // dấu tổ hợp bị bỏ
  assert.equal(g.username, 'tranthibinh0102'); // 01/02 giữ nguyên, không thành 02/01
  assert.equal(db.prepare("SELECT dob FROM users WHERE username='tranthibinh0102'").get(), undefined); // chưa tạo ở bước xem trước
  assert.ok(h.err && /Thiếu ngày sinh/.test(h.err));
});

test('tạo hàng loạt: tạo 3 em theo quy tắc + 3 em tên cũ để dùng cho các test sau', async () => {
  const r = await A('bulkStudents', { class_id: cls, rows: [R8('Đỗ Duy Bình', '11/04/2011'), R8('Nguyễn Văn An', '07/08/2010'), R8('Trần Thị Bình', '01/02/2012')], confirm: true });
  assert.equal(r.rows[0].username, 'doduybinh1104');
  assert.equal(r.rows[1].username, 'nguyenvanan0708');
  assert.equal(r.rows[2].username, 'tranthibinh0102');
  for (const x of r.rows) passes[x.username] = x.pass;
  assert.equal(db.prepare("SELECT dob FROM users WHERE username='doduybinh1104'").get().dob, '2011-04-11');
  // tên cũ (chưa theo quy tắc) để kiểm tra đổi tên: có ngày sinh lưu thì đổi được
  for (const [u, name, dob] of [['duc.cu', 'Vũ Minh Đức', '11/04/2011'], ['an.cu', 'Nguyễn Văn An', '07/08/2010'], ['binh.cu', 'Trần Thị Bình', '01/02/2012']]) {
    const { pass } = await admin('createUser', { username: u, name, role: 'student', dob });
    passes[u] = pass;
  }
});

test('"Chỉ tạo các dòng hợp lệ": bỏ qua dòng lỗi và dòng trùng chưa chọn', async () => {
  const rows = [R8('Lê Văn Mới', '05/06/2011'), R8('Người Thiếu', ''), R8('Đỗ Duy Bình', '11/04/2011')];
  const pv = await A('bulkStudents', { class_id: cls, rows });
  assert.equal(pv.rows[0].username, 'levanmoi0506');
  assert.ok(pv.rows[1].err);
  assert.ok(pv.rows[2].same, 'dòng trùng họ tên + ngày sinh phải hỏi "cùng một em?"');
  // xác nhận thường vẫn chặn
  await assert.rejects(A('bulkStudents', { class_id: cls, rows, confirm: true }), /dòng lỗi|chưa chọn/);
  const r = await A('bulkStudents', { class_id: cls, rows, confirm: true, onlyValid: true });
  assert.equal(r.skipped, 2);
  assert.equal(r.rows.filter(x => !x.skipped).length, 1);
  assert.equal(r.rows[0].username, 'levanmoi0506');
  passes['levanmoi0506'] = r.rows[0].pass;
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE username='levanmoi0506'").get().n, 1);
  // không còn dòng hợp lệ nào → lỗi rõ ràng, không tạo gì
  await assert.rejects(A('bulkStudents', { class_id: cls, rows: [R8('Người Thiếu', '')], confirm: true, onlyValid: true }), /Không còn dòng hợp lệ/);
});

test('bí danh 30 ngày: đăng nhập bằng tên cũ + đúng mật khẩu thì vào được và thấy tên mới; sai mật khẩu chỉ báo lỗi chung, không lộ tên mới', async () => {
  const pv = await admin('renamePreview');
  const row = pv.rows.find(r => r.oldUsername === 'duc.cu');
  assert.ok(row && row.changed, 'duc.cu phải đổi tên được');
  assert.equal(row.newUsername, 'vuminhduc1104');
  const ap = await admin('renameApply', { rows: [{ id: row.id, newUsername: row.newUsername }] });
  assert.equal(ap.applied.length, 1);
  const alias = db.prepare("SELECT * FROM username_aliases WHERE old_username='duc.cu'").get();
  assert.ok(alias, 'phải ghi bí danh tên cũ');
  assert.equal(alias.new_username, 'vuminhduc1104');
  assert.ok(alias.expires_at - Date.now() > 29 * 864e5 && alias.expires_at - Date.now() <= 30 * 864e5, 'hạn bí danh ~30 ngày');
  // đăng nhập bằng tên mới: không có thông báo đổi tên
  const n1 = client(); const m1 = await n1('login', { username: 'vuminhduc1104', pass: passes['duc.cu'] });
  assert.equal(m1.renamedTo, null);
  // đăng nhập bằng tên cũ + đúng mật khẩu: vào được, trả tên mới
  const n2 = client(); const m2 = await n2('login', { username: 'duc.cu', pass: passes['duc.cu'] });
  assert.equal(m2.renamedTo, 'vuminhduc1104');
  assert.equal(m2.username, 'vuminhduc1104');
  // tên cũ + sai mật khẩu: lỗi chung, không lộ tên mới
  const n3 = client(); const e3 = await n3.no('login', { username: 'duc.cu', pass: 'sai-mat-khau' });
  assert.equal(e3, 'Sai tên đăng nhập hoặc mật khẩu.');
  assert.ok(!e3.includes('vuminhduc1104'), 'không được lộ tên mới khi sai mật khẩu');
  // tên cũ không cấp cho người khác trong 30 ngày
  await assert.rejects(admin('createUser', { username: 'duc.cu', name: 'Người Khác', role: 'student' }), /30 ngày/);
  // sao lưu đã chạy trước khi đổi tên
  assert.ok(existsSync(join(dir, 'backups', vnToday(), 'manifest.json')), 'renameApply phải sao lưu trước');
});

test('bí danh hết hạn: tên cũ không đăng nhập được nữa và được cấp lại', async () => {
  db.prepare("UPDATE username_aliases SET expires_at=? WHERE old_username='duc.cu'").run(Date.now() - 1000);
  const n = client(); await n.no('login', { username: 'duc.cu', pass: passes['duc.cu'] });
  const back = await admin('createUser', { username: 'duc.cu', name: 'Người Dùng Lại', role: 'student' });
  assert.ok(back.pass, 'tên cũ hết hạn thì cấp lại được');
});

test('hoàn tác: trong 7 ngày được, quá 7 ngày bị chặn', async () => {
  const pv = await admin('renamePreview');
  const row = pv.rows.find(r => r.oldUsername === 'an.cu');
  assert.ok(row && row.changed);
  assert.equal(row.newUsername, 'nguyenvanan070810'); // nguyenvanan0708 đã có người dùng
  const ap = await admin('renameApply', { rows: [{ id: row.id, newUsername: row.newUsername }] });
  assert.equal(ap.applied[0].newUsername, 'nguyenvanan070810');
  const u1 = await admin('renameUndo', { batch_id: ap.batch_id });
  assert.equal(u1.restored.length, 1);
  assert.equal(db.prepare("SELECT username FROM users WHERE id=?").get(row.id).username, 'an.cu');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM username_aliases WHERE old_username='an.cu'").get().n, 0, 'hoàn tác xóa bí danh');
  // đổi lại rồi lùi thời gian đợt đổi tên quá 7 ngày
  const ap2 = await admin('renameApply', { rows: [{ id: row.id, newUsername: 'nguyenvanan070810' }] });
  db.prepare("UPDATE username_renames SET at=? WHERE batch_id=?").run(Date.now() - 8 * 864e5, ap2.batch_id);
  await assert.rejects(admin('renameUndo', { batch_id: ap2.batch_id }), /quá 7 ngày/);
  assert.equal(db.prepare("SELECT username FROM users WHERE id=?").get(row.id).username, 'nguyenvanan070810', 'quá hạn thì tên không đổi');
});

test('chặn đổi tên khi học sinh trong danh sách đang làm bài thi', async () => {
  const stu = db.prepare("SELECT id FROM users WHERE username='binh.cu'").get();
  const adminId = db.prepare("SELECT id FROM users WHERE username='admin'").get().id;
  const cid = uid(), sid = uid(), aid = uid();
  db.prepare("INSERT INTO contests(id,owner,title,class_id,code,created) VALUES(?,?,?,?,?,?)").run(cid, adminId, 'Kiểm tra 15 phút', cls, 'KT' + uid().slice(0, 4), Date.now());
  db.prepare("INSERT INTO sets(id,contest_id,exam_id,ver,title,duration) VALUES(?,?,?,?,?,?)").run(sid, cid, null, 1, 'Kiểm tra 15 phút', 15);
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,submitted) VALUES(?,?,?,?,?,NULL)").run(aid, sid, stu.id, 'exam', Date.now());
  const pv = await admin('renamePreview');
  const row = pv.rows.find(r => r.oldUsername === 'binh.cu');
  assert.ok(row && row.changed);
  assert.equal(row.newUsername, 'tranthibinh010212'); // tranthibinh0102 đã có người dùng
  await assert.rejects(admin('renameApply', { rows: [{ id: row.id, newUsername: row.newUsername }] }), /đang làm "Kiểm tra 15 phút"/);
  assert.equal(db.prepare("SELECT username FROM users WHERE id=?").get(stu.id).username, 'binh.cu', 'bị chặn thì không đổi tên em nào');
  db.prepare("UPDATE attempts SET submitted=? WHERE id=?").run(Date.now(), aid); // nộp bài xong
  const ap = await admin('renameApply', { rows: [{ id: row.id, newUsername: row.newUsername }] });
  assert.equal(ap.applied.length, 1);
});

test('dán 2 cột: tên cũ không tồn tại, tên mới đã có người dùng, trùng trong danh sách, giữ nguyên', async () => {
  const r = await admin('renamePreviewPaste', { text: 'vuminhduc1104\tvuminhduc1104\nkhong-ton-tai\tnguoimoi0101\nvuminhduc1104\tnguyenvanan070810\nlevanmoi0506\tlevanmoi0506' });
  const [a, b, c, d] = r.rows;
  assert.equal(r.errors, 2);
  assert.equal(a.oldUsername, 'vuminhduc1104'); assert.equal(a.newUsername, 'vuminhduc1104'); assert.ok(a.unchanged, 'tên cũ = tên mới thì giữ nguyên');
  assert.ok(b.error && /không tồn tại/.test(b.error));
  // (bổ sung 22:48) tên dán tay bắt buộc theo quy tắc ngày sinh: tên đúng của Vũ Minh Đức 11/04/2011 là vuminhduc1104 (tên hiện tại của em), nên dán nguyenvanan070810 bị lỗi quy tắc thay vì lỗi "đã có người dùng" như trước
  assert.ok(c.error && /không theo quy tắc ngày sinh/.test(c.error));
  assert.ok(/vuminhduc1104/.test(c.error));
  assert.equal(d.oldUsername, 'levanmoi0506'); assert.ok(d.unchanged);
  // (bổ sung 22:48) levanmoi050611 không phải tên đúng của Lê Văn Mới 05/06/2011 (tên đúng là levanmoi0506, tên hiện tại của em) nên bị lỗi quy tắc
  const bad = await admin('renamePreviewPaste', { text: 'levanmoi0506\tlevanmoi050611' });
  assert.equal(bad.errors, 1);
  assert.ok(/không theo quy tắc ngày sinh/.test(bad.rows[0].error));
  assert.ok(/levanmoi0506/.test(bad.rows[0].error));
});

test('giáo viên không vào được trang đổi tên', async () => {
  await assert.rejects(A('renamePreview'), /không có quyền/);
  await assert.rejects(A('renameApply', { rows: [] }), /không có quyền/);
  await assert.rejects(A('renamePreviewPaste', { text: 'a\tb' }), /không có quyền/);
});

test('tự đăng ký: xem trước tên tự tạo, đăng ký lưu ngày sinh, thiếu ngày sinh bị từ chối, trùng thì thêm năm sinh', async () => {
  const pv = await admin('registerPreview', { name: 'Đỗ Duy Bình', dob: '11/04/2011' });
  assert.equal(pv.username, 'doduybinh110411'); // doduybinh1104 đã có người dùng → +2 số cuối năm
  const pv2 = await admin('registerPreview', { name: 'Đỗ Duy Bình', dob: '11/04/2012' });
  assert.equal(pv2.username, 'doduybinh110412');
  await assert.rejects(admin('registerPreview', { name: 'Đỗ Duy Bình' }), /Thiếu ngày sinh/);
  await assert.rejects(admin('registerPreview', { name: 'Đỗ Duy Bình', dob: '31/02/2011' }), /Ngày sinh/);
  const g = client();
  const r = await g('register', { name: 'Phạm Thu Hà', dob: '03/09/2012', pass: 'matkhau12345' });
  assert.equal(r.username, 'phamthuha0309');
  assert.equal(db.prepare("SELECT dob FROM users WHERE username='phamthuha0309'").get().dob, '2012-09-03');
  await assert.rejects(g('register', { name: 'Người Thiếu', pass: 'matkhau12345' }), /Thiếu ngày sinh/);
  // nhập tên tay vẫn được
  const r2 = await g('register', { username: 'tay.01', name: 'Nguyễn Tay', pass: 'matkhau12345' });
  assert.equal(r2.username, 'tay.01');
});

test('đánh dấu chưa đổi mật khẩu tạm trong danh sách lớp', async () => {
  const c = await A('classDetail', { id: cls });
  const moi = c.students.find(x => x.username === 'levanmoi0506');
  assert.equal(moi.must, true, 'em mới tạo bằng mật khẩu tạm phải có must=true');
  await S('login', { username: 'levanmoi0506', pass: passes['levanmoi0506'] });
  await S('changePassword', { old: passes['levanmoi0506'], pass: 'matkhaumoi123' });
  const c2 = await A('classDetail', { id: cls });
  assert.equal(c2.students.find(x => x.username === 'levanmoi0506').must, false, 'đổi mật khẩu xong thì hết dấu');
});

test('đổi tên giữ nguyên mã tài khoản, bài làm và điểm', async () => {
  const { pass } = await admin('createUser', { username: 'moi.cu', name: 'Bùi Quốc Bảo', role: 'student', dob: '19/03/2013' });
  const stu = db.prepare("SELECT * FROM users WHERE username='moi.cu'").get();
  const aid = uid(), sid = db.prepare("SELECT id FROM sets LIMIT 1").get().id;
  db.prepare("INSERT INTO attempts(id,set_id,user_id,kind,started,submitted,score,correct,total) VALUES(?,?,?,?,?,?,?,?,?)").run(aid, sid, stu.id, 'exam', Date.now() - 3600e3, Date.now(), 8.5, 17, 20);
  const before = { members: db.prepare("SELECT COUNT(*) n FROM members WHERE user_id=?").get(stu.id).n, attempts: db.prepare("SELECT COUNT(*) n FROM attempts WHERE user_id=?").get(stu.id).n, score: db.prepare("SELECT score,correct,total FROM attempts WHERE id=?").get(aid) };
  const pv = await admin('renamePreview');
  const row = pv.rows.find(r => r.id === stu.id);
  assert.ok(row && row.changed);
  assert.equal(row.newUsername, 'buiquocbao1903');
  const ap = await admin('renameApply', { rows: [{ id: row.id, newUsername: row.newUsername }] });
  assert.equal(ap.applied.length, 1);
  const after = db.prepare("SELECT * FROM users WHERE id=?").get(stu.id);
  assert.equal(after.id, stu.id, 'mã tài khoản không đổi');
  assert.notEqual(after.username, stu.username);
  assert.deepEqual(db.prepare("SELECT score,correct,total FROM attempts WHERE id=?").get(aid), before.score, 'điểm không đổi');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM members WHERE user_id=?").get(stu.id).n, before.members);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM attempts WHERE user_id=?").get(stu.id).n, before.attempts);
});

test('dán 2 cột: tên mới bắt buộc theo quy tắc ngày sinh (Chloe 22:48)', async () => {
  for (const [u, name, dob] of [
    ['sai.cu', 'Đỗ Duy Bình', '11/04/2011'],
    ['trung1.cu', 'Trần Văn Trùng', '05/06/2011'],
    ['trung2.cu', 'Trần Văn Trùng', '05/06/2011'],
  ]) { const { pass } = await admin('createUser', { username: u, name, role: 'student', dob }); passes[u] = pass; }
  const { pass: pThieu } = await admin('createUser', { username: 'thieu.cu', name: 'Người Thiếu Ngày', role: 'student' });
  passes['thieu.cu'] = pThieu;
  // tên dán sai quy tắc → lỗi + hiện tên đúng (doduybinh1104 đã có người dùng → tên đúng là doduybinh110411)
  const bad = await admin('renamePreviewPaste', { text: 'sai.cu\tdoduybinh1104' });
  assert.equal(bad.errors, 1);
  assert.ok(/không theo quy tắc ngày sinh/.test(bad.rows[0].error));
  assert.ok(/doduybinh110411/.test(bad.rows[0].error));
  // tên dán đúng quy tắc → qua
  const ok = await admin('renamePreviewPaste', { text: 'sai.cu\tdoduybinh110411' });
  assert.equal(ok.errors, 0);
  assert.equal(ok.rows[0].newUsername, 'doduybinh110411');
  // em thiếu ngày sinh → lỗi, không tự đoán ngày sinh
  const nodob = await admin('renamePreviewPaste', { text: 'thieu.cu\tnguoithieungay0101' });
  assert.equal(nodob.errors, 1);
  assert.ok(/chưa có ngày sinh/.test(nodob.rows[0].error));
  // hai em trùng tên + ngày tháng: em thứ hai phải kèm năm sinh
  const pair = await admin('renamePreviewPaste', { text: 'trung1.cu\ttranvantrung0506\ntrung2.cu\ttranvantrung0506' });
  assert.equal(pair.errors, 1);
  assert.equal(pair.rows[0].newUsername, 'tranvantrung0506');
  assert.ok(!pair.rows[0].error);
  assert.ok(/không theo quy tắc ngày sinh/.test(pair.rows[1].error));
  assert.ok(/tranvantrung050611/.test(pair.rows[1].error));
  const pairOk = await admin('renamePreviewPaste', { text: 'trung1.cu\ttranvantrung0506\ntrung2.cu\ttranvantrung050611' });
  assert.equal(pairOk.errors, 0);
  // "Giữ nguyên" (tên cũ = tên mới) vẫn qua
  const keep = await admin('renamePreviewPaste', { text: 'sai.cu\tsai.cu' });
  assert.equal(keep.errors, 0);
  assert.ok(keep.rows[0].unchanged);
});
