import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { zip } from './zip.mjs'; import { readDocx } from '../server/docx.mjs';
const mod = { exports: {} }; new Function('module', 'exports', readFileSync(new URL('../public/vendor/katex/katex.min.js', import.meta.url), 'utf8'))(mod, mod.exports); const katex = mod.exports;
const t = s => `<m:r><m:t>${s}</m:t></m:r>`, M = x => `<m:oMath>${x}</m:oMath>`, W = (s, v) => `<w:r>${v ? `<w:rPr><w:vertAlign w:val="${v}script"/></w:rPr>` : ''}<w:t xml:space="preserve">${s}</w:t></w:r>`, e = (n, x) => `<m:${n}>${x}</m:${n}>`;
const read = x => readDocx(zip({ 'word/document.xml': `<w:document xmlns:w="w" xmlns:m="m"><w:body><w:p>${x}</w:p></w:body></w:document>` })).lines.map(l => l.t).join('\n');
const ok = (x, want) => { const r = read(x); assert.equal(r, want); for (const p of r.match(/\$[^$]+\$/g) || []) katex.renderToString(p.slice(1, -1), { throwOnError: true, strict: 'ignore' }); };
test('chỉ số trên, dưới gõ bằng nút của Word', () => {
  ok(W('H') + W('2', 'sub') + W('SO') + W('4', 'sub'), 'H₂SO₄'); ok(W('SO') + W('4', 'sub') + W('2-', 'super'), 'SO₄²⁻'); ok(W('x') + W('2', 'super') + W(' + 1'), 'x² + 1');
  ok(W('10') + W('−3', 'super') + W(' m/s') + W('2', 'super'), '10⁻³ m/s²'); ok(W('U') + W('AB', 'sub'), 'U$_{AB}$');
});
test('Toán, Lý', () => {
  ok(M(`<m:acc><m:accPr><m:chr m:val="&#x20D7;"/></m:accPr>${e('e', t('F'))}</m:acc>`), '$\\vec{F}$'); ok(M(`<m:acc><m:accPr><m:chr m:val="&#x20D7;"/></m:accPr>${e('e', t('AB'))}</m:acc>`), '$\\overrightarrow{AB}$');
  ok(M(e('func', e('fName', e('limLow', e('e', t('lim')) + e('lim', t('x→0')))) + e('e', e('f', e('num', t('sinx')) + e('den', t('x')))))), '$\\lim\\limits_{x→0} {\\frac{sinx}{x}}$');
  ok(M(`<m:d><m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr>${e('e', e('eqArr', e('e', t('x+y=1')) + e('e', t('x-y=3'))))}</m:d>`), '$\\left\\{\\begin{aligned}x+y=1\\\\x-y=3\\end{aligned}\\right.$');
  ok(M(e('m', e('mr', e('e', t('1')) + e('e', t('2'))) + e('mr', e('e', t('3')) + e('e', t('4'))))), '$\\begin{matrix}1&2\\\\3&4\\end{matrix}$');
  ok(M(`<m:nary>${e('sub', t('0')) + e('sup', t('1')) + e('e', e('nary', '<m:naryPr/>'.replace('<m:naryPr/>', '<m:naryPr><m:chr m:val="∑"/></m:naryPr>') + e('sub', t('i')) + e('sup', '') + e('e', t('x'))))}</m:nary>`), '$\\int_{0}^{1} \\sum_{i} x$');
  ok(M(e('func', e('fName', t('sin')) + e('e', t('x')))), '$\\sin{x}$'); ok(M(e('sSup', e('e', t('𝑥')) + e('sup', t('2')))), '${x}^{2}$');
});
test('Hóa, Sinh', () => {
  ok(M(e('sPre', e('sub', t('6')) + e('sup', t('14')) + e('e', t('C')))), '${}_{6}^{14}{C}$'); ok(M(`<m:groupChr><m:groupChrPr><m:chr m:val="→"/></m:groupChrPr>${e('e', t('nhiệt độ'))}</m:groupChr>`), '$\\xrightarrow{\\text{nhiệt độ}}$');
  ok(M(t('50% A')), '$50\\% A$'); ok('<w:r><w:sym w:font="Symbol" w:char="F0AE"/></w:r><w:r><w:sym w:font="Symbol" w:char="F044"/></w:r>', '→Δ'); ok('<w:r><w:sym w:font="Wingdings" w:char="F0AE"/></w:r>', '[ký hiệu cần gõ lại]');
});

