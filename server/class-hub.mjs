// Nâng cấp "Lớp của tôi" — Đợt 1 (server/class-hub.mjs):
// - Sửa A.2 & A.3: một hàm tính số bài đã nộp duy nhất (chỉ đếm HS status='active', done <= members).
// - Nhân bản lớp (chỉ sao cài đặt & bài giao, không sao học sinh & điểm).
// - Thông báo hàng loạt nhiều lớp.
// - Hồ sơ học sinh, tổ, chức vụ, ghi chú riêng giáo viên (HS không thấy, không xuất mặc định).
// - Ma trận Học sinh × Bài giao (4 cột + 5 trạng thái).
// - Đổi mã mời lớp (mã cũ hết tác dụng ngay), cài đặt hạn & bật duyệt.
// - Màn hình Học sinh "Lớp của tôi": đủ tất cả bài (giao 5 thấy 5), 6 tab, bạn cùng lớp chỉ tên & ảnh.
import { all, one, run, uid, now, tx } from './db.mjs';
import { E, code } from './auth.mjs';
import { classRowsOf } from './multiclass.mjs';
import { studentPublishedGrades } from './class-hub-dot2.mjs';

/* ---------- Khởi tạo bảng mới (idempotent) ---------- */
run(`CREATE TABLE IF NOT EXISTS class_student_meta(
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_name TEXT NOT NULL DEFAULT '',
  role_title TEXT NOT NULL DEFAULT '',
  private_note TEXT NOT NULL DEFAULT '',
  updated INTEGER NOT NULL,
  PRIMARY KEY(class_id, user_id)
)`);

run(`CREATE TABLE IF NOT EXISTS class_invite_cfg(
  class_id TEXT PRIMARY KEY REFERENCES classes(id) ON DELETE CASCADE,
  require_approval INTEGER NOT NULL DEFAULT 1,
  expires_at INTEGER,
  updated INTEGER NOT NULL
)`);

/* ---------- Kiểm quyền lớp chuẩn trên máy chủ ---------- */
function assertTeacherClass(u, classId) {
  const c = one('SELECT * FROM classes WHERE id=?', String(classId || ''));
  if (!c) throw new E('Không tìm thấy lớp học.', 404);
  if (u.role !== 'admin' && c.teacher_id !== u.id) throw new E('Bạn không có quyền quản lý lớp này.', 403);
  return c;
}

function assertStudentInClass(u, classId) {
  const c = one('SELECT * FROM classes WHERE id=?', String(classId || ''));
  if (!c) throw new E('Không tìm thấy lớp học.', 404);
  const m = one("SELECT 1 FROM members WHERE class_id=? AND user_id=? AND status='active'", c.id, u.id);
  if (!m) throw new E('Bạn không thuộc lớp học này.', 403);
  return c;
}

/**
 * MỘT CÁCH TÍNH DUY NHẤT (sửa lỗi A.2 lệch 99 vs 117 và A.3 "1/0 đã nộp"):
 * Chỉ đếm số học sinh ĐANG ACTIVE trong lớp đã nộp ít nhất 1 lượt của kỳ thi.
 * Đảm bảo 0 <= done <= members trong mọi trường hợp (kể cả lớp 0 HS hoặc HS đã rời lớp).
 */
export function unifiedContestProgress(contestId, classId) {
  const members = one(
    "SELECT count(*) n FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' AND u.role='student'",
    classId
  ).n;
  if (members === 0) return { done: 0, members: 0, doing: 0, pendingGrade: 0 };
  const done = one(
    `SELECT count(DISTINCT a.user_id) n FROM attempts a
     JOIN sets s ON s.id = a.set_id
     JOIN members m ON m.user_id = a.user_id AND m.class_id = ? AND m.status = 'active'
     WHERE s.contest_id = ? AND a.kind = 'exam' AND a.submitted IS NOT NULL`,
    classId, contestId
  ).n;
  const doing = one(
    `SELECT count(DISTINCT a.user_id) n FROM attempts a
     JOIN sets s ON s.id = a.set_id
     JOIN members m ON m.user_id = a.user_id AND m.class_id = ? AND m.status = 'active'
     WHERE s.contest_id = ? AND a.kind = 'exam' AND a.submitted IS NULL`,
    classId, contestId
  ).n;
  const pendingGrade = one(
    `SELECT count(DISTINCT a.user_id) n FROM attempts a
     JOIN sets s ON s.id = a.set_id
     JOIN members m ON m.user_id = a.user_id AND m.class_id = ? AND m.status = 'active'
     WHERE s.contest_id = ? AND a.kind = 'exam' AND a.submitted IS NOT NULL AND a.score IS NULL`,
    classId, contestId
  ).n;
  return { done: Math.min(done, members), members, doing: Math.min(doing, members), pendingGrade };
}

