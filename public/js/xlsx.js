// Tạo tệp .xlsx đúng chuẩn, không cần thư viện. Chạy trong trình duyệt và Node.
// xlsx({ sheet, columns: [{ title, width, type, center }], rows: [[...]], landscape }) -> Uint8Array
// type: 'text' (mặc định) | 'mono' (tên đăng nhập, mật khẩu) | 'number' (0.00) | 'int' | 'date' (dd/mm/yyyy hoặc yyyy-mm-dd)
const enc = new TextEncoder();
// Bỏ ký tự XML cấm (nguyên nhân hay gặp khiến Excel báo lỗi), rồi thay & < > "
const esc = v => String(v ?? '').normalize('NFC').replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').slice(0, 32767)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = i => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = 0xFFFFFFFF; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const serial = v => { let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v), y, mo, d; if (m) [, d, mo, y] = m.map(Number); else if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v))) [, y, mo, d] = m.map(Number); else return null;
  const t = new Date(Date.UTC(y, mo - 1, d)); return y >= 1901 && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? t.getTime() / 864e5 + 25569 : null; };

function zip(files) {
  const parts = [], dir = []; let at = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), b = enc.encode(text), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46)), s = crc(b);
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(12, 33, true); h.setUint32(14, s, true); h.setUint32(18, b.length, true); h.setUint32(22, b.length, true); h.setUint16(26, n.length, true);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(14, 33, true); c.setUint32(16, s, true); c.setUint32(20, b.length, true); c.setUint32(24, b.length, true); c.setUint16(28, n.length, true); c.setUint32(42, at, true);
    parts.push(new Uint8Array(h.buffer), n, b); dir.push(new Uint8Array(c.buffer), n); at += 30 + n.length + b.length;
  }
  const size = dir.reduce((x, p) => x + p.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  const all = [...parts, ...dir, new Uint8Array(e.buffer)], out = new Uint8Array(at + size + 22); let p = 0; for (const x of all) { out.set(x, p); p += x.length; } return out;
}

const STYLES = `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Arial"/><family val="2"/></font><font><b/><sz val="11"/><name val="Arial"/><family val="2"/></font><font><sz val="11"/><name val="Consolas"/><family val="3"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD6E8FA"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${['left', 'right', 'top', 'bottom'].map(s => `<${s} style="thin"><color rgb="FFC9D3DF"/></${s}>`).join('')}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8">${[[0, 0, 0, 0, ''], [0, 1, 2, 1, ' horizontal="center" wrapText="1"'], [49, 0, 0, 1, ''], [49, 2, 0, 1, ''], [2, 0, 0, 1, ' horizontal="center"'], [1, 0, 0, 1, ' horizontal="center"'], [164, 0, 0, 1, ' horizontal="center"'], [49, 0, 0, 1, ' horizontal="center"']].map(([n, f, l, b, a]) => `<xf numFmtId="${n}" fontId="${f}" fillId="${l}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment${a.replace(' wrapText="1"', '')} vertical="center"${a.includes('wrap') ? ' wrapText="1"' : ''}/></xf>`).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export function xlsx({ sheet = 'Danh sách', columns, rows, landscape = false }) {
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006/';
  const name = String(sheet).replace(/[\\/?*[\]:\u0000-\u001f]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31).trim() || 'Danh sách', last = col(columns.length - 1) + (rows.length + 1);
  const str = (r, s, v) => v === '' || v === null || v === undefined ? `<c r="${r}" s="${s}"/>` : `<c r="${r}" s="${s}" t="inlineStr"><is><t${/^\s|\s$|\n/.test(v) ? ' xml:space="preserve"' : ''}>${esc(v)}</t></is></c>`;
  const cell = (c, r, v) => {
    if (c.type === 'number' || c.type === 'int') { const n = typeof v === 'number' ? v : v ? Number(String(v).replace(',', '.')) : NaN; if (Number.isFinite(n)) return `<c r="${r}" s="${c.type === 'int' ? 5 : 4}"><v>${n}</v></c>`; return str(r, 7, v); }
    if (c.type === 'date') { const n = serial(v); return n === null ? str(r, 7, v) : `<c r="${r}" s="6"><v>${n}</v></c>`; }
    return str(r, c.type === 'mono' ? 3 : c.center ? 7 : 2, v);
  };
  // Thứ tự các thẻ trong <worksheet> là bắt buộc, không được đổi
  const ws = `${X}<worksheet xmlns="${M}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${last}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="20" customHeight="1"/><cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width || 20}" customWidth="1"/>`).join('')}</cols><sheetData><row r="1" ht="32" customHeight="1">${columns.map((c, i) => str(col(i) + 1, 1, c.title)).join('')}</row>${rows.map((r, y) => `<row r="${y + 2}" ht="20" customHeight="1">${columns.map((c, i) => cell(c, col(i) + (y + 2), r[i])).join('')}</row>`).join('')}</sheetData><autoFilter ref="A1:${last}"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
  const q = esc(`'${name.replace(/'/g, "''")}'`);
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="${P}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${P}relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="${esc(name)}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">${q}!$A$1:${last.replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2')}</definedName><definedName name="_xlnm.Print_Titles" localSheetId="0">${q}!$1:$1</definedName></definedNames></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${P}relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', X + STYLES], ['xl/worksheets/sheet1.xml', ws]
  ]);
}
