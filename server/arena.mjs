// Đấu trường (Arena) — phần 1: Luyện với cá heo (chơi với máy).
//
// Nguyên tắc (theo .arena-design/THIET-KE.md): máy chủ là trọng tài duy
// nhất (giờ, đáp án, điểm đều do máy chủ tính); đáp án không xuống trình
// duyệt trước khi câu đó kết thúc; mọi lần ghi đều idempotent (UNIQUE +
// kiểm tra trạng thái trong tx()); trận đấu KHÔNG tạo dòng attempts/sets
// (không chạm dữ liệu thi cử); điểm đấu tách riêng điểm học tập.
// Bot: 3 mức — Cá heo Con (8–16s, ~55% đúng), Cá heo Nhanh (4–9s, ~75%),
// Cá heo Thủ lĩnh (2–5s, ~90%). Bot được bốc thăm xác định từ hash của
// (match_id, số câu, mức) nên không cần lưu kế hoạch trả lời của bot;
// hiển thị RÕ là máy, không dùng tên người, không giả làm học sinh thật.
//
// Nhịp trận: đếm ngược 3 giây → từng câu 20 giây (câu dài 40 giây) → hiện
// đáp án 3 giây → câu tiếp. Máy chủ giữ nhịp bằng tick 500 ms + tính lười
// (lazy) mỗi lần client gọi arenaBotState/arenaBotAnswer, nên tải lại trang
// hay mất mạng ngắn vẫn vào lại đúng câu. Quá 15 giây không thấy client thì
// tính bỏ trận (bot thắng). Khởi động lại máy chủ giữa trận → trận bị hủy,
// không tính thắng/thua, không cộng điểm (sweep lúc import).
import { all, one, run, uid, now, tx } from './db.mjs';
import { E, code, limit } from './auth.mjs';
import { problems, split, percent } from './grading.mjs';
import { vnDay, weekMonday, dayStartMs, addDays } from './golden.mjs';
import { recordActivity } from './streak.mjs';
import { doingNow } from './activity.mjs';
import { allClosed } from './multiclass.mjs';

const J = s => JSON.parse(s || 'null');
const DAY = 864e5;

/* ---------- Bảng mới (chỉ thêm mới, không sửa bảng cũ) ---------- */
run(`CREATE TABLE IF NOT EXISTS arena_rooms(
  id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE,
  host_id TEXT NOT NULL REFERENCES users(id),
  mode TEXT NOT NULL CHECK(mode IN('bot','duel','random','group','class')),
  subject_id TEXT REFERENCES subjects(id), grade INTEGER,
  qcount INTEGER NOT NULL CHECK(qcount IN(5,7,10)),
  max_players INTEGER NOT NULL DEFAULT 2,
  class_id TEXT REFERENCES classes(id),
  status TEXT NOT NULL DEFAULT 'waiting'
    CHECK(status IN('waiting','live','finished','cancelled')),
  created INTEGER NOT NULL, expires_at INTEGER,
  started_at INTEGER, finished_at INTEGER)`);
run(`CREATE TABLE IF NOT EXISTS arena_matches(
  id TEXT PRIMARY KEY, room_id TEXT REFERENCES arena_rooms(id),
  mode TEXT NOT NULL, subject_id TEXT, grade INTEGER, qcount INTEGER NOT NULL,
  questions_json TEXT NOT NULL, answers_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'countdown'
    CHECK(status IN('countdown','live','finished','cancelled')),
  current_q INTEGER NOT NULL DEFAULT 0,
  question_started_at INTEGER, question_deadline INTEGER,
  reveal_until INTEGER,
  created INTEGER NOT NULL, finished_at INTEGER,
  winner_id TEXT REFERENCES users(id))`);
run(`CREATE TABLE IF NOT EXISTS arena_players(
  match_id TEXT NOT NULL REFERENCES arena_matches(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id),
  bot_level INTEGER,
  ord TEXT NOT NULL DEFAULT '[]',
  score INTEGER NOT NULL DEFAULT 0, correct INTEGER NOT NULL DEFAULT 0,
  answered INTEGER NOT NULL DEFAULT 0,
  last_seen INTEGER,
  status TEXT NOT NULL DEFAULT 'playing'
    CHECK(status IN('playing','left','forfeited','done')),
  PRIMARY KEY(match_id, user_id, bot_level))`);
run(`CREATE TABLE IF NOT EXISTS arena_answers(
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES arena_matches(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id),
  qid TEXT NOT NULL, q_index INTEGER NOT NULL,
  value_json TEXT,
  elapsed_ms INTEGER NOT NULL,
  pct INTEGER NOT NULL,
  points INTEGER NOT NULL,
  suspicious INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL,
  UNIQUE(match_id, user_id, qid))`);
run(`CREATE TABLE IF NOT EXISTS arena_ledger(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  points INTEGER NOT NULL, ref TEXT, day TEXT NOT NULL, at INTEGER NOT NULL,
  ukey TEXT NOT NULL UNIQUE)`);
run(`CREATE TABLE IF NOT EXISTS arena_points(
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  total INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0, draws INTEGER NOT NULL DEFAULT 0,
  updated INTEGER)`);
run(`CREATE TABLE IF NOT EXISTS arena_queue(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT, grade INTEGER NOT NULL, rank_tier INTEGER NOT NULL,
  created INTEGER NOT NULL, expires_at INTEGER NOT NULL)`);
run(`CREATE INDEX IF NOT EXISTS i_arena_queue ON arena_queue(grade, subject_id, created)`);
run(`CREATE TABLE IF NOT EXISTS arena_class_settings(
  class_id TEXT PRIMARY KEY REFERENCES classes(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 1,
  open_start TEXT NOT NULL DEFAULT '17:00', open_end TEXT NOT NULL DEFAULT '21:30',
  updated_by TEXT, updated INTEGER)`);
run(`CREATE TABLE IF NOT EXISTS arena_excluded_exams(
  exam_id TEXT PRIMARY KEY REFERENCES exams(id) ON DELETE CASCADE,
  by_id TEXT, created INTEGER)`);
run(`CREATE TABLE IF NOT EXISTS arena_blocks(
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created INTEGER, PRIMARY KEY(blocker_id, blocked_id))`);
run(`CREATE TABLE IF NOT EXISTS arena_reports(
  id TEXT PRIMARY KEY, match_id TEXT, reporter_id TEXT NOT NULL REFERENCES users(id),
  target_id TEXT NOT NULL REFERENCES users(id), reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', created INTEGER)`);
