/* Xuất đề thi ra file Word (.docx) — công thức (phần 2).
 * Chiều NGƯỢC với server/docx.mjs (đọc Word): LaTeX trong $...$ được đổi
 * sang OMML để mở bằng Word vẫn hiện đúng công thức; chữ Unicode có sẵn
 * (H₂SO₄, m/s², SO₄²⁻, F₁) giữ nguyên dạng chữ. Công thức LaTeX nào chưa
 * đổi được thì giữ nguyên dạng $...$ làm chữ thường — nhập lại vẫn đọc
 * đúng và hiển thị qua KaTeX, không mất dữ liệu. Ảnh trong câu không xuất
 * kèm (xem trên web). File .docx tự đóng gói (zip deflate + CRC32), không
 * cần thư viện ngoài. */
import { deflateRawSync, crc32 } from 'node:zlib';
import { chemUnicode } from './formula.mjs';

const escXml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const R = t => `<m:r><m:t xml:space="preserve">${escXml(t)}</m:t></m:r>`;
const GREEK = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω' };
const SYM = { times: '×', cdot: '⋅', cdots: '⋯', ldots: '…', pm: '±', mp: '∓', le: '≤', ge: '≥', ne: '≠', approx: '≈', equiv: '≡', infty: '∞', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', in: '∈', notin: '∉', cap: '∩', cup: '∪', subset: '⊂', supset: '⊃', emptyset: '∅', forall: '∀', exists: '∃', perp: '⊥', angle: '∠', partial: '∂', nabla: '∇', sim: '∼', cong: '≅', propto: '∝', prime: '′', div: '÷' };
const FN = new Set('arccos arcsin arctan cos cosh cot coth csc deg det exp gcd inf lim ln log max min sec sin sinh sup tan tanh tg cotg arctg arccotg lg Im Re'.split(' '));
const NARY = { sum: '∑', prod: '∏', int: '∫', iint: '∬', iiint: '∭', oint: '∮', bigcup: '⋃', bigcap: '⋂' };
const ACC = { vec: '20D7', overrightarrow: '20D7', overleftarrow: '20D6', hat: '0302', widehat: '0302', tilde: '0303', widetilde: '0303', overline: '0305', dot: '0307', ddot: '0308', bar: '0304' };
const SKIP = Symbol('skip');
const EMPTY = { tag: 'group', parts: [] };
const ser = p => p.tag === 'run' ? R(p.text) : p.tag === 'xml' ? p.xml : p.tag === 'group' ? p.parts.map(ser).join('')
  : p.tag === 'sup' ? `<m:sSup><m:e>${ser(p.base)}</m:e><m:sup>${ser(p.sup)}</m:sup></m:sSup>`
  : p.tag === 'sub' ? `<m:sSub><m:e>${ser(p.base)}</m:e><m:sub>${ser(p.sub)}</m:sub></m:sSub>`
  : p.tag === 'subsup' ? `<m:sSubSup><m:e>${ser(p.base)}</m:e><m:sub>${ser(p.sub)}</m:sub><m:sup>${ser(p.sup)}</m:sup></m:sSubSup>`
  : `<m:sPre><m:sub>${ser(p.sub)}</m:sub><m:sup>${ser(p.sup)}</m:sup><m:e>${ser(p.base)}</m:e></m:sPre>`;
const serParts = parts => parts.map(ser).join('');

/* Phân tích một chuỗi LaTeX thành danh sách part (phân tích đệ quy: mỗi lần
 * gọi là một bộ máy độc lập nên hàng/cột của aligned/matrix gọi lại chính nó). */
function parseMathParts(src) {
  const str = String(src ?? '');
  let i = 0, stopAt = null;
  const skipWs = () => { while (str[i] === ' ' || str[i] === '\t' || str[i] === '\n') i++; };
  function readCmd() { // i đang ở '\'; trả tên lệnh (chữ cái) hoặc 1 ký tự
    i++; if (i >= str.length) return null;
    if (/[a-zA-Z]/.test(str[i])) { let j = i; while (j < str.length && /[a-zA-Z]/.test(str[j])) j++; const n = str.slice(i, j); i = j; return n; }
    return str[i++];
  }
  function readGroup() { // i đang ở '{'; trả {parts, raw} hoặc null
    const start = i; i++; const parts = seq('}');
    if (parts === null || str[i] !== '}') return null;
    const raw = str.slice(start + 1, i); i++; return { parts, raw };
  }
  function readAtom() { // một nguyên tử: {...} | \lệnh | 1 ký tự; trả part hoặc null
    skipWs();
    if (str[i] === '{') { const g = readGroup(); return g === null ? null : { tag: 'group', parts: g.parts }; }
    if (str[i] === '\\') { const name = readCmd(); if (name === null) return null; return cmdPart(name); }
    if (i < str.length && str[i] !== '}' && str[i] !== '&') return { tag: 'run', text: str[i++] };
    return null;
  }
  /** Đọc các chỉ số _.../^... (thứ tự tùy ý) sau vị trí hiện tại. */
  function readScripts() {
    let sub = null, sup = null;
    while (true) {
      skipWs();
      const c = str[i];
      if (c !== '^' && c !== '_') break;
      i++; const a = readAtom(); if (a === null) return null;
      if (c === '^') { if (sup) return null; sup = a; } else { if (sub) return null; sub = a; }
    }
    return { sub, sup };
  }
  function attachScripts(parts) { // gắn ^/_ vừa đọc vào part cuối (đầu chuỗi → sPre/sSub/sSup rỗng)
    const sc = readScripts(); if (sc === null) return false;
    const { sub, sup } = sc;
    if (!sub && !sup) return true;
    if (!parts.length) {
      const base = readAtom() ?? EMPTY;
      if (sub && sup) parts.push({ tag: 'pre', sub, sup, base });
      else if (sub) parts.push({ tag: 'sub', base: EMPTY, sub });
      else parts.push({ tag: 'sup', base: EMPTY, sup });
      return true;
    }
    const base = parts.pop();
    if (sub && sup) parts.push({ tag: 'subsup', base, sub, sup });
    else if (sub) parts.push(base.tag === 'sup' ? { tag: 'subsup', base: base.base, sub, sup: base.sup } : { tag: 'sub', base, sub });
    else parts.push(base.tag === 'sub' ? { tag: 'subsup', base: base.base, sub: base.sub, sup } : { tag: 'sup', base, sup });
    return true;
  }
  function cmdPart(name) {
    if (name.length === 1) { // \% \$ \& \_ \{ \} \# \, \! ...
      if (name === ' ') return { tag: 'run', text: ' ' };
      if ('%$&#_'.includes(name)) return { tag: 'run', text: name };
      if (name === '{') return { tag: 'run', text: '{' };
      if (name === '}') return { tag: 'run', text: '}' };
      if (name === ',') return { tag: 'run', text: ' ' };
      if (name === '!') return SKIP;
      return null;
    }
    if (GREEK[name]) return { tag: 'run', text: GREEK[name] };
    if (SYM[name]) return { tag: 'run', text: SYM[name] };
    if (['displaystyle', 'textstyle', 'limits', 'nolimits'].includes(name)) return SKIP;
    if (name === 'text') { const g = readGroup(); return g === null ? null : { tag: 'run', text: g.raw }; }
    if (name === 'ce') { const g = readGroup(); return g === null ? null : { tag: 'run', text: chemUnicode(g.raw) }; }
    if (ACC[name]) { const a = readAtom(); if (a === null) return null; return { tag: 'xml', xml: `<m:acc><m:accPr><m:chr m:val="&#x${ACC[name]};"/></m:accPr><m:e>${ser(a)}</m:e></m:acc>` }; }
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
      const a = readGroup(), b = readGroup(); if (!a || !b) return null;
      return { tag: 'xml', xml: `<m:f><m:num>${serParts(a.parts)}</m:num><m:den>${serParts(b.parts)}</m:den></m:f>` };
    }
    if (name === 'sqrt') {
      skipWs(); let deg = null;
      if (str[i] === '[') { const j = str.indexOf(']', i); if (j < 0) return null; deg = str.slice(i + 1, j); i = j + 1; }
      const a = readAtom(); if (a === null) return null;
      return { tag: 'xml', xml: `<m:rad>${deg !== null ? `<m:deg>${R(deg)}</m:deg>` : ''}<m:e>${ser(a)}</m:e></m:rad>` };
    }
    if (NARY[name]) { // \int, \sum...: phần còn lại của dãy là "đối số"
      const sc = readScripts(); if (sc === null) return null;
      const rest = seq(stopAt); if (rest === null) return null;
      return { tag: 'xml', xml: `<m:nary><m:naryPr><m:chr m:val="${NARY[name]}"/></m:naryPr>${sc.sub ? `<m:sub>${ser(sc.sub)}</m:sub>` : ''}${sc.sup ? `<m:sup>${ser(sc.sup)}</m:sup>` : ''}<m:e>${serParts(rest)}</m:e></m:nary>` };
    }
    if (name === 'lim') {
      skipWs(); if (str.startsWith('\\limits', i)) i += 7;
      const sc = readScripts(); if (sc === null) return null;
      if (sc.sub || sc.sup) { const lim = sc.sub ?? sc.sup; return { tag: 'xml', xml: `<m:limLow><m:e>${R('lim')}</m:e><m:lim>${ser(lim)}</m:lim></m:limLow>` }; }
      const a = readAtom();
      return { tag: 'xml', xml: `<m:func><m:fName>${R('lim')}</m:fName><m:e>${a ? ser(a) : ''}</m:e></m:func>` };
    }
    if (FN.has(name)) { const a = readAtom(); return { tag: 'xml', xml: `<m:func><m:fName>${R(name)}</m:fName><m:e>${a ? ser(a) : ''}</m:e></m:func>` }; }
    if (name === 'operatorname') { const g = readGroup(); if (g === null) return null; const a = readAtom(); return { tag: 'xml', xml: `<m:func><m:fName>${R(g.raw)}</m:fName><m:e>${a ? ser(a) : ''}</m:e></m:func>` }; }
    if (name === 'xrightarrow' || name === 'xleftarrow') {
      const g = readGroup(); if (g === null) return null;
      return { tag: 'xml', xml: `<m:groupChr><m:groupChrPr><m:chr m:val="${name === 'xrightarrow' ? '→' : '←'}"/></m:groupChrPr><m:e>${serParts(g.parts)}</m:e></m:groupChr>` };
    }
    if (name === 'left') {
      skipWs(); let L = '';
      if (str[i] === '\\') { i++; const d = str[i++]; L = d === '{' ? '{' : d === '}' ? '}' : d === '|' ? '|' : ''; if (d === '.') L = ''; }
      else if (str[i] === '.') { i++; L = ''; }
      else if (i < str.length) L = str[i++];
      else return null;
      const inner = seq('right'); if (inner === null || !str.startsWith('\\right', i)) return null;
      i += 6; skipWs(); let Rt = '';
      if (str[i] === '\\') { i++; const d = str[i++]; Rt = d === '{' ? '{' : d === '}' ? '}' : d === '|' ? '|' : ''; if (d === '.') Rt = ''; }
      else if (str[i] === '.') { i++; Rt = ''; }
      else if (i < str.length) Rt = str[i++];
      else return null;
      return { tag: 'xml', xml: `<m:d><m:dPr><m:begChr m:val="${escXml(L)}"/><m:endChr m:val="${escXml(Rt)}"/></m:dPr><m:e>${serParts(inner)}</m:e></m:d>` };
    }
    if (name === 'begin') {
      const g = readGroup(); if (g === null) return null;
      const env = g.raw.trim();
      const endTag = `\\end{${env}}`, k = str.indexOf(endTag, i);
      if (k < 0) return null;
      const body = str.slice(i, k); i = k + endTag.length;
      const rows = body.split(/\\\\/);
      if (env === 'aligned') {
        const es = [];
        for (const row of rows) { const p = parseMathParts(row); if (!p.ok) return null; es.push(`<m:e>${serParts(p.parts)}</m:e>`); }
        return { tag: 'xml', xml: `<m:eqArr>${es.join('')}</m:eqArr>` };
      }
      if (env === 'matrix' || env === 'pmatrix' || env === 'bmatrix') {
        const mrs = [];
        for (const row of rows) {
          const cells = row.split('&'), es = [];
          for (const cell of cells) { const p = parseMathParts(cell); if (!p.ok) return null; es.push(`<m:e>${serParts(p.parts)}</m:e>`); }
          mrs.push(`<m:mr>${es.join('')}</m:mr>`);
        }
        const m = `<m:m>${mrs.join('')}</m:m>`;
        if (env === 'matrix') return { tag: 'xml', xml: m };
        const d = env === 'pmatrix' ? ['(', ')'] : ['[', ']'];
        return { tag: 'xml', xml: `<m:d><m:dPr><m:begChr m:val="${d[0]}"/><m:endChr m:val="${d[1]}"/></m:dPr><m:e>${m}</m:e></m:d>` };
      }
      return null;
    }
    return null; // lệnh chưa hỗ trợ: giữ nguyên $...$ làm chữ thường
  }
  function seq(stop) { // stop: '}' | 'right' | null; trả parts hoặc null
    const prev = stopAt; stopAt = stop;
    const parts = [];
    const pushRun = t => { if (!t) return; const last = parts[parts.length - 1]; if (last?.tag === 'run') last.text += t; else parts.push({ tag: 'run', text: t }); };
    let ok = true;
    while (i < str.length) {
      const ch = str[i];
      if (stop === '}' && ch === '}') break;
      if (stop === 'right' && str.startsWith('\\right', i)) break;
      if (ch === '{') { const g = readGroup(); if (g === null) { ok = false; break; } parts.push({ tag: 'group', parts: g.parts }); continue; }
      if (ch === '^' || ch === '_') { if (!attachScripts(parts)) { ok = false; break; } continue; }
      if (ch === '\\') {
        if (str[i + 1] === '\\') { i += 2; pushRun(' '); continue; }
        const name = readCmd(); if (name === null) { ok = false; break; }
        const p = cmdPart(name); if (p === null) { ok = false; break; }
        if (p !== SKIP) parts.push(p);
        continue;
      }
      if (ch === '&') { pushRun('&'); i++; continue; }
      pushRun(ch); i++;
    }
    stopAt = prev;
    return ok ? parts : null;
  }
  const top = seq(null);
  if (top === null) return { ok: false, parts: null };
  return { ok: true, parts: top };
}

