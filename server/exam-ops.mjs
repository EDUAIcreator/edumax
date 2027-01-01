/* ================= Danh mục "Thi" — Đợt thi, Lịch thi, Số báo danh =================
 * Module độc lập cho quy trình tổ chức thi tập trung (Đợt 1: Đợt thi, Lịch thi,
 * Số báo danh; nền tảng bảng sẵn sàng cho Đợt 2 Phòng thi/Sơ đồ/In và Đợt 3
 * Màn hình học sinh/Điểm danh/Lịch giám thị).
 * - Không chạm bảng lịch thi cũ (sched_sessions): dữ liệu cũ được giữ nguyên.
 * - Phân quyền chặt ở máy chủ: quản trị làm toàn bộ; giáo viên chỉ tạo/sửa đợt
 *   cho lớp mình dạy; học sinh chỉ xem thông tin của CHÍNH MÌNH khi đợt Đã công bố. */
import { all, one, run, tx, uid, now } from './db.mjs';
import { E, log } from './auth.mjs';
import { notify } from './notify.mjs';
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
/* --- Migration cột nâng cấp Sơ đồ chỗ ngồi (cửa, bàn GT, bàn hỏng, phiên bản chống ghi đè) --- */
for (const [tbl, col, def] of [
  ['exam_rooms_catalog', 'door_pos', "TEXT DEFAULT 'left'"],
  ['exam_rooms_catalog', 'desk_pos', "TEXT DEFAULT 'right'"],
  ['exam_rooms_catalog', 'broken_desks', "TEXT DEFAULT '[]'"],
  ['exam_term_rooms', 'door_pos', "TEXT DEFAULT 'left'"],
  ['exam_term_rooms', 'desk_pos', "TEXT DEFAULT 'right'"],
  ['exam_term_rooms', 'broken_desks', "TEXT DEFAULT '[]'"],
  ['exam_term_rooms', 'ver', 'INTEGER DEFAULT 1'],
]) {
  if (!one(`SELECT 1 FROM pragma_table_info('${tbl}') WHERE name=?`, col)) run(`ALTER TABLE ${tbl} ADD COLUMN ${col} ${def}`);
}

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

/* ---------- 4. PHÒNG THI (Đợt 2) ---------- */
const parseBroken = v => {
  const arr = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,\s;]+/) : [];
  return [...new Set(arr.map(x => Number(x)).filter(n => Number.isInteger(n) && n >= 1 && n <= 200))].sort((a, b) => a - b);
};

export function listCatalogRooms(u) {
  if (!isTeacher(u)) DENY();
  // Tự đảm bảo luôn có mẫu "Phòng chuẩn 4 x 5 x 2" dùng chung
  if (!one("SELECT 1 FROM exam_rooms_catalog WHERE name='Phòng chuẩn 4 x 5 x 2'")) {
    const t = now();
    run(`INSERT INTO exam_rooms_catalog(id,name,location,capacity,rows_n,cols_n,seats_per_desk,computers,broken_seats,door_pos,desk_pos,broken_desks,owner,created,updated)
      VALUES(?,?,?,?,?,?,?,?,?,?,'right','[]',?,?,?)`,
      'tpl-4x5x2', 'Phòng chuẩn 4 x 5 x 2', 'Phòng chuẩn 20 bàn · 40 chỗ', 40, 5, 4, 2, 0, '[]', 'left', u.id, t, t);
  }
  const rows = adm(u)
    ? all('SELECT * FROM exam_rooms_catalog ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END, name', 'tpl-4x5x2')
    : all('SELECT * FROM exam_rooms_catalog WHERE owner=? OR id=? ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END, name', u.id, 'tpl-4x5x2', 'tpl-4x5x2');
  return rows.map(r => ({ ...r, broken_seats: J(r.broken_seats, []), broken_desks: J(r.broken_desks, []), door_pos: r.door_pos || 'left', desk_pos: r.desk_pos || 'right' }));
}

