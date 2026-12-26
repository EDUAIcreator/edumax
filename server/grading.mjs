// Chấm điểm bằng phân số BigInt; chỉ làm tròn 2 chữ số ở kết quả cuối.
export const gkey = q => q.type + (q.branch && q.branch !== 'common' ? '_' + q.branch : '');
export const branches = qs => ['ICT', 'CS'].filter(b => qs.some(q => q.branch === b));
/** Có cả ICT và CS thì học sinh chỉ làm một nhánh; chỉ có một nhánh thì mọi người đều làm. */
export const activeQs = (qs, branch) => branches(qs).length < 2 ? qs : qs.filter(q => !['ICT', 'CS'].includes(q.branch) || q.branch === branch);
const TF = [0, 10, 25, 50, 100];
const cents = v => BigInt(Math.round(Number(v || 0) * 100));
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a || 1n; };
const add = ([a, b], [c, d]) => { const n = a * d + c * b, m = b * d, g = gcd(n < 0n ? -n : n, m); return [n / g, m / g]; };
const toNum = ([n, d]) => n === 0n ? 0 : Number((2n * n + d) / (2n * d)) / 100;
export const normShort = s => String(s ?? '').normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ').replace(/−/g, '-').replace(/(\d)\s*,\s*(\d)/g, '$1.$2').replace(/^\+/, '');
const numEq = (a, b) => { const r = /^-?\d+(\.\d+)?$/; return r.test(a) && r.test(b) && Number(a) === Number(b); };
export const shortOk = (key, v) => { const x = normShort(v); return !!x && String(key).split(';').map(normShort).filter(Boolean).some(k => k === x || numEq(k, x)); };
export const answered = (q, v) => q.type === 'mc' ? Number.isInteger(v) : q.type === 'tf' ? Array.isArray(v) && v.some(x => typeof x === 'boolean') : !!String(v ?? '').trim();
/** Phần trăm điểm của một câu (0–100). */
export function percent(q, key, v) {
  if (q.type === 'mc') return Number.isInteger(v) && v === key.answer ? 100 : 0;
  if (q.type === 'tf') return TF[key.answer.filter((a, i) => Array.isArray(v) && v[i] === a).length] ?? 0;
  if (q.type === 'short') return shortOk(key.answer, v) ? 100 : 0;
  return 0;
}
export function grade(content, keys, groups, saved, branch, manual = {}) {
  const qs = activeQs(content, branch), count = {};
  for (const q of qs) count[gkey(q)] = (count[gkey(q)] || 0) + 1;
  const em = essayMaxes(qs, groups);
  let auto = [0n, 1n], sum = [0n, 1n], correct = 0, pending = false; const detail = {};
  for (const q of qs) {
    const g = gkey(q), tot = cents(groups[g]), n = BigInt(count[g]), max = toNum([tot, n]);
    if (q.type === 'essay') {
      const m = manual[q.id], mf = em.get(q.id) || [tot, n], maxE = toNum(mf);
      if (!answered(q, saved[q.id])) { detail[q.id] = { max: maxE, pts: 0, pct: 0 }; continue; }
      if (typeof m !== 'number') { pending = true; detail[q.id] = { max: maxE, pts: null, pct: null }; continue; }
      const pts = m >= maxE ? mf : [cents(m), 1n];
      sum = add(sum, pts); if (m >= maxE) correct++;
      detail[q.id] = { max: maxE, pts: Math.min(m, maxE), pct: maxE ? Math.min(100, m / maxE * 100) : 0 }; continue;
    }
    const pct = percent(q, keys[q.id], saved[q.id]), pts = [tot * BigInt(pct), n * 100n];
    auto = add(auto, pts); sum = add(sum, pts); if (pct === 100) correct++;
    detail[q.id] = { max, pts: toNum(pts), pct };
  }
  return { score: pending ? null : toNum(sum), auto: toNum(auto), correct, total: qs.length, pending, detail };
}
export function problems(q) {
  const e = [];
  if (!String(q.text || '').trim()) e.push('Thiếu nội dung câu hỏi');
  if ((q.warn || []).includes('Có công thức hoặc hình cần làm lại')) e.push('Có công thức chưa đọc được — sửa lại rồi mới giao bài');
  if (q.type === 'mc') {
    if ((q.options || []).length < 2) e.push('Cần ít nhất 2 phương án');
    if ((q.options || []).some(o => !String(o).trim())) e.push('Có phương án để trống');
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= (q.options || []).length) e.push('Chưa chọn đáp án đúng');
  } else if (q.type === 'tf') {
    if ((q.options || []).length !== 4) e.push('Câu Đúng/Sai cần đủ 4 ý');
    if ((q.options || []).some(o => !String(o).trim())) e.push('Có ý để trống');
    if (!Array.isArray(q.answer) || q.answer.length !== 4 || q.answer.some(x => typeof x !== 'boolean')) e.push('Chưa chọn Đúng/Sai cho mọi ý');
  } else if (q.type === 'short' && !String(q.answer || '').split(';').some(s => s.trim())) e.push('Thiếu đáp án');
  return e;
}
export function totalPoints(qs, groups) {
  const s = b => [...new Set(qs.filter(q => (['ICT', 'CS'].includes(q.branch) ? q.branch : '') === b).map(gkey))].reduce((a, k) => a + Math.round(Number(groups[k] || 0) * 100), 0);
  const i = s('ICT'), c = s('CS');
  return { total: (s('') + (i && c ? Math.max(i, c) : i + c)) / 100, equal: branches(qs).length < 2 || i === c };
}
export function examProblems(qs, groups) {
  const out = [];
  if (!qs.length) out.push('Đề chưa có câu hỏi');
  qs.forEach((q, i) => { const p = problems(q); if (p.length) out.push(`Câu ${i + 1}: ${p.join(', ')}`); });
  const t = totalPoints(qs, groups);
  if (!t.equal) out.push('Tổng điểm nhánh ICT và CS phải bằng nhau');
  if (Math.abs(t.total - 10) > 1e-9) out.push(`Tổng điểm bài là ${String(t.total).replace('.', ',')}, cần đúng 10`);
  out.push(...essayPointProblems(qs, groups));
  return out;
}
/** Tách phần học sinh được thấy khỏi đáp án. */
export function split(qs) {
  const content = [], keys = {};
  for (const q of qs) {
    content.push({ id: q.id, type: q.type, text: q.text, options: q.options || [], branch: q.branch || 'common', image: q.image || null, ...(q.type === 'essay' ? { pts: q.pts ?? null } : {}) });
    keys[q.id] = { answer: q.answer ?? null, explain: q.explain || '', guide: q.guide || '' };
  }
  return { content, keys };
}
/** Điểm tối đa từng câu tự luận, dạng phân số [tử (xu), mẫu]: câu ghi điểm thì
 * giữ nguyên điểm đó; câu không ghi điểm chia đều phần còn lại của nhóm. */
