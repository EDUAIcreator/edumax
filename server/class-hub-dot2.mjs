// Nâng cấp "Lớp của tôi" — Đợt 2 (server/class-hub-dot2.mjs):
// - C.4 Bảng điểm kiểu Excel: cột tự tạo, hệ số, làm tròn, ô trống = chưa có điểm (không tính 0),
//   lưu nháp vs công bố, lịch sử sửa (ai, lúc nào, từ mấy -> mấy), xuất Excel.
// - C.5 Chuyên cần theo ngày & tiết: mặc định Có mặt, 4 trạng thái (Có mặt/Muộn/Vắng có phép/Vắng không phép),
//   lịch sử sửa, đơn xin nghỉ của HS & GV duyệt, tổng hợp tháng + xuất Excel.
// - C.6 Tài liệu & Thông báo: xếp theo chương/bài, hẹn giờ mở, kéo đổi thứ tự, hỏi đáp dưới tài liệu
//   (tắt/ẩn bình luận), thông báo ghim/hẹn giờ/đính kèm/xem ai đã đọc.
// - C.7 & D.3 Lịch lớp: tiết học, hạn bài giao, lịch thi.
import { all, one, run, uid, now, tx } from './db.mjs';
import { E } from './auth.mjs';
import { xlsxBuffer } from './xlsx.mjs';
import { getCoTeacherPerms } from './class-hub-dot3.mjs';

/* ---------- Khởi tạo bảng Đợt 2 (idempotent) ---------- */
run(`CREATE TABLE IF NOT EXISTS class_grade_cols(
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 1,
  round_digits INTEGER NOT NULL DEFAULT 1,
  pos INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS class_grade_cells(
  col_id TEXT NOT NULL REFERENCES class_grade_cols(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  score REAL,
  note TEXT NOT NULL DEFAULT '',
  updated INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY(col_id, user_id)
)`);

run(`CREATE TABLE IF NOT EXISTS class_grade_history(
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  col_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  old_score REAL,
  new_score REAL,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  created INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS class_attendance_marks(
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  att_date TEXT NOT NULL,
  period INTEGER NOT NULL DEFAULT 1,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'present',
  note TEXT NOT NULL DEFAULT '',
  updated INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY(class_id, att_date, period, user_id)
)`);

run(`CREATE TABLE IF NOT EXISTS class_attendance_history(
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  att_date TEXT NOT NULL,
  period INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  old_status TEXT NOT NULL,
  new_status TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  created INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS class_leave_requests(
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  att_date TEXT NOT NULL,
  period INTEGER NOT NULL DEFAULT 1,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by TEXT,
  reviewed_at INTEGER,
  created INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS class_resources(
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  chapter TEXT NOT NULL DEFAULT 'Chương 1',
  lesson TEXT NOT NULL DEFAULT 'Bài 1',
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'doc',
  url TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  pos INTEGER NOT NULL DEFAULT 0,
  publish_at INTEGER,
  comments_enabled INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  created INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS class_resource_comments(
  id TEXT PRIMARY KEY,
  resource_id TEXT NOT NULL REFERENCES class_resources(id) ON DELETE CASCADE,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  body TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS class_notices_v2(
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,
  publish_at INTEGER,
  attachment_url TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS class_notice_reads(
  notice_id TEXT NOT NULL REFERENCES class_notices_v2(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at INTEGER NOT NULL,
  PRIMARY KEY(notice_id, user_id)
)`);

run(`CREATE TABLE IF NOT EXISTS class_schedule_items(
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'lesson',
  start_at INTEGER NOT NULL,
  end_at INTEGER,
  room TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created INTEGER NOT NULL
)`);

/* ---------- Kiểm quyền trên máy chủ ---------- */
function assertTeacher(u, classId, perm = null) {
  const c = one('SELECT * FROM classes WHERE id=?', String(classId || ''));
  if (!c) throw new E('Không tìm thấy lớp học.', 404);
  if (u.role === 'admin' || c.teacher_id === u.id) return c;
  if (u.role === 'teacher') {
    const perms = getCoTeacherPerms(c.id, u.id);
    if (perms && (!perm || perms[perm])) return c;
  }
  throw new E('Bạn không có quyền quản lý lớp này.', 403);
}

