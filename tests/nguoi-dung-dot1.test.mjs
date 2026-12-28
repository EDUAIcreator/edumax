// LỖI 1 ĐỢT 1 (28/12) — trang #/nguoi-dung "t is not a function".
// Nguyên nhân gốc: public/js/music.js, hàm musicAdminCard — tham số map của
// hàng bài nhạc tên là `t` nên che hàm dịch `t()` import từ i18n.js; lệnh gọi
// t('music.nguon_a_href') bên trong callback ném TypeError ngay khi có ≥1 bài
// nhạc, cả trang rơi vào "Không tải được nội dung" (app.js bắt lỗi render).
// Bản sửa: đổi tham số thành `tr`, giữ nguyên các lệnh gọi t('...').
// Test này là quét tĩnh (không cần máy chủ, không cần DOM):
//  1. music.js: hàng bài nhạc dùng tham số khác `t`, vẫn gọi đủ khóa dịch, vẫn
//     đọc đủ trường của bài nhạc qua tham số mới.
//  2. Toàn bộ public/js/*.js: không còn chỗ nào một biến tên `t` che hàm dịch
//     mà bên trong phạm vi của nó lại gọi t('...').
//  3. Toàn bộ server/*.mjs: không có biến cục bộ nào che tên import dùng chung
//     (html/esc/api).
// Kiểm live bằng trình duyệt (mở #/nguoi-dung bằng admin, 390/1440, VI/EN,
// sáng/tối) nằm ở browse-check.mjs trong thư mục đợt này.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const JS = join(ROOT, 'public', 'js');
const files = readdirSync(JS).filter(f => f.endsWith('.js')).sort();
const read = f => readFileSync(join(JS, f), 'utf8');

/* ---------- Quét tĩnh: tìm mọi binding tên `t` và phạm vi của nó ---------- */
/* Văn bản "sạch": chuỗi/comment thành khoảng trắng (giữ \n để giữ số dòng),
 * còn mã giữ nguyên. Xử lý cả template literal với ${...} lồng nhau. */
function clean(src) {
  const out = src.split(''); let i = 0; const n = src.length;
  const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' '; };
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { const j = src.indexOf('\n', i); blank(i, j === -1 ? n : j); i = j === -1 ? n : j; }
    else if (c === '/' && src[i + 1] === '*') { const j = src.indexOf('*/', i + 2); blank(i, j === -1 ? n : j + 2); i = j === -1 ? n : j + 2; }
    else if (c === "'" || c === '"') { let j = i + 1; while (j < n) { if (src[j] === '\\') j++; else if (src[j] === c) break; j++; } blank(i, j + 1); i = j + 1; }
    else if (c === '`') { // template literal: giữ nguyên mã trong ${...}, còn chữ thì xóa
      i++; let depth = 0;
      while (i < n) {
        if (src[i] === '\\') { blank(i, i + 2); i += 2; }
        else if (src[i] === '`' && depth === 0) { i++; break; }
        else if (src[i] === '$' && src[i + 1] === '{') { depth++; i += 2; }
        else if (src[i] === '{' && depth > 0) { depth++; i++; }
        else if (src[i] === '}' && depth > 0) { depth--; i++; }
        else if (depth === 0) { if (src[i] !== '\n') out[i] = ' '; i++; }
        else i++;
      }
    } else i++;
  }
  return out.join('');
}
const depthAt = cleaned => { const d = new Array(cleaned.length + 1); let depth = 0; for (let i = 0; i < cleaned.length; i++) { d[i] = depth; if (cleaned[i] === '{') depth++; else if (cleaned[i] === '}') depth--; } d[cleaned.length] = depth; return d; };
/* Dấu } đóng của khối bao trong cùng đang mở tại pos (pos đã nằm trong khối). */
function blockEnd(cleaned, depth, pos) {
  const d0 = depth[pos];
  if (d0 === 0) return cleaned.length;
  for (let i = pos; i < cleaned.length; i++) if (cleaned[i] === '}' && depth[i] === d0) return i;
  return cleaned.length;
}
/* Dấu { mở khối tại/after pos và dấu } đóng tương ứng. */
function bracePair(cleaned, depth, pos) {
  for (let i = pos; i < cleaned.length; i++) if (cleaned[i] === '{') return [i, blockEnd(cleaned, depth, i + 1)];
  return [cleaned.length, cleaned.length];
}
/* Phạm vi thân arrow: sau `=>` (vị trí arrowEnd = index ngay sau `=>`).
 * Thân {…} thì tới } đóng; thân biểu thức thì tới dấu , / ) / ] / ; đầu tiên
 * ở cùng độ sâu, hoặc dấu } đóng một khối mở trước arrow. */
