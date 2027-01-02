// Phần 2: Mọi người tự sửa thông tin cá nhân ("Hồ sơ của tôi") — server/profile-hub.mjs
// - Bỏ qua mọi trường nhạy cảm (role, perms, class_id, classes, username, score, sbd, status).
// - Khi học sinh đổi họ tên / ngày sinh: lưu tên cũ, báo giáo viên lớp, giữ tên cũ trong đợt thi đã công bố
//   cho tới khi giáo viên bấm "Cập nhật vào danh sách thi", hỗ trợ "Khôi phục tên cũ".
// - Bạn cùng lớp chỉ thấy họ tên, ảnh và giới thiệu ngắn — không thấy ngày sinh, email, SĐT.
import { all, one, run, now } from './db.mjs';
import { E, log } from './auth.mjs';
import { notify } from './notify.mjs';
import { avatarDescriptor, avatarMe } from './avatar.mjs';

for (const col of [
  "ALTER TABLE users ADD COLUMN gender TEXT DEFAULT ''",
  "ALTER TABLE users ADD COLUMN school TEXT DEFAULT ''",
  "ALTER TABLE users ADD COLUMN email TEXT DEFAULT ''",
  "ALTER TABLE users ADD COLUMN phone TEXT DEFAULT ''",
  "ALTER TABLE users ADD COLUMN bio TEXT DEFAULT ''",
  "ALTER TABLE users ADD COLUMN teach_subject TEXT DEFAULT ''",
  "ALTER TABLE users ADD COLUMN teach_dept TEXT DEFAULT ''",
  "ALTER TABLE users ADD COLUMN prev_name TEXT",
  "ALTER TABLE users ADD COLUMN prev_dob TEXT",
  "ALTER TABLE users ADD COLUMN name_changed_at INTEGER",
  "ALTER TABLE exam_term_students ADD COLUMN student_name_snap TEXT",
]) {
  try { run(col); } catch { }
}

const normDob = s => {
  const v = String(s || '').trim();
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(v);
  if (!m) throw new E('Ngày sinh không đúng định dạng (DD/MM/YYYY hoặc YYYY-MM-DD).', 400);
  const dd = m[1].padStart(2, '0'), mm = m[2].padStart(2, '0'), yy = m[3];
  return `${yy}-${mm}-${dd}`;
};

export function getMyProfile(u) {
  const row = one('SELECT id, username, name, role, status, dob, gender, school, email, phone, bio, teach_subject, teach_dept, prev_name, prev_dob, name_changed_at, lang, prefs, created FROM users WHERE id=?', u.id);
  if (!row) throw new E('Không tìm thấy tài khoản.', 404);
  const classes = row.role === 'student'
    ? all(`SELECT c.id, c.name, c.grade, c.school FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.archived=0 ORDER BY c.name`, u.id)
    : all(`SELECT id, name, grade, school FROM classes WHERE teacher_id=? AND archived=0 ORDER BY name`, u.id);
  let prefs = {};
  try { prefs = row.prefs ? JSON.parse(row.prefs) : {}; } catch { }
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    role: row.role,
    dob: row.dob || '',
    gender: row.gender || '',
    school: row.school || classes[0]?.school || '',
    email: row.email || '',
    phone: row.phone || '',
    bio: row.bio || '',
    teach_subject: row.teach_subject || '',
    teach_dept: row.teach_dept || '',
    lang: row.lang || 'vi',
    dark: !!prefs.dark,
    avatar: avatarMe(u),
    classes,
    parent_privacy_notice: row.role === 'student' ? 'Phụ huynh có thể xem: kết quả, chuyên cần, lịch thi.' : '',
  };
}

