// Đề hôm nay — một đề mỗi ngày cho mỗi khối và môn.
//
// Một ngày, một (môn, khối) có đúng một bộ đề: mặc định 5 câu, 10 phút, thang
// 10. Mọi học sinh cùng khối làm cùng bộ câu; thứ tự câu và phương án được
// đảo (cờ shuffle của bộ đề — xem sets.shuffle). Môn có câu phân nhánh
// ICT/CS thì bộ đề gồm 7 câu (3 chung + 2 ICT + 2 CS), mỗi em làm 5 câu
// (phần chung + nhánh của mình); nhóm điểm chia sao cho mỗi nhánh tổng đúng 10.
//
// Nguồn câu: ngân hàng câu giáo viên đã đánh dấu "Dùng cho đề hôm nay"
// (bảng daily_pool) và có đủ đáp án (problems() rỗng), chỉ lấy câu trắc
// nghiệm / đúng-sai / trả lời ngắn (tự luận chấm tay nên không dùng được).
// Không lấy câu từ đề đang hoặc sắp thi (exam nằm trong kỳ thi chưa đóng).
// Không lặp câu trong 30 ngày (cửa sổ ±30 ngày trên daily_sets.questions).
//
// BỎ "ĐỀ HÔM NAY" (28/12): tính năng đã gỡ khỏi giao diện; file này chỉ còn
// giữ dữ liệu cũ + các API đọc/lịch sử (dailyToday, startDaily, redoDaily,
// rankData bảng 'daily', todayCalendar) để bài làm cũ vẫn xem được. KHÔNG
// còn tự tạo bộ đề: ensureDailySets() không còn được gọi từ sweep() hay
// dailyToday(); bộ đề cũ vẫn giữ trong DB, chỉ không tạo thêm. Lượt 'daily'
// cũng không còn tính chuỗi học tập (xem server/streak.mjs).
//
// Lượt làm: kind 'daily' (tính điểm, một lượt/ngày); làm lại đề ngày cũ là
// kind 'practice' trên cùng bộ đề — không tính hạng (xếp hạng chỉ đếm kind
// 'daily') và không tính chuỗi (attemptDays trong server/streak.mjs loại lượt
// practice trên bộ đề hôm nay — hunk đó nằm trong file của agent chuỗi học
// tập, xem .preview/hom-nay/STREAK_PATCH.md; cây làm việc đã áp dụng).
import { all, one, run, tx, uid, now } from './db.mjs';
import { E } from './auth.mjs';
import { problems, split, branches, activeQs, gkey, totalPoints, answered, percent } from './grading.mjs';
import { gradeStateOfEssay } from './grade-state.mjs'; /* --- Chờ chấm C: Hôm nay dùng cùng quy tắc trạng thái chấm (không đếm graded=0) --- */
// Ngày giờ VN: dùng chung bản sao trong golden.mjs (đã commit) để không phụ
// thuộc streak.mjs (chuỗi học tập chưa commit khi viết phần này).
import { vnDay, addDays, weekMonday, globalPublicOff, dayStartMs } from './golden.mjs'; // --- Trang Hôm nay (phần 5): dayStartMs cho "hết hạn hôm nay" ---
import { allClosed } from './multiclass.mjs'; // --- Trang Hôm nay (phần 3): công bố đáp án kỳ thi ---
const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && addDays(s, 0) === s;
import { notify, notifyAdmins } from './notify.mjs';

const J = s => JSON.parse(s || 'null');

export const DAILY_N = 5;          // số câu mỗi học sinh làm
export const DAILY_MIN = 10;       // thời gian làm bài (phút)
export const DAILY_AHEAD = 7;      // tạo trước 7 ngày (hôm nay + 7 ngày tới)
export const DAILY_NO_REPEAT = 30; // không lặp câu trong 30 ngày
export const DAILY_REVEAL_HOUR = 21; // giờ công bố đáp án khi bật "sau 21:00"
const DAILY_TYPES = ['mc', 'tf', 'short'];

/* ---------- Bảng mới (chỉ thêm mới, không sửa/xóa dữ liệu cũ) ----------
 * Mỗi lệnh CREATE chạy riêng: node:sqlite prepare() chỉ chạy lệnh đầu tiên
 * của chuỗi nhiều lệnh, nên không được gộp nhiều CREATE vào một run(). */
run(`CREATE TABLE IF NOT EXISTS daily_pool(qid TEXT NOT NULL, exam_id TEXT NOT NULL, branch TEXT NOT NULL DEFAULT 'common', by_id TEXT REFERENCES users(id), created INTEGER, PRIMARY KEY(qid, exam_id))`);
run(`CREATE TABLE IF NOT EXISTS daily_sets(day TEXT NOT NULL, subject_id TEXT NOT NULL, grade INTEGER NOT NULL, set_id TEXT NOT NULL REFERENCES sets(id) ON DELETE CASCADE, questions TEXT NOT NULL, created INTEGER, PRIMARY KEY(day, subject_id, grade))`);
run(`CREATE TABLE IF NOT EXISTS app_settings(key TEXT PRIMARY KEY, value TEXT)`);

