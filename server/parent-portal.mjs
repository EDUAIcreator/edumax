// Phần 3: Phụ huynh theo dõi con bằng link ngắn (/ph/[token]) + mã xác nhận 6 số — server/parent-portal.mjs
// An toàn & riêng tư tuyệt đối:
// - Mã link >= 128 bit (160 bit base64url) & mã 6 số lưu dạng băm SHA-256; nhật ký không ghi nguyên link/mã.
// - Tối đa 3 link hoạt động mỗi học sinh; hết hạn mặc định 31/07 cuối năm học; thu hồi mất quyền mọi thiết bị ngay.
// - Sai 5 lần khóa 15 phút & báo giáo viên; nhớ thiết bị 90 ngày; chưa nhập đúng mã không lộ tên hay sự tồn tại của HS.
// - Chỉ trả điểm ĐÃ CÔNG BỐ, không lộ thứ hạng, bạn khác, mã đề thi, ghi chú riêng hay danh sách Cần hỗ trợ.
import { randomBytes, randomInt, createHash } from 'node:crypto';
import { all, one, run, tx, uid, now } from './db.mjs';
import { E, log } from './auth.mjs';
import { notify } from './notify.mjs';
import { avatarDescriptor } from './avatar.mjs';
import { lastSeenOf, relLabel } from './activity.mjs';
import { studentExamOverview } from './exam-ops.mjs';

run(`CREATE TABLE IF NOT EXISTS parent_links(
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Phụ huynh',
  token_hash TEXT NOT NULL UNIQUE,
  pin_hash TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  last_seen_at INTEGER,
  fail_count INTEGER NOT NULL DEFAULT 0,
  lock_until INTEGER
)`);
run(`CREATE INDEX IF NOT EXISTS i_pl_stu ON parent_links(student_id)`);

run(`CREATE TABLE IF NOT EXISTS parent_devices(
  id TEXT PRIMARY KEY,
  link_id TEXT NOT NULL REFERENCES parent_links(id) ON DELETE CASCADE,
  device_hash TEXT NOT NULL UNIQUE,
  ua TEXT DEFAULT '',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS parent_messages(
  id TEXT PRIMARY KEY,
  link_id TEXT NOT NULL REFERENCES parent_links(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  teacher_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'hoi-bai',
  body TEXT NOT NULL,
  reply TEXT DEFAULT '',
  replied_at INTEGER,
  created_at INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS parent_acks(
  id TEXT PRIMARY KEY,
  link_id TEXT NOT NULL REFERENCES parent_links(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  month_key TEXT NOT NULL,
  at INTEGER NOT NULL,
  UNIQUE(link_id, month_key)
)`);

run(`CREATE TABLE IF NOT EXISTS parent_teacher_prefs(
  teacher_id TEXT PRIMARY KEY,
  work_hours TEXT DEFAULT 'Thứ 2 – Thứ 6, 07:30 – 17:00',
  muted INTEGER NOT NULL DEFAULT 0
)`);

const H = s => createHash('sha256').update(String(s || '')).digest('hex');
const DAY = 864e5;
const DEVICE_TTL = 90 * DAY;

/** Hết hạn mặc định: 31/07 cuối năm học hiện tại (UTC+7). */
export function defaultSchoolYearExpiry(at = now()) {
  const vn = new Date(at + 7 * 36e5);
  const y = vn.getUTCMonth() + 1 >= 8 ? vn.getUTCFullYear() + 1 : vn.getUTCFullYear();
  return Date.parse(`${y}-07-31T23:59:59+07:00`);
}

function assertTeacherOfStudent(u, studentId) {
  if (!u || u.role === 'student') throw new E('Không có quyền quản lý link phụ huynh.', 403);
  const stu = one("SELECT * FROM users WHERE id=? AND role='student' AND status<>'deleted'", String(studentId || ''));
  if (!stu) throw new E('Không tìm thấy học sinh.', 404);
  if (u.role === 'admin') return stu;
  const ok = one(`SELECT 1 FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND c.teacher_id=? AND m.status='active' AND c.archived=0`, stu.id, u.id);
  if (!ok) throw new E('Bạn chỉ cấp được link phụ huynh cho học sinh lớp mình dạy.', 403);
  return stu;
}