function arrowBodyEnd(cleaned, arrowEnd) {
  let i = arrowEnd;
  while (i < cleaned.length && /\s/.test(cleaned[i])) i++;
  if (cleaned[i] === '{') return bracePair(cleaned, depthAt(cleaned), i)[1];
  let par = 0, brk = 0; const braces = [];
  for (; i < cleaned.length; i++) {
    const c = cleaned[i];
    if (c === '(') par++; else if (c === ')') { if (par === 0) return i; par--; }
    else if (c === '[') brk++; else if (c === ']') { if (brk === 0) return i; brk--; }
    else if (c === '{') braces.push(i);
    else if (c === '}') { if (!braces.length) return i; braces.pop(); }
    else if ((c === ',' || c === ';') && par === 0 && brk === 0 && !braces.length) return i;
  }
  return cleaned.length;
}
/* Lệnh gọi t(...) trong [a,b): identifier t đứng riêng (không phải x.t(...),
 * ?.t(...)), tiếp theo là '('. */
function tCallsIn(cleaned, a, b) {
  const out = [];
  const re = /(?<![\w$.?])t\s*\(/g; re.lastIndex = a;
  let m; while ((m = re.exec(cleaned)) && m.index < b) out.push(m.index);
  return out;
}
/* Tách danh sách tham số "(...)" thành vị trí từng tham số tên `t`.
 * parenText bắt đầu bằng '(' tại parenPos trong văn bản sạch. */
function tParamsIn(parenText, parenPos) {
  const out = [];
  let depth = 0, segStart = 1;
  const flush = end => {
    const seg = parenText.slice(segStart, end);
    const m = /^\s*t(\s*=|\s*$)/.exec(seg);
    if (m) out.push(parenPos + segStart + (seg.length - seg.trimStart().length));
  };
  for (let i = 1; i < parenText.length; i++) {
    const c = parenText[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { if (depth === 0) { flush(i); break; } depth--; }
    else if (c === ',' && depth === 0) { flush(i); segStart = i + 1; }
  }
  return out;
}
/* Tìm mọi binding tên `t`: tham số arrow (tìm ngược từ `=>`), tham số hàm
 * thường/phương thức, khai báo const/let/var, catch, for-of/in. */
function findBindings(cleaned) {
  const out = [];
  const push = (pos, kind, exempt = false) => out.push({ pos, kind, exempt });
  // Arrow: từ mỗi `=>`, nhìn ngược lại danh sách tham số.
  for (const m of cleaned.matchAll(/=>/g)) {
    let j = m.index - 1;
    while (j >= 0 && /\s/.test(cleaned[j])) j--;
    if (cleaned[j] === ')') {
      let d = 0, k = j;
      for (; k >= 0; k--) { if (cleaned[k] === ')') d++; else if (cleaned[k] === '(') { d--; if (!d) break; } }
      if (k >= 0) for (const p of tParamsIn(cleaned.slice(k, j + 1), k)) push(p, 'arrow-param');
    } else if (/[\w$]/.test(cleaned[j] || '')) {
      let k = j; while (k >= 0 && /[\w$]/.test(cleaned[k])) k--;
      if (cleaned.slice(k + 1, j + 1) === 't') push(k + 1, 'arrow-param');
    }
  }
  // Hàm thường + phương thức: `function f(t) {`, `name(t) {` (không phải lệnh gọi).
  for (const m of cleaned.matchAll(/(?<![\w$.])(?:function\s*(?:[\w$]+\s*)?|[\w$]+)\(([^()]*)\)\s*\{/g)) {
    if (/^(if|for|while|catch|switch|with)$/.test(m[0].split('(')[0].trim().replace(/^function\s*/, ''))) continue;
    const lp = m.index + m[0].indexOf('(');
    for (const p of tParamsIn('(' + m[1] + ')', lp)) push(p, 'fn-param');
  }
  // Khai báo const/let/var t = <rhs>; miễn trừ khi rhs rõ ràng là một hàm
  // dịch (essay.js: `const t = opts.t || (k => k)` — t Ở ĐÂY CHÍNH LÀ hàm
  // dịch, gọi t('...') sau đó là đúng, không phải lỗi che).
  for (const m of cleaned.matchAll(/\b(?:const|let|var)\s+t\s*=\s*/g)) {
    const rhsStart = m.index + m[0].length;
    const semi = cleaned.indexOf(';', rhsStart);
    const rhs = cleaned.slice(rhsStart, semi === -1 ? rhsStart + 80 : semi).trim();
    const isFn = /^(async\s*)?\(?[^()]*\)?\s*=>/.test(rhs) || /^function\b/.test(rhs) || rhs.startsWith('opts.t');
    push(m.index + m[0].indexOf('t', 5), 'decl', isFn);
  }
  for (const m of cleaned.matchAll(/catch\s*\(\s*t\s*\)/g)) push(m.index + m[0].indexOf('t'), 'catch');
  for (const m of cleaned.matchAll(/for\s*\([^;]*?\b(?:const|let|var)\s+t\s+(?:of|in)\b/g)) push(m.index + m[0].indexOf('t'), 'for-of');
  return out;
}
/* Phạm vi của một binding (trả [start, end) tính trên văn bản sạch). */
function scopeOf(cleaned, depth, b) {
  if (b.kind === 'arrow-param') {
    const arrow = cleaned.indexOf('=>', b.pos);
    if (arrow === -1) return [b.pos, b.pos];
    return [b.pos, arrowBodyEnd(cleaned, arrow + 2)];
  }
  if (b.kind === 'fn-param') {
    const [, end] = bracePair(cleaned, depth, b.pos);
    return [b.pos, end];
  }
  return [b.pos, blockEnd(cleaned, depth, b.pos)];
}
/* Quét một file: các chỗ gọi t() trong phạm vi của một binding `t` (trừ
 * binding được miễn trừ và trừ vùng của binding `t` lồng trong). */
function scanFile(name) {
  const src = read(name), cleaned = clean(src), depth = depthAt(cleaned);
  const lineOf = pos => src.slice(0, pos).split('\n').length;
  const bindings = findBindings(cleaned).filter(b => !b.exempt);
  const ranges = bindings.map(b => ({ b, range: scopeOf(cleaned, depth, b) }));
  const hits = [];
  for (const { b, range: [a, e] } of ranges) {
    const nested = ranges.filter(o => o.b !== b && o.range[0] > a && o.range[0] < e).map(o => o.range);
    for (const call of tCallsIn(cleaned, a, e)) {
      if (call <= b.pos) continue;
      if (nested.some(([na, ne]) => call >= na && call < ne)) continue;
      hits.push({ file: name, line: lineOf(call), kind: b.kind });
    }
  }
  return hits;
}

test('music.js: hàng bài nhạc không còn tham số `t` che hàm dịch', () => {
  const src = read('music.js');
  const lines = src.split('\n');
  const row = lines.find(l => l.includes('MU.tracks.map('));
  assert.ok(row, 'không tìm thấy dòng MU.tracks.map(');
  assert.match(row, /MU\.tracks\.map\(\(\s*tr\s*,/, 'tham số map phải đổi tên khỏi `t` (đang dùng `tr`)');
  assert.doesNotMatch(row, /\(\s*t\s*,/, 'vẫn còn tham số map tên `t`');
  // Các lệnh gọi dịch vẫn còn nguyên và vẫn gọi đúng hàm dịch t().
  for (const k of ['music.nguon_a_href', 'music.nghe_thu', 'music.dua_len_tren', 'music.dua_xuong_duoi', 'music.xoa']) assert.ok(row.includes(`t('${k}'`), `thiếu lệnh gọi dịch t('${k}')`);
  // Mọi trường của bài nhạc đều đọc qua tham số mới, không còn t.xxx nào.
  for (const f of ['tr.title', 'tr.artist', 'tr.license_url', 'tr.source', 'tr.grp', 'tr.season_label', 'tr.hidden', 'tr.file_id', 'tr.id']) assert.ok(row.includes(f), `thiếu trường bài nhạc ${f}`);
  assert.ok(!/\bt\./.test(row.replace(/t\('music\./g, '')), 'vẫn còn truy cập thuộc tính t.xxx trong dòng hàng bài nhạc');
});

test('toàn bộ public/js: không còn biến `t` nào che hàm dịch mà lại gọi t()', () => {
  const all = files.flatMap(scanFile);
  assert.deepEqual(all, [], `còn chỗ che t() và gọi t(): ${JSON.stringify(all)}`);
});

test('toàn bộ server: không có biến cục bộ che tên import dùng chung (html/esc/api)', () => {
  const srv = readdirSync(join(ROOT, 'server')).filter(f => f.endsWith('.mjs'));
  const bad = [];
  for (const f of srv) {
    const src = readFileSync(join(ROOT, 'server', f), 'utf8');
    const imported = new Set([...src.matchAll(/import\s*\{([^}]*)\}\s*from/g)].flatMap(m => m[1].split(',').map(s => s.trim().split(/\s+as\s+/).pop())));
    for (const name of ['html', 'esc', 'api']) {
      if (!imported.has(name)) continue;
      if (new RegExp(`\\b(?:const|let|var|function)\\s+${name}\\b`).test(src)) bad.push(`${f}: ${name}`);
    }
  }
  assert.deepEqual(bad, [], `server che tên import dùng chung: ${bad.join(', ')}`);
});
