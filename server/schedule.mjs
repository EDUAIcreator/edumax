// Lịch thi và thông báo lịch thi.
// Hai loại buổi thi:
//   - school: lịch thi tại trường do giáo viên nhập (bảng sched_sessions).
//   - contest: kỳ thi trực tuyến trên EduMax, lấy từ bảng contests (giờ mở/đóng).
// Mọi thông báo dùng chung bảng notices và hàm notify() trong notify.mjs —
// không có hệ thống thông báo thứ hai. Khóa chống trùng nằm trong ref của
// thông báo: (người nhận, buổi thi, mốc nhắc, phiên bản lịch).
//   - Sự kiện:  sched:<kind>:<id>:v<ver>        (mới / đổi giờ-phòng / hủy / vừa mở)
//   - Nhắc mốc: schedrem:<kind>:<id>:<mốc>:v<ver> (3d / 1d / 1h)
// Giờ: dùng giờ máy chủ (ms epoch), hiển thị theo Asia/Ho_Chi_Minh.
import { all, one, run, uid, now } from './db.mjs';
import { notify } from './notify.mjs';
import { E } from './auth.mjs';
import { sendSchedulePush } from './push.mjs';
/** Gửi thông báo trong trang; nếu thông báo thật sự mới được tạo (không trùng)
 * thì đẩy thêm Web Push tới các thiết bị đã đăng ký của người nhận. */
const notifySched = (userId, kind, title, body, ref, pushInfo) => {
  const r = notify(userId, kind, title, body, ref);
  if (r?.changes === 1 && pushInfo) sendSchedulePush(userId, pushInfo).catch(e => console.error('push', e?.message || e));
  return r;
};
const subjOf = (kind, id, fallback) => {
  if (kind === 'school') { const r = one('SELECT subj.name n FROM sched_sessions s LEFT JOIN subjects subj ON subj.id=s.subject_id WHERE s.id=?', id); return r?.n || fallback; }
  return fallback;
};

/* parseCsv: bản sao y hệt hàm cùng tên trong server/knowledge.mjs (phần 5,
 * chưa lên web) — chỉ tách văn bản CSV/TSV, không dùng logic bản đồ kiến thức.
 * Khi phần 5 lên web, có thể nhập lại từ knowledge.mjs và bỏ bản sao này. */
export function parseCsv(text) {
  const lines = String(text || '').replace(/^\ufeff/, '').split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) throw new E('Chưa có dữ liệu.');
  const delim = lines[0].split(';').length >= lines[0].split(',').length ? ';' : ',';
  return lines.map(l => {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) { if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === delim) { out.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    out.push(cur.trim()); return out;
  });
}

/** Dán bảng từ Excel/Google Sheets: các cột cách nhau bằng Tab (mặc định khi
 * paste từ bảng tính); nếu không có Tab thì dùng CSV (dấu phẩy/chấm phẩy). */
export function parsePaste(text) {
  const lines = String(text || '').replace(/^\ufeff/, '').split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) throw new E('Chưa có dữ liệu.');
  if (lines.some(l => l.includes('\t'))) return lines.map(l => l.split('\t').map(c => c.trim().replace(/^"|"$/g, '').trim()));
  return parseCsv(text);
}

export const VN = 7 * 36e5;
export const vnDay = (ts = now()) => new Date(ts + VN).toISOString().slice(0, 10);
export const vnHour = (ts = now()) => new Date(ts + VN).getUTCHours();
const D = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(D(s)).toISOString().slice(0, 10) === s;
const dayStartMs = s => D(s) - VN; // 00:00 giờ VN của ngày s, theo epoch ms

export const MILESTONES = { '3d': 3 * 864e5, '1d': 864e5, '1h': 36e5 };
export const MILESTONE_LABEL = { '3d': 'còn 3 ngày', '1d': 'còn 1 ngày', '1h': 'còn 1 giờ' };
export const DEFAULT_REMIND = ['1d', '1h'];
const cleanRemind = v => { const a = Array.isArray(v) ? v : []; const out = [...new Set(a.filter(x => Object.hasOwn(MILESTONES, x)))]; return out.length ? out : [...DEFAULT_REMIND]; };
const J = s => JSON.parse(s || 'null');
const dt = t => t ? new Date(t).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'chưa rõ';
const hm = t => t ? new Date(t).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' }) : 'chưa rõ';

