/* ================= Danh mục "Thi" — Đợt thi, Lịch thi, Số báo danh =================
 * Module độc lập cho quy trình tổ chức thi tập trung (Đợt 1: Đợt thi, Lịch thi,
 * Số báo danh; nền tảng bảng sẵn sàng cho Đợt 2 Phòng thi/Sơ đồ/In và Đợt 3
 * Màn hình học sinh/Điểm danh/Lịch giám thị).
 * - Không chạm bảng lịch thi cũ (sched_sessions): dữ liệu cũ được giữ nguyên.
 * - Phân quyền chặt ở máy chủ: quản trị làm toàn bộ; giáo viên chỉ tạo/sửa đợt
 *   cho lớp mình dạy; học sinh chỉ xem thông tin của CHÍNH MÌNH khi đợt Đã công bố. */
import { all, one, run, tx, uid, now } from './db.mjs';
import { E, log } from './auth.mjs';
import { parsePaste, parseCsv } from './schedule.mjs';
import { parseXlsx } from './knowledge.mjs';
import { xlsxBuffer } from './xlsx.mjs';

/* ---------- Bảng dữ liệu (idempotent) ---------- */
run(`CREATE TABLE IF NOT EXISTS exam_terms(
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  school_year TEXT NOT NULL DEFAULT '',
  grades TEXT NOT NULL DEFAULT '[]',
  class_ids TEXT NOT NULL DEFAULT '[]',
  start_date TEXT DEFAULT '',
  end_date TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN('draft','published','ended')),
  sbd_prefix TEXT DEFAULT '',
  sbd_start INTEGER DEFAULT 1,
  sbd_digits INTEGER DEFAULT 6,
  sbd_locked INTEGER DEFAULT 0,
  seating_mode TEXT NOT NULL DEFAULT 'shared',
  owner TEXT NOT NULL REFERENCES users(id),
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  published_at INTEGER
)`);
run(`CREATE TABLE IF NOT EXISTS exam_term_students(
  term_id TEXT NOT NULL REFERENCES exam_terms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  class_id TEXT,
  sbd TEXT,
  sbd_num INTEGER,
  support_room INTEGER DEFAULT 0,
  support_note TEXT DEFAULT '',
  removed INTEGER DEFAULT 0,
  added_manual INTEGER DEFAULT 0,
  updated INTEGER NOT NULL,
  PRIMARY KEY(term_id, user_id)
)`);
run(`CREATE UNIQUE INDEX IF NOT EXISTS u_term_sbd ON exam_term_students(term_id, sbd) WHERE sbd IS NOT NULL AND removed=0`);
run(`CREATE TABLE IF NOT EXISTS exam_term_sessions(
  id TEXT PRIMARY KEY,
  term_id TEXT NOT NULL REFERENCES exam_terms(id) ON DELETE CASCADE,
  subject_id TEXT,
  subject_name TEXT NOT NULL,
  grade INTEGER,
  exam_date TEXT NOT NULL,
  arrive_time TEXT NOT NULL,
  start_time TEXT NOT NULL,
  duration_min INTEGER NOT NULL DEFAULT 60,
  mode TEXT NOT NULL DEFAULT 'paper' CHECK(mode IN('paper','lab','online')),
  contest_id TEXT,
  notes TEXT DEFAULT '',
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
)`);
run(`CREATE INDEX IF NOT EXISTS i_ets_term ON exam_term_sessions(term_id, exam_date, start_time)`);
run(`CREATE TABLE IF NOT EXISTS exam_rooms_catalog(
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  location TEXT DEFAULT '',
  capacity INTEGER NOT NULL DEFAULT 24,
  rows_n INTEGER NOT NULL DEFAULT 4,
  cols_n INTEGER NOT NULL DEFAULT 3,
  seats_per_desk INTEGER NOT NULL DEFAULT 2,
  computers INTEGER DEFAULT 0,
  broken_seats TEXT DEFAULT '[]',
  owner TEXT NOT NULL REFERENCES users(id),
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
)`);
run(`CREATE TABLE IF NOT EXISTS exam_term_rooms(
  id TEXT PRIMARY KEY,
  term_id TEXT NOT NULL REFERENCES exam_terms(id) ON DELETE CASCADE,
  room_id TEXT REFERENCES exam_rooms_catalog(id),
  name TEXT NOT NULL,
  location TEXT DEFAULT '',
  capacity INTEGER NOT NULL DEFAULT 24,
  rows_n INTEGER NOT NULL DEFAULT 4,
  cols_n INTEGER NOT NULL DEFAULT 3,
  seats_per_desk INTEGER NOT NULL DEFAULT 2,
  broken_seats TEXT DEFAULT '[]',
  proctor1_id TEXT REFERENCES users(id),
  proctor2_id TEXT REFERENCES users(id),
  is_support INTEGER DEFAULT 0,
  pos INTEGER DEFAULT 0,
  updated INTEGER NOT NULL
)`);
run(`CREATE TABLE IF NOT EXISTS exam_term_room_students(
  term_id TEXT NOT NULL REFERENCES exam_terms(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL DEFAULT '',
  room_id TEXT NOT NULL REFERENCES exam_term_rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seat_no INTEGER,
  variant_code TEXT DEFAULT '',
  locked INTEGER DEFAULT 0,
  attendance TEXT DEFAULT '',
  att_note TEXT DEFAULT '',
  att_at INTEGER,
  att_by TEXT,
  PRIMARY KEY(term_id, session_id, user_id)
)`);
run(`CREATE TABLE IF NOT EXISTS exam_term_audit(
  id TEXT PRIMARY KEY,
  term_id TEXT NOT NULL REFERENCES exam_terms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT DEFAULT '',
  at INTEGER NOT NULL
)`);

