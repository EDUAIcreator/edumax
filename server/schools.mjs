// Bảng vàng người học — phần 4: bảng trường và lớp.
// Nguồn số DUY NHẤT là sổ điểm golden_ledger / golden_totals (không tính
// lại điểm theo cách khác). Mỗi học sinh thuộc MỘT trường chính
// (user_schools, khóa chính theo học sinh) nên học nhiều lớp cũng chỉ tính
// một lần. Trường gõ tay hiện có chỉ được GỢI Ý ghép, không tự gộp.
// Ngày tính theo giờ Việt Nam, kỳ tuần bắt đầu thứ Hai (dùng chung hàm của
// golden.mjs). Bảng công khai chỉ trả tên trường, tỉnh, số học sinh có điểm
// và điểm — không id nội bộ, không họ tên, tên đăng nhập, tên lớp.
import { all, one, run, uid, now, tx } from './db.mjs';
import { E, limit, log } from './auth.mjs';
import { vnDay, weekMonday, totalOf, isVisibleOnBoard, frameFor, bustGoldenCache } from './golden.mjs';

run(`CREATE TABLE IF NOT EXISTS schools(id TEXT PRIMARY KEY, name TEXT NOT NULL, province TEXT, aliases TEXT NOT NULL DEFAULT '[]', slug TEXT NOT NULL UNIQUE, created INTEGER, created_by TEXT)`);
run(`CREATE TABLE IF NOT EXISTS user_schools(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, school_id TEXT REFERENCES schools(id), source TEXT NOT NULL DEFAULT 'auto', updated INTEGER)`);
run(`CREATE TABLE IF NOT EXISTS school_requests(id TEXT PRIMARY KEY, name TEXT NOT NULL, province TEXT, by_id TEXT NOT NULL REFERENCES users(id), status TEXT NOT NULL DEFAULT 'pending', decided_by TEXT, decided_at INTEGER, created INTEGER)`);
run(`CREATE TABLE IF NOT EXISTS school_merges(id TEXT PRIMARY KEY, from_id TEXT NOT NULL, to_id TEXT NOT NULL, from_name TEXT NOT NULL, by_id TEXT NOT NULL, at INTEGER NOT NULL, snapshot TEXT NOT NULL, undone INTEGER NOT NULL DEFAULT 0)`);
// Migration: gắn lớp với trường chuẩn (cột mới, không sửa dữ liệu cũ).
if (!one("SELECT 1 FROM pragma_table_info('classes') WHERE name='school_id'")) run('ALTER TABLE classes ADD COLUMN school_id TEXT');

/** Gập chuỗi để so sánh không dấu: 'đ' phải đổi thành 'd' TRƯỚC vì NFD
 * không tách được chữ đ. Hàm riêng của phần trường (không sửa fold() chung). */
export const schoolFold = s => String(s ?? '').normalize('NFC').trim().toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const slugFor = name => { const base = schoolFold(name).replace(/ +/g, '-').slice(0, 80) || 'truong'; let slug = base, n = 2; while (one('SELECT 1 FROM schools WHERE slug=?', slug)) slug = `${base}-${n++}`; return slug; };
const aliasesOf = r => { try { return JSON.parse(r.aliases || '[]'); } catch { return []; } };
const pubSchool = r => ({ slug: r.slug, name: r.name, province: r.province || '' });
export const schoolById = id => one('SELECT * FROM schools WHERE id=?', id);
export const schoolBySlug = slug => one('SELECT * FROM schools WHERE slug=?', slug);
/** Khớp chính xác (không dấu) với tên chuẩn hoặc tên gọi khác của một trường. */
export function findSchoolByFold(folded) {
  if (!folded) return null;
  for (const s of all('SELECT * FROM schools')) {
    if (schoolFold(s.name) === folded) return s;
    if (aliasesOf(s).some(a => schoolFold(a) === folded)) return s;
  }
  return null;
}
/** Tạo trường mới (tên duy nhất theo dạng gập). */
export function createSchool(name, province, byId) {
  const n = String(name ?? '').normalize('NFC').trim();
  if (n.length < 2 || n.length > 120) throw new E('Tên trường từ 2 đến 120 ký tự.');
  if (findSchoolByFold(schoolFold(n))) throw new E('Trường này đã có.');
  const id = uid();
  run('INSERT INTO schools(id,name,province,aliases,slug,created,created_by) VALUES(?,?,?,?,?,?,?)', id, n, String(province ?? '').normalize('NFC').trim().slice(0, 60) || null, '[]', slugFor(n), now(), byId || null);
  return schoolById(id);
}
/** Tìm trường cho ô chọn của giáo viên: khớp không dấu theo tên/tên gọi khác. */
export function searchSchools(q) {
  const f = schoolFold(q);
  if (!f) return all('SELECT * FROM schools ORDER BY name LIMIT 10').map(s => ({ id: s.id, name: s.name, province: s.province || '' }));
  return all('SELECT * FROM schools').filter(s => schoolFold(s.name).includes(f) || aliasesOf(s).some(a => schoolFold(a).includes(f)))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi')).slice(0, 10).map(s => ({ id: s.id, name: s.name, province: s.province || '' }));
}
/** Giáo viên đề nghị trường mới: trùng trường đã có thì trả về trường đó;
 * trùng đề nghị đang chờ thì trả về đề nghị đó; còn lại tạo đề nghị chờ duyệt. */