/** Một công thức LaTeX → OMML (phần trong của m:oMath).
 * Trả {ok:true, xml} hoặc {ok:false} khi gặp cấu trúc chưa hỗ trợ. */
export function latexToOmml(src) {
  if (!String(src ?? '').trim()) return { ok: false };
  const r = parseMathParts(src);
  if (!r.ok) return { ok: false };
  return { ok: true, xml: serParts(r.parts) };
}

/* ---------------- Đóng gói .docx ---------------- */
function zipFiles(files) { // [[tên, Buffer|chuỗi]] — deflate, CRC32 (cùng cách tests/zip.mjs)
  const local = [], central = []; let off = 0;
  for (const [name, data0] of files) {
    const data = Buffer.isBuffer(data0) ? data0 : Buffer.from(data0, 'utf8');
    const z = deflateRawSync(data), nm = Buffer.from(name, 'utf8');
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc32(data), 14); lh.writeUInt32LE(z.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc32(data), 16); ch.writeUInt32LE(z.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    local.push(lh, nm, z); central.push(ch, nm); off += 30 + nm.length + z.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...local, cd, end]);
}

const AL = 'ABCDEFGH';
/** Tách một đoạn chữ thành các đoạn chạy (run) Word: $...$ → OMML, còn lại là chữ thường. */
function textRuns(text) {
  const out = [];
  for (const seg of String(text ?? '').split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+\$)/)) {
    const m = /^(\$\$?)([\s\S]+)\1$/.exec(seg);
    if (!m) { if (seg) out.push({ text: seg }); continue; }
    const r = latexToOmml(m[2]);
    out.push(r.ok ? { omml: r.xml } : { text: seg });
  }
  return out;
}
/** Đề thi → file .docx (Buffer). Cấu trúc giống file đề nhập vào để nhập lại
 * được: tiêu đề phần TRẮC NGHIỆM / TỰ LUẬN, "Câu N. (x điểm)", phương án
 * "A. ...", "Đáp án: ..." (trả lời ngắn), "Lời giải:" / "Hướng dẫn chấm:",
 * rồi mục "Đáp án" liệt kê đáp án trắc nghiệm/đúng-sai. */