export function saveCatalogRoom(u, d) {
  if (!isTeacher(u)) DENY();
  const name = String(d.name || '').trim();
  if (!name || name.length > 80) throw new E('Nhập tên phòng thi.');
  const location = String(d.location || '').trim().slice(0, 120);
  const colsN = Math.max(1, Math.min(6, Number(d.cols_n) || 4));
  const spd = Math.max(1, Math.min(4, Number(d.seats_per_desk) || 2));
  const rowsN = Math.max(1, Math.min(12, Number(d.rows_n) || 5));
  const maxGrid = rowsN * colsN * spd;
  const cap = Math.max(1, Math.min(maxGrid, Number(d.capacity) || maxGrid));
  const computers = Math.max(0, Math.min(maxGrid, Number(d.computers) || 0));
  const broken = parseBroken(d.broken_seats);
  const brokenDesks = parseBroken(d.broken_desks);
  const doorPos = ['left', 'right', 'front', 'back'].includes(d.door_pos) ? d.door_pos : 'left';
  const deskPos = ['left', 'right'].includes(d.desk_pos) ? d.desk_pos : 'right';
  const t = now();
  let id = d.id ? String(d.id) : null;
  if (id) {
    const cur = one('SELECT * FROM exam_rooms_catalog WHERE id=?', id);
    if (!cur || (!adm(u) && cur.owner !== u.id)) DENY();
    run('UPDATE exam_rooms_catalog SET name=?,location=?,capacity=?,rows_n=?,cols_n=?,seats_per_desk=?,computers=?,broken_seats=?,door_pos=?,desk_pos=?,broken_desks=?,updated=? WHERE id=?',
      name, location, cap, rowsN, colsN, spd, computers, JSON.stringify(broken), doorPos, deskPos, JSON.stringify(brokenDesks), t, id);
  } else {
    id = uid();
    run('INSERT INTO exam_rooms_catalog(id,name,location,capacity,rows_n,cols_n,seats_per_desk,computers,broken_seats,door_pos,desk_pos,broken_desks,owner,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, name, location, cap, rowsN, colsN, spd, computers, JSON.stringify(broken), doorPos, deskPos, JSON.stringify(brokenDesks), u.id, t, t);
  }
  return { id, name, location, capacity: cap, rows_n: rowsN, cols_n: colsN, seats_per_desk: spd, computers, broken_seats: broken, broken_desks: brokenDesks, door_pos: doorPos, desk_pos: deskPos };
}

/** Áp dụng một mẫu phòng (vd "Phòng chuẩn 4 x 5 x 2") cho nhiều phòng trong đợt cùng lúc. */
export function applyRoomTemplate(u, d) {
  const term = termOf(u, d.term_id);
  const tpl = one('SELECT * FROM exam_rooms_catalog WHERE id=?', String(d.template_id || 'tpl-4x5x2'));
  if (!tpl) throw new E('Không tìm thấy mẫu phòng.', 404);
  const roomIds = Array.isArray(d.room_ids) && d.room_ids.length
    ? d.room_ids.map(String)
    : all('SELECT id FROM exam_term_rooms WHERE term_id=? AND is_support=0', term.id).map(r => r.id);
  const t = now();
  tx(() => {
    for (const rid of roomIds) {
      run('UPDATE exam_term_rooms SET room_id=?,capacity=?,rows_n=?,cols_n=?,seats_per_desk=?,broken_seats=?,door_pos=?,desk_pos=?,broken_desks=?,ver=coalesce(ver,1)+1,updated=? WHERE id=? AND term_id=?',
        tpl.id, tpl.capacity, tpl.rows_n, tpl.cols_n, tpl.seats_per_desk, tpl.broken_seats || '[]', tpl.door_pos || 'left', tpl.desk_pos || 'right', tpl.broken_desks || '[]', t, rid, term.id);
    }
  });
  auditTerm(term.id, u, 'áp mẫu phòng', `${tpl.name} → ${roomIds.length} phòng`);
  return { applied: roomIds.length, template: tpl.name };
}

export function deleteCatalogRoom(u, d) {
  if (!isTeacher(u)) DENY();
  const cur = one('SELECT * FROM exam_rooms_catalog WHERE id=?', String(d.id || ''));
  if (!cur || (!adm(u) && cur.owner !== u.id)) DENY();
  run('DELETE FROM exam_rooms_catalog WHERE id=?', cur.id);
  return { deleted: true };
}

function brokenSeatSet(room) {
  const broken = new Set(J(room.broken_seats, []));
  const bDesks = J(room.broken_desks, []);
  const spd = Number(room.seats_per_desk) || 2;
  // Bàn hỏng theo chỉ số bàn 1..20 (theo dãy: dãy 1 bàn 1-5 -> ghế 1-10, dãy 2 bàn 6-10 -> ghế 11-20...)
  for (const dk of bDesks) {
    const base = (dk - 1) * spd;
    for (let k = 1; k <= spd; k++) broken.add(base + k);
  }
  return broken;
}
function usableCap(room) {
  const rowsN = Number(room.rows_n) || 5, colsN = Number(room.cols_n) || 4, spd = Number(room.seats_per_desk) || 2;
  const maxGrid = rowsN * colsN * spd;
  const cap = Math.min(Number(room.capacity || maxGrid), maxGrid);
  const broken = brokenSeatSet(room);
  let valid = 0;
  for (let no = 1; no <= cap; no++) if (!broken.has(no)) valid++;
  return valid;
}

/** Danh sách giáo viên/quản trị có thể làm giám thị. */
export function listProctors(u) {
  if (!isTeacher(u)) DENY();
  return all("SELECT id, name, username, role FROM users WHERE role IN('teacher','admin') AND status='active' ORDER BY name");
}

/** Kiểm tra cảnh báo giám thị coi lớp mình dạy & giám thị trùng 2 phòng. */
export function roomWarnings(termId) {
  const rooms = all('SELECT * FROM exam_term_rooms WHERE term_id=? ORDER BY pos, name', termId);
  const warnings = [];
  const pMap = new Map();
  for (const r of rooms) {
    const stuClasses = all(`SELECT DISTINCT ts.class_id, c.name, c.teacher_id FROM exam_term_room_students rs
      JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id
      LEFT JOIN classes c ON c.id=ts.class_id
      WHERE rs.term_id=? AND rs.session_id='' AND rs.room_id=?`, termId, r.id);
    for (const pid of [r.proctor1_id, r.proctor2_id].filter(Boolean)) {
      if (!pMap.has(pid)) pMap.set(pid, []);
      pMap.get(pid).push(r.name);
      const ownCls = stuClasses.filter(c => c.teacher_id === pid).map(c => c.name);
      if (ownCls.length) {
        const pn = one('SELECT name FROM users WHERE id=?', pid)?.name || pid;
        warnings.push({ kind: 'proctor_own_class', room_id: r.id, message: `Giám thị ${pn} đang coi phòng ${r.name} có lớp mình dạy (${ownCls.join(', ')}).` });
      }
    }
    const cnt = one("SELECT count(*) n FROM exam_term_room_students WHERE term_id=? AND session_id='' AND room_id=?", termId, r.id).n;
    const cap = usableCap(r);
    if (cnt > cap) warnings.push({ kind: 'overload', room_id: r.id, message: `Phòng ${r.name} vượt sức chứa (${cnt}/${cap} chỗ khả dụng).` });
  }
  for (const [pid, rnames] of pMap) {
    if (rnames.length > 1) {
      const pn = one('SELECT name FROM users WHERE id=?', pid)?.name || pid;
      warnings.push({ kind: 'proctor_dup', message: `Giám thị ${pn} được phân ở ${rnames.length} phòng cùng lúc (${rnames.join(', ')}).` });
    }
  }
  return warnings;
}

export function listTermRooms(u, d) {
  const term = termOf(u, d.term_id);
  const rooms = all('SELECT * FROM exam_term_rooms WHERE term_id=? ORDER BY pos, name', term.id);
  const assignments = all(`SELECT rs.room_id, rs.user_id, rs.seat_no, rs.variant_code, rs.locked,
    ts.sbd, ts.class_id, ts.support_room, ts.support_note, u.name, u.dob, c.name class_name, c.grade
    FROM exam_term_room_students rs
    JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
    JOIN users u ON u.id=rs.user_id
    LEFT JOIN classes c ON c.id=ts.class_id
    WHERE rs.term_id=? AND rs.session_id=''
    ORDER BY coalesce(rs.seat_no, 9999), ts.sbd, u.name`, term.id);
  const assignedIds = new Set(assignments.map(a => a.user_id));
  const unassigned = all(`SELECT ts.user_id, ts.sbd, ts.class_id, ts.support_room, ts.support_note, u.name, c.name class_name, c.grade
    FROM exam_term_students ts JOIN users u ON u.id=ts.user_id LEFT JOIN classes c ON c.id=ts.class_id
    WHERE ts.term_id=? AND ts.removed=0`, term.id).filter(s => !assignedIds.has(s.user_id));
  const totalStudents = assignedIds.size + unassigned.length;
  const totalUsable = rooms.reduce((a, r) => a + usableCap(r), 0);
  const shortSeats = Math.max(0, totalStudents - totalUsable);
  const canSeeSupportNote = adm(u) || term.owner === u.id;
  const byRoom = new Map(rooms.map(r => [r.id, []]));
  for (const a of assignments) {
    if (!byRoom.has(a.room_id)) continue;
    byRoom.get(a.room_id).push({
      user_id: a.user_id, name: a.name, dob: a.dob || '', sbd: a.sbd || '', class_name: a.class_name || '',
      grade: a.grade ?? null, seat_no: a.seat_no, variant_code: a.variant_code || '', locked: !!a.locked,
      support_room: !!a.support_room, support_note: canSeeSupportNote ? (a.support_note || '') : '',
    });
  }
  const hydrated = rooms.map(r => {
    const p1 = r.proctor1_id ? one('SELECT id,name FROM users WHERE id=?', r.proctor1_id) : null;
    const p2 = r.proctor2_id ? one('SELECT id,name FROM users WHERE id=?', r.proctor2_id) : null;
    const stus = byRoom.get(r.id) || [];
    return {
      ...r,
      broken_seats: J(r.broken_seats, []),
      broken_desks: J(r.broken_desks, []),
      door_pos: r.door_pos || 'left',
      desk_pos: r.desk_pos || 'right',
      ver: Number(r.ver) || 1,
      is_support: !!r.is_support,
      usable_capacity: usableCap(r),
      proctor1_name: p1?.name || '',
      proctor2_name: p2?.name || '',
      students: stus,
    };
  });
  // Gợi ý chia đều nếu phòng thường cuối ít hơn nửa phòng đầu
  const normalRooms = hydrated.filter(r => !r.is_support && r.students.length > 0);
  let suggestBalance = false;
  if (normalRooms.length >= 2) {
    const firstN = normalRooms[0].students.length, lastN = normalRooms[normalRooms.length - 1].students.length;
    if (lastN < Math.ceil(firstN * 0.6)) suggestBalance = true;
  }
  return {
    term: hydrateTerm(term),
    rooms: hydrated,
    unassigned: unassigned.map(s => ({ ...s, support_room: !!s.support_room, support_note: canSeeSupportNote ? (s.support_note || '') : '' })),
    shortSeats,
    suggestBalance,
    warnings: roomWarnings(term.id),
    proctors: listProctors(u),
  };
}

export function saveTermRoom(u, d) {
  const term = termOf(u, d.term_id);
  const t = now();
  let cat = d.room_id ? one('SELECT * FROM exam_rooms_catalog WHERE id=?', String(d.room_id)) : null;
  const name = String(d.name || cat?.name || '').trim();
  if (!name || name.length > 80) throw new E('Nhập tên phòng thi.');
  const location = String(d.location ?? cat?.location ?? '').trim().slice(0, 120);
  const colsN = Math.max(1, Math.min(6, Number(d.cols_n ?? cat?.cols_n ?? 4) || 4));
  const spd = Math.max(1, Math.min(4, Number(d.seats_per_desk ?? cat?.seats_per_desk ?? 2) || 2));
  const rowsN = Math.max(1, Math.min(12, Number(d.rows_n ?? cat?.rows_n ?? 5) || 5));
  const maxGrid = rowsN * colsN * spd;
  const cap = Math.max(1, Math.min(maxGrid, Number(d.capacity ?? cat?.capacity ?? maxGrid) || maxGrid));
  const broken = d.broken_seats !== undefined ? parseBroken(d.broken_seats) : (cat ? J(cat.broken_seats, []) : []);
  const brokenDesks = d.broken_desks !== undefined ? parseBroken(d.broken_desks) : (cat ? J(cat.broken_desks, []) : []);
  const doorPos = ['left', 'right', 'front', 'back'].includes(d.door_pos) ? d.door_pos : (cat?.door_pos || 'left');
  const deskPos = ['left', 'right'].includes(d.desk_pos) ? d.desk_pos : (cat?.desk_pos || 'right');
  const isSupport = d.is_support ? 1 : 0;
  const p1 = d.proctor1_id ? String(d.proctor1_id) : null;
  const p2 = d.proctor2_id ? String(d.proctor2_id) : null;
  if (p1 && p2 && p1 === p2) throw new E('Giám thị 1 và Giám thị 2 phải là hai người khác nhau.');
  let id = d.id ? String(d.id) : null;
  if (id) {
    const cur = one('SELECT * FROM exam_term_rooms WHERE id=? AND term_id=?', id, term.id);
    if (!cur) DENY();
    run('UPDATE exam_term_rooms SET name=?,location=?,capacity=?,rows_n=?,cols_n=?,seats_per_desk=?,broken_seats=?,door_pos=?,desk_pos=?,broken_desks=?,proctor1_id=?,proctor2_id=?,is_support=?,ver=coalesce(ver,1)+1,updated=? WHERE id=?',
      name, location, cap, rowsN, colsN, spd, JSON.stringify(broken), doorPos, deskPos, JSON.stringify(brokenDesks), p1, p2, isSupport, t, id);
    auditTerm(term.id, u, 'sửa phòng thi', name);
  } else {
    id = uid();
    const pos = one('SELECT coalesce(max(pos),0) m FROM exam_term_rooms WHERE term_id=?', term.id).m + 1;
    run('INSERT INTO exam_term_rooms(id,term_id,room_id,name,location,capacity,rows_n,cols_n,seats_per_desk,broken_seats,door_pos,desk_pos,broken_desks,proctor1_id,proctor2_id,is_support,pos,ver,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)',
      id, term.id, cat?.id || null, name, location, cap, rowsN, colsN, spd, JSON.stringify(broken), doorPos, deskPos, JSON.stringify(brokenDesks), p1, p2, isSupport, pos, t);
    auditTerm(term.id, u, 'thêm phòng thi', name);
  }
  return { id, warnings: roomWarnings(term.id) };
}

export function deleteTermRoom(u, d) {
  const term = termOf(u, d.term_id);
  const cur = one('SELECT * FROM exam_term_rooms WHERE id=? AND term_id=?', String(d.id || ''), term.id);
  if (!cur) DENY();
  run('DELETE FROM exam_term_rooms WHERE id=?', cur.id);
  auditTerm(term.id, u, 'xóa phòng thi', cur.name);
  return { deleted: true };
}

/** Chia phòng tự động:
 *  - max_per_room: mặc định 24 em/phòng, sửa được.
 *  - mode: 'sbd' (theo SBD), 'class' (theo lớp), 'mix' (trộn đều các lớp).
 *  - balance: true -> chia đều để phòng cuối không quá ít em.
 *  - use_existing: nếu true chỉ dùng phòng đã có trong đợt (báo thiếu chỗ nếu không đủ);
 *    nếu false (mặc định khi chưa có phòng) tự tạo đủ số phòng P01, P02... */
export function autoAssignRooms(u, d) {
  const term = termOf(u, d.term_id);
  const maxPer = Math.max(1, Math.min(48, Number(d.max_per_room) || 24));
  const mode = ['sbd', 'class', 'mix'].includes(d.mode) ? d.mode : 'sbd';
  const balance = !!d.balance;
  const students = all(`SELECT ts.user_id, ts.sbd, ts.sbd_num, ts.class_id, ts.support_room, u.name, c.name class_name
    FROM exam_term_students ts JOIN users u ON u.id=ts.user_id LEFT JOIN classes c ON c.id=ts.class_id
    WHERE ts.term_id=? AND ts.removed=0`, term.id);
  if (!students.length) throw new E('Đợt thi chưa có học sinh nào.');

  const supportStus = students.filter(s => s.support_room);
  const normalStus = students.filter(s => !s.support_room);

  // Sắp xếp danh sách học sinh thường theo chế độ chia
  if (mode === 'class') {
    normalStus.sort((a, b) => String(a.class_name || '').localeCompare(String(b.class_name || ''), 'vi') || compareViName(a.name, b.name));
  } else if (mode === 'mix') {
    const groups = new Map();
    for (const s of normalStus) {
      const k = s.class_id || 'none';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(s);
    }
    for (const arr of groups.values()) arr.sort((a, b) => (a.sbd_num ?? 999999) - (b.sbd_num ?? 999999) || compareViName(a.name, b.name));
    const lists = [...groups.values()];
    normalStus.length = 0;
    let idx = 0, more = true;
    while (more) {
      more = false;
      for (const arr of lists) { if (idx < arr.length) { normalStus.push(arr[idx]); more = true; } }
      idx++;
    }
  } else {
    normalStus.sort((a, b) => (a.sbd_num ?? 999999) - (b.sbd_num ?? 999999) || String(a.sbd || '').localeCompare(String(b.sbd || '')) || compareViName(a.name, b.name));
  }

  const t = now();
  let existing = all('SELECT * FROM exam_term_rooms WHERE term_id=? ORDER BY pos, name', term.id);
  let normalRooms = existing.filter(r => !r.is_support);
  let supportRoom = existing.find(r => r.is_support) || null;

  // Nếu chưa có phòng thường và không ép use_existing -> tự tạo đúng ceil(N / maxPer) phòng chuẩn 4x5x2 (40 chỗ)
  if (!normalRooms.length && !d.use_existing) {
    const need = Math.max(1, Math.ceil(normalStus.length / maxPer));
    const colsN = 4, spd = 2, rowsN = Math.max(5, Math.ceil(maxPer / (colsN * spd)));
    const roomCap = rowsN * colsN * spd;
    tx(() => {
      for (let i = 1; i <= need; i++) {
        const rid = uid();
        run("INSERT INTO exam_term_rooms(id,term_id,name,location,capacity,rows_n,cols_n,seats_per_desk,broken_seats,door_pos,desk_pos,broken_desks,is_support,pos,ver,updated) VALUES(?,?,?,?,?,?,?,?,?,'left','right','[]',0,?,1,?)",
          rid, term.id, `Phòng ${String(i).padStart(2, '0')}`, '', roomCap, rowsN, colsN, spd, '[]', i, t);
      }
    });
    existing = all('SELECT * FROM exam_term_rooms WHERE term_id=? ORDER BY pos, name', term.id);
    normalRooms = existing.filter(r => !r.is_support);
  }
  if (supportStus.length && !supportRoom && !d.use_existing) {
    const rid = uid();
    run("INSERT INTO exam_term_rooms(id,term_id,name,location,capacity,rows_n,cols_n,seats_per_desk,broken_seats,door_pos,desk_pos,broken_desks,is_support,pos,ver,updated) VALUES(?,?,?,?,?,?,?,?,?,'left','right','[]',1,99,1,?)",
      rid, term.id, 'Phòng hỗ trợ', '', Math.max(supportStus.length, 6), 3, 2, 1, '[]', t);
    supportRoom = one('SELECT * FROM exam_term_rooms WHERE id=?', rid);
  }

  // Tính hạn mức mỗi phòng (giới hạn bởi min(usableCap, maxPer))
  const caps = normalRooms.map(r => Math.min(usableCap(r), maxPer));
  const totalCap = caps.reduce((a, b) => a + b, 0);
  const shortSeats = Math.max(0, normalStus.length - totalCap);

  // Tính số em phân vào từng phòng
  const quotas = new Array(normalRooms.length).fill(0);
  if (balance && normalRooms.length > 0) {
    let rem = Math.min(normalStus.length, totalCap);
    // Chia vòng tròn để đều nhất có thể
    while (rem > 0) {
      let prog = false;
      for (let i = 0; i < normalRooms.length && rem > 0; i++) {
        if (quotas[i] < caps[i]) { quotas[i]++; rem--; prog = true; }
      }
      if (!prog) break;
    }
  } else {
    let rem = Math.min(normalStus.length, totalCap);
    for (let i = 0; i < normalRooms.length && rem > 0; i++) {
      quotas[i] = Math.min(caps[i], rem);
      rem -= quotas[i];
    }
  }

  tx(() => {
    run("DELETE FROM exam_term_room_students WHERE term_id=? AND session_id=''", term.id);
    let cursor = 0;
    for (let i = 0; i < normalRooms.length; i++) {
      const r = normalRooms[i];
      const seatList = selectSeatsForRoom(r, quotas[i], new Set(), 'snake');
      for (let k = 0; k < seatList.length && cursor < normalStus.length; k++) {
        const stu = normalStus[cursor++];
        run("INSERT INTO exam_term_room_students(term_id,session_id,room_id,user_id,seat_no) VALUES(?,'',?,?,?)", term.id, r.id, stu.user_id, seatList[k]);
      }
    }
    if (supportRoom) {
      const sCap = Math.min(usableCap(supportRoom), supportStus.length);
      const seatList = selectSeatsForRoom(supportRoom, sCap, new Set(), 'snake');
      for (let k = 0; k < seatList.length && k < supportStus.length; k++) {
        run("INSERT INTO exam_term_room_students(term_id,session_id,room_id,user_id,seat_no) VALUES(?,'',?,?,?)", term.id, supportRoom.id, supportStus[k].user_id, seatList[k]);
      }
    }
  });
  auditTerm(term.id, u, 'chia phòng tự động', `${normalRooms.length} phòng (${mode}${balance ? ', chia đều' : ''}), thiếu ${shortSeats} chỗ`);
  return { ...listTermRooms(u, { term_id: term.id }), assigned: Math.min(normalStus.length, totalCap) + (supportRoom ? Math.min(usableCap(supportRoom), supportStus.length) : 0), shortSeats };
}

export function moveStudentRoom(u, d) {
  const term = termOf(u, d.term_id);
  const uid2 = String(d.user_id || '');
  const toRoomId = String(d.to_room_id || '');
  const dest = one('SELECT * FROM exam_term_rooms WHERE id=? AND term_id=?', toRoomId, term.id);
  if (!dest) DENY();
  const stu = one('SELECT user_id FROM exam_term_students WHERE term_id=? AND user_id=? AND removed=0', term.id, uid2);
  if (!stu) DENY();
  const prev = one("SELECT room_id, seat_no FROM exam_term_room_students WHERE term_id=? AND session_id='' AND user_id=?", term.id, uid2);
  tx(() => {
    if (prev) run("UPDATE exam_term_room_students SET room_id=?,seat_no=NULL,locked=0 WHERE term_id=? AND session_id='' AND user_id=?", toRoomId, term.id, uid2);
    else run("INSERT INTO exam_term_room_students(term_id,session_id,room_id,user_id) VALUES(?,'',?,?)", term.id, toRoomId, uid2);
  });
  auditTerm(term.id, u, 'chuyển phòng học sinh', `${uid2} -> ${dest.name}`);
  return { moved: true, prev_room_id: prev?.room_id || null, to_room_id: toRoomId, warnings: roomWarnings(term.id) };
}

export function setSupportStudent(u, d) {
  const term = termOf(u, d.term_id);
  const uid2 = String(d.user_id || '');
  const ex = one('SELECT user_id FROM exam_term_students WHERE term_id=? AND user_id=? AND removed=0', term.id, uid2);
  if (!ex) DENY();
  const on = d.support_room ? 1 : 0;
  const note = String(d.support_note || '').trim().slice(0, 300);
  run('UPDATE exam_term_students SET support_room=?,support_note=?,updated=? WHERE term_id=? AND user_id=?', on, note, now(), term.id, uid2);
  auditTerm(term.id, u, on ? 'đánh dấu phòng hỗ trợ' : 'gỡ phòng hỗ trợ', uid2);
  return { ok: true };
}

/* ---------- 5. SƠ ĐỒ CHỖ NGỒI & MÃ ĐỀ GẮN VỚI CHỖ (4 x 5 x 2) ---------- */
/** Quy ước số chỗ cố định theo dãy (1..40 với phòng chuẩn 4×5×2):
 *  Dãy 1: 1-10, Dãy 2: 11-20, Dãy 3: 21-30, Dãy 4: 31-40 (từ bàn đầu xuống, trái sang phải). */
export function seatNoOf(d, r, k, rowsN, spd) {
  return d * (rowsN * spd) + r * spd + k + 1;
}
export function seatCoord(seatNo, rowsN, spd) {
  const perAisle = rowsN * spd;
  const d = Math.floor((seatNo - 1) / perAisle);
  const rem = (seatNo - 1) % perAisle;
  const r = Math.floor(rem / spd);
  const k = rem % spd;
  return { d, r, k, c: d * spd + k };
}

/** Mã đề gắn với VỊ TRÍ CHỖ NGỒI (không gắn với học sinh).
 *  4 mã: tiling 2x2 [(r%2)*2 + (c%2)] đảm bảo cùng bàn, trước-sau, qua lối đi, và cả đường chéo đều khác mã. */
export function variantForSeat(seatNo, rowsN, spd, variants) {
  if (!variants || !variants.length) return '';
  const { r, c } = seatCoord(seatNo, rowsN, spd);
  if (variants.length === 4) return variants[(r % 2) * 2 + (c % 2)];
  if (variants.length === 3) return variants[(r * 2 + c) % 3];
  if (variants.length === 2) return variants[(r + c) % 2];
  return variants[(r * 2 + c) % variants.length];
}

/** Phát hiện tất cả ghế có mã đề trùng với ghế kề (cùng bàn, qua lối đi, trước/sau). */
export function findVariantConflicts(room, seats) {
  const rowsN = Number(room.rows_n) || 5, spd = Number(room.seats_per_desk) || 2;
  const grid = new Map();
  for (const s of seats) {
    if (!s.seat_no || !s.variant_code) continue;
    const { r, c } = seatCoord(Number(s.seat_no), rowsN, spd);
    grid.set(`${r}:${c}`, { seat_no: Number(s.seat_no), v: String(s.variant_code) });
  }
  const bad = new Set();
  for (const [k, cur] of grid) {
    const [r, c] = k.split(':').map(Number);
    for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const nb = grid.get(`${r + dr}:${c + dc}`);
      if (nb && nb.v === cur.v) { bad.add(cur.seat_no); bad.add(nb.seat_no); }
    }
  }
  return [...bad].sort((a, b) => a - b);
}