export function proposeSchool(user, name, province) {
  const n = String(name ?? '').normalize('NFC').trim();
  if (n.length < 2 || n.length > 120) throw new E('Tên trường từ 2 đến 120 ký tự.');
  const ex = findSchoolByFold(schoolFold(n));
  if (ex) return { exists: true, school: pubSchool(ex) };
  const pend = one('SELECT * FROM school_requests WHERE status=? ORDER BY created DESC', 'pending');
  if (pend && schoolFold(pend.name) === schoolFold(n)) return { pending: true, id: pend.id };
  const id = uid();
  run('INSERT INTO school_requests(id,name,province,by_id,status,created) VALUES(?,?,?,?,?,?)', id, n, String(province ?? '').normalize('NFC').trim().slice(0, 60) || null, user.id, 'pending', now());
  return { pending: true, id };
}
export function listSchoolRequests() {
  return all(`SELECT r.*,u.name by_name FROM school_requests r JOIN users u ON u.id=r.by_id ORDER BY r.created DESC LIMIT 100`);
}
export function decideSchoolRequest(admin, id, ok) {
  const r = one('SELECT * FROM school_requests WHERE id=?', id);
  if (!r) throw new E('Không tìm thấy đề nghị.', 404);
  if (r.status !== 'pending') throw new E('Đề nghị này đã được xử lý.');
  let school = null;
  if (ok) {
    school = findSchoolByFold(schoolFold(r.name)) || createSchool(r.name, r.province, admin.id);
    run("UPDATE school_requests SET status='approved',decided_by=?,decided_at=? WHERE id=?", admin.id, now(), id);
    log(admin, 'duyệt trường mới', `${r.name} -> ${school.slug}`);
  } else {
    run("UPDATE school_requests SET status='rejected',decided_by=?,decided_at=? WHERE id=?", admin.id, now(), id);
    log(admin, 'từ chối trường mới', r.name);
  }
  return { ok: !!ok, school: school ? pubSchool(school) : null };
}
/** Gợi ý ghép dữ liệu trường gõ tay hiện có: mỗi tên trường tự do ở các lớp
 * chưa gắn trường chuẩn, kèm các trường chuẩn khớp chính xác hoặc gần giống.
 * CHỈ gợi ý — không tự gộp, quản trị viên bấm "Gắn" từng cái một. */