/** Khóa phiên của một buổi thi: school:<id> hoặc contest:<id>. */
export const keyOf = (kind, id) => `${kind}:${id}`;
export const parseKey = k => { const m = /^((?:school|contest)):(.+)$/.exec(String(k || '')); return m ? { kind: m[1], id: m[2] } : null; };
const adm = u => u.role === 'admin';
export const isClassTeacher = (u, cid) => adm(u) || !!one('SELECT 1 FROM classes WHERE id=? AND teacher_id=?', cid, u.id);
const member = (u, cid) => !!one("SELECT 1 FROM members WHERE class_id=? AND user_id=? AND status='active'", cid, u.id);
const contestClassIds = c => { const rows = all('SELECT class_id FROM contest_classes WHERE contest_id=?', c.id); return rows.length ? rows.map(r => r.class_id) : (c.class_id ? [c.class_id] : []); };
// --- Giao cho nhiều lớp (Phần A): khung giờ chung của kỳ thi trên lịch = giờ
// mở sớm nhất → giờ đóng muộn nhất của các lớp được giao (trống = giờ chung).
const contestWindow = c => {
  const rows = all('SELECT open_at,close_at FROM contest_classes WHERE contest_id=?', c.id);
  if (!rows.length) return { start: c.open_at ?? c.created, end: c.close_at ?? null };
  const opens = rows.map(r => r.open_at ?? c.open_at ?? c.created);
  const closes = rows.map(r => r.close_at ?? c.close_at);
  return { start: Math.min(...opens), end: closes.some(x => x == null) ? null : Math.max(...closes) };
};
/** Phiên bản của một kỳ thi trực tuyến: đổi giờ mở/đóng thì đổi phiên bản,
 * nhờ đó nhắc cũ không bị gửi lại và nhắc mới được tính lại. */
const contestVer = c => String(c.open_at ?? c.created);
const contestRemind = c => cleanRemind(J(c.remind));

/** Học sinh được nhận thông báo cho một kỳ thi trực tuyến: thuộc lớp được
 * giao (hoặc trong danh sách chỉ định khi có) và chưa nộp bài. */
function contestRecipients(c) {
  const ids = contestClassIds(c);
  const allowed = all('SELECT user_id FROM contest_allow WHERE contest_id=?', c.id).map(r => r.user_id);
  let users;
  if (allowed.length) users = all(`SELECT id FROM users WHERE role='student' AND status='active' AND id IN (${allowed.map(() => '?').join(',')})`, ...allowed);
  else if (ids.length) users = all(`SELECT DISTINCT u.id FROM users u JOIN members m ON m.user_id=u.id WHERE u.role='student' AND u.status='active' AND m.status='active' AND m.class_id IN (${ids.map(() => '?').join(',')})`, ...ids);
  else users = all("SELECT id FROM users WHERE role='student' AND status='active'");
  const done = new Set(all("SELECT DISTINCT a.user_id FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest' AND a.submitted IS NOT NULL", c.id).map(r => r.user_id));
  return users.map(x => x.id).filter(id => !done.has(id));
}
function sessionRecipients(s) {
  if (!s.class_id) return all("SELECT id FROM users WHERE role='student' AND status='active'").map(x => x.id);
  return all("SELECT user_id FROM members WHERE class_id=? AND status='active'", s.class_id).map(r => r.user_id);
}

/* ---------- Đọc lịch ---------- */
/** Buổi thi trực tuyến mà người dùng được thấy (không lộ lịch lớp khác).
 * Trả về dạng chung như buổi thi tại trường. */
