// Chuỗi học tập: mọi con số do máy chủ tính từ hoạt động thật, không nhận số
// do trình duyệt gửi. Ngày tính theo giờ Việt Nam (Asia/Ho_Chi_Minh).
// Một ngày được tính khi học sinh: nộp bài (được giao/luyện/tự luận) có trả
// lời từ 50% số câu; hoặc ôn đủ câu sai đến hạn (5 câu, hoặc hết số câu đến
// hạn nếu ít hơn 5); hoặc giải đúng một bài Phòng code (mục này chưa có —
// dùng recordActivity() làm móc sẵn, xem cuối file).
import { all, one, run, uid, now } from './db.mjs';
import { answered } from './grading.mjs';

export const VN = 7 * 36e5;
export const vnDay = (ts = now()) => new Date(ts + VN).toISOString().slice(0, 10);
export const vnHour = (ts = now()) => new Date(ts + VN).getUTCHours();
const D = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const fmt = ms => new Date(ms).toISOString().slice(0, 10);
export const addDays = (s, n) => fmt(D(s) + n * 864e5);
export const prevDay = s => addDays(s, -1);
export const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && fmt(D(s)) === s;
/** Thứ Hai của tuần chứa ngày s (tuần tính từ thứ Hai). */
export const weekMonday = s => { const ms = D(s), dow = (new Date(ms).getUTCDay() + 6) % 7; return fmt(ms - dow * 864e5); };

/** Đi ngược từ một ngày: đếm số ngày học trong đoạn chuỗi, dừng ở ngày nghỉ
 * đầu tiên không còn được miễn. Ngày nghỉ lớp không làm đứt chuỗi và không
 * tốn ngày nghỉ tự động; mỗi tuần (thứ Hai–Chủ nhật) có 1 ngày nghỉ tự động,
 * tính cho ngày nghỉ gần nhất khi đi ngược. `pending` nghĩa là ngày bắt đầu
 * chưa hết (hôm nay): ngày đó không đứt chuỗi và không tốn ngày nghỉ. */
function walk(days, breaks, start, pending = false) {
  let count = 0; const covered = new Set(), restUsed = new Set();
  let d = start, guard = 0;
  while (guard++ < 4000) {
    if (days.has(d)) count++;
    else if (breaks.has(d)) { /* ngày nghỉ lớp */ }
    else if (pending && d === start) { /* hôm nay chưa hết ngày */ }
    else if (!restUsed.has(weekMonday(d))) { restUsed.add(weekMonday(d)); covered.add(d); }
    else break;
    d = prevDay(d);
  }
  return { count, covered };
}
export function computeStreak(days, breaks, today) {
  const total = days.size;
  const ends = [...days].filter(d => !days.has(addDays(d, 1)));
  const cur = walk(days, breaks, today, true);
  let longest = cur.count; const coveredAll = new Set(cur.covered);
  for (const e of ends) { const w = walk(days, breaks, e); if (w.count > longest) longest = w.count; w.covered.forEach(x => coveredAll.add(x)); }
  return { current: cur.count, longest, total, covered: cur.covered, coveredAll };
}
const statusOf = (d, days, breaks, covered, today) => d > today ? 'future' : days.has(d) ? 'studied' : d === today ? 'today' : breaks.has(d) ? 'break' : covered.has(d) ? 'rest' : 'missed';
export function weekCells(days, breaks, today, covered) {
  const mon = weekMonday(today);
  return Array.from({ length: 7 }, (_, i) => { const d = addDays(mon, i); return { day: d, status: statusOf(d, days, breaks, covered, today) }; });
}
export function calendarWeeks(days, breaks, today, coveredAll, n = 12) {
  const thisMon = weekMonday(today);
  return Array.from({ length: n }, (_, w) => { const mon = addDays(thisMon, (w - (n - 1)) * 7); return { monday: mon, days: Array.from({ length: 7 }, (_, i) => { const d = addDays(mon, i); return { day: d, status: statusOf(d, days, breaks, coveredAll, today) }; }) }; });
}

