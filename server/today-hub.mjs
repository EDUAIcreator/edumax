// Danh mục "Hôm nay" — Đợt 1: Tin tức & Sự kiện (server/today-hub.mjs).
// Kiểm quyền lớp/khối/toàn trường trên máy chủ; lọc mã HTML lạ;
// ẩn thông báo/sự kiện khi học sinh đang làm bài thi (doingNow);
// xuất Excel danh sách tham gia sự kiện bằng server/xlsx.mjs.
import { all, one, run, uid, now } from './db.mjs';
import { E } from './auth.mjs';
import { doingNow } from './activity.mjs';
import { saveBuffer } from './files.mjs';
import { xlsxBuffer } from './xlsx.mjs';
import { upcomingExamSessionsForUser } from './exam-ops.mjs';

const J = s => { try { return JSON.parse(s || 'null'); } catch { return null; } };

/* ---------- Khởi tạo bảng (idempotent) ---------- */
run(`CREATE TABLE IF NOT EXISTS today_news(
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'notice' CHECK(category IN('notice','article','honor','activity')),
  cover_url TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  attachments_json TEXT NOT NULL DEFAULT '[]',
  link TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'class' CHECK(scope IN('school','grade','class')),
  grade INTEGER,
  class_ids_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'published' CHECK(status IN('draft','scheduled','published','trash')),
  publish_at INTEGER,
  expire_at INTEGER,
  pinned INTEGER NOT NULL DEFAULT 0,
  important INTEGER NOT NULL DEFAULT 0,
  comments_on INTEGER NOT NULL DEFAULT 0,
  student_photo_ok INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  deleted_at INTEGER
)`);
run(`CREATE INDEX IF NOT EXISTS i_tn_status ON today_news(status, pinned DESC, publish_at DESC, created DESC)`);

run(`CREATE TABLE IF NOT EXISTS today_news_reads(
  news_id TEXT NOT NULL REFERENCES today_news(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  PRIMARY KEY(news_id, user_id)
)`);

run(`CREATE TABLE IF NOT EXISTS today_news_reacts(
  news_id TEXT NOT NULL REFERENCES today_news(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN('like','heart','clap','star')),
  at INTEGER NOT NULL,
  PRIMARY KEY(news_id, user_id, kind)
)`);

run(`CREATE TABLE IF NOT EXISTS today_news_comments(
  id TEXT PRIMARY KEY,
  news_id TEXT NOT NULL REFERENCES today_news(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  approved INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS today_events(
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  cover_url TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  is_online INTEGER NOT NULL DEFAULT 0,
  scope TEXT NOT NULL DEFAULT 'class' CHECK(scope IN('school','grade','class')),
  grade INTEGER,
  class_ids_json TEXT NOT NULL DEFAULT '[]',
  linked_type TEXT NOT NULL DEFAULT '',
  linked_ref TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('active','trash')),
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS today_event_rsvps(
  event_id TEXT NOT NULL REFERENCES today_events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  PRIMARY KEY(event_id, user_id)
)`);

/* ---------- Hàm lọc & phân quyền ---------- */
export function sanitizePlain(s, max = 12000) {
  return String(s ?? '')
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .replace(/<\/?[^>]+>/g, '')
    .trim()
    .slice(0, max);
}

