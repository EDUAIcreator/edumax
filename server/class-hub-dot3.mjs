// Nâng cấp "Lớp của tôi" — Đợt 3 (server/class-hub-dot3.mjs):
// - C.7 Tổ & hoạt động: chia tổ (ngẫu nhiên / cân bằng trình độ — không lộ trình độ cho HS),
//   sơ đồ chỗ ngồi lớp học (tách riêng hoàn toàn khỏi sơ đồ phòng thi), bình chọn nhanh,
//   ghi nhận việc tốt / lời cảm ơn bạn, thử thách chung của lớp.
// - C.8 Phân tích & Cài đặt: phân bố điểm, danh sách "Cần hỗ trợ" tối đa 10 em kèm lý do rõ ràng
//   (hoặc "Chưa đủ dữ liệu" khi ít dữ liệu, chỉ GV thấy), giáo viên cùng dạy phân quyền từng mục.
import { all, one, run, uid, now, tx } from './db.mjs';
import { E } from './auth.mjs';
import { randomInt } from 'node:crypto';

/* ---------- Khởi tạo bảng Đợt 3 (idempotent) ---------- */
run(`CREATE TABLE IF NOT EXISTS class_seating_charts(
  class_id TEXT PRIMARY KEY REFERENCES classes(id) ON DELETE CASCADE,
  cols INTEGER NOT NULL DEFAULT 4,
  rows INTEGER NOT NULL DEFAULT 6,
  per_desk INTEGER NOT NULL DEFAULT 2,
  seats_json TEXT NOT NULL DEFAULT '{}',
  updated INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS class_quick_polls(
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  options_json TEXT NOT NULL,
  closed INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  created INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS class_quick_poll_votes(
  poll_id TEXT NOT NULL REFERENCES class_quick_polls(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  option_idx INTEGER NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY(poll_id, user_id)
)`);

run(`CREATE TABLE IF NOT EXISTS class_kudos(
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  from_user_id TEXT NOT NULL,
  from_name TEXT NOT NULL,
  to_user_id TEXT NOT NULL,
  to_name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'good_deed',
  message TEXT NOT NULL,
  created INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS class_challenges(
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  target INTEGER NOT NULL DEFAULT 100,
  current INTEGER NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'điểm',
  created_by TEXT NOT NULL,
  created INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS class_co_teachers(
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  perms_json TEXT NOT NULL DEFAULT '{}',
  added_by TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY(class_id, teacher_id)
)`);

/* ---------- Kiểm quyền trên máy chủ (hỗ trợ Giáo viên cùng dạy phân quyền) ---------- */
export function getCoTeacherPerms(classId, userId) {
  const row = one('SELECT perms_json FROM class_co_teachers WHERE class_id=? AND teacher_id=?', String(classId || ''), String(userId || ''));
  if (!row) return null;
  try { return JSON.parse(row.perms_json || '{}'); } catch { return {}; }
}

export function assertClassPerm(u, classId, perm = null) {
  const c = one('SELECT * FROM classes WHERE id=?', String(classId || ''));
  if (!c) throw new E('Không tìm thấy lớp học.', 404);
  if (u.role === 'admin' || c.teacher_id === u.id) return { c, owner: true, perms: { grade: true, attendance: true, assign: true, students: true, analytics: true } };
  if (u.role === 'teacher') {
    const perms = getCoTeacherPerms(c.id, u.id);
    if (perms && (!perm || perms[perm])) return { c, owner: false, perms };
  }
  throw new E('Bạn không có quyền thực hiện thao tác này trên lớp.', 403);
}

function assertMemberOrPerm(u, classId, perm = null) {
  const c = one('SELECT * FROM classes WHERE id=?', String(classId || ''));
  if (!c) throw new E('Không tìm thấy lớp học.', 404);
  if (u.role === 'admin' || c.teacher_id === u.id) return { c, isTeacher: true };
  if (u.role === 'teacher') {
    const perms = getCoTeacherPerms(c.id, u.id);
    if (perms && (!perm || perms[perm])) return { c, isTeacher: true };
  }
  const m = one("SELECT 1 FROM members WHERE class_id=? AND user_id=? AND status='active'", c.id, u.id);
  if (!m) throw new E('Bạn không thuộc lớp học này.', 403);
  return { c, isTeacher: false };
}

