// Chuỗi học tập: mọi con số do máy chủ tính từ hoạt động thật, không nhận số
// do trình duyệt gửi. Ngày tính theo giờ Việt Nam (Asia/Ho_Chi_Minh).
// Một ngày được tính khi học sinh: nộp bài (được giao/luyện/tự luận) có trả
// lời từ 50% số câu; hoặc ôn đủ câu sai đến hạn (5 câu, hoặc hết số câu đến
// hạn nếu ít hơn 5); hoặc giải đúng một bài Phòng code (mục này chưa có —
// dùng recordActivity() làm móc sẵn, xem cuối file).
import { all, one, run, uid, now } from './db.mjs';
import { answered } from './grading.mjs';
import { notify } from './notify.mjs';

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
/** Số khiên bảo vệ đang giữ (tối đa 2) — LUẬT DUY NHẤT, gộp từ phần 5
 * và mục 2 đợt nâng cấp chuỗi: mỗi tuần (thứ Hai–Chủ nhật) có đúng 1 khiên,
 * khiên TỰ DÙNG khi lỡ một ngày trong tuần đó (walk() đã làm vậy: ngày lỡ
 * đầu tiên của mỗi tuần được miễn, ngày lỡ thứ hai trong cùng tuần thì đứt
 * chuỗi). Tuần nào đã lỡ 1 ngày (không phải ngày nghỉ lớp, không phải hôm
 * nay/tương lai) thì khiên tuần đó đã dùng. Không còn luật "khiên chỉ hiển
 * thị" nào khác. */
export function shieldCount(days, breaks, today) {
  let n = 0;
  for (const mon of [weekMonday(today), weekMonday(addDays(today, -7))]) {
    let used = false;
    for (let i = 0; i < 7; i++) {
      const d = addDays(mon, i);
      if (d >= today) break; // hôm nay chưa hết ngày, tương lai chưa tính
      if (!days.has(d) && !breaks.has(d)) { used = true; break; }
    }
    if (!used) n++;
  }
  return n;
}
/** Khiên tuần này đã dùng chưa: có ngày lỡ (không phải nghỉ lớp) từ thứ Hai
 * tới hôm qua thì khiên tuần này đã tự dùng để giữ chuỗi. */
export function shieldUsedThisWeek(days, breaks, today) {
  for (let d = weekMonday(today); d < today; d = addDays(d, 1)) if (!days.has(d) && !breaks.has(d)) return true;
  return false;
}
/** Nhịp học tự chọn (mục 2): số việc cần làm trong ngày để "đủ nhịp".
 * Chỉ cần 1 việc là giữ được chuỗi; đủ nhịp thì ngày đó có thêm viền vàng.
 * Nhẹ 1, Vừa 2 (mặc định), Bứt phá 3. Giá trị lạ thì về mặc định 2. */
export const PACES = [1, 2, 3];
export const sanitizePace = v => (Number.isInteger(v) && PACES.includes(v) ? v : 2);
export const paceOf = prefs => sanitizePace(prefs?.streakPace);
/** Buổi trong ngày theo giờ VN — nền thẻ chuỗi đổi theo buổi: sáng <11,
 * chiều <18, tối còn lại. */
