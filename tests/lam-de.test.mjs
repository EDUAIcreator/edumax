// Làm đề — Phần 1: cấu hình kỳ thi (mẫu, lượt làm, định hướng, vào trễ,
// chờ giữa hai lượt, bản chụp cấu hình theo lượt, tự kiểm, không lộ đáp án).
// Chạy một mình: node --test tests/lam-de.test.mjs (không chạy song song).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readdirSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4400 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-lamde-')); let srv, db;
const waitUp = (s, label) => Promise.race([new Promise(r => s.stdout.on('data', d => /đang chạy/.test(d) && r())), new Promise((_, rej) => { s.on('exit', (c) => rej(new Error(label + ' thoát trước khi sẵn sàng, mã ' + c))); setTimeout(() => rej(new Error(label + ' không sẵn sàng sau 15 giây')), 15000); })]);
const client = (base = B) => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${base}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(base + p, { headers: { cookie: c } }); f.text = async p => (await f.get(p)).text(); return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client(), s1 = client(), s2 = client();
let cls, exA, exB, exC, u1, u2;
const spawnSrv = () => spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
before(async () => { srv = spawnSrv(); await waitUp(srv, 'máy chủ test'); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const mc = (i, branch) => ({ id: 'm' + i, type: 'mc', text: 'Câu trắc nghiệm ' + i, options: ['a', 'b', 'c', 'd'], answer: i % 4, ...(branch ? { branch } : {}) });
const tf = (i, branch) => ({ id: 't' + i, type: 'tf', text: 'Câu đúng sai ' + i, options: ['ý 1', 'ý 2', 'ý 3', 'ý 4'], answer: [true, false, true, false], ...(branch ? { branch } : {}) });
const QA = [...Array(24).keys()].map(i => mc(i + 1)).concat([1, 2, 3, 4].map(i => tf(i)));
const GA = { mc: 6, tf: 4 };
const QB = [...Array(24).keys()].map(i => mc(i + 1)).concat([1, 2].map(i => tf(i, 'ICT')), [3, 4].map(i => tf(i, 'CS')));
const GB = { mc: 6, tf_ICT: 4, tf_CS: 4 };
const QC = [mc(1), mc(2), { id: 'm3', type: 'mc', text: 'Câu thiếu đáp án', options: ['a', 'b'], answer: null }];
const submitAnswers = async (c, attemptId, mode) => {
  // Đáp án suy từ chính câu hỏi trong lượt làm (saveExam cấp id mới dạng UUID).
  const a = await c('attempt', { id: attemptId });
  const t = Date.now(); let mi = 0, ti = 0;
  const changes = a.questions.map(q => {
    let v;
    if (q.type === 'mc') { const n = +String(q.text).replace(/\D+/g, ''); const correct = n % 4; v = mode === 'full' ? correct : (mi++ < 12 ? correct : (correct + 1) % 4); }
    else if (q.type === 'tf') v = mode === 'full' ? [true, false, true, false] : (ti++ < 2 ? [true, false, true, false] : [false, true, false, true]);
    else return null;
    return { id: q.id, v, t };
  }).filter(Boolean);
  await c('saveAttempt', { id: attemptId, changes });
  await c('submitAttempt', { id: attemptId });
};
const mkContest = async (c, examId, cfg, extra = {}) => (await c('createContest', { title: 'KT ' + (extra.title || ''), class_ids: [cls], sets: [{ exam_id: examId }], max_attempts: cfg?.max_attempts ?? 5, monitor: 'none', reveal: 'after', open_at: Date.now() - 36e5, close_at: Date.now() + 4 * 36e5, config: cfg || {}, ...extra })).id;

test('chuẩn bị: 1 giáo viên, 1 lớp, 2 học sinh, 3 đề (chuẩn / 2 nhánh / hỏng)', async () => {
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' });
  await A('login', { username: 'gv.a', pass }); await A('changePassword', { old: pass, pass: P });
  const { pass: pb } = await admin('createUser', { username: 'gv.b', name: 'GV B', role: 'teacher' });
  await Bt('login', { username: 'gv.b', pass: pb }); await Bt('changePassword', { old: pb, pass: P });
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id;
  const code = (await A('classDetail', { id: cls })).code;
  const reg = async (c, u) => { await c('register', { username: u, name: 'HS ' + u, pass: P, code }); await c('login', { username: u, pass: P }); return (await c('me')).id; };
  u1 = await reg(s1, 'hs.mot'); u2 = await reg(s2, 'hs.hai');
  for (const uid of [u1, u2]) await A('approveMember', { class_id: cls, user_id: uid, ok: true });
  const sid = (await A('subjects')).find(s => s.name === 'Tin học').id;
  exA = (await A('saveExam', { title: 'Đề chuẩn 24+4', subject_id: sid, grade: 12, duration: 50, questions: QA, groups: GA, status: 'ready' })).id;
  exB = (await A('saveExam', { title: 'Đề hai nhánh', subject_id: sid, grade: 12, duration: 50, questions: QB, groups: GB, status: 'ready' })).id;
  exC = (await A('saveExam', { title: 'Đề hỏng', subject_id: sid, grade: 12, duration: 15, questions: QC, groups: { mc: 9 }, status: 'draft' })).id;
  // Chia sẻ đề chuẩn vào ngân hàng chung để học sinh luyện tập được.
  await A('shareExam', { id: exA, kind: 'Kiểm tra chương', scope: 'student', topic: 'Ôn tập' });
  await admin('reviewExam', { id: exA, ok: true });
});

test('migration Phần 1: bảng mới + cột attempts.config + đã sao lưu trước', async () => {
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name IN ('contest_config','exam_templates')").get().n, 2);
  assert.ok(db.prepare("SELECT 1 FROM pragma_table_info('attempts') WHERE name='config'").get(), 'attempts.config phải tồn tại');
  assert.ok(readdirSync(join(dir, 'backups')).length >= 1, 'phải có ít nhất một bản sao lưu trong data/backups');
  const again = await A('examTemplates');
  assert.deepEqual(again, [], 'chưa có mẫu riêng nào');
});

test('mẫu riêng: lưu / liệt kê / xóa; giáo viên khác không xóa được', async () => {
  const r = await A('saveTemplate', { name: 'Tin 12 — kiểm tra miệng', config: { mode: 'practice', max_attempts: null, display: 'one' } });
  let list = await A('examTemplates');
  assert.equal(list.length, 1); assert.equal(list[0].name, 'Tin 12 — kiểm tra miệng'); assert.equal(list[0].config.mode, 'practice'); assert.equal(list[0].config.max_attempts, null);
  await Bt.no('deleteTemplate', { id: r.id });
  await A('deleteTemplate', { id: r.id });
  assert.deepEqual(await A('examTemplates'), []);
});

test('tự kiểm: đề chuẩn đạt; đề hỏng báo tổng điểm + thiếu đáp án; chưa có danh mục chủ đề', async () => {
  const ok = await A('configCheck', { exam_id: exA, config: {} });
  assert.deepEqual(ok.problems, []); assert.equal(ok.total, 10); assert.ok(ok.equal); assert.match(ok.topicNote || '', /Chưa có danh mục/);
  const bad = await A('configCheck', { exam_id: exC, config: {} });
  assert.ok(bad.problems.some(p => /Tổng điểm bài là/.test(p)), 'phải báo tổng điểm khác 10: ' + bad.problems.join('; '));
  assert.ok(bad.problems.some(p => /chưa chọn đáp án|thiếu đáp án/i.test(p)), 'phải báo câu thiếu đáp án: ' + bad.problems.join('; '));
  const unequal = await A('configCheck', { exam_id: exB, config: {} });
  assert.deepEqual(unequal.problems, [], 'hai nhánh ICT/CS bằng điểm nhau nên không báo lỗi');
  const g2 = { ...GB, tf_CS: 1 };
  const exB2 = (await A('saveExam', { title: 'Đề lệch nhánh', subject_id: (await A('subjects')).find(s => s.name === 'Tin học').id, grade: 12, duration: 50, questions: QB, groups: g2, status: 'draft' })).id;
  const bad2 = await A('configCheck', { exam_id: exB2, config: {} });
  assert.ok(bad2.problems.some(p => /nhánh ICT và CS phải bằng nhau/.test(p)));
});

test('tạo kỳ thi với mẫu Tin THPT 50 phút: cấu hình được lưu và trả về', async () => {
  const con = await mkContest(A, exA, { template: 'tin-thpt' }, { title: 'mẫu' });
  const info = await s1('contestInfo', { code: (await A('monitor', { id: con })).code });
  assert.equal(info.config.template, 'tin-thpt');
  assert.deepEqual(info.config.remind_mins, [10, 5, 1]);
  assert.equal(info.config.mode, 'exam'); assert.equal(info.config.score_mode, 'best');
  assert.equal(info.max, 1);
  const con2 = await mkContest(A, exA, { max_attempts: null, mode: 'practice', display: 'one' }, { title: 'vô hạn' });
  const info2 = await s1('contestInfo', { code: (await A('monitor', { id: con2 })).code });
  assert.equal(info2.max, null, 'không giới hạn lượt thì max = null');
  assert.equal(info2.config.mode, 'practice'); assert.equal(info2.config.display, 'one');
});

test('định hướng: chế độ học sinh chọn thì bắt buộc chọn nhánh; chế độ ấn định thì không cần chọn', async () => {
  const con = await mkContest(A, exB, { branch_mode: 'student' }, { title: 'chọn' });
  const info = await s1('contestInfo', { code: (await A('monitor', { id: con })).code });
  const set = info.sets[0];
  await s1.no('startAttempt', { set_id: set.id, agree: true });
  const a = await s1('startAttempt', { set_id: set.id, agree: true, branch: 'ICT' });
  const att = await s1('attempt', { id: a.id });
  assert.equal(att.cfg.branch_mode, 'student');
  assert.ok(att.cfg, 'phòng thi phải nhận được cấu hình');
  assert.ok(db.prepare('SELECT config FROM attempts WHERE id=?').get(a.id).config, 'bản chụp cấu hình phải lưu theo lượt');
  await s1('submitAttempt', { id: a.id });
  const con2 = await mkContest(A, exB, { branch_mode: 'fixed', branch: 'CS' }, { title: 'ấn định' });
  const info2 = await s1('contestInfo', { code: (await A('monitor', { id: con2 })).code });
  const a2 = await s1('startAttempt', { set_id: info2.sets[0].id, agree: true });
  const att2 = await s1('attempt', { id: a2.id });
  assert.equal(att2.cfg.branch_mode, 'fixed');
  await s1('submitAttempt', { id: a2.id });
});

test('giới hạn lượt + chờ giữa hai lượt + vào trễ', async () => {
  const con = await mkContest(A, exA, { max_attempts: 2, wait_min: 60 }, { title: 'lượt' });
  const code = (await A('monitor', { id: con })).code;
  const info = await s1('contestInfo', { code });
  const a1 = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
  await s1('submitAttempt', { id: a1.id });
  const err = await s1.no('startAttempt', { set_id: info.sets[0].id, agree: true });
  assert.match(err, /nghỉ 60 phút/);
  const con2 = await mkContest(A, exA, { max_attempts: 2, wait_min: 0 }, { title: 'hết lượt' });
  const code2 = (await A('monitor', { id: con2 })).code;
  const info2 = await s1('contestInfo', { code: code2 });
  for (let i = 0; i < 2; i++) { const a = await s1('startAttempt', { set_id: info2.sets[0].id, agree: true }); await s1('submitAttempt', { id: a.id }); }
  assert.match(await s1.no('startAttempt', { set_id: info2.sets[0].id, agree: true }), /hết lượt/);
  const t = Date.now();
  const con3 = (await A('createContest', { title: 'Vào trễ', class_ids: [cls], sets: [{ exam_id: exA }], max_attempts: 5, monitor: 'none', reveal: 'after', open_at: t - 30 * 6e4, close_at: t + 4 * 36e5, config: { late_min: 10 } })).id;
  const info3 = await s1('contestInfo', { code: (await A('monitor', { id: con3 })).code });
  assert.match(await s1.no('startAttempt', { set_id: info3.sets[0].id, agree: true }), /vào trễ/);
});

test('R-001 max_attempts 5: config {} vẫn tôn trọng cột, làm đủ 5 lượt, lượt 6 bị chặn', async () => {
  // Kịch bản lỗi: kỳ thi tạo với max_attempts: 5 + config: {} — trước sửa,
  // normalizeConfig chỉ nhận 1/2/3 nên cấu hình lưu thành 1, lượt 2 đã bị chặn.
  const con = await mkContest(A, exA, { max_attempts: 5 }, { title: 'r001-5' });
  const code = (await A('monitor', { id: con })).code;
  const info = await s1('contestInfo', { code });
  assert.equal(info.max, 5, 'contestInfo.max phải là 5, không phải 1');
  assert.equal(info.config.max_attempts, 5, 'cấu hình lưu phải là 5');
  for (let i = 0; i < 5; i++) { const a = await s1('startAttempt', { set_id: info.sets[0].id, agree: true }); await s1('submitAttempt', { id: a.id }); }
  assert.match(await s1.no('startAttempt', { set_id: info.sets[0].id, agree: true }), /hết lượt/);
  // Đúng kịch bản báo cáo: cột max_attempts = 5, config rỗng — trước sửa cũng rơi về 1.
  const conB = (await A('createContest', { title: 'KT r001-5-rong', class_ids: [cls], sets: [{ exam_id: exA }], max_attempts: 5, monitor: 'none', reveal: 'after', open_at: Date.now() - 36e5, close_at: Date.now() + 4 * 36e5, config: {} })).id;
  const infoB = await s1('contestInfo', { code: (await A('monitor', { id: conB })).code });
  assert.equal(infoB.max, 5, 'config {} + cột 5 thì cấu hình phải là 5');
  for (let i = 0; i < 2; i++) { const a = await s1('startAttempt', { set_id: infoB.sets[0].id, agree: true }); await s1('submitAttempt', { id: a.id }); }
});

test('R-001: 1/2/3 lượt và không giới hạn vẫn đúng; sửa cấu hình giữ lượt làm', async () => {
  const once = async (max, n) => {
    const con = await mkContest(A, exA, { max_attempts: max }, { title: 'r001-' + max });
    const info = await s1('contestInfo', { code: (await A('monitor', { id: con })).code });
    assert.equal(info.max, max, 'max=' + max + ' phải giữ nguyên');
    for (let i = 0; i < n; i++) { const a = await s1('startAttempt', { set_id: info.sets[0].id, agree: true }); await s1('submitAttempt', { id: a.id }); }
    return { con, info };
  };
  const one = await once(1, 1);
  assert.match(await s1.no('startAttempt', { set_id: one.info.sets[0].id, agree: true }), /hết lượt/);
  const three = await once(3, 3);
  assert.match(await s1.no('startAttempt', { set_id: three.info.sets[0].id, agree: true }), /hết lượt/);
  const inf = await once(null, 3); // không giới hạn: làm 3 lượt vẫn được, không chặn
  const extra = await s1('startAttempt', { set_id: inf.info.sets[0].id, agree: true });
  await s1('submitAttempt', { id: extra.id });
  // Lưu cấu hình không ghi lượt làm thì giữ theo cột (không rơi về 1).
  const keep = await mkContest(A, exA, { max_attempts: 5 }, { title: 'r001-giu' });
  await A('saveContestConfig', { id: keep, config: { mode: 'practice' } });
  const kept = await s1('contestInfo', { code: (await A('monitor', { id: keep })).code });
  assert.equal(kept.max, 5, 'saveContestConfig không ghi max_attempts thì giữ 5 theo cột');
  assert.equal(kept.config.mode, 'practice');
  // Sửa kỳ thi: đổi cột qua updateContest (không gửi config) thì cấu hình theo cột mới…
  await A('updateContest', { id: keep, title: 'KT r001-giu', class_ids: [cls], sets: [{ exam_id: exA }], max_attempts: 2, monitor: 'none', reveal: 'after', open_at: Date.now() - 36e5, close_at: Date.now() + 4 * 36e5 });
  const upd = await s1('contestInfo', { code: (await A('monitor', { id: keep })).code });
  assert.equal(upd.max, 2, 'updateContest đổi cột xuống 2 thì cấu hình phải theo 2');
  // …và gửi kèm config thì config thắng.
  await A('updateContest', { id: keep, title: 'KT r001-giu', class_ids: [cls], sets: [{ exam_id: exA }], max_attempts: 2, monitor: 'none', reveal: 'after', open_at: Date.now() - 36e5, close_at: Date.now() + 4 * 36e5, config: { max_attempts: 4 } });
  const upd2 = await s1('contestInfo', { code: (await A('monitor', { id: keep })).code });
  assert.equal(upd2.max, 4, 'updateContest kèm config max_attempts 4 thì cấu hình phải là 4');
});


test('bản chụp cấu hình: đổi cấu hình sau khi bắt đầu chỉ áp dụng cho lượt mới', async () => {
  const con = await mkContest(A, exA, { mode: 'exam', max_attempts: 2 }, { title: 'khóa' });
  const code = (await A('monitor', { id: con })).code;
  const info = await s1('contestInfo', { code });
  const a1 = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
  await A('saveContestConfig', { id: con, config: { mode: 'practice', max_attempts: 2 } });
  const att1 = await s1('attempt', { id: a1.id });
  assert.equal(att1.cfg.mode, 'exam', 'lượt đang làm giữ chế độ Thi');
  await s1('submitAttempt', { id: a1.id });
  const a2 = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
  const att2 = await s1('attempt', { id: a2.id });
  assert.equal(att2.cfg.mode, 'practice', 'lượt mới dùng cấu hình mới');
  await s1('submitAttempt', { id: a2.id });
});

test('chính sách điểm: cao nhất / lần cuối / trung bình', async () => {
  const runMode = async mode => {
    const con = await mkContest(A, exA, { max_attempts: 2, score_mode: mode }, { title: mode });
    const code = (await A('monitor', { id: con })).code;
    const info = await s1('contestInfo', { code });
    const a1 = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
    await submitAnswers(s1, a1.id, 'full');
    const a2 = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
    await submitAnswers(s1, a2.id, 'half');
    const after = await s1('contestInfo', { code });
    return after.sets[0].final;
  };
  assert.equal(await runMode('best'), 10);
  assert.equal(await runMode('last'), 5);
  assert.equal(await runMode('avg'), 7.5);
});

test('điểm cũ không đổi: hai nhánh đều chấm đủ 10; nửa bài đúng = 5 điểm', async () => {
  const con = await mkContest(A, exB, {}, { title: 'điểm' });
  const code = (await A('monitor', { id: con })).code;
  const info = await s1('contestInfo', { code });
  for (const [student, branch] of [[s1, 'ICT'], [s2, 'CS']]) {
    const a = await student('startAttempt', { set_id: info.sets[0].id, agree: true, branch });
    await submitAnswers(student, a.id, 'full');
    const r = await student('result', { id: a.id });
    assert.equal(r.score, 10, `nhánh ${branch} làm đúng hết phải được 10`);
  }
  const con2 = await mkContest(A, exA, {}, { title: 'nửa bài' });
  const code2 = (await A('monitor', { id: con2 })).code;
  const info2 = await s2('contestInfo', { code: code2 });
  const a = await s2('startAttempt', { set_id: info2.sets[0].id, agree: true });
  await submitAnswers(s2, a.id, 'half');
  const r = await s2('result', { id: a.id });
  assert.equal(r.score, 5, '12 trắc nghiệm đúng (3 điểm) + 2 đúng/sai đúng (2 điểm) = 5');
});

test('API khi đang làm không lộ đáp án, lời giải hay chủ đề', async () => {
  const con = await mkContest(A, exA, {}, { title: 'rò rỉ' });
  const code = (await A('monitor', { id: con })).code;
  const info = await s1('contestInfo', { code });
  const a = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
  const att = await s1('attempt', { id: a.id });
  const raw = JSON.stringify(att);
  assert.ok(!/"answer"|"explain"|"guide"|"key"/.test(raw), 'phản hồi attempt không được chứa đáp án/lời giải');
  assert.equal(att.questions.length, 28);
  assert.ok(att.questions.every(q => q.options.every(o => 'i' in o && 't' in o)), 'phương án chỉ có số thứ tự và nội dung');
  await s1('submitAttempt', { id: a.id });
});

test('luyện tập: bắt đầu không cần mã kỳ thi, chế độ practice', async () => {
  const a = await s1('startPractice', { id: exA });
  const att = await s1('attempt', { id: a.id });
  assert.equal(att.mode, 'practice');
  assert.equal(att.cfg.mode, 'practice');
  await s1('submitAttempt', { id: a.id });
});

/* ---------- Làm đề — Phần 2+3: trang trước khi làm + phòng thi ---------- */

test('trang trước khi làm: thang điểm bằng lời, số câu theo nhánh, nhánh ấn định, không giới hạn lượt', async () => {
  const con = await mkContest(A, exB, { mode: 'exam', max_attempts: null, branch_mode: 'student' }, { title: 'truoc-khi-lam' });
  const code = (await A('monitor', { id: con })).code;
  const info = await s1('contestInfo', { code });
  const s = info.sets[0];
  assert.equal(info.max, null, 'không giới hạn lượt thì max=null');
  assert.equal(info.mode, 'exam');
  assert.equal(info.fixedBranch, null);
  assert.match(s.scale, /Thang điểm 10: mỗi câu trắc nghiệm 0,25 điểm, mỗi câu Đúng\/Sai/);
  assert.deepEqual(s.counts, { total: 28, ICT: 26, CS: 26 }, '24 chung + 2 ICT + 2 CS = 28 câu; mỗi nhánh làm 26 câu');
  assert.ok(s.branchScales.ICT.includes('Tin học ứng dụng') && s.branchScales.CS.includes('Khoa học máy tính'));
  assert.equal(s.doing, undefined);
  assert.equal(s.used, 0);
  // Nhánh ấn định: học sinh thấy fixedBranch, không cần chọn.
  const con2 = await mkContest(A, exB, { mode: 'exam', max_attempts: 1, branch_mode: 'fixed', branch: 'ICT' }, { title: 'an-dinh' });
  const code2 = (await A('monitor', { id: con2 })).code;
  const info2 = await s1('contestInfo', { code: code2 });
  assert.equal(info2.fixedBranch, 'ICT');
  const a2 = await s1('startAttempt', { set_id: info2.sets[0].id, agree: true });
  assert.ok(a2.id);
  await s1('submitAttempt', { id: a2.id });
});

test('làm dở: contestInfo báo đang làm + còn bao nhiêu phút; bắt đầu lại thì về đúng lượt cũ', async () => {
  const con = await mkContest(A, exA, { mode: 'exam', max_attempts: 2 }, { title: 'lam-do' });
  const code = (await A('monitor', { id: con })).code;
  const info = await s1('contestInfo', { code });
  const a = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
  const info2 = await s1('contestInfo', { code });
  assert.equal(info2.sets[0].doing, a.id);
  assert.ok(info2.sets[0].doingLeft > 40 && info2.sets[0].doingLeft <= 50, 'còn ~50 phút');
  const again = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
  assert.equal(again.id, a.id, 'bắt đầu lại khi đang làm dở thì về đúng lượt cũ');
  await s1('submitAttempt', { id: a.id });
});

test('luyện tập: practiceInfo có thang điểm/số câu; bắt đầu lại thì về đúng lượt đang luyện', async () => {
  const info = await s1('practiceInfo', { id: exA });
  assert.match(info.scale, /Thang điểm 10/);
  assert.equal(info.counts.total, 28);
  assert.equal(info.doing, undefined);
  const a = await s1('startPractice', { id: exA });
  const info2 = await s1('practiceInfo', { id: exA });
  assert.equal(info2.doing, a.id);
  assert.ok(info2.doingLeft > 40 && info2.doingLeft <= 50);
  const again = await s1('startPractice', { id: exA });
  assert.equal(again.id, a.id);
  await s1('submitAttempt', { id: a.id });
});

test('kiểm tra từng câu: chỉ luyện tập mới được; chỉ trả đúng 1 câu, không lộ đáp án khác', async () => {
  // Luyện tập: kiểm tra 1 câu MC đúng (100%), 1 câu Đúng/Sai đúng 3/4 ý (50%).
  const pa = await s1('startPractice', { id: exA });
  const att = await s1('attempt', { id: pa.id });
  const mcQ = att.questions.find(q => q.type === 'mc');
  const tfQ = att.questions.find(q => q.type === 'tf');
  const mcN = +String(mcQ.text).replace(/\D+/g, '');
  const t = Date.now();
  await s1('saveAttempt', { id: pa.id, changes: [{ id: mcQ.id, v: mcN % 4, t }, { id: tfQ.id, v: [true, false, false, false], t }] });
  const okMc = await s1('checkAnswer', { id: pa.id, qid: mcQ.id });
  assert.equal(okMc.pct, 100); assert.equal(okMc.correct, true); assert.equal(okMc.max, 0.25); assert.equal(okMc.pts, 0.25);
  assert.ok(!('answer' in okMc) && !JSON.stringify(okMc).includes('"answer"'), 'không trả đáp án');
  const okTf = await s1('checkAnswer', { id: pa.id, qid: tfQ.id });
  assert.equal(okTf.pct, 50); assert.equal(okTf.partial, true); assert.equal(okTf.max, 1); assert.equal(okTf.pts, 0.5);
  await s1('submitAttempt', { id: pa.id });
  // Chế độ Thi: kiểm tra từng câu bị từ chối.
  const con = await mkContest(A, exA, { mode: 'exam', max_attempts: 5 }, { title: 'thi-khong-kiem' });
  const code = (await A('monitor', { id: con })).code;
  const info = await s1('contestInfo', { code });
  const ea = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
  const eatt = await s1('attempt', { id: ea.id });
  await s1.no('checkAnswer', { id: ea.id, qid: eatt.questions[0].id });
  await s1('submitAttempt', { id: ea.id });
});

test('hai tab: lưu cùng câu thì bản mới hơn thắng theo từng câu; câu chỉ tab kia lưu vẫn giữ', async () => {
  const a = await s1('startPractice', { id: exA });
  const att = await s1('attempt', { id: a.id });
  const [q1, q2] = att.questions.filter(q => q.type === 'mc').slice(0, 2);
  const n1 = +String(q1.text).replace(/\D+/g, ''), n2 = +String(q2.text).replace(/\D+/g, '');
  const now = Date.now();
  // Tab A lưu câu 1 đúng, mốc thời gian mới; tab B lưu câu 1 sai, mốc cũ hơn.
  await s1('saveAttempt', { id: a.id, changes: [{ id: q1.id, v: n1 % 4, t: now + 10000 }] });
  await s1('saveAttempt', { id: a.id, changes: [{ id: q1.id, v: (n1 % 4 + 1) % 4, t: now - 10000 }] });
  // Tab B lưu câu 2 (chỉ tab B có) — phải giữ.
  await s1('saveAttempt', { id: a.id, changes: [{ id: q2.id, v: n2 % 4, t: now }] });
  const back = await s1('attempt', { id: a.id });
  assert.equal(back.saved[q1.id], n1 % 4, 'câu 1 giữ bản mới hơn (tab A)');
  assert.equal(back.saved[q2.id], n2 % 4, 'câu 2 của tab B vẫn giữ');
  await s1('submitAttempt', { id: a.id });
});

test('tải lại trang: attempt trả lại đáp án đã lưu, cờ đánh dấu và câu đã xem', async () => {
  const a = await s1('startPractice', { id: exA });
  const att = await s1('attempt', { id: a.id });
  const q = att.questions.find(x => x.type === 'mc');
  const n = +String(q.text).replace(/\D+/g, '');
  await s1('saveAttempt', { id: a.id, changes: [{ id: q.id, v: n % 4, t: Date.now() }], flags: [q.id], seen: [att.questions[1].id, att.questions[2].id] });
  const back = await s1('attempt', { id: a.id });
  assert.equal(back.saved[q.id], n % 4);
  assert.deepEqual(back.flags, [q.id]);
  assert.ok(Array.isArray(back.seen) && back.seen.includes(att.questions[1].id), 'câu đã xem phải còn sau khi tải lại');
  await s1('submitAttempt', { id: a.id });
});

test('nộp bài trống: không lỗi, điểm 0', async () => {
  const con = await mkContest(A, exA, { mode: 'exam', max_attempts: 5 }, { title: 'nop-trong' });
  const code = (await A('monitor', { id: con })).code;
  const info = await s1('contestInfo', { code });
  const a = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
  await s1('submitAttempt', { id: a.id });
  const r = await s1('result', { id: a.id });
  assert.equal(r.score, 0);
  assert.equal(r.correct, 0);
});

test('hết giờ: quá hạn thì máy chủ tự nộp theo phần đã lưu', async () => {
  const b = await s1('startPractice', { id: exA });
  const att = await s1('attempt', { id: b.id });
  const t = Date.now();
  const changes = att.questions.map(q => {
    if (q.type === 'mc') { const n = +String(q.text).replace(/\D+/g, ''); return { id: q.id, v: n % 4, t }; }
    if (q.type === 'tf') return { id: q.id, v: [true, false, true, false], t };
    return null;
  }).filter(Boolean);
  await s1('saveAttempt', { id: b.id, changes });
  db.prepare('UPDATE attempts SET deadline=? WHERE id=?').run(Date.now() - 60000, b.id);
  const back = await s1('attempt', { id: b.id });
  assert.equal(back.submitted, true, 'quá hạn + grace thì lần đọc sau thấy đã nộp');
  const r = await s1('result', { id: b.id });
  assert.equal(r.score, 10, 'chấm theo phần đã lưu trước khi hết giờ');
});

test('câu Đúng/Sai 500 ký tự + đoạn mã dài + bảng 6 cột: lưu và chấm bình thường', async () => {
  const sid = (await A('subjects')).find(s => s.name === 'Tin học').id;
  const longTf = { id: 'tf-long', type: 'tf', text: 'Câu đúng sai dài', options: ['Ý thứ nhất: ' + 'giải thích rất dài '.repeat(30), 'ý 2', 'ý 3', 'ý 4'], answer: [true, false, true, false] };
  assert.ok(longTf.options[0].length > 500, 'ý Đúng/Sai dài hơn 500 ký tự');
  const codeQ = { id: 'mc-code', type: 'mc', text: 'Đoạn mã sau in ra gì?\n```python\ndef f(n):\n    s = 0\n    for i in range(n):\n        s += i * i\n    return s\nprint(f(10))\n```', options: ['285', '100', '55', 'Lỗi'], answer: 0 };
  const tableQ = { id: 'mc-tbl', type: 'mc', text: 'Bảng dữ liệu:\n| Mã | Tên | Toán | Lý | Hóa | Tin |\n|---|---|---|---|---|---|\n| A01 | An | 9 | 8 | 7 | 10 |\n| A02 | Bình | 8 | 9 | 9 | 9 |', options: ['An', 'Bình', 'Cả hai', 'Không ai'], answer: 0 };
  const exD = (await A('saveExam', { title: 'Đề dài', subject_id: sid, grade: 12, duration: 30, questions: [longTf, codeQ, tableQ], groups: { tf: 4, mc: 6 }, status: 'ready' })).id;
  await A('shareExam', { id: exD, kind: 'Kiểm tra chương', scope: 'student', topic: 'Ôn tập' });
  await admin('reviewExam', { id: exD, ok: true });
  const a = await s1('startPractice', { id: exD });
  const att = await s1('attempt', { id: a.id });
  assert.equal(att.questions.length, 3);
  assert.ok(att.questions.find(q => q.type === 'tf').options[0].t.length > 500);
  assert.ok(att.questions.find(q => q.id && q.text.includes('def f(n)')));
  const t = Date.now();
  await s1('saveAttempt', { id: a.id, changes: att.questions.map(q => ({ id: q.id, v: q.type === 'tf' ? [true, false, true, false] : 0, t })) });
  await s1('submitAttempt', { id: a.id });
  const r = await s1('result', { id: a.id });
  assert.equal(r.score, 10);
});

/* ---------- Làm đề — Phần 6: bộ đề ---------- */
let exE1, exE2, set6;
test('bộ đề chuẩn bị: 2 đề mới (1 giao qua kỳ thi, 1 luyện qua ngân hàng)', async () => {
  const sid = (await A('subjects')).find(s => s.name === 'Tin học').id;
  exE1 = (await A('saveExam', { title: 'Đề bộ 1', subject_id: sid, grade: 12, duration: 15, questions: [mc(1), mc(2), mc(3), mc(4)], groups: { mc: 10 }, status: 'ready' })).id;
  exE2 = (await A('saveExam', { title: 'Đề bộ 2', subject_id: sid, grade: 12, duration: 15, questions: [mc(1), mc(2), mc(3), mc(4)], groups: { mc: 10 }, status: 'ready' })).id;
  await A('shareExam', { id: exE2, kind: 'Kiểm tra chương', scope: 'student', topic: 'Ôn tập' });
  await admin('reviewExam', { id: exE2, ok: true });
  set6 = (await A('saveExamSet', { title: 'Đề chính thức 2025', items: [{ exam_id: exE1, code: '0503' }, { exam_id: exE2, code: '0504' }] })).id;
});

test('bộ đề: xem / mã trùng bị chặn / thiếu mã bị chặn / giáo viên khác không sửa/xóa được', async () => {
  const list = await A('examSets');
  assert.equal(list.length, 1); assert.equal(list[0].title, 'Đề chính thức 2025'); assert.equal(list[0].count, 2);
  await A.no('saveExamSet', { title: 'Trùng mã', items: [{ exam_id: exE1, code: '0503' }, { exam_id: exE2, code: '0503' }] });
  await A.no('saveExamSet', { title: 'Thiếu mã', items: [{ exam_id: exE1, code: '' }] });
  await Bt.no('saveExamSet', { id: set6, title: 'Đổi tên trộm', items: [{ exam_id: exE1, code: '0503' }] });
  await Bt.no('deleteExamSet', { id: set6 });
  const d = await s1('examSet', { id: set6 });
  assert.equal(d.items[0].code, '0503'); assert.equal(d.items[0].state, 'todo'); assert.equal(d.items[0].best, null);
  assert.equal(d.items[0].count, 4, 'đề bộ 1 có 4 câu');
  const nav = await s1('examSet', { id: set6, exam_id: exE2 });
  assert.deepEqual(nav.nav, { i: 2, total: 2, prev: exE1, next: null });
});

test('bộ đề: trạng thái Chưa làm / Đang làm / Đã xong + điểm cao nhất theo lượt tốt nhất', async () => {
  // Học sinh luyện dở đề exE2 rồi nộp.
  const p = await s1('startPractice', { id: exE2 });
  let d = await s1('examSet', { id: set6 });
  assert.equal(d.items[1].state, 'doing', 'đang luyện dở exE2');
  await s1('submitAttempt', { id: p.id });
  // Kỳ thi trên exE1: làm đúng 2/4 câu = 5 điểm, rồi làm lại đúng hết = 10.
  const con = await mkContest(A, exE1, { max_attempts: 3 }, { title: 'bo-de' });
  const info = await s1('contestInfo', { code: (await A('monitor', { id: con })).code });
  const half = async () => {
    const at = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
    const att = await s1('attempt', { id: at.id });
    const t = Date.now();
    const changes = att.questions.map((q, i) => { const n = +String(q.text).replace(/\D+/g, ''); return { id: q.id, v: i < 2 ? n % 4 : (n % 4 + 1) % 4, t }; });
    await s1('saveAttempt', { id: at.id, changes });
    await s1('submitAttempt', { id: at.id });
  };
  await half();
  d = await s1('examSet', { id: set6 });
  assert.equal(d.items[0].state, 'done'); assert.equal(d.items[0].best, 5, 'đúng 2/4 câu × 2,5 = 5 điểm');
  assert.equal(d.items[1].state, 'done', 'đã nộp bài luyện exE2');
  const a2 = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
  await submitAnswers(s1, a2.id, 'full');
  d = await s1('examSet', { id: set6 });
  assert.equal(d.items[0].best, 10, 'làm lại đúng hết thì điểm cao nhất lên 10');
  await A('deleteExamSet', { id: set6 });
  assert.deepEqual(await A('examSets'), []);
});
