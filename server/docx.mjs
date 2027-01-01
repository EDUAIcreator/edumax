// Đọc trực tiếp OOXML để giữ gạch chân, màu chữ, tô nền, Tab, bảng và ảnh.
import { inflateRawSync } from 'node:zlib';
const MAX = 80 * 1024 * 1024;
export function unzip(buf) {
  let e = buf.length - 22; const lim = Math.max(0, buf.length - 65600);
  while (e >= lim && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < lim || e < 0) throw new Error('zip');
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16), total = 0; const m = new Map();
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip');
    const method = buf.readUInt16LE(p + 10), cs = buf.readUInt32LE(p + 20), us = buf.readUInt32LE(p + 24), nl = buf.readUInt16LE(p + 28), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl); total += us;
    if (total > MAX) throw new Error('too big');
    m.set(name, () => { const s = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), d = buf.subarray(s, s + cs); return method === 0 ? d : inflateRawSync(d, { maxOutputLength: MAX }); });
    p += 46 + nl + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return m;
}
const ent = s => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (a, x) => x[0] === '#' ? String.fromCodePoint(/^#x/i.test(x) ? parseInt(x.slice(2), 16) : +x.slice(1)) : ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[x] ?? a);
function xml(s) {
  const root = { n: '', a: {}, c: [] }, stack = [root], re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g; let m;
  while ((m = re.exec(s))) {
    const top = stack[stack.length - 1];
    if (m[5] !== undefined) top.c.push(ent(m[5]));
    else if (m[2]) {
      if (m[1]) { if (stack.length > 1) stack.pop(); }
      else { const a = {}; for (const x of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[x[1]] = ent(x[2] ?? x[3]); const o = { n: m[2], a, c: [] }; top.c.push(o); if (!m[4]) stack.push(o); if (stack.length > 400) throw new Error('deep'); }
    }
  }
  return root;
}
const kid = (e, n) => e?.c.find(x => x.n === n), kids = (e, n) => e ? e.c.filter(x => x.n === n) : [];
const find = (e, n) => { for (const c of e.c) if (c.n) { if (c.n === n) return c; const r = find(c, n); if (r) return r; } };
const SUP = Object.fromEntries([...'0123456789+-−–=()ni'].map((c, i) => [c, [...'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁻⁼⁽⁾ⁿⁱ'][i]])), SUB = Object.fromEntries([...'0123456789+-−–=()nx'].map((c, i) => [c, [...'₀₁₂₃₄₅₆₇₈₉₊₋₋₋₌₍₎ₙₓ'][i]]));
/* Chỉ số trên/dưới gõ bằng nút x², x₂ của Word: đổi sang ký tự Unicode, chữ không có dạng Unicode thì dùng LaTeX. */
const script = (s, up) => { const T = up ? SUP : SUB, x = s.trim(); if (!x) return s; const r = [...x].every(c => T[c]) ? [...x].map(c => T[c]).join('') : `$${up ? '^' : '_'}{${mt(x)}}$`; return s.replace(x, () => r); };
/* Phông Symbol của Word: mã ký tự → Unicode */
const SYM = {}; [[0x61, 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ'], [0x41, 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ']].forEach(([n, t]) => [...t].forEach((c, i) => { SYM[n + i] = c; }));
Object.assign(SYM, { 0xA3: '≤', 0xB3: '≥', 0xB9: '≠', 0xBB: '≈', 0xB1: '±', 0xB4: '×', 0xB8: '÷', 0xD7: '⋅', 0xA5: '∞', 0xB0: '°', 0xAE: '→', 0xAC: '←', 0xAD: '↑', 0xAF: '↓', 0xAB: '↔', 0xDE: '⇒', 0xDC: '⇐', 0xDB: '⇔', 0xCE: '∈', 0xCF: '∉', 0xC7: '∩', 0xC8: '∪', 0xCC: '⊂', 0xCD: '⊆', 0xC9: '⊃', 0xCA: '⊇', 0xC6: '∅', 0x22: '∀', 0x24: '∃', 0x5E: '⊥', 0xD0: '∠', 0xF2: '∫', 0xE5: '∑', 0xD5: '∏', 0xD6: '√', 0xB6: '∂', 0xD1: '∇', 0x7E: '∼', 0x40: '≅', 0xBA: '≡', 0xB5: '∝', 0x5C: '∴', 0x2D: '−', 0x2B: '+', 0x3D: '=' });
const symbol = h => { const n = parseInt(h, 16) & 0xFF; return SYM[n] || '[ký hiệu cần gõ lại]'; };
const FN = 'arccos arcsin arctan cos cosh cot coth csc deg det exp gcd inf lim ln log max min sec sin sinh sup tan tanh'.split(' ');
const MT_SYM = { 'π': '\\pi ', 'α': '\\alpha ', 'β': '\\beta ', 'γ': '\\gamma ', 'δ': '\\delta ', 'Δ': '\\Delta ', 'ε': '\\varepsilon ', 'θ': '\\theta ', 'λ': '\\lambda ', 'μ': '\\mu ', 'ρ': '\\rho ', 'σ': '\\sigma ', 'φ': '\\varphi ', 'ω': '\\omega ', 'Ω': '\\Omega ', '∞': '\\infty ', '−': '-', '–': '-', '′': "'", '×': '\\times ', '⋅': '\\cdot ', '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ', '±': '\\pm ', '→': '\\to ', '←': '\\leftarrow ', '⇒': '\\Rightarrow ', '⇔': '\\Leftrightarrow ', '∠': '\\angle ', '⊥': '\\perp ', '∈': '\\in ', '∉': '\\notin ', '⊂': '\\subset ', '∪': '\\cup ', '∩': '\\cap ', '\u2009': '\\,', '\u00A0': ' ' };
const mt = s => {
  s = s.replace(/[\u{1D400}-\u{1D7FF}]/gu, c => c.normalize('NFKC'));
  if (/[À-ɏḀ-ỿ]/.test(s)) {
    const t = s.replace(/\\/g, '\\backslash ').replace(/[#%&_{}$]/g, '\\$&').replace(/\^/g, '\\wedge ').replace(/~/g, '\\sim ');
    return `\\text{${t}}`;
  }
  return [...s].map(ch => MT_SYM[ch] ?? (ch === '\\' ? '\\backslash ' : '#%&_{}$'.includes(ch) ? '\\' + ch : ch === '^' ? '\\wedge ' : ch === '~' ? '\\sim ' : ch)).join('');
};
const val = (e, pr, k) => kid(kid(e, pr), k)?.a['m:val'];
const opn = s => { const x = s.trim(); return FN.includes(x) ? '\\' + x : /^(tg|cotg|arctg|arccotg|lg|Im|Re)$/.test(x) ? `\\operatorname{${x}}` : s; };
/** Công thức Word (OMML) → LaTeX */
const tex = e => typeof e === 'string' ? '' : e.c.map(c => {
  if (typeof c === 'string') return e.n === 'm:t' ? mt(c) : '';
  const g = k => tex(kid(c, k) || { c: [] });
  switch (c.n) {
    case 'm:f': { const t = val(c, 'm:fPr', 'm:type'), a = g('m:num'), b = g('m:den'); return t === 'noBar' ? `\\genfrac{}{}{0pt}{}{${a}}{${b}}` : t === 'lin' || t === 'skw' ? `{${a}}/{${b}}` : `\\frac{${a}}{${b}}`; }
    case 'm:sSup': return `{${opn(g('m:e'))}}^{${g('m:sup')}}`;
    case 'm:sSub': return `{${opn(g('m:e'))}}_{${g('m:sub')}}`;
    case 'm:sSubSup': return `{${opn(g('m:e'))}}_{${g('m:sub')}}^{${g('m:sup')}}`;
    case 'm:sPre': return `{}_{${g('m:sub')}}^{${g('m:sup')}}{${g('m:e')}}`;
    case 'm:rad': { const d = g('m:deg'); return `\\sqrt${d ? `[${d}]` : ''}{${g('m:e')}}`; }
    case 'm:nary': { const ch = val(c, 'm:naryPr', 'm:chr') ?? '∫', lo = g('m:sub'), hi = g('m:sup'); return `${{ '∑': '\\sum', '∏': '\\prod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint', '⋃': '\\bigcup', '⋂': '\\bigcap' }[ch] || ch}${lo && `_{${lo}}`}${hi && `^{${hi}}`} ${g('m:e')}`; }
    case 'm:d': { const v = k => val(c, 'm:dPr', k), L = v('m:begChr') ?? '(', R = v('m:endChr') ?? ')', w = x => x === '' ? '.' : '{}'.includes(x) ? '\\' + x : x; return `\\left${w(L)}${kids(c, 'm:e').map(tex).join(v('m:sepChr') ?? '|')}\\right${w(R)}`; }
    case 'm:acc': { const ch = val(c, 'm:accPr', 'm:chr') ?? '\u0302', x = g('m:e'), one = x.replace(/[{}\s]/g, '').length < 2; return `${{ '\u20D7': one ? '\\vec' : '\\overrightarrow', '\u20D6': '\\overleftarrow', '\u0302': one ? '\\hat' : '\\widehat', '\u0303': one ? '\\tilde' : '\\widetilde', '\u0305': '\\overline', '\u0304': '\\overline', '\u0307': '\\dot', '\u0308': '\\ddot' }[ch] || '\\hat'}{${x}}`; }
    case 'm:bar': return `\\${val(c, 'm:barPr', 'm:pos') === 'top' ? 'over' : 'under'}line{${g('m:e')}}`;
    case 'm:func': return `${opn(g('m:fName'))}{${g('m:e')}}`;
    case 'm:limLow': { const x = opn(g('m:e')); return x.startsWith('\\') ? `${x}\\limits_{${g('m:lim')}} ` : `\\underset{${g('m:lim')}}{${x}}`; }
    case 'm:limUpp': return `\\overset{${g('m:lim')}}{${g('m:e')}}`;
    case 'm:groupChr': { const ch = val(c, 'm:groupChrPr', 'm:chr') ?? '⏟', x = g('m:e'); return { '→': `\\xrightarrow{${x}}`, '←': `\\xleftarrow{${x}}`, '⇄': `\\xrightleftharpoons{${x}}`, '⇌': `\\xrightleftharpoons{${x}}`, '⏞': `\\overbrace{${x}}` }[ch] || `\\underbrace{${x}}`; }
    case 'm:m': return `\\begin{matrix}${kids(c, 'm:mr').map(r => kids(r, 'm:e').map(tex).join('&')).join('\\\\')}\\end{matrix}`;
    case 'm:eqArr': return `\\begin{aligned}${kids(c, 'm:e').map(x => tex(x).replace(/\\&/g, '&')).join('\\\\')}\\end{aligned}`;
    case 'm:borderBox': return `\\boxed{${g('m:e')}}`;
    default: return tex(c);
  }
}).join('');
function marked(rp) {
  if (!rp) return false;
  const v = n => kid(rp, n)?.a, u = v('w:u'), h = v('w:highlight'), c = v('w:color'), s = v('w:shd');
  if (u && u['w:val'] !== 'none') return true;
  if (h && !['none', 'white'].includes(h['w:val'])) return true;
  if (s && /^[\da-f]{6}$/i.test(s['w:fill'] || '') && !/^ffffff$/i.test(s['w:fill'])) return true;
  const x = /^([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(c?.['w:val'] || '');
  return !!x && parseInt(x[1], 16) > 170 && parseInt(x[2], 16) < 110 && parseInt(x[3], 16) < 110;
}
/** Trả về các dòng {t, m}: m là chuỗi 0/1 đánh dấu từng ký tự; ảnh được ghi thành \uE000<số>\uE001. */
export function readDocx(buf) {
  const z = unzip(buf), doc = z.get('word/document.xml'); if (!doc) throw new Error('docx');
  const rels = {}, r = z.get('word/_rels/document.xml.rels');
  if (r) for (const x of kids(kid(xml(r().toString('utf8')), 'Relationships'), 'Relationship')) rels[x.a.Id] = x.a.Target;
  const images = [], lines = [];
  const MONO_RE = /(consolas|courier|menlo|monaco|mono|fira\s*code|jetbrains)/i;
  const par = p => {
    let out = [{ t: '', m: '', code: false, _runs: 0, _mono: 0 }];
    const pStyle = kid(kid(p, 'w:pPr'), 'w:pStyle')?.a?.['w:val'] || '';
    const pMono = MONO_RE.test(pStyle) || /code/i.test(pStyle);
    const put = (s, k, isMono = false) => { const l = out[out.length - 1]; l.t += s; l.m += (k ? '1' : '0').repeat(s.length); if (s.trim()) { l._runs++; if (isMono) l._mono++; } };
    const walk = (e, k, va = '', sy = false, mo = pMono) => {
      for (const c of e.c) {
        if (!c.n) continue;
        if (c.n === 'w:r') { const rp = kid(c, 'w:rPr'), f = kid(rp, 'w:rFonts')?.a; const fn = `${f?.['w:ascii'] || ''} ${f?.['w:hAnsi'] || ''} ${f?.['w:cs'] || ''}`; walk(c, marked(rp), kid(rp, 'w:vertAlign')?.a['w:val'], f?.['w:ascii'] === 'Symbol', mo || MONO_RE.test(fn)); }
        else if (c.n === 'w:t') { let s = c.c.filter(x => typeof x === 'string').join('').normalize('NFC'); if (sy) s = s.replace(/[\uF020-\uF0FF]/g, x => symbol(x.charCodeAt(0).toString(16))); put(va === 'superscript' || va === 'subscript' ? script(s, va === 'superscript') : s, k, mo); }
        else if (c.n === 'w:sym') put(c.a['w:font'] === 'Symbol' ? symbol(c.a['w:char']) : '[ký hiệu cần gõ lại]', k, mo);
        else if (c.n === 'w:noBreakHyphen') put('-', k, mo);
        else if (c.n === 'w:tab') put(mo ? '    ' : '\t', false, mo);
        else if (c.n === 'w:br' || c.n === 'w:cr') out.push({ t: '', m: '', code: false, _runs: 0, _mono: 0 });
        else if (c.n === 'm:oMath') { const s = tex(c).trim(); if (s) put(`$${s}$`, k, false); }
        else if (c.n === 'w:object') {
          const id = find(c, 'v:imagedata')?.a['r:id'] || find(c, 'a:blip')?.a['r:embed'], t = rels[id], f = t && z.get(t.startsWith('/') ? t.slice(1) : 'word/' + t.replace(/^\.\//, ''));
          if (f) { images.push({ name: t.split('/').pop(), data: f() }); put(`\uE002${images.length - 1}\uE003`, false, false); }
          else put('[công thức cần gõ lại]', false, false);
        }
        else if (c.n === 'w:drawing' || c.n === 'w:pict') {
          const id = find(c, 'a:blip')?.a['r:embed'] || find(c, 'v:imagedata')?.a['r:id'], t = rels[id], f = t && z.get(t.startsWith('/') ? t.slice(1) : 'word/' + t.replace(/^\.\//, ''));
          if (f) { images.push({ name: t.split('/').pop(), data: f() }); put(`\uE000${images.length - 1}\uE001`, false, false); } else put('[hình cần chèn lại]', false, false);
        } else if (!['w:pPr', 'w:rPr', 'w:del', 'mc:Fallback', 'w:instrText'].includes(c.n)) walk(c, k, va, sy, mo);
      }
    };
    walk(p, false);
    return out.map(l => ({ t: l.t, m: l.m, code: l._runs > 0 && l._mono === l._runs }));
  };
  const block = e => {
    for (const c of e.c) {
      if (c.n === 'w:p') lines.push(...par(c));
      else if (c.n === 'w:tbl') {
        const tblRows = kids(c, 'w:tr').map(row => kids(row, 'w:tc').map(tc => { const s = lines.length; block(tc); return lines.splice(s); }));
        const maxCols = Math.max(0, ...tblRows.map(r => r.length));
        const flatText = tblRows.map(r => r.map(cell => cell.map(x => x.t.trim()).join(' ')).join('\t'));
        const isKeyTbl = flatText.every(t => !t.trim() || KEYROW.test(t) || /^(?:câu|đáp\s*án|\d+\s*[.:)]?)/i.test(t.trim()));
        if (tblRows.length >= 2 && maxCols >= 2 && !isKeyTbl) {
          const pipeCell = cell => cell.map(x => x.t.trim()).filter(Boolean).join(' ').replace(/\|/g, '\\|');
          const row0 = tblRows[0].map(pipeCell);
          const sep = row0.map(() => '---');
          const pushPipe = arr => { const s = '| ' + arr.join(' | ') + ' |'; lines.push({ t: s, m: '0'.repeat(s.length), code: false }); };
          pushPipe(row0); pushPipe(sep);
          for (let ri = 1; ri < tblRows.length; ri++) {
            const cells = tblRows[ri].map(pipeCell);
            while (cells.length < row0.length) cells.push('');
            pushPipe(cells);
          }
        } else {
          for (const cells of tblRows) {
            const n = Math.max(0, ...cells.map(x => x.length));
            for (let i = 0; i < n; i++) { const l = { t: '', m: '', code: false }; cells.forEach((x, j) => { if (j) { l.t += '\t'; l.m += '0'; } if (x[i]) { l.t += x[i].t; l.m += x[i].m; } }); lines.push(l); }
          }
        }
      } else if (c.n === 'w:sdt' || c.n === 'w:sdtContent') block(c);
    }
  };
  const body = find(xml(doc().toString('utf8')), 'w:body'); if (!body) throw new Error('docx');
  block(body); return { lines, images };
}
export const textLines = s => String(s).normalize('NFC').split(/\r?\n/).map(t => ({ t, m: '0'.repeat(t.length) }));
const DS = s => [...s.matchAll(/đúng|sai|[đdsĐDS]/gi)].map(x => !/^s/i.test(x[0]));
// Nhận diện tiêu đề phần tự luận và tiêu đề hướng dẫn chấm.
const PRE = '(?:phần\\s*)?(?:(?:[IVX]+|\\d+|[A-D])\\s*[.:)\\-–]*\\s+)?(?:phần\\s+)?(?:câu\\s+hỏi\\s+|bài\\s+tập\\s+)?';
const H_ESSAY = new RegExp(`^${PRE}tự\\s*luận(?![\\p{L}])`, 'iu'), H_OBJ = new RegExp(`^${PRE}trắc\\s*nghiệm(?![\\p{L}])`, 'iu');
const H_GUIDE = /^(?:bảng\s+)?(?:đáp\s*án|hướng\s*dẫn\s*chấm|biểu\s*điểm|thang\s*điểm)(?:\s*(?:và|,|-|–)\s*(?:hướng\s*dẫn\s*chấm|biểu\s*điểm|thang\s*điểm))?(?:\s*(?:phần\s*)?tự\s*luận)?\s*[:.]?$/iu;
const KEYROW = /^(?:\s*(?:câu\s*)?\d+\s*[.:\-)]?\s*(?:(?:[ĐDS][\s,]*){4}|[A-H])(?![\p{L}\d])[\s,;|]*)+$/iu;
/** Tách câu hỏi theo quy tắc trong trang hướng dẫn. */
export function parseQuestions(lines) {
  const qs = [], table = {}, partTotals = {}; let q = null, branch = 'common', mode = 'text', inKey = false, essay = false, guide = false, essayTotal = null;
  const cut = (l, re) => { const hits = [...l.t.matchAll(re)].map(x => ({ i: x.index + x[1].length, k: x[2], b: x.index + x[0].length })); return hits.map((h, i) => { const e = hits[i + 1]?.i ?? l.t.length; return { k: h.k, start: h.i, t: l.t.slice(h.b, e).trim(), mk: l.m.slice(h.i, e).includes('1') }; }); };
  const readPartPts = t => { const tm = /\(([\d.,]+)\s*(?:điểm|đ)\)/i.exec(t); return tm ? Number(tm[1].replace(',', '.')) : null; };
  const flushCode = qq => { if (qq?._codeBuf?.length) { qq.text += (qq.text ? '\n' : '') + '```\n' + qq._codeBuf.join('\n') + '\n```'; qq._codeBuf = []; } };
  for (const l of lines) {
    const t = l.t.trim(); let m;
    // Dòng như "B. Tự luận" có thể là phương án B của câu đang đọc, không phải tiêu đề phần.
    const isOpt = q && !q.essay && /^[A-D][.)]/.test(t) && t[0] === String.fromCharCode(65 + q.opts.length);
    if (t.length < 160 && !isOpt && H_ESSAY.test(t)) { flushCode(q); essay = true; guide = guide || inKey; inKey = false; q = null; branch = 'common'; const pt = readPartPts(t); if (pt != null) { essayTotal = pt; partTotals.essay = pt; } continue; }
    if (t.length < 160 && !isOpt && /^phần\s+([IVX]+|\d+)\b/i.test(t)) {
      flushCode(q);
      const pt = readPartPts(t);
      if (pt != null) {
        if (/đúng\s*[/,\-–]?\s*sai/i.test(t)) partTotals.tf = pt;
        else if (/trả\s*lời\s*ngắn/i.test(t)) partTotals.short = pt;
        else if (/tự\s*luận/i.test(t)) { essayTotal = pt; partTotals.essay = pt; essay = true; }
        else if (/nhiều\s*lựa\s*chọn|trắc\s*nghiệm/i.test(t)) partTotals.mc = pt;
      }
      if (/tự\s*luận/i.test(t)) { essay = true; guide = guide || inKey; inKey = false; q = null; branch = 'common'; continue; }
      if (essay) { essay = false; inKey = guide; }
      q = null; continue;
    }
    if (essay && t.length < 160 && H_OBJ.test(t)) { flushCode(q); essay = false; q = null; inKey = guide; const pt = readPartPts(t); if (pt != null) partTotals.mc = pt; continue; }
    if (H_GUIDE.test(t) && (essay || /tự\s*luận/i.test(t))) { flushCode(q); essay = true; guide = true; mode = 'exp'; continue; }
    if (essay && guide && KEYROW.test(t)) { for (const x of t.matchAll(/(\d+)\s*[.:\-)]?\s*((?:[ĐDS][\s,]*){4}|[A-H])/gi)) table[+x[1]] = x[2].trim(); continue; }
    if (essay && guide && (m = /^(?:(?:câu|bài)\s*)?(\d+)\s*(?:\([^)]*\)\s*)?(?:[.:)]\s*|\t\s*|$)/i.exec(t))) {
      const old = qs.find(x => x.essay && x.no === +m[1]), row = /^\d/.test(t);
      if (old && (!row || t.includes('\t') || old !== q)) { q = old; mode = 'exp'; q.explain += (q.explain ? '\n' : '') + t.slice(m[0].length).replace(/\t+/g, ' · '); continue; }
    }
    if ((m = /^(câu|bài)\s*(\d+)\s*([.:)]?)\s*(\(\s*([\d.,]+)\s*(?:điểm|đ)\s*\))?\s*([.:)])?\s*/i.exec(t)) && (m[4] || m[3] || m[6]) && (essay || /^c/i.test(m[1]))) {
      flushCode(q);
      const pts = m[5] ? Number(m[5].replace(',', '.')) : null; m[1] = m[2];
      if (essay) { inKey = false; guide = false; q = { no: +m[1], branch: 'common', essay: true, pts, text: t.slice(m[0].length).trim(), opts: [], items: [], ans: null, explain: '', warn: [], _codeBuf: [] }; qs.push(q); mode = 'text'; continue; }
      inKey = false; const rest = t.slice(m[0].length); q = { no: +m[1], branch, text: '', opts: [], items: [], ans: null, explain: '', warn: [], pts, _codeBuf: [] }; qs.push(q); mode = 'text';
      const off = l.t.indexOf(t) + m[0].length; const r = { t: l.t.slice(off), m: l.m.slice(off) };
      const o = cut(r, /(\t|\s{2,})([A-H])[.)]\s*/g);
      if (o.length >= 2 && o[0].k === 'A') { q.text = r.t.slice(0, o[0].start).trim(); q.opts = o; mode = 'opt'; } else q.text = rest;
      continue;
    }
    if (/^(bảng\s+)?đáp\s*án\s*[:.]?$/i.test(t)) { flushCode(q); inKey = true; continue; }
    if (inKey) {
      for (const x of t.matchAll(/(?:câu\s*)?(\d+)\s*[.:\-)]?\s*((?:[ĐDS][\s,]*){4}(?![A-ZĐ])|[A-H](?![A-Za-zÀ-ỹ]))/gi)) table[+x[1]] = x[2].trim(); continue;
    }
    if (/^phần\s+chung/i.test(t)) { flushCode(q); branch = 'common'; q = null; continue; }
    if ((m = /^(?:phần\s+(?:riêng\s*)?[:.\-–]?\s*)?(ICT|CS)\b/i.exec(t)) && t.length < 90 && !(q && mode === 'exp')) { flushCode(q); branch = m[1].toUpperCase(); q = null; continue; }
    if (!q) continue;
    if (q.essay) {
      if ((m = /^(?:lời\s*giải|giải\s*thích|đáp\s*án|gợi\s*ý(?:\s*(?:trả\s*lời|chấm))?|hướng\s*dẫn(?:\s*(?:chấm|giải|trả\s*lời))?|biểu\s*điểm|thang\s*điểm)\s*[:.]\s*(.*)$/i.exec(t))) { flushCode(q); q.explain += (q.explain ? '\n' : '') + m[1]; mode = 'exp'; }
      else if (mode === 'exp') q.explain += '\n' + l.t.trimEnd().replace(/\t+/g, ' · ');
      else if (l.code) q._codeBuf.push(l.t.trimEnd());
      else { flushCode(q); q.text += '\n' + l.t.trimEnd(); }
      continue;
    }
    if ((m = /^đáp\s*án(?:\s*đúng)?\s*[:.]\s*(.+)$/i.exec(t))) { flushCode(q); q.ans = m[1].trim(); mode = 'ans'; continue; }
    if ((m = /^(?:lời\s*giải|giải\s*thích|hướng\s*dẫn\s*giải)\s*[:.]?\s*(.*)$/i.exec(t))) { flushCode(q); q.explain = m[1]; mode = 'exp'; continue; }
    if (mode === 'exp') { q.explain += '\n' + l.t.trimEnd(); continue; }
    const o = cut(l, /(^\s*|\t\s*|\s{2,})([A-H])[.)]\s*/g), next = String.fromCharCode(65 + q.opts.length);
    if (!q.items.length && o.length && o[0].k === next && !l.t.slice(0, o[0].start).trim()) { flushCode(q); q.opts.push(...o); mode = 'opt'; continue; }
    const it = cut(l, /(^\s*|\t\s*|\s{2,})([a-d])[)]\s*/g);
    if (!q.opts.length && it.length && it[0].k === 'abcd'[q.items.length]) { flushCode(q); q.items.push(...it); mode = 'item'; continue; }
    if (!t) { flushCode(q); if (mode === 'text' && q.text) q.text += '\n'; continue; }
    if (mode === 'opt') q.opts[q.opts.length - 1].t += '\n' + l.t.trimEnd(); else if (mode === 'item') q.items[q.items.length - 1].t += '\n' + l.t.trimEnd(); else if (mode === 'text') { if (l.code) q._codeBuf.push(l.t.trimEnd()); else { flushCode(q); q.text += (q.text ? '\n' : '') + l.t.trimEnd(); } }
  }
  flushCode(q);
  const last = {}; qs.filter(x => !x.essay).forEach(x => last[x.no] = (last[x.no] || 0) + 1);
  const es = qs.filter(x => x.essay), pt = new Set(es.map(x => x.pts).filter(Boolean));
  // Chỉ cảnh báo khi thật sự có chia đều: còn câu tự luận chưa ghi điểm.
  // Câu nào đã ghi điểm thì giữ nguyên điểm đó (xem essayMaxes trong grading.mjs).
  if (pt.size > 1 && es.some(x => x.pts == null)) es[0].warn.push('Các câu tự luận ghi điểm khác nhau, nhưng EduMax đang chia đều điểm cho cả nhóm Tự luận');
  const out = qs.map(x => {
    const r = { type: 'mc', branch: x.branch, text: x.text.trim(), explain: x.explain.trim(), options: [], warn: x.warn }, k = last[x.no] === 1 ? table[x.no] : null;
    if (x.essay) { r.type = 'essay'; r.branch = 'common'; r.guide = r.explain; r.explain = ''; if (x.pts != null) r.pts = x.pts; if (/cần gõ lại|cần chèn lại|\uE002/.test(r.text + r.guide)) r.warn.push('Có công thức hoặc hình cần làm lại'); return r; }
    const pick = (src, eq) => { const v = src.filter(s => s !== null); if (!v.length) { r.warn.push('Chưa nhận diện được đáp án'); return null; } if (v.some(s => !eq(s, v[0]))) { r.warn.push('Các nguồn đáp án mâu thuẫn, hãy tự chọn'); return null; } return v[0]; };
    if (table[x.no] && last[x.no] > 1) r.warn.push('Số câu bị trùng nên không dùng bảng đáp án cuối file');
    if (x.opts.length >= 2) {
      r.options = x.opts.map(o => o.t); const mk = x.opts.map((o, i) => o.mk ? i : -1).filter(i => i >= 0), L = s => { const c = /^\s*([A-H])\b/i.exec(s || ''); return c ? c[1].toUpperCase().charCodeAt(0) - 65 : null; };
      if (mk.length > 1) r.warn.push('Có nhiều phương án được đánh dấu');
      r.answer = pick([L(x.ans), L(k), mk.length === 1 ? mk[0] : null], (a, b) => a === b);
      if (r.answer !== null && r.answer >= r.options.length) { r.answer = null; r.warn.push('Đáp án không khớp phương án'); }
    } else if (x.items.length >= 2) {
      r.type = 'tf'; r.options = x.items.map(o => o.t); const a = x.ans ? DS(x.ans) : null, b = k ? DS(k) : null, mk = x.items.map(o => o.mk);
      r.answer = pick([a?.length === 4 ? a : null, b?.length === 4 ? b : null, mk.some(Boolean) ? mk : null], (p, s) => p.join() === s.join()) || [null, null, null, null];
      if (r.options.length !== 4) r.warn.push('Câu Đúng/Sai cần đủ 4 ý');
    } else if (x.ans) { r.type = 'short'; r.answer = x.ans; }
    else { r.type = 'essay'; r.guide = r.explain; r.explain = ''; if (x.pts != null) r.pts = x.pts; r.warn.push('Không có phương án hay đáp án, tạm xếp là tự luận'); }
    if (/cần gõ lại|cần chèn lại|\uE002/.test(r.text + r.options.join() + r.explain)) r.warn.push('Có công thức hoặc hình cần làm lại');
    return r;
  });
  if (essayTotal != null) out.essayTotal = essayTotal;
  if (Object.keys(partTotals).length) {
    out.partTotals = partTotals;
    const sum = Math.round(Object.values(partTotals).reduce((a, b) => a + b, 0) * 100) / 100;
    if (Math.abs(sum - 10) > 0.005) out.totalWarn = `Tổng điểm các phần trong file là ${String(sum).replace('.', ',')} điểm (khác 10 điểm). Hãy kiểm tra lại thang điểm trước khi lưu.`;
  }
  return out;
}
