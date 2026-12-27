/* Công thức (phần 3): ô làm bài tự luận — bàn phím theo môn, gợi ý hóa,
 * dấu ảnh, +2 phút tải ảnh, quyền xem ảnh. Chạy một mình, một lần. */
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { chemUnicode, chemSuggest, insertAt, photoMarkers, KEYBOARDS, PUNNETT, graceDecision, subjectFor } from '../public/js/essay.js';

/* --- KaTeX + core.js (rich) với stub trình duyệt tối thiểu: chỉ chặn nhịp
 * tim (setInterval/setTimeout) trong lúc import, rồi trả lại hàm thật. --- */
const katexMod = { exports: {} };
new Function('module', 'exports', readFileSync(new URL('../public/vendor/katex/katex.min.js', import.meta.url), 'utf8'))(katexMod, katexMod.exports);
const katex = katexMod.exports;
new Function('self', readFileSync(new URL('../public/vendor/katex/contrib/mhchem.min.js', import.meta.url), 'utf8'))({ katex });
globalThis.window = { katex };
globalThis.katex = katex; // core.js dùng cả `window.katex` lẫn `katex` trần
globalThis.addEventListener = () => {};
const realSI = globalThis.setInterval, realST = globalThis.setTimeout;
globalThis.setInterval = () => 0; globalThis.setTimeout = () => 0;
const { rich, st } = await import('../public/js/core.js');
globalThis.setInterval = realSI; globalThis.setTimeout = realST;

test('hóa: gợi ý Unicode đúng mọi dạng, không gợi ý nhầm', () => {
  const cases = [['H2SO4', 'H₂SO₄'], ['SO42-', 'SO₄²⁻'], ['Ca2+', 'Ca²⁺'], ['Al2(SO4)3', 'Al₂(SO₄)₃'], ['NH4+', 'NH₄⁺'], ['Fe3+', 'Fe³⁺'], ['CO32-', 'CO₃²⁻'], ['NO3-', 'NO₃⁻'], ['Cu2+', 'Cu²⁺'], ['(NH4)2SO4', '(NH₄)₂SO₄'], ['Na+', 'Na⁺'], ['Cl-', 'Cl⁻'], ['H2O', 'H₂O'], ['Fe2O3', 'Fe₂O₃'], ['Ba2+', 'Ba²⁺'], ['Mg(OH)2', 'Mg(OH)₂'], ['H3O+', 'H₃O⁺'], ['Fe(CN)63-', 'Fe(CN)₆³⁻'], ['C12H22O11', 'C₁₂H₂₂O₁₁'], ['H2+', 'H²⁺'], ['OH-', 'OH⁻'], ['Zn2+', 'Zn²⁺']];
  for (const [a, w] of cases) assert.equal(chemUnicode(a), w, a);
  assert.equal(chemUnicode('NaOH'), null); // không có số, không dấu điện tích
  assert.equal(chemUnicode('Câu2'), null); // không gợi ý trong từ thường
  assert.equal(chemUnicode('10A1'), null);
  assert.deepEqual(chemSuggest('Tính H2SO4', 10), { start: 5, end: 10, from: 'H2SO4', to: 'H₂SO₄' });
  assert.equal(chemSuggest('Câu 2', 5), null);
  assert.equal(chemSuggest('lớp 10A1', 8), null);
});

test('chèn công thức vào vị trí con trỏ', () => {
  const r = insertAt('ab cd', 3, 3, '$\\frac{|}{}$');
  assert.equal(r.text, 'ab $\\frac{}{}$cd');
  assert.equal(r.start, 10); // con trỏ nằm trong ngoặc đầu của phân số
  const r2 = insertAt('ab', 2, 2, 'x');
  assert.deepEqual([r2.text, r2.start], ['abx', 3]);
  const r3 = insertAt('H2SO4', 5, 5, '₂');
  assert.equal(r3.text, 'H2SO4₂');
});

test('bàn phím từng môn: đủ nút, mọi đoạn $...$ đều vẽ được bằng KaTeX', () => {
  assert.deepEqual(Object.keys(KEYBOARDS).sort(), ['bio', 'chem', 'cs', 'general', 'math', 'physics']);
  for (const [subj, btns] of Object.entries(KEYBOARDS)) {
    assert.ok(btns.length >= 8, subj + ' quá ít nút');
    for (const b of btns) {
      if (typeof b.ins !== 'string' || !b.ins.includes('$')) continue;
      const inner = b.ins.replace(/\|/g, '').slice(1, -1);
      katex.renderToString(inner, { throwOnError: true, strict: 'ignore' });
    }
  }
  assert.ok(KEYBOARDS.math.some(b => b.k === 'essay.kb_frac'));
  assert.ok(KEYBOARDS.math.some(b => b.k === 'essay.kb_sys'));
  assert.ok(KEYBOARDS.physics.some(b => b.k === 'essay.kb_pow10'));
  assert.ok(KEYBOARDS.chem.some(b => b.k === 'essay.kb_arrow'));
  assert.ok(KEYBOARDS.bio.some(b => b.k === 'essay.kb_punnett'));
  assert.ok(KEYBOARDS.cs.some(b => b.k === 'essay.kb_code'));
  assert.equal(subjectFor('Hóa học'), 'chem');
  assert.equal(subjectFor('Tin học'), 'cs');
  assert.equal(subjectFor('Vật lí'), 'physics');
  assert.equal(subjectFor('Toán'), 'math');
  assert.equal(subjectFor('Sinh học'), 'bio');
  assert.equal(subjectFor('Ngữ văn'), 'general');
  assert.equal(subjectFor(null), 'general');
});

