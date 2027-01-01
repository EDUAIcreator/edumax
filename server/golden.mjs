// Bảng vàng người học — điểm tích lũy (phần 2).
// Điểm này TÁCH HOÀN TOÀN khỏi điểm học tập và chuỗi học tập: không cộng vào
// điểm bài làm, không đổi chuỗi. Mọi con số do máy chủ cộng từ hoạt động
// thật, không nhận số điểm từ trình duyệt. Sổ điểm (golden_ledger) ghi từng
// lần cộng với khóa duy nhất để không cộng trùng; bảng tổng hợp
// (golden_totals) cập nhật cùng lúc và tính lại được từ sổ điểm.
// Ngày tính theo giờ Việt Nam (Asia/Ho_Chi_Minh). Các hàm ngày dưới đây là
// bản sao gọn của server/streak.mjs để golden.mjs không phụ thuộc vào
// streak (streak có thể chưa có khi bảng vàng được cài đặt).
import { all, one, run, uid, now, tx } from './db.mjs';
import { E, limit, log } from './auth.mjs';
import { answered, percent, activeQs } from './grading.mjs';
import { workMs } from './attempt-time.mjs'; /* --- Chờ chấm C (B): ngưỡng "quá
 * nhanh" tính theo tổng thời gian làm thật (các phiên), không phải
 * submitted − started — bài mở lại hôm sau không bị tính sai. --- */

export const VN = 7 * 36e5;
export const vnDay = (ts = now()) => new Date(ts + VN).toISOString().slice(0, 10);
const D = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const fmt = ms => new Date(ms).toISOString().slice(0, 10);
export const addDays = (s, n) => fmt(D(s) + n * 864e5);
/** Thứ Hai của tuần chứa ngày s (tuần tính từ thứ Hai). */
export const weekMonday = s => { const ms = D(s), dow = (new Date(ms).getUTCDay() + 6) % 7; return fmt(ms - dow * 864e5); };
export const dayStartMs = day => Date.parse(day + 'T00:00:00+07:00');