function assertMemberOrTeacher(u, classId) {
  const c = one('SELECT * FROM classes WHERE id=?', String(classId || ''));
  if (!c) throw new E('Không tìm thấy lớp học.', 404);
  if (u.role === 'admin' || c.teacher_id === u.id) return { c, isTeacher: true };
  const m = one("SELECT 1 FROM members WHERE class_id=? AND user_id=? AND status='active'", c.id, u.id);
  if (!m) throw new E('Bạn không thuộc lớp học này.', 403);
  return { c, isTeacher: false };
}

function assertStudent(u, classId) {
  const c = one('SELECT * FROM classes WHERE id=?', String(classId || ''));
  if (!c) throw new E('Không tìm thấy lớp học.', 404);
  const m = one("SELECT 1 FROM members WHERE class_id=? AND user_id=? AND status='active'", c.id, u.id);
  if (!m) throw new E('Bạn không thuộc lớp học này.', 403);
  return c;
}

function activeStudents(classId) {
  return all(
    `SELECT u.id, u.name, u.username FROM members m JOIN users u ON u.id=m.user_id
     WHERE m.class_id=? AND m.status='active' AND u.role='student'`,
    classId
  ).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}

function roundScore(val, digits = 1) {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const d = Math.max(0, Math.min(2, Number(digits) || 1));
  const f = Math.pow(10, d);
  return Math.round(val * f) / f;
}

function computeAvg(cols, cellMap, userId) {
  let numSum = 0, denSum = 0;
  let roundD = 1;
  for (const col of cols) {
    roundD = col.round_digits ?? roundD;
    const cell = cellMap[`${col.id}:${userId}`];
    // Ô trống (null / undefined) là CHƯA CÓ ĐIỂM, tuyệt đối KHÔNG tính thành 0!
    if (cell && cell.score !== null && cell.score !== undefined && Number.isFinite(Number(cell.score))) {
      const w = Number(col.weight) > 0 ? Number(col.weight) : 1;
      numSum += Number(cell.score) * w;
      denSum += w;
    }
  }
  return denSum > 0 ? roundScore(numSum / denSum, roundD) : null;
}

/* =========================================================================
 * 1. BẢNG ĐIỂM KIỂU EXCEL (C.4)
 * ========================================================================= */
export function classGradebookGet(u, d = {}) {
  const c = assertTeacher(u, d.class_id, 'grade');
  const cols = all('SELECT * FROM class_grade_cols WHERE class_id=? ORDER BY pos ASC, created ASC', c.id);
  const students = activeStudents(c.id);
  const rawCells = cols.length
    ? all(`SELECT gc.* FROM class_grade_cells gc JOIN class_grade_cols col ON col.id=gc.col_id WHERE col.class_id=?`, c.id)
    : [];
  const cells = {};
  for (const r of rawCells) cells[`${r.col_id}:${r.user_id}`] = { score: r.score, note: r.note, updated: r.updated };

  const rows = students.map(s => ({
    id: s.id,
    name: s.name,
    username: s.username,
    avg: computeAvg(cols, cells, s.id),
  }));
  const history = all(
    `SELECT h.*, col.title AS col_title, u.name AS student_name
     FROM class_grade_history h
     LEFT JOIN class_grade_cols col ON col.id=h.col_id
     LEFT JOIN users u ON u.id=h.user_id
     WHERE h.class_id=? ORDER BY h.created DESC LIMIT 50`,
    c.id
  );
  return { class_id: c.id, class_name: c.name, cols, rows, cells, history };
}

export function classGradeColSave(u, d = {}) {
  const c = assertTeacher(u, d.class_id);
  const title = String(d.title || '').trim().slice(0, 80);
  if (!title) throw new E('Vui lòng nhập tên cột điểm.', 400);
  const weight = Math.max(0.5, Math.min(10, Number(d.weight) || 1));
  const roundDigits = Math.max(0, Math.min(2, Number(d.round_digits ?? 1)));
  const t = now();
  if (d.id) {
    const ex = one('SELECT * FROM class_grade_cols WHERE id=? AND class_id=?', String(d.id), c.id);
    if (!ex) throw new E('Không tìm thấy cột điểm.', 404);
    run('UPDATE class_grade_cols SET title=?, weight=?, round_digits=?, pos=? WHERE id=?',
      title, weight, roundDigits, d.pos !== undefined ? Number(d.pos) : ex.pos, ex.id);
    return { id: ex.id };
  }
  const id = uid();
  const maxPos = one('SELECT coalesce(max(pos), -1) m FROM class_grade_cols WHERE class_id=?', c.id).m;
  run(
    `INSERT INTO class_grade_cols(id,class_id,title,weight,round_digits,pos,published,created)
     VALUES(?,?,?,?,?,?,0,?)`,
    id, c.id, title, weight, roundDigits, maxPos + 1, t
  );
  return { id };
}

