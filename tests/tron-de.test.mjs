// Trộn đề (Tính năng 2, 28/12) — nhiều mã đề từ một đề gốc.
// Chạy một mình: node --test tests/tron-de.test.mjs (không chạy song song).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { unzip } from '../server/docx.mjs';
const PORT = 4800 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-tronde-')); let srv, db;
const waitUp = (s, label) => Promise.race([new Promise(r => s.stdout.on('data', d => /đang chạy/.test(d) && r())), new Promise((_, rej) => { s.on('exit', (c) => rej(new Error(label + ' thoát trước khi sẵn sàng, mã ' + c))); setTimeout(() => rej(new Error(label + ' không sẵn sàng sau 15 giây')), 15000); })]);
const client = (base = B) => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${base}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(base + p, { headers: { cookie: c } }); return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client();
const students = Array.from({ length: 10 }, (_, i) => client());
let cls, exA, exB, IDS = {};
const idOf = t => IDS[t];
const spawnSrv = () => spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
before(async () => { srv = spawnSrv(); await waitUp(srv, 'máy chủ test'); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000'); });
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
// Đề trộn: 8 trắc nghiệm + 4 Đúng/Sai + 2 trả lời ngắn = 10 điểm
// (mc 0,5đ × 8 = 4; tf 1đ × 4 = 4; short 1đ × 2 = 2).
// m1,m2 cùng nhóm đoạn "1"; m3 khóa vị trí; m4 có phương án khóa
// "Tất cả các đáp án trên" ở cuối; m5 có phương án nhắc tới chữ B.
const mc = (i, extra = {}) => ({ id: 'qmc-' + String(i).padStart(2, '0'), type: 'mc', text: 'Câu trắc nghiệm ' + i, options: ['PA ' + i + 'a', 'PB ' + i + 'b', 'PC ' + i + 'c', 'PD ' + i + 'd'], answer: i % 4, ...extra });
const tf = i => ({ id: 'qtf-' + String(i).padStart(2, '0'), type: 'tf', text: 'Câu đúng sai ' + i, options: ['ý 1 câu ' + i, 'ý 2 câu ' + i, 'ý 3 câu ' + i, 'ý 4 câu ' + i], answer: [true, false, true, false] });
const short = i => ({ id: 'qsh-' + String(i).padStart(2, '0'), type: 'short', text: 'Câu trả lời ngắn ' + i, answer: 'kq' + i });
const QS = [
  mc(1, { stem: '1' }), mc(2, { stem: '1' }), mc(3, { locked: true }),
  mc(4, { options: ['PA 4a', 'PB 4b', 'PC 4c', 'Tất cả các đáp án trên'], answer: 0 }),
  mc(5, { options: ['PA 5a', 'giống phương án B', 'PC 5c', 'PD 5d'], answer: 1 }),
  mc(6), mc(7), mc(8),
  tf(1), tf(2), tf(3), tf(4),
  short(1), short(2),
];
const G = { mc: 4, tf: 4, short: 2 };
const mkContest = async (examId, useVariants) => (await A('createContest', { title: 'KT tron-de', class_ids: [cls], sets: [{ exam_id: examId, use_variants: !!useVariants }], max_attempts: 5, monitor: 'none', reveal: 'after', open_at: Date.now() - 36e5, close_at: Date.now() + 4 * 36e5, config: {} })).id;
const infoFor = async (c, conId) => { const code = (await A('monitor', { id: conId })).code; return c('contestInfo', { code }); };
const beginAs = async (c, conId) => { const info = await infoFor(c, conId); assert.equal(info.sets.length, 1, 'học sinh chỉ thấy đúng 1 bộ đề (mã của mình)'); const a = await c('startAttempt', { set_id: info.sets[0].id, agree: true }); return { attempt: await c('attempt', { id: a.id }), set: info.sets[0] }; };
// Trả lời theo đáp án GỐC (mã câu/mã phương án gốc, không theo vị trí hiện).
const answerAll = async (c, attemptId, wrong = false) => {
  const a = await c('attempt', { id: attemptId });
  const t = Date.now();
  const changes = a.questions.map(q => {
    const n = +String(q.text).replace(/\D+/g, '');
    let v;
    if (q.type === 'mc') v = wrong ? (n % 4 + 1) % 4 : n % 4;
    else if (q.type === 'tf') v = wrong ? [false, false, false, false] : [true, false, true, false];
    else v = wrong ? 'sai' : 'kq' + n;
    return { id: q.id, v, t };
  });
  await c('saveAttempt', { id: attemptId, changes });
  await c('submitAttempt', { id: attemptId });
  return c('result', { id: attemptId });
};
const docxText = async buf => { const z = unzip(Buffer.from(buf)); return z.get('word/document.xml')().toString('utf8'); };

test('chuẩn bị: 1 giáo viên, 1 lớp, 10 học sinh, 2 đề giống nhau', async () => {
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.b', name: 'GV B', role: 'teacher' });
  await A('login', { username: 'gv.b', pass }); await A('changePassword', { old: pass, pass: P });
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id;
  const TEN = ['Một', 'Hai', 'Ba', 'Bốn', 'Năm', 'Sáu', 'Bảy', 'Tám', 'Chín', 'Mười']; // Mục 4 (28/12): họ tên có chữ số thì lỗi dòng — dùng chữ số bằng chữ
  const rows = await A('bulkStudents', { class_id: cls, rows: students.map((_, i) => ['hs' + String(i + 1).padStart(2, '0'), 'Học Sinh ' + TEN[i]]), confirm: true });
  assert.equal(rows.rows.filter(r => !r.error).length, 10, 'tạo đủ 10 học sinh');
  for (let i = 0; i < 10; i++) { const r = rows.rows[i]; await students[i]('login', { username: r.username, pass: r.pass }); await students[i]('changePassword', { old: r.pass, pass: P }); await students[i]('login', { username: r.username, pass: P }); }
  const sid = (await A('subjects')).find(s => s.name === 'Tin học').id;
  exA = (await A('saveExam', { title: 'Đề trộn A', subject_id: sid, grade: 12, duration: 50, questions: QS, groups: G, status: 'ready' })).id;
  exB = (await A('saveExam', { title: 'Đề trộn B', subject_id: sid, grade: 12, duration: 50, questions: QS, groups: G, status: 'ready' })).id;
  const saved = (await A('exam', { id: exA })).questions;
  for (const q of saved) IDS[q.text] = q.id;
  assert.equal(saved.find(q => q.text === 'Câu trắc nghiệm 3').locked, true, 'câu m3 lưu được locked');
  assert.equal(saved.find(q => q.text === 'Câu trắc nghiệm 1').stem, '1', 'câu m1 lưu được stem');
});

test('tạo 24 mã: đủ mã, thứ tự hợp lệ, nhóm đoạn liền nhau, câu khóa đúng chỗ', async () => {
  await A('generateVariants', { exam_id: exA, count: 24 });
  const v = await A('listVariants', { exam_id: exA });
  assert.equal(v.variants.length, 24, 'đủ 24 mã');
  assert.deepEqual(v.variants.map(x => x.code), Array.from({ length: 24 }, (_, i) => String(101 + i)), 'mã mặc định 101..124');
  const allIds = QS.map(q => idOf(q.text));
  for (const x of v.variants) {
    assert.deepEqual([...x.ord.q].sort(), [...allIds].sort(), `mã ${x.code}: đủ câu, không mất câu`);
    // Số câu từng phần không đổi.
    const by = new Map(QS.map(q => [idOf(q.text), q.type]));
    const counts = { mc: 0, tf: 0, short: 0 };
    for (const id of x.ord.q) counts[by.get(id)]++;
    assert.deepEqual(counts, { mc: 8, tf: 4, short: 2 }, `mã ${x.code}: số câu từng phần giữ nguyên`);
    // Nhóm đoạn m1,m2 đi liền nhau, đúng thứ tự.
    const i1 = x.ord.q.indexOf(idOf('Câu trắc nghiệm 1')), i2 = x.ord.q.indexOf(idOf('Câu trắc nghiệm 2'));
    assert.equal(i2, i1 + 1, `mã ${x.code}: m1,m2 cùng đoạn phải đi liền nhau, đúng thứ tự`);
    // Câu khóa m3 đúng vị trí gốc (vị trí 3 trong Phần I = vị trí 2 toàn đề).
    assert.equal(x.ord.q.indexOf(idOf('Câu trắc nghiệm 3')), 2, `mã ${x.code}: câu khóa m3 phải ở đúng vị trí gốc`);
    // Trả lời ngắn nằm đúng trong phần III (vị trí 12–13), không nhảy phần.
    assert.deepEqual(x.ord.q.slice(12).sort(), [idOf('Câu trả lời ngắn 1'), idOf('Câu trả lời ngắn 2')].sort(), `mã ${x.code}: 2 câu trả lời ngắn phải ở phần III`);
  }
  // Các mã phải khác nhau (ít nhất 20 thứ tự khác nhau sau 24 mã).
  const keys = new Set(v.variants.map(x => JSON.stringify(x.ord.q)));
  assert.ok(keys.size >= 20, `24 mã phải cho ra ít nhất 20 thứ tự khác nhau (được ${keys.size})`);
  // Phương án khóa + câu nhắc chữ: xem trước mã 101.
  const pv = await A('variantPreview', { exam_id: exA, code: '101' });
  assert.equal(pv.count, 14, 'xem trước đủ 14 câu');
  const m4 = pv.questions.find(q => q.id === idOf('Câu trắc nghiệm 4'));
  assert.equal(m4.options[3], 'Tất cả các đáp án trên', 'phương án khóa phải ở nguyên vị trí cuối');
  const m5 = pv.questions.find(q => q.id === idOf('Câu trắc nghiệm 5'));
  assert.deepEqual(m5.options, ['PA 5a', 'giống phương án B', 'PC 5c', 'PD 5d'], 'câu nhắc tới chữ thì không trộn phương án');
  assert.equal(pv.key.length, 14, 'bảng đáp án đủ 14 dòng');
  // Kiểm tra đầu vào: 1 mã và 25 mã đều bị từ chối.
  await A.no('generateVariants', { exam_id: exA, count: 1 });
  await A.no('generateVariants', { exam_id: exA, count: 25 });
  // Trộn lại khi chưa ai làm thì được.
  await A('generateVariants', { exam_id: exA, count: 4 });
  assert.equal((await A('listVariants', { exam_id: exA })).variants.length, 4, 'trộn lại trước khi có em làm thì được');
});

test('giao 24 mã: chia đều, em ngồi gần khó trùng; giáo viên thấy mã từng em', async () => {
  await A('generateVariants', { exam_id: exA, count: 24 });
  const con = await mkContest(exA, true);
  const codes = [];
  for (let i = 0; i < 10; i++) { const { set } = await beginAs(students[i], con); codes.push(set.variant_code); }
  assert.equal(new Set(codes).size, 10, '10 em nhận 10 mã khác nhau (24 mã chia cho 10 em)');
  const mon = await A('monitor', { id: con });
  assert.equal(mon.rows.length, 10, 'giám sát thấy đủ 10 bài');
  for (const r of mon.rows) assert.ok(r.variant_code, 'giáo viên thấy mã đề của từng em: ' + r.name);
  assert.deepEqual(mon.rows.map(r => r.variant_code).sort(), [...codes].sort(), 'mã trên giám sát khớp mã từng em nhận');
  // Học sinh không làm được mã của bạn: gửi set_id của mã khác thì vẫn về mã của mình.
  const other = mon.rows[1].variant_code;
  const otherSet = mon.sets.find(s => s.variant_code === other);
  const mine = await students[0]('startAttempt', { set_id: otherSet.id, agree: true });
  const att0 = await students[0]('attempt', { id: mine.id });
  assert.ok(att0.sub.includes('Mã ' + codes[0]), 'gửi mã khác vẫn về đúng mã của mình');
});

test('cùng đáp án đúng gốc, mọi mã đều 10 điểm; cùng đáp án sai gốc thì cùng điểm', async () => {
  await A('generateVariants', { exam_id: exB, count: 4 });
  const con = await mkContest(exB, true);
  const starts = [];
  for (let i = 0; i < 10; i++) starts.push(await beginAs(students[i], con));
  // Chia đều 4 mã cho 10 em: 3,3,2,2.
  const dist = {};
  for (const s of starts) dist[s.set.variant_code] = (dist[s.set.variant_code] || 0) + 1;
  assert.deepEqual(Object.values(dist).sort(), [2, 2, 3, 3], 'chia mã đều cho học sinh: ' + JSON.stringify(dist));
  const scores = [];
  for (let i = 0; i < 10; i++) { const r = await answerAll(students[i], starts[i].attempt.id); scores.push(r.score); }
  assert.ok(scores.every(s => s === 10), 'mọi mã làm đúng hết đều 10 điểm: ' + JSON.stringify(scores));
  // Kỳ thi thứ hai, cùng đề: mọi em trả lời sai như nhau thì cùng điểm.
  const con2 = await mkContest(exB, true);
  const starts2 = [];
  for (let i = 0; i < 10; i++) starts2.push(await beginAs(students[i], con2));
  const scores2 = [];
  for (let i = 0; i < 10; i++) { const r = await answerAll(students[i], starts2[i].attempt.id, true); scores2.push(r.score); }
  assert.ok(scores2.every(s => s === scores2[0]), 'cùng đáp án sai gốc thì cùng điểm: ' + JSON.stringify(scores2));
  assert.equal(scores2[0], 1, 'đáp án sai mẫu (Đúng/Sai đúng 2/4 ý mỗi câu) được 1 điểm');
  // Thống kê câu gộp mọi mã, tính theo câu GỐC.
  const st = await A('itemStats', { id: con });
  assert.equal(st.length, 1, 'thống kê gộp thành 1 mục cho đề đã trộn');
  assert.equal(st[0].merged, true, 'mục thống kê đánh dấu gộp mã');
  assert.deepEqual(st[0].variants, ['101', '102', '103', '104'], 'gộp đủ 4 mã');
  assert.equal(st[0].questions.length, 14, 'thống kê đủ 14 câu gốc');
  for (const q of st[0].questions) { assert.equal(q.n, 10, `câu gốc "${q.text}" phải có 10 lượt làm`); assert.equal(q.right, 10, `câu gốc "${q.text}" phải có 10 lượt đúng`); }
  const st2 = await A('itemStats', { id: con2 });
  assert.equal(st2[0].questions.find(q => q.id === idOf('Câu trắc nghiệm 1')).right, 0, 'kỳ thi 2: câu trắc nghiệm 1 không ai đúng');
});

test('không trộn lại / không xóa được khi đã có em bắt đầu làm', async () => {
  await A.no('generateVariants', { exam_id: exB, count: 4 });
  await A.no('deleteVariants', { exam_id: exB });
  assert.equal((await A('listVariants', { exam_id: exB })).variants.length, 4, 'mã cũ vẫn nguyên sau khi chặn trộn lại');
});

test('xuất Word: từng mã đề, bảng đáp án mọi mã, phiếu trả lời', async () => {
  for (const [kind, code, needle] of [['variant', '101', 'Mã 101'], ['answerkey', undefined, 'Mã 101'], ['sheet', '102', 'Mã 102']]) {
    const r = await A.get(`/word/${kind}/${exB}` + (code ? `?code=${code}` : ''));
    assert.equal(r.status, 200, `tải Word ${kind} phải 200`);
    const buf = Buffer.from(await r.arrayBuffer());
    assert.equal(buf.subarray(0, 2).toString(), 'PK', `file ${kind} phải là .docx (PK)`);
    const xml = await docxText(buf);
    assert.ok(xml.includes(needle), `file ${kind} phải ghi rõ ${needle}`);
    if (kind === 'answerkey') assert.ok(xml.includes('Mã 104'), 'bảng đáp án phải có đủ các mã');
  }
  // Học sinh không tải được Word của đề.
  const r = await students[0].get(`/word/variant/${exB}?code=101`);
  assert.equal(r.status, 404, 'học sinh không được tải Word đề (deny() trả 404)');
});
