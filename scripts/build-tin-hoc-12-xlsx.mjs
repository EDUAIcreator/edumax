// Tạo file mẫu bản đồ kiến thức Tin học 12 (.csv và .xlsx) từ
// .preview/knowledge/tin-hoc-12-mau.json. Chỉ dùng thư viện chuẩn của Node
// (zlib để nén zip, không thêm thư viện ngoài). Chạy: node scripts/build-tin-hoc-12-xlsx.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(readFileSync(join(ROOT, '.preview/knowledge/tin-hoc-12-mau.json'), 'utf8'));
const rows = [['Môn', 'Khối', 'Chủ đề', 'Yêu cầu cần đạt', 'Cần học trước']];
for (const t of data.topics) for (const r of t.reqs) rows.push([data.subject, String(data.grade), t.name, r.name, r.prereq || '']);

// ---------- CSV (dấu ; như mẫu học sinh của app) ----------
const cell = v => `"${String(v).replace(/"/g, '""')}"`;
writeFileSync(join(ROOT, 'public/mau-ban-do-tin-hoc-12.csv'), '\ufeff' + rows.map(r => r.map(cell).join(';')).join('\r\n'), 'utf8');

// ---------- XLSX: zip thủ công, chuỗi viết trực tiếp (inlineStr) ----------
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const colLetter = n => { let s = ''; while (n >= 0) { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; } return s; };
const sheetXml = (rows, widths) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${widths.map(w => `<col width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => `<c r="${colLetter(ci)}${ri + 1}" t="inlineStr"><is><t xml:space="preserve">${esc(c)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
const main = sheetXml(rows, [12, 8, 42, 90, 60]);
const note = sheetXml([
  ['Lưu ý về file mẫu này'],
  ['Đây là BẢN GỢI Ý do EduMax soạn theo chương trình Tin học 12 để giáo viên rà lại.'],
  ['Đây KHÔNG phải văn bản chính thức của Bộ Giáo dục và Đào tạo.'],
  ['Giáo viên nên đối chiếu với chương trình và sách giáo khoa đang dùng,'],
  ['chỉnh sửa rồi mới nhập vào EduMax (trang Môn học → Bản đồ kiến thức).'],
  [''],
  ['Định dạng bảng: Môn | Khối | Chủ đề | Yêu cầu cần đạt | Cần học trước.'],
  ['Cột "Cần học trước" ghi tên một yêu cầu khác (cùng môn, cùng khối)'],
  ['mà học sinh nên vững trước khi học yêu cầu này. Để trống nếu không có.'],
], [110]);
const files = new Map([
  ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`],
  ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
  ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Bản đồ kiến thức" sheetId="1" r:id="rId1"/><sheet name="Lưu ý" sheetId="2" r:id="rId2"/></sheets></workbook>`],
  ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`],
  ['xl/worksheets/sheet1.xml', main],
  ['xl/worksheets/sheet2.xml', note],
]);
// CRC32
const table = new Uint32Array(256);
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const parts = [], central = []; let off = 0;
for (const [name, content] of files) {
  const data = deflateRawSync(Buffer.from(content, 'utf8'));
  const raw = Buffer.from(content, 'utf8'), crc = crc32(raw), nb = Buffer.from(name, 'utf8');
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8); local.writeUInt16LE(0, 10); local.writeUInt16LE(0, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nb.length, 26); local.writeUInt16LE(0, 28);
  parts.push(local, nb, data);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10); cen.writeUInt16LE(0, 12); cen.writeUInt16LE(0, 14); cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(raw.length, 24); cen.writeUInt16LE(nb.length, 28); cen.writeUInt16LE(0, 30); cen.writeUInt16LE(0, 32); cen.writeUInt16LE(0, 34); cen.writeUInt16LE(0, 36); cen.writeUInt32LE(0, 38); cen.writeUInt32LE(off, 42);
  central.push(cen, nb);
  off += local.length + nb.length + data.length;
}
const cdSize = central.reduce((a, b) => a + b.length, 0);
const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.size, 8); end.writeUInt16LE(files.size, 10); end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(off, 16);
writeFileSync(join(ROOT, 'public/mau-ban-do-tin-hoc-12.xlsx'), Buffer.concat([...parts, ...central, end]));
console.log(`Đã tạo mau-ban-do-tin-hoc-12.csv (${rows.length - 1} yêu cầu) và mau-ban-do-tin-hoc-12.xlsx`);
