import test from 'node:test'; import assert from 'node:assert/strict';
import { grade, shortOk, examProblems, split, essayMaxes } from '../server/grading.mjs';
import { parseQuestions, textLines, readDocx } from '../server/docx.mjs';
import { zip } from './zip.mjs';
const mc = i => ({ id: 'm' + i, type: 'mc', text: 'x', options: ['a', 'b'], answer: 1 }), tf = (i, branch) => ({ id: 't' + i, type: 'tf', branch, text: 'x', options: ['1', '2', '3', '4'], answer: [true, false, true, false] });
const run = (qs, groups, ans, b, man) => { const { content, keys } = split(qs); return grade(content, keys, groups, ans, b, man); };
const full = qs => Object.fromEntries(qs.map(q => [q.id, q.answer]));
test('24 trắc nghiệm + 4 đúng/sai = 10', () => { const qs = [...Array(24).keys()].map(mc).concat([0, 1, 2, 3].map(i => tf(i))); const g = { mc: 6, tf: 4 }; assert.equal(run(qs, g, full(qs)).score, 10); assert.deepEqual(examProblems(qs, g), []); });
test('đúng/sai 0;0,1;0,25;0,5;1', () => { for (const [n, p] of [[0, 0], [1, .1], [2, .25], [3, .5], [4, 1]]) { const a = [true, false, true, false].map((x, i) => i < n ? x : !x); assert.equal(run([tf(1)], { tf: 1 }, { t1: a }).score, p); } });
test('6 câu chia 4 điểm đủ 4', () => { const qs = [0, 1, 2, 3, 4, 5].map(i => tf(i)); assert.equal(run(qs, { tf: 4 }, full(qs)).score, 4); });
test('nhánh ICT/CS', () => { const qs = [mc(1), tf(1, 'ICT'), tf(2, 'CS')], g = { mc: 6, tf_ICT: 4, tf_CS: 4 }; assert.deepEqual(examProblems(qs, g), []); assert.equal(run(qs, g, full(qs), 'ICT').score, 10); assert.equal(run(qs, g, { m1: 1, t2: qs[2].answer }, 'ICT').score, 6); assert.ok(examProblems(qs, { ...g, tf_CS: 3 }).length); });
test('trả lời ngắn', () => { assert.ok(shortOk('3,14', ' 3.14 ')); assert.ok(shortOk('0,5; 1/2', '1/2')); assert.ok(shortOk('2', '2,0')); assert.ok(!shortOk('3,14', '3,15')); assert.ok(!shortOk('a', '')); });
test('tự luận chờ chấm', () => { const q = [mc(1), { id: 'e', type: 'essay', text: 'x' }], g = { mc: 6, essay: 4 }; let r = run(q, g, { m1: 1, e: 'bài' }); assert.equal(r.score, null); assert.equal(r.auto, 6); r = run(q, g, { m1: 1, e: 'bài' }, null, { e: 2.5 }); assert.equal(r.score, 8.5); });
test('tách văn bản mẫu', () => {
  const q = parseQuestions(textLines(`PHẦN I\nCâu 1. Đạo hàm của y = x² là\nA. x\tB. 2x\tC. 2\tD. x²\nĐáp án: B\nGiải thích: quy tắc\n\nCâu 2: Thủ đô là\nA. Huế\nB. Hà Nội\nC. Đà Nẵng\nD. Cần Thơ\nPHẦN II\nCâu 3. Cho y = x³.\na) Đồng biến\nb) Qua (1; 2)\nc) Lẻ\nd) y' = 2x\nĐáp án: Đ S Đ S\nPHẦN III\nCâu 4. Tính 1,5 + 1,64.\nĐáp án: 3,14; 3.14\nICT\nCâu 5. Cho mạng.\na) 1\nb) 2\nc) 3\nd) 4\nĐáp án: Đ Đ S S\nĐÁP ÁN\n1.B 2.B`));
  assert.deepEqual(q.map(x => x.type), ['mc', 'mc', 'tf', 'short', 'tf']); assert.equal(q[0].answer, 1); assert.equal(q[1].answer, 1); assert.deepEqual(q[2].answer, [true, false, true, false]); assert.equal(q[3].answer, '3,14; 3.14'); assert.equal(q[4].branch, 'ICT'); assert.equal(q[0].explain, 'quy tắc'); assert.equal(q.flatMap(x => x.warn).length, 0);
});
const r = (t, p = '') => `<w:r>${p && `<w:rPr>${p}</w:rPr>`}<w:t xml:space="preserve">${t}</w:t></w:r>`, p = (...x) => `<w:p>${x.join('')}</w:p>`, U = '<w:u w:val="single"/>', R = '<w:color w:val="FF0000"/>', H = '<w:highlight w:val="yellow"/>', T = '<w:r><w:tab/></w:r>';
const docx = b => zip({ 'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${b}</w:body></w:document>` });
test('Word: gạch chân, đỏ, tô nền, run bị chia, bảng đáp án, mâu thuẫn', () => {
  const b = p(r('Câ'), r('u 1. Hỏi &lt;b&gt;?')) + p(r('A. a')) + p(r('B', U), r('. b')) + p(r('C. c')) + p(r('D. d'))
    + p(r('Câu 2. Hỏi')) + p(r('A. a'), T, r('B. b'), T, r('C. c', R), T, r('D. d'))
    + p(r('Câu 3. Hỏi')) + p(r('A. a', H)) + p(r('B. b')) + p(r('Đáp án: B'))
    + p(r('Câu 4. Hỏi')) + p(r('A. a')) + p(r('B. b'))
    + p(r('Câu 5. Hỏi')) + p(r('a) a', R)) + p(r('b) b')) + p(r('c) c')) + p(r('d) d', U))
    + p(r('ĐÁP ÁN')) + `<w:tbl><w:tr><w:tc>${p(r('4.A'))}</w:tc></w:tr></w:tbl>`;
  const q = parseQuestions(readDocx(docx(b)).lines);
  assert.equal(q.length, 5); assert.equal(q[0].text, 'Hỏi <b>?'); assert.equal(q[0].answer, 1); assert.equal(q[1].answer, 2); assert.equal(q[2].answer, null); assert.match(q[2].warn.join(), /mâu thuẫn/); assert.equal(q[3].answer, 0); assert.deepEqual(q[4].answer, [true, false, false, true]);
});
test('file hỏng bị từ chối', () => { assert.throws(() => readDocx(Buffer.from('PK hỏng'))); assert.throws(() => readDocx(Buffer.alloc(200))); });

/* ---------- Phần 1: nhận diện tự luận ---------- */
const SPEC = `PHẦN I. TRẮC NGHIỆM (6 điểm)
Câu 1. Đạo hàm của y = x² là
A. x
B. 2x
C. 2
D. x²
Đáp án: B
PHẦN II. TỰ LUẬN (4 điểm)
Câu 1 (3,0 điểm). Cho hàm số y = x² – 2x.
a) Tính đạo hàm của hàm số.
b) Tìm giá trị nhỏ nhất của hàm số.
Hướng dẫn chấm:
a) Tính đúng đạo hàm: 1,0 điểm
b) Tìm đúng giá trị nhỏ nhất: 2,0 điểm
Câu 2 (1,0 điểm). Nêu một ứng dụng của đạo hàm.
Hướng dẫn chấm: Nêu đúng và có giải thích: 1,0 điểm`;
test('ví dụ mẫu đặc tả: 1 trắc nghiệm + 2 tự luận', () => {
  const q = parseQuestions(textLines(SPEC));
  assert.equal(q.length, 3); assert.equal(q[0].type, 'mc'); assert.equal(q[0].answer, 1);
  assert.equal(q[1].type, 'essay'); assert.equal(q[1].pts, 3); assert.match(q[1].text, /a\) Tính đạo hàm/); assert.match(q[1].text, /b\) Tìm giá trị nhỏ nhất/);
  assert.ok(!/Hướng dẫn chấm/.test(q[1].text)); assert.ok(!/\(3,0 điểm\)/.test(q[1].text));
  assert.match(q[1].guide, /Tính đúng đạo hàm/); assert.match(q[1].guide, /Tìm đúng giá trị nhỏ nhất/);
  assert.equal(q[2].type, 'essay'); assert.equal(q[2].pts, 1); assert.match(q[2].guide, /Nêu đúng và có giải thích/);
  assert.equal(q.essayTotal, 4);
  assert.ok(!q.flatMap(x => x.warn || []).some(w => /chia đều/.test(w)), 'điểm khác nhau giữa các câu tự luận là hợp lệ, không cảnh báo');
});
test('tự luận có ý a) b) c) không thành Đúng/Sai', () => {
  const q = parseQuestions(textLines(`PHẦN II. TỰ LUẬN
Câu 1. Trình bày khái niệm giới hạn.
a) Nêu định nghĩa.
b) Cho ví dụ.
c) Nêu tính chất.`));
  assert.equal(q.length, 1); assert.equal(q[0].type, 'essay'); assert.match(q[0].text, /a\) Nêu định nghĩa/); assert.match(q[0].text, /c\) Nêu tính chất/);
});
test('tự luận có Đáp án: không thành Trả lời ngắn', () => {
  const q = parseQuestions(textLines(`TỰ LUẬN
Câu 1. Nêu một ứng dụng của đạo hàm.
Đáp án: Dùng để tìm cực trị.`));
  assert.equal(q.length, 1); assert.equal(q[0].type, 'essay'); assert.match(q[0].guide, /cực trị/);
});
test('tiêu đề II. TỰ LUẬN không dính vào câu trước', () => {
  const q = parseQuestions(textLines(`Câu 1. Hỏi gì?
A. a
B. b
C. c
D. d
II. TỰ LUẬN
Câu 1. Tự luận gì?`));
  assert.equal(q.length, 2); assert.equal(q[0].options[1], 'b'); assert.equal(q[1].type, 'essay'); assert.ok(!/TỰ LUẬN/.test(q[0].text));
});
test('Câu 1 (2,0 điểm) không dấu chấm vẫn nhận ra câu mới', () => {
  const q = parseQuestions(textLines(`TỰ LUẬN
Câu 1 (2,0 điểm) Tính giới hạn.
Câu 2 (1,0 điểm) Tính đạo hàm.`));
  assert.equal(q.length, 2); assert.equal(q[0].pts, 2); assert.equal(q[1].pts, 1);
});
test('đánh số lại từ Câu 1 không làm trùng bảng đáp án', () => {
  const q = parseQuestions(textLines(`Câu 1. Hỏi 1
A. a
B. b
C. c
D. d
Câu 2. Hỏi 2
A. a
B. b
C. c
D. d
TỰ LUẬN
Câu 1. Tự luận 1
Câu 2. Tự luận 2
ĐÁP ÁN
1.B 2.C`));
  assert.equal(q.length, 4); assert.equal(q[0].answer, 1); assert.equal(q[1].answer, 2); assert.ok(!/trùng/.test(q.flatMap(x => x.warn).join()));
});
test('hướng dẫn chấm cuối file ghép đúng câu', () => {
  const q = parseQuestions(textLines(`TỰ LUẬN
Câu 1. Hỏi một.
Câu 2. Hỏi hai.
HƯỚNG DẪN CHẤM
Câu 1. Làm như sau.
Câu 2. Làm thế này.`));
  assert.equal(q.length, 2); assert.match(q[0].guide, /Làm như sau/); assert.match(q[1].guide, /Làm thế này/); assert.ok(!/Làm như sau/.test(q[0].text));
});
test('hướng dẫn chấm cuối file dạng bảng', () => {
  const q = parseQuestions(textLines('TỰ LUẬN\nCâu 1. Hỏi một.\nCâu 2. Hỏi hai.\nHƯỚNG DẪN CHẤM\n1\tLàm như sau\n2\tLàm thế này'));
  assert.equal(q.length, 2); assert.match(q[0].guide, /Làm như sau/); assert.match(q[1].guide, /Làm thế này/);
});
test('hướng dẫn chấm cuối file dạng "1." không tab vẫn ghép đúng câu', () => {
  const q = parseQuestions(textLines(`TỰ LUẬN
Câu 1. Hỏi một.
Câu 2. Hỏi hai.
HƯỚNG DẪN CHẤM
1. Làm như sau.
2. Làm thế này.`));
  assert.equal(q.length, 2); assert.match(q[0].guide, /Làm như sau/); assert.match(q[1].guide, /Làm thế này/);
});
test('phương án B. Tự luận không thành tiêu đề phần', () => {
  const q = parseQuestions(textLines(`Câu 1. Đâu là dạng bài?
A. Trắc nghiệm
B. Tự luận
C. Đúng/Sai
D. Trả lời ngắn
Đáp án: B`));
  assert.equal(q.length, 1); assert.equal(q[0].type, 'mc'); assert.equal(q[0].options[1], 'Tự luận'); assert.equal(q[0].answer, 1);
});
test('Bài 1 (1,5đ) và quay lại trắc nghiệm', () => {
  const q = parseQuestions(textLines(`TỰ LUẬN
Bài 1 (1,5đ). Tính tích phân.
TRẮC NGHIỆM
Câu 1. Hỏi trắc nghiệm
A. a
B. b
C. c
D. d
Đáp án: A`));
  assert.equal(q.length, 2); assert.equal(q[0].type, 'essay'); assert.equal(q[0].pts, 1.5); assert.ok(!/TRẮC NGHIỆM/.test(q[0].text)); assert.equal(q[1].type, 'mc'); assert.equal(q[1].answer, 0);
});
test('Word: từ bị chia nhiều run, câu tự luận có điểm', () => {
  const b = p(r('PHẦN II. TỰ LUẬN (2 điểm)')) + p(r('Câ'), r('u 1 (2,0 điểm). Tính đ'), r('ạo hàm.')) + p(r('a) Tính đạo hàm.')) + p(r('Hướng dẫn chấm:')) + p(r('Tính đúng: 2,0 điểm'));
  const q = parseQuestions(readDocx(docx(b)).lines);
  assert.equal(q.length, 1); assert.equal(q[0].type, 'essay'); assert.equal(q[0].pts, 2); assert.match(q[0].text, /Tính đạo hàm/); assert.match(q[0].guide, /Tính đúng/);
});
test('Câu có điểm trong ngoặc vẫn giữ điểm khi không có tiêu đề phần', () => {
  const q = parseQuestions(textLines(`Câu 1 (2,0 điểm). Tính đạo hàm của hàm số.`));
  assert.equal(q.length, 1); assert.equal(q[0].type, 'essay'); assert.equal(q[0].pts, 2);
});