function onlineSessions(u, from, to) {
  const st = u.role === 'student';
  const rows = all(`SELECT c.*,k.name class_name FROM contests c LEFT JOIN classes k ON k.id=c.class_id WHERE
    (c.open_at IS NULL OR c.open_at<? OR EXISTS (SELECT 1 FROM contest_classes cc WHERE cc.contest_id=c.id AND (cc.open_at IS NULL OR cc.open_at<?)))
    AND (c.close_at IS NULL OR c.close_at>? OR EXISTS (SELECT 1 FROM contest_classes cc WHERE cc.contest_id=c.id AND (cc.close_at IS NULL OR cc.close_at>?)))`, to, to, from, from);
  const out = [];
  for (const c of rows) {
    const ids = contestClassIds(c);
    if (st) {
      const allowed = one('SELECT 1 FROM contest_allow WHERE contest_id=?', c.id);
      if (allowed && !one('SELECT 1 FROM contest_allow WHERE contest_id=? AND user_id=?', c.id, u.id)) continue;
      if (!allowed && ids.length && !ids.some(id => member(u, id))) continue;
    } else if (!adm(u) && c.owner !== u.id) continue;
    const names = all('SELECT k.name FROM contest_classes cc JOIN classes k ON k.id=cc.class_id WHERE cc.contest_id=? ORDER BY k.name', c.id).map(r => r.name);
    const { start, end } = contestWindow(c);
    out.push({ key: keyOf('contest', c.id), kind: 'contest', id: c.id, title: c.title, subject_id: null, subject: null, class_id: ids[0] || null, class_name: names.length > 1 ? names.join(', ') : (names[0] || c.class_name || ''), classes: names, start_at: start, end_at: end, duration_min: null, room: '', notes: '', items: '', remind: contestRemind(c), version: contestVer(c), cancelled: 0, code: c.code, state: stateOf(c), created: c.created });
  }
  return out;
}
const stateOf = c => { const t = now(); if (c.closed || (c.close_at && t >= c.close_at)) return 'closed'; if (c.open_at && t < c.open_at) return 'soon'; return 'open'; };
function schoolSessions(u, from, to) {
  const st = u.role === 'student';
  const rows = all(`SELECT s.*,k.name class_name,subj.name subject FROM sched_sessions s LEFT JOIN classes k ON k.id=s.class_id LEFT JOIN subjects subj ON subj.id=s.subject_id WHERE s.cancelled=0 AND s.start_at<? AND (s.start_at+s.duration_min*60000)>? ORDER BY s.start_at`, to, from);
  return rows.filter(s => {
    if (!s.class_id) return true; // lịch chung toàn trường: mọi người đều thấy
    if (st) return member(u, s.class_id);
    return adm(u) || one('SELECT 1 FROM classes WHERE id=? AND teacher_id=?', s.class_id, u.id);
  }).map(s => ({ key: keyOf('school', s.id), kind: 'school', id: s.id, title: s.title, subject_id: s.subject_id, subject: s.subject, class_id: s.class_id, class_name: s.class_name || 'Toàn trường', classes: s.class_name ? [s.class_name] : [], start_at: s.start_at, end_at: s.start_at + s.duration_min * 60000, duration_min: s.duration_min, room: s.room, notes: s.notes, items: s.items, remind: cleanRemind(J(s.remind)), version: String(s.version), cancelled: 0, code: null, state: s.start_at + s.duration_min * 60000 <= now() ? 'closed' : s.start_at <= now() ? 'open' : 'soon', created: s.created }));
}
/** Liệt kê buổi thi trong khoảng [from, to), kèm bộ lọc. Học sinh chỉ thấy
 * lịch lớp mình; giáo viên chỉ thấy lịch lớp mình phụ trách (+ lịch chung). */
export function listSessions(u, { from, to, class_id, subject_id, kind } = {}) {
  const f = from ?? dayStartMs(vnDay()) - 7 * 864e5, t = to ?? dayStartMs(vnDay()) + 60 * 864e5;
  let out = [...schoolSessions(u, f, t), ...onlineSessions(u, f, t)];
  if (class_id) out = out.filter(s => s.class_id === class_id || (!s.class_id && class_id === 'all'));
  if (subject_id) out = out.filter(s => s.subject_id === subject_id);
  if (kind) out = out.filter(s => s.kind === kind);
  return out.sort((a, b) => a.start_at - b.start_at);
}
export function sessionDetail(u, key) {
  const p = parseKey(key); if (!p) return null;
  if (p.kind === 'school') {
    const s = one('SELECT s.*,k.name class_name,subj.name subject FROM sched_sessions s LEFT JOIN classes k ON k.id=s.class_id LEFT JOIN subjects subj ON subj.id=s.subject_id WHERE s.id=?', p.id);
    if (!s) return null;
    if (s.class_id) { if (u.role === 'student' && !member(u, s.class_id)) return null; if (u.role !== 'student' && !adm(u) && !one('SELECT 1 FROM classes WHERE id=? AND teacher_id=?', s.class_id, u.id)) return null; }
    return { key, kind: 'school', id: s.id, title: s.title, subject_id: s.subject_id, subject: s.subject, class_id: s.class_id, class_name: s.class_name || 'Toàn trường', start_at: s.start_at, end_at: s.start_at + s.duration_min * 60000, duration_min: s.duration_min, room: s.room, notes: s.notes, items: s.items, remind: cleanRemind(J(s.remind)), version: String(s.version), cancelled: !!s.cancelled, code: null, state: s.cancelled ? 'cancelled' : s.start_at + s.duration_min * 60000 <= now() ? 'closed' : s.start_at <= now() ? 'open' : 'soon', created: s.created, created_by: s.created_by };
  }
  const c = one('SELECT c.*,k.name class_name FROM contests c LEFT JOIN classes k ON k.id=c.class_id WHERE c.id=?', p.id);
  if (!c) return null;
  const ids = contestClassIds(c);
  if (u.role === 'student') {
    const allowed = one('SELECT 1 FROM contest_allow WHERE contest_id=?', c.id);
    if (allowed && !one('SELECT 1 FROM contest_allow WHERE contest_id=? AND user_id=?', c.id, u.id)) return null;
    if (!allowed && ids.length && !ids.some(id => member(u, id))) return null;
  } else if (!adm(u) && c.owner !== u.id) return null;
  const names = all('SELECT k.name FROM contest_classes cc JOIN classes k ON k.id=cc.class_id WHERE cc.contest_id=? ORDER BY k.name', c.id).map(r => r.name);
  const { start, end } = contestWindow(c);
  return { key, kind: 'contest', id: c.id, title: c.title, subject_id: null, subject: null, class_id: ids[0] || null, class_name: names.length > 1 ? names.join(', ') : (names[0] || c.class_name || ''), classes: names, start_at: start, end_at: end, duration_min: null, room: '', notes: '', items: '', remind: contestRemind(c), version: contestVer(c), cancelled: 0, code: c.code, state: stateOf(c), created: c.created, created_by: c.owner };
}
/** Buổi sắp tới cho thẻ "Sắp thi": học sinh tối đa 3 buổi gần nhất; giáo
 * viên lịch 7 ngày tới của các lớp mình phụ trách. */
