// Trích xuất chuỗi tiếng Việt trong mã giao diện để dịch song ngữ.
// Dùng: node scripts/i18n-extract.mjs <file.js...> [--out dir]
// Đọc bảng duyệt dịch (Excel đã giải nén ra /tmp/xlx/draft.json nếu có)
// để gợi ý khóa + bản dịch Anh nháp cho chuỗi khớp đúng.
// Xuất worklist JSON: mỗi lần xuất hiện gồm file/dòng/kind/raw/text/vars/
// suggestedKey/draftEn. Không sửa file nguồn.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const VI = /[àáâãèéêìíòóôõùúăđĩũơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚĂĐĨŨƠƯẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼẾỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲỴỶỸ]/;
export const VI_RE = VI;

export function fold(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}
export function slug(s, maxWords = 6) {
  return fold(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').split('_').filter(Boolean).slice(0, maxWords).join('_').slice(0, 48) || 'text';
}

// Bản dịch nháp từ Excel: map câu tiếng Việt -> {key, en, status}
export function loadDraft(path = '/tmp/xlx/draft.json') {
  const map = new Map();
  if (!existsSync(path)) return map;
  try {
    const rows = JSON.parse(readFileSync(path, 'utf8'));
    for (const [key, vi, en, status] of rows.slice(1)) {
      if (!vi || !map.has(vi)) map.set(vi, { key, en: en || '', status: status || '' });
    }
  } catch { /* không có file nháp thì thôi */ }
  return map;
}

/* Quét literal chuỗi/template trong mã nguồn. Trả về danh sách các literal
 * chứa chữ Việt: {start, end, line, col, quote, raw, quasis:[{text, exprs}]}.
 * Bỏ qua comment. Regex literal được nhận diện thô (/, sau toán tử thì là
 * regex) để không nhầm phép chia. */
export function scanLiterals(src) {
  const out = [];
  let i = 0, line = 1, lineStart = 0;
  const adv = (n = 1) => { for (let k = 0; k < n; k++) { if (src[i] === '\n') { line++; lineStart = i + 1; } i++; } };
  const isRegexStart = () => {
    let j = i - 1; while (j >= 0 && /[ \t]/.test(src[j])) j--;
    if (j < 0) return true;
    const c = src[j];
    if (/[0-9a-zA-Z_$)\]]/.test(c)) return false;
    if (c === '/') return false;
    return true;
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') adv(); continue; }
    if (c === '/' && src[i + 1] === '*') { adv(2); while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) adv(); adv(2); continue; }
    if (c === '/' && isRegexStart()) { // regex literal: bỏ qua
      adv(); let cls = false;
      while (i < src.length) { if (src[i] === '\\') { adv(2); continue; } if (src[i] === '[') cls = true; if (src[i] === ']') cls = false; if (src[i] === '/' && !cls) break; if (src[i] === '\n') break; adv(); }
      adv(); while (i < src.length && /[a-z]/i.test(src[i])) adv(); continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const q = c, start = i, sl = line, sc = i - lineStart;
      // Tag của template literal: identifier đứng ngay trước backtick mở
      // (vd html`...` → 'html'; `...` thường → null).
      let tag = null;
      if (q === '`') { const before = src.slice(Math.max(0, start - 20), start); const m = before.match(/([A-Za-z_$][\w$]*)$/); if (m) tag = m[1]; }
      let raw = '', quasis = [], cur = '', exprs = [];
      adv(); // qua quote mở
      if (q === '`') {
        let depth = 0, expr = '', quasiStart = i; // vị trí bắt đầu text của quasi hiện tại (trong src)
        while (i < src.length) {
          if (depth === 0 && src[i] === '\\') { cur += src[i] + (src[i + 1] || ''); adv(2); continue; }
          if (depth === 0 && src[i] === '`') { quasis.push({ text: cur, exprs, start: quasiStart - start }); cur = ''; adv(); break; }
          if (depth === 0 && src[i] === '$' && src[i + 1] === '{') { quasis.push({ text: cur, exprs, start: quasiStart - start }); cur = ''; depth = 1; expr = ''; adv(2); continue; }
          if (depth > 0) {
            if (src[i] === '{') depth++;
            if (src[i] === '}') { depth--; if (depth === 0) { exprs = [expr.trim()]; quasis[quasis.length - 1].exprs = [expr.trim()]; expr = ''; adv(); quasiStart = i; continue; } }
            if (src[i] === "'" || src[i] === '"' || src[i] === '`') { // chuỗi lồng trong ${}: quét thô tới quote đóng
              const q2 = src[i]; expr += src[i]; adv();
              while (i < src.length && src[i] !== q2) { if (src[i] === '\\') { expr += src[i] + (src[i + 1] || ''); adv(2); continue; } expr += src[i]; adv(); }
              if (i < src.length) { expr += src[i]; adv(); }
              continue;
            }
            expr += src[i]; adv(); continue;
          }
          cur += src[i]; adv();
        }
        raw = src.slice(start, i);
        if (quasis.some(qq => VI.test(qq.text))) out.push({ start, end: i, line: sl, col: sc, quote: q, tag, raw, quasis });
      } else {
        let closed = false;
        while (i < src.length) {
          if (src[i] === '\\') { raw += src[i] + (src[i + 1] || ''); adv(2); continue; }
          if (src[i] === q) { closed = true; adv(); break; }
          if (src[i] === '\n') break; // chuỗi thường không qua dòng
          raw += src[i]; adv();
        }
        if (closed && VI.test(raw)) out.push({ start, end: i, line: sl, col: sc, quote: q, raw, quasis: [{ text: raw, exprs: [], start: 1 }] });
      }
      continue;
    }
    adv();
  }
  return out;
}