/* ---------- Ngày học rút ra từ hoạt động thật (tính lại được) ---------- */
const J = s => JSON.parse(s || 'null');
function attemptDays(userId) {
  const out = new Map();
  // --- Đề hôm nay (phần 2): lượt 'daily' tính chuỗi; lượt 'practice' trên bộ đề hôm nay (làm lại đề cũ) thì không. ---
  const hasDaily = !!one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='daily_sets'");
  for (const a of all(`SELECT a.set_id,a.kind,a.submitted,a.saved,a.ord,s.content FROM attempts a JOIN sets s ON s.id=a.set_id WHERE a.user_id=? AND a.submitted IS NOT NULL AND a.kind IN('contest','practice','trial','daily')`, userId)) {
    if (a.kind === 'practice' && hasDaily && one('SELECT 1 FROM daily_sets WHERE set_id=?', a.set_id)) continue;
    const ord = J(a.ord)?.q || [], by = new Map(J(a.content).map(q => [q.id, q])), sv = J(a.saved) || {};
    if (!ord.length) continue;
    const done = ord.filter(id => { const q = by.get(id); return q && answered(q, sv[id]); }).length;
    if (done * 2 >= ord.length) { const d = vnDay(a.submitted), old = out.get(d); if (!old || a.submitted < old.at) out.set(d, { source: 'attempt', at: a.submitted }); }
  }
  return out;
}
function essayDays(userId) {
  const out = new Map();
  for (const s of all(`SELECT es.submitted,es.answers,e.questions FROM essay_subs es JOIN essays e ON e.id=es.essay_id WHERE es.user_id=? AND es.submitted IS NOT NULL`, userId)) {
    const qs = J(s.questions) || [], an = J(s.answers) || {};
    if (!qs.length) continue;
    const done = qs.filter(q => (an[q.id]?.text || '').trim() || (an[q.id]?.images || []).length).length;
    if (done * 2 >= qs.length) { const d = vnDay(s.submitted), old = out.get(d); if (!old || s.submitted < old.at) out.set(d, { source: 'essay', at: s.submitted }); }
  }
  return out;
}
/** Ngày đủ điều kiện nhờ ôn câu sai: ôn đủ 5 câu đến hạn, hoặc ôn hết số câu
 * đến hạn nếu hôm đó còn ít hơn 5. Số câu đến hạn của một ngày được dựng lại
 * chính xác: câu đã ôn hôm đó + câu ôn muộn hơn mà hạn lúc ôn vẫn <= ngày đó
 * + câu vẫn đang đến hạn (chưa thuộc, hạn <= ngày đó). */
function mistakeDays(userId) {
  const revs = all(`SELECT mistake_id,due,at FROM mistake_reviews WHERE user_id=?`, userId);
  const byDay = new Map();
  for (const r of revs) { const d = vnDay(r.at); (byDay.get(d) || byDay.set(d, new Set()).get(d)).add(r.mistake_id); }
  const stillDue = all(`SELECT id,due FROM mistakes WHERE user_id=? AND mastered=0`, userId);
  const out = new Map();
  for (const d of byDay.keys()) {
    const reviewed = byDay.get(d);
    const pool = new Set(reviewed);
    for (const r of revs) if (r.due <= d && vnDay(r.at) > d) pool.add(r.mistake_id);
    for (const m of stillDue) if (m.due <= d) pool.add(m.id);
    if (reviewed.size > 0 && reviewed.size >= Math.min(5, pool.size)) { const at = Math.min(...revs.filter(r => vnDay(r.at) === d).map(r => r.at)); out.set(d, { source: 'mistake', at }); }
  }
  return out;
}
/** Ghi thêm các ngày đủ điều kiện còn thiếu vào sổ ngày học. Chỉ thêm, không
 * bao giờ xóa: giáo viên xóa kỳ thi thì bài làm mất theo nhưng ngày học đã
 * tính vẫn giữ, vì sổ này không phụ thuộc vào đề thi còn tồn tại hay không. */
export function ensureDays(userId) {
  const days = new Map();
  for (const m of [attemptDays(userId), essayDays(userId), mistakeDays(userId)]) for (const [d, v] of m) if (!days.has(d)) days.set(d, v);
  for (const [d, v] of days) run(`INSERT OR IGNORE INTO streak_days(user_id,day,source,at) VALUES(?,?,?,?)`, userId, d, v.source, v.at);
}
/** Ghi lại một lần ôn câu sai đến hạn. `m` là dòng mistakes trước khi đổi mốc
 * (m.due là hạn lúc ôn — cần để dựng lại số câu đến hạn của ngày đó). */