export function upcomingFor(u) {
  const t = now();
  if (u.role === 'student') return listSessions(u, { from: t, to: t + 60 * 864e5 }).filter(s => s.start_at >= t).slice(0, 3);
  return listSessions(u, { from: t, to: t + 7 * 864e5 }).filter(s => s.start_at >= t);
}

/* ---------- Tạo / sửa / hủy lịch thi tại trường ---------- */
const str = (v, max = 200, label) => { const s = String(v ?? '').normalize('NFC').trim(); if (!s && label) throw new E(`Vui lòng nhập ${label}.`); if (s.length > max) throw new E(`${label || 'Nội dung'} quá dài (tối đa ${max} ký tự).`); return s; };
const int = (v, a, b, label) => { const n = Number(v); if (!Number.isInteger(n) || n < a || n > b) throw new E(`${label} phải từ ${a} đến ${b}.`); return n; };
/** Cảnh báo trùng giờ / quá 3 buổi trong một ngày của MỘT lớp. Chỉ cảnh báo,
 * không chặn lưu. Chỉ xét lớp mà giáo viên phụ trách nên không lộ lịch lớp khác. */
export function checkConflicts(classId, startAt, durationMin, excludeId = null) {
  const end = startAt + durationMin * 60000, day = vnDay(startAt);
  const overlap = [], sameDay = [];
  for (const s of all('SELECT id,title,start_at,duration_min FROM sched_sessions WHERE class_id=? AND cancelled=0', classId)) {
    if (excludeId && s.id === excludeId) continue;
    const e = s.start_at + s.duration_min * 60000;
    if (startAt < e && end > s.start_at) overlap.push({ title: s.title, at: s.start_at });
    if (vnDay(s.start_at) === day) sameDay.push(s);
  }
  for (const c of all(`SELECT c.id,c.title,c.open_at,c.close_at FROM contests c WHERE (c.class_id=? OR c.id IN (SELECT contest_id FROM contest_classes WHERE class_id=?))`, classId, classId)) {
    // --- Giao cho nhiều lớp (Phần A): trùng giờ tính theo giờ riêng của lớp này ---
    const row = one('SELECT open_at,close_at FROM contest_classes WHERE contest_id=? AND class_id=?', c.id, classId);
    const s0 = row?.open_at ?? c.open_at ?? c.created, e0 = row?.close_at ?? c.close_at ?? s0 + 3600000;
    if (startAt < e0 && end > s0) overlap.push({ title: c.title, at: s0, online: true });
    if (vnDay(s0) === day) sameDay.push(c);
  }
  const warns = [];
  if (overlap.length) warns.push(`Trùng giờ với: ${overlap.map(o => `“${o.title}” (${hm(o.at)})`).join(', ')}.`);
  if (sameDay.length >= 2) warns.push(`Ngày ${day.split('-').reverse().join('/')} lớp này đã có ${sameDay.length + 1} buổi thi (từ 3 buổi trở lên).`);
  return warns;
}
function notifySession(s, kind, title, body, ver) {
  const ref = `sched:school:${s.id}:v${ver}`;
  const pushInfo = { subject: subjOf('school', s.id, s.title), startAt: s.start_at, room: s.room, key: keyOf('school', s.id), kind };
  for (const id of sessionRecipients(s)) notifySched(id, kind, title, body, ref, pushInfo);
}
/** Tạo hoặc sửa buổi thi tại trường. Trả về {id, warns}. Sửa thì tăng phiên
 * bản, gửi thông báo đổi lịch ghi rõ cũ → mới, và bỏ nhắc cũ chưa đọc. */