run(`CREATE TABLE IF NOT EXISTS golden_ledger(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, points INTEGER NOT NULL, ref TEXT, day TEXT NOT NULL, at INTEGER NOT NULL, ukey TEXT NOT NULL UNIQUE, reason TEXT, by_id TEXT)`);
run(`CREATE INDEX IF NOT EXISTS i_gled_user ON golden_ledger(user_id, day)`);
run(`CREATE INDEX IF NOT EXISTS i_gled_kind ON golden_ledger(user_id, kind, at)`);
run(`CREATE TABLE IF NOT EXISTS golden_totals(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, total INTEGER NOT NULL DEFAULT 0, updated INTEGER)`);
run(`CREATE TABLE IF NOT EXISTS golden_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
run(`CREATE TABLE IF NOT EXISTS golden_badges(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, key TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(user_id, key))`);
run(`CREATE TABLE IF NOT EXISTS golden_reads(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, material_id TEXT NOT NULL, first_at INTEGER NOT NULL, awarded INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id, material_id))`);
run(`CREATE TABLE IF NOT EXISTS golden_goodq(thread_id TEXT PRIMARY KEY, by_id TEXT, at INTEGER)`);

export const KIND_LABELS = { attendance: 'Điểm danh', material: 'Đọc học liệu', exam: 'Làm đề nghiêm túc', mistake: 'Ôn câu sai', goodq: 'Câu hỏi hay', revoke: 'Quản trị viên thu hồi điểm' };
/** Huy hiệu và khung ảnh đại diện theo mốc điểm tích lũy (thay cho voucher
 * và đề VIP của bảng vàng cũ trên Firebase — bảng mới không có hai thứ đó). */
export const GOLDEN_BADGES = [
  { key: 'gold20', at: 20, label: 'Cột mốc 20 điểm', desc: 'Đạt 20 điểm tích lũy trên Bảng vàng', ring: '#B07845' },
  { key: 'gold100', at: 100, label: 'Cột mốc 100 điểm', desc: 'Đạt 100 điểm tích lũy trên Bảng vàng', ring: '#8A97A5' },
  { key: 'gold300', at: 300, label: 'Cột mốc 300 điểm', desc: 'Đạt 300 điểm tích lũy trên Bảng vàng', ring: '#D4A017' },
  { key: 'gold1000', at: 1000, label: 'Cột mốc 1.000 điểm', desc: 'Đạt 1.000 điểm tích lũy trên Bảng vàng', ring: '#38BDF8' },
];
export const frameFor = total => total >= 1000 ? { tier: 4, label: 'Kim cương', color: '#38BDF8' } : total >= 300 ? { tier: 3, label: 'Vàng', color: '#D4A017' } : total >= 100 ? { tier: 2, label: 'Bạc', color: '#8A97A5' } : total >= 20 ? { tier: 1, label: 'Đồng', color: '#B07845' } : { tier: 0, label: '', color: '#94A3B8' };

/* ---------- Mức điểm (quản trị viên chỉnh được; đổi mức không đổi điểm đã có) ---------- */
export const RATE_DEFS = {
  attendance: [1, 0, 10, 'Điểm danh mỗi ngày'],
  material: [1, 0, 10, 'Đọc một học liệu (lần đầu)'],
  material_daily_max: [5, 0, 30, 'Tối đa điểm đọc học liệu mỗi ngày'],
  exam: [2, 0, 10, 'Làm một đề nghiêm túc'],
  mistake: [2, 0, 10, 'Ôn đủ câu sai đến hạn mỗi ngày'],
  goodq: [1, 0, 10, 'Câu hỏi được giáo viên đánh dấu hay'],
  goodq_daily_max: [3, 0, 10, 'Tối đa điểm câu hỏi hay mỗi ngày'],
  daily_cap: [30, 0, 100, 'Tối đa điểm mỗi ngày'],
  material_min_seconds: [60, 0, 3600, 'Thời gian mở học liệu tối thiểu (giây)'],
  exam_min_seconds: [60, 0, 3600, 'Thời gian làm bài tối thiểu (giây)'],
  exam_min_answered: [80, 0, 100, 'Tỉ lệ câu đã trả lời tối thiểu (%)'],
  exam_min_correct: [30, 0, 100, 'Tỉ lệ câu đúng tối thiểu (%)'],
  exam_window_days: [7, 1, 30, 'Mỗi đề chỉ tính lần đầu trong N ngày'],
};
export function getRates() {
  const out = {};
  for (const [k, [d]] of Object.entries(RATE_DEFS)) out[k] = d;
  for (const r of all('SELECT key,value FROM golden_settings')) if (r.key in out) { const n = Number(r.value); if (Number.isFinite(n)) out[r.key] = n; }
  return out;
}
export function setRates(patch) {
  const out = getRates();
  for (const [k, v] of Object.entries(patch || {})) {
    if (!(k in RATE_DEFS)) throw new E(`Mức “${k}” không tồn tại.`);
    const [, lo, hi, label] = RATE_DEFS[k], n = Number(v);
    if (!Number.isInteger(n) || n < lo || n > hi) throw new E(`${label} phải từ ${lo} đến ${hi}.`);
    out[k] = n;
    run(`INSERT INTO golden_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, k, String(n));
  }
  return out;
}

/* ---------- Cộng điểm (duy nhất qua đây) ---------- */
export function totalOf(userId) { return one('SELECT total FROM golden_totals WHERE user_id=?', userId)?.total || 0; }
export function todayEarned(userId, day = vnDay()) { return one('SELECT coalesce(sum(points),0) n FROM golden_ledger WHERE user_id=? AND day=? AND points>0', userId, day).n; }
/** Cộng điểm cho học sinh. Trả về {awarded, total, newBadges, reason}.
 * reason: 'duplicate' (đã cộng rồi), 'cap' (đã chạm trần ngày), 'not-student'. */