/** Chọn danh sách số ghế tối ưu cho `count` học sinh:
 *  - Ưu tiên mỗi bàn 1 em trước (≤20 em -> 100% ngồi đơn).
 *  - Nếu thừa (> số bàn khả dụng), xếp ngồi đôi từ bàn đầu (r=0) xuống (vd 24 em = 16 bàn đơn + 4 bàn đầu đôi).
 *  - Sau khi chốt tập ghế sử dụng, trả về thứ tự ghế theo pattern ('snake' chữ S, 'row' hàng ngang, 'column', 'random', 'interleave'). */
export function selectSeatsForRoom(room, count, lockedSeats = new Set(), pattern = 'snake') {
  const rowsN = Number(room.rows_n) || 5, colsN = Number(room.cols_n) || 4, spd = Number(room.seats_per_desk) || 2;
  const maxGrid = rowsN * colsN * spd;
  const cap = Math.min(Number(room.capacity || maxGrid), maxGrid);
  const broken = brokenSeatSet(room);
  const need = Math.max(0, count);
  if (!need) return [];

  // Danh sách các ghế còn trống trên từng bàn (d, r)
  const deskAvail = (d, r) => {
    const arr = [];
    for (let k = 0; k < spd; k++) {
      const no = seatNoOf(d, r, k, rowsN, spd);
      if (no <= cap && !broken.has(no) && !lockedSeats.has(no)) arr.push(no);
    }
    return arr;
  };

  // Thứ tự duyệt bàn để chọn ghế đầu tiên (1 em/bàn) theo pattern
  const deskOrder = [];
  if (pattern === 'row') {
    for (let r = 0; r < rowsN; r++) for (let d = 0; d < colsN; d++) deskOrder.push([d, r]);
  } else if (pattern === 'column') {
    for (let d = 0; d < colsN; d++) for (let r = 0; r < rowsN; r++) deskOrder.push([d, r]);
  } else {
    // 'snake', 'random', 'interleave': dãy 1 trên xuống, dãy 2 dưới lên...
    for (let d = 0; d < colsN; d++) {
      for (let step = 0; step < rowsN; step++) deskOrder.push([d, d % 2 === 0 ? step : rowsN - 1 - step]);
    }
  }

  const chosen = new Set();
  // Bước 1: mỗi bàn tối đa 1 ghế (ưu tiên bàn chưa có ghế khóa)
  const lockedDesk = new Set();
  for (const sno of lockedSeats) {
    const { d, r } = seatCoord(sno, rowsN, spd);
    lockedDesk.add(`${d}:${r}`);
  }
  for (const [d, r] of deskOrder) {
    if (chosen.size >= need) break;
    if (lockedDesk.has(`${d}:${r}`)) continue;
    const av = deskAvail(d, r);
    if (av.length) chosen.add(av[0]);
  }
  // Bước 2: nếu còn thừa -> ngồi đôi (hoặc 3,4) từ bàn đầu (r=0) xuống, trái sang phải
  for (let round = 0; round < spd && chosen.size < need; round++) {
    for (let r = 0; r < rowsN && chosen.size < need; r++) {
      for (let d = 0; d < colsN && chosen.size < need; d++) {
        for (const no of deskAvail(d, r)) {
          if (!chosen.has(no)) { chosen.add(no); break; }
        }
      }
    }
  }

  // Bước 3: sắp thứ tự các ghế đã chọn theo pattern để gán SBD mượt mà
  const ordered = [];
  if (pattern === 'row') {
    for (let r = 0; r < rowsN; r++) for (let d = 0; d < colsN; d++) for (let k = 0; k < spd; k++) {
      const no = seatNoOf(d, r, k, rowsN, spd);
      if (chosen.has(no)) ordered.push(no);
    }
  } else if (pattern === 'column') {
    for (let d = 0; d < colsN; d++) for (let r = 0; r < rowsN; r++) for (let k = 0; k < spd; k++) {
      const no = seatNoOf(d, r, k, rowsN, spd);
      if (chosen.has(no)) ordered.push(no);
    }
  } else {
    // 'snake', 'random', 'interleave'
    for (let d = 0; d < colsN; d++) {
      for (let step = 0; step < rowsN; step++) {
        const r = d % 2 === 0 ? step : rowsN - 1 - step;
        for (let k = 0; k < spd; k++) {
          const no = seatNoOf(d, r, k, rowsN, spd);
          if (chosen.has(no)) ordered.push(no);
        }
      }
    }
  }
  return ordered;
}