export function classSchoolSuggestions() {
  const rows = all(`SELECT c.school AS text, count(*) classes, (SELECT count(*) FROM members m WHERE m.class_id IN (SELECT id FROM classes WHERE school=c.school)) students FROM classes c WHERE c.school_id IS NULL AND c.school IS NOT NULL AND trim(c.school)<>'' GROUP BY c.school ORDER BY classes DESC`);
  return rows.map(r => {
    const f = schoolFold(r.text);
    const exact = findSchoolByFold(f);
    const near = exact ? [] : all('SELECT * FROM schools').filter(s => schoolFold(s.name).includes(f) || f.includes(schoolFold(s.name)) || aliasesOf(s).some(a => schoolFold(a).includes(f))).slice(0, 3).map(s => ({ id: s.id, name: s.name, province: s.province || '' }));
    return { text: r.text, classes: r.classes, students: r.students, suggestions: exact ? [{ id: exact.id, name: exact.name, province: exact.province || '', match: 'exact' }] : near.map(s => ({ ...s, match: 'near' })) };
  });
}
/** Áp gợi ý ghép: gắn trường chuẩn cho mọi lớp đang ghi đúng tên tự do này. */
export function applySuggestion(admin, text, schoolId) {
  const s = schoolById(schoolId);
  if (!s) throw new E('Không tìm thấy trường.', 404);
  const t = String(text ?? '').normalize('NFC').trim();
  if (!t) throw new E('Thiếu tên trường cần gắn.');
  let n = 0;
  for (const c of all('SELECT id FROM classes WHERE school_id IS NULL AND school=?', t)) { run('UPDATE classes SET school_id=?,school=? WHERE id=?', s.id, s.name, c.id); n++; }
  if (n) for (const m of all(`SELECT DISTINCT m.user_id FROM members m JOIN classes c ON c.id=m.class_id WHERE c.school_id=? AND m.status='active'`, s.id)) ensureUserSchool(m.user_id);
  log(admin, 'gắn trường cho lớp', `${t} -> ${s.name} (${n} lớp)`);
  bustSchoolCache();
  return { classes: n };
}
/** Gắn lớp với trường chuẩn theo tên (khớp chính xác không dấu). Dùng khi lưu
 * lớp bằng tên trường gõ tay: khớp thì gắn, không khớp thì để trống. */
export function linkClassSchoolByText(classId, schoolText) {
  const s = findSchoolByFold(schoolFold(schoolText));
  if (!s) return null;
  run('UPDATE classes SET school_id=?,school=? WHERE id=?', s.id, s.name, classId);
  for (const m of all(`SELECT DISTINCT user_id FROM members WHERE class_id=? AND status='active'`, classId)) ensureUserSchool(m.user_id);
  return s.id;
}
/** Giáo viên (của lớp) hoặc quản trị viên đặt trường cho lớp: theo trường
 * chuẩn đã chọn, hoặc tên tự do (sẽ tự gắn nếu khớp chính xác). */
export function setClassSchool(user, classId, schoolId, schoolText) {
  const c = one('SELECT * FROM classes WHERE id=?', classId);
  if (!c) throw new E('Không tìm thấy lớp.', 404);
  if (user.role !== 'admin' && c.teacher_id !== user.id) throw new E('Chỉ giáo viên của lớp mới đặt trường cho lớp mình.', 403);
  if (schoolId) {
    const s = schoolById(schoolId);
    if (!s) throw new E('Không tìm thấy trường.', 404);
    run('UPDATE classes SET school_id=?,school=? WHERE id=?', s.id, s.name, classId);
    for (const m of all(`SELECT DISTINCT user_id FROM members WHERE class_id=? AND status='active'`, classId)) ensureUserSchool(m.user_id);
  } else {
    const t = String(schoolText ?? '').normalize('NFC').trim().slice(0, 120);
    run('UPDATE classes SET school_id=?,school=? WHERE id=?', null, t || null, classId);
    if (t) linkClassSchoolByText(classId, t);
  }
  bustSchoolCache();
  return { id: classId };
}
/** Trường chính của học sinh: đã có thì giữ; chưa có thì tự gán từ lớp đang
 * học (ưu tiên lớp vào gần nhất có trường chuẩn, hoặc tên trường gõ tay khớp
 * chính xác trường chuẩn). Chỉ gán khi chưa có — đổi trường phải do quản trị
 * viên đặt (setUserSchool), không tự đổi theo lớp mới. */
export function ensureUserSchool(userId) {
  const cur = one('SELECT * FROM user_schools WHERE user_id=?', userId);
  if (cur?.school_id) return schoolById(cur.school_id);
  const classes = all(`SELECT c.* FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' ORDER BY m.joined DESC`, userId);
  for (const c of classes) {
    if (c.school_id) { run(`INSERT INTO user_schools(user_id,school_id,source,updated) VALUES(?,?,?,?) ON CONFLICT(user_id) DO NOTHING`, userId, c.school_id, 'auto', now()); return schoolById(c.school_id); }
  }
  for (const c of classes) {
    const s = findSchoolByFold(schoolFold(c.school));
    if (s) { run(`INSERT INTO user_schools(user_id,school_id,source,updated) VALUES(?,?,?,?) ON CONFLICT(user_id) DO NOTHING`, userId, s.id, 'auto', now()); return s; }
  }
  return null;
}
export function userSchoolOf(userId) { return ensureUserSchool(userId); }
/** Quản trị viên đặt / đổi / xóa trường chính của học sinh. Điểm là theo
 * học sinh nên đổi trường chỉ đổi nơi tính điểm, không nhân đôi, không cần
 * tính lại điểm. */
