// Đấu trường Lý thuyết & Trận trên lớp 15 phút — Đợt 1 (trò a, b, c, d).
// Giữ nguyên server/arena.mjs (Luyện với cá heo), chỉ thêm bảng mới & API mới.
// Nguyên tắc: đáp án chỉ ở máy chủ cho tới khi hết giờ câu; đồng hồ máy chủ;
// không dùng câu thuộc kỳ thi đang/sắp mở; không chạm sổ điểm học tập;
// chỉ chiếu thứ hạng đội + top 5 cá nhân (không chiếu em xếp cuối).
import { all, one, run, uid, now, tx } from './db.mjs';
import { E, code } from './auth.mjs';
import { doingNow } from './activity.mjs';
import { vnDay } from './golden.mjs';

const J = s => { try { return JSON.parse(s || 'null'); } catch { return null; } };
const DAY = 864e5;

/* ---------- Bảng dữ liệu mới (idempotent) ---------- */
run(`CREATE TABLE IF NOT EXISTS arena_theory_items(
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  subject_id TEXT REFERENCES subjects(id),
  grade INTEGER NOT NULL DEFAULT 10,
  lesson TEXT NOT NULL DEFAULT '',
  zone TEXT NOT NULL DEFAULT 'theory' CHECK(zone IN('theory','practice')),
  level TEXT NOT NULL DEFAULT 'nb' CHECK(level IN('nb','th','vd')),
  game_type TEXT NOT NULL CHECK(game_type IN('quick','tf_reason','match','fill','order','classify','spot_err','explain')),
  prompt TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  answer_json TEXT NOT NULL DEFAULT '{}',
  explain TEXT NOT NULL DEFAULT '',
  source_exam_id TEXT,
  created INTEGER NOT NULL
)`);
run(`CREATE INDEX IF NOT EXISTS i_ati_filter ON arena_theory_items(zone, subject_id, grade, game_type)`);

run(`CREATE TABLE IF NOT EXISTS arena_class_matches(
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  host_id TEXT NOT NULL REFERENCES users(id),
  class_id TEXT REFERENCES classes(id),
  title TEXT NOT NULL,
  zone TEXT NOT NULL DEFAULT 'theory' CHECK(zone IN('theory','practice','mixed')),
  theory_ratio INTEGER NOT NULL DEFAULT 100,
  subject_id TEXT,
  grade INTEGER,
  status TEXT NOT NULL DEFAULT 'lobby' CHECK(status IN('lobby','live','paused','review','finished')),
  stage_idx INTEGER NOT NULL DEFAULT 0,
  stages_json TEXT NOT NULL,
  team_mode TEXT NOT NULL DEFAULT 'random' CHECK(team_mode IN('random','group','balanced','pick')),
  speed_bonus INTEGER NOT NULL DEFAULT 1,
  is_trial INTEGER NOT NULL DEFAULT 0,
  q_idx INTEGER NOT NULL DEFAULT 0,
  q_started_at INTEGER,
  q_deadline INTEGER,
  reveal_until INTEGER,
  questions_json TEXT NOT NULL DEFAULT '[]',
  answers_json TEXT NOT NULL DEFAULT '[]',
  host_seen INTEGER,
  created INTEGER NOT NULL,
  finished_at INTEGER
)`);

run(`CREATE TABLE IF NOT EXISTS arena_class_players(
  match_id TEXT NOT NULL REFERENCES arena_class_matches(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  team_idx INTEGER NOT NULL DEFAULT 0,
  team_name TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  answered INTEGER NOT NULL DEFAULT 0,
  fast_streak INTEGER NOT NULL DEFAULT 0,
  extra_sec INTEGER NOT NULL DEFAULT 0,
  last_seen INTEGER NOT NULL,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY(match_id, user_id)
)`);

run(`CREATE TABLE IF NOT EXISTS arena_class_answers(
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES arena_class_matches(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  q_idx INTEGER NOT NULL,
  value_json TEXT,
  chosen_pts INTEGER NOT NULL DEFAULT 1,
  elapsed_ms INTEGER NOT NULL DEFAULT 0,
  pct INTEGER NOT NULL DEFAULT 0,
  points INTEGER NOT NULL DEFAULT 0,
  suspicious INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL,
  UNIQUE(match_id, user_id, q_idx)
)`);

export const TEAM_NAMES = [
  'Cá Heo Xanh', 'Sóng Thần', 'Hải Âu', 'San Hô',
  'Sao Biển', 'Ngọn Hải Đăng', 'Cánh Buồm', 'Đại Dương',
  'Bình Minh', 'Tia Chớp', 'Sao Mai', 'Rồng Biển',
  'Mỏ Neo', 'Ngọc Trai', 'Gió Biển', 'Bạch Tuộc',
];

export const DEFAULT_STAGES = [
  { key: 'warmup', name: 'Khởi động', minutes: 3, qcount: 5, mode: 'individual', desc: '5 câu cá nhân làm nóng' },
  { key: 'team', name: 'Đồng đội', minutes: 6, qcount: 6, mode: 'team', desc: 'Nhóm 4 em (3–5 nếu lẻ), tính điểm trung bình' },
  { key: 'sprint', name: 'Bứt phá', minutes: 3, qcount: 4, mode: 'bet', desc: 'Chọn mức 1, 2 hoặc 3 điểm; sai không trừ' },
  { key: 'review', name: 'Nhìn lại', minutes: 3, qcount: 3, mode: 'review', desc: '3 câu sai nhiều nhất kèm lời giải' },
];

const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