/* ---------- A. GIÁO VIÊN / QUẢN TRỊ CẤP & QUẢN LÝ LINK ---------- */
export function parentLinksList(u, d = {}) {
  if (!u || u.role === 'student') throw new E('Không có quyền.', 403);
  const classId = d.class_id ? String(d.class_id) : '';
  let students = [];
  if (classId) {
    const cls = one('SELECT * FROM classes WHERE id=?', classId);
    if (!cls) throw new E('Không tìm thấy lớp.', 404);
    if (u.role !== 'admin' && cls.teacher_id !== u.id) throw new E('Bạn không phụ trách lớp này.', 403);
    students = all(`SELECT u.id, u.name, u.username, c.name class_name FROM members m JOIN users u ON u.id=m.user_id JOIN classes c ON c.id=m.class_id WHERE m.class_id=? AND m.status='active' AND u.status<>'deleted' ORDER BY u.name`, classId);
  } else if (u.role === 'admin') {
    students = all(`SELECT u.id, u.name, u.username, coalesce((SELECT c.name FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=u.id AND m.status='active' AND c.archived=0 LIMIT 1),'') class_name FROM users u WHERE u.role='student' AND u.status<>'deleted' ORDER BY u.name LIMIT 500`);
  } else {
    students = all(`SELECT DISTINCT u.id, u.name, u.username, c.name class_name FROM members m JOIN users u ON u.id=m.user_id JOIN classes c ON c.id=m.class_id WHERE c.teacher_id=? AND m.status='active' AND c.archived=0 AND u.status<>'deleted' ORDER BY u.name`, u.id);
  }
  const t = now();
  const linkRows = all(`SELECT id, student_id, label, created_at, expires_at, revoked_at, last_seen_at,
    (SELECT count(*) FROM parent_devices pd WHERE pd.link_id=parent_links.id AND pd.expires_at>?) device_count
    FROM parent_links ORDER BY created_at DESC`, t);
  const byStu = new Map();
  for (const r of linkRows) {
    if (!byStu.has(r.student_id)) byStu.set(r.student_id, []);
    byStu.get(r.student_id).push({
      ...r,
      active: !r.revoked_at && r.expires_at > t,
      expired: !r.revoked_at && r.expires_at <= t,
    });
  }
  return {
    students: students.map(s => ({
      ...s,
      links: byStu.get(s.id) || [],
    })),
  };
}

export function parentLinkCreate(u, d = {}) {
  if (!u || u.role === 'student') throw new E('Không có quyền cấp link phụ huynh.', 403);
  const studentIds = Array.isArray(d.student_ids) && d.student_ids.length
    ? [...new Set(d.student_ids.map(String).filter(Boolean))]
    : d.student_id ? [String(d.student_id)] : [];
  if (!studentIds.length) throw new E('Chọn ít nhất 1 học sinh để tạo link phụ huynh.', 400);
  const label = String(d.label || 'Phụ huynh').trim().slice(0, 60) || 'Phụ huynh';
  const expiresAt = Number(d.expires_at) > now() ? Number(d.expires_at) : defaultSchoolYearExpiry();
  const t = now();

  const created = [];
  for (const sid of studentIds) {
    const stu = assertTeacherOfStudent(u, sid);
    const activeCnt = one('SELECT count(*) n FROM parent_links WHERE student_id=? AND revoked_at IS NULL AND expires_at>?', stu.id, t).n;
    if (activeCnt >= 3) {
      if (studentIds.length === 1) throw new E(`Học sinh ${stu.name} đã có đủ 3 link phụ huynh đang hoạt động. Hãy thu hồi bớt trước khi tạo thêm.`, 400);
      continue;
    }
    const token = randomBytes(20).toString('base64url'); // 160 bit >= 128 bit
    const pin = String(randomInt(100000, 1000000));      // 6 chữ số ngẫu nhiên
    const id = uid();
    run(`INSERT INTO parent_links(id,student_id,label,token_hash,pin_hash,created_by,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)`,
      id, stu.id, label, H(token), H(pin), u.id, t, expiresAt);
    const cls = one(`SELECT c.name FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.archived=0 LIMIT 1`, stu.id);
    log(u, 'cấp link phụ huynh', `${stu.name} (${label})`); // KHÔNG ghi nguyên link hay mã 6 số!
    created.push({
      id,
      student_id: stu.id,
      student_name: stu.name,
      class_name: cls?.name || '',
      label,
      token,
      path: `/ph/${token}`,
      pin,
      expires_at: expiresAt,
    });
  }
  if (!created.length) throw new E('Các học sinh đã chọn đều đã đủ tối đa 3 link phụ huynh.', 400);
  return { created };
}