const fmtDay = d => { const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}`; };
const pick = (a, n) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };

/* ---------- Cài đặt chung (app_settings) ---------- */
export const getSetting = k => one('SELECT value FROM app_settings WHERE key=?', k)?.value ?? null;
export const setSetting = (k, v) => run('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v);

/** Ngày thi đếm ngược trên trang Hôm nay: { date: 'YYYY-MM-DD'|null, official: bool }. */
export function getExamDate() {
  const v = getSetting('exam_date');
  if (!v) return { date: null, official: false };
  try { const o = JSON.parse(v); return { date: isDay(o.date) ? o.date : null, official: !!o.official }; } catch { return { date: null, official: false }; }
}
export function setExamDate(d) {
  const date = String(d.date || '');
  if (!isDay(date)) throw new E('Ngày thi phải dạng YYYY-MM-DD.');
  setSetting('exam_date', JSON.stringify({ date, official: !!d.official }));
  return getExamDate();
}

/** "Hiện đáp án sau 21:00": nộp trước 21:00 giờ VN của ngày nộp thì chưa thấy đáp án. */
export const dailyRevealAfter21 = () => getSetting('daily_reveal_after_21') === '1';
export function revealAllowed(submitted, after21, at = now()) {
  if (!after21) return true;
  const [y, m, d] = vnDay(submitted).split('-').map(Number);
  return at >= Date.UTC(y, m - 1, d, DAILY_REVEAL_HOUR - 7); // 21:00 giờ VN = 14:00 UTC
}
export function revealAt(submitted) {
  const [y, m, d] = vnDay(submitted).split('-').map(Number);
  return Date.UTC(y, m - 1, d, DAILY_REVEAL_HOUR - 7);
}

/* ---------- Ngân hàng câu cho đề hôm nay (daily_pool) ---------- */
/** Thêm một câu của đề vào ngân hàng đề hôm nay. `exam` là dòng exams đã kiểm tra quyền ở phía gọi. */
export function poolAdd(exam, qid, byId) {
  if (exam.status !== 'ready') throw new E('Đề phải ở trạng thái sẵn sàng mới dùng câu cho đề hôm nay.');
  const q = (J(exam.questions) || []).find(x => x.id === qid);
  if (!q) throw new E('Không tìm thấy câu hỏi.');
  if (!DAILY_TYPES.includes(q.type)) throw new E('Đề hôm nay chỉ dùng câu trắc nghiệm, đúng/sai hoặc trả lời ngắn (tự luận chấm tay nên không dùng được).');
  const p = problems(q);
  if (p.length) throw new E('Câu hỏi chưa đủ đáp án: ' + p.join(', '));
  run('INSERT OR IGNORE INTO daily_pool(qid,exam_id,branch,by_id,created) VALUES(?,?,?,?,?)', qid, exam.id, q.branch || 'common', byId, now());
  return { qid, exam_id: exam.id };
}
export function poolRemove(examId, qid) {
  run('DELETE FROM daily_pool WHERE qid=? AND exam_id=?', qid, examId);
  return { removed: true };
}
/** Các cặp (môn, khối) đang có câu trong ngân hàng (suy từ đề chứa câu, vì môn/khối là thuộc tính của đề). */
export function dailyPairs() {
  return all(`SELECT DISTINCT e.subject_id AS subject_id, e.grade AS grade FROM daily_pool p JOIN exams e ON e.id=p.exam_id WHERE e.status='ready' AND e.deleted IS NULL AND e.subject_id IS NOT NULL AND e.grade IS NOT NULL ORDER BY e.subject_id, e.grade`);
}

/* ---------- Tạo bộ đề theo ngày ---------- */
/** Các qid đã dùng trong cửa sổ ±30 ngày quanh `day` (trừ bộ đề `exceptSetId` khi đổi câu). */
function usedQids(day, exceptSetId) {
  const from = addDays(day, -DAILY_NO_REPEAT), to = addDays(day, DAILY_NO_REPEAT);
  const out = new Set();
  for (const r of all('SELECT set_id, questions FROM daily_sets WHERE day>=? AND day<=?', from, to)) {
    if (exceptSetId && r.set_id === exceptSetId) continue;
    for (const p of J(r.questions) || []) out.add(p.qid);
  }
  return out;
}
/** Câu ứng viên cho (môn, khối) vào ngày `day`: trong ngân hàng, đề chứa câu còn
 * sẵn sàng (status ready, chưa xóa), câu đủ đáp án, đúng dạng, chưa dùng trong
 * 30 ngày, và đề chứa câu không nằm trong kỳ thi đang/sắp thi. */
function candidates(subjectId, grade, day, exceptSetId) {
  const used = usedQids(day, exceptSetId);
  const activeExams = new Set(all(`SELECT DISTINCT s.exam_id AS id FROM sets s JOIN contests c ON c.id=s.contest_id WHERE s.exam_id IS NOT NULL AND c.closed IS NULL AND (c.close_at IS NULL OR c.close_at > ?)`, now()).map(r => r.id));
  const out = [];
  for (const p of all('SELECT p.qid, p.exam_id, e.questions, e.status, e.deleted, e.subject_id, e.grade FROM daily_pool p JOIN exams e ON e.id=p.exam_id')) {
    if (p.status !== 'ready' || p.deleted || p.subject_id !== subjectId || p.grade !== grade) continue;
    if (activeExams.has(p.exam_id)) continue;
    const q = (J(p.questions) || []).find(x => x.id === p.qid);
    if (!q || !DAILY_TYPES.includes(q.type) || problems(q).length) continue;
    if (used.has(q.id)) continue;
    out.push({ ...q, branch: q.branch || 'common', _exam: p.exam_id });
  }
  return out;
}
/** Chọn câu cho một ngày: đủ 2 nhánh ICT/CS (mỗi nhánh ≥2) và ≥3 câu chung thì
 * lấy 3 chung + 2 ICT + 2 CS (mỗi em làm 5); không thì lấy 5 câu từ phần
 * chung + nhánh đông hơn (không trộn ICT với CS để mọi em vẫn làm đủ 5 câu).
 * Trả null khi không đủ câu. */
function pickDaily(cands) {
  const common = cands.filter(q => (q.branch || 'common') === 'common');
  const ict = cands.filter(q => q.branch === 'ICT');
  const cs = cands.filter(q => q.branch === 'CS');
  if (ict.length >= 2 && cs.length >= 2 && common.length >= 3) return [...pick(common, 3), ...pick(ict, 2), ...pick(cs, 2)];
  const extra = ict.length >= cs.length ? ict : cs;
  const all5 = [...common, ...extra];
  if (all5.length < DAILY_N) return null;
  return pick(all5, DAILY_N);
}
/** Bộ đề hôm nay hợp lệ: hoặc 3 chung + 2 ICT + 2 CS, hoặc đúng 5 câu không phân 2 nhánh. */
export function validDailySet(qs) {
  const b = branches(qs);
  if (b.length === 2) {
    const n = br => qs.filter(q => (q.branch || 'common') === br).length;
    return n('common') === 3 && n('ICT') === 2 && n('CS') === 2;
  }
  return qs.length === DAILY_N;
}
/** Chia 10 điểm theo dạng và số câu; hai nhánh ICT, CS nhận tổng bằng nhau.
 * (Port từ suggest() ở public/js/exam.js, bỏ phần tự luận — đề hôm nay không có tự luận.) */
export function dailyGroups(qs) {
  const W = { mc: 25, tf: 100, short: 50 };
  const c = {}; for (const q of qs) c[gkey(q)] = (c[gkey(q)] || 0) + 1;
  const ks = Object.keys(c), w = k => W[k.split('_')[0]] * c[k];
  const of = b => ks.filter(k => (k.split('_')[1] || '') === b);
  const sum = a => a.reduce((x, k) => x + w(k), 0);
  const out = {};
  const share = (keys, total) => { const s = sum(keys); let left = total; keys.forEach((k, i) => { const v = i === keys.length - 1 ? left : Math.min(left, Math.round(total * w(k) / s / 25) * 25); out[k] = v / 100; left -= v; }); };
  const A = of(''), I = of('ICT'), C = of('CS');
  const b = Math.max(sum(I), sum(C));
  const br = !b ? 0 : !A.length ? 1000 : Math.round(1000 * b / (sum(A) + b) / 25) * 25;
  share(A, 1000 - br);
  if (I.length) share(I, br);
  if (C.length) share(C, br);
  return out;
}
/** Thiếu câu: báo giáo viên đã góp câu cho (môn, khối) này + quản trị, tối đa
 * một lần cho mỗi ngày (notify dedupe theo ref). Chỉ báo khi ngày còn trong 3 ngày tới. */
function shortage(day, p) {
  if (day > addDays(vnDay(), 3)) return;
  const ref = `daily-shortage:${day}:${p.subject_id}:${p.grade}`;
  const subj = one('SELECT name FROM subjects WHERE id=?', p.subject_id)?.name || '';
  const title = `Thiếu câu cho đề hôm nay (${subj} · Khối ${p.grade} · ${fmtDay(day)})`;
  const body = `Chưa đủ câu hỏi để tạo đề hôm nay ngày ${fmtDay(day)}. Thêm câu vào ngân hàng "Dùng cho đề hôm nay" để đề được tạo.`;
  for (const t of all('SELECT DISTINCT by_id FROM daily_pool p JOIN exams e ON e.id=p.exam_id WHERE e.subject_id=? AND e.grade=?', p.subject_id, p.grade)) notify(t.by_id, 'daily_shortage', title, body, ref);
  notifyAdmins('daily_shortage', title, body, ref);
}
function generateOne(day, p) {
  const picked = pickDaily(candidates(p.subject_id, p.grade, day));
  if (!picked) { shortage(day, p); return false; }
  const groups = dailyGroups(picked);
  const t = totalPoints(picked, groups);
  if (Math.abs(t.total - 10) > 1e-9 || !t.equal) throw new Error('daily groups do not total 10');
  const { content, keys } = split(picked);
  const setId = uid();
  const subj = one('SELECT name FROM subjects WHERE id=?', p.subject_id)?.name || '';
  tx(() => {
    if (one('SELECT 1 FROM daily_sets WHERE day=? AND subject_id=? AND grade=?', day, p.subject_id, p.grade)) return;
    run('INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos,shuffle) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', setId, null, null, 0, `Đề hôm nay · ${subj} · Khối ${p.grade} · ${fmtDay(day)}`, p.subject_id, DAILY_MIN, JSON.stringify(content), JSON.stringify(keys), JSON.stringify(groups), 0, 1);
    run('INSERT INTO daily_sets(day,subject_id,grade,set_id,questions,created) VALUES(?,?,?,?,?,?)', day, p.subject_id, p.grade, setId, JSON.stringify(picked.map(q => ({ qid: q.id, exam_id: q._exam }))), now());
  });
  return true;
}
/** Tạo bộ đề hôm nay và 7 ngày tới cho mọi (môn, khối) có câu trong ngân hàng.
 * Chạy lại an toàn: ngày nào đã có bộ đề thì bỏ qua; lỗi ở một cặp không chặn các cặp khác. */
export function ensureDailySets() {
  const today = vnDay();
  const days = Array.from({ length: DAILY_AHEAD + 1 }, (_, i) => addDays(today, i));
  const existing = new Set(all('SELECT day,subject_id,grade FROM daily_sets WHERE day>=? AND day<=?', today, addDays(today, DAILY_AHEAD)).map(r => r.day + '|' + r.subject_id + '|' + r.grade));
  for (const day of days) for (const p of dailyPairs()) {
    if (existing.has(day + '|' + p.subject_id + '|' + p.grade)) continue;
    try { if (generateOne(day, p)) existing.add(day + '|' + p.subject_id + '|' + p.grade); } catch (e) { console.error('daily generate', day, p, e); }
  }
}

/* ---------- Tra cứu bộ đề ---------- */
export function dailySetRow(day, subjectId, grade) {
  return one('SELECT ds.*, s.title, s.duration, s.content, s.answers, s.groups FROM daily_sets ds JOIN sets s ON s.id=ds.set_id WHERE ds.day=? AND ds.subject_id=? AND ds.grade=?', day, subjectId, grade);
}
export function dailySetRowById(setId) {
  return one('SELECT ds.*, s.title, s.duration, s.content, s.answers, s.groups FROM daily_sets ds JOIN sets s ON s.id=ds.set_id WHERE ds.set_id=?', setId);
}
/** Các khối học sinh đang học (qua lớp đang tham gia, chưa lưu trữ). */
export function studentGrades(userId) {
  return [...new Set(all("SELECT c.grade FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.archived=0 AND c.grade IS NOT NULL", userId).map(r => r.grade))];
}
/** Đề hôm nay của học sinh — CHỈ ĐỌC dữ liệu cũ (Bỏ "Đề hôm nay" 28/12:
 * không còn tự tạo bộ đề: ensureDailySets() không còn được gọi ở đâu).
 * Mọi môn có đề cho khối của em, kèm trạng thái làm bài của em. */
export function dailyToday(u) {
  const today = vnDay();
  const grades = studentGrades(u.id);
  if (!grades.length) return { day: today, grades: [], sets: [] };
  const rows = all(`SELECT ds.*, s.title, s.duration, s.content FROM daily_sets ds JOIN sets s ON s.id=ds.set_id WHERE ds.day=? AND ds.grade IN (${grades.map(() => '?').join(',')}) ORDER BY s.subject_id, ds.grade`, today, ...grades);
  return {
    day: today, grades,
    sets: rows.map(r => {
      const qs = J(r.content), b = branches(qs);
      const mine = one("SELECT id,submitted,score,deadline FROM attempts WHERE set_id=? AND user_id=? AND kind='daily' ORDER BY started DESC", r.set_id, u.id);
      return {
        set_id: r.set_id, subject_id: r.subject_id, grade: r.grade, title: r.title, duration: r.duration,
        count: activeQs(qs, b[0]).length, branches: b.length === 2 ? b : [],
        status: mine?.submitted ? 'done' : mine ? 'doing' : 'todo',
        score: mine?.submitted ? mine.score : null, attempt_id: mine?.id || null,
      };
    }),
  };
}

/* ---------- Xem trước + đổi câu (giáo viên/quản trị) ---------- */
/** Xem trước bộ đề một ngày (giáo viên thấy cả đáp án vì đó là câu của mình/ngân hàng chung). */
export function previewSet(day, subjectId, grade) {
  const row = dailySetRow(day, subjectId, grade);
  if (!row) return { day, subject_id: subjectId, grade, set: null };
  const content = J(row.content), keys = J(row.answers);
  return {
    day, subject_id: subjectId, grade,
    set: {
      id: row.set_id, title: row.title, duration: row.duration, groups: J(row.groups),
      questions: content.map(q => ({ ...q, answer: keys[q.id]?.answer ?? null, explain: keys[q.id]?.explain || '', guide: keys[q.id]?.guide || '' })),
    },
  };
}
/** Đổi một câu trong bộ đề của ngày tới. Câu mới phải có trong ngân hàng của
 * (môn, khối), đủ đáp án, chưa dùng trong 30 ngày, cùng nhánh với câu cũ
 * (để mỗi em vẫn làm đúng 5 câu), và nhóm điểm sau khi đổi vẫn tổng 10. */
export function swapDaily(day, subjectId, grade, oldQid, newQid) {
  if (!isDay(day) || day <= vnDay()) throw new E('Chỉ đổi câu cho đề của ngày tới, không đổi đề hôm nay.');
  const row = dailySetRow(day, subjectId, grade);
  if (!row) throw new E('Ngày này chưa có đề hôm nay.');
  const content = J(row.content) || [];
  const oldQ = content.find(q => q.id === oldQid);
  if (!oldQ) throw new E('Câu cũ không có trong đề này.');
  const nq = candidates(subjectId, grade, day, row.set_id).find(q => q.id === newQid);
  if (!nq) throw new E('Câu mới không có trong ngân hàng đề hôm nay, chưa đủ đáp án, hoặc đã dùng trong 30 ngày gần đây.');
  if ((nq.branch || 'common') !== (oldQ.branch || 'common')) throw new E('Câu mới phải cùng nhánh (chung/ICT/CS) với câu cũ để mỗi em vẫn làm đúng 5 câu.');
  if (content.some(q => q.id === newQid)) throw new E('Câu mới đã có trong đề này.');
  const { _exam, ...nqClean } = nq;
  const qs = content.map(q => q.id === oldQid ? nqClean : q);
  if (!validDailySet(qs)) throw new E('Sau khi đổi, đề không còn đúng 5 câu cho mỗi em.');
  const groups = dailyGroups(qs);
  const t = totalPoints(qs, groups);
  if (Math.abs(t.total - 10) > 1e-9 || !t.equal) throw new E('Nhóm điểm sau khi đổi không còn tổng 10.');
  const { content: c2, keys } = split(qs);
  const picked = (J(row.questions) || []).map(p => p.qid === oldQid ? { qid: nq.id, exam_id: nq._exam } : p);
  tx(() => {
    run('UPDATE sets SET content=?,answers=?,groups=? WHERE id=?', JSON.stringify(c2), JSON.stringify(keys), JSON.stringify(groups), row.set_id);
    run('UPDATE daily_sets SET questions=? WHERE set_id=?', JSON.stringify(picked), row.set_id);
    /* --- Lỗi khẩn 30/12: sau khi đổi câu, sửa ord của các bài đang làm dở
     *  (nếu có) theo nội dung mới — loại id đã mất khỏi ord.q và ord.o để
     *  bài đang làm không sập 500 ở lần tải lại sau. Lưu ý: hàm này đã chặn
     *  đổi đề hôm nay (day <= vnDay()), nên thực tế không có bài đang làm
     *  nào trỏ tới bộ đề ngày tới; đây là lớp phòng thủ nếu luật đổi sau này. --- */
    const keep = new Set(c2.map(q => q.id));
    for (const a of all("SELECT id,ord FROM attempts WHERE set_id=? AND submitted IS NULL", row.set_id)) {
      const o = J(a.ord) || {}, q2 = (o.q || []).filter(id => keep.has(id));
      if (q2.length !== (o.q || []).length) run('UPDATE attempts SET ord=? WHERE id=?', JSON.stringify({ ...o, q: q2, o: Object.fromEntries(Object.entries(o.o || {}).filter(([k]) => keep.has(k))) }), a.id);
    }
  });
  return previewSet(day, subjectId, grade);
}
/** Tình trạng ngân hàng câu + bộ đề 8 ngày tới cho mọi (môn, khối) — trang quản trị đề hôm nay (phần 5). */
export function dailyStatus() {
  const today = vnDay();
  return dailyPairs().map(p => {
    const subj = one('SELECT name FROM subjects WHERE id=?', p.subject_id)?.name || '';
    const pool = one("SELECT count(*) n FROM daily_pool p JOIN exams e ON e.id=p.exam_id WHERE e.subject_id=? AND e.grade=? AND e.status='ready' AND e.deleted IS NULL", p.subject_id, p.grade).n;
    const days = [];
    for (let i = 0; i <= DAILY_AHEAD; i++) {
      const day = addDays(today, i);
      const has = !!one('SELECT 1 FROM daily_sets WHERE day=? AND subject_id=? AND grade=?', day, p.subject_id, p.grade);
      days.push({ day, has, short: !has && i <= 3 ? !pickDaily(candidates(p.subject_id, p.grade, day)) : false });
    }
    return { subject_id: p.subject_id, subject: subj, grade: p.grade, pool, days };
  });
}

/* ================= Trang Hôm nay — học sinh (phần 3) =================
 * todayData(u, h): h là payload của API.home.fn(u) (đã có kỳ thi, bài tự
 * luận, câu đến hạn, kết quả, học liệu, lớp) — không tính lại logic kỳ thi
 * ở đây. Số chuỗi KHÔNG nằm trong todayData: client gọi action `streak`
 * riêng (một nguồn tính duy nhất: server/streak.mjs) để số ở mọi trang
 * giống hệt nhau.
 * - nextAction: đúng một việc theo thứ tự: bài đang làm dở → kỳ thi đang
 *   mở → bài hết hạn trong 24 giờ → đề hôm nay → câu đến hạn ôn → xong việc.
 * - checklist: đề hôm nay / bài được giao / câu cần ôn / học liệu mới.
 *   "Học liệu mới" xong khi đã mở (có dòng golden_reads) hết 5 học liệu
 *   mới nhất trong home — mở mà chưa đủ điều kiện tính điểm Bảng vàng vẫn
 *   tính là đã xem (golden_reads ghi từ lần mở đầu).
 * - calendar: theo đề hôm nay từng ngày (không theo chuỗi): done/doing/
 *   missed/none/future/today (hôm nay chưa xong); ký hiệu ✓/◐/✕/–/•/· ở client, không chỉ dùng màu.
 * - weakTopics: đúng/tổng theo yêu cầu (bản đồ kiến thức, cần ≥5 câu đã
 *   làm); chỉ đếm bài đã công bố đáp án (kỳ thi chưa công bố thì không lộ
 *   kết quả), không đếm tự luận. Ẩn khi chưa có bảng k_links/k_reqs.
 * - practiceSetForReq: bộ luyện ≤10 câu cho một yêu cầu, ưu tiên câu từng
 *   làm sai → chưa làm → đã đúng; không lấy câu từ đề đang/sắp thi, không
 *   lấy tự luận; nếu có cả hai nhánh ICT/CS thì giữ nhánh nhiều câu hơn.
 * - todayTop5: lớp chính = lớp tham gia gần nhất; điểm = tổng điểm kind
 *   'daily' theo ngày của bộ đề (không theo giờ nộp); đồng điểm thì đồng
 *   hạng, không xếp theo tốc độ. */
export const DAILY_PRACTICE_MIN = 30; // thời gian luyện theo chủ đề yếu (phút)
const WD_NAME = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
const KIND_LABEL = { contest: 'Bài được giao', practice: 'Luyện tập', trial: 'Làm thử', daily: 'Đề hôm nay' };
const diffDays = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 864e5);
export function vnWeekday(day) { const [y, m, d] = day.split('-').map(Number); return WD_NAME[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; }

/** Lượt làm đang mở gần nhất còn hạn (mọi loại): để tiếp tục làm / học tiếp. */
export function openAttempt(userId) {
  const a = one('SELECT a.*, s.title, s.content FROM attempts a JOIN sets s ON s.id=a.set_id WHERE a.user_id=? AND a.submitted IS NULL AND a.deadline>? ORDER BY a.started DESC LIMIT 1', userId, now());
  if (!a) return null;
  const o = J(a.ord), by = new Map(J(a.content).map(q => [q.id, q])), sv = J(a.saved);
  const ans = o.q.filter(id => by.has(id) && answered(by.get(id), sv[id])).length;
  return { attempt_id: a.id, title: a.title, kind: a.kind, answered: ans, total: o.q.length };
}

/** Cùng quy tắc công bố như revealed() trong server/api.mjs (không phải
 * kỳ thi → đã công bố; kỳ thi → reveal 'after', hoặc 'closed' và mọi lớp
 * đã đóng). Dùng cho weakTopics để không lộ kết quả bài chưa công bố. */
function revealedAttempt(a) {
  if (a.kind !== 'contest') return true;
  const c = one('SELECT reveal, closed, open_at, close_at FROM contests WHERE id=?', a.contest_id);
  if (!c) return false;
  return c.reveal === 'after' || (c.reveal === 'closed' && allClosed({ id: a.contest_id, closed: c.closed, open_at: c.open_at, close_at: c.close_at }));
}

/** Đúng/tổng từng câu hỏi (đã công bố đáp án, không đếm tự luận) từ mọi
 * lượt đã nộp của học sinh. "Đúng" = percent() đạt 100. */
export function questionResults(userId) {
  const res = new Map();
  for (const a of all("SELECT a.*, s.content, s.answers, s.contest_id FROM attempts a JOIN sets s ON s.id=a.set_id WHERE a.user_id=? AND a.submitted IS NOT NULL AND a.kind IN('contest','practice','daily') ORDER BY a.submitted DESC", userId)) {
    if (!revealedAttempt(a)) continue;
    const keys = J(a.answers), sv = J(a.saved), inSet = new Set(J(a.ord).q);
    for (const q of J(a.content)) {
      if (q.type === 'essay' || !inSet.has(q.id)) continue;
      const r = res.get(q.id) || { correct: 0, total: 0 };
      r.total += 1;
      if (percent(q, keys[q.id], sv[q.id]) >= 100) r.correct += 1;
      res.set(q.id, r);
    }
  }
  return res;
}

/** 1–3 yêu cầu yếu nhất (cần ≥5 câu đã làm mỗi yêu cầu), kèm đúng/tổng.
 * Trả [] khi chưa có bảng bản đồ kiến thức hoặc chưa đủ dữ liệu. */
export function weakTopics(userId, limit = 3) {
  if (!one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='k_links'") || !one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='k_reqs'")) return [];
  const res = questionResults(userId);
  if (!res.size) return [];
  const byReq = new Map();
  for (const l of all("SELECT req_id, item_id FROM k_links WHERE kind='question'")) {
    const r = res.get(l.item_id); if (!r) continue;
    const agg = byReq.get(l.req_id) || { correct: 0, total: 0 };
    agg.correct += r.correct; agg.total += r.total;
    byReq.set(l.req_id, agg);
  }
  const subj = new Map(all('SELECT id, name FROM subjects').map(s => [s.id, s.name]));
  return all('SELECT r.id, r.name, t.subject_id, t.grade FROM k_reqs r JOIN k_topics t ON t.id=r.topic_id')
    .filter(r => (byReq.get(r.id)?.total || 0) >= 5)
    .map(r => ({ req_id: r.id, name: r.name, subject: subj.get(r.subject_id) || '', grade: r.grade, correct: byReq.get(r.id).correct, total: byReq.get(r.id).total }))
    .sort((a, b) => (a.correct / a.total) - (b.correct / b.total) || b.total - a.total)
    .slice(0, limit);
}

/** Tạo bộ luyện (kind 'practice', tối đa 10 câu) cho một yêu cầu: ưu tiên
 * câu từng làm sai, rồi câu chưa làm, rồi câu đã làm đúng. Không lấy câu
 * từ đề đang/sắp thi, không lấy tự luận, không lấy câu thiếu đáp án. */
export function practiceSetForReq(userId, reqId) {
  if (!one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='k_links'")) throw new E('Bản đồ kiến thức chưa sẵn sàng.');
  const req = one('SELECT r.id, r.name, t.subject_id, t.grade FROM k_reqs r JOIN k_topics t ON t.id=r.topic_id WHERE r.id=?', reqId);
  if (!req) throw new E('Không tìm thấy chủ đề.');
  const links = all("SELECT item_id FROM k_links WHERE kind='question' AND req_id=?", reqId).map(r => r.item_id);
  if (!links.length) throw new E('Chủ đề này chưa gắn câu hỏi nào.');
  const busy = new Set(all("SELECT DISTINCT s.exam_id FROM sets s JOIN contests c ON c.id=s.contest_id WHERE s.exam_id IS NOT NULL AND c.closed IS NULL AND (c.close_at IS NULL OR c.close_at>?)", now()).map(r => r.exam_id));
  const res = questionResults(userId);
  const seen = new Set(), qs = [];
  for (const e of all("SELECT id, questions FROM exams WHERE status='ready' AND deleted IS NULL")) {
    if (busy.has(e.id)) continue;
    for (const q of J(e.questions)) {
      if (!links.includes(q.id) || seen.has(q.id) || q.type === 'essay' || problems(q).length) continue;
      seen.add(q.id); qs.push(q);
    }
  }
  const rank = q => { const r = res.get(q.id); return !r ? 1 : (r.correct < r.total ? 0 : 2); };
  qs.sort((a, b) => rank(a) - rank(b));
  let picked = qs.slice(0, 10);
  const br = branches(picked);
  if (br.length === 2) { // chỉ giữ một nhánh để begin() không đòi chọn nhánh
    const keep = picked.filter(q => q.branch === 'ICT').length >= picked.filter(q => q.branch === 'CS').length ? 'ICT' : 'CS';
    picked = picked.filter(q => q.branch === 'common' || q.branch === keep);
  }
  if (!picked.length) throw new E('Chủ đề này chưa có câu để luyện.');
  const groups = dailyGroups(picked);
  const { content, keys } = split(picked);
  const id = uid();
  run('INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos,shuffle) VALUES(?,?,?,?,?,?,?,?,?,?,?,0)', id, null, null, 0, 'Luyện: ' + req.name, req.subject_id, DAILY_PRACTICE_MIN, JSON.stringify(content), JSON.stringify(keys), JSON.stringify(groups), 0);
  return { set_id: id, count: picked.length, title: 'Luyện: ' + req.name };
}

/** Top 5 lớp hôm nay + hạng của em (lớp chính = lớp tham gia gần nhất). */
export function todayTop5(userId) {
  const cls = primaryClassOf(userId);
  if (!cls) return null;
  const today = vnDay();
  const scores = new Map(all("SELECT a.user_id, coalesce(sum(a.score),0) pts FROM attempts a JOIN daily_sets ds ON ds.set_id=a.set_id JOIN members m ON m.user_id=a.user_id AND m.class_id=? AND m.status='active' WHERE a.kind='daily' AND a.submitted IS NOT NULL AND ds.day=? GROUP BY a.user_id", cls.id, today).map(r => [r.user_id, r.pts]));
  const rows = all("SELECT u.id, u.name FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' AND u.role='student'", cls.id)
    .map(m => ({ id: m.id, name: m.name, points: scores.get(m.id) || 0 }));
  rows.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name, 'vi'));
  const rankOf = p => 1 + rows.filter(r => r.points > p).length;
  const self = rows.find(r => r.id === userId);
  return { class_id: cls.id, class_name: cls.name, top: rows.slice(0, 5).map(r => ({ name: r.name, points: r.points, rank: rankOf(r.points) })), selfRank: self ? rankOf(self.points) : null, selfPoints: self ? self.points : 0, total: rows.length };
}

/** Lịch tháng theo đề hôm nay: done/doing/missed/none/future + từng bộ đề. */
export function todayCalendar(userId) {
  const today = vnDay(), month = today.slice(0, 7);
  const [y, m] = today.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const grades = studentGrades(userId);
  const days = [];
  if (!grades.length) return { month, days };
  const sets = all(`SELECT ds.day, ds.set_id, s.title, s.content, sub.name subject FROM daily_sets ds JOIN sets s ON s.id=ds.set_id JOIN subjects sub ON sub.id=ds.subject_id WHERE ds.day LIKE ? AND ds.grade IN (${grades.map(() => '?').join(',')}) ORDER BY ds.day, sub.name`, month + '-%', ...grades);
  const att = sets.length ? all(`SELECT set_id, id, submitted, score FROM attempts WHERE user_id=? AND kind='daily' AND set_id IN (${sets.map(() => '?').join(',')})`, userId, ...sets.map(s => s.set_id)) : [];
  const bySet = new Map(att.map(a => [a.set_id, a]));
  const byDay = new Map();
  for (const s of sets) {
    const a = bySet.get(s.set_id);
    const st = a?.submitted ? 'done' : a ? 'doing' : 'todo';
    const br = branches(J(s.content));
    const list = byDay.get(s.day) || [];
    list.push({ set_id: s.set_id, subject: s.subject, title: s.title, status: st, score: a?.submitted ? a.score : null, attempt_id: a?.id || null, branches: br.length === 2 ? br : [] });
    byDay.set(s.day, list);
  }
  for (let d = 1; d <= last; d++) {
    const day = `${month}-${String(d).padStart(2, '0')}`;
    const list = byDay.get(day) || [];
    const state = !list.length ? 'none' : day > today ? 'future' : day === today ? (list.every(s => s.status === 'done') ? 'done' : list.some(s => s.status === 'doing') ? 'doing' : 'today') : list.every(s => s.status === 'done') ? 'done' : list.some(s => s.status === 'doing') ? 'doing' : 'missed';
    days.push({ day, state, sets: list });
  }
  return { month, days };
}

/** Việc nên làm bây giờ — đúng một việc, theo thứ tự ưu tiên của spec.
 * (Bỏ "Đề hôm nay" 28/12: không còn nhánh 'daily'.) */
function nextActionFor(u, h, grades) {
  const open = openAttempt(u.id);
  if (open) return { kind: 'doing', label: 'Tiếp tục làm bài', title: open.title, sub: (KIND_LABEL[open.kind] || 'Bài đang làm dở') + ` · đã làm ${open.answered}/${open.total} câu`, href: '#/lam-bai/' + open.attempt_id, attempt_id: open.attempt_id };
  const oc = (h.contests || []).find(c => c.state === 'open' && ((c.mine?.done || 0) < (c.sets?.length || 1) || (c.attemptsLeft ?? 1) > 0)); // --- Mở đề (28/12): bài đã nộp đủ bộ đề nhưng còn lượt vẫn là việc tiếp theo được. ---
  if (oc) return oc.mine?.doing
    ? { kind: 'doing', label: 'Tiếp tục làm bài', title: oc.title, sub: 'Bài được giao · đang làm dở', href: '#/lam-bai/' + oc.mine.doing, attempt_id: oc.mine.doing }
    : { kind: 'contest', label: 'Làm bài được giao', title: oc.title, sub: 'Kỳ thi đang mở', href: '#/vao-thi/' + oc.code };
  const t = now(), soon = t + 24 * 3600e3, dues = [];
  for (const c of h.contests || []) { const cl = c.my_close ?? c.close_at; if (cl && cl > t && cl <= soon) dues.push({ title: c.title, at: cl, href: '#/vao-thi/' + c.code, label: 'Làm bài sắp hết hạn' }); }
  for (const e of h.essays || []) { if (e.due && e.due > t && e.due <= soon) dues.push({ title: e.title, at: e.due, href: '#/tu-luan/' + e.id, label: 'Làm bài tự luận sắp hết hạn' }); }
  dues.sort((a, b) => a.at - b.at);
  if (dues.length) return { kind: 'due', label: dues[0].label, title: dues[0].title, sub: 'Hạn nộp ' + new Date(dues[0].at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), href: dues[0].href };
  if ((h.due || 0) > 0) return { kind: 'review', label: 'Ôn câu sai đến hạn', title: `${h.due} câu đến hạn ôn`, sub: 'Ôn lại để giữ chuỗi học tập', href: '#/so-cau-sai', count: h.due };
  return { kind: 'done', label: 'Hôm nay em đã xong việc', title: grades.length ? 'Hôm nay em đã xong việc' : 'Em chưa vào lớp nào', sub: grades.length ? 'Muốn luyện thêm thì mở Luyện đề.' : 'Nhập mã lớp giáo viên gửi để nhận bài.', href: grades.length ? '#/luyen-de' : '#/lop-hoc', noClass: !grades.length };
}

/** Nội dung cần học tiếp: bài đang làm dở → học liệu mở gần nhất → kết quả gần nhất. */
function continueLearningFor(u, h) {
  const open = openAttempt(u.id);
  if (open) return { kind: 'attempt', title: open.title, sub: `${KIND_LABEL[open.kind] || ''} · đã làm ${open.answered}/${open.total} câu`, href: '#/lam-bai/' + open.attempt_id, progress: open.total ? open.answered / open.total : 0 };
  const m = one('SELECT m.id, m.title FROM golden_reads gr JOIN materials m ON m.id=gr.material_id WHERE gr.user_id=? AND m.deleted IS NULL ORDER BY gr.first_at DESC LIMIT 1', u.id);
  if (m) return { kind: 'material', title: m.title, sub: 'Học liệu đã mở gần nhất', href: '#/tai-lieu/' + m.id, progress: null };
  const r = (h.results || [])[0];
  if (r) return { kind: 'result', title: r.title, sub: r.score !== null && r.score !== undefined ? `Điểm ${r.score}` : 'Đã nộp bài', href: '#/ket-qua/' + r.id, progress: null };
  return null;
}

/** Toàn bộ dữ liệu trang Hôm nay của học sinh (trừ số chuỗi — client gọi
 * action `streak` riêng để số ở mọi trang giống hệt nhau). */
export function todayData(u, h) {
  const today = vnDay();
  const grades = studentGrades(u.id);
  const ed = getExamDate();
  const daysLeft = ed.date ? diffDays(ed.date, today) : null;
  const exam = ed.date && daysLeft !== null && daysLeft >= 0 ? { date: ed.date, official: ed.official, daysLeft } : null;
  const readIds = new Set(all('SELECT material_id FROM golden_reads WHERE user_id=?', u.id).map(r => r.material_id));
  const mats = h.materials || [];
  const assignedN = (h.contests || []).length + (h.essays || []).length;
  const unfinishedN = (h.contests || []).filter(c => (c.mine?.done || 0) < (c.sets?.length || 1)).length + (h.essays || []).length;
  const checklist = [
    { key: 'assigned', label: 'Bài được giao', done: unfinishedN === 0, hint: assignedN ? (unfinishedN ? `${unfinishedN} bài chưa làm xong` : `${assignedN} bài đã nộp, còn lượt làm lại`) : 'Chưa có bài được giao', href: '#/ky-thi' }, // --- Mở đề (28/12): mục "Bài được giao" thành link tới #/ky-thi; số đếm chỉ tính bài chưa làm xong, bài đã nộp còn lượt không bị tính là chưa xong. ---
    { key: 'review', label: 'Ôn câu sai đến hạn', done: !(h.due > 0), hint: h.due > 0 ? `${h.due} câu đến hạn` : 'Không có câu nào đến hạn' },
    { key: 'materials', label: 'Học liệu mới', done: mats.length === 0 || mats.every(m => readIds.has(m.id)), hint: mats.length ? `${mats.filter(m => !readIds.has(m.id)).length} học liệu chưa xem` : 'Chưa có học liệu mới' },
  ];
  return {
    day: today, weekday: vnWeekday(today), date: today.split('-').reverse().join('/'),
    exam, nextAction: nextActionFor(u, h, grades), checklist,
    assigned: h.contests || [], // --- Mở đề (28/12): danh sách đầy đủ bài đang mở (đã sắp xếp, kèm mine + attemptsLeft) để trang Hôm nay vẽ mục "Bài được giao (N)". ---
    calendar: todayCalendar(u.id), weakTopics: weakTopics(u.id),
    continueLearning: continueLearningFor(u, h), classTop5: todayTop5(u.id),
    classes: (h.classes || []).filter(c => c.id).map(c => ({ id: c.id, name: c.name })),
    myProjects: myProjects(u),
  };
}

/* ---------- Thẻ dự án trên trang Hôm nay (mục 2, 28/12) ----------
 * Chỉ dự án của chính học sinh: em đang là thành viên lớp (members status
 * 'active') VÀ đã vào một nhóm của dự án (collab_members). Học sinh chưa
 * vào nhóm nào của một dự án thì KHÔNG có thẻ cho dự án đó (vẫn mở được qua
 * thẻ "Dự án & Hỏi đáp" / "Tất cả dự án"). Rời lớp hoặc chuyển nhóm thì
 * mất thẻ ngay (cùng quy tắc chặn canGroup/mục 10: kiểm tra ở máy chủ,
 * không chỉ ẩn giao diện).
 * - "Hạn gần nhất" = sớm nhất trong: hạn dự án (collab_projects.due) và hạn
 *   các mốc chưa xong (collab_milestones.due, done=0). Việc KHÔNG có hạn
 *   (bảng collab_tasks không có cột due) nên không đóng góp hạn. Dự án không
 *   có hạn nào → due=null, xếp cuối (trong nhóm chưa có hạn thì dự án tạo
 *   sau lên trước).
 * - "Việc của em" = việc giao cho em (assignee) trong nhóm của em, chưa xong
 *   (status != 'done'), xếp theo ngày tạo cũ nhất trước (việc không có hạn
 *   nên không xếp theo hạn); trả số lượng + tên tối đa 2 việc, và tổng số
 *   việc được giao để giao diện phân biệt "đã xong hết" với "chưa được giao
 *   việc nào".
 * - Xếp theo hạn gần nhất trước, tối đa 3 thẻ. */
export function myProjects(u) {
  if (u.role !== 'student') return [];
  const rows = all(`SELECT p.id, p.title, p.due, p.created, c.name class_name, g.id group_id, g.name group_name
    FROM collab_projects p JOIN classes c ON c.id=p.class_id
    JOIN members m ON m.class_id=c.id AND m.user_id=? AND m.status='active'
    JOIN collab_groups g ON g.project_id=p.id
    JOIN collab_members cm ON cm.group_id=g.id AND cm.user_id=?
    ORDER BY p.created DESC, g.created ASC`, u.id, u.id);
  const seen = new Set();
  const out = [];
  for (const p of rows) {
    if (seen.has(p.id)) continue; // phòng khi một em ở hai nhóm của cùng dự án
    seen.add(p.id);
    const msDue = one('SELECT min(due) d FROM collab_milestones WHERE project_id=? AND done=0 AND due IS NOT NULL', p.id)?.d ?? null;
    const due = [p.due, msDue].filter(v => v !== null && v !== undefined).sort((a, b) => a - b)[0] ?? null;
    const mine = all("SELECT title FROM collab_tasks WHERE group_id=? AND assignee=? AND status!='done' ORDER BY created ASC", p.group_id, u.id);
    const total = one('SELECT count(*) n FROM collab_tasks WHERE group_id=? AND assignee=?', p.group_id, u.id).n;
    out.push({ id: p.id, title: p.title, class_name: p.class_name, group_id: p.group_id, group_name: p.group_name, due, created: p.created, tasks: { count: mine.length, total, titles: mine.slice(0, 2).map(t => t.title) } });
  }
  out.sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || b.created - a.created);
  return out.slice(0, 3).map(({ created, ...rest }) => rest);
}

/* ================= Bảng Chăm học (phần 4) =================
 * Hai bảng, tính trên máy chủ từ dữ liệu gốc, đệm 60 giây (RANK_CACHE):
 *  - "Làm đề": tổng điểm Đề hôm nay (kind 'daily') theo ngày của bộ đề
 *    (daily_sets.day — nộp sau nửa đêm vẫn tính cho ngày bắt đầu).
 *  - "Chăm học": tổng điểm tích lũy trong sổ điểm golden_ledger. Bảng này
 *    chỉ hiện khi sổ điểm đã có dòng (Bảng vàng sẵn sàng) và chưa bị tắt
 *    toàn cục; không tự tính điểm tích lũy riêng.
 * Kỳ: Hôm nay | Tuần này (T2–CN) | Tháng này | Học kỳ (HK1 01/09–31/01,
 * HK2 01/02–31/08 của năm học chứa ngày hiện tại). Phạm vi: lớp (mặc
 * định) | khối | toàn trường. Xếp hạng: điểm cao hơn trước, bằng điểm thì
 * số ngày làm nhiều hơn trước, vẫn bằng thì đồng hạng; KHÔNG xét tốc độ.
 * Riêng tư: trong lớp hiện họ tên; ngoài lớp hiện biệt danh hoặc
 * "Học sinh lớp N". Học sinh tắt được (bảng rank_hidden) nhưng vẫn thấy
 * hạng của mình; giáo viên tắt được cho cả lớp bằng classes.show_rank.
 * Người đứng cuối duy nhất không hiện trong danh sách (khi ≤ 20 em).
 * Danh sách chỉ hiện 20 hạng đầu + hạng của chính em kèm 2 bạn liền trên.
 * Giáo viên, quản trị viên, bài làm thử không vào bảng (chỉ kind 'daily'
 * hoặc sổ điểm Bảng vàng mới được tính). API không trả tên đăng nhập,
 * email, mã nội bộ — chỉ tên hiển thị, ảnh đại diện mẫu, điểm, số ngày. */

run(`CREATE TABLE IF NOT EXISTS rank_hidden(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, at INTEGER)`);

const RANK_CACHE = new Map(); // key → {at, v}; đệm 60 giây, bỏ khi nộp đề hôm nay
export function bustRankCache() { RANK_CACHE.clear(); }

/** Kỳ → khoảng ngày [from, to] + kỳ trước (để tính tăng/giảm hạng) + nhãn. */
export function periodRange(period, refDay = vnDay()) {
  const p = ['day', 'week', 'month', 'semester'].includes(period) ? period : 'week';
  const y = +refDay.slice(0, 4), m = +refDay.slice(5, 7);
  const firstOf = (yy, mm0) => new Date(Date.UTC(yy, mm0, 1)).toISOString().slice(0, 10); // mm0: tháng 0-based
  const dmy = d => d.split('-').reverse().join('/');
  if (p === 'day') return { period: p, from: refDay, to: refDay, prevFrom: addDays(refDay, -1), prevTo: addDays(refDay, -1), label: 'Hôm nay · ' + dmy(refDay) };
  if (p === 'week') {
    const from = weekMonday(refDay);
    return { period: p, from, to: addDays(from, 6), prevFrom: addDays(from, -7), prevTo: addDays(from, -1), label: 'Tuần này · ' + dmy(from) + ' – ' + dmy(addDays(from, 6)) };
  }
  if (p === 'month') {
    const from = firstOf(y, m - 1), to = addDays(firstOf(y, m), -1);
    return { period: p, from, to, prevFrom: firstOf(y, m - 2), prevTo: addDays(from, -1), label: `Tháng ${m}/${y}` };
  }
  // Học kỳ: HK1 01/09–31/01, HK2 01/02–31/08 của năm học chứa ngày hiện tại.
  let from, to, prevFrom, prevTo, label;
  if (m >= 9) { from = `${y}-09-01`; to = `${y + 1}-01-31`; prevFrom = `${y}-02-01`; prevTo = `${y}-08-31`; label = `Học kỳ 1 · ${y}–${y + 1}`; }
  else if (m === 1) { from = `${y - 1}-09-01`; to = `${y}-01-31`; prevFrom = `${y - 1}-02-01`; prevTo = `${y - 1}-08-31`; label = `Học kỳ 1 · ${y - 1}–${y}`; }
  else { from = `${y}-02-01`; to = `${y}-08-31`; prevFrom = `${y - 1}-09-01`; prevTo = `${y}-01-31`; label = `Học kỳ 2 · ${y - 1}–${y}`; }
  return { period: p, from, to, prevFrom, prevTo, label };
}

/** Lớp chính của học sinh: lớp đang học, mới tham gia nhất. */
export function primaryClassOf(userId) {
  return one("SELECT c.* FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.archived=0 ORDER BY m.joined DESC LIMIT 1", userId);
}

/** Học sinh a đứng trên b khi điểm cao hơn, hoặc bằng điểm mà làm nhiều ngày hơn. */
const rankBetter = (a, b) => a.pts > b.pts || (a.pts === b.pts && a.days > b.days);
/** Xếp hạng từ danh sách điểm: hạng = 1 + số người đứng trên (1, 2, 2, 4). */
function rankRows(rows) {
  const sorted = [...rows].sort((a, b) => b.pts - a.pts || b.days - a.days || String(a.user_id).localeCompare(String(b.user_id)));
  return sorted.map(r => ({ ...r, rank: 1 + sorted.filter(x => rankBetter(x, r)).length }));
}

/** Phạm vi xem: giáo viên chỉ xem lớp mình phụ trách (chỉ phạm vi lớp);
 * quản trị xem mọi lớp (chỉ xem, không vào bảng) — bảng Chăm học là tab
 * trong #/bang-vang cho cả 3 vai trò (ĐỢT 1 lỗi 2, 28/12). */
function scopeOf(u, scope, classId) {
  if (u.role === 'teacher') {
    const mine = all('SELECT id, name, grade FROM classes WHERE teacher_id=? AND archived=0 ORDER BY created', u.id);
    if (!mine.length) return { scope: 'class', classes: [], classId: null };
    const sel = mine.find(c => c.id === classId) || mine[0];
    return { scope: 'class', classes: mine, classId: sel.id, className: sel.name, grade: sel.grade, label: 'Lớp ' + sel.name };
  }
  if (u.role === 'admin') {
    const mine = all('SELECT id, name, grade FROM classes WHERE archived=0 ORDER BY created');
    if (!mine.length) return { scope: 'class', classes: [], classId: null };
    const sel = mine.find(c => c.id === classId) || mine[0];
    return { scope: 'class', classes: mine, classId: sel.id, className: sel.name, grade: sel.grade, label: 'Lớp ' + sel.name };
  }
  const sc = ['class', 'grade', 'school'].includes(scope) ? scope : 'class';
  if (sc === 'school') return { scope: 'school', classId: null, grade: null, label: 'Toàn trường' };
  const pc = primaryClassOf(u.id);
  if (sc === 'grade') {
    if (!pc) return { scope: 'grade', classId: null, grade: null, label: 'Khối của em', noClass: true };
    return { scope: 'grade', classId: null, grade: pc.grade, label: 'Khối ' + pc.grade };
  }
  let cls = null;
  if (classId) cls = one("SELECT c.* FROM classes c JOIN members m ON m.class_id=c.id WHERE c.id=? AND m.user_id=? AND m.status='active' AND c.archived=0", classId, u.id);
  cls = cls || pc;
  if (!cls) return { scope: 'class', classId: null, grade: null, label: 'Lớp của em', noClass: true };
  return { scope: 'class', classId: cls.id, className: cls.name, grade: cls.grade, label: 'Lớp ' + cls.name, showRank: cls.show_rank };
}

function populationIds(sc) {
  if (sc.scope === 'school') return all("SELECT id FROM users WHERE role='student' AND status<>'deleted'").map(r => r.id); /* --- Xóa người dùng (tính năng 5): tài khoản đã xóa không lên bảng xếp hạng. --- */
  if (sc.scope === 'grade') return all("SELECT DISTINCT m.user_id id FROM members m JOIN classes c ON c.id=m.class_id JOIN users u ON u.id=m.user_id WHERE c.grade=? AND c.archived=0 AND m.status='active' AND u.role='student'", sc.grade).map(r => r.id);
  if (!sc.classId) return [];
  return all("SELECT u.id FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' AND u.role='student'", sc.classId).map(r => r.id);
}

/** Điểm + số ngày làm trong khoảng: Làm đề tính theo ngày của bộ đề (ds.day),
 * Chăm học tính theo sổ điểm Bảng vàng (ngày có điểm > 0 mới tính là một ngày). */
function boardPoints(board, from, to, ids) {
  if (!ids.length) return [];
  const ph = ids.map(() => '?').join(',');
  if (board === 'daily') {
    return all(`SELECT a.user_id, coalesce(sum(a.score),0) pts, count(DISTINCT ds.day) days FROM attempts a JOIN daily_sets ds ON ds.set_id=a.set_id WHERE a.kind='daily' AND a.submitted IS NOT NULL AND a.score IS NOT NULL AND ds.day>=? AND ds.day<=? AND a.user_id IN (${ph}) GROUP BY a.user_id`, from, to, ...ids);
  }
  return all(`SELECT user_id, coalesce(sum(points),0) pts, count(DISTINCT CASE WHEN points>0 THEN day END) days FROM golden_ledger WHERE day>=? AND day<=? AND user_id IN (${ph}) GROUP BY user_id HAVING sum(points)>0`, from, to, ...ids);
}

/** Học sinh bị ẩn khỏi bảng: tự tắt (rank_hidden); với bảng Chăm học thì
 * thêm lớp đã tắt Bảng vàng (golden_class_off). Riêng hạng của mình thì
 * người bị ẩn vẫn thấy (tính riêng ở rankData). */
function hiddenIds(ids, board) {
  const out = new Set();
  if (!ids.length) return out;
  const ph = ids.map(() => '?').join(',');
  for (const r of all(`SELECT user_id FROM rank_hidden WHERE user_id IN (${ph})`, ...ids)) out.add(r.user_id);
  if (board === 'golden') {
    for (const r of all(`SELECT DISTINCT m.user_id FROM members m JOIN golden_class_off o ON o.class_id=m.class_id WHERE m.status='active' AND m.user_id IN (${ph})`, ...ids)) out.add(r.user_id);
  }
  return out;
}

/** Khối của từng học sinh (lớp mới tham gia nhất) — để hiện "Học sinh lớp N". */
function gradesOf(ids) {
  const map = new Map();
  if (!ids.length) return map;
  const ph = ids.map(() => '?').join(',');
  for (const r of all(`SELECT m.user_id, c.grade FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id IN (${ph}) AND m.status='active' AND c.archived=0 ORDER BY m.joined DESC`, ...ids)) {
    if (!map.has(r.user_id)) map.set(r.user_id, r.grade);
  }
  return map;
}

/** Hồ sơ Bảng vàng chỉ để đọc (không tạo mới khi xem bảng). */
function profileOf(userId) {
  return one('SELECT nickname, avatar FROM golden_profiles WHERE user_id=?', userId) || {};
}

/** Toàn bộ dữ liệu bảng Chăm học cho người xem u (tab trong #/bang-vang). */
export function rankData(u, d = {}) {
  if (u.role !== 'student' && u.role !== 'teacher' && u.role !== 'admin') throw new E('Bảng Chăm học dành cho học sinh, giáo viên và quản trị.', 403);
  const board = d.board === 'golden' ? 'golden' : 'daily';
  const range = periodRange(d.period);
  const sc = scopeOf(u, d.scope, d.class_id);
  const goldenReady = !!one('SELECT 1 FROM golden_ledger LIMIT 1');
  const goldenAvailable = goldenReady && !globalPublicOff(); // độc lập với board đang xem: client cần biết để ẩn/hiện tab Chăm học
  const base = {
    board, goldenAvailable, period: range.period, periodLabel: range.label,
    scope: sc.scope, classId: sc.classId || null, className: sc.className || null,
    grade: sc.grade ?? null, classes: sc.classes || null,
    optOut: !!one('SELECT 1 FROM rank_hidden WHERE user_id=?', u.id),
    notice: null, total: 0, podium: [], list: [], me: null, above: [],
  };
  if ((u.role === 'teacher' || u.role === 'admin') && !sc.classId) return { ...base, notice: u.role === 'admin' ? 'Chưa có lớp nào để xem bảng xếp hạng.' : 'Thầy/cô chưa có lớp nào để xem bảng xếp hạng.' };
  if (u.role === 'student' && sc.noClass && sc.scope !== 'school') return { ...base, notice: 'Em chưa vào lớp nào nên chưa có bảng lớp/khối. Vào lớp bằng mã lớp rồi quay lại nhé.' };
  if (board === 'golden' && !goldenAvailable) return { ...base, notice: goldenReady ? 'Bảng vàng đang tắt công khai nên bảng Chăm học tạm ẩn.' : 'Bảng vàng chưa sẵn sàng nên bảng Chăm học tạm ẩn.' };

  const ids = populationIds(sc);
  const key = [board, range.period, sc.scope, sc.classId || sc.grade || 'school', range.from, range.to].join('|');
  const hit = RANK_CACHE.get(key);
  let raw;
  if (hit && now() - hit.at < 60000) raw = hit.v;
  else {
    raw = { cur: boardPoints(board, range.from, range.to, ids), prev: boardPoints(board, range.prevFrom, range.prevTo, ids) };
    RANK_CACHE.set(key, { at: now(), v: raw });
  }
  const hidden = hiddenIds(ids, board);
  const visCur = rankRows(raw.cur.filter(r => !hidden.has(r.user_id)));
  const visPrev = rankRows(raw.prev.filter(r => !hidden.has(r.user_id)));
  const prevRank = new Map(visPrev.map(r => [r.user_id, r.rank]));
  for (const r of visCur) { const pr = prevRank.get(r.user_id); r.move = pr == null ? 'new' : pr - r.rank; }

  // Vị trí của em: tính cả khi em đã tắt hiển thị (chỉ mình em thấy hạng này).
  let me = null;
  if (u.role === 'student') {
    const selfRow = raw.cur.find(r => r.user_id === u.id);
    if (selfRow) {
      const selfRank = 1 + visCur.filter(r => rankBetter(r, selfRow)).length;
      const higherPts = visCur.filter(r => r.pts > selfRow.pts).map(r => r.pts);
      const toNext = higherPts.length ? Math.min(...higherPts) - selfRow.pts : null;
      let toNextDays = null;
      if (toNext === null) {
        const moreDays = visCur.filter(r => r.pts === selfRow.pts && r.days > selfRow.days).map(r => r.days);
        if (moreDays.length) toNextDays = Math.min(...moreDays) - selfRow.days;
      }
      const pr = prevRank.get(u.id);
      me = { rank: selfRank, points: selfRow.pts, days: selfRow.days, move: pr == null ? 'new' : pr - selfRank, toNext, toNextDays, visible: !hidden.has(u.id) };
    } else {
      me = { rank: null, points: 0, days: 0, move: 'new', toNext: null, toNextDays: null, visible: !hidden.has(u.id) };
    }
  }

  // Giáo viên tắt bảng cho cả lớp (show_rank = 0): học sinh không xem được
  // danh sách lớp, nhưng vẫn thấy hạng của mình.
  if (u.role === 'student' && sc.scope === 'class' && sc.showRank === 0) {
    return { ...base, me, notice: 'Giáo viên đã tắt bảng xếp hạng cho lớp này.' };
  }

  // Người đứng cuối duy nhất không hiện trong danh sách (khi ≤ 20 em thì
  // danh sách hiện hết nên mới cần bỏ; trên 20 em thì top 20 vốn đã không
  // chứa người cuối). Hạng của chính em vẫn hiện ở cột "Vị trí của em".
  let shown = visCur;
  if (visCur.length > 3) {
    const lastRank = visCur[visCur.length - 1].rank;
    if (visCur.filter(r => r.rank === lastRank).length === 1) shown = visCur.slice(0, -1);
  }
  const displayed = shown.slice(0, 20);
  const podium = displayed.length >= 3 ? displayed.slice(0, 3) : [];
  const listRows = podium.length ? displayed.slice(3) : displayed;

  // Tên hiển thị: trong lớp của người xem thì họ tên thật, ngoài lớp thì
  // biệt danh hoặc "Học sinh lớp N". Ảnh đại diện mẫu của Bảng vàng.
  const viewerClassId = u.role === 'teacher' ? sc.classId : (sc.scope === 'class' ? sc.classId : primaryClassOf(u.id)?.id);
  const inClassSet = new Set(viewerClassId ? all('SELECT user_id FROM members WHERE class_id=? AND status=?', viewerClassId, 'active').map(r => r.user_id) : []);
  const gmap = gradesOf(ids);
  const nmap = new Map(ids.length ? all(`SELECT id, name FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).map(r => [r.id, r.name]) : []);
  const toRow = r => {
    const inClass = inClassSet.has(r.user_id);
    const prof = profileOf(r.user_id);
    const name = inClass ? (nmap.get(r.user_id) || 'Học sinh') : (prof.nickname || (gmap.get(r.user_id) ? `Học sinh lớp ${gmap.get(r.user_id)}` : 'Học sinh'));
    return { rank: r.rank, name, avatar: prof.avatar || 'ca-heo', points: r.pts, days: r.days, move: r.move, inClass, self: r.user_id === u.id };
  };

  // 2 bạn liền trên (chỉ khi em không nằm trong 20 hạng hiển thị).
  let above = [];
  if (u.role === 'student' && me?.rank) {
    const selfRow = raw.cur.find(r => r.user_id === u.id);
    if (selfRow && !displayed.some(r => r.user_id === u.id)) {
      above = visCur.filter(r => rankBetter(r, selfRow)).slice(-2).map(toRow);
    }
  }

  return {
    ...base, total: visCur.length,
    podium: podium.map(toRow), list: listRows.map(toRow), me, above,
    notice: visCur.length === 0 ? (board === 'daily' ? 'Chưa có ai làm đề hôm nay trong kỳ này. Làm đề hôm nay để lên bảng nhé.' : 'Chưa có ai có điểm Bảng vàng trong kỳ này.') : null,
  };
}