export function safeLink(u) {
  const s = String(u || '').trim().slice(0, 400);
  if (!s) return '';
  if (/^(#\/|https?:\/\/|\/file\/)/i.test(s)) return s;
  return '';
}

function studentClasses(userId) {
  return all(
    `SELECT c.id, c.name, c.grade FROM members m
     JOIN classes c ON c.id = m.class_id
     WHERE m.user_id = ? AND m.status = 'active'`,
    userId
  );
}

function teacherClassIds(userId) {
  return new Set(all('SELECT id FROM classes WHERE teacher_id = ?', userId).map(r => r.id));
}

function canStudentSeeScope(stuCls, scope, grade, classIds) {
  if (scope === 'school') return true;
  if (scope === 'grade') return stuCls.some(c => Number(c.grade) === Number(grade));
  if (scope === 'class') {
    const set = new Set(Array.isArray(classIds) ? classIds : []);
    return stuCls.some(c => set.has(c.id));
  }
  return false;
}

function isNewsLive(row, t = now()) {
  if (row.status === 'trash' || row.status === 'draft') return false;
  if (row.status === 'scheduled' && (row.publish_at || 0) > t) return false;
  if (row.expire_at && row.expire_at < t) return false;
  return true;
}

function effectiveNewsStatus(row, t = now()) {
  if (row.status === 'trash') return 'trash';
  if (row.status === 'draft') return 'draft';
  if (row.status === 'scheduled' && (row.publish_at || 0) > t) return 'scheduled';
  if (row.expire_at && row.expire_at < t) return 'expired';
  return 'published';
}

function saveImageB64(u, b64, name) {
  if (!b64) return '';
  const m = String(b64).match(/^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/i);
  if (!m) throw new E('Ảnh bìa phải là PNG, JPG, WEBP hoặc GIF.');
  const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' }[m[1].toLowerCase()] || '.png';
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 5 * 1048576) throw new E('Ảnh tối đa 5 MB.');
  const fname = (name && /\.(png|jpe?g|webp|gif)$/i.test(name)) ? name : ('cover' + ext);
  const id = saveBuffer(u, 'img', fname, buf);
  if (!id) throw new E('Ảnh bìa không hợp lệ hoặc bị hỏng.');
  return '/file/' + id;
}

function enrichNews(row, u, t) {
  const classIds = J(row.class_ids_json) || [];
  const author = one('SELECT name, role FROM users WHERE id=?', row.author_id);
  const reacts = all('SELECT kind, count(*) n FROM today_news_reacts WHERE news_id=? GROUP BY kind', row.id);
  const myReacts = all('SELECT kind FROM today_news_reacts WHERE news_id=? AND user_id=?', row.id, u.id).map(r => r.kind);
  const readByMe = !!one('SELECT 1 FROM today_news_reads WHERE news_id=? AND user_id=?', row.id, u.id);
  const readCount = one('SELECT count(*) n FROM today_news_reads WHERE news_id=?', row.id).n;
  const comments = row.comments_on ? all(
    `SELECT c.id, c.body, c.approved, c.created, u.name AS author_name, u.role AS author_role
     FROM today_news_comments c JOIN users u ON u.id = c.user_id
     WHERE c.news_id = ? ${u.role === 'student' ? 'AND c.approved = 1' : ''}
     ORDER BY c.created ASC LIMIT 100`,
    row.id
  ) : [];
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    cover_url: row.cover_url,
    body: row.body,
    attachments: J(row.attachments_json) || [],
    link: row.link,
    scope: row.scope,
    grade: row.grade,
    class_ids: classIds,
    status: effectiveNewsStatus(row, t),
    raw_status: row.status,
    publish_at: row.publish_at,
    expire_at: row.expire_at,
    pinned: !!row.pinned,
    important: !!row.important,
    comments_on: !!row.comments_on,
    student_photo_ok: !!row.student_photo_ok,
    author_id: row.author_id,
    author_name: author?.name || 'EduMax',
    created: row.created,
    updated: row.updated,
    read_by_me: readByMe,
    read_count: readCount,
    reacts: Object.fromEntries(reacts.map(r => [r.kind, r.n])),
    my_reacts: myReacts,
    comments,
  };
}

/* =========================================================================
 * 1. API TIN TỨC
 * ========================================================================= */
