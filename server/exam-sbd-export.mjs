// Tự xuất danh sách SBD theo sơ đồ phòng thi (Excel nhiều trang & dữ liệu in PDF A4) — server/exam-sbd-export.mjs:
// - Trang đầu "Tra SBD" (lọc + cố định tiêu đề, xếp theo lớp rồi tên A-Z kiểu Việt Nam) + mỗi phòng/buổi 1 trang.
// - Dãy & Bàn tính động từ cấu hình phòng (rows_n, seats_per_desk), không viết cứng 4x6x2.
// - Arial 11, tiêu đề đậm nền #D6E8FA, viền mảnh, SBD in đậm giữ số 0 đầu & tiền tố, chống công thức (= + - @), A4 dọc vừa 1 trang.
// - Kiểm tra trước khi xuất: thiếu SBD/chỗ/mã đề, trùng ghế, trùng SBD cùng đợt/khác đợt, giờ thi ngoài 06:00-18:00.
// - Kiểm quyền chặt ở máy chủ (HS 403, GV chỉ lớp mình dạy), không lưu bản sao file, ghi nhật ký audit.
import { all, one, run, uid, now } from './db.mjs';
import { E, log } from './auth.mjs';
import { compareViName, roomSessionLinks } from './exam-ops.mjs';
import { checkPerm } from './rbac-hub.mjs';

run(`CREATE TABLE IF NOT EXISTS exam_export_logs(
  id TEXT PRIMARY KEY,
  term_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  exported_at INTEGER NOT NULL
)`);

const J = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const fmtDateVn = iso => { const p = String(iso || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(iso || ''); };
const fmtTsVn = ms => {
  if (!ms) return '—';
  const d = new Date(Number(ms) + 7 * 3600000);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yy = d.getUTCFullYear();
  return `${hh}:${mm} ${dd}/${mo}/${yy}`;
};
const slugVi = s => String(s || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/g, 'd').replace(/Đ/g, 'D')
  .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'dot-thi';
const shortCls = s => String(s || '').replace(/\s*[-–—]\s*[^-–—]+$/, '').trim() || String(s || '');

/* ---------- Bộ tạo file .xlsx NHIỀU TRANG chuẩn OOXML (Arial 11, #D6E8FA, A4 dọc, AutoFilter, Freeze) ---------- */
const enc = new TextEncoder();
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const escXml = s => String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = s => escXml(s).replace(/"/g, '&quot;');
const colL = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - 1 - m) / 26; } return s; };

// Styles (dynamic font family & size):
// 0: default | 1: header bold bg #D6E8FA center border | 2: text left wrap border
// 3: SBD bold center text(@) border | 4: num right border | 5: num center border
// 6: text center border | 7: title (+2pt) bold center | 8: subtitle (-1pt) center | 9: footer (-2pt) italic left
// 10: school/sig bold center no-border | 11: sig sub italic center no-border | 12: summary bold left no-border
function buildStylesXml(fontFamily = 'Arial', fontSize = 11) {
  const ff = fontFamily === 'Times New Roman' ? 'Times New Roman' : 'Arial';
  const sz = [10, 11, 12].includes(Number(fontSize)) ? Number(fontSize) : 11;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="6">
  <font><name val="${ff}"/><sz val="${sz}"/></font>
  <font><name val="${ff}"/><sz val="${sz}"/><b/></font>
  <font><name val="${ff}"/><sz val="${sz + 2}"/><b/></font>
  <font><name val="${ff}"/><sz val="${Math.max(9, sz - 1)}"/></font>
  <font><name val="${ff}"/><sz val="${Math.max(8, sz - 2)}"/><i/><color rgb="FF555555"/></font>
  <font><name val="${ff}"/><sz val="${Math.max(9, sz - 1)}"/><i/></font>
</fonts>
<fills count="3">
  <fill><patternFill patternType="none"/></fill>
  <fill><patternFill patternType="gray125"/></fill>
  <fill><patternFill patternType="solid"><fgColor rgb="FFD6E8FA"/><bgColor rgb="FFD6E8FA"/></patternFill></fill>
</fills>
<borders count="2">
  <border><left/><right/><top/><bottom/><diagonal/></border>
  <border><left style="thin"><color rgb="FFA6A6A6"/></left><right style="thin"><color rgb="FFA6A6A6"/></right><top style="thin"><color rgb="FFA6A6A6"/></top><bottom style="thin"><color rgb="FFA6A6A6"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="13">
  <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
  <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
  <xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
  <xf numFmtId="49" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
  <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  <xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
  <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
  <xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
  <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  <xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}

