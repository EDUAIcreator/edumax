/* ================= Danh mục "Thi" — Đợt thi, Lịch thi, Số báo danh =================
 * Module độc lập cho quy trình tổ chức thi tập trung (Đợt 1: Đợt thi, Lịch thi,
 * Số báo danh; nền tảng bảng sẵn sàng cho Đợt 2 Phòng thi/Sơ đồ/In và Đợt 3
 * Màn hình học sinh/Điểm danh/Lịch giám thị).
 * - Không chạm bảng lịch thi cũ (sched_sessions): dữ liệu cũ được giữ nguyên.
 * - Phân quyền chặt ở máy chủ: quản trị làm toàn bộ; giáo viên chỉ tạo/sửa đợt
 *   cho lớp mình dạy; học sinh chỉ xem thông tin của CHÍNH MÌNH khi đợt Đã công bố. */
import { randomBytes, createHash } from 'node:crypto';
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
run(`CREATE TABLE IF NOT EXISTS exam_seating_meta(
  term_id TEXT NOT NULL REFERENCES exam_terms(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL DEFAULT '',
  room_id TEXT NOT NULL REFERENCES exam_term_rooms(id) ON DELETE CASCADE,
  pattern_used TEXT NOT NULL DEFAULT '',
  variants_used TEXT NOT NULL DEFAULT '',
  updated INTEGER NOT NULL,
  PRIMARY KEY(term_id, session_id, room_id)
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
run(`CREATE TABLE IF NOT EXISTS exam_sbd_versions(
  id TEXT PRIMARY KEY,
  term_id TEXT NOT NULL REFERENCES exam_terms(id) ON DELETE CASCADE,
  ver_no INTEGER NOT NULL,
  shuffle_code TEXT DEFAULT '',
  order_mode TEXT DEFAULT 'name_az',
  format_mode TEXT DEFAULT 'custom',
  summary TEXT DEFAULT '',
  snapshot TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_name TEXT DEFAULT '',
  created_at INTEGER NOT NULL
)`);
/* --- Migration cột nâng cấp Sơ đồ chỗ ngồi & Số báo danh v2 --- */
for (const [tbl, col, def] of [
  ['exam_rooms_catalog', 'door_pos', "TEXT DEFAULT 'left'"],
  ['exam_rooms_catalog', 'desk_pos', "TEXT DEFAULT 'right'"],
  ['exam_rooms_catalog', 'broken_desks', "TEXT DEFAULT '[]'"],
  ['exam_term_rooms', 'door_pos', "TEXT DEFAULT 'left'"],
  ['exam_term_rooms', 'desk_pos', "TEXT DEFAULT 'right'"],
  ['exam_term_rooms', 'broken_desks', "TEXT DEFAULT '[]'"],
  ['exam_term_rooms', 'ver', 'INTEGER DEFAULT 1'],
  ['exam_terms', 'sbd_ver', 'INTEGER DEFAULT 1'],
  ['exam_terms', 'sbd_step', 'INTEGER DEFAULT 1'],
  ['exam_terms', 'sbd_suffix', "TEXT DEFAULT ''"],
  ['exam_terms', 'sbd_printed', 'INTEGER DEFAULT 0'],
  ['exam_term_students', 'sbd_pin', 'INTEGER DEFAULT 0'],
  ['exam_term_students', 'prev_sbd', "TEXT DEFAULT ''"],
  ['exam_term_sessions', 'scope', "TEXT NOT NULL DEFAULT 'common'"],
  ['exam_term_sessions', 'class_ids', "TEXT NOT NULL DEFAULT '[]'"],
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

/* ---------- Nối phòng với đúng buổi thi theo lớp dự thi ---------- */
export function roomSessionLinks(termId) {
  const rooms = all('SELECT * FROM exam_term_rooms WHERE term_id=? ORDER BY pos, name', termId);
  const sessions = all('SELECT * FROM exam_term_sessions WHERE term_id=? ORDER BY exam_date, start_time', termId);
  const baseRows = all(`SELECT rs.room_id, ts.class_id, c.grade
    FROM exam_term_room_students rs
    JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
    LEFT JOIN classes c ON c.id=ts.class_id
    WHERE rs.term_id=? AND rs.session_id=''`, termId);
  const existingSessPairs = new Set(
    all("SELECT DISTINCT room_id, session_id FROM exam_term_room_students WHERE term_id=? AND session_id<>''", termId)
      .map(r => `${r.room_id}|${r.session_id}`)
  );
  const roomClassMap = new Map(rooms.map(r => [r.id, new Set()]));
  const roomGradeMap = new Map(rooms.map(r => [r.id, new Set()]));
  for (const r of baseRows) {
    if (r.class_id && roomClassMap.has(r.room_id)) roomClassMap.get(r.room_id).add(String(r.class_id));
    if (r.grade != null && roomGradeMap.has(r.room_id)) roomGradeMap.get(r.room_id).add(Number(r.grade));
  }
  const roomSessionsMap = {};
  const sessionRoomsMap = {};
  for (const r of rooms) roomSessionsMap[r.id] = [];
  for (const s of sessions) sessionRoomsMap[s.id] = [];

  for (const s of sessions) {
    const scope = s.scope === 'class' ? 'class' : 'common';
    const sCls = new Set(J(s.class_ids, []).map(String));
    for (const r of rooms) {
      let match = false;
      if (existingSessPairs.has(`${r.id}|${s.id}`)) {
        match = true;
      } else if (scope === 'class') {
        const rCls = roomClassMap.get(r.id);
        for (const cid of sCls) if (rCls?.has(cid)) { match = true; break; }
      } else {
        // Thi chung: mọi phòng trong đợt đều thi buổi này (nếu buổi giới hạn khối thì kiểm theo khối)
        const rGrd = roomGradeMap.get(r.id);
        match = !s.grade || !rGrd?.size || rGrd.has(Number(s.grade));
      }
      if (match) {
        roomSessionsMap[r.id].push(s.id);
        sessionRoomsMap[s.id].push(r.id);
      }
    }
  }
  return { roomSessionsMap, sessionRoomsMap, rooms, sessions, roomClassMap };
}

/* ---------- Tiến độ 5 bước của một đợt thi ---------- */
export function termSteps(termId) {
  const termRow = one('SELECT seating_mode FROM exam_terms WHERE id=?', termId);
  const seatingMode = termRow?.seating_mode || 'shared';
  const students = all('SELECT user_id, sbd FROM exam_term_students WHERE term_id=? AND removed=0', termId);
  const sessions = all('SELECT id, scope, class_ids, grade FROM exam_term_sessions WHERE term_id=? ORDER BY exam_date, start_time', termId);
  const rooms = all('SELECT id, capacity FROM exam_term_rooms WHERE term_id=? ORDER BY pos, name', termId);
  const inRoom = all("SELECT DISTINCT user_id FROM exam_term_room_students WHERE term_id=? AND session_id=''", termId);
  const missingSbd = students.filter(s => !s.sbd).length;
  const totalCap = rooms.reduce((a, r) => a + (Number(r.capacity) || 0), 0);
  const missingRoom = Math.max(0, students.length - inRoom.length);

  // Bước 5: đếm chính xác theo từng phòng & buổi, tách riêng Chỗ ngồi và Mã đề
  let totalExpected = 0, seatedTotal = 0, codedTotal = 0;
  let firstMissingRoomId = '', firstMissingSessionId = '';

  if (seatingMode === 'per_session' && sessions.length && rooms.length) {
    const { roomSessionsMap } = roomSessionLinks(termId);
    const sessById = new Map(sessions.map(s => [s.id, s]));
    const baseByRoom = new Map();
    for (const r of all(`SELECT rs.room_id, rs.user_id, rs.seat_no, rs.variant_code, ts.class_id
      FROM exam_term_room_students rs
      JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
      WHERE rs.term_id=? AND rs.session_id=''`, termId)) {
      if (!baseByRoom.has(r.room_id)) baseByRoom.set(r.room_id, []);
      baseByRoom.get(r.room_id).push(r);
    }
    const perPair = new Map();
    for (const r of all(`SELECT rs.room_id, rs.session_id, rs.user_id, rs.seat_no, rs.variant_code
      FROM exam_term_room_students rs
      JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
      WHERE rs.term_id=? AND rs.session_id<>''`, termId)) {
      const k = `${r.room_id}|${r.session_id}`;
      if (!perPair.has(k)) perPair.set(k, []);
      perPair.get(k).push(r);
    }
    for (const rm of rooms) {
      const sids = roomSessionsMap[rm.id] || [];
      for (const sid of sids) {
        const sObj = sessById.get(sid);
        const sCls = sObj?.scope === 'class' ? new Set(J(sObj.class_ids, []).map(String)) : null;
        const k = `${rm.id}|${sid}`;
        let pairRows = perPair.get(k);
        if (!pairRows) {
          pairRows = (baseByRoom.get(rm.id) || []).filter(r => !sCls || (r.class_id && sCls.has(String(r.class_id))));
        }
        const exp = pairRows.length;
        const st = pairRows.filter(x => x.seat_no != null).length;
        const cd = pairRows.filter(x => x.seat_no != null && String(x.variant_code || '').trim() !== '').length;
        totalExpected += exp;
        seatedTotal += st;
        codedTotal += cd;
        if (!firstMissingRoomId && (st < exp || cd < exp)) {
          firstMissingRoomId = rm.id;
          firstMissingSessionId = sid;
        }
      }
    }
  } else {
    const baseAll = all(`SELECT rs.room_id, rs.user_id, rs.seat_no, rs.variant_code
      FROM exam_term_room_students rs
      JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
      WHERE rs.term_id=? AND rs.session_id=''`, termId);
    totalExpected = students.length;
    seatedTotal = baseAll.filter(x => x.seat_no != null).length;
    codedTotal = baseAll.filter(x => x.seat_no != null && String(x.variant_code || '').trim() !== '').length;
    for (const rm of rooms) {
      const rRows = baseAll.filter(x => x.room_id === rm.id);
      if (rRows.some(x => x.seat_no == null || !String(x.variant_code || '').trim())) {
        firstMissingRoomId = rm.id;
        break;
      }
    }
  }

  const missingSeat = Math.max(0, totalExpected - seatedTotal);
  const missingCode = Math.max(0, totalExpected - codedTotal);
  return [
    { key: 'students', ok: students.length > 0, count: students.length, missing: students.length ? 0 : 1 },
    { key: 'schedule', ok: sessions.length > 0, count: sessions.length, missing: sessions.length ? 0 : 1 },
    { key: 'sbd', ok: students.length > 0 && missingSbd === 0, count: students.length - missingSbd, missing: missingSbd },
    { key: 'rooms', ok: students.length > 0 && rooms.length > 0 && missingRoom === 0 && totalCap >= students.length, count: rooms.length, missing: missingRoom, shortSeats: Math.max(0, students.length - totalCap) },
    { key: 'seating', ok: totalExpected > 0 && missingSeat === 0 && missingCode === 0, count: seatedTotal, total: totalExpected, coded: codedTotal, missing: missingSeat, missingCode, firstMissingRoomId, firstMissingSessionId },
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
    sbd_step: Number(r.sbd_step) || 1,
    sbd_suffix: r.sbd_suffix || '',
    sbd_ver: Number(r.sbd_ver) || 1,
    sbd_printed: !!r.sbd_printed,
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
  const gradeSet = new Set((grades || []).map(Number).filter(n => n >= 1 && n <= 12));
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
  const grades = [...new Set((Array.isArray(d.grades) ? d.grades : []).map(Number).filter(g => g >= 1 && g <= 12))].sort((a, b) => a - b);
  const allowed = new Set(allowedClassIdsFor(u));
  const classIds = [...new Set((Array.isArray(d.class_ids) ? d.class_ids : []).map(String).filter(id => allowed.has(id)))];
  const startDate = IS_DATE(d.start_date) ? d.start_date : '';
  const endDate = IS_DATE(d.end_date) ? d.end_date : '';
  if (startDate && endDate && endDate < startDate) throw new E('Ngày kết thúc không được trước ngày bắt đầu.');
  const t = now();
  let id = d.id ? String(d.id) : null;
  let changed = true;
  tx(() => {
    if (id) {
      const cur = termOf(u, id);
      const status = ['draft', 'published', 'ended'].includes(d.status) ? d.status : cur.status;
      const locked = status === 'published' ? 1 : cur.sbd_locked;
      const pubAt = status === 'published' && !cur.published_at ? t : cur.published_at;
      const gradesJson = JSON.stringify(grades);
      const classIdsJson = JSON.stringify(classIds);
      const curGradesJson = JSON.stringify([...new Set(J(cur.grades, []).map(Number).filter(g => g >= 1 && g <= 12))].sort((a, b) => a - b));
      const curClassIdsJson = JSON.stringify([...new Set(J(cur.class_ids, []).map(String).filter(Boolean))]);
      const fieldsChanged = title !== (cur.title || '')
        || schoolYear !== (cur.school_year || '')
        || gradesJson !== curGradesJson
        || classIdsJson !== curClassIdsJson
        || startDate !== (cur.start_date || '')
        || endDate !== (cur.end_date || '')
        || status !== cur.status;
      const syncRes = d.sync_students !== false ? syncTermStudents(id, classIds, grades) : { added: 0 };
      if (fieldsChanged || syncRes.added > 0) {
        run('UPDATE exam_terms SET title=?,school_year=?,grades=?,class_ids=?,start_date=?,end_date=?,status=?,sbd_locked=?,published_at=?,updated=? WHERE id=?',
          title, schoolYear, gradesJson, classIdsJson, startDate, endDate, status, locked, pubAt, t, id);
        auditTerm(id, u, 'sửa đợt thi', `${title} (${status})`);
      } else {
        changed = false;
      }
    } else {
      id = uid();
      run('INSERT INTO exam_terms(id,title,school_year,grades,class_ids,start_date,end_date,status,owner,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
        id, title, schoolYear, JSON.stringify(grades), JSON.stringify(classIds), startDate, endDate, 'draft', u.id, t, t);
      syncTermStudents(id, classIds, grades);
      auditTerm(id, u, 'tạo đợt thi', title);
    }
  });
  return { ...hydrateTerm(one('SELECT * FROM exam_terms WHERE id=?', id)), unchanged: !changed };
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
  const rows = all(`SELECT ts.user_id, ts.class_id, ts.sbd, ts.sbd_num, ts.sbd_pin, ts.prev_sbd, ts.support_room, ts.support_note, ts.added_manual,
    u.name, u.username, u.dob, c.name class_name, c.grade,
    rs.seat_no, rm.name room_name
    FROM exam_term_students ts
    JOIN users u ON u.id=ts.user_id
    LEFT JOIN classes c ON c.id=ts.class_id
    LEFT JOIN exam_term_room_students rs ON rs.term_id=ts.term_id AND rs.session_id='' AND rs.user_id=ts.user_id
    LEFT JOIN exam_term_rooms rm ON rm.id=rs.room_id
    WHERE ts.term_id=? AND ts.removed=0`, term.id);
  rows.sort((a, b) => (Number(a.grade || 0) - Number(b.grade || 0)) || compareViName(a.name, b.name));
  const clsMap = new Map();
  for (const r of rows) {
    const cid = r.class_id || '__none__';
    if (!clsMap.has(cid)) clsMap.set(cid, { class_id: r.class_id || '', class_name: r.class_name || 'Khác', grade: r.grade ?? null, count: 0 });
    clsMap.get(cid).count++;
  }
  const hasRooms = !!one("SELECT 1 FROM exam_term_room_students WHERE term_id=? AND session_id='' LIMIT 1", term.id);
  const hasActivity = termHasActivity(term.id);
  return {
    term: hydrateTerm(term),
    class_counts: [...clsMap.values()].sort((a, b) => String(a.class_name).localeCompare(String(b.class_name), 'vi')),
    has_rooms: hasRooms,
    has_activity: hasActivity,
    students: rows.map(r => ({
      user_id: r.user_id,
      name: r.name,
      username: r.username,
      dob: r.dob || '',
      class_id: r.class_id,
      class_name: r.class_name || '',
      grade: r.grade ?? null,
      sbd: r.sbd || '',
      prev_sbd: r.prev_sbd || '',
      sbd_pin: !!r.sbd_pin,
      room_name: r.room_name || '',
      seat_no: r.seat_no ?? null,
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
  // Thêm em mới: nếu đã cấp SBD (hoặc SBD đã khóa) thì tự cấp số tiếp theo, không đánh lại cả danh sách!
  let nextSbd = ex?.sbd || null, nextNum = ex?.sbd_num ?? null;
  const anySbd = !!one('SELECT 1 FROM exam_term_students WHERE term_id=? AND removed=0 AND sbd IS NOT NULL LIMIT 1', term.id);
  if ((term.sbd_locked || anySbd) && !nextSbd) {
    const mx = one('SELECT max(sbd_num) m FROM exam_term_students WHERE term_id=? AND removed=0', term.id)?.m;
    const step = Math.max(1, Number(term.sbd_step) || 1);
    nextNum = (mx != null ? Number(mx) + step : Number(term.sbd_start || 1));
    nextSbd = formatSbd(term.sbd_prefix || '', nextNum, term.sbd_digits || 6, term.sbd_suffix || '');
  }
  const clsId = d.class_id || one("SELECT m.class_id FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.archived=0 LIMIT 1", target.id)?.class_id || null;
  if (ex) run('UPDATE exam_term_students SET removed=0,added_manual=1,class_id=coalesce(?,class_id),sbd=?,sbd_num=?,updated=? WHERE term_id=? AND user_id=?', clsId, nextSbd, nextNum, t, term.id, target.id);
  else run('INSERT INTO exam_term_students(term_id,user_id,class_id,sbd,sbd_num,added_manual,removed,updated) VALUES(?,?,?,?,?,1,0,?)', term.id, target.id, clsId, nextSbd, nextNum, t);
  auditTerm(term.id, u, 'thêm học sinh', `${target.name}${nextSbd ? ' (SBD ' + nextSbd + ')' : ''}`);
  return { added: true, sbd: nextSbd };
}

/* ---------- 2. LỊCH THI (Thi chung & Thi riêng theo lớp) & PHÁT HIỆN TRÙNG ---------- */
const overlap = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;

function sessionAppliesTo(sess, stu) {
  const sc = sess.scope === 'class' ? 'class' : 'common';
  if (sc === 'class') {
    const cids = Array.isArray(sess.class_ids) ? sess.class_ids : J(sess.class_ids, []);
    return !!stu.class_id && cids.includes(String(stu.class_id));
  }
  return sess.grade == null || Number(stu.grade) === Number(sess.grade);
}

export function detectConflicts(termId) {
  const sessions = all('SELECT * FROM exam_term_sessions WHERE term_id=? ORDER BY exam_date, start_time', termId);
  const students = all(`SELECT ts.user_id, ts.class_id, u.name, c.grade FROM exam_term_students ts JOIN users u ON u.id=ts.user_id LEFT JOIN classes c ON c.id=ts.class_id WHERE ts.term_id=? AND ts.removed=0`, termId);
  const conflicts = [];
  for (let i = 0; i < sessions.length; i++) {
    for (let j = i + 1; j < sessions.length; j++) {
      const a = sessions[i], b = sessions[j];
      if (a.exam_date !== b.exam_date) continue;
      const a1 = toMin(a.start_time), a2 = a1 + Number(a.duration_min || 60);
      const b1 = toMin(b.start_time), b2 = b1 + Number(b.duration_min || 60);
      if (!overlap(a1, a2, b1, b2)) continue;
      // Kiểm trùng học sinh thực tế: chỉ báo trùng khi có học sinh thuộc CẢ HAI buổi thi (hỗ trợ Thi chung + Thi riêng từng lớp)
      const affected = students.filter(s => sessionAppliesTo(a, s) && sessionAppliesTo(b, s));
      if (affected.length) {
        conflicts.push({
          kind: 'student',
          date: a.exam_date,
          sessions: [a.id, b.id],
          message: `Trùng giờ ${affected.length} học sinh: ${a.subject_name} (${a.start_time}) và ${b.subject_name} (${b.start_time}) ngày ${a.exam_date}.`,
          count: affected.length,
        });
      }
      // Kiểm trùng phòng chung (chỉ cảnh báo khi cả 2 buổi đều là Thi chung cùng khối hoặc cùng lớp)
      const rooms = all('SELECT id FROM exam_term_rooms WHERE term_id=?', termId);
      if (rooms.length && affected.length) {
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
  const clsMap = new Map(all('SELECT id, name FROM classes').map(c => [c.id, c.name]));
  const sessions = all(`SELECT s.*, c.title contest_title, c.open_at contest_open_at
    FROM exam_term_sessions s LEFT JOIN contests c ON c.id=s.contest_id
    WHERE s.term_id=? ORDER BY s.exam_date, s.start_time`, term.id).map(s => {
    const cids = J(s.class_ids, []);
    return {
      ...s,
      scope: s.scope === 'class' ? 'class' : 'common',
      class_ids: cids,
      class_names: cids.map(id => clsMap.get(id)).filter(Boolean),
    };
  });
  const links = roomSessionLinks(term.id);
  return {
    term: hydrateTerm(term),
    sessions,
    room_sessions: links.roomSessionsMap,
    session_rooms: links.sessionRoomsMap,
    conflicts: detectConflicts(term.id),
  };
}

const isOddExamTime = hhmm => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return false;
  const mins = Number(m[1]) * 60 + Number(m[2]);
  return mins < 6 * 60 || mins > 18 * 60;
};

export function saveTermSession(u, d) {
  const term = termOf(u, d.term_id);
  const subjectName = String(d.subject_name || '').trim();
  if (!subjectName || subjectName.length > 100) throw new E('Nhập tên môn thi.');
  const examDate = String(d.exam_date || '').trim();
  if (!IS_DATE(examDate)) throw new E('Ngày thi không hợp lệ (YYYY-MM-DD).');
  const arriveTime = String(d.arrive_time || '').trim();
  const startTime = String(d.start_time || '').trim();
  if (!IS_TIME(arriveTime) || !IS_TIME(startTime)) throw new E('Giờ có mặt / giờ làm bài phải dạng 24 giờ HH:MM (ví dụ 13:00).');
  if ((isOddExamTime(arriveTime) || isOddExamTime(startTime)) && d.confirm_odd_time !== true) {
    throw new E(`Giờ thi (${arriveTime} / ${startTime}) nằm ngoài khung 06:00–18:00. Hãy kiểm tra lại định dạng 24 giờ (ví dụ 13:00 thay vì 01:00) và xác nhận nếu đúng giờ này.`, 400, 'need_confirm_odd_time');
  }
  const duration = Math.max(5, Math.min(360, Number(d.duration_min) || 60));
  const mode = ['paper', 'lab', 'online'].includes(d.mode) ? d.mode : 'paper';
  const scope = d.scope === 'class' ? 'class' : 'common';
  const classIds = scope === 'class'
    ? [...new Set((Array.isArray(d.class_ids) ? d.class_ids : []).map(String).filter(Boolean))]
    : [];
  if (scope === 'class' && !classIds.length) throw new E('Chọn ít nhất một lớp cho buổi thi riêng.');
  const grade = scope === 'class' ? null : ((d.grade === null || d.grade === undefined || d.grade === '') ? null : Number(d.grade));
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
    run(`UPDATE exam_term_sessions SET subject_id=?,subject_name=?,grade=?,scope=?,class_ids=?,exam_date=?,arrive_time=?,start_time=?,duration_min=?,mode=?,contest_id=?,notes=?,updated=? WHERE id=?`,
      d.subject_id || null, subjectName, grade, scope, JSON.stringify(classIds), examDate, arriveTime, startTime, duration, mode, contestId, notes, t, id);
    // Hỏi trước khi đổi giờ mở đề: CHỈ đổi contests.open_at khi client truyền sync_contest_time=true!
    if (contestId && d.sync_contest_time === true) {
      const openMs = Date.parse(`${examDate}T${startTime}:00+07:00`);
      if (Number.isFinite(openMs)) {
        run('UPDATE contests SET open_at=? WHERE id=?', openMs, contestId);
        contestUpdated = true;
      }
    }
    auditTerm(term.id, u, 'sửa buổi thi', `${subjectName} (${scope}) ${examDate} ${startTime}${contestUpdated ? ' (đồng bộ giờ mở đề)' : ''}`);
  } else {
    id = uid();
    run(`INSERT INTO exam_term_sessions(id,term_id,subject_id,subject_name,grade,scope,class_ids,exam_date,arrive_time,start_time,duration_min,mode,contest_id,notes,created,updated)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, term.id, d.subject_id || null, subjectName, grade, scope, JSON.stringify(classIds), examDate, arriveTime, startTime, duration, mode, contestId, notes, t, t);
    auditTerm(term.id, u, 'thêm buổi thi', `${subjectName} (${scope}) ${examDate} ${startTime}`);
  }
  // A3: Nếu giờ thi đã sửa về khung hợp lệ (06:00–20:59) thì tự đánh dấu "Đã xử lý" / đã đọc cảnh báo giờ bất thường cũ
  const hNum = Number(String(startTime || '').slice(0, 2));
  if (hNum >= 6 && hNum < 21) {
    try { run("UPDATE notices SET read=1 WHERE ref LIKE ? AND read=0", `oddtime:${id}:%`); } catch { }
  }
  return { id, contestUpdated, conflicts: detectConflicts(term.id) };
}