run(`CREATE TABLE IF NOT EXISTS app_settings(key TEXT PRIMARY KEY, value TEXT)`);

/* Trận đang đấu lúc máy chủ khởi động lại thì hủy (không tính thắng/thua,
 * không cộng điểm — câu sai đã trả lời vẫn vào Sổ câu sai khi kết thúc, ở
 * đây trận chưa kết thúc nên chưa ghi gì). */
run(`UPDATE arena_matches SET status='cancelled' WHERE status IN('countdown','live')`);
run(`UPDATE arena_rooms SET status='cancelled' WHERE status IN('waiting','live') AND mode='bot'`);

/* ---------- Hằng số (mặc định theo thiết kế §4; ngưỡng/mức điểm đọc từ
 * app_settings để quản trị chỉnh mà không cần sửa code) ---------- */
export const ARENA_MIN_TOPIC = 20;      // chủ đề dưới 20 câu đạt chuẩn thì chưa cho chọn
export const ARENA_DAILY_CAP = 10;      // tối đa 10 trận tính điểm mỗi ngày
export const ARENA_QTIME = 20000;       // 20 giây / câu
export const ARENA_QTIME_LONG = 40000;  // 40 giây / câu dài (mã, công thức, hình)
export const COUNTDOWN_MS = 3000;       // đếm ngược 3-2-1 trước câu 1
export const REVEAL_MS = 3000;          // hiện đáp án 3 giây sau mỗi câu
export const RECONNECT_MS = 15000;      // quá 15 giây không thấy người chơi → bỏ trận
export const BOT_POINTS = { win: 5, draw: 2, loss: 1 }; // điểm đấu khi luyện với cá heo (một nửa)
export const BOT_LEVELS = {
  1: { min: 8, max: 16, p: 0.55 },
  2: { min: 4, max: 9, p: 0.75 },
  3: { min: 2, max: 5, p: 0.90 },
};
export const RANKS = [
  { key: 'tap-boi', min: 0 },
  { key: 'vuot-song', min: 100 },
  { key: 'but-pha', min: 250 },
  { key: 'vua-bien', min: 450 },
  { key: 'huyen-thoai', min: 750 },
];
const getSetting = (k, dflt) => {
  try { const v = one('SELECT value FROM app_settings WHERE key=?', k)?.value; return v == null ? dflt : v; } catch { return dflt; }
};
const rankThresholds = () => RANKS.map((r, i) => i === 0 ? 0 : Number(getSetting('arena_rank_' + (i + 1), r.min)) || r.min);
export function rankFor(total) {
  const th = rankThresholds();
  let idx = 0;
  th.forEach((m, i) => { if (total >= m) idx = i; });
  return { ...RANKS[idx], index: idx, next: idx + 1 < RANKS.length ? { ...RANKS[idx + 1], min: th[idx + 1] } : null };
}
const botPointsFor = outcome => outcome === 'win' ? Number(getSetting('arena_points_bot_win', BOT_POINTS.win)) || BOT_POINTS.win
  : outcome === 'draw' ? Number(getSetting('arena_points_bot_draw', BOT_POINTS.draw)) || BOT_POINTS.draw
  : Number(getSetting('arena_points_bot_loss', BOT_POINTS.loss)) || BOT_POINTS.loss;

/* ---------- Bot: bốc thăm xác định (không lưu, không lộ) ---------- */
const hash01 = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
/** Kế hoạch trả lời của bot cho một câu: đúng hay sai, sau bao lâu, và
 * chọn đáp án sai nào nếu sai. Xác định từ (match_id, số câu, mức). */
export function botDraw(matchId, qIndex, level) {
  const L = BOT_LEVELS[level] || BOT_LEVELS[2];
  const correct = hash01(matchId + ':c:' + qIndex) < L.p;
  const delayMs = Math.round((L.min + hash01(matchId + ':t:' + qIndex) * (L.max - L.min)) * 1000);
  const pick = hash01(matchId + ':p:' + qIndex);
  return { correct, delayMs, pick };
}

/* ---------- Chấm điểm từng câu (§4.2) ----------
 * Đúng 100 + thưởng nhanh tối đa 20 (chỉ khi đúng; Đúng/Sai 25/ý, thưởng
 * nhanh chỉ khi đúng 4/4). Trả lời dưới 1 giây: thưởng 0 + gắn cờ đáng ngờ.
 * Lưu ý: TF ở đấu trường tính 25/ý (theo lệnh phần 1), khác thang
 * [0,10,25,50,100] của percent() trong grading.mjs. */
export function scoreArenaAnswer(q, key, value, elapsedMs, limitMs) {
  let pct;
  if (q.type === 'mc') pct = percent(q, key, value);
  else if (q.type === 'tf') pct = Array.isArray(value) ? 25 * key.answer.filter((a, i) => value[i] === a).length : 0;
  else pct = 0;
  const suspicious = elapsedMs < 1000;
  const bonus = pct === 100 && !suspicious ? Math.round(20 * (1 - elapsedMs / limitMs)) : 0;
  return { pct, bonus, points: pct + bonus, suspicious };
}

