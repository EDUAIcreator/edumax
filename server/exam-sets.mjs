// Bộ đề (LÀM ĐỀ — Phần 6): gom nhiều đề thành một bộ, ví dụ "Đề chính thức 2025".
// Bảng exam_sets: items = [{exam_id, code}] — code là mã ngắn do giáo viên đặt
// (ví dụ "0503"), dùng để tìm và hiển thị rút gọn "Mã đề 0503".
import { all, one, run, uid, now } from './db.mjs';
import { E } from './auth.mjs';
import { finalScore } from './exam-config.mjs';

const J = s => JSON.parse(s || 'null');
export function migrateExamSets() {
  run(`CREATE TABLE IF NOT EXISTS exam_sets(id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, items TEXT NOT NULL, created INTEGER, updated INTEGER)`);
}
const bankOk = (u, e) => e.share === 'approved';
function validateItems(u, items) {
  if (!Array.isArray(items) || !items.length || items.length > 100) throw new E('Một bộ đề cần từ 1 đến 100 đề.');
  const codes = new Set();
  return items.map((it, i) => {
    const examId = String(it.exam_id || '');
    const e = one('SELECT * FROM exams WHERE id=? AND deleted IS NULL', examId);
    if (!e) throw new E(`Đề thứ ${i + 1} không tồn tại.`);
    if (e.owner !== u.id && u.role !== 'admin' && !bankOk(u, e)) throw new E(`Đề “${e.title}” không phải đề của bạn và chưa được duyệt vào ngân hàng chung.`);
    const code = String(it.code || '').trim().slice(0, 12);
    if (!code) throw new E(`Đề thứ ${i + 1} (“${e.title}”) chưa có mã đề.`);
    const key = code.toLowerCase();
    if (codes.has(key)) throw new E(`Mã đề “${code}” bị trùng trong bộ.`);
    codes.add(key);
    return { exam_id: examId, code };
  });
}
export function saveExamSet(u, d) {
  const title = String(d.title || '').trim();
  if (!title) throw new E('Vui lòng nhập tên bộ đề.');
  if (title.length > 120) throw new E('Tên bộ đề quá dài (tối đa 120 ký tự).');
  const items = validateItems(u, d.items);
  if (d.id) {
    const s = one('SELECT * FROM exam_sets WHERE id=?', d.id); if (!s) throw new E('Không tìm thấy bộ đề.');
    if (s.owner !== u.id && u.role !== 'admin') throw new E('Chỉ người tạo bộ đề mới sửa được.');
    run('UPDATE exam_sets SET title=?,items=?,updated=? WHERE id=?', title, JSON.stringify(items), now(), d.id);
    return { id: d.id };
  }
  const id = uid();
  run('INSERT INTO exam_sets(id,owner,title,items,created,updated) VALUES(?,?,?,?,?,?)', id, u.id, title, JSON.stringify(items), now(), now());
  return { id };
}
export function listExamSets(u) {
  const rows = u.role === 'admin'
    ? all('SELECT * FROM exam_sets ORDER BY updated DESC')
    : all('SELECT * FROM exam_sets WHERE owner=? ORDER BY updated DESC', u.id);
  return rows.map(r => ({ id: r.id, owner: r.owner, title: r.title, count: J(r.items).length, updated: r.updated }));
}
export function deleteExamSet(u, id) {
  const s = one('SELECT * FROM exam_sets WHERE id=?', id); if (!s) throw new E('Không tìm thấy bộ đề.');
  if (s.owner !== u.id && u.role !== 'admin') throw new E('Chỉ người tạo bộ đề mới xóa được.');
  run('DELETE FROM exam_sets WHERE id=?', id);
  return { ok: true };
}
/** Trạng thái từng đề trong bộ đối với người xem: chưa làm / đang làm / đã xong + điểm cao nhất. */
export function setDetail(u, setId, examId = null) {
  const s = one('SELECT * FROM exam_sets WHERE id=?', setId); if (!s) throw new E('Không tìm thấy bộ đề.');
  const items = J(s.items);
  const mine = u.role === 'student';
  const exams = new Map(all('SELECT id,title,subject_id,grade,duration,questions FROM exams WHERE deleted IS NULL').map(e => [e.id, e]));
  // Lượt làm của người xem trên từng đề (mọi kỳ thi + luyện tập).
  const atts = mine ? all(`SELECT a.set_id,a.user_id,a.kind,a.submitted,a.score,s2.exam_id FROM attempts a JOIN sets s2 ON s2.id=a.set_id WHERE a.user_id=?`, u.id) : [];
  const byExam = new Map();
  for (const a of atts) {
    const list = byExam.get(a.exam_id) || [];
    list.push(a); byExam.set(a.exam_id, list);
  }
  const out = items.map((it, i) => {
    const e = exams.get(it.exam_id);
    let state = 'todo', best = null, doing = null;
    if (mine && e) {
      const list = byExam.get(it.exam_id) || [];
      const done = list.filter(x => x.submitted !== null && x.submitted !== undefined);
      if (done.length) { state = 'done'; best = finalScore(done, 'best'); }
      const open = list.find(x => x.submitted === null || x.submitted === undefined);
      if (open) { state = state === 'done' ? 'done' : 'doing'; doing = open.set_id; }
    }
    return {
      ...it, n: i + 1,
      title: e?.title || '(đề đã xóa)', subject_id: e?.subject_id, grade: e?.grade,
      duration: e?.duration, count: e ? (J(e.questions) || []).length : 0,
      state, best, doing,
    };
  });
  let nav = null;
  if (examId) {
    const i = items.findIndex(it => it.exam_id === examId);
    if (i >= 0) nav = { i: i + 1, total: items.length, prev: i > 0 ? items[i - 1].exam_id : null, next: i < items.length - 1 ? items[i + 1].exam_id : null };
  }
  return { id: s.id, owner: s.owner, title: s.title, items: out, nav, mine };
}
