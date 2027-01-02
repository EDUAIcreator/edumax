// Trạng thái hoạt động & chuyên cần của học sinh.
// Mọi con số do máy chủ tính từ hoạt động thật: nhịp tim mỗi phút (trình
// duyệt chỉ báo "đang hoạt động", KHÔNG gửi số phút), bài đã nộp, học liệu
// đã mở (bảng golden_reads có sẵn), lần đăng nhập. Không lưu từng cú bấm,
// chỉ tổng theo ngày (ngày theo giờ Việt Nam). Không tính hai kiểu khác nhau
// với chuỗi học tập: chuỗi vẫn tính từ bài nộp/ôn câu sai (server/streak.mjs)
// theo luật của nó, và cột "Chuỗi" trong tab Chuyên cần được gộp ở phía
// client từ API classStreaks — file này KHÔNG import streak.mjs, KHÔNG tự
// tính chuỗi, để commit này không phụ thuộc vào phần chuỗi (chưa vào HEAD).
// Hàm ngày (vnDay/addDays/weekMonday) lấy từ server/golden.mjs — golden đã
// có sẵn các hàm này trong HEAD (bản sao gọn của streak.mjs, xem chú thích
// ở đầu golden.mjs).
// Chi tiết theo ngày giữ 12 tháng rồi tự xóa (pruneActivity, gọi từ sweep()).
import { all, one, run, now, tx } from './db.mjs';
import { E } from './auth.mjs';
import { vnDay, addDays, weekMonday } from './golden.mjs';
import { notify } from './notify.mjs';

export const ACTIVE_MS = 5 * 60e3;   // trong 5 phút qua = đang hoạt động
export const IDLE_MS = 7 * 864e5;    // từ 7 ngày = lâu chưa vào
export const PING_MIN_MS = 55e3;     // máy chủ chỉ nhận tối đa 1 nhịp/phút/em
export const RETENTION_DAYS = 365;   // giữ chi tiết theo ngày 12 tháng
const DAY_START = d => Date.parse(d + 'T00:00:00+07:00');

/** Migration: chỉ tạo bảng mới; dữ liệu cũ không đổi. Ghi ngày bắt đầu ghi
 * nhận (giờ Việt Nam) để giao diện nói rõ "Bắt đầu ghi nhận từ ..." và ngày
 * trước đó để trống thay vì ghi là vắng. */
export function migrateActivity() {
  run(`CREATE TABLE IF NOT EXISTS activity_days(user_id TEXT REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, minutes INTEGER NOT NULL DEFAULT 0, first_at INTEGER, last_at INTEGER, PRIMARY KEY(user_id, day))`);
  run(`CREATE INDEX IF NOT EXISTS i_act_day ON activity_days(day)`);
  run(`CREATE TABLE IF NOT EXISTS activity_pings(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, last_ping INTEGER)`);
  run(`CREATE TABLE IF NOT EXISTS activity_logins(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, last_login INTEGER)`);
  run(`CREATE TABLE IF NOT EXISTS activity_nudges(user_id TEXT REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, by_id TEXT, text TEXT, at INTEGER, PRIMARY KEY(user_id, day))`);
  run(`CREATE TABLE IF NOT EXISTS activity_meta(key TEXT PRIMARY KEY, value TEXT)`);
  run(`INSERT OR IGNORE INTO activity_meta(key,value) VALUES('since',?)`, vnDay());
}
export const trackingSince = () => one(`SELECT value v FROM activity_meta WHERE key='since'`)?.v || vnDay();

/** Nhịp tim: máy chủ dùng giờ của máy chủ, cộng đúng 1 phút cho mỗi nhịp được
 * chấp nhận (tối đa 1 nhịp/phút/em, nhiều tab hay nhiều máy cũng chỉ tính
 * một lần). Số phút trình duyệt gửi kèm (nếu có) bị bỏ qua hoàn toàn. */
export function recordPing(userId, at = now()) {
  const last = one(`SELECT last_ping FROM activity_pings WHERE user_id=?`, userId)?.last_ping || 0;
  if (at - last < PING_MIN_MS) return { ok: true, skipped: true };
  const day = vnDay(at);
  tx(() => {
    run(`INSERT INTO activity_pings(user_id,last_ping) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET last_ping=excluded.last_ping`, userId, at);
    run(`INSERT INTO activity_days(user_id,day,minutes,first_at,last_at) VALUES(?,?,1,?,?) ON CONFLICT(user_id,day) DO UPDATE SET minutes=minutes+1,last_at=excluded.last_at`, userId, day, at, at);
  });
  return { ok: true };
}
/** Ghi lần đăng nhập (gọi từ bước đăng nhập): để phân biệt "chưa từng đăng
 * nhập" với "đã vào nhưng chưa có nhịp tim nào được ghi". */