/* ---------- Nguồn câu hỏi (§2) ---------- */
const isLong = q => !!q.image || /```|\\\(|\\\[|<pre/.test(String(q.text || '') + (q.options || []).join(' '));
/** Đề đang/sắp thi → loại (cùng câu truy vấn với candidates() của daily). */
const activeExamIds = () => new Set(all(`SELECT DISTINCT s.exam_id AS id FROM sets s JOIN contests c ON c.id=s.contest_id WHERE s.exam_id IS NOT NULL AND c.closed IS NULL AND (c.close_at IS NULL OR c.close_at > ?)`, now()).map(r => r.id));
/** Đề chỉ dùng khi kỳ thi đã đóng thì đã công bố đáp án cho mọi lớp. */
function examUsable(examId) {
  for (const c of all('SELECT DISTINCT c.id, c.closed, c.open_at, c.close_at FROM sets s JOIN contests c ON c.id=s.contest_id WHERE s.exam_id=?', examId)) {
    if (!allClosed({ id: c.id, closed: c.closed, open_at: c.open_at, close_at: c.close_at })) return false;
  }
  return true;
}
/** Câu ứng viên cho (môn, khối): đề ready, đủ đáp án, dạng mc/tf, không
 * thuộc đề đang/sắp thi, không thuộc đề bị loại, chưa bị học sinh này gặp
 * trong 7 ngày qua (trừ khi nới lỏng). `relax`: 0 = loại 7 ngày; 1 = cho
 * câu đã gặp 4–7 ngày trước; 2 = chỉ loại câu của chính trận trước đó. */
export function arenaCandidates(subjectId, grade, userId, relax = 0) {
  const busy = activeExamIds();
  const excluded = new Set(all('SELECT exam_id FROM arena_excluded_exams').map(r => r.exam_id));
  const seen7 = new Set();
  const seen3 = new Set(); // gặp trong 3 ngày qua
  const threeDaysAgo = now() - 3 * DAY, sevenDaysAgo = now() - 7 * DAY;
  for (const r of all(`SELECT a.qid, m.created FROM arena_answers a JOIN arena_matches m ON m.id=a.match_id WHERE a.user_id=? AND m.created>=?`, userId, sevenDaysAgo)) {
    seen7.add(r.qid);
    if (r.created >= threeDaysAgo) seen3.add(r.qid);
  }
  const lastRow = one(`SELECT m.questions_json FROM arena_matches m JOIN arena_players p ON p.match_id=m.id WHERE p.user_id=? ORDER BY m.created DESC LIMIT 1`, userId);
  const lastQids = new Set(lastRow ? J(lastRow.questions_json).map(q => q.id) : []);
  const out = [];
  for (const e of all(`SELECT * FROM exams WHERE status='ready' AND deleted IS NULL AND subject_id=? AND grade=?`, subjectId, grade)) {
    if (busy.has(e.id) || excluded.has(e.id)) continue;
    if (!examUsable(e.id)) continue;
    for (const q of J(e.questions) || []) {
      if (q.type !== 'mc' && q.type !== 'tf') continue;
      if (problems(q).length) continue;
      if (lastQids.has(q.id)) continue;
      if (relax === 0 && seen7.has(q.id)) continue;
      if (relax === 1 && seen3.has(q.id)) continue;
      out.push({ ...q, _exam: e.id, _long: isLong(q) });
    }
  }
  return out;
}
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[a[i], a[j]] = [a[j], a[i]]; } return a; };
/** Chọn n câu cho một trận: thử loại 7 ngày, rồi nới 4–7 ngày, rồi 1–3
 * ngày; không bao giờ lấy lại câu của chính trận trước đó. */
export function pickArenaQuestions(subjectId, grade, userId, n) {
  for (const relax of [0, 1, 2]) {
    const pool = arenaCandidates(subjectId, grade, userId, relax);
    if (pool.length >= n) return shuffle(pool).slice(0, n);
  }
  return null;
}
/** Số câu đạt chuẩn theo (môn, khối) — không loại theo học sinh. */
export function topicCounts() {
  const busy = activeExamIds();
  const excluded = new Set(all('SELECT exam_id FROM arena_excluded_exams').map(r => r.exam_id));
  const counts = new Map();
  for (const e of all(`SELECT * FROM exams WHERE status='ready' AND deleted IS NULL AND subject_id IS NOT NULL AND grade IS NOT NULL`)) {
    if (busy.has(e.id) || excluded.has(e.id)) continue;
    if (!examUsable(e.id)) continue;
    let n = 0;
    for (const q of J(e.questions) || []) if ((q.type === 'mc' || q.type === 'tf') && !problems(q).length) n++;
    if (n) { const k = e.subject_id + '|' + e.grade; counts.set(k, (counts.get(k) || 0) + n); }
  }
  return counts;
}
export function studentGrades(userId) {
  return [...new Set(all("SELECT c.grade FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.archived=0 AND c.grade IS NOT NULL", userId).map(r => r.grade))];
}
export function arenaTopics(userId) {
  const counts = topicCounts();
  const grades = studentGrades(userId);
  const subj = new Map(all('SELECT id, name FROM subjects').map(s => [s.id, s.name]));
  const out = [];
  for (const [k, have] of [...counts.entries()].sort()) {
    const [subjectId, grade] = k.split('|');
    if (grades.length && !grades.includes(Number(grade))) continue;
    out.push({ subject_id: subjectId, subject: subj.get(subjectId) || '', grade: Number(grade), have, need: Math.max(0, ARENA_MIN_TOPIC - have) });
  }
  return out;
}

/* ---------- Hồ sơ đấu trường (đầu trang) ---------- */
const ledgerTodayCount = userId => one('SELECT count(*) n FROM arena_ledger WHERE user_id=? AND day=?', userId, vnDay()).n;
export function arenaProfile(userId) {
  const p = one('SELECT * FROM arena_points WHERE user_id=?', userId) || { total: 0, wins: 0, losses: 0, draws: 0 };
  const left = Math.max(0, ARENA_DAILY_CAP - ledgerTodayCount(userId));
  const active = one(`SELECT m.id, m.subject_id, m.grade, m.qcount, p.bot_level level, m.created FROM arena_matches m JOIN arena_players p ON p.match_id=m.id WHERE p.user_id=? AND m.mode='bot' AND m.status IN('countdown','live') ORDER BY m.created DESC LIMIT 1`, userId);
  return { total: p.total, wins: p.wins, losses: p.losses, draws: p.draws, rank: rankFor(p.total), left_today: left, active: active || null };
}
export function arenaHome(u) {
  const nick = one('SELECT nickname FROM golden_profiles WHERE user_id=?', u.id)?.nickname || '';
  const firstName = String(u.name || '').trim().split(/\s+/).pop() || u.name;
  return { name: u.name, first_name: firstName, nickname: nick, ...arenaProfile(u.id) };
}

/* ---------- Trận bot: tạo / nhịp / kết thúc ---------- */
const matchRow = id => one('SELECT * FROM arena_matches WHERE id=?', id);
const playersOf = matchId => all('SELECT * FROM arena_players WHERE match_id=?', matchId);
const humanOf = matchId => playersOf(matchId).find(p => p.user_id);
const botOf = matchId => playersOf(matchId).find(p => p.user_id == null);
const questionsOf = m => J(m.questions_json);
const keysOf = m => J(m.answers_json);
const limitOf = (m, qi) => questionsOf(m)[qi]?._long ? ARENA_QTIME_LONG : ARENA_QTIME;

/** Thứ tự phương án riêng cho người chơi (đảo vị trí A/B/C/D). */
function makeOrd(qs) {
  const o = {};
  for (const q of qs) o[q.id] = shuffle((q.options || []).map((_, i) => i));
  return { o };
}
/** Câu hiển thị cho người chơi (đã đảo phương án theo ord của em). */
function displayQuestion(q, ord) {
  const perm = ord?.o?.[q.id] || (q.options || []).map((_, i) => i);
  return { id: q.id, type: q.type, text: q.text, image: q.image || null, long: !!q._long, options: perm.map(i => q.options[i]) };
}
/** Đổi đáp án từ thứ tự hiển thị về thứ tự gốc. */
function toOriginal(q, ord, value) {
  const perm = ord?.o?.[q.id] || (q.options || []).map((_, i) => i);
  if (q.type === 'mc') return perm[value];
  if (q.type === 'tf' && Array.isArray(value)) { const out = [null, null, null, null]; perm.forEach((orig, disp) => { out[orig] = value[disp]; }); return out; }
  return value;
}
/** Đổi đáp án từ thứ tự gốc sang thứ tự hiển thị (cho màn hình xem lại). */
function toDisplay(q, ord, value) {
  const perm = ord?.o?.[q.id] || (q.options || []).map((_, i) => i);
  if (q.type === 'mc') return perm.indexOf(value);
  if (q.type === 'tf' && Array.isArray(value)) return perm.map(orig => value[orig]);
  return value;
}
/** Đáp án của bot cho một câu (theo bốc thăm xác định). */
function botAnswerFor(m, qi) {
  const q = questionsOf(m)[qi], key = keysOf(m)[q.id];
  const bot = botOf(m.id), d = botDraw(m.id, qi, bot.bot_level);
  const limitMs = limitOf(m, qi);
  if (d.delayMs > limitMs) return null; // bot không kịp trả lời câu này
  let value;
  if (d.correct) value = q.type === 'mc' ? key.answer : [...key.answer];
  else if (q.type === 'mc') {
    const wrong = q.options.map((_, i) => i).filter(i => i !== key.answer);
    value = wrong[Math.floor(d.pick * wrong.length)] ?? 0;
  } else {
    value = [...key.answer];
    const flip = Math.floor(d.pick * 4);
    value[flip] = !value[flip];
  }
  return { value, ...scoreArenaAnswer(q, key, value, d.delayMs, limitMs), elapsedMs: d.delayMs };
}
/** Ghi đáp án của bot cho câu hiện tại khi đóng câu (idempotent). */
function closeBotAnswer(m) {
  const qi = m.current_q, q = questionsOf(m)[qi];
  if (!q) return;
  // UNIQUE(match_id,user_id,qid) không chặn được user_id NULL (SQLite coi NULL là khác nhau),
  // nên kiểm tra trực tiếp trước khi ghi — gọi 2 lần cũng chỉ cộng điểm 1 lần.
  if (one('SELECT 1 FROM arena_answers WHERE match_id=? AND user_id IS NULL AND qid=?', m.id, q.id)) return;
  const b = botAnswerFor(m, qi);
  if (!b) return;
  run(`INSERT OR IGNORE INTO arena_answers(id,match_id,user_id,qid,q_index,value_json,elapsed_ms,pct,points,suspicious,at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    uid(), m.id, null, q.id, qi, JSON.stringify(b.value), b.elapsedMs, b.pct, b.points, 0, m.question_started_at + b.elapsedMs);
  run(`UPDATE arena_players SET score=score+?, correct=correct+?, answered=answered+1 WHERE match_id=? AND user_id IS NULL`,
    b.points, b.pct === 100 ? 1 : 0, m.id);
}
/** Đóng câu hiện tại → chuyển sang hiện đáp án 3 giây. */
function closeQuestion(m) {
  closeBotAnswer(m);
  run(`UPDATE arena_matches SET reveal_until=? WHERE id=?`, m.question_deadline + REVEAL_MS, m.id);
}
/** Kết thúc trận: tính thắng/thua, cộng điểm đấu, Sổ câu sai, chuỗi. */
function finishMatch(m, forfeit = false) {
  return tx(() => {
    const cur = matchRow(m.id);
    if (!cur || (cur.status !== 'live' && cur.status !== 'countdown')) return null;
    if (cur.status === 'live' && !cur.reveal_until) closeQuestion(cur);
    const me = humanOf(cur.id), bot = botOf(cur.id);
    const myScore = one('SELECT score, correct, answered FROM arena_players WHERE match_id=? AND user_id=?', cur.id, me.user_id);
    const botScore = one('SELECT score, correct, answered FROM arena_players WHERE match_id=? AND user_id IS NULL', cur.id);
    let outcome;
    if (myScore.score > botScore.score) outcome = 'win';
    else if (myScore.score < botScore.score) outcome = 'loss';
    else if (myScore.correct > botScore.correct) outcome = 'win';
    else if (myScore.correct < botScore.correct) outcome = 'loss';
    else outcome = 'draw';
    if (forfeit) outcome = 'loss';
    const capped = ledgerTodayCount(me.user_id) >= ARENA_DAILY_CAP;
    const awarded = forfeit || capped ? 0 : botPointsFor(outcome);
    const kind = 'bot_' + outcome;
    run(`INSERT OR IGNORE INTO arena_ledger(id,user_id,kind,points,ref,day,at,ukey) VALUES(?,?,?,?,?,?,?,?)`,
      uid(), me.user_id, kind, awarded, cur.id, vnDay(), now(), 'arena:' + cur.id + ':' + me.user_id);
    if (awarded) {
      run(`INSERT INTO arena_points(user_id,total,wins,losses,draws,updated) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET total=total+excluded.total, wins=wins+excluded.wins, losses=losses+excluded.losses, draws=draws+excluded.draws, updated=excluded.updated`,
        me.user_id, awarded, outcome === 'win' ? 1 : 0, outcome === 'loss' ? 1 : 0, outcome === 'draw' ? 1 : 0, now());
    } else {
      run(`INSERT INTO arena_points(user_id,total,wins,losses,draws,updated) VALUES(?,0,0,0,0,?) ON CONFLICT(user_id) DO UPDATE SET wins=wins+?, losses=losses+?, draws=draws+?, updated=?`,
        me.user_id, now(), outcome === 'win' ? 1 : 0, outcome === 'loss' ? 1 : 0, outcome === 'draw' ? 1 : 0, now());
    }
    // Sổ câu sai: câu trả lời chưa đúng (pct < 100) vào sổ, due ngày mai.
    const subjName = one('SELECT name FROM subjects WHERE id=?', cur.subject_id)?.name || '';
    const qs = questionsOf(cur), keys = keysOf(cur);
    for (const a of all('SELECT * FROM arena_answers WHERE match_id=? AND user_id=? AND pct<100', cur.id, me.user_id)) {
      const q = qs.find(x => x.id === a.qid);
      if (!q) continue;
      run(`INSERT INTO mistakes(id,user_id,qid,question,answer,subject_id,source,due) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(user_id,qid) DO UPDATE SET stage=0,mastered=0,due=excluded.due,question=excluded.question,answer=excluded.answer`,
        uid(), me.user_id, a.qid, JSON.stringify(q), JSON.stringify(keys[a.qid]), cur.subject_id, 'Đấu trường · ' + subjName, vnDay(now() + DAY));
    }
    // Chuỗi: trả lời ≥ 50% số câu thì giữ chuỗi (cùng ngưỡng attemptDays).
    if (myScore.answered * 2 >= cur.qcount) { try { recordActivity(me.user_id, 'arena', cur.id); } catch (e) { console.error('arena streak', e); } }
    run(`UPDATE arena_matches SET status='finished', finished_at=?, winner_id=? WHERE id=?`,
      now(), outcome === 'win' ? me.user_id : null, cur.id);
    run(`UPDATE arena_players SET status='done' WHERE match_id=? AND status='playing'`, cur.id);
    run(`UPDATE arena_rooms SET status='finished', finished_at=? WHERE id=?`, now(), cur.room_id);
    bustArenaBoardCache();
    return { outcome, awarded, capped, forfeit };
  });
}
/** Bỏ trận (đóng tab quá 15 giây không vào lại, hoặc bấm Rời trận). */
function forfeitMatch(m) {
  const cur = matchRow(m.id);
  if (!cur || (cur.status !== 'live' && cur.status !== 'countdown')) return null;
  const me = humanOf(cur.id);
  run(`UPDATE arena_players SET status='left' WHERE match_id=? AND user_id=?`, cur.id, me.user_id);
  return finishMatch({ ...cur, status: 'live' }, true);
}
/** Tiến trận theo giờ máy chủ: đếm ngược → câu → hiện đáp án → câu tiếp
 * → kết thúc. Gọi lười mỗi lần client hỏi trạng thái/trả lời + tick 500 ms. */
