// Trộn đề (Tính năng 2, 28/12) — tạo nhiều mã đề từ một đề gốc.
// Mỗi mã là một thứ tự câu + phương án đã trộn sẵn, lưu cố định trong
// exam_variants.ord ({q: [id câu theo thứ tự hiện], o: {qid: [chỉ số gốc
// theo vị trí hiện]}) — cùng dạng ord mà attempts lưu (xem begin() trong
// server/api.mjs), nên chấm điểm vẫn theo mã câu/mã phương án GỐC, không
// cần sửa grading.mjs. Khi giao bài, mỗi mã thành một bộ đề (sets) riêng
// của kỳ thi; học sinh được chia mã đều theo danh sách lớp.
// Nguyên tắc trộn DÙNG CHUNG với Đảo câu nâng cao (Tính năng 3):
//  - chỉ trộn trong từng phần (I–IV theo loại câu), số câu từng phần giữ nguyên;
//  - câu chung đoạn văn/hình/mã (q.stem, hoặc cùng q.image) đi liền nhau,
//    đúng thứ tự, được trộn như một khối;
//  - câu khóa vị trí (q.locked) giữ đúng chỗ;
//  - phương án khóa ("Tất cả các đáp án trên"…) giữ nguyên vị trí;
//  - câu có phương án nhắc tới chữ A/B/C/D thì KHÔNG trộn phương án;
//  - tự luận không trộn (giữ thứ tự gốc).
import { all, one, run, uid, now } from './db.mjs';
import { E } from './auth.mjs';
import { typePartOf } from './exam-config.mjs';

const J = s => JSON.parse(s || 'null');
export function migrateExamVariants() {
  run(`CREATE TABLE IF NOT EXISTS exam_variants(id TEXT PRIMARY KEY, exam_id TEXT NOT NULL, owner TEXT NOT NULL, code TEXT NOT NULL, shuffle_q INTEGER NOT NULL DEFAULT 1, shuffle_o INTEGER NOT NULL DEFAULT 1, ord TEXT NOT NULL, created INTEGER, UNIQUE(exam_id, code))`);
  const has = c => !!one(`SELECT 1 FROM pragma_table_info('sets') WHERE name='${c}'`);
  if (!has('variant_code')) run(`ALTER TABLE sets ADD COLUMN variant_code TEXT`);
  if (!has('variant_ord')) run(`ALTER TABLE sets ADD COLUMN variant_ord TEXT`);
}

const normTxt = s => String(s ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
/** Khóa nhóm đoạn chung: q.stem do giáo viên đặt (cùng mã = cùng đoạn
 * văn/hình/mã), nếu không có thì cùng hình cũng tính là cùng nhóm. */
export function stemKeyOf(q) {
  const s = String(q?.stem ?? '').trim();
  if (s) return 'stem:' + s;
  if (q?.image) return 'img:' + q.image;
  return null;
}
const LOCKED_OPTION_RES = [
  /tất cả (các )?(đáp án|phương án|câu trả lời)( trên)?( đều)?( đúng)?/,
  /tất cả đều đúng/, /không có đáp án (nào )?đúng/, /không có phương án (nào )?đúng/,
  /không có câu trả lời đúng/, /^(cả )?a và b( đều đúng)?$/,
  /\ba và b đều đúng\b/, /\ba, ?b đều đúng\b/,
  /all of the above/, /all of these/, /none of the above/, /none of these/,
];
/** Chỉ số các phương án khóa của một câu trắc nghiệm. */
export function lockedOptionIndices(q) {
  if (q?.type !== 'mc' || !Array.isArray(q.options)) return [];
  const out = [];
  q.options.forEach((o, i) => { if (LOCKED_OPTION_RES.some(re => re.test(normTxt(o)))) out.push(i); });
  return out;
}
const LETTER_REF_RES = [
  /(phương án|đáp án)( đúng)?( là)?\s*:?\s*([a-d])\b/,
  /\b(chọn|option|answer|choice)\s*:?\s*([a-d])\b/, /(câu|ý|statement)\s+([a-d])\b/,
];
/** Các chữ A–D mà một đoạn văn bản nhắc tới như "phương án B", "chọn C". */
export function mentionedLetters(text) {
  const t = normTxt(text), found = new Set();
  for (const re of LETTER_REF_RES) { const m = t.match(new RegExp(re.source, 'g')); if (m) for (const x of m) { const l = x.match(/([a-d])\b\s*$/)?.[1] || x.match(/([a-d])\b/)?.[1]; if (l) found.add(l.toUpperCase()); } }
  return [...found].sort();
}
const shuffleWith = (a, rand) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1));[a[i], a[j]] = [a[j], a[i]]; } return a; };
/** Trộn một đoạn câu không bị khóa chặn: các khối cùng đoạn chung đi như một
 * khối (giữ thứ tự trong khối), các câu lẻ trộn tự do. */