export function setUserSchool(admin, userId, schoolId) {
  const u = one('SELECT * FROM users WHERE id=? AND role=?', userId, 'student');
  if (!u) throw new E('Không tìm thấy học sinh.', 404);
  if (schoolId) {
    const s = schoolById(schoolId);
    if (!s) throw new E('Không tìm thấy trường.', 404);
    run(`INSERT INTO user_schools(user_id,school_id,source,updated) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET school_id=excluded.school_id,source='manual',updated=excluded.updated`, userId, s.id, 'manual', now());
    log(admin, 'đặt trường chính cho học sinh', `${userId} -> ${s.name}`);
  } else {
    run('DELETE FROM user_schools WHERE user_id=?', userId);
    log(admin, 'xóa trường chính của học sinh', userId);
  }
  bustSchoolCache();
  return { ok: true };
}
/** Khối của học sinh trong một trường: lớp đang học thuộc trường đó (vào
 * gần nhất); không có thì null (nhóm "Chưa rõ khối"). */
export function gradeOfStudentInSchool(userId, schoolId) {
  const school = schoolById(schoolId);
  if (!school) return null;
  const classes = all(`SELECT c.* FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' ORDER BY m.joined DESC`, userId);
  for (const c of classes) if (c.school_id === schoolId) return c.grade || null;
  for (const c of classes) if (schoolFold(c.school) === schoolFold(school.name) || aliasesOf(school).some(a => schoolFold(c.school) === schoolFold(a))) return c.grade || null;
  return null;
}

/* ---------- Xếp hạng trường / lớp (đọc từ sổ điểm) ---------- */
const periodFrom = p => { const day = vnDay(); return p === 'week' ? weekMonday(day) : p === 'month' ? day.slice(0, 8) + '01' : null; };
/** Điểm theo kỳ của từng học sinh (chỉ học sinh có điểm dương trong kỳ).
 * Dùng chung cho bảng trường, bảng lớp và agent "Hôm nay + Xếp hạng" nên
 * export sẵn để khỏi viết hai bộ tính hạng khác nhau. */
export function periodPoints(period) {
  const from = periodFrom(period);
  const rows = all(from ? 'SELECT user_id, SUM(points) pts FROM golden_ledger WHERE day>=? GROUP BY user_id HAVING SUM(points)>0' : 'SELECT user_id, SUM(points) pts FROM golden_ledger GROUP BY user_id HAVING SUM(points)>0', ...(from ? [from] : []));
  return new Map(rows.map(r => [r.user_id, r.pts]));
}
const rankOf = rows => rows.map(r => ({ ...r, rank: 1 + rows.filter(x => x.val > r.val).length }));
const SCHOOL_CACHE = new Map();
export function bustSchoolCache() { SCHOOL_CACHE.clear(); }
/** Bảng trường công khai. mode 'avg' (mặc định): trung bình mỗi học sinh có
 * điểm; 'total': tổng điểm. Chỉ hiện trường có từ 10 học sinh có điểm. */
export function schoolBoardData(period, mode) {
  const p = ['week', 'month', 'all'].includes(period) ? period : 'week';
  const m = mode === 'total' ? 'total' : 'avg';
  const pts = periodPoints(p);
  const bySchool = new Map();
  for (const [userId, point] of pts) {
    const s = ensureUserSchool(userId);
    if (!s) continue;
    const a = bySchool.get(s.id) || { school: s, total: 0, n: 0 };
    a.total += point; a.n += 1; bySchool.set(s.id, a);
  }
  const rows = [...bySchool.values()].filter(a => a.n >= 10).map(a => ({ slug: a.school.slug, name: a.school.name, province: a.school.province || '', students: a.n, total: a.total, avg: a.total / a.n, val: m === 'total' ? a.total : a.total / a.n }));
  rows.sort((a, b) => b.val - a.val || a.name.localeCompare(b.name, 'vi'));
  return { period: p, mode: m, schools: rankOf(rows).map(({ val, ...r }) => ({ ...r, avg: Math.round(r.avg * 10) / 10 })) };
}
/** API công khai chỉ-đọc cho bảng trường: giới hạn 30 lần/phút/IP, cache 60 giây. */
export function publicSchoolBoard(period, mode, ip) {
  limit('gbs' + (ip || 'x'), 30, 6e4);
  const p = ['week', 'month', 'all'].includes(period) ? period : 'week';
  const m = mode === 'total' ? 'total' : 'avg';
  const hit = SCHOOL_CACHE.get(`board|${p}|${m}`);
  if (hit && now() - hit.at < 60000) return hit.data;
  const data = schoolBoardData(p, m);
  SCHOOL_CACHE.set(`board|${p}|${m}`, { at: now(), data });
  return data;
}
/** Chi tiết một trường: điểm theo khối + (chỉ người trong trường đã đăng
 * nhập, hoặc quản trị viên) danh sách lớp và top học sinh từng lớp (lớp có
 * từ 5 em có điểm, top chỉ gồm học sinh đang công khai). Khách và người
 * ngoài trường chỉ thấy số liệu theo khối, không tên lớp hay học sinh. */