export function classGradeColDelete(u, d = {}) {
  const c = assertTeacher(u, d.class_id);
  const ex = one('SELECT id FROM class_grade_cols WHERE id=? AND class_id=?', String(d.id || ''), c.id);
  if (!ex) throw new E('Không tìm thấy cột điểm.', 404);
  run('DELETE FROM class_grade_cols WHERE id=?', ex.id);
  return { ok: true };
}

export function classGradeCellsSave(u, d = {}) {
  const c = assertTeacher(u, d.class_id, 'grade');
  const updates = Array.isArray(d.updates) ? d.updates : [];
  if (!updates.length) return { saved: 0 };
  const t = now();
  const colIds = new Set(all('SELECT id FROM class_grade_cols WHERE class_id=?', c.id).map(r => r.id));
  const stuIds = new Set(activeStudents(c.id).map(s => s.id));
  let saved = 0;

  tx(() => {
    for (const item of updates) {
      const colId = String(item.col_id || '');
      const userId = String(item.user_id || '');
      if (!colIds.has(colId) || !stuIds.has(userId)) continue;
      let score = null;
      if (item.score !== null && item.score !== undefined && String(item.score).trim() !== '') {
        const parsed = Number(String(item.score).replace(',', '.'));
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10) {
          throw new E('Điểm phải nằm trong khoảng 0 đến 10 (hoặc để trống nếu chưa có điểm).', 400);
        }
        score = Math.round(parsed * 100) / 100;
      }
      const prev = one('SELECT score, note FROM class_grade_cells WHERE col_id=? AND user_id=?', colId, userId);
      const oldScore = prev ? prev.score : null;
      const note = item.note !== undefined ? String(item.note || '').trim().slice(0, 200) : (prev?.note || '');
      run(
        `INSERT INTO class_grade_cells(col_id,user_id,score,note,updated,updated_by)
         VALUES(?,?,?,?,?,?)
         ON CONFLICT(col_id,user_id) DO UPDATE SET score=excluded.score, note=excluded.note, updated=excluded.updated, updated_by=excluded.updated_by`,
        colId, userId, score, note, t, u.id
      );
      if (oldScore !== score) {
        run(
          `INSERT INTO class_grade_history(id,class_id,col_id,user_id,old_score,new_score,actor_id,actor_name,created)
           VALUES(?,?,?,?,?,?,?,?,?)`,
          uid(), c.id, colId, userId, oldScore, score, u.id, u.name || u.username, t
        );
      }
      saved++;
    }
  });
  return { saved };
}

export function classGradePublish(u, d = {}) {
  const c = assertTeacher(u, d.class_id);
  const pub = d.published ? 1 : 0;
  if (d.col_id) {
    const ex = one('SELECT id FROM class_grade_cols WHERE id=? AND class_id=?', String(d.col_id), c.id);
    if (!ex) throw new E('Không tìm thấy cột điểm.', 404);
    run('UPDATE class_grade_cols SET published=? WHERE id=?', pub, ex.id);
  } else {
    run('UPDATE class_grade_cols SET published=? WHERE class_id=?', pub, c.id);
  }
  return { ok: true, published: !!pub };
}