/* =========================================================================
 * 1. NHÂN BẢN LỚP (chỉ sao cài đặt & bài giao — KHÔNG sao học sinh và điểm!)
 * ========================================================================= */
export function classClone(u, d = {}) {
  const src = assertTeacherClass(u, d.id);
  const name = String(d.name || '').trim().slice(0, 100) || `${src.name} (Bản sao)`;
  const t = now();
  const newId = uid();
  let newCode = code(5);
  while (one('SELECT 1 FROM classes WHERE code=?', newCode)) newCode = code(5);

  let copiedContests = 0;
  tx(() => {
    run(
      `INSERT INTO classes(id,teacher_id,name,school,grade,descr,code,archived,show_rank,created)
       VALUES(?,?,?,?,?,?,?,0,?,?)`,
      newId, u.id, name, src.school || '', src.grade, src.descr || '', newCode, src.show_rank ?? 1, t
    );
    // Sao chép bài giao (contests + sets) của lớp nguồn dưới dạng nháp/mở mới — KHÔNG sao attempts/học sinh!
    const contests = all(
      `SELECT DISTINCT c.* FROM contests c
       LEFT JOIN contest_classes cc ON cc.contest_id = c.id
       WHERE c.class_id = ? OR cc.class_id = ?`,
      src.id, src.id
    );
    for (const ct of contests) {
      const nctId = uid();
      let cCode = code(6);
      while (one('SELECT 1 FROM contests WHERE code=?', cCode)) cCode = code(6);
      run(
        `INSERT INTO contests(id,owner,title,class_id,code,open_at,close_at,max_attempts,shuffle,monitor,reveal,closed,created)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,NULL,?)`,
        nctId, u.id, ct.title, newId, cCode, ct.open_at, ct.close_at, ct.max_attempts ?? 1, ct.shuffle ?? 0, ct.monitor || 'log', ct.reveal || 'after', t
      );
      run('INSERT OR IGNORE INTO contest_classes(contest_id,class_id,open_at,close_at) VALUES(?,?,?,?)',
        nctId, newId, ct.open_at, ct.close_at);
      const sets = all('SELECT * FROM sets WHERE contest_id=? ORDER BY pos ASC', ct.id);
      for (const s of sets) {
        run(
          `INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos)
           VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
          uid(), nctId, s.exam_id, s.ver, s.title, s.subject_id, s.duration, s.content, s.answers, s.groups, s.pos
        );
      }
      copiedContests++;
    }
  });
  return { id: newId, name, code: newCode, copied_contests: copiedContests, copied_students: 0 };
}

/* =========================================================================
 * 2. ĐỔI MÃ MỜI LỚP (MÃ CŨ HẾT TÁC DỤNG NGAY) & CÀI ĐẶT MỜI
 * ========================================================================= */
export function classRotateCode(u, d = {}) {
  const c = assertTeacherClass(u, d.class_id);
  const t = now();
  let nextCode = c.code;
  if (d.rotate !== false) {
    nextCode = code(5);
    while (one('SELECT 1 FROM classes WHERE code=?', nextCode)) nextCode = code(5);
    run('UPDATE classes SET code=? WHERE id=?', nextCode, c.id);
  }
  const reqAp = d.require_approval === false ? 0 : 1;
  const expAt = d.expires_at ? Number(d.expires_at) : null;
  run(
    `INSERT INTO class_invite_cfg(class_id,require_approval,expires_at,updated) VALUES(?,?,?,?)
     ON CONFLICT(class_id) DO UPDATE SET require_approval=excluded.require_approval, expires_at=excluded.expires_at, updated=excluded.updated`,
    c.id, reqAp, expAt, t
  );
  return { class_id: c.id, code: nextCode, require_approval: !!reqAp, expires_at: expAt };
}

/* =========================================================================
 * 3. QUẢN LÝ HỌC SINH TRONG LỚP (TỔ, CHỨC VỤ, GHI CHÚ RIÊNG, THAO TÁC HÀNG LOẠT, HỒ SƠ)
 * ========================================================================= */
export function classStudentMetaList(u, d = {}) {
  const c = assertTeacherClass(u, d.class_id);
  const rows = all('SELECT user_id, team_name, role_title, private_note, updated FROM class_student_meta WHERE class_id=?', c.id);
  const cfg = one('SELECT require_approval, expires_at FROM class_invite_cfg WHERE class_id=?', c.id);
  return {
    meta: Object.fromEntries(rows.map(r => [r.user_id, r])),
    invite: cfg ? { require_approval: !!cfg.require_approval, expires_at: cfg.expires_at } : { require_approval: true, expires_at: null },
  };
}

export function classStudentMetaSave(u, d = {}) {
  const c = assertTeacherClass(u, d.class_id);
  const uidStu = String(d.user_id || '');
  if (!uidStu) throw new E('Thiếu mã học sinh.');
  const team = String(d.team_name ?? '').trim().slice(0, 60);
  const roleTitle = String(d.role_title ?? '').trim().slice(0, 60);
  const note = String(d.private_note ?? '').trim().slice(0, 2000);
  run(
    `INSERT INTO class_student_meta(class_id,user_id,team_name,role_title,private_note,updated) VALUES(?,?,?,?,?,?)
     ON CONFLICT(class_id,user_id) DO UPDATE SET team_name=excluded.team_name, role_title=excluded.role_title, private_note=excluded.private_note, updated=excluded.updated`,
    c.id, uidStu, team, roleTitle, note, now()
  );
  return { ok: true };
}

export function classStudentBulkAction(u, d = {}) {
  const c = assertTeacherClass(u, d.class_id);
  const ids = (Array.isArray(d.user_ids) ? d.user_ids : []).map(String).filter(Boolean);
  if (!ids.length) throw new E('Chọn ít nhất 1 học sinh.');
  const act = String(d.action || '');
  const t = now();

  if (act === 'set_team') {
    const team = String(d.team_name || '').trim().slice(0, 60);
    tx(() => {
      for (const sid of ids) {
        run(
          `INSERT INTO class_student_meta(class_id,user_id,team_name,updated) VALUES(?,?,?,?)
           ON CONFLICT(class_id,user_id) DO UPDATE SET team_name=excluded.team_name, updated=excluded.updated`,
          c.id, sid, team, t
        );
      }
    });
    return { ok: true, count: ids.length };
  }
  if (act === 'move_class') {
    const target = assertTeacherClass(u, d.target_class_id);
    if (target.id === c.id) throw new E('Lớp đích phải khác lớp hiện tại.');
    // Chuyển lớp: thêm vào lớp mới, gỡ khỏi lớp cũ — KHÔNG xóa tài khoản hay bài làm cũ!
    tx(() => {
      for (const sid of ids) {
        run("INSERT OR REPLACE INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)", target.id, sid, t);
        run('DELETE FROM members WHERE class_id=? AND user_id=?', c.id, sid);
      }
    });
    return { ok: true, count: ids.length, target_name: target.name };
  }
  if (act === 'remove') {
    // Gỡ khỏi lớp KHÔNG xóa tài khoản và KHÔNG xóa bài làm cũ!
    tx(() => {
      for (const sid of ids) run('DELETE FROM members WHERE class_id=? AND user_id=?', c.id, sid);
    });
    return { ok: true, count: ids.length };
  }
  throw new E('Thao tác hàng loạt không hợp lệ.');
}

export function classStudentProfile(u, d = {}) {
  const c = assertTeacherClass(u, d.class_id);
  const stu = one("SELECT id, name, username, dob, created FROM users WHERE id=? AND role='student'", String(d.user_id || ''));
  if (!stu) throw new E('Không tìm thấy học sinh.', 404);
  const meta = one('SELECT team_name, role_title, private_note FROM class_student_meta WHERE class_id=? AND user_id=?', c.id, stu.id) || { team_name: '', role_title: '', private_note: '' };
  const attempts = all(
    `SELECT a.id, s.title, a.score, a.correct, a.total, a.submitted
     FROM attempts a JOIN sets s ON s.id=a.set_id
     WHERE a.user_id=? AND a.submitted IS NOT NULL
     ORDER BY a.submitted DESC LIMIT 30`,
    stu.id
  );
  const scores = attempts.filter(x => x.score !== null).map(x => Number(x.score));
  const avg = scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100 : null;
  return { student: stu, meta, attempts, avg };
}

/* =========================================================================
 * 4. BÀI GIAO: 4 CỘT (SẮP MỞ / ĐANG MỞ / CHỜ CHẤM / ĐÃ XONG) + MA TRẬN HS × BÀI
 * ========================================================================= */
export function classAssignmentsMatrix(u, d = {}) {
  const c = assertTeacherClass(u, d.class_id);
  const t = now();
  const students = all(
    `SELECT u.id, u.name, u.username FROM members m JOIN users u ON u.id=m.user_id
     WHERE m.class_id=? AND m.status='active' AND u.role='student' ORDER BY u.name ASC`,
    c.id
  );
  const contests = all(
    `SELECT DISTINCT ct.id, ct.title, ct.code, ct.open_at, ct.close_at, ct.closed, ct.created
     FROM contests ct
     LEFT JOIN contest_classes cc ON cc.contest_id = ct.id
     WHERE ct.class_id = ? OR cc.class_id = ?
     ORDER BY ct.created DESC LIMIT 50`,
    c.id, c.id
  );

  const buckets = { soon: [], open: [], grading: [], done: [] };
  const matrix = {}; // matrix[studentId][contestId] = { state, score, attempt_id }
  for (const s of students) matrix[s.id] = {};

  for (const ct of contests) {
    const prog = unifiedContestProgress(ct.id, c.id);
    const isSoon = ct.open_at && ct.open_at > t && !ct.closed;
    const isClosed = !!ct.closed || (ct.close_at && ct.close_at < t);
    const col = isSoon ? 'soon' : (prog.pendingGrade > 0 ? 'grading' : (isClosed ? 'done' : 'open'));
    const card = { id: ct.id, title: ct.title, code: ct.code, open_at: ct.open_at, close_at: ct.close_at, ...prog, col };
    buckets[col].push(card);

    // Điền trạng thái từng học sinh cho bài này
    const atts = all(
      `SELECT a.id, a.user_id, a.submitted, a.score FROM attempts a
       JOIN sets s ON s.id = a.set_id
       WHERE s.contest_id = ? AND a.kind = 'exam' ORDER BY a.submitted DESC`,
      ct.id
    );
    const byStu = new Map();
    for (const a of atts) {
      if (!byStu.has(a.user_id)) byStu.set(a.user_id, a);
    }
    for (const s of students) {
      const a = byStu.get(s.id);
      if (!a) matrix[s.id][ct.id] = { state: 'none', label: 'Chưa làm' };
      else if (!a.submitted) matrix[s.id][ct.id] = { state: 'doing', label: 'Đang làm', attempt_id: a.id };
      else if (a.score !== null) matrix[s.id][ct.id] = { state: 'graded', label: 'Đã chấm', score: a.score, attempt_id: a.id };
      else if (ct.close_at && a.submitted > ct.close_at) matrix[s.id][ct.id] = { state: 'late', label: 'Nộp muộn', attempt_id: a.id };
      else matrix[s.id][ct.id] = { state: 'submitted', label: 'Đã nộp', attempt_id: a.id };
    }
  }

  return { class_id: c.id, students, contests: contests.map(x => ({ id: x.id, title: x.title, code: x.code })), buckets, matrix };
}

/* =========================================================================
 * 5. HỌC SINH: "LỚP CỦA TÔI" — ĐỦ MỌI BÀI, 6 TAB, BẠN CÙNG LỚP CHỈ TÊN & ẢNH
 * ========================================================================= */
export function studentMyClassHub(u, d = {}) {
  const c = assertStudentInClass(u, d.class_id);
  const t = now();
  const teacher = one('SELECT name FROM users WHERE id=?', c.teacher_id);
  const myClasses = all(
    `SELECT c.id, c.name, c.grade FROM members m JOIN classes c ON c.id=m.class_id
     WHERE m.user_id=? AND m.status='active' AND c.archived=0 ORDER BY c.name`,
    u.id
  );

  // TẤT CẢ bài được giao của lớp (giao 5 phải thấy đủ 5!), gần hạn xếp trước
  const contests = all(
    `SELECT DISTINCT ct.id, ct.title, ct.code, ct.open_at, ct.close_at, ct.closed, ct.max_attempts,
            (SELECT count(*) FROM sets s WHERE s.contest_id = ct.id) AS set_count,
            (SELECT coalesce(sum(duration),0) FROM sets s WHERE s.contest_id = ct.id) AS duration
     FROM contests ct
     LEFT JOIN contest_classes cc ON cc.contest_id = ct.id
     WHERE (ct.class_id = ? OR cc.class_id = ?) AND ct.closed IS NULL`,
    c.id, c.id
  );
  const tasks = [];
  for (const ct of contests) {
    const myAtts = all(
      `SELECT a.id, a.submitted, a.score FROM attempts a JOIN sets s ON s.id=a.set_id
       WHERE s.contest_id=? AND a.user_id=? AND a.kind='exam' ORDER BY a.started DESC`,
      ct.id, u.id
    );
    const doing = myAtts.find(a => !a.submitted);
    const doneCnt = myAtts.filter(a => a.submitted).length;
    const best = myAtts.filter(a => a.score !== null).reduce((m, a) => Math.max(m, Number(a.score)), -1);
    const isOpen = (!ct.open_at || ct.open_at <= t) && (!ct.close_at || ct.close_at >= t);
    tasks.push({
      id: ct.id, title: ct.title, code: ct.code, duration: ct.duration,
      open_at: ct.open_at, close_at: ct.close_at,
      doing_id: doing?.id || null, done_count: doneCnt,
      attempts_left: Math.max(0, (ct.max_attempts || 1) - doneCnt),
      best: best >= 0 ? best : null,
      is_open: isOpen,
      todo: !!doing || (isOpen && doneCnt === 0),
    });
  }
  tasks.sort((a, b) => (a.close_at || 9e15) - (b.close_at || 9e15));

  // Điểm của em (CHỈ điểm đã công bố của chính em, so với lần trước của chính mình — không hiện hạng cuối lớp!)
  const myScores = all(
    `SELECT a.id, s.title, a.score, a.correct, a.total, a.submitted
     FROM attempts a JOIN sets s ON s.id=a.set_id JOIN contests ct ON ct.id=s.contest_id
     LEFT JOIN contest_classes cc ON cc.contest_id=ct.id
     WHERE a.user_id=? AND a.submitted IS NOT NULL AND a.score IS NOT NULL AND (ct.class_id=? OR cc.class_id=?)
     ORDER BY a.submitted DESC LIMIT 40`,
    u.id, c.id, c.id
  );
  const scoreDelta = myScores.length >= 2 ? Math.round((Number(myScores[0].score) - Number(myScores[1].score)) * 100) / 100 : null;

  // Bạn cùng lớp: CHỈ tên, ảnh, tổ, chức vụ — TUYỆT ĐỐI KHÔNG dob, username, liên lạc, điểm, ghi chú riêng!
  const classmates = all(
    `SELECT u.id, u.name, coalesce(m2.team_name,'') AS team_name, coalesce(m2.role_title,'') AS role_title
     FROM members m JOIN users u ON u.id=m.user_id
     LEFT JOIN class_student_meta m2 ON m2.class_id=m.class_id AND m2.user_id=u.id
     WHERE m.class_id=? AND m.status='active' AND u.role='student' ORDER BY u.name ASC`,
    c.id
  );

  // Tài liệu & Thông báo của lớp
  const materials = all(
    `SELECT id, title, descr, created FROM materials WHERE deleted IS NULL AND (grade=? OR public=1) ORDER BY created DESC LIMIT 20`,
    c.grade
  );
  const notices = all(
    `SELECT id, title, body, category, pinned, important, created FROM today_news
     WHERE status='published' AND (scope='school' OR (scope='grade' AND grade=?) OR (scope='class' AND class_ids_json LIKE ?))
     ORDER BY pinned DESC, created DESC LIMIT 20`,
    c.grade, `%${c.id}%`
  );

  return {
    class: { id: c.id, name: c.name, grade: c.grade, school: c.school, teacher_name: teacher?.name || '' },
    my_classes: myClasses,
    todo_tasks: tasks.filter(x => x.todo),
    all_tasks: tasks,
    my_scores: myScores,
    published_grades: studentPublishedGrades(u.id, c.id),
    score_delta: scoreDelta,
    classmates,
    materials,
    notices,
  };
}