/** Lập nhanh lịch thi riêng cho nhiều lớp cùng một môn (mỗi lớp một ngày/giờ riêng). */
export function saveClassSessionsBatch(u, d) {
  const term = termOf(u, d.term_id);
  const subjectName = String(d.subject_name || '').trim();
  if (!subjectName || subjectName.length > 100) throw new E('Nhập tên môn thi.');
  const duration = Math.max(5, Math.min(360, Number(d.duration_min) || 60));
  const mode = ['paper', 'lab', 'online'].includes(d.mode) ? d.mode : 'paper';
  const items = Array.isArray(d.items) ? d.items : [];
  if (!items.length) throw new E('Nhập ít nhất một lớp có ngày giờ thi.');
  const oddItems = items.filter(it => it.class_id && IS_DATE(it.exam_date) && IS_TIME(it.start_time) && (isOddExamTime(it.start_time) || (IS_TIME(it.arrive_time) && isOddExamTime(it.arrive_time))));
  if (oddItems.length && d.confirm_odd_time !== true) {
    throw new E(`Có ${oddItems.length} lớp có giờ thi ngoài khung 06:00–18:00 (${oddItems.slice(0, 3).map(x => x.start_time).join(', ')}). Hãy kiểm tra định dạng 24 giờ và xác nhận trước khi lưu.`, 400, 'need_confirm_odd_time');
  }
  const createdIds = [];
  for (const it of items) {
    if (!it.class_id || !IS_DATE(it.exam_date) || !IS_TIME(it.start_time)) continue;
    const arrive = IS_TIME(it.arrive_time) ? it.arrive_time : it.start_time;
    const res = saveTermSession(u, {
      term_id: term.id,
      subject_name: subjectName,
      scope: 'class',
      class_ids: [String(it.class_id)],
      exam_date: it.exam_date,
      arrive_time: arrive,
      start_time: it.start_time,
      duration_min: Number(it.duration_min) || duration,
      mode,
      notes: it.notes || '',
      confirm_odd_time: !!d.confirm_odd_time,
    });
    createdIds.push(res.id);
  }
  if (!createdIds.length) throw new E('Chưa có lớp nào có đủ ngày và giờ thi hợp lệ.');
  return { created: createdIds.length, ids: createdIds, conflicts: detectConflicts(term.id) };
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
  const { term, sessions: list } = listTermSessions(u, { term_id: termId });
  const modeLbl = { paper: 'Giấy', lab: 'Phòng máy', online: 'Trực tuyến' };
  const buf = xlsxBuffer({
    name: 'Lich thi',
    header: ['Môn', 'Phạm vi', 'Khối / Lớp', 'Ngày thi', 'Giờ có mặt', 'Giờ làm bài', 'Thời lượng (phút)', 'Hình thức', 'Ghi chú'],
    widths: [20, 12, 18, 13, 12, 12, 16, 14, 26],
    rows: list.map(s => [
      s.subject_name,
      s.scope === 'class' ? 'Thi riêng' : 'Thi chung',
      s.scope === 'class' ? (s.class_names || []).join(', ') : (s.grade ? 'Khối ' + s.grade : 'Chung mọi khối'),
      s.exam_date, s.arrive_time, s.start_time, s.duration_min, modeLbl[s.mode] || s.mode, s.notes || '',
    ]),
  });
  return { filename: `edumax-lich-thi-${term.id.slice(0, 6)}.xlsx`, xlsx: buf.toString('base64') };
}

/* ---------- 3. SỐ BÁO DANH (SBD v2: 7 thứ tự, 5 kiểu số, CSPRNG Fisher-Yates, phiên bản, kiểm tra an toàn) ---------- */
export function formatSbd(prefix, num, digits, suffix = '') {
  const d = Math.max(1, Math.min(12, Number(digits) || 6));
  const p = String(prefix || '').trim().slice(0, 12);
  const sf = String(suffix || '').trim().slice(0, 12);
  return p + String(num).padStart(d, '0') + sf;
}

/** Kiểm tra đợt thi đã có điểm danh hoặc bài làm/điểm ở kỳ thi gắn kèm chưa. */
export function termHasActivity(termId) {
  if (one("SELECT 1 FROM exam_term_room_students WHERE term_id=? AND attendance<>'' LIMIT 1", termId)) return true;
  if (one(`SELECT 1 FROM exam_term_sessions es
    JOIN sets s ON s.contest_id=es.contest_id
    JOIN attempts a ON a.set_id=s.id
    WHERE es.term_id=? AND es.contest_id IS NOT NULL LIMIT 1`, termId)) return true;
  return false;
}

/** Bộ sinh số ngẫu nhiên an toàn (SHA-256 counter mode từ mã seed CSPRNG) cho Fisher-Yates
 *  để vừa phân bố đều tuyệt đối vừa tái hiện chính xác thứ tự từ `shuffle_code`. */
function seededRandInt(seedStr) {
  let ctr = 0;
  const nextU32 = () => {
    const h = createHash('sha256').update(`${seedStr}:${ctr++}`).digest();
    return h.readUInt32BE(0);
  };
  return maxExclusive => {
    if (maxExclusive <= 1) return 0;
    const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
    let r = nextU32();
    while (r >= limit) r = nextU32();
    return r % maxExclusive;
  };
}
function fyShuffle(arr, randInt) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Đếm số cặp học sinh liền nhau cùng lớp & mức tối thiểu toán học có thể đạt được. */
export function countSameClassPairs(list) {
  let pairs = 0;
  const freq = new Map();
  for (let i = 0; i < list.length; i++) {
    const k = list[i].class_id || list[i].class_name || '__none__';
    freq.set(k, (freq.get(k) || 0) + 1);
    if (i > 0) {
      const pk = list[i - 1].class_id || list[i - 1].class_name || '__none__';
      if (k === pk) pairs++;
    }
  }
  const maxCls = freq.size ? Math.max(...freq.values()) : 0;
  const minPossible = Math.max(0, 2 * maxCls - list.length - 1);
  return { sameClassPairs: pairs, minPossiblePairs: minPossible };
}