const J = (s, def = []) => { try { const v = JSON.parse(s); return v ?? def; } catch { return def; } };
const adm = u => u.role === 'admin';
const isTeacher = u => u.role === 'teacher' || u.role === 'admin';
const DENY = () => { throw new E('Không tìm thấy nội dung hoặc bạn không có quyền thực hiện.', 404, 'common_not_found'); };
const auditTerm = (termId, u, action, detail = '') => {
  run('INSERT INTO exam_term_audit(id,term_id,user_id,action,detail,at) VALUES(?,?,?,?,?,?)', uid(), termId, u.id, action, String(detail || '').slice(0, 500), now());
  log(u, `thi: ${action}`, `${termId}${detail ? ' · ' + detail : ''}`);
};

/* ---------- Xếp tên tiếng Việt: tên, tên đệm, họ; Đ sau D, đúng thứ tự dấu ---------- */
const VI_COLLATOR = new Intl.Collator('vi-VN', { sensitivity: 'variant', numeric: true });
export function splitViName(fullName) {
  const words = String(fullName || '').normalize('NFC').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return { given: '', middle: '', family: '' };
  if (words.length === 1) return { given: words[0], middle: '', family: '' };
  return { given: words[words.length - 1], middle: words.slice(1, -1).join(' '), family: words[0] };
}
export function compareViName(a, b) {
  const pa = splitViName(a), pb = splitViName(b);
  return VI_COLLATOR.compare(pa.given, pb.given)
    || VI_COLLATOR.compare(pa.middle, pb.middle)
    || VI_COLLATOR.compare(pa.family, pb.family)
    || VI_COLLATOR.compare(String(a || ''), String(b || ''));
}

/* ---------- Kiểm tra tài khoản thử (loại khi gom học sinh vào đợt thi) ---------- */
const TEST_USER_RE = /^(test|demo|thu|trial|sample|hs_?test|hocsinh_?thu)[._\-\d]*$/i;
export const isTestAccount = u => TEST_USER_RE.test(String(u.username || '').trim()) || /\b(test|demo|tài khoản thử)\b/i.test(String(u.name || ''));

const IS_DATE = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const IS_TIME = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
const toMin = hm => { const [h, m] = String(hm || '00:00').split(':').map(Number); return (h || 0) * 60 + (m || 0); };

function allowedClassIdsFor(u) {
  if (adm(u)) return all('SELECT id FROM classes WHERE archived=0').map(r => r.id);
  return all('SELECT id FROM classes WHERE teacher_id=? AND archived=0', u.id).map(r => r.id);
}

export function termOf(u, termId) {
  if (!isTeacher(u)) DENY();
  const r = one('SELECT * FROM exam_terms WHERE id=?', String(termId || ''));
  if (!r) DENY();
  if (!adm(u) && r.owner !== u.id) DENY();
  return r;
}

/* ---------- Tiến độ 5 bước của một đợt thi ---------- */
export function termSteps(termId) {
  const students = all('SELECT user_id, sbd FROM exam_term_students WHERE term_id=? AND removed=0', termId);
  const sessions = all('SELECT id FROM exam_term_sessions WHERE term_id=?', termId);
  const rooms = all('SELECT id, capacity FROM exam_term_rooms WHERE term_id=?', termId);
  const seated = all("SELECT DISTINCT user_id FROM exam_term_room_students WHERE term_id=? AND session_id='' AND seat_no IS NOT NULL", termId);
  const inRoom = all("SELECT DISTINCT user_id FROM exam_term_room_students WHERE term_id=? AND session_id=''", termId);
  const missingSbd = students.filter(s => !s.sbd).length;
  const totalCap = rooms.reduce((a, r) => a + (Number(r.capacity) || 0), 0);
  const missingRoom = Math.max(0, students.length - inRoom.length);
  const missingSeat = Math.max(0, students.length - seated.length);
  return [
    { key: 'students', ok: students.length > 0, count: students.length, missing: students.length ? 0 : 1 },
    { key: 'schedule', ok: sessions.length > 0, count: sessions.length, missing: sessions.length ? 0 : 1 },
    { key: 'sbd', ok: students.length > 0 && missingSbd === 0, count: students.length - missingSbd, missing: missingSbd },
    { key: 'rooms', ok: students.length > 0 && rooms.length > 0 && missingRoom === 0 && totalCap >= students.length, count: rooms.length, missing: missingRoom, shortSeats: Math.max(0, students.length - totalCap) },
    { key: 'seating', ok: students.length > 0 && missingSeat === 0, count: seated.length, missing: missingSeat },
  ];
}