export function parentLinkAction(u, d = {}) {
  if (!u || u.role === 'student') throw new E('Không có quyền.', 403);
  const link = one('SELECT * FROM parent_links WHERE id=?', String(d.link_id || ''));
  if (!link) throw new E('Không tìm thấy link phụ huynh.', 404);
  const stu = assertTeacherOfStudent(u, link.student_id);
  const act = String(d.action || '');
  const t = now();

  if (act === 'revoke') {
    tx(() => {
      run('UPDATE parent_links SET revoked_at=? WHERE id=?', t, link.id);
      run('DELETE FROM parent_devices WHERE link_id=?', link.id);
    });
    log(u, 'thu hồi link phụ huynh', `${stu.name} (${link.label})`);
    return { ok: true };
  }
  if (act === 'extend') {
    const nextExp = Number(d.expires_at) > t ? Number(d.expires_at) : defaultSchoolYearExpiry(t + 180 * DAY);
    run('UPDATE parent_links SET expires_at=?, revoked_at=NULL WHERE id=?', nextExp, link.id);
    log(u, 'gia hạn link phụ huynh', `${stu.name} (${link.label})`);
    return { ok: true, expires_at: nextExp };
  }
  if (act === 'reissue') {
    tx(() => {
      run('UPDATE parent_links SET revoked_at=? WHERE id=?', t, link.id);
      run('DELETE FROM parent_devices WHERE link_id=?', link.id);
    });
    const res = parentLinkCreate(u, { student_id: stu.id, label: link.label, expires_at: defaultSchoolYearExpiry() });
    return { ok: true, created: res.created[0] };
  }
  throw new E('Thao tác không hợp lệ.', 400);
}

/* ---------- B & C. PHỤ HUYNH XÁC THỰC & XEM TIẾN ĐỘ CON ---------- */
function resolveValidLink(token) {
  const raw = String(token || '').trim();
  if (!raw || raw.length < 16) return null;
  const lk = one('SELECT * FROM parent_links WHERE token_hash=?', H(raw));
  if (!lk) return null;
  const t = now();
  if (lk.revoked_at || lk.expires_at <= t) return null;
  const stu = one("SELECT * FROM users WHERE id=? AND role='student' AND status='active'", lk.student_id);
  if (!stu) return null; // HS rời trường / khóa / xóa -> tự khóa link!
  return { link: lk, student: stu };
}