export function classGradebookXlsx(u, classId) {
  const gb = classGradebookGet(u, { class_id: classId });
  const header = ['STT', 'Họ tên', 'Tên đăng nhập', ...gb.cols.map(col => `${col.title} (hs ${col.weight})`), 'Điểm TB'];
  const widths = [6, 28, 18, ...gb.cols.map(() => 18), 14];
  const rows = gb.rows.map((r, i) => [
    i + 1,
    r.name,
    r.username,
    ...gb.cols.map(col => {
      const cell = gb.cells[`${col.id}:${r.id}`];
      return cell && cell.score !== null && cell.score !== undefined ? Number(cell.score) : null;
    }),
    r.avg,
  ]);
  const centerCols = [0, ...gb.cols.map((_, i) => i + 3), gb.cols.length + 3];
  return xlsxBuffer({ name: `Bang diem ${gb.class_name}`.slice(0, 31), header, widths, rows, monoCols: [2], centerCols });
}

export function studentPublishedGrades(userId, classId) {
  const cols = all('SELECT * FROM class_grade_cols WHERE class_id=? AND published=1 ORDER BY pos ASC, created ASC', classId);
  if (!cols.length) return { cols: [], avg: null };
  const cells = {};
  for (const col of cols) {
    const r = one('SELECT score, note, updated FROM class_grade_cells WHERE col_id=? AND user_id=?', col.id, userId);
    if (r) cells[`${col.id}:${userId}`] = r;
  }
  return {
    cols: cols.map(col => {
      const r = cells[`${col.id}:${userId}`];
      return {
        id: col.id, title: col.title, weight: col.weight,
        score: r && r.score !== null && r.score !== undefined ? Number(r.score) : null,
        note: r?.note || '',
      };
    }),
    avg: computeAvg(cols, cells, userId),
  };
}

/* =========================================================================
 * 2. CHUYÊN CẦN THEO NGÀY / TIẾT & ĐƠN XIN NGHỈ (C.5 & D.6)
 * ========================================================================= */
const VALID_ATT = new Set(['present', 'late', 'excused', 'unexcused']);
function cleanDate(s) {
  const m = /^(\d{4}-\d{2}-\d{2})$/.exec(String(s || '').trim());
  if (m) return m[1];
  return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
}

export function classAttDayGet(u, d = {}) {
  const c = assertTeacher(u, d.class_id, 'attendance');
  const attDate = cleanDate(d.date);
  const period = Math.max(1, Math.min(12, Number(d.period) || 1));
  const students = activeStudents(c.id);
  const marks = all(
    'SELECT user_id, status, note, updated FROM class_attendance_marks WHERE class_id=? AND att_date=? AND period=?',
    c.id, attDate, period
  );
  const markMap = Object.fromEntries(marks.map(m => [m.user_id, m]));
  const rows = students.map(s => ({
    id: s.id,
    name: s.name,
    username: s.username,
    status: markMap[s.id]?.status || 'present',
    note: markMap[s.id]?.note || '',
  }));
  const summary = { present: 0, late: 0, excused: 0, unexcused: 0 };
  for (const r of rows) summary[r.status] = (summary[r.status] || 0) + 1;

  const leaves = all(
    `SELECT lr.*, u.name AS student_name, u.username
     FROM class_leave_requests lr JOIN users u ON u.id=lr.user_id
     WHERE lr.class_id=? ORDER BY CASE lr.status WHEN 'pending' THEN 0 ELSE 1 END, lr.created DESC LIMIT 40`,
    c.id
  );
  const history = all(
    `SELECT h.*, u.name AS student_name FROM class_attendance_history h
     LEFT JOIN users u ON u.id=h.user_id
     WHERE h.class_id=? ORDER BY h.created DESC LIMIT 40`,
    c.id
  );
  return { class_id: c.id, date: attDate, period, summary, rows, leaves, history };
}