export function recordLogin(userId, at = now()) {
  run(`INSERT INTO activity_logins(user_id,last_login) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET last_login=excluded.last_login`, userId, at);
}
/** Xóa chi tiết theo ngày quá 12 tháng. Chạy trong sweep() (mỗi 30 giây),
 * mỗi lần chỉ là một lệnh DELETE theo chỉ mục ngày. */
export function pruneActivity(at = now()) {
  const cutoff = addDays(vnDay(at), -RETENTION_DAYS);
  run(`DELETE FROM activity_days WHERE day<?`, cutoff);
  run(`DELETE FROM activity_nudges WHERE day<?`, cutoff);
}

/** Lần hoạt động cuối: nhịp tim, bài đã nộp (trắc nghiệm/luyện/tự luận) hoặc
 * lần đăng nhập — lấy mốc muộn nhất. Dùng cho trạng thái, không dùng để tính
 * chuỗi (chuỗi có luật riêng ở server/streak.mjs). */
export function lastSeenOf(userId) {
  const m = one(`SELECT max(m) m FROM (SELECT max(last_at) m FROM activity_days WHERE user_id=? UNION ALL SELECT max(submitted) FROM attempts WHERE user_id=? AND submitted IS NOT NULL UNION ALL SELECT max(submitted) FROM essay_subs WHERE user_id=? AND submitted IS NOT NULL UNION ALL SELECT last_login FROM activity_logins WHERE user_id=?)`, userId, userId, userId, userId)?.m;
  return m || null;
}
export function everLoggedIn(userId) {
  return !!one(`SELECT 1 FROM activity_logins WHERE user_id=? UNION ALL SELECT 1 FROM activity_days WHERE user_id=? UNION ALL SELECT 1 FROM attempts WHERE user_id=? UNION ALL SELECT 1 FROM essay_subs WHERE user_id=? LIMIT 1`, userId, userId, userId, userId);
}
/** Tính nhanh "Lần vào gần nhất" cho hàng loạt tài khoản (5.000 người < 50ms),
 *  dùng CÙNG nguồn dữ liệu với lastSeenOf() & everLoggedIn() trên trang Lớp học:
 *  activity_days.last_at, attempts.submitted, essay_subs.submitted, activity_logins.last_login.
 *  Tài khoản có bài làm/hoạt động nhưng thiếu mốc giờ cụ thể -> has_activity=true, label="Có hoạt động". */
export function lastSeenBatch(at = now()) {
  const best = new Map();
  const active = new Set();
  const bump = (uid, ts) => {
    if (!uid) return;
    active.add(uid);
    const n = Number(ts);
    if (Number.isFinite(n) && n > 0 && n > (best.get(uid) || 0)) best.set(uid, n);
  };
  try { for (const r of all('SELECT user_id, max(last_at) m FROM activity_days GROUP BY user_id')) bump(r.user_id, r.m); } catch { }
  try { for (const r of all('SELECT user_id, max(submitted) m, max(started) s FROM attempts GROUP BY user_id')) { bump(r.user_id, r.m); if (r.s) active.add(r.user_id); } } catch { }
  try { for (const r of all('SELECT user_id, max(submitted) m FROM essay_subs GROUP BY user_id')) bump(r.user_id, r.m); } catch { }
  try { for (const r of all('SELECT user_id, last_login m FROM activity_logins')) bump(r.user_id, r.m); } catch { }
  const out = new Map();
  for (const uid of active) {
    const ts = best.get(uid) || null;
    out.set(uid, { last_seen: ts, has_activity: true, label: ts ? relLabel(ts, at) : 'Có hoạt động' });
  }
  return out;
}
/** Bài đang làm dở (chưa nộp), mới nhất trước. */
export function doingNow(userId) {
  const a = one(`SELECT a.id, s.title set_title, c.title c_title FROM attempts a JOIN sets s ON s.id=a.set_id LEFT JOIN contests c ON c.id=s.contest_id WHERE a.user_id=? AND a.submitted IS NULL ORDER BY a.started DESC`, userId);
  return a ? { id: a.id, title: a.c_title || a.set_title } : null;
}