export function parentVerify(d = {}, ua = '') {
  const res = resolveValidLink(d.token);
  const genericErr = 'Liên kết không hợp lệ, đã hết hạn hoặc mã xác nhận chưa đúng.';
  if (!res) throw new E(genericErr, 403);
  const { link, student } = res;
  const t = now();
  if (link.lock_until && link.lock_until > t) {
    const mins = Math.max(1, Math.ceil((link.lock_until - t) / 60000));
    throw new E(`Đã nhập sai quá 5 lần. Vui lòng thử lại sau ${mins} phút.`, 429);
  }
  const pin = String(d.pin || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(pin) || H(pin) !== link.pin_hash) {
    const nextFail = (link.fail_count || 0) + 1;
    if (nextFail >= 5) {
      run('UPDATE parent_links SET fail_count=0, lock_until=? WHERE id=?', t + 15 * 60e3, link.id);
      const cls = one(`SELECT c.teacher_id, c.name FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.archived=0 LIMIT 1`, student.id);
      if (cls?.teacher_id) {
        notify(cls.teacher_id, 'pending', 'Cảnh báo nhập sai mã phụ huynh', `Link phụ huynh (${link.label}) của em ${student.name} (lớp ${cls.name}) vừa bị nhập sai mã 5 lần liên tiếp và tạm khóa 15 phút.`, 'phlock:' + link.id);
      }
      throw new E('Đã nhập sai quá 5 lần. Link tạm khóa 15 phút và đã báo giáo viên.', 429);
    }
    run('UPDATE parent_links SET fail_count=? WHERE id=?', nextFail, link.id);
    throw new E(genericErr, 403);
  }
  const devToken = randomBytes(24).toString('base64url');
  const devId = uid();
  run(`INSERT INTO parent_devices(id,link_id,device_hash,ua,created_at,expires_at,last_seen_at) VALUES(?,?,?,?,?,?,?)`,
    devId, link.id, H(devToken), String(ua || '').slice(0, 160), t, t + DEVICE_TTL, t);
  run('UPDATE parent_links SET fail_count=0, lock_until=NULL, last_seen_at=? WHERE id=?', t, link.id);
  return { ok: true, device_token: devToken, expires_at: t + DEVICE_TTL };
}