export function classAttMark(u, d = {}) {
  const c = assertTeacher(u, d.class_id, 'attendance');
  const attDate = cleanDate(d.date);
  const period = Math.max(1, Math.min(12, Number(d.period) || 1));
  const marks = Array.isArray(d.marks) ? d.marks : [];
  const stuIds = new Set(activeStudents(c.id).map(s => s.id));
  const t = now();
  let saved = 0;

  tx(() => {
    for (const item of marks) {
      const userId = String(item.user_id || '');
      const status = VALID_ATT.has(item.status) ? item.status : 'present';
      if (!stuIds.has(userId)) continue;
      const prev = one(
        'SELECT status, note FROM class_attendance_marks WHERE class_id=? AND att_date=? AND period=? AND user_id=?',
        c.id, attDate, period, userId
      );
      const oldStatus = prev?.status || 'present';
      const note = item.note !== undefined ? String(item.note || '').trim().slice(0, 200) : (prev?.note || '');
      run(
        `INSERT INTO class_attendance_marks(class_id,att_date,period,user_id,status,note,updated,updated_by)
         VALUES(?,?,?,?,?,?,?,?)
         ON CONFLICT(class_id,att_date,period,user_id) DO UPDATE SET status=excluded.status, note=excluded.note, updated=excluded.updated, updated_by=excluded.updated_by`,
        c.id, attDate, period, userId, status, note, t, u.id
      );
      if (oldStatus !== status) {
        run(
          `INSERT INTO class_attendance_history(id,class_id,att_date,period,user_id,old_status,new_status,actor_id,actor_name,created)
           VALUES(?,?,?,?,?,?,?,?,?,?)`,
          uid(), c.id, attDate, period, userId, oldStatus, status, u.id, u.name || u.username, t
        );
      }
      saved++;
    }
  });
  return { saved, date: attDate, period };
}

export function classAttMonthly(u, d = {}) {
  const c = assertTeacher(u, d.class_id);
  const month = /^\d{4}-\d{2}$/.test(String(d.month || ''))
    ? String(d.month)
    : new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 7);
  const students = activeStudents(c.id);
  const sessions = all(
    `SELECT DISTINCT att_date, period FROM class_attendance_marks WHERE class_id=? AND att_date LIKE ? ORDER BY att_date, period`,
    c.id, `${month}-%`
  );
  const marks = all(
    `SELECT user_id, status FROM class_attendance_marks WHERE class_id=? AND att_date LIKE ?`,
    c.id, `${month}-%`
  );
  const stats = {};
  for (const s of students) stats[s.id] = { present: 0, late: 0, excused: 0, unexcused: 0 };
  const markedPerStu = {};
  for (const m of marks) {
    if (!stats[m.user_id]) continue;
    stats[m.user_id][m.status] = (stats[m.user_id][m.status] || 0) + 1;
    markedPerStu[m.user_id] = (markedPerStu[m.user_id] || 0) + 1;
  }
  const totalSessions = sessions.length;
  const rows = students.map(s => {
    const st = stats[s.id];
    const unmarked = Math.max(0, totalSessions - (markedPerStu[s.id] || 0));
    return {
      id: s.id, name: s.name, username: s.username,
      sessions: totalSessions,
      present: st.present + unmarked,
      late: st.late,
      excused: st.excused,
      unexcused: st.unexcused,
    };
  });
  return { class_id: c.id, class_name: c.name, month, total_sessions: totalSessions, rows };
}

export function classAttMonthlyXlsx(u, classId, month) {
  const m = classAttMonthly(u, { class_id: classId, month });
  const header = ['STT', 'Họ tên', 'Tên đăng nhập', 'Tổng buổi', 'Có mặt', 'Muộn', 'Vắng có phép', 'Vắng không phép'];
  const widths = [6, 28, 18, 12, 12, 12, 15, 16];
  const rows = m.rows.map((r, i) => [i + 1, r.name, r.username, r.sessions, r.present, r.late, r.excused, r.unexcused]);
  return xlsxBuffer({ name: `Chuyen can ${m.month}`.slice(0, 31), header, widths, rows, monoCols: [2], centerCols: [0, 3, 4, 5, 6, 7] });
}

export function classLeaveSubmit(u, d = {}) {
  const c = assertStudent(u, d.class_id);
  const attDate = cleanDate(d.att_date || d.date);
  const period = Math.max(1, Math.min(12, Number(d.period) || 1));
  const reason = String(d.reason || '').trim().slice(0, 400);
  if (!reason) throw new E('Vui lòng nhập lý do xin nghỉ học.', 400);
  const id = uid();
  run(
    `INSERT INTO class_leave_requests(id,class_id,user_id,att_date,period,reason,status,created)
     VALUES(?,?,?,?,?,?,'pending',?)`,
    id, c.id, u.id, attDate, period, reason, now()
  );
  return { id, status: 'pending' };
}