export function setSeatingMode(u, d) {
  const term = termOf(u, d.term_id);
  const mode = d.seating_mode === 'per_session' ? 'per_session' : 'shared';
  run('UPDATE exam_terms SET seating_mode=?,updated=? WHERE id=?', mode, now(), term.id);
  auditTerm(term.id, u, 'đổi chế độ sơ đồ', mode);
  return { seating_mode: mode };
}

function ensureSessionSeatCopy(termId, sessionId, roomId) {
  if (!sessionId) return;
  const has = one('SELECT 1 FROM exam_term_room_students WHERE term_id=? AND session_id=? AND room_id=?', termId, sessionId, roomId);
  if (has) return;
  // Sao chép danh sách phân phòng gốc sang sơ đồ riêng của buổi thi này
  const base = all("SELECT user_id, seat_no, variant_code, locked FROM exam_term_room_students WHERE term_id=? AND session_id='' AND room_id=?", termId, roomId);
  tx(() => {
    for (const r of base) run('INSERT OR IGNORE INTO exam_term_room_students(term_id,session_id,room_id,user_id,seat_no,variant_code,locked) VALUES(?,?,?,?,?,?,?)', termId, sessionId, roomId, r.user_id, r.seat_no, r.variant_code || '', r.locked || 0);
  });
}

