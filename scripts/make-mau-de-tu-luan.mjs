// Tạo file Word mẫu có phần tự luận: public/mau-de-tu-luan.docx
// Chạy: node scripts/make-mau-de-tu-luan.mjs  (ghi đè file mẫu rồi tự kiểm tra bằng chính bộ tách của app)
import { writeFileSync } from 'node:fs';
import { zip } from '../tests/zip.mjs';
import { readDocx, parseQuestions } from '../server/docx.mjs';
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const font = '<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="26"/></w:rPr>';
const bold = '<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:b/><w:sz w:val="26"/></w:rPr>';
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const r = (t, p = font) => `<w:r>${p}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
const p = (...x) => `<w:p>${x.join('')}</w:p>`;
const body = [
  p(r('PHẦN I. TRẮC NGHIỆM (6 điểm)', bold)),
  p(r('Câu 1. Đạo hàm của y = x² là')),
  p(r('A. x')), p(r('B. 2x')), p(r('C. 2')), p(r('D. x²')),
  p(r('Đáp án: B')),
  p(r('PHẦN II. TỰ LUẬN (4 điểm)', bold)),
  p(r('Câu 1 (3,0 điểm). Cho hàm số y = x² – 2x.')),
  p(r('a) Tính '), r('đ'), r('ạo hàm của hàm số.')), // từ "đạo" bị Word chia thành 2 run
  p(r('b) Tìm giá trị nhỏ nhất của hàm số.')),
  p(r('Hướng dẫn chấm:', bold)),
  p(r('a) Tính đúng đạo hàm: 1,0 điểm')),
  p(r('b) Tìm đúng giá trị nhỏ nhất: 2,0 điểm')),
  p(r('Câu 2 (1,0 điểm). Nêu một ứng dụng của đạo hàm.')),
  p(r('Hướng dẫn chấm: Nêu đúng và có giải thích: 1,0 điểm')),
].join('');
const doc = zip({
  '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`,
});
writeFileSync(new URL('../public/mau-de-tu-luan.docx', import.meta.url), doc);
// Tự kiểm tra: đọc lại bằng chính bộ tách của app
const qs = parseQuestions(readDocx(doc).lines);
console.log(JSON.stringify(qs.map(q => ({ type: q.type, pts: q.pts ?? null, answer: q.answer ?? null, text: q.text.slice(0, 40), guide: (q.guide || '').slice(0, 30) })), null, 1));
console.log('essayTotal:', qs.essayTotal, '| số câu:', qs.length);
if (qs.length !== 3 || qs[0].type !== 'mc' || qs[0].answer !== 1 || qs[1].type !== 'essay' || qs[1].pts !== 3 || qs[2].pts !== 1 || qs.essayTotal !== 4) { console.error('KIỂM TRA THẤT BẠI'); process.exit(1); }
console.log('OK: public/mau-de-tu-luan.docx');