function sanitizeSheetName(raw, usedSet) {
  let base = String(raw || 'Phong').replace(/[:\\/?*\[\]']/g, ' ').replace(/\s+/g, ' ').trim();
  if (!base) base = 'Phong';
  base = base.slice(0, 31);
  let name = base, k = 2;
  while (usedSet.has(name.toLowerCase())) {
    const suf = ` (${k++})`;
    name = base.slice(0, 31 - suf.length) + suf;
  }
  usedSet.add(name.toLowerCase());
  return name;
}

/** Chống công thức: chuỗi bắt đầu bằng = + - @ luôn lưu inlineStr với định dạng text (@). */
function safeText(v) {
  const s = String(v ?? '');
  if (/^[=+\-@]/.test(s)) return "'" + s;
  return s;
}

function buildWorksheetXml(sh) {
  const colCount = sh.header.length;
  const lastCol = colL(colCount - 1);
  const boldCols = new Set(sh.boldCols || []);
  const centerCols = new Set(sh.centerCols || []);
  const merges = [];
  const xmlRows = [];
  let rNum = 1;

  // Tên trường (nếu có) & Tiêu đề đầu trang
  if (sh.schoolName) {
    xmlRows.push(`<row r="${rNum}" ht="20" customHeight="1"><c r="A${rNum}" s="10" t="inlineStr"><is><t xml:space="preserve">${escXml(sh.schoolName.toUpperCase())}</t></is></c></row>`);
    merges.push(`A${rNum}:${lastCol}${rNum}`);
    rNum++;
  }
  if (sh.title) {
    xmlRows.push(`<row r="${rNum}" ht="24" customHeight="1"><c r="A${rNum}" s="7" t="inlineStr"><is><t xml:space="preserve">${escXml(sh.title)}</t></is></c></row>`);
    merges.push(`A${rNum}:${lastCol}${rNum}`);
    rNum++;
  }
  for (const sub of (sh.subtitles || [])) {
    xmlRows.push(`<row r="${rNum}" ht="18" customHeight="1"><c r="A${rNum}" s="8" t="inlineStr"><is><t xml:space="preserve">${escXml(sub)}</t></is></c></row>`);
    merges.push(`A${rNum}:${lastCol}${rNum}`);
    rNum++;
  }
  if (sh.title || sh.schoolName) rNum++; // 1 dòng trống nhẹ trước bảng

  const headerRowNum = rNum;
  sh._headerRowNum = headerRowNum;
  xmlRows.push(`<row r="${headerRowNum}" ht="26" customHeight="1">${sh.header.map((h, i) => `<c r="${colL(i)}${headerRowNum}" s="1" t="inlineStr"><is><t xml:space="preserve">${escXml(h)}</t></is></c>`).join('')}</row>`);
  rNum++;

  for (const row of sh.rows) {
    const cells = sh.header.map((_, i) => {
      const ref = `${colL(i)}${rNum}`;
      const v = row[i];
      if (v === null || v === undefined || v === '') return `<c r="${ref}" s="2"/>`;
      if (typeof v === 'number' && Number.isFinite(v) && !boldCols.has(i)) {
        return `<c r="${ref}" s="${centerCols.has(i) ? 5 : 4}"><v>${v}</v></c>`;
      }
      const st = boldCols.has(i) ? 3 : centerCols.has(i) ? 6 : 2;
      return `<c r="${ref}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${escXml(safeText(v))}</t></is></c>`;
    }).join('');
    xmlRows.push(`<row r="${rNum}" ht="20" customHeight="1">${cells}</row>`);
    rNum++;
  }
  const lastDataRow = rNum - 1;

  if (sh.summaryText) {
    xmlRows.push(`<row r="${rNum}" ht="20" customHeight="1"><c r="A${rNum}" s="12" t="inlineStr"><is><t xml:space="preserve">${escXml(sh.summaryText)}</t></is></c></row>`);
    merges.push(`A${rNum}:${lastCol}${rNum}`);
    rNum++;
  }

  if (sh.signatures) {
    rNum++;
    const mid = Math.max(2, Math.floor(colCount / 2));
    const leftEnd = colL(mid - 1);
    const rightStart = colL(mid);
    xmlRows.push(`<row r="${rNum}" ht="20" customHeight="1"><c r="A${rNum}" s="10" t="inlineStr"><is><t xml:space="preserve">GIÁM THỊ 1</t></is></c><c r="${rightStart}${rNum}" s="10" t="inlineStr"><is><t xml:space="preserve">GIÁM THỊ 2</t></is></c></row>`);
    merges.push(`A${rNum}:${leftEnd}${rNum}`, `${rightStart}${rNum}:${lastCol}${rNum}`);
    rNum++;
    xmlRows.push(`<row r="${rNum}" ht="17" customHeight="1"><c r="A${rNum}" s="11" t="inlineStr"><is><t xml:space="preserve">(Ký, ghi rõ họ tên)</t></is></c><c r="${rightStart}${rNum}" s="11" t="inlineStr"><is><t xml:space="preserve">(Ký, ghi rõ họ tên)</t></is></c></row>`);
    merges.push(`A${rNum}:${leftEnd}${rNum}`, `${rightStart}${rNum}:${lastCol}${rNum}`);
    rNum += 3; // chừa khoảng trống ký tên
    if (sh.signatures.p1 || sh.signatures.p2) {
      xmlRows.push(`<row r="${rNum}" ht="20" customHeight="1"><c r="A${rNum}" s="10" t="inlineStr"><is><t xml:space="preserve">${escXml(sh.signatures.p1 || '')}</t></is></c><c r="${rightStart}${rNum}" s="10" t="inlineStr"><is><t xml:space="preserve">${escXml(sh.signatures.p2 || '')}</t></is></c></row>`);
      merges.push(`A${rNum}:${leftEnd}${rNum}`, `${rightStart}${rNum}:${lastCol}${rNum}`);
      rNum++;
    }
  }

  if (sh.footer) {
    rNum++;
    xmlRows.push(`<row r="${rNum}" ht="17" customHeight="1"><c r="A${rNum}" s="9" t="inlineStr"><is><t xml:space="preserve">${escXml(sh.footer)}</t></is></c></row>`);
    merges.push(`A${rNum}:${lastCol}${rNum}`);
  }

  const freezeXml = sh.freezeHeader
    ? `<sheetViews><sheetView ${sh.tabSelected ? 'tabSelected="1" ' : ''}workbookViewId="0"><pane ySplit="${headerRowNum}" topLeftCell="A${headerRowNum + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${headerRowNum + 1}" sqref="A${headerRowNum + 1}"/></sheetView></sheetViews>`
    : `<sheetViews><sheetView ${sh.tabSelected ? 'tabSelected="1" ' : ''}workbookViewId="0"/></sheetViews>`;
  const autoFilterXml = sh.autoFilter ? `<autoFilter ref="A${headerRowNum}:${lastCol}${Math.max(headerRowNum, lastDataRow)}"/>` : '';
  const mergeXml = merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
  const fitH = sh.fitOnePage ? 1 : 0;

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:${lastCol}${Math.max(headerRowNum, rNum)}"/>
${freezeXml}
<sheetFormatPr defaultRowHeight="20"/>
<cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${xmlRows.join('')}</sheetData>
${autoFilterXml}
${mergeXml}
<printOptions horizontalCentered="1"/>
<pageMargins left="0.35" right="0.35" top="0.45" bottom="0.45" header="0.25" footer="0.25"/>
<pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="${fitH}"/>
</worksheet>`;
}

function zipStored(files) {
  const chunks = [], central = [];
  let off = 0;
  const d = new Date();
  const dosTime = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff;
  const dosDate = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;
  for (const [name, str] of Object.entries(files)) {
    const data = enc.encode(str), nm = enc.encode(name), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
    chunks.push(new Uint8Array(h.buffer), nm, data);
    const e = new DataView(new ArrayBuffer(46));
    e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); e.setUint16(8, 0x0800, true); e.setUint16(10, 0, true);
    e.setUint16(12, dosTime, true); e.setUint16(14, dosDate, true); e.setUint32(16, crc, true);
    e.setUint32(20, data.length, true); e.setUint32(24, data.length, true); e.setUint16(28, nm.length, true); e.setUint32(42, off, true);
    central.push(new Uint8Array(e.buffer), nm);
    off += 30 + nm.length + data.length;
  }
  const cdLen = central.reduce((a, c) => a + c.length, 0), n = Object.keys(files).length;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, n, true); end.setUint16(10, n, true); end.setUint32(12, cdLen, true); end.setUint32(16, off, true);
  const out = new Uint8Array(off + cdLen + 22);
  let p = 0;
  for (const c of [...chunks, ...central, new Uint8Array(end.buffer)]) { out.set(c, p); p += c.length; }
  return Buffer.from(out);
}

export function buildMultiSheetXlsx(sheets, { fontFamily = 'Arial', fontSize = 11 } = {}) {
  const used = new Set();
  const named = sheets.map((s, i) => ({ ...s, sheetName: sanitizeSheetName(s.name, used), sheetId: i + 1, tabSelected: i === 0 }));
  const builtSheets = named.map(s => ({ ...s, xml: buildWorksheetXml(s) }));
  const definedNamesXml = builtSheets.map((s, idx) => {
    const hr = s._headerRowNum || 1;
    const escName = String(s.sheetName).replace(/'/g, "''");
    return `<definedName name="_xlnm.Print_Titles" localSheetId="${idx}">'${escXml(escName)}'!$${hr}:$${hr}</definedName>`;
  }).join('');
  const created = new Date().toISOString();
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
  ${builtSheets.map(s => `<Override PartName="/xl/worksheets/sheet${s.sheetId}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n  ')}
</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`,
    'docProps/core.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"><dc:title>Danh sach SBD theo phong thi</dc:title><dc:creator>EduMax</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${created}</dcterms:created></cp:coreProperties>`,
    'docProps/app.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>EduMax</Application></Properties>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${builtSheets.map(s => `<sheet name="${escAttr(s.sheetName)}" sheetId="${s.sheetId}" r:id="rId${s.sheetId}"/>`).join('')}</sheets>
  <definedNames>${definedNamesXml}</definedNames>
</workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${builtSheets.map(s => `<Relationship Id="rId${s.sheetId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.sheetId}.xml"/>`).join('\n  ')}
  <Relationship Id="rId${builtSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
    'xl/styles.xml': buildStylesXml(fontFamily, fontSize),
  };
  for (const s of builtSheets) files[`xl/worksheets/sheet${s.sheetId}.xml`] = s.xml;
  return zipStored(files);
}

/* ---------- Tính Dãy & Bàn động từ cấu hình phòng (rows_n, seats_per_desk) ---------- */
export function aisleDeskOf(seatNo, rowsN, spd) {
  if (!seatNo || seatNo < 1) return { day: '', ban: '' };
  const r = Math.max(1, Number(rowsN) || 6);
  const k = Math.max(1, Number(spd) || 2);
  const perAisle = r * k;
  const zero = Number(seatNo) - 1;
  return {
    day: Math.floor(zero / perAisle) + 1,
    ban: Math.floor((zero % perAisle) / k) + 1,
  };
}

function isTimeOutsideNormal(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return false;
  const mins = Number(m[1]) * 60 + Number(m[2]);
  return mins < 6 * 60 || mins > 18 * 60;
}

/* ---------- Thu thập dữ liệu sống trực tiếp từ DB (kiểm quyền từng phòng trên máy chủ) ---------- */
function collectExportDataset(u, d = {}) {
  if (!u || u.role === 'student') throw new E('Học sinh không có quyền xuất danh sách SBD.', 403);
  const canAllThi = u.role === 'admin' || checkPerm(u, 'thi_manage').scope === 'school';
  const myClassIds = canAllThi ? null : new Set(all('SELECT id FROM classes WHERE teacher_id=? AND archived=0', u.id).map(x => x.id));

  const scope = ['room', 'term', 'multi'].includes(d.scope) ? d.scope : 'term';
  let termIds = [];
  if (scope === 'multi' && Array.isArray(d.term_ids) && d.term_ids.length) {
    termIds = [...new Set(d.term_ids.map(String).filter(Boolean))];
  } else if (d.term_id) {
    termIds = [String(d.term_id)];
  }
  if (!termIds.length) throw new E('Chưa chọn đợt thi để xuất.', 400);

  const terms = termIds.map(id => one('SELECT * FROM exam_terms WHERE id=?', id)).filter(Boolean);
  if (!terms.length) throw new E('Không tìm thấy đợt thi.', 404);

  const roomSheets = []; // mỗi phần tử = 1 trang phòng (hoặc 1 cặp phòng + buổi)
  const allStudentsFlat = [];
  const warnings = [];
  let maxSeatingUpdated = 0;
  let lastExportAt = 0;

  // Theo dõi trùng SBD cùng đợt & giữa các đợt
  const sbdByTerm = new Map(); // termId -> Map(sbd -> count)
  const sbdGlobal = new Map(); // sbd -> Set(termId)

  for (const term of terms) {
    const expRec = one('SELECT max(exported_at) m FROM exam_export_logs WHERE term_id=?', term.id);
    if (expRec?.m && expRec.m > lastExportAt) lastExportAt = expRec.m;

    const links = roomSessionLinks(term.id);
    const sessMap = new Map(links.sessions.map(s => [s.id, s]));
    const rooms = all('SELECT * FROM exam_term_rooms WHERE term_id=? ORDER BY pos, name', term.id);
    const targetRooms = (scope === 'room' && d.room_id)
      ? rooms.filter(r => r.id === String(d.room_id))
      : rooms;

    const termSbdMap = new Map();
    sbdByTerm.set(term.id, termSbdMap);

    for (const r of targetRooms) {
      if (r.updated && r.updated > maxSeatingUpdated) maxSeatingUpdated = r.updated;
      const p1 = r.proctor1_id ? one('SELECT name FROM users WHERE id=?', r.proctor1_id)?.name || '' : '';
      const p2 = r.proctor2_id ? one('SELECT name FROM users WHERE id=?', r.proctor2_id)?.name || '' : '';

      const sids = term.seating_mode === 'per_session'
        ? (scope === 'room' && d.session_id ? [String(d.session_id)] : (links.roomSessionsMap[r.id]?.length ? links.roomSessionsMap[r.id] : ['']))
        : [''];

      // Nếu phòng thi chung nhiều buổi: lấy buổi đầu tiên để ghi ngày giờ tiêu đề
      const fallbackSess = links.roomSessionsMap[r.id]?.length ? sessMap.get(links.roomSessionsMap[r.id][0]) : (links.sessions[0] || null);

      for (const sid of sids) {
        const sObj = sid ? sessMap.get(sid) : fallbackSess;
        let stus = all(`SELECT rs.user_id, rs.seat_no, rs.variant_code, ts.sbd, ts.class_id, ts.support_note, u.name, u.dob, c.name class_name
          FROM exam_term_room_students rs
          JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
          JOIN users u ON u.id=rs.user_id
          LEFT JOIN classes c ON c.id=ts.class_id
          WHERE rs.term_id=? AND rs.session_id=? AND rs.room_id=?`, term.id, sid, r.id);

        if (!stus.length && sid) {
          // Fallback: nếu chưa copy sang session_id, lấy từ session_id='' đúng lớp của buổi đó
          const sCls = sObj?.scope === 'class' ? new Set(J(sObj.class_ids, []).map(String)) : null;
          stus = all(`SELECT rs.user_id, rs.seat_no, rs.variant_code, ts.sbd, ts.class_id, ts.support_note, u.name, u.dob, c.name class_name
            FROM exam_term_room_students rs
            JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
            JOIN users u ON u.id=rs.user_id
            LEFT JOIN classes c ON c.id=ts.class_id
            WHERE rs.term_id=? AND rs.session_id='' AND rs.room_id=?`, term.id, r.id)
            .filter(x => !sCls || (x.class_id && sCls.has(String(x.class_id))));
        }

        // Kiểm quyền giáo viên: chỉ xuất phòng của lớp mình dạy (hoặc đợt mình tạo)
        if (!canAllThi && term.owner !== u.id) {
          const touchesMine = stus.some(s => s.class_id && myClassIds.has(String(s.class_id)));
          if (!touchesMine) continue;
        }

        const rowsN = Number(r.rows_n) || 6, colsN = Number(r.cols_n) || 4, spd = Number(r.seats_per_desk) || 2;
        const seatCounts = new Map();
        let hasSbd = 0, hasSeat = 0, hasCode = 0;

        const hydrated = stus.map(s => {
          const seatNo = s.seat_no != null ? Number(s.seat_no) : null;
          const sbd = String(s.sbd || '').trim();
          const code = String(s.variant_code || '').trim();
          if (sbd) {
            hasSbd++;
            termSbdMap.set(sbd, (termSbdMap.get(sbd) || 0) + 1);
            if (!sbdGlobal.has(sbd)) sbdGlobal.set(sbd, new Set());
            sbdGlobal.get(sbd).add(term.id);
          }
          if (seatNo) {
            hasSeat++;
            seatCounts.set(seatNo, (seatCounts.get(seatNo) || 0) + 1);
          }
          if (code) hasCode++;
          const { day, ban } = aisleDeskOf(seatNo, rowsN, spd);
          return {
            user_id: s.user_id,
            term_id: term.id,
            term_title: term.title,
            room_id: r.id,
            room_name: r.name,
            seat_no: seatNo,
            day,
            ban,
            sbd,
            name: s.name,
            dob: fmtDateVn(s.dob || ''),
            class_name: shortCls(s.class_name || ''),
            variant_code: code,
            notes: '',
          };
        });

        const dupSeatNos = [...seatCounts.entries()].filter(([, cnt]) => cnt > 1).map(([no]) => no);
        const roomWarns = [];
        if (hydrated.length - hasSbd > 0) roomWarns.push({ code: 'missing_sbd', blocking: false, text: `Thiếu SBD: ${hydrated.length - hasSbd} em`, tab: 'sbd', room_id: r.id, session_id: sid });
        if (hydrated.length - hasSeat > 0) roomWarns.push({ code: 'missing_seat', blocking: false, text: `Chưa có chỗ ngồi: ${hydrated.length - hasSeat} em`, tab: 'so-do', room_id: r.id, session_id: sid });
        if (hydrated.length - hasCode > 0) roomWarns.push({ code: 'missing_code', blocking: false, text: `Chưa có mã đề: ${hydrated.length - hasCode} em`, tab: 'so-do', room_id: r.id, session_id: sid });
        if (dupSeatNos.length > 0) roomWarns.push({ code: 'dup_seat', blocking: true, text: `Trùng ghế số ${dupSeatNos.join(', ')}`, tab: 'so-do', room_id: r.id, session_id: sid });
        if (sObj && isTimeOutsideNormal(sObj.start_time)) {
          roomWarns.push({ code: 'odd_time', blocking: false, text: `Kiểm tra lại giờ thi (${fmtDateVn(sObj.exam_date)} ${sObj.start_time})`, tab: 'lich-thi', room_id: r.id, session_id: sid });
        }

        const examTimeStr = sObj ? `${fmtDateVn(sObj.exam_date)} ${sObj.start_time}` : '—';
        roomSheets.push({
          term_id: term.id,
          term_title: term.title,
          school_year: term.school_year || '',
          room_id: r.id,
          room_name: r.name,
          location: r.location || '',
          rows_n: rowsN,
          cols_n: colsN,
          seats_per_desk: spd,
          door_pos: r.door_pos || 'right',
          desk_pos: r.desk_pos || 'left',
          broken_seats: J(r.broken_seats, []),
          broken_desks: J(r.broken_desks, []),
          proctor1_name: p1,
          proctor2_name: p2,
          session_id: sid,
          subject_name: sObj?.subject_name || '',
          exam_time: examTimeStr,
          total: hydrated.length,
          has_sbd: hasSbd,
          has_seat: hasSeat,
          has_code: hasCode,
          dup_seats: dupSeatNos.length,
          warnings: roomWarns,
          students: hydrated,
        });
        for (const h of hydrated) allStudentsFlat.push(h);
      }
    }
  }

  // Kiểm tra SBD trùng trong cùng đợt (bắt buộc xác nhận) & trùng giữa các đợt (thêm cột Đợt thi)
  let dupSbdSameTerm = 0;
  for (const [tid, mp] of sbdByTerm) {
    const dups = [...mp.entries()].filter(([, cnt]) => cnt > 1);
    if (dups.length) {
      dupSbdSameTerm += dups.length;
      const tmObj = terms.find(x => x.id === tid);
      warnings.push({ code: 'dup_sbd_same_term', blocking: true, text: `Đợt "${tmObj?.title || ''}" có ${dups.length} SBD bị trùng (${dups.slice(0, 5).map(([k]) => k).join(', ')}).`, tab: 'sbd', term_id: tid });
    }
  }
  const crossDups = [...sbdGlobal.entries()].filter(([, set]) => set.size > 1).map(([sbd]) => sbd);
  if (crossDups.length && terms.length > 1) {
    warnings.push({ code: 'dup_sbd_cross_term', blocking: false, text: `Có ${crossDups.length} SBD trùng giữa các đợt đang xuất chung (${crossDups.slice(0, 5).join(', ')}...) — hệ thống tự thêm cột "Đợt thi" để phân biệt.`, tab: 'sbd' });
  }

  const hasBlocking = warnings.some(w => w.blocking) || roomSheets.some(rs => rs.warnings.some(w => w.blocking));
  let detectedSchool = '';
  for (const tm of terms) {
    const sc = one(`SELECT c.school FROM exam_term_students ts JOIN classes c ON c.id=ts.class_id WHERE ts.term_id=? AND ts.removed=0 AND c.school IS NOT NULL AND trim(c.school)<>'' LIMIT 1`, tm.id);
    if (sc?.school) { detectedSchool = String(sc.school).trim(); break; }
  }
  return {
    terms,
    multiTerm: terms.length > 1,
    detectedSchool,
    roomSheets,
    allStudentsFlat,
    warnings,
    hasBlocking,
    crossDupCount: crossDups.length,
    dupSbdSameTerm,
    maxSeatingUpdated,
    lastExportAt,
    staleSinceLastExport: !!(lastExportAt && maxSeatingUpdated && maxSeatingUpdated > lastExportAt),
  };
}

export function examSbdExportPrecheck(u, d = {}) {
  const ds = collectExportDataset(u, d);
  return {
    multi_term: ds.multiTerm,
    detected_school: ds.detectedSchool,
    total_students: ds.allStudentsFlat.length,
    total_rooms: ds.roomSheets.length,
    has_blocking: ds.hasBlocking,
    warnings: ds.warnings,
    last_export_at: ds.lastExportAt || null,
    last_seating_updated: ds.maxSeatingUpdated || null,
    stale_since_last_export: ds.staleSinceLastExport,
    rooms: ds.roomSheets.map(rs => ({
      term_id: rs.term_id,
      term_title: rs.term_title,
      room_id: rs.room_id,
      room_name: rs.room_name,
      session_id: rs.session_id,
      exam_time: rs.exam_time,
      total: rs.total,
      has_sbd: rs.has_sbd,
      has_seat: rs.has_seat,
      has_code: rs.has_code,
      dup_seats: rs.dup_seats,
      warnings: rs.warnings,
    })),
  };
}

export function examSbdExportGenerate(u, d = {}) {
  const ds = collectExportDataset(u, d);
  if (!ds.roomSheets.length || !ds.allStudentsFlat.length) {
    throw new E('Không có học sinh nào trong phạm vi đã chọn để xuất danh sách SBD.', 400);
  }
  if (ds.hasBlocking && d.confirm_blocking !== true) {
    throw new E('Phát hiện trùng ghế hoặc trùng SBD trong cùng đợt — hãy xác nhận trước khi xuất.', 400, 'need_confirm_blocking');
  }

  const sortMode = ['seat', 'sbd', 'name'].includes(d.sort) ? d.sort : 'seat';
  const extraCols = new Set(Array.isArray(d.extra_cols) ? d.extra_cols.map(String) : []);
  const fontFamily = d.font_family === 'Times New Roman' ? 'Times New Roman' : 'Arial';
  const fontSize = [10, 11, 12].includes(Number(d.font_size)) ? Number(d.font_size) : 11;
  const includeVariant = d.include_variant !== false;
  const includeSignatures = d.include_signatures !== false;
  const schoolName = d.school_name !== undefined ? String(d.school_name || '').trim().slice(0, 120) : ds.detectedSchool;
  const exportedAt = now();
  const sbdVerParts = ds.terms.map(tm => {
    const v = one('SELECT ver_no, created_at FROM exam_sbd_versions WHERE term_id=? ORDER BY ver_no DESC LIMIT 1', tm.id);
    return v ? `Lần ${v.ver_no} (${fmtTsVn(v.created_at)})` : '';
  }).filter(Boolean);
  const footerText = `Xuất lúc ${fmtTsVn(exportedAt)}${sbdVerParts.length ? ` · SBD ${sbdVerParts.join('; ')}` : ''} · Sơ đồ cập nhật lần cuối ${fmtTsVn(ds.maxSeatingUpdated)}`;

  // Ghi nhận thời điểm xuất & nhật ký audit (không lưu file lên máy chủ!)
  for (const tm of ds.terms) {
    run('INSERT INTO exam_export_logs(id,term_id,user_id,exported_at) VALUES(?,?,?,?)', uid(), tm.id, u.id, exportedAt);
    log(u, `xuất danh sách SBD (${d.format === 'pdf_data' ? 'PDF' : 'Excel'})`, `${tm.title} (${ds.allStudentsFlat.length} HS)`);
  }

  // Sắp xếp danh sách từng phòng
  const sortRoomStus = list => [...list].sort((a, b) => {
    if (sortMode === 'sbd') return String(a.sbd || 'zzz').localeCompare(String(b.sbd || 'zzz'), 'vi', { numeric: true }) || compareViName(a.name, b.name);
    if (sortMode === 'name') return compareViName(a.name, b.name);
    return (a.seat_no ?? 9999) - (b.seat_no ?? 9999) || String(a.sbd || 'zzz').localeCompare(String(b.sbd || 'zzz'), 'vi', { numeric: true }) || compareViName(a.name, b.name);
  });

  // Nếu chỉ lấy dữ liệu để in PDF (2 tờ A4/phòng hoặc bản dán cửa)
  if (d.format === 'pdf_data') {
    return {
      exported_at: exportedAt,
      footer: footerText,
      school_name: schoolName,
      font_family: fontFamily,
      font_size: fontSize,
      include_variant: includeVariant,
      include_signatures: includeSignatures,
      multi_term: ds.multiTerm,
      extra_cols: [...extraCols],
      rooms: ds.roomSheets.map(rs => ({ ...rs, students: sortRoomStus(rs.students) })),
    };
  }

  // --- Xây dựng Workbook Excel nhiều trang ---
  const sheets = [];

  // Trang 1: "Tra SBD" — xếp theo Lớp rồi Tên A-Z kiểu Việt Nam
  const traSorted = [...ds.allStudentsFlat].sort((a, b) =>
    String(a.class_name || '').localeCompare(String(b.class_name || ''), 'vi', { numeric: true }) || compareViName(a.name, b.name)
  );
  const traHeader = ['STT', ...(ds.multiTerm ? ['Đợt thi'] : []), 'Lớp', 'Họ và tên', 'SBD', 'Ghế', ...(includeVariant ? ['Mã đề'] : [])];
  const traWidths = [6, ...(ds.multiTerm ? [24] : []), 12, 28, 14, 8, ...(includeVariant ? [10] : [])];
  const traBoldCols = [ds.multiTerm ? 4 : 3];
  const traCenterCols = [0, ds.multiTerm ? 2 : 1, ds.multiTerm ? 4 : 3, ds.multiTerm ? 5 : 4, ...(includeVariant ? [ds.multiTerm ? 6 : 5] : [])];
  if (extraCols.has('dob')) { traHeader.push('Ngày sinh'); traWidths.push(13); traCenterCols.push(traHeader.length - 1); }
  if (extraCols.has('sign')) { traHeader.push('Ký tên'); traWidths.push(14); }
  if (extraCols.has('score')) { traHeader.push('Điểm'); traWidths.push(10); traCenterCols.push(traHeader.length - 1); }
  if (extraCols.has('notes')) { traHeader.push('Ghi chú'); traWidths.push(18); }

  const traRows = traSorted.map((s, idx) => {
    const row = [idx + 1, ...(ds.multiTerm ? [s.term_title] : []), s.class_name, s.name, s.sbd, s.seat_no ?? '', ...(includeVariant ? [s.variant_code] : [])];
    if (extraCols.has('dob')) row.push(s.dob);
    if (extraCols.has('sign')) row.push('');
    if (extraCols.has('score')) row.push('');
    if (extraCols.has('notes')) row.push(s.notes || '');
    return row;
  });

  sheets.push({
    name: 'Tra SBD',
    header: traHeader,
    widths: traWidths,
    boldCols: traBoldCols,
    centerCols: traCenterCols,
    rows: traRows,
    freezeHeader: true,
    autoFilter: true,
    fitOnePage: false,
    footer: footerText,
  });

  // Các trang phòng thi
  const roomNameCounts = new Map();
  for (const rs of ds.roomSheets) {
    const base = shortCls(rs.room_name.replace(/^Phòng\s+/i, '').trim()) || rs.room_name;
    roomNameCounts.set(base.toLowerCase(), (roomNameCounts.get(base.toLowerCase()) || 0) + 1);
  }

  for (const rs of ds.roomSheets) {
    const base = shortCls(rs.room_name.replace(/^Phòng\s+/i, '').trim()) || rs.room_name;
    const sheetTitleName = roomNameCounts.get(base.toLowerCase()) > 1
      ? `${base} ${slugVi(rs.term_title).slice(0, 12)}`
      : base;

    const rHeader = ['STT', 'Ghế', 'Dãy', 'Bàn', 'SBD', 'Họ và tên', 'Lớp', ...(includeVariant ? ['Mã đề'] : [])];
    const rWidths = [6, 7, 7, 7, 14, 28, 12, ...(includeVariant ? [10] : [])];
    const rBoldCols = [4];
    const rCenterCols = [0, 1, 2, 3, 4, 6, ...(includeVariant ? [7] : [])];
    if (extraCols.has('dob')) { rHeader.push('Ngày sinh'); rWidths.push(13); rCenterCols.push(rHeader.length - 1); }
    if (extraCols.has('sign')) { rHeader.push('Ký tên'); rWidths.push(14); }
    if (extraCols.has('score')) { rHeader.push('Điểm'); rWidths.push(10); rCenterCols.push(rHeader.length - 1); }
    if (extraCols.has('notes')) { rHeader.push('Ghi chú'); rWidths.push(18); }

    const sortedStus = sortRoomStus(rs.students);
    const rRows = sortedStus.map((s, idx) => {
      const row = [idx + 1, s.seat_no ?? '', s.day, s.ban, s.sbd, s.name, s.class_name, ...(includeVariant ? [s.variant_code] : [])];
      if (extraCols.has('dob')) row.push(s.dob);
      if (extraCols.has('sign')) row.push('');
      if (extraCols.has('score')) row.push('');
      if (extraCols.has('notes')) row.push(s.notes || '');
      return row;
    });

    const proctors = [rs.proctor1_name && `Giám thị 1: ${rs.proctor1_name}`, rs.proctor2_name && `Giám thị 2: ${rs.proctor2_name}`].filter(Boolean).join(' · ');
    const sub2 = `Ngày giờ thi: ${rs.exam_time}${proctors ? ' · ' + proctors : ''}`;
    sheets.push({
      name: sheetTitleName,
      schoolName,
      title: `PHÒNG THI ${base.toUpperCase()}${rs.subject_name ? ' · ' + rs.subject_name.toUpperCase() : ''}`,
      subtitles: [
        `${rs.term_title}${rs.school_year ? ' · Năm học ' + rs.school_year : ''}`,
        sub2,
      ],
      header: rHeader,
      widths: rWidths,
      boldCols: rBoldCols,
      centerCols: rCenterCols,
      rows: rRows,
      summaryText: `Tổng cộng: ${sortedStus.length} học sinh`,
      signatures: includeSignatures ? { p1: rs.proctor1_name || '', p2: rs.proctor2_name || '' } : null,
      freezeHeader: false,
      autoFilter: false,
      fitOnePage: true,
      footer: footerText,
    });
  }

  const buf = buildMultiSheetXlsx(sheets, { fontFamily, fontSize });
  const dNow = new Date(exportedAt + 7 * 3600000);
  const stamp = `${dNow.getUTCFullYear()}${String(dNow.getUTCMonth() + 1).padStart(2, '0')}${String(dNow.getUTCDate()).padStart(2, '0')}-${String(dNow.getUTCHours()).padStart(2, '0')}${String(dNow.getUTCMinutes()).padStart(2, '0')}`;
  const termSlug = ds.multiTerm ? 'nhieu-dot' : slugVi(ds.terms[0].title);
  return {
    filename: `Danh_sach_SBD_${termSlug}_${stamp}.xlsx`,
    xlsx: buf.toString('base64'),
    total_students: ds.allStudentsFlat.length,
    total_sheets: sheets.length,
    exported_at: exportedAt,
  };
}