export function awardPoints(userId, kind, points, ukey, ref = null, opts = {}) {
  const u = one('SELECT role FROM users WHERE id=?', userId);
  if (!u || u.role !== 'student') return { awarded: 0, total: totalOf(userId), newBadges: [], reason: 'not-student' };
  return tx(() => {
    if (one('SELECT 1 FROM golden_ledger WHERE ukey=?', ukey)) return { awarded: 0, total: totalOf(userId), newBadges: [], reason: 'duplicate' };
    const rates = getRates(), day = vnDay();
    let room = rates.daily_cap - todayEarned(userId, day);
    if (opts.kindMax !== undefined && opts.kindMax !== null) {
      const kindToday = one('SELECT coalesce(sum(points),0) n FROM golden_ledger WHERE user_id=? AND kind=? AND day=? AND points>0', userId, kind, day).n;
      room = Math.min(room, opts.kindMax - kindToday);
    }
    const grant = Math.max(0, Math.min(points, room));
    if (grant <= 0) return { awarded: 0, total: totalOf(userId), newBadges: [], reason: 'cap' };
    const before = totalOf(userId);
    run('INSERT INTO golden_ledger(id,user_id,kind,points,ref,day,at,ukey) VALUES(?,?,?,?,?,?,?,?)', uid(), userId, kind, grant, ref, day, now(), ukey);
    run(`INSERT INTO golden_totals(user_id,total,updated) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET total=total+excluded.total,updated=excluded.updated`, userId, grant, now());
    const total = before + grant, fresh = [];
    for (const b of GOLDEN_BADGES) if (before < b.at && total >= b.at) { run('INSERT OR IGNORE INTO golden_badges(user_id,key,at) VALUES(?,?,?)', userId, b.key, now()); fresh.push(b); }
    return { awarded: grant, total, newBadges: fresh };
  });
}
/** Tính lại bảng tổng hợp từ sổ điểm (đối soát; tổng không âm). */
export function recomputeTotals(userId) {
  const ids = userId ? [userId] : all('SELECT DISTINCT user_id FROM golden_ledger').map(r => r.user_id);
  let n = 0;
  for (const id of ids) {
    const total = Math.max(0, one('SELECT coalesce(sum(points),0) n FROM golden_ledger WHERE user_id=?', id).n);
    run(`INSERT INTO golden_totals(user_id,total,updated) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET total=excluded.total,updated=excluded.updated`, id, total, now()); n++;
  }
  return { users: n };
}
/** Thu hồi điểm gian lận: ghi dòng âm vào sổ (kèm lý do, người thu hồi). */
export function revokePoints(adminUser, userId, points, reason) {
  const u = one('SELECT * FROM users WHERE id=? AND role=?', userId, 'student');
  if (!u) throw new E('Không tìm thấy học sinh.');
  const n = Number(points);
  if (!Number.isInteger(n) || n < 1 || n > 10000) throw new E('Số điểm thu hồi phải từ 1 đến 10.000.');
  const why = String(reason || '').normalize('NFC').trim();
  if (!why) throw new E('Thu hồi điểm phải ghi lý do.');
  if (why.length > 500) throw new E('Lý do tối đa 500 ký tự.');
  tx(() => {
    run('INSERT INTO golden_ledger(id,user_id,kind,points,ref,day,at,ukey,reason,by_id) VALUES(?,?,?,?,?,?,?,?,?,?)', uid(), userId, 'revoke', -n, null, vnDay(), now(), 'revoke:' + userId + ':' + uid(), why, adminUser.id);
    run(`INSERT INTO golden_totals(user_id,total,updated) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET total=max(0,total-?),updated=excluded.updated`, userId, 0, now(), n);
  });
  log(adminUser, 'thu hồi điểm bảng vàng', `${userId} -${n}: ${why}`);
  bustGoldenCache(); // điểm trên bảng đổi -> tính lại bảng công khai ở lần đọc sau
  return { total: totalOf(userId) };
}
export function historyFor(userId, limitN = 50) {
  return all('SELECT kind,points,ref,day,at,reason FROM golden_ledger WHERE user_id=? ORDER BY at DESC LIMIT ?', userId, limitN)
    .map(r => ({ kind: r.kind, label: KIND_LABELS[r.kind] || r.kind, points: r.points, day: r.day, at: r.at, reason: r.reason || null }));
}

/* ---------- Các nguồn cộng điểm (máy chủ tự gọi từ hoạt động thật) ---------- */
/** Điểm danh: +1, một lần mỗi ngày. */
export function awardAttendance(userId) {
  const day = vnDay();
  return { ...awardPoints(userId, 'attendance', getRates().attendance, `attend:${userId}:${day}`), day, attended: !!one('SELECT 1 FROM golden_ledger WHERE ukey=?', `attend:${userId}:${day}`) };
}
/** Đọc học liệu: +1 mỗi học liệu, chỉ lần đầu; cần mở đủ thời gian tối thiểu
 * (tính theo giờ máy chủ: lần mở đầu ghi first_at, lần gọi sau đủ số giây
 * mới cộng). Tối đa material_daily_max điểm/ngày. */