/* ---------- Phần 2: điểm riêng từng câu tự luận ---------- */
test('tự luận điểm riêng: 3 + 1', () => {
  const qs = [mc(1), { id: 'e1', type: 'essay', text: 'a', pts: 3 }, { id: 'e2', type: 'essay', text: 'b', pts: 1 }];
  const g = { mc: 6, essay: 4 };
  let r = run(qs, g, { m1: 1, e1: 'bai', e2: 'bai' });
  assert.equal(r.score, null); assert.equal(r.auto, 6); assert.equal(r.detail.e1.max, 3); assert.equal(r.detail.e2.max, 1);
  r = run(qs, g, { m1: 1, e1: 'bai', e2: 'bai' }, null, { e1: 2, e2: 1 });
  assert.equal(r.score, 9);
  r = run(qs, g, { m1: 1, e1: 'bai', e2: 'bai' }, null, { e1: 3, e2: 1 });
  assert.equal(r.score, 10);
});
test('câu tự luận không ghi điểm chia đều phần còn lại', () => {
  const qs = [{ id: 'e1', type: 'essay', text: 'a', pts: 3 }, { id: 'e2', type: 'essay', text: 'b' }];
  const r = run(qs, { essay: 4 }, { e1: 'x', e2: 'x' });
  assert.equal(r.detail.e1.max, 3); assert.equal(r.detail.e2.max, 1);
  assert.equal(essayMaxes(qs, { essay: 4 }).get('e2')[0], 100n);
});
test('điểm tự luận lệch bị báo rõ', () => {
  const qs = [{ id: 'm1', type: 'mc', text: 'x', options: ['a', 'b'], answer: 1 }, { id: 'e1', type: 'essay', text: 'a', pts: 3 }, { id: 'e2', type: 'essay', text: 'b', pts: 1 }];
  assert.deepEqual(examProblems(qs, { mc: 6, essay: 4 }), []);
  assert.ok(examProblems(qs, { mc: 6, essay: 3 }).some(p => /lệch 1/.test(p)));
  assert.ok(examProblems(qs, { mc: 6, essay: 5 }).some(p => /lệch 1/.test(p)));
  const qs2 = [{ id: 'm1', type: 'mc', text: 'x', options: ['a', 'b'], answer: 1 }, { id: 'e1', type: 'essay', text: 'a', pts: 3 }, { id: 'e2', type: 'essay', text: 'b' }];
  assert.deepEqual(examProblems(qs2, { mc: 6, essay: 4 }), []);
  const qs3 = [{ id: 'm1', type: 'mc', text: 'x', options: ['a', 'b'], answer: 1 }, { id: 'e1', type: 'essay', text: 'a', pts: 5 }];
  assert.ok(examProblems(qs3, { mc: 6, essay: 4 }).some(p => /lệch 1/.test(p)));
});
test('đề cũ không điểm riêng vẫn chia đều như trước', () => {
  const qs = [mc(1), { id: 'e', type: 'essay', text: 'x' }];
  const r = run(qs, { mc: 6, essay: 4 }, { m1: 1, e: 'bai' }, null, { e: 2.5 });
  assert.equal(r.score, 8.5); assert.equal(r.detail.e.max, 4);
});