export function schoolDetailData(slug, period, viewer) {
  const school = schoolBySlug(slug);
  if (!school) throw new E('Không tìm thấy trường.', 404);
  const p = ['week', 'month', 'all'].includes(period) ? period : 'week';
  const pts = periodPoints(p);
  const mine = viewer?.role === 'student' ? userSchoolOf(viewer.id)?.id === school.id : false;
  const teacherHere = viewer?.role === 'teacher' ? !!one('SELECT 1 FROM classes WHERE teacher_id=? AND (school_id=? OR school=?)', viewer.id, school.id, school.name) : false;
  const inSchool = viewer?.role === 'admin' || mine || teacherHere;
  // Điểm theo khối (mọi người xem đều thấy số liệu, không tên).
  const grades = new Map();
  let total = 0, n = 0;
  for (const [userId, point] of pts) {
    const s = ensureUserSchool(userId);
    if (!s || s.id !== school.id) continue;
    total += point; n += 1;
    const g = gradeOfStudentInSchool(userId, school.id);
    const a = grades.get(g) || { grade: g, students: 0, total: 0 };
    a.students += 1; a.total += point; grades.set(g, a);
  }
  const gradeRows = [...grades.values()].map(a => ({ grade: a.grade, students: a.students, total: a.total, avg: Math.round(a.total / a.students * 10) / 10 }))
    .sort((a, b) => (a.grade ?? 99) - (b.grade ?? 99));
  const board = schoolBoardData(p, 'avg');
  const rankRow = board.schools.find(r => r.slug === slug);
  let classes = null;
  if (inSchool) {
    const classRows = all('SELECT * FROM classes WHERE school_id=? OR school=? ORDER BY name', school.id, school.name);
    classes = [];
    for (const c of classRows) {
      const members = all(`SELECT user_id FROM members WHERE class_id=? AND status='active'`, c.id);
      const scored = members.map(m => ({ userId: m.user_id, pts: pts.get(m.user_id) || 0 })).filter(x => x.pts > 0);
      if (!scored.length) continue;
      const top = scored.length >= 5 ? scored.filter(x => isVisibleOnBoard(x.userId))
        .sort((a, b) => b.pts - a.pts).slice(0, 5).map(x => {
          const pr = one('SELECT nickname,avatar FROM golden_profiles WHERE user_id=?', x.userId);
          return pr?.nickname ? { nickname: pr.nickname, avatar: pr.avatar, frame: frameFor(totalOf(x.userId)), points: x.pts } : null;
        }).filter(Boolean) : null;
      classes.push({ name: c.name, grade: c.grade || null, students: scored.length, total: scored.reduce((a, x) => a + x.pts, 0), top });
    }
  }
  return { school: { ...pubSchool(school), students: n, total, avg: n ? Math.round(total / n * 10) / 10 : 0, rank: rankRow?.rank || null }, period: p, grades: gradeRows, classes };
}
export function publicSchoolDetail(slug, period, viewer, ip) {
  limit('gbsd' + (ip || 'x'), 30, 6e4);
  return schoolDetailData(slug, period, viewer);
}
/** Gộp trường trùng (quản trị viên): xem trước số lượng, xác nhận, có nhật
 * ký và hoàn tác. Dữ liệu gõ tay được gợi ý ghép chứ không tự gộp — hàm này
 * chỉ chạy khi quản trị viên đã xác nhận. */
