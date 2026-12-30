/* R-023: nộp bài khi ảnh bài viết tay còn đang tải thì ảnh MẤT khỏi bài làm.
 * Sửa: submit() chờ các ảnh đang tải xong (waitForIdle/waitUploads) rồi mới
 * nộp; ảnh lỗi/chờ mạng thì báo rõ số ảnh, không nộp thiếu. Hết giờ vẫn giữ
 * +2 phút grace cho ảnh đã chọn trước giờ. Chạy một mình, một lần. */
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { waitForIdle, graceDecision } from '../public/js/essay.js';

/* ---------- Mức helper: chờ ảnh đang tải xong ---------- */
test('R-023 (helper): waitForIdle chờ đến khi hết ảnh đang tải', async () => {
  assert.equal(await waitForIdle(() => 0), true); // không có ảnh chờ: xong ngay
  let n = 2;
  setTimeout(() => { n = 0; }, 120); // ảnh tải xong sau 120 ms
  assert.equal(await waitForIdle(() => n, { timeoutMs: 5000, stepMs: 50 }), true);
});

test('R-023 (helper): waitForIdle hết thời gian thì báo false, không chờ mãi', async () => {
  const t0 = Date.now();
  assert.equal(await waitForIdle(() => 1, { timeoutMs: 300, stepMs: 50 }), false);
  assert.ok(Date.now() - t0 < 2000, 'phải trả về sau ~300 ms, không treo');
  assert.equal(await waitForIdle(() => { throw new Error('x'); }), true); // getter lỗi: coi như hết chờ
});

test('R-023 (helper): grace hết giờ không đổi — +2 phút chỉ cho ảnh đã chọn trước giờ', () => {
  assert.deepEqual(graceDecision({ now: 100, deadline: 50, pending: 2, graceUntil: null }), { action: 'grace' });
  assert.deepEqual(graceDecision({ now: 100, deadline: 50, pending: 0, graceUntil: null }), { action: 'submit' });
  assert.deepEqual(graceDecision({ now: 250, deadline: 50, pending: 2, graceUntil: 200 }), { action: 'submit' });
});

/* ================= Máy chủ: marker ảnh phải còn sau khi nộp ================= */
const PORT = 3900 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-r023-'));
let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.get = p => fetch(B + p, { headers: { cookie: c } }); return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), s1 = client();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
let cls, att, qEssay;
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('chuẩn bị: giáo viên, lớp, học sinh, đề có câu tự luận', async () => {
  await admin('login', { username: 'admin', pass: P });
  await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.r023', name: 'GV R023', role: 'teacher' });
  await A('login', { username: 'gv.r023', pass });
  await A('changePassword', { old: pass, pass: P });
  cls = (await A('saveClass', { name: '11A1', grade: 11 })).id;
  const d = await A('classDetail', { id: cls });
  await s1('register', { username: 'hs.r023', name: 'Học Sinh Kiểm Tra', pass: P, code: d.code }); // tên fixture không chữ số: tự đăng ký live chặn tên có số (đợt 1 lỗi 6); username giữ nguyên hs.r023
  await s1('login', { username: 'hs.r023', pass: P });
  const u1 = (await s1('me')).id;
  await A('approveMember', { class_id: cls, user_id: u1, ok: true });
  const sid = (await A('subjects')).find(s => s.name === 'Hóa học').id;
  const ex = await A('saveExam', { title: 'Đề R-023', subject_id: sid, grade: 11, duration: 30, questions: [{ type: 'mc', text: 'Chất nào là axit?', options: ['H₂SO₄', 'NaOH', 'NaCl', 'CaCO₃'], answer: 0 }, { type: 'essay', text: 'Viết phương trình và giải thích.', pts: 4 }], groups: { mc: 6, essay: 4 }, status: 'ready' });
  const con = (await A('createContest', { title: 'KT R-023', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  const m = await A('monitor', { id: con });
  const i = await s1('contestInfo', { code: m.code });
  att = await s1('startAttempt', { set_id: i.sets[0].id, agree: true });
  qEssay = (await s1('attempt', { id: att.id })).questions.find(q => q.type === 'essay').id;
});

test('R-023 (API): bài nộp sau khi ảnh đã tải xong vẫn giữ marker /file/ cho giáo viên', async () => {
  // Mô phỏng đúng thứ tự mà submit() sau sửa phải đảm bảo: ảnh tải xong
  // (có fileId) → marker chèn vào bài làm → lưu → nộp.
  const f = await s1('upload?kind=img&name=bai-lam.png', 0, { raw: PNG });
  assert.ok(f.id);
  await s1('saveAttempt', { id: att.id, changes: [{ id: qEssay, v: 'Bài làm ![ảnh bài làm](/file/' + f.id + ')', t: 100 }] });
  await s1('submitAttempt', { id: att.id });
  const saved = db.prepare('SELECT saved, submitted FROM attempts WHERE id=?').get(att.id);
  assert.ok(saved.submitted, 'bài đã nộp');
  assert.ok(String(saved.saved).includes('/file/' + f.id), 'bài nộp phải còn marker /file/ của ảnh');
  assert.equal((await A.get('/file/' + f.id)).status, 200); // giáo viên chấm thấy được ảnh
});
