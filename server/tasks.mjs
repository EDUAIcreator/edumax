// Nhiệm vụ mỗi ngày (mục 3 đợt nâng cấp chuỗi học tập, 28/12).
//
// 3 nhiệm vụ nhỏ, mỗi việc 3–10 phút, chọn theo tình hình của em: bài sắp
// hết hạn, chủ đề yếu, câu cần ôn. Mọi con số do máy chủ tính từ hoạt động
// thật — KHÔNG nhận số do trình duyệt gửi, KHÔNG tự đánh dấu xong.
//
// - Nguồn nhiệm vụ (theo thứ tự ưu tiên): bài được giao sắp hết hạn
//   (kỳ thi / tự luận chưa nộp) → câu sai đến hạn → chủ đề yếu (bộ luyện
//   ≤10 câu qua practiceSetForReq) → Phòng code → luyện đề. "Đề hôm nay"
//   đã bỏ nên KHÔNG dùng làm nhiệm vụ. Đấu trường chưa có trong app nên
//   chưa có nhiệm vụ đấu trường (móc recordArenaMatch vẫn nằm ở streak).
// - Hoàn thành chỉ tính khi việc học thật xảy ra: bài đã nộp, ôn đủ câu
//   sai đến hạn (theo mistakeDays của streak — cùng luật tính chuỗi mục 1),
//   bài luyện có câu thuộc chủ đề yếu đã nộp, bài Phòng code đã giải.
//   Điểm cộng theo sổ điểm Bảng vàng (trần 30/ngày, server/golden.mjs) —
//   bản thân nhiệm vụ KHÔNG cộng thêm điểm, nên không có điểm nào vượt trần.
// - Không có gì phù hợp thì hiện ít nhiệm vụ hơn, KHÔNG bịa nhiệm vụ.
// - Đổi được 1 lần mỗi ngày: đổi 1 nhiệm vụ lấy ứng viên khác chưa hiện;
//   lần 2 bị chặn; đổi việc đã xong bị chặn; không còn việc khác thì không
//   trừ lượt đổi. Nhiệm vụ mất hiệu lực (kỳ thi đóng, rời lớp) thì tự thay
//   bằng ứng viên khác, không tính là đổi.
// - Chuỗi học tập KHÔNG đổi ở đây: module này không ghi streak_days, không
//   gọi computeStreak; ngày học vẫn chỉ do server/streak.mjs tính.
// - Ngày tính theo giờ Việt Nam (Asia/Ho_Chi_Minh), cùng vnDay() của streak.
import { all, one, run, now } from './db.mjs';
import { E } from './auth.mjs';
import { vnDay, mistakeDays } from './streak.mjs';
import { answered } from './grading.mjs';
import { weakTopics } from './daily.mjs';

run(`CREATE TABLE IF NOT EXISTS daily_tasks(user_id TEXT NOT NULL, day TEXT NOT NULL, slot INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}', done_at INTEGER, created INTEGER, PRIMARY KEY(user_id, day, slot))`);
run(`CREATE TABLE IF NOT EXISTS task_swaps(user_id TEXT NOT NULL, day TEXT NOT NULL, at INTEGER, PRIMARY KEY(user_id, day))`);

const J = s => JSON.parse(s || 'null');
const MAX_TASKS = 3;
const DUE_WINDOW_MS = 48 * 3600e3; // bài "sắp hết hạn": hạn trong 48 giờ tới
export const TASK_KINDS = ['due-contest', 'due-essay', 'mistakes', 'weak', 'code', 'practice'];

/** Lớp đang học của học sinh (chưa lưu trữ). */
function myClasses(userId) {
  return all(`SELECT c.id, c.name, c.grade FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.archived=0`, userId);
}
const dayStartMs = day => Date.parse(day + 'T00:00:00+07:00');

/* ---------- Ứng viên ---------- */