export function updateMyProfile(u, d = {}) {
  const cur = one('SELECT * FROM users WHERE id=?', u.id);
  if (!cur) throw new E('Không tìm thấy tài khoản.', 404);

  // TUYỆT ĐỐI bỏ qua role, perms, class_id, classes, username, score, sbd, status nếu có gửi lên!
  const name = d.name !== undefined ? String(d.name || '').trim() : cur.name;
  if (!name || name.length < 2 || name.length > 80) throw new E('Họ và tên phải từ 2 đến 80 ký tự.', 400);
  const dob = d.dob !== undefined ? normDob(d.dob) : (cur.dob || null);
  const genderRaw = d.gender !== undefined ? String(d.gender || '').trim() : (cur.gender || '');
  const gender = ['', 'Nam', 'Nữ', 'Khác'].includes(genderRaw) ? genderRaw : '';
  const school = d.school !== undefined ? String(d.school || '').trim().slice(0, 120) : (cur.school || '');
  const email = d.email !== undefined ? String(d.email || '').trim().slice(0, 120) : (cur.email || '');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new E('Email không hợp lệ.', 400);
  const phone = d.phone !== undefined ? String(d.phone || '').trim().slice(0, 20) : (cur.phone || '');
  if (phone && !/^[0-9+\s().-]{8,20}$/.test(phone)) throw new E('Số điện thoại không hợp lệ (8–15 chữ số).', 400);
  const bio = d.bio !== undefined ? String(d.bio || '').trim().slice(0, 300) : (cur.bio || '');
  const lang = d.lang !== undefined ? (d.lang === 'en' ? 'en' : 'vi') : (cur.lang || 'vi');

  let prefs = {};
  try { prefs = cur.prefs ? JSON.parse(cur.prefs) : {}; } catch { }
  if (d.dark !== undefined) prefs.dark = !!d.dark;

  const isTc = cur.role === 'teacher' || cur.role === 'admin';
  const teachSubject = isTc && d.teach_subject !== undefined ? String(d.teach_subject || '').trim().slice(0, 80) : (cur.teach_subject || '');
  const teachDept = isTc && d.teach_dept !== undefined ? String(d.teach_dept || '').trim().slice(0, 80) : (cur.teach_dept || '');

  const nameChanged = name !== cur.name;
  const dobChanged = (dob || '') !== (cur.dob || '');
  const ts = now();

  // Nếu học sinh đổi họ tên hoặc ngày sinh: giữ tên cũ trong các đợt thi ĐÃ CÔNG BỐ + báo giáo viên lớp!
  if (cur.role === 'student' && (nameChanged || dobChanged)) {
    try {
      run(`UPDATE exam_term_students SET student_name_snap=?
           WHERE user_id=? AND student_name_snap IS NULL
             AND term_id IN (SELECT id FROM exam_terms WHERE status='published')`, cur.name, cur.id);
    } catch { }
    run(`UPDATE users SET name=?, dob=?, gender=?, school=?, email=?, phone=?, bio=?, lang=?, prefs=?,
         prev_name=coalesce(prev_name, ?), prev_dob=coalesce(prev_dob, ?), name_changed_at=?
         WHERE id=?`,
      name, dob, gender, school, email, phone, bio, lang, JSON.stringify(prefs),
      cur.name, cur.dob || '', ts, cur.id);

    const teachers = all(`SELECT DISTINCT c.teacher_id, c.name class_name FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.archived=0`, cur.id);
    const changes = [];
    if (nameChanged) changes.push(`họ tên: "${cur.name}" → "${name}"`);
    if (dobChanged) changes.push(`ngày sinh: "${cur.dob || 'trống'}" → "${dob || 'trống'}"`);
    for (const tc of teachers) {
      notify(tc.teacher_id, 'info', 'Học sinh vừa đổi họ tên / ngày sinh',
        `Lớp ${tc.class_name}: em đổi ${changes.join(', ')}. Danh sách thi đã công bố vẫn giữ tên cũ cho tới khi bạn bấm cập nhật.`,
        'profchg:' + cur.id);
    }
  } else {
    run(`UPDATE users SET name=?, dob=?, gender=?, school=?, email=?, phone=?, bio=?, lang=?, prefs=?, teach_subject=?, teach_dept=? WHERE id=?`,
      name, dob, gender, school, email, phone, bio, lang, JSON.stringify(prefs), teachSubject, teachDept, cur.id);
  }

  log(u, 'cập nhật hồ sơ cá nhân', `${cur.username}${nameChanged ? ` (${cur.name} -> ${name})` : ''}`);
  return getMyProfile({ ...u, name });
}

export function restoreStudentPrevName(u, d = {}) {
  if (u.role === 'student') throw new E('Không có quyền.', 403);
  const tid = String(d.user_id || '');
  const t = one('SELECT * FROM users WHERE id=? AND role=?', tid, 'student');
  if (!t) throw new E('Không tìm thấy học sinh.', 404);
  if (u.role === 'teacher') {
    const ok = one(`SELECT 1 FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND c.teacher_id=? AND m.status='active'`, t.id, u.id);
    if (!ok) throw new E('Bạn chỉ khôi phục được tên cho học sinh lớp mình dạy.', 403);
  }
  if (!t.prev_name && !t.prev_dob) throw new E('Học sinh này không có tên/ngày sinh cũ để khôi phục.', 400);
  run('UPDATE users SET name=coalesce(prev_name, name), dob=coalesce(prev_dob, dob), prev_name=NULL, prev_dob=NULL, name_changed_at=NULL WHERE id=?', t.id);
  log(u, 'khôi phục họ tên cũ cho học sinh', `${t.username} -> ${t.prev_name || t.name}`);
  return { ok: true, name: t.prev_name || t.name, dob: t.prev_dob || t.dob };
}

export function syncStudentNameToExamTerms(u, d = {}) {
  if (u.role === 'student') throw new E('Không có quyền.', 403);
  const tid = String(d.user_id || '');
  const t = one('SELECT id, username, name FROM users WHERE id=? AND role=?', tid, 'student');
  if (!t) throw new E('Không tìm thấy học sinh.', 404);
  if (u.role === 'teacher') {
    const ok = one(`SELECT 1 FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND c.teacher_id=? AND m.status='active'`, t.id, u.id);
    if (!ok) throw new E('Bạn không phụ trách lớp của học sinh này.', 403);
  }
  run('UPDATE exam_term_students SET student_name_snap=? WHERE user_id=?', t.name, t.id);
  log(u, 'cập nhật tên học sinh vào danh sách thi', `${t.username} -> ${t.name}`);
  return { ok: true, name: t.name };
}

/** Bạn cùng lớp CHỈ thấy họ tên, ảnh đại diện và giới thiệu ngắn (KHÔNG thấy ngày sinh, email, SĐT). */
export function getPublicUserProfile(u, d = {}) {
  const tid = String(d.user_id || '');
  const t = one("SELECT id, name, role, bio FROM users WHERE id=? AND status<>'deleted'", tid);
  if (!t) throw new E('Không tìm thấy người dùng.', 404);
  return {
    id: t.id,
    name: t.name,
    role: t.role,
    bio: t.bio || '',
    avatar: avatarDescriptor(u, t),
  };
}