function attendanceSummary(seats) {
  let present = 0, absent = 0, late = 0, unmarked = 0;
  for (const s of seats) {
    if (s.attendance === 'present') present++;
    else if (s.attendance === 'absent') absent++;
    else if (s.attendance === 'late') late++;
    else unmarked++;
  }
  return { present, absent, late, unmarked, total: seats.length };
}

export function getSeating(u, d) {
  const term = termOf(u, d.term_id);
  const room = one('SELECT * FROM exam_term_rooms WHERE id=? AND term_id=?', String(d.room_id || ''), term.id);
  if (!room) DENY();
  const sid = term.seating_mode === 'per_session' ? String(d.session_id || '') : '';
  if (sid) ensureSessionSeatCopy(term.id, sid, room.id);
  const rows = all(`SELECT rs.user_id, rs.seat_no, rs.variant_code, rs.locked, rs.attendance, rs.att_note,
    ts.sbd, u.name, c.name class_name
    FROM exam_term_room_students rs
    JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
    JOIN users u ON u.id=rs.user_id
    LEFT JOIN classes c ON c.id=ts.class_id
    WHERE rs.term_id=? AND rs.session_id=? AND rs.room_id=?
    ORDER BY coalesce(rs.seat_no, 9999), ts.sbd, u.name`, term.id, sid, room.id);
  const uCap = usableCap(room);
  const overCapacity = Math.max(0, rows.length - uCap);
  const variantConflictSeats = findVariantConflicts(room, rows);
  return {
    term: hydrateTerm(term),
    session_id: sid,
    room: {
      ...room,
      broken_seats: J(room.broken_seats, []),
      broken_desks: J(room.broken_desks, []),
      door_pos: room.door_pos || 'left',
      desk_pos: room.desk_pos || 'right',
      ver: Number(room.ver) || 1,
      usable_capacity: uCap,
      is_support: !!room.is_support,
    },
    seats: rows.map(r => ({ ...r, locked: !!r.locked })),
    overCapacity,
    variantConflictSeats,
    attendanceCounts: attendanceSummary(rows),
  };
}