function buildParentPayloadForStudent(student, linkId = null) {
  const t = now();
  const classes = all(`SELECT c.id, c.name, c.school, c.grade, c.teacher_id, u.name teacher_name
    FROM members m JOIN classes c ON c.id=m.class_id LEFT JOIN users u ON u.id=c.teacher_id
    WHERE m.user_id=? AND m.status='active' AND c.archived=0 ORDER BY c.created DESC`, student.id);
  const classIds = classes.map(c => c.id);
  const mainCls = classes[0] || null;

  // 1. Bài cần làm & tiến độ tuần này
  const weekAgo = t - 7 * DAY;
  const contests = classIds.length ? all(`SELECT DISTINCT c.id, c.title, c.close_at, c.open_at, c.closed, c.reveal, c.created
    FROM contests c
    LEFT JOIN contest_classes cc ON cc.contest_id=c.id
    WHERE c.class_id IN (${classIds.map(() => '?').join(',')}) OR cc.class_id IN (${classIds.map(() => '?').join(',')})
    ORDER BY coalesce(c.close_at, c.created) DESC LIMIT 40`, ...classIds, ...classIds) : [];

  const myAtts = all(`SELECT a.id, a.score, a.submitted, a.started, s.contest_id, coalesce(c.title, s.title) title, c.reveal, c.close_at
    FROM attempts a JOIN sets s ON s.id=a.set_id LEFT JOIN contests c ON c.id=s.contest_id
    WHERE a.user_id=? ORDER BY coalesce(a.submitted, a.started) DESC LIMIT 50`, student.id);

  const submittedContestIds = new Set(myAtts.filter(a => a.submitted && a.contest_id).map(a => a.contest_id));
  const todo = [];
  let weekTotal = 0, weekDone = 0;
  for (const c of contests) {
    const isSub = submittedContestIds.has(c.id);
    const inWeek = (c.created >= weekAgo) || (c.close_at && c.close_at >= weekAgo && c.close_at <= t + 7 * DAY);
    if (inWeek) { weekTotal++; if (isSub) weekDone++; }
    if (!isSub && !c.closed) {
      todo.push({
        id: c.id,
        title: c.title,
        due: c.close_at || null,
        late: !!(c.close_at && c.close_at < t),
      });
    }
  }

  let summarySentence = 'Hiện chưa có bài mới được giao trong tuần này.';
  if (weekTotal > 0) {
    const rem = Math.max(0, weekTotal - weekDone);
    summarySentence = rem === 0
      ? `Tuần này con đã hoàn thành đủ ${weekDone}/${weekTotal} bài được giao.`
      : `Tuần này con đã làm ${weekDone}/${weekTotal} bài, còn ${rem} bài cần hoàn thành.`;
  }

  // 2. Kết quả ĐÃ CÔNG BỐ (KHÔNG bao giờ hiện điểm nháp hay kỳ thi chưa công bố!)
  const publishedResults = [];
  for (const a of myAtts) {
    if (!a.submitted || a.score === null) continue;
    const isPublished = !a.contest_id || a.reveal === 'after' || (a.reveal === 'closed' && a.close_at && a.close_at < t);
    if (!isPublished) continue;
    publishedResults.push({
      title: a.title,
      score: Math.round(Number(a.score) * 100) / 100,
      submitted: a.submitted,
      comment: '',
    });
  }
  // Bổ sung điểm sổ điểm lớp đã công bố (nếu có bảng class_grades / class_grade_cols từ Đợt 2)
  try {
    const gRows = all(`SELECT col.title, g.score, g.updated_at FROM class_grades g JOIN class_grade_cols col ON col.id=g.col_id WHERE g.user_id=? AND col.published=1 AND g.score IS NOT NULL ORDER BY g.updated_at DESC LIMIT 20`, student.id);
    for (const g of gRows) publishedResults.push({ title: g.title, score: Number(g.score), submitted: g.updated_at, comment: '' });
  } catch { }

  // 3. Chuyên cần & ngày học trên web
  const attSummary = { present: 0, late: 0, excused: 0, absent: 0, web_days_7d: 0, last_seen: relLabel(lastSeenOf(student.id)) };
  try {
    const aRows = all(`SELECT status, count(*) n FROM class_attendance WHERE user_id=? GROUP BY status`, student.id);
    for (const r of aRows) {
      if (r.status === 'present') attSummary.present = r.n;
      else if (r.status === 'late') attSummary.late = r.n;
      else if (r.status === 'excused') attSummary.excused = r.n;
      else if (r.status === 'absent') attSummary.absent = r.n;
    }
  } catch { }
  try {
    const cutoff = new Date(t + 7 * 36e5 - 7 * DAY).toISOString().slice(0, 10);
    attSummary.web_days_7d = one(`SELECT count(*) n FROM activity_days WHERE user_id=? AND day>=?`, student.id, cutoff)?.n || 0;
  } catch { }

  // 4. Điểm mạnh & phần cần ôn (viết nhẹ nhàng, không áp lực; ít dữ liệu -> "Chưa đủ bài để nhận xét")
  let strengths = 'Chưa đủ bài để nhận xét.';
  let toImprove = 'Chưa đủ bài để nhận xét.';
  if (publishedResults.length >= 3) {
    const sorted = [...publishedResults].sort((a, b) => b.score - a.score);
    const avg = publishedResults.reduce((s, x) => s + x.score, 0) / publishedResults.length;
    strengths = `Con làm tốt nhất ở "${sorted[0].title}" (${sorted[0].score} điểm), điểm trung bình gần đây ${avg.toFixed(1)}.`;
    const low = sorted[sorted.length - 1];
    toImprove = low.score < 7 ? `Nên ôn lại nhẹ nhàng phần "${low.title}" (${low.score} điểm).` : 'Con đang giữ nhịp học rất ổn định, tiếp tục duy trì nhé!';
  }

  // 5. Lịch thi của con (KHÔNG trả mã đề variant_code!)
  const ov = studentExamOverview(student);
  const exams = [];
  for (const tm of (ov.terms || [])) {
    for (const s of (tm.sessions || [])) {
      exams.push({
        term_title: tm.title,
        subject_name: s.subject_name,
        exam_date: s.exam_date,
        arrive_time: s.arrive_time,
        start_time: s.start_time,
        duration_min: s.duration_min,
        room_name: tm.room_name || '',
        sbd: tm.sbd || '',
        seat_no: tm.seat_no ?? null,
        notes: s.notes || '',
      });
    }
  }

  // 6. Thông báo lớp công khai
  const notices = [];
  try {
    if (classIds.length) {
      for (const n of all(`SELECT title, body, created FROM class_notices WHERE class_id IN (${classIds.map(() => '?').join(',')}) ORDER BY pinned DESC, created DESC LIMIT 8`, ...classIds)) {
        notices.push({ title: n.title, body: n.body, created: n.created });
      }
    }
  } catch { }

  // 7. Góc đồng hành (2-3 gợi ý nhẹ nhàng, không áp lực)
  const tips = [
    'Hỏi con hôm nay ở lớp có điều gì mới hoặc thú vị nhất.',
    'Khen con về sự cố gắng và đều đặn thay vì chỉ hỏi điểm số.',
    'Nhắc con nghỉ mắt 5 phút sau mỗi 25 phút học trên màn hình.',
  ];

  // 8. Tin nhắn & xác nhận tháng
  const monthKey = new Date(t + 7 * 36e5).toISOString().slice(0, 7);
  const acked = linkId ? !!one('SELECT 1 FROM parent_acks WHERE link_id=? AND month_key=?', linkId, monthKey) : false;
  const tcPref = mainCls?.teacher_id ? one('SELECT work_hours, muted FROM parent_teacher_prefs WHERE teacher_id=?', mainCls.teacher_id) : null;
  const msgs = linkId ? all('SELECT id, kind, body, reply, replied_at, created_at FROM parent_messages WHERE link_id=? ORDER BY created_at DESC LIMIT 20', linkId) : [];

  return {
    student: {
      name: student.name,
      class_name: mainCls?.name || '',
      school: mainCls?.school || student.school || '',
      teacher_name: mainCls?.teacher_name || '',
      avatar: avatarDescriptor({ id: student.id, role: 'student' }, student),
    },
    summary_sentence: summarySentence,
    todo,
    results: publishedResults.slice(0, 20),
    attendance: attSummary,
    strengths,
    to_improve: toImprove,
    exams,
    notices,
    tips,
    month_key: monthKey,
    month_acked: acked,
    messaging: {
      enabled: !(tcPref?.muted),
      work_hours: tcPref?.work_hours || 'Thứ 2 – Thứ 6, 07:30 – 17:00',
      messages: msgs,
    },
  };
}