test('bảng Punnett kẻ sẵn, dấu ảnh trong bài làm', () => {
  assert.ok(PUNNETT.startsWith('```'));
  assert.ok(PUNNETT.includes('F₁') && PUNNETT.includes('P:'));
  assert.deepEqual(photoMarkers('làm bài ![ảnh bài làm](/file/abc-123) xong ![x](/file/def-456)'), ['abc-123', 'def-456']);
  assert.deepEqual(photoMarkers('không có ảnh'), []);
  assert.deepEqual(photoMarkers('![x](https://a/b.png)'), []); // chỉ /file/ nội bộ
});

test('+2 phút: chỉ khi hết giờ, còn ảnh đang tải, chưa dùng', () => {
  assert.deepEqual(graceDecision({ now: 100, deadline: 50, pending: 2, graceUntil: null }), { action: 'grace' });
  assert.deepEqual(graceDecision({ now: 100, deadline: 50, pending: 0, graceUntil: null }), { action: 'submit' });
  assert.deepEqual(graceDecision({ now: 40, deadline: 50, pending: 2, graceUntil: null }), { action: 'wait' }); // chưa hết giờ: cứ làm tiếp
  assert.deepEqual(graceDecision({ now: 100, deadline: 50, pending: 2, graceUntil: 200 }), { action: 'wait', graceLeft: 100 });
  assert.deepEqual(graceDecision({ now: 250, deadline: 50, pending: 2, graceUntil: 200 }), { action: 'submit' });
  assert.deepEqual(graceDecision({ now: 100, deadline: 50, pending: 0, graceUntil: 200 }), { action: 'submit' });
});

test('rich(): ảnh bài làm vẽ thành <img>, mã độc vẫn bị thoát, công thức lỗi có huy hiệu', () => {
  const out = String(rich('Bài làm ![ảnh bài làm](/file/abc-123) và $x^2$'));
  assert.ok(out.includes('<img class="qimg" src="/file/abc-123"'));
  assert.ok(out.includes('katex'));
  const bad = String(rich('<script>alert(1)</script> ![x](/file/abc)'));
  assert.ok(!bad.includes('<script>') && bad.includes('&lt;script&gt;'));
  const ext = String(rich('![x](https://evil/a.png)'));
  assert.ok(!ext.includes('<img'));
  st.me = { role: 'student' };
  assert.ok(String(rich('$\\badcmd{x}$')).includes('fx-miss')); // học sinh chỉ thấy chữ thay thế (mã nguồn nằm trong title cho giáo viên kiểm tra)
  st.me = { role: 'teacher' };
  assert.ok(String(rich('$\\badcmd{x}$')).includes('fx-bad'));
  st.me = null;
});