/** Xếp chỗ tự động theo 4 kiểu (snake/row/random/interleave) + mỗi bàn 1 em trước, thừa ngồi đôi từ bàn đầu xuống + mã đề gắn chỗ. */
export function autoArrangeSeats(u, d) {
  const term = termOf(u, d.term_id);
  if (term.status === 'published' && d.confirm_published !== true) {
    throw new E('Đợt thi đã công bố — xác nhận trước khi thay đổi sơ đồ chỗ ngồi.', 400, 'published_locked');
  }
  const room = one('SELECT * FROM exam_term_rooms WHERE id=? AND term_id=?', String(d.room_id || ''), term.id);
  if (!room) DENY();
  const sid = term.seating_mode === 'per_session' ? String(d.session_id || '') : '';
  if (sid) ensureSessionSeatCopy(term.id, sid, room.id);
  const pattern = ['snake', 'row', 'column', 'random', 'interleave'].includes(d.pattern) ? d.pattern : 'snake';
  const variants = (Array.isArray(d.variants) ? d.variants : String(d.variants || '').split(/[,\s;]+/)).map(x => String(x || '').trim()).filter(Boolean);

  const rowsN = Number(room.rows_n) || 5, spd = Number(room.seats_per_desk) || 2;
  const stus = all(`SELECT rs.user_id, rs.seat_no, rs.locked, ts.sbd, ts.sbd_num, ts.class_id, u.name
    FROM exam_term_room_students rs
    JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
    JOIN users u ON u.id=rs.user_id
    WHERE rs.term_id=? AND rs.session_id=? AND rs.room_id=?`, term.id, sid, room.id);

  const uCap = usableCap(room);
  const overCapacity = Math.max(0, stus.length - uCap);
  const lockedSeats = new Set(stus.filter(s => s.locked && s.seat_no).map(s => Number(s.seat_no)));
  const freeStus = stus.filter(s => !(s.locked && s.seat_no));
  const seatOrder = selectSeatsForRoom(room, freeStus.length, lockedSeats, pattern);

  // Sắp xếp danh sách học sinh tự do
  if (pattern === 'random') {
    for (let i = freeStus.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [freeStus[i], freeStus[j]] = [freeStus[j], freeStus[i]]; }
  } else if (pattern === 'interleave') {
    const groups = new Map();
    for (const s of freeStus) { const k = s.class_id || 'none'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
    for (const g of groups.values()) g.sort((a, b) => (a.sbd_num ?? 999999) - (b.sbd_num ?? 999999) || compareViName(a.name, b.name));
    const lists = [...groups.values()].sort((a, b) => b.length - a.length);
    freeStus.length = 0;
    let idx = 0, more = true;
    while (more) { more = false; for (const g of lists) if (idx < g.length) { freeStus.push(g[idx]); more = true; } idx++; }
  } else {
    freeStus.sort((a, b) => (a.sbd_num ?? 999999) - (b.sbd_num ?? 999999) || String(a.sbd || '').localeCompare(String(b.sbd || '')) || compareViName(a.name, b.name));
  }

  const seatToUser = new Map();
  for (const s of stus) if (s.locked && s.seat_no) seatToUser.set(Number(s.seat_no), s.user_id);
  for (let i = 0; i < freeStus.length && i < seatOrder.length; i++) seatToUser.set(seatOrder[i], freeStus[i].user_id);

  tx(() => {
    for (const s of freeStus) run('UPDATE exam_term_room_students SET seat_no=NULL,variant_code=? WHERE term_id=? AND session_id=? AND room_id=? AND user_id=?', '', term.id, sid, room.id, s.user_id);
    for (const [no, uid2] of seatToUser) {
      const vc = variantForSeat(no, rowsN, spd, variants);
      run('UPDATE exam_term_room_students SET seat_no=?,variant_code=? WHERE term_id=? AND session_id=? AND room_id=? AND user_id=?', no, vc, term.id, sid, room.id, uid2);
    }
    run('UPDATE exam_term_rooms SET ver=coalesce(ver,1)+1, updated=? WHERE id=?', now(), room.id);
  });

  const out = getSeating(u, { term_id: term.id, room_id: room.id, session_id: sid });
  let variantWarning = '';
  if (variants.length && out.variantConflictSeats.length) {
    variantWarning = `Cảnh báo: có ${out.variantConflictSeats.length} chỗ trùng mã đề với chỗ ngồi cạnh/trước sau (cần đủ 4 mã đề).`;
  } else if (variants.length === 1) {
    variantWarning = 'Chỉ có 1 mã đề — không thể tránh trùng mã giữa các em ngồi cạnh nhau.';
  } else if (variants.length > 0 && variants.length < 4 && stus.length > 1) {
    variantWarning = `Đang dùng ${variants.length} mã đề (khuyên dùng 4 mã để tách cả hàng chéo).`;
  }
  const capacityWarning = overCapacity > 0 ? `Phòng quá sức chứa: thừa ${overCapacity} học sinh so với ${uCap} chỗ khả dụng.` : '';
  auditTerm(term.id, u, 'xếp chỗ ngồi', `${room.name} (${pattern}${variants.length ? ', mã ' + variants.join('/') : ''})`);
  return { ...out, variantWarning, capacityWarning };
}

/** Đổi chỗ ngồi: MÃ ĐỀ GẮN VỚI CHỖ (không đổi mã đề của ghế), hỗ trợ chống ghi đè đồng thời (ver). */
export function swapSeats(u, d) {
  const term = termOf(u, d.term_id);
  if (term.status === 'published' && d.confirm_published !== true) {
    throw new E('Đợt thi đã công bố — xác nhận trước khi đổi chỗ.', 400, 'published_locked');
  }
  const room = one('SELECT * FROM exam_term_rooms WHERE id=? AND term_id=?', String(d.room_id || ''), term.id);
  if (!room) DENY();
  if (d.ver != null && Number(d.ver) !== Number(room.ver || 1)) {
    throw new E('Sơ đồ vừa được người khác thay đổi. Vui lòng tải lại trước khi đổi chỗ.', 409, 'seat_conflict');
  }
  const sid = term.seating_mode === 'per_session' ? String(d.session_id || '') : '';
  if (sid) ensureSessionSeatCopy(term.id, sid, room.id);
  const a = Number(d.seat_a), b = Number(d.seat_b);
  const rowsN = Number(room.rows_n) || 5, colsN = Number(room.cols_n) || 4, spd = Number(room.seats_per_desk) || 2;
  const maxGrid = rowsN * colsN * spd;
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < 1 || a > maxGrid || b > maxGrid || a === b) throw new E('Số chỗ không hợp lệ.');
  const broken = brokenSeatSet(room);
  if (broken.has(a) || broken.has(b)) throw new E('Không thể xếp học sinh vào chỗ/bàn hỏng.');
  const ra = one('SELECT user_id, variant_code, locked FROM exam_term_room_students WHERE term_id=? AND session_id=? AND room_id=? AND seat_no=?', term.id, sid, room.id, a);
  const rb = one('SELECT user_id, variant_code, locked FROM exam_term_room_students WHERE term_id=? AND session_id=? AND room_id=? AND seat_no=?', term.id, sid, room.id, b);
  if (ra?.locked || rb?.locked) throw new E('Chỗ ngồi đã khóa — mở khóa trước khi đổi chỗ.');
  if (!ra && !rb) throw new E('Cả hai chỗ đều đang trống.');

  // Mã đề gắn với chỗ: nếu đổi 2 em -> mỗi em nhận mã đề của chỗ đích; nếu chuyển sang chỗ trống -> tính mã đề theo chỗ đích
  let varForA = ra?.variant_code || '';
  let varForB = rb?.variant_code || '';
  if (!ra || !rb) {
    const roomVars = [...new Set(all("SELECT variant_code FROM exam_term_room_students WHERE term_id=? AND session_id=? AND room_id=? AND variant_code<>''", term.id, sid, room.id).map(x => x.variant_code))].sort();
    if (!rb && roomVars.length) varForB = variantForSeat(b, rowsN, spd, roomVars);
    if (!ra && roomVars.length) varForA = variantForSeat(a, rowsN, spd, roomVars);
  }
  tx(() => {
    if (ra) run('UPDATE exam_term_room_students SET seat_no=?,variant_code=? WHERE term_id=? AND session_id=? AND room_id=? AND user_id=?', b, varForB, term.id, sid, room.id, ra.user_id);
    if (rb) run('UPDATE exam_term_room_students SET seat_no=?,variant_code=? WHERE term_id=? AND session_id=? AND room_id=? AND user_id=?', a, varForA, term.id, sid, room.id, rb.user_id);
    run('UPDATE exam_term_rooms SET ver=coalesce(ver,1)+1, updated=? WHERE id=?', now(), room.id);
  });
  auditTerm(term.id, u, 'đổi chỗ ngồi', `${room.name}: chỗ ${a} ↔ ${b}`);
  return { swapped: [a, b], ...getSeating(u, { term_id: term.id, room_id: room.id, session_id: sid }) };
}