/** Bài được giao sắp hết hạn, chưa nộp: kỳ thi đang mở (hạn gần nhất
 * trước) rồi tự luận đang mở. Hạn theo lớp của chính em: giờ riêng của
 * lớp trong contest_classes thắng giờ chung của kỳ thi. */
function dueCandidates(userId, today) {
  const out = [];
  const classes = myClasses(userId);
  if (!classes.length) return out;
  const ids = classes.map(c => c.id);
  const ph = ids.map(() => '?').join(',');
  const t = now();
  for (const c of all(`SELECT c.* FROM contests c WHERE c.closed IS NULL AND (c.class_id IN (${ph}) OR c.id IN (SELECT contest_id FROM contest_classes WHERE class_id IN (${ph}))) ORDER BY c.created DESC`, ...ids, ...ids)) {
    const overs = all(`SELECT open_at, close_at FROM contest_classes WHERE contest_id=? AND class_id IN (${ph})`, c.id, ...ids);
    const myClose = overs.some(o => o.close_at !== null && o.close_at !== undefined) ? Math.min(...overs.filter(o => o.close_at !== null && o.close_at !== undefined).map(o => o.close_at)) : c.close_at;
    const myOpen = overs.some(o => o.open_at !== null && o.open_at !== undefined) ? Math.min(...overs.filter(o => o.open_at !== null && o.open_at !== undefined).map(o => o.open_at)) : c.open_at;
    if (myOpen && myOpen > t) continue; // chưa mở
    if (myClose && myClose <= t) continue; // đã hết hạn
    const sets = all(`SELECT id, title, duration FROM sets WHERE contest_id=? ORDER BY pos`, c.id);
    if (!sets.length) continue;
    const done = new Set(all(`SELECT a.set_id FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.user_id=? AND a.kind='contest' AND a.submitted IS NOT NULL`, c.id, userId).map(r => r.set_id));
    const open = all(`SELECT a.id, a.set_id FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.user_id=? AND a.kind='contest' AND a.submitted IS NULL`, c.id, userId)[0];
    const next = sets.find(s => !done.has(s.id));
    if (!next && !open) continue; // đã nộp hết
    out.push({
      kind: 'due-contest', ref: c.id, title: c.title, dueAt: myClose || null,
      minutes: next?.duration || sets[0].duration || 10,
      href: open ? '#/lam-bai/' + open.id : '#/vao-thi/' + c.code,
      action: null, dueSoon: !!myClose && myClose <= t + DUE_WINDOW_MS,
    });
  }
  for (const e of all(`SELECT e.* FROM essays e JOIN members m ON m.class_id=e.class_id AND m.user_id=? AND m.status='active' LEFT JOIN essay_subs s ON s.essay_id=e.id AND s.user_id=? WHERE e.status='open' AND s.submitted IS NULL ORDER BY e.due`, userId, userId)) {
    if (e.due && e.due <= t) continue; // đã hết hạn
    out.push({
      kind: 'due-essay', ref: e.id, title: e.title, dueAt: e.due || null,
      minutes: 10, href: '#/tu-luan/' + e.id, action: null,
      dueSoon: !!e.due && e.due <= t + DUE_WINDOW_MS,
    });
  }
  // Hạn gần nhất trước; chưa có hạn thì sau cùng; đang làm dở lên đầu.
  out.sort((a, b) => (a.dueAt || Infinity) - (b.dueAt || Infinity));
  return out;
}

/** Câu sai đến hạn: tiêu đề lấy môn có nhiều câu đến hạn nhất
 * ("Ôn 5 câu Mạng máy tính"). */
function mistakesCandidate(userId, today) {
  const due = one(`SELECT count(*) n FROM mistakes WHERE user_id=? AND mastered=0 AND due<=?`, userId, today).n;
  if (!due) return null;
  const top = one(`SELECT m.subject_id, s.name, count(*) n FROM mistakes m LEFT JOIN subjects s ON s.id=m.subject_id WHERE m.user_id=? AND m.mastered=0 AND m.due<=? GROUP BY m.subject_id ORDER BY n DESC LIMIT 1`, userId, today);
  const need = Math.min(5, due);
  return {
    kind: 'mistakes', ref: '', title: top?.name || '', dueAt: null,
    minutes: 5, href: '#/so-cau-sai', action: null,
    need, count: due,
  };
}