export function saveSession(u, d) {
  const title = str(d.title, 200, 'tên buổi thi');
  const subjectId = d.subject_id ? (one('SELECT 1 FROM subjects WHERE id=?', d.subject_id) ? d.subject_id : null) : null;
  if (d.subject_id && !subjectId) throw new E('Vui lòng chọn môn học.');
  const startAt = Number(d.start_at); if (!Number.isFinite(startAt) || startAt <= 0) throw new E('Ngày giờ bắt đầu chưa hợp lệ.');
  const dur = int(d.duration_min ?? 60, 5, 600, 'Thời lượng (phút)');
  const room = str(d.room, 100), notes = str(d.notes, 2000), items = str(d.items, 2000);
  const remind = cleanRemind(d.remind);
  const classId = d.class_id || null;
  if (classId) { if (!isClassTeacher(u, classId)) throw new E('Bạn không phụ trách lớp này.'); }
  else if (!adm(u)) throw new E('Chỉ quản trị viên tạo được lịch chung toàn trường.');
  const warns = classId ? checkConflicts(classId, startAt, dur, d.id || null) : [];
  if (d.id) {
    const s = one('SELECT * FROM sched_sessions WHERE id=?', d.id); if (!s) throw new E('Không tìm thấy buổi thi.');
    if (s.class_id ? !isClassTeacher(u, s.class_id) : !adm(u)) throw new E('Bạn không có quyền sửa lịch này.');
    if (s.class_id !== classId && classId && !isClassTeacher(u, classId)) throw new E('Bạn không phụ trách lớp này.');
    const ver = (s.version || 1) + 1, t = now();
    run('UPDATE sched_sessions SET class_id=?,title=?,subject_id=?,start_at=?,duration_min=?,room=?,notes=?,items=?,remind=?,version=?,updated=? WHERE id=?', classId, title, subjectId, startAt, dur, room, notes, items, JSON.stringify(remind), ver, t, s.id);
    run("DELETE FROM notices WHERE ref LIKE 'schedrem:school:' || ? || ':%' AND read=0", s.id);
    const changed = [];
    if (s.start_at !== startAt) changed.push(`giờ bắt đầu từ ${dt(s.start_at)} sang ${dt(startAt)}`);
    if (s.room !== room) changed.push(`phòng từ ${s.room || 'chưa ghi'} sang ${room || 'chưa ghi'}`);
    if (s.class_id !== classId) changed.push('lớp');
    if (s.title !== title) changed.push('tên buổi thi');
    const after = one('SELECT * FROM sched_sessions WHERE id=?', s.id);
    notifySession(after, 'sched_change', `Đổi lịch thi: ${title}`, changed.length ? `Đổi ${changed.join(', ')}.` : 'Lịch thi đã được cập nhật.', ver);
    return { id: s.id, warns };
  }
  const id = uid(), t = now();
  run('INSERT INTO sched_sessions(id,class_id,title,subject_id,start_at,duration_min,room,notes,items,remind,created_by,version,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', id, classId, title, subjectId, startAt, dur, room, notes, items, JSON.stringify(remind), u.id, 1, t, t);
  const s = one('SELECT * FROM sched_sessions WHERE id=?', id);
  notifySession(s, 'sched_new', `Lịch thi mới: ${title}`, `${dt(startAt)}${room ? ` · Phòng ${room}` : ''}${classId ? '' : ' · Toàn trường'}.`, 1);
  return { id, warns };
}
export function cancelSession(u, id) {
  const s = one('SELECT * FROM sched_sessions WHERE id=?', id); if (!s) throw new E('Không tìm thấy buổi thi.');
  if (s.class_id ? !isClassTeacher(u, s.class_id) : !adm(u)) throw new E('Bạn không có quyền hủy lịch này.');
  if (s.cancelled) return { ok: true };
  run('UPDATE sched_sessions SET cancelled=1,version=version+1,updated=? WHERE id=?', now(), id);
  run("DELETE FROM notices WHERE ref LIKE 'schedrem:school:' || ? || ':%' AND read=0", id);
  const ver = (s.version || 1) + 1;
  notifySession({ ...s, cancelled: 1 }, 'sched_cancel', `Hủy lịch thi: ${s.title}`, `Buổi thi ${dt(s.start_at)}${s.room ? `, phòng ${s.room}` : ''} đã bị hủy.`, ver);
  return { ok: true };
}
/** Đặt mốc nhắc cho một kỳ thi trực tuyến (mặc định 1 ngày và 1 giờ).
 * Nhắc cũ chưa đọc của kỳ thi đó bị bỏ để tính lại theo mốc mới. */