function activeStudents(classId) {
  return all(
    `SELECT u.id, u.name, u.username, coalesce(m2.team_name,'') AS team_name, coalesce(m2.role_title,'') AS role_title
     FROM members m JOIN users u ON u.id=m.user_id
     LEFT JOIN class_student_meta m2 ON m2.class_id=m.class_id AND m2.user_id=u.id
     WHERE m.class_id=? AND m.status='active' AND u.role='student'`,
    classId
  ).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}

/* =========================================================================
 * 1. CHIA TỔ (ngẫu nhiên / cân bằng trình độ — KHÔNG lộ trình độ cho HS)
 * ========================================================================= */
export function classTeamsAutoAssign(u, d = {}) {
  const { c } = assertClassPerm(u, d.class_id, 'students');
  const students = activeStudents(c.id);
  const numTeams = Math.max(2, Math.min(12, Number(d.num_teams) || 4));
  const mode = d.mode === 'balanced' ? 'balanced' : 'random';
  if (!students.length) return { assigned: 0, teams: [] };

  let ordered = [...students];
  if (mode === 'balanced') {
    // Tính điểm TB nội bộ để chia tổ cân bằng theo hình chữ S (snake draft), không lưu/lộ nhãn trình độ
    const avgs = {};
    for (const s of students) {
      const r = one(
        `SELECT avg(a.score) avg_s FROM attempts a JOIN sets st ON st.id=a.set_id JOIN contests ct ON ct.id=st.contest_id
         LEFT JOIN contest_classes cc ON cc.contest_id=ct.id
         WHERE a.user_id=? AND a.submitted IS NOT NULL AND a.score IS NOT NULL AND (ct.class_id=? OR cc.class_id=?)`,
        s.id, c.id, c.id
      );
      avgs[s.id] = r?.avg_s ?? 5.0;
    }
    ordered.sort((a, b) => avgs[b.id] - avgs[a.id]);
  } else {
    // Fisher-Yates chuẩn an toàn
    for (let i = ordered.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    }
  }

  const t = now();
  const assignments = [];
  tx(() => {
    ordered.forEach((s, idx) => {
      const round = Math.floor(idx / numTeams);
      const pos = idx % numTeams;
      const teamIdx = mode === 'balanced' && round % 2 === 1 ? (numTeams - 1 - pos) : pos;
      const teamName = `Tổ ${teamIdx + 1}`;
      assignments.push({ user_id: s.id, name: s.name, team_name: teamName });
      run(
        `INSERT INTO class_student_meta(class_id,user_id,team_name,role_title,private_note,updated)
         VALUES(?,?,?,'','',?)
         ON CONFLICT(class_id,user_id) DO UPDATE SET team_name=excluded.team_name, updated=excluded.updated`,
        c.id, s.id, teamName, t
      );
    });
  });
  return { assigned: assignments.length, mode, num_teams: numTeams, assignments };
}

/* =========================================================================
 * 2. SƠ ĐỒ CHỖ NGỒI LỚP HỌC (tách riêng hoàn toàn khỏi sơ đồ phòng thi)
 * ========================================================================= */
export function classSeatingGet(u, d = {}) {
  const { c } = assertClassPerm(u, d.class_id, 'students');
  const students = activeStudents(c.id);
  const saved = one('SELECT * FROM class_seating_charts WHERE class_id=?', c.id);
  let seats = {};
  try { seats = JSON.parse(saved?.seats_json || '{}'); } catch { seats = {}; }
  return {
    class_id: c.id,
    class_name: c.name,
    cols: saved?.cols || 4,
    rows: saved?.rows || 6,
    per_desk: saved?.per_desk || 2,
    seats,
    students: students.map(s => ({ id: s.id, name: s.name, team_name: s.team_name, role_title: s.role_title })),
  };
}

export function classSeatingSave(u, d = {}) {
  const { c } = assertClassPerm(u, d.class_id, 'students');
  const cols = Math.max(1, Math.min(8, Number(d.cols) || 4));
  const rows = Math.max(1, Math.min(10, Number(d.rows) || 6));
  const perDesk = Math.max(1, Math.min(4, Number(d.per_desk) || 2));
  const seats = d.seats && typeof d.seats === 'object' ? d.seats : {};
  const t = now();
  run(
    `INSERT INTO class_seating_charts(class_id,cols,rows,per_desk,seats_json,updated)
     VALUES(?,?,?,?,?,?)
     ON CONFLICT(class_id) DO UPDATE SET cols=excluded.cols, rows=excluded.rows, per_desk=excluded.per_desk, seats_json=excluded.seats_json, updated=excluded.updated`,
    c.id, cols, rows, perDesk, JSON.stringify(seats), t
  );
  return { ok: true, cols, rows, per_desk: perDesk };
}