function shuffleSegment(seg, rand) {
  if (seg.length < 2) return [...seg];
  const units = [];
  for (let i = 0; i < seg.length;) {
    const k = stemKeyOf(seg[i]);
    if (!k) { units.push([seg[i]]); i++; continue; }
    const run2 = [seg[i]]; let j = i + 1;
    while (j < seg.length && stemKeyOf(seg[j]) === k) { run2.push(seg[j]); j++; }
    units.push(run2); i = j;
  }
  return shuffleWith(units, rand).flat();
}
/** Trộn câu hỏi trong một phần: câu khóa giữ đúng vị trí, đoạn giữa hai câu
 * khóa trộn độc lập (khối đoạn chung không bị câu khóa chẻ đôi). */
function shufflePartQuestions(part, rand) {
  if (part.length < 2) return [...part];
  const out = [];
  let seg = [];
  const flush = () => { out.push(...shuffleSegment(seg, rand)); seg = []; };
  for (const q of part) { if (q.locked === true) { flush(); out.push(q); } else seg.push(q); }
  flush();
  return out;
}
/** Thứ tự hiển thị các phương án của một câu (mảng chỉ số gốc theo vị trí
 * hiện): phương án khóa giữ nguyên vị trí; câu có phương án nhắc tới chữ
 * thì không trộn (trả null = giữ nguyên); ít hơn 2 phương án trộn được cũng
 * giữ nguyên. */
function shuffleOptions(q, rand) {
  const n = (q.options || []).length;
  if (n < 2) return null;
  const locked = new Set(q.type === 'mc' ? lockedOptionIndices(q) : []);
  const hasLetter = (q.options || []).some((o, j) => !locked.has(j) && mentionedLetters(o).length > 0);
  if (hasLetter) return null;
  const movable = [...Array(n).keys()].filter(i => !locked.has(i));
  if (movable.length < 2) return null;
  const perm = shuffleWith(movable, rand), out = [...Array(n).keys()];
  let k = 0;
  for (let pos = 0; pos < n; pos++) { if (locked.has(pos)) continue; out[pos] = perm[k++]; }
  return out.every((v, i) => v === i) ? null : out;
}
const PART_ORDER = ['I', 'II', 'III', 'IV'];
/** Tạo thứ tự trộn cho một mã đề. opts: {shuffleQ, shuffleO}. rand: hàm
 * ngẫu nhiên (mặc định Math.random; test truyền hàm gieo hạt). Tự luận
 * không trộn câu (giữ thứ tự gốc), như Tính năng 3. */
export function buildVariantOrd(questions, opts = {}, rand = Math.random) {
  const shuffleQ = opts.shuffleQ !== false, shuffleO = opts.shuffleO !== false;
  const qs = questions || [];
  const q = [], o = {};
  for (const part of PART_ORDER) {
    const list = qs.filter(x => typePartOf(x) === part);
    const ordered = shuffleQ && part !== 'IV' ? shufflePartQuestions(list, rand) : [...list];
    for (const x of ordered) {
      q.push(x.id);
      if (shuffleO && (x.type === 'mc' || x.type === 'tf')) { const p = shuffleOptions(x, rand); if (p) o[x.id] = p; }
    }
  }
  return { q, o };
}
/** Câu hỏi theo thứ tự hiện của một mã đề, phương án đã trộn + đáp án đã
 * đổi theo vị trí mới (để xuất Word / xem trước). Trả về bản sao, không
 * sửa câu gốc. */