// Từ một literal, tách các "câu" cần dịch: toàn bộ literal nếu là chuỗi
// thường; với template thì từng đoạn text giữa các ${} / thẻ HTML.
// Trả về [{text, off, prevExpr, nextExpr}] — off là vị trí bắt đầu của text
// trong literal (tính từ quote mở); prevExpr/nextExpr cho biết text có kề
// ${} không (câu có thể cần gộp với biến thành một khóa).
export function sentencesOf(lit) {
  const out = [];
  const quasiList = lit.quasis;
  quasiList.forEach((q, qi) => {
    // Tách text thành các đoạn theo ranh giới thẻ HTML và ${} (đã tách sẵn).
    const parts = q.text.split(/(<[^>]*>)/g);
    let pos = q.start || 0, buf = '', bufStart = pos;
    const flush = () => {
      const t = buf.trim();
      if (VI.test(t)) {
        const lead = buf.slice(0, buf.indexOf(t)); // khoảng trắng trước câu trong buf
        const trail = buf.slice(buf.indexOf(t) + t.length); // phần sau câu trong buf
        const sStart = bufStart + buf.indexOf(t);
        // prevAdj: câu là nội dung không-trắng đầu tiên của quasi (sau một ${});
        // nextAdj: câu là nội dung không-trắng cuối cùng của quasi (trước một ${}).
        const prevAdj = qi > 0 && (bufStart - (q.start || 0)) === 0 && /^\s*$/.test(lead);
        const nextAdj = qi < quasiList.length - 1 && pos === (q.start || 0) + q.text.length && /^\s*$/.test(trail);
        const exprBefore = prevAdj && qi > 0 ? (quasiList[qi - 1].exprs[0] || null) : null;
        const exprAfter = nextAdj ? (q.exprs[0] || null) : null;
        out.push({ text: t, off: sStart, prevAdj, nextAdj, exprBefore, exprAfter });
      }
      buf = '';
    };
    for (const p of parts) {
      if (p.startsWith('<')) { flush(); pos += p.length; bufStart = pos; continue; }
      // Thuộc tính: title="...", placeholder="...", aria-label="...", alt="..."
      const attr = p.match(/^(.*?)(title|placeholder|aria-label|alt)="([^"]*)"(.*)$/s);
      if (attr) {
        const aBase = pos;
        if (VI.test(attr[1].trim())) out.push({ text: attr[1].trim(), off: aBase + attr[1].indexOf(attr[1].trim()), prevAdj: false, nextAdj: false });
        if (VI.test(attr[3].trim())) out.push({ text: attr[3].trim(), off: aBase + attr[1].length + attr[2].length + 2 + attr[3].indexOf(attr[3].trim()), prevAdj: false, nextAdj: false });
        if (VI.test(attr[4].trim())) out.push({ text: attr[4].trim(), off: aBase + p.length - attr[4].length + attr[4].indexOf(attr[4].trim()), prevAdj: false, nextAdj: false });
        pos += p.length; bufStart = pos; continue;
      }
      if (!buf) bufStart = pos;
      buf += p; pos += p.length;
    }
    flush();
  });
  // Dedupe theo text trong cùng literal, giữ lần đầu.
  const seen = new Set();
  return out.filter(s => { if (seen.has(s.text)) return false; seen.add(s.text); return true; });
}