/* =========================================================================
 * 3. BÌNH CHỌN NHANH, GHI NHẬN VIỆC TỐT & THỬ THÁCH CHUNG (C.7 & D.5)
 * ========================================================================= */
export function classPollList(u, d = {}) {
  const { c } = assertMemberOrPerm(u, d.class_id);
  const polls = all('SELECT * FROM class_quick_polls WHERE class_id=? ORDER BY created DESC LIMIT 20', c.id);
  return polls.map(p => {
    let options = [];
    try { options = JSON.parse(p.options_json || '[]'); } catch { options = []; }
    const votes = all('SELECT user_id, option_idx FROM class_quick_poll_votes WHERE poll_id=?', p.id);
    const counts = options.map((_, i) => votes.filter(v => v.option_idx === i).length);
    const myVote = votes.find(v => v.user_id === u.id)?.option_idx ?? null;
    return { id: p.id, question: p.question, options, counts, total_votes: votes.length, my_vote: myVote, closed: !!p.closed, created: p.created };
  });
}

export function classPollCreate(u, d = {}) {
  const { c } = assertClassPerm(u, d.class_id, 'assign');
  const question = String(d.question || '').trim().slice(0, 200);
  const options = (Array.isArray(d.options) ? d.options : []).map(x => String(x || '').trim().slice(0, 80)).filter(Boolean);
  if (!question || options.length < 2) throw new E('Cần nhập câu hỏi và ít nhất 2 lựa chọn.', 400);
  const id = uid();
  run(
    `INSERT INTO class_quick_polls(id,class_id,question,options_json,closed,created_by,created) VALUES(?,?,?,?,0,?,?)`,
    id, c.id, question, JSON.stringify(options.slice(0, 6)), u.id, now()
  );
  return { id };
}

export function classPollVote(u, d = {}) {
  const { c } = assertMemberOrPerm(u, d.class_id);
  const p = one('SELECT * FROM class_quick_polls WHERE id=? AND class_id=?', String(d.poll_id || ''), c.id);
  if (!p) throw new E('Không tìm thấy bình chọn.', 404);
  if (p.closed) throw new E('Bình chọn đã đóng.', 400);
  const opts = JSON.parse(p.options_json || '[]');
  const idx = Number(d.option_idx);
  if (!Number.isInteger(idx) || idx < 0 || idx >= opts.length) throw new E('Lựa chọn không hợp lệ.', 400);
  run(
    `INSERT INTO class_quick_poll_votes(poll_id,user_id,option_idx,created) VALUES(?,?,?,?)
     ON CONFLICT(poll_id,user_id) DO UPDATE SET option_idx=excluded.option_idx, created=excluded.created`,
    p.id, u.id, idx, now()
  );
  return { ok: true };
}

export function classPollClose(u, d = {}) {
  const { c } = assertClassPerm(u, d.class_id, 'assign');
  run('UPDATE class_quick_polls SET closed=? WHERE id=? AND class_id=?', d.closed === false ? 0 : 1, String(d.poll_id || ''), c.id);
  return { ok: true };
}

export function classKudosList(u, d = {}) {
  const { c } = assertMemberOrPerm(u, d.class_id);
  return all('SELECT * FROM class_kudos WHERE class_id=? ORDER BY created DESC LIMIT 40', c.id);
}

export function classKudosAdd(u, d = {}) {
  const { c, isTeacher } = assertMemberOrPerm(u, d.class_id);
  const toId = String(d.to_user_id || '');
  const target = one("SELECT u.id, u.name FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.user_id=? AND m.status='active'", c.id, toId);
  if (!target) throw new E('Không tìm thấy học sinh trong lớp.', 404);
  const message = String(d.message || '').trim().slice(0, 300);
  if (!message) throw new E('Vui lòng nhập lời ghi nhận / cảm ơn.', 400);
  const kind = isTeacher ? 'good_deed' : 'thank_you';
  const id = uid();
  run(
    `INSERT INTO class_kudos(id,class_id,from_user_id,from_name,to_user_id,to_name,kind,message,created)
     VALUES(?,?,?,?,?,?,?,?,?)`,
    id, c.id, u.id, u.name || u.username, target.id, target.name, kind, message, now()
  );
  return { id, kind };
}

export function classChallengeList(u, d = {}) {
  const { c } = assertMemberOrPerm(u, d.class_id);
  return all('SELECT * FROM class_challenges WHERE class_id=? ORDER BY created DESC LIMIT 20', c.id);
}

