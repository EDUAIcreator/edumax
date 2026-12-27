// Áp dụng worklist i18n đã duyệt vào mã nguồn + fragment từ điển.
// Dùng: node scripts/i18n-apply.mjs <worklist.json> --frag public/i18n/frag.student.js [--dry]
// Worklist đã duyệt: mỗi occurrence có thêm:
//   key: khóa cuối (mặc định suggestedKey)
//   en: bản dịch Anh (bắt buộc nếu không skip)
//   skip: true + reason: lý do không dịch (tên riêng/nội dung đề/giá trị dữ liệu...)
//   merge: [idx,...] (chỉ ở occurrence đầu nhóm) + vars: {ten: 'bieu_thuc'} —
//     gộp các đoạn text kề ${} thành một câu có biến.
// Quy tắc an toàn: mọi thay thế đều kiểm tra đúng vị trí/văn bản trong file;
// câu kề ${} mà không gộp → LỖI, bắt buộc quyết định. Không đoán.
// Fragment được ghi lại dạng `export default { vi: {...}, en: {...} };` (khóa sắp xếp).
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function fail(msg) { console.error('LỖI: ' + msg); process.exitCode = 1; }

// Kiểm tra khoảng gap giữa hai đoạn text gộp chỉ gồm ${...} + khoảng trắng.
// Trả về danh sách biểu thức trong gap, hoặc null nếu không khớp.
function gapExprs(gap) {
  const exprs = [];
  let i = 0;
  while (i < gap.length) {
    while (i < gap.length && /\s/.test(gap[i])) i++;
    if (i >= gap.length) break;
    if (gap[i] !== '$' || gap[i + 1] !== '{') return null;
    let depth = 0, j = i + 1, q = null;
    while (j < gap.length) {
      const c = gap[j];
      if (q) { if (c === '\\') j++; else if (c === q) q = null; }
      else if (c === "'" || c === '"' || c === '`') q = c;
      else if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) break; }
      j++;
    }
    if (j >= gap.length || depth !== 0) return null;
    exprs.push(gap.slice(i + 2, j).trim());
    i = j + 1;
  }
  return exprs;
}

function tCall(key, vars, fn = 't') {
  if (!vars || !Object.keys(vars).length) return `${fn}('${key}')`;
  const inner = Object.entries(vars).map(([k, v]) => `${k}: ${v}`).join(', ');
  return `${fn}('${key}', { ${inner} })`;
}
// Hàm dịch theo ngữ cảnh: template html`` → t() (Raw, không escape lại);
// template thường → tHtml() (chuỗi thường, biến đã escape); chuỗi '...' →
// tStr() (chuỗi thường, biến thô — an toàn cả trong toast lẫn html`` vì
// val() sẽ escape một lần khi chèn vào html``).
function fnFor(o) {
  if (o.kind === 'string') return 'tStr';
  return o.tag === 'html' ? 't' : 'tHtml';
}