const NS = { exam: 'exam', lamde: 'lamde', 'streak-ui': 'streak', daily: 'daily', golden: 'golden', rubrics: 'rubrics', material: 'material', avatar: 'avatar', music: 'music', mobile: 'mobile', collab: 'collab', qr: 'qr', slips: 'slips', xlsx: 'xlsx', core: 'core', app: 'app', bell: 'bell', student: 'student', teacher: 'teacher' };

export function worklist(files, draft) {
  const used = new Map(); // key -> count (dedupe)
  const result = [];
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    const base = basename(f).replace(/\.m?js$/, '');
    const ns = NS[base] || slug(base, 2);
    const lits = scanLiterals(src);
    const occs = [];
    for (const lit of lits) {
      for (const s of sentencesOf(lit)) {
        const text = s.text;
        const d = draft?.get(text);
        let key = d?.key || `${ns}.${slug(text)}`;
        if (!d) {
          const n = (used.get(key) || 0) + 1; used.set(key, n);
          if (n > 1) key = `${key}_${n}`;
        }
        occs.push({ file: f, line: lit.line, col: lit.col, abs: lit.start + s.off, kind: lit.quote === '`' ? 'template' : 'string', tag: lit.tag || null, text, prevAdj: s.prevAdj, nextAdj: s.nextAdj, vars: [s.exprBefore, s.exprAfter].filter(Boolean), suggestedKey: key, draftEn: d?.en || '', draftStatus: d?.status || '', fromDraft: !!d });
      }
    }
    result.push({ file: f, count: occs.length, occurrences: occs });
  }
  return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outDir = outIdx >= 0 ? args[outIdx + 1] : '/tmp/i18n-work';
  const files = args.filter((a, i) => !a.startsWith('--') && !(outIdx >= 0 && i === outIdx + 1));
  mkdirSync(outDir, { recursive: true });
  const draft = loadDraft();
  const wl = worklist(files, draft);
  for (const w of wl) {
    const name = join(outDir, basename(w.file).replace(/\.m?js$/, '') + '.worklist.json');
    writeFileSync(name, JSON.stringify(w, null, 1));
    console.log(`${w.file}: ${w.count} chuỗi (dòng ${w.occurrences.length ? w.occurrences[0].line : '-'}) -> ${name}`);
  }
  const total = wl.reduce((a, w) => a + w.count, 0);
  const fromDraft = wl.flatMap(w => w.occurrences).filter(o => o.fromDraft).length;
  console.log(`TỔNG: ${total} chuỗi, ${fromDraft} khớp bản nháp Excel.`);
}