export const skyOf = h => (h < 11 ? 'morning' : h < 18 ? 'afternoon' : 'evening');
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
  // --- Bỏ "Đề hôm nay" (28/12): lượt 'daily' KHÔNG còn tính chuỗi (ngày chuỗi
  // đã ghi từ trước vẫn giữ nguyên — bảng streak_days chỉ thêm, không xóa);
  // lượt 'practice' trên bộ đề hôm nay cũ (làm lại đề cũ) thì không tính. ---
  const hasDaily = !!one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='daily_sets'");
  for (const a of all(`SELECT a.set_id,a.kind,a.submitted,a.saved,a.ord,s.content FROM attempts a JOIN sets s ON s.id=a.set_id WHERE a.user_id=? AND a.submitted IS NOT NULL AND a.kind IN('contest','practice','trial')`, userId)) {
    if (a.kind === 'practice' && hasDaily && one('SELECT 1 FROM daily_sets WHERE set_id=?', a.set_id)) continue;
    const ord = J(a.ord)?.q || [], by = new Map(J(a.content).map(q => [q.id, q])), sv = J(a.saved) || {};
    if (!ord.length) continue;
    const done = ord.filter(id => { const q = by.get(id); return q && answered(q, sv[id]); }).length;
    if (done * 2 >= ord.length) { const d = vnDay(a.submitted), old = out.get(d); if (!old) out.set(d, { source: 'attempt', at: a.submitted, count: 1 }); else { old.count = (old.count || 1) + 1; if (a.submitted < old.at) old.at = a.submitted; } }
  }
  return out;
}
function essayDays(userId) {
  const out = new Map();
  for (const s of all(`SELECT es.submitted,es.answers,e.questions FROM essay_subs es JOIN essays e ON e.id=es.essay_id WHERE es.user_id=? AND es.submitted IS NOT NULL`, userId)) {
    const qs = J(s.questions) || [], an = J(s.answers) || {};
    if (!qs.length) continue;
    const done = qs.filter(q => (an[q.id]?.text || '').trim() || (an[q.id]?.images || []).length).length;
    if (done * 2 >= qs.length) { const d = vnDay(s.submitted), old = out.get(d); if (!old) out.set(d, { source: 'essay', at: s.submitted, count: 1 }); else { old.count = (old.count || 1) + 1; if (s.submitted < old.at) old.at = s.submitted; } }
  }
  return out;
}
/** Ngày đủ điều kiện nhờ ôn câu sai: ôn đủ 5 câu đến hạn, hoặc ôn hết số câu
 * đến hạn nếu hôm đó còn ít hơn 5. Số câu đến hạn của một ngày được dựng lại
 * chính xác: câu đã ôn hôm đó + câu ôn muộn hơn mà hạn lúc ôn vẫn <= ngày đó
 * + câu vẫn đang đến hạn (chưa thuộc, hạn <= ngày đó).
 * (export để mục 3 — Nhiệm vụ mỗi ngày — dùng chung luật tính chuỗi: ôn đủ
 * câu đến hạn trong ngày thì nhiệm vụ "Ôn câu sai" xong.) */