/** Học sinh tự tắt/bật hiển thị tên mình trên bảng xếp hạng. */
export function rankOptOut(u, hidden) {
  if (hidden) run('INSERT OR REPLACE INTO rank_hidden(user_id, at) VALUES(?,?)', u.id, now());
  else run('DELETE FROM rank_hidden WHERE user_id=?', u.id);
  bustRankCache();
  return { hidden: !!hidden };
}

/* ================= Trang Hôm nay — giáo viên (phần 5; trang quản trị
 * "Đề hôm nay" đã bỏ 28/12) =================
 * teacherToday(u, h): h là payload API.home.fn(u) (kỳ thi đang mở, lớp, số
 * học sinh, tài khoản chờ duyệt của quản trị) — không tính lại logic kỳ thi
 * ở đây. Phạm vi: giáo viên chỉ thấy lớp mình phụ trách (kể cả danh sách
 * vắng); quản trị viên thấy mọi lớp chưa lưu trữ (như home).
 * - openContests: kỳ thi chưa đóng trong h.contests, kèm done/members/doing.
 * - essaysPending: bài tự luận đã có bài nộp mà chưa chấm hết (subs > graded).
 * - pending: học sinh xin vào lớp (members status pending) trong phạm vi.
 * - expiringToday: kỳ thi có giờ đóng hiệu dụng trong hôm nay (giờ riêng
 *   từng lớp, nếu không có thì giờ chung) + bài tự luận mở hết hạn hôm nay.
 * - absent: học sinh không có ngày học nào từ 5 ngày trở lên. Ngày học gần
 *   nhất = max(ngày trong streak_days nếu bảng có, ngày nộp bài
 *   contest/practice/daily); em chưa từng học thì tính từ ngày vào lớp.
 * - exam: ngày thi đếm ngược (quản trị sửa ngay trên trang Hôm nay). */