export function essayMaxes(qs, groups) {
  const m = new Map(), byKey = {};
  for (const q of qs) if (q.type === 'essay') (byKey[gkey(q)] ||= []).push(q);
  for (const [g, list] of Object.entries(byKey)) {
    const tot = cents(groups[g] || 0), assigned = list.filter(q => q.pts != null), sumA = assigned.reduce((a, q) => a + cents(q.pts), 0n), rest = list.filter(q => q.pts == null), rem = tot - sumA > 0n ? tot - sumA : 0n;
    for (const q of assigned) m.set(q.id, [cents(q.pts), 1n]);
    for (const q of rest) m.set(q.id, [rem, BigInt(rest.length)]);
  }
  return m;
}
const fmtPt = v => String(Math.round(v * 100) / 100).replace('.', ',');
/** Báo lệch khi tổng điểm riêng của câu tự luận khác điểm nhóm (câu chưa ghi điểm
 * thì chia đều phần còn lại nên luôn khớp; tổng đã ghi vượt nhóm cũng bị báo). */
export function essayPointProblems(qs, groups) {
  const out = [], byKey = {};
  for (const q of qs) if (q.type === 'essay') (byKey[gkey(q)] ||= []).push(q);
  for (const [g, list] of Object.entries(byKey)) {
    const total = Number(groups[g] || 0), assigned = list.filter(q => q.pts != null), sum = assigned.reduce((a, q) => a + Number(q.pts), 0), d = Math.round((sum - total) * 100) / 100;
    if (!assigned.length) continue;
    if (sum > total + 0.005 || (assigned.length === list.length && Math.abs(d) > 0.005)) out.push(`Tự luận: tổng điểm các câu là ${fmtPt(sum)}, điểm nhóm là ${fmtPt(total)} — lệch ${fmtPt(Math.abs(d))} điểm`);
  }
  return out;
}