export function mergePreview(admin, fromId, toId) {
  const from = schoolById(fromId), to = schoolById(toId);
  if (!from || !to) throw new E('Không tìm thấy trường.', 404);
  if (from.id === to.id) throw new E('Hai trường phải khác nhau.');
  const users = one('SELECT count(*) n FROM user_schools WHERE school_id=?', from.id).n;
  const classes = one('SELECT count(*) n FROM classes WHERE school_id=? OR (school_id IS NULL AND school=?)', from.id, from.name).n;
  const points = one(`SELECT coalesce(SUM(total),0) s FROM golden_totals WHERE user_id IN (SELECT user_id FROM user_schools WHERE school_id=?)`, from.id).s;
  return { from: pubSchool(from), to: pubSchool(to), users, classes, points };
}
export function mergeSchools(admin, fromId, toId) {
  const from = schoolById(fromId), to = schoolById(toId);
  if (!from || !to) throw new E('Không tìm thấy trường.', 404);
  if (from.id === to.id) throw new E('Hai trường phải khác nhau.');
  return tx(() => {
    const users = all('SELECT * FROM user_schools WHERE school_id=?', from.id);
    const classes = all('SELECT * FROM classes WHERE school_id=? OR (school_id IS NULL AND school=?)', from.id, from.name);
    const snapshot = JSON.stringify({ school: from, users, classes });
    run('UPDATE user_schools SET school_id=? WHERE school_id=?', to.id, from.id);
    for (const c of classes) run('UPDATE classes SET school_id=?,school=? WHERE id=?', to.id, to.name, c.id);
    run('DELETE FROM schools WHERE id=?', from.id);
    const id = uid();
    run('INSERT INTO school_merges(id,from_id,to_id,from_name,by_id,at,snapshot) VALUES(?,?,?,?,?,?,?)', id, from.id, to.id, from.name, admin.id, now(), snapshot);
    log(admin, 'gộp trường', `${from.name} -> ${to.name} (${users.length} học sinh, ${classes.length} lớp)`);
    bustSchoolCache(); bustGoldenCache();
    return { id, users: users.length, classes: classes.length };
  });
}
/** Hoàn tác gộp trường: dựng lại trường nguồn, trả các học sinh/lớp đã gộp
 * về (chỉ những hàng vẫn đang ở trường đích — ai đã đổi trường sau khi gộp
 * thì giữ nguyên). */
export function undoMerge(admin, mergeId) {
  const m = one('SELECT * FROM school_merges WHERE id=?', mergeId);
  if (!m) throw new E('Không tìm thấy lần gộp.', 404);
  if (m.undone) throw new E('Lần gộp này đã được hoàn tác.');
  const to = schoolById(m.to_id);
  if (!to) throw new E('Trường đích đã không còn, không hoàn tác được.');
  const snap = JSON.parse(m.snapshot);
  return tx(() => {
    if (!schoolById(snap.school.id)) run('INSERT INTO schools(id,name,province,aliases,slug,created,created_by) VALUES(?,?,?,?,?,?,?)', snap.school.id, snap.school.name, snap.school.province, snap.school.aliases, snap.school.slug, snap.school.created, snap.school.created_by);
    let users = 0, classes = 0;
    for (const u of snap.users) {
      const cur = one('SELECT school_id FROM user_schools WHERE user_id=?', u.user_id);
      if (cur?.school_id === m.to_id) { run('UPDATE user_schools SET school_id=? WHERE user_id=?', snap.school.id, u.user_id); users++; }
    }
    for (const c of snap.classes) {
      const cur = one('SELECT school_id,school FROM classes WHERE id=?', c.id);
      if (cur && (cur.school_id === m.to_id || cur.school === to.name)) { run('UPDATE classes SET school_id=?,school=? WHERE id=?', snap.school.id, c.school, c.id); classes++; }
    }
    run('UPDATE school_merges SET undone=1 WHERE id=?', m.id);
    log(admin, 'hoàn tác gộp trường', `${m.from_name} <- ${to.name} (${users} học sinh, ${classes} lớp)`);
    bustSchoolCache(); bustGoldenCache();
    return { users, classes };
  });
}
export function listSchoolMerges() {
  return all(`SELECT m.*,t.name to_name,u.name by_name FROM school_merges m LEFT JOIN schools t ON t.id=m.to_id JOIN users u ON u.id=m.by_id ORDER BY m.at DESC LIMIT 50`);
}
export function listSchoolsAdmin() {
  return all(`SELECT s.*,(SELECT count(*) FROM user_schools WHERE school_id=s.id) students,(SELECT count(*) FROM classes WHERE school_id=s.id) classes FROM schools s ORDER BY s.name`);
}