export function recordRead(userId, materialId) {
  const rates = getRates();
  const row = one('SELECT * FROM golden_reads WHERE user_id=? AND material_id=?', userId, materialId);
  if (row?.awarded) return { awarded: 0, total: totalOf(userId), secondsLeft: 0, already: true };
  if (!row) { run('INSERT INTO golden_reads(user_id,material_id,first_at) VALUES(?,?,?)', userId, materialId, now()); return { awarded: 0, total: totalOf(userId), secondsLeft: rates.material_min_seconds, already: false }; }
  const elapsed = Math.floor((now() - row.first_at) / 1000);
  if (elapsed < rates.material_min_seconds) return { awarded: 0, total: totalOf(userId), secondsLeft: rates.material_min_seconds - elapsed, already: false };
  const r = awardPoints(userId, 'material', rates.material, `material:${userId}:${materialId}`, materialId, { kindMax: rates.material_daily_max });
  if (r.awarded > 0) run('UPDATE golden_reads SET awarded=1 WHERE user_id=? AND material_id=?', userId, materialId);
  return { ...r, secondsLeft: 0, already: false };
}
/** Làm đề nghiêm túc: +2 khi trả lời từ 80% số câu, làm đủ thời gian tối
 * thiểu và đúng từ 30% (tính trên câu chấm tự động; câu tự luận chưa chấm
 * không tính vào tỉ lệ đúng). Mỗi đề chỉ tính lần đầu trong 7 ngày.
 * Bài làm thử (trial) và bài của giáo viên/quản trị không được tính.
 * Gọi từ finish() trong api.mjs — bọc try/catch ở bên gọi để lỗi cộng điểm
 * không làm hỏng việc nộp bài. */
export function maybeAwardExam(a, s, r) {
  if (!a || !s || a.kind === 'trial') return { awarded: 0, reason: 'trial' };
  const u = one('SELECT role FROM users WHERE id=?', a.user_id);
  if (!u || u.role !== 'student') return { awarded: 0, reason: 'not-student' };
  const rates = getRates();
  const content = JSON.parse(s.content || '[]'), saved = JSON.parse(a.saved || '{}');
  const qs = activeQs(content, a.branch);
  const autoQs = qs.filter(q => q.type !== 'essay');
  if (!autoQs.length) return { awarded: 0, reason: 'essay-only' };
  const answeredCount = qs.filter(q => answered(q, saved[q.id])).length;
  const correctCount = autoQs.filter(q => percent(q, JSON.parse(s.answers || '{}')[q.id], saved[q.id]) === 100).length;
  const spent = workMs(a.id); // tổng thời gian làm thật (các phiên); bài mở lại hôm sau không bị tính cả lúc đã đóng
  if (answeredCount * 100 < rates.exam_min_answered * qs.length) return { awarded: 0, reason: 'too-few-answered' };
  if (correctCount * 100 < rates.exam_min_correct * autoQs.length) return { awarded: 0, reason: 'too-few-correct' };
  if (spent < rates.exam_min_seconds * 1000) return { awarded: 0, reason: 'too-fast' };
  const examId = s.exam_id || s.id;
  const windowStart = now() - rates.exam_window_days * 864e5;
  if (one(`SELECT 1 FROM golden_ledger WHERE user_id=? AND kind='exam' AND ref=? AND at>?`, a.user_id, examId, windowStart)) return { awarded: 0, reason: 'window' };
  return awardPoints(a.user_id, 'exam', rates.exam, `exam:${a.user_id}:${examId}:${a.id}`, examId);
}
/** Ôn đủ câu sai đến hạn: +2 mỗi ngày. Đủ khi đã ôn min(5, số câu đến hạn)
 * câu khác nhau trong ngày (số câu đến hạn = câu đã ôn hôm nay + câu vẫn
 * đang đến hạn). Đọc từ bảng mistake_reviews (nguồn chung với chuỗi học
 * tập — không ghi thêm bảng nào khác). */
export function maybeAwardMistake(userId) {
  const day = vnDay(), start = dayStartMs(day), end = start + 864e5;
  const reviewed = all('SELECT DISTINCT mistake_id FROM mistake_reviews WHERE user_id=? AND at>=? AND at<?', userId, start, end).length;
  if (!reviewed) return { awarded: 0, reason: 'none' };
  const stillDue = one('SELECT count(*) n FROM mistakes WHERE user_id=? AND mastered=0 AND due<=?', userId, day).n;
  const pool = reviewed + stillDue;
  if (reviewed < Math.min(5, pool)) return { awarded: 0, reason: 'not-enough' };
  return awardPoints(userId, 'mistake', getRates().mistake, `mistake:${userId}:${day}`);
}
/** Câu hỏi được giáo viên đánh dấu hay: +1, tối đa 3/ngày. Chỉ bật khi đã
 * có mục hỏi đáp (bảng collab_qa): chưa có bảng thì từ chối rõ ràng thay vì
 * lỗi 500. Đánh dấu rồi bỏ đánh dấu thì điểm đã cộng vẫn giữ. */