/** Chủ đề yếu nhất: bộ luyện ≤10 câu, tạo khi bấm (practiceReq) chứ không
 * tạo sẵn lúc sinh nhiệm vụ — tránh tạo bộ đề cho việc em không mở. */
function weakCandidate(userId) {
  const w = weakTopics(userId, 1)[0];
  if (!w) return null;
  return {
    kind: 'weak', ref: w.req_id, title: w.name, dueAt: null,
    minutes: 10, href: null, action: 'practiceReq',
    subject: w.subject, grade: w.grade, correct: w.correct, total: w.total,
  };
}

/** Phòng code: luôn có việc thật để làm (mở /code/ và giải 1 bài). */
function codeCandidate() {
  return { kind: 'code', ref: '', title: '', dueAt: null, minutes: 10, href: '/code/', action: null };
}

/** Luyện đề: chỉ gợi ý khi có đề sẵn sàng để luyện (không thì không bịa). */
function practiceCandidate() {
  if (!one(`SELECT 1 FROM exams WHERE status='ready' AND deleted IS NULL`)) return null;
  return { kind: 'practice', ref: '', title: '', dueAt: null, minutes: 10, href: '#/luyen-de', action: null };
}

/** Mọi ứng viên theo thứ tự ưu tiên: bài sắp hết hạn (tối đa 2) → câu sai
 * đến hạn → chủ đề yếu → Phòng code → luyện đề. */
export function buildCandidates(userId, today = vnDay()) {
  const due = dueCandidates(userId, today);
  const out = [...due.filter(d => d.dueSoon).slice(0, 2), ...due.filter(d => !d.dueSoon).slice(0, 1)];
  const m = mistakesCandidate(userId, today);
  if (m) out.push(m);
  const w = weakCandidate(userId);
  if (w) out.push(w);
  out.push(codeCandidate());
  const p = practiceCandidate();
  if (p) out.push(p);
  return out;
}

/* ---------- Hoàn thành: chỉ tính việc học thật ---------- */

/** Bài luyện hôm nay có câu thuộc yêu cầu `reqId` và đã nộp đủ 50% câu
 * (cùng ngưỡng tính chuỗi trong streak.attemptDays). */
function weakDone(userId, reqId, today) {
  const qids = new Set(all(`SELECT item_id FROM k_links WHERE kind='question' AND req_id=?`, reqId).map(r => r.item_id));
  if (!qids.size) return false;
  const from = dayStartMs(today), to = from + 864e5;
  for (const a of all(`SELECT a.saved, a.ord, s.content FROM attempts a JOIN sets s ON s.id=a.set_id WHERE a.user_id=? AND a.kind='practice' AND a.submitted IS NOT NULL AND a.submitted>=? AND a.submitted<?`, userId, from, to)) {
    const ord = J(a.ord)?.q || [], by = new Map(J(a.content).map(q => [q.id, q])), sv = J(a.saved) || {};
    if (!ord.length) continue;
    const mine = ord.filter(id => qids.has(id));
    if (!mine.length) continue;
    const done = ord.filter(id => { const q = by.get(id); return q && answered(q, sv[id]); }).length;
    if (done * 2 >= ord.length) return true;
  }
  return false;
}