export function applyOrd(questions, ord) {
  const by = new Map((questions || []).map(x => [x.id, x]));
  return (ord?.q || []).map(id => by.get(id)).filter(Boolean).map(x => {
    const p = ord.o?.[x.id];
    if (!p) return { ...x };
    const c = { ...x, options: p.map(i => x.options[i]) };
    if (x.type === 'mc' && Number.isInteger(x.answer)) c.answer = p.indexOf(x.answer);
    if (x.type === 'tf' && Array.isArray(x.answer)) c.answer = p.map(i => x.answer[i]);
    return c;
  });
}
const AL = 'ABCDEFGH';
/** Dòng đáp án theo số thứ tự HIỆN của mã đề (để làm bảng đáp án):
 * "Câu 3. B" / "Câu 5. Đ S Đ S" / "Câu 7. 3,14". */
export function keyLines(questions, ord) {
  return applyOrd(questions, ord).map((x, i) => {
    const n = i + 1;
    if (x.type === 'mc') return `Câu ${n}. ${Number.isInteger(x.answer) ? AL[x.answer] : ''}`;
    if (x.type === 'tf') return `Câu ${n}. ${(x.answer || []).map(a => a === true ? 'Đ' : a === false ? 'S' : '').join(' ')}`;
    if (x.type === 'short') return `Câu ${n}. ${String(x.answer || '')}`;
    return `Câu ${n}. (tự luận — chấm theo hướng dẫn)`;
  });
}
/** Số câu từng phần của một mã đề (kiểm tra: phải bằng đề gốc). */
export function partCounts(questions, ord) {
  const by = new Map((questions || []).map(x => [x.id, x]));
  const out = {};
  for (const id of ord?.q || []) { const p = typePartOf(by.get(id)); out[p] = (out[p] || 0) + 1; }
  return out;
}

export const examOf = (u, examId) => {
  const e = one('SELECT * FROM exams WHERE id=? AND deleted IS NULL', String(examId || ''));
  if (!e) throw new E('Không tìm thấy đề.');
  if (e.owner !== u.id && u.role !== 'admin') throw new E('Đề này không phải của bạn.');
  return e;
};
/** Đã có em bắt đầu làm một mã đề của đề này chưa (bất kỳ lượt nào, nộp
 * hay chưa nộp). Có thì KHÔNG được trộn lại / xóa mã. */
export function variantStarted(examId) {
  return one("SELECT 1 FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.exam_id=? AND s.variant_code IS NOT NULL", examId) ? true : false;
}
function validateCodes(codes) {
  if (!Array.isArray(codes) || codes.length < 2 || codes.length > 24) throw new E('Trộn từ 2 đến 24 mã đề.');
  const out = codes.map(c => String(c ?? '').trim().slice(0, 6));
  if (out.some(c => !/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(c))) throw new E('Mã đề chỉ gồm chữ, số và dấu gạch ngang (ví dụ 101).');
  if (new Set(out.map(c => c.toLowerCase())).size !== out.length) throw new E('Các mã đề không được trùng nhau.');
  return out;
}
export function generateVariants(u, examId, d = {}, rand = Math.random) {
  const e = examOf(u, examId);
  const qs = J(e.questions);
  if (!qs.length) throw new E('Đề chưa có câu hỏi nên chưa trộn được.');
  if (variantStarted(examId)) throw new E('Đã có học sinh bắt đầu làm một mã đề của đề này nên không trộn lại được.');
  let codes;
  if (Array.isArray(d.codes) && d.codes.length) codes = validateCodes(d.codes);
  else {
    const n = Math.floor(Number(d.count) || 4);
    if (n < 2 || n > 24) throw new E('Trộn từ 2 đến 24 mã đề.');
    const start = Math.floor(Number(d.start_code) || 101);
    if (start < 1 || start > 900 || start + n - 1 > 9999) throw new E('Mã bắt đầu phải từ 1 đến 900 (mã tối đa 4 chữ số).');
    codes = Array.from({ length: n }, (_, i) => String(start + i));
  }
  const shuffleQ = d.shuffle_q !== false, shuffleO = d.shuffle_o !== false;
  const seen = new Set(), rows = [];
  for (const code of codes) {
    let ord, key = '';
    for (let tries = 0; tries < 50; tries++) {
      ord = buildVariantOrd(qs, { shuffleQ, shuffleO }, rand);
      key = JSON.stringify(ord);
      if (!seen.has(key)) break;
    }
    seen.add(key);
    rows.push({ id: uid(), exam_id: e.id, owner: u.id, code, shuffle_q: shuffleQ ? 1 : 0, shuffle_o: shuffleO ? 1 : 0, ord: JSON.stringify(ord), created: now() });
  }
  run('DELETE FROM exam_variants WHERE exam_id=?', e.id);
  for (const r of rows) run('INSERT INTO exam_variants(id,exam_id,owner,code,shuffle_q,shuffle_o,ord,created) VALUES(?,?,?,?,?,?,?,?)', r.id, r.exam_id, r.owner, r.code, r.shuffle_q, r.shuffle_o, r.ord, r.created);
  return { exam_id: e.id, codes, count: rows.length };
}
export function listVariants(u, examId) {
  const e = examOf(u, examId);
  const rows = all('SELECT * FROM exam_variants WHERE exam_id=? ORDER BY code', e.id);
  return {
    exam_id: e.id, title: e.title, count: J(e.questions).length, started: variantStarted(e.id),
    contests: one("SELECT count(DISTINCT contest_id) n FROM sets WHERE exam_id=? AND variant_code IS NOT NULL", e.id).n,
    variants: rows.map(r => ({ id: r.id, code: r.code, shuffle_q: !!r.shuffle_q, shuffle_o: !!r.shuffle_o, ord: J(r.ord), created: r.created })),
  };
}
export function deleteVariants(u, examId) {
  const e = examOf(u, examId);
  if (variantStarted(examId)) throw new E('Đã có học sinh bắt đầu làm một mã đề của đề này nên không xóa được.');
  run('DELETE FROM exam_variants WHERE exam_id=?', e.id);
  return { ok: true };
}
export function variantRow(examId, code) {
  return one('SELECT * FROM exam_variants WHERE exam_id=? AND code=?', examId, String(code || ''));
}
/** Các mã đề của một đề trong một kỳ thi (theo thứ tự bộ đề). */
export function variantSetsOf(contestId, examId) {
  return all('SELECT id,title,variant_code,variant_ord FROM sets WHERE contest_id=? AND exam_id=? AND variant_code IS NOT NULL ORDER BY pos', contestId, examId);
}
/** Danh sách học sinh của các lớp được giao kỳ thi, xếp theo tên (để chia
 * mã đều: em kề tên nhau nhận mã khác nhau). */