export function recordMistakeReview(userId, m, ok) {
  run(`INSERT INTO mistake_reviews(id,mistake_id,user_id,due,at,ok) VALUES(?,?,?,?,?,?)`, uid(), m.id, userId, m.due, now(), ok ? 1 : 0);
}
/** Móc sẵn cho Phòng code (chưa có trong app): khi học sinh giải đúng một bài,
 * Phòng code gọi recordActivity(userId, 'code', idBai) để tính ngày hôm đó.
 * Ngày ghi thẳng vào sổ ngày học; ensureDays() không xóa các dòng này. */
export function recordActivity(userId, kind, ref) {
  run(`INSERT OR IGNORE INTO streak_days(user_id,day,source,at) VALUES(?,?,?,?)`, userId, vnDay(), kind, now());
}

/* ---------- Ngày nghỉ của lớp ---------- */
export function classBreakDays(userId) {
  const out = new Set();
  const classes = all(`SELECT class_id FROM members WHERE user_id=? AND status='active'`, userId).map(r => r.class_id);
  if (!classes.length) return out;
  for (const b of all(`SELECT start_day,end_day FROM class_breaks WHERE class_id IN (${classes.map(() => '?').join(',')})`, ...classes))
    for (let d = b.start_day, n = 0; d <= b.end_day && n < 400; d = addDays(d, 1), n++) out.add(d);
  return out;
}

/* ---------- Huy hiệu ---------- */
export const BADGES = [
  { key: 'streak3', label: '3 ngày liên tiếp', desc: 'Học 3 ngày liên tiếp', ring: '#38BDF8' },
  { key: 'streak7', label: '7 ngày liên tiếp', desc: 'Học 7 ngày liên tiếp', ring: '#0A84E0' },
  { key: 'streak14', label: '14 ngày liên tiếp', desc: 'Học 14 ngày liên tiếp', ring: '#0B4FA8' },
  { key: 'streak30', label: '30 ngày liên tiếp', desc: 'Học 30 ngày liên tiếp', ring: '#FFB52E' },
  { key: 'streak60', label: '60 ngày liên tiếp', desc: 'Học 60 ngày liên tiếp', ring: '#E4572E' },
  { key: 'streak100', label: '100 ngày liên tiếp', desc: 'Học 100 ngày liên tiếp', ring: '#8F4A0C' },
  { key: 'master50', label: 'Thuộc 50 câu sai', desc: 'Ôn thuộc 50 câu trong Sổ câu sai', ring: '#17734A' },
  { key: 'weekup', label: 'Tiến bộ theo tuần', desc: 'Điểm trung bình tuần này cao hơn tuần trước', ring: '#5A45A0' },
];
/** Điểm trung bình các bài đã chấm nộp trong tuần bắt đầu từ `monday` (thứ Hai).
 * null khi tuần đó chưa có bài nào được chấm. */
export function weeklyAvg(userId, monday) {
  const rows = all(`SELECT score FROM attempts WHERE user_id=? AND kind IN('contest','practice') AND score IS NOT NULL AND submitted>=? AND submitted<?`, userId, Date.parse(monday + 'T00:00:00+07:00'), Date.parse(addDays(monday, 7) + 'T00:00:00+07:00'));
  return rows.length ? rows.reduce((a, r) => a + r.score, 0) / rows.length : null;
}
function earnedKeys(userId, longest) {
  const keys = [];
  for (const b of BADGES.filter(b => b.key.startsWith('streak'))) if (longest >= +b.key.slice(6)) keys.push(b.key);
  if (one(`SELECT count(*) n FROM mistakes WHERE user_id=? AND mastered=1`, userId).n >= 50) keys.push('master50');
  const today = vnDay(), thisMon = weekMonday(today), cur = weeklyAvg(userId, thisMon), prev = weeklyAvg(userId, addDays(thisMon, -7));
  if (cur !== null && prev !== null && cur > prev) keys.push('weekup');
  return keys;
}
const badgeOf = k => BADGES.find(b => b.key === k);
/** Trao các huy hiệu vừa đạt (ghi vào bảng badges), trả về tất cả huy hiệu đã
 * có và những huy hiệu mới đạt trong lần gọi này (để giao diện chúc mừng). */