export function setContestRemind(u, contestId, remind) {
  const c = one('SELECT * FROM contests WHERE id=?', contestId); if (!c) throw new E('Không tìm thấy kỳ thi.');
  if (!adm(u) && c.owner !== u.id) throw new E('Bạn không có quyền sửa kỳ thi này.');
  const list = cleanRemind(remind);
  run('UPDATE contests SET remind=? WHERE id=?', JSON.stringify(list), contestId);
  run("DELETE FROM notices WHERE ref LIKE 'schedrem:contest:' || ? || ':%' AND read=0", contestId);
  return { remind: list };
}

/* ---------- Nhập nhiều buổi từ bảng ---------- */
// Cột: Tên buổi thi | Môn | Lớp (tên hoặc mã lớp) | Ngày (dd/mm/yyyy) | Giờ bắt đầu (HH:mm) | Thời lượng (phút) | Phòng | Ghi chú | Vật dụng cần mang
const HEADER_HINT = /tên|buổi|môn|lớp|ngày|giờ|phòng/i;
const parseDay = s => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s || '').trim()); if (!m) return null; const d = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; return isDay(d) ? d : null; };
const parseTime = s => { const m = /^(\d{1,2})[:h](\d{2})$/.exec(String(s || '').trim()); if (!m) return null; const h = +m[1], mi = +m[2]; return h < 24 && mi < 60 ? [h, mi] : null; };
export function rowsToSessions(u, rows) {
  const data = rows.filter(r => r.some(c => String(c ?? '').trim()));
  const body = data.length && data[0].some(c => HEADER_HINT.test(String(c || ''))) ? data.slice(1) : data;
  const out = [];
  body.forEach((r, i) => {
    const line = i + (data.length - body.length) + 1, err = [];
    const title = String(r[0] ?? '').trim(); if (!title) err.push('thiếu tên buổi thi');
    const subjName = String(r[1] ?? '').trim();
    const subj = subjName ? one('SELECT id FROM subjects WHERE name=? COLLATE NOCASE', subjName) : null;
    if (subjName && !subj) err.push(`môn “${subjName}” chưa có`);
    let classId = null, className = '';
    const clsRaw = String(r[2] ?? '').trim();
    if (clsRaw) {
      const c = one('SELECT * FROM classes WHERE code=? OR name=?', clsRaw.toUpperCase(), clsRaw);
      if (!c) err.push(`lớp “${clsRaw}” không tìm thấy`);
      else if (!isClassTeacher(u, c.id)) err.push(`bạn không phụ trách lớp “${clsRaw}”`);
      else { classId = c.id; className = c.name; }
    } else if (!adm(u)) err.push('thiếu lớp (chỉ quản trị viên được để trống cho lịch toàn trường)');
    const dayStr = parseDay(r[3]); if (!dayStr) err.push('ngày phải dạng dd/mm/yyyy');
    const tm = parseTime(r[4]); if (!tm) err.push('giờ bắt đầu phải dạng HH:mm');
    const dur = Number(r[5] || 60); if (!Number.isFinite(dur) || dur < 5 || dur > 600) err.push('thời lượng phải từ 5 đến 600 phút');
    if (err.length) { out.push({ line, ok: false, errors: err }); return; }
    const startAt = dayStartMs(dayStr) + (tm[0] * 60 + tm[1]) * 60000;
    out.push({ line, ok: true, title, subject_id: subj?.id || null, subject: subjName, class_id: classId, class_name: className, start_at: startAt, duration_min: dur, room: String(r[6] ?? '').trim(), notes: String(r[7] ?? '').trim(), items: String(r[8] ?? '').trim(), warns: classId ? checkConflicts(classId, startAt, dur) : [] });
  });
  return out;
}
export function importSessions(u, parsed) {
  const good = parsed.filter(r => r.ok);
  if (!good.length) throw new E('Không có dòng nào hợp lệ để nhập.');
  const ids = [];
  for (const r of good) { const { id } = saveSession(u, { title: r.title, subject_id: r.subject_id, class_id: r.class_id, start_at: r.start_at, duration_min: r.duration_min, room: r.room, notes: r.notes, items: r.items, remind: DEFAULT_REMIND }); ids.push(id); }
  return { created: ids.length, ids };
}