export function classLeaveReview(u, d = {}) {
  const c = assertTeacher(u, d.class_id);
  const lr = one('SELECT * FROM class_leave_requests WHERE id=? AND class_id=?', String(d.id || ''), c.id);
  if (!lr) throw new E('Không tìm thấy đơn xin nghỉ.', 404);
  const st = d.status === 'approved' ? 'approved' : 'rejected';
  const t = now();
  tx(() => {
    run('UPDATE class_leave_requests SET status=?, reviewed_by=?, reviewed_at=? WHERE id=?', st, u.id, t, lr.id);
    if (st === 'approved') {
      run(
        `INSERT INTO class_attendance_marks(class_id,att_date,period,user_id,status,note,updated,updated_by)
         VALUES(?,?,?,?,'excused',?,?,?)
         ON CONFLICT(class_id,att_date,period,user_id) DO UPDATE SET status='excused', note=excluded.note, updated=excluded.updated, updated_by=excluded.updated_by`,
        c.id, lr.att_date, lr.period, lr.user_id, `Đơn xin nghỉ: ${lr.reason.slice(0, 80)}`, t, u.id
      );
      run(
        `INSERT INTO class_attendance_history(id,class_id,att_date,period,user_id,old_status,new_status,actor_id,actor_name,created)
         VALUES(?,?,?,?,?,?,?,?,?,?)`,
        uid(), c.id, lr.att_date, lr.period, lr.user_id, 'present', 'excused', u.id, u.name || u.username, t
      );
    }
  });
  return { ok: true, status: st };
}

export function studentMyAttAndLeaves(u, d = {}) {
  const c = assertStudent(u, d.class_id);
  const marks = all(
    `SELECT att_date, period, status, note, updated FROM class_attendance_marks
     WHERE class_id=? AND user_id=? ORDER BY att_date DESC, period DESC LIMIT 60`,
    c.id, u.id
  );
  const leaves = all(
    `SELECT id, att_date, period, reason, status, created, reviewed_at FROM class_leave_requests
     WHERE class_id=? AND user_id=? ORDER BY created DESC LIMIT 30`,
    c.id, u.id
  );
  return { marks, leaves };
}

/* =========================================================================
 * 3. TÀI LIỆU THEO CHƯƠNG/BÀI & THÔNG BÁO LỚP (C.6)
 * ========================================================================= */
function safeUrl(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  if (/^(https?:\/\/|\/file\/)/i.test(s)) return s.slice(0, 500);
  return '';
}

export function classResourcesList(u, d = {}) {
  const { c, isTeacher } = assertMemberOrTeacher(u, d.class_id);
  const t = now();
  const rows = all(
    `SELECT * FROM class_resources WHERE class_id=? ${isTeacher ? '' : 'AND (publish_at IS NULL OR publish_at <= ?)'}
     ORDER BY pos ASC, created DESC`,
    ...(isTeacher ? [c.id] : [c.id, t])
  );
  const comments = all(
    `SELECT * FROM class_resource_comments WHERE class_id=? ${isTeacher ? '' : 'AND hidden=0'} ORDER BY created ASC`,
    c.id
  );
  const byRes = {};
  for (const cm of comments) (byRes[cm.resource_id] ||= []).push(cm);
  return rows.map(r => ({ ...r, comments: byRes[r.id] || [] }));
}