export function contestRoster(contestId) {
  return all(`SELECT DISTINCT u.id,u.name,u.username FROM members m JOIN users u ON u.id=m.user_id WHERE m.status='active' AND (m.class_id IN (SELECT class_id FROM contest_classes WHERE contest_id=?) OR m.class_id=(SELECT class_id FROM contests WHERE id=?)) ORDER BY u.name,u.username`, contestId, contestId);
}
/** Mã đề một học sinh nhận trong một kỳ thi: chia đều theo vị trí trong
 * danh sách lớp (vị trí % số mã). Học sinh chưa vào lớp (giáo viên xem
 * thử) thì chia theo băm id để vẫn ổn định. */
export function assignedVariantCode(contestId, examId, userId) {
  const sets = variantSetsOf(contestId, examId);
  if (!sets.length) return null;
  const codes = sets.map(s => s.variant_code);
  const roster = contestRoster(contestId);
  const i = roster.findIndex(r => r.id === userId);
  if (i >= 0) return codes[i % codes.length];
  let h = 0; for (const ch of String(userId) + contestId + examId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return codes[h % codes.length];
}
export function assignedSetId(contestId, examId, userId) {
  const code = assignedVariantCode(contestId, examId, userId);
  if (!code) return null;
  return variantSetsOf(contestId, examId).find(s => s.variant_code === code)?.id || null;
}
/** Bảng chia mã của cả kỳ thi (giáo viên xem ai làm / sẽ làm mã nào):
 * { exam_id: { codes, byUser: { userId: code } } }. */
export function assignmentsForContest(contestId) {
  const out = {};
  const examIds = all('SELECT DISTINCT exam_id FROM sets WHERE contest_id=? AND variant_code IS NOT NULL', contestId).map(r => r.exam_id);
  for (const examId of examIds) {
    const sets = variantSetsOf(contestId, examId), codes = sets.map(s => s.variant_code);
    const byUser = {};
    for (const [i, r] of contestRoster(contestId).entries()) byUser[r.id] = codes[i % codes.length];
    out[examId] = { codes, byUser };
  }
  return out;
}