export function mistakeDays(userId) {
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
    if (reviewed.size > 0 && reviewed.size >= Math.min(5, pool.size)) { const at = Math.min(...revs.filter(r => vnDay(r.at) === d).map(r => r.at)); out.set(d, { source: 'mistake', at, count: reviewed.size }); }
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

/** Số việc học thật đã làm trong ngày `today` (mục 2, máy chủ tính — mọi
 * trang hiển thị giống nhau): mỗi bài đã nộp đủ 50% câu = 1 việc (bài được
 * giao/luyện/đề hôm nay; lượt luyện lại trên bộ đề hôm nay không tính);
 * mỗi bài tự luận đã nộp đủ 50% = 1; ôn đủ câu sai đến hạn = 1; mỗi bài
 * Phòng code đã giải = 1; đấu xong một trận = 1. Chỉ mở trang thì KHÔNG
 * tính. Ngày đã vào sổ chuỗi mà không đếm được việc nào từ nguồn trên (vd
 * dòng ghi trực tiếp) thì tính 1 việc — ngày đó chắc chắn đã học gì đó. */
export function todayTasks(userId, today = vnDay()) {
  let n = 0;
  const att = attemptDays(userId).get(today); if (att) n += att.count || 1;
  const es = essayDays(userId).get(today); if (es) n += es.count || 1;
  if (mistakeDays(userId).has(today)) n += 1;
  for (const src of ['code', 'arena']) if (one(`SELECT 1 FROM streak_days WHERE user_id=? AND day=? AND source=?`, userId, today, src)) n += 1;
  if (n === 0 && one(`SELECT 1 FROM streak_days WHERE user_id=? AND day=?`, userId, today)) n = 1;
  return n;
}
/** Móc cho Đấu trường (mục 2 — module Đấu trường chưa có trong app nên hiện
 * chưa có nguồn này): đấu xong một trận thì gọi hàm này để tính ngày hôm
 * đó, cùng sổ streak_days như Phòng code. */
export function recordArenaMatch(userId) { recordActivity(userId, 'arena', 'arena'); }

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

/* ---------- Ăn mừng khi vừa hoàn thành (phần 3) ----------
 * Mốc 50 không có huy hiệu riêng (huy hiệu là 3·7·14·30·60·100) nhưng vẫn
 * là mốc đổi dạng + pháo giấy — xem celebrationInfo và streakCelebrate. */
/** Các mốc ăn mừng (ngày chuỗi). */
export const MILESTONE_DAYS = [3, 7, 14, 30, 50, 100];
/** Kiểm tra + ghi mốc ăn mừng của hôm nay. Chỉ ăn mừng khi hôm nay đã học
 * xong và chưa ăn mừng hôm nay (tải lại trang hay đổi máy cũng không chạy
 * lại; hai tab gọi cùng lúc chỉ một tab được ăn mừng nhờ PRIMARY KEY của
 * bảng streak_celebrations + INSERT OR IGNORE). `prev` là chuỗi tính đến
 * hết hôm qua, để giao diện lật số cũ sang số mới. */
export function celebrationInfo(userId) {
  ensureDays(userId);
  const today = vnDay();
  const days = new Set(all(`SELECT day FROM streak_days WHERE user_id=?`, userId).map(r => r.day));
  const breaks = classBreakDays(userId);
  const { current } = computeStreak(days, breaks, today);
  const prev = computeStreak(days, breaks, prevDay(today)).current;
  const studied = days.has(today);
  const milestone = MILESTONE_DAYS.includes(current) ? current : null;
  if (!studied) return { celebrate: false, current, prev, milestone, studied };
  if (one(`SELECT 1 FROM streak_celebrations WHERE user_id=? AND day=?`, userId, today)) return { celebrate: false, current, prev, milestone, studied };
  const r = run(`INSERT OR IGNORE INTO streak_celebrations(user_id,day,milestone,at) VALUES(?,?,?,?)`, userId, today, milestone, now());
  if (!r.changes) return { celebrate: false, current, prev, milestone, studied };
  return { celebrate: true, current, prev, milestone, studied };
}

/* ---------- Trang chuỗi của em (phần 4) ----------
 * Mức cá heo và ngưỡng phụ kiện ở đây là gương của tierOf/ACCESSORIES
 * trong public/js/streak-ui.js — hai bên phải đồng bộ, test phần 4
 * kiểm tra ngưỡng trùng nhau qua API (setPrefs chỉ chấp nhận cái đã mở). */

/** Mức cá heo theo số ngày (gương của tierOf phía client). */
export const tierOf = n => { n = Math.max(0, Math.floor(n || 0)); return n === 0 ? 0 : n <= 2 ? 1 : n <= 6 ? 2 : n <= 13 ? 3 : n <= 29 ? 4 : n <= 99 ? 5 : 6; };
/** Phụ kiện mở khóa theo chuỗi dài nhất tối thiểu (gương của ACCESSORIES). */
export const ACCESSORY_NEEDS = { bubbles: 3, glasses: 14, crown: 30, stars: 100 };
export const unlockedAcc = longest => Object.keys(ACCESSORY_NEEDS).filter(k => (longest || 0) >= ACCESSORY_NEEDS[k]);
/** Lọc lựa chọn màu thẻ + phụ kiện theo chuỗi dài nhất: màu thẻ chỉ được
 * chọn mức đã mở (mức <= tierOf(longest)), phụ kiện chỉ được chọn cái đã
 * mở khóa. `null` nghĩa là xóa lựa chọn (về mặc định). Giá trị chưa mở
 * hoặc sai định dạng thì bỏ qua — giữ lựa chọn cũ, không báo lỗi. */
export function sanitizeStreakPrefs(prefs, longest) {
  const out = {};
  const c = prefs?.card, a = prefs?.acc;
  if (c === null) out.card = null;
  else if (Number.isInteger(c) && c >= 0 && c <= tierOf(longest)) out.card = c;
  if (a === null) out.acc = null;
  else if (typeof a === 'string' && unlockedAcc(longest).includes(a)) out.acc = a;
  return out;
}

/** Hoạt động từng ngày trong một tháng (YYYY-MM): số việc đã làm + trạng
 * thái ngày (đã học/nghỉ tự động/nghỉ lễ/bỏ lỡ/hôm nay/chưa tới). Số việc
 * đếm từ hoạt động thật: bài nộp đủ 50% câu, tự luận nộp đủ 50%, số câu
 * sai đã ôn trong ngày, bài Phòng code đã giải. Tháng sai định dạng thì
 * lấy tháng hiện tại. */
export function monthActivity(userId, ym) {
  ensureDays(userId);
  if (!/^\d{4}-\d{2}$/.test(ym || '')) ym = vnDay().slice(0, 7);
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const counts = new Map();
  const add = (d, n) => counts.set(d, (counts.get(d) || 0) + n);
  for (const [d, v] of attemptDays(userId)) if (d.startsWith(ym)) add(d, v.count || 1);
  for (const [d, v] of essayDays(userId)) if (d.startsWith(ym)) add(d, v.count || 1);
  for (const [d, v] of mistakeDays(userId)) if (d.startsWith(ym)) add(d, v.count || 1);
  for (const r of all(`SELECT day FROM streak_days WHERE user_id=? AND source='code'`, userId)) if (r.day.startsWith(ym)) add(r.day, 1);
  const days = new Set(all(`SELECT day FROM streak_days WHERE user_id=?`, userId).map(r => r.day));
  /* Ngày đã vào sổ chuỗi mà không đếm được việc nào từ nguồn trên (vd hàng
     ghi trực tiếp) thì tính 1 việc — ngày đó chắc chắn đã học gì đó. */
  for (const d of days) if (d.startsWith(ym) && !(counts.get(d) > 0)) counts.set(d, 1);
  const breaks = classBreakDays(userId);
  const { coveredAll } = computeStreak(days, breaks, vnDay());
  const today = vnDay();
  const out = [];
  for (let n = 1; n <= lastDay; n++) {
    const d = `${ym}-${String(n).padStart(2, '0')}`;
    out.push({ day: d, count: counts.get(d) || 0, status: statusOf(d, days, breaks, coveredAll, today) });
  }
  return { ym, days: out };
}

/** Dữ liệu cho "Trang chuỗi của em" (phần 4): tóm tắt chuỗi + lịch tháng
 * + toàn bộ huy hiệu (đã đạt/chưa đạt) + lựa chọn đã lưu (màu thẻ, phụ
 * kiện, âm thanh, nhắc). Không có điểm số, không có trường/lớp. */
export function streakPageData(userId, monthYm) {
  const s = streakSummary(userId);
  const ym = /^\d{4}-\d{2}$/.test(monthYm || '') ? monthYm : vnDay().slice(0, 7);
  const month = monthActivity(userId, ym);
  const earned = new Map(storedBadges(userId).map(b => [b.key, b.at]));
  const badgesAll = BADGES.map(b => ({ ...b, earned: earned.has(b.key), at: earned.get(b.key) || null }));
  const stored = J(one(`SELECT prefs FROM users WHERE id=?`, userId)?.prefs) || {};
  /* Khóa lưu trong prefs là streakCard/streakAcc; sanitize đọc card/acc. */
  const clean = sanitizeStreakPrefs({ card: stored.streakCard, acc: stored.streakAcc }, s.longest);
  return {
    ...s,
    month, badgesAll,
    prefs: {
      card: clean.card ?? null,
      acc: clean.acc ?? null,
      pace: paceOf(stored),
      sound: !!stored.streakSound,
      remind: stored.streakRemind !== false,
    },
  };
}

/* ---------- Nhắc giữ chuỗi (phần 5) ----------
 * Quét chạy từ sweep() (mỗi 30 giây) nhưng chỉ gửi trong khung 19:00–
 * 20:30 giờ VN, tối đa một lần mỗi học sinh mỗi ngày (nhờ UNIQUE của
 * notices + kiểm tra ref trước), và chỉ khi học sinh còn chuỗi (current
 * > 0), chưa học hôm nay, chưa tắt nhắc (prefs.streakRemind). Nhắc nhẹ,
 * không đếm ngược, không dọa mất chuỗi. Học sinh đã nộp bài/ôn câu sai
 * hôm nay (dù chưa vào sổ streak_days vì chưa mở trang gọi
 * streakSummary) cũng không bị nhắc. */
export function sweepStreakReminders(at = now()) {
  const dt = new Date(at + VN);
  const mins = dt.getUTCHours() * 60 + dt.getUTCMinutes();
  if (mins < 19 * 60 || mins >= 20 * 60 + 30) return { sent: 0, checked: 0, window: false };
  const day = vnDay(at);
  const start = Date.parse(day + 'T00:00:00+07:00'), end = start + 864e5;
  const ref = 'streak-remind:' + day;
  let sent = 0, checked = 0;
  for (const u of all(`SELECT u.id, u.prefs FROM users u WHERE u.role='student' AND EXISTS (SELECT 1 FROM streak_days sd WHERE sd.user_id=u.id)`)) {
    checked++;
    const prefs = J(u.prefs) || {};
    if (prefs.streakRemind === false) continue;
    if (one(`SELECT 1 FROM notices WHERE user_id=? AND kind='streak' AND ref=?`, u.id, ref)) continue;
    if (one(`SELECT 1 FROM streak_days WHERE user_id=? AND day=?`, u.id, day)) continue;
    if (one(`SELECT 1 FROM attempts WHERE user_id=? AND submitted IS NOT NULL AND submitted>=? AND submitted<?`, u.id, start, end)) continue;
    if (one(`SELECT 1 FROM essay_subs WHERE user_id=? AND submitted IS NOT NULL AND submitted>=? AND submitted<?`, u.id, start, end)) continue;
    if (one(`SELECT 1 FROM mistake_reviews WHERE user_id=? AND at>=? AND at<?`, u.id, start, end)) continue;
    const days = new Set(all(`SELECT day FROM streak_days WHERE user_id=?`, u.id).map(r => r.day));
    const { current } = computeStreak(days, classBreakDays(u.id), day);
    if (current <= 0) continue;
    const r = notify(u.id, 'streak', 'Giữ chuỗi học tập', 'Chuỗi của bạn đang chờ hôm nay — dành 5 phút học một việc nhỏ nhé.', ref);
    if (r.changes) sent++;
  }
  return { sent, checked, window: true };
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
  /* --- Chuỗi học tập (mục 2): nhịp tự chọn + số việc hôm nay + buổi trong
     ngày. Giáo viên xem chuỗi của học sinh thì không cần nhịp/việc hôm nay
     (tránh quét thêm theo từng học sinh trong danh sách lớp). --- */
  const hour = vnHour();
  const pace = opts.teacher ? 2 : paceOf(J(one(`SELECT prefs FROM users WHERE id=?`, userId)?.prefs) || {});
  const done = opts.teacher ? 0 : todayTasks(userId, today);
  return {
    today, studied, current, longest, total,
    /* --- Chuỗi học tập (phần 5): giờ VN hiện tại + số khiên đang giữ --- */
    hour,
    shields: shieldCount(days, breaks, today),
    shieldUsedThisWeek: shieldUsedThisWeek(days, breaks, today),
    pace, todayTasks: done, paceDone: done >= pace, sky: skyOf(hour),
    state: total === 0 ? 'none' : current > 0 ? 'alive' : 'broken',
    brokenMsg: total > 0 && current === 0 ? `Chuỗi đã đứt, nhưng kỷ lục ${longest} ngày của bạn vẫn còn đó. Bắt đầu lại từ hôm nay nhé.` : null,
    week: weekCells(days, breaks, today, covered),
    calendar: calendarWeeks(days, breaks, today, coveredAll, 12),
    badges, newBadges,
    next: opts.teacher || studied ? null : nextAction(userId, today),
  };
}