export function newsList(u, d = {}) {
  const t = now();
  if (u.role === 'student' && doingNow(u.id)) return { items: [], examActive: true };
  const includeTrash = u.role !== 'student' && !!d.trash;
  const rows = all(
    `SELECT * FROM today_news WHERE status ${includeTrash ? "= 'trash'" : "!= 'trash'"}
     ORDER BY pinned DESC, coalesce(publish_at, created) DESC LIMIT 120`
  );
  const stuCls = u.role === 'student' ? studentClasses(u.id) : [];
  const tCls = u.role === 'teacher' ? teacherClassIds(u.id) : null;
  const out = [];
  for (const r of rows) {
    if (d.category && r.category !== d.category) continue;
    const cids = J(r.class_ids_json) || [];
    if (u.role === 'student') {
      if (!isNewsLive(r, t)) continue;
      if (!canStudentSeeScope(stuCls, r.scope, r.grade, cids)) continue;
    } else if (u.role === 'teacher') {
      if (r.author_id !== u.id && r.scope === 'class' && !cids.some(id => tCls.has(id))) continue;
    }
    out.push(enrichNews(r, u, t));
  }
  return { items: out, now: t };
}

export function newsGet(u, d = {}) {
  const t = now();
  const r = one('SELECT * FROM today_news WHERE id=?', String(d.id || ''));
  if (!r || (u.role === 'student' && !isNewsLive(r, t))) throw new E('Không tìm thấy bài viết.', 404);
  if (u.role === 'student') {
    if (doingNow(u.id)) throw new E('Đang làm bài thi, tạm ẩn tin tức.', 403);
    const stuCls = studentClasses(u.id);
    if (!canStudentSeeScope(stuCls, r.scope, r.grade, J(r.class_ids_json) || [])) {
      throw new E('Bạn không thuộc lớp/khối của bài viết này.', 403);
    }
  }
  return enrichNews(r, u, t);
}

