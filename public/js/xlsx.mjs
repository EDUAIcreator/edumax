/* Tạo file .xlsx THẬT (zip + XML, không thư viện) — dùng chung cho trình duyệt
 * và máy chủ (xem server/xlsx.mjs). Entry trong zip dùng kiểu "stored" (không
 * nén) — vẫn là zip hợp lệ, Excel và LibreOffice đều mở được; tránh phải viết
 * bộ nén deflate bằng tay trong trình duyệt. Chuỗi lưu dạng inlineStr nên
 * không cần sharedStrings; tên đăng nhập "00123" hay họ tên bắt đầu bằng "="
 * không bao giờ bị biến thành số, ngày hay công thức. */
const enc = new TextEncoder();
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const escXml = s => String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = s => escXml(s).replace(/"/g, '&quot;');
const colL = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - 1 - m) / 26; } return s; };
/** Ngày hôm nay theo giờ Việt Nam, dạng YYYY-MM-DD (để đặt tên file). */
export const vnToday = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
/* Phiếu phát tài khoản cho học sinh: tài liệu HTML độc lập, khổ A4, mỗi em
 * một phiếu có đường cắt đứt nét, không cắt đôi phiếu giữa hai trang. Mở
 * trong cửa sổ mới rồi gọi window.print() khi tải xong. */
const escHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function slipsHtml(rows, clsName) {
  const slips = rows.map(r => `<section class="slip"><div class="cut">✂ Cắt dọc đường đứt nét</div><h2>${escHtml(r.name)}</h2>${clsName ? `<p class="cls">Lớp ${escHtml(clsName)}</p>` : ''}<p class="site">edumax.id.vn</p><dl><div><dt>Tên đăng nhập</dt><dd class="mono">${escHtml(r.username)}</dd></div><div><dt>Mật khẩu tạm</dt><dd class="mono pass">${escHtml(r.pass)}</dd></div></dl><p class="note">Đổi mật khẩu khi đăng nhập lần đầu.</p></section>`).join('');
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>Phiếu phát tài khoản — EduMax</title><style>@page { size: A4; margin: 12mm; } * { box-sizing: border-box; } body { font-family: "Be Vietnam Pro", system-ui, sans-serif; color: #111; margin: 0; } .slip { border: 1.5px dashed #666; border-radius: 10px; padding: 14px 20px 12px; margin: 0 0 12px; break-inside: avoid; page-break-inside: avoid; } .cut { font-size: 11px; color: #666; text-align: right; } h2 { font-size: 20px; margin: 2px 0; } .cls { margin: 0 0 2px; color: #444; } .site { margin: 0 0 10px; color: #0154AB; font-weight: 700; } dl { margin: 0; } dl div { display: flex; gap: 12px; align-items: baseline; margin: 4px 0; } dt { width: 130px; flex: none; color: #444; } dd { margin: 0; } .mono { font-family: Consolas, "Courier New", monospace; } .pass { font-size: 26px; font-weight: 700; letter-spacing: 2px; } .note { margin: 10px 0 0; font-size: 13px; color: #444; }</style></head><body>${slips}<script>window.addEventListener('load', () => window.print());</script></body></html>`;
}
/* --- Đổi tên đăng nhập (delta 22:11): phiếu in tên mới, KHÔNG kèm mật khẩu
 * (mật khẩu không đổi khi đổi tên). Cùng khổ giấy/kiểu phiếu với slipsHtml. --- */
export function renameSlipsHtml(rows) {
  const slips = rows.map(r => `<section class="slip"><div class="cut">✂ Cắt dọc đường đứt nét</div><h2>${escHtml(r.name)}</h2><p class="site">edumax.id.vn</p><dl><div><dt>Tên đăng nhập mới</dt><dd class="mono pass">${escHtml(r.newUsername)}</dd></div></dl><p class="note">Mật khẩu không đổi. Tên cũ còn dùng được 30 ngày.</p></section>`).join('');
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>Phiếu tên đăng nhập mới — EduMax</title><style>@page { size: A4; margin: 12mm; } * { box-sizing: border-box; } body { font-family: "Be Vietnam Pro", system-ui, sans-serif; color: #111; margin: 0; } .slip { border: 1.5px dashed #666; border-radius: 10px; padding: 14px 20px 12px; margin: 0 0 12px; break-inside: avoid; page-break-inside: avoid; } .cut { font-size: 11px; color: #666; text-align: right; } h2 { font-size: 20px; margin: 2px 0; } .site { margin: 0 0 10px; color: #0154AB; font-weight: 700; } dl { margin: 0; } dl div { display: flex; gap: 12px; align-items: baseline; margin: 4px 0; } dt { width: 130px; flex: none; color: #444; } dd { margin: 0; } .mono { font-family: Consolas, "Courier New", monospace; } .pass { font-size: 26px; font-weight: 700; letter-spacing: 2px; } .note { margin: 10px 0 0; font-size: 13px; color: #444; }</style></head><body>${slips}<script>window.addEventListener('load', () => window.print());</script></body></html>`;
}
/* Kiểu ô (cellXfs): 0 mặc định · 1 tiêu đề · 2 chữ · 3 Consolas + kiểu Văn bản
 * · 4 số (0.##) · 5 số căn giữa · 6 chữ căn giữa. Cỡ chữ 12 cho mọi ô. */
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.##"/></numFmts><fonts count="3"><font><name val="Calibri"/><sz val="12"/></font><font><name val="Calibri"/><sz val="12"/><b/></font><font><name val="Consolas"/><sz val="12"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9E8F5"/><bgColor rgb="FFD9E8F5"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFA6A6A6"/></left><right style="thin"><color rgb="FFA6A6A6"/></right><top style="thin"><color rgb="FFA6A6A6"/></top><bottom style="thin"><color rgb="FFA6A6A6"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="1" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/><xf numFmtId="49" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;
const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;
const WB_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
function sheetXml(sh) {
  const mono = sh.monoCols || [], center = sh.centerCols || [];
  const cell = (r, i, v, isHead) => {
    const ref = colL(i) + r;
    if (isHead) return `<c r="${ref}" s="1" t="inlineStr"><is><t xml:space="preserve">${escXml(v)}</t></is></c>`;
    if (v === null || v === undefined || v === '') return `<c r="${ref}" s="2"/>`;
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}" s="${center.includes(i) ? 5 : 4}"><v>${String(v)}</v></c>`;
    return `<c r="${ref}" s="${mono.includes(i) ? 3 : center.includes(i) ? 6 : 2}" t="inlineStr"><is><t xml:space="preserve">${escXml(v)}</t></is></c>`;
  };
  const rows = [`<row r="1" ht="30" customHeight="1">${sh.header.map((h, i) => cell(1, i, h, true)).join('')}</row>`, ...sh.rows.map((row, ri) => `<row r="${ri + 2}">${sh.header.map((_, i) => cell(ri + 2, i, row[i], false)).join('')}</row>`)].join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${colL(sh.header.length - 1)}${sh.rows.length + 1}"/><sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="portrait" fitToPage="1" fitToWidth="1" fitToHeight="0"/><printOptions horizontalCentered="1"/></worksheet>`;
}
function zipStored(files) {
  const chunks = [], central = []; let off = 0;
  const now = new Date(), dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff, dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
  for (const [name, str] of Object.entries(files)) {
    const data = enc.encode(str), nm = enc.encode(name), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
    chunks.push(new Uint8Array(h.buffer), nm, data);
    const e = new DataView(new ArrayBuffer(46));
    e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); e.setUint16(8, 0x0800, true); e.setUint16(10, 0, true); e.setUint16(12, dosTime, true); e.setUint16(14, dosDate, true); e.setUint32(16, crc, true); e.setUint32(20, data.length, true); e.setUint32(24, data.length, true); e.setUint16(28, nm.length, true); e.setUint32(42, off, true);
    central.push(new Uint8Array(e.buffer), nm);
    off += 30 + nm.length + data.length;
  }
  const cdLen = central.reduce((a, c) => a + c.length, 0), n = Object.keys(files).length;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, n, true); end.setUint16(10, n, true); end.setUint32(12, cdLen, true); end.setUint32(16, off, true);
  const out = new Uint8Array(off + cdLen + 22); let p = 0;
  for (const c of [...chunks, ...central, new Uint8Array(end.buffer)]) { out.set(c, p); p += c.length; }
  return out;
}
/** Tạo bytes file .xlsx từ một bảng.
 * sheet = { name, widths: [số ký tự mỗi cột], header: [tên cột],
 *   rows: [[giá trị…]] (số → ô số thật, chuỗi → ô chữ, null → ô trống),
 *   monoCols: [chỉ số cột dùng Consolas + kiểu Văn bản],
 *   centerCols: [chỉ số cột căn giữa] }. */
export function xlsxBytes(sh) {
  const name = String(sh.name || 'Bảng').replace(/[:\\/?*\[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Bang';
  const created = new Date().toISOString();
  const qname = name.replace(/'/g, "''");
  return zipStored({
    '[Content_Types].xml': CONTENT_TYPES,
    '_rels/.rels': RELS,
    'docProps/core.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"><dc:title>${escXml(name)}</dc:title><dc:creator>EduMax</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${created}</dcterms:created></cp:coreProperties>`,
    'docProps/app.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>EduMax</Application></Properties>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escAttr(name)}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'${qname}'!$1:$1</definedName></definedNames></workbook>`,
    'xl/_rels/workbook.xml.rels': WB_RELS,
    'xl/styles.xml': STYLES,
    'xl/worksheets/sheet1.xml': sheetXml({ ...sh, name }),
  });
}