function requireParentDevice(d = {}) {
  const res = resolveValidLink(d.token);
  if (!res) throw new E('Phiên theo dõi không hợp lệ hoặc đã bị thu hồi.', 403);
  const devTok = String(d.device_token || '').trim();
  if (!devTok) throw new E('Cần nhập mã xác nhận 6 số.', 401);
  const t = now();
  const dev = one('SELECT * FROM parent_devices WHERE link_id=? AND device_hash=? AND expires_at>?', res.link.id, H(devTok), t);
  if (!dev) throw new E('Thiết bị hết hạn xác nhận — vui lòng nhập lại mã 6 số.', 401);
  run('UPDATE parent_devices SET last_seen_at=? WHERE id=?', t, dev.id);
  run('UPDATE parent_links SET last_seen_at=? WHERE id=?', t, res.link.id);
  return { ...res, device: dev };
}

export function parentOverview(d = {}) {
  const { link, student } = requireParentDevice(d);
  return buildParentPayloadForStudent(student, link.id);
}

export function parentSendMessage(d = {}) {
  const { link, student } = requireParentDevice(d);
  const cls = one(`SELECT c.teacher_id, c.name FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.archived=0 LIMIT 1`, student.id);
  if (!cls?.teacher_id) throw new E('Học sinh chưa có giáo viên chủ nhiệm để nhận tin nhắn.', 400);
  const pref = one('SELECT muted FROM parent_teacher_prefs WHERE teacher_id=?', cls.teacher_id);
  if (pref?.muted) throw new E('Giáo viên đang tạm tắt nhận tin nhắn trực tuyến.', 403);
  const kind = ['xin-nghi', 'hoi-bai', 'gop-y'].includes(d.kind) ? d.kind : 'hoi-bai';
  const body = String(d.body || '').trim().slice(0, 600);
  if (body.length < 3) throw new E('Nhập nội dung tin nhắn (ít nhất 3 ký tự).', 400);
  const id = uid(), t = now();
  run(`INSERT INTO parent_messages(id,link_id,student_id,teacher_id,kind,body,created_at) VALUES(?,?,?,?,?,?,?)`, id, link.id, student.id, cls.teacher_id, kind, body, t);
  notify(cls.teacher_id, 'info', `Tin nhắn từ phụ huynh em ${student.name}`, `[${kind}] ${body.slice(0, 120)}`, 'phmsg:' + id);
  return { ok: true, id };
}