/* ================= Máy chủ ================= */
const PORT = 3900 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-essay-'));
let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(B + p, { headers: { cookie: c } }); return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), s1 = client(), s2 = client();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
let cls, sidHoa, ex, exMc, con, att, qEssay, fileId;
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('chuẩn bị: giáo viên, lớp, 2 học sinh, đề Hóa có câu tự luận', async () => {
  await admin('login', { username: 'admin', pass: P });
  await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.hoa', name: 'GV Hóa', role: 'teacher' });
  await A('login', { username: 'gv.hoa', pass });
  await A('changePassword', { old: pass, pass: P });
  cls = (await A('saveClass', { name: '11A1', grade: 11 })).id;
  const d = await A('classDetail', { id: cls });
  await s1('register', { username: 'hs.mot', name: 'Học Sinh Một', pass: P, code: d.code });
  await s1('login', { username: 'hs.mot', pass: P });
  await s2('register', { username: 'hs.hai', name: 'Học Sinh Hai', pass: P, code: d.code });
  await s2('login', { username: 'hs.hai', pass: P });
  const u1 = (await s1('me')).id, u2 = (await s2('me')).id;
  await A('approveMember', { class_id: cls, user_id: u1, ok: true });
  await A('approveMember', { class_id: cls, user_id: u2, ok: true });
  sidHoa = (await A('subjects')).find(s => s.name === 'Hóa học').id;
  const qs = [
    { type: 'mc', text: 'Chất nào là axit?', options: ['H₂SO₄', 'NaOH', 'NaCl', 'CaCO₃'], answer: 0 },
    { type: 'essay', text: 'Viết phương trình $\\ce{H2SO4 + 2NaOH -> Na2SO4 + 2H2O}$ và giải thích.', pts: 4 },
  ];
  ex = await A('saveExam', { title: 'Đề Hóa tự luận', subject_id: sidHoa, grade: 11, duration: 30, questions: qs, groups: { mc: 6, essay: 4 }, status: 'ready' });
  exMc = await A('saveExam', { title: 'Đề trắc nghiệm', subject_id: sidHoa, grade: 11, duration: 30, questions: [qs[0]], groups: { mc: 10 }, status: 'ready' });
  con = (await A('createContest', { title: 'KT Hóa', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  const m = await A('monitor', { id: con });
  const i = await s1('contestInfo', { code: m.code });
  att = await s1('startAttempt', { set_id: i.sets[0].id, agree: true });
  const w = await s1('attempt', { id: att.id });
  assert.equal(w.subject, 'Hóa học'); // attempt trả tên môn để phòng thi chọn đúng bàn phím
  qEssay = w.questions.find(q => q.type === 'essay').id;
});

test('ảnh bài làm: chỉ chủ bài, giáo viên lớp và quản trị xem được', async () => {
  const f = await s1('upload?kind=img&name=bai-lam.png', 0, { raw: PNG });
  fileId = f.id; assert.ok(fileId);
  await s1('saveAttempt', { id: att.id, changes: [{ id: qEssay, v: 'Bài làm ![ảnh bài làm](/file/' + fileId + ')', t: 100 }] });
  assert.ok(db.prepare('SELECT saved FROM attempts WHERE id=?').get(att.id).saved.includes(fileId));
  assert.equal((await s1.get('/file/' + fileId)).status, 200);
  assert.equal((await s2.get('/file/' + fileId)).status, 404); // học sinh khác bị từ chối
  assert.equal((await A.get('/file/' + fileId)).status, 200); // giáo viên lớp
  assert.equal((await admin.get('/file/' + fileId)).status, 200);
  await s1('submitAttempt', { id: att.id });
});

test('ảnh tải lên: sai loại file và PNG giả mạo bị máy chủ từ chối', async () => {
  await s1('upload?kind=img&name=x.html', 0, { raw: '<b>hi</b>', err: 1 });
  assert.equal(s1.status, 400);
  await s1('upload?kind=img&name=gia.png', 0, { raw: '<html>giả png</html>', err: 1 });
  assert.equal(s1.status, 400);
});

test('+2 phút tải ảnh: trong 10 giây sau hết giờ, một lần duy nhất', async () => {
  const con2 = (await A('createContest', { title: 'KT Hóa 2', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 2, monitor: 'none', reveal: 'after' })).id;
  const m2 = await A('monitor', { id: con2 });
  const i2 = await s1('contestInfo', { code: m2.code });
  const a2 = await s1('startAttempt', { set_id: i2.sets[0].id, agree: true });
  assert.match(await s1.no('photoGrace', { id: a2.id }), /10 giây/); // chưa hết giờ
  db.prepare('UPDATE attempts SET deadline=? WHERE id=?').run(Date.now() - 1000, a2.id); // vừa hết giờ 1 giây
  const r = await s1('photoGrace', { id: a2.id });
  assert.ok(r.deadline > Date.now() + 100000); // được thêm ~120 giây
  assert.match(await s1.no('photoGrace', { id: a2.id }), /Đã dùng/); // chỉ một lần
  const f2 = await s1('upload?kind=img&name=bai2.png', 0, { raw: PNG });
  const w2 = await s1('attempt', { id: a2.id });
  const q2 = w2.questions.find(q => q.type === 'essay').id;
  const sv = await s1('saveAttempt', { id: a2.id, changes: [{ id: q2, v: 'x ![ảnh bài làm](/file/' + f2.id + ')', t: 100 }] });
  assert.ok(!sv.submitted); // sau khi gia hạn, lưu bài vẫn nhận dấu ảnh
  assert.ok(db.prepare('SELECT saved FROM attempts WHERE id=?').get(a2.id).saved.includes(f2.id));
  // quá 10 giây sau hết giờ thì không xin được nữa (bài làm mới, đề trắc nghiệm)
  const con3 = (await A('createContest', { title: 'KT trắc nghiệm', class_id: cls, sets: [{ exam_id: exMc.id }], max_attempts: 2, monitor: 'none', reveal: 'after' })).id;
  const m3 = await A('monitor', { id: con3 });
  const i3 = await s1('contestInfo', { code: m3.code });
  const a3 = await s1('startAttempt', { set_id: i3.sets[0].id, agree: true });
  db.prepare('UPDATE attempts SET deadline=? WHERE id=?').run(Date.now() - 20000, a3.id);
  assert.match(await s1.no('photoGrace', { id: a3.id }), /10 giây/);
  // đề không có câu tự luận thì không được gia hạn
  const a4 = await s1('startAttempt', { set_id: i3.sets[0].id, agree: true });
  db.prepare('UPDATE attempts SET deadline=? WHERE id=?').run(Date.now() - 1000, a4.id);
  assert.match(await s1.no('photoGrace', { id: a4.id }), /tự luận/);
});