/* --- Test bổ sung (phần 1): đề mẫu thật, MathType, số điểm sau số câu, scanText. --- */
import { parseQuestions, textLines } from '../server/docx.mjs';
import { scanText } from '../server/formula.mjs';
const sample = () => readDocx(readFileSync(new URL('../public/mau-de-cong-thuc.docx', import.meta.url)));
test('đề mẫu thật của Chloe: 1 trắc nghiệm + 4 tự luận, công thức đúng', () => {
  const r = sample();
  assert.equal(r.lines.map(l => l.t).filter(x => x.startsWith('A. '))[0], 'A. H₂SO₄');
  const p = parseQuestions(r.lines);
  assert.equal(p.length, 5); assert.equal(p.filter(q => q.type === 'mc').length, 1); assert.equal(p.filter(q => q.type === 'essay').length, 4);
  const mc = p.find(q => q.type === 'mc');
  assert.equal(mc.answer, 0); assert.deepEqual(mc.options, ['H₂SO₄', 'NaOH', 'NaCl', 'CaCO₃']); assert.deepEqual(mc.warn, []);
  const essays = p.filter(q => q.type === 'essay');
  assert.deepEqual(essays.map(q => q.pts), [1, 1, 1, 1]);
  assert.match(essays[0].text, /\\begin\{aligned\}x\+y=5/); assert.match(essays[1].text, /\\vec\{F\}/); assert.match(essays[1].text, /m\/s²/);
  assert.match(essays[2].text, /Ba²⁺/); assert.match(essays[2].text, /SO₄²⁻/); assert.match(essays[3].text, /F₁/);
  assert.ok(essays.every(q => (q.warn || []).length === 0));
  for (const q of p) { const txt = [q.text, ...(q.options || []), q.explain || ''].join(' '); for (const f of txt.match(/\$[^$]+\$/g) || []) katex.renderToString(f.slice(1, -1), { throwOnError: true, strict: 'ignore' }); }
});
test('MathType (w:object): có ảnh dự phòng thì đánh dấu ảnh, không thì gõ lại', () => {
  const doc = (obj) => `<w:document xmlns:w="w" xmlns:m="m" xmlns:v="v" xmlns:o="o" xmlns:r="r"><w:body><w:p><w:r><w:t>Câu 1. Công thức </w:t></w:r>${obj}</w:p></w:body></w:document>`;
  const rels = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="media/image1.png"/></Relationships>`;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const withImg = readDocx(zip({ 'word/document.xml': doc('<w:object><v:shape><v:imagedata r:id="rId1"/></v:shape><o:OLEObject/></w:object>'), 'word/_rels/document.xml.rels': rels, 'word/media/image1.png': png }));
  const line = withImg.lines.map(l => l.t).join('\n');
  assert.match(line, /\uE0020\uE003/); assert.equal(withImg.images.length, 1);
  const q1 = parseQuestions(withImg.lines).find(q => q.text.includes('Công thức'));
  assert.ok((q1.warn || []).includes('Có công thức hoặc hình cần làm lại'));
  const noImg = readDocx(zip({ 'word/document.xml': doc('<w:object><o:OLEObject/></w:object>') }));
  const line2 = noImg.lines.map(l => l.t).join('\n');
  assert.match(line2, /\[công thức cần gõ lại\]/);
  const q2 = parseQuestions(noImg.lines).find(q => q.text.includes('Công thức'));
  assert.ok((q2.warn || []).includes('Có công thức hoặc hình cần làm lại'));
});
test('số điểm đặt sau số câu: "Câu 1. (1,0 điểm)" và "Câu 2 (2,5 điểm)."', () => {
  const p = parseQuestions(textLines('TỰ LUẬN\nCâu 1. (1,0 điểm) Nội dung câu 1.\nCâu 2 (2,5 điểm). Nội dung câu 2.'));
  assert.equal(p.length, 2); assert.equal(p[0].pts, 1); assert.equal(p[1].pts, 2.5);
  assert.equal(p[0].text, 'Nội dung câu 1.'); assert.equal(p[1].text, 'Nội dung câu 2.');
  const p2 = parseQuestions(textLines('Câu 1. Chất nào là axit?\nA. H2SO4\nB. NaOH\nĐáp án: A'));
  assert.equal(p2.length, 1); assert.equal(p2[0].type, 'mc'); assert.equal(p2[0].answer, 0);
});
test('scanText: gợi ý chỉ số đúng, không báo nhầm', () => {
  const at = (text, from) => scanText(text).find(s => s.from === from);
  assert.equal(at('Chất nào là H2SO4?', 'H2SO4').to, 'H₂SO₄');
  assert.equal(at('Ba2+ với SO42-', 'SO42-').to, 'SO₄²⁻');
  assert.equal(at('Ba2+ với SO42-', 'Ba2+').to, 'Ba²⁺');
  assert.equal(at('Vận tốc 5 m/s2', 'm/s2').to, 'm/s²');
  assert.equal(at('Diện tích 3 cm2', 'cm2').to, 'cm²');
  assert.equal(at('Thể tích 2 m3', 'm3').to, 'm³');
  assert.equal(at('Tính x2 + y3', 'x2').to, 'x²');
  assert.equal(at('Tính 10-3', '10-3').to, '10⁻³');
  assert.equal(at('Tỉ lệ ở F1 và F2', 'F1').to, 'F₁');
  assert.equal(at('Cho Al2(SO4)3', 'Al2(SO4)3').to, 'Al₂(SO₄)₃');
  assert.equal(at('Cho (NH4)2SO4', '(NH4)2SO4').to, '(NH₄)₂SO₄');
  const stripAt = arr => arr.map(({ from, to, kind }) => ({ from, to, kind }));
  assert.deepEqual(stripAt(scanText('Câu 2, lớp 10A1, bài 3, H2O và CO2, Fe2O3.')), stripAt(scanText('H2O và CO2, Fe2O3.')));
  assert.deepEqual(scanText('Đã đúng: H₂SO₄, m/s², x².'), []);
  assert.deepEqual(scanText('Câu 2, lớp 10A1.'), []);
});

/* --- Test bổ sung (phần 2): hiển thị — mhchem, công thức lỗi, xuất Word. --- */
import { latexToOmml, examToDocx } from '../server/word.mjs';
import { chemUnicode } from '../server/formula.mjs';
import { unzip } from '../server/docx.mjs';
import fragFormula from '../public/i18n/frag.formula.js';
import { tStr } from '../public/js/i18n.js';
// mhchem 0.16.47 (vendored): UMD — nạp với `self` giả chứa katex đã nạp ở trên.
new Function('self', readFileSync(new URL('../public/vendor/katex/contrib/mhchem.min.js', import.meta.url), 'utf8'))({ katex });
test('phần 2: mhchem hiển thị phương trình hóa học', () => {
  const out = katex.renderToString('\\ce{H2SO4 + 2NaOH -> Na2SO4 + 2H2O}', { throwOnError: true });
  assert.ok(out.includes('NaOH') && out.includes('msub'));
  assert.ok(katex.renderToString('\\ce{Ba^{2+} + SO4^{2-} -> BaSO4}', { throwOnError: true }).includes('Ba'));
});
test('phần 2: phân số hiển thị, công thức lỗi cú pháp ném lỗi rõ ràng', () => {
  assert.ok(katex.renderToString('\\frac{1}{2}', { throwOnError: true }).includes('frac'));
  assert.throws(() => katex.renderToString('\\frac{1}{2', { throwOnError: true }), /KaTeX parse error/);
  assert.throws(() => katex.renderToString('\\badcmd{x}', { throwOnError: true }), /Undefined control sequence/);
});
test('phần 2: LaTeX → OMML cho các dạng công thức của bộ đọc', () => {
  const has = (src, ...ws) => { const r = latexToOmml(src); assert.ok(r.ok, src); for (const w of ws) assert.ok(r.xml.includes(w), `${src} thiếu ${w}`); };
  has('\\vec{F}', '<m:acc', '&#x20D7;');
  has('\\overrightarrow{AB}', '<m:acc', '&#x20D7;');
  has('\\frac{1}{2}', '<m:f>', '<m:num>', '<m:den>');
  has('\\left\\{\\begin{aligned}x+y=5\\\\x-y=3\\end{aligned}\\right.', '<m:d', '<m:eqArr', 'x+y=5', 'x-y=3');
  has('\\begin{matrix}1&2\\\\3&4\\end{matrix}', '<m:m>', '<m:mr>');
  has('\\lim\\limits_{x→0} {\\frac{sinx}{x}}', '<m:limLow', 'x→0', '<m:f>');
  has('_{6}^{14}{C}', '<m:sPre', '6', '14');
  has('\\int_{0}^{1} \\sum_{i} x', '<m:nary', '∫');
  has('\\sin{x}', '<m:func', 'sin');
  has('U_{AB}', '<m:sSub', 'AB');
  has('{x}^{2}', '<m:sSup');
  has('\\ce{H2SO4 + 2NaOH -> Na2SO4 + 2H2O}', 'H₂SO₄', '→', 'Na₂SO₄');
  assert.equal(latexToOmml('\\unknowncmd{x}').ok, false);
  assert.equal(latexToOmml('\\begin{cases}x\\end{cases}').ok, false);
  assert.equal(latexToOmml('').ok, false);
});
test('phần 2: chemUnicode đổi \\ce sang chữ Unicode', () => {
  assert.equal(chemUnicode('H2SO4 + 2NaOH -> Na2SO4 + 2H2O'), 'H₂SO₄ + 2NaOH → Na₂SO₄ + 2H₂O');
  assert.equal(chemUnicode('Ba2+'), 'Ba²⁺');
  assert.equal(chemUnicode('SO4^2-'), 'SO₄²⁻');
});
test('phần 2: nhập → xuất Word → nhập lại, công thức giữ đúng', () => {
  const qs = parseQuestions(sample().lines);
  const buf = examToDocx({ title: 'Đề mẫu công thức', subject: 'Hóa học', grade: 10, duration: 45, questions: qs });
  assert.ok(buf.length > 1000);
  const xml = unzip(buf).get('word/document.xml')().toString('utf8');
  assert.ok(xml.includes('<m:oMath'), 'công thức phải thành OMML, không phải chữ thường');
  assert.ok(xml.includes('H₂SO₄'), 'chữ Unicode giữ nguyên trong file Word');
  const back = parseQuestions(readDocx(buf).lines);
  assert.equal(back.length, 5);
  assert.equal(back.filter(q => q.type === 'mc').length, 1);
  assert.equal(back.filter(q => q.type === 'essay').length, 4);
  const mc = back.find(q => q.type === 'mc');
  assert.equal(mc.answer, 0); assert.deepEqual(mc.options, ['H₂SO₄', 'NaOH', 'NaCl', 'CaCO₃']);
  const essays = back.filter(q => q.type === 'essay');
  assert.deepEqual(essays.map(q => q.pts), [1, 1, 1, 1]);
  assert.match(essays[0].text, /\\begin\{aligned\}x\+y=5/);
  assert.match(essays[1].text, /\\vec\{F\}/); assert.match(essays[1].text, /m\/s²/);
  assert.match(essays[2].text, /Ba²⁺/); assert.match(essays[2].text, /SO₄²⁻/);
  assert.match(essays[3].text, /F₁/);
  assert.ok(back.every(q => (q.warn || []).length === 0));
  for (const q of back) { const txt = [q.text, ...(q.options || []), q.explain || ''].join(' '); for (const f of txt.match(/\$[^$]+\$/g) || []) katex.renderToString(f.slice(1, -1), { throwOnError: true, strict: 'ignore' }); }
  // \ce trong đề xuất ra thành chữ Unicode, nhập lại vẫn đúng.
  const ce = examToDocx({ title: 'Hóa', questions: [{ id: 'c1', type: 'mc', text: 'Phản ứng: $\\ce{H2SO4 + 2NaOH -> Na2SO4 + 2H2O}$', options: ['A', 'B'], answer: 0 }] });
  const ceBack = parseQuestions(readDocx(ce).lines);
  assert.equal(ceBack.length, 1);
  assert.match(ceBack[0].text, /H₂SO₄ \+ 2NaOH → Na₂SO₄ \+ 2H₂O/);
});
test('phần 2: khóa i18n + class CSS + script mhchem đã có đủ', () => {
  for (const k of ['formula.bad_badge', 'formula.bad_hidden', 'formula.bad_title', 'formula.bad_hint', 'formula.bad_q', 'formula.word_export']) {
    assert.ok(fragFormula.vi[k], 'thiếu khóa vi ' + k); assert.ok(fragFormula.en[k], 'thiếu khóa en ' + k);
  }
  assert.equal(typeof tStr, 'function'); // phần 1 import tStr nhưng i18n.js chưa export — alias sửa lỗi này
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('/vendor/katex/contrib/mhchem.min.js'));
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.fx{') && css.includes('.fx-bad') && css.includes('.fx-miss'));
  assert.ok(css.includes('.fx,.fx-d,.fx-bad{overflow-x:visible'), 'bản in phải cho công thức hiện đủ, không cuộn');
});