export function parentAckMonth(d = {}) {
  const { link, student } = requireParentDevice(d);
  const mk = String(d.month_key || new Date(now() + 7 * 36e5).toISOString().slice(0, 7)).slice(0, 7);
  run('INSERT OR IGNORE INTO parent_acks(id,link_id,student_id,month_key,at) VALUES(?,?,?,?,?)', uid(), link.id, student.id, mk, now());
  return { ok: true, month_key: mk };
}

export function parentPreviewAsTeacher(u, d = {}) {
  const stu = assertTeacherOfStudent(u, d.student_id);
  return buildParentPayloadForStudent(stu, null);
}

export function parentTeacherMessages(u) {
  if (!u || u.role === 'student') throw new E('Không có quyền.', 403);
  const rows = u.role === 'admin'
    ? all(`SELECT pm.*, u.name student_name, pl.label parent_label FROM parent_messages pm JOIN users u ON u.id=pm.student_id JOIN parent_links pl ON pl.id=pm.link_id ORDER BY pm.created_at DESC LIMIT 100`)
    : all(`SELECT pm.*, u.name student_name, pl.label parent_label FROM parent_messages pm JOIN users u ON u.id=pm.student_id JOIN parent_links pl ON pl.id=pm.link_id WHERE pm.teacher_id=? ORDER BY pm.created_at DESC LIMIT 100`, u.id);
  const pref = one('SELECT work_hours, muted FROM parent_teacher_prefs WHERE teacher_id=?', u.id) || { work_hours: 'Thứ 2 – Thứ 6, 07:30 – 17:00', muted: 0 };
  return { messages: rows, prefs: { work_hours: pref.work_hours, muted: !!pref.muted } };
}

export function parentTeacherReply(u, d = {}) {
  if (!u || u.role === 'student') throw new E('Không có quyền.', 403);
  const msg = one('SELECT * FROM parent_messages WHERE id=?', String(d.id || ''));
  if (!msg) throw new E('Không tìm thấy tin nhắn.', 404);
  if (u.role !== 'admin' && msg.teacher_id !== u.id) throw new E('Không có quyền trả lời tin nhắn này.', 403);
  const reply = String(d.reply || '').trim().slice(0, 800);
  if (!reply) throw new E('Nhập nội dung trả lời.', 400);
  run('UPDATE parent_messages SET reply=?, replied_at=? WHERE id=?', reply, now(), msg.id);
  return { ok: true };
}

export function parentTeacherPrefs(u, d = {}) {
  if (!u || u.role === 'student') throw new E('Không có quyền.', 403);
  const wh = String(d.work_hours || 'Thứ 2 – Thứ 6, 07:30 – 17:00').trim().slice(0, 120);
  const muted = d.muted ? 1 : 0;
  run(`INSERT INTO parent_teacher_prefs(teacher_id,work_hours,muted) VALUES(?,?,?) ON CONFLICT(teacher_id) DO UPDATE SET work_hours=excluded.work_hours, muted=excluded.muted`, u.id, wh, muted);
  return { ok: true, work_hours: wh, muted: !!muted };
}