export function toggleSeatLock(u, d) {
  const term = termOf(u, d.term_id);
  const room = one('SELECT * FROM exam_term_rooms WHERE id=? AND term_id=?', String(d.room_id || ''), term.id);
  if (!room) DENY();
  const sid = term.seating_mode === 'per_session' ? String(d.session_id || '') : '';
  const locked = d.locked ? 1 : 0;
  run('UPDATE exam_term_room_students SET locked=? WHERE term_id=? AND session_id=? AND room_id=? AND user_id=?', locked, term.id, sid, room.id, String(d.user_id || ''));
  return { locked: !!locked };
}

export function exportTermRoomsXlsx(u, termId) {
  const data = listTermRooms(u, { term_id: termId });
  const rows = [];
  for (const r of data.rooms) {
    for (const s of r.students) {
      rows.push([r.name, r.location || '', s.seat_no ?? '', s.sbd || '', s.name, s.class_name || '', s.variant_code || '', r.proctor1_name || '', r.proctor2_name || '']);
    }
  }
  const buf = xlsxBuffer({
    name: 'Phong thi',
    header: ['Phòng thi', 'Địa điểm', 'Số chỗ', 'Số báo danh', 'Họ và tên', 'Lớp', 'Mã đề', 'Giám thị 1', 'Giám thị 2'],
    widths: [14, 16, 10, 14, 24, 14, 10, 20, 20],
    rows,
  });
  return { filename: `edumax-phong-thi-${data.term.id.slice(0, 6)}.xlsx`, xlsx: buf.toString('base64') };
}

/* ---------- 6. CÔNG BỐ, KIỂM TRA TRƯỚC CÔNG BỐ, ĐIỂM DANH & GIÁM THỊ (Đợt 3) ---------- */

/** Kiểm tra trước khi công bố: thiếu SBD, chưa có phòng, trùng chỗ, phòng quá tải, phòng thiếu giám thị. */
export function prePublishCheck(u, d) {
  const term = termOf(u, d.term_id);
  const students = all('SELECT user_id, sbd FROM exam_term_students WHERE term_id=? AND removed=0', term.id);
  const rooms = all('SELECT * FROM exam_term_rooms WHERE term_id=? ORDER BY pos, name', term.id);
  const inRoom = all("SELECT room_id, user_id, seat_no FROM exam_term_room_students WHERE term_id=? AND session_id=''", term.id);
  const sessions = all('SELECT id FROM exam_term_sessions WHERE term_id=?', term.id);
  const missingSbd = students.filter(s => !s.sbd).length;
  const inRoomIds = new Set(inRoom.map(r => r.user_id));
  const missingRoom = students.filter(s => !inRoomIds.has(s.user_id)).length;
  // Kiểm trùng chỗ trong cùng phòng
  const seenSeat = new Set();
  let dupSeats = 0;
  for (const r of inRoom) {
    if (r.seat_no == null) continue;
    const k = `${r.room_id}:${r.seat_no}`;
    if (seenSeat.has(k)) dupSeats++; else seenSeat.add(k);
  }
  const overloadedRooms = [];
  const missingProctors = [];
  for (const rm of rooms) {
    const cnt = inRoom.filter(x => x.room_id === rm.id).length;
    if (cnt > usableCap(rm)) overloadedRooms.push(`${rm.name} (${cnt}/${usableCap(rm)})`);
    if (cnt > 0 && !rm.proctor1_id && !rm.proctor2_id) missingProctors.push(rm.name);
  }
  const issues = [];
  if (!students.length) issues.push('Đợt thi chưa có học sinh nào.');
  if (!sessions.length) issues.push('Chưa có buổi thi nào trong lịch.');
  if (missingSbd) issues.push(`Còn ${missingSbd} học sinh chưa có số báo danh.`);
  if (missingRoom) issues.push(`Còn ${missingRoom} học sinh chưa được xếp phòng.`);
  if (dupSeats) issues.push(`Có ${dupSeats} vị trí bị trùng chỗ ngồi.`);
  if (overloadedRooms.length) issues.push(`Phòng quá tải: ${overloadedRooms.join(', ')}.`);
  if (missingProctors.length) issues.push(`Phòng chưa phân giám thị: ${missingProctors.join(', ')}.`);
  return {
    ok: issues.length === 0,
    totalStudents: students.length,
    missingSbd,
    missingRoom,
    dupSeats,
    overloadedRooms,
    missingProctors,
    issues,
  };
}

/** Công bố đợt thi: khóa SBD, chuyển trạng thái 'published'. CHỈ gửi thông báo khi send_notify === true. */
export function publishExamTerm(u, d) {
  const term = termOf(u, d.term_id);
  const t = now();
  run("UPDATE exam_terms SET status='published',sbd_locked=1,published_at=coalesce(published_at,?),updated=? WHERE id=?", t, t, term.id);
  let notified = 0;
  if (d.send_notify === true) {
    const stus = all('SELECT user_id, sbd FROM exam_term_students WHERE term_id=? AND removed=0', term.id);
    for (const s of stus) {
      const r = notify(s.user_id, 'exam', `Đã công bố lịch thi: ${term.title}`, `Em đã có lịch thi và số báo danh${s.sbd ? ' (' + s.sbd + ')' : ''}. Mở mục "Lịch thi của tôi" để xem chi tiết.`, `exampub:${term.id}:${s.user_id}`);
      if (r?.changes === 1) notified++;
    }
  }
  auditTerm(term.id, u, 'công bố đợt thi', d.send_notify ? `đã gửi thông báo cho ${notified} em` : 'không gửi thông báo');
  return { status: 'published', notified, term: hydrateTerm(one('SELECT * FROM exam_terms WHERE id=?', term.id)) };
}