/** Gợi ý nhãn Lý thuyết / Thực hành cho giáo viên duyệt. */
export function suggestZone(text, type) {
  const s = fold(text);
  if (/```|tinh\s+gia\s+tri|giai\s+phuong|giai\s+he|viet\s+chuong\s+trinh|in\s+ra\s+ket\s+qua|bao\s+nhieu\s+mol|gia\s+toc/.test(s)) return 'practice';
  if (type === 'short') return 'practice';
  return 'theory';
}

/** Danh sách exam_id đang thuộc kỳ thi mở hoặc sắp mở — KHÔNG được dùng trong Đấu trường. */
export function protectedExamIds() {
  const rows = all(
    `SELECT DISTINCT s.exam_id AS id FROM sets s
     JOIN contests c ON c.id = s.contest_id
     WHERE s.exam_id IS NOT NULL AND c.closed IS NULL AND (c.close_at IS NULL OR c.close_at > ?)`,
    now()
  );
  return new Set(rows.map(r => r.id));
}

/** Thời gian đọc câu hỏi: câu dài/công thức/mã/ảnh có thêm thời gian đọc. */
export function questionTimeMs(q, extraSec = 0) {
  const txt = String(q.prompt || '') + JSON.stringify(q.payload || {});
  const isLong = txt.length > 180 || /```|\\frac|\\int|\\begin|!\[/.test(txt);
  const base = q.game_type === 'match' ? 35000 : isLong ? 30000 : 20000;
  return base + Math.max(0, Number(extraSec) || 0) * 1000;
}

/** Chấm điểm 1 câu Đấu trường Lý thuyết (công bằng, không trừ điểm khi sai). */
export function scoreTheoryAnswer(q, key, value, elapsedMs, limitMs, { speedBonus = true, chosenPts = 1, fastStreak = 0 } = {}) {
  let pct = 0;
  if (q.game_type === 'quick') {
    pct = Number(value) === Number(key.answer) ? 100 : 0;
  } else if (q.game_type === 'tf_reason') {
    const isTrue = key.tf !== undefined ? !!key.tf : !!key.is_true;
    const vTrue = value?.tf !== undefined ? value.tf : value?.is_true;
    const kReason = key.reason !== undefined ? key.reason : key.reason_idx;
    const vReason = value?.reason !== undefined ? value.reason : value?.reason_idx;
    if (isTrue) {
      pct = vTrue === true ? 100 : 0;
    } else if (vTrue === false) {
      pct = Number(vReason) === Number(kReason) ? 100 : 50;
    }
  } else if (q.game_type === 'match') {
    const expected = Array.isArray(key.pairs) ? key.pairs : [];
    const got = Array.isArray(value) ? value : [];
    if (expected.length) {
      let ok = 0;
      for (let i = 0; i < expected.length; i++) {
        const exp = Array.isArray(expected[i]) ? expected[i][1] : expected[i];
        if (String(got[i] ?? '').trim() === String(exp ?? '').trim()) ok++;
      }
      pct = Math.round((ok / expected.length) * 100);
    }
  } else if (q.game_type === 'fill') {
    const got = fold(String(value ?? '').trim());
    const acc = (Array.isArray(key.accepted) ? key.accepted : [key.answer]).map(x => fold(String(x ?? '').trim())).filter(Boolean);
    pct = got && acc.includes(got) ? 100 : 0;
  }

  const fast = elapsedMs < 1500;
  const nextStreak = fast ? fastStreak + 1 : 0;
  const suspicious = nextStreak >= 2;
  const mult = Math.max(1, Math.min(3, Math.round(Number(chosenPts) || 1)));
  const basePts = Math.round((pct * mult));
  const ratio = Math.max(0, Math.min(1, 1 - elapsedMs / Math.max(1000, limitMs)));
  const bonus = (pct === 100 && speedBonus && !suspicious && !fast) ? Math.round(basePts * 0.2 * ratio) : 0;
  return { pct, bonus, points: basePts + bonus, suspicious, slowDownWarn: suspicious, nextStreak };
}

/** Chia đội công bằng: ưu tiên nhóm 4 em; lẻ thì nhóm 3 hoặc 5 em. */
export function buildTeamSizes(n) {
  if (n <= 0) return [];
  if (n <= 5) return [n];
  const k = Math.max(2, Math.round(n / 4));
  const base = Math.floor(n / k), rem = n % k;
  return Array.from({ length: k }, (_, i) => base + (i < rem ? 1 : 0));
}

function assignTeams(matchId, mode) {
  const players = all('SELECT * FROM arena_class_players WHERE match_id=? ORDER BY joined_at', matchId);
  if (!players.length) return;
  const sizes = buildTeamSizes(players.length);
  let ordered = [...players];
  if (mode === 'random') {
    for (let i = ordered.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    }
  } else if (mode === 'balanced') {
    // Sắp theo điểm đấu tích lũy rồi chia ziczac (không lộ tiêu chí cho HS)
    const ptsMap = new Map(all('SELECT user_id, total FROM arena_points').map(r => [r.user_id, r.total || 0]));
    ordered.sort((a, b) => (ptsMap.get(b.user_id) || 0) - (ptsMap.get(a.user_id) || 0));
    const k = sizes.length;
    const buckets = Array.from({ length: k }, () => []);
    ordered.forEach((p, idx) => {
      const row = Math.floor(idx / k), col = idx % k;
      const t = row % 2 === 0 ? col : (k - 1 - col);
      buckets[t].push(p);
    });
    tx(() => {
      buckets.forEach((b, ti) => {
        const tn = TEAM_NAMES[ti % TEAM_NAMES.length];
        for (const p of b) run('UPDATE arena_class_players SET team_idx=?, team_name=? WHERE match_id=? AND user_id=?', ti, tn, matchId, p.user_id);
      });
    });
    return;
  }
  tx(() => {
    let cur = 0;
    sizes.forEach((sz, ti) => {
      const tn = TEAM_NAMES[ti % TEAM_NAMES.length];
      for (let c = 0; c < sz && cur < ordered.length; c++, cur++) {
        run('UPDATE arena_class_players SET team_idx=?, team_name=? WHERE match_id=? AND user_id=?', ti, tn, matchId, ordered[cur].user_id);
      }
    });
  });
}

/* ---------- Quản lý câu hỏi Lý thuyết / Thực hành ---------- */
export function arenaTheoryList(u, d = {}) {
  const busy = protectedExamIds();
  const conds = ['1=1'], args = [];
  if (d.zone && ['theory', 'practice'].includes(d.zone)) { conds.push('zone=?'); args.push(d.zone); }
  if (d.subject_id) { conds.push('subject_id=?'); args.push(String(d.subject_id)); }
  if (d.grade) { conds.push('grade=?'); args.push(+d.grade); }
  if (d.level && ['nb', 'th', 'vd'].includes(d.level)) { conds.push('level=?'); args.push(d.level); }
  if (d.game_type) { conds.push('game_type=?'); args.push(String(d.game_type)); }
  if (d.lesson) { conds.push('lesson LIKE ?'); args.push('%' + String(d.lesson).trim() + '%'); }
  const rows = all(`SELECT i.*, s.name subject_name FROM arena_theory_items i LEFT JOIN subjects s ON s.id=i.subject_id WHERE ${conds.join(' AND ')} ORDER BY i.created DESC LIMIT 300`, ...args)
    .filter(r => !r.source_exam_id || !busy.has(r.source_exam_id));
  const isStaff = u.role !== 'student';
  return {
    items: rows.map(r => ({
      id: r.id, subject_id: r.subject_id, subject_name: r.subject_name || '',
      grade: r.grade, lesson: r.lesson, zone: r.zone, level: r.level, game_type: r.game_type,
      prompt: r.prompt, payload: J(r.payload_json) || {},
      ...(isStaff ? { answer: J(r.answer_json) || {}, explain: r.explain } : {}),
      created: r.created,
    })),
    lowWarning: rows.length < 10 ? `Bộ câu hiện chỉ có ${rows.length} câu (nên có ít nhất 10 câu để tổ chức trận đấu).` : null,
  };
}

export function arenaTheorySave(u, d = {}) {
  const gameType = String(d.game_type || 'quick');
  if (!['quick', 'tf_reason', 'match', 'fill'].includes(gameType)) throw new E('Dạng trò chưa hỗ trợ ở Đợt 1.');
  const prompt = String(d.prompt || '').trim();
  if (!prompt) throw new E('Vui lòng nhập nội dung câu hỏi.');
  const zone = ['theory', 'practice'].includes(d.zone) ? d.zone : suggestZone(prompt, gameType);
  const level = ['nb', 'th', 'vd'].includes(d.level) ? d.level : 'nb';
  const grade = Math.max(1, Math.min(12, Number(d.grade) || 10));
  const lesson = String(d.lesson || '').trim().slice(0, 120);
  const subjectId = d.subject_id ? String(d.subject_id) : null;
  const explain = String(d.explain || '').trim().slice(0, 1500);
  let payload = {}, answer = {};
  const dp = d.payload || {}, da = (d.answer && typeof d.answer === 'object' && !Array.isArray(d.answer)) ? d.answer : {};
  if (gameType === 'quick') {
    const rawOpts = Array.isArray(d.options) ? d.options : (Array.isArray(dp.options) ? dp.options : []);
    const opts = rawOpts.map(x => String(x || '').trim()).filter(Boolean);
    if (opts.length < 2) throw new E('Cần ít nhất 2 phương án trả lời.');
    const ans = Number(da.answer !== undefined ? da.answer : d.answer);
    if (!Number.isInteger(ans) || ans < 0 || ans >= opts.length) throw new E('Chọn đáp án đúng hợp lệ.');
    payload = { options: opts }; answer = { answer: ans };
  } else if (gameType === 'tf_reason') {
    const isTrue = da.tf !== undefined ? !!da.tf : (da.is_true !== undefined ? !!da.is_true : !!d.is_true);
    const rawReasons = Array.isArray(d.reasons) ? d.reasons : (Array.isArray(dp.reasons) ? dp.reasons : []);
    const reasons = rawReasons.map(x => String(x || '').trim()).filter(Boolean);
    if (!isTrue && reasons.length < 2) throw new E('Câu Sai cần ít nhất 2 lý do để học sinh chọn.');
    const rIdx = isTrue ? -1 : Number(da.reason !== undefined ? da.reason : (da.reason_idx !== undefined ? da.reason_idx : d.reason_idx));
    if (!isTrue && (!Number.isInteger(rIdx) || rIdx < 0 || rIdx >= reasons.length)) throw new E('Chọn lý do sai đúng.');
    payload = { reasons }; answer = { tf: isTrue, is_true: isTrue, reason: rIdx, reason_idx: rIdx };
  } else if (gameType === 'match') {
    if (Array.isArray(dp.left) && Array.isArray(dp.right) && dp.left.length >= 2) {
      const left = dp.left.map(x => String(x || '').trim()).filter(Boolean);
      const right = dp.right.map(x => String(x || '').trim()).filter(Boolean);
      const pairs = Array.isArray(da.pairs) ? da.pairs : left.map((_, i) => i);
      payload = { left, right }; answer = { pairs };
    } else {
      const pairs = (Array.isArray(d.pairs) ? d.pairs : []).map(p => [String(p?.[0] || '').trim(), String(p?.[1] || '').trim()]).filter(p => p[0] && p[1]);
      if (pairs.length < 2) throw new E('Trò Ghép đôi cần ít nhất 2 cặp thuật ngữ – định nghĩa.');
      payload = { left: pairs.map(p => p[0]), right: pairs.map(p => p[1]) };
      answer = { pairs: pairs.map((_, i) => i) };
    }
  } else if (gameType === 'fill') {
    const rawAcc = Array.isArray(da.accepted) ? da.accepted : (Array.isArray(d.accepted) ? d.accepted : String(d.answer || '').split(';'));
    const acc = rawAcc.map(x => String(x || '').trim()).filter(Boolean);
    if (!acc.length) throw new E('Nhập ít nhất 1 từ khóa đáp án.');
    const choices = (Array.isArray(d.choices) ? d.choices : (Array.isArray(dp.choices) ? dp.choices : [])).map(x => String(x || '').trim()).filter(Boolean);
    const hint = String(dp.hint || d.hint || '').trim();
    payload = { choices, hint }; answer = { accepted: acc, answer: acc[0] };
  }
  const id = d.id || uid();
  if (d.id) {
    const old = one('SELECT owner_id FROM arena_theory_items WHERE id=?', d.id);
    if (!old || (old.owner_id !== u.id && u.role !== 'admin')) throw new E('Không có quyền sửa câu này.', 403);
    run(`UPDATE arena_theory_items SET subject_id=?,grade=?,lesson=?,zone=?,level=?,game_type=?,prompt=?,payload_json=?,answer_json=?,explain=? WHERE id=?`,
      subjectId, grade, lesson, zone, level, gameType, prompt, JSON.stringify(payload), JSON.stringify(answer), explain, id);
  } else {
    run(`INSERT INTO arena_theory_items(id,owner_id,subject_id,grade,lesson,zone,level,game_type,prompt,payload_json,answer_json,explain,source_exam_id,created)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,NULL,?)`,
      id, u.id, subjectId, grade, lesson, zone, level, gameType, prompt, JSON.stringify(payload), JSON.stringify(answer), explain, now());
  }
  return { id, zone };
}

export function arenaTheoryDelete(u, d = {}) {
  const row = one('SELECT owner_id FROM arena_theory_items WHERE id=?', String(d.id || ''));
  if (!row || (row.owner_id !== u.id && u.role !== 'admin')) throw new E('Không có quyền xóa câu này.', 403);
  run('DELETE FROM arena_theory_items WHERE id=?', String(d.id));
  return { ok: true };
}

/** Nhập câu từ "Đề của tôi" hoặc Ngân hàng vào kho Đấu trường — CHẶN đề thuộc kỳ thi đang/sắp mở! */
export function arenaTheoryImportExam(u, d = {}) {
  const ex = one('SELECT * FROM exams WHERE id=? AND deleted IS NULL', String(d.exam_id || ''));
  if (!ex) throw new E('Không tìm thấy đề thi.');
  if (ex.owner !== u.id && ex.share !== 'approved' && u.role !== 'admin') throw new E('Không có quyền lấy câu từ đề này.', 403);
  if (protectedExamIds().has(ex.id)) {
    throw new E('Đề này đang thuộc một kỳ thi đang mở hoặc sắp mở — KHÔNG được đưa vào Đấu trường để tránh lộ đề!');
  }
  const qs = J(ex.questions) || [];
  let added = 0, suggestedTheory = 0, suggestedPractice = 0;
  const lesson = String(d.lesson || ex.title || '').slice(0, 120);
  const level = ['nb', 'th', 'vd'].includes(d.level) ? d.level : 'nb';
  tx(() => {
    for (const q of qs) {
      if (q.type === 'mc' && Array.isArray(q.options) && q.options.length >= 2 && Number.isInteger(q.answer)) {
        const z = d.zone || suggestZone(q.text, 'mc');
        if (z === 'practice') suggestedPractice++; else suggestedTheory++;
        run(`INSERT INTO arena_theory_items(id,owner_id,subject_id,grade,lesson,zone,level,game_type,prompt,payload_json,answer_json,explain,source_exam_id,created)
             VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          uid(), u.id, ex.subject_id || null, ex.grade || 10, lesson, z, level, 'quick', q.text,
          JSON.stringify({ options: q.options }), JSON.stringify({ answer: q.answer }), q.explain || '', ex.id, now());
        added++;
      } else if (q.type === 'short' && String(q.answer || '').trim()) {
        const acc = String(q.answer).split(';').map(x => x.trim()).filter(Boolean);
        const z = d.zone || suggestZone(q.text, 'short');
        if (z === 'practice') suggestedPractice++; else suggestedTheory++;
        run(`INSERT INTO arena_theory_items(id,owner_id,subject_id,grade,lesson,zone,level,game_type,prompt,payload_json,answer_json,explain,source_exam_id,created)
             VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          uid(), u.id, ex.subject_id || null, ex.grade || 10, lesson, z, level, 'fill', q.text,
          JSON.stringify({ choices: [] }), JSON.stringify({ accepted: acc, answer: acc[0] }), q.explain || '', ex.id, now());
        added++;
      }
    }
  });
  return { added, imported: added, suggested_theory: suggestedTheory, suggested_practice: suggestedPractice, lowWarning: added < 10 ? `Đã nhập ${added} câu (nên có tối thiểu 10 câu cho một trận đấu).` : null };
}

/* ---------- Trận trên lớp 15 phút & Chơi thử (Giáo viên) ---------- */
function pickQuestionsForMatch({ zone, theoryRatio, subjectId, grade, gameTypes, count }) {
  const busy = protectedExamIds();
  const conds = ['1=1'], args = [];
  if (subjectId) { conds.push('subject_id=?'); args.push(subjectId); }
  if (grade) { conds.push('grade=?'); args.push(+grade); }
  if (Array.isArray(gameTypes) && gameTypes.length) {
    conds.push(`game_type IN (${gameTypes.map(() => '?').join(',')})`);
    args.push(...gameTypes);
  }
  let pool = all(`SELECT * FROM arena_theory_items WHERE ${conds.join(' AND ')} ORDER BY created DESC`, ...args)
    .filter(r => !r.source_exam_id || !busy.has(r.source_exam_id));

  // Bổ sung từ đề sẵn sàng (không thuộc kỳ thi đang/sắp mở) nếu kho lý thuyết chưa đủ
  if (pool.length < count) {
    const exams = all(`SELECT id, subject_id, grade, questions FROM exams WHERE status='ready' AND deleted IS NULL ${subjectId ? 'AND subject_id=?' : ''} ${grade ? 'AND grade=?' : ''} LIMIT 30`, ...(subjectId ? [subjectId] : []), ...(grade ? [+grade] : []));
    for (const ex of exams) {
      if (busy.has(ex.id)) continue;
      for (const q of (J(ex.questions) || [])) {
        if (q.type === 'mc' && Array.isArray(q.options) && q.options.length >= 2 && Number.isInteger(q.answer)) {
          pool.push({
            id: 'ex:' + ex.id + ':' + q.id, subject_id: ex.subject_id, grade: ex.grade, lesson: '',
            zone: suggestZone(q.text, 'mc'), level: 'nb', game_type: 'quick',
            prompt: q.text, payload_json: JSON.stringify({ options: q.options }),
            answer_json: JSON.stringify({ answer: q.answer }), explain: q.explain || '',
          });
        }
      }
      if (pool.length >= count * 2) break;
    }
  }
  if (!pool.length) throw new E('Chưa có đủ câu hỏi cho môn/khối đã chọn. Hãy thêm câu vào kho Đấu trường hoặc chọn môn khác.');
  // Trộn Fisher-Yates
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  if (zone === 'theory') pool = [...pool.filter(x => x.zone === 'theory'), ...pool.filter(x => x.zone !== 'theory')];
  else if (zone === 'practice') pool = [...pool.filter(x => x.zone === 'practice'), ...pool.filter(x => x.zone !== 'practice')];
  else if (zone === 'mixed') {
    const wantTh = Math.round(count * Math.max(0, Math.min(100, Number(theoryRatio) || 60)) / 100);
    const th = pool.filter(x => x.zone === 'theory').slice(0, wantTh);
    const pr = pool.filter(x => x.zone === 'practice').slice(0, count - th.length);
    const rest = pool.filter(x => !th.includes(x) && !pr.includes(x));
    pool = [...th, ...pr, ...rest];
  }
  const chosen = pool.slice(0, count);
  const questions = chosen.map((r, idx) => {
    const pl = J(r.payload_json) || {};
    // Với trò ghép đôi, trộn cột phải trên máy chủ để không lộ thứ tự
    if (r.game_type === 'match' && Array.isArray(pl.right)) {
      const rightShuf = [...pl.right];
      for (let i = rightShuf.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rightShuf[i], rightShuf[j]] = [rightShuf[j], rightShuf[i]];
      }
      pl.right = rightShuf;
    }
    return { idx, id: r.id, game_type: r.game_type, zone: r.zone, level: r.level, prompt: r.prompt, payload: pl };
  });
  const answers = chosen.map(r => ({ ...(J(r.answer_json) || {}), explain: r.explain || '' }));
  return { questions, answers };
}

export function arenaClassCreate(u, d = {}) {
  const title = String(d.title || 'Trận Đấu trường trên lớp').trim().slice(0, 120);
  const zone = ['theory', 'practice', 'mixed'].includes(d.zone) ? d.zone : 'theory';
  const theoryRatio = zone === 'mixed' ? Math.max(0, Math.min(100, Number(d.theory_ratio) || 60)) : (zone === 'theory' ? 100 : 0);
  const teamMode = ['random', 'group', 'balanced', 'pick'].includes(d.team_mode) ? d.team_mode : 'random';
  const speedBonus = d.speed_bonus === false ? 0 : 1;
  const isTrial = d.is_trial ? 1 : 0;
  const stages = Array.isArray(d.stages) && d.stages.length ? d.stages : DEFAULT_STAGES;
  const totalQ = Math.max(3, Math.min(30, isTrial ? (Number(d.qcount) || 5) : stages.filter(s => s.mode !== 'review').reduce((a, s) => a + (Number(s.qcount) || 0), 0) || 15));
  const { questions, answers } = pickQuestionsForMatch({
    zone, theoryRatio, subjectId: d.subject_id || null, grade: d.grade ? +d.grade : null,
    gameTypes: Array.isArray(d.game_types) ? d.game_types : null, count: totalQ,
  });
  const id = uid();
  let roomCode = code(6);
  while (one('SELECT 1 FROM arena_class_matches WHERE code=?', roomCode)) roomCode = code(6);
  const t = now();
  run(`INSERT INTO arena_class_matches(id,code,host_id,class_id,title,zone,theory_ratio,subject_id,grade,status,stage_idx,stages_json,team_mode,speed_bonus,is_trial,q_idx,questions_json,answers_json,host_seen,created)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, roomCode, u.id, d.class_id || null, title, zone, theoryRatio, d.subject_id || null, d.grade ? +d.grade : null,
    isTrial ? 'live' : 'lobby', 0, JSON.stringify(stages), teamMode, speedBonus, isTrial, 0,
    JSON.stringify(questions), JSON.stringify(answers), t, t);

  if (isTrial) {
    // Giáo viên / Quản trị chơi thử ngay: thêm chính mình vào và mở câu 0
    const lim = questionTimeMs(questions[0]);
    run('UPDATE arena_class_matches SET q_started_at=?, q_deadline=? WHERE id=?', t, t + lim, id);
    run(`INSERT INTO arena_class_players(match_id,user_id,name,team_idx,team_name,last_seen,joined_at) VALUES(?,?,?,?,?,?,?)`,
      id, u.id, u.name || u.username, 0, 'Chơi thử', t, t);
  }
  return { id, code: roomCode, qcount: questions.length, is_trial: !!isTrial };
}

export function arenaClassJoin(u, d = {}) {
  // Đang có kỳ thi đang làm thì học sinh không nhận/vào trận đấu
  if (u.role === 'student' && doingNow(u.id)) {
    throw new E('Em đang có bài thi chưa nộp. Hãy hoàn thành bài thi trước khi vào Đấu trường.');
  }
  const c = String(d.code || '').trim().toUpperCase();
  const m = d.match_id ? one('SELECT * FROM arena_class_matches WHERE id=?', String(d.match_id)) : one('SELECT * FROM arena_class_matches WHERE code=?', c);
  if (!m) throw new E('Không tìm thấy phòng Đấu trường với mã này.');
  if (m.status === 'finished') throw new E('Trận đấu đã kết thúc.');
  const t = now();
  const existing = one('SELECT * FROM arena_class_players WHERE match_id=? AND user_id=?', m.id, u.id);
  if (!existing) {
    let ti = 0;
    if (d.team_idx != null && m.team_mode === 'pick') {
      ti = Math.max(0, Math.min(15, +d.team_idx));
    } else if (m.status !== 'lobby') {
      // Vào muộn giữa trận: xếp vào đội đang ít người nhất để giữ cân bằng 3–5 em
      const counts = all('SELECT team_idx, count(*) n FROM arena_class_players WHERE match_id=? GROUP BY team_idx ORDER BY n ASC, team_idx ASC', m.id);
      ti = counts.length ? counts[0].team_idx : 0;
    } else {
      const cnt = one('SELECT count(*) n FROM arena_class_players WHERE match_id=?', m.id).n;
      ti = cnt % 4;
    }
    const tn = TEAM_NAMES[ti % TEAM_NAMES.length];
    run(`INSERT INTO arena_class_players(match_id,user_id,name,team_idx,team_name,last_seen,joined_at) VALUES(?,?,?,?,?,?,?)`,
      m.id, u.id, u.name || u.username, ti, tn, t, t);
    if (m.status === 'lobby' && m.team_mode !== 'pick') assignTeams(m.id, m.team_mode);
  } else {
    run('UPDATE arena_class_players SET last_seen=? WHERE match_id=? AND user_id=?', t, m.id, u.id);
  }
  const me = one('SELECT team_idx, team_name FROM arena_class_players WHERE match_id=? AND user_id=?', m.id, u.id);
  return { id: m.id, match_id: m.id, code: m.code, title: m.title, status: m.status, team_idx: me?.team_idx ?? 0, team_name: me?.team_name || TEAM_NAMES[0] };
}

function stageForQ(stages, qIdx) {
  let acc = 0;
  for (let i = 0; i < stages.length; i++) {
    if (stages[i].mode === 'review') continue;
    const n = Number(stages[i].qcount) || 0;
    if (qIdx < acc + n) return { stage: stages[i], stageIdx: i };
    acc += n;
  }
  return { stage: stages[0] || DEFAULT_STAGES[0], stageIdx: 0 };
}

function computeLeaderboards(matchId) {
  const players = all('SELECT * FROM arena_class_players WHERE match_id=?', matchId);
  const byTeam = new Map();
  for (const p of players) {
    const g = byTeam.get(p.team_idx) || { team_idx: p.team_idx, team_name: p.team_name || TEAM_NAMES[p.team_idx % TEAM_NAMES.length], members: 0, total: 0, correct: 0 };
    g.members++; g.total += p.score; g.correct += p.correct;
    byTeam.set(p.team_idx, g);
  }
  const teams = [...byTeam.values()]
    .map(g => { const avg = g.members ? Math.round(g.total / g.members) : 0; return { ...g, avg, avg_score: avg }; })
    .sort((a, b) => b.avg - a.avg || b.correct - a.correct);
  // Chỉ chiếu Top 5 cá nhân — KHÔNG chiếu em xếp cuối!
  const top5 = [...players]
    .sort((a, b) => b.score - a.score || b.correct - a.correct)
    .slice(0, 5)
    .map((p, i) => ({ rank: i + 1, name: p.name, team_name: p.team_name, score: p.score, correct: p.correct }));
  return { teams, top5, totalPlayers: players.length };
}

function topWrongQuestions(m, questions, answers) {
  const stats = questions.map((q, idx) => {
    const rows = all('SELECT pct FROM arena_class_answers WHERE match_id=? AND q_idx=?', m.id, idx);
    const wrong = rows.filter(r => r.pct < 100).length;
    const correctRate = rows.length ? Math.round(((rows.length - wrong) / rows.length) * 100) : 100;
    return { idx, q, question: q, answer: answers[idx], total: rows.length, wrong, correct_rate: correctRate };
  });
  return stats.sort((a, b) => b.wrong - a.wrong).slice(0, 3);
}

export function arenaClassControl(u, d = {}) {
  const m = one('SELECT * FROM arena_class_matches WHERE id=?', String(d.match_id || ''));
  if (!m) throw new E('Không tìm thấy phòng Đấu trường.');
  if (m.host_id !== u.id && u.role !== 'admin') throw new E('Chỉ giáo viên chủ phòng mới điều khiển được trận.', 403);
  const act = String(d.act || d.action || '');
  const questions = J(m.questions_json) || [], stages = J(m.stages_json) || DEFAULT_STAGES;
  const t = now();

  if (act === 'assign_teams') {
    const mode = ['random', 'group', 'balanced', 'pick'].includes(d.team_mode) ? d.team_mode : m.team_mode;
    run('UPDATE arena_class_matches SET team_mode=?, host_seen=? WHERE id=?', mode, t, m.id);
    if (mode !== 'pick') assignTeams(m.id, mode);
    return { ok: true };
  }
  if (act === 'set_extra') {
    const sec = Math.max(0, Math.min(60, Math.round(Number(d.extra_sec) || 0)));
    run('UPDATE arena_class_players SET extra_sec=? WHERE match_id=? AND user_id=?', sec, m.id, String(d.user_id || ''));
    return { ok: true };
  }
  if (act === 'start') {
    if (!questions.length) throw new E('Chưa có câu hỏi.');
    if (m.team_mode !== 'pick') assignTeams(m.id, m.team_mode);
    const lim = questionTimeMs(questions[0]);
    run("UPDATE arena_class_matches SET status='live', q_idx=0, stage_idx=0, q_started_at=?, q_deadline=?, reveal_until=NULL, host_seen=? WHERE id=?", t, t + lim, t, m.id);
    return { ok: true };
  }
  if (act === 'pause') {
    run("UPDATE arena_class_matches SET status='paused', host_seen=? WHERE id=? AND status='live'", t, m.id);
    return { ok: true };
  }
  if (act === 'resume') {
    const q = questions[m.q_idx] || questions[0];
    const lim = questionTimeMs(q);
    run("UPDATE arena_class_matches SET status='live', q_started_at=?, q_deadline=?, reveal_until=NULL, host_seen=? WHERE id=? AND status='paused'", t, t + lim, t, m.id);
    return { ok: true };
  }
  if (act === 'next') {
    const nextIdx = m.q_idx + 1;
    if (nextIdx >= questions.length) {
      run("UPDATE arena_class_matches SET status='review', host_seen=? WHERE id=?", t, m.id);
      return { ok: true, status: 'review' };
    }
    const { stageIdx } = stageForQ(stages, nextIdx);
    const lim = questionTimeMs(questions[nextIdx]);
    run("UPDATE arena_class_matches SET status='live', q_idx=?, stage_idx=?, q_started_at=?, q_deadline=?, reveal_until=NULL, host_seen=? WHERE id=?",
      nextIdx, stageIdx, t, t + lim, t, m.id);
    return { ok: true, q_idx: nextIdx };
  }
  if (act === 'reveal') {
    run('UPDATE arena_class_matches SET q_deadline=?, reveal_until=?, host_seen=? WHERE id=?', t, t + 5000, t, m.id);
    return { ok: true };
  }
  if (act === 'finish') {
    run("UPDATE arena_class_matches SET status='finished', finished_at=?, host_seen=? WHERE id=?", t, t, m.id);
    // Cộng điểm Bảng vàng (tối đa 30 điểm/ngày) nếu KHÔNG phải chơi thử
    if (!m.is_trial) {
      const day = vnDay(t);
      const players = all('SELECT * FROM arena_class_players WHERE match_id=? AND answered>0', m.id);
      for (const p of players) {
        const usedToday = one("SELECT coalesce(sum(points),0) n FROM arena_ledger WHERE user_id=? AND day=?", p.user_id, day).n;
        const add = Math.min(Math.max(0, 30 - usedToday), Math.max(2, Math.min(10, Math.round(p.correct * 2))));
        if (add > 0) {
          run(`INSERT OR IGNORE INTO arena_ledger(id,user_id,kind,points,ref,day,at,ukey) VALUES(?,?,?,?,?,?,?,?)`,
            uid(), p.user_id, 'class_match', add, m.id, day, t, `cm:${m.id}:${p.user_id}`);
          run(`INSERT INTO arena_points(user_id,total,updated) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET total=total+excluded.total, updated=excluded.updated`,
            p.user_id, add, t);
        }
      }
    }
    return { ok: true, status: 'finished' };
  }
  throw new E('Thao tác không hợp lệ.');
}

export function arenaClassAnswer(u, d = {}) {
  const m = one('SELECT * FROM arena_class_matches WHERE id=?', String(d.match_id || ''));
  if (!m || m.status !== 'live') throw new E('Trận đấu hiện không ở trạng thái trả lời.');
  const p = one('SELECT * FROM arena_class_players WHERE match_id=? AND user_id=?', m.id, u.id);
  if (!p) throw new E('Bạn chưa tham gia phòng này.');
  const questions = J(m.questions_json) || [], answers = J(m.answers_json) || [], stages = J(m.stages_json) || DEFAULT_STAGES;
  const qIdx = m.q_idx;
  const q = questions[qIdx], key = answers[qIdx];
  if (!q || !key) throw new E('Câu hỏi không tồn tại.');
  const t = now();
  const myDeadline = (m.q_deadline || t) + (p.extra_sec || 0) * 1000;
  if (t > myDeadline + 1500) throw new E('Đã hết giờ câu này.');
  const dup = one('SELECT 1 FROM arena_class_answers WHERE match_id=? AND user_id=? AND q_idx=?', m.id, u.id, qIdx);
  if (dup) return { ok: true, duplicate: true };

  const { stage } = stageForQ(stages, qIdx);
  const chosenPts = stage.mode === 'bet' ? Math.max(1, Math.min(3, Math.round(Number(d.chosen_pts) || 1))) : 1;
  const elapsedMs = Math.max(0, t - (m.q_started_at || t));
  const limitMs = Math.max(1000, myDeadline - (m.q_started_at || t));
  const res = scoreTheoryAnswer(q, key, d.value, elapsedMs, limitMs, {
    speedBonus: !!m.speed_bonus, chosenPts, fastStreak: p.fast_streak || 0,
  });

  tx(() => {
    run(`INSERT INTO arena_class_answers(id,match_id,user_id,q_idx,value_json,chosen_pts,elapsed_ms,pct,points,suspicious,at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      uid(), m.id, u.id, qIdx, JSON.stringify(d.value ?? null), chosenPts, elapsedMs, res.pct, res.points, res.suspicious ? 1 : 0, t);
    run(`UPDATE arena_class_players SET score=score+?, correct=correct+?, answered=answered+1, fast_streak=?, last_seen=? WHERE match_id=? AND user_id=?`,
      res.points, res.pct === 100 ? 1 : 0, res.nextStreak, t, m.id, u.id);
  });
  return { ok: true, slowDownWarn: res.slowDownWarn };
}