function hydrateTerm(r) {
  const steps = termSteps(r.id);
  const cids = J(r.class_ids, []);
  const classes = cids.length ? all(`SELECT id,name,grade FROM classes WHERE id IN (${cids.map(() => '?').join(',')})`, ...cids) : [];
  return {
    id: r.id,
    title: r.title,
    school_year: r.school_year,
    grades: J(r.grades, []),
    class_ids: cids,
    classes,
    start_date: r.start_date || '',
    end_date: r.end_date || '',
    status: r.status,
    sbd_prefix: r.sbd_prefix || '',
    sbd_start: r.sbd_start || 1,
    sbd_digits: r.sbd_digits || 6,
    sbd_locked: !!r.sbd_locked,
    seating_mode: r.seating_mode || 'shared',
    owner: r.owner,
    created: r.created,
    updated: r.updated,
    published_at: r.published_at || null,
    steps,
  };
}

/* ---------- 1. ĐỢT THI ---------- */
export function listTerms(u) {
  if (!isTeacher(u)) DENY();
  const rows = adm(u)
    ? all('SELECT * FROM exam_terms ORDER BY created DESC')
    : all('SELECT * FROM exam_terms WHERE owner=? ORDER BY created DESC', u.id);
  return rows.map(hydrateTerm);
}

/** Gom học sinh từ các lớp tham gia vào đợt thi:
 *  - Mỗi học sinh chỉ tính 1 lần kể cả học nhiều lớp môn.
 *  - Loại tài khoản khóa/đã xóa/chờ duyệt và tài khoản thử.
 *  - Giữ nguyên học sinh đã thêm thủ công (added_manual=1) và học sinh đã bỏ (removed=1). */
export function syncTermStudents(termId, classIds, grades = []) {
  const t = now();
  const cids = [...new Set((classIds || []).map(String).filter(Boolean))];
  if (!cids.length) return { added: 0, total: one('SELECT count(*) n FROM exam_term_students WHERE term_id=? AND removed=0', termId).n };
  const rows = all(`SELECT m.user_id, m.class_id, u.username, u.name, u.status, u.role, c.grade
    FROM members m
    JOIN users u ON u.id=m.user_id
    JOIN classes c ON c.id=m.class_id
    WHERE m.class_id IN (${cids.map(() => '?').join(',')}) AND m.status='active' AND u.role='student' AND u.status='active'
    ORDER BY c.name, u.name`, ...cids);
  const gradeSet = new Set((grades || []).map(Number).filter(n => n >= 6 && n <= 12));
  const seen = new Set();
  let added = 0;
  tx(() => {
    for (const r of rows) {
      if (seen.has(r.user_id)) continue;
      if (isTestAccount(r)) continue;
      if (gradeSet.size && r.grade != null && !gradeSet.has(Number(r.grade))) continue;
      seen.add(r.user_id);
      const ex = one('SELECT user_id, removed FROM exam_term_students WHERE term_id=? AND user_id=?', termId, r.user_id);
      if (!ex) {
        run('INSERT INTO exam_term_students(term_id,user_id,class_id,updated) VALUES(?,?,?,?)', termId, r.user_id, r.class_id, t);
        added++;
      } else if (!ex.removed) {
        run('UPDATE exam_term_students SET class_id=coalesce(class_id,?),updated=? WHERE term_id=? AND user_id=?', r.class_id, t, termId, r.user_id);
      }
    }
  });
  const total = one('SELECT count(*) n FROM exam_term_students WHERE term_id=? AND removed=0', termId).n;
  return { added, total };
}

