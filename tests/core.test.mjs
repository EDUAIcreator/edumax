import test from 'node:test'; import assert from 'node:assert/strict';
import { grade, shortOk, examProblems, split } from '../server/grading.mjs';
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