/* ---------- Xuất .ics ---------- */
const escIcs = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsTs = t => { const d = new Date(t + VN); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}T${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}00`; };
export function icsFor(u, key) {
  const s = sessionDetail(u, key); if (!s) return null;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const desc = [s.notes, s.items ? 'Mang theo: ' + s.items : '', s.kind === 'contest' ? 'Kỳ thi trực tuyến trên EduMax' : 'Lịch thi tại trường'].filter(Boolean).join('\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//EduMax//Lịch thi//VI', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VTIMEZONE', 'TZID:Asia/Ho_Chi_Minh', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0700', 'TZOFFSETTO:+0700', 'TZNAME:ICT', 'END:STANDARD', 'END:VTIMEZONE', 'BEGIN:VEVENT', `UID:${s.kind}-${s.id}@edumax.id.vn`, `DTSTAMP:${stamp}`, `DTSTART;TZID=Asia/Ho_Chi_Minh:${icsTs(s.start_at)}`, `DTEND;TZID=Asia/Ho_Chi_Minh:${icsTs(s.end_at ?? s.start_at + 3600000)}`, `SUMMARY:${escIcs(s.title)}`, s.room ? `LOCATION:${escIcs('Phòng ' + s.room)}` : '', `DESCRIPTION:${escIcs(desc)}`, 'END:VEVENT', 'END:VCALENDAR'];
  return { name: `lich-thi-${s.start_at ? vnDay(s.start_at) : 'edumax'}.ics`, ics: lines.filter(Boolean).join('\r\n') + '\r\n' };
}

/* ---------- Bộ quét nhắc (chạy mỗi phút) ---------- */
/** Ghi nhận trạng thái đã thấy của kỳ thi trực tuyến để phát hiện đổi giờ:
 * đổi giờ thì gửi thông báo đổi lịch và bỏ nhắc cũ chưa đọc. */
function contestStateSeen(c) {
  const ver = contestVer(c) + '|' + (c.close_at ?? '');
  const row = one('SELECT * FROM sched_state WHERE key=?', 'contest:' + c.id);
  if (!row) { run('INSERT INTO sched_state(key,ver,notified_open) VALUES(?,?,0)', 'contest:' + c.id, ver); return { changed: false, first: true }; }
  if (row.ver !== ver) { run('UPDATE sched_state SET ver=? WHERE key=?', ver, 'contest:' + c.id); return { changed: true, first: false, oldVer: row.ver }; }
  return { changed: false, first: false };
}
function openNotified(key) { return !!one('SELECT 1 FROM sched_state WHERE key=? AND notified_open=1', key); }
function markOpenNotified(key) { run("UPDATE sched_state SET notified_open=1 WHERE key=?", key); }
function remindDue(nowMs, startAt, milestone) {
  const off = MILESTONES[milestone], fire = startAt - off;
  return nowMs >= fire && nowMs < fire + off / 2 && nowMs < startAt;
}
function sendReminder(kind, id, ver, milestone, startAt, title, room, recipients) {
  const ref = `schedrem:${kind}:${id}:${milestone}:v${ver}`;
  const pushInfo = { subject: subjOf(kind, id, title), startAt, room, key: keyOf(kind, id), kind: 'remind' };
  for (const uid2 of recipients) notifySched(uid2, 'sched_remind', `Nhắc lịch thi: ${title}`, `Buổi thi ${MILESTONE_LABEL[milestone]} (${dt(startAt)}${room ? ` · Phòng ${room}` : ''}).`, ref, pushInfo);
}
/** Một lần quét: nhắc mốc đến hạn, báo kỳ thi trực tuyến vừa mở, phát hiện
 * đổi giờ kỳ thi. Trả về số lượng đã gửi (để test và theo dõi). */
export function sweepSchedule(at = now()) {
  let reminders = 0, opened = 0, changed = 0;
  // Buổi thi tại trường sắp tới.
  for (const s of all('SELECT * FROM sched_sessions WHERE cancelled=0 AND start_at>?', at)) {
    const list = cleanRemind(J(s.remind)), recips = sessionRecipients(s);
    for (const m of list) if (remindDue(at, s.start_at, m)) { sendReminder('school', s.id, s.version, m, s.start_at, s.title, s.room, recips); reminders += recips.length; }
  }
  // Kỳ thi trực tuyến: nhắc mốc + vừa mở + đổi giờ.
  for (const c of all('SELECT * FROM contests WHERE closed IS NULL OR closed=0')) {
    const seen = contestStateSeen(c);
    if (seen.changed) {
      const [oldOpen] = (seen.oldVer || '').split('|');
      run("DELETE FROM notices WHERE ref LIKE 'schedrem:contest:' || ? || ':%' AND read=0", c.id);
      const recips = contestRecipients(c);
      const oldT = oldOpen ? dt(Number(oldOpen)) : 'chưa rõ';
      for (const id of recips) notifySched(id, 'sched_change', `Đổi lịch thi: ${c.title}`, `Đổi giờ mở từ ${oldT} sang ${c.open_at ? dt(c.open_at) : 'mở ngay'}.`, `sched:contest:${c.id}:v${contestVer(c)}`, { subject: c.title, startAt: c.open_at ?? c.created, room: '', key: keyOf('contest', c.id), kind: 'change' });
      changed += recips.length;
    }
    if (c.open_at && c.open_at > at) { // chưa mở: nhắc mốc theo giờ mở
      const recips = contestRecipients(c);
      for (const m of contestRemind(c)) if (remindDue(at, c.open_at, m)) { sendReminder('contest', c.id, contestVer(c), m, c.open_at, c.title, '', recips); reminders += recips.length; }
    } else if (!c.closed && !(c.close_at && at >= c.close_at)) { // đang mở
      const recent = (c.open_at && at - c.open_at < 36e5) || (!c.open_at && at - c.created < 36e5);
      if (recent && !openNotified('contest:' + c.id)) {
        markOpenNotified('contest:' + c.id);
        for (const id of contestRecipients(c)) notifySched(id, 'sched_open', `Kỳ thi vừa mở: ${c.title}`, 'Kỳ thi đã mở, bạn có thể vào làm ngay.', `sched:contest:${c.id}:v${contestVer(c)}`, { subject: c.title, startAt: c.open_at ?? c.created, room: '', key: keyOf('contest', c.id), kind: 'open' });
        opened += contestRecipients(c).length;
      }
    }
  }
  return { reminders, opened, changed };
}
let lastLazy = 0;
/** Quét lười: gọi đầu mỗi action lịch thi, tối đa một lần mỗi 55 giây, để
 * nhắc vẫn chạy kể cả khi chưa nối dòng khởi động bộ quét vào server. */
export function lazySweep(at = now()) {
  if (at - lastLazy < 55000) return null;
  lastLazy = at;
  try { return sweepSchedule(at); } catch (e) { console.error('sweepSchedule', e); return null; }
}
/** Bộ quét chạy mỗi phút. Ghi dòng nối vào server/index.mjs (xem WIRING.md):
 *   import { startScheduleSweep } from './schedule.mjs'; startScheduleSweep(); */
export function startScheduleSweep() {
  setInterval(() => { try { sweepSchedule(); } catch (e) { console.error('sweepSchedule', e); } }, 60000).unref();
  return true;
}

/* ---------- Số người đã đọc (giáo viên xem) ---------- */
export function readCounts(u, key) {
  const s = sessionDetail(u, key); if (!s) return null;
  if (u.role === 'student') throw new E('Bạn không có quyền xem.');
  let students;
  if (s.kind === 'school') {
    if (s.class_id) { if (!isClassTeacher(u, s.class_id)) throw new E('Bạn không phụ trách lớp này.'); students = all("SELECT u.id,u.name,u.username FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' ORDER BY u.name", s.class_id); }
    else { if (!adm(u)) throw new E('Chỉ quản trị viên xem được lịch toàn trường.'); students = all("SELECT id,name,username FROM users WHERE role='student' AND status='active' ORDER BY name"); }
  } else {
    const c = one('SELECT * FROM contests WHERE id=?', s.id); if (!c) return null;
    if (!adm(u) && c.owner !== u.id) throw new E('Bạn không có quyền xem kỳ thi này.');
    const ids = contestClassIds(c), allowed = all('SELECT user_id FROM contest_allow WHERE contest_id=?', c.id).map(r => r.user_id);
    students = allowed.length ? all(`SELECT id,name,username FROM users WHERE id IN (${allowed.map(() => '?').join(',')}) ORDER BY name`, ...allowed)
      : ids.length ? all(`SELECT DISTINCT u.id,u.name,u.username FROM users u JOIN members m ON m.user_id=u.id WHERE u.role='student' AND m.status='active' AND m.class_id IN (${ids.map(() => '?').join(',')}) ORDER BY u.name`, ...ids)
      : all("SELECT id,name,username FROM users WHERE role='student' AND status='active' ORDER BY name");
  }
  const read = new Set(all("SELECT DISTINCT user_id FROM notices WHERE read=1 AND (ref LIKE 'sched%:' || ? || ':' || ? || ':%' OR (kind='contest' AND ref=?))", s.kind, s.id, s.id).map(r => r.user_id));
  return { total: students.length, read: students.filter(x => read.has(x.id)).length, students: students.map(x => ({ ...x, read: read.has(x.id) })) };
}