/** Đề luyện bất kỳ đã nộp đủ 50% câu hôm nay. */
function practiceDone(userId, today) {
  const from = dayStartMs(today), to = from + 864e5;
  for (const a of all(`SELECT a.saved, a.ord, s.content FROM attempts a JOIN sets s ON s.id=a.set_id WHERE a.user_id=? AND a.kind='practice' AND a.submitted IS NOT NULL AND a.submitted>=? AND a.submitted<?`, userId, from, to)) {
    const ord = J(a.ord)?.q || [], by = new Map(J(a.content).map(q => [q.id, q])), sv = J(a.saved) || {};
    if (!ord.length) continue;
    const done = ord.filter(id => { const q = by.get(id); return q && answered(q, sv[id]); }).length;
    if (done * 2 >= ord.length) return true;
  }
  return false;
}

export function taskDone(task, userId, today = vnDay()) {
  switch (task.kind) {
    case 'due-contest': {
      // Xong khi đã nộp HẾT các bộ đề của kỳ thi (kỳ thi nhiều bộ: nộp 1 bộ
      // chưa đủ — kiểm tra từng bộ, không chỉ "có bài nộp nào đó").
      const sets = all(`SELECT id FROM sets WHERE contest_id=?`, task.ref);
      if (!sets.length) return false;
      const done = new Set(all(`SELECT a.set_id FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.user_id=? AND a.kind='contest' AND a.submitted IS NOT NULL`, task.ref, userId).map(r => r.set_id));
      return sets.every(s => done.has(s.id));
    }
    case 'due-essay':
      return !!one(`SELECT 1 FROM essay_subs WHERE essay_id=? AND user_id=? AND submitted IS NOT NULL`, task.ref, userId);
    case 'mistakes':
      return mistakeDays(userId).has(today);
    case 'weak':
      return weakDone(userId, task.ref, today);
    case 'code':
      return !!one(`SELECT 1 FROM streak_days WHERE user_id=? AND day=? AND source='code'`, userId, today);
    case 'practice':
      return practiceDone(userId, today);
    default:
      return false;
  }
}

/** Nhiệm vụ còn hiệu lực không (kỳ thi đóng / rời lớp / chủ đề bị xóa thì
 * hết hiệu lực — tự thay bằng ứng viên khác, không tính là đổi). Việc đã
 * xong thì giữ nguyên dù nguồn đã đổi (đã làm rồi thì vẫn tính là xong). */
function taskValid(task, userId, today) {
  if (taskDone(task, userId, today)) return true;
  switch (task.kind) {
    case 'due-contest': {
      const c = one(`SELECT closed, close_at FROM contests WHERE id=?`, task.ref);
      if (!c || c.closed) return false;
      const classes = myClasses(userId).map(x => x.id);
      if (!classes.length) return false;
      const ph = classes.map(() => '?').join(',');
      return !!one(`SELECT 1 FROM contests c WHERE c.id=? AND (c.class_id IN (${ph}) OR c.id IN (SELECT contest_id FROM contest_classes WHERE class_id IN (${ph})))`, task.ref, ...classes, ...classes);
    }
    case 'due-essay': {
      const e = one(`SELECT status FROM essays WHERE id=?`, task.ref);
      if (!e || e.status !== 'open') return false;
      return !!one(`SELECT 1 FROM essays e JOIN members m ON m.class_id=e.class_id AND m.user_id=? AND m.status='active' WHERE e.id=?`, userId, task.ref);
    }
    case 'mistakes':
      return one(`SELECT count(*) n FROM mistakes WHERE user_id=? AND mastered=0 AND due<=?`, userId, today).n > 0;
    case 'weak':
      return !!one(`SELECT 1 FROM k_reqs WHERE id=?`, task.ref);
    case 'code':
    case 'practice':
      return true;
    default:
      return false;
  }
}

/* ---------- Đọc / sinh / đổi ---------- */

const rowToTask = r => ({ slot: r.slot, kind: r.kind, ref: r.ref, ...J(r.data), done: !!r.done_at, doneAt: r.done_at || null });
const keyOf = t => t.kind + ':' + (t.ref || '');

/** Nhiệm vụ hôm nay của học sinh: sinh lười lần đầu mở trang, giữ nguyên
 * khi tải lại / đổi máy, tự thay nhiệm vụ hết hiệu lực. `day` chỉ để test
 * (mặc định hôm nay theo giờ VN). */