export function newsSave(u, d = {}) {
  const t = now();
  const title = sanitizePlain(d.title, 180);
  if (!title) throw new E('Vui lòng nhập tiêu đề bài viết.');
  const category = ['notice', 'article', 'honor', 'activity'].includes(d.category) ? d.category : 'notice';
  const body = sanitizePlain(d.body, 15000);
  const link = safeLink(d.link);
  const scope = ['school', 'grade', 'class'].includes(d.scope) ? d.scope : 'class';
  if (scope === 'school' && u.role !== 'admin') throw new E('Chỉ quản trị viên mới được đăng tin toàn trường.', 403);

  const grade = scope === 'grade' ? Math.max(1, Math.min(12, Number(d.grade) || 10)) : null;
  let classIds = [];
  if (scope === 'class') {
    classIds = (Array.isArray(d.class_ids) ? d.class_ids : []).map(String).filter(Boolean);
    if (!classIds.length) throw new E('Chọn ít nhất 1 lớp nhận tin.');
    if (u.role === 'teacher') {
      const own = teacherClassIds(u.id);
      if (classIds.some(id => !own.has(id))) throw new E('Chỉ được đăng tin cho lớp mình dạy.', 403);
    }
  }

  let status = ['draft', 'scheduled', 'published'].includes(d.status) ? d.status : 'published';
  const publishAt = d.publish_at ? Number(d.publish_at) : null;
  if (status === 'scheduled' && (!publishAt || !Number.isFinite(publishAt))) throw new E('Chọn thời gian hẹn giờ đăng.');
  const expireAt = d.expire_at ? Number(d.expire_at) : null;
  const coverUrl = d.cover_b64 ? saveImageB64(u, d.cover_b64, d.cover_name) : safeLink(d.cover_url || '');
  const attachments = (Array.isArray(d.attachments) ? d.attachments : []).slice(0, 8).map(a => ({
    name: sanitizePlain(a?.name, 120),
    url: safeLink(a?.url),
  })).filter(a => a.name && a.url);

  const pinned = d.pinned ? 1 : 0;
  const important = d.important ? 1 : 0;
  const commentsOn = d.comments_on ? 1 : 0;
  const photoOk = d.student_photo_ok ? 1 : 0;

  if (d.id) {
    const old = one('SELECT * FROM today_news WHERE id=?', String(d.id));
    if (!old) throw new E('Không tìm thấy bài viết.', 404);
    if (old.author_id !== u.id && u.role !== 'admin') throw new E('Không có quyền sửa bài viết này.', 403);
    run(`UPDATE today_news SET title=?,category=?,cover_url=?,body=?,attachments_json=?,link=?,scope=?,grade=?,class_ids_json=?,status=?,publish_at=?,expire_at=?,pinned=?,important=?,comments_on=?,student_photo_ok=?,updated=? WHERE id=?`,
      title, category, coverUrl || old.cover_url, body, JSON.stringify(attachments), link, scope, grade, JSON.stringify(classIds), status, publishAt, expireAt, pinned, important, commentsOn, photoOk, t, old.id);
    return { id: old.id };
  }
  const id = uid();
  run(`INSERT INTO today_news(id,author_id,title,category,cover_url,body,attachments_json,link,scope,grade,class_ids_json,status,publish_at,expire_at,pinned,important,comments_on,student_photo_ok,created,updated)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, u.id, title, category, coverUrl, body, JSON.stringify(attachments), link, scope, grade, JSON.stringify(classIds), status, publishAt, expireAt, pinned, important, commentsOn, photoOk, t, t);
  return { id };
}

export function newsDelete(u, d = {}) {
  const r = one('SELECT * FROM today_news WHERE id=?', String(d.id || ''));
  if (!r) throw new E('Không tìm thấy bài viết.', 404);
  if (r.author_id !== u.id && u.role !== 'admin') throw new E('Không có quyền xóa bài viết này.', 403);
  run("UPDATE today_news SET status='trash', deleted_at=?, updated=? WHERE id=?", now(), now(), r.id);
  return { ok: true };
}

export function newsRestore(u, d = {}) {
  const r = one('SELECT * FROM today_news WHERE id=?', String(d.id || ''));
  if (!r) throw new E('Không tìm thấy bài viết.', 404);
  if (r.author_id !== u.id && u.role !== 'admin') throw new E('Không có quyền khôi phục.', 403);
  run("UPDATE today_news SET status='draft', deleted_at=NULL, updated=? WHERE id=?", now(), r.id);
  return { ok: true };
}

export function newsMarkRead(u, d = {}) {
  const r = newsGet(u, d);
  run('INSERT OR IGNORE INTO today_news_reads(news_id, user_id, at) VALUES(?,?,?)', r.id, u.id, now());
  return { ok: true };
}

export function newsReadStatus(u, d = {}) {
  const r = one('SELECT * FROM today_news WHERE id=?', String(d.id || ''));
  if (!r) throw new E('Không tìm thấy bài viết.', 404);
  if (r.author_id !== u.id && u.role !== 'admin') throw new E('Không có quyền xem danh sách đã đọc.', 403);
  const cids = J(r.class_ids_json) || [];
  let targets = [];
  if (r.scope === 'class' && cids.length) {
    const ph = cids.map(() => '?').join(',');
    targets = all(`SELECT DISTINCT u.id, u.name, u.username, c.name AS class_name FROM members m JOIN users u ON u.id=m.user_id JOIN classes c ON c.id=m.class_id WHERE m.class_id IN(${ph}) AND m.status='active' AND u.role='student' ORDER BY c.name, u.name`, ...cids);
  } else if (r.scope === 'grade') {
    targets = all(`SELECT DISTINCT u.id, u.name, u.username, c.name AS class_name FROM members m JOIN users u ON u.id=m.user_id JOIN classes c ON c.id=m.class_id WHERE c.grade=? AND m.status='active' AND u.role='student' ORDER BY c.name, u.name`, r.grade);
  } else {
    targets = all(`SELECT id, name, username, '' AS class_name FROM users WHERE role='student' AND status='active' ORDER BY name LIMIT 500`);
  }
  const readMap = new Map(all('SELECT user_id, at FROM today_news_reads WHERE news_id=?', r.id).map(x => [x.user_id, x.at]));
  const read = [], unread = [];
  for (const s of targets) {
    if (readMap.has(s.id)) read.push({ ...s, at: readMap.get(s.id) });
    else unread.push(s);
  }
  return { total: targets.length, read, unread };
}

export function newsReact(u, d = {}) {
  const kind = String(d.kind || '');
  if (!['like', 'heart', 'clap', 'star'].includes(kind)) throw new E('Cảm xúc không hợp lệ.');
  const r = newsGet(u, d);
  const has = one('SELECT 1 FROM today_news_reacts WHERE news_id=? AND user_id=? AND kind=?', r.id, u.id, kind);
  if (has) run('DELETE FROM today_news_reacts WHERE news_id=? AND user_id=? AND kind=?', r.id, u.id, kind);
  else run('INSERT INTO today_news_reacts(news_id,user_id,kind,at) VALUES(?,?,?,?)', r.id, u.id, kind, now());
  return { toggled: !has };
}

export function newsCommentAdd(u, d = {}) {
  const r = newsGet(u, d);
  if (!r.comments_on) throw new E('Bài viết này đang tắt bình luận.');
  const body = sanitizePlain(d.body, 800);
  if (!body) throw new E('Nhập nội dung bình luận.');
  const approved = u.role !== 'student' ? 1 : 0; // Học sinh bình luận phải chờ giáo viên duyệt
  const id = uid();
  run('INSERT INTO today_news_comments(id,news_id,user_id,body,approved,created) VALUES(?,?,?,?,?,?)',
    id, r.id, u.id, body, approved, now());
  return { id, approved: !!approved };
}

export function newsCommentModerate(u, d = {}) {
  const c = one('SELECT c.*, n.author_id FROM today_news_comments c JOIN today_news n ON n.id=c.news_id WHERE c.id=?', String(d.comment_id || ''));
  if (!c) throw new E('Không tìm thấy bình luận.', 404);
  if (c.author_id !== u.id && u.role !== 'admin') throw new E('Không có quyền duyệt bình luận.', 403);
  if (d.action === 'delete') run('DELETE FROM today_news_comments WHERE id=?', c.id);
  else run('UPDATE today_news_comments SET approved=1 WHERE id=?', c.id);
  return { ok: true };
}

/* =========================================================================
 * 2. API SỰ KIỆN
 * ========================================================================= */
function eventState(ev, t) {
  if (t < ev.start_at) return 'soon';
  if (t <= ev.end_at) return 'open';
  return 'done';
}

function enrichEvent(ev, u, t) {
  const cids = J(ev.class_ids_json) || [];
  const joined = !!one('SELECT 1 FROM today_event_rsvps WHERE event_id=? AND user_id=?', ev.id, u.id);
  const count = one('SELECT count(*) n FROM today_event_rsvps WHERE event_id=?', ev.id).n;
  const st = eventState(ev, t);
  return {
    id: ev.id,
    title: ev.title,
    cover_url: ev.cover_url,
    description: ev.description,
    start_at: ev.start_at,
    end_at: ev.end_at,
    location: ev.location,
    is_online: !!ev.is_online,
    scope: ev.scope,
    grade: ev.grade,
    class_ids: cids,
    linked_type: ev.linked_type,
    linked_ref: ev.linked_ref,
    state: st,
    countdown_ms: st === 'soon' ? ev.start_at - t : st === 'open' ? ev.end_at - t : 0,
    joined,
    participants_count: count,
    author_id: ev.author_id,
    created: ev.created,
  };
}

export function eventList(u) {
  const t = now();
  if (u.role === 'student' && doingNow(u.id)) return { items: [], examActive: true };
  const rows = all("SELECT * FROM today_events WHERE status='active' ORDER BY start_at DESC LIMIT 80");
  const stuCls = u.role === 'student' ? studentClasses(u.id) : [];
  const tCls = u.role === 'teacher' ? teacherClassIds(u.id) : null;
  const out = [];
  for (const r of rows) {
    const cids = J(r.class_ids_json) || [];
    if (u.role === 'student' && !canStudentSeeScope(stuCls, r.scope, r.grade, cids)) continue;
    if (u.role === 'teacher' && r.author_id !== u.id && r.scope === 'class' && !cids.some(id => tCls.has(id))) continue;
    out.push(enrichEvent(r, u, t));
  }
  return { items: out, now: t };
}

export function eventSave(u, d = {}) {
  const t = now();
  const title = sanitizePlain(d.title, 180);
  if (!title) throw new E('Vui lòng nhập tên sự kiện.');
  const startAt = Number(d.start_at), endAt = Number(d.end_at);
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) {
    throw new E('Thời gian kết thúc phải sau thời gian bắt đầu.');
  }
  const scope = ['school', 'grade', 'class'].includes(d.scope) ? d.scope : 'class';
  if (scope === 'school' && u.role !== 'admin') throw new E('Chỉ quản trị viên mới được tạo sự kiện toàn trường.', 403);
  const grade = scope === 'grade' ? Math.max(1, Math.min(12, Number(d.grade) || 10)) : null;
  let classIds = [];
  if (scope === 'class') {
    classIds = (Array.isArray(d.class_ids) ? d.class_ids : []).map(String).filter(Boolean);
    if (!classIds.length) throw new E('Chọn ít nhất 1 lớp tham gia.');
    if (u.role === 'teacher') {
      const own = teacherClassIds(u.id);
      if (classIds.some(id => !own.has(id))) throw new E('Chỉ được tạo sự kiện cho lớp mình dạy.', 403);
    }
  }
  const coverUrl = d.cover_b64 ? saveImageB64(u, d.cover_b64, d.cover_name) : safeLink(d.cover_url || '');
  const desc = sanitizePlain(d.description, 4000);
  const location = sanitizePlain(d.location, 200);
  const isOnline = d.is_online ? 1 : 0;
  const linkedType = ['', 'arena', 'minigame', 'peach'].includes(d.linked_type) ? (d.linked_type || '') : '';
  const linkedRef = sanitizePlain(d.linked_ref, 80);

  if (d.id) {
    const old = one('SELECT * FROM today_events WHERE id=?', String(d.id));
    if (!old) throw new E('Không tìm thấy sự kiện.', 404);
    if (old.author_id !== u.id && u.role !== 'admin') throw new E('Không có quyền sửa sự kiện.', 403);
    run(`UPDATE today_events SET title=?,cover_url=?,description=?,start_at=?,end_at=?,location=?,is_online=?,scope=?,grade=?,class_ids_json=?,linked_type=?,linked_ref=?,updated=? WHERE id=?`,
      title, coverUrl || old.cover_url, desc, startAt, endAt, location, isOnline, scope, grade, JSON.stringify(classIds), linkedType, linkedRef, t, old.id);
    return { id: old.id };
  }
  const id = uid();
  run(`INSERT INTO today_events(id,author_id,title,cover_url,description,start_at,end_at,location,is_online,scope,grade,class_ids_json,linked_type,linked_ref,status,created,updated)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'active',?,?)`,
    id, u.id, title, coverUrl, desc, startAt, endAt, location, isOnline, scope, grade, JSON.stringify(classIds), linkedType, linkedRef, t, t);
  return { id };
}

export function eventDelete(u, d = {}) {
  const r = one('SELECT * FROM today_events WHERE id=?', String(d.id || ''));
  if (!r) throw new E('Không tìm thấy sự kiện.', 404);
  if (r.author_id !== u.id && u.role !== 'admin') throw new E('Không có quyền xóa sự kiện.', 403);
  run("UPDATE today_events SET status='trash', updated=? WHERE id=?", now(), r.id);
  return { ok: true };
}

export function eventJoin(u, d = {}) {
  const t = now();
  if (u.role === 'student' && doingNow(u.id)) throw new E('Đang làm bài thi, không thể tham gia sự kiện lúc này.', 403);
  const ev = one("SELECT * FROM today_events WHERE id=? AND status='active'", String(d.id || ''));
  if (!ev) throw new E('Không tìm thấy sự kiện.', 404);
  if (u.role === 'student') {
    const stuCls = studentClasses(u.id);
    if (!canStudentSeeScope(stuCls, ev.scope, ev.grade, J(ev.class_ids_json) || [])) {
      throw new E('Bạn không thuộc lớp/khối của sự kiện này.', 403);
    }
  }
  if (t > ev.end_at) throw new E('Sự kiện đã kết thúc.');
  const has = one('SELECT 1 FROM today_event_rsvps WHERE event_id=? AND user_id=?', ev.id, u.id);
  if (has && d.leave) {
    run('DELETE FROM today_event_rsvps WHERE event_id=? AND user_id=?', ev.id, u.id);
    return { joined: false };
  }
  run('INSERT OR IGNORE INTO today_event_rsvps(event_id, user_id, at) VALUES(?,?,?)', ev.id, u.id, t);
  return { joined: true };
}

export function eventParticipants(u, d = {}) {
  const ev = one('SELECT * FROM today_events WHERE id=?', String(d.id || ''));
  if (!ev) throw new E('Không tìm thấy sự kiện.', 404);
  if (ev.author_id !== u.id && u.role !== 'admin') throw new E('Không có quyền xem danh sách tham gia.', 403);
  const rows = all(
    `SELECT u.id, u.name, u.username, r.at,
            coalesce((SELECT group_concat(c.name, ', ') FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=u.id AND m.status='active'), '') AS classes
     FROM today_event_rsvps r JOIN users u ON u.id = r.user_id
     WHERE r.event_id = ? ORDER BY r.at ASC`,
    ev.id
  );
  return { title: ev.title, total: rows.length, rows };
}

export function eventExportXlsx(u, d = {}) {
  const data = eventParticipants(u, d);
  const fmt = ts => new Date(ts + 7 * 36e5).toISOString().replace('T', ' ').slice(0, 16);
  const buf = xlsxBuffer({
    name: 'Tham gia',
    widths: [6, 26, 18, 16, 20],
    header: ['STT', 'Họ và tên', 'Tài khoản', 'Lớp', 'Thời gian đăng ký'],
    rows: data.rows.map((r, i) => [i + 1, r.name, r.username, r.classes, fmt(r.at)]),
  });
  return { filename: `su-kien-${String(d.id).slice(0, 8)}.xlsx`, b64: buf.toString('base64') };
}

/* =========================================================================
 * 3. TÓM TẮT CHO TAB "VIỆC HÔM NAY" (2 tin mới nhất + 1 sự kiện đang mở + chấm đỏ)
 * ========================================================================= */
export function todayHubSummary(u) {
  const t = now();
  if (u.role === 'student' && doingNow(u.id)) {
    return { latestNews: [], activeEvent: null, unreadNews: 0, openEvents: 0, upcomingExams: [], examActive: true };
  }
  const nList = newsList(u).items;
  const eList = eventList(u).items;
  const latestNews = nList.slice(0, 2);
  const openEventsList = eList.filter(e => e.state === 'open');
  const soonEventsList = eList.filter(e => e.state === 'soon');
  const activeEvent = openEventsList[0] || soonEventsList[0] || null;
  const unreadNews = nList.filter(n => !n.read_by_me && (t - (n.publish_at || n.created)) < 7 * 864e5).length;
  const upcomingExams = upcomingExamSessionsForUser(u, 14);
  return {
    latestNews,
    activeEvent,
    unreadNews,
    openEvents: openEventsList.length,
    totalNews: nList.length,
    totalEvents: eList.length,
    upcomingExams,
  };
}