/** Xếp thứ tự danh sách theo 7 kiểu: name_az | by_class | shuffle_in_class | shuffle_all | interleave | reverse | custom. */
export function orderStudentsV2(rows, orderMode, randInt, customOrder = []) {
  const clsKey = r => r.class_id || r.class_name || '__none__';
  const cmpClass = (a, b) => String(a.class_name || '').localeCompare(String(b.class_name || ''), 'vi') || compareViName(a.name, b.name);
  if (orderMode === 'name_az') {
    return rows.slice().sort((a, b) => compareViName(a.name, b.name));
  }
  if (orderMode === 'by_class') {
    return rows.slice().sort(cmpClass);
  }
  if (orderMode === 'shuffle_in_class') {
    const groups = new Map();
    for (const r of rows) {
      const k = r.class_name || 'Khác';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    const keys = [...groups.keys()].sort((a, b) => a.localeCompare(b, 'vi'));
    const out = [];
    for (const k of keys) out.push(...fyShuffle(groups.get(k), randInt));
    return out;
  }
  if (orderMode === 'shuffle_all') {
    return fyShuffle(rows, randInt);
  }
  if (orderMode === 'interleave') {
    // Trộn ngẫu nhiên trong từng lớp trước, sau đó chọn tham lam theo lớp còn nhiều em nhất khác lớp liền trước
    // -> chứng minh toán học luôn đạt đúng mức tối thiểu max(0, 2*maxClass - N - 1) cặp cùng lớp!
    const groups = new Map();
    for (const r of rows) {
      const k = clsKey(r);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    const queues = new Map();
    for (const [k, arr] of groups) queues.set(k, fyShuffle(arr, randInt));
    const out = [];
    let prevK = null;
    while (out.length < rows.length) {
      // Tìm nhóm còn lại đông nhất khác prevK (nếu không còn nhóm nào khác prevK thì đành lấy prevK)
      const cands = [...queues.entries()].filter(([, q]) => q.length > 0);
      const diff = cands.filter(([k]) => k !== prevK);
      const pool = diff.length ? diff : cands;
      const maxLen = Math.max(...pool.map(([, q]) => q.length));
      const tied = pool.filter(([, q]) => q.length === maxLen);
      const [pickK, pickQ] = tied[randInt(tied.length)];
      out.push(pickQ.pop());
      prevK = pickK;
    }
    return out;
  }
  if (orderMode === 'reverse') {
    const base = rows.slice().sort((a, b) => {
      if (a.sbd && b.sbd) return String(a.sbd).localeCompare(String(b.sbd), 'vi', { numeric: true });
      return compareViName(a.name, b.name);
    });
    return base.reverse();
  }
  if (orderMode === 'custom') {
    const idxMap = new Map((Array.isArray(customOrder) ? customOrder : []).map((id, i) => [String(id), i]));
    return rows.slice().sort((a, b) => {
      const ia = idxMap.has(a.user_id) ? idxMap.get(a.user_id) : 999999;
      const ib = idxMap.has(b.user_id) ? idxMap.get(b.user_id) : 999999;
      return (ia - ib) || compareViName(a.name, b.name);
    });
  }
  return rows.slice().sort((a, b) => compareViName(a.name, b.name));
}

/** Xem trước SBD v2 (chưa lưu): hỗ trợ 7 thứ tự, 5 kiểu số, giữ số em đã khóa, trả 5 số đầu & 5 số cuối + số cặp cùng lớp. */
export function previewSbdV2(u, d) {
  const term = termOf(u, d.term_id);
  const classFilter = Array.isArray(d.class_ids) && d.class_ids.length ? new Set(d.class_ids.map(String)) : null;
  const gradeFilter = Array.isArray(d.grades) && d.grades.length ? new Set(d.grades.map(Number)) : (d.grade ? new Set([Number(d.grade)]) : null);
  let rows = all(`SELECT ts.user_id, ts.class_id, ts.sbd, ts.sbd_num, ts.sbd_pin, u.name, u.dob, c.name class_name, c.grade,
    rs.room_id, rs.seat_no, rm.name room_name, rm.pos room_pos
    FROM exam_term_students ts
    JOIN users u ON u.id=ts.user_id
    LEFT JOIN classes c ON c.id=ts.class_id
    LEFT JOIN exam_term_room_students rs ON rs.term_id=ts.term_id AND rs.session_id='' AND rs.user_id=ts.user_id
    LEFT JOIN exam_term_rooms rm ON rm.id=rs.room_id
    WHERE ts.term_id=? AND ts.removed=0`, term.id);
  if (classFilter) rows = rows.filter(r => classFilter.has(String(r.class_id || '')));
  if (gradeFilter) rows = rows.filter(r => r.grade != null && gradeFilter.has(Number(r.grade)));

  const distinctClasses = new Set(rows.map(r => r.class_id || r.class_name || '__none__'));
  const defaultOrder = distinctClasses.size > 1 ? 'interleave' : 'shuffle_in_class';
  const orderMode = ['name_az', 'by_class', 'shuffle_in_class', 'shuffle_all', 'interleave', 'reverse', 'custom'].includes(d.order_mode) ? d.order_mode : defaultOrder;
  const formatMode = ['seq', 'grade', 'class', 'room', 'custom'].includes(d.format_mode) ? d.format_mode : 'seq';

  // Ràng buộc nghiệp vụ:
  if (formatMode === 'class' && (orderMode === 'shuffle_all' || orderMode === 'interleave')) {
    throw new E('Không dùng kiểu "Lớp + STT" khi đảo toàn bộ hoặc xen kẽ lớp vì nhìn số sẽ biết lớp.', 400, 'sbd_class_reveal');
  }
  const hasRooms = rows.some(r => !!r.room_id);
  if (formatMode === 'room' && !hasRooms) {
    throw new E('Kiểu "Phòng + STT trong phòng" chỉ bật sau khi đã chia phòng thi.', 400, 'sbd_need_rooms');
  }

  const shuffleCode = (!d.reshuffle && d.shuffle_code && /^[A-Z0-9]{6,32}$/i.test(String(d.shuffle_code).trim()))
    ? String(d.shuffle_code).trim().toUpperCase()
    : randomBytes(8).toString('hex').toUpperCase();
  const randInt = seededRandInt(shuffleCode);

  const lockedIds = new Set(rows.filter(r => r.sbd_pin && r.sbd).map(r => r.user_id));
  if (Array.isArray(d.locked_user_ids)) {
    for (const id of d.locked_user_ids) {
      const ex = rows.find(r => r.user_id === String(id));
      if (ex && ex.sbd) lockedIds.add(ex.user_id);
    }
  }

  const unlockedRows = rows.filter(r => !lockedIds.has(r.user_id));
  const lockedRows = rows.filter(r => lockedIds.has(r.user_id));

  let orderedUnlocked;
  if (formatMode === 'room') {
    orderedUnlocked = unlockedRows.slice().sort((a, b) => (Number(a.room_pos || 999) - Number(b.room_pos || 999)) || String(a.room_name || '').localeCompare(String(b.room_name || ''), 'vi') || (Number(a.seat_no || 9999) - Number(b.seat_no || 9999)) || compareViName(a.name, b.name));
  } else {
    orderedUnlocked = orderStudentsV2(unlockedRows, orderMode, randInt, d.custom_order);
  }

  const usedSbds = new Set(lockedRows.map(r => String(r.sbd)));
  const start = Math.max(1, Math.min(999999999, Number(d.start ?? 1) || 1));
  const step = Math.max(1, Math.min(1000, Number(d.step ?? 1) || 1));
  const prefix = String(d.prefix ?? '').trim().slice(0, 12);
  const suffix = String(d.suffix ?? '').trim().slice(0, 12);
  const defaultDigits = formatMode === 'seq' ? Math.max(3, String(rows.length).length)
    : formatMode === 'grade' ? 4
    : (formatMode === 'class' || formatMode === 'room') ? 2
    : Math.max(1, Math.min(12, Number(d.digits ?? term.sbd_digits ?? 6) || 6));
  const digits = Math.max(1, Math.min(12, Number(d.digits || defaultDigits) || defaultDigits));

  const perGrade = new Map(), perClass = new Map(), perRoom = new Map();
  let seqCur = start;
  let maxNumUsed = 0;

  const allocNext = (makeStr, bump) => {
    let guard = 0;
    while (guard++ < 100000) {
      const { sbd, num } = makeStr();
      bump();
      if (!usedSbds.has(sbd)) { usedSbds.add(sbd); if (num > maxNumUsed) maxNumUsed = num; return { sbd, num }; }
    }
    throw new E('Không thể cấp SBD duy nhất do trùng lặp quá nhiều.');
  };

  const resultUnlocked = orderedUnlocked.map(r => {
    let gen;
    if (formatMode === 'seq') {
      gen = allocNext(() => ({ sbd: formatSbd('', seqCur, digits, ''), num: seqCur }), () => { seqCur += step; });
    } else if (formatMode === 'grade') {
      const g = r.grade != null ? String(r.grade) : '0';
      if (!perGrade.has(g)) perGrade.set(g, start);
      gen = allocNext(() => { const n = perGrade.get(g); return { sbd: `${g}${String(n).padStart(digits, '0')}`, num: Number(`${g}${String(n).padStart(digits, '0')}`) || n }; }, () => perGrade.set(g, perGrade.get(g) + step));
    } else if (formatMode === 'class') {
      const cn = String(r.class_name || 'KHAC').replace(/\s+/g, '').toUpperCase().slice(0, 12);
      if (!perClass.has(cn)) perClass.set(cn, start);
      gen = allocNext(() => { const n = perClass.get(cn); return { sbd: `${cn}-${String(n).padStart(digits, '0')}`, num: n }; }, () => perClass.set(cn, perClass.get(cn) + step));
    } else if (formatMode === 'room') {
      const rIdx = String(r.room_pos || 1).padStart(2, '0');
      const m = /(\d+)/.exec(String(r.room_name || ''));
      const rk = m ? `P${m[1].padStart(2, '0')}` : `P${rIdx}`;
      if (!perRoom.has(rk)) perRoom.set(rk, start);
      gen = allocNext(() => { const n = perRoom.get(rk); return { sbd: `${rk}-${String(n).padStart(digits, '0')}`, num: n }; }, () => perRoom.set(rk, perRoom.get(rk) + step));
    } else {
      gen = allocNext(() => ({ sbd: formatSbd(prefix, seqCur, digits, suffix), num: seqCur }), () => { seqCur += step; });
    }
    return {
      user_id: r.user_id, name: r.name, class_id: r.class_id || '', class_name: r.class_name || '',
      grade: r.grade ?? null, room_name: r.room_name || '', seat_no: r.seat_no ?? null,
      old_sbd: r.sbd || '', new_sbd: gen.sbd, sbd_num: gen.num, pinned: false,
    };
  });

  const resultLocked = lockedRows.map(r => ({
    user_id: r.user_id, name: r.name, class_id: r.class_id || '', class_name: r.class_name || '',
    grade: r.grade ?? null, room_name: r.room_name || '', seat_no: r.seat_no ?? null,
    old_sbd: r.sbd || '', new_sbd: r.sbd || '', sbd_num: r.sbd_num ?? null, pinned: true,
  }));

  const fullList = [...resultLocked, ...resultUnlocked];
  const { sameClassPairs, minPossiblePairs } = countSameClassPairs(resultUnlocked);
  const changedCount = fullList.filter(r => r.old_sbd && r.old_sbd !== r.new_sbd).length;
  const maxLocalNum = formatMode === 'grade' ? Math.max(0, ...[...perGrade.values()].map(v => v - step))
    : formatMode === 'class' ? Math.max(0, ...[...perClass.values()].map(v => v - step))
    : formatMode === 'room' ? Math.max(0, ...[...perRoom.values()].map(v => v - step))
    : (seqCur - step);
  const digitsWarning = maxLocalNum > 0 && String(maxLocalNum).length > digits
    ? `Số chữ số (${digits}) không đủ cho tổng số em (số lớn nhất là ${maxLocalNum}) — hãy tăng số chữ số lên ít nhất ${String(maxLocalNum).length}.`
    : '';

  return {
    shuffle_code: shuffleCode,
    order_mode: orderMode,
    format_mode: formatMode,
    count: fullList.length,
    changedCount,
    sameClassPairs,
    minPossiblePairs,
    digitsWarning,
    hasRooms,
    hasActivity: termHasActivity(term.id),
    requirePhrase: (term.status === 'published' || !!term.sbd_printed) && changedCount > 0,
    sbd_ver: Number(term.sbd_ver) || 1,
    first5: fullList.slice(0, 5),
    last5: fullList.slice(-5),
    rows: fullList,
  };
}

const SBD_ORDER_VI = {
  name_az: 'Tên A–Z cả khối',
  by_class: 'Theo từng lớp',
  shuffle_in_class: 'Đảo trong từng lớp',
  shuffle_all: 'Đảo toàn bộ',
  interleave: 'Xen kẽ lớp',
  reverse: 'Đảo ngược',
  custom: 'Tự sắp xếp',
};
const SBD_FORMAT_VI = {
  seq: 'Số liên tục',
  grade: 'Khối + STT',
  class: 'Lớp + STT',
  room: 'Phòng + STT',
  custom: 'Tự đặt mẫu',
};
const sbdOrderVi = k => SBD_ORDER_VI[k] || k || 'Tự sắp xếp';
const sbdFormatVi = k => SBD_FORMAT_VI[k] || k || 'Số liên tục';

/** Lưu danh sách SBD v2 chính thức + lưu lịch sử phiên bản (kèm chỗ ngồi & mã đề) + kiểm tra chống trùng / điểm danh / công bố. */
export function applySbdV2(u, d) {
  const term = termOf(u, d.term_id);
  if (termHasActivity(term.id)) {
    throw new E('Đợt thi đã có điểm danh hoặc điểm — không được đổi số báo danh.', 400, 'sbd_has_activity');
  }
  if (d.sbd_ver != null && Number(d.sbd_ver) !== Number(term.sbd_ver || 1)) {
    throw new E('Danh sách SBD vừa được người khác lưu. Vui lòng tải lại trước khi lưu.', 409, 'sbd_conflict');
  }
  let rows;
  let meta = { shuffle_code: String(d.shuffle_code || ''), order_mode: String(d.order_mode || 'custom'), format_mode: String(d.format_mode || 'custom') };
  if (Array.isArray(d.rows) && d.rows.length) {
    rows = d.rows.map(r => ({
      user_id: String(r.user_id || ''),
      new_sbd: String(r.new_sbd || '').trim(),
      sbd_num: r.sbd_num != null ? Number(r.sbd_num) : (Number((String(r.new_sbd || '').match(/\d+$/) || ['0'])[0]) || null),
    }));
  } else {
    const pv = previewSbdV2(u, d);
    if (pv.digitsWarning) throw new E(pv.digitsWarning, 400, 'sbd_digits_short');
    rows = pv.rows;
    meta = { shuffle_code: pv.shuffle_code, order_mode: pv.order_mode, format_mode: pv.format_mode };
  }
  if (!rows.length) throw new E('Không có học sinh nào để cấp số báo danh.');

  // Kiểm tra SBD không trống và không trùng nhau
  const seen = new Set();
  for (const r of rows) {
    if (!r.new_sbd || r.new_sbd.length > 24 || /\s/.test(r.new_sbd)) throw new E(`Số báo danh "${r.new_sbd}" không hợp lệ.`);
    if (seen.has(r.new_sbd)) throw new E(`Số báo danh "${r.new_sbd}" bị trùng lặp.`);
    seen.add(r.new_sbd);
  }

  // Kiểm tra số em bị đổi SBD & yêu cầu gõ "ĐỔI SỐ" nếu đã công bố hoặc đã in
  const curMap = new Map(all('SELECT user_id, sbd FROM exam_term_students WHERE term_id=? AND removed=0', term.id).map(r => [r.user_id, r.sbd || '']));
  const updateIds = new Set(rows.map(r => r.user_id));
  for (const [uid2, oldSbd] of curMap) {
    if (!updateIds.has(uid2) && oldSbd && seen.has(oldSbd)) {
      throw new E(`Số báo danh "${oldSbd}" đã được cấp cho học sinh khác trong đợt thi này.`);
    }
  }
  let changedCount = 0;
  for (const r of rows) {
    const oldS = curMap.get(r.user_id) || '';
    if (oldS && oldS !== r.new_sbd) changedCount++;
  }
  if ((term.status === 'published' || !!term.sbd_printed) && changedCount > 0) {
    if (String(d.confirm_phrase || '').trim() !== 'ĐỔI SỐ') {
      throw new E(`Đợt thi đã công bố hoặc đã in (${changedCount} em bị đổi số) — hãy gõ chính xác "ĐỔI SỐ" để xác nhận.`, 400, 'sbd_confirm_phrase');
    }
  }

  const prefix = String(d.prefix ?? term.sbd_prefix ?? '').trim().slice(0, 12);
  const start = Math.max(1, Number(d.start ?? term.sbd_start ?? 1) || 1);
  const digits = Math.max(1, Math.min(12, Number(d.digits ?? term.sbd_digits ?? 6) || 6));
  const step = Math.max(1, Math.min(1000, Number(d.step ?? term.sbd_step ?? 1) || 1));
  const suffix = String(d.suffix ?? term.sbd_suffix ?? '').trim().slice(0, 12);
  const t = now();
  let nextVerNo = 1;
  let newSbdVer = (Number(term.sbd_ver) || 1) + 1;

  tx(() => {
    run('UPDATE exam_terms SET sbd_prefix=?,sbd_start=?,sbd_digits=?,sbd_step=?,sbd_suffix=?,sbd_ver=?,updated=? WHERE id=?',
      prefix, start, digits, step, suffix, newSbdVer, t, term.id);
    for (const r of rows) {
      const oldS = curMap.get(r.user_id) || '';
      run('UPDATE exam_term_students SET prev_sbd=?,sbd=NULL,sbd_num=NULL WHERE term_id=? AND user_id=?', oldS, term.id, r.user_id);
    }
    for (const r of rows) {
      run('UPDATE exam_term_students SET sbd=?,sbd_num=?,updated=? WHERE term_id=? AND user_id=?', r.new_sbd, r.sbd_num, t, term.id, r.user_id);
    }
    nextVerNo = (one('SELECT max(ver_no) m FROM exam_sbd_versions WHERE term_id=?', term.id)?.m || 0) + 1;
    const snapStudents = all('SELECT user_id, sbd, sbd_num FROM exam_term_students WHERE term_id=? AND removed=0', term.id);
    const snapSeats = all('SELECT room_id, session_id, user_id, seat_no, variant_code, locked FROM exam_term_room_students WHERE term_id=?', term.id);
    const snapPayload = { students: snapStudents, seats: snapSeats };
    const summary = `${rows.length} em · ${sbdOrderVi(meta.order_mode)} · ${sbdFormatVi(meta.format_mode)}${meta.shuffle_code ? ' · mã ' + meta.shuffle_code : ''}`;
    run(`INSERT INTO exam_sbd_versions(id,term_id,ver_no,shuffle_code,order_mode,format_mode,summary,snapshot,created_by,created_name,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      uid(), term.id, nextVerNo, meta.shuffle_code, meta.order_mode, meta.format_mode, summary, JSON.stringify(snapPayload), u.id, u.name || u.username || '', t);
  });

  // Mặc định GIỮ NGUYÊN phòng, chỗ ngồi và mã đề. Chỉ chia lại phòng khi giáo viên chủ động chọn 'reassign'.
  let roomsReassigned = false;
  if (d.room_action === 'reassign' && one("SELECT 1 FROM exam_term_room_students WHERE term_id=? AND session_id='' LIMIT 1", term.id)) {
    const firstRm = one('SELECT capacity FROM exam_term_rooms WHERE term_id=? AND is_support=0 ORDER BY pos LIMIT 1', term.id);
    const { perClassOnly } = termPerClassInfo(term.id);
    autoAssignRooms(u, { term_id: term.id, max_per_room: Number(firstRm?.capacity) || 48, mode: perClassOnly ? 'class' : 'sbd', use_existing: !perClassOnly });
    roomsReassigned = true;
  }

  const hydrated = hydrateTerm(one('SELECT * FROM exam_terms WHERE id=?', term.id));
  const seatStep = hydrated.steps?.[4] || {};
  auditTerm(term.id, u, 'cấp số báo danh', `Lần ${nextVerNo}: ${rows.length} em (${changedCount} đổi số)${roomsReassigned ? ', chia lại phòng' : ', giữ nguyên chỗ ngồi & mã đề'}`);
  return {
    version: nextVerNo,
    count: rows.length,
    changedCount,
    sbd_ver: newSbdVer,
    roomsReassigned,
    seated_total: seatStep.count || 0,
    coded_total: seatStep.coded || 0,
    first: rows[0]?.new_sbd || '',
    last: rows.at(-1)?.new_sbd || '',
  };
}

export function listSbdVersions(u, d) {
  const term = termOf(u, d.term_id);
  const rows = all('SELECT id, ver_no, shuffle_code, order_mode, format_mode, summary, snapshot, created_by, created_name, created_at FROM exam_sbd_versions WHERE term_id=? ORDER BY ver_no DESC LIMIT 50', term.id);
  return rows.map((v, idx) => {
    const parsed = J(v.snapshot, null);
    const hasSeatSnap = !!(parsed && !Array.isArray(parsed) && Array.isArray(parsed.seats));
    const ordVi = sbdOrderVi(v.order_mode);
    const fmtVi = sbdFormatVi(v.format_mode);
    const cleanSum = String(v.summary || '')
      .replace(/\b(name_az|by_class|shuffle_in_class|shuffle_all|interleave|reverse|custom)\b/g, m => SBD_ORDER_VI[m] || m)
      .replace(/\b(seq|grade|class|room)\b/g, m => SBD_FORMAT_VI[m] || m);
    return {
      id: v.id,
      ver_no: v.ver_no,
      shuffle_code: v.shuffle_code,
      order_mode: v.order_mode,
      format_mode: v.format_mode,
      order_label: ordVi,
      format_label: fmtVi,
      summary: cleanSum || `${ordVi} · ${fmtVi}`,
      has_seat_snapshot: hasSeatSnap,
      is_active: idx === 0,
      created_by: v.created_by,
      created_name: v.created_name,
      created_at: v.created_at,
    };
  });
}

export function restoreSbdVersion(u, d) {
  const term = termOf(u, d.term_id);
  if (termHasActivity(term.id)) throw new E('Đợt thi đã có điểm danh hoặc điểm — không thể khôi phục SBD.', 400, 'sbd_has_activity');
  const ver = one('SELECT * FROM exam_sbd_versions WHERE id=? AND term_id=?', String(d.version_id || ''), term.id);
  if (!ver) throw new E('Không tìm thấy phiên bản SBD.', 404);
  if ((term.status === 'published' || !!term.sbd_printed) && String(d.confirm_phrase || '').trim() !== 'ĐỔI SỐ') {
    throw new E('Đợt thi đã công bố hoặc đã in — hãy gõ chính xác "ĐỔI SỐ" để khôi phục bản cũ.', 400, 'sbd_confirm_phrase');
  }
  const rawSnap = J(ver.snapshot, []);
  const snapStudents = Array.isArray(rawSnap) ? rawSnap : (Array.isArray(rawSnap?.students) ? rawSnap.students : []);
  const snapSeats = (!Array.isArray(rawSnap) && Array.isArray(rawSnap?.seats)) ? rawSnap.seats : null;
  const curMap = new Map(all('SELECT user_id, sbd FROM exam_term_students WHERE term_id=? AND removed=0', term.id).map(r => [r.user_id, r.sbd || '']));
  const validRooms = new Set(all('SELECT id FROM exam_term_rooms WHERE term_id=?', term.id).map(r => r.id));
  const t = now();
  const newSbdVer = (Number(term.sbd_ver) || 1) + 1;
  let nextVerNo = 1;
  let restoredSeats = 0;

  tx(() => {
    run('UPDATE exam_terms SET sbd_ver=?,updated=? WHERE id=?', newSbdVer, t, term.id);
    for (const s of snapStudents) {
      if (!curMap.has(s.user_id)) continue;
      run('UPDATE exam_term_students SET prev_sbd=?,sbd=NULL,sbd_num=NULL WHERE term_id=? AND user_id=?', curMap.get(s.user_id) || '', term.id, s.user_id);
    }
    for (const s of snapStudents) {
      if (!curMap.has(s.user_id)) continue;
      run('UPDATE exam_term_students SET sbd=?,sbd_num=?,updated=? WHERE term_id=? AND user_id=?', s.sbd || null, s.sbd_num ?? null, t, term.id, s.user_id);
    }
    if (snapSeats) {
      run('DELETE FROM exam_term_room_students WHERE term_id=?', term.id);
      for (const st of snapSeats) {
        if (!validRooms.has(st.room_id) || !curMap.has(st.user_id)) continue;
        run(`INSERT OR REPLACE INTO exam_term_room_students(term_id,room_id,session_id,user_id,seat_no,variant_code,locked)
             VALUES(?,?,?,?,?,?,?)`,
          term.id, st.room_id, st.session_id || '', st.user_id, st.seat_no ?? null, st.variant_code || '', st.locked ? 1 : 0);
        restoredSeats++;
      }
    }
    nextVerNo = (one('SELECT max(ver_no) m FROM exam_sbd_versions WHERE term_id=?', term.id)?.m || 0) + 1;
    const curSeats = all('SELECT room_id, session_id, user_id, seat_no, variant_code, locked FROM exam_term_room_students WHERE term_id=?', term.id);
    run(`INSERT INTO exam_sbd_versions(id,term_id,ver_no,shuffle_code,order_mode,format_mode,summary,snapshot,created_by,created_name,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      uid(), term.id, nextVerNo, ver.shuffle_code || '', ver.order_mode || '', ver.format_mode || '', `Khôi phục từ Lần ${ver.ver_no}`, JSON.stringify({ students: snapStudents, seats: curSeats }), u.id, u.name || u.username || '', t);
  });
  auditTerm(term.id, u, 'khôi phục SBD', `Từ Lần ${ver.ver_no} -> Lần ${nextVerNo}${snapSeats ? ` (khôi phục ${restoredSeats} chỗ ngồi & mã đề)` : ' (bản cũ không có bản sao chỗ ngồi/mã đề)'}`);
  return {
    restored_from: ver.ver_no,
    version: nextVerNo,
    count: snapStudents.length,
    restored_seats: snapSeats ? restoredSeats : null,
    missing_note: snapSeats ? '' : 'Phiên bản cũ này chỉ lưu danh sách SBD (không có bản sao chỗ ngồi và mã đề), nên hệ thống giữ nguyên chỗ ngồi & mã đề hiện tại.',
    sbd_ver: newSbdVer,
  };
}

export function toggleSbdPin(u, d) {
  const term = termOf(u, d.term_id);
  const uid2 = String(d.user_id || '');
  const pin = d.pinned ? 1 : 0;
  run('UPDATE exam_term_students SET sbd_pin=?,updated=? WHERE term_id=? AND user_id=?', pin, now(), term.id, uid2);
  return { user_id: uid2, pinned: !!pin };
}

/** Xuất Excel SBD (3 chế độ: by_sbd | by_class | diff; chọn cột tùy ý; giữ số 0 đầu bằng cột Text/monoCols). */
export function exportSbdXlsx(u, d) {
  const term = termOf(u, d.term_id);
  const view = ['by_sbd', 'by_class', 'diff'].includes(d.view) ? d.view : 'by_sbd';
  const defaultCols = view === 'diff'
    ? ['stt', 'prev_sbd', 'sbd', 'name', 'class_name', 'room_name', 'seat_no']
    : ['stt', 'sbd', 'name', 'class_name', 'room_name', 'seat_no', 'notes'];
  const ALLOWED = {
    stt: { label: 'STT', w: 6, center: true },
    sbd: { label: 'Số báo danh', w: 16, mono: true },
    prev_sbd: { label: 'Số báo danh cũ', w: 16, mono: true },
    name: { label: 'Họ và tên', w: 26 },
    dob: { label: 'Ngày sinh', w: 13, center: true },
    gender: { label: 'Giới tính', w: 10, center: true },
    class_name: { label: 'Lớp', w: 12, center: true },
    room_name: { label: 'Phòng thi', w: 14, center: true },
    seat_no: { label: 'Số chỗ', w: 9, center: true },
    notes: { label: 'Ghi chú', w: 20 },
  };
  const cols = (Array.isArray(d.cols) && d.cols.length ? d.cols : defaultCols).filter(c => ALLOWED[c]);
  if (!cols.length) cols.push(...defaultCols);

  const filterRoomIds = Array.isArray(d.room_ids) && d.room_ids.length ? new Set(d.room_ids.map(String)) : null;
  let rows = all(`SELECT ts.user_id, ts.sbd, ts.prev_sbd, ts.support_note, u.name, u.dob, c.name class_name, rm.id room_id, rm.name room_name, rs.seat_no
    FROM exam_term_students ts
    JOIN users u ON u.id=ts.user_id
    LEFT JOIN classes c ON c.id=ts.class_id
    LEFT JOIN exam_term_room_students rs ON rs.term_id=ts.term_id AND rs.session_id='' AND rs.user_id=ts.user_id
    LEFT JOIN exam_term_rooms rm ON rm.id=rs.room_id
    WHERE ts.term_id=? AND ts.removed=0`, term.id);
  if (filterRoomIds) rows = rows.filter(r => r.room_id && filterRoomIds.has(String(r.room_id)));
  if (!rows.length) throw new E('Không có học sinh nào khớp phòng thi đã chọn để xuất Excel.');

  if (view === 'by_class') rows.sort((a, b) => String(a.class_name || '').localeCompare(String(b.class_name || ''), 'vi') || compareViName(a.name, b.name));
  else rows.sort((a, b) => String(a.sbd || 'zzz').localeCompare(String(b.sbd || 'zzz'), 'vi', { numeric: true }) || compareViName(a.name, b.name));

  const dobVi = iso => iso ? String(iso).split('-').reverse().join('/') : '';
  const dataRows = rows.map((r, i) => cols.map(c => {
    if (c === 'stt') return i + 1;
    if (c === 'sbd') return String(r.sbd || '');
    if (c === 'prev_sbd') return String(r.prev_sbd || '');
    if (c === 'name') return r.name || '';
    if (c === 'dob') return dobVi(r.dob);
    if (c === 'gender') return '';
    if (c === 'class_name') return r.class_name || '';
    if (c === 'room_name') return r.room_name || '';
    if (c === 'seat_no') return r.seat_no != null ? Number(r.seat_no) : '';
    if (c === 'notes') return r.support_note || '';
    return '';
  }));

  const monoCols = [], centerCols = [];
  cols.forEach((c, idx) => { if (ALLOWED[c].mono) monoCols.push(idx); if (ALLOWED[c].center) centerCols.push(idx); });
  if (d.mark_printed === true) run('UPDATE exam_terms SET sbd_printed=1,updated=? WHERE id=?', now(), term.id);

  const sheetName = view === 'by_class' ? 'SBD theo lop' : view === 'diff' ? 'Doi chieu SBD' : 'Danh sach SBD';
  const buf = xlsxBuffer({
    name: sheetName,
    header: cols.map(c => ALLOWED[c].label),
    widths: cols.map(c => ALLOWED[c].w),
    rows: dataRows,
    monoCols,
    centerCols,
  });
  return { filename: `edumax-sbd-${view}-${term.id.slice(0, 6)}.xlsx`, row_count: dataRows.length, xlsx: buf.toString('base64') };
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
  const t = now();
  // Đính chính: đổi mẫu "Phòng chuẩn 4 x 5 x 2" -> "Phòng chuẩn 4 x 6 x 2" (24 bàn · 48 chỗ), không để 2 mẫu cùng tồn tại
  const oldTpl = one("SELECT id FROM exam_rooms_catalog WHERE id='tpl-4x5x2' OR name='Phòng chuẩn 4 x 5 x 2'");
  const newTpl = one("SELECT id FROM exam_rooms_catalog WHERE id='tpl-4x6x2' OR name='Phòng chuẩn 4 x 6 x 2'");
  if (oldTpl && newTpl && oldTpl.id !== newTpl.id) {
    run('UPDATE exam_term_rooms SET room_id=? WHERE room_id=?', newTpl.id, oldTpl.id);
    run('DELETE FROM exam_rooms_catalog WHERE id=?', oldTpl.id);
  } else if (oldTpl && !newTpl) {
    run("UPDATE exam_rooms_catalog SET name='Phòng chuẩn 4 x 6 x 2',location='Phòng chuẩn 24 bàn · 48 chỗ',capacity=48,rows_n=6,cols_n=4,seats_per_desk=2,door_pos='right',desk_pos='left',updated=? WHERE id=?", t, oldTpl.id);
  } else if (!oldTpl && !newTpl) {
    run(`INSERT INTO exam_rooms_catalog(id,name,location,capacity,rows_n,cols_n,seats_per_desk,computers,broken_seats,door_pos,desk_pos,broken_desks,owner,created,updated)
      VALUES(?,?,?,?,?,?,?,?,?,'right','left','[]',?,?,?)`,
      'tpl-4x6x2', 'Phòng chuẩn 4 x 6 x 2', 'Phòng chuẩn 24 bàn · 48 chỗ', 48, 6, 4, 2, 0, '[]', u.id, t, t);
  }
  const stdId = one("SELECT id FROM exam_rooms_catalog WHERE name='Phòng chuẩn 4 x 6 x 2'")?.id || 'tpl-4x6x2';
  const rows = adm(u)
    ? all('SELECT * FROM exam_rooms_catalog ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END, name', stdId)
    : all('SELECT * FROM exam_rooms_catalog WHERE owner=? OR id=? ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END, name', u.id, stdId, stdId);
  return rows.map(r => ({ ...r, broken_seats: J(r.broken_seats, []), broken_desks: J(r.broken_desks, []), door_pos: r.door_pos || 'right', desk_pos: r.desk_pos || 'left' }));
}

export function saveCatalogRoom(u, d) {
  if (!isTeacher(u)) DENY();
  const name = String(d.name || '').trim();
  if (!name || name.length > 80) throw new E('Nhập tên phòng thi.');
  const location = String(d.location || '').trim().slice(0, 120);
  const colsN = Math.max(1, Math.min(6, Number(d.cols_n) || 4));
  const spd = Math.max(1, Math.min(4, Number(d.seats_per_desk) || 2));
  const rowsN = Math.max(1, Math.min(12, Number(d.rows_n) || 6));
  const maxGrid = rowsN * colsN * spd;
  const cap = Math.max(1, Math.min(maxGrid, Number(d.capacity) || maxGrid));
  const computers = Math.max(0, Math.min(maxGrid, Number(d.computers) || 0));
  const broken = parseBroken(d.broken_seats);
  const brokenDesks = parseBroken(d.broken_desks);
  const doorPos = ['left', 'right', 'front', 'back'].includes(d.door_pos) ? d.door_pos : 'right';
  const deskPos = ['left', 'right'].includes(d.desk_pos) ? d.desk_pos : 'left';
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

/** Áp dụng một mẫu phòng (mặc định "Phòng chuẩn 4 x 6 x 2") cho nhiều phòng trong đợt cùng lúc. */
export function applyRoomTemplate(u, d) {
  const term = termOf(u, d.term_id);
  listCatalogRooms(u); // bảo đảm mẫu chuẩn 4 x 6 x 2 đã tồn tại
  let tpl = d.template_id ? one('SELECT * FROM exam_rooms_catalog WHERE id=?', String(d.template_id)) : null;
  if (!tpl) tpl = one("SELECT * FROM exam_rooms_catalog WHERE name='Phòng chuẩn 4 x 6 x 2' OR id IN('tpl-4x6x2','tpl-4x5x2') LIMIT 1");
  if (!tpl) throw new E('Không tìm thấy mẫu phòng.', 404);
  const roomIds = Array.isArray(d.room_ids) && d.room_ids.length
    ? d.room_ids.map(String)
    : all('SELECT id FROM exam_term_rooms WHERE term_id=? AND is_support=0', term.id).map(r => r.id);
  const t = now();
  tx(() => {
    for (const rid of roomIds) {
      run('UPDATE exam_term_rooms SET room_id=?,capacity=?,rows_n=?,cols_n=?,seats_per_desk=?,broken_seats=?,door_pos=?,desk_pos=?,broken_desks=?,ver=coalesce(ver,1)+1,updated=? WHERE id=? AND term_id=?',
        tpl.id, tpl.capacity, tpl.rows_n, tpl.cols_n, tpl.seats_per_desk, tpl.broken_seats || '[]', tpl.door_pos || 'right', tpl.desk_pos || 'left', tpl.broken_desks || '[]', t, rid, term.id);
    }
  });
  auditTerm(term.id, u, 'áp mẫu phòng', `${tpl.name} → ${roomIds.length} phòng`);
  return { applied: roomIds.length, template: tpl.name };
}

/** Kiểm kê phòng và đợt thi đang dùng mẫu cũ 4 x 5 x 2 để báo giáo viên trước khi đổi:
 *  - draftRooms: đợt Nháp (được phép nâng lên 4x6x2 sau khi bấm đồng ý)
 *  - publishedRooms: đợt Đã công bố / Kết thúc (KHÔNG tự đổi, chỉ báo danh sách)
 *  - customRooms: phòng đã tự chỉnh riêng (giữ nguyên). */
export function auditRooms4x5x2(u) {
  if (!isTeacher(u)) DENY();
  const rows = adm(u)
    ? all(`SELECT r.*, t.title term_title, t.status term_status FROM exam_term_rooms r JOIN exam_terms t ON t.id=r.term_id WHERE r.is_support=0 ORDER BY t.created DESC, r.pos`)
    : all(`SELECT r.*, t.title term_title, t.status term_status FROM exam_term_rooms r JOIN exam_terms t ON t.id=r.term_id WHERE r.is_support=0 AND t.owner=? ORDER BY t.created DESC, r.pos`, u.id);
  const draftRooms = [], publishedRooms = [], customRooms = [];
  for (const r of rows) {
    const isOld4x5 = Number(r.rows_n) === 5 && Number(r.cols_n) === 4 && Number(r.seats_per_desk) === 2;
    if (!isOld4x5) continue;
    const hasCustom = J(r.broken_seats, []).length > 0 || J(r.broken_desks, []).length > 0 || (Number(r.capacity) !== 40 && Number(r.capacity) !== 24);
    const item = { id: r.id, term_id: r.term_id, term_title: r.term_title, term_status: r.term_status, name: r.name, capacity: r.capacity, layout: `${r.cols_n}×${r.rows_n}×${r.seats_per_desk}` };
    if (hasCustom) customRooms.push(item);
    else if (r.term_status === 'draft') draftRooms.push(item);
    else publishedRooms.push(item);
  }
  return { draftRooms, publishedRooms, customRooms };
}

/** Nâng cấp các phòng thuộc đợt Nháp đang dùng 4 x 5 x 2 lên chuẩn 4 x 6 x 2 và xếp lại chỗ sau khi người dùng đồng ý. */
export function upgradeDraftRooms4x6x2(u, d = {}) {
  const aud = auditRooms4x5x2(u);
  const wanted = Array.isArray(d.room_ids) && d.room_ids.length ? new Set(d.room_ids.map(String)) : null;
  const targets = aud.draftRooms.filter(r => !wanted || wanted.has(r.id));
  const t = now();
  const upgraded = [];
  for (const rm of targets) {
    run("UPDATE exam_term_rooms SET capacity=48,rows_n=6,cols_n=4,seats_per_desk=2,door_pos='right',desk_pos='left',ver=coalesce(ver,1)+1,updated=? WHERE id=?", t, rm.id);
    if (d.rearrange !== false) {
      const hasStu = one("SELECT 1 FROM exam_term_room_students WHERE term_id=? AND session_id='' AND room_id=? LIMIT 1", rm.term_id, rm.id);
      if (hasStu) autoArrangeSeats(u, { term_id: rm.term_id, room_id: rm.id, pattern: 'snake', variants: ['101', '102', '103', '104'] });
    }
    upgraded.push(rm);
  }
  return { upgradedCount: upgraded.length, upgraded, skippedPublished: aud.publishedRooms, keptCustom: aud.customRooms };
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
  const rowsN = Number(room.rows_n) || 6, colsN = Number(room.cols_n) || 4, spd = Number(room.seats_per_desk) || 2;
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

function termPerClassInfo(termId) {
  const hasPerClass = !!one("SELECT 1 FROM exam_term_sessions WHERE term_id=? AND scope='class' LIMIT 1", termId);
  const hasCommon = !!one("SELECT 1 FROM exam_term_sessions WHERE term_id=? AND scope='common' LIMIT 1", termId);
  return { hasPerClass, perClassOnly: hasPerClass && !hasCommon };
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
  const { hasPerClass, perClassOnly } = termPerClassInfo(term.id);
  const links = roomSessionLinks(term.id);
  return {
    term: hydrateTerm(term),
    rooms: hydrated,
    unassigned: unassigned.map(s => ({ ...s, support_room: !!s.support_room, support_note: canSeeSupportNote ? (s.support_note || '') : '' })),
    shortSeats,
    suggestBalance,
    hasPerClass,
    perClassOnly,
    room_sessions: links.roomSessionsMap,
    session_rooms: links.sessionRoomsMap,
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
  const rowsN = Math.max(1, Math.min(12, Number(d.rows_n ?? cat?.rows_n ?? 6) || 6));
  const maxGrid = rowsN * colsN * spd;
  const cap = Math.max(1, Math.min(maxGrid, Number(d.capacity ?? cat?.capacity ?? maxGrid) || maxGrid));
  const broken = d.broken_seats !== undefined ? parseBroken(d.broken_seats) : (cat ? J(cat.broken_seats, []) : []);
  const brokenDesks = d.broken_desks !== undefined ? parseBroken(d.broken_desks) : (cat ? J(cat.broken_desks, []) : []);
  const doorPos = ['left', 'right', 'front', 'back'].includes(d.door_pos) ? d.door_pos : (cat?.door_pos || 'right');
  const deskPos = ['left', 'right'].includes(d.desk_pos) ? d.desk_pos : (cat?.desk_pos || 'left');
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
  const { perClassOnly } = termPerClassInfo(term.id);
  const maxPer = d.one_room_per_class ? 48 : Math.max(1, Math.min(48, Number(d.max_per_room) || 24));
  // Đã thi riêng theo lớp thì phòng mỗi lớp phải riêng, tuyệt đối không trộn các lớp với nhau
  const mode = (perClassOnly || d.one_room_per_class) ? 'class' : (['sbd', 'class', 'mix'].includes(d.mode) ? d.mode : 'sbd');
  const balance = !!d.balance;
  const students = all(`SELECT ts.user_id, ts.sbd, ts.sbd_num, ts.class_id, ts.support_room, u.name, c.name class_name
    FROM exam_term_students ts JOIN users u ON u.id=ts.user_id LEFT JOIN classes c ON c.id=ts.class_id
    WHERE ts.term_id=? AND ts.removed=0`, term.id);
  if (!students.length) throw new E('Đợt thi chưa có học sinh nào.');

  const supportStus = students.filter(s => s.support_room);
  const normalStus = students.filter(s => !s.support_room);
  const t = now();

  // Chế độ 'class': CHIA PHÒNG RIÊNG THEO TỪNG LỚP — tuyệt đối không trộn 2 lớp chung 1 phòng!
  if (mode === 'class') {
    if (Number(d.max_per_room) > 48 && !d.use_existing) throw new E('Mỗi phòng chuẩn tối đa 48 học sinh (vượt quá sức chứa).', 400, 'over_capacity');
    const byCls = new Map();
    for (const s of normalStus) {
      const cname = s.class_name || 'Khác';
      if (!byCls.has(cname)) byCls.set(cname, []);
      byCls.get(cname).push(s);
    }
    const clsNames = [...byCls.keys()].sort((a, b) => a.localeCompare(b, 'vi'));
    const chunks = []; // { name, students }
    for (const cname of clsNames) {
      const arr = byCls.get(cname).sort((a, b) => (a.sbd_num ?? 999999) - (b.sbd_num ?? 999999) || compareViName(a.name, b.name));
      const kRooms = Math.max(1, Math.ceil(arr.length / maxPer));
      let cur = 0;
      for (let i = 0; i < kRooms; i++) {
        const take = balance ? Math.ceil((arr.length - cur) / (kRooms - i)) : Math.min(maxPer, arr.length - cur);
        chunks.push({
          name: kRooms === 1 ? `Phòng ${cname}` : `${cname} - P${i + 1}`,
          students: arr.slice(cur, cur + take),
        });
        cur += take;
      }
    }

    let existing = all('SELECT * FROM exam_term_rooms WHERE term_id=? ORDER BY pos, name', term.id);
    let supportRoom = existing.find(r => r.is_support) || null;
    if (supportStus.length && !supportRoom && !d.use_existing) {
      const rid = uid();
      run("INSERT INTO exam_term_rooms(id,term_id,name,location,capacity,rows_n,cols_n,seats_per_desk,broken_seats,door_pos,desk_pos,broken_desks,is_support,pos,ver,updated) VALUES(?,?,?,?,?,?,?,?,?,'right','left','[]',1,99,1,?)",
        rid, term.id, 'Phòng hỗ trợ', '', Math.max(supportStus.length, 6), 3, 2, 1, '[]', t);
      supportRoom = one('SELECT * FROM exam_term_rooms WHERE id=?', rid);
    }

    let assignedNormal = 0;
    let shortSeats = 0;
    if (!d.use_existing) {
      // Tạo mới bộ phòng chuẩn 4x6x2 đúng theo từng lớp (giữ nguyên phòng hỗ trợ)
      tx(() => {
        run("DELETE FROM exam_term_room_students WHERE term_id=? AND session_id=''", term.id);
        run('DELETE FROM exam_term_rooms WHERE term_id=? AND is_support=0', term.id);
        for (let i = 0; i < chunks.length; i++) {
          const ch = chunks[i];
          const rid = uid();
          const rmObj = { capacity: 48, rows_n: 6, cols_n: 4, seats_per_desk: 2, broken_seats: '[]', broken_desks: '[]' };
          run("INSERT INTO exam_term_rooms(id,term_id,name,location,capacity,rows_n,cols_n,seats_per_desk,broken_seats,door_pos,desk_pos,broken_desks,is_support,pos,ver,updated) VALUES(?,?,?,?,48,6,4,2,'[]','right','left','[]',0,?,1,?)",
            rid, term.id, ch.name, '', i + 1, t);
          const seatList = selectSeatsForRoom(rmObj, ch.students.length, new Set(), 'snake');
          for (let k = 0; k < seatList.length && k < ch.students.length; k++) {
            run("INSERT INTO exam_term_room_students(term_id,session_id,room_id,user_id,seat_no) VALUES(?,'',?,?,?)", term.id, rid, ch.students[k].user_id, seatList[k]);
            assignedNormal++;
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
    } else {
      const normalRooms = existing.filter(r => !r.is_support);
      tx(() => {
        run("DELETE FROM exam_term_room_students WHERE term_id=? AND session_id=''", term.id);
        for (let i = 0; i < chunks.length; i++) {
          const ch = chunks[i];
          const r = normalRooms[i];
          if (!r) { shortSeats += ch.students.length; continue; }
          const cap = Math.min(usableCap(r), maxPer);
          const take = Math.min(cap, ch.students.length);
          if (take < ch.students.length) shortSeats += (ch.students.length - take);
          const seatList = selectSeatsForRoom(r, take, new Set(), 'snake');
          for (let k = 0; k < seatList.length; k++) {
            run("INSERT INTO exam_term_room_students(term_id,session_id,room_id,user_id,seat_no) VALUES(?,'',?,?,?)", term.id, r.id, ch.students[k].user_id, seatList[k]);
            assignedNormal++;
          }
        }
      });
    }
    auditTerm(term.id, u, 'chia phòng theo từng lớp', `${chunks.length} phòng (${clsNames.length} lớp, không trộn lớp)`);
    return { ...listTermRooms(u, { term_id: term.id }), assigned: assignedNormal + (supportRoom ? Math.min(usableCap(supportRoom), supportStus.length) : 0), shortSeats };
  }

  // Sắp xếp danh sách học sinh thường theo chế độ chia ('sbd' hoặc 'mix')
  if (mode === 'mix') {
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

  let existing = all('SELECT * FROM exam_term_rooms WHERE term_id=? ORDER BY pos, name', term.id);
  let normalRooms = existing.filter(r => !r.is_support);
  let supportRoom = existing.find(r => r.is_support) || null;

  // Nếu chưa có phòng thường và không ép use_existing -> tự tạo đúng ceil(N / maxPer) phòng chuẩn 4x6x2 (24 bàn · 48 chỗ)
  if (!normalRooms.length && !d.use_existing) {
    if (Number(d.max_per_room) > 48) throw new E('Mỗi phòng chuẩn tối đa 48 học sinh (vượt quá sức chứa).', 400, 'over_capacity');
    const need = Math.max(1, Math.ceil(normalStus.length / maxPer));
    const colsN = 4, spd = 2, rowsN = 6;
    const roomCap = rowsN * colsN * spd;
    tx(() => {
      for (let i = 1; i <= need; i++) {
        const rid = uid();
        run("INSERT INTO exam_term_rooms(id,term_id,name,location,capacity,rows_n,cols_n,seats_per_desk,broken_seats,door_pos,desk_pos,broken_desks,is_support,pos,ver,updated) VALUES(?,?,?,?,?,?,?,?,?,'right','left','[]',0,?,1,?)",
          rid, term.id, `Phòng ${String(i).padStart(2, '0')}`, '', roomCap, rowsN, colsN, spd, '[]', i, t);
      }
    });
    existing = all('SELECT * FROM exam_term_rooms WHERE term_id=? ORDER BY pos, name', term.id);
    normalRooms = existing.filter(r => !r.is_support);
  }
  if (supportStus.length && !supportRoom && !d.use_existing) {
    const rid = uid();
    run("INSERT INTO exam_term_rooms(id,term_id,name,location,capacity,rows_n,cols_n,seats_per_desk,broken_seats,door_pos,desk_pos,broken_desks,is_support,pos,ver,updated) VALUES(?,?,?,?,?,?,?,?,?,'right','left','[]',1,99,1,?)",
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
  const stu = one('SELECT user_id, class_id FROM exam_term_students WHERE term_id=? AND user_id=? AND removed=0', term.id, uid2);
  if (!stu) DENY();
  const { perClassOnly } = termPerClassInfo(term.id);
  if (perClassOnly && !dest.is_support && stu.class_id) {
    const otherCls = one(`SELECT c.name FROM exam_term_room_students rs
      JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
      LEFT JOIN classes c ON c.id=ts.class_id
      WHERE rs.term_id=? AND rs.session_id='' AND rs.room_id=? AND ts.class_id IS NOT NULL AND ts.class_id<>? LIMIT 1`, term.id, toRoomId, stu.class_id);
    if (otherCls) throw new E(`Đợt thi riêng theo lớp — không thể chuyển học sinh sang phòng của lớp ${otherCls.name || 'khác'}.`, 400, 'room_no_mix_class');
  }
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
 *  4 mã: (r * 2 + d * spd + k) % 4 đảm bảo cùng bàn, trước-sau, qua lối đi (cả khi ngồi 1 em/bàn 24 em lẫn 30, 36, 48 em) đều khác mã! */
export function variantForSeat(seatNo, rowsN, spd, variants) {
  if (!variants || !variants.length) return '';
  const { d, r, k, c } = seatCoord(seatNo, rowsN, spd);
  if (variants.length === 4) return variants[(r * 2 + d * spd + k) % 4];
  if (variants.length === 3) return variants[(r * 2 + c) % 3];
  if (variants.length === 2) return variants[(r + c) % 2];
  return variants[(r * 2 + c) % variants.length];
}

/** Phát hiện tất cả ghế có mã đề trùng với ghế kề (cùng bàn, trước/sau, và qua lối đi cả khi ngồi đơn lẫn ngồi đôi). */
export function findVariantConflicts(room, seats) {
  const rowsN = Number(room.rows_n) || 6, spd = Number(room.seats_per_desk) || 2;
  const grid = new Map();
  const byDrk = new Map();
  for (const s of seats) {
    if (!s.seat_no || !s.variant_code) continue;
    const { d, r, k, c } = seatCoord(Number(s.seat_no), rowsN, spd);
    const rec = { seat_no: Number(s.seat_no), v: String(s.variant_code) };
    grid.set(`${r}:${c}`, rec);
    byDrk.set(`${d}:${r}:${k}`, rec);
  }
  const bad = new Set();
  for (const [key, cur] of grid) {
    const [r, c] = key.split(':').map(Number);
    for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const nb = grid.get(`${r + dr}:${c + dc}`);
      if (nb && nb.v === cur.v) { bad.add(cur.seat_no); bad.add(nb.seat_no); }
    }
  }
  // Kiểm tra thêm cặp ngang hàng qua lối đi khi ngồi đơn (cùng k=0 ở d và d+1 mà ghế giữa k=1 trống)
  for (const [key, cur] of byDrk) {
    const [d, r, k] = key.split(':').map(Number);
    if (k === 0 && spd === 2 && !byDrk.has(`${d}:${r}:1`)) {
      const across = byDrk.get(`${d + 1}:${r}:0`);
      if (across && across.v === cur.v) { bad.add(cur.seat_no); bad.add(across.seat_no); }
    }
  }
  return [...bad].sort((a, b) => a - b);
}

/** Chọn danh sách số ghế tối ưu cho `count` học sinh (chuẩn 4×6×2 = 24 bàn, 48 chỗ):
 *  - ≤24 em: mỗi bàn 1 em, cùng ngồi ghế phía cửa (k=0).
 *  - 25..47 em: mỗi bàn 1 em trước (k=0), số thừa ngồi đôi (k=1) từ bàn đầu (r=0) xuống, chia đều các dãy.
 *  - Sau khi chốt tập ghế sử dụng, trả về thứ tự ghế theo pattern ('snake' chữ S, 'row' hàng ngang, 'column', 'random', 'interleave'). */
export function selectSeatsForRoom(room, count, lockedSeats = new Set(), pattern = 'snake') {
  const rowsN = Number(room.rows_n) || 6, colsN = Number(room.cols_n) || 4, spd = Number(room.seats_per_desk) || 2;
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
  // Nếu buổi thi là Thi riêng theo lớp -> chỉ sao chép học sinh thuộc đúng lớp của buổi thi đó
  const sess = one('SELECT scope, class_ids FROM exam_term_sessions WHERE id=? AND term_id=?', sessionId, termId);
  const sessCls = sess?.scope === 'class' ? new Set(J(sess.class_ids, []).map(String)) : null;
  const base = all(`SELECT rs.user_id, rs.seat_no, rs.variant_code, rs.locked, ts.class_id
    FROM exam_term_room_students rs
    JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
    WHERE rs.term_id=? AND rs.session_id='' AND rs.room_id=?`, termId, roomId);
  tx(() => {
    for (const r of base) {
      if (sessCls && (!r.class_id || !sessCls.has(String(r.class_id)))) continue;
      run('INSERT OR IGNORE INTO exam_term_room_students(term_id,session_id,room_id,user_id,seat_no,variant_code,locked) VALUES(?,?,?,?,?,?,?)', termId, sessionId, roomId, r.user_id, r.seat_no, r.variant_code || '', r.locked || 0);
    }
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
  const links = roomSessionLinks(term.id);
  const sid = term.seating_mode === 'per_session' ? String(d.session_id || '') : '';
  const roomValidSessions = links.roomSessionsMap[room.id] || [];
  const uCap = usableCap(room);

  // Kiểm tra phòng có thi buổi đang chọn không (ở chế độ sơ đồ theo từng buổi)
  if (term.seating_mode === 'per_session' && sid && links.sessions.length && !roomValidSessions.includes(sid)) {
    return {
      term: hydrateTerm(term),
      session_id: sid,
      sessionMismatch: true,
      suggestedSessionId: roomValidSessions[0] || '',
      room_sessions: links.roomSessionsMap,
      session_rooms: links.sessionRoomsMap,
      room: {
        ...room,
        broken_seats: J(room.broken_seats, []),
        broken_desks: J(room.broken_desks, []),
        door_pos: room.door_pos || 'right',
        desk_pos: room.desk_pos || 'left',
        ver: Number(room.ver) || 1,
        usable_capacity: uCap,
        is_support: !!room.is_support,
      },
      seats: [],
      overCapacity: 0,
      variantConflictSeats: [],
      mixedClasses: false,
      classNamesInRoom: [],
      patternUsed: '',
      variantsUsed: '',
      attendanceCounts: { present: 0, absent: 0, late: 0, unmarked: 0, total: 0 },
    };
  }

  if (sid) ensureSessionSeatCopy(term.id, sid, room.id);
  const rows = all(`SELECT rs.user_id, rs.seat_no, rs.variant_code, rs.locked, rs.attendance, rs.att_note,
    ts.sbd, u.name, c.name class_name
    FROM exam_term_room_students rs
    JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
    JOIN users u ON u.id=rs.user_id
    LEFT JOIN classes c ON c.id=ts.class_id
    WHERE rs.term_id=? AND rs.session_id=? AND rs.room_id=?
    ORDER BY coalesce(rs.seat_no, 9999), ts.sbd, u.name`, term.id, sid, room.id);
  const overCapacity = Math.max(0, rows.length - uCap);
  const variantConflictSeats = findVariantConflicts(room, rows);
  const classNamesInRoom = [...new Set(rows.map(r => r.class_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
  const mixedClasses = classNamesInRoom.length > 1;
  const meta = one('SELECT pattern_used, variants_used FROM exam_seating_meta WHERE term_id=? AND session_id=? AND room_id=?', term.id, sid, room.id);
  return {
    term: hydrateTerm(term),
    session_id: sid,
    sessionMismatch: false,
    suggestedSessionId: roomValidSessions[0] || '',
    room_sessions: links.roomSessionsMap,
    session_rooms: links.sessionRoomsMap,
    room: {
      ...room,
      broken_seats: J(room.broken_seats, []),
      broken_desks: J(room.broken_desks, []),
      door_pos: room.door_pos || 'right',
      desk_pos: room.desk_pos || 'left',
      ver: Number(room.ver) || 1,
      usable_capacity: uCap,
      is_support: !!room.is_support,
    },
    seats: rows.map(r => ({ ...r, locked: !!r.locked })),
    overCapacity,
    variantConflictSeats,
    mixedClasses,
    classNamesInRoom,
    patternUsed: meta?.pattern_used || '',
    variantsUsed: meta?.variants_used || '',
    attendanceCounts: attendanceSummary(rows),
  };
}

/** Xếp chỗ tự động theo 4 kiểu (snake/row/random/interleave) + hỗ trợ xem trước (preview) + Hoàn tác + giữ khóa chỗ. */
export function autoArrangeSeats(u, d) {
  const term = termOf(u, d.term_id);
  const preview = d.preview === true;
  if (!preview && term.status === 'published' && d.confirm_published !== true) {
    throw new E('Đợt thi đã công bố — xác nhận trước khi thay đổi sơ đồ chỗ ngồi.', 400, 'published_locked');
  }
  const room = one('SELECT * FROM exam_term_rooms WHERE id=? AND term_id=?', String(d.room_id || ''), term.id);
  if (!room) DENY();
  const links = roomSessionLinks(term.id);
  const sid = term.seating_mode === 'per_session' ? String(d.session_id || '') : '';
  if (term.seating_mode === 'per_session' && sid && links.sessions.length && !(links.roomSessionsMap[room.id] || []).includes(sid)) {
    throw new E('Phòng này không thi buổi này — hãy chọn đúng buổi của phòng trước khi xếp chỗ.', 400, 'session_mismatch');
  }
  if (sid) ensureSessionSeatCopy(term.id, sid, room.id);
  const pattern = ['snake', 'row', 'column', 'random', 'interleave'].includes(d.pattern) ? d.pattern : 'snake';
  const variants = (Array.isArray(d.variants) ? d.variants : String(d.variants || '').split(/[,\s;]+/)).map(x => String(x || '').trim()).filter(Boolean);

  const rowsN = Number(room.rows_n) || 6, spd = Number(room.seats_per_desk) || 2;
  const stus = all(`SELECT rs.user_id, rs.seat_no, rs.variant_code, rs.locked, ts.sbd, ts.sbd_num, ts.class_id, u.name
    FROM exam_term_room_students rs
    JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
    JOIN users u ON u.id=rs.user_id
    WHERE rs.term_id=? AND rs.session_id=? AND rs.room_id=?`, term.id, sid, room.id);

  const uCap = usableCap(room);
  const overCapacity = Math.max(0, stus.length - uCap);
  if (overCapacity > 0) {
    throw new E(`Phòng ${uCap} ghế khả dụng, có ${stus.length} em (thừa ${overCapacity} em) — hãy tách bớt học sinh sang phòng khác hoặc sửa sức chứa trước khi xếp chỗ.`, 400, 'over_capacity');
  }
  if (!stus.length) {
    throw new E('Phòng này chưa có học sinh trong buổi đang chọn.', 400, 'empty_room');
  }

  const beforeSnapshot = stus.map(s => ({ user_id: s.user_id, seat_no: s.seat_no, variant_code: s.variant_code || '', locked: !!s.locked }));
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
  const oldSeatByUser = new Map(stus.map(s => [s.user_id, s.seat_no == null ? null : Number(s.seat_no)]));
  for (const s of stus) if (s.locked && s.seat_no) seatToUser.set(Number(s.seat_no), s.user_id);
  for (let i = 0; i < freeStus.length && i < seatOrder.length; i++) seatToUser.set(seatOrder[i], freeStus[i].user_id);

  const proposedRows = [];
  let changedCount = 0;
  for (const [no, uid2] of seatToUser) {
    const vc = variantForSeat(no, rowsN, spd, variants);
    proposedRows.push({ user_id: uid2, seat_no: no, variant_code: vc });
    if (oldSeatByUser.get(uid2) !== no) changedCount++;
  }
  const conflicts = findVariantConflicts(room, proposedRows);
  let variantWarning = '';
  if (variants.length && conflicts.length) {
    variantWarning = `Cảnh báo: có ${conflicts.length} chỗ trùng mã đề với chỗ ngồi cạnh/trước sau (cần đủ 4 mã đề).`;
  } else if (variants.length === 1) {
    variantWarning = 'Chỉ có 1 mã đề — không thể tránh trùng mã giữa các em ngồi cạnh nhau.';
  } else if (variants.length > 0 && variants.length < 4 && stus.length > 1) {
    variantWarning = `Đang dùng ${variants.length} mã đề (khuyên dùng 4 mã để tách cả hàng chéo).`;
  }

  if (preview) {
    return {
      preview: true,
      room_id: room.id,
      room_name: room.name,
      session_id: sid,
      pattern,
      variants,
      totalStudents: stus.length,
      usableCap: uCap,
      changedCount,
      lockedCount: lockedSeats.size,
      conflictCount: conflicts.length,
      variantWarning,
      isPublished: term.status === 'published',
    };
  }

  const t = now();
  tx(() => {
    for (const s of freeStus) run('UPDATE exam_term_room_students SET seat_no=NULL,variant_code=? WHERE term_id=? AND session_id=? AND room_id=? AND user_id=?', '', term.id, sid, room.id, s.user_id);
    for (const p of proposedRows) {
      run('UPDATE exam_term_room_students SET seat_no=?,variant_code=? WHERE term_id=? AND session_id=? AND room_id=? AND user_id=?', p.seat_no, p.variant_code, term.id, sid, room.id, p.user_id);
    }
    run(`INSERT INTO exam_seating_meta(term_id,session_id,room_id,pattern_used,variants_used,updated) VALUES(?,?,?,?,?,?)
      ON CONFLICT(term_id,session_id,room_id) DO UPDATE SET pattern_used=excluded.pattern_used, variants_used=excluded.variants_used, updated=excluded.updated`,
      term.id, sid, room.id, pattern, variants.join(', '), t);
    run('UPDATE exam_term_rooms SET ver=coalesce(ver,1)+1, updated=? WHERE id=?', t, room.id);
  });

  const out = getSeating(u, { term_id: term.id, room_id: room.id, session_id: sid });
  auditTerm(term.id, u, 'xếp chỗ ngồi', `${room.name} (${pattern}${variants.length ? ', mã ' + variants.join('/') : ''})`);
  return { ...out, variantWarning, capacityWarning: '', changedCount, beforeSnapshot };
}

/** Chỉ gán mã đề — GIỮ NGUYÊN 100% chỗ ngồi hiện có. */
export function assignVariantsOnly(u, d) {
  const term = termOf(u, d.term_id);
  const preview = d.preview === true;
  if (!preview && term.status === 'published' && d.confirm_published !== true) {
    throw new E('Đợt thi đã công bố — xác nhận trước khi gán lại mã đề.', 400, 'published_locked');
  }
  const room = one('SELECT * FROM exam_term_rooms WHERE id=? AND term_id=?', String(d.room_id || ''), term.id);
  if (!room) DENY();
  const links = roomSessionLinks(term.id);
  const sid = term.seating_mode === 'per_session' ? String(d.session_id || '') : '';
  if (term.seating_mode === 'per_session' && sid && links.sessions.length && !(links.roomSessionsMap[room.id] || []).includes(sid)) {
    throw new E('Phòng này không thi buổi này — hãy chọn đúng buổi của phòng.', 400, 'session_mismatch');
  }
  if (sid) ensureSessionSeatCopy(term.id, sid, room.id);
  const variants = (Array.isArray(d.variants) ? d.variants : String(d.variants || '').split(/[,\s;]+/)).map(x => String(x || '').trim()).filter(Boolean);
  if (!variants.length) throw new E('Nhập ít nhất 1 mã đề (ví dụ: 101, 102, 103, 104).');

  const rowsN = Number(room.rows_n) || 6, spd = Number(room.seats_per_desk) || 2;
  const stus = all(`SELECT rs.user_id, rs.seat_no, rs.variant_code, rs.locked
    FROM exam_term_room_students rs
    JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
    WHERE rs.term_id=? AND rs.session_id=? AND rs.room_id=?`, term.id, sid, room.id);
  const seated = stus.filter(s => s.seat_no != null);
  if (!seated.length) throw new E('Phòng này chưa có học sinh nào được xếp chỗ để gán mã đề.');

  const beforeSnapshot = stus.map(s => ({ user_id: s.user_id, seat_no: s.seat_no, variant_code: s.variant_code || '', locked: !!s.locked }));
  const proposed = seated.map(s => ({
    user_id: s.user_id,
    seat_no: Number(s.seat_no),
    old_code: s.variant_code || '',
    variant_code: variantForSeat(Number(s.seat_no), rowsN, spd, variants),
  }));
  const changedCount = proposed.filter(p => p.old_code !== p.variant_code).length;
  const conflicts = findVariantConflicts(room, proposed);
  let variantWarning = '';
  if (conflicts.length) variantWarning = `Cảnh báo: có ${conflicts.length} chỗ trùng mã đề với chỗ ngồi cạnh/trước sau (cần đủ 4 mã đề).`;
  else if (variants.length < 4 && seated.length > 1) variantWarning = `Đang dùng ${variants.length} mã đề (khuyên dùng 4 mã để tách cả hàng chéo).`;

  if (preview) {
    return {
      preview: true,
      room_id: room.id,
      room_name: room.name,
      session_id: sid,
      variants,
      totalSeated: seated.length,
      changedCount,
      conflictCount: conflicts.length,
      variantWarning,
      isPublished: term.status === 'published',
    };
  }

  const t = now();
  tx(() => {
    for (const p of proposed) {
      run('UPDATE exam_term_room_students SET variant_code=? WHERE term_id=? AND session_id=? AND room_id=? AND user_id=?', p.variant_code, term.id, sid, room.id, p.user_id);
    }
    const prevMeta = one('SELECT pattern_used FROM exam_seating_meta WHERE term_id=? AND session_id=? AND room_id=?', term.id, sid, room.id);
    run(`INSERT INTO exam_seating_meta(term_id,session_id,room_id,pattern_used,variants_used,updated) VALUES(?,?,?,?,?,?)
      ON CONFLICT(term_id,session_id,room_id) DO UPDATE SET variants_used=excluded.variants_used, updated=excluded.updated`,
      term.id, sid, room.id, prevMeta?.pattern_used || '', variants.join(', '), t);
    run('UPDATE exam_term_rooms SET ver=coalesce(ver,1)+1, updated=? WHERE id=?', t, room.id);
  });
  const out = getSeating(u, { term_id: term.id, room_id: room.id, session_id: sid });
  auditTerm(term.id, u, 'gán mã đề giữ nguyên chỗ', `${room.name} (${variants.join('/')})`);
  return { ...out, variantWarning, changedCount, beforeSnapshot };
}

/** Hoàn tác nhanh về ảnh chụp trước khi xếp chỗ hoặc gán mã đề. */
export function restoreSeatingSnapshot(u, d) {
  const term = termOf(u, d.term_id);
  const room = one('SELECT * FROM exam_term_rooms WHERE id=? AND term_id=?', String(d.room_id || ''), term.id);
  if (!room) DENY();
  const sid = term.seating_mode === 'per_session' ? String(d.session_id || '') : '';
  const snap = Array.isArray(d.snapshot) ? d.snapshot : [];
  if (!snap.length) throw new E('Không có dữ liệu để hoàn tác.');
  const t = now();
  tx(() => {
    for (const item of snap) {
      run('UPDATE exam_term_room_students SET seat_no=?, variant_code=?, locked=? WHERE term_id=? AND session_id=? AND room_id=? AND user_id=?',
        item.seat_no == null ? null : Number(item.seat_no), String(item.variant_code || ''), item.locked ? 1 : 0, term.id, sid, room.id, String(item.user_id));
    }
    run('UPDATE exam_term_rooms SET ver=coalesce(ver,1)+1, updated=? WHERE id=?', t, room.id);
  });
  auditTerm(term.id, u, 'hoàn tác sơ đồ', room.name);
  return getSeating(u, { term_id: term.id, room_id: room.id, session_id: sid });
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
    run(`INSERT INTO exam_seating_meta(term_id,session_id,room_id,pattern_used,variants_used,updated) VALUES(?,?,?,?,?,?)
      ON CONFLICT(term_id,session_id,room_id) DO UPDATE SET pattern_used='manual', updated=excluded.updated`,
      term.id, sid, room.id, 'manual', '', now());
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

export function exportTermRoomsXlsx(u, termId, opts = {}) {
  const data = listTermRooms(u, { term_id: termId });
  const term = data.term;
  const links = roomSessionLinks(term.id);
  const sessMap = new Map(links.sessions.map(s => [s.id, s]));
  const fmtVn = iso => { const p = String(iso || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(iso || ''); };
  const filterRoomId = opts.room_id ? String(opts.room_id) : '';
  const filterRoomIds = Array.isArray(opts.room_ids) && opts.room_ids.length ? new Set(opts.room_ids.map(String)) : null;
  const filterSessId = opts.session_id ? String(opts.session_id) : '';

  const targetRooms = filterRoomIds
    ? data.rooms.filter(r => filterRoomIds.has(r.id))
    : filterRoomId ? data.rooms.filter(r => r.id === filterRoomId) : data.rooms;
  const rows = [];
  let stt = 0;

  for (const r of targetRooms) {
    const sids = term.seating_mode === 'per_session'
      ? (filterSessId ? [filterSessId] : (links.roomSessionsMap[r.id]?.length ? links.roomSessionsMap[r.id] : ['']))
      : [''];
    for (const sid of sids) {
      const sObj = sid ? sessMap.get(sid) : null;
      const sessLbl = sObj ? `${sObj.subject_name} (${fmtVn(sObj.exam_date)} ${sObj.start_time})` : '';
      let stus;
      if (sid) {
        const sRows = all(`SELECT rs.user_id, rs.seat_no, rs.variant_code, ts.sbd, u.name, u.dob, c.name class_name
          FROM exam_term_room_students rs
          JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
          JOIN users u ON u.id=rs.user_id
          LEFT JOIN classes c ON c.id=ts.class_id
          WHERE rs.term_id=? AND rs.session_id=? AND rs.room_id=?
          ORDER BY coalesce(rs.seat_no, 9999), ts.sbd, u.name`, term.id, sid, r.id);
        stus = sRows.length ? sRows : r.students;
      } else {
        stus = r.students;
      }
      if (!stus.length) {
        // Fallback an toàn: lấy học sinh trong phòng từ bất kỳ session_id nào nếu session_id='' trống
        stus = all(`SELECT rs.user_id, rs.seat_no, rs.variant_code, ts.sbd, u.name, u.dob, c.name class_name
          FROM exam_term_room_students rs
          JOIN exam_term_students ts ON ts.term_id=rs.term_id AND ts.user_id=rs.user_id AND ts.removed=0
          JOIN users u ON u.id=rs.user_id
          LEFT JOIN classes c ON c.id=ts.class_id
          WHERE rs.term_id=? AND rs.room_id=?
          GROUP BY rs.user_id
          ORDER BY coalesce(rs.seat_no, 9999), ts.sbd, u.name`, term.id, r.id);
      }
      for (const s of stus) {
        stt++;
        rows.push([
          stt,
          r.name,
          r.location || '',
          s.seat_no ?? '',
          String(s.sbd || ''),
          s.name,
          fmtVn(s.dob || ''),
          s.class_name || '',
          s.variant_code || '',
          sessLbl,
          r.proctor1_name || '',
          r.proctor2_name || '',
        ]);
      }
    }
  }

  if (!rows.length) throw new E('Không có học sinh nào trong phòng thi đã chọn để xuất Excel.');
  const buf = xlsxBuffer({
    name: filterRoomId && targetRooms[0] ? `Phong ${targetRooms[0].name}`.slice(0, 31) : 'SBD Phong thi',
    header: ['STT', 'Phòng thi', 'Địa điểm', 'Số chỗ', 'Số báo danh', 'Họ và tên', 'Ngày sinh', 'Lớp', 'Mã đề', 'Buổi thi', 'Giám thị 1', 'Giám thị 2'],
    widths: [6, 14, 14, 9, 14, 24, 12, 16, 9, 26, 18, 18],
    monoCols: [4],
    centerCols: [0, 3, 4, 6, 8],
    rows,
  });
  const suffix = filterRoomId && targetRooms[0] ? targetRooms[0].name.replace(/[^a-zA-Z0-9_-]/g, '') : term.id.slice(0, 6);
  return { filename: `edumax-sbd-phong-thi-${suffix}.xlsx`, row_count: rows.length, xlsx: buf.toString('base64') };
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
  const isClone = /bản sao|copy/i.test(term.title || '');
  if (isClone && d.send_notify === true && d.confirm_clone_notify !== true) {
    throw new E('Đây là đợt thi BẢN SAO. Mặc định không gửi thông báo cho học sinh — hãy xác nhận riêng nếu bạn thật sự muốn gửi.', 409, 'confirm_clone_notify');
  }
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
function isStudentOddTime(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return false;
  const h = Number(m[1]);
  return h < 6 || h >= 21;
}

/** Tính Dãy, Bàn, Ghế trái/phải và câu chỉ đường bằng lời — khớp 100% với aisleDeskOf() ở Excel và sơ đồ GV. */
export function seatPositionInfo(seatNo, rowsN = 6, spd = 2, doorPos = 'right') {
  if (!seatNo || seatNo < 1) return { day: null, ban: null, side: '', direction: '' };
  const r = Math.max(1, Number(rowsN) || 6);
  const k = Math.max(1, Number(spd) || 2);
  const perAisle = r * k;
  const zero = Number(seatNo) - 1;
  const day = Math.floor(zero / perAisle) + 1;
  const ban = Math.floor((zero % perAisle) / k) + 1;
  const inDesk = zero % k;
  let side = '';
  let sidePhrase = '';
  if (k === 2) {
    // Phòng chuẩn nhìn lên bảng: cửa bên phải (door_pos='right'), ghế số nhỏ (inDesk=0) gần cửa = Ghế phải; inDesk=1 = Ghế trái.
    const isRight = doorPos === 'left' ? inDesk === 1 : inDesk === 0;
    side = isRight ? 'Ghế phải' : 'Ghế trái';
    sidePhrase = isRight ? 'ghế bên phải khi nhìn lên bảng' : 'ghế bên trái khi nhìn lên bảng';
  } else {
    side = `Ghế ${inDesk + 1}`;
    sidePhrase = `ghế số ${inDesk + 1} tính từ phía cửa`;
  }
  const direction = `Từ cửa vào: dãy ${day}, bàn thứ ${ban} tính từ bảng xuống, ${sidePhrase}.`;
  return { day, ban, side, direction };
}

export function studentExamOverview(u, { recordView = true } = {}) {
  if (u.role !== 'student') return { server_now: now(), terms: [] };
  const tNow = now();
  const myTerms = all(`SELECT t.id, t.title, t.school_year, t.start_date, t.end_date, t.updated,
    ts.sbd, ts.prev_sbd, ts.class_id, c.name class_name, c.grade
    FROM exam_terms t
    JOIN exam_term_students ts ON ts.term_id=t.id AND ts.user_id=? AND ts.removed=0
    LEFT JOIN classes c ON c.id=ts.class_id
    WHERE t.status='published'
    ORDER BY t.start_date ASC, t.created DESC`, u.id);

  // Mục E3: Ghi nhận học sinh đã xem lịch thi (không ghi khi giáo viên "Xem như học sinh")
  if (recordView && myTerms.length) {
    try {
      for (const t of myTerms) {
        run(`INSERT INTO exam_student_views(term_id,user_id,first_seen_at,last_seen_at,seen_sbd) VALUES(?,?,?,?,?)
             ON CONFLICT(term_id,user_id) DO UPDATE SET last_seen_at=excluded.last_seen_at, seen_sbd=excluded.seen_sbd`,
          t.id, u.id, tNow, tNow, t.sbd || '');
      }
    } catch { }
  }

  const loadSeat = (termId, sessionId) => one(`SELECT rs.seat_no, r.name room_name, r.location, r.rows_n, r.cols_n, r.seats_per_desk, r.broken_seats, r.broken_desks, r.door_pos, r.desk_pos
    FROM exam_term_room_students rs JOIN exam_term_rooms r ON r.id=rs.room_id
    WHERE rs.term_id=? AND rs.session_id=? AND rs.user_id=?`, termId, sessionId, u.id);

  const packSeat = s => {
    if (!s) return { room_name: '', location: '', seat_no: null, day: null, ban: null, side: '', direction: '', room_grid: null };
    const doorPos = s.door_pos || 'right';
    const deskPos = s.desk_pos || 'left';
    const rowsN = Number(s.rows_n) || 6;
    const colsN = Number(s.cols_n) || 4;
    const spd = Number(s.seats_per_desk) || 2;
    const pos = seatPositionInfo(s.seat_no, rowsN, spd, doorPos);
    return {
      room_name: s.room_name || '',
      location: s.location || '',
      seat_no: s.seat_no ?? null,
      ...pos,
      room_grid: {
        rows_n: rowsN, cols_n: colsN, seats_per_desk: spd,
        broken_seats: J(s.broken_seats, []), broken_desks: J(s.broken_desks, []),
        door_pos: doorPos, desk_pos: deskPos,
      },
    };
  };

  return {
    server_now: tNow,
    student_name: u.name,
    student_dob: u.dob || '',
    terms: myTerms.map(t => {
      const baseSeat = packSeat(loadSeat(t.id, ''));
      const allSess = all(`SELECT id, subject_name, grade, scope, class_ids, exam_date, arrive_time, start_time, duration_min, mode, contest_id, notes
        FROM exam_term_sessions WHERE term_id=?
        ORDER BY exam_date ASC, start_time ASC`, t.id);
      const sessions = allSess
        .filter(s => sessionAppliesTo(s, { class_id: t.class_id, grade: t.grade }))
        .map(s => {
          const perSeatRow = loadSeat(t.id, s.id);
          const sp = perSeatRow ? packSeat(perSeatRow) : baseSeat;
          // Mục G2: Buổi thi trước 06:00 hoặc sau 21:00 -> học sinh thấy "Giờ thi đang được xác nhận", không hiện giờ sai!
          const odd = isStudentOddTime(s.start_time) || isStudentOddTime(s.arrive_time);
          const startMs = !odd && s.exam_date && s.start_time ? Date.parse(`${s.exam_date}T${s.start_time}:00+07:00`) : null;
          const endMs = startMs ? startMs + (Number(s.duration_min) || 60) * 60_000 : null;
          const isPast = !!(endMs && endMs < tNow);
          return {
            id: s.id,
            subject_name: s.subject_name,
            grade: s.grade,
            scope: s.scope === 'class' ? 'class' : 'common',
            exam_date: s.exam_date,
            arrive_time: odd ? '' : s.arrive_time,
            start_time: odd ? '' : s.start_time,
            time_pending: odd,
            duration_min: Number(s.duration_min) || 60,
            mode: s.mode,
            contest_id: s.contest_id,
            notes: s.notes || '',
            start_ms: startMs,
            end_ms: endMs,
            is_past: isPast,
            status_label: isPast ? 'Đã thi' : (odd ? 'Dự kiến' : 'Chính thức'),
            ...sp,
          };
        });
      // Nếu có buổi có seat riêng thì lấy buổi gần nhất làm đại diện cho thẻ đợt
      const firstSeated = sessions.find(x => x.seat_no != null) || baseSeat;
      return {
        id: t.id,
        title: t.title,
        school_year: t.school_year,
        start_date: t.start_date,
        end_date: t.end_date,
        updated: t.updated || tNow,
        class_name: t.class_name || '',
        sbd: t.sbd || '',
        prev_sbd: t.prev_sbd || '',
        room_name: firstSeated.room_name || baseSeat.room_name || '',
        location: firstSeated.location || baseSeat.location || '',
        seat_no: firstSeated.seat_no ?? baseSeat.seat_no ?? null,
        day: firstSeated.day ?? baseSeat.day ?? null,
        ban: firstSeated.ban ?? baseSeat.ban ?? null,
        side: firstSeated.side || baseSeat.side || '',
        direction: firstSeated.direction || baseSeat.direction || '',
        room_grid: firstSeated.room_grid || baseSeat.room_grid || null,
        sessions,
      };
    }),
  };
}

/** Lấy danh sách buổi thi sắp tới (mặc định 14 ngày tới) cho trang "Hôm nay"
 *  của cả giáo viên/quản trị và học sinh, lấy trực tiếp từ danh mục Thi. */
export function upcomingExamSessionsForUser(u, daysAhead = 14) {
  if (!u) return [];
  const vnNow = new Date(now() + 7 * 36e5);
  const todayIso = vnNow.toISOString().slice(0, 10);
  const endIso = new Date(vnNow.getTime() + daysAhead * 864e5).toISOString().slice(0, 10);

  if (u.role === 'student') {
    const ov = studentExamOverview(u);
    const out = [];
    for (const tm of (ov.terms || [])) {
      for (const s of (tm.sessions || [])) {
        if (!s.exam_date || s.exam_date < todayIso || s.exam_date > endIso) continue;
        out.push({
          id: s.id,
          term_id: tm.id,
          term_title: tm.title,
          class_name: tm.class_name || '',
          student_name: ov.student_name || '',
          student_dob: ov.student_dob || '',
          subject_name: s.subject_name,
          exam_date: s.exam_date,
          arrive_time: s.arrive_time,
          start_time: s.start_time,
          time_pending: !!s.time_pending,
          duration_min: s.duration_min,
          mode: s.mode,
          start_ms: s.start_ms,
          end_ms: s.end_ms,
          is_past: !!s.is_past,
          status_label: s.status_label || 'Chính thức',
          room_name: s.room_name || tm.room_name || '',
          location: s.location || tm.location || '',
          seat_no: s.seat_no ?? tm.seat_no ?? null,
          day: s.day ?? tm.day ?? null,
          ban: s.ban ?? tm.ban ?? null,
          side: s.side || tm.side || '',
          direction: s.direction || tm.direction || '',
          room_grid: s.room_grid || tm.room_grid || null,
          sbd: tm.sbd || '',
          prev_sbd: tm.prev_sbd || '',
          updated: tm.updated || ov.server_now,
          server_now: ov.server_now,
          notes: s.notes || '',
        });
      }
    }
    return out.sort((a, b) => (a.is_past - b.is_past) || (a.exam_date + (a.start_time || '99:99')).localeCompare(b.exam_date + (b.start_time || '99:99')));
  }

  // Giáo viên / Quản trị: lấy các buổi thi trong 14 ngày tới của các đợt chưa kết thúc
  const isAdmin = u.role === 'admin';
  const myClassIds = isAdmin ? null : new Set(all('SELECT id FROM classes WHERE teacher_id=? AND archived=0', u.id).map(x => x.id));
  const rows = all(`SELECT s.*, t.title term_title, t.status term_status, t.owner term_owner
    FROM exam_term_sessions s
    JOIN exam_terms t ON t.id=s.term_id
    WHERE t.status <> 'ended' AND s.exam_date >= ? AND s.exam_date <= ?
    ORDER BY s.exam_date ASC, s.start_time ASC`, todayIso, endIso);

  const clsNameMap = new Map(all('SELECT id, name FROM classes').map(c => [String(c.id), c.name]));
  const nowMs = now();
  const out = [];
  for (const s of rows) {
    const cids = J(s.class_ids, []).map(String);
    if (!isAdmin && s.term_owner !== u.id) {
      const touchesMine = cids.some(id => myClassIds.has(id));
      if (!touchesMine) continue;
    }
    const startMs = Date.parse(`${s.exam_date}T${s.start_time || '00:00'}:00+07:00`);
    const endMs = Number.isFinite(startMs) ? startMs + (Number(s.duration_min) || 45) * 60_000 : null;
    // A2: Buổi thi đã kết thúc thì rời danh sách "Thi sắp tới"
    if (endMs && endMs <= nowMs) continue;
    out.push({
      id: s.id,
      term_id: s.term_id,
      term_title: s.term_title,
      term_status: s.term_status,
      subject_name: s.subject_name,
      scope: s.scope === 'class' ? 'class' : 'common',
      grade: s.grade,
      class_names: cids.map(id => clsNameMap.get(id)).filter(Boolean),
      exam_date: s.exam_date,
      arrive_time: s.arrive_time,
      start_time: s.start_time,
      start_ms: Number.isFinite(startMs) ? startMs : null,
      end_ms: endMs,
      is_past: false,
      duration_min: s.duration_min,
      mode: s.mode,
      odd_time: isOddExamTime(s.arrive_time) || isOddExamTime(s.start_time),
      notes: s.notes || '',
    });
  }
  return out;
}


/* ---------- Đợt 2 (Mục D3, E3, G1, G3): Theo dõi học sinh đã xem, Bảng Sẵn sàng & Xem như học sinh ---------- */
run(`CREATE TABLE IF NOT EXISTS exam_student_views(
  term_id TEXT NOT NULL REFERENCES exam_terms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  seen_sbd TEXT DEFAULT '',
  PRIMARY KEY(term_id, user_id)
)`);
try { run('CREATE INDEX IF NOT EXISTS i_exam_sess_date ON exam_term_sessions(exam_date, start_time)'); } catch { }

export function examReadinessSummary(u, d = {}) {
  const term = termOf(u, d.term_id);
  const stus = all(`SELECT ts.user_id, ts.class_id, ts.sbd, u.name, u.username, u.dob, c.name class_name, c.grade
    FROM exam_term_students ts
    JOIN users u ON u.id=ts.user_id
    LEFT JOIN classes c ON c.id=ts.class_id
    WHERE ts.term_id=? AND ts.removed=0`, term.id);
  stus.sort((a, b) => compareViName(a.name, b.name));

  const sessions = all('SELECT * FROM exam_term_sessions WHERE term_id=? ORDER BY exam_date ASC, start_time ASC', term.id);
  const seats = all(`SELECT rs.user_id, rs.session_id, rs.seat_no, r.name room_name, r.location, r.rows_n, r.seats_per_desk, r.door_pos
    FROM exam_term_room_students rs JOIN exam_term_rooms r ON r.id=rs.room_id
    WHERE rs.term_id=?`, term.id);
  const views = new Map(all('SELECT user_id, last_seen_at, seen_sbd FROM exam_student_views WHERE term_id=?', term.id).map(v => [v.user_id, v]));

  const seatByUid = new Map();
  for (const s of seats) {
    if (!seatByUid.has(s.user_id) || s.session_id !== '') seatByUid.set(s.user_id, s);
  }

  const byClass = new Map();
  const slips = [];
  for (const st of stus) {
    const cid = st.class_id || '__none__';
    const cname = st.class_name || 'Khác';
    if (!byClass.has(cid)) {
      const clsSess = sessions.filter(s => sessionAppliesTo(s, { class_id: st.class_id, grade: st.grade }));
      const oddSess = clsSess.filter(s => isStudentOddTime(s.start_time) || isStudentOddTime(s.arrive_time));
      byClass.set(cid, {
        class_id: st.class_id || '',
        class_name: cname,
        total: 0,
        has_sbd: 0,
        has_room: 0,
        has_seat: 0,
        has_location: 0,
        session_count: clsSess.length,
        odd_time_count: oddSess.length,
        seen_count: 0,
        unseen_students: [],
      });
    }
    const g = byClass.get(cid);
    const seat = seatByUid.get(st.user_id);
    const v = views.get(st.user_id);
    g.total++;
    if (st.sbd) g.has_sbd++;
    if (seat?.room_name) g.has_room++;
    if (seat?.seat_no != null) g.has_seat++;
    if (seat?.location) g.has_location++;
    if (v) g.seen_count++;
    else g.unseen_students.push({ id: st.user_id, name: st.name, username: st.username, sbd: st.sbd || '' });

    const pos = seat?.seat_no != null ? seatPositionInfo(seat.seat_no, seat.rows_n || 6, seat.seats_per_desk || 2, seat.door_pos || 'right') : { day: null, ban: null, side: '', direction: '' };
    const clsSess = sessions.filter(s => sessionAppliesTo(s, { class_id: st.class_id, grade: st.grade }));
    const firstS = clsSess[0] || null;
    const odd = firstS ? (isStudentOddTime(firstS.start_time) || isStudentOddTime(firstS.arrive_time)) : false;
    slips.push({
      user_id: st.user_id,
      name: st.name,
      username: st.username,
      dob: st.dob || '',
      class_id: st.class_id || '',
      class_name: cname,
      sbd: st.sbd || '',
      room_name: seat?.room_name || '',
      location: seat?.location || '',
      seat_no: seat?.seat_no ?? null,
      ...pos,
      subject_name: firstS?.subject_name || '',
      exam_date: firstS?.exam_date || '',
      start_time: odd ? '' : (firstS?.start_time || ''),
      arrive_time: odd ? '' : (firstS?.arrive_time || ''),
      time_pending: odd,
      duration_min: firstS?.duration_min || 45,
      seen_at: v?.last_seen_at || null,
    });
  }

  const classes = [...byClass.values()].sort((a, b) => a.class_name.localeCompare(b.class_name, 'vi'));
  const totalSeen = classes.reduce((a, c) => a + c.seen_count, 0);
  return {
    term: { id: term.id, title: term.title, school_year: term.school_year, status: term.status, updated: term.updated },
    total_students: stus.length,
    total_seen: totalSeen,
    total_unseen: Math.max(0, stus.length - totalSeen),
    classes,
    slips,
  };
}

/** Mục G3: Giáo viên "Xem như học sinh" — chọn 1 em để xem đúng màn hình em đó sẽ thấy (chỉ đọc, không ghi đã xem, không lộ mã đề). */
export function studentExamPreviewForTeacher(u, d = {}) {
  const term = termOf(u, d.term_id);
  const stuId = String(d.user_id || '').trim();
  const inTerm = one('SELECT 1 FROM exam_term_students WHERE term_id=? AND user_id=? AND removed=0', term.id, stuId);
  if (!inTerm) throw new E('Học sinh này không nằm trong đợt thi.', 404);
  const stu = one('SELECT id, name, username, dob, role FROM users WHERE id=?', stuId);
  if (!stu) throw new E('Không tìm thấy học sinh.', 404);
  const ov = studentExamOverview({ ...stu, role: 'student' }, { recordView: false });
  const myTerm = (ov.terms || []).find(t => t.id === term.id) || null;
  return {
    server_now: ov.server_now,
    student_name: stu.name,
    student_dob: stu.dob || '',
    term_status: term.status,
    term: myTerm,
    note: term.status !== 'published' ? 'Đợt thi đang ở trạng thái Nháp — học sinh chỉ thấy sau khi Công bố.' : '',
  };
}