export function examToDocx(exam) {
  const qs = Array.isArray(exam?.questions) ? exam.questions : [];
  const paras = [];
  const addPara = (parts, { bold = false, size = null } = {}) => {
    const inner = parts.map(p => {
      if (p.omml) return `<m:oMath>${p.omml}</m:oMath>`;
      const pr = (bold || size) ? `<w:rPr>${bold ? '<w:b/>' : ''}${size ? `<w:sz w:val="${size}"/>` : ''}</w:rPr>` : '';
      return `<w:r>${pr}<w:t xml:space="preserve">${escXml(p.text)}</w:t></w:r>`;
    }).join('');
    paras.push(inner ? `<w:p>${inner}</w:p>` : '<w:p/>');
  };
  const addText = (text, opts) => { for (const ln of String(text ?? '').split('\n')) if (ln.trim()) addPara(textRuns(ln), opts); };
  addPara([{ text: exam.title || 'Đề thi' }], { bold: true, size: 32 });
  const meta = [exam.subject, exam.grade ? `Lớp ${exam.grade}` : '', exam.duration ? `${exam.duration} phút` : ''].filter(Boolean).join(' · ');
  if (meta) addPara([{ text: meta }]);
  let section = '';
  qs.forEach((q, i) => {
    const sec = q.type === 'essay' ? 'TỰ LUẬN' : 'TRẮC NGHIỆM';
    if (sec !== section) { section = sec; addPara([{ text: sec }], { bold: true }); }
    const pts = q.type === 'essay' && q.pts != null ? ` (${String(q.pts).replace('.', ',')} điểm)` : '';
    const lines = String(q.text || '').split('\n');
    lines.forEach((ln, li) => { if (!ln.trim() && li > 0) return; addPara(li === 0 ? [{ text: `Câu ${i + 1}.${pts} ` }, ...textRuns(ln)] : textRuns(ln)); });
    if (q.type === 'mc' || q.type === 'tf') {
      (q.options || []).forEach((o, j) => {
        const label = q.type === 'mc' ? `${AL[j]}. ` : `${'abcd'[j]}) `;
        String(o ?? '').split('\n').forEach((ln, li) => { if (li === 0) addPara([{ text: label }, ...textRuns(ln)]); else if (ln.trim()) addPara(textRuns(ln)); });
      });
      if (q.explain) addText('Lời giải: ' + q.explain);
    } else if (q.type === 'short') {
      if (q.answer) addPara([{ text: 'Đáp án: ' }, ...textRuns(String(q.answer))]);
      if (q.explain) addText('Lời giải: ' + q.explain);
    } else if (q.type === 'essay') {
      if (q.guide) addText('Hướng dẫn chấm: ' + q.guide);
    }
  });
  const keyed = qs.map((q, i) => ({ q, i })).filter(({ q }) => q.type === 'mc' || q.type === 'tf');
  if (keyed.length) {
    addPara([{ text: 'Đáp án' }], { bold: true });
    for (const { q, i } of keyed) {
      if (q.type === 'mc') addPara([{ text: `${i + 1}. ${Number.isInteger(q.answer) ? AL[q.answer] : ''}` }]);
      else addPara([{ text: `${i + 1}. ${(q.answer || []).map(a => a === true ? 'Đúng' : a === false ? 'Sai' : '').join(', ')}` }]);
    }
  }
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${paras.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return packDocx(docXml);
}

/** Đóng gói một document.xml thành file .docx (dùng chung cho examToDocx
 * và simpleDocx). */
export function packDocx(docXml) {
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>`;
  return zipFiles([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/document.xml', docXml],
    ['word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['word/styles.xml', stylesXml],
  ]);
}

/** File .docx đơn giản từ các đoạn văn — dùng cho bảng đáp án mọi mã và
 * phiếu trả lời của Trộn đề. sections = [{ h: 'tiêu đề mục', lines: [...] }]. */
export function simpleDocx(title, sections) {
  const paras = [];
  const addPara = (parts, { bold = false, size = null } = {}) => {
    const inner = parts.map(p => {
      if (p.omml) return `<m:oMath>${p.omml}</m:oMath>`;
      const pr = (bold || size) ? `<w:rPr>${bold ? '<w:b/>' : ''}${size ? `<w:sz w:val="${size}"/>` : ''}</w:rPr>` : '';
      return `<w:r>${pr}<w:t xml:space="preserve">${escXml(p.text)}</w:t></w:r>`;
    }).join('');
    paras.push(inner ? `<w:p>${inner}</w:p>` : '<w:p/>');
  };
  addPara([{ text: title || 'EduMax' }], { bold: true, size: 32 });
  for (const s of sections || []) {
    if (s.h) addPara([{ text: s.h }], { bold: true });
    for (const ln of s.lines || []) for (const part of String(ln ?? '').split('\n')) if (part.trim()) addPara(textRuns(part));
  }
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${paras.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return packDocx(docXml);
}