export function awardBadges(userId, longest) {
  const have = new Set(all(`SELECT key FROM badges WHERE user_id=?`, userId).map(r => r.key));
  const fresh = [];
  for (const k of earnedKeys(userId, longest)) if (!have.has(k)) { run(`INSERT INTO badges(user_id,key,at) VALUES(?,?,?)`, userId, k, now()); fresh.push(k); }
  const badges = all(`SELECT key,at FROM badges WHERE user_id=? ORDER BY at`, userId).map(r => ({ ...badgeOf(r.key), at: r.at }));
  return { badges, newBadges: fresh.map(badgeOf) };
}
export function storedBadges(userId) {
  return all(`SELECT key,at FROM badges WHERE user_id=? ORDER BY at`, userId).map(r => ({ ...badgeOf(r.key), at: r.at }));
}

/* ---------- Việc nhanh nhất để giữ chuỗi hôm nay ---------- */
export function nextAction(userId, today, hourVN = vnHour()) {
  if (hourVN >= 21) return null; // không nhắc sau 21 giờ
  const due = one(`SELECT count(*) n FROM mistakes WHERE user_id=? AND mastered=0 AND due<=?`, userId, today).n;
  if (due > 0) return { kind: 'mistakes', text: `Ôn ${Math.min(5, due)} câu sai đến hạn`, href: '#/so-cau-sai', need: Math.min(5, due), due };
  const doing = one(`SELECT a.id FROM attempts a WHERE a.user_id=? AND a.kind='contest' AND a.submitted IS NULL ORDER BY a.started DESC`, userId);
  if (doing) return { kind: 'contest', text: 'Làm tiếp bài đang làm dở', href: '#/lam-bai/' + doing.id };
  const classes = all(`SELECT class_id FROM members WHERE user_id=? AND status='active'`, userId).map(r => r.class_id);
  if (classes.length) {
    // --- Giao cho nhiều lớp (Phần A): kỳ thi giao qua bảng contest_classes cũng được tính ---
    const todo = one(`SELECT c.code,c.title FROM contests c JOIN sets s ON s.contest_id=c.id WHERE (c.class_id IN (${classes.map(() => '?').join(',')}) OR c.id IN (SELECT contest_id FROM contest_classes WHERE class_id IN (${classes.map(() => '?').join(',')}))) AND c.closed IS NULL AND (c.close_at IS NULL OR c.close_at>?) AND (c.open_at IS NULL OR c.open_at<=?) AND NOT EXISTS (SELECT 1 FROM attempts a WHERE a.set_id=s.id AND a.user_id=? AND a.submitted IS NOT NULL) ORDER BY c.created DESC`, ...classes, ...classes, now(), now(), userId);
    if (todo) return { kind: 'contest', text: `Làm bài: ${todo.title}`, href: '#/vao-thi/' + todo.code };
  }
  return { kind: 'practice', text: 'Làm 1 bài luyện', href: '#/luyen-de' };
}

/* ---------- Tóm tắt đầy đủ cho một học sinh ---------- */
export function streakSummary(userId, opts = {}) {
  ensureDays(userId);
  const today = vnDay();
  const days = new Set(all(`SELECT day FROM streak_days WHERE user_id=?`, userId).map(r => r.day));
  const breaks = classBreakDays(userId);
  const { current, longest, total, covered, coveredAll } = computeStreak(days, breaks, today);
  const studied = days.has(today);
  const { badges, newBadges } = opts.teacher ? { badges: storedBadges(userId), newBadges: [] } : awardBadges(userId, longest);
  return {
    today, studied, current, longest, total,
    state: total === 0 ? 'none' : current > 0 ? 'alive' : 'broken',
    brokenMsg: total > 0 && current === 0 ? `Chuỗi đã đứt, nhưng kỷ lục ${longest} ngày của bạn vẫn còn đó. Bắt đầu lại từ hôm nay nhé.` : null,
    week: weekCells(days, breaks, today, covered),
    calendar: calendarWeeks(days, breaks, today, coveredAll, 12),
    badges, newBadges,
    next: opts.teacher || studied ? null : nextAction(userId, today),
  };
}