const hasTable = t => !!one("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", t);
export function teacherToday(u, h, pendingGradeTotal = null) {
  const today = vnDay();
  const isAdmin = u.role === 'admin';
  const start = dayStartMs(today), end = start + 864e5;
  const inToday = v => v !== null && v !== undefined && v >= start && v < end;
  const classes = all(`SELECT c.* FROM classes c WHERE c.archived=0 AND ${isAdmin ? '1=1' : 'c.teacher_id=?'} ORDER BY c.created`, ...(isAdmin ? [] : [u.id]));
  const classIds = classes.map(c => c.id);
  const openContests = (h.contests || []).map(c => ({ id: c.id, title: c.title, code: c.code, class_name: c.class_name, state: c.state, members: c.members, doing: c.doing, done: c.done, avg: c.avg, close_at: c.close_at, classes: (c.classes || []).map(x => ({ id: x.id, name: x.name, close_at: x.close_at, state: x.state })) }));
  const essays = all(`SELECT e.id,e.title,e.status,e.due,e.questions,k.name class_name,(SELECT count(*) FROM essay_subs WHERE essay_id=e.id AND submitted IS NOT NULL) subs,(SELECT count(*) FROM essay_subs WHERE essay_id=e.id AND graded=1) graded FROM essays e JOIN classes k ON k.id=e.class_id WHERE ${isAdmin ? '1=1' : 'e.owner=?'} AND e.status<>'draft' ORDER BY e.created DESC`, ...(isAdmin ? [] : [u.id]));
  /* --- Chờ chấm C: số bài tự luận chờ = subs − đã chấm đủ (hàm chung
   *  gradeStateOfEssay, không đếm graded=0 thô): pending = còn câu chưa có
   *  điểm; review = đã nhập đủ điểm, chỉ còn duyệt. Bài chờ duyệt vẫn cần
   *  giáo viên xử lý nên vẫn nằm trong số chờ. --- */
  const essaysPending = essays.map(e => {
    let pending = 0, review = 0;
    for (const sub of all('SELECT * FROM essay_subs WHERE essay_id=? AND submitted IS NOT NULL', e.id)) {
      const st = gradeStateOfEssay(sub, { questions: e.questions });
      if (st.state === 'pending') pending++;
      else if (st.state === 'review') review++;
    }
    return { id: e.id, title: e.title, status: e.status, due: e.due, class_name: e.class_name, subs: e.subs, graded: e.graded, pending: pending + review, pendingOnly: pending, review };
  }).filter(e => e.pending > 0); // bài đã duyệt rồi mở lại sửa (nháp mới) vẫn hiện chờ duyệt dù graded=1
  const pending = classIds.length ? all(`SELECT m.user_id,m.joined,x.name,c.id class_id,c.name class_name FROM members m JOIN users x ON x.id=m.user_id JOIN classes c ON c.id=m.class_id WHERE m.status='pending' AND c.id IN (${classIds.map(() => '?').join(',')}) ORDER BY m.joined`, ...classIds) : [];
  const expiringContests = openContests.filter(c => (c.classes?.length ? c.classes.some(x => inToday(x.close_at)) : inToday(c.close_at))).map(c => ({ id: c.id, title: c.title, class_name: c.class_name, close_at: c.classes?.length ? (c.classes.find(x => inToday(x.close_at))?.close_at ?? c.close_at) : c.close_at }));
  const expiringEssays = essays.filter(e => e.status === 'open' && inToday(e.due)).map(e => ({ id: e.id, title: e.title, class_name: e.class_name, due: e.due }));
  const absent = [];
  const neverLoggedIn = [];
  if (classIds.length) {
    const students = all(`SELECT m.user_id,m.class_id,m.joined,x.name,c.name class_name FROM members m JOIN users x ON x.id=m.user_id JOIN classes c ON c.id=m.class_id WHERE m.status='active' AND m.class_id IN (${classIds.map(() => '?').join(',')}) ORDER BY m.joined DESC`, ...classIds);
    const ids = [...new Set(students.map(s => s.user_id))];
    const last = new Map();
    const logged = new Set();
    if (ids.length) {
      const ph = ids.map(() => '?').join(',');
      if (hasTable('streak_days')) for (const r of all(`SELECT user_id,max(day) d FROM streak_days WHERE user_id IN (${ph}) GROUP BY user_id`, ...ids)) { last.set(r.user_id, r.d); logged.add(r.user_id); }
      for (const r of all(`SELECT user_id,submitted FROM attempts WHERE submitted IS NOT NULL AND kind IN ('contest','practice','daily') AND user_id IN (${ph})`, ...ids)) {
        const d = vnDay(r.submitted);
        if (!last.get(r.user_id) || d > last.get(r.user_id)) last.set(r.user_id, d);
        logged.add(r.user_id);
      }
      if (hasTable('sessions')) for (const r of all(`SELECT DISTINCT user_id FROM sessions WHERE user_id IN (${ph})`, ...ids)) logged.add(r.user_id);
      if (hasTable('activity_log')) for (const r of all(`SELECT DISTINCT user_id FROM activity_log WHERE user_id IN (${ph})`, ...ids)) logged.add(r.user_id);
    }
    const seen = new Set();
    for (const s of students) {
      if (seen.has(s.user_id)) continue; // một em học hai lớp: tính một lần theo lớp tham gia gần nhất
      seen.add(s.user_id);
      const lastDay = last.get(s.user_id) || null;
      if (!lastDay && !logged.has(s.user_id)) {
        neverLoggedIn.push({ user_id: s.user_id, name: s.name, class_id: s.class_id, class_name: s.class_name, joined: s.joined });
        continue;
      }
      const base = lastDay || vnDay(s.joined);
      const days = diffDays(today, base);
      if (days >= 5) absent.push({ user_id: s.user_id, name: s.name, class_id: s.class_id, class_name: s.class_name, days, last: lastDay });
    }
    absent.sort((a, b) => b.days - a.days || a.name.localeCompare(b.name, 'vi'));
    neverLoggedIn.sort((a, b) => String(a.class_name || '').localeCompare(String(b.class_name || ''), 'vi') || a.name.localeCompare(b.name, 'vi'));
  }
  return {
    day: today, weekday: vnWeekday(today), date: fmtDay(today),
    isAdmin, classes: classes.map(c => ({ id: c.id, name: c.name, grade: c.grade })),
    openContests, essaysPending, pendingGradeTotal: pendingGradeTotal ?? essaysPending.reduce((a, e) => a + (e.pending || 0), 0), pending, pendingUsers: isAdmin ? (h.pendingUsers || 0) : 0,
    expiringToday: { contests: expiringContests, essays: expiringEssays },
    absent,
    neverLoggedIn,
    exam: getExamDate(),
  };
}

/** Câu trong một đề kèm cờ "Dùng cho đề hôm nay" — trang quản trị đề hôm nay (phần 5). */
export function poolList(exam) {
  const inPool = new Set(all('SELECT qid FROM daily_pool WHERE exam_id=?', exam.id).map(r => r.qid));
  return {
    exam_id: exam.id, title: exam.title, subject_id: exam.subject_id, grade: exam.grade, status: exam.status,
    questions: (J(exam.questions) || []).map(q => ({
      id: q.id, type: q.type, text: q.text, branch: q.branch || 'common',
      inPool: inPool.has(q.id),
      usable: DAILY_TYPES.includes(q.type) && problems(q).length === 0,
      problems: DAILY_TYPES.includes(q.type) ? problems(q) : ['Đề hôm nay không dùng câu tự luận.'],
    })),
  };
}

/** Câu ứng viên để đổi vào bộ đề một ngày (kèm đáp án — giáo viên xem trước
 * câu ngân hàng). Trả về câu đầy đủ trừ mã đề chứa câu (_exam nội bộ). */
export function dailyCandidates(day, subjectId, grade) {
  return candidates(subjectId, grade, day).map(({ _exam, ...q }) => q);
}