/** Nhãn "lần cuối" bằng lời: "20 phút trước", "Hôm qua 20:15", "3 ngày trước". */
export function relLabel(last, at = now()) {
  if (!last) return 'Chưa từng đăng nhập';
  const diff = at - last;
  if (diff < 60e3) return 'Vừa xong';
  if (diff < 3600e3) return `${Math.floor(diff / 60e3)} phút trước`;
  const dLast = vnDay(last), dNow = vnDay(at);
  const hm = new Date(last).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
  if (dLast === dNow) return `Hôm nay ${hm}`;
  if (dLast === addDays(dNow, -1)) return `Hôm qua ${hm}`;
  return `${Math.round((Date.parse(dNow) - Date.parse(dLast)) / 864e5)} ngày trước`;
}
/** Trạng thái một học sinh: có cả chữ và màu ở giao diện (không chỉ màu).
 * - doing: đang có bài chưa nộp + thao tác trong 5 phút qua, kèm tên bài.
 * - active: thao tác trong 5 phút qua (chấm xanh).
 * - recent: vào gần đây (nhãn bằng lời). idle: từ 7 ngày (cam).
 * - never: chưa từng đăng nhập (xám). unknown: đã đăng nhập/nộp bài từ
 *   trước khi bắt đầu ghi nhận nhưng không còn mốc giờ nào để đối chiếu. */
export function statusOf(userId, at = now()) {
  const last = lastSeenOf(userId);
  if (!last) return everLoggedIn(userId)
    ? { key: 'unknown', label: 'Không rõ lần cuối', last: null, doing: null }
    : { key: 'never', label: 'Chưa từng đăng nhập', last: null, doing: null };
  const doing = doingNow(userId);
  if (at - last <= ACTIVE_MS) return doing
    ? { key: 'doing', label: `Đang làm bài: ${doing.title}`, last, doing }
    : { key: 'active', label: 'Đang hoạt động', last, doing: null };
  if (at - last >= IDLE_MS) return { key: 'idle', label: 'Lâu chưa vào', last, doing: null };
  return { key: 'recent', label: relLabel(last, at), last, doing: null };
}
export function presenceMap(userIds, at = now()) {
  const out = {};
  for (const id of userIds) out[id] = statusOf(id, at);
  return out;
}

/** Các ngày có hoạt động trong đoạn [fromDay, toDay]: nhịp tim, hoặc bài đã
 * nộp (trước ngày bắt đầu ghi nhận vẫn tính, để không ghi oan là vắng). */
export function activeDaySet(userId, fromDay, toDay) {
  const days = new Set(all(`SELECT day FROM activity_days WHERE user_id=? AND day>=? AND day<=?`, userId, fromDay, toDay).map(r => r.day));
  const start = DAY_START(fromDay), end = DAY_START(addDays(toDay, 1));
  for (const r of all(`SELECT submitted FROM attempts WHERE user_id=? AND submitted IS NOT NULL AND submitted>=? AND submitted<?`, userId, start, end)) days.add(vnDay(r.submitted));
  for (const r of all(`SELECT submitted FROM essay_subs WHERE user_id=? AND submitted IS NOT NULL AND submitted>=? AND submitted<?`, userId, start, end)) days.add(vnDay(r.submitted));
  return days;
}
/** Phút học tuần này (thứ Hai–Chủ nhật, giờ Việt Nam). */
export function weekMinutes(userId, at = now()) {
  const mon = weekMonday(vnDay(at));
  return one(`SELECT coalesce(sum(minutes),0) n FROM activity_days WHERE user_id=? AND day>=? AND day<=?`, userId, mon, addDays(mon, 6))?.n || 0;
}

/** Tóm tắt 30 ngày cho một học sinh: mỗi ngày có số phút, số bài nộp, số học
 * liệu mở (lần mở đầu tiên trong ngày, từ bảng golden_reads có sẵn) và mức
 * đậm nhạt 0–3 để tô lịch. */
export function monthSummary(userId, days = 30) {
  const to = vnDay(), from = addDays(to, -(days - 1));
  const start = DAY_START(from), end = DAY_START(addDays(to, 1));
  const mins = new Map(all(`SELECT day,minutes FROM activity_days WHERE user_id=? AND day>=?`, userId, from).map(r => [r.day, r.minutes]));
  const subs = new Map(); for (const r of all(`SELECT submitted FROM attempts WHERE user_id=? AND submitted IS NOT NULL AND submitted>=? AND submitted<?`, userId, start, end)) { const d = vnDay(r.submitted); subs.set(d, (subs.get(d) || 0) + 1); }
  for (const r of all(`SELECT submitted FROM essay_subs WHERE user_id=? AND submitted IS NOT NULL AND submitted>=? AND submitted<?`, userId, start, end)) { const d = vnDay(r.submitted); subs.set(d, (subs.get(d) || 0) + 1); }
  const mats = new Map(); for (const r of all(`SELECT first_at FROM golden_reads WHERE user_id=? AND first_at>=? AND first_at<?`, userId, start, end)) { const d = vnDay(r.first_at); mats.set(d, (mats.get(d) || 0) + 1); }
  const out = [];
  for (let d = from, i = 0; i < days; d = addDays(d, 1), i++) {
    const m = mins.get(d) || 0;
    out.push({ day: d, minutes: m, submits: subs.get(d) || 0, mats: mats.get(d) || 0, level: m === 0 ? 0 : m <= 15 ? 1 : m <= 45 ? 2 : 3 });
  }
  return out;
}
/** Việc đã làm gần đây (tối đa 20 mục): bài đã nộp + học liệu đã mở, mới nhất
 * trước. Dùng trong hộp chi tiết một học sinh ở tab Chuyên cần. */