export function advanceMatch(m, at = now()) {
  let cur = matchRow(m.id);
  if (!cur) return null;
  for (let guard = 0; guard < 40 && cur; guard++) {
    if (cur.status === 'countdown') {
      if (at < cur.question_started_at) break;
      run(`UPDATE arena_matches SET status='live' WHERE id=?`, cur.id);
      cur = matchRow(cur.id);
      continue;
    }
    if (cur.status !== 'live') break;
    if (!cur.reveal_until) {
      if (at < cur.question_deadline) break;
      tx(() => closeQuestion(matchRow(cur.id)));
      cur = matchRow(cur.id);
      continue;
    }
    if (at < cur.reveal_until) break;
    if (cur.current_q + 1 >= cur.qcount) { finishMatch(cur); return matchRow(cur.id); }
    const next = cur.current_q + 1, start = cur.reveal_until;
    run(`UPDATE arena_matches SET current_q=?, question_started_at=?, question_deadline=?, reveal_until=NULL WHERE id=?`,
      next, start, start + limitOf(cur, next), cur.id);
    cur = matchRow(cur.id);
  }
  return cur;
}
function tickArena() {
  for (const m of all(`SELECT * FROM arena_matches WHERE mode='bot' AND status IN('countdown','live')`)) {
    try {
      const me = humanOf(m.id);
      if (me?.last_seen && now() - me.last_seen > RECONNECT_MS) { forfeitMatch(m); continue; }
      advanceMatch(m);
    } catch (e) { console.error('arena tick', m.id, e); }
  }
}
setInterval(tickArena, 500).unref();

