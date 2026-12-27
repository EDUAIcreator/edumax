/* Công thức — quét đề cũ tìm chỗ nghi mất chỉ số (H2SO4, m/s2, x2, 10-3).
 * Chỉ GỢI Ý: scanText trả danh sách {from, to, at, kind}; giáo viên duyệt
 * từng chỗ qua applyFormulaFix. Không tự sửa, không đổi điểm hay đáp án. */
const SUPD = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '-': '⁻', '+': '⁺' };
const SUBD = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '-': '₋', '+': '₊' };
const sup = s => [...s].map(c => SUPD[c] ?? c).join('');
const sub = s => [...s].map(c => SUBD[c] ?? c).join('');
const EL = new Set('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U'.split(' '));
/** Công thức hóa có giống thật không: tách được thành ký hiệu nguyên tố /
 * số / ngoặc. Bỏ qua từ ngắn (A1, B2) và từ không bắt đầu bằng nguyên tố. */
function isChem(token) {
  if (token.length < 3 || !/^[A-Z(]/.test(token) || !/\d/.test(token)) return false;
  const s = token.replace(/[+-]$/, '');
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '(' || ch === ')') { i++; continue; }
    if (/\d/.test(ch)) { while (i < s.length && /\d/.test(s[i])) i++; continue; }
    if (/[A-Z]/.test(ch)) {
      if (EL.has(s.slice(i, i + 2))) { i += 2; continue; }
      if (EL.has(ch)) { i++; continue; }
      return false;
    }
    return false;
  }
  return true;
}
/** Đổi công thức hóa sang chỉ số Unicode: số sau nguyên tố → dưới;
 * điện tích ở cuối (2+, 2-, +,-) → trên. */
function chemTo(token) {
  let body = token, charge = '';
  let m = /^(.*?)([0-9]+)([+-])$/.exec(token);
  if (m) { body = m[1] + m[2].slice(0, -1); charge = sup(m[2].slice(-1) + m[3]); } // điện tích chỉ lấy chữ số cuối (SO42- = SO4 + 2-)
  else { const m2 = /^(.+?)([+-])$/.exec(token); if (m2) { body = m2[1]; charge = sup(m2[2]); } }
  return body.replace(/\d+/g, d => sub(d)) + charge;
}
const UNIT = /^(m\/s|cm|mm|km|dm|m)([23])$/;
/** Quét một đoạn văn bản, trả gợi ý {from, to, at, kind}. */
export function scanText(text) {
  const out = [];
  const re = /\S+/g; let m;
  while ((m = re.exec(String(text || '')))) {
    const raw = m[0];
    const lead = /^[.,;:!?'"\s]+/.exec(raw)?.[0].length ?? 0;
    const trail = /[.,;:!?'"\s]+$/.exec(raw)?.[0].length ?? 0;
    let core = raw.slice(lead, raw.length - trail || undefined);
    let at = m.index + lead, wrap = false;
    if (core.startsWith('(') && core.endsWith(')') && core.length > 2) { wrap = true; core = core.slice(1, -1); }
    if (!core) continue;
    const push = (to, kind) => { if (to !== core) out.push({ from: wrap ? '(' + core + ')' : core, to: wrap ? '(' + to + ')' : to, at, kind }); };
    if (/^10-(\d+)$/.test(core)) { push('10' + sup('-' + core.slice(3)), 'power'); continue; }
    const u = UNIT.exec(core);
    if (u) { push(u[1] + sup(u[2]), 'unit'); continue; }
    if (isChem(core)) { push(chemTo(core), 'chem'); continue; }
    if (/^([xyznt])([23])$/.test(core)) { push(core[0] + sup(core[1]), 'power'); continue; }
    if (/^F([12])$/.test(core)) { push('F' + sub(core[1]), 'gen'); continue; }
  }
  return out;
}
/** Cảnh báo công thức chưa đọc được (dùng chung cho docx, grading, exam). */
export const UNREAD_WARN = 'Có công thức hoặc hình cần làm lại';
/** Đổi nội dung \ce{...} (hoặc công thức hóa gõ tay) sang chữ Unicode: số sau
 * nguyên tố → chỉ số dưới, điện tích cuối → chỉ số trên, -> → →.
 * Dùng khi xuất Word (phần 2): Word không hiểu \ce nên ghi thẳng chữ
 * Unicode, lúc nhập lại vẫn đọc đúng (H₂SO₄, 2H₂O, Ba²⁺). */
export function chemUnicode(s) {
  const tok = t => {
    const c = /^(\d+)(.+)$/.exec(t);
    if (c && isChem(c[2])) return c[1] + chemTo(c[2]);
    if (isChem(t)) return chemTo(t);
    if (/[+-]$/.test(t)) { const r = chemTo(t); if (r !== t) return r; }
    return null;
  };
  return String(s ?? '').split(/(\s+)/).map(w => {
    if (!w.trim()) return w;
    if (w === '->' || w === '-->') return '→';
    if (w === '<->') return '↔';
    if (w === '<=>' || w === '<->>') return '⇌';
    if (w === '<-' || w === '<--') return '←';
    return tok(w.replace(/[{}]/g, '').replace(/\^/g, '')) ?? w;
  }).join('');
}