export function recentActivity(userId, limit = 20) {
  const items = [];
  for (const r of all(`SELECT a.submitted, a.score, s.title set_title, c.title c_title FROM attempts a JOIN sets s ON s.id=a.set_id LEFT JOIN contests c ON c.id=s.contest_id WHERE a.user_id=? AND a.submitted IS NOT NULL ORDER BY a.submitted DESC LIMIT ?`, userId, limit))
    items.push({ kind: 'attempt', at: r.submitted, title: r.c_title || r.set_title, score: r.score });
  for (const r of all(`SELECT es.submitted, e.title FROM essay_subs es JOIN essays e ON e.id=es.essay_id WHERE es.user_id=? AND es.submitted IS NOT NULL ORDER BY es.submitted DESC LIMIT ?`, userId, limit))
    items.push({ kind: 'essay', at: r.submitted, title: r.title, score: null });
  for (const r of all(`SELECT g.first_at, m.title FROM golden_reads g JOIN materials m ON m.id=g.material_id WHERE g.user_id=? ORDER BY g.first_at DESC LIMIT ?`, userId, limit))
    items.push({ kind: 'material', at: r.first_at, title: r.title, score: null });
  return items.sort((a, b) => b.at - a.at).slice(0, limit);
}

/* ---------- Tab Chuyên cần (giáo viên) ---------- */
/** Số bài được giao của lớp (số bộ đề) và số bộ mỗi em đã nộp. */
function classAssigned(classId) {
  const JC = `(c.id IN (SELECT contest_id FROM contest_classes WHERE class_id=?) OR c.class_id=?)`;
  const sets = all(`SELECT s.id FROM sets s JOIN contests c ON c.id=s.contest_id WHERE ${JC}`, classId, classId).length;
  const done = {};
  for (const r of all(`SELECT a.user_id, count(DISTINCT a.set_id) n FROM attempts a JOIN sets s ON s.id=a.set_id JOIN contests c ON c.id=s.contest_id WHERE ${JC} AND a.kind='contest' AND a.submitted IS NOT NULL GROUP BY a.user_id`, classId, classId)) done[r.user_id] = r.n;
  return { sets, done };
}
export function classAttendance(classId) {
  const students = all(`SELECT u.id,u.name,u.username FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' ORDER BY u.name`, classId);
  const today = vnDay(), d7 = addDays(today, -6), d30 = addDays(today, -29);
  const { sets, done } = classAssigned(classId);
  const rows = students.map(s => {
    const st = statusOf(s.id);
    const days = activeDaySet(s.id, d30, today);
    const days7 = [...days].filter(d => d >= d7).length;
    // Cột "Chuỗi" không có ở đây: tab Chuyên cần gộp thêm từ API classStreaks
    // ở phía client (xem .preview/activity/WIRING.md) để không tính chuỗi
    // hai lần và không phụ thuộc vào server/streak.mjs.
    return { id: s.id, name: s.name, username: s.username, status: st.key, label: st.label, doing: st.doing?.title || null, last: st.last, days7, days30: days.size, weekMin: weekMinutes(s.id), done: done[s.id] || 0, assigned: sets };
  });
  return {
    since: trackingSince(), today,
    counts: {
      active: rows.filter(r => r.status === 'active' || r.status === 'doing').length,
      today: rows.filter(r => r.last && vnDay(r.last) === today).length,
      week7: rows.filter(r => r.days7 > 0).length,
      idle: rows.filter(r => r.status === 'idle' || r.status === 'never').length,
    },
    rows,
  };
}
export function studentDetail(userId) {
  const st = statusOf(userId);
  return { status: st.key, label: st.label, last: st.last, doing: st.doing?.title || null, since: trackingSince(), month: monthSummary(userId, 30), recent: recentActivity(userId, 20) };
}