/* ---------- API: bắt đầu / trả lời / trạng thái / rời trận ---------- */
export function arenaBotStart(u, d) {
  limit('arenaBotStart:' + u.id, 20, 3600e3);
  const doing = doingNow(u.id);
  if (doing) throw new E(`Em đang làm bài ${doing.title}. Nộp bài xong rồi đấu tiếp nhé.`, 400, 'arena.exam_lock', { title: doing.title });
  const level = Number(d.level);
  if (![1, 2, 3].includes(level)) throw new E('Hãy chọn mức cá heo 1, 2 hoặc 3.');
  const qcount = Number(d.qcount);
  if (![5, 7, 10].includes(qcount)) throw new E('Số câu phải là 5, 7 hoặc 10.');
  const subjectId = String(d.subject_id || '');
  const grade = Number(d.grade);
  if (!one('SELECT 1 FROM subjects WHERE id=?', subjectId) || !(grade >= 1 && grade <= 12)) throw new E('Hãy chọn môn và khối.');
  const have = topicCounts().get(subjectId + '|' + grade) || 0;
  if (have < ARENA_MIN_TOPIC) throw new E(`Chủ đề này chưa đủ câu (mới có ${have}/${ARENA_MIN_TOPIC} câu).`, 400, 'arena.topic_too_few', { have });
  const picked = pickArenaQuestions(subjectId, grade, u.id, qcount);
  if (!picked) throw new E(`Chủ đề này chưa đủ câu (cần ${ARENA_MIN_TOPIC} câu đạt chuẩn).`, 400, 'arena.topic_too_few', { have: arenaCandidates(subjectId, grade, u.id, 2).length });
  const { content, keys } = split(picked.map(({ _exam, _long, ...q }) => q));
  const withLong = content.map((q, i) => ({ ...q, _long: picked[i]._long }));
  const roomId = uid(), matchId = uid(), created = now();
  const firstLimit = withLong[0]._long ? ARENA_QTIME_LONG : ARENA_QTIME;
  tx(() => {
    run(`INSERT INTO arena_rooms(id,code,host_id,mode,subject_id,grade,qcount,max_players,status,created,started_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      roomId, code(6), u.id, 'bot', subjectId, grade, qcount, 2, 'live', created, created);
    run(`INSERT INTO arena_matches(id,room_id,mode,subject_id,grade,qcount,questions_json,answers_json,status,current_q,question_started_at,question_deadline,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      matchId, roomId, 'bot', subjectId, grade, qcount, JSON.stringify(withLong), JSON.stringify(keys), 'countdown', 0, created + COUNTDOWN_MS, created + COUNTDOWN_MS + firstLimit, created);
    run(`INSERT INTO arena_players(match_id,user_id,bot_level,ord,last_seen) VALUES(?,?,?,?,?)`, matchId, u.id, null, JSON.stringify(makeOrd(withLong)), created);
    run(`INSERT INTO arena_players(match_id,user_id,bot_level,ord,last_seen) VALUES(?,?,?,?,?)`, matchId, null, level, '[]', created);
  });
  return { match_id: matchId, level, subject_id: subjectId, grade, qcount, countdown_end: created + COUNTDOWN_MS };
}
function loadMatchFor(u, matchId) {
  const m = matchRow(String(matchId || ''));
  if (!m) throw new E('Không tìm thấy trận đấu.', 404);
  const me = humanOf(m.id);
  if (!me || me.user_id !== u.id) throw new E('Không tìm thấy trận đấu.', 404);
  return { m, me };
}
export function arenaBotAnswer(u, d) {
  limit('arenaAnswer:' + u.id, 30, 60e3);
  const { m, me } = loadMatchFor(u, d.match_id);
  const cur = advanceMatch(m);
  if (!cur || cur.status === 'finished') throw new E('Trận đấu đã kết thúc.', 400, 'arena.match_finished');
  if (cur.status === 'cancelled') throw new E('Trận đấu đã bị hủy.', 400, 'arena.match_cancelled');
  if (cur.status === 'countdown') throw new E('Trận đấu chưa bắt đầu.', 400, 'arena.match_not_started');
  if (cur.reveal_until) throw new E('Đã hết giờ cho câu này.', 400, 'arena.too_late');
  const qs = questionsOf(cur), q = qs[cur.current_q], keys = keysOf(cur);
  if (!q) throw new E('Không tìm thấy câu hỏi.', 404);
  // Trả lời 2 lần cũng chỉ tính 1 lần: trả về kết quả lần 1.
  const prev = one('SELECT * FROM arena_answers WHERE match_id=? AND user_id=? AND qid=?', cur.id, u.id, q.id);
  if (prev) {
    const ps = one('SELECT score FROM arena_players WHERE match_id=? AND user_id=?', cur.id, u.id);
    return { qid: q.id, pct: prev.pct, points: prev.points, suspicious: !!prev.suspicious, my_score: ps.score, duplicate: true };
  }
  const ord = J(me.ord || '{}');
  let value = d.value;
  if (q.type === 'mc') {
    if (!Number.isInteger(value) || value < 0 || value >= (q.options || []).length) throw new E('Hãy chọn một phương án.');
    value = toOriginal(q, ord, value);
  } else if (q.type === 'tf') {
    if (!Array.isArray(value) || value.length !== 4 || value.some(v => typeof v !== 'boolean')) throw new E('Hãy chọn Đúng/Sai cho cả 4 ý.');
    value = toOriginal(q, ord, value);
  } else throw new E('Dạng câu này chưa dùng được trong đấu trường.');
  const elapsed = Math.max(0, now() - cur.question_started_at);
  const limitMs = limitOf(cur, cur.current_q);
  const s = scoreArenaAnswer(q, keys[q.id], value, elapsed, limitMs);
  tx(() => {
    const again = one('SELECT 1 FROM arena_answers WHERE match_id=? AND user_id=? AND qid=?', cur.id, u.id, q.id);
    if (again) return;
    run(`INSERT INTO arena_answers(id,match_id,user_id,qid,q_index,value_json,elapsed_ms,pct,points,suspicious,at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      uid(), cur.id, u.id, q.id, cur.current_q, JSON.stringify(value), elapsed, s.pct, s.points, s.suspicious ? 1 : 0, now());
    run(`UPDATE arena_players SET score=score+?, correct=correct+?, answered=answered+1, last_seen=? WHERE match_id=? AND user_id=?`,
      s.points, s.pct === 100 ? 1 : 0, now(), cur.id, u.id);
  });
  const ps = one('SELECT score FROM arena_players WHERE match_id=? AND user_id=?', cur.id, u.id);
  return { qid: q.id, pct: s.pct, points: s.points, bonus: s.bonus, suspicious: s.suspicious, my_score: ps.score };
}
function revealData(cur, me) {
  const qs = questionsOf(cur), q = qs[cur.current_q], keys = keysOf(cur);
  const ord = J(me.ord || '{}');
  const key = keys[q.id];
  const myRow = one('SELECT * FROM arena_answers WHERE match_id=? AND user_id=? AND qid=?', cur.id, me.user_id, q.id);
  const botRow = one('SELECT * FROM arena_answers WHERE match_id=? AND user_id IS NULL AND qid=?', cur.id, q.id);
  return {
    answer: toDisplay(q, ord, key.answer),
    explain: key.explain || '',
    mine: myRow ? { value: toDisplay(q, ord, J(myRow.value_json)), pct: myRow.pct, points: myRow.points } : null,
    bot: botRow ? { value: botRow.value_json ? J(botRow.value_json) : null, pct: botRow.pct, points: botRow.points } : null,
  };
}
export function arenaBotState(u, d) {
  const { m, me } = loadMatchFor(u, d.match_id);
  run(`UPDATE arena_players SET last_seen=? WHERE match_id=? AND user_id=?`, now(), m.id, u.id);
  const cur = advanceMatch(m);
  if (!cur) throw new E('Không tìm thấy trận đấu.', 404);
  const qs = questionsOf(cur);
  const myRow = one('SELECT score, correct, answered FROM arena_players WHERE match_id=? AND user_id=?', cur.id, u.id);
  const botRow = one('SELECT score, correct, answered, bot_level FROM arena_players WHERE match_id=? AND user_id IS NULL', cur.id);
  const base = {
    match_id: cur.id, status: cur.status, qcount: cur.qcount, level: botRow.bot_level,
    subject_id: cur.subject_id, grade: cur.grade, now: now(),
    my: { score: myRow.score, correct: myRow.correct, answered: myRow.answered },
    bot: { score: botRow.score, correct: botRow.correct, answered: botRow.answered, level: botRow.bot_level },
  };
  if (cur.status === 'cancelled') return { ...base, phase: 'cancelled' };
  if (cur.status === 'finished') return { ...base, phase: 'finished', result: arenaResultData(cur, u.id) };
  if (cur.status === 'countdown') return { ...base, phase: 'countdown', q_index: 0, starts_at: cur.question_started_at };
  const q = qs[cur.current_q];
  const ord = J(me.ord || '{}');
  if (!cur.reveal_until) {
    const botD = botDraw(cur.id, cur.current_q, botRow.bot_level);
    return {
      ...base, phase: 'question', q_index: cur.current_q,
      deadline: cur.question_deadline, limit_ms: limitOf(cur, cur.current_q),
      question: displayQuestion(q, ord),
      answered_mine: !!one('SELECT 1 FROM arena_answers WHERE match_id=? AND user_id=? AND qid=?', cur.id, u.id, q.id),
      bot_answered: now() >= cur.question_started_at + botD.delayMs,
    };
  }
  return {
    ...base, phase: 'reveal', q_index: cur.current_q,
    deadline: cur.question_deadline, reveal_until: cur.reveal_until,
    question: displayQuestion(q, ord), reveal: revealData(cur, me),
  };
}
export function arenaBotLeave(u, d) {
  const { m } = loadMatchFor(u, d.match_id);
  const r = forfeitMatch(m);
  if (!r) return { ok: false };
  return { ok: true, ...r };
}
function arenaResultData(cur, userId) {
  const qs = questionsOf(cur), keys = keysOf(cur);
  const me = humanOf(cur.id), ord = J(me.ord || '{}');
  const myRow = one('SELECT score, correct, answered FROM arena_players WHERE match_id=? AND user_id=?', cur.id, userId);
  const botRow = one('SELECT score, correct, answered, bot_level FROM arena_players WHERE match_id=? AND user_id IS NULL', cur.id);
  let outcome = 'draw';
  if (me.status === 'forfeited' || me.status === 'left') outcome = 'loss'; // bỏ trận luôn tính thua, kể cả đang dẫn điểm
  else if (myRow.score > botRow.score || (myRow.score === botRow.score && myRow.correct > botRow.correct)) outcome = 'win';
  else if (myRow.score < botRow.score || (myRow.score === botRow.score && myRow.correct < botRow.correct)) outcome = 'loss';
  const led = one('SELECT points, kind FROM arena_ledger WHERE ref=? AND user_id=?', cur.id, userId);
  const before = (one('SELECT total FROM arena_points WHERE user_id=?', userId)?.total || 0) - (led?.points || 0);
  const questions = qs.map((q, i) => {
    const myA = one('SELECT * FROM arena_answers WHERE match_id=? AND user_id=? AND qid=?', cur.id, userId, q.id);
    const botA = one('SELECT * FROM arena_answers WHERE match_id=? AND user_id IS NULL AND qid=?', cur.id, q.id);
    const key = keys[q.id];
    return {
      q_index: i, question: displayQuestion(q, ord),
      answer: toDisplay(q, ord, key.answer), explain: key.explain || '',
      mine: myA ? { value: toDisplay(q, ord, J(myA.value_json)), pct: myA.pct, points: myA.points } : null,
      bot: botA ? { value: J(botA.value_json), pct: botA.pct, points: botA.points } : null,
    };
  });
  return {
    match_id: cur.id, outcome, my_score: myRow.score, bot_score: botRow.score,
    my_correct: myRow.correct, bot_correct: botRow.correct, level: botRow.bot_level,
    points_awarded: led?.points ?? 0, kind: led?.kind || null,
    rank_before: rankFor(before), rank_after: rankFor(before + (led?.points || 0)),
    left_today: Math.max(0, ARENA_DAILY_CAP - ledgerTodayCount(userId)),
    questions,
  };
}
export function arenaResult(u, d) {
  const { m } = loadMatchFor(u, d.match_id);
  const cur = advanceMatch(m);
  if (!cur || cur.status !== 'finished') throw new E('Trận đấu chưa kết thúc.', 400, 'arena.match_not_finished');
  return arenaResultData(cur, u.id);
}

/* ---------- Phòng chờ (phần 1: chưa có phòng người–người) ---------- */
export function arenaRooms() {
  return { rooms: [], count: 0 };
}

/* ---------- Bảng xếp hạng đấu trường (tab trong Bảng vàng) ---------- */
const ARENA_BOARD_CACHE = new Map();
export function bustArenaBoardCache() { ARENA_BOARD_CACHE.clear(); }
function arenaScopeOf(u, d) {
  if (u.role === 'teacher') {
    const mine = all('SELECT id, name, grade FROM classes WHERE teacher_id=? AND archived=0 ORDER BY created', u.id);
    if (!mine.length) return { scope: 'class', classes: [], classId: null };
    const sel = mine.find(c => c.id === d.class_id) || mine[0];
    return { scope: 'class', classes: mine, classId: sel.id, className: sel.name, grade: sel.grade, label: 'Lớp ' + sel.name };
  }
  const sc = d.scope === 'grade' ? 'grade' : 'class';
  const pc = one("SELECT c.* FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.archived=0 ORDER BY m.joined DESC LIMIT 1", u.id);
  if (sc === 'grade') {
    if (!pc) return { scope: 'grade', classId: null, grade: null, label: 'Khối của em', noClass: true };
    return { scope: 'grade', classId: null, grade: pc.grade, label: 'Khối ' + pc.grade };
  }
  let cls = null;
  if (d.class_id) cls = one("SELECT c.* FROM classes c JOIN members m ON m.class_id=c.id WHERE c.id=? AND m.user_id=? AND m.status='active' AND c.archived=0", d.class_id, u.id);
  cls = cls || pc;
  if (!cls) return { scope: 'class', classId: null, grade: null, label: 'Lớp của em', noClass: true };
  return { scope: 'class', classId: cls.id, className: cls.name, grade: cls.grade, label: 'Lớp ' + cls.name, showRank: cls.show_rank };
}
function arenaPopulation(sc) {
  if (sc.scope === 'grade') return all("SELECT DISTINCT m.user_id id FROM members m JOIN classes c ON c.id=m.class_id JOIN users u ON u.id=m.user_id WHERE c.grade=? AND c.archived=0 AND m.status='active' AND u.role='student'", sc.grade).map(r => r.id);
  if (!sc.classId) return [];
  return all("SELECT u.id FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' AND u.role='student'", sc.classId).map(r => r.id);
}
const arenaRankBetter = (a, b) => a.pts > b.pts || (a.pts === b.pts && a.days > b.days);
function arenaRankRows(rows) {
  const sorted = [...rows].sort((a, b) => b.pts - a.pts || b.days - a.days || String(a.user_id).localeCompare(String(b.user_id)));
  return sorted.map(r => ({ ...r, rank: 1 + sorted.filter(x => arenaRankBetter(x, r)).length }));
}
export function arenaBoard(u, d = {}) {
  if (u.role !== 'student' && u.role !== 'teacher') throw new E('Bảng đấu trường dành cho học sinh và giáo viên.', 403);
  const sc = arenaScopeOf(u, d);
  const from = weekMonday(vnDay()), to = addDays(from, 6);
  const label = 'Tuần ' + from.split('-').reverse().join('/') + ' – ' + to.split('-').reverse().join('/');
  const base = {
    period: 'week', periodLabel: label, scope: sc.scope, classId: sc.classId || null,
    className: sc.className || null, grade: sc.grade ?? null, classes: sc.classes || null,
    optOut: !!one('SELECT 1 FROM rank_hidden WHERE user_id=?', u.id),
    notice: null, total: 0, podium: [], list: [], me: null, above: [],
  };
  if (u.role === 'teacher' && !sc.classId) return { ...base, notice: 'Thầy/cô chưa có lớp nào để xem bảng đấu trường.' };
  if (u.role === 'student' && sc.noClass) return { ...base, notice: 'Em chưa vào lớp nào nên chưa có bảng lớp/khối. Vào lớp bằng mã lớp rồi quay lại nhé.' };
  const ids = arenaPopulation(sc);
  const key = ['arena', from, sc.scope, sc.classId || sc.grade].join('|');
  const hit = ARENA_BOARD_CACHE.get(key);
  let raw;
  if (hit && now() - hit.at < 60000) raw = hit.v;
  else {
    const ph = ids.length ? ids.map(() => '?').join(',') : "''";
    raw = ids.length ? all(`SELECT user_id, coalesce(sum(points),0) pts, count(DISTINCT CASE WHEN points>0 THEN day END) days FROM arena_ledger WHERE day>=? AND day<=? AND user_id IN (${ph}) GROUP BY user_id HAVING sum(points)>0`, from, to, ...ids) : [];
    ARENA_BOARD_CACHE.set(key, { at: now(), v: raw });
  }
  const hidden = new Set();
  if (ids.length) {
    const ph = ids.map(() => '?').join(',');
    for (const r of all(`SELECT user_id FROM rank_hidden WHERE user_id IN (${ph})`, ...ids)) hidden.add(r.user_id);
    try {
      for (const r of all(`SELECT DISTINCT m.user_id FROM members m JOIN golden_class_off o ON o.class_id=m.class_id WHERE m.status='active' AND m.user_id IN (${ph})`, ...ids)) hidden.add(r.user_id);
    } catch { /* bảng golden_class_off chưa có thì bỏ qua */ }
  }
  const visCur = arenaRankRows(raw.filter(r => !hidden.has(r.user_id)));
  let me = null;
  if (u.role === 'student') {
    const selfRow = raw.find(r => r.user_id === u.id);
    if (selfRow) {
      const selfRank = 1 + visCur.filter(r => arenaRankBetter(r, selfRow)).length;
      const higherPts = visCur.filter(r => r.pts > selfRow.pts).map(r => r.pts);
      me = { rank: selfRank, points: selfRow.pts, days: selfRow.days, toNext: higherPts.length ? Math.min(...higherPts) - selfRow.pts : null, visible: !hidden.has(u.id) };
    } else me = { rank: null, points: 0, days: 0, toNext: null, visible: !hidden.has(u.id) };
  }
  if (u.role === 'student' && sc.scope === 'class' && sc.showRank === 0) {
    return { ...base, me, notice: 'Giáo viên đã tắt bảng xếp hạng cho lớp này.' };
  }
  let shown = visCur;
  if (visCur.length > 3) {
    const lastRank = visCur[visCur.length - 1].rank;
    if (visCur.filter(r => r.rank === lastRank).length === 1) shown = visCur.slice(0, -1);
  }
  const displayed = shown.slice(0, 20);
  const podium = displayed.length >= 3 ? displayed.slice(0, 3) : [];
  const listRows = podium.length ? displayed.slice(3) : displayed;
  const viewerClassId = u.role === 'teacher' ? sc.classId : (sc.scope === 'class' ? sc.classId : one("SELECT c.id FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.archived=0 ORDER BY m.joined DESC LIMIT 1", u.id)?.id);
  const inClassSet = new Set(viewerClassId ? all('SELECT user_id FROM members WHERE class_id=? AND status=?', viewerClassId, 'active').map(r => r.user_id) : []);
  const gmap = new Map();
  if (ids.length) {
    const ph = ids.map(() => '?').join(',');
    for (const r of all(`SELECT m.user_id, c.grade FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id IN (${ph}) AND m.status='active' AND c.archived=0 ORDER BY m.joined DESC`, ...ids)) {
      if (!gmap.has(r.user_id)) gmap.set(r.user_id, r.grade);
    }
  }
  const nmap = new Map(ids.length ? all(`SELECT id, name FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).map(r => [r.id, r.name]) : []);
  const toRow = r => {
    const inClass = inClassSet.has(r.user_id);
    const prof = one('SELECT nickname, avatar FROM golden_profiles WHERE user_id=?', r.user_id) || {};
    const name = inClass ? (nmap.get(r.user_id) || 'Học sinh') : (prof.nickname || (gmap.get(r.user_id) ? `Học sinh lớp ${gmap.get(r.user_id)}` : 'Học sinh'));
    const pts = one('SELECT total FROM arena_points WHERE user_id=?', r.user_id)?.total || 0;
    return { rank: r.rank, name, avatar: prof.avatar || 'ca-heo', points: r.pts, days: r.days, inClass, self: r.user_id === u.id, arenaRank: rankFor(pts) };
  };
  let above = [];
  if (u.role === 'student' && me?.rank) {
    const selfRow = raw.find(r => r.user_id === u.id);
    if (selfRow && !displayed.some(r => r.user_id === u.id)) above = visCur.filter(r => arenaRankBetter(r, selfRow)).slice(-2).map(toRow);
  }
  return {
    ...base, total: visCur.length,
    podium: podium.map(toRow), list: listRows.map(toRow), me, above,
    notice: visCur.length === 0 ? 'Chưa có ai có điểm đấu trường trong tuần này. Luyện với cá heo để lên bảng nhé.' : null,
  };
}
