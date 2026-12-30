/* R-022: câu tự luận để trống ô "Điểm câu này" rồi "Lưu để giao bài" phải
 * thành công — ô trống nghĩa là "chia đều phần còn lại", không phải 0 điểm.
 * Gốc lỗi: cleanQs biến pts: null thành 0 (Number(null) = 0) rồi
 * essayPointProblems báo lệch. Chạy một mình, một lần. */
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { essayPointProblems, essayMaxes } from '../server/grading.mjs';

/* ---------- Mức hàm: câu chưa ghi điểm chia đều phần còn lại ---------- */
test('R-022 (hàm): câu tự luận trống điểm không bị báo lệch', () => {
  const es = (pts, id) => ({ id: id || 'e-' + String(pts) + '-' + Math.random(), type: 'essay', pts });
  // Ca đã báo: 1 câu tự luận trống điểm, nhóm 4,25 — không lệch.
  assert.deepEqual(essayPointProblems([es(null)], { essay: 4.25 }), []);
  // Nhiều câu trống điểm: chia đều, không lệch.
  assert.deepEqual(essayPointProblems([es(null), es(null), es(null)], { essay: 4.25 }), []);
  // Một câu có điểm, một câu trống: phần đã ghi chưa vượt nhóm thì khớp.
  assert.deepEqual(essayPointProblems([es(2), es(null)], { essay: 4.25 }), []);
  // Câu trống điểm nhận phần còn lại làm điểm tối đa.
  const q1 = es(2, 'e-co-diem'), q2 = es(null, 'e-trong');
  const m = essayMaxes([q1, q2], { essay: 4.25 });
  assert.equal(m.size, 2);
  assert.deepEqual(m.get('e-co-diem'), [200n, 1n]);
  assert.deepEqual(m.get('e-trong'), [225n, 1n]); // 4,25 − 2 = 2,25 chia cho 1 câu trống
  // Lệch thật thì vẫn báo: ghi đủ điểm mà tổng khác nhóm.
  assert.equal(essayPointProblems([es(2), es(2)], { essay: 4.25 }).length, 1);
  assert.match(essayPointProblems([es(2), es(2)], { essay: 4.25 })[0], /lệch/);
  // Một câu ghi điểm vượt nhóm thì vẫn báo.
  assert.equal(essayPointProblems([es(5)], { essay: 4.25 }).length, 1);
  assert.equal(essayPointProblems([es(5), es(null)], { essay: 4.25 }).length, 1);
});

/* ================= Máy chủ ================= */
const PORT = 3900 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-r022-'));
let srv;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client();
let sid;
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); });
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('chuẩn bị: giáo viên', async () => {
  await admin('login', { username: 'admin', pass: P });
  await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.r022', name: 'GV R022', role: 'teacher' });
  await A('login', { username: 'gv.r022', pass });
  await A('changePassword', { old: pass, pass: P });
  sid = (await A('subjects')).find(s => s.name === 'Toán').id;
});

const mc = (i, a = 1) => ({ type: 'mc', text: `Câu trắc nghiệm ${i}: 2 + 2 bằng mấy?`, options: ['3', '4', '5', '6'], answer: a });
const essay = (pts, t = 'Trình bày lời giải.') => ({ type: 'essay', text: t, guide: 'Chấm theo ý.', ...(pts === undefined ? {} : { pts }) });

test('R-022 (API): ca đã báo — tự luận trống điểm, tổng 10/10, Lưu để giao bài thành công', async () => {
  // Nhập Word + thêm câu tự luận để trống điểm: mc 5,75 + essay 4,25 = 10.
  const r = await A('saveExam', { title: 'Đề R-022', subject_id: sid, grade: 12, duration: 45, questions: [mc(1), essay(null)], groups: { mc: 5.75, essay: 4.25 }, status: 'ready' });
  assert.ok(r.id);
  const back = await A('exam', { id: r.id });
  assert.equal(back.status, 'ready');
  // Điểm trống phải lưu nguyên là null, không thành 0.
  assert.equal(back.questions.find(q => q.type === 'essay').pts, null);
  assert.deepEqual(back.problems, []);
});

test('R-022 (API): ô điểm gửi dạng chuỗi rỗng / thiếu hẳn cũng là trống điểm', async () => {
  const r1 = await A('saveExam', { title: 'Đề R-022 chuỗi rỗng', subject_id: sid, grade: 12, duration: 45, questions: [mc(1), essay('')], groups: { mc: 5.75, essay: 4.25 }, status: 'ready' });
  assert.equal((await A('exam', { id: r1.id })).questions.find(q => q.type === 'essay').pts, null);
  const r2 = await A('saveExam', { title: 'Đề R-022 thiếu pts', subject_id: sid, grade: 12, duration: 45, questions: [mc(1), { type: 'essay', text: 'Trình bày.', guide: 'x' }], groups: { mc: 5.75, essay: 4.25 }, status: 'ready' });
  assert.equal((await A('exam', { id: r2.id })).questions.find(q => q.type === 'essay').pts, null);
});

test('R-022 (API): ca biên — nhiều câu trống, một có điểm một trống đều lưu được', async () => {
  const r1 = await A('saveExam', { title: 'Đề R-022 nhiều câu trống', subject_id: sid, grade: 12, duration: 45, questions: [mc(1), essay(null, 'Câu tự luận 1.'), essay(null, 'Câu tự luận 2.')], groups: { mc: 5.75, essay: 4.25 }, status: 'ready' });
  assert.ok(r1.id);
  const r2 = await A('saveExam', { title: 'Đề R-022 một có điểm một trống', subject_id: sid, grade: 12, duration: 45, questions: [mc(1), essay(2, 'Câu tự luận 1.'), essay(null, 'Câu tự luận 2.')], groups: { mc: 5.75, essay: 4.25 }, status: 'ready' });
  assert.ok(r2.id);
});

test('R-022 (API): tổng lệch thật thì vẫn báo lỗi, không lưu ready', async () => {
  // Hai câu đều ghi điểm mà tổng 4 ≠ nhóm 4,25.
  assert.match(await A.no('saveExam', { title: 'Đề R-022 lệch', subject_id: sid, grade: 12, duration: 45, questions: [mc(1), essay(2, 'Câu 1.'), essay(2, 'Câu 2.')], groups: { mc: 5.75, essay: 4.25 }, status: 'ready' }), /lệch/);
  // Một câu ghi điểm vượt nhóm.
  assert.match(await A.no('saveExam', { title: 'Đề R-022 vượt', subject_id: sid, grade: 12, duration: 45, questions: [mc(1), essay(5)], groups: { mc: 5.75, essay: 4.25 }, status: 'ready' }), /lệch/);
});