export async function applyWorklist(wlPath, fragPath, dry = false) {
  const wl = JSON.parse(readFileSync(wlPath, 'utf8'));
  const file = wl.file;
  let src = readFileSync(file, 'utf8');
  const occs = wl.occurrences;
  const consumed = new Set();
  const jobs = []; // {start, end, repl, key, en, vi}
  const skipped = [], todos = [];

  const keyOf = o => o.key || o.suggestedKey;
  for (let idx = 0; idx < occs.length; idx++) {
    if (consumed.has(idx)) continue;
    const o = occs[idx];
    if (o.skip) { skipped.push({ idx, line: o.line, text: o.text, reason: o.reason || '' }); continue; }
    const key = keyOf(o);
    if (!o.en) { todos.push({ idx, line: o.line, text: o.text, why: 'chưa có bản dịch Anh (en)' }); continue; }
    if (o.merge && o.merge.length) {
      const members = [idx, ...o.merge].filter(i => i !== idx).map(i => occs[i]);
      const all = [o, ...members].sort((a, b) => a.abs - b.abs);
      let ok = true, vars = o.vars || {};
      let spanStart = all[0].abs; const spanEnd = all[all.length - 1].abs + all[all.length - 1].text.length;
      for (const m of all) {
        if (src.slice(m.abs, m.abs + m.text.length) !== m.text) { todos.push({ idx, line: m.line, text: m.text, why: 'không tìm thấy đúng văn bản tại vị trí đã ghi — file đã đổi, làm tay' }); ok = false; }
        consumed.add(occs.indexOf(m));
      }
      if (!ok) continue;
      const gapTexts = [];
      // Biến đứng TRƯỚC đoạn đầu (vd ${x.title} "…"): nới spanStart lùi qua
      // từng ${...} + khoảng trắng ngay trước đoạn đầu, đưa vào gapTexts.
      {
        let p = spanStart;
        const leading = [];
        for (;;) {
          let q = p;
          while (q > 0 && /\s/.test(src[q - 1])) q--;
          // Ngay trước đoạn đầu phải là dấu } đóng một ${...}.
          if (q < 1 || src[q - 1] !== '}') break;
          // Quét lùi tìm dấu ${ mở tương ứng (đếm ngoặc, bỏ qua chuỗi).
          let depth = 0, qq = null, found = -1;
          for (let j = q - 1; j >= 0; j--) {
            const c = src[j];
            if (qq) { if (c === '\\') j--; else if (c === qq) qq = null; }
            else if (c === "'" || c === '"' || c === '`') qq = c;
            else if (c === '}') depth++;
            else if (c === '{') { depth--; if (depth === 0) { if (src[j - 1] === '$') found = j - 1; break; } }
          }
          if (found < 0) break;
          leading.unshift(src.slice(found + 2, q - 1).trim());
          p = found; spanStart = found;
        }
        gapTexts.push(...leading);
      }
      for (let k = 0; k < all.length - 1; k++) {
        const gap = src.slice(all[k].abs + all[k].text.length, all[k + 1].abs);
        const ex = gapExprs(gap);
        if (!ex) { todos.push({ idx, line: o.line, text: o.text, why: `khoảng giữa hai đoạn gộp không phải chỉ ${'${...}'}: ${JSON.stringify(gap.slice(0, 60))}` }); ok = false; break; }
        gapTexts.push(...ex);
      }
      if (!ok) continue;
      const varNames = Object.keys(vars);
      if (varNames.length !== gapTexts.length) {
        todos.push({ idx, line: o.line, text: o.text, why: `gộp có ${gapTexts.length} biểu thức (${gapTexts.join(' | ')}) nhưng vars khai ${varNames.length} — khai vars: {ten: 'biểu thức'}` });
        continue;
      }
      for (const [name, expr] of Object.entries(vars)) {
        if (!gapTexts.includes(expr)) { todos.push({ idx, line: o.line, text: o.text, why: `vars.${name}='${expr}' không có trong khoảng gộp (${gapTexts.join(' | ')})` }); ok = false; }
      }
      if (!ok) continue;
      // Câu tiếng Việt đầy đủ: lấy NGUYÊN VĂN đoạn span, chỉ thay từng
      // ${biểu_thức} bằng {tên_biến} — giữ đúng khoảng trắng và chữ literal
      // giữa các biến (vd "% ngang ·" giữa hai tọa độ không được mất).
      const exprToName = Object.fromEntries(Object.entries(vars).map(([name, expr]) => [expr, name]));
      let viFull = '';
      {
        const span = src.slice(spanStart, spanEnd);
        let i = 0;
        while (i < span.length) {
          if (span[i] === '$' && span[i + 1] === '{') {
            let depth = 0, j = i + 1, q = null;
            while (j < span.length) {
              const c = span[j];
              if (q) { if (c === '\\') j++; else if (c === q) q = null; }
              else if (c === "'" || c === '"' || c === '`') q = c;
              else if (c === '{') depth++;
              else if (c === '}') { depth--; if (depth === 0) break; }
              j++;
            }
            if (j >= span.length || depth !== 0) { todos.push({ idx, line: o.line, text: o.text, why: 'không đóng được ${...} trong đoạn gộp — làm tay' }); ok = false; break; }
            const expr = span.slice(i + 2, j).trim();
            const nm = exprToName[expr];
            if (nm === undefined) { todos.push({ idx, line: o.line, text: o.text, why: `biểu thức '${expr}' trong đoạn gộp không có trong vars — khai vars: {ten: 'biểu thức'}` }); ok = false; break; }
            viFull += `{${nm}}`;
            i = j + 1;
          } else { viFull += span[i]; i++; }
        }
      }
      if (!ok) continue;
      jobs.push({ start: spanStart, end: spanEnd, repl: `\${${tCall(key, vars, fnFor(o))}}`, key, en: o.en, vi: viFull });
      continue;
    }
    if (o.prevAdj || o.nextAdj) { todos.push({ idx, line: o.line, text: o.text, why: 'câu kề ${...} — phải gộp (merge) với đoạn bên cạnh hoặc skip có lý do' }); continue; }
    if (src.slice(o.abs, o.abs + o.text.length) !== o.text) { todos.push({ idx, line: o.line, text: o.text, why: 'không tìm thấy đúng văn bản tại vị trí đã ghi — file đã đổi, làm tay' }); continue; }
    consumed.add(idx);
    if (o.vars && Object.keys(o.vars).length) { todos.push({ idx, line: o.line, text: o.text, why: 'occurrence đơn có vars — phải gộp (merge) mới dùng được biến' }); continue; }
    // Dạng thay thế:
    if (o.kind === 'string') {
      // Tìm quote đóng của literal (từ abs, bỏ qua escape).
      const q = src[o.abs - 1];
      let j = o.abs;
      while (j < src.length && src[j] !== q) { if (src[j] === '\\') j++; j++; }
      if (j >= src.length) { todos.push({ idx, line: o.line, text: o.text, why: 'không tìm thấy quote đóng' }); continue; }
      if (src[j + 1] === ':') { todos.push({ idx, line: o.line, text: o.text, why: 'chuỗi là khóa object — làm tay (không thay bằng lời gọi hàm được)' }); continue; }
      const content = src.slice(o.abs, j);
      if (content.trim() !== o.text) { todos.push({ idx, line: o.line, text: o.text, why: `nội dung literal khác câu đã trích: ${JSON.stringify(content.slice(0, 60))}` }); continue; }
      jobs.push({ start: o.abs - 1, end: j + 1, repl: tCall(key, null, 'tStr'), key, en: o.en, vi: o.text });
    } else if (o.kind === 'template') {
      // Toàn bộ literal là một quasi và câu là toàn bộ nội dung?
      // Kiểm tra ký tự trước/sau: nếu trước là backtick mở và sau là backtick đóng (hoặc ${) thì là toàn bộ.
      const before = src[o.abs - 1], after = src[o.abs + o.text.length];
      // Tìm ranh giới literal: quét ngược tới backtick mở không escape, quét xuôi tới backtick đóng.
      let open = o.abs - 1;
      while (open >= 0 && src[open] !== '`') open--;
      let close = o.abs + o.text.length;
      while (close < src.length && src[close] !== '`') close++;
      const litContent = open >= 0 && close < src.length ? src.slice(open + 1, close) : '';
      const isWhole = litContent.trim() === o.text && !litContent.includes('${');
      if (isWhole) {
        // Template có tag (html`...`) thì thay cả tag, không thì còn `html` trơ trọi.
        const start = o.tag ? open - o.tag.length : open;
        jobs.push({ start, end: close + 1, repl: tCall(key, null, fnFor(o)), key, en: o.en, vi: o.text });
      } else {
        jobs.push({ start: o.abs, end: o.abs + o.text.length, repl: `\${${tCall(key, null, fnFor(o))}}`, key, en: o.en, vi: o.text });
      }
    }
  }

  // Áp dụng từ cuối file về đầu để giữ nguyên vị trí.
  jobs.sort((a, b) => b.start - a.start);
  for (const j of jobs) src = src.slice(0, j.start) + j.repl + src.slice(j.end);
  if (!dry) writeFileSync(file, src);

  // Fragment: gộp khóa mới. Khóa đã có trong từ điển gốc (vi.js/en.js) thì
  // không ghi lại vào fragment (dùng chung khóa gốc).
  let frag = { vi: {}, en: {} };
  try {
    const mod = await import(pathToFileURL(fragPath).href + `?v=${Date.now()}`);
    frag = mod.default || frag;
  } catch { /* fragment mới */ }
  let baseVi = {}, baseEn = {};
  const root = new URL('..', import.meta.url);
  try {
    baseVi = (await import(new URL('public/i18n/vi.js', root).href + `?v=${Date.now()}`)).default || {};
  } catch { /* không có từ điển gốc */ }
  try {
    baseEn = (await import(new URL('public/i18n/en.js', root).href + `?v=${Date.now()}`)).default || {};
  } catch { /* không có từ điển gốc */ }
  const dup = [];
  for (const j of jobs) {
    if (baseVi[j.key] !== undefined || baseEn[j.key] !== undefined) {
      if (baseVi[j.key] !== undefined && baseVi[j.key] !== j.vi) fail(`khóa ${j.key} đã có trong vi.js với nghĩa khác: ${JSON.stringify(baseVi[j.key])} ≠ ${JSON.stringify(j.vi)}`);
      if (baseEn[j.key] !== undefined && baseEn[j.key] !== j.en) fail(`khóa ${j.key} đã có trong en.js với nghĩa khác: ${JSON.stringify(baseEn[j.key])} ≠ ${JSON.stringify(j.en)}`);
      continue; // dùng chung khóa gốc, không ghi fragment
    }
    if (frag.vi[j.key] && frag.vi[j.key] !== j.vi) dup.push(j.key);
    frag.vi[j.key] = j.vi;
    frag.en[j.key] = j.en;
  }
  if (dup.length) fail(`khóa trùng nghĩa khác trong fragment: ${dup.join(', ')}`);
  const sorted = obj => Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)));
  frag = { vi: sorted(frag.vi), en: sorted(frag.en) };
  if (!dry) writeFileSync(fragPath, `/* Fragment từ điển — cập nhật bởi scripts/i18n-apply.mjs. Mỗi khóa có đủ cả hai ngôn ngữ. */\nexport default ${JSON.stringify(frag, null, 2)};\n`);

  console.log(`${file}: áp dụng ${jobs.length}, bỏ qua ${skipped.length}, còn làm tay ${todos.length}.`);
  for (const t of todos) console.log(`  TODO L${t.line}: ${JSON.stringify(t.text.slice(0, 70))} — ${t.why}`);
  for (const s of skipped) console.log(`  SKIP L${s.line}: ${JSON.stringify(s.text.slice(0, 70))} — ${s.reason}`);
  return { applied: jobs.length, skipped: skipped.length, todos };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const wlPath = args.find(a => !a.startsWith('--') && a !== '--dry');
  const fragIdx = args.indexOf('--frag');
  const fragPath = fragIdx >= 0 ? args[fragIdx + 1] : null;
  if (!wlPath || !fragPath) { console.error('Dùng: node scripts/i18n-apply.mjs <worklist.json> --frag <frag.js> [--dry]'); process.exit(1); }
  await applyWorklist(wlPath, fragPath, dry);
}