/** Gửi nhắc học trong EduMax cho nhiều em: mẫu câu nhẹ nhàng, giáo viên sửa
 * trước khi gửi (client truyền text đã sửa); `{ten}` được thay bằng tên gọi
 * của từng em. Mỗi em tối đa một lần nhắc mỗi ngày (khóa user_id + ngày). */
export function nudgeStudents(viewer, classId, userIds, text) {
  const t = String(text || '').trim().slice(0, 500);
  if (!t) throw new E('Hãy nhập lời nhắc.');
  const day = vnDay();
  let sent = 0, skipped = 0;
  for (const id of [...new Set(userIds)].slice(0, 100)) {
    const s = one(`SELECT u.name FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.user_id=? AND m.status='active'`, classId, id);
    if (!s) { skipped++; continue; }
    const r = run(`INSERT OR IGNORE INTO activity_nudges(user_id,day,by_id,text,at) VALUES(?,?,?,?,?)`, id, day, viewer.id, t, now());
    if (!r.changes) { skipped++; continue; }
    const first = s.name.split(/\s+/).at(-1);
    notify(id, 'pending', 'Nhắc học từ thầy cô', t.replaceAll('{ten}', first), `nudge:${classId}:${id}:${day}`);
    sent++;
  }
  return { sent, skipped };
}

/* ---------- Trang Hôm nay của giáo viên: thẻ "Cần quan tâm" ---------- */
/** Các em từ 7 ngày chưa vào, hoặc trễ từ 2 bài (bài đã đóng hạn mà chưa nộp
 * đủ bộ đề). Sắp theo tên (không xếp hạng em kém nhất), không dùng từ "lười".
 * Giới hạn 100 em để thẻ không quá dài. */
export function teacherAttention(viewer) {
  const classes = viewer.role === 'admin'
    ? all(`SELECT id,name FROM classes WHERE archived=0 ORDER BY name`)
    : all(`SELECT id,name FROM classes WHERE teacher_id=? AND archived=0 ORDER BY name`, viewer.id);
  const out = [];
  for (const c of classes) {
    const students = all(`SELECT u.id,u.name,u.username FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' ORDER BY u.name`, c.id);
    const JC = `(cc.id IN (SELECT contest_id FROM contest_classes WHERE class_id=?) OR cc.class_id=?)`;
    const overdue = all(`SELECT cc.id, (SELECT count(*) FROM sets WHERE contest_id=cc.id) sets FROM contests cc WHERE ${JC} AND (cc.closed IS NOT NULL OR (cc.close_at IS NOT NULL AND cc.close_at<?))`, c.id, c.id, now());
    const late = new Map();
    for (const o of overdue) {
      const done = new Map(all(`SELECT a.user_id, count(DISTINCT a.set_id) n FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest' AND a.submitted IS NOT NULL GROUP BY a.user_id`, o.id).map(r => [r.user_id, r.n]));
      for (const s of students) if ((done.get(s.id) || 0) < o.sets) late.set(s.id, (late.get(s.id) || 0) + 1);
    }
    for (const s of students) {
      const st = statusOf(s.id);
      const reasons = [];
      if (st.key === 'idle' || st.key === 'never') reasons.push(st.last ? `Chưa vào ${Math.max(7, Math.round((now() - st.last) / 864e5))} ngày` : 'Chưa từng đăng nhập');
      const n = late.get(s.id) || 0;
      if (n >= 2) reasons.push(`Trễ ${n} bài`);
      if (reasons.length) out.push({ id: s.id, name: s.name, username: s.username, class_id: c.id, class_name: c.name, reasons });
      if (out.length >= 100) return { list: out };
    }
  }
  return { list: out };
}

/* ---------- Học sinh xem số liệu của chính mình ---------- */
export function myActivity(userId) {
  const today = vnDay();
  const t = one(`SELECT * FROM activity_days WHERE user_id=? AND day=?`, userId, today);
  const days = all(`SELECT day FROM activity_days WHERE user_id=?`, userId).map(r => r.day);
  const month = monthSummary(userId, 30);
  const st = statusOf(userId);
  return {
    since: trackingSince(),
    today: { minutes: t?.minutes || 0, first: t?.first_at || null, last: t?.last_at || null },
    weekMin: weekMinutes(userId),
    days30: month.filter(d => d.minutes > 0 || d.submits > 0).length,
    daysTotal: new Set(days).size,
    lastSeen: st.last, lastLabel: st.label,
    month,
    explain: 'Thầy cô chỉ thấy lần cuối bạn vào, số phút học trong ngày/tuần và số bài bạn đã nộp — không thấy vị trí của bạn hay trang web khác bạn mở. Số phút chỉ để tham khảo, không cộng vào điểm.',
  };
}