export function markGoodQuestion(teacher, threadId, good) {
  if (!one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='collab_qa'")) throw new E('Mục hỏi đáp chưa sẵn sàng.');
  const t = one('SELECT * FROM collab_qa WHERE id=?', threadId);
  if (!t) throw new E('Không tìm thấy câu hỏi.', 404);
  /* --- Chăm học chỉ đọc với quản trị (mục 3, 28/12): quản trị không được
     đánh dấu câu hỏi hay (+1 điểm Chăm học); chỉ giáo viên của lớp đó. --- */
  const isTeacher = teacher.role === 'teacher' && !!one('SELECT 1 FROM classes WHERE id=? AND teacher_id=?', t.class_id, teacher.id);
  if (!isTeacher) throw new E('Chỉ giáo viên của lớp mới đánh dấu được.', 403);
  if (!good) { run('DELETE FROM golden_goodq WHERE thread_id=?', threadId); return { good: false, awarded: 0 }; }
  const isNew = !one('SELECT 1 FROM golden_goodq WHERE thread_id=?', threadId);
  run('INSERT OR IGNORE INTO golden_goodq(thread_id,by_id,at) VALUES(?,?,?)', threadId, teacher.id, now());
  if (!isNew) return { good: true, awarded: 0 };
  const rates = getRates();
  const r = awardPoints(t.author_id, 'goodq', rates.goodq, `goodq:${threadId}`, threadId, { kindMax: rates.goodq_daily_max });
  return { good: true, ...r };
}
export const isGoodQuestion = threadId => !!one('SELECT 1 FROM golden_goodq WHERE thread_id=?', threadId);

/** Tóm tắt cho thẻ Bảng vàng ở trang tổng quan của học sinh. */
export function goldenMine(userId) {
  const today = vnDay();
  const total = totalOf(userId);
  const todayPts = one('SELECT coalesce(sum(points),0) n FROM golden_ledger WHERE user_id=? AND day=?', userId, today).n;
  const badges = all('SELECT key,at FROM golden_badges WHERE user_id=? ORDER BY at', userId)
    .map(r => GOLDEN_BADGES.find(b => b.key === r.key)).filter(Boolean);
  return { today: todayPts, total, attended: !!one('SELECT 1 FROM golden_ledger WHERE ukey=?', `attend:${userId}:${today}`), badges, frame: frameFor(total) };
}

/* ================= Phần 5: riêng tư =================
   Học sinh KHÔNG công khai theo mặc định. Bảng chỉ hiện biệt danh, ảnh đại
   diện mẫu và điểm — không bao giờ hiện tên thật, tên đăng nhập, lớp, trường.
   Tắt công khai thì biến khỏi bảng ngay (cache bảng ở phần 3 tối đa 60 giây). */
run(`CREATE TABLE IF NOT EXISTS golden_profiles(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, nickname TEXT, nick_fold TEXT UNIQUE, avatar TEXT NOT NULL DEFAULT 'ca-heo', public INTEGER NOT NULL DEFAULT 0, updated INTEGER)`);
run(`CREATE TABLE IF NOT EXISTS golden_class_off(class_id TEXT PRIMARY KEY REFERENCES classes(id) ON DELETE CASCADE, by_id TEXT, at INTEGER)`);
run(`CREATE TABLE IF NOT EXISTS golden_reports(id TEXT PRIMARY KEY, target_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, by_id TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created INTEGER NOT NULL)`);

export const AVATAR_KEYS = ['ca-heo', 'sao-bien', 'rua', 'ca', 'so', 'ngoc-trai', 'thuyen', 'mat-troi'];
const defaultAvatar = userId => { let h = 0; for (const c of userId) h = (h * 31 + c.charCodeAt(0)) >>> 0; return AVATAR_KEYS[h % AVATAR_KEYS.length]; };
/** Gập chuỗi để so sánh/so trùng: bỏ dấu, bỏ khoảng trắng và ký tự đặc biệt.
 * 'đ' phải đổi thành 'd' trước vì NFD không tách được chữ đ. */
export const nickFold = s => String(s || '').normalize('NFC').trim().toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
/** Từ cấm trong biệt danh (dạng đã gập). Từ ngắn chỉ chặn khi đứng riêng thành
 * một từ; từ dài chặn cả khi nằm trong biệt danh (chống mạo danh quản trị). */
const BAD_TOKEN = new Set(['dit', 'du', 'cac', 'lon', 'deo', 'vai', 'cut', 'buoi', 'chim', 'lol', 'dm', 'vcl', 'vl', 'dcm', 'mod', 'sex', 'fuck', 'shit']);
const BAD_SUB = ['admin', 'edumax', 'quantri', 'hethong', 'owner', 'support', 'bitch', 'dick', 'pussy', 'porn'];
/** Kiểm tra biệt danh. user = dòng users của người đặt (để chặn trùng tên thật
 * / tên đăng nhập). Ném E với lý do rõ ràng khi không đạt. */
export function validateNickname(nickname, user) {
  const s = String(nickname ?? '').normalize('NFC').trim();
  if (!s) throw new E('Hãy nhập biệt danh.');
  const len = [...s].length;
  if (len < 3) throw new E('Biệt danh cần ít nhất 3 ký tự.');
  if (len > 20) throw new E('Biệt danh tối đa 20 ký tự.');
  if (!/^[\p{L}\p{N} _-]+$/u.test(s)) throw new E('Biệt danh chỉ dùng chữ, số, khoảng trắng, gạch dưới và gạch ngang.');
  const folded = nickFold(s), compact = folded;
  const tokens = s.split(/[\s_-]+/).map(nickFold).filter(Boolean);
  if (tokens.some(t => BAD_TOKEN.has(t))) throw new E('Biệt danh chứa từ không phù hợp.');
  if (BAD_SUB.some(w => compact.includes(w))) throw new E('Biệt danh chứa từ không phù hợp.');
  const digits = s.replace(/\D/g, '');
  if (/\d{7,}/.test(s) || digits.length >= 9) throw new E('Biệt danh không được chứa số điện thoại.');
  if (/https?:|www\.|\.(com|vn|net|org|io|me)\b/i.test(s)) throw new E('Biệt danh không được chứa đường link.');
  if (user) {
    if (folded && (folded === nickFold(user.name) || folded === nickFold(user.username))) throw new E('Biệt danh không được trùng tên thật hoặc tên đăng nhập của bạn.');
    const un = nickFold(user.username);
    if (un.length >= 3 && folded.includes(un)) throw new E('Biệt danh không được chứa tên đăng nhập của bạn.');
  }
  const clash = one('SELECT user_id FROM golden_profiles WHERE nick_fold=?', folded);
  if (clash && (!user || clash.user_id !== user.id)) throw new E('Biệt danh này đã có người dùng. Hãy chọn tên khác.');
  return s;
}
export function ensureProfile(userId) {
  run(`INSERT OR IGNORE INTO golden_profiles(user_id,avatar,public,updated) VALUES(?,?,0,?)`, userId, defaultAvatar(userId), now());
  return one('SELECT * FROM golden_profiles WHERE user_id=?', userId);
}
export function getProfile(userId) { ensureProfile(userId); return one('SELECT * FROM golden_profiles WHERE user_id=?', userId); }
/** Học sinh tự đặt biệt danh / ảnh đại diện / bật-tắt công khai. Bật công khai
 * bắt buộc phải có biệt danh. Trả về hồ sơ sau khi lưu. */
export function setProfile(user, d) {
  const cur = ensureProfile(user.id);
  const next = { nickname: cur.nickname, avatar: cur.avatar, pub: cur.public };
  if (d.nickname !== undefined) {
    const v = String(d.nickname ?? '').trim();
    next.nickname = v ? validateNickname(v, user) : null;
  }
  if (d.avatar !== undefined) {
    if (!AVATAR_KEYS.includes(d.avatar)) throw new E('Ảnh đại diện không hợp lệ.');
    next.avatar = d.avatar;
  }
  if (d.public !== undefined) next.pub = d.public ? 1 : 0;
  if (next.pub === 1 && !next.nickname) throw new E('Hãy chọn biệt danh trước khi công khai.');
  run('UPDATE golden_profiles SET nickname=?,nick_fold=?,avatar=?,public=?,updated=? WHERE user_id=?',
    next.nickname, next.nickname ? nickFold(next.nickname) : null, next.avatar, next.pub, now(), user.id);
  bustGoldenCache(); // bật/tắt công khai hoặc đổi biệt danh -> bảng công khai đổi ngay
  return { nickname: next.nickname, avatar: next.avatar, public: !!next.pub };
}
/** Học sinh có xuất hiện trên bảng công khai không: đã bật + toàn cục chưa tắt
 * + không lớp nào đang học bị tắt bảng. Cần >0 điểm mới hiện (kiểm tra ở bảng). */
export function isVisibleOnBoard(userId) {
  const p = one('SELECT public FROM golden_profiles WHERE user_id=?', userId);
  if (!p?.public) return false;
  /* --- Xóa người dùng (tính năng 5): tài khoản đã xóa không hiện bảng vàng. --- */
  if (one("SELECT 1 FROM users WHERE id=? AND status='deleted'", userId)) return false;
  if (one("SELECT value FROM golden_settings WHERE key='public_off'")?.value === '1') return false;
  const off = one(`SELECT 1 FROM golden_class_off o JOIN members mb ON mb.class_id=o.class_id WHERE mb.user_id=?`, userId);
  return !off;
}
export const globalPublicOff = () => one("SELECT value FROM golden_settings WHERE key='public_off'")?.value === '1';
export function setGlobalOff(off) {
  run(`INSERT INTO golden_settings(key,value) VALUES('public_off',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, off ? '1' : '0');
  bustGoldenCache();
  return { off: !!off };
}
/** Giáo viên tắt bảng cho lớp mình (chỉ lớp mình dạy). Quản trị viên CHỈ
 * XEM bảng Chăm học nên không tắt/mở được (mục 3, 28/12 — chặn ở máy chủ,
 * không chỉ ẩn nút). */
export function setClassOff(user, classId, off) {
  const c = one('SELECT * FROM classes WHERE id=?', classId);
  if (!c) throw new E('Không tìm thấy lớp.', 404);
  if (user.role !== 'teacher' || c.teacher_id !== user.id) throw new E('Chỉ giáo viên của lớp mới tắt được bảng cho lớp mình.', 403);
  if (off) run('INSERT OR IGNORE INTO golden_class_off(class_id,by_id,at) VALUES(?,?,?)', classId, user.id, now());
  else run('DELETE FROM golden_class_off WHERE class_id=?', classId);
  bustGoldenCache(); // lớp bị tắt bảng -> học sinh lớp đó biến khỏi bảng ngay
  return { off: !!off };
}
export function classesOffFor(user) {
  if (user.role === 'admin') return all('SELECT c.id,c.name,1 off FROM golden_class_off o JOIN classes c ON c.id=o.class_id ORDER BY c.name');
  return all('SELECT c.id,c.name,CASE WHEN o.class_id IS NULL THEN 0 ELSE 1 END off FROM classes c LEFT JOIN golden_class_off o ON o.class_id=c.id WHERE c.teacher_id=? ORDER BY c.name', user.id);
}
/** Báo cáo một biệt danh (tìm theo biệt danh, không cần biết id nội bộ). */
export function reportNickname(user, nickname, reason) {
  limit('grep' + user.id, 5, 6e4);
  const why = String(reason || '').normalize('NFC').trim();
  if (!why) throw new E('Hãy ghi rõ lý do báo cáo.');
  if (why.length > 500) throw new E('Lý do tối đa 500 ký tự.');
  const p = one('SELECT user_id FROM golden_profiles WHERE nick_fold=?', nickFold(nickname));
  if (!p) throw new E('Không tìm thấy biệt danh này.', 404);
  if (p.user_id === user.id) throw new E('Không tự báo cáo chính mình.');
  run('INSERT INTO golden_reports(id,target_user_id,by_id,reason,created) VALUES(?,?,?,?,?)', uid(), p.user_id, user.id, why, now());
  return { ok: true };
}
export function listReports() {
  return all(`SELECT r.id,r.reason,r.status,r.created,p.nickname target_nick,u.name by_name FROM golden_reports r JOIN golden_profiles p ON p.user_id=r.target_user_id JOIN users u ON u.id=r.by_id ORDER BY r.created DESC LIMIT 100`);
}
export function resolveReport(id) { run("UPDATE golden_reports SET status='done' WHERE id=?", id); return { ok: true }; }
/** Quản trị viên đổi biệt danh của học sinh (cùng luật kiểm tra; xóa trắng để
 * bắt đặt lại thì biệt danh về trống và công khai tự tắt). */
export function setNicknameAdmin(adminUser, userId, nickname) {
  const u = one('SELECT * FROM users WHERE id=?', userId);
  if (!u) throw new E('Không tìm thấy học sinh.', 404);
  ensureProfile(userId);
  const v = String(nickname ?? '').trim();
  const nick = v ? validateNickname(v, u) : null;
  run('UPDATE golden_profiles SET nickname=?,nick_fold=?,public=?,updated=? WHERE user_id=?', nick, nick ? nickFold(nick) : null, nick ? one('SELECT public FROM golden_profiles WHERE user_id=?', userId).public : 0, now(), userId);
  log(adminUser, 'đổi biệt danh bảng vàng', `${userId} -> ${nick || '(xóa)'}`);
  bustGoldenCache();
  return { nickname: nick };
}
/** Xem trước: đúng những gì bảng công khai sẽ hiện cho học sinh này. */
export function previewFor(userId) {
  const p = getProfile(userId), total = totalOf(userId);
  return { nickname: p.nickname, avatar: p.avatar, frame: frameFor(total), points: total, visible: isVisibleOnBoard(userId) };
}

/* ================= Phần 3: bảng cá nhân ================= */
/** Bảng công khai chỉ trả biệt danh, ảnh mẫu, khung và điểm — không id nội
 * bộ, không tên thật, tên đăng nhập, lớp hay trường. Khung lấy theo tổng
 * tích lũy mọi thời gian (thành tích), còn điểm xếp hạng lấy theo kỳ.
 * Cache 60 giây cho API công khai; đổi hiển thị (bật/tắt công khai, tắt
 * bảng lớp, tắt toàn cục, đổi biệt danh, thu hồi điểm) xóa cache ngay nên
 * học sinh biến khỏi bảng trong vòng 1 phút, thực tế là ngay lập tức. */
const GB_CACHE = new Map();
export function bustGoldenCache() { GB_CACHE.clear(); }
function boardPoints(userId, from) {
  const r = one(from ? 'SELECT coalesce(SUM(points),0) p FROM golden_ledger WHERE user_id=? AND day>=?' : 'SELECT coalesce(SUM(points),0) p FROM golden_ledger WHERE user_id=?', ...(from ? [userId, from] : [userId]));
  return r?.p || 0;
}
export function boardData(period, selfId) {
  const p = ['week', 'month', 'all'].includes(period) ? period : 'week';
  const day = vnDay();
  const from = p === 'week' ? weekMonday(day) : p === 'month' ? day.slice(0, 8) + '01' : null;
  let rows = [];
  if (!globalPublicOff()) {
    rows = all(`SELECT u.id user_id, u.name, pr.avatar, coalesce(SUM(l.points),0) pts,
      (SELECT group_concat(cn, ', ') FROM (SELECT DISTINCT c.name cn FROM members mb JOIN classes c ON c.id=mb.class_id WHERE mb.user_id=u.id AND mb.status='active' AND c.archived=0 ORDER BY c.name)) class_name
      FROM users u
      LEFT JOIN golden_profiles pr ON pr.user_id=u.id
      LEFT JOIN golden_ledger l ON l.user_id=u.id ${from ? 'AND l.day>=?' : ''}
      WHERE u.role='student' AND u.status='active'
        AND NOT EXISTS (SELECT 1 FROM golden_class_off o JOIN members mb ON mb.class_id=o.class_id WHERE mb.user_id=u.id)
      GROUP BY u.id HAVING pts>0 ORDER BY pts DESC, u.name ASC`, ...(from ? [from] : []));
  }
  // Bằng điểm thì đồng hạng: hạng = 1 + số người có điểm cao hơn (1, 2, 2, 4).
  // Hiển thị Họ và tên thật + tên lớp của học sinh (không hiển thị tên tài khoản/username), công khai luôn.
  const ranked = rows.map(r => ({ rank: 1 + rows.filter(x => x.pts > r.pts).length, name: r.name, nickname: r.name, className: r.class_name || '', avatar: r.avatar || defaultAvatar(r.user_id), frame: frameFor(totalOf(r.user_id)), points: r.pts }));
  let me = null;
  if (selfId && one('SELECT role FROM users WHERE id=?', selfId)?.role === 'student') {
    const mine = boardPoints(selfId, from);
    if (mine > 0) {
      const higher = rows.filter(r => r.user_id !== selfId && r.pts > mine);
      const next = higher.length ? Math.min(...higher.map(r => r.pts)) : null;
      me = { rank: 1 + higher.length, points: mine, toNext: next === null ? null : next - mine, visible: !globalPublicOff() };
    } else me = { rank: null, points: 0, toNext: null, visible: !globalPublicOff() };
  }
  // Tổng điểm toàn trường: tổng hợp, không cần học sinh đồng ý, không hiện cá nhân nào.
  const school = one('SELECT coalesce(SUM(total),0) s FROM golden_totals')?.s || 0;
  return { period: p, top: ranked.slice(0, 10), total: ranked.length, me, school };
}
/** API công khai chỉ-đọc cho bảng vàng (dùng qua GET /api/golden-board).
 * Giới hạn 30 lần/phút/IP. Không trả hạng của người xem (không có phiên). */
export function publicGoldenBoard(period, ip) {
  limit('gb' + (ip || 'x'), 30, 6e4);
  const p = ['week', 'month', 'all'].includes(period) ? period : 'week';
  if (globalPublicOff()) return { period: p, top: [], total: 0, school: 0, disabled: true };
  const hit = GB_CACHE.get(p);
  if (hit && now() - hit.at < 60000) return hit.data;
  const d = boardData(p, null);
  const data = { period: p, top: d.top, total: d.total, school: d.school };
  GB_CACHE.set(p, { at: now(), data });
  return data;
}