export function classChallengeSave(u, d = {}) {
  const { c } = assertClassPerm(u, d.class_id, 'assign');
  const title = String(d.title || '').trim().slice(0, 140);
  if (!title) throw new E('Vui lòng nhập tên thử thách chung.', 400);
  const target = Math.max(1, Number(d.target) || 100);
  const current = Math.max(0, Number(d.current) || 0);
  const unit = String(d.unit || 'lượt').trim().slice(0, 30);
  if (d.id) {
    run('UPDATE class_challenges SET title=?, target=?, current=?, unit=? WHERE id=? AND class_id=?',
      title, target, current, unit, String(d.id), c.id);
    return { id: String(d.id) };
  }
  const id = uid();
  run(
    `INSERT INTO class_challenges(id,class_id,title,target,current,unit,created_by,created) VALUES(?,?,?,?,?,?,?,?)`,
    id, c.id, title, target, current, unit, u.id, now()
  );
  return { id };
}

export function classChallengeDelete(u, d = {}) {
  const { c } = assertClassPerm(u, d.class_id, 'assign');
  run('DELETE FROM class_challenges WHERE id=? AND class_id=?', String(d.id || ''), c.id);
  return { ok: true };
}

/* =========================================================================
 * 4. PHÂN TÍCH LỚP & DANH SÁCH "CẦN HỖ TRỢ" (C.8 — CHỈ GIÁO VIÊN THẤY!)
 * ========================================================================= */
export function classAnalyticsGet(u, d = {}) {
  const { c } = assertClassPerm(u, d.class_id, 'analytics');
  const students = activeStudents(c.id);
  const contests = all(
    `SELECT DISTINCT ct.id, ct.title, ct.created FROM contests ct
     LEFT JOIN contest_classes cc ON cc.contest_id=ct.id
     WHERE (ct.class_id=? OR cc.class_id=?) ORDER BY ct.created ASC`,
    c.id, c.id
  );
  const attempts = all(
    `SELECT a.user_id, a.score, a.submitted, s.contest_id
     FROM attempts a JOIN sets s ON s.id=a.set_id
     JOIN members m ON m.user_id=a.user_id AND m.class_id=? AND m.status='active'
     WHERE a.kind='exam' AND a.submitted IS NOT NULL AND a.score IS NOT NULL
       AND s.contest_id IN (SELECT id FROM contests WHERE class_id=? UNION SELECT contest_id FROM contest_classes WHERE class_id=?)
     ORDER BY a.submitted ASC`,
    c.id, c.id, c.id
  );

  // Phân bố điểm
  const dist = { lt5: 0, b5_65: 0, b65_8: 0, gte8: 0 };
  for (const a of attempts) {
    const sc = Number(a.score);
    if (sc < 5) dist.lt5++;
    else if (sc < 6.5) dist.b5_65++;
    else if (sc < 8) dist.b65_8++;
    else dist.gte8++;
  }

  // Điểm TB theo bài (xu hướng theo thời gian)
  const trend = contests.map(ct => {
    const arr = attempts.filter(a => a.contest_id === ct.id).map(a => Number(a.score));
    return {
      contest_id: ct.id,
      title: ct.title,
      count: arr.length,
      avg: arr.length ? Math.round((arr.reduce((x, y) => x + y, 0) / arr.length) * 100) / 100 : null,
    };
  });

  // Chủ đề / bài yếu nhất (điểm TB < 6.5)
  const weakContests = trend.filter(x => x.avg !== null && x.avg < 6.5).sort((a, b) => a.avg - b.avg).slice(0, 5);

  // Kiểm tra đủ dữ liệu không
  const totalDataPoints = attempts.length;
  const unexcMap = {};
  try {
    const unexc = all(
      `SELECT user_id, count(*) n FROM class_attendance_marks WHERE class_id=? AND status='unexcused' GROUP BY user_id`,
      c.id
    );
    for (const r of unexc) unexcMap[r.user_id] = r.n;
  } catch { }

  if (totalDataPoints === 0 && Object.keys(unexcMap).length === 0) {
    return {
      class_id: c.id,
      insufficient_data: true,
      message: 'Chưa đủ dữ liệu để phân tích (lớp chưa có bài nộp hoặc ghi nhận chuyên cần).',
      distribution: dist,
      trend,
      weak_topics: [],
      support_list: [],
    };
  }

  // Danh sách "Cần hỗ trợ" (tối đa 10 em, ghi rõ lý do cụ thể — chỉ GV thấy!)
  const supportCandidates = [];
  for (const s of students) {
    const reasons = [];
    let severity = 0;
    const myAtt = attempts.filter(a => a.user_id === s.id);
    const doneContestIds = new Set(myAtt.map(a => a.contest_id));
    const missing = Math.max(0, contests.length - doneContestIds.size);
    if (contests.length >= 2 && missing >= 2) {
      reasons.push(`${missing} bài chưa nộp`);
      severity += missing * 2;
    }
    if (myAtt.length >= 2) {
      const last = Number(myAtt[myAtt.length - 1].score);
      const prev = Number(myAtt[myAtt.length - 2].score);
      if (last < prev && last < 6.5) {
        reasons.push(`điểm giảm (${prev} → ${last})`);
        severity += 3;
      }
    }
    if (myAtt.length >= 1) {
      const avg = myAtt.reduce((acc, x) => acc + Number(x.score), 0) / myAtt.length;
      if (avg < 5) {
        reasons.push(`điểm TB thấp (${Math.round(avg * 10) / 10})`);
        severity += 4;
      }
    }
    const unexcCnt = unexcMap[s.id] || 0;
    if (unexcCnt >= 2) {
      reasons.push(`vắng không phép ${unexcCnt} buổi`);
      severity += unexcCnt * 2;
    }
    if (reasons.length) {
      supportCandidates.push({ id: s.id, name: s.name, username: s.username, reasons, severity });
    }
  }
  supportCandidates.sort((a, b) => b.severity - a.severity || a.name.localeCompare(b.name, 'vi'));

  return {
    class_id: c.id,
    insufficient_data: false,
    distribution: dist,
    trend,
    weak_topics: weakContests,
    support_list: supportCandidates.slice(0, 10),
  };
}

