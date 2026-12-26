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
const tex = e => typeof e === 'string' ? '' : e.c.map(c => {
  if (typeof c === 'string') return e.n === 'm:t' ? c : '';
  const g = k => tex(kid(c, k) || { c: [] });
  switch (c.n) {
    case 'm:f': return `\\frac{${g('m:num')}}{${g('m:den')}}`;
    case 'm:sSup': return `{${g('m:e')}}^{${g('m:sup')}}`;
    case 'm:sSub': return `{${g('m:e')}}_{${g('m:sub')}}`;
    case 'm:sSubSup': return `{${g('m:e')}}_{${g('m:sub')}}^{${g('m:sup')}}`;
    case 'm:rad': { const d = g('m:deg'); return `\\sqrt${d ? `[${d}]` : ''}{${g('m:e')}}`; }
    case 'm:nary': { const ch = find(c, 'm:chr')?.a['m:val'] || '∫'; return `${{ '∑': '\\sum', '∏': '\\prod', '∫': '\\int' }[ch] || ch}_{${g('m:sub')}}^{${g('m:sup')}} ${g('m:e')}`; }
    case 'm:d': { const p = kid(c, 'm:dPr'), v = k => kid(p, k)?.a['m:val']; const L = v('m:begChr') ?? '(', R = v('m:endChr') ?? ')', w = x => x === '' ? '.' : '{}'.includes(x) ? '\\' + x : x; return `\\left${w(L)}${kids(c, 'm:e').map(tex).join(',')}\\right${w(R)}`; }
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
  const par = p => {
    let out = [{ t: '', m: '' }];
    const put = (s, k) => { const l = out[out.length - 1]; l.t += s; l.m += (k ? '1' : '0').repeat(s.length); };
    const walk = (e, k) => {
      for (const c of e.c) {
        if (!c.n) continue;
        if (c.n === 'w:r') walk(c, marked(kid(c, 'w:rPr')));
        else if (c.n === 'w:t') put(c.c.filter(x => typeof x === 'string').join('').normalize('NFC'), k);
        else if (c.n === 'w:tab') put('\t', false);
        else if (c.n === 'w:br' || c.n === 'w:cr') out.push({ t: '', m: '' });
        else if (c.n === 'm:oMath') { const s = tex(c).trim(); if (s) put(`$${s}$`, k); }
        else if (c.n === 'w:object') put('[công thức cần gõ lại]', false);
        else if (c.n === 'w:drawing' || c.n === 'w:pict') {
          const id = find(c, 'a:blip')?.a['r:embed'] || find(c, 'v:imagedata')?.a['r:id'], t = rels[id], f = t && z.get(t.startsWith('/') ? t.slice(1) : 'word/' + t.replace(/^\.\//, ''));
          if (f) { images.push({ name: t.split('/').pop(), data: f() }); put(`\uE000${images.length - 1}\uE001`, false); } else put('[hình cần chèn lại]', false);
        } else if (!['w:pPr', 'w:rPr', 'w:del', 'mc:Fallback', 'w:instrText'].includes(c.n)) walk(c, k);
      }
    };
    walk(p, false); return out;
  };
  const block = e => {
    for (const c of e.c) {
      if (c.n === 'w:p') lines.push(...par(c));
      else if (c.n === 'w:tbl') for (const row of kids(c, 'w:tr')) {
        const cells = kids(row, 'w:tc').map(tc => { const s = lines.length; block(tc); return lines.splice(s); });
        const n = Math.max(0, ...cells.map(x => x.length));
        for (let i = 0; i < n; i++) { const l = { t: '', m: '' }; cells.forEach((x, j) => { if (j) { l.t += '\t'; l.m += '0'; } if (x[i]) { l.t += x[i].t; l.m += x[i].m; } }); lines.push(l); }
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
  const qs = [], table = {}; let q = null, branch = 'common', mode = 'text', inKey = false, essay = false, guide = false, essayTotal = null;
  const cut = (l, re) => { const hits = [...l.t.matchAll(re)].map(x => ({ i: x.index + x[1].length, k: x[2], b: x.index + x[0].length })); return hits.map((h, i) => { const e = hits[i + 1]?.i ?? l.t.length; return { k: h.k, start: h.i, t: l.t.slice(h.b, e).trim(), mk: l.m.slice(h.i, e).includes('1') }; }); };
  for (const l of lines) {
    const t = l.t.trim(); let m;
    // Dòng như "B. Tự luận" có thể là phương án B của câu đang đọc, không phải tiêu đề phần.
    const isOpt = q && !q.essay && /^[A-D][.)]/.test(t) && t[0] === String.fromCharCode(65 + q.opts.length);
    if (t.length < 160 && !isOpt && H_ESSAY.test(t)) { essay = true; guide = guide || inKey; inKey = false; q = null; branch = 'common'; const tm = /\(([\d.,]+)\s*(?:điểm|đ)\)/i.exec(t); if (tm) essayTotal = Number(tm[1].replace(',', '.')); continue; }
    if (essay && t.length < 160 && H_OBJ.test(t)) { essay = false; q = null; inKey = guide; continue; }
    if (H_GUIDE.test(t) && (essay || /tự\s*luận/i.test(t))) { essay = true; guide = true; mode = 'exp'; continue; }
    if (essay && guide && KEYROW.test(t)) { for (const x of t.matchAll(/(\d+)\s*[.:\-)]?\s*((?:[ĐDS][\s,]*){4}|[A-H])/gi)) table[+x[1]] = x[2].trim(); continue; }
    if (essay && guide && (m = /^(?:(?:câu|bài)\s*)?(\d+)\s*(?:\([^)]*\)\s*)?(?:[.:)]\s*|\t\s*|$)/i.exec(t))) {
      const old = qs.find(x => x.essay && x.no === +m[1]), row = /^\d/.test(t);
      if (old && (!row || t.includes('\t') || old !== q)) { q = old; mode = 'exp'; q.explain += (q.explain ? '\n' : '') + t.slice(m[0].length).replace(/\t+/g, ' · '); continue; }
    }
    if ((m = /^(câu|bài)\s*(\d+)\s*(\(\s*([\d.,]+)\s*(?:điểm|đ)\s*\))?\s*([.:)])?\s*/i.exec(t)) && (m[3] || m[5]) && (essay || /^c/i.test(m[1]))) {
      const pts = m[4] ? Number(m[4].replace(',', '.')) : null; m[1] = m[2];
      if (essay) { inKey = false; guide = false; q = { no: +m[1], branch: 'common', essay: true, pts, text: t.slice(m[0].length).trim(), opts: [], items: [], ans: null, explain: '', warn: [] }; qs.push(q); mode = 'text'; continue; }
      inKey = false; const rest = t.slice(m[0].length); q = { no: +m[1], branch, text: '', opts: [], items: [], ans: null, explain: '', warn: [], pts }; qs.push(q); mode = 'text';
      const off = l.t.indexOf(t) + m[0].length; const r = { t: l.t.slice(off), m: l.m.slice(off) };
      const o = cut(r, /(\t|\s{2,})([A-H])[.)]\s*/g);
      if (o.length >= 2 && o[0].k === 'A') { q.text = r.t.slice(0, o[0].start).trim(); q.opts = o; mode = 'opt'; } else q.text = rest;
      continue;
    }
    if (/^(bảng\s+)?đáp\s*án\s*[:.]?$/i.test(t)) { inKey = true; continue; }
    if (inKey) {
      for (const x of t.matchAll(/(?:câu\s*)?(\d+)\s*[.:\-)]?\s*((?:[ĐDS][\s,]*){4}(?![A-ZĐ])|[A-H](?![A-Za-zÀ-ỹ]))/gi)) table[+x[1]] = x[2].trim(); continue;
    }
    if (/^phần\s+chung/i.test(t)) { branch = 'common'; q = null; continue; }
    if ((m = /^(?:phần\s+(?:riêng\s*)?[:.\-–]?\s*)?(ICT|CS)\b/i.exec(t)) && t.length < 90 && !(q && mode === 'exp')) { branch = m[1].toUpperCase(); q = null; continue; }
    if (/^phần\s+([IVX]+|\d+)\b/i.test(t)) { q = null; continue; }
    if (!q) continue;
    if (q.essay) {
      if ((m = /^(?:lời\s*giải|giải\s*thích|đáp\s*án|gợi\s*ý(?:\s*(?:trả\s*lời|chấm))?|hướng\s*dẫn(?:\s*(?:chấm|giải|trả\s*lời))?|biểu\s*điểm|thang\s*điểm)\s*[:.]\s*(.*)$/i.exec(t))) { q.explain += (q.explain ? '\n' : '') + m[1]; mode = 'exp'; }
      else if (mode === 'exp') q.explain += '\n' + l.t.trimEnd().replace(/\t+/g, ' · ');
      else q.text += '\n' + l.t.trimEnd();
      continue;
    }
    if ((m = /^đáp\s*án(?:\s*đúng)?\s*[:.]\s*(.+)$/i.exec(t))) { q.ans = m[1].trim(); mode = 'ans'; continue; }
    if ((m = /^(?:lời\s*giải|giải\s*thích|hướng\s*dẫn\s*giải)\s*[:.]?\s*(.*)$/i.exec(t))) { q.explain = m[1]; mode = 'exp'; continue; }
    if (mode === 'exp') { q.explain += '\n' + l.t.trimEnd(); continue; }
    const o = cut(l, /(^\s*|\t\s*|\s{2,})([A-H])[.)]\s*/g), next = String.fromCharCode(65 + q.opts.length);
    if (!q.items.length && o.length && o[0].k === next && !l.t.slice(0, o[0].start).trim()) { q.opts.push(...o); mode = 'opt'; continue; }
    const it = cut(l, /(^\s*|\t\s*|\s{2,})([a-d])[)]\s*/g);
    if (!q.opts.length && it.length && it[0].k === 'abcd'[q.items.length]) { q.items.push(...it); mode = 'item'; continue; }
    if (!t) { if (mode === 'text' && q.text) q.text += '\n'; continue; }
    if (mode === 'opt') q.opts[q.opts.length - 1].t += '\n' + l.t.trimEnd(); else if (mode === 'item') q.items[q.items.length - 1].t += '\n' + l.t.trimEnd(); else if (mode === 'text') q.text += (q.text ? '\n' : '') + l.t.trimEnd();
  }
  const last = {}; qs.filter(x => !x.essay).forEach(x => last[x.no] = (last[x.no] || 0) + 1);
  const out = qs.map(x => {
    const r = { type: 'mc', branch: x.branch, text: x.text.trim(), explain: x.explain.trim(), options: [], warn: x.warn }, k = last[x.no] === 1 ? table[x.no] : null;
    if (x.essay) { r.type = 'essay'; r.branch = 'common'; r.guide = r.explain; r.explain = ''; if (x.pts != null) r.pts = x.pts; if (/cần gõ lại|cần chèn lại/.test(r.text + r.guide)) r.warn.push('Có công thức hoặc hình cần làm lại'); return r; }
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
    if (/cần gõ lại|cần chèn lại/.test(r.text + r.options.join() + r.explain)) r.warn.push('Có công thức hoặc hình cần làm lại');
    return r;
  });
  if (essayTotal != null) out.essayTotal = essayTotal;
  return out;
}