/** Gửi thông báo thay đổi (phòng/giờ) cho danh sách học sinh bị ảnh hưởng — chỉ khi giáo viên bấm gửi. */
export function notifyTermChange(u, d) {
  const term = termOf(u, d.term_id);
  const msg = String(d.message || '').trim().slice(0, 400);
  if (!msg) throw new E('Nhập nội dung thông báo thay đổi.');
  const ids = [...new Set((Array.isArray(d.user_ids) ? d.user_ids : []).map(String).filter(Boolean))].slice(0, 500);
  const validIds = new Set(all('SELECT user_id FROM exam_term_students WHERE term_id=? AND removed=0', term.id).map(r => r.user_id));
  const batchRef = `examchg:${term.id}:${now()}`;
  let sent = 0;
  for (const uid2 of ids) {
    if (!validIds.has(uid2)) continue;
    const r = notify(uid2, 'exam', `Cập nhật lịch thi: ${term.title}`, msg, `${batchRef}:${uid2}`);
    if (r?.changes === 1) sent++;
  }
  auditTerm(term.id, u, 'gửi thông báo thay đổi', `${sent} học sinh: ${msg.slice(0, 120)}`);
  return { sent };
}

/** Giám thị chỉ xem được phòng mình được phân (quản trị / chủ đợt xem toàn bộ). */
function canProctorRoom(u, termId, roomId) {
  if (!isTeacher(u)) DENY();
  const term = one('SELECT * FROM exam_terms WHERE id=?', String(termId || ''));
  const room = one('SELECT * FROM exam_term_rooms WHERE id=? AND term_id=?', String(roomId || ''), String(termId || ''));
  if (!term || !room) DENY();
  if (adm(u) || term.owner === u.id || room.proctor1_id === u.id || room.proctor2_id === u.id) return { term, room };
  DENY();
}

export function myProctorRooms(u) {
  if (!isTeacher(u)) DENY();
  const rooms = adm(u)
    ? all(`SELECT r.*, t.title term_title, t.status term_status, t.seating_mode FROM exam_term_rooms r JOIN exam_terms t ON t.id=r.term_id ORDER BY t.created DESC, r.pos, r.name`)
    : all(`SELECT r.*, t.title term_title, t.status term_status, t.seating_mode FROM exam_term_rooms r JOIN exam_terms t ON t.id=r.term_id WHERE t.owner=? OR r.proctor1_id=? OR r.proctor2_id=? ORDER BY t.created DESC, r.pos, r.name`, u.id, u.id, u.id);
  return rooms.map(r => {
    const cnt = one("SELECT count(*) n FROM exam_term_room_students WHERE term_id=? AND session_id='' AND room_id=?", r.term_id, r.id).n;
    const p1 = r.proctor1_id ? one('SELECT name FROM users WHERE id=?', r.proctor1_id)?.name || '' : '';
    const p2 = r.proctor2_id ? one('SELECT name FROM users WHERE id=?', r.proctor2_id)?.name || '' : '';
    const sessions = all('SELECT id, subject_name, exam_date, arrive_time, start_time, duration_min FROM exam_term_sessions WHERE term_id=? ORDER BY exam_date, start_time', r.term_id);
    return { id: r.id, term_id: r.term_id, term_title: r.term_title, term_status: r.term_status, seating_mode: r.seating_mode, name: r.name, location: r.location, capacity: r.capacity, usable_capacity: usableCap(r), student_count: cnt, proctor1_name: p1, proctor2_name: p2, sessions };
  });
}

export function proctorRoomSeating(u, d) {
  const { term, room } = canProctorRoom(u, d.term_id, d.room_id);
  const sid = term.seating_mode === 'per_session' ? String(d.session_id || '') : '';
  if (sid) ensureSessionSeatCopy(term.id, sid, room.id);
  const rows = all(`SELECT rs.user_id, rs.seat_no, rs.variant_code, rs.locked, rs.attendance, rs.att_note, rs.att_at,
    ts.sbd, u.name, c.name class_name
    FROM exam_term_room_students rs
    JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
    JOIN users u ON u.id=rs.user_id
    LEFT JOIN classes c ON c.id=ts.class_id
    WHERE rs.term_id=? AND rs.session_id=? AND rs.room_id=?
    ORDER BY coalesce(rs.seat_no, 9999), ts.sbd, u.name`, term.id, sid, room.id);
  return {
    term: { id: term.id, title: term.title, status: term.status, seating_mode: term.seating_mode },
    session_id: sid,
    room: {
      ...room,
      broken_seats: J(room.broken_seats, []),
      broken_desks: J(room.broken_desks, []),
      door_pos: room.door_pos || 'left',
      desk_pos: room.desk_pos || 'right',
      ver: Number(room.ver) || 1,
      usable_capacity: usableCap(room),
    },
    seats: rows,
    attendanceCounts: attendanceSummary(rows),
  };
}

export function markExamAttendance(u, d) {
  const { term, room } = canProctorRoom(u, d.term_id, d.room_id);
  const sid = term.seating_mode === 'per_session' ? String(d.session_id || '') : '';
  if (sid) ensureSessionSeatCopy(term.id, sid, room.id);
  const uid2 = String(d.user_id || '');
  const status = ['', 'present', 'absent', 'late'].includes(String(d.status || '')) ? String(d.status || '') : 'present';
  const note = String(d.note || '').trim().slice(0, 200);
  const ex = one('SELECT user_id FROM exam_term_room_students WHERE term_id=? AND session_id=? AND room_id=? AND user_id=?', term.id, sid, room.id, uid2);
  if (!ex) DENY();
  run('UPDATE exam_term_room_students SET attendance=?,att_note=?,att_at=?,att_by=? WHERE term_id=? AND session_id=? AND room_id=? AND user_id=?',
    status, note, now(), u.id, term.id, sid, room.id, uid2);
  return { ok: true, user_id: uid2, attendance: status, att_note: note };
}

/* ---------- 7. MÀN HÌNH HỌC SINH ("Lịch thi của tôi") — BẢO MẬT TUYỆT ĐỐI ---------- */
/** Học sinh CHỈ nhận được đợt thi ĐÃ CÔNG BỐ có tên CHÍNH MÌNH, kèm SBD, buổi thi
 *  và cấu trúc lưới phòng (CHỈ tô chỗ của em đó — tuyệt đối không gửi tên/SBD bạn khác). */
export function studentExamOverview(u) {
  if (u.role !== 'student') return { terms: [] };
  const myTerms = all(`SELECT t.id, t.title, t.school_year, t.start_date, t.end_date, ts.sbd, ts.class_id, c.name class_name, c.grade
    FROM exam_terms t
    JOIN exam_term_students ts ON ts.term_id=t.id AND ts.user_id=? AND ts.removed=0
    LEFT JOIN classes c ON c.id=ts.class_id
    WHERE t.status='published'
    ORDER BY t.start_date ASC, t.created DESC`, u.id);
  return {
    student_name: u.name,
    terms: myTerms.map(t => {
      const sessions = all(`SELECT id, subject_name, grade, exam_date, arrive_time, start_time, duration_min, mode, contest_id, notes
        FROM exam_term_sessions WHERE term_id=? AND (grade IS NULL OR grade=?)
        ORDER BY exam_date ASC, start_time ASC`, t.id, t.grade ?? -1);
      const seat = one(`SELECT rs.seat_no, rs.variant_code, r.name room_name, r.location, r.rows_n, r.cols_n, r.seats_per_desk, r.broken_seats, r.broken_desks, r.door_pos, r.desk_pos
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
        room_grid: seat ? {
          rows_n: seat.rows_n, cols_n: seat.cols_n, seats_per_desk: seat.seats_per_desk,
          broken_seats: J(seat.broken_seats, []), broken_desks: J(seat.broken_desks, []),
          door_pos: seat.door_pos || 'left', desk_pos: seat.desk_pos || 'right',
        } : null,
        sessions,
      };
    }),
  };
}