export function saveTerm(u, d) {
  if (!isTeacher(u)) DENY();
  const title = String(d.title || '').trim();
  if (!title || title.length > 160) throw new E('Nhập tên đợt thi (tối đa 160 ký tự).');
  const schoolYear = String(d.school_year || '').trim().slice(0, 20);
  const grades = [...new Set((Array.isArray(d.grades) ? d.grades : []).map(Number).filter(g => g >= 6 && g <= 12))].sort((a, b) => a - b);
  const allowed = new Set(allowedClassIdsFor(u));
  const classIds = [...new Set((Array.isArray(d.class_ids) ? d.class_ids : []).map(String).filter(id => allowed.has(id)))];
  const startDate = IS_DATE(d.start_date) ? d.start_date : '';
  const endDate = IS_DATE(d.end_date) ? d.end_date : '';
  if (startDate && endDate && endDate < startDate) throw new E('Ngày kết thúc không được trước ngày bắt đầu.');
  const t = now();
  let id = d.id ? String(d.id) : null;
  if (id) {
    const cur = termOf(u, id);
    const status = ['draft', 'published', 'ended'].includes(d.status) ? d.status : cur.status;
    const locked = status === 'published' ? 1 : cur.sbd_locked;
    const pubAt = status === 'published' && !cur.published_at ? t : cur.published_at;
    run('UPDATE exam_terms SET title=?,school_year=?,grades=?,class_ids=?,start_date=?,end_date=?,status=?,sbd_locked=?,published_at=?,updated=? WHERE id=?',
      title, schoolYear, JSON.stringify(grades), JSON.stringify(classIds), startDate, endDate, status, locked, pubAt, t, id);
    if (d.sync_students !== false) syncTermStudents(id, classIds, grades);
    auditTerm(id, u, 'sửa đợt thi', `${title} (${status})`);
  } else {
    id = uid();
    run('INSERT INTO exam_terms(id,title,school_year,grades,class_ids,start_date,end_date,status,owner,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      id, title, schoolYear, JSON.stringify(grades), JSON.stringify(classIds), startDate, endDate, 'draft', u.id, t, t);
    syncTermStudents(id, classIds, grades);
    auditTerm(id, u, 'tạo đợt thi', title);
  }
  return hydrateTerm(one('SELECT * FROM exam_terms WHERE id=?', id));
}

export function cloneTerm(u, d) {
  const src = termOf(u, d.id);
  const t = now();
  const id = uid();
  const title = String(d.title || (src.title + ' (Bản sao)')).trim().slice(0, 160);
  tx(() => {
    run(`INSERT INTO exam_terms(id,title,school_year,grades,class_ids,start_date,end_date,status,sbd_prefix,sbd_start,sbd_digits,sbd_locked,seating_mode,owner,created,updated)
      VALUES(?,?,?,?,?,?,?,'draft',?,?,?,0,?,?,?,?)`,
      id, title, src.school_year, src.grades, src.class_ids, src.start_date, src.end_date,
      src.sbd_prefix, src.sbd_start, src.sbd_digits, src.seating_mode, u.id, t, t);
    // Sao chép danh sách buổi thi (chưa gắn contest_id để tránh đè kỳ thi cũ)
    for (const s of all('SELECT * FROM exam_term_sessions WHERE term_id=?', src.id)) {
      run(`INSERT INTO exam_term_sessions(id,term_id,subject_id,subject_name,grade,exam_date,arrive_time,start_time,duration_min,mode,contest_id,notes,created,updated)
        VALUES(?,?,?,?,?,?,?,?,?,?,NULL,?,?,?)`,
        uid(), id, s.subject_id, s.subject_name, s.grade, s.exam_date, s.arrive_time, s.start_time, s.duration_min, s.mode, s.notes, t, t);
    }
  });
  syncTermStudents(id, J(src.class_ids, []), J(src.grades, []));
  auditTerm(id, u, 'nhân bản đợt thi', `từ ${src.title}`);
  return hydrateTerm(one('SELECT * FROM exam_terms WHERE id=?', id));
}

export function deleteTerm(u, d) {
  const cur = termOf(u, d.id);
  if (cur.status === 'published') throw new E('Đợt thi đã công bố — hãy chuyển về Nháp hoặc Kết thúc trước khi xóa.');
  run('DELETE FROM exam_terms WHERE id=?', cur.id);
  log(u, 'thi: xóa đợt thi', cur.title);
  return { deleted: true };
}

export function termStudents(u, d) {
  const term = termOf(u, d.term_id);
  const rows = all(`SELECT ts.user_id, ts.class_id, ts.sbd, ts.sbd_num, ts.support_room, ts.support_note, ts.added_manual,
    u.name, u.username, u.dob, c.name class_name, c.grade
    FROM exam_term_students ts
    JOIN users u ON u.id=ts.user_id
    LEFT JOIN classes c ON c.id=ts.class_id
    WHERE ts.term_id=? AND ts.removed=0`, term.id);
  rows.sort((a, b) => (Number(a.grade || 0) - Number(b.grade || 0)) || compareViName(a.name, b.name));
  return {
    term: hydrateTerm(term),
    students: rows.map(r => ({
      user_id: r.user_id,
      name: r.name,
      username: r.username,
      class_id: r.class_id,
      class_name: r.class_name || '',
      grade: r.grade ?? null,
      sbd: r.sbd || '',
      support_room: !!r.support_room,
      support_note: r.support_note || '',
      added_manual: !!r.added_manual,
    })),
  };
}

export function toggleTermStudent(u, d) {
  const term = termOf(u, d.term_id);
  const target = one("SELECT id, name, role, status FROM users WHERE id=? AND role='student' AND status='active'", String(d.user_id || ''));
  if (!target) throw new E('Không tìm thấy học sinh đang hoạt động.', 404);
  if (!adm(u)) {
    const ok = one("SELECT 1 FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.teacher_id=?", target.id, u.id);
    if (!ok) DENY();
  }
  const t = now();
  const remove = !!d.remove;
  const ex = one('SELECT * FROM exam_term_students WHERE term_id=? AND user_id=?', term.id, target.id);
  if (remove) {
    if (ex) run('UPDATE exam_term_students SET removed=1,sbd=NULL,sbd_num=NULL,updated=? WHERE term_id=? AND user_id=?', t, term.id, target.id);
    auditTerm(term.id, u, 'bớt học sinh', target.name);
    return { removed: true };
  }
  // Thêm em mới: nếu SBD đã khóa (sau công bố) thì tự cấp số tiếp theo, không đánh lại từ đầu!
  let nextSbd = ex?.sbd || null, nextNum = ex?.sbd_num ?? null;
  if (term.sbd_locked && !nextSbd) {
    const mx = one('SELECT max(sbd_num) m FROM exam_term_students WHERE term_id=? AND removed=0', term.id)?.m;
    nextNum = (mx != null ? Number(mx) + 1 : Number(term.sbd_start || 1));
    nextSbd = formatSbd(term.sbd_prefix || '', nextNum, term.sbd_digits || 6);
  }
  const clsId = d.class_id || one("SELECT m.class_id FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.archived=0 LIMIT 1", target.id)?.class_id || null;
  if (ex) run('UPDATE exam_term_students SET removed=0,added_manual=1,class_id=coalesce(?,class_id),sbd=?,sbd_num=?,updated=? WHERE term_id=? AND user_id=?', clsId, nextSbd, nextNum, t, term.id, target.id);
  else run('INSERT INTO exam_term_students(term_id,user_id,class_id,sbd,sbd_num,added_manual,removed,updated) VALUES(?,?,?,?,?,1,0,?)', term.id, target.id, clsId, nextSbd, nextNum, t);
  auditTerm(term.id, u, 'thêm học sinh', `${target.name}${nextSbd ? ' (SBD ' + nextSbd + ')' : ''}`);
  return { added: true, sbd: nextSbd };
}

/* ---------- 2. LỊCH THI & PHÁT HIỆN TRÙNG ---------- */
const overlap = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;

export function detectConflicts(termId) {
  const sessions = all('SELECT * FROM exam_term_sessions WHERE term_id=? ORDER BY exam_date, start_time', termId);
  const students = all(`SELECT ts.user_id, u.name, c.grade FROM exam_term_students ts JOIN users u ON u.id=ts.user_id LEFT JOIN classes c ON c.id=ts.class_id WHERE ts.term_id=? AND ts.removed=0`, termId);
  const conflicts = [];
  for (let i = 0; i < sessions.length; i++) {
    for (let j = i + 1; j < sessions.length; j++) {
      const a = sessions[i], b = sessions[j];
      if (a.exam_date !== b.exam_date) continue;
      const a1 = toMin(a.start_time), a2 = a1 + Number(a.duration_min || 60);
      const b1 = toMin(b.start_time), b2 = b1 + Number(b.duration_min || 60);
      if (!overlap(a1, a2, b1, b2)) continue;
      // Kiểm trùng học sinh: cùng khối (hoặc một buổi áp chung mọi khối)
      const sameGrade = a.grade == null || b.grade == null || Number(a.grade) === Number(b.grade);
      if (sameGrade) {
        const affected = students.filter(s => (a.grade == null || Number(s.grade) === Number(a.grade)) && (b.grade == null || Number(s.grade) === Number(b.grade)));
        if (affected.length) {
          conflicts.push({
            kind: 'student',
            date: a.exam_date,
            sessions: [a.id, b.id],
            message: `Trùng giờ ${affected.length} học sinh: ${a.subject_name} (${a.start_time}) và ${b.subject_name} (${b.start_time}) ngày ${a.exam_date}.`,
            count: affected.length,
          });
        }
      }
      // Kiểm trùng phòng & giám thị (nếu đã phân phòng)
      const rooms = all('SELECT id, name, proctor1_id, proctor2_id FROM exam_term_rooms WHERE term_id=?', termId);
      if (rooms.length && sameGrade) {
        conflicts.push({
          kind: 'room',
          date: a.exam_date,
          sessions: [a.id, b.id],
          message: `Trùng phòng thi cùng khung giờ: ${a.subject_name} và ${b.subject_name} ngày ${a.exam_date}.`,
        });
      }
    }
  }
  return conflicts;
}

export function listTermSessions(u, d) {
  const term = termOf(u, d.term_id);
  const sessions = all(`SELECT s.*, c.title contest_title, c.open_at contest_open_at
    FROM exam_term_sessions s LEFT JOIN contests c ON c.id=s.contest_id
    WHERE s.term_id=? ORDER BY s.exam_date, s.start_time`, term.id);
  return {
    term: hydrateTerm(term),
    sessions,
    conflicts: detectConflicts(term.id),
  };
}

export function saveTermSession(u, d) {
  const term = termOf(u, d.term_id);
  const subjectName = String(d.subject_name || '').trim();
  if (!subjectName || subjectName.length > 100) throw new E('Nhập tên môn thi.');
  const examDate = String(d.exam_date || '').trim();
  if (!IS_DATE(examDate)) throw new E('Ngày thi không hợp lệ (YYYY-MM-DD).');
  const arriveTime = String(d.arrive_time || '').trim();
  const startTime = String(d.start_time || '').trim();
  if (!IS_TIME(arriveTime) || !IS_TIME(startTime)) throw new E('Giờ có mặt / giờ làm bài phải dạng HH:MM.');
  const duration = Math.max(5, Math.min(360, Number(d.duration_min) || 60));
  const mode = ['paper', 'lab', 'online'].includes(d.mode) ? d.mode : 'paper';
  const grade = (d.grade === null || d.grade === undefined || d.grade === '') ? null : Number(d.grade);
  let contestId = d.contest_id ? String(d.contest_id) : null;
  if (contestId) {
    const c = one('SELECT id, owner FROM contests WHERE id=?', contestId);
    if (!c || (!adm(u) && c.owner !== u.id)) throw new E('Không tìm thấy kỳ thi EduMax để gắn.', 404);
  }
  const notes = String(d.notes || '').trim().slice(0, 500);
  const t = now();
  let id = d.id ? String(d.id) : null;
  let contestUpdated = false;
  if (id) {
    const cur = one('SELECT * FROM exam_term_sessions WHERE id=? AND term_id=?', id, term.id);
    if (!cur) DENY();
    run(`UPDATE exam_term_sessions SET subject_id=?,subject_name=?,grade=?,exam_date=?,arrive_time=?,start_time=?,duration_min=?,mode=?,contest_id=?,notes=?,updated=? WHERE id=?`,
      d.subject_id || null, subjectName, grade, examDate, arriveTime, startTime, duration, mode, contestId, notes, t, id);
    // Hỏi trước khi đổi giờ mở đề: CHỈ đổi contests.open_at khi client truyền sync_contest_time=true!
    if (contestId && d.sync_contest_time === true) {
      const openMs = Date.parse(`${examDate}T${startTime}:00+07:00`);
      if (Number.isFinite(openMs)) {
        run('UPDATE contests SET open_at=? WHERE id=?', openMs, contestId);
        contestUpdated = true;
      }
    }
    auditTerm(term.id, u, 'sửa buổi thi', `${subjectName} ${examDate} ${startTime}${contestUpdated ? ' (đồng bộ giờ mở đề)' : ''}`);
  } else {
    id = uid();
    run(`INSERT INTO exam_term_sessions(id,term_id,subject_id,subject_name,grade,exam_date,arrive_time,start_time,duration_min,mode,contest_id,notes,created,updated)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, term.id, d.subject_id || null, subjectName, grade, examDate, arriveTime, startTime, duration, mode, contestId, notes, t, t);
    auditTerm(term.id, u, 'thêm buổi thi', `${subjectName} ${examDate} ${startTime}`);
  }
  return { id, contestUpdated, conflicts: detectConflicts(term.id) };
}

export function deleteTermSession(u, d) {
  const term = termOf(u, d.term_id);
  const cur = one('SELECT * FROM exam_term_sessions WHERE id=? AND term_id=?', String(d.id || ''), term.id);
  if (!cur) DENY();
  run('DELETE FROM exam_term_sessions WHERE id=?', cur.id);
  auditTerm(term.id, u, 'xóa buổi thi', `${cur.subject_name} ${cur.exam_date}`);
  return { deleted: true };
}

/** Nhập lịch thi từ Excel (.xlsx base64) hoặc dán CSV/TSV. Báo lỗi từng dòng. */
export function importTermSessions(u, d) {
  const term = termOf(u, d.term_id);
  let rows;
  if (d.xlsx) rows = parseXlsx(Buffer.from(String(d.xlsx), 'base64'));
  else rows = parsePaste(d.text || '');
  if (!rows.length) throw new E('Không có dòng dữ liệu nào.');
  const head = rows[0].map(c => String(c || '').toLowerCase());
  const startIdx = (head[0]?.includes('môn') || head[0]?.includes('subject')) ? 1 : 0;
  const errors = [];
  let imported = 0;
  const modeMap = { 'giấy': 'paper', paper: 'paper', 'phòng máy': 'lab', lab: 'lab', 'trực tuyến': 'online', online: 'online' };
  const normDate = s => {
    const t = String(s || '').trim();
    if (IS_DATE(t)) return t;
    const m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(t);
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
  };
  for (let i = startIdx; i < rows.length; i++) {
    const r = rows[i].map(x => String(x ?? '').trim());
    if (r.every(x => !x)) continue;
    const [subj, gradeRaw, dateRaw, arrive, start, dur, modeRaw, notes] = r;
    const examDate = normDate(dateRaw);
    if (!subj) { errors.push(`Dòng ${i + 1}: thiếu tên môn.`); continue; }
    if (!examDate) { errors.push(`Dòng ${i + 1}: ngày thi "${dateRaw}" sai định dạng (dd/mm/yyyy hoặc yyyy-mm-dd).`); continue; }
    if (!IS_TIME(arrive) || !IS_TIME(start)) { errors.push(`Dòng ${i + 1}: giờ có mặt/làm bài phải dạng HH:MM.`); continue; }
    const grade = gradeRaw ? Number(gradeRaw.replace(/\D/g, '')) : null;
    const mode = modeMap[String(modeRaw || 'giấy').toLowerCase()] || 'paper';
    saveTermSession(u, { term_id: term.id, subject_name: subj, grade: grade || null, exam_date: examDate, arrive_time: arrive, start_time: start, duration_min: Number(dur) || 60, mode, notes: notes || '' });
    imported++;
  }
  return { imported, errors, conflicts: detectConflicts(term.id) };
}

export function exportTermSessionsXlsx(u, termId) {
  const term = termOf(u, termId);
  const list = all('SELECT * FROM exam_term_sessions WHERE term_id=? ORDER BY exam_date, start_time', term.id);
  const modeLbl = { paper: 'Giấy', lab: 'Phòng máy', online: 'Trực tuyến' };
  const buf = xlsxBuffer({
    name: 'Lich thi',
    header: ['Môn', 'Khối', 'Ngày thi', 'Giờ có mặt', 'Giờ làm bài', 'Thời lượng (phút)', 'Hình thức', 'Ghi chú'],
    widths: [22, 12, 14, 12, 12, 16, 14, 28],
    rows: list.map(s => [s.subject_name, s.grade ? 'Khối ' + s.grade : 'Chung', s.exam_date, s.arrive_time, s.start_time, s.duration_min, modeLbl[s.mode] || s.mode, s.notes || '']),
  });
  return { filename: `edumax-lich-thi-${term.id.slice(0, 6)}.xlsx`, xlsx: buf.toString('base64') };
}

/* ---------- 3. SỐ BÁO DANH (SBD) ---------- */
export function formatSbd(prefix, num, digits) {
  const d = Math.max(1, Math.min(12, Number(digits) || 6));
  const p = String(prefix || '').trim().slice(0, 12);
  return p + String(num).padStart(d, '0');
}

export function previewSbd(u, d) {
  const term = termOf(u, d.term_id);
  const prefix = String(d.prefix ?? term.sbd_prefix ?? '').trim().slice(0, 12);
  const start = Math.max(1, Math.min(999999999, Number(d.start ?? term.sbd_start ?? 1) || 1));
  const digits = Math.max(1, Math.min(12, Number(d.digits ?? term.sbd_digits ?? 6) || 6));
  const gradeFilter = d.grade ? Number(d.grade) : null;
  let rows = all(`SELECT ts.user_id, ts.sbd, u.name, c.name class_name, c.grade
    FROM exam_term_students ts
    JOIN users u ON u.id=ts.user_id
    LEFT JOIN classes c ON c.id=ts.class_id
    WHERE ts.term_id=? AND ts.removed=0`, term.id);
  if (gradeFilter) rows = rows.filter(r => Number(r.grade) === gradeFilter);
  rows.sort((a, b) => (Number(a.grade || 0) - Number(b.grade || 0)) || compareViName(a.name, b.name));
  let cur = start;
  const preview = rows.map(r => ({
    user_id: r.user_id,
    name: r.name,
    class_name: r.class_name || '',
    grade: r.grade ?? null,
    old_sbd: r.sbd || '',
    new_sbd: formatSbd(prefix, cur, digits),
    sbd_num: cur++,
  }));
  return { locked: !!term.sbd_locked, count: preview.length, sample: preview.slice(0, 20), all: preview };
}

export function generateSbd(u, d) {
  const term = termOf(u, d.term_id);
  if (term.sbd_locked && d.confirm_renumber !== true) {
    throw new E('Số báo danh đã khóa sau khi công bố. Cần xác nhận đánh lại toàn bộ.', 400, 'sbd_locked');
  }
  const pv = previewSbd(u, d);
  const prefix = String(d.prefix ?? term.sbd_prefix ?? '').trim().slice(0, 12);
  const start = Math.max(1, Math.min(999999999, Number(d.start ?? term.sbd_start ?? 1) || 1));
  const digits = Math.max(1, Math.min(12, Number(d.digits ?? term.sbd_digits ?? 6) || 6));
  const t = now();
  tx(() => {
    run('UPDATE exam_terms SET sbd_prefix=?,sbd_start=?,sbd_digits=?,updated=? WHERE id=?', prefix, start, digits, t, term.id);
    // Xóa tạm sbd của nhóm đang đánh lại để tránh đụng UNIQUE index khi đổi chỗ
    for (const r of pv.all) run('UPDATE exam_term_students SET sbd=NULL,sbd_num=NULL WHERE term_id=? AND user_id=?', term.id, r.user_id);
    for (const r of pv.all) run('UPDATE exam_term_students SET sbd=?,sbd_num=?,updated=? WHERE term_id=? AND user_id=?', r.new_sbd, r.sbd_num, t, term.id, r.user_id);
  });
  auditTerm(term.id, u, 'đánh số báo danh', `${pv.count} học sinh (${prefix}${String(start).padStart(digits, '0')}…)`);
  return { count: pv.count, first: pv.all[0]?.new_sbd || '', last: pv.all.at(-1)?.new_sbd || '' };
}

/** Nhập số báo danh có sẵn từ Excel/CSV: cột [Số báo danh, Họ tên (hoặc tên đăng nhập), Lớp (tùy chọn)]. Báo lỗi từng dòng. */
export function importSbd(u, d) {
  const term = termOf(u, d.term_id);
  if (term.sbd_locked && d.confirm_renumber !== true) throw new E('Số báo danh đã khóa sau khi công bố. Cần xác nhận để ghi đè.', 400, 'sbd_locked');
  let rows;
  if (d.xlsx) rows = parseXlsx(Buffer.from(String(d.xlsx), 'base64'));
  else rows = parsePaste(d.text || '');
  if (!rows.length) throw new E('Không có dữ liệu.');
  const head = rows[0].map(c => String(c || '').toLowerCase());
  const startIdx = (head[0]?.includes('sbd') || head[0]?.includes('số báo danh') || head[0]?.includes('báo danh')) ? 1 : 0;
  const students = all(`SELECT ts.user_id, u.name, u.username, c.name class_name
    FROM exam_term_students ts JOIN users u ON u.id=ts.user_id LEFT JOIN classes c ON c.id=ts.class_id
    WHERE ts.term_id=? AND ts.removed=0`, term.id);
  const fold = s => String(s || '').normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
  const usedSbd = new Set();
  const errors = [];
  const updates = [];
  for (let i = startIdx; i < rows.length; i++) {
    const r = rows[i].map(x => String(x ?? '').trim());
    if (r.every(x => !x)) continue;
    const [sbd, who, clsName] = r;
    if (!sbd || sbd.length > 24 || /\s/.test(sbd)) { errors.push(`Dòng ${i + 1}: SBD "${sbd}" không hợp lệ.`); continue; }
    if (usedSbd.has(sbd)) { errors.push(`Dòng ${i + 1}: SBD "${sbd}" bị trùng trong file.`); continue; }
    const k = fold(who);
    const matches = students.filter(s => fold(s.username) === k || (fold(s.name) === k && (!clsName || fold(s.class_name) === fold(clsName))));
    if (!matches.length) { errors.push(`Dòng ${i + 1}: không tìm thấy học sinh "${who}" trong đợt thi.`); continue; }
    if (matches.length > 1) { errors.push(`Dòng ${i + 1}: có ${matches.length} em trùng tên "${who}", hãy ghi thêm cột Lớp.`); continue; }
    usedSbd.add(sbd);
    const numPart = Number((sbd.match(/\d+$/) || ['0'])[0]) || null;
    updates.push({ user_id: matches[0].user_id, sbd, sbd_num: numPart });
  }
  const t = now();
  tx(() => {
    for (const up of updates) run('UPDATE exam_term_students SET sbd=NULL,sbd_num=NULL WHERE term_id=? AND user_id=?', term.id, up.user_id);
    for (const up of updates) run('UPDATE exam_term_students SET sbd=?,sbd_num=?,updated=? WHERE term_id=? AND user_id=?', up.sbd, up.sbd_num, t, term.id, up.user_id);
  });
  auditTerm(term.id, u, 'nhập SBD từ file', `${updates.length} dòng thành công, ${errors.length} lỗi`);
  return { imported: updates.length, errors };
}

/* ---------- 4. MÀN HÌNH HỌC SINH ("Lịch thi của tôi") — BẢO MẬT TUYỆT ĐỐI ---------- */
/** Học sinh CHỈ nhận được đợt thi ĐÃ CÔNG BỐ có tên CHÍNH MÌNH, kèm SBD và buổi thi
 *  của khối/lớp mình — tuyệt đối không trả danh sách hay SBD của bạn khác. */
export function studentExamOverview(u) {
  if (u.role !== 'student') return { terms: [] };
  const myTerms = all(`SELECT t.id, t.title, t.school_year, t.start_date, t.end_date, ts.sbd, ts.class_id, c.name class_name, c.grade
    FROM exam_terms t
    JOIN exam_term_students ts ON ts.term_id=t.id AND ts.user_id=? AND ts.removed=0
    LEFT JOIN classes c ON c.id=ts.class_id
    WHERE t.status='published'
    ORDER BY t.start_date ASC, t.created DESC`, u.id);
  return {
    terms: myTerms.map(t => {
      const sessions = all(`SELECT id, subject_name, grade, exam_date, arrive_time, start_time, duration_min, mode, contest_id, notes
        FROM exam_term_sessions WHERE term_id=? AND (grade IS NULL OR grade=?)
        ORDER BY exam_date ASC, start_time ASC`, t.id, t.grade ?? -1);
      const seat = one(`SELECT rs.seat_no, rs.variant_code, r.name room_name, r.location
        FROM exam_term_room_students rs JOIN exam_term_rooms r ON r.id=rs.room_id
        WHERE rs.term_id=? AND rs.session_id='' AND rs.user_id=?`, t.id, u.id);
      return {
        id: t.id,
        title: t.title,
        school_year: t.school_year,
        start_date: t.start_date,
        end_date: t.end_date,
        class_name: t.class_name || '',
        sbd: t.sbd || '',
        room_name: seat?.room_name || '',
        location: seat?.location || '',
        seat_no: seat?.seat_no ?? null,
        sessions,
      };
    }),
  };
}