export function arenaClassState(u, d = {}) {
  const m = one('SELECT * FROM arena_class_matches WHERE id=?', String(d.match_id || ''));
  if (!m) throw new E('Không tìm thấy phòng Đấu trường.');
  const t = now();
  const isHost = m.host_id === u.id || u.role === 'admin';
  if (isHost) run('UPDATE arena_class_matches SET host_seen=? WHERE id=?', t, m.id);
  else run('UPDATE arena_class_players SET last_seen=? WHERE match_id=? AND user_id=?', t, m.id, u.id);

  const questions = J(m.questions_json) || [], answers = J(m.answers_json) || [], stages = J(m.stages_json) || DEFAULT_STAGES;
  const q = questions[m.q_idx] || null;
  const me = one('SELECT * FROM arena_class_players WHERE match_id=? AND user_id=?', m.id, u.id);
  const myAns = me ? one('SELECT * FROM arena_class_answers WHERE match_id=? AND user_id=? AND q_idx=?', m.id, u.id, m.q_idx) : null;
  const { stage } = stageForQ(stages, m.q_idx);
  const myDeadline = m.q_deadline ? m.q_deadline + ((me?.extra_sec || 0) * 1000) : null;
  const qOver = m.status === 'live' && myDeadline && t >= myDeadline;
  const phase = m.status !== 'live' ? m.status : qOver ? 'reveal' : 'question';

  // ĐÁP ÁN CHỈ TRẢ VỀ KHI CÂU ĐÃ HẾT GIỜ (reveal) HOẶC REVIEW/FINISHED!
  const revealAnswer = (phase === 'reveal' || m.status === 'review' || m.status === 'finished') ? answers[m.q_idx] : null;
  const answeredCount = one('SELECT count(*) n FROM arena_class_answers WHERE match_id=? AND q_idx=?', m.id, m.q_idx).n;
  const lb = computeLeaderboards(m.id);

  return {
    id: m.id, code: m.code, title: m.title, zone: m.zone, status: m.status, phase,
    is_host: isHost, is_trial: !!m.is_trial, speed_bonus: !!m.speed_bonus, team_mode: m.team_mode,
    now: t, q_idx: m.q_idx, total_q: questions.length, stage, stages,
    q_deadline: myDeadline, answered_count: answeredCount,
    question: q,
    reveal_answer: revealAnswer,
    my_answer: myAns ? { pct: myAns.pct, points: myAns.points, chosen_pts: myAns.chosen_pts, suspicious: !!myAns.suspicious } : null,
    me: me ? { team_idx: me.team_idx, team_name: me.team_name, score: me.score, correct: me.correct, answered: me.answered } : null,
    teams: lb.teams, top5: lb.top5, total_players: lb.totalPlayers,
    // Chỉ giáo viên thấy danh sách chi tiết (kể cả extra_sec hỗ trợ)
    players: isHost ? all('SELECT user_id, name, team_idx, team_name, score, correct, answered, extra_sec FROM arena_class_players WHERE match_id=? ORDER BY team_idx, name', m.id) : undefined,
    review_top3: (m.status === 'review' || m.status === 'finished') ? topWrongQuestions(m, questions, answers) : undefined,
  };
}

export function arenaClassList(u) {
  if (u.role !== 'student') {
    return all("SELECT id, code, title, zone, status, is_trial, created, (SELECT count(*) FROM arena_class_players WHERE match_id=arena_class_matches.id) players FROM arena_class_matches WHERE host_id=? ORDER BY created DESC LIMIT 20", u.id);
  }
  return all("SELECT id, code, title, zone, status, created, (SELECT count(*) FROM arena_class_players WHERE match_id=arena_class_matches.id) players FROM arena_class_matches WHERE is_trial=0 AND status IN('lobby','live','paused') ORDER BY created DESC LIMIT 15");
}