/* =========================================================================
 * 5. GIÁO VIÊN CÙNG DẠY PHÂN QUYỀN (C.8)
 * ========================================================================= */
function assertOwnerOrAdmin(u, classId) {
  const c = one('SELECT * FROM classes WHERE id=?', String(classId || ''));
  if (!c) throw new E('Không tìm thấy lớp học.', 404);
  if (u.role !== 'admin' && c.teacher_id !== u.id) throw new E('Chỉ giáo viên chủ nhiệm lớp hoặc quản trị viên mới phân quyền giáo viên cùng dạy.', 403);
  return c;
}

export function classCoTeachersList(u, d = {}) {
  const c = assertOwnerOrAdmin(u, d.class_id);
  const rows = all(
    `SELECT ct.teacher_id, ct.perms_json, ct.created, u.name, u.username
     FROM class_co_teachers ct JOIN users u ON u.id=ct.teacher_id
     WHERE ct.class_id=? ORDER BY ct.created DESC`,
    c.id
  );
  return rows.map(r => ({
    teacher_id: r.teacher_id,
    name: r.name,
    username: r.username,
    perms: JSON.parse(r.perms_json || '{}'),
    created: r.created,
  }));
}

export function classCoTeacherSave(u, d = {}) {
  const c = assertOwnerOrAdmin(u, d.class_id);
  const uname = String(d.username || '').trim().toLowerCase();
  const target = d.teacher_id
    ? one("SELECT id, name, username, role FROM users WHERE id=? AND role IN ('teacher','admin')", String(d.teacher_id))
    : one("SELECT id, name, username, role FROM users WHERE lower(username)=? AND role IN ('teacher','admin')", uname);
  if (!target) throw new E('Không tìm thấy tài khoản giáo viên này.', 404);
  if (target.id === c.teacher_id) throw new E('Giáo viên này đã là giáo viên chính của lớp.', 400);
  const rawP = d.perms || {};
  const perms = {
    grade: !!rawP.grade,
    attendance: !!rawP.attendance,
    assign: !!rawP.assign,
    students: !!rawP.students,
    analytics: !!rawP.analytics,
  };
  run(
    `INSERT INTO class_co_teachers(class_id,teacher_id,perms_json,added_by,created) VALUES(?,?,?,?,?)
     ON CONFLICT(class_id,teacher_id) DO UPDATE SET perms_json=excluded.perms_json`,
    c.id, target.id, JSON.stringify(perms), u.id, now()
  );
  return { teacher_id: target.id, name: target.name, username: target.username, perms };
}

export function classCoTeacherRemove(u, d = {}) {
  const c = assertOwnerOrAdmin(u, d.class_id);
  run('DELETE FROM class_co_teachers WHERE class_id=? AND teacher_id=?', c.id, String(d.teacher_id || ''));
  return { ok: true };
}