export function classResourceSave(u, d = {}) {
  const c = assertTeacher(u, d.class_id);
  const title = String(d.title || '').trim().slice(0, 160);
  if (!title) throw new E('Vui lòng nhập tiêu đề tài liệu.', 400);
  const chapter = String(d.chapter || 'Chương 1').trim().slice(0, 80);
  const lesson = String(d.lesson || 'Bài 1').trim().slice(0, 80);
  const kind = ['doc', 'video', 'link', 'slide'].includes(d.kind) ? d.kind : 'doc';
  const url = safeUrl(d.url);
  const body = String(d.body || '').trim().slice(0, 4000);
  const publishAt = d.publish_at ? Number(d.publish_at) : null;
  const commentsEnabled = d.comments_enabled === false || d.comments_enabled === 0 ? 0 : 1;
  const t = now();
  if (d.id) {
    const ex = one('SELECT id FROM class_resources WHERE id=? AND class_id=?', String(d.id), c.id);
    if (!ex) throw new E('Không tìm thấy tài liệu.', 404);
    run(
      `UPDATE class_resources SET chapter=?, lesson=?, title=?, kind=?, url=?, body=?, publish_at=?, comments_enabled=? WHERE id=?`,
      chapter, lesson, title, kind, url, body, publishAt, commentsEnabled, ex.id
    );
    return { id: ex.id };
  }
  const id = uid();
  const maxPos = one('SELECT coalesce(max(pos), -1) m FROM class_resources WHERE class_id=?', c.id).m;
  run(
    `INSERT INTO class_resources(id,class_id,chapter,lesson,title,kind,url,body,pos,publish_at,comments_enabled,created_by,created)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, c.id, chapter, lesson, title, kind, url, body, maxPos + 1, publishAt, commentsEnabled, u.id, t
  );
  return { id };
}

export function classResourceReorder(u, d = {}) {
  const c = assertTeacher(u, d.class_id);
  const ids = Array.isArray(d.ids) ? d.ids.map(String) : [];
  tx(() => {
    ids.forEach((id, i) => run('UPDATE class_resources SET pos=? WHERE id=? AND class_id=?', i, id, c.id));
  });
  return { ok: true };
}

export function classResourceDelete(u, d = {}) {
  const c = assertTeacher(u, d.class_id);
  run('DELETE FROM class_resources WHERE id=? AND class_id=?', String(d.id || ''), c.id);
  return { ok: true };
}

export function classResourceCommentAdd(u, d = {}) {
  const { c, isTeacher } = assertMemberOrTeacher(u, d.class_id);
  const res = one('SELECT * FROM class_resources WHERE id=? AND class_id=?', String(d.resource_id || ''), c.id);
  if (!res) throw new E('Không tìm thấy tài liệu.', 404);
  if (!res.comments_enabled && !isTeacher) throw new E('Giáo viên đã tắt bình luận cho tài liệu này.', 403);
  const body = String(d.body || '').trim().slice(0, 600);
  if (!body) throw new E('Vui lòng nhập nội dung câu hỏi.', 400);
  const id = uid();
  run(
    `INSERT INTO class_resource_comments(id,resource_id,class_id,user_id,user_name,body,hidden,created)
     VALUES(?,?,?,?,?,?,0,?)`,
    id, res.id, c.id, u.id, u.name || u.username, body, now()
  );
  return { id };
}

export function classResourceCommentHide(u, d = {}) {
  const c = assertTeacher(u, d.class_id);
  run('UPDATE class_resource_comments SET hidden=? WHERE id=? AND class_id=?', d.hidden ? 1 : 0, String(d.id || ''), c.id);
  return { ok: true };
}

export function classNoticesList(u, d = {}) {
  const { c, isTeacher } = assertMemberOrTeacher(u, d.class_id);
  const t = now();
  const rows = all(
    `SELECT * FROM class_notices_v2 WHERE class_id=? ${isTeacher ? '' : 'AND (publish_at IS NULL OR publish_at <= ?)'}
     ORDER BY pinned DESC, created DESC LIMIT 50`,
    ...(isTeacher ? [c.id] : [c.id, t])
  );
  const totalStu = activeStudents(c.id).length;
  return rows.map(r => {
    const reads = all(
      `SELECT nr.user_id, nr.read_at, u.name FROM class_notice_reads nr JOIN users u ON u.id=nr.user_id WHERE nr.notice_id=? ORDER BY nr.read_at DESC`,
      r.id
    );
    return {
      ...r,
      total_students: totalStu,
      read_count: reads.length,
      i_read: reads.some(x => x.user_id === u.id),
      readers: isTeacher ? reads : undefined,
    };
  });
}

export function classNoticeSave(u, d = {}) {
  const c = assertTeacher(u, d.class_id);
  const title = String(d.title || '').trim().slice(0, 160);
  if (!title) throw new E('Vui lòng nhập tiêu đề thông báo.', 400);
  const body = String(d.body || '').trim().slice(0, 4000);
  const pinned = d.pinned ? 1 : 0;
  const publishAt = d.publish_at ? Number(d.publish_at) : null;
  const attachmentUrl = safeUrl(d.attachment_url);
  const t = now();
  if (d.id) {
    const ex = one('SELECT id FROM class_notices_v2 WHERE id=? AND class_id=?', String(d.id), c.id);
    if (!ex) throw new E('Không tìm thấy thông báo.', 404);
    run('UPDATE class_notices_v2 SET title=?, body=?, pinned=?, publish_at=?, attachment_url=? WHERE id=?',
      title, body, pinned, publishAt, attachmentUrl, ex.id);
    return { id: ex.id };
  }
  const id = uid();
  run(
    `INSERT INTO class_notices_v2(id,class_id,title,body,pinned,publish_at,attachment_url,created_by,created)
     VALUES(?,?,?,?,?,?,?,?,?)`,
    id, c.id, title, body, pinned, publishAt, attachmentUrl, u.id, t
  );
  return { id };
}

export function classNoticeDelete(u, d = {}) {
  const c = assertTeacher(u, d.class_id);
  run('DELETE FROM class_notices_v2 WHERE id=? AND class_id=?', String(d.id || ''), c.id);
  return { ok: true };
}

export function classNoticeMarkRead(u, d = {}) {
  const c = assertStudent(u, d.class_id);
  const ex = one('SELECT id FROM class_notices_v2 WHERE id=? AND class_id=?', String(d.notice_id || ''), c.id);
  if (!ex) throw new E('Không tìm thấy thông báo.', 404);
  run('INSERT OR IGNORE INTO class_notice_reads(notice_id,user_id,read_at) VALUES(?,?,?)', ex.id, u.id, now());
  return { ok: true };
}

/* =========================================================================
 * 4. LỊCH LỚP (C.7 & D.3: tiết học + hạn bài giao + lịch thi)
 * ========================================================================= */
export function classScheduleList(u, d = {}) {
  const { c } = assertMemberOrTeacher(u, d.class_id);
  const custom = all('SELECT * FROM class_schedule_items WHERE class_id=? ORDER BY start_at ASC', c.id)
    .map(x => ({ id: x.id, source: 'custom', kind: x.kind, title: x.title, start_at: x.start_at, end_at: x.end_at, room: x.room, note: x.note }));

  const contests = all(
    `SELECT DISTINCT ct.id, ct.title, ct.open_at, ct.close_at
     FROM contests ct LEFT JOIN contest_classes cc ON cc.contest_id=ct.id
     WHERE (ct.class_id=? OR cc.class_id=?) AND ct.closed IS NULL AND ct.close_at IS NOT NULL`,
    c.id, c.id
  ).map(ct => ({
    id: 'ct_' + ct.id, source: 'contest', kind: 'deadline',
    title: `Hạn nộp: ${ct.title}`, start_at: ct.close_at, end_at: ct.close_at, room: '', note: '',
  }));

  const items = [...custom, ...contests].sort((a, b) => (a.start_at || 0) - (b.start_at || 0));
  return { class_id: c.id, items };
}

export function classScheduleSave(u, d = {}) {
  const c = assertTeacher(u, d.class_id);
  const title = String(d.title || '').trim().slice(0, 140);
  if (!title) throw new E('Vui lòng nhập tên tiết học / sự kiện.', 400);
  const kind = ['lesson', 'exam', 'event'].includes(d.kind) ? d.kind : 'lesson';
  const startAt = Number(d.start_at);
  if (!Number.isFinite(startAt) || startAt <= 0) throw new E('Thời gian không hợp lệ.', 400);
  const endAt = d.end_at ? Number(d.end_at) : null;
  const room = String(d.room || '').trim().slice(0, 60);
  const note = String(d.note || '').trim().slice(0, 300);
  if (d.id) {
    run('UPDATE class_schedule_items SET title=?, kind=?, start_at=?, end_at=?, room=?, note=? WHERE id=? AND class_id=?',
      title, kind, startAt, endAt, room, note, String(d.id), c.id);
    return { id: String(d.id) };
  }
  const id = uid();
  run(
    `INSERT INTO class_schedule_items(id,class_id,title,kind,start_at,end_at,room,note,created_by,created)
     VALUES(?,?,?,?,?,?,?,?,?,?)`,
    id, c.id, title, kind, startAt, endAt, room, note, u.id, now()
  );
  return { id };
}

export function classScheduleDelete(u, d = {}) {
  const c = assertTeacher(u, d.class_id);
  run('DELETE FROM class_schedule_items WHERE id=? AND class_id=?', String(d.id || ''), c.id);
  return { ok: true };
}