export function tasksFor(userId, day = vnDay()) {
  const stored = all(`SELECT * FROM daily_tasks WHERE user_id=? AND day=? ORDER BY slot`, userId, day).map(rowToTask);
  const used = new Set(stored.filter(t => taskValid(t, userId, day)).map(keyOf));
  let changed = false;
  const slots = [0, 1, 2].map(i => stored.find(t => t.slot === i) || null);
  for (let i = 0; i < 3; i++) {
    const t = slots[i];
    if (t && taskValid(t, userId, day)) continue;
    if (t) { run(`DELETE FROM daily_tasks WHERE user_id=? AND day=? AND slot=?`, userId, day, i); slots[i] = null; changed = true; }
  }
  if (slots.some(s => !s)) {
    const cands = buildCandidates(userId, day).filter(c => !used.has(keyOf(c)));
    for (let i = 0; i < 3 && cands.length; i++) {
      if (slots[i]) continue;
      const c = cands.shift();
      const { kind, ref, ...data } = c;
      run(`INSERT INTO daily_tasks(user_id,day,slot,kind,ref,data,done_at,created) VALUES(?,?,?,?,?,?,NULL,?)`, userId, day, i, kind, ref || '', JSON.stringify(data), now());
      slots[i] = { slot: i, kind, ref: ref || '', ...data, done: false, doneAt: null };
      changed = true;
    }
  }
  void changed;
  // Hoàn thành suy ra từ hoạt động thật: lần đầu thấy xong thì đóng dấu.
  const tasks = slots.filter(Boolean).map(t => {
    const done = taskDone(t, userId, day);
    if (done && !t.doneAt) run(`UPDATE daily_tasks SET done_at=? WHERE user_id=? AND day=? AND slot=?`, now(), userId, day, t.slot);
    return { ...t, done, doneAt: done ? (t.doneAt || now()) : null };
  });
  const swapped = !!one(`SELECT 1 FROM task_swaps WHERE user_id=? AND day=?`, userId, day);
  return {
    day, tasks,
    doneCount: tasks.filter(t => t.done).length, total: tasks.length,
    swapped, canSwap: !swapped,
  };
}

/** Đổi 1 nhiệm vụ (1 lần/ngày): lấy ứng viên khác chưa hiện hôm nay. */
export function swapTask(userId, slot, day = vnDay()) {
  slot = Number(slot);
  if (![0, 1, 2].includes(slot)) throw new E('Nhiệm vụ không hợp lệ.', 400, 'task_not_found');
  if (one(`SELECT 1 FROM task_swaps WHERE user_id=? AND day=?`, userId, day)) throw new E('Hôm nay bạn đã đổi nhiệm vụ rồi. Mai đổi tiếp nhé.', 400, 'task_swap_used');
  const cur = tasksFor(userId, day).tasks.find(t => t.slot === slot);
  if (!cur) throw new E('Nhiệm vụ không hợp lệ.', 400, 'task_not_found');
  if (cur.done) throw new E('Việc đã xong không đổi được.', 400, 'task_done_noswap');
  const used = new Set(tasksFor(userId, day).tasks.map(keyOf));
  const next = buildCandidates(userId, day).find(c => !used.has(keyOf(c)) && keyOf(c) !== keyOf(cur));
  if (!next) throw new E('Không còn việc khác để đổi hôm nay.', 400, 'task_no_alternative');
  const { kind, ref, ...data } = next;
  run(`UPDATE daily_tasks SET kind=?, ref=?, data=?, done_at=NULL, created=? WHERE user_id=? AND day=? AND slot=?`, kind, ref || '', JSON.stringify(data), now(), userId, day, slot);
  run(`INSERT INTO task_swaps(user_id,day,at) VALUES(?,?,?)`, userId, day, now());
  return tasksFor(userId, day);
}
